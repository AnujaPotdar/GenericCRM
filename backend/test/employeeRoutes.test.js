import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { validateEmployeeInput } from '../src/routes/employeeRoutes.js';

test('employee account input is normalized and validates required fields', () => {
  const result = validateEmployeeInput({
    fullName: ' Ada Lovelace ',
    email: ' ADA@EXAMPLE.COM ',
    password: 'secret123',
    phone: '+1 (555) 010-5555',
    roleId: 'operations',
    details: 'Front office'
  });

  assert.deepEqual(result, {
    value: {
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      emailLower: 'ada@example.com',
      password: 'secret123',
      phone: '+1 (555) 010-5555',
      roleId: 'operations',
      details: 'Front office'
    }
  });
  assert.equal(validateEmployeeInput({ ...result.value, email: 'invalid', phone: 'abc' }).error.code, 'INVALID_EMAIL');
  assert.equal(validateEmployeeInput({ ...result.value, password: 'short' }).error.code, 'INVALID_PASSWORD');
  assert.equal(validateEmployeeInput({ ...result.value, phone: '' }).error.code, 'INVALID_PHONE');
  assert.equal(validateEmployeeInput({ ...result.value, roleId: 'owner' }).error.code, 'INVALID_EMPLOYEE_ROLE');
});

test('employee creation, management, and legacy invitation acceptance require authentication', async () => {
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const { port } = server.address();
    const employeesResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/tenant-1/employees`);
    const createEmployeeResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/tenant-1/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        password: 'secret123',
        phone: '+1 (555) 010-5555',
        roleId: 'operations'
      })
    });
    const acceptResponse = await fetch(`http://127.0.0.1:${port}/api/v1/employee-invitations/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'x'.repeat(43) })
    });

    assert.equal(employeesResponse.status, 401);
    assert.equal(createEmployeeResponse.status, 401);
    assert.equal(acceptResponse.status, 401);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
