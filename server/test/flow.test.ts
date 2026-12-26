import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { stripeSignature, verifyStripeSignature, type Billing, type Sub } from '../src/providers/billing.js';
import { ADMIN_PHONE, client, member, signIn, startTestApp, type TestApp } from './helpers.js';

const WHSEC = 'whsec_test_123';
let app: TestApp;
// Stripe-like billing for the webhook tests: real signature check, subscriptions read from the stand-in
const stripeLike = (subs: Map<string, Sub>) => (fake: Billing): Billing => ({
  ...fake,
  parseWebhook: (raw, sig) => (sig ? verifyStripeSignature(raw, sig, WHSEC) : null),
  getSubscription: async (id) => {
    const s = subs.get(id) ?? (await fake.getSubscription(id));
    return { ...s };
  },
});
const overrides = new Map<string, Sub>();

before(async () => {
  app = await startTestApp('flow', { billing: stripeLike(overrides) });
});
after(async () => app?.close());

test('sign in gives a member number; checkout needs a name and accepted terms', async () => {
  const s = await signIn(app, '(780) 555-1001');
  assert.match(s.user.memberNo, /^PP-\d{6}$/);
  assert.equal(s.user.membership, null);
  assert.deepEqual(s.user.missing, ['name', 'email', 'city', 'terms', 'car']);
  const c = await s.api.post('/v1/membership/checkout', { plan: 'basic' });
  assert.equal(c.status, 400);
  assert.equal(c.body.error.code, 'profile_incomplete');
  await s.api.patch('/v1/me', { name: 'Ivan Petrenko', email: 'ivan@example.com', acceptTerms: true });
  const badCity = await s.api.patch('/v1/me', { city: 'Toronto' });
  assert.equal(badCity.status, 400, 'city must come from the list');
  await s.api.patch('/v1/me', { city: 'Calgary' });
  const c2 = await s.api.post('/v1/membership/checkout', { plan: 'basic' });
  assert.deepEqual(c2.body.error.details, ['car']);
  // Premium is hidden
  await s.api.patch('/v1/me/car', { make: 'Honda', model: 'Civic', year: 2015, engine: '1.8L', plate: 'abc 123' });
  const prem = await s.api.post('/v1/membership/checkout', { plan: 'premium' });
  assert.equal(prem.body.error.code, 'plan_unavailable');
  // prepaid term: price with the term discount
  const c3 = await s.api.post('/v1/membership/checkout', { plan: 'standard', months: 3, renewMonthly: true });
  const sid = new URL(c3.body.url).searchParams.get('session')!;
  const info = (await s.api.get(`/v1/membership/test-checkout/${sid}`)).body;
  assert.equal(info.amountCents, 5130);
  assert.equal(info.months, 3);
  await s.api.post(`/v1/membership/test-checkout/${sid}`);
  const me = (await s.api.get('/v1/me')).body;
  assert.equal(me.membership.months, 3);
  assert.equal(me.membership.renewMonthly, true);
  assert.equal(me.car.plate, 'ABC 123');
  // switch the renewal back to the same term
  assert.equal((await s.api.post('/v1/membership/renewal', { monthly: false })).status, 200);
  assert.equal((await s.api.get('/v1/me')).body.membership.renewMonthly, false);
  // the car: one free correction, then locked for 6 months
  assert.equal((await s.api.patch('/v1/me/car', { make: 'Honda', model: 'Civic', year: 2016, engine: '1.8L', plate: 'ABC 123' })).status, 200);
  const locked = await s.api.patch('/v1/me/car', { make: 'Ford', model: 'F-150', year: 2020, engine: '5.0L', plate: 'XYZ 999' });
  assert.equal(locked.body.error.code, 'car_change_too_soon');
  const site = (await client(app.url).get('/v1/site')).body;
  assert.deepEqual(site.plans, ['basic', 'standard']);
  assert.equal(site.termPrices.basic['12'], 12960);
});

test('wrong SMS code is refused', async () => {
  const anon = client(app.url);
  await anon.post('/v1/auth/start', { phone: '7805551999' });
  const v = await anon.post('/v1/auth/verify', { phone: '7805551999', code: '000000' });
  assert.equal(v.status, 400);
  assert.equal(v.body.error.code, 'invalid_code');
});

