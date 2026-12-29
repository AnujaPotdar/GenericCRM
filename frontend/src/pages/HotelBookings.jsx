import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import './HotelBookings.css';

function dateOffset(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function emptyRoom() {
  return { number: '', category: '', capacity: '1', nightlyRate: '', services: [] };
}

export default function HotelBookings({ tenantId }) {
  const [rooms, setRooms] = useState([]);
  const [availableRooms, setAvailableRooms] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [taxSettings, setTaxSettings] = useState({ rates: [], defaultRateId: '' });
  const [roomForm, setRoomForm] = useState(emptyRoom);
  const [serviceDraft, setServiceDraft] = useState({ name: '', amount: '' });
  const [form, setForm] = useState({
    roomId: '',
    customerId: '',
    checkIn: dateOffset(0),
    checkOut: dateOffset(1),
    guests: '1',
    serviceIds: [],
    discountPercent: '0',
    taxRateId: ''
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingRoomId, setEditingRoomId] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [roomResponse, bookingResponse, customerResponse, taxResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/hotel/rooms`),
        api.get(`/tenants/${tenantId}/hotel/bookings`),
        api.get(`/tenants/${tenantId}/customers`),
        api.get(`/tenants/${tenantId}/tax-settings`)
      ]);
      setRooms(roomResponse.data.rooms);
      setAvailableRooms(roomResponse.data.rooms);
      setBookings(bookingResponse.data.bookings);
      setCustomers(customerResponse.data.customers.filter((customer) => customer.status !== 'inactive'));
      setTaxSettings(taxResponse.data.taxSettings);
      setForm((current) => ({ ...current, taxRateId: current.taxRateId || taxResponse.data.taxSettings.defaultRateId || '' }));
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  useEffect(() => {
    if (!tenantId || !form.checkIn || !form.checkOut || !form.guests) return undefined;
    const timer = setTimeout(async () => {
      try {
        const response = await api.get(`/tenants/${tenantId}/hotel/availability`, {
          params: { checkIn: form.checkIn, checkOut: form.checkOut, guests: form.guests }
        });
        setAvailableRooms(response.data.rooms.filter((room) => room.available));
      } catch (cause) {
        setError(cause.response?.data?.error?.message || cause.message);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [tenantId, form.checkIn, form.checkOut, form.guests]);

  async function createRoom(event) {
    event.preventDefault();
    try {
      const room = {
        ...roomForm,
        capacity: Number(roomForm.capacity),
        nightlyRate: Number(roomForm.nightlyRate)
      };
      if (editingRoomId) {
        await api.patch(`/tenants/${tenantId}/hotel/rooms/${editingRoomId}`, room);
        setNotice('Room details updated.');
      } else {
        await api.post(`/tenants/${tenantId}/hotel/rooms`, room);
        setNotice('Room added.');
      }
      setRoomForm(emptyRoom());
      setEditingRoomId('');
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  function addService() {
    const name = serviceDraft.name.trim();
    const amount = Number(serviceDraft.amount);
    if (!name || serviceDraft.amount === '' || !Number.isFinite(amount) || amount < 0) {
      setError('Enter a service name and non-negative price.');
      return;
    }
    setRoomForm((current) => ({
      ...current,
      services: [...current.services, { id: `service-${Date.now()}`, name, amount }]
    }));
    setServiceDraft({ name: '', amount: '' });
    setError('');
  }

  async function createBooking(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await api.post(`/tenants/${tenantId}/hotel/bookings`, {
        ...form,
        guests: Number(form.guests),
        discountPercent: Number(form.discountPercent || 0)
      });
      setForm((current) => ({
        ...current,
        roomId: '',
        customerId: '',
        serviceIds: [],
        guests: '1',
        discountPercent: '0'
      }));
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateBookingStatus(bookingId, status) {
    try {
      const response = await api.patch(`/tenants/${tenantId}/hotel/bookings/${bookingId}/status`, { status });
      if (response.data.invoice) {
        setNotice(`Checked out. Invoice draft ${response.data.invoice.reference} is ready to review.`);
      }
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function updateRoomStatus(room, status) {
    try {
      await api.patch(`/tenants/${tenantId}/hotel/rooms/${room.id}`, { ...room, status });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  const selectedRoom = rooms.find((room) => room.id === form.roomId);

  return (
    <main className="module-page hotel-bookings-page">
      <p className="eyebrow">Hotel sales &amp; bookings</p>
      <h1>Rooms &amp; Reservations</h1>
      <p className="crm-intro">Bookings use room availability and nightly rates. Hotel sales do not consume product inventory.</p>
      {error && <p className="setup-error" role="alert">{error}</p>}
      {notice && <p className="saved-state" role="status">{notice}</p>}

      <section className="hotel-booking-card">
        <h2>Manage rooms</h2>
        <form className="hotel-room-form" onSubmit={createRoom}>
          <input required maxLength="30" placeholder="Room number" value={roomForm.number} onChange={(event) => setRoomForm({ ...roomForm, number: event.target.value })} />
          <input required minLength="2" maxLength="80" placeholder="Room category" value={roomForm.category} onChange={(event) => setRoomForm({ ...roomForm, category: event.target.value })} />
          <input required type="number" min="1" max="100" step="1" placeholder="Guest capacity" value={roomForm.capacity} onChange={(event) => setRoomForm({ ...roomForm, capacity: event.target.value })} />
          <input required type="number" min="0" step="0.01" placeholder="Nightly rate" value={roomForm.nightlyRate} onChange={(event) => setRoomForm({ ...roomForm, nightlyRate: event.target.value })} />
          <div className="hotel-room-services">
            <h3>Additional services</h3>
            <div>
              <input aria-label="Service name" placeholder="Service name" value={serviceDraft.name} onChange={(event) => setServiceDraft({ ...serviceDraft, name: event.target.value })} />
              <input aria-label="Service price" type="number" min="0" step="0.01" placeholder="Price" value={serviceDraft.amount} onChange={(event) => setServiceDraft({ ...serviceDraft, amount: event.target.value })} />
              <button type="button" className="hotel-secondary-action" onClick={addService}>
                <i className="fa-solid fa-plus" aria-hidden="true" /> Add service
              </button>
            </div>
            {roomForm.services.map((service, index) => (
              <span key={service.id}>{service.name} · {Number(service.amount).toFixed(2)}<button type="button" aria-label={`Remove ${service.name}`} onClick={() => setRoomForm((current) => ({ ...current, services: current.services.filter((_, currentIndex) => currentIndex !== index) }))}>×</button></span>
            ))}
          </div>
          <div className="hotel-room-form-actions">
            <button type="submit">{editingRoomId ? 'Save room' : 'Add room'}</button>
            {editingRoomId && <button type="button" className="secondary-button" onClick={() => { setEditingRoomId(''); setRoomForm(emptyRoom()); }}>Cancel edit</button>}
          </div>
        </form>
        <div className="hotel-room-list">
          {rooms.map((room) => (
            <article key={room.id}>
              <div><strong>Room {room.number} · {room.category}</strong><small>Capacity {room.capacity} · {Number(room.nightlyRate).toFixed(2)} / night · {room.status}</small></div>
              <button type="button" className="secondary-button" onClick={() => {
                setRoomForm({ ...room, capacity: String(room.capacity), nightlyRate: String(room.nightlyRate) });
                setEditingRoomId(room.id);
              }}>Edit</button>
              <button type="button" className="secondary-button" onClick={() => updateRoomStatus(room, room.status === 'inactive' ? 'active' : 'inactive')}>
                {room.status === 'inactive' ? 'Activate' : 'Deactivate'}
              </button>
            </article>
          ))}
          {!loading && rooms.length === 0 && <p className="empty-state">No rooms have been added.</p>}
        </div>
      </section>

      <section className="hotel-booking-card">
        <h2>Create reservation</h2>
        <form className="hotel-reservation-form" onSubmit={createBooking}>
          <label>Customer<Select loading={loading} required value={form.customerId} onChange={(event) => setForm({ ...form, customerId: event.target.value })}>
            <option value="">Select customer</option>{customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}</option>)}
          </Select></label>
          <label>Check-in<input required type="date" value={form.checkIn} onChange={(event) => setForm({ ...form, checkIn: event.target.value })} /></label>
          <label>Check-out<input required type="date" value={form.checkOut} onChange={(event) => setForm({ ...form, checkOut: event.target.value })} /></label>
          <label>Guests<input required type="number" min="1" max="100" step="1" value={form.guests} onChange={(event) => setForm({ ...form, guests: event.target.value })} /></label>
          <label>Available room<Select loading={loading} required value={form.roomId} onChange={(event) => setForm({ ...form, roomId: event.target.value, serviceIds: [] })}>
            <option value="">Select available room</option>{availableRooms.filter((room) => room.status !== 'inactive').map((room) => <option value={room.id} key={room.id}>Room {room.number} · {room.category} · {Number(room.nightlyRate).toFixed(2)} / night</option>)}
          </Select></label>
          {selectedRoom?.services?.length > 0 && <fieldset className="hotel-service-picker">
            <legend>Additional services</legend>
            {selectedRoom.services.map((service) => (
              <label key={service.id}>
                <input type="checkbox" checked={form.serviceIds.includes(service.id)} onChange={(event) => setForm((current) => ({
                  ...current,
                  serviceIds: event.target.checked
                    ? [...current.serviceIds, service.id]
                    : current.serviceIds.filter((id) => id !== service.id)
                }))} />
                {service.name} · {Number(service.amount).toFixed(2)}
              </label>
            ))}
          </fieldset>}
          <label>Discount (%)<input type="number" min="0" max="100" step="0.01" value={form.discountPercent} onChange={(event) => setForm({ ...form, discountPercent: event.target.value })} /></label>
          <label>Tax rate<Select loading={loading} value={form.taxRateId} onChange={(event) => setForm({ ...form, taxRateId: event.target.value })}>
            <option value="">Default tax</option>{taxSettings.rates.filter((rate) => rate.active !== false).map((rate) => <option value={rate.id} key={rate.id}>{rate.name} · {Number(rate.rate).toFixed(2)}%</option>)}
          </Select></label>
          <button type="submit" className="hotel-primary-action" disabled={saving}>
            <i className="fa-solid fa-calendar-check" aria-hidden="true" />
            {saving ? 'Saving reservation…' : 'Confirm reservation'}
          </button>
        </form>
      </section>

      <section className="hotel-booking-card">
        <div className="hotel-booking-heading"><h2>Reservations</h2><Link to={`/tenants/${tenantId}/invoices?view=invoices`}>Open invoices</Link></div>
        {loading && <p className="customer-loading">Loading reservations…</p>}
        <div className="hotel-booking-list">
          {bookings.map((booking) => (
            <article key={booking.id}>
              <div>
                <strong>Room {booking.roomNumber} · {booking.roomCategory}</strong>
                <small>{booking.customerName} · {booking.checkIn} → {booking.checkOut} · {booking.guests} guests</small>
                <small>{booking.pricingSnapshot?.nights} nights · Total {Number(booking.total).toFixed(2)} · {booking.status}</small>
              </div>
              <div className="hotel-booking-actions">
                {booking.status === 'confirmed' && <button type="button" onClick={() => updateBookingStatus(booking.id, 'checked_in')}>Check in</button>}
                {booking.status === 'confirmed' && <button type="button" className="secondary-button" onClick={() => updateBookingStatus(booking.id, 'cancelled')}>Cancel</button>}
                {booking.status === 'checked_in' && <button type="button" onClick={() => updateBookingStatus(booking.id, 'checked_out')}>Check out &amp; bill</button>}
                {booking.invoiceId && <Link to={`/tenants/${tenantId}/invoices?view=invoices`}>Invoice created</Link>}
              </div>
            </article>
          ))}
          {!loading && bookings.length === 0 && <p className="empty-state">No reservations yet.</p>}
        </div>
      </section>
    </main>
  );
}
