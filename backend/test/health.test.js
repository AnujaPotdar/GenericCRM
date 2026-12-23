import assert from 'node:assert/strict';
import test from 'node:test';
import app, { createApp } from '../src/app.js';

test('default export exposes the Express app for serverless deployment', () => {
  assert.equal(typeof app, 'function');
});

test('GET /api/v1/health returns API status', async () => {
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/health`, {
      headers: { 'If-None-Match': '*' }
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('etag'), null);
    assert.deepEqual(await response.json(), { status: 'ok', service: 'genericcrm-api' });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('CORS allows the IPv4 loopback frontend origin by default', async () => {
  const previousAllowedOrigins = process.env.ALLOWED_ORIGINS;
  const previousNodeEnv = process.env.NODE_ENV;
  delete process.env.ALLOWED_ORIGINS;
  const server = createApp().listen(0);

  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const origin = 'http://127.0.0.1:5173';
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/auth/me`, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization'
      }
    });

    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    if (previousAllowedOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = previousAllowedOrigins;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test('CORS allows local Vite ports in development but not production', async () => {
  const previousAllowedOrigins = process.env.ALLOWED_ORIGINS;
  const previousNodeEnv = process.env.NODE_ENV;
  const origin = 'http://localhost:5181';
  delete process.env.ALLOWED_ORIGINS;
  process.env.NODE_ENV = 'development';

  try {
    async function getAllowedOrigin() {
      const server = createApp().listen(0);
      try {
        await new Promise((resolve) => server.once('listening', resolve));
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/health`, {
          headers: { Origin: origin }
        });
        return response.headers.get('access-control-allow-origin');
      } finally {
        await new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      }
    }

    assert.equal(await getAllowedOrigin(), origin);
    process.env.NODE_ENV = 'production';
    assert.equal(await getAllowedOrigin(), null);
  } finally {
    if (previousAllowedOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = previousAllowedOrigins;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});
