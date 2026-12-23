import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { APPOINTMENT_DURATION_MINUTES, validateBookingSlot } from './clinicSchedule';
import { withTransaction } from '../db/pool';
import { AppError } from '../utils/errors';
import { normalizedPhonesMatch } from '../utils/phone';
import { formatClinicIso } from '../utils/timezone';
import { CLINIC_TIMEZONE } from '../config/env';

export interface SerializedService {
  id: number;
  slug: string;
  name: string;
  description: string;
  price_inr: number;
  currency: 'INR';
  duration_minutes: number;
}

export interface SerializedBooking {
  id: number;
  status: 'confirmed' | 'cancelled';
  patient_name: string;
  patient_phone: string;
  service: {
    id: number;
    slug: string;
    name: string;
    price_inr: number;
    currency: 'INR';
    duration_minutes: number;
  };
  slot_start: string;
  slot_end: string;
  timezone: typeof CLINIC_TIMEZONE;
  created_at: string;
  cancelled_at: string | null;
}

interface BookingRow {
  id: string;
  status: 'confirmed' | 'cancelled';
  patient_name: string;
  patient_phone: string;
  slot_start: Date;
  slot_end: Date;
  created_at: Date;
  cancelled_at: Date | null;
  service_id: string;
  service_slug: string;
  service_name: string;
  service_price_inr: string;
}

interface ServiceRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  price_inr: string;
}

function serializeService(row: ServiceRow): SerializedService {
  return {
    id: Number(row.id),
    slug: row.slug,
    name: row.name,
    description: row.description,
    price_inr: Number(row.price_inr),
    currency: 'INR',
    duration_minutes: APPOINTMENT_DURATION_MINUTES,
  };
}

