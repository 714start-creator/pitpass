// Memberships: checkout, plan changes, cancelling, the Stripe webhook, and the rotating code on the member card.
import { createHmac } from 'node:crypto';
import { PLANS, termPrice, type Plan, type Term } from '../config.js';
import type { Ctx } from '../ctx.js';
import { maybeOne, one } from '../db/db.js';
import { safeEqual } from '../lib/crypto.js';
import { bad, conflict, HttpError, notFound } from '../lib/errors.js';
import type { Sub } from '../providers/billing.js';
import { mailUser } from './notify.js';
import type { UserRow } from './users.js';

export interface MembershipRow {
  user_id: string;
  plan: Plan;
  status: string;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  months: Term;
  renew_monthly: boolean;
  stripe_schedule_id: string | null;
  started_at: string;
  updated_at: string;
}

// past_due: Stripe is still retrying the card; the member keeps the card for that time
const LIVE = new Set(['active', 'trialing', 'past_due']);

/** Is this membership usable right now. */
export function isActive(m: Pick<MembershipRow, 'status' | 'current_period_end'> | null | undefined, now: Date): boolean {
  if (!m || !LIVE.has(m.status)) return false;
  // a day of grace for a renewal webhook that arrives late
  return !m.current_period_end || new Date(m.current_period_end).getTime() + 86400_000 > now.getTime();
}

export function membershipDto(m: MembershipRow, now: Date) {
  return {
    plan: m.plan,
    status: m.status,
    active: isActive(m, now),
    currentPeriodEnd: m.current_period_end,
    cancelAtPeriodEnd: m.cancel_at_period_end,
    months: m.months,
    renewMonthly: m.renew_monthly,
    since: m.started_at,
    /** set by an admin, not paid through Stripe: no plan change or cancel buttons */
    manual: !m.stripe_subscription_id,
  };
}

export const planRank = (p: Plan) => PLANS.indexOf(p);

async function userRow(ctx: Ctx, userId: string) {
  return one<UserRow>(ctx.db, 'SELECT * FROM users WHERE id = $1', [userId]);
}

async function customerFor(ctx: Ctx, u: UserRow): Promise<string> {
  if (u.stripe_customer_id) return u.stripe_customer_id;
  const id = await ctx.billing.ensureCustomer({ id: u.id, phone: u.phone, name: u.name, email: u.email, memberNo: u.member_no });
  await ctx.db.query('UPDATE users SET stripe_customer_id = $2 WHERE id = $1', [u.id, id]);
  return id;
}

/** What is still missing before a person can pay: shown in the account, checked again at checkout. */
export async function missingForCheckout(ctx: Ctx, u: UserRow): Promise<string[]> {
  const missing: string[] = [];
  if (!u.name) missing.push('name');
  if (!u.email) missing.push('email');
  if (!u.city) missing.push('city');
  if (!u.terms_accepted_at) missing.push('terms');
  if (!(await maybeOne(ctx.db, 'SELECT 1 FROM member_cars WHERE user_id = $1', [u.id]))) missing.push('car');
  return missing;
}

/** Starts a subscription: returns the checkout page to send the person to. */
export async function startCheckout(ctx: Ctx, userId: string, plan: Plan, months: Term, renewMonthly: boolean, lang: string) {
  if (!ctx.cfg.visiblePlans.includes(plan)) throw bad('plan_unavailable', 'This plan is not offered');
  const u = await userRow(ctx, userId);
  const missing = await missingForCheckout(ctx, u);
  if (missing.length) throw new HttpError(400, 'profile_incomplete', 'Fill in your details first', missing);
  const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
  if (isActive(m, ctx.now())) throw conflict('already_member', 'You already have a membership: change the plan in your account');
  const customerId = await customerFor(ctx, u);
  const url = await ctx.billing.checkout({
    customerId,
    userId,
    plan,
    months,
    renewMonthly: months > 1 && renewMonthly,
    lang,
    successUrl: `${ctx.cfg.publicUrl}/account?welcome=1`,
    cancelUrl: `${ctx.cfg.publicUrl}/plans?cancelled=1`,
  });
  return { url };
}

