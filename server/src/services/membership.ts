// Memberships: checkout, plan changes, cancelling, the Stripe webhook, and the rotating code on the member card.
import { createHmac } from 'node:crypto';
import { PLANS, type Plan } from '../config.js';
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
    since: m.started_at,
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

/** Starts a subscription: returns the checkout page to send the person to. */
export async function startCheckout(ctx: Ctx, userId: string, plan: Plan, lang: string) {
  const u = await userRow(ctx, userId);
  if (!u.name) throw bad('profile_incomplete', 'Add your name first');
  if (!u.terms_accepted_at) throw bad('terms_not_accepted', 'Accept the membership terms first');
  const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
  if (isActive(m, ctx.now())) throw conflict('already_member', 'You already have a membership: change the plan in your account');
  const customerId = await customerFor(ctx, u);
  const url = await ctx.billing.checkout({
    customerId,
    userId,
    plan,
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
  await ctx.db.query(
    `INSERT INTO memberships(user_id, plan, status, stripe_subscription_id, current_period_end, cancel_at_period_end)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id) DO UPDATE SET plan = EXCLUDED.plan, status = EXCLUDED.status, stripe_subscription_id = EXCLUDED.stripe_subscription_id,
       current_period_end = EXCLUDED.current_period_end, cancel_at_period_end = EXCLUDED.cancel_at_period_end, updated_at = now(),
       started_at = CASE WHEN memberships.status IN ('active', 'trialing', 'past_due') THEN memberships.started_at ELSE now() END`,
    [userId, sub.plan, sub.status, sub.id, sub.currentPeriodEnd, sub.cancelAtPeriodEnd],
  );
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
  return { plan: p.plan, amountCents: ctx.cfg.prices[p.plan] };
}

async function liveMembership(ctx: Ctx, userId: string) {
  const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
  if (!m || !isActive(m, ctx.now()) || !m.stripe_subscription_id) throw new HttpError(409, 'no_membership', 'You have no active membership');
  return m as MembershipRow & { stripe_subscription_id: string };
}

export async function changePlan(ctx: Ctx, userId: string, plan: Plan) {
  const m = await liveMembership(ctx, userId);
  if (m.plan === plan && !m.cancel_at_period_end) return { ok: true };
  await applySubscription(ctx, { ...(await ctx.billing.changePlan(m.stripe_subscription_id, plan)), userId });
  return { ok: true };
}

export async function cancelMembership(ctx: Ctx, userId: string, cancel: boolean) {
  const m = await liveMembership(ctx, userId);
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
