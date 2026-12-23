# Dental Clinic REST API

A REST API for a dental clinic built with **TypeScript**, **Express**, and **PostgreSQL** (Neon-ready), operating consistently in the **`Asia/Kolkata`** (`+05:30`) timezone with fixed **30-minute** appointment slots.

## Features

- **Public health probe:** `GET /health` (no API key required)
- **API key protection:** All clinic endpoints (`/services`, `/slots`, `/bookings`, `/bookings/:id`) require `X-API-Key` verified with constant-time comparison
- **Consistent `Asia/Kolkata` timezone:** All timestamps stored in PostgreSQL as `timestamptz`; clinic date parsing, slot generation, past-date rejection, and `+05:30` formatting handled in the application layer without `SET TIME ZONE` on connect
- **30-minute clinic slots:** Mon–Sat, `09:00–13:00` and `14:00–18:00` IST (16 slots/day; closed Sundays)
- **Double-booking prevention + rebooking cancelled slots:** Enforced by PostgreSQL partial unique index `bookings_active_slot_start_uniq` on `bookings (slot_start) WHERE status = 'confirmed'`
- **Retry-safe bookings:** Supports `Idempotency-Key` header (persisted with advisory locking inside the booking transaction) as well as safe natural retries for identical booking payloads
- **Verified cancellations:** `DELETE /bookings/:id` checks the phone number from the JSON request body (never query string) against the normalized booking phone
- **Isolated test database guard:** Tests strictly use `TEST_DATABASE_URL` and refuse to run if it is missing or matches `DATABASE_URL`

---

## Setup

### 1. Install dependencies

```bash
npm install
```

> **Windows PowerShell note:** If PowerShell blocks `npm.ps1` due to execution policy, use `npm.cmd` (e.g. `npm.cmd install`, `npm.cmd test`).

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

```env
PORT=3000
API_KEY=your-secret-api-key
DATABASE_URL=postgresql://user:password@your-neon-host.neon.tech/dental_clinic?sslmode=require
TEST_DATABASE_URL=postgresql://user:password@your-neon-test-host.neon.tech/dental_clinic_test?sslmode=require
```

### 3. Run migrations & seed data

```bash
npm run db:migrate
npm run db:seed
```

### 4. Start the server

```bash
# Development (watch mode)
npm run dev

# Production build & start
npm run build
npm start
```

---

## API Reference

All clinic endpoints below (except `GET /health`) require header:

```text
X-API-Key: <API_KEY>
```

### `GET /health`
Public liveness check for hosting providers (no API key required).

```json
{
  "status": "ok",
  "timezone": "Asia/Kolkata"
}
```

### `GET /services`
Lists active dental treatments and prices in INR (all appointments are 30 minutes).

```json
{
  "services": [
    {
      "id": 1,
      "slug": "dental-consultation",
      "name": "Dental Consultation & Oral Exam",
      "description": "Comprehensive dental check-up, oral examination, and treatment planning.",
      "price_inr": 500,
      "currency": "INR",
      "duration_minutes": 30
    }
  ]
}
```

### `GET /slots?date=YYYY-MM-DD`
Returns unbooked 30-minute clinic slots in `Asia/Kolkata`. Rejects past dates (`400 PAST_DATE_NOT_ALLOWED`) and omits slots earlier than the current IST time when querying today's date.

```json
{
  "date": "2026-12-25",
  "timezone": "Asia/Kolkata",
  "slot_duration_minutes": 30,
  "is_open": true,
  "slots": [
    {
      "start": "2026-12-25T09:00:00+05:30",
      "end": "2026-12-25T09:30:00+05:30",
      "time": "09:00"
    }
  ]
}
```

### `POST /bookings`
Books a 30-minute appointment slot. Accepts service by `slug` or case-insensitive `name`.

Request headers:
- `X-API-Key: <API_KEY>` (required)
- `Idempotency-Key: <unique-request-key>` (optional, recommended for client retries)

Request body:

```json
{
  "name": "Asha Rao",
  "phone": "+919876543210",
  "service": "scaling-polishing",
  "slot": "2026-12-25T10:00:00+05:30"
}
```

Responses:
- `201 Created`: Booking confirmed
- `200 OK` (with `Idempotent-Replay: true` header): Safe retry returning the existing booking
- `400 Bad Request`: Validation error, past date/slot, closed clinic day/hours, or unknown service
- `409 Conflict`: Slot already booked (`SLOT_ALREADY_BOOKED`) or `Idempotency-Key` reused with a different payload (`IDEMPOTENCY_KEY_CONFLICT`)

### `DELETE /bookings/:id`
Cancels an appointment only if the phone number in the JSON body matches the booking's phone number. Cancelled slots become available for rebooking immediately.

Request body (phone is **not** accepted in the query string):

```json
{
  "phone": "+919876543210"
}
```

Responses:
- `200 OK`: Booking cancelled (safe to retry; returns `already_cancelled: true` if already cancelled)
- `400 Bad Request`: Missing/invalid ID or phone, or phone supplied in query string
- `403 Forbidden`: Phone number does not match (`PHONE_MISMATCH`)
- `404 Not Found`: Booking not found

---

## Testing

```bash
# Run TypeScript type check
npm run typecheck

# Run unit tests only (no database required)
npm run test:unit

# Run full test suite (requires TEST_DATABASE_URL in .env; refuses if equal to DATABASE_URL)
npm test
```