function serializeBooking(row: BookingRow): SerializedBooking {
  return {
    id: Number(row.id),
    status: row.status,
    patient_name: row.patient_name,
    patient_phone: row.patient_phone,
    service: {
      id: Number(row.service_id),
      slug: row.service_slug,
      name: row.service_name,
      price_inr: Number(row.service_price_inr),
      currency: 'INR',
      duration_minutes: APPOINTMENT_DURATION_MINUTES,
    },
    slot_start: formatClinicIso(row.slot_start),
    slot_end: formatClinicIso(row.slot_end),
    timezone: CLINIC_TIMEZONE,
    created_at: formatClinicIso(row.created_at),
    cancelled_at: row.cancelled_at ? formatClinicIso(row.cancelled_at) : null,
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}

function computeBookingRequestHash(params: {
  name: string;
  phone: string;
  service: string;
  slotStartIso: string;
}): string {
  const canonical = JSON.stringify({
    name: params.name.trim().toLowerCase(),
    phone: params.phone,
    service: params.service.trim().toLowerCase(),
    slotStartIso: params.slotStartIso,
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

async function findActiveService(
  client: PoolClient,
  serviceInput: string,
): Promise<ServiceRow | null> {
  const result = await client.query<ServiceRow>(
    `
    SELECT id, slug, name, description, price_inr
    FROM services
    WHERE is_active = TRUE
      AND (lower(slug) = lower($1) OR lower(name) = lower($1))
    LIMIT 1
    `,
    [serviceInput],
  );
  return result.rows[0] ?? null;
}

async function findConfirmedBookingBySlot(
  client: PoolClient,
  slotStart: Date,
): Promise<BookingRow | null> {
  const result = await client.query<BookingRow>(
    `
    SELECT
      b.id,
      b.status,
      b.patient_name,
      b.patient_phone,
      b.slot_start,
      b.slot_end,
      b.created_at,
      b.cancelled_at,
      s.id AS service_id,
      s.slug AS service_slug,
      s.name AS service_name,
      s.price_inr AS service_price_inr
    FROM bookings b
    JOIN services s ON s.id = b.service_id
    WHERE b.slot_start = $1
      AND b.status = 'confirmed'
    LIMIT 1
    `,
    [slotStart],
  );
  return result.rows[0] ?? null;
}

export async function listActiveServices(pool: Pool): Promise<SerializedService[]> {
  const result = await pool.query<ServiceRow>(
    `
    SELECT id, slug, name, description, price_inr
    FROM services
    WHERE is_active = TRUE
    ORDER BY id ASC
    `,
  );
  return result.rows.map(serializeService);
}

export async function listBookedSlotStarts(
  pool: Pool,
  dayStart: Date,
  dayEnd: Date,
): Promise<Date[]> {
  const result = await pool.query<{ slot_start: Date }>(
    `
    SELECT slot_start
    FROM bookings
    WHERE status = 'confirmed'
      AND slot_start >= $1
      AND slot_start < $2
    ORDER BY slot_start ASC
    `,
    [dayStart, dayEnd],
  );
  return result.rows.map((row) => row.slot_start);
}

export interface CreateBookingParams {
  name: string;
  phone: string;
  service: string;
  slot: string;
  idempotencyKey?: string;
  now?: Date;
}

export interface CreateBookingResult {
  statusCode: 200 | 201;
  replayed: boolean;
  body: {
    booking: SerializedBooking;
  };
}

export async function createBooking(
  pool: Pool,
  params: CreateBookingParams,
): Promise<CreateBookingResult> {
  const validatedSlot = validateBookingSlot(params.slot, params.now);
  const requestHash = computeBookingRequestHash({
    name: params.name,
    phone: params.phone,
    service: params.service,
    slotStartIso: validatedSlot.slotStartIso,
  });

  return withTransaction(pool, async (client) => {
    if (params.idempotencyKey) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        params.idempotencyKey,
      ]);

      const existingKey = await client.query<{
        request_hash: string;
        response_body: { booking: SerializedBooking };
      }>(
        `
        SELECT request_hash, response_body
        FROM idempotency_keys
        WHERE idempotency_key = $1
        LIMIT 1
        `,
        [params.idempotencyKey],
      );

      const saved = existingKey.rows[0];
      if (saved) {
        if (saved.request_hash !== requestHash) {
          throw AppError.conflict(
            'IDEMPOTENCY_KEY_CONFLICT',
            'Idempotency-Key was already used for a different booking request.',
          );
        }
        return {
          statusCode: 200,
          replayed: true,
          body: saved.response_body,
        };
      }
    }

    const service = await findActiveService(client, params.service);
    if (!service) {
      throw AppError.badRequest(
        'INVALID_SERVICE',
        `Unknown or inactive dental service "${params.service}".`,
      );
    }

    await client.query('SAVEPOINT before_booking_insert');
    try {
      const inserted = await client.query<{
        id: string;
        status: 'confirmed';
        patient_name: string;
        patient_phone: string;
        slot_start: Date;
        slot_end: Date;
        created_at: Date;
        cancelled_at: Date | null;
      }>(
        `
        INSERT INTO bookings (
          service_id,
          patient_name,
          patient_phone,
          slot_start,
          slot_end,
          status
        )
        VALUES ($1, $2, $3, $4, $5, 'confirmed')
        RETURNING
          id,
          status,
          patient_name,
          patient_phone,
          slot_start,
          slot_end,
          created_at,
          cancelled_at
        `,
        [
          service.id,
          params.name,
          params.phone,
          validatedSlot.slotStart,
          validatedSlot.slotEnd,
        ],
      );
      await client.query('RELEASE SAVEPOINT before_booking_insert');

      const row = inserted.rows[0]!;
      const serialized = serializeBooking({
        ...row,
        service_id: service.id,
        service_slug: service.slug,
        service_name: service.name,
        service_price_inr: service.price_inr,
      });

      const responseBody = { booking: serialized };

      if (params.idempotencyKey) {
        await client.query(
          `
          INSERT INTO idempotency_keys (
            idempotency_key,
            request_hash,
            booking_id,
            response_status,
            response_body
          )
          VALUES ($1, $2, $3, $4, $5)
          `,
          [
            params.idempotencyKey,
            requestHash,
            row.id,
            201,
            JSON.stringify(responseBody),
          ],
        );
      }

      return {
        statusCode: 201,
        replayed: false,
        body: responseBody,
      };
    } catch (error) {
      if (!isPgUniqueViolation(error)) {
        throw error;
      }

      await client.query('ROLLBACK TO SAVEPOINT before_booking_insert');

      const existing = await findConfirmedBookingBySlot(client, validatedSlot.slotStart);
      const isNaturalRetry =
        !params.idempotencyKey &&
        existing !== null &&
        existing.service_id === service.id &&
        normalizedPhonesMatch(existing.patient_phone, params.phone) &&
        existing.patient_name.trim().toLowerCase() === params.name.trim().toLowerCase();

      if (isNaturalRetry && existing) {
        return {
          statusCode: 200,
          replayed: true,
          body: { booking: serializeBooking(existing) },
        };
      }

      throw AppError.conflict(
        'SLOT_ALREADY_BOOKED',
        `Slot ${validatedSlot.slotStartIso} is already booked.`,
      );
    }
  });
}

export async function cancelBooking(
  pool: Pool,
  bookingId: string,
  normalizedPhone: string,
): Promise<{ booking: SerializedBooking; alreadyCancelled: boolean }> {
  return withTransaction(pool, async (client) => {
    const existingResult = await client.query<BookingRow>(
      `
      SELECT
        b.id,
        b.status,
        b.patient_name,
        b.patient_phone,
        b.slot_start,
        b.slot_end,
        b.created_at,
        b.cancelled_at,
        s.id AS service_id,
        s.slug AS service_slug,
        s.name AS service_name,
        s.price_inr AS service_price_inr
      FROM bookings b
      JOIN services s ON s.id = b.service_id
      WHERE b.id = $1
      FOR UPDATE OF b
      `,
      [bookingId],
    );

    const existing = existingResult.rows[0];
    if (!existing) {
      throw AppError.notFound('BOOKING_NOT_FOUND', `Booking ${bookingId} was not found.`);
    }

    if (!normalizedPhonesMatch(existing.patient_phone, normalizedPhone)) {
      throw AppError.forbidden(
        'PHONE_MISMATCH',
        'Phone number does not match the booking record.',
      );
    }

    if (existing.status === 'cancelled') {
      return {
        booking: serializeBooking(existing),
        alreadyCancelled: true,
      };
    }

    const updatedResult = await client.query<{
      status: 'cancelled';
      cancelled_at: Date;
    }>(
      `
      UPDATE bookings
      SET status = 'cancelled',
          cancelled_at = NOW()
      WHERE id = $1
      RETURNING status, cancelled_at
      `,
      [bookingId],
    );

    const updated = updatedResult.rows[0]!;
    return {
      booking: serializeBooking({
        ...existing,
        status: updated.status,
        cancelled_at: updated.cancelled_at,
      }),
      alreadyCancelled: false,
    };
  });
}
