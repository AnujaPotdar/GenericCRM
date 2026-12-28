import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { calculatePrice } from '../modules/pricingEngine.js';
import { calculateInvoiceItems } from '../modules/taxCalculation.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];
const activeBookingStatuses = new Set(['confirmed', 'checked_in']);

function validDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function requireHotelTenant(req, res) {
  const snapshot = await getFirestore().collection('platformTenants').doc(req.tenantId).get();
  if (snapshot.data()?.categoryId !== 'hotel') {
    res.status(409).json({
      error: { code: 'HOTEL_WORKFLOW_UNAVAILABLE', message: 'Room and booking workflows are only available to hotel workspaces.' }
    });
    return false;
  }
  return true;
}

function normalizeRoom(body) {
  const number = typeof body.number === 'string' ? body.number.trim() : '';
  const category = typeof body.category === 'string' ? body.category.trim() : '';
  const capacity = Number(body.capacity);
  const nightlyRate = Number(body.nightlyRate);
  const rawServices = Array.isArray(body.services) ? body.services : [];
  if (!number || number.length > 30 || category.length < 2 || category.length > 80 ||
      !Number.isInteger(capacity) || capacity < 1 || capacity > 100 ||
      !Number.isFinite(nightlyRate) || nightlyRate < 0 ||
      rawServices.length > 30 || rawServices.some((service) =>
        !service || typeof service.name !== 'string' || !service.name.trim() || service.name.trim().length > 80 ||
        !Number.isFinite(Number(service.amount)) || Number(service.amount) < 0
      )) {
    return null;
  }
  return {
    number,
    category,
    capacity,
    nightlyRate,
    services: rawServices.map((service, index) => ({
      id: typeof service.id === 'string' && service.id.trim() ? service.id.trim() : `service-${index + 1}`,
      name: service.name.trim(),
      amount: Number(service.amount)
    })),
    status: body.status === 'inactive' ? 'inactive' : 'active'
  };
}

