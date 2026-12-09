// Admin: add members by hand, edit their profile, change their plan.
// Two kinds of membership:
//  - paid by card through Stripe: a plan change goes through Stripe (Stripe prorates and charges the card);
//  - set by an admin (paid cash, a gift, a partner's staff...): no Stripe, valid until the date the admin sets.
import { z } from 'zod';
import type { Ctx } from '../ctx.js';
import { isPgCode, maybeOne, one, PgCode } from '../db/db.js';
import { CITIES, LANG_CODES } from '../data.js';
import { PLANS } from '../config.js';
import { bad, conflict, notFound } from '../lib/errors.js';
import { cancelMembership, changePlan, isActive, type MembershipRow } from './membership.js';
import { carSchema, newMemberNo, normalizePhone, setCar } from './users.js';

const city = z.string().trim().max(60).refine((c) => CITIES.some((x) => x.name === c), 'Choose a city from the list');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date as YYYY-MM-DD');

export const adminMemberSchema = z.object({
  phone: z.string().trim().min(7).max(30),
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(120).or(z.literal('')).optional(),
  city: city.or(z.literal('')).optional(),
  lang: z.enum(LANG_CODES).default('en'),
  car: carSchema.optional(),
  /** a membership set by hand: plan and the last day it is valid */
  plan: z.enum(PLANS).optional(),
  until: day.optional(),
});

export const adminProfileSchema = z.object({
  phone: z.string().trim().min(7).max(30).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().max(120).or(z.literal('')).optional(),
  city: city.or(z.literal('')).optional(),
  lang: z.enum(LANG_CODES).optional(),
});

export const adminPlanSchema = z.object({
  /** null ends a hand-set membership now */
  plan: z.enum(PLANS).nullable(),
  until: day.optional(),
});

function phoneOrFail(raw: string) {
  const p = normalizePhone(raw);
  if (!p) throw bad('bad_phone', 'Enter a Canadian mobile number, 10 digits');
  return p;
}

/** Minutes Alberta is ahead of UTC at that moment (negative), from the tz database: never hardcode the offset. */
function albertaOffsetMin(at: Date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Edmonton', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at);
  const g = (k: string) => Number(parts.find((x) => x.type === k)!.value);
  return (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - at.getTime()) / 60000;
}

/** 23:59 of the chosen day in Alberta. */
function endOfDay(d: string, now: Date) {
  const [y, m, dd] = d.split('-').map(Number) as [number, number, number];
  const midnightUtc = Date.UTC(y, m - 1, dd + 1);
  const t = new Date(midnightUtc - albertaOffsetMin(new Date(midnightUtc)) * 60000 - 60000);
  if (t.getTime() <= now.getTime()) throw bad('date_past', 'Choose a date in the future');
  return t.toISOString();
}

