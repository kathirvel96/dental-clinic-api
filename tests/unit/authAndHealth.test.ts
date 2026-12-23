import request from 'supertest';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';

const TEST_API_KEY = 'unit-test-secret-key';

// Unused stub pool for tests that do not reach database queries
const unusedPool = {
  query: () => {
    throw new Error('Database should not be queried in unit tests');
  },
  connect: () => {
    throw new Error('Database should not be connected in unit tests');
  },
} as unknown as Pool;

describe('API key auth, public /health, and request error handling', () => {
  const app = createApp({ pool: unusedPool, apiKey: TEST_API_KEY });

  it('serves GET /health without an API key', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ok',
      timezone: 'Asia/Kolkata',
    });
  });

  it('requires X-API-Key on /services, /slots, /bookings, and /bookings/:id', async () => {
    const endpoints = [
      request(app).get('/services'),
      request(app).get('/slots?date=2026-12-24'),
      request(app).post('/bookings').send({}),
      request(app).delete('/bookings/1').send({ phone: '9876543210' }),
    ];

    for (const reqPromise of endpoints) {
      const res = await reqPromise;
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }

    const wrongKey = await request(app)
      .get('/services')
      .set('X-API-Key', 'wrong-key');
    expect(wrongKey.status).toBe(401);
    expect(wrongKey.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns clear JSON error for malformed JSON bodies and unknown routes', async () => {
    const badJson = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .set('Content-Type', 'application/json')
      .send('{"name": "Asha",');
    expect(badJson.status).toBe(400);
    expect(badJson.body.error.code).toBe('INVALID_JSON');

    const unknownRoute = await request(app)
      .get('/nonexistent')
      .set('X-API-Key', TEST_API_KEY);
    expect(unknownRoute.status).toBe(404);
    expect(unknownRoute.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('rejects query-string phone on DELETE /bookings/:id', async () => {
    const res = await request(app)
      .delete('/bookings/1?phone=9876543210')
      .set('X-API-Key', TEST_API_KEY)
      .send({ phone: '9876543210' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toMatch(/JSON request body/i);
  });
});