router.get('/tenants/:tenantId/hotel/rooms', guarded, requirePermission('hotel.view'), asyncHandler(async (req, res) => {
  if (!await requireHotelTenant(req, res)) return;
  const snapshot = await getFirestore().collection('tenants').doc(req.tenantId).collection('rooms').limit(200).get();
  res.json({ rooms: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.get('/tenants/:tenantId/hotel/availability', guarded, requirePermission('hotel.view'), asyncHandler(async (req, res) => {
  if (!await requireHotelTenant(req, res)) return;
  const { checkIn, checkOut } = req.query;
  const guests = Number(req.query.guests || 1);
  if (!validDateOnly(checkIn) || !validDateOnly(checkOut) || checkOut <= checkIn ||
      !Number.isInteger(guests) || guests < 1 || guests > 100) {
    return res.status(400).json({ error: { code: 'INVALID_AVAILABILITY_DATES', message: 'Provide valid check-in/check-out dates and guest count.' } });
  }

  const tenantRef = getFirestore().collection('tenants').doc(req.tenantId);
  const [roomsSnapshot, bookingsSnapshot] = await Promise.all([
    tenantRef.collection('rooms').get(),
    tenantRef.collection('bookings').get()
  ]);
  const bookings = bookingsSnapshot.docs.map((doc) => doc.data());
  const rooms = roomsSnapshot.docs.map((doc) => {
    const room = doc.data();
    const available = room.status !== 'inactive' && Number(room.capacity) >= guests &&
      !bookings.some((booking) => booking.roomId === doc.id &&
        activeBookingStatuses.has(booking.status) &&
        checkIn < booking.checkOut && booking.checkIn < checkOut);
    return { id: doc.id, ...room, available };
  });
  res.json({ rooms });
}));

router.post('/tenants/:tenantId/hotel/rooms', guarded, requirePermission('hotel.manage'), asyncHandler(async (req, res) => {
  if (!await requireHotelTenant(req, res)) return;
  const room = normalizeRoom(req.body || {});
  if (!room) {
    return res.status(400).json({ error: { code: 'INVALID_HOTEL_ROOM', message: 'Provide a room number, category, capacity, nightly rate, and valid service prices.' } });
  }

  const rooms = getFirestore().collection('tenants').doc(req.tenantId).collection('rooms');
  const existing = await rooms.where('number', '==', room.number).limit(1).get();
  if (!existing.empty) {
    return res.status(409).json({ error: { code: 'ROOM_NUMBER_IN_USE', message: 'That room number already exists.' } });
  }
  const savedRoom = { ...room, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: req.auth.uid };
  const ref = await rooms.add(savedRoom);
  res.status(201).json({ room: { id: ref.id, ...savedRoom } });
}));

router.patch('/tenants/:tenantId/hotel/rooms/:roomId', guarded, requirePermission('hotel.manage'), asyncHandler(async (req, res) => {
  if (!await requireHotelTenant(req, res)) return;
  const room = normalizeRoom(req.body || {});
  if (!room) {
    return res.status(400).json({ error: { code: 'INVALID_HOTEL_ROOM', message: 'Provide a room number, category, capacity, nightly rate, and valid service prices.' } });
  }
  const roomRef = getFirestore().collection('tenants').doc(req.tenantId).collection('rooms').doc(req.params.roomId);
  const snapshot = await roomRef.get();
  if (!snapshot.exists) {
    return res.status(404).json({ error: { code: 'ROOM_NOT_FOUND', message: 'Room was not found.' } });
  }
  const duplicate = await roomRef.parent.where('number', '==', room.number).limit(2).get();
  if (duplicate.docs.some((doc) => doc.id !== roomRef.id)) {
    return res.status(409).json({ error: { code: 'ROOM_NUMBER_IN_USE', message: 'That room number already exists.' } });
  }
  await roomRef.set({ ...room, updatedAt: serverTimestamp(), updatedBy: req.auth.uid }, { merge: true });
  res.json({ room: { id: roomRef.id, ...room } });
}));

router.get('/tenants/:tenantId/hotel/bookings', guarded, requirePermission('hotel.view'), asyncHandler(async (req, res) => {
  if (!await requireHotelTenant(req, res)) return;
  const snapshot = await getFirestore().collection('tenants').doc(req.tenantId)
    .collection('bookings').orderBy('createdAt', 'desc').limit(200).get();
  res.json({ bookings: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/hotel/bookings', guarded, requirePermission('hotel.manage'), asyncHandler(async (req, res) => {
  if (!await requireHotelTenant(req, res)) return;
  const body = req.body || {};
  const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
  const customerId = typeof body.customerId === 'string' ? body.customerId.trim() : '';
  const checkIn = body.checkIn;
  const checkOut = body.checkOut;
  const guests = Number(body.guests);
  const serviceIds = Array.isArray(body.serviceIds) ? [...new Set(body.serviceIds)] : [];
  if (!roomId || !customerId || !validDateOnly(checkIn) || !validDateOnly(checkOut) || checkOut <= checkIn ||
      !Number.isInteger(guests) || guests < 1 || guests > 100 ||
      serviceIds.length > 30 || serviceIds.some((serviceId) => typeof serviceId !== 'string')) {
    return res.status(400).json({ error: { code: 'INVALID_HOTEL_BOOKING', message: 'Choose a customer and room, valid stay dates, guest count, and room services.' } });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const roomRef = tenantRef.collection('rooms').doc(roomId);
  const customerRef = tenantRef.collection('customers').doc(customerId);
  const pricingRef = tenantRef.collection('config').doc('pricing');
  const taxSettingsRef = tenantRef.collection('config').doc('taxSettings');
  const bookingsQuery = tenantRef.collection('bookings').where('roomId', '==', roomId);
  const bookingRef = tenantRef.collection('bookings').doc();
  let booking;

  await db.runTransaction(async (transaction) => {
    const [roomSnapshot, customerSnapshot, pricingSnapshot, taxSettingsSnapshot, bookingsSnapshot] = await Promise.all([
      transaction.get(roomRef),
      transaction.get(customerRef),
      transaction.get(pricingRef),
      transaction.get(taxSettingsRef),
      transaction.get(bookingsQuery)
    ]);
    if (!roomSnapshot.exists || roomSnapshot.data().status === 'inactive') {
      const error = new Error('Selected room was not found or is inactive.');
      error.status = 400;
      error.code = 'ROOM_NOT_AVAILABLE';
      throw error;
    }
    if (!customerSnapshot.exists || customerSnapshot.data().status === 'inactive') {
      const error = new Error('Selected customer was not found or is inactive.');
      error.status = 400;
      error.code = 'CUSTOMER_NOT_FOUND';
      throw error;
    }
    const room = roomSnapshot.data();
    if (guests > Number(room.capacity)) {
      const error = new Error('Guest count exceeds the room capacity.');
      error.status = 400;
      error.code = 'ROOM_CAPACITY_EXCEEDED';
      throw error;
    }
    const overlap = bookingsSnapshot.docs.some((doc) => {
      const existing = doc.data();
      return activeBookingStatuses.has(existing.status) && checkIn < existing.checkOut && existing.checkIn < checkOut;
    });
    if (overlap) {
      const error = new Error('Room is already booked for some or all of these dates.');
      error.status = 409;
      error.code = 'ROOM_BOOKING_OVERLAP';
      throw error;
    }

    const services = room.services || [];
    if (serviceIds.some((serviceId) => !services.some((service) => service.id === serviceId))) {
      const error = new Error('One or more selected room services are unavailable.');
      error.status = 400;
      error.code = 'ROOM_SERVICE_UNAVAILABLE';
      throw error;
    }
    const taxSettings = taxSettingsSnapshot.exists
      ? taxSettingsSnapshot.data()
      : { mode: 'exclusive', rates: [], defaultRateId: '' };
    const savedPricing = pricingSnapshot.exists && pricingSnapshot.data()?.categoryId === 'hotel'
      ? pricingSnapshot.data()?.configuration || {}
      : {};
    const price = calculatePrice('hotel', {
      checkIn,
      checkOut,
      guests,
      nightlyRate: room.nightlyRate,
      services: services.filter((service) => serviceIds.includes(service.id)),
      discountPercent: body.discountPercent,
      discountAmount: body.discountAmount
    }, { configuration: savedPricing });
    const description = `${room.category} · Room ${room.number} · ${price.nights} night${price.nights === 1 ? '' : 's'}`;
    const [invoiceItem] = calculateInvoiceItems([{
      itemType: 'booking',
      description,
      quantity: 1,
      unitPrice: price.subtotal,
      discountAmount: price.discountAmount,
      ...(typeof body.taxRateId === 'string' ? { taxRateId: body.taxRateId.trim() } : {}),
      pricingSnapshot: price.pricingSnapshot
    }], taxSettings);
    booking = {
      roomId,
      roomNumber: room.number,
      roomCategory: room.category,
      customerId,
      customerName: customerSnapshot.data().name || '',
      checkIn,
      checkOut,
      guests,
      services: price.pricingSnapshot.services,
      pricingSnapshot: price.pricingSnapshot,
      invoiceItem,
      subtotal: invoiceItem.subtotal,
      taxTotal: invoiceItem.taxAmount,
      total: invoiceItem.total,
      taxMode: invoiceItem.taxMode,
      status: 'confirmed',
      invoiceId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: req.auth.uid
    };
    transaction.set(bookingRef, booking);
    transaction.set(roomRef, { availabilityUpdatedAt: serverTimestamp() }, { merge: true });
  });

  res.status(201).json({ booking: { id: bookingRef.id, ...booking } });
}));

router.patch('/tenants/:tenantId/hotel/bookings/:bookingId/status', guarded, requirePermission('hotel.manage'), asyncHandler(async (req, res) => {
  if (!await requireHotelTenant(req, res)) return;
  const nextStatus = req.body?.status;
  if (!['checked_in', 'checked_out', 'cancelled'].includes(nextStatus)) {
    return res.status(400).json({ error: { code: 'INVALID_BOOKING_STATUS', message: 'Choose check-in, check-out, or cancellation.' } });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const bookingRef = tenantRef.collection('bookings').doc(req.params.bookingId);
  const roomRefForLock = (roomId) => tenantRef.collection('rooms').doc(roomId);
  const invoiceRef = tenantRef.collection('invoices').doc();
  let status;
  let createdInvoice;

  await db.runTransaction(async (transaction) => {
    const bookingSnapshot = await transaction.get(bookingRef);
    if (!bookingSnapshot.exists) {
      const error = new Error('Booking was not found.');
      error.status = 404;
      error.code = 'BOOKING_NOT_FOUND';
      throw error;
    }
    const booking = bookingSnapshot.data();
    const roomRef = roomRefForLock(booking.roomId);
    const roomSnapshot = await transaction.get(roomRef);
    const allowed = (booking.status === 'confirmed' && ['checked_in', 'cancelled'].includes(nextStatus))
      || (booking.status === 'checked_in' && nextStatus === 'checked_out');
    if (!allowed) {
      const error = new Error(`Booking cannot move from ${booking.status} to ${nextStatus}.`);
      error.status = 409;
      error.code = 'INVALID_BOOKING_TRANSITION';
      throw error;
    }
    if (!roomSnapshot.exists) {
      const error = new Error('The booked room was not found.');
      error.status = 409;
      error.code = 'ROOM_NOT_FOUND';
      throw error;
    }
    if (nextStatus === 'checked_out') {
      if (booking.invoiceId) {
        const error = new Error('This booking already has an invoice.');
        error.status = 409;
        error.code = 'BOOKING_ALREADY_INVOICED';
        throw error;
      }
      const dueDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      createdInvoice = {
        customerId: booking.customerId,
        customerName: booking.customerName,
        bookingId: bookingRef.id,
        items: [booking.invoiceItem],
        subtotal: booking.subtotal,
        taxTotal: booking.taxTotal,
        taxMode: booking.taxMode,
        total: booking.total,
        balance: booking.total,
        dueDate,
        status: 'draft',
        reference: `Hotel-${bookingRef.id.slice(0, 8)}`,
        pricingStrategy: 'booking-duration',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: req.auth.uid
      };
      transaction.set(invoiceRef, createdInvoice);
    }
    status = nextStatus;
    transaction.set(bookingRef, {
      status,
      ...(nextStatus === 'checked_in' ? { checkedInAt: serverTimestamp() } : {}),
      ...(nextStatus === 'checked_out' ? { checkedOutAt: serverTimestamp(), invoiceId: invoiceRef.id } : {}),
      ...(nextStatus === 'cancelled' ? { cancelledAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
    transaction.set(roomRef, { availabilityUpdatedAt: serverTimestamp() }, { merge: true });
  });

  res.json({
    bookingId: req.params.bookingId,
    status,
    ...(createdInvoice ? { invoice: { id: invoiceRef.id, reference: createdInvoice.reference, status: 'draft' } } : {})
  });
}));

export default router;
