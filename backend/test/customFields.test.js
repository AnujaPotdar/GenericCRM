import assert from 'node:assert/strict';
import test from 'node:test';
import {
  customFieldModules,
  normalizeCustomFieldValues,
  validateCustomFieldDefinition
} from '../src/modules/customFields.js';

function fakeFirestore(tenantId, definitions) {
  return {
    collection(name) {
      assert.equal(name, 'tenants');
      return {
        doc(actualTenantId) {
          assert.equal(actualTenantId, tenantId);
          return {
            collection(name) {
              assert.equal(name, 'customFieldDefinitions');
              return {
                where(field, operator, value) {
                  assert.equal(field, 'module');
                  assert.equal(operator, '==');
                  return {
                    async get() {
                      return {
                        docs: definitions
                          .filter((definition) => definition.module === value)
                          .map((definition) => ({
                            id: definition.id,
                            data: () => definition
                          }))
                      };
                    }
                  };
                }
              };
            }
          };
        }
      };
    }
  };
}

test('custom fields normalize and validate every supported type for the selected tenant and module', async () => {
  const definitions = [
    { id: 'text', module: 'customers', label: 'Text', type: 'text', required: true, options: [] },
    { id: 'textarea', module: 'customers', label: 'Notes', type: 'textarea', required: false, options: [] },
    { id: 'number', module: 'customers', label: 'Count', type: 'number', required: true, options: [] },
    { id: 'currency', module: 'customers', label: 'Budget', type: 'currency', required: true, options: [] },
    { id: 'date', module: 'customers', label: 'Date', type: 'date', required: true, options: [] },
    { id: 'dropdown', module: 'customers', label: 'Region', type: 'dropdown', required: true, options: ['North', 'South'] },
    { id: 'multiselect', module: 'customers', label: 'Tags', type: 'multiselect', required: true, options: ['A', 'B'] },
    { id: 'checkbox', module: 'customers', label: 'Opt in', type: 'checkbox', required: false, options: [] },
    { id: 'email', module: 'customers', label: 'Email', type: 'email', required: true, options: [] },
    { id: 'phone', module: 'customers', label: 'Phone', type: 'phone', required: true, options: [] },
    { id: 'url', module: 'customers', label: 'Website', type: 'url', required: true, options: [] },
    { id: 'other-module', module: 'deals', label: 'Not customer data', type: 'text', required: true, options: [] },
    { id: 'inactive', module: 'customers', label: 'Inactive', type: 'text', required: true, active: false, options: [] }
  ];
  const values = await normalizeCustomFieldValues(fakeFirestore('tenant-a', definitions), 'tenant-a', 'customers', {
    text: 'Example',
    textarea: 'Long note',
    number: '3',
    currency: 12.5,
    date: '2026-12-25',
    dropdown: 'North',
    multiselect: ['A', 'B'],
    checkbox: false,
    email: 'user@example.com',
    phone: '+1 555 0100',
    url: 'https://example.com'
  });
  assert.equal(values.number, 3);
  assert.equal(values.checkbox, false);
  assert.deepEqual(values.multiselect, ['A', 'B']);
  assert.equal(values.inactive, undefined);
  assert.equal(values['other-module'], undefined);
});

test('custom field validation applies defaults and preserves historical values', async () => {
  const definitions = [
    { id: 'required', module: 'tasks', label: 'Required', type: 'text', required: true, options: [] },
    { id: 'default', module: 'tasks', label: 'Enabled', type: 'checkbox', required: false, defaultValue: false, options: [] },
    { id: 'archived', module: 'tasks', label: 'Archived value', type: 'text', active: false, options: [] }
  ];
  const values = await normalizeCustomFieldValues(
    fakeFirestore('tenant-b', definitions),
    'tenant-b',
    'tasks',
    { required: 'done' },
    { archived: 'Keep me' },
    { applyDefaults: true }
  );
  assert.equal(values.required, 'done');
  assert.equal(values.default, false);
  assert.equal(values.archived, 'Keep me');

  await assert.rejects(
    normalizeCustomFieldValues(fakeFirestore('tenant-b', definitions), 'tenant-b', 'tasks', {}, {}, { applyDefaults: true }),
    { code: 'INVALID_CUSTOM_FIELD_VALUE', status: 400 }
  );
});

test('custom field values reject malformed, unknown, and module-mismatched values', async () => {
  const definitions = [
    { id: 'region', module: 'customers', label: 'Region', type: 'dropdown', required: false, options: ['North'] }
  ];
  const db = fakeFirestore('tenant-a', definitions);
  await assert.rejects(
    normalizeCustomFieldValues(db, 'tenant-a', 'customers', { region: 'West' }),
    { code: 'INVALID_CUSTOM_FIELD_VALUE', status: 400 }
  );
  await assert.rejects(
    normalizeCustomFieldValues(db, 'tenant-a', 'customers', { other: 'value' }),
    { code: 'UNKNOWN_CUSTOM_FIELD', status: 400 }
  );
  assert.equal(customFieldModules.inventory, 'products');
  assert.equal(customFieldModules['supplier-payments'], 'supplierPayments');
});

test('custom field definitions enforce option lists and supported modules', () => {
  assert.deepEqual(validateCustomFieldDefinition({
    label: 'Customer segment',
    module: 'customers',
    type: 'dropdown',
    options: ['Retail', 'Wholesale'],
    defaultValue: 'Retail'
  }).value.options, ['Retail', 'Wholesale']);

  assert.equal(validateCustomFieldDefinition({
    label: 'Bad options',
    module: 'customers',
    type: 'dropdown',
    options: ['Same', 'Same']
  }).error.code, 'INVALID_CUSTOM_FIELD');
  assert.equal(validateCustomFieldDefinition({
    label: 'Invalid module',
    module: 'roles',
    type: 'text'
  }).error.code, 'INVALID_CUSTOM_FIELD');
});
