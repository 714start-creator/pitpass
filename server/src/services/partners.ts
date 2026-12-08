// Partner businesses: public catalog, applications, the partner's own page (check a card, record a visit), admin edits.
import { z } from 'zod';
import type { Plan } from '../config.js';
import type { Ctx } from '../ctx.js';
import { isPgCode, maybeOne, one, PgCode, type Queryable } from '../db/db.js';
import { CATEGORIES, CITIES, LANG_CODES, slugify } from '../data.js';
import { bad, forbidden, HttpError, notFound } from '../lib/errors.js';
import { isActive, readCardCode, type MembershipRow } from './membership.js';
import { mailUser, notifyTeam } from './notify.js';
import { normalizePhone, type UserRow } from './users.js';

export interface PartnerRow {
  id: string;
  slug: string;
  name: string;
  category: string;
  city: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  description: string | null;
  languages: string[];
  discount_basic: number;
  discount_standard: number;
  discount_premium: number;
  terms: string | null;
  status: 'pending' | 'active' | 'paused' | 'rejected';
  contact_name: string | null;
  contact_phone: string | null;
  message: string | null;
  is_demo: boolean;
  created_at: string;
  approved_at: string | null;
}

export const discountFor = (p: PartnerRow, plan: Plan) => (plan === 'premium' ? p.discount_premium : plan === 'standard' ? p.discount_standard : p.discount_basic);

export function publicPartner(p: PartnerRow) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: p.category,
    city: p.city,
    address: p.address,
    phone: p.phone,
    website: p.website,
    description: p.description,
    languages: p.languages,
    discounts: { basic: p.discount_basic, standard: p.discount_standard, premium: p.discount_premium },
    terms: p.terms,
    demo: p.is_demo,
  };
}

const adminPartner = (p: PartnerRow) => ({ ...publicPartner(p), email: p.email, status: p.status, contactName: p.contact_name, contactPhone: p.contact_phone, message: p.message, createdAt: p.created_at, approvedAt: p.approved_at });

export async function listPartners(ctx: Ctx, f: { city?: string | null; category?: string | null }) {
  const rows = await ctx.db.query<PartnerRow>(
    `SELECT * FROM partners WHERE status = 'active'
       AND ($1::text IS NULL OR lower(city) = lower($1)) AND ($2::text IS NULL OR category = $2)
     ORDER BY is_demo, discount_premium DESC, name`,
    [f.city || null, f.category || null],
  );
  return rows.map(publicPartner);
}

export async function getPartner(ctx: Ctx, slug: string) {
  const p = await maybeOne<PartnerRow>(ctx.db, `SELECT * FROM partners WHERE slug = $1 AND status = 'active'`, [slug]);
  if (!p) throw notFound('No such partner');
  return publicPartner(p);
}

/** Counts for the home page. */
export async function catalogStats(ctx: Ctx) {
  const r = await one<{ partners: number; cities: number; top: number | null }>(
    ctx.db,
    `SELECT count(*)::int AS partners, count(DISTINCT lower(city))::int AS cities, max(discount_premium) AS top FROM partners WHERE status = 'active' AND NOT is_demo`,
  );
  return r;
}

const discount = z.coerce.number().int().min(0).max(100);
const optText = (max: number) => z.string().trim().max(max).optional().transform((s) => (s ? s : undefined));

export const applySchema = z.object({
  name: z.string().trim().min(2).max(100),
  category: z.enum(CATEGORIES),
  city: z.string().trim().min(2).max(60),
  address: optText(160),
  phone: z.string().trim().min(7).max(30),
  email: z.string().trim().email().max(120),
  website: optText(200),
  contactName: z.string().trim().min(2).max(80),
  description: optText(1000),
  languages: z.array(z.enum(LANG_CODES)).max(4).default([]),
  // what the business is ready to offer; the final numbers are agreed in person
  discountBasic: discount.optional(),
  discountStandard: discount.optional(),
  discountPremium: discount.optional(),
  message: optText(1500),
});

