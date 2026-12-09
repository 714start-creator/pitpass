-- A member asks a partner for a visit: three days that suit them, morning or afternoon each,
-- and the language they want to be called in. The partner calls back and settles one of them.
CREATE TABLE booking_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  partner_id     uuid NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  -- [{"date":"2026-12-15","part":"am"}, ...] exactly three, different days
  slots          jsonb NOT NULL,
  lang           text NOT NULL,
  note           text,
  -- what the partner sees even if the member changes their car later
  car            text,
  status         text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'declined', 'cancelled')),
  -- index into slots of the agreed one
  chosen         smallint,
  partner_note   text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_requests_partner ON booking_requests(partner_id, created_at DESC);
CREATE INDEX booking_requests_user ON booking_requests(user_id, created_at DESC);
