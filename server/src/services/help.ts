// "I need help" requests (tow, boost, insurance question…), the contact form, and the admin views of members.
import { z } from 'zod';
import type { Ctx } from '../ctx.js';
import { maybeOne, one } from '../db/db.js';
import { HELP_KINDS } from '../data.js';
import { termPrice, type Plan, type Term } from '../config.js';
import { bad, HttpError, notFound } from '../lib/errors.js';
import { isActive, type MembershipRow } from './membership.js';
import { notifyTeam } from './notify.js';
import { normalizePhone } from './users.js';

export const helpSchema = z.object({
  name: z.string().trim().min(1).max(80),
  phone: z.string().trim().min(7).max(30),
  kind: z.enum(HELP_KINDS),
  location: z.string().trim().max(200).optional(),
  note: z.string().trim().max(1000).optional(),
});

export async function createHelpRequest(ctx: Ctx, userId: string | null, a: z.infer<typeof helpSchema>) {
  const phone = normalizePhone(a.phone);
  if (!phone) throw bad('invalid_phone', 'Enter a 10-digit Canadian or US number');
  const recent = await one<{ n: number }>(ctx.db, `SELECT count(*)::int AS n FROM help_requests WHERE phone = $1 AND created_at > now() - interval '1 hour'`, [phone]);
  if (recent.n >= 5) throw new HttpError(429, 'too_many_requests', 'Too many requests from this number. Call us instead.');
  let plan = '';
  if (userId) {
    const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
    if (isActive(m, ctx.now())) plan = m!.plan;
  }
  const r = await one<{ id: string }>(
    ctx.db,
    'INSERT INTO help_requests(user_id, name, phone, kind, location, note) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [userId, a.name, phone, a.kind, a.location || null, a.note || null],
  );
  const who = plan ? `member (${plan})` : 'not a member';
  await notifyTeam(ctx, `Help request: ${a.kind} — ${a.name}`, `${a.name}, ${phone} — ${who}\nWhere: ${a.location || '—'}\n${a.note || ''}`, {
    path: '/admin/requests',
    sms: `${ctx.cfg.brand} HELP: ${a.kind}, ${a.name} ${phone}${a.location ? `, ${a.location}` : ''}${plan ? ` [${plan}]` : ''}`,
  });
  return { id: r.id };
}

export const contactSchema = z.object({
  name: z.string().trim().min(1).max(80),
  contact: z.string().trim().min(5).max(120),
  message: z.string().trim().min(5).max(3000),
});

export async function createContactMessage(ctx: Ctx, a: z.infer<typeof contactSchema>) {
  await ctx.db.query('INSERT INTO contact_messages(name, contact, message) VALUES ($1, $2, $3)', [a.name, a.contact, a.message]);
  await notifyTeam(ctx, `Message from ${a.name}`, `${a.name} — ${a.contact}\n\n${a.message}`, { replyTo: a.contact.includes('@') ? a.contact : undefined, path: '/admin' });
  return { ok: true };
}

// ---------------------------------------------------------------- admin

export async function adminRequests(ctx: Ctx, status?: string | null) {
  return ctx.db.query(
    `SELECT h.id, h.name, h.phone, h.kind, h.location, h.note, h.status, h.admin_note AS "adminNote", h.created_at AS "createdAt",
       p.name AS "partnerName", h.partner_id AS "partnerId", m.plan AS "memberPlan", u.member_no AS "memberNo"
     FROM help_requests h LEFT JOIN partners p ON p.id = h.partner_id LEFT JOIN users u ON u.id = h.user_id
       LEFT JOIN memberships m ON m.user_id = h.user_id AND m.status IN ('active', 'trialing', 'past_due')
     WHERE ($1::text IS NULL OR h.status = $1) ORDER BY h.created_at DESC LIMIT 300`,
    [status || null],
  );
}

export const requestEditSchema = z.object({
  status: z.enum(['new', 'in_progress', 'done', 'cancelled']).optional(),
  partnerId: z.string().uuid().nullable().optional(),
  adminNote: z.string().trim().max(1000).nullable().optional(),
});

export async function adminUpdateRequest(ctx: Ctx, id: string, e: z.infer<typeof requestEditSchema>) {
  const r = await ctx.db.query(
    `UPDATE help_requests SET status = coalesce($2, status), partner_id = CASE WHEN $3 THEN $4::uuid ELSE partner_id END,
       admin_note = CASE WHEN $5 THEN $6 ELSE admin_note END, updated_at = now() WHERE id = $1 RETURNING id`,
    [id, e.status ?? null, e.partnerId !== undefined, e.partnerId ?? null, e.adminNote !== undefined, e.adminNote ?? null],
  );
  if (!r.length) throw notFound();
  return { ok: true };
}

