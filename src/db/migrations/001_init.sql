CREATE TABLE IF NOT EXISTS services (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_inr NUMERIC(10, 2) NOT NULL CHECK (price_inr >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bookings (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id BIGINT NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
  patient_name TEXT NOT NULL CHECK (length(btrim(patient_name)) > 0),
  patient_phone TEXT NOT NULL CHECK (length(btrim(patient_phone)) > 0),
  slot_start TIMESTAMPTZ NOT NULL,
  slot_end TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ,
  CONSTRAINT bookings_slot_window_check
    CHECK (slot_end = slot_start + INTERVAL '30 minutes'),
  CONSTRAINT bookings_cancelled_at_consistency
    CHECK (
      (status = 'confirmed' AND cancelled_at IS NULL)
      OR (status = 'cancelled' AND cancelled_at IS NOT NULL)
    )
);

-- Enforces single active booking per 30-minute slot while allowing cancelled slots to be rebooked.
CREATE UNIQUE INDEX IF NOT EXISTS bookings_active_slot_start_uniq
  ON bookings (slot_start)
  WHERE status = 'confirmed';

-- Explicit index for foreign key joins and referential integrity checks.
CREATE INDEX IF NOT EXISTS bookings_service_id_idx
  ON bookings (service_id);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  idempotency_key TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  booking_id BIGINT REFERENCES bookings(id) ON DELETE SET NULL,
  response_status INTEGER NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idempotency_keys_booking_id_idx
  ON idempotency_keys (booking_id);
