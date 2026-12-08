-- Prepaid terms, renewal choice, member cars, guest visits, partner self-edits.

ALTER TABLE memberships
  ADD COLUMN months integer NOT NULL DEFAULT 1 CHECK (months IN (1, 3, 6, 12)),
  -- after a prepaid term ends: false = renew the same term, true = continue month to month
  ADD COLUMN renew_monthly boolean NOT NULL DEFAULT false,
  ADD COLUMN stripe_schedule_id text;

-- one car per member
CREATE TABLE member_cars (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  make           text NOT NULL,
  model          text NOT NULL,
  year           integer NOT NULL CHECK (year BETWEEN 1950 AND 2100),
  engine         text NOT NULL,
  plate          text NOT NULL,
  -- last time the member changed the car themselves (admins' edits do not count)
  self_changed_at timestamptz,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- a Standard member gives one visit a month to a friend
CREATE TABLE guest_passes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  partner_id   uuid NOT NULL REFERENCES partners(id),
  guest_name   text NOT NULL,
  guest_phone  text NOT NULL,
  code         text NOT NULL UNIQUE,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guest_passes_user ON guest_passes(user_id, created_at DESC);

ALTER TABLE redemptions
  ADD COLUMN guest_pass_id uuid REFERENCES guest_passes(id),
  ADD COLUMN guest_name text;

-- discount cuts a partner asked for, waiting for the admin
ALTER TABLE partners ADD COLUMN pending_discounts jsonb;

-- every change to a partner's card: who, what, from, to
CREATE TABLE partner_changes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id  uuid NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id),
  by_admin    boolean NOT NULL DEFAULT false,
  field       text NOT NULL,
  old_value   text,
  new_value   text,
  -- applied: in effect; pending: discount cut waiting for approval; approved / rejected: decided
  status      text NOT NULL CHECK (status IN ('applied', 'pending', 'approved', 'rejected')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_at  timestamptz
);
CREATE INDEX partner_changes_partner ON partner_changes(partner_id, created_at DESC);

-- Premium is hidden: the partners' Premium discount follows Standard until it comes back
UPDATE partners SET discount_premium = GREATEST(discount_premium, discount_standard);
