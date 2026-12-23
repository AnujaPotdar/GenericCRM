import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';

test('business registration validates public submissions before Firebase provisioning', async () => {
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/business-registration-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ businessName: 'Incomplete Request' })
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.error.code, 'INVALID_OWNER_NAME');
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('registration review and decision endpoints require a Firebase bearer token', async () => {
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const { port } = server.address();
    const responses = await Promise.all([
      fetch(`http://127.0.0.1:${port}/api/v1/platform/registration-requests`),
      fetch(`http://127.0.0.1:${port}/api/v1/platform/registration-requests/request-1/approve`, { method: 'PATCH' }),
      fetch(`http://127.0.0.1:${port}/api/v1/platform/registration-requests/request-1/reject`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Incomplete request' })
      }),
      fetch(`http://127.0.0.1:${port}/api/v1/platform/tenants/workspace-1`, { method: 'DELETE' })
    ]);

    assert.deepEqual(responses.map((response) => response.status), [401, 401, 401, 401]);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