test('membership: checkout, welcome email, card, partner checks it and records a visit', async () => {
  const m = await member(app, '7805551002', 'standard');
  const me = (await m.api.get('/v1/me')).body;
  assert.equal(me.membership.plan, 'standard');
  assert.equal(me.membership.active, true);
  assert.ok(app.emails.some((e) => e.to === '1002@example.com' && /Welcome/.test(e.subject)));
  // a second checkout is refused
  const again = await m.api.post('/v1/membership/checkout', { plan: 'basic' });
  assert.equal(again.status, 409);

  // a business applies
  const anon = client(app.url);
  const appl = await anon.post('/v1/partner-applications', {
    name: 'Prairie Auto Care', category: 'repair', city: 'Edmonton', phone: '780-555-2001', email: 'owner@prairieauto.test',
    contactName: 'Taras', languages: ['en', 'uk'], discountBasic: 10, discountStandard: 15, discountPremium: 25, message: 'Call after 3pm',
    description: 'Brakes, suspension, diagnostics and oil changes for all makes.',
  });
  assert.equal(appl.status, 200, JSON.stringify(appl.body));
  const short = await anon.post('/v1/partner-applications', { name: 'X Shop', category: 'repair', city: 'Edmonton', phone: '780-555-2009', email: 'x@x.test', contactName: 'Xx', languages: [], discountBasic: 0, discountStandard: 10, description: 'short' });
  assert.equal(short.status, 400);
  const fields = short.body.error.details.map((d: any) => d.path).sort();
  assert.deepEqual(fields, ['description', 'discountBasic', 'languages']);
  assert.ok(app.sms.some((s) => s.phone === ADMIN_PHONE && /Prairie Auto Care/.test(s.text)));
  assert.ok(app.emails.some((e) => e.to === 'team@example.com' && /Prairie Auto Care/.test(e.subject)));
  assert.equal((await anon.get('/v1/partners')).body.length, 0, 'pending partners are hidden');

  // only admins approve
  const notAdmin = await m.api.get('/v1/admin/partners');
  assert.equal(notAdmin.status, 403);
  const admin = await signIn(app, ADMIN_PHONE);
  const list = (await admin.api.get('/v1/admin/partners?status=pending')).body;
  assert.equal(list.length, 1);
  const pid = list[0].id;
  const ok = await admin.api.patch(`/v1/admin/partners/${pid}`, { status: 'active', terms: 'Labour only' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const pub = (await anon.get('/v1/partners?city=edmonton')).body;
  assert.equal(pub.length, 1);
  assert.deepEqual(pub[0].discounts, { basic: 10, standard: 15, premium: 25 });
  assert.equal(pub[0].email, undefined, 'contact email is not public');
  assert.ok(app.emails.some((e) => e.to === 'owner@prairieauto.test' && /partner/.test(e.subject)));

  // the applicant now has the partner page
  const owner = await signIn(app, '7805552001');
  assert.equal(owner.user.partners[0].id, pid);

  const card = (await m.api.get('/v1/membership/card-code')).body;
  assert.ok(card.url.includes('/v/'));
  const v = (await owner.api.post(`/v1/partner/${pid}/verify`, { code: card.code })).body;
  assert.equal(v.valid, true);
  assert.equal(v.plan, 'standard');
  assert.equal(v.discount, 15);
  assert.equal(v.name, 'Olena K.');
  assert.equal(v.memberNo, me.memberNo);
  assert.equal(v.car, 'Toyota RAV4 2018 · 2.5L · T1002');

  const visit = await owner.api.post(`/v1/partner/${pid}/visits`, { code: card.code, amountCents: 40000, note: 'brakes' });
  assert.equal(visit.status, 200, JSON.stringify(visit.body));
  assert.equal(visit.body.savedCents, 6000);
  assert.equal(visit.body.paidCents, 34000);
  // bill and what was done are required
  const noAmount = await owner.api.post(`/v1/partner/${pid}/visits`, { memberNo: me.memberNo, note: 'oil change' });
  assert.equal(noAmount.status, 400);
  const noNote = await owner.api.post(`/v1/partner/${pid}/visits`, { memberNo: me.memberNo, amountCents: 5000 });
  assert.equal(noNote.status, 400);
  const mine = (await m.api.get('/v1/membership/visits')).body;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].partner, 'Prairie Auto Care');
  assert.equal(mine[0].note, 'brakes');
  assert.equal(mine[0].amountCents, 40000);
  assert.equal(mine[0].paidCents, 34000);
  const overview = (await owner.api.get(`/v1/partner/${pid}`)).body;
  assert.equal(overview.stats.total, 1);
  assert.equal(overview.visits[0].paidCents, 34000);

  // typed member number works too, with or without the PP- prefix
  const typed = (await owner.api.post(`/v1/partner/${pid}/verify`, { memberNo: me.memberNo.slice(3) })).body;
  assert.equal(typed.valid, true);
  assert.equal(typed.via, 'number');

  // tampered or expired QR codes are refused
  const bad = (await owner.api.post(`/v1/partner/${pid}/verify`, { code: card.code.slice(0, -2) + 'xx' })).body;
  assert.equal(bad.reason, 'invalid_code');
  app.advance(11 * 60_000);
  const old = (await owner.api.post(`/v1/partner/${pid}/verify`, { code: card.code })).body;
  assert.equal(old.reason, 'code_expired');

  // someone who is not on the partner's staff cannot check cards
  const stranger = await owner.api.post(`/v1/partner/${pid}/verify`, { memberNo: '000000' });
  assert.equal(stranger.body.reason, 'not_found');
  const notStaff = await m.api.post(`/v1/partner/${pid}/verify`, { memberNo: me.memberNo });
  assert.equal(notStaff.status, 403);

  // Premium is hidden; switching to Basic: the partner sees the Basic discount
  assert.equal((await m.api.post('/v1/membership/plan', { plan: 'premium' })).body.error.code, 'plan_unavailable');
  assert.equal((await m.api.post('/v1/membership/plan', { plan: 'basic' })).status, 200);
  const down = (await owner.api.post(`/v1/partner/${pid}/verify`, { memberNo: me.memberNo })).body;
  assert.equal(down.discount, 10);

  // cancel at period end, then change of mind
  await m.api.post('/v1/membership/cancel');
  assert.equal((await m.api.get('/v1/me')).body.membership.cancelAtPeriodEnd, true);
  await m.api.post('/v1/membership/resume');
  assert.equal((await m.api.get('/v1/me')).body.membership.cancelAtPeriodEnd, false);

  // stats
  const stats = (await admin.api.get('/v1/admin/stats')).body;
  assert.equal(stats.members.basic, 1);
  assert.equal(stats.members.standard, 1); // the 3-month member from the first test
  assert.equal(stats.mrrCents, 1200 + 1710);
  assert.equal(stats.visits30, 1);
});

