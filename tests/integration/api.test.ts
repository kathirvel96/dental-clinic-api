import type { Express } from 'express';
import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { runMigrations } from '../../src/db/migrate';
import { seedServices } from '../../src/db/seed';
import { createTestPoolFromEnv } from './testDb';

const TEST_API_KEY = 'integration-test-api-key';
// Thursday, 2026-12-24 11:15:00 Asia/Kolkata
const FIXED_NOW = new Date('2026-12-24T11:15:00+05:30');

describe('Dental Clinic API (PostgreSQL integration)', () => {
  let pool: Pool;
  let app: Express;

  beforeAll(async () => {
    pool = createTestPoolFromEnv();
    await runMigrations(pool);
    await seedServices(pool);
    app = createApp({
      pool,
      apiKey: TEST_API_KEY,
      now: () => FIXED_NOW,
    });
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE TABLE idempotency_keys, bookings RESTART IDENTITY;');
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('allows GET /health without API key and enforces API key on clinic endpoints', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok', timezone: 'Asia/Kolkata' });

    const unauth = await request(app).get('/services');
    expect(unauth.status).toBe(401);
    expect(unauth.body.error.code).toBe('UNAUTHORIZED');
  });

  it('lists seeded dental services with INR prices and 30-minute appointments', async () => {
    const res = await request(app)
      .get('/services')
      .set('X-API-Key', TEST_API_KEY);

    expect(res.status).toBe(200);
    expect(res.body.services).toHaveLength(8);
    expect(res.body.services[0]).toMatchObject({
      slug: 'dental-consultation',
      price_inr: 500,
      currency: 'INR',
      duration_minutes: 30,
    });
  });

  it('returns free slots in Asia/Kolkata, excludes past slots today, handles Sundays, and rejects past dates', async () => {
    const pastDate = await request(app)
      .get('/slots?date=2026-12-23')
      .set('X-API-Key', TEST_API_KEY);
    expect(pastDate.status).toBe(400);
    expect(pastDate.body.error.code).toBe('PAST_DATE_NOT_ALLOWED');

    const todaySlots = await request(app)
      .get('/slots?date=2026-12-24')
      .set('X-API-Key', TEST_API_KEY);
    expect(todaySlots.status).toBe(200);
    expect(todaySlots.body.timezone).toBe('Asia/Kolkata');
    expect(todaySlots.body.is_open).toBe(true);
    // Remaining today after 11:15 IST: 11:30, 12:00, 12:30 (3) + 14:00..17:30 (8) = 11
    expect(todaySlots.body.slots).toHaveLength(11);
    expect(todaySlots.body.slots[0]).toEqual({
      start: '2026-12-24T11:30:00+05:30',
      end: '2026-12-24T12:00:00+05:30',
      time: '11:30',
    });

    const sundaySlots = await request(app)
      .get('/slots?date=2026-12-27')
      .set('X-API-Key', TEST_API_KEY);
    expect(sundaySlots.status).toBe(200);
    expect(sundaySlots.body.is_open).toBe(false);
    expect(sundaySlots.body.slots).toEqual([]);
  });

  it('books a slot, hides it from /slots, and rejects past/invalid bookings', async () => {
    const badPast = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .send({
        name: 'Asha Rao',
        phone: '9876543210',
        service: 'scaling-polishing',
        slot: '2026-12-24T10:00:00+05:30',
      });
    expect(badPast.status).toBe(400);
    expect(badPast.body.error.code).toBe('PAST_SLOT_NOT_ALLOWED');

    const badService = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .send({
        name: 'Asha Rao',
        phone: '9876543210',
        service: 'nonexistent-service',
        slot: '2026-12-25T10:00:00+05:30',
      });
    expect(badService.status).toBe(400);
    expect(badService.body.error.code).toBe('INVALID_SERVICE');

    const created = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .send({
        name: 'Asha Rao',
        phone: '98765 43210',
        service: 'Scaling & Polishing',
        slot: '2026-12-25T10:00:00+05:30',
      });
    expect(created.status).toBe(201);
    expect(created.body.booking).toMatchObject({
      status: 'confirmed',
      patient_name: 'Asha Rao',
      patient_phone: '+919876543210',
      slot_start: '2026-12-25T10:00:00+05:30',
      slot_end: '2026-12-25T10:30:00+05:30',
      timezone: 'Asia/Kolkata',
      service: {
        slug: 'scaling-polishing',
        price_inr: 1200,
        duration_minutes: 30,
      },
    });

    const slotsAfter = await request(app)
      .get('/slots?date=2026-12-25')
      .set('X-API-Key', TEST_API_KEY);
    expect(slotsAfter.status).toBe(200);
    expect(slotsAfter.body.slots).toHaveLength(15);
    expect(
      slotsAfter.body.slots.some(
        (slot: { start: string }) => slot.start === '2026-12-25T10:00:00+05:30',
      ),
    ).toBe(false);
  });

  it('prevents double booking via database constraint even under concurrent requests', async () => {
    const slot = '2026-12-25T15:00:00+05:30';
    const attempts = ['Patient 1', 'Patient 2', 'Patient 3', 'Patient 4', 'Patient 5'].map(
      (name, idx) =>
        request(app)
          .post('/bookings')
          .set('X-API-Key', TEST_API_KEY)
          .send({
            name,
            phone: `987654321${idx}`,
            service: 'dental-consultation',
            slot,
          }),
    );

    const responses = await Promise.all(attempts);
    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(4);
    for (const conflict of conflicts) {
      expect(conflict.body.error.code).toBe('SLOT_ALREADY_BOOKED');
    }

    const dbCount = await pool.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM bookings WHERE slot_start = $1 AND status = 'confirmed'`,
      [new Date(slot)],
    );
    expect(dbCount.rows[0]?.count).toBe('1');
  });

  it('makes retrying the same booking request safe both with and without Idempotency-Key', async () => {
    const payload = {
      name: 'Vikram Nair',
      phone: '9876501234',
      service: 'composite-filling',
      slot: '2026-12-25T16:00:00+05:30',
    };

    // Retry with Idempotency-Key
    const firstWithKey = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .set('Idempotency-Key', 'req-vikram-1600')
      .send(payload);
    expect(firstWithKey.status).toBe(201);

    const retryWithKey = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .set('Idempotency-Key', 'req-vikram-1600')
      .send(payload);
    expect(retryWithKey.status).toBe(200);
    expect(retryWithKey.headers['idempotent-replay']).toBe('true');
    expect(retryWithKey.body.booking.id).toBe(firstWithKey.body.booking.id);

    // Reusing the same Idempotency-Key for a different request fails
    const keyConflict = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .set('Idempotency-Key', 'req-vikram-1600')
      .send({ ...payload, slot: '2026-12-25T16:30:00+05:30' });
    expect(keyConflict.status).toBe(409);
    expect(keyConflict.body.error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    // Retry identical request WITHOUT Idempotency-Key on another slot
    const noKeyPayload = {
      name: 'Meera Krishnan',
      phone: '9811122233',
      service: 'digital-xray',
      slot: '2026-12-25T17:00:00+05:30',
    };
    const firstNoKey = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .send(noKeyPayload);
    expect(firstNoKey.status).toBe(201);

    const retryNoKey = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .send({ ...noKeyPayload, phone: '+91 98111-22233' });
    expect(retryNoKey.status).toBe(200);
    expect(retryNoKey.headers['idempotent-replay']).toBe('true');
    expect(retryNoKey.body.booking.id).toBe(firstNoKey.body.booking.id);

    // Different patient or service on same slot is still rejected
    const differentService = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .send({ ...noKeyPayload, service: 'dental-consultation' });
    expect(differentService.status).toBe(409);
    expect(differentService.body.error.code).toBe('SLOT_ALREADY_BOOKED');
  });

  it('cancels only with matching JSON body phone and allows rebooking the cancelled slot', async () => {
    const slot = '2026-12-26T10:30:00+05:30';
    const created = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .send({
        name: 'Karthik S',
        phone: '+919845012345',
        service: 'root-canal-treatment',
        slot,
      });
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as number;

    // Phone in query string must be rejected
    const queryPhone = await request(app)
      .delete(`/bookings/${bookingId}?phone=9845012345`)
      .set('X-API-Key', TEST_API_KEY);
    expect(queryPhone.status).toBe(400);

    // Wrong phone in JSON body must be rejected
    const wrongPhone = await request(app)
      .delete(`/bookings/${bookingId}`)
      .set('X-API-Key', TEST_API_KEY)
      .send({ phone: '9845099999' });
    expect(wrongPhone.status).toBe(403);
    expect(wrongPhone.body.error.code).toBe('PHONE_MISMATCH');

    // Nonexistent booking returns 404
    const missing = await request(app)
      .delete('/bookings/999999')
      .set('X-API-Key', TEST_API_KEY)
      .send({ phone: '9845012345' });
    expect(missing.status).toBe(404);

    // Matching phone (local 10-digit formatting) cancels cleanly
    const cancelled = await request(app)
      .delete(`/bookings/${bookingId}`)
      .set('X-API-Key', TEST_API_KEY)
      .send({ phone: '98450 12345' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.already_cancelled).toBe(false);
    expect(cancelled.body.booking.status).toBe('cancelled');
    expect(cancelled.body.booking.cancelled_at).toBeTruthy();

    // Repeating cancellation is idempotent
    const repeatCancel = await request(app)
      .delete(`/bookings/${bookingId}`)
      .set('X-API-Key', TEST_API_KEY)
      .send({ phone: '+919845012345' });
    expect(repeatCancel.status).toBe(200);
    expect(repeatCancel.body.already_cancelled).toBe(true);

    // Slot is free again and can be rebooked by another patient
    const rebooked = await request(app)
      .post('/bookings')
      .set('X-API-Key', TEST_API_KEY)
      .send({
        name: 'Divya Menon',
        phone: '9900112233',
        service: 'dental-consultation',
        slot,
      });
    expect(rebooked.status).toBe(201);
    expect(rebooked.body.booking.id).not.toBe(bookingId);
    expect(rebooked.body.booking.status).toBe('confirmed');
  });
});
