// Every API endpoint, in one place.
import { z } from 'zod';
import { PLANS, TERMS, termPrice } from './config.js';
import type { Ctx } from './ctx.js';
import { CATEGORIES, CITIES, HELP_KINDS, LANG_CODES } from './data.js';
import { parse, RateLimiter, Router, type Req } from './http/router.js';
import { HttpError } from './lib/errors.js';
import * as guests from './services/guests.js';
import * as logos from './services/logos.js';
import * as help from './services/help.js';
import * as edits from './services/partner-edits.js';
import * as membership from './services/membership.js';
import * as partners from './services/partners.js';
import * as upsell from './services/upsell.js';
import * as adminMembers from './services/admin-members.js';
import * as bookings from './services/bookings.js';
import * as users from './services/users.js';

const limited = (l: RateLimiter, key: string) => {
  if (!l.check(key)) throw new HttpError(429, 'too_many_requests', 'Too many attempts. Wait a few minutes.');
};

export function buildRouter(ctx: Ctx): Router {
  const r = new Router({ authenticate: (t) => users.authenticate(ctx, t), corsOrigins: ctx.cfg.corsOrigins, log: ctx.log });
  const uid = (q: Req) => q.user!.id;
  const otpByPhone = new RateLimiter(5, 15 * 60_000);
  const otpByIp = new RateLimiter(20, 15 * 60_000);
  const forms = new RateLimiter(10, 60 * 60_000);
  const checks = new RateLimiter(120, 60 * 60_000);

  r.get('/health', async () => ({ ok: true }), { access: 'public' });

  r.get('/v1/site', async () => ({
    brand: ctx.cfg.brand,
    prices: ctx.cfg.prices,
    plans: ctx.cfg.visiblePlans,
    terms: TERMS,
    termDiscounts: ctx.cfg.termDiscounts,
    termPrices: Object.fromEntries(ctx.cfg.visiblePlans.map((p) => [p, Object.fromEntries(TERMS.map((t) => [t, termPrice(ctx.cfg, p, t)]))])),
    discountMax: ctx.cfg.discountMax,
    guestPlans: ctx.cfg.guestPlans,
    categories: CATEGORIES,
    cities: CITIES.filter((c) => ctx.cfg.serviceProvinces.includes(c.province)),
    helpKinds: HELP_KINDS,
    supportEmail: ctx.cfg.supportEmail,
    supportPhone: ctx.cfg.supportPhone,
    testMode: ctx.billing.kind === 'fake',
    smsTestMode: ctx.sms.kind === 'local',
    stats: await partners.catalogStats(ctx),
  }), { access: 'public' });

  // ---------------------------------------------------------------- sign in
  r.post('/v1/auth/start', async (q) => {
    const b = parse(z.object({ phone: z.string().max(30) }), q.body);
    limited(otpByIp, q.ip);
    limited(otpByPhone, b.phone.replace(/\D/g, ''));
    return users.startOtp(ctx, b.phone);
  }, { access: 'public' });
  r.post('/v1/auth/verify', async (q) => {
    const b = parse(z.object({ phone: z.string().max(30), code: z.string().max(10), lang: z.string().max(5).optional() }), q.body);
    limited(otpByIp, q.ip);
    return users.verifyOtp(ctx, b.phone, b.code, b.lang);
  }, { access: 'public' });

  r.get('/v1/me', async (q) => users.getMe(ctx, uid(q)));
  r.patch('/v1/me', async (q) => users.updateProfile(ctx, uid(q), parse(users.profileSchema, q.body)));
  // visit requests to partners
  r.get('/v1/bookings', async (q) => bookings.myBookings(ctx, uid(q)));
  r.post('/v1/bookings', async (q) => {
    limited(forms, q.ip);
    return bookings.createBooking(ctx, uid(q), parse(bookings.bookingSchema, q.body));
  });
  r.post('/v1/bookings/:id/cancel', async (q) => bookings.cancelBooking(ctx, uid(q), q.params.id!));
  // the "stop these offers" link in upgrade emails; works without signing in
  r.post('/v1/unsubscribe', async (q) => {
    const b = parse(z.object({ u: z.string().max(40), s: z.string().max(40) }), q.body);
    return upsell.unsubscribe(ctx, b.u, b.s);
  }, { access: 'public' });

  // ---------------------------------------------------------------- membership
  const lang = z.enum(LANG_CODES).default('en');
  r.post('/v1/membership/checkout', async (q) => {
    const b = parse(z.object({ plan: z.enum(PLANS), months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]).default(1), renewMonthly: z.boolean().default(false), lang }), q.body);
    return membership.startCheckout(ctx, uid(q), b.plan, b.months, b.renewMonthly, b.lang);
  });
  r.get('/v1/membership/test-checkout/:id', async (q) => membership.testCheckoutInfo(ctx, q.params.id!, uid(q)));
  r.post('/v1/membership/test-checkout/:id', async (q) => membership.completeTestCheckout(ctx, q.params.id!, uid(q)));
  r.post('/v1/membership/plan', async (q) => membership.changePlan(ctx, uid(q), parse(z.object({ plan: z.enum(PLANS) }), q.body).plan));
  r.post('/v1/membership/renewal', async (q) => membership.setRenewal(ctx, uid(q), parse(z.object({ monthly: z.boolean() }), q.body).monthly));
  r.post('/v1/membership/guest', async (q) => guests.createGuestPass(ctx, uid(q), parse(guests.guestSchema, q.body)));
  r.patch('/v1/me/car', async (q) => users.setCar(ctx, uid(q), parse(users.carSchema, q.body)));
  r.post('/v1/membership/cancel', async (q) => membership.cancelMembership(ctx, uid(q), true));
  r.post('/v1/membership/resume', async (q) => membership.cancelMembership(ctx, uid(q), false));
  r.post('/v1/membership/portal', async (q) => membership.billingPortal(ctx, uid(q)));
  r.get('/v1/membership/card-code', async (q) => membership.cardCode(ctx, uid(q)));
  r.get('/v1/membership/visits', async (q) => ctx.db.query(
    `SELECT r.id, r.created_at AS at, r.discount_pct AS discount, r.amount_cents AS "amountCents", r.saved_cents AS "savedCents",
       r.amount_cents - coalesce(r.saved_cents, 0) AS "paidCents", r.note, p.name AS partner, p.slug
     FROM redemptions r JOIN partners p ON p.id = r.partner_id WHERE r.user_id = $1 ORDER BY r.created_at DESC LIMIT 50`,
    [uid(q)],
  ));

  r.post('/webhooks/stripe', async (q) => membership.handleStripeEvent(ctx, q.raw, q.headers['stripe-signature'] as string | undefined), { access: 'public', rawBody: true });

  // ---------------------------------------------------------------- catalog
  r.get('/v1/partners', async (q) => partners.listPartners(ctx, { city: q.query.get('city'), category: q.query.get('category') }), { access: 'public' });
  r.get('/v1/partners/:slug', async (q) => partners.getPartner(ctx, q.params.slug!), { access: 'public' });
  r.post('/v1/partner-applications', async (q) => {
    limited(forms, q.ip);
    return partners.applyAsPartner(ctx, parse(partners.applySchema, q.body));
  }, { access: 'public' });

  // ---------------------------------------------------------------- help & contact
  r.post('/v1/help', async (q) => {
    limited(forms, q.ip);
    return help.createHelpRequest(ctx, q.user?.id ?? null, parse(help.helpSchema, q.body));
  }, { access: 'public' });
  r.post('/v1/contact', async (q) => {
    limited(forms, q.ip);
    return help.createContactMessage(ctx, parse(help.contactSchema, q.body));
  }, { access: 'public' });

  // ---------------------------------------------------------------- partner's own page
  r.get('/v1/partner/:pid', async (q) => partners.partnerOverview(ctx, uid(q), q.params.pid!));
  r.post('/v1/partner/:pid/verify', async (q) => {
    limited(checks, uid(q));
    return partners.verifyMember(ctx, uid(q), q.params.pid!, parse(z.object({ code: z.string().max(200).optional(), memberNo: z.string().max(20).optional() }), q.body));
  });
  r.post('/v1/partner/:pid/visits', async (q) => partners.recordVisit(ctx, uid(q), q.params.pid!, parse(partners.redeemSchema, q.body)));
  r.get('/v1/partner/:pid/bookings', async (q) => bookings.partnerBookings(ctx, uid(q), q.params.pid!));
  r.post('/v1/partner/:pid/bookings/:id', async (q) => bookings.decideBooking(ctx, uid(q), q.params.pid!, q.params.id!, parse(bookings.bookingDecisionSchema, q.body)));
  r.patch('/v1/partner/:pid', async (q) => edits.editOwnPartner(ctx, uid(q), q.params.pid!, parse(edits.selfEditSchema, q.body)));
  // logos: the body is the picture itself (the browser shrinks it first)
  const logoBody = { rawBody: true, maxBytes: logos.LOGO_MAX_BYTES };
  r.post('/v1/partner/:pid/logo', async (q) => logos.setLogo(ctx, q.params.pid!, q.raw, { userId: uid(q), admin: false }), logoBody);
  r.delete('/v1/partner/:pid/logo', async (q) => logos.removeLogo(ctx, q.params.pid!, { userId: uid(q), admin: false }));
  r.get('/v1/logos/:id', async (q) => logos.serveLogo(ctx, q.params.id!), { access: 'public' });

  // ---------------------------------------------------------------- admin
  const admin = { access: 'admin' as const };
  r.get('/v1/admin/stats', async () => help.adminStats(ctx), admin);
  r.get('/v1/admin/partners', async (q) => partners.adminPartners(ctx, q.query.get('status')), admin);
  r.post('/v1/admin/partners', async (q) => partners.adminCreatePartner(ctx, uid(q), parse(partners.adminCreateSchema, q.body)), admin);
  r.patch('/v1/admin/partners/:id', async (q) => partners.adminUpdatePartner(ctx, uid(q), q.params.id!, parse(partners.partnerEditSchema, q.body)), admin);
  r.post('/v1/admin/partners/:id/logo', async (q) => logos.setLogo(ctx, q.params.id!, q.raw, { userId: uid(q), admin: true }), { ...admin, rawBody: true, maxBytes: logos.LOGO_MAX_BYTES });
  r.delete('/v1/admin/partners/:id/logo', async (q) => logos.removeLogo(ctx, q.params.id!, { userId: uid(q), admin: true }), admin);
  r.post('/v1/admin/partners/:id/pending', async (q) => edits.decidePending(ctx, uid(q), q.params.id!, parse(z.object({ approve: z.boolean() }), q.body).approve), admin);
  r.get('/v1/admin/partners/:id/changes', async (q) => edits.partnerChanges(ctx, q.params.id!), admin);
  r.patch('/v1/admin/members/:id/car', async (q) => users.setCar(ctx, q.params.id!, parse(users.carSchema, q.body), true), admin);
  r.post('/v1/admin/partners/:id/staff', async (q) => {
    const b = parse(z.object({ phone: z.string().max(30), name: z.string().max(80).optional() }), q.body);
    await partners.addStaff(ctx, q.params.id!, b.phone, b.name);
    return { ok: true };
  }, admin);
  r.post('/v1/admin/partners/:id/staff/remove', async (q) => partners.removeStaff(ctx, q.params.id!, parse(z.object({ phone: z.string().max(30) }), q.body).phone), admin);
  r.get('/v1/admin/bookings', async () => bookings.adminBookings(ctx), admin);
  r.get('/v1/admin/members', async (q) => help.adminMembers(ctx, q.query.get('q')), admin);
  r.post('/v1/admin/members', async (q) => adminMembers.adminCreateMember(ctx, parse(adminMembers.adminMemberSchema, q.body)), admin);
  r.patch('/v1/admin/members/:id', async (q) => adminMembers.adminUpdateMember(ctx, q.params.id!, parse(adminMembers.adminProfileSchema, q.body)), admin);
  r.post('/v1/admin/members/:id/plan', async (q) => adminMembers.adminSetPlan(ctx, q.params.id!, parse(adminMembers.adminPlanSchema, q.body)), admin);
  r.post('/v1/admin/members/:id/block', async (q) => help.adminSetBlocked(ctx, q.params.id!, parse(z.object({ blocked: z.boolean() }), q.body).blocked), admin);
  r.get('/v1/admin/requests', async (q) => help.adminRequests(ctx, q.query.get('status')), admin);
  r.patch('/v1/admin/requests/:id', async (q) => help.adminUpdateRequest(ctx, q.params.id!, parse(help.requestEditSchema, q.body)), admin);
  r.get('/v1/admin/visits', async () => help.adminVisits(ctx), admin);
  r.get('/v1/admin/messages', async () => help.adminMessages(ctx), admin);

  return r;
}
