import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { client, member, startTestApp, type TestApp } from './helpers.js';
import { sendUpgradeReminders } from '../src/services/upsell.js';

let app: TestApp;
before(async () => {
  app = await startTestApp('upsell');
});
after(async () => app?.close());

test('Basic members get an upgrade email every 60 days, Standard never; the link switches it off', async () => {
  const basic = await member(app, '7805558001', 'basic', 'Bob Basic');
  const std = await member(app, '7805558002', 'standard', 'Sue Std');
  const db = app.ctx.db;

  // just joined: nothing yet
  assert.equal(await sendUpgradeReminders(app.ctx), 0);

  // two months on
  await db.query(`UPDATE memberships SET started_at = now() - interval '61 days'`);
  const before = app.emails.length;
  assert.equal(await sendUpgradeReminders(app.ctx), 1);
  const mail = app.emails.slice(before);
  assert.equal(mail.length, 1);
  assert.equal(mail[0]!.to, '8001@example.com');
  assert.match(mail[0]!.subject, /Standard|Стандарт/);
  assert.match(mail[0]!.text ?? '', /20%/);
  const link = /(\S*\/unsubscribe\?u=[^&\s]+&s=[^\s"]+)/.exec(mail[0]!.text ?? '')?.[1];
  assert.ok(link, 'has an unsubscribe link');
  assert.ok(!app.emails.some((e) => e.to === '8002@example.com' && /Standard|Стандарт/.test(e.subject)));

  // not again within 60 days
  assert.equal(await sendUpgradeReminders(app.ctx), 0);
  // 60 days after the last one: again
  await db.query(`UPDATE memberships SET upgrade_reminded_at = now() - interval '61 days' WHERE upgrade_reminded_at IS NOT NULL`);
  assert.equal(await sendUpgradeReminders(app.ctx), 1);

  // the link: a bad signature is refused, the right one switches offers off
  const url = new URL(link!);
  const u = url.searchParams.get('u')!;
  const anon = client(app.url);
  assert.equal((await anon.post('/v1/unsubscribe', { u, s: 'nope' })).status, 400);
  assert.equal((await anon.post('/v1/unsubscribe', { u, s: url.searchParams.get('s') })).status, 200);
  assert.equal((await basic.api.get('/v1/me')).body.offers, false);
  await db.query(`UPDATE memberships SET upgrade_reminded_at = now() - interval '61 days' WHERE upgrade_reminded_at IS NOT NULL`);
  assert.equal(await sendUpgradeReminders(app.ctx), 0);

  // and back on from the account
  const r = await basic.api.patch('/v1/me', { offers: true });
  assert.equal(r.body.offers, true);
  assert.equal(await sendUpgradeReminders(app.ctx), 1);
});