/** Stores what Stripe says about a subscription. Returns the user it belongs to. */
export async function applySubscription(ctx: Ctx, sub: Sub): Promise<string | null> {
  let userId = sub.userId;
  if (!userId) {
    const byCustomer = await maybeOne<{ id: string }>(ctx.db, 'SELECT id FROM users WHERE stripe_customer_id = $1', [sub.customerId]);
    const bySub = await maybeOne<{ user_id: string }>(ctx.db, 'SELECT user_id FROM memberships WHERE stripe_subscription_id = $1', [sub.id]);
    userId = bySub?.user_id ?? byCustomer?.id ?? null;
  }
  if (!userId) {
    ctx.log(`subscription ${sub.id}: no user found`);
    return null;
  }
  const before = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
  // an old, cancelled subscription must not overwrite a newer live one
  if (before?.stripe_subscription_id && before.stripe_subscription_id !== sub.id && isActive(before, ctx.now()) && !LIVE.has(sub.status)) return userId;
  const row = await one<MembershipRow>(
    ctx.db,
    `INSERT INTO memberships(user_id, plan, status, stripe_subscription_id, current_period_end, cancel_at_period_end, months, renew_monthly)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (user_id) DO UPDATE SET plan = EXCLUDED.plan, status = EXCLUDED.status, stripe_subscription_id = EXCLUDED.stripe_subscription_id,
       current_period_end = EXCLUDED.current_period_end, cancel_at_period_end = EXCLUDED.cancel_at_period_end, months = EXCLUDED.months, updated_at = now(),
       -- a new subscription brings the renewal choice made at its checkout; the same one keeps what the member set since
       renew_monthly = CASE WHEN memberships.stripe_subscription_id IS DISTINCT FROM EXCLUDED.stripe_subscription_id THEN EXCLUDED.renew_monthly ELSE memberships.renew_monthly END,
       stripe_schedule_id = CASE WHEN memberships.stripe_subscription_id IS DISTINCT FROM EXCLUDED.stripe_subscription_id OR EXCLUDED.months = 1 THEN NULL ELSE memberships.stripe_schedule_id END,
       started_at = CASE WHEN memberships.status IN ('active', 'trialing', 'past_due') THEN memberships.started_at ELSE now() END
     RETURNING *`,
    [userId, sub.plan, sub.status, sub.id, sub.currentPeriodEnd, sub.cancelAtPeriodEnd, sub.months, Boolean(sub.renewMonthly) && sub.months > 1],
  );
  // "continue monthly after the prepaid term": set up once Stripe has the subscription
  if (row.renew_monthly && row.months > 1 && !row.stripe_schedule_id && LIVE.has(row.status) && !row.cancel_at_period_end) {
    try {
      const sched = await ctx.billing.setRenewMonthly(sub.id, null, true, row.plan);
      await ctx.db.query('UPDATE memberships SET stripe_schedule_id = $2 WHERE user_id = $1', [userId, sched]);
    } catch (e) {
      ctx.log(`renewal schedule for ${sub.id} failed`, e);
    }
  }
  const wasActive = isActive(before, ctx.now());
  const nowActive = LIVE.has(sub.status);
  if (!wasActive && nowActive) await mailUser(ctx, userId, 'welcome', { plan: sub.plan }).catch((e) => ctx.log('welcome email failed', e));
  if (before?.status !== 'past_due' && sub.status === 'past_due') await mailUser(ctx, userId, 'payment_failed', {}).catch((e) => ctx.log('payment email failed', e));
  return userId;
}

/** The simulated checkout page (test server without Stripe keys). */
export async function completeTestCheckout(ctx: Ctx, sessionId: string, userId: string) {
  if (ctx.billing.kind !== 'fake') throw notFound();
  const fake = ctx.billing as import('../providers/billing.js').FakeBilling;
  const p = fake.pending.get(sessionId);
  if (!p || p.userId !== userId) throw notFound('This checkout has expired');
  const sub = fake.complete(sessionId, ctx.now());
  if (sub) await applySubscription(ctx, sub);
  return { ok: true };
}

export async function testCheckoutInfo(ctx: Ctx, sessionId: string, userId: string) {
  if (ctx.billing.kind !== 'fake') throw notFound();
  const p = (ctx.billing as import('../providers/billing.js').FakeBilling).pending.get(sessionId);
  if (!p || p.userId !== userId) throw notFound('This checkout has expired');
  return { plan: p.plan, months: p.months, renewMonthly: p.renewMonthly, amountCents: termPrice(ctx.cfg, p.plan, p.months) };
}

async function liveMembership(ctx: Ctx, userId: string) {
  const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
  if (!m || !isActive(m, ctx.now()) || !m.stripe_subscription_id) throw new HttpError(409, 'no_membership', 'You have no active membership');
  return m as MembershipRow & { stripe_subscription_id: string };
}

export async function changePlan(ctx: Ctx, userId: string, plan: Plan) {
  if (!ctx.cfg.visiblePlans.includes(plan)) throw bad('plan_unavailable', 'This plan is not offered');
  const m = await liveMembership(ctx, userId);
  if (m.plan === plan && !m.cancel_at_period_end) return { ok: true };
  // Stripe refuses to change a subscription while a schedule holds it: let go, change, set it up again
  if (m.stripe_schedule_id) await ctx.billing.setRenewMonthly(m.stripe_subscription_id, m.stripe_schedule_id, false, m.plan);
  await ctx.db.query('UPDATE memberships SET stripe_schedule_id = NULL WHERE user_id = $1', [userId]);
  await applySubscription(ctx, { ...(await ctx.billing.changePlan(m.stripe_subscription_id, plan, m.months)), userId });
  return { ok: true };
}

