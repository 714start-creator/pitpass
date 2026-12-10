import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN_PHONE, member, signIn, startTestApp, type TestApp } from './helpers.js';

let app: TestApp;
before(async () => {
  app = await startTestApp('locations');
});
after(async () => app?.close());

const day = (n: number) => {
  const t = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' }) + 'T12:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

// smallest valid PNG (1x1)
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

test('a partner with several addresses: catalog by any city, member picks the address, logo upload', async () => {
  const admin = await signIn(app, ADMIN_PHONE);
  const created = await admin.api.post('/v1/admin/partners', {
    name: 'Two Shops Auto', category: 'repair', city: 'Edmonton', email: 'shop@twoshops.test', languages: ['en', 'uk'],
    discountBasic: 10, discountStandard: 15, description: 'Repairs at two locations in Edmonton and one in Calgary.',
    locations: [
      { city: 'Edmonton', address: '10450 82 Ave NW', label: 'South' },
      { city: 'Edmonton', address: '12920 97 St NW', label: 'North' },
      { city: 'Calgary', address: '5815 36 St SE' },
    ],
    ownerPhone: '780-555-4002', ownerName: 'Ivan', publish: true,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const p = created.body;
  assert.equal(p.locations.length, 3);
  assert.deepEqual(p.locations[0], { city: 'Edmonton', address: '10450 82 Ave NW', label: 'South' });
  assert.equal(p.address, '10450 82 Ave NW', 'main address stays on the card');
  assert.equal(p.logo, null);

  // the catalog finds it in Calgary too, by the extra address
  const cal = await admin.api.get('/v1/partners?city=Calgary');
  assert.ok(cal.body.some((x: any) => x.id === p.id));
  const red = await admin.api.get('/v1/partners?city=Red%20Deer');
  assert.ok(!red.body.some((x: any) => x.id === p.id));

  // the owner edits the addresses: drops Calgary, logged in the history
  const owner = await signIn(app, '7805554002');
  const ed = await owner.api.patch(`/v1/partner/${p.id}`, { locations: [{ city: 'Edmonton', address: '10450 82 Ave NW', label: 'South' }, { city: 'St. Albert', address: '1 Inglewood Dr' }] });
  assert.equal(ed.status, 200, JSON.stringify(ed.body));
  assert.ok(ed.body.changes.some((c: any) => c.label === 'Addresses'));
  const after1 = (await admin.api.get(`/v1/partners/${p.slug}`)).body;
  assert.deepEqual(after1.locations.map((l: any) => l.city), ['Edmonton', 'St. Albert']);
  assert.equal((await admin.api.get('/v1/partners?city=Calgary')).body.some((x: any) => x.id === p.id), false);
  assert.equal((await owner.api.patch(`/v1/partner/${p.id}`, { locations: [] })).status, 400, 'at least one address');

  // a visit request must say which address
  const m = await member(app, '7805554010', 'basic', 'Pavlo Two');
  const slots = [{ date: day(2), part: 'am' }, { date: day(3), part: 'pm' }, { date: day(4), part: 'am' }];
  assert.equal((await m.api.post('/v1/bookings', { partnerId: p.id, slots, lang: 'uk' })).body.error.code, 'booking_location');
  const before = app.emails.length;
  const ok = await m.api.post('/v1/bookings', { partnerId: p.id, slots, lang: 'uk', location: 1 });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.location, '1 Inglewood Dr, St. Albert');
  const mail = app.emails.slice(before).find((e) => e.to === 'shop@twoshops.test');
  assert.match(mail!.text, /Address: 1 Inglewood Dr, St\. Albert/);
  const list = (await owner.api.get(`/v1/partner/${p.id}/bookings`)).body;
  assert.equal(list[0].location, '1 Inglewood Dr, St. Albert');

  // logo: only the partner's staff or an admin; pictures only
  const up = (token: string, path: string, body: Buffer, type = 'image/png') =>
    fetch(app.url + path, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': type }, body }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  assert.equal((await up(m.token, `/v1/partner/${p.id}/logo`, PNG)).status, 403);
  assert.equal((await up(owner.token, `/v1/partner/${p.id}/logo`, Buffer.from('<svg onload="alert(1)"></svg>'), 'image/svg+xml')).body.error.code, 'logo_type');
  const done = await up(owner.token, `/v1/partner/${p.id}/logo`, PNG);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.match(done.body.logo, new RegExp(`^/v1/logos/${p.id}\\?v=`));
  const pub = (await admin.api.get(`/v1/partners/${p.slug}`)).body;
  assert.equal(pub.logo, done.body.logo);
  const img = await fetch(app.url + pub.logo);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.match(img.headers.get('cache-control') ?? '', /immutable/);
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
  assert.ok(app.emails.some((e) => /uploaded a logo/.test(e.subject)), 'team is told');
  // admin removes it
  const del = await fetch(app.url + `/v1/admin/partners/${p.id}/logo`, { method: 'DELETE', headers: { Authorization: `Bearer ${admin.token}` } });
  assert.equal(del.status, 200);
  assert.equal((await admin.api.get(`/v1/partners/${p.slug}`)).body.logo, null);
  assert.equal((await fetch(app.url + `/v1/logos/${p.id}`)).status, 404);
});
