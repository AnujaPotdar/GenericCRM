import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { requireTenantOwner } from '../middleware/requireTenantOwner.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';
import { resolvePermissions } from '../modules/permissions.js';
import {
  customFieldModules,
  validateCustomFieldDefinition,
  normalizeCustomFieldValues
} from '../modules/customFields.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];
const recordPermissions = Object.freeze({
  customers: 'customers.manage',
  deals: 'deals.manage',
  tasks: 'tasks.manage',
  suppliers: 'suppliers.manage',
  inventory: 'inventory.manage',
  purchases: 'purchases.manage',
  invoices: 'billing.create',
  expenses: 'accounts.post',
  payments: 'billing.post',
  'supplier-payments': 'purchases.manage'
});

function publicField(doc) {
  const field = doc.data();
  return {
    id: doc.id,
    label: field.label,
    module: field.module,
    type: field.type,
    required: Boolean(field.required),
    placeholder: field.placeholder || '',
    defaultValue: field.defaultValue ?? null,
    options: field.options || [],
    active: field.active !== false,
    deletedAt: field.deletedAt || null,
    position: Number(field.position || 0)
  };
}

router.get('/tenants/:tenantId/custom-fields', guarded, asyncHandler(async (req, res) => {
  const module = req.query.module;
  if (!Object.prototype.hasOwnProperty.call(customFieldModules, module)) {
    return res.status(400).json({ error: { code: 'INVALID_CUSTOM_FIELD_MODULE', message: 'Choose a supported custom field module.' } });
  }
  const snapshot = await getFirestore().collection('tenants').doc(req.tenantId)
    .collection('customFieldDefinitions').where('module', '==', module).get();
  const fields = snapshot.docs
    .map(publicField)
    .filter((field) => req.query.includeInactive === 'true' || (field.active !== false && !field.deletedAt))
    .sort((left, right) => Number(left.position || 0) - Number(right.position || 0) || left.label.localeCompare(right.label));
  res.json({ fields });
}));

router.post('/tenants/:tenantId/custom-fields', [...guarded, requireTenantOwner], asyncHandler(async (req, res) => {
  const result = validateCustomFieldDefinition(req.body);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  const definition = {
    ...result.value,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: req.auth.uid,
    updatedBy: req.auth.uid
  };
  const ref = await getFirestore().collection('tenants').doc(req.tenantId)
    .collection('customFieldDefinitions').add(definition);
  res.status(201).json({ field: { id: ref.id, ...definition } });
}));

router.patch('/tenants/:tenantId/custom-fields/:fieldId', [...guarded, requireTenantOwner], asyncHandler(async (req, res) => {
  const ref = getFirestore().collection('tenants').doc(req.tenantId)
    .collection('customFieldDefinitions').doc(req.params.fieldId);
  const snapshot = await ref.get();
  if (!snapshot.exists) {
    return res.status(404).json({ error: { code: 'CUSTOM_FIELD_NOT_FOUND', message: 'Custom field was not found.' } });
  }
  if (snapshot.data().deletedAt) {
    return res.status(409).json({ error: { code: 'CUSTOM_FIELD_ARCHIVED', message: 'Archived custom fields cannot be edited or reactivated.' } });
  }
  const result = validateCustomFieldDefinition(req.body, snapshot.data());
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  const changes = {
    ...result.value,
    updatedAt: serverTimestamp(),
    updatedBy: req.auth.uid
  };
  await ref.set(changes, { merge: true });
  res.json({ field: { id: ref.id, ...snapshot.data(), ...changes } });
}));

router.delete('/tenants/:tenantId/custom-fields/:fieldId', [...guarded, requireTenantOwner], asyncHandler(async (req, res) => {
  const ref = getFirestore().collection('tenants').doc(req.tenantId)
    .collection('customFieldDefinitions').doc(req.params.fieldId);
  const snapshot = await ref.get();
  if (!snapshot.exists) {
    return res.status(404).json({ error: { code: 'CUSTOM_FIELD_NOT_FOUND', message: 'Custom field was not found.' } });
  }
  await ref.set({
    active: false,
    deletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: req.auth.uid
  }, { merge: true });
  res.json({ fieldId: ref.id, active: false });
}));

router.patch('/tenants/:tenantId/custom-fields/:module/:recordId/values', guarded, asyncHandler(async (req, res) => {
  const { module, recordId } = req.params;
  const moduleCollection = customFieldModules[module];
  const recordType = req.query.recordType;
  const collection = module === 'purchases' && recordType === 'purchaseOrders'
    ? 'purchaseOrders'
    : moduleCollection;
  if (!moduleCollection || (recordType && !(module === 'purchases' && recordType === 'purchaseOrders'))) {
    return res.status(400).json({ error: { code: 'INVALID_CUSTOM_FIELD_MODULE', message: 'Choose a supported custom field module.' } });
  }
  const requiredPermission = recordPermissions[module];
  const roleIds = req.membership?.roleIds || [];
  const customRoleSnapshots = await getFirestore().collection('tenants').doc(req.tenantId)
    .collection('roles').get();
  const customRoles = Object.fromEntries(
    customRoleSnapshots.docs.map((doc) => [doc.id, { id: doc.id, ...doc.data() }])
  );
  if (!resolvePermissions(roleIds, customRoles, req.tenant?.categoryId, req.membership?.moduleIds).includes(requiredPermission)) {
    return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'You do not have permission to edit this record.' } });
  }

  const ref = getFirestore().collection('tenants').doc(req.tenantId).collection(collection).doc(recordId);
  const snapshot = await ref.get();
  if (!snapshot.exists) {
    return res.status(404).json({ error: { code: 'RECORD_NOT_FOUND', message: 'The requested record was not found.' } });
  }
  const customFields = await normalizeCustomFieldValues(
    getFirestore(),
    req.tenantId,
    module,
    req.body?.customFields,
    snapshot.data().customFields || {},
    { validateRequired: true }
  );
  await ref.set({ customFields, updatedAt: serverTimestamp(), updatedBy: req.auth.uid }, { merge: true });
  res.json({ recordId, customFields });
}));

export default router;
