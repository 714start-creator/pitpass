// Demo data for the test server (SEED_DEMO=1): invented partners marked "demo", a demo partner account
// and a demo member, so the whole flow can be tried before real partners sign. Never used with live payments.
import type { Ctx } from './ctx.js';
import { maybeOne, one } from './db/db.js';

export const DEMO_PARTNER_PHONE = '+17805550400';
export const DEMO_MEMBER_PHONE = '+17805550100';

const PARTNERS: [string, string, string, string, string[], number, number, number, string][] = [
  // name, category, city, description, languages, basic, standard, premium, terms
  ['Demo Garage North', 'repair', 'Edmonton', 'Brakes, suspension, oil changes, check engine diagnostics.', ['en', 'uk', 'ru'], 10, 15, 15, 'Labour only. Parts at regular price.'],
  ['Demo Tire & Wheel', 'tires', 'Edmonton', 'Seasonal tire swaps, balancing, alignment, storage.', ['en'], 5, 10, 10, 'Not with other promotions.'],
  ['Demo Detail Studio', 'detailing', 'Edmonton', 'Interior and exterior detailing, ceramic coating.', ['en', 'ru'], 10, 20, 20, 'Book 24 hours ahead.'],
  ['Demo Tint Lab', 'tinting', 'St. Albert', 'Window tint, paint protection film, wraps.', ['en', 'uk'], 10, 15, 15, ''],
  ['Demo Roadside 24/7', 'towing', 'Edmonton', 'Towing, battery boosts, fuel delivery, lockouts, pulling out of ditches.', ['en', 'uk', 'ru'], 10, 20, 20, 'Within Edmonton and 40 km around.'],
  ['Demo Driving School', 'driving_school', 'Edmonton', 'Class 5 and 7 lessons, road test preparation, in English, Ukrainian and Russian.', ['en', 'uk', 'ru'], 5, 10, 10, 'Packages of 5 lessons or more.'],
  ['Demo Insurance Brokers', 'insurance', 'Calgary', 'Auto insurance quotes from several insurers, help for newcomers without Canadian history.', ['en', 'uk', 'ru', 'fr'], 5, 10, 10, 'Discount on the broker fee, not on the premium.'],
  ['Demo Body & Paint', 'body', 'Calgary', 'Collision repair, dent removal, paint matching.', ['en'], 10, 15, 15, 'Customer-paid work only (not insurance claims).'],
];

export async function seedDemo(ctx: Ctx) {
  const done = await maybeOne(ctx.db, 'SELECT 1 FROM partners WHERE is_demo LIMIT 1');
  if (done) {
    // demo data from before the new prices: bring the discounts under the new "up to" levels, give the demo member a car
    await ctx.db.query(`UPDATE partners SET discount_basic = LEAST(discount_basic, 10), discount_standard = LEAST(discount_standard, 20), discount_premium = LEAST(discount_standard, 20) WHERE is_demo`);
    await ctx.db.query(`UPDATE partners SET discount_basic = 5 WHERE is_demo AND discount_basic = 0`);
    const m = await maybeOne<{ id: string }>(ctx.db, 'SELECT id FROM users WHERE phone = $1', [DEMO_MEMBER_PHONE]);
    if (m) {
      await ctx.db.query(`INSERT INTO member_cars(user_id, make, model, year, engine, plate) VALUES ($1, 'Toyota', 'RAV4', 2018, '2.5L', 'DEMO 100') ON CONFLICT DO NOTHING`, [m.id]);
      await ctx.db.query(`UPDATE users SET email = coalesce(email, 'demo.member@example.com') WHERE id = $1`, [m.id]);
    }
    return;
  }
  let first: string | null = null;
  for (const [name, category, city, description, langs, b, s, p, terms] of PARTNERS) {
    const slug = `${name}-${city}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const row = await one<{ id: string }>(
      ctx.db,
      `INSERT INTO partners(slug, name, category, city, address, phone, description, languages, discount_basic, discount_standard, discount_premium, terms, status, is_demo, approved_at)
       VALUES ($1, $2, $3, $4, $5, '+17805550199', $6, $7, $8, $9, $10, $11, 'active', true, now()) RETURNING id`,
      [slug, name, category, city, `123 Demo Street, ${city}, AB`, description, langs, b, s, p, terms || null],
    );
    first ??= row.id;
  }
  const staff = await one<{ id: string }>(ctx.db, `INSERT INTO users(phone, name, member_no, terms_accepted_at) VALUES ($1, 'Demo Partner', 'PP-400400', now()) ON CONFLICT (phone) DO UPDATE SET name = users.name RETURNING id`, [DEMO_PARTNER_PHONE]);
  await ctx.db.query('INSERT INTO partner_staff(partner_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [first, staff.id]);
  const member = await one<{ id: string }>(ctx.db, `INSERT INTO users(phone, name, member_no, city, terms_accepted_at) VALUES ($1, 'Demo Member', 'PP-100100', 'Edmonton', now()) ON CONFLICT (phone) DO UPDATE SET name = users.name RETURNING id`, [DEMO_MEMBER_PHONE]);
  await ctx.db.query(
    `INSERT INTO memberships(user_id, plan, status, stripe_subscription_id, current_period_end) VALUES ($1, 'standard', 'active', 'sub_fake_demo', now() + interval '30 days') ON CONFLICT DO NOTHING`,
    [member.id],
  );
  await ctx.db.query(
    `INSERT INTO member_cars(user_id, make, model, year, engine, plate) VALUES ($1, 'Toyota', 'RAV4', 2018, '2.5L', 'DEMO 100') ON CONFLICT DO NOTHING`,
    [member.id],
  );
  await ctx.db.query(`UPDATE users SET email = coalesce(email, 'demo.member@example.com') WHERE id = $1`, [member.id]);
  ctx.log('demo data added');
}

export async function removeDemo(ctx: Ctx) {
  await ctx.db.query('DELETE FROM redemptions WHERE partner_id IN (SELECT id FROM partners WHERE is_demo)');
  await ctx.db.query('UPDATE help_requests SET partner_id = NULL WHERE partner_id IN (SELECT id FROM partners WHERE is_demo)');
  await ctx.db.query('DELETE FROM partners WHERE is_demo');
  await ctx.db.query(`DELETE FROM memberships WHERE stripe_subscription_id LIKE 'sub_fake_%'`);
}