/** After a prepaid term: renew the same term, or continue month to month. */
export async function setRenewal(ctx: Ctx, userId: string, monthly: boolean) {
  const m = await liveMembership(ctx, userId);
  if (m.months === 1) throw bad('monthly_already', 'You already pay month to month');
  const sched = await ctx.billing.setRenewMonthly(m.stripe_subscription_id, m.stripe_schedule_id, monthly, m.plan);
  await ctx.db.query('UPDATE memberships SET renew_monthly = $2, stripe_schedule_id = $3, updated_at = now() WHERE user_id = $1', [userId, monthly, sched]);
  return { ok: true };
}

export async function cancelMembership(ctx: Ctx, userId: string, cancel: boolean) {
  const m = await liveMembership(ctx, userId);
  // a schedule would renew the subscription monthly: drop it while cancelled; applySubscription sets it up again on resume
  if (cancel && m.stripe_schedule_id) {
    await ctx.billing.setRenewMonthly(m.stripe_subscription_id, m.stripe_schedule_id, false, m.plan);
    await ctx.db.query('UPDATE memberships SET stripe_schedule_id = NULL WHERE user_id = $1', [userId]);
  }
  await applySubscription(ctx, { ...(await ctx.billing.setCancelAtPeriodEnd(m.stripe_subscription_id, cancel)), userId });
  return { ok: true };
}

export async function billingPortal(ctx: Ctx, userId: string) {
  const u = await userRow(ctx, userId);
  if (!u.stripe_customer_id) throw new HttpError(409, 'no_membership', 'You have no payments yet');
  return { url: await ctx.billing.portal(u.stripe_customer_id, `${ctx.cfg.publicUrl}/account`) };
}

/** Stripe → us. Only subscription-related events matter here. */
export async function handleStripeEvent(ctx: Ctx, raw: Buffer, signature: string | undefined) {
  const ev = ctx.billing.parseWebhook(raw, signature);
  if (!ev) throw bad('bad_signature', 'Webhook signature check failed');
  const fresh = await ctx.db.query('INSERT INTO stripe_events(id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id', [ev.id, ev.type]);
  if (fresh.length === 0) return { ok: true, duplicate: true };
  try {
    const o = ev.data.object;
    if (ev.type === 'checkout.session.completed' && o.mode === 'subscription' && o.subscription) {
      const sub = await ctx.billing.getSubscription(String(o.subscription));
      await applySubscription(ctx, { ...sub, userId: sub.userId ?? o.client_reference_id ?? null });
    } else if (ev.type.startsWith('customer.subscription.')) {
      // read the current state: events can arrive out of order
      const sub = await ctx.billing.getSubscription(String(o.id)).catch(() => null);
      if (sub) await applySubscription(ctx, sub);
    } else if ((ev.type === 'invoice.payment_failed' || ev.type === 'invoice.paid') && o.subscription) {
      const sub = await ctx.billing.getSubscription(String(o.subscription));
      await applySubscription(ctx, sub);
    }
  } catch (e) {
    // let Stripe retry this event
    await ctx.db.query('DELETE FROM stripe_events WHERE id = $1', [ev.id]);
    throw e;
  }
  return { ok: true };
}

// ---------------------------------------------------------------- member card code

const sign = (ctx: Ctx, s: string) => createHmac('sha256', ctx.cfg.jwtSecret).update('card:' + s).digest('base64url').slice(0, 16);

/** Short-lived code in the QR on the member card, so a screenshot stops working after a few minutes. */
export async function cardCode(ctx: Ctx, userId: string) {
  const u = await userRow(ctx, userId);
  const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
  if (!isActive(m, ctx.now())) throw new HttpError(409, 'no_membership', 'You have no active membership');
  const exp = Math.floor(ctx.now().getTime() / 1000) + ctx.cfg.cardCodeTtlSec;
  const body = `${u.member_no}.${exp}`;
  // '~' keeps the link free of dots, so it never looks like a file name
  const code = `${Buffer.from(body).toString('base64url')}~${sign(ctx, body)}`;
  return { code, url: `${ctx.cfg.publicUrl}/v/${code}`, expiresAt: new Date(exp * 1000).toISOString() };
}

/** Member number from a card code, or null when it is forged or expired. */
export function readCardCode(ctx: Ctx, code: string): { memberNo: string } | { expired: true } | null {
  const [b, s] = code.split('~');
  if (!b || !s) return null;
  let body: string;
  try {
    body = Buffer.from(b, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  if (!safeEqual(sign(ctx, body), s)) return null;
  const [memberNo, exp] = body.split('.');
  if (!memberNo || !exp) return null;
  if (Number(exp) * 1000 < ctx.now().getTime()) return { expired: true };
  return { memberNo };
}