export async function adminMembers(ctx: Ctx, q?: string | null) {
  const like = q ? `%${q.toLowerCase()}%` : null;
  return ctx.db.query(
    `SELECT u.id, u.member_no AS "memberNo", u.name, u.phone, u.email, u.city, u.lang, u.created_at AS "createdAt", u.blocked,
       m.plan, m.status, m.current_period_end AS "paidUntil", m.cancel_at_period_end AS "cancelAtPeriodEnd", m.months, m.renew_monthly AS "renewMonthly",
       c.make AS "carMake", c.model AS "carModel", c.year AS "carYear", c.engine AS "carEngine", c.plate AS "carPlate",
       (SELECT count(*)::int FROM redemptions r WHERE r.user_id = u.id) AS visits,
       (SELECT coalesce(sum(saved_cents), 0)::int FROM redemptions r WHERE r.user_id = u.id) AS "savedCents"
     FROM users u LEFT JOIN memberships m ON m.user_id = u.id LEFT JOIN member_cars c ON c.user_id = u.id
     WHERE ($1::text IS NULL OR lower(u.name) LIKE $1 OR u.phone LIKE $1 OR lower(u.member_no) LIKE $1 OR lower(u.email) LIKE $1 OR lower(c.plate) LIKE $1)
     ORDER BY u.created_at DESC LIMIT 500`,
    [like],
  );
}

export async function adminSetBlocked(ctx: Ctx, userId: string, blocked: boolean) {
  await ctx.db.query('UPDATE users SET blocked = $2 WHERE id = $1', [userId, blocked]);
  return { ok: true };
}

export async function adminStats(ctx: Ctx) {
  const rows = await ctx.db.query<{ plan: Plan; months: Term; n: number }>(
    `SELECT plan, months, count(*)::int AS n FROM memberships WHERE status IN ('active', 'trialing', 'past_due') GROUP BY plan, months`,
  );
  const members: Record<string, number> = Object.fromEntries(ctx.cfg.visiblePlans.map((p) => [p, 0]));
  let mrr = 0;
  for (const r of rows) {
    members[r.plan] = (members[r.plan] ?? 0) + r.n;
    // prepaid terms count as their monthly share
    mrr += Math.round((termPrice(ctx.cfg, r.plan, r.months) / r.months) * r.n);
  }
  const other = await one<{ users: number; pastDue: number; partners: number; pending: number; pendingDiscounts: number; visits30: number; saved30: number; newRequests: number }>(
    ctx.db,
    `SELECT (SELECT count(*)::int FROM users) AS users,
       (SELECT count(*)::int FROM memberships WHERE status = 'past_due') AS "pastDue",
       (SELECT count(*)::int FROM partners WHERE status = 'active' AND NOT is_demo) AS partners,
       (SELECT count(*)::int FROM partners WHERE status = 'pending') AS pending,
       (SELECT count(*)::int FROM partners WHERE pending_discounts IS NOT NULL) AS "pendingDiscounts",
       (SELECT count(*)::int FROM redemptions WHERE created_at > now() - interval '30 days') AS visits30,
       (SELECT coalesce(sum(saved_cents), 0)::int FROM redemptions WHERE created_at > now() - interval '30 days') AS saved30,
       (SELECT count(*)::int FROM help_requests WHERE status = 'new') AS "newRequests"`,
  );
  return { members, mrrCents: mrr, ...other };
}

export async function adminVisits(ctx: Ctx) {
  return ctx.db.query(
    `SELECT r.id, r.created_at AS at, r.plan, r.discount_pct AS discount, r.amount_cents AS "amountCents", r.saved_cents AS "savedCents",
       r.amount_cents - coalesce(r.saved_cents, 0) AS "paidCents", r.note, r.guest_name AS guest, p.name AS partner, u.member_no AS "memberNo", u.name AS member
     FROM redemptions r JOIN partners p ON p.id = r.partner_id JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC LIMIT 500`,
  );
}

export async function adminMessages(ctx: Ctx) {
  return ctx.db.query('SELECT id, name, contact, message, created_at AS "createdAt" FROM contact_messages ORDER BY created_at DESC LIMIT 200');
}
