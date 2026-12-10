-- More than one address per partner; the first one stays on partners (city, address).
ALTER TABLE partners ADD COLUMN IF NOT EXISTS location_label text;
CREATE TABLE IF NOT EXISTS partner_locations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id  uuid NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  position    integer NOT NULL,
  city        text NOT NULL,
  address     text NOT NULL,
  label       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS partner_locations_partner ON partner_locations(partner_id, position);
CREATE INDEX IF NOT EXISTS partner_locations_city ON partner_locations(lower(city));

-- Partner logos: kept apart so lists of partners don't carry the image bytes.
ALTER TABLE partners ADD COLUMN IF NOT EXISTS logo_at timestamptz;
CREATE TABLE IF NOT EXISTS partner_logos (
  partner_id  uuid PRIMARY KEY REFERENCES partners(id) ON DELETE CASCADE,
  mime        text NOT NULL,
  data        bytea NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- which of the partner's addresses a visit request is for (text, as it was when asked)
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS location text;
