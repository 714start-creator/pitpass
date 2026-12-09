import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN_PHONE, member, signIn, startTestApp, type TestApp } from './helpers.js';

let app: TestApp;
before(async () => {
  app = await startTestApp('adminmembers');
});
after(async () => app?.close());

const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

test('admin adds a member with a hand-set plan; the member can use it and sign in', async () => {
  const admin = await signIn(app, ADMIN_PHONE);
  const r = await admin.api.post('/v1/admin/members', {
    phone: '(780) 555-7001', name: 'Ivan Petrenko', email: 'IVAN@example.com', city: 'Edmonton', lang: 'uk',
    car: { make: 'Honda', model: 'Civic', year: 2016, engine: '1.8L', plate: 'abc 123' },
    plan: 'standard', until: inDays(90),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.plan, 'standard');
  assert.equal(r.body.manual, true);
  assert.equal(r.body.email, 'ivan@example.com');
  assert.equal(r.body.carPlate, 'ABC 123');

  // same phone again
  assert.equal((await admin.api.post('/v1/admin/members', { phone: '7805557001', name: 'X' })).status, 409);
  // a plan needs a date
  assert.equal((await admin.api.post('/v1/admin/members', { phone: '7805557002', name: 'Y', plan: 'basic' })).status, 400);

  // the member signs in and has a usable card, without Stripe buttons
  const ivan = await signIn(app, '7805557001');
  const me = (await ivan.api.get('/v1/me')).body;
  assert.equal(me.membership.active, true);
  assert.equal(me.membership.manual, true);
  assert.equal(me.membership.plan, 'standard');
  assert.equal((await ivan.api.get('/v1/membership/card-code')).status, 200);
  // plan change through Stripe is not possible for a hand-set membership
  assert.equal((await ivan.api.post('/v1/membership/plan', { plan: 'basic' })).status, 409);

  // non-admins cannot do any of this
  assert.equal((await ivan.api.post('/v1/admin/members', { phone: '7805557003', name: 'Z' })).status, 403);
});

test('admin edits a profile and changes a hand-set plan, then ends it', async () => {
  const admin = await signIn(app, ADMIN_PHONE);
  const created = (await admin.api.post('/v1/admin/members', { phone: '7805557010', name: 'Olga K', lang: 'ru' })).body;
  assert.equal(created.plan, null);

  const e = await admin.api.patch(`/v1/admin/members/${created.id}`, { name: 'Olga Kovalenko', email: 'olga@example.com', city: 'Calgary', phone: '403 555 7010' });
  assert.equal(e.status, 200, JSON.stringify(e.body));
  assert.equal(e.body.name, 'Olga Kovalenko');
  assert.equal(e.body.phone, '+14035557010');
  assert.equal(e.body.city, 'Calgary');
  // phone that belongs to someone else
  assert.equal((await admin.api.patch(`/v1/admin/members/${created.id}`, { phone: '7805557001' })).status, 409);
  // clear the email
  assert.equal((await admin.api.patch(`/v1/admin/members/${created.id}`, { email: '' })).body.email, null);

  const p1 = await admin.api.post(`/v1/admin/members/${created.id}/plan`, { plan: 'basic', until: inDays(30) });
  assert.equal(p1.status, 200, JSON.stringify(p1.body));
  assert.equal(p1.body.plan, 'basic');
  const p2 = await admin.api.post(`/v1/admin/members/${created.id}/plan`, { plan: 'standard', until: inDays(60) });
  assert.equal(p2.body.plan, 'standard');
  assert.ok(new Date(p2.body.paidUntil).getTime() > Date.now() + 59 * 86400_000);
  assert.equal((await admin.api.post(`/v1/admin/members/${created.id}/plan`, { plan: 'basic', until: '2020-01-01' })).status, 400);

  const end = await admin.api.post(`/v1/admin/members/${created.id}/plan`, { plan: null });
  assert.equal(end.body.status, 'canceled');
  const olga = await signIn(app, '4035557010');
  assert.equal((await olga.api.get('/v1/me')).body.membership.active, false);
});

test('for a member paying through Stripe, the admin plan change goes through Stripe', async () => {
  const admin = await signIn(app, ADMIN_PHONE);
  const m = await member(app, '7805557020', 'basic', 'Card Payer');
  const id = (await m.api.get('/v1/me')).body.id;
  // dates are Stripe's business
  assert.equal((await admin.api.post(`/v1/admin/members/${id}/plan`, { plan: 'standard', until: inDays(90) })).status, 400);
  const r = await admin.api.post(`/v1/admin/members/${id}/plan`, { plan: 'standard' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.plan, 'standard');
  assert.equal(r.body.manual, false);
  // cancel at period end
  const c = await admin.api.post(`/v1/admin/members/${id}/plan`, { plan: null });
  assert.equal(c.body.cancelAtPeriodEnd, true);
  assert.equal((await m.api.get('/v1/me')).body.membership.active, true);
});
