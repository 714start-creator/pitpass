// Changes to a partner's card, by the partner or by an admin, with a history.
// A partner's changes apply at once and the team gets an email, except a lower discount: that waits for an admin.
import { z } from 'zod';
import type { Plan } from '../config.js';
import type { Ctx } from '../ctx.js';
import { maybeOne, one } from '../db/db.js';
import { CATEGORIES, LANG_CODES } from '../data.js';
import { forbidden, notFound } from '../lib/errors.js';
import { layout } from '../providers/email.js';
import { notifyTeam } from './notify.js';
import type { PartnerRow } from './partners.js';
import { locationsOf, locationsSchema, P_COLS, type Location } from './locations.js';

const optNull = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === '' ? null : v));
const offer = z.coerce.number().int().min(1).max(100);

/** What a partner may change on their own card. */
export const selfEditSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  category: z.enum(CATEGORIES).optional(),
  city: z.string().trim().min(2).max(60).optional(),
  address: optNull(160),
  phone: optNull(30),
  // empty = keep as it is
  email: z.union([z.literal(''), z.string().trim().email().max(120)]).optional().transform((v) => (v ? v : undefined)),
  website: optNull(200),
  description: z.string().trim().min(30).max(1000).optional(),
  languages: z.array(z.enum(LANG_CODES)).min(1).max(4).optional(),
  terms: optNull(500),
  locations: locationsSchema.optional(),
  discountBasic: offer.optional(),
  discountStandard: offer.optional(),
  discountPremium: offer.optional(),
});
export type SelfEdit = z.infer<typeof selfEditSchema>;

const TEXT_FIELDS = [
  ['name', 'name', 'Name'],
  ['category', 'category', 'Category'],
  ['city', 'city', 'City'],
  ['address', 'address', 'Address'],
  ['phone', 'phone', 'Phone'],
  ['email', 'email', 'Email'],
  ['website', 'website', 'Website'],
  ['description', 'description', 'Description'],
  ['terms', 'terms', 'Conditions'],
] as const;
const DISCOUNTS: [Plan, 'discountBasic' | 'discountStandard' | 'discountPremium', `discount_${Plan}`][] = [
  ['basic', 'discountBasic', 'discount_basic'],
  ['standard', 'discountStandard', 'discount_standard'],
  ['premium', 'discountPremium', 'discount_premium'],
];
const PLAN_LABEL: Record<Plan, string> = { basic: 'Basic', standard: 'Standard', premium: 'Premium' };

interface Change {
  field: string;
  label: string;
  old: string | null;
  new: string | null;
  status: 'applied' | 'pending';
}

async function log(ctx: Ctx, partnerId: string, userId: string | null, byAdmin: boolean, changes: Change[]) {
  for (const c of changes)
    await ctx.db.query(
      'INSERT INTO partner_changes(partner_id, user_id, by_admin, field, old_value, new_value, status) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [partnerId, userId, byAdmin, c.field, c.old, c.new, c.status],
    );
}

const show = (v: unknown) => (v === null || v === undefined || v === '' ? null : Array.isArray(v) ? v.join(', ') : String(v));

/**
 * Applies an edit. Partners: a discount below the current one goes to `pending_discounts` for an admin to approve;
 * everything else applies at once. Admins: everything applies. Returns the changes made.
 */
