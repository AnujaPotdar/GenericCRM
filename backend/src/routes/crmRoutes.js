import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { normalizeCustomFieldValues } from '../modules/customFields.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];
const dealStages = Object.freeze({
  lead: 10,
  qualified: 25,
  proposal: 50,
  negotiation: 75,
  won: 100,
  lost: 0
});
const taskStatuses = new Set(['open', 'in_progress', 'completed', 'cancelled']);
const taskPriorities = new Set(['low', 'normal', 'high']);

function isValidDate(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

router.get('/tenants/:tenantId/deals', guarded, requirePermission('deals.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('deals')
    .orderBy('updatedAt', 'desc').limit(100).get();
  res.json({ deals: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/deals', guarded, requirePermission('deals.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'deals', body.customFields, {}, { applyDefaults: true });
  const title = cleanText(body.title, 160);
  const customerId = cleanText(body.customerId, 128);
  const value = Number(body.value);
  const stage = body.stage || 'lead';
  const expectedCloseDate = body.expectedCloseDate || '';
  if (title.length < 2 || !Number.isFinite(value) || value < 0 ||
      !Object.prototype.hasOwnProperty.call(dealStages, stage) || !isValidDate(expectedCloseDate) ||
      (body.notes !== undefined && typeof body.notes !== 'string')) {
    return res.status(400).json({
      error: { code: 'INVALID_DEAL', message: 'A deal title, non-negative value, valid stage and valid close date are required.' }
    });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const dealRef = tenantRef.collection('deals').doc();
  let createdDeal;
  await db.runTransaction(async (transaction) => {
    let customerName = '';
    if (customerId) {
      const customerSnapshot = await transaction.get(tenantRef.collection('customers').doc(customerId));
      if (!customerSnapshot.exists) {
        const error = new Error('Customer was not found.');
        error.status = 400;
        error.code = 'CUSTOMER_NOT_FOUND';
        throw error;
      }
      customerName = customerSnapshot.data().name || '';
    }

    createdDeal = {
      title,
      customerId,
      customerName,
      value,
      stage,
      probability: dealStages[stage],
      expectedCloseDate,
      notes: cleanText(body.notes, 2000),
      customFields,
      createdBy: req.auth.uid,
      updatedBy: req.auth.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    transaction.set(dealRef, createdDeal);
  });

  res.status(201).json({ deal: { id: dealRef.id, ...createdDeal } });
}));

router.patch('/tenants/:tenantId/deals/:dealId/stage', guarded, requirePermission('deals.manage'), asyncHandler(async (req, res) => {
  const stage = req.body?.stage;
  if (!Object.prototype.hasOwnProperty.call(dealStages, stage)) {
    return res.status(400).json({ error: { code: 'INVALID_DEAL_STAGE', message: 'Choose a supported deal stage.' } });
  }

  const dealRef = getFirestore().collection('tenants').doc(req.tenantId)
    .collection('deals').doc(req.params.dealId);
  await getFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(dealRef);
    if (!snapshot.exists) {
      const error = new Error('Deal was not found.');
      error.status = 404;
      error.code = 'DEAL_NOT_FOUND';
      throw error;
    }
    transaction.set(dealRef, {
      stage,
      probability: dealStages[stage],
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
  });

  res.json({ dealId: req.params.dealId, stage, probability: dealStages[stage] });
}));

router.get('/tenants/:tenantId/tasks', guarded, requirePermission('tasks.view'), asyncHandler(async (req, res) => {
  const snapshot = await getFirestore()
    .collection('tenants').doc(req.tenantId).collection('tasks')
    .orderBy('createdAt', 'desc').limit(100).get();
  res.json({ tasks: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
}));

router.post('/tenants/:tenantId/tasks', guarded, requirePermission('tasks.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const customFields = await normalizeCustomFieldValues(getFirestore(), req.tenantId, 'tasks', body.customFields, {}, { applyDefaults: true });
  const title = cleanText(body.title, 160);
  const customerId = cleanText(body.customerId, 128);
  const dealId = cleanText(body.dealId, 128);
  const dueDate = body.dueDate || '';
  const priority = body.priority || 'normal';
  if (title.length < 2 || !isValidDate(dueDate) || !taskPriorities.has(priority) ||
      (body.description !== undefined && typeof body.description !== 'string')) {
    return res.status(400).json({
      error: { code: 'INVALID_TASK', message: 'Task title, due date and priority must be valid.' }
    });
  }

  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const taskRef = tenantRef.collection('tasks').doc();
  let createdTask;
  await db.runTransaction(async (transaction) => {
    const refs = [];
    if (customerId) refs.push(['customer', tenantRef.collection('customers').doc(customerId)]);
    if (dealId) refs.push(['deal', tenantRef.collection('deals').doc(dealId)]);
    const snapshots = await Promise.all(refs.map(([, ref]) => transaction.get(ref)));
    const linkedRecords = {};
    snapshots.forEach((snapshot, index) => {
      const [type] = refs[index];
      if (!snapshot.exists) {
        const error = new Error(`${type === 'customer' ? 'Customer' : 'Deal'} was not found.`);
        error.status = 400;
        error.code = type === 'customer' ? 'CUSTOMER_NOT_FOUND' : 'DEAL_NOT_FOUND';
        throw error;
      }
      linkedRecords[`${type}Name`] = type === 'customer'
        ? snapshot.data().name || ''
        : snapshot.data().title || '';
    });

    createdTask = {
      title,
      description: cleanText(body.description, 2000),
      customerId,
      customerName: linkedRecords.customerName || '',
      dealId,
      dealTitle: linkedRecords.dealName || '',
      dueDate,
      priority,
      status: 'open',
      customFields,
      assignedTo: req.auth.uid,
      createdBy: req.auth.uid,
      updatedBy: req.auth.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    transaction.set(taskRef, createdTask);
  });

  res.status(201).json({ task: { id: taskRef.id, ...createdTask } });
}));

router.patch('/tenants/:tenantId/tasks/:taskId/status', guarded, requirePermission('tasks.manage'), asyncHandler(async (req, res) => {
  const status = req.body?.status;
  if (!taskStatuses.has(status)) {
    return res.status(400).json({ error: { code: 'INVALID_TASK_STATUS', message: 'Choose a supported task status.' } });
  }

  const taskRef = getFirestore().collection('tenants').doc(req.tenantId)
    .collection('tasks').doc(req.params.taskId);
  await getFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(taskRef);
    if (!snapshot.exists) {
      const error = new Error('Task was not found.');
      error.status = 404;
      error.code = 'TASK_NOT_FOUND';
      throw error;
    }
    transaction.set(taskRef, {
      status,
      completedAt: status === 'completed' ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
      updatedBy: req.auth.uid
    }, { merge: true });
  });

  res.json({ taskId: req.params.taskId, status });
}));

export default router;
