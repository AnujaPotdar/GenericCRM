export const customFieldModules = Object.freeze({
  customers: 'customers',
  deals: 'deals',
  tasks: 'tasks',
  suppliers: 'suppliers',
  inventory: 'products',
  purchases: 'purchases',
  invoices: 'invoices',
  expenses: 'expenses',
  payments: 'payments',
  'supplier-payments': 'supplierPayments'
});

export const customFieldTypes = Object.freeze([
  'text', 'textarea', 'number', 'currency', 'date', 'dropdown',
  'multiselect', 'checkbox', 'email', 'phone', 'url'
]);

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateValue(definition, value) {
  const isEmpty = value === undefined || value === null || value === '' ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0);
  if (isEmpty) {
    return definition.required ? `${definition.label} is required.` : null;
  }
  switch (definition.type) {
    case 'text':
    case 'textarea':
      return typeof value === 'string' && value.length <= (definition.type === 'textarea' ? 10000 : 1000)
        ? null : `${definition.label} must be text within the allowed length.`;
    case 'phone':
      return typeof value === 'string' && value.length <= 40 && /^[+0-9().\-\s]+$/.test(value) && value.replace(/\D/g, '').length >= 3
        ? null : `${definition.label} must be a valid phone number.`;
    case 'email':
      return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
        ? null : `${definition.label} must be a valid email address.`;
    case 'url': {
      if (typeof value !== 'string' || value.length > 2000) return `${definition.label} must be a valid URL.`;
      try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) ? null : `${definition.label} must use HTTP or HTTPS.`;
      } catch {
        return `${definition.label} must be a valid URL.`;
      }
    }
    case 'number':
    case 'currency':
      return (typeof value === 'number' && Number.isFinite(value)) ||
        (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
        ? null : `${definition.label} must be a valid number.`;
    case 'date':
      return isValidDate(value) ? null : `${definition.label} must be a valid date.`;
    case 'dropdown':
      return typeof value === 'string' && definition.options.includes(value)
        ? null : `${definition.label} must match one of its configured options.`;
    case 'multiselect':
      return Array.isArray(value) && value.length <= definition.options.length &&
        value.every((option) => definition.options.includes(option))
        ? null : `${definition.label} contains an invalid option.`;
    case 'checkbox':
      return typeof value === 'boolean' && (!definition.required || value)
        ? null : definition.required
          ? `${definition.label} must be checked.`
          : `${definition.label} must be checked or unchecked.`;
    default:
      return `${definition.label} uses an unsupported field type.`;
  }
}

export function validateCustomFieldDefinition(input, existing = {}) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const label = typeof body.label === 'string' ? body.label.trim() : existing.label || '';
  const module = body.module || existing.module;
  const type = body.type || existing.type;
  const options = body.options === undefined ? existing.options || [] : body.options;
  if ((existing.module && module !== existing.module) ||
      label.length < 2 || label.length > 80 || !Object.prototype.hasOwnProperty.call(customFieldModules, module) ||
      !customFieldTypes.includes(type) || !Array.isArray(options) || options.length > 100 ||
      options.some((option) => typeof option !== 'string' || option.trim().length === 0 || option.length > 100) ||
      (['dropdown', 'multiselect'].includes(type) && options.length < 1) ||
      new Set(options.map((option) => option.trim())).size !== options.length ||
      (body.required !== undefined && typeof body.required !== 'boolean') ||
      (body.active !== undefined && typeof body.active !== 'boolean') ||
      (body.placeholder !== undefined && typeof body.placeholder !== 'string')) {
    return { error: { code: 'INVALID_CUSTOM_FIELD', message: 'Provide a field name, supported module and type, with valid unique options for selection fields.' } };
  }
  const definition = {
    ...existing,
    label,
    module,
    type,
    required: body.required === undefined ? Boolean(existing.required) : body.required === true,
    placeholder: body.placeholder === undefined ? existing.placeholder || '' : typeof body.placeholder === 'string' ? body.placeholder.trim().slice(0, 200) : '',
    defaultValue: body.defaultValue === undefined ? existing.defaultValue ?? null : body.defaultValue,
    options: options.map((option) => option.trim()),
    active: body.active === undefined ? existing.active !== false : body.active === true
  };
  if (definition.required && definition.type === 'checkbox' && definition.defaultValue === false) {
    return { error: { code: 'INVALID_CUSTOM_FIELD_DEFAULT', message: `${definition.label} must default to checked when it is required.` } };
  }
  if (definition.defaultValue !== null && definition.defaultValue !== '') {
    const defaultError = validateValue({ ...definition, required: false }, definition.defaultValue);
    if (defaultError) return { error: { code: 'INVALID_CUSTOM_FIELD_DEFAULT', message: defaultError } };
  }
  return { value: definition };
}

export async function normalizeCustomFieldValues(db, tenantId, module, submitted, existing = {}, options = {}) {
  const input = submitted === undefined ? {} : submitted;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    const error = new Error('Custom field values must be an object.');
    error.status = 400;
    error.code = 'INVALID_CUSTOM_FIELD_VALUES';
    throw error;
  }

  const snapshot = await db.collection('tenants').doc(tenantId)
    .collection('customFieldDefinitions').where('module', '==', module).get();
  const definitions = snapshot.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((definition) => definition.active !== false && !definition.deletedAt);
  const definitionsById = new Map(definitions.map((definition) => [definition.id, definition]));
  const values = { ...(existing && typeof existing === 'object' ? existing : {}) };

  for (const [fieldId, value] of Object.entries(input)) {
    const definition = definitionsById.get(fieldId);
    if (!definition) {
      const error = new Error('A custom field is not active for this module.');
      error.status = 400;
      error.code = 'UNKNOWN_CUSTOM_FIELD';
      throw error;
    }
    const message = validateValue(definition, value);
    if (message) {
      const error = new Error(message);
      error.status = 400;
      error.code = 'INVALID_CUSTOM_FIELD_VALUE';
      throw error;
    }
    if (definition.type === 'multiselect' && new Set(value).size !== value.length) {
      const error = new Error(`${definition.label} cannot contain duplicate options.`);
      error.status = 400;
      error.code = 'INVALID_CUSTOM_FIELD_VALUE';
      throw error;
    }
    values[fieldId] = definition.type === 'number' || definition.type === 'currency'
      ? Number(value)
      : value;
  }

  const applyDefaults = options.applyDefaults === true;
  for (const definition of definitions) {
    if (values[definition.id] === undefined && applyDefaults && definition.defaultValue !== undefined && definition.defaultValue !== null && definition.defaultValue !== '') {
      values[definition.id] = definition.defaultValue;
    }
    if (options.validateRequired !== false) {
      const message = validateValue(definition, values[definition.id]);
      if (message) {
        const error = new Error(message);
        error.status = 400;
        error.code = 'INVALID_CUSTOM_FIELD_VALUE';
        throw error;
      }
    }
  }
  return values;
}