async function uniqueSlug(q: Queryable, name: string, city: string) {
  const base = slugify(`${name} ${city}`);
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    if (!(await maybeOne(q, 'SELECT 1 FROM partners WHERE slug = $1', [slug]))) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function applyAsPartner(ctx: Ctx, a: z.infer<typeof applySchema>) {
  const phone = normalizePhone(a.phone);
  if (!phone) throw bad('invalid_phone', 'Enter a 10-digit Canadian or US number');
  const recent = await maybeOne(ctx.db, `SELECT 1 FROM partners WHERE contact_phone = $1 AND status = 'pending' AND created_at > now() - interval '1 day'`, [phone]);
  if (recent) throw new HttpError(429, 'already_applied', 'We already have your application. We will call you.');
  const p = await one<PartnerRow>(
    ctx.db,
    `INSERT INTO partners(slug, name, category, city, address, phone, email, website, description, languages,
       discount_basic, discount_standard, discount_premium, contact_name, contact_phone, message, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $6, $15, 'pending') RETURNING *`,
    [await uniqueSlug(ctx.db, a.name, a.city), a.name, a.category, a.city, a.address ?? null, phone, a.email.toLowerCase(), a.website ?? null, a.description ?? null, a.languages,
      a.discountBasic ?? 0, a.discountStandard ?? 0, a.discountPremium ?? 0, a.contactName, a.message ?? null],
  );
  await notifyTeam(
    ctx,
    `New partner application: ${p.name}`,
    `${p.name} (${p.category}), ${p.city}\nContact: ${p.contact_name}, ${phone}, ${p.email}\nOffers: ${p.discount_basic}% / ${p.discount_standard}% / ${p.discount_premium}%\n${p.message ?? ''}`,
    { path: '/admin/partners', replyTo: p.email ?? undefined, sms: `${ctx.cfg.brand}: new partner application — ${p.name}, ${p.city}, ${phone}` },
  );
  return { ok: true };
}

// ---------------------------------------------------------------- the partner's own page

async function staffPartner(ctx: Ctx, userId: string, partnerId: string) {
  const p = await maybeOne<PartnerRow>(ctx.db, 'SELECT p.* FROM partners p JOIN partner_staff s ON s.partner_id = p.id WHERE s.user_id = $1 AND p.id = $2', [userId, partnerId]);
  if (!p) throw forbidden('You are not on the staff of this partner');
  if (p.status !== 'active') throw new HttpError(409, 'partner_inactive', 'This partner is not active yet');
  return p;
}

async function memberByNo(ctx: Ctx, memberNo: string) {
  const no = memberNo.trim().toUpperCase().replace(/^(?!PP-)(\d{6})$/, 'PP-$1');
  return maybeOne<UserRow & { m_plan: Plan | null; m_status: string | null; m_end: string | null }>(
    ctx.db,
    `SELECT u.*, m.plan AS m_plan, m.status AS m_status, m.current_period_end AS m_end
     FROM users u LEFT JOIN memberships m ON m.user_id = u.id WHERE u.member_no = $1`,
    [no],
  );
}

/** First name and last initial: enough to compare with an ID, no more. */
const shortName = (n: string | null) => {
  if (!n) return '';
  const [first, ...rest] = n.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first!;
};

/** The partner checks a card: by the QR code (short-lived) or by the member number typed in. */
export async function verifyMember(ctx: Ctx, userId: string, partnerId: string, input: { code?: string; memberNo?: string }) {
  const p = await staffPartner(ctx, userId, partnerId);
  let memberNo = input.memberNo;
  let via: 'qr' | 'number' = 'number';
  if (input.code) {
    const r = readCardCode(ctx, input.code);
    if (!r) return { valid: false as const, reason: 'invalid_code' };
    if ('expired' in r) return { valid: false as const, reason: 'code_expired' };
    memberNo = r.memberNo;
    via = 'qr';
  }
  if (!memberNo) throw bad('member_required', 'Enter the member number');
  const u = await memberByNo(ctx, memberNo);
  if (!u) return { valid: false as const, reason: 'not_found' };
  const m = u.m_plan ? { status: u.m_status!, current_period_end: u.m_end } : null;
  const ok = !u.blocked && isActive(m as Pick<MembershipRow, 'status' | 'current_period_end'> | null, ctx.now());
  const base = { memberNo: u.member_no, name: shortName(u.name), via };
  if (!ok) return { valid: false as const, reason: 'not_active', ...base };
  return { valid: true as const, ...base, plan: u.m_plan!, discount: discountFor(p, u.m_plan!), paidUntil: u.m_end };
}

export const redeemSchema = z.object({
  code: z.string().max(200).optional(),
  memberNo: z.string().max(20).optional(),
  // the bill before the discount and what was done: both required, so member, partner and admin see the same full record
  amountCents: z.number().int().min(1).max(10_000_000),
  note: z.string().trim().min(2).max(300),
});

export async function recordVisit(ctx: Ctx, userId: string, partnerId: string, a: z.infer<typeof redeemSchema>) {
  const v = await verifyMember(ctx, userId, partnerId, a);
  if (!v.valid) throw new HttpError(409, v.reason, 'This card is not valid');
  const member = (await memberByNo(ctx, v.memberNo))!;
  const saved = Math.round((a.amountCents * v.discount) / 100);
  const r = await one<{ id: string; created_at: string }>(
    ctx.db,
    `INSERT INTO redemptions(partner_id, user_id, plan, discount_pct, amount_cents, saved_cents, note, recorded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, created_at`,
    [partnerId, member.id, v.plan, v.discount, a.amountCents, saved, a.note, userId],
  );
  return { id: r.id, createdAt: r.created_at, discount: v.discount, amountCents: a.amountCents, savedCents: saved, paidCents: a.amountCents - saved };
}

export async function partnerOverview(ctx: Ctx, userId: string, partnerId: string) {
  const p = await maybeOne<PartnerRow>(ctx.db, 'SELECT p.* FROM partners p JOIN partner_staff s ON s.partner_id = p.id WHERE s.user_id = $1 AND p.id = $2', [userId, partnerId]);
  if (!p) throw forbidden('You are not on the staff of this partner');
  const visits = await ctx.db.query<{ id: string; created_at: string; plan: string; discount_pct: number; amount_cents: number | null; saved_cents: number | null; note: string | null; member_no: string; name: string | null }>(
    `SELECT r.id, r.created_at, r.plan, r.discount_pct, r.amount_cents, r.saved_cents, r.note, u.member_no, u.name
     FROM redemptions r JOIN users u ON u.id = r.user_id WHERE r.partner_id = $1 ORDER BY r.created_at DESC LIMIT 100`,
    [partnerId],
  );
  const stats = await one<{ month: number; total: number; members: number }>(
    ctx.db,
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS month, count(*)::int AS total, count(DISTINCT user_id)::int AS members
     FROM redemptions WHERE partner_id = $1`,
    [partnerId],
  );
  return {
    partner: { ...publicPartner(p), status: p.status },
    stats,
    visits: visits.map((v) => ({ id: v.id, at: v.created_at, plan: v.plan, discount: v.discount_pct, amountCents: v.amount_cents, savedCents: v.saved_cents, paidCents: v.amount_cents !== null ? v.amount_cents - (v.saved_cents ?? 0) : null, note: v.note, memberNo: v.member_no, name: shortName(v.name) })),
  };
}

// ---------------------------------------------------------------- admin

export async function adminPartners(ctx: Ctx, status?: string | null) {
  const rows = await ctx.db.query<PartnerRow & { staff: string[] | null; visits: number }>(
    `SELECT p.*, (SELECT array_agg(u.phone) FROM partner_staff s JOIN users u ON u.id = s.user_id WHERE s.partner_id = p.id) AS staff,
       (SELECT count(*)::int FROM redemptions r WHERE r.partner_id = p.id) AS visits
     FROM partners p WHERE ($1::text IS NULL OR p.status = $1)
     ORDER BY CASE p.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, p.created_at DESC`,
    [status || null],
  );
  return rows.map((p) => ({ ...adminPartner(p), staff: p.staff ?? [], visits: p.visits }));
}

export const partnerEditSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  category: z.enum(CATEGORIES).optional(),
  city: z.string().trim().min(2).max(60).optional(),
  address: z.string().trim().max(160).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z.string().trim().max(120).nullable().optional(),
  website: z.string().trim().max(200).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  languages: z.array(z.enum(LANG_CODES)).max(4).optional(),
  discountBasic: discount.optional(),
  discountStandard: discount.optional(),
  discountPremium: discount.optional(),
  terms: z.string().trim().max(500).nullable().optional(),
  status: z.enum(['pending', 'active', 'paused', 'rejected']).optional(),
});

export async function adminCreatePartner(ctx: Ctx, a: z.infer<typeof partnerEditSchema> & { name: string; category: (typeof CATEGORIES)[number]; city: string }) {
  const p = await one<PartnerRow>(ctx.db, `INSERT INTO partners(slug, name, category, city, status) VALUES ($1, $2, $3, $4, 'pending') RETURNING *`, [await uniqueSlug(ctx.db, a.name, a.city), a.name, a.category, a.city]);
  return adminUpdatePartner(ctx, p.id, a);
}

export async function adminUpdatePartner(ctx: Ctx, id: string, e: z.infer<typeof partnerEditSchema>) {
  const before = await maybeOne<PartnerRow>(ctx.db, 'SELECT * FROM partners WHERE id = $1', [id]);
  if (!before) throw notFound('No such partner');
  const cols: [string, unknown][] = [
    ['name', e.name], ['category', e.category], ['city', e.city], ['address', e.address], ['phone', e.phone], ['email', e.email], ['website', e.website],
    ['description', e.description], ['languages', e.languages], ['discount_basic', e.discountBasic], ['discount_standard', e.discountStandard],
    ['discount_premium', e.discountPremium], ['terms', e.terms], ['status', e.status],
  ];
  const set = cols.filter(([, v]) => v !== undefined);
  if (set.length) {
    const sql = set.map(([c], i) => `${c} = $${i + 2}`).join(', ');
    await ctx.db.query(`UPDATE partners SET ${sql}${e.status === 'active' && before.status !== 'active' ? ', approved_at = coalesce(approved_at, now())' : ''} WHERE id = $1`, [id, ...set.map(([, v]) => v)]);
  }
  // first approval: the person who applied gets access to the partner page
  if (e.status === 'active' && before.status === 'pending' && before.contact_phone) {
    const staff = await addStaff(ctx, id, before.contact_phone, before.contact_name);
    await mailOwner(ctx, staff, before.name);
  }
  const p = await one<PartnerRow>(ctx.db, 'SELECT * FROM partners WHERE id = $1', [id]);
  return adminPartner(p);
}

async function mailOwner(ctx: Ctx, userId: string, partner: string) {
  const p = await maybeOne<{ email: string | null }>(ctx.db, 'SELECT email FROM partners WHERE id = (SELECT partner_id FROM partner_staff WHERE user_id = $1 LIMIT 1)', [userId]);
  // the partner's email goes on the owner's account when they have none yet
  if (p?.email) await ctx.db.query('UPDATE users SET email = coalesce(email, $2) WHERE id = $1', [userId, p.email]);
  await mailUser(ctx, userId, 'partner_approved', { partner }).catch((e) => ctx.log('partner email failed', e));
}

/** Gives a phone number access to a partner's page (creates the account if needed). Returns the user id. */
export async function addStaff(ctx: Ctx, partnerId: string, rawPhone: string, name?: string | null): Promise<string> {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw bad('invalid_phone', 'Enter a 10-digit Canadian or US number');
  let user = await maybeOne<{ id: string }>(ctx.db, 'SELECT id FROM users WHERE phone = $1', [phone]);
  for (let i = 0; i < 5 && !user; i++) {
    try {
      user = await one<{ id: string }>(ctx.db, `INSERT INTO users(phone, name, member_no) VALUES ($1, $2, $3) RETURNING id`, [phone, name ?? null, `PP-${Math.floor(200000 + Math.random() * 800000)}`]);
    } catch (e) {
      if (!isPgCode(e, PgCode.uniqueViolation)) throw e;
      user = await maybeOne<{ id: string }>(ctx.db, 'SELECT id FROM users WHERE phone = $1', [phone]);
    }
  }
  await ctx.db.query('INSERT INTO partner_staff(partner_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [partnerId, user!.id]);
  return user!.id;
}

export async function removeStaff(ctx: Ctx, partnerId: string, rawPhone: string) {
  const phone = normalizePhone(rawPhone);
  await ctx.db.query('DELETE FROM partner_staff WHERE partner_id = $1 AND user_id = (SELECT id FROM users WHERE phone = $2)', [partnerId, phone]);
  return { ok: true };
}

export const CITY_NAMES = CITIES.map((c) => c.name);
