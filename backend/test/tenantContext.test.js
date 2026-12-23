import assert from 'node:assert/strict';
import test from 'node:test';
import { tenantContext } from '../src/middleware/tenantContext.js';

function runMiddleware(request) {
  let status;
  let body;
  const response = {
    status(code) {
      status = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    }
  };

  let nextCalled = false;
  tenantContext(request, response, () => {
    nextCalled = true;
  });
  return { status, body, nextCalled };
}

test('tenantContext accepts a valid tenant route parameter', () => {
  const result = runMiddleware({ params: { tenantId: 'acme-jewellers' }, get() { return undefined; } });
  assert.equal(result.nextCalled, true);
});

test('tenantContext rejects a missing tenant', () => {
  const result = runMiddleware({ params: {}, get() { return undefined; } });
  assert.equal(result.status, 400);
  assert.equal(result.body.error.code, 'TENANT_REQUIRED');
});