export async function editPartner(ctx: Ctx, partnerId: string, e: SelfEdit, who: { userId: string | null; admin: boolean }) {
  const p = await maybeOne<PartnerRow>(ctx.db, `SELECT ${P_COLS} FROM partners p WHERE p.id = $1`, [partnerId]);
  if (!p) throw notFound('No such partner');
  const changes: Change[] = [];
  const set: Record<string, unknown> = {};

  // addresses: the first is the main one (partners.city/address), the rest live in partner_locations
  let extras: Location[] | null = null;
  if (e.locations) {
    const locs = e.locations;
    const [main, ...rest] = locs;
    e = { ...e, city: main!.city, address: main!.address };
    const line = (ls: Location[]) => ls.map((l) => [l.label, l.address, l.city].filter(Boolean).join(', ')).join(' | ') || null;
    const before = locationsOf(p);
    const after: Location[] = locs.map((l) => ({ city: l.city, address: l.address ?? null, label: l.label ?? null }));
    if (line(before) !== line(after)) {
      if ((p.location_label ?? null) !== (main!.label ?? null)) set.location_label = main!.label ?? null;
      extras = rest.map((l) => ({ city: l.city, address: l.address ?? null, label: l.label ?? null }));
      if (before.length > 1 || after.length > 1) changes.push({ field: 'locations', label: 'Addresses', old: line(before), new: line(after), status: 'applied' });
    }
  }

  for (const [key, col, label] of TEXT_FIELDS) {
    const v = e[key];
    if (v === undefined) continue;
    const next = key === 'email' && typeof v === 'string' ? v.toLowerCase() : v;
    if ((p[col] ?? null) === (next ?? null)) continue;
    set[col] = next;
    changes.push({ field: col, label, old: show(p[col]), new: show(next), status: 'applied' });
  }
  if (e.languages && e.languages.slice().sort().join() !== p.languages.slice().sort().join()) {
    set.languages = e.languages;
    changes.push({ field: 'languages', label: 'Languages', old: show(p.languages), new: show(e.languages), status: 'applied' });
  }

  // while Premium is hidden it follows Standard
  const premiumHidden = !ctx.cfg.visiblePlans.includes('premium');
  const want: Partial<Record<Plan, number>> = {};
  for (const [plan, key] of DISCOUNTS) if (e[key] !== undefined) want[plan] = e[key]!;
  if (premiumHidden && want.standard !== undefined) want.premium = want.standard;
  const pending: Partial<Record<Plan, number>> = { ...(p.pending_discounts ?? {}) };
  for (const [plan, , col] of DISCOUNTS) {
    const next = want[plan];
    if (next === undefined) continue;
    const cur = p[col];
    if (next === cur) {
      delete pending[plan]; // asked to go back to what it is: nothing waits
      continue;
    }
    const silent = premiumHidden && plan === 'premium';
    if (next < cur && !who.admin) {
      pending[plan] = next;
      if (!silent) changes.push({ field: col, label: `Discount ${PLAN_LABEL[plan]}`, old: `${cur}%`, new: `${next}%`, status: 'pending' });
    } else {
      set[col] = next;
      delete pending[plan];
      if (!silent) changes.push({ field: col, label: `Discount ${PLAN_LABEL[plan]}`, old: `${cur}%`, new: `${next}%`, status: 'applied' });
    }
  }
  const pendingJson = Object.keys(pending).length ? pending : null;
  if (JSON.stringify(pendingJson) !== JSON.stringify(p.pending_discounts ?? null)) set.pending_discounts = pendingJson === null ? null : JSON.stringify(pendingJson);

  const cols = Object.keys(set);
  if (cols.length) {
    await ctx.db.query(`UPDATE partners SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [partnerId, ...cols.map((c) => set[c])]);
  }
  if (extras) {
    await ctx.db.query('DELETE FROM partner_locations WHERE partner_id = $1', [partnerId]);
    for (const [i, l] of extras.entries())
      await ctx.db.query('INSERT INTO partner_locations(partner_id, position, city, address, label) VALUES ($1, $2, $3, $4, $5)', [partnerId, i + 1, l.city, l.address, l.label]);
  }
  if (changes.length) {
    await log(ctx, partnerId, who.userId, who.admin, changes);
    if (!who.admin) {
      const waiting = changes.some((c) => c.status === 'pending');
      const editor = who.userId ? await maybeOne<{ phone: string; name: string | null }>(ctx.db, 'SELECT phone, name FROM users WHERE id = $1', [who.userId]) : null;
      const lines = changes.map((c) => `${c.label}: ${c.old ?? '—'} → ${c.new ?? '—'}${c.status === 'pending' ? '   [NEEDS APPROVAL]' : ''}`);
      await notifyTeam(
        ctx,
        `${waiting ? 'Approval needed: ' : ''}${p.name} changed their card`,
        `${p.name} (${p.city})\nChanged by: ${editor?.name ?? ''} ${editor?.phone ?? ''}\n\n${lines.join('\n')}${waiting ? '\n\nThe lower discount is not shown to members until you approve it.' : ''}`,
        { path: '/admin/partners' },
      );
    }
  }
  return { changes: changes.map(({ label, old, new: n, status }) => ({ label, old, new: n, status })) };
}

/** The partner edits their own card from the partner page. */
export async function editOwnPartner(ctx: Ctx, userId: string, partnerId: string, e: SelfEdit) {
  const staff = await maybeOne(ctx.db, 'SELECT 1 FROM partner_staff WHERE user_id = $1 AND partner_id = $2', [userId, partnerId]);
  if (!staff) throw forbidden('You are not on the staff of this partner');
  return editPartner(ctx, partnerId, e, { userId, admin: false });
}

/** Admin approves or rejects the discount cuts a partner asked for. */
export async function decidePending(ctx: Ctx, adminId: string, partnerId: string, approve: boolean) {
  const p = await maybeOne<PartnerRow>(ctx.db, 'SELECT * FROM partners WHERE id = $1', [partnerId]);
  if (!p) throw notFound('No such partner');
  const pending = p.pending_discounts ?? {};
  if (approve) {
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const [plan, , col] of DISCOUNTS) {
      if (pending[plan] === undefined) continue;
      vals.push(pending[plan]);
      sets.push(`${col} = $${vals.length + 1}`);
    }
    if (sets.length) await ctx.db.query(`UPDATE partners SET ${sets.join(', ')} WHERE id = $1`, [partnerId, ...vals]);
  }
  await ctx.db.query('UPDATE partners SET pending_discounts = NULL WHERE id = $1', [partnerId]);
  await ctx.db.query(`UPDATE partner_changes SET status = $2, decided_at = now(), user_id = coalesce(user_id, $3) WHERE partner_id = $1 AND status = 'pending'`, [partnerId, approve ? 'approved' : 'rejected', adminId]);
  if (p.email && Object.keys(pending).length) {
    const list = DISCOUNTS.filter(([plan]) => pending[plan] !== undefined && (plan !== 'premium' || ctx.cfg.visiblePlans.includes('premium')))
      .map(([plan, , col]) => `${PLAN_LABEL[plan]}: ${p[col]}% → ${pending[plan]}%`).join('\n');
    const title = approve ? 'Your new discount is approved' : 'Your discount change was not approved';
    const body = `${p.name}\n\n${list}\n\n${approve ? 'Members now see the new discount.' : 'Members keep seeing the current discount. Write to us if you have questions.'}`;
    const { html, text } = layout({ brand: ctx.cfg.brand, title, body, button: { text: 'Partner page', url: `${ctx.cfg.publicUrl}/partner` }, footer: `${ctx.cfg.brand} partner notification` });
    await ctx.email.send({ to: p.email, subject: `${ctx.cfg.brand}: ${title}`, html, text }).catch((e) => ctx.log('partner email failed', e));
  }
  return { ok: true };
}

export async function partnerChanges(ctx: Ctx, partnerId: string) {
  return ctx.db.query(
    `SELECT c.id, c.field, c.old_value AS "old", c.new_value AS "new", c.status, c.by_admin AS "byAdmin", c.created_at AS "at", c.decided_at AS "decidedAt",
       u.phone, u.name
     FROM partner_changes c LEFT JOIN users u ON u.id = c.user_id WHERE c.partner_id = $1 ORDER BY c.created_at DESC LIMIT 200`,
    [partnerId],
  );
}

export async function pendingCount(ctx: Ctx) {
  return (await one<{ n: number }>(ctx.db, 'SELECT count(*)::int AS n FROM partners WHERE pending_discounts IS NOT NULL')).n;
}
