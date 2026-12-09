-- Every 2 months a Basic member gets one email suggesting Standard (bigger partner discounts).
-- upgrade_reminded_at: when the last one went out; members can switch these emails off.
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS upgrade_reminded_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS offers_opt_out boolean NOT NULL DEFAULT false;
