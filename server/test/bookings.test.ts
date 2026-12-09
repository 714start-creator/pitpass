import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN_PHONE, member, signIn, startTestApp, type TestApp } from './helpers.js';

let app: TestApp;
before(async () => {
  app = await startTestApp('bookings');
});
after(async () => app?.close());

const day = (n: number) => {
  const t = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' }) + 'T12:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

test('a member asks a partner for a visit; the partner sees it, confirms a day; the member is told', async () => {
  const admin = await signIn(app, ADMIN_PHONE);
  const created = await admin.api.post('/v1/admin/partners', {
    name: 'North Side Tires', category: 'tires', city: 'Edmonton', phone: '780-555-3001', email: 'shop@northside.test',
    languages: ['en', 'uk'], discountBasic: 10, discountStandard: 15, description: 'Tires, rims, seasonal changeovers and storage.',
    ownerPhone: '780-555-3002', ownerName: 'Bohdan', publish: true,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const pid = created.body.id;

  const m = await member(app, '7805553010', 'basic', 'Maria Booker');
  const slots = [{ date: day(5), part: 'pm' }, { date: day(2), part: 'am' }, { date: day(3), part: 'pm' }];

  // checks
  const anyone = await signIn(app, '7805553099');
  assert.equal((await anyone.api.post('/v1/bookings', { partnerId: pid, slots, lang: 'en' })).status, 409, 'members only');
  assert.equal((await m.api.post('/v1/bookings', { partnerId: pid, slots, lang: 'ru' })).body.error.code, 'booking_lang');
  assert.equal((await m.api.post('/v1/bookings', { partnerId: pid, slots: [slots[0], slots[0], slots[1]], lang: 'uk' })).body.error.code, 'booking_three_days');
  assert.equal((await m.api.post('/v1/bookings', { partnerId: pid, slots: [{ date: day(0), part: 'am' }, slots[1], slots[2]], lang: 'uk' })).body.error.code, 'booking_dates');
  assert.equal((await m.api.post('/v1/bookings', { partnerId: pid, slots: [{ date: day(61), part: 'am' }, slots[1], slots[2]], lang: 'uk' })).body.error.code, 'booking_dates');

  const before = app.emails.length;
  const ok = await m.api.post('/v1/bookings', { partnerId: pid, slots, lang: 'uk', note: 'Winter tires' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.slots.map((s: any) => s.date), [day(2), day(3), day(5)], 'sorted by date');
  const mails = app.emails.slice(before);
  const toShop = mails.find((e) => e.to === 'shop@northside.test');
  assert.ok(toShop, 'partner gets an email');
  assert.match(toShop!.text, /Maria Booker/);
  assert.match(toShop!.text, /\(780\) 555-3010/);
  assert.match(toShop!.text, /Українська/);
  assert.ok(mails.some((e) => e.to === 'team@example.com'), 'team gets a copy');
  // one open request per partner
  assert.equal((await m.api.post('/v1/bookings', { partnerId: pid, slots, lang: 'uk' })).status, 409);

  // partner side: only its staff
  assert.equal((await m.api.get(`/v1/partner/${pid}/bookings`)).status, 403);
  const owner = await signIn(app, '7805553002');
  const list = (await owner.api.get(`/v1/partner/${pid}/bookings`)).body;
  assert.equal(list.length, 1);
  assert.equal(list[0].member.phone, '+17805553010');
  assert.equal(list[0].car, 'Toyota RAV4 2018 · 2.5L · T3010');
  assert.equal((await owner.api.post(`/v1/partner/${pid}/bookings/${list[0].id}`, { status: 'confirmed' })).status, 400, 'needs the day');
  const n = app.emails.length;
  const conf = await owner.api.post(`/v1/partner/${pid}/bookings/${list[0].id}`, { status: 'confirmed', chosen: 1, note: 'Come at 2 pm' });
  assert.equal(conf.status, 200, JSON.stringify(conf.body));
  const toMember = app.emails.slice(n).find((e) => e.to === '3010@example.com');
  assert.ok(toMember, 'member is told');
  assert.match(toMember!.text, /2 pm/);

  const mine = (await m.api.get('/v1/bookings')).body;
  assert.equal(mine[0].status, 'confirmed');
  assert.equal(mine[0].chosen, 1);
  assert.equal(mine[0].partner.name, 'North Side Tires');

  // the member cancels; the partner can no longer change it
  assert.equal((await m.api.post(`/v1/bookings/${mine[0].id}/cancel`)).status, 200);
  assert.equal((await owner.api.post(`/v1/partner/${pid}/bookings/${list[0].id}`, { status: 'declined' })).status, 404);
  // and can ask again
  assert.equal((await m.api.post('/v1/bookings', { partnerId: pid, slots, lang: 'en' })).status, 200);
  assert.equal((await admin.api.get('/v1/admin/bookings')).body.length, 2);
});