test('Stripe webhook: signature checked, duplicates ignored, cancellation ends the card', async () => {
  const m = await member(app, '7805551003', 'basic', 'Andrii Bondar');
  const me = (await m.api.get('/v1/me')).body;
  const subId = [...app.billing.subs.values()].find((s) => s.userId === me.id)!.id;
  const anon = client(app.url);
  const payload = JSON.stringify({ id: 'evt_1', type: 'customer.subscription.deleted', data: { object: { id: subId } } });
  const badSig = await anon.post('/webhooks/stripe', payload, { 'Stripe-Signature': stripeSignature(payload, 'wrong'), 'Content-Type': 'application/json' });
  assert.equal(badSig.status, 400);

  overrides.set(subId, { ...app.billing.subs.get(subId)!, status: 'canceled' });
  const okSig = await anon.post('/webhooks/stripe', payload, { 'Stripe-Signature': stripeSignature(payload, WHSEC), 'Content-Type': 'application/json' });
  assert.equal(okSig.status, 200, JSON.stringify(okSig.body));
  const after = (await m.api.get('/v1/me')).body;
  assert.equal(after.membership.active, false);
  assert.equal(after.membership.status, 'canceled');
  const dup = await anon.post('/webhooks/stripe', payload, { 'Stripe-Signature': stripeSignature(payload, WHSEC), 'Content-Type': 'application/json' });
  assert.equal(dup.body.duplicate, true);
  const code = await m.api.get('/v1/membership/card-code');
  assert.equal(code.status, 409);

  // payment failure: card keeps working while Stripe retries, member gets an email
  const m2 = await member(app, '7805551004', 'basic', 'Iryna');
  const me2 = (await m2.api.get('/v1/me')).body;
  const sub2 = [...app.billing.subs.values()].find((s) => s.userId === me2.id)!;
  overrides.set(sub2.id, { ...sub2, status: 'past_due' });
  const p2 = JSON.stringify({ id: 'evt_2', type: 'invoice.payment_failed', data: { object: { subscription: sub2.id } } });
  assert.equal((await anon.post('/webhooks/stripe', p2, { 'Stripe-Signature': stripeSignature(p2, WHSEC), 'Content-Type': 'application/json' })).status, 200);
  const me2b = (await m2.api.get('/v1/me')).body;
  assert.equal(me2b.membership.status, 'past_due');
  assert.equal(me2b.membership.active, true);
  assert.ok(app.emails.some((e) => e.to === '1004@example.com' && /did not go through/.test(e.subject)));
});

test('help request reaches the team by SMS; admin sees and updates it', async () => {
  const anon = client(app.url);
  const r = await anon.post('/v1/help', { name: 'Petro', phone: '780 555 3001', kind: 'tow', location: '170 St & 87 Ave', note: 'Car in a ditch' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(app.sms.some((s) => s.phone === ADMIN_PHONE && /HELP: tow, Petro/.test(s.text)));
  const admin = await signIn(app, ADMIN_PHONE);
  const list = (await admin.api.get('/v1/admin/requests?status=new')).body;
  assert.equal(list[0].name, 'Petro');
  assert.equal((await admin.api.patch(`/v1/admin/requests/${list[0].id}`, { status: 'done', adminNote: 'towed' })).status, 200);
  assert.equal((await admin.api.get('/v1/admin/requests?status=new')).body.length, 0);
  const bad = await anon.post('/v1/help', { name: 'X', phone: '123-4567', kind: 'tow' });
  assert.equal(bad.body.error.code, 'invalid_phone');
});

test('site config and robots', async () => {
  const s = (await client(app.url).get('/v1/site')).body;
  assert.equal(s.prices.standard, 1800);
  assert.equal(s.cities[0].name, 'Edmonton');
  assert.equal(s.testMode, true);
  const robots = await fetch(app.url + '/robots.txt').then((r) => r.text());
  assert.match(robots, /Disallow: \/account/);
  assert.match(robots, /^Disallow: \/partner\$$/m);
  assert.doesNotMatch(robots, /^Disallow: \/partners?$/m, 'the public catalog stays open to search engines');
});
