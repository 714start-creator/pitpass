import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN_PHONE, client, member, signIn, startTestApp, type TestApp } from './helpers.js';

let app: TestApp;
let pid: string;
let pid2: string;
before(async () => {
  app = await startTestApp('guests');
  const admin = await signIn(app, ADMIN_PHONE);
  // admin adds a business by hand: owner's phone and publish in one go
  const r = await admin.api.post('/v1/admin/partners', {
    name: 'North Tire', category: 'tires', city: 'Edmonton', email: 'north@tire.test', description: 'Seasonal swaps, balancing and storage.',
    languages: ['en', 'ru'], discountBasic: 10, discountStandard: 20, ownerPhone: '780-555-6001', ownerName: 'Oleg', publish: true,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'active');
  pid = r.body.id;
  const r2 = await admin.api.post('/v1/admin/partners', { name: 'Other Garage', category: 'repair', city: 'Edmonton', discountBasic: 5, discountStandard: 10, publish: true });
  pid2 = r2.body.id;
});
after(async () => app?.close());

test('admin-added partner: owner gets the page and an email, catalog shows it', async () => {
  const owner = await signIn(app, '7805556001');
  assert.equal(owner.user.partners[0].id, pid);
  assert.ok(app.emails.some((e) => e.to === 'north@tire.test' && /partner/.test(e.subject)));
  const pub = (await client(app.url).get('/v1/partners?city=edmonton&category=tires')).body;
  assert.equal(pub[0].discounts.standard, 20);
  assert.equal(pub[0].discounts.premium, 20, 'hidden Premium follows Standard');
});

test('guest visit: Standard only, once a month, one use, at the chosen partner', async () => {
  const basic = await member(app, '7805557001', 'basic', 'Bohdan Basic');
  const no = await basic.api.post('/v1/membership/guest', { partnerId: pid, guestName: 'Friend', guestPhone: '780-555-7101' });
  assert.equal(no.body.error.code, 'guest_not_in_plan');

  const std = await member(app, '7805557002', 'standard', 'Svitlana Std');
  const g = await std.api.post('/v1/membership/guest', { partnerId: pid, guestName: 'Mykola Guest', guestPhone: '780-555-7102' });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.match(g.body.code, /^G-\d{6}$/);
  assert.ok(app.sms.some((m) => m.phone === '+17805557102' && m.text.includes(g.body.code) && m.text.includes('North Tire')));
  const again = await std.api.post('/v1/membership/guest', { partnerId: pid, guestName: 'Another', guestPhone: '780-555-7103' });
  assert.equal(again.body.error.code, 'guest_used');
  const me = (await std.api.get('/v1/me')).body;
  assert.equal(me.guest.available, false);
  assert.ok(me.guest.nextAvailableAt);

  const owner = await signIn(app, '7805556001');
  const v = (await owner.api.post(`/v1/partner/${pid}/verify`, { memberNo: g.body.code.toLowerCase() })).body;
  assert.equal(v.valid, true);
  assert.equal(v.via, 'guest');
  assert.equal(v.guest.name, 'Mykola Guest');
  assert.equal(v.discount, 20);
  assert.equal(v.car, null, 'a guest comes in their own car');
  // another partner cannot use it
  const other = await signIn(app, ADMIN_PHONE);
  await other.api.post(`/v1/admin/partners/${pid2}/staff`, { phone: '780-555-6002' });
  const owner2 = await signIn(app, '7805556002');
  assert.equal((await owner2.api.post(`/v1/partner/${pid2}/verify`, { memberNo: g.body.code })).body.reason, 'guest_other_partner');

  const visit = await owner.api.post(`/v1/partner/${pid}/visits`, { memberNo: g.body.code, amountCents: 20000, note: 'winter tires on' });
  assert.equal(visit.status, 200, JSON.stringify(visit.body));
  assert.equal(visit.body.paidCents, 16000);
  assert.equal(visit.body.guest, 'Mykola Guest');
  const twice = await owner.api.post(`/v1/partner/${pid}/visits`, { memberNo: g.body.code, amountCents: 20000, note: 'again' });
  assert.equal(twice.status, 409);
  const ov = (await owner.api.get(`/v1/partner/${pid}`)).body;
  assert.equal(ov.visits[0].guest, 'Mykola Guest');

  // next membership month (the subscription renewed): a new guest visit is possible
  await app.ctx.db.query(`UPDATE memberships SET current_period_end = current_period_end + interval '2 months' WHERE user_id = $1`, [me.id]);
  app.advance(32 * 86400_000);
  assert.equal((await std.api.get('/v1/me')).body.guest.available, true);
  app.advance(-32 * 86400_000);
});

test('partner edits own card: raise applies, cut waits for admin, team is emailed, history kept', async () => {
  const owner = await signIn(app, '7805556001');
  const before = app.emails.length;
  const r = await owner.api.patch(`/v1/partner/${pid}`, { address: '10 Main St', discountBasic: 12, discountStandard: 15 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const st = Object.fromEntries(r.body.changes.map((c: any) => [c.label, c.status]));
  assert.equal(st['Address'], 'applied');
  assert.equal(st['Discount Basic'], 'applied');
  assert.equal(st['Discount Standard'], 'pending');
  const mail = app.emails.slice(before).find((e) => e.to === 'team@example.com');
  assert.ok(mail && /Approval needed/.test(mail.subject) && /Discount Standard: 20% → 15%/.test(mail.text), mail?.text);

  let pub = (await client(app.url).get('/v1/partners?category=tires')).body[0];
  assert.equal(pub.discounts.basic, 12);
  assert.equal(pub.discounts.standard, 20, 'the cut is not public yet');
  assert.equal(pub.address, '10 Main St');
  assert.deepEqual((await owner.api.get(`/v1/partner/${pid}`)).body.partner.pendingDiscounts, { standard: 15, premium: 15 });

  const short = await owner.api.patch(`/v1/partner/${pid}`, { discountBasic: 0 });
  assert.equal(short.status, 400, '0% is not allowed');

  const admin = await signIn(app, ADMIN_PHONE);
  assert.equal((await admin.api.get('/v1/admin/stats')).body.pendingDiscounts, 1);
  assert.equal((await admin.api.post(`/v1/admin/partners/${pid}/pending`, { approve: true })).status, 200);
  pub = (await client(app.url).get('/v1/partners?category=tires')).body[0];
  assert.equal(pub.discounts.standard, 15);
  assert.ok(app.emails.some((e) => e.to === 'north@tire.test' && /approved/.test(e.subject)));
  const hist = (await admin.api.get(`/v1/admin/partners/${pid}/changes`)).body;
  assert.ok(hist.some((h: any) => h.field === 'discount_standard' && h.status === 'approved'));
  assert.ok(hist.some((h: any) => h.field === 'address' && h.status === 'applied'));

  // someone else's partner: refused
  const stranger = await signIn(app, '7805556002');
  assert.equal((await stranger.api.patch(`/v1/partner/${pid}`, { address: 'x' })).status, 403);
});
