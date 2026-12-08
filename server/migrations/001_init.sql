CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone               text NOT NULL UNIQUE,
  name                text,
  email               text,
  lang                text NOT NULL DEFAULT 'en',
  is_admin            boolean NOT NULL DEFAULT false,
  blocked             boolean NOT NULL DEFAULT false,
  -- printed on the member card, said over the phone: PP-123456
  member_no           text NOT NULL UNIQUE,
  city                text,
  stripe_customer_id  text UNIQUE,
  terms_accepted_at   timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE otp_codes (
  phone       text PRIMARY KEY,
  code_hash   text NOT NULL,
  expires_at  timestamptz NOT NULL,
  attempts    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- one membership per person, mirrored from the Stripe subscription
CREATE TABLE memberships (
  user_id                 uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan                    text NOT NULL CHECK (plan IN ('basic', 'standard', 'premium')),
  -- Stripe subscription statuses: active, trialing, past_due, canceled, unpaid, incomplete, incomplete_expired, paused
  status                  text NOT NULL,
  stripe_subscription_id  text UNIQUE,
  current_period_end      timestamptz,
  cancel_at_period_end    boolean NOT NULL DEFAULT false,
  started_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE partners (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug               text NOT NULL UNIQUE,
  name               text NOT NULL,
  category           text NOT NULL,
  city               text NOT NULL,
  address            text,
  phone              text,
  email              text,
  website            text,
  -- what the partner does, as they describe it (any language)
  description        text,
  -- languages spoken at the shop: en, uk, ru, fr, …
  languages          text[] NOT NULL DEFAULT '{}',
  discount_basic     integer NOT NULL DEFAULT 0 CHECK (discount_basic BETWEEN 0 AND 100),
  discount_standard  integer NOT NULL DEFAULT 0 CHECK (discount_standard BETWEEN 0 AND 100),
  discount_premium   integer NOT NULL DEFAULT 0 CHECK (discount_premium BETWEEN 0 AND 100),
  -- conditions of the discount: "labour only", "not with other offers", …
  terms              text,
  -- pending: application, not shown; active: in the catalog; paused: hidden
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'paused', 'rejected')),
  -- from the application form
  contact_name       text,
  contact_phone      text,
  message            text,
  is_demo            boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  approved_at        timestamptz
);
CREATE INDEX partners_status_city ON partners(status, city);

-- people who can check member cards for a partner (owner, front desk)
CREATE TABLE partner_staff (
  partner_id  uuid NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (partner_id, user_id)
);

-- a member used their discount at a partner
CREATE TABLE redemptions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id    uuid NOT NULL REFERENCES partners(id),
  user_id       uuid NOT NULL REFERENCES users(id),
  plan          text NOT NULL,
  discount_pct  integer NOT NULL,
  -- bill before the discount, if the partner entered it
  amount_cents  integer CHECK (amount_cents IS NULL OR amount_cents >= 0),
  saved_cents   integer,
  note          text,
  recorded_by   uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX redemptions_partner ON redemptions(partner_id, created_at DESC);
CREATE INDEX redemptions_user ON redemptions(user_id, created_at DESC);

-- "I need help": tow, boost, fuel, tire, lockout, or a question (insurance, buying a car)
CREATE TABLE help_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid REFERENCES users(id),
  name        text NOT NULL,
  phone       text NOT NULL,
  kind        text NOT NULL,
  location    text,
  note        text,
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'done', 'cancelled')),
  partner_id  uuid REFERENCES partners(id),
  admin_note  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX help_requests_status ON help_requests(status, created_at DESC);

-- messages from the contact form
CREATE TABLE contact_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  contact     text NOT NULL,
  message     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Stripe sends an event more than once at times
CREATE TABLE stripe_events (
  id          text PRIMARY KEY,
  type        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