export async function adminCreateMember(ctx: Ctx, a: z.infer<typeof adminMemberSchema>) {
  const phone = phoneOrFail(a.phone);
  if (a.plan && !a.until) throw bad('until_required', 'Choose until when the membership is valid');
  const taken = await maybeOne<{ member_no: string }>(ctx.db, 'SELECT member_no FROM users WHERE phone = $1', [phone]);
  if (taken) throw conflict('phone_taken', `This phone already has an account: ${taken.member_no}`);
  let id: string | null = null;
  for (let i = 0; i < 5 && !id; i++) {
    try {
      id = (await one<{ id: string }>(
        ctx.db,
        `INSERT INTO users(phone, name, email, city, lang, member_no) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [phone, a.name, a.email ? a.email.toLowerCase() : null, a.city || null, a.lang, newMemberNo()],
      )).id;
    } catch (e) {
      if (!isPgCode(e, PgCode.uniqueViolation)) throw e;
      if (await maybeOne(ctx.db, 'SELECT 1 FROM users WHERE phone = $1', [phone])) throw conflict('phone_taken', 'This phone already has an account');
    }
  }
  if (!id) throw new Error('could not assign a member number');
  if (a.car) await setCar(ctx, id, a.car, true);
  if (a.plan) await adminSetPlan(ctx, id, { plan: a.plan, until: a.until });
  ctx.log(`admin added member ${phone}`);
  return memberRow(ctx, id);
}

export async function adminUpdateMember(ctx: Ctx, id: string, p: z.infer<typeof adminProfileSchema>) {
  await exists(ctx, id);
  const phone = p.phone ? phoneOrFail(p.phone) : null;
  try {
    await ctx.db.query(
      `UPDATE users SET phone = coalesce($2, phone), name = coalesce($3, name),
         email = CASE WHEN $4::text IS NULL THEN email WHEN $4 = '' THEN NULL ELSE $4 END,
         city = CASE WHEN $5::text IS NULL THEN city WHEN $5 = '' THEN NULL ELSE $5 END,
         lang = coalesce($6, lang)
       WHERE id = $1`,
      [id, phone, p.name ?? null, p.email === undefined ? null : p.email.toLowerCase(), p.city ?? null, p.lang ?? null],
    );
  } catch (e) {
    if (isPgCode(e, PgCode.uniqueViolation)) throw conflict('phone_taken', 'This phone already has another account');
    throw e;
  }
  return memberRow(ctx, id);
}

export async function adminSetPlan(ctx: Ctx, id: string, p: z.infer<typeof adminPlanSchema>) {
  await exists(ctx, id);
  if (p.plan && !ctx.cfg.visiblePlans.includes(p.plan)) throw bad('plan_unavailable', 'This plan is not offered');
  const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [id]);
  const now = ctx.now();
  const viaStripe = Boolean(m?.stripe_subscription_id) && isActive(m, now) && m!.status !== 'canceled';

  if (viaStripe) {
    // the member pays by card: Stripe changes the plan and prorates; the paid-until date follows Stripe
    if (p.until) throw bad('stripe_dates', 'This member pays by card: the date follows their Stripe payments');
    if (p.plan === null) await cancelMembership(ctx, id, true);
    else await changePlan(ctx, id, p.plan);
    ctx.log(`admin changed plan via Stripe for ${id}: ${p.plan ?? 'cancel at period end'}`);
    return memberRow(ctx, id);
  }

  if (p.plan === null) {
    await ctx.db.query(`UPDATE memberships SET status = 'canceled', current_period_end = now(), updated_at = now() WHERE user_id = $1`, [id]);
    ctx.log(`admin ended hand-set membership ${id}`);
    return memberRow(ctx, id);
  }
  if (!p.until) throw bad('until_required', 'Choose until when the membership is valid');
  const until = endOfDay(p.until, now);
  await ctx.db.query(
    `INSERT INTO memberships(user_id, plan, status, stripe_subscription_id, current_period_end, cancel_at_period_end, months, renew_monthly, upgrade_reminded_at)
     VALUES ($1, $2, 'active', NULL, $3, false, 1, false, NULL)
     ON CONFLICT (user_id) DO UPDATE SET plan = $2, status = 'active', stripe_subscription_id = NULL, stripe_schedule_id = NULL,
       current_period_end = $3, cancel_at_period_end = false, months = 1, renew_monthly = false, updated_at = now(),
       started_at = CASE WHEN memberships.status IN ('active', 'trialing', 'past_due') AND memberships.current_period_end > now()
                         THEN memberships.started_at ELSE now() END`,
    [id, p.plan, until],
  );
  ctx.log(`admin set membership ${id}: ${p.plan} until ${p.until}`);
  return memberRow(ctx, id);
}

async function exists(ctx: Ctx, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(await maybeOne(ctx.db, 'SELECT 1 FROM users WHERE id = $1', [id]))) throw notFound('No such member');
}

/** Same shape as a row of the admin members list. */
export const MEMBER_SELECT = `SELECT u.id, u.member_no AS "memberNo", u.name, u.phone, u.email, u.city, u.lang, u.created_at AS "createdAt", u.blocked,
       m.plan, m.status, m.current_period_end AS "paidUntil", m.cancel_at_period_end AS "cancelAtPeriodEnd", m.months, m.renew_monthly AS "renewMonthly",
       (m.plan IS NOT NULL AND m.stripe_subscription_id IS NULL) AS manual,
       c.make AS "carMake", c.model AS "carModel", c.year AS "carYear", c.engine AS "carEngine", c.plate AS "carPlate",
       (SELECT count(*)::int FROM redemptions r WHERE r.user_id = u.id) AS visits,
       (SELECT coalesce(sum(saved_cents), 0)::int FROM redemptions r WHERE r.user_id = u.id) AS "savedCents"
     FROM users u LEFT JOIN memberships m ON m.user_id = u.id LEFT JOIN member_cars c ON c.user_id = u.id`;

async function memberRow(ctx: Ctx, id: string) {
  return one(ctx.db, `${MEMBER_SELECT} WHERE u.id = $1`, [id]);
}
