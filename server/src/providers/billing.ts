// Monthly memberships on Stripe Billing (Checkout + subscriptions + customer portal), over the REST API,
// plus a stand-in for development and the test server that simulates checkout without cards.
import { createHmac, randomUUID } from 'node:crypto';
import { PLANS, type Plan } from '../config.js';
import { safeEqual } from '../lib/crypto.js';

export interface Sub {
  id: string;
  customerId: string;
  userId: string | null;
  plan: Plan;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface StripeEvent {
  id: string;
  type: string;
  data: { object: Record<string, any> };
}

export interface Billing {
  readonly kind: 'stripe' | 'fake';
  ensureCustomer(u: { id: string; phone: string; name: string | null; email: string | null; memberNo: string }): Promise<string>;
  checkout(a: { customerId: string; userId: string; plan: Plan; successUrl: string; cancelUrl: string; lang: string }): Promise<string>;
  getSubscription(id: string): Promise<Sub>;
  changePlan(subId: string, plan: Plan): Promise<Sub>;
  setCancelAtPeriodEnd(subId: string, cancel: boolean): Promise<Sub>;
  /** Stripe's page for the card on file and receipts */
  portal(customerId: string, returnUrl: string): Promise<string>;
  parseWebhook(raw: Buffer, signature: string | undefined): StripeEvent | null;
}

export class StripeError extends Error {
  constructor(message: string, readonly status: number, readonly body: any) {
    super(message);
    this.name = 'StripeError';
  }
}

const API = 'https://api.stripe.com/v1';
const VERSION = '2024-06-20';
const STRIPE_LOCALES: Record<string, string> = { en: 'en', fr: 'fr-CA', ru: 'ru', uk: 'auto' };

function form(obj: Record<string, unknown>, prefix = '', out: string[] = []): string[] {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (typeof x === 'object' ? form(x as Record<string, unknown>, `${key}[${i}]`, out) : out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(x))}`)));
    else if (typeof v === 'object') form(v as Record<string, unknown>, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out;
}

const isPlan = (p: unknown): p is Plan => typeof p === 'string' && (PLANS as readonly string[]).includes(p);
const iso = (sec: unknown) => (typeof sec === 'number' ? new Date(sec * 1000).toISOString() : null);

/** Reads our fields from a Stripe subscription object (webhook payload or API response). */
export function subFromStripe(s: Record<string, any>): Sub {
  const item = s.items?.data?.[0];
  const plan = [s.metadata?.plan, item?.price?.metadata?.plan].find(isPlan);
  if (!plan) throw new Error(`subscription ${s.id} has no plan in its metadata`);
  return {
    id: s.id,
    customerId: typeof s.customer === 'string' ? s.customer : s.customer?.id,
    userId: s.metadata?.user_id ?? null,
    plan,
    status: s.status,
    // newer API versions keep the period on the item
    currentPeriodEnd: iso(s.current_period_end ?? item?.current_period_end),
    cancelAtPeriodEnd: Boolean(s.cancel_at_period_end),
  };
}

export function createStripeBilling(o: { secretKey: string; webhookSecret?: string; brand: string; prices: Record<Plan, number>; taxRateId?: string }): Billing {
  async function call<T = any>(method: 'GET' | 'POST', path: string, params?: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${o.secretKey}`, 'Stripe-Version': VERSION };
    let url = API + path;
    let body: string | undefined;
    if (params && method === 'GET') url += '?' + form(params).join('&');
    else if (params) {
      body = form(params).join('&');
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const res = await fetch(url, { method, headers, body });
    const json = (await res.json()) as any;
    if (!res.ok) throw new StripeError(json?.error?.message ?? `Stripe ${res.status}`, res.status, json);
    return json as T;
  }

  // one Stripe price per plan and amount, found by its lookup key or created on first use
  const priceIds = new Map<Plan, string>();
  async function priceFor(plan: Plan): Promise<string> {
    const cached = priceIds.get(plan);
    if (cached) return cached;
    const amount = o.prices[plan];
    const lookup = `pitpass_${plan}_${amount}_cad_month`;
    const found = await call<{ data: { id: string }[] }>('GET', '/prices', { lookup_keys: [lookup], active: true, limit: 1 });
    let id = found.data[0]?.id;
    if (!id) {
      const name = `${o.brand} ${plan[0]!.toUpperCase()}${plan.slice(1)}`;
      const product = await call<{ id: string }>('POST', '/products', { name, metadata: { plan } }, `product-${lookup}`);
      id = (await call<{ id: string }>('POST', '/prices', { product: product.id, currency: 'cad', unit_amount: amount, recurring: { interval: 'month' }, lookup_key: lookup, metadata: { plan } }, `price-${lookup}`)).id;
    }
    priceIds.set(plan, id);
    return id;
  }

  return {
    kind: 'stripe',
    async ensureCustomer(u) {
      const c = await call<{ id: string }>('POST', '/customers', { phone: u.phone, name: u.name ?? undefined, email: u.email ?? undefined, metadata: { user_id: u.id, member_no: u.memberNo } }, `customer-${u.id}`);
      return c.id;
    },
    async checkout(a) {
      const s = await call<{ url: string }>('POST', '/checkout/sessions', {
        mode: 'subscription',
        customer: a.customerId,
        client_reference_id: a.userId,
        line_items: [{ price: await priceFor(a.plan), quantity: 1 }],
        subscription_data: { metadata: { user_id: a.userId, plan: a.plan }, ...(o.taxRateId ? { default_tax_rates: [o.taxRateId] } : {}) },
        allow_promotion_codes: true,
        success_url: a.successUrl,
        cancel_url: a.cancelUrl,
        locale: STRIPE_LOCALES[a.lang] ?? 'auto',
      });
      return s.url;
    },
    async getSubscription(id) {
      return subFromStripe(await call('GET', `/subscriptions/${id}`));
    },
    async changePlan(subId, plan) {
      const cur = await call<any>('GET', `/subscriptions/${subId}`);
      const item = cur.items?.data?.[0];
      return subFromStripe(await call('POST', `/subscriptions/${subId}`, {
        items: [{ id: item.id, price: await priceFor(plan) }],
        proration_behavior: 'create_prorations',
        cancel_at_period_end: false,
        metadata: { plan },
      }));
    },
    async setCancelAtPeriodEnd(subId, cancel) {
      return subFromStripe(await call('POST', `/subscriptions/${subId}`, { cancel_at_period_end: cancel }));
    },
    async portal(customerId, returnUrl) {
      return (await call<{ url: string }>('POST', '/billing_portal/sessions', { customer: customerId, return_url: returnUrl })).url;
    },
    parseWebhook(raw, signature) {
      if (!o.webhookSecret || !signature) return null;
      return verifyStripeSignature(raw, signature, o.webhookSecret);
    },
  };
}

