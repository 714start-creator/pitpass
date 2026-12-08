// Guest visit: a Standard member gives one visit a month at one partner to a friend or relative.
// The guest gets a one-time code by SMS; the partner checks it like a member card; after one visit it is used up.
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { Ctx } from '../ctx.js';
import { maybeOne, one } from '../db/db.js';
import { bad, HttpError, notFound } from '../lib/errors.js';
import { isActive, type MembershipRow } from './membership.js';
import { normalizePhone } from './users.js';

interface PassRow {
  id: string;
  user_id: string;
  partner_id: string;
  guest_name: string;
  guest_phone: string;
  code: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

/** Start of the current membership month: the monthly anniversary of the start date that last passed. */
export function membershipMonthStart(started: Date, now: Date): Date {
  let months = (now.getUTCFullYear() - started.getUTCFullYear()) * 12 + (now.getUTCMonth() - started.getUTCMonth());
  const at = (n: number) => {
    const d = new Date(started);
    d.setUTCMonth(d.getUTCMonth() + n);
    return d;
  };
  if (at(months) > now) months -= 1;
  return at(Math.max(0, months));
}

/** What the account shows: may the member give a visit now, the last pass, and when the next one is possible. */
export async function guestStatus(ctx: Ctx, userId: string, m: MembershipRow) {
  const allowedPlan = ctx.cfg.guestPlans.includes(m.plan);
  const now = ctx.now();
  const from = membershipMonthStart(new Date(m.started_at), now);
  const next = new Date(from);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const last = await maybeOne<PassRow & { partner_name: string; partner_slug: string }>(
    ctx.db,
    `SELECT g.*, p.name AS partner_name, p.slug AS partner_slug FROM guest_passes g JOIN partners p ON p.id = g.partner_id
     WHERE g.user_id = $1 ORDER BY g.created_at DESC LIMIT 1`,
    [userId],
  );
  const usedThisMonth = Boolean(last && new Date(last.created_at) >= from);
  return {
    allowedPlan,
    available: allowedPlan && isActive(m, now) && !usedThisMonth,
    nextAvailableAt: usedThisMonth ? next.toISOString() : null,
    last: last
      ? {
          code: last.code,
          guestName: last.guest_name,
          guestPhone: last.guest_phone,
          partner: last.partner_name,
          partnerSlug: last.partner_slug,
          createdAt: last.created_at,
          expiresAt: last.expires_at,
          usedAt: last.used_at,
        }
      : null,
  };
}

export const guestSchema = z.object({
  partnerId: z.string().uuid(),
  guestName: z.string().trim().min(2).max(80),
  guestPhone: z.string().trim().min(7).max(30),
});

const newCode = () => `G-${randomInt(100000, 1000000)}`;

export async function createGuestPass(ctx: Ctx, userId: string, a: z.infer<typeof guestSchema>) {
  const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
  if (!m || !isActive(m, ctx.now())) throw new HttpError(409, 'no_membership', 'You have no active membership');
  if (!ctx.cfg.guestPlans.includes(m.plan)) throw new HttpError(403, 'guest_not_in_plan', 'Guest visits come with the Standard plan');
  const st = await guestStatus(ctx, userId, m);
  if (!st.available) throw new HttpError(409, 'guest_used', 'You have already given a guest visit this month', { nextAvailableAt: st.nextAvailableAt });
  const phone = normalizePhone(a.guestPhone);
  if (!phone) throw bad('invalid_phone', 'Enter a 10-digit Canadian or US number');
  const me = await one<{ phone: string; name: string | null }>(ctx.db, 'SELECT phone, name FROM users WHERE id = $1', [userId]);
  if (phone === me.phone) throw bad('guest_is_member', 'The guest must be someone else');
  const partner = await maybeOne<{ id: string; name: string; slug: string; address: string | null }>(ctx.db, `SELECT id, name, slug, address FROM partners WHERE id = $1 AND status = 'active'`, [a.partnerId]);
  if (!partner) throw notFound('No such partner');
  const expires = new Date(ctx.now().getTime() + ctx.cfg.guestPassDays * 86400_000);
  let pass: PassRow | undefined;
  for (let i = 0; i < 5 && !pass; i++) {
    pass = (await ctx.db.query<PassRow>(
      `INSERT INTO guest_passes(user_id, partner_id, guest_name, guest_phone, code, expires_at) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (code) DO NOTHING RETURNING *`,
      [userId, partner.id, a.guestName, phone, newCode(), expires.toISOString()],
    ))[0];
  }
  if (!pass) throw new Error('could not create a guest code');
  const from = (me.name ?? '').split(/\s+/)[0] || ctx.cfg.brand;
  const until = expires.toISOString().slice(0, 10);
  await ctx.sms
    .send(phone, `${from} gave you a ${ctx.cfg.brand} guest visit at ${partner.name}${partner.address ? `, ${partner.address}` : ''}. Show code ${pass.code} before you pay. One visit, valid until ${until}. ${ctx.cfg.publicUrl}/partners/${partner.slug}`)
    .catch((e) => ctx.log('guest SMS failed', e));
  return { code: pass.code, expiresAt: pass.expires_at };
}

export const isGuestCode = (s: string) => /^G-?\d{6}$/i.test(s.trim());
export const normalizeGuestCode = (s: string) => `G-${s.trim().replace(/\D/g, '')}`;

/** The pass behind a guest code, when it is for this partner and still usable. */
export async function findGuestPass(ctx: Ctx, partnerId: string, code: string) {
  const g = await maybeOne<PassRow>(ctx.db, 'SELECT * FROM guest_passes WHERE code = $1', [normalizeGuestCode(code)]);
  if (!g) return { error: 'not_found' as const };
  if (g.partner_id !== partnerId) return { error: 'guest_other_partner' as const };
  if (g.used_at) return { error: 'guest_used_up' as const };
  if (new Date(g.expires_at) < ctx.now()) return { error: 'guest_expired' as const };
  return { pass: g };
}