/** Stripe-Signature: t=timestamp,v1=hex(hmac_sha256(secret, `${t}.${payload}`)) */
export function verifyStripeSignature(raw: Buffer, header: string, secret: string, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)): StripeEvent | null {
  const parts: Record<string, string[]> = Object.create(null);
  for (const kv of header.split(',')) {
    const i = kv.indexOf('=');
    if (i < 0) continue;
    (parts[kv.slice(0, i).trim()] ??= []).push(kv.slice(i + 1).trim());
  }
  const t = Number(parts.t?.[0]);
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > toleranceSec) return null;
  const expected = createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex');
  if (!(parts.v1 ?? []).some((sig) => safeEqual(sig, expected))) return null;
  try {
    return JSON.parse(raw.toString('utf8')) as StripeEvent;
  } catch {
    return null;
  }
}

/** Signs a payload the way Stripe does (tests). */
export function stripeSignature(raw: string, secret: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;
}

// ---------------------------------------------------------------- stand-in

export interface FakeBilling extends Billing {
  /** checkout sessions waiting to be "paid" on the simulated checkout page */
  pending: Map<string, { userId: string; customerId: string; plan: Plan }>;
  subs: Map<string, Sub>;
  /** completes a simulated checkout; returns the new subscription */
  complete(sessionId: string, now: Date): Sub | null;
}

export function createFakeBilling(publicUrl: string): FakeBilling {
  const pending = new Map<string, { userId: string; customerId: string; plan: Plan }>();
  const subs = new Map<string, Sub>();
  const inMonth = (now: Date) => new Date(now.getTime() + 30 * 86400_000).toISOString();
  const get = (id: string): Sub => {
    // the test server forgets its memory on restart; a subscription still in the database keeps working
    let s = subs.get(id);
    if (!s) {
      s = { id, customerId: 'cus_fake', userId: null, plan: 'basic', status: 'active', currentPeriodEnd: inMonth(new Date()), cancelAtPeriodEnd: false };
      subs.set(id, s);
    }
    return s;
  };
  return {
    kind: 'fake',
    pending,
    subs,
    async ensureCustomer(u) {
      return `cus_fake_${u.id.slice(0, 8)}`;
    },
    async checkout(a) {
      const id = `cs_fake_${randomUUID()}`;
      pending.set(id, { userId: a.userId, customerId: a.customerId, plan: a.plan });
      return `${publicUrl}/checkout/test?session=${id}`;
    },
    complete(sessionId, now) {
      const p = pending.get(sessionId);
      if (!p) return null;
      pending.delete(sessionId);
      const sub: Sub = { id: `sub_fake_${randomUUID().slice(0, 12)}`, customerId: p.customerId, userId: p.userId, plan: p.plan, status: 'active', currentPeriodEnd: inMonth(now), cancelAtPeriodEnd: false };
      subs.set(sub.id, sub);
      return sub;
    },
    async getSubscription(id) {
      return { ...get(id) };
    },
    async changePlan(id, plan) {
      const s = get(id);
      Object.assign(s, { plan, cancelAtPeriodEnd: false });
      return { ...s };
    },
    async setCancelAtPeriodEnd(id, cancel) {
      const s = get(id);
      s.cancelAtPeriodEnd = cancel;
      return { ...s };
    },
    async portal(_customerId, returnUrl) {
      return `${returnUrl}${returnUrl.includes('?') ? '&' : '?'}portal=test`;
    },
    parseWebhook() {
      return null;
    },
  };
}
