// Partner businesses: public catalog, applications, the partner's own page (check a card, record a visit), admin edits.
import { z } from 'zod';
import type { Plan } from '../config.js';
import type { Ctx } from '../ctx.js';
import { isPgCode, maybeOne, one, PgCode, type Queryable } from '../db/db.js';
import { CATEGORIES, CITIES, LANG_CODES, slugify } from '../data.js';
import { bad, forbidden, HttpError, notFound } from '../lib/errors.js';
import { isActive, readCardCode, type MembershipRow } from './membership.js';
import { mailUser, notifyTeam } from './notify.js';
import { carLine, normalizePhone, type CarRow, type UserRow } from './users.js';
import { findGuestPass, isGuestCode } from './guests.js';
import { editPartner, type SelfEdit } from './partner-edits.js';
import { locationsOf, locationsSchema, logoUrl, P_COLS } from './locations.js';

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
  pending_discounts: Partial<Record<Plan, number>> | null;
  location_label: string | null;
  logo_at: string | null;
  /** extra addresses, when the query asked for them (P_COLS) */
  extra_locations?: import('./locations.js').Location[] | null;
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
    locations: locationsOf(p),
    logo: logoUrl(p),
    phone: p.phone,
    website: p.website,
    description: p.description,
    languages: p.languages,
    discounts: { basic: p.discount_basic, standard: p.discount_standard, premium: p.discount_premium },
    terms: p.terms,
    demo: p.is_demo,
  };
}

const adminPartner = (p: PartnerRow) => ({ ...publicPartner(p), email: p.email, status: p.status, pendingDiscounts: p.pending_discounts, contactName: p.contact_name, contactPhone: p.contact_phone, message: p.message, createdAt: p.created_at, approvedAt: p.approved_at });

export async function listPartners(ctx: Ctx, f: { city?: string | null; category?: string | null }) {
  const rows = await ctx.db.query<PartnerRow>(
    `SELECT ${P_COLS} FROM partners p WHERE p.status = 'active'
       AND ($1::text IS NULL OR lower(p.city) = lower($1) OR EXISTS (SELECT 1 FROM partner_locations l WHERE l.partner_id = p.id AND lower(l.city) = lower($1)))
       AND ($2::text IS NULL OR p.category = $2)
     ORDER BY p.is_demo, p.discount_premium DESC, p.name`,
    [f.city || null, f.category || null],
  );
  return rows.map(publicPartner);
}

export async function getPartner(ctx: Ctx, slug: string) {
  const p = await maybeOne<PartnerRow>(ctx.db, `SELECT ${P_COLS} FROM partners p WHERE p.slug = $1 AND p.status = 'active'`, [slug]);
  if (!p) throw notFound('No such partner');
  return publicPartner(p);
}

/** Counts for the home page. */
export async function catalogStats(ctx: Ctx) {
  const r = await one<{ partners: number; cities: number; top: number | null }>(
    ctx.db,
    `SELECT count(*)::int AS partners, max(discount_premium) AS top,
       (SELECT count(DISTINCT c)::int FROM (SELECT lower(city) AS c FROM partners WHERE status = 'active' AND NOT is_demo
          UNION SELECT lower(l.city) FROM partner_locations l JOIN partners q ON q.id = l.partner_id WHERE q.status = 'active' AND NOT q.is_demo) x) AS cities
     FROM partners WHERE status = 'active' AND NOT is_demo`,
  );
  return r;
}

const discount = z.coerce.number().int().min(0).max(100);
/** a partner's discount for a plan: 1% at least */
const offer = z.coerce.number().int().min(1).max(100);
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
  description: z.string().trim().min(30).max(1000),
  languages: z.array(z.enum(LANG_CODES)).min(1).max(4),
  // what the business is ready to offer for each plan (at least 1%); the final numbers are agreed in person
  discountBasic: offer,
  discountStandard: offer,
  // Premium is hidden for now: it takes the Standard value unless given
  discountPremium: offer.optional(),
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
    [await uniqueSlug(ctx.db, a.name, a.city), a.name, a.category, a.city, a.address ?? null, phone, a.email.toLowerCase(), a.website ?? null, a.description, a.languages,
      a.discountBasic, a.discountStandard, a.discountPremium ?? a.discountStandard, a.contactName, a.message ?? null],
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
  const p = await maybeOne<PartnerRow>(ctx.db, `SELECT ${P_COLS} FROM partners p JOIN partner_staff s ON s.partner_id = p.id WHERE s.user_id = $1 AND p.id = $2`, [userId, partnerId]);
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

async function carOf(ctx: Ctx, userId: string) {
  const c = await maybeOne<CarRow>(ctx.db, 'SELECT * FROM member_cars WHERE user_id = $1', [userId]);
  return c ? carLine(c) : null;
}

type Verdict =
  | { valid: false; reason: string; memberNo?: string; name?: string; via?: 'qr' | 'number' | 'guest' }
  | { valid: true; memberNo: string; name: string; via: 'qr' | 'number' | 'guest'; plan: Plan; discount: number; paidUntil: string | null; car: string | null;
      guest?: { name: string; code: string; expiresAt: string }; userId: string; guestPassId?: string };

/** The partner checks a card: by the QR code (short-lived), the member number typed in, or a guest code (G-123456). */
async function check(ctx: Ctx, userId: string, partnerId: string, input: { code?: string; memberNo?: string }): Promise<{ p: PartnerRow; v: Verdict }> {
  const p = await staffPartner(ctx, userId, partnerId);
  let memberNo = input.memberNo;
  let via: 'qr' | 'number' | 'guest' = 'number';
  let guest: { name: string; code: string; expiresAt: string; id: string } | undefined;
  if (input.code) {
    const r = readCardCode(ctx, input.code);
    if (!r) return { p, v: { valid: false, reason: 'invalid_code' } };
    if ('expired' in r) return { p, v: { valid: false, reason: 'code_expired' } };
    memberNo = r.memberNo;
    via = 'qr';
  } else if (memberNo && isGuestCode(memberNo)) {
    const g = await findGuestPass(ctx, partnerId, memberNo);
    if ('error' in g) return { p, v: { valid: false, reason: g.error!, via: 'guest' } };
    const owner = await one<{ member_no: string }>(ctx.db, 'SELECT member_no FROM users WHERE id = $1', [g.pass.user_id]);
    memberNo = owner.member_no;
    via = 'guest';
    guest = { name: g.pass.guest_name, code: g.pass.code, expiresAt: g.pass.expires_at, id: g.pass.id };
  }
  if (!memberNo) throw bad('member_required', 'Enter the member number');
  const u = await memberByNo(ctx, memberNo);
  if (!u) return { p, v: { valid: false, reason: 'not_found' } };
  const m = u.m_plan ? { status: u.m_status!, current_period_end: u.m_end } : null;
  const ok = !u.blocked && isActive(m as Pick<MembershipRow, 'status' | 'current_period_end'> | null, ctx.now());
  const base = { memberNo: u.member_no, name: shortName(u.name), via };
  if (!ok) return { p, v: { valid: false, reason: 'not_active', ...base } };
  return {
    p,
    v: {
      valid: true, ...base, plan: u.m_plan!, discount: discountFor(p, u.m_plan!), paidUntil: u.m_end, userId: u.id,
      // a guest comes in their own car
      car: guest ? null : await carOf(ctx, u.id),
      ...(guest ? { guest: { name: guest.name, code: guest.code, expiresAt: guest.expiresAt }, guestPassId: guest.id } : {}),
    },
  };
}

/** What the partner's page shows (no internal ids). */
export async function verifyMember(ctx: Ctx, userId: string, partnerId: string, input: { code?: string; memberNo?: string }) {
  const { v } = await check(ctx, userId, partnerId, input);
  if (!v.valid) return v;
  const { userId: _u, guestPassId: _g, ...shown } = v;
  return shown;
}

export const redeemSchema = z.object({
  code: z.string().max(200).optional(),
  memberNo: z.string().max(20).optional(),
  // the bill before the discount and what was done: both required, so member, partner and admin see the same full record
  amountCents: z.number().int().min(1).max(10_000_000),
  note: z.string().trim().min(2).max(300),
});

export async function recordVisit(ctx: Ctx, userId: string, partnerId: string, a: z.infer<typeof redeemSchema>) {
  const { v } = await check(ctx, userId, partnerId, a);
  if (!v.valid) throw new HttpError(409, v.reason, 'This card is not valid');
  const saved = Math.round((a.amountCents * v.discount) / 100);
  if (v.guestPassId) {
    // one visit per guest code: the first to mark it used wins
    const used = await ctx.db.query(`UPDATE guest_passes SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id`, [v.guestPassId]);
    if (!used.length) throw new HttpError(409, 'guest_used_up', 'This guest code has already been used');
  }
  const r = await one<{ id: string; created_at: string }>(
    ctx.db,
    `INSERT INTO redemptions(partner_id, user_id, plan, discount_pct, amount_cents, saved_cents, note, recorded_by, guest_pass_id, guest_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, created_at`,
    [partnerId, v.userId, v.plan, v.discount, a.amountCents, saved, a.note, userId, v.guestPassId ?? null, v.guest?.name ?? null],
  );
  return { id: r.id, createdAt: r.created_at, discount: v.discount, amountCents: a.amountCents, savedCents: saved, paidCents: a.amountCents - saved, guest: v.guest?.name ?? null };
}

export async function partnerOverview(ctx: Ctx, userId: string, partnerId: string) {
  const p = await maybeOne<PartnerRow>(ctx.db, `SELECT ${P_COLS} FROM partners p JOIN partner_staff s ON s.partner_id = p.id WHERE s.user_id = $1 AND p.id = $2`, [userId, partnerId]);
  if (!p) throw forbidden('You are not on the staff of this partner');
  const visits = await ctx.db.query<{ id: string; created_at: string; plan: string; discount_pct: number; amount_cents: number | null; saved_cents: number | null; note: string | null; member_no: string; name: string | null; guest_name: string | null }>(
    `SELECT r.id, r.created_at, r.plan, r.discount_pct, r.amount_cents, r.saved_cents, r.note, u.member_no, u.name, r.guest_name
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
    partner: { ...publicPartner(p), status: p.status, email: p.email, pendingDiscounts: p.pending_discounts },
    stats,
    visits: visits.map((v) => ({ id: v.id, at: v.created_at, plan: v.plan, discount: v.discount_pct, amountCents: v.amount_cents, savedCents: v.saved_cents, paidCents: v.amount_cents !== null ? v.amount_cents - (v.saved_cents ?? 0) : null, note: v.note, memberNo: v.member_no, name: shortName(v.name), guest: v.guest_name })),
  };
}

// ---------------------------------------------------------------- admin

export async function adminPartners(ctx: Ctx, status?: string | null) {
  const rows = await ctx.db.query<PartnerRow & { staff: string[] | null; visits: number }>(
    `SELECT ${P_COLS}, (SELECT array_agg(u.phone) FROM partner_staff s JOIN users u ON u.id = s.user_id WHERE s.partner_id = p.id) AS staff,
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
  locations: locationsSchema.optional(),
  status: z.enum(['pending', 'active', 'paused', 'rejected']).optional(),
});

export const adminCreateSchema = partnerEditSchema.extend({
  name: z.string().trim().min(2).max(100),
  category: z.enum(CATEGORIES),
  city: z.string().trim().min(2).max(60),
  /** the owner's mobile: gets the partner page */
  ownerPhone: z.string().trim().max(30).optional().transform((v) => (v ? v : undefined)),
  ownerName: z.string().trim().max(80).optional(),
  /** show in the catalog right away */
  publish: z.boolean().default(false),
});

/** Admin adds a business by hand: card, owner's access and (if asked) publication, in one step. */
export async function adminCreatePartner(ctx: Ctx, adminId: string, a: z.infer<typeof adminCreateSchema>) {
  if (a.ownerPhone && !normalizePhone(a.ownerPhone)) throw bad('invalid_phone', 'Enter a 10-digit Canadian or US number');
  const p = await one<PartnerRow>(
    ctx.db,
    `INSERT INTO partners(slug, name, category, city, status, contact_phone, contact_name) VALUES ($1, $2, $3, $4, 'pending', $5, $6) RETURNING *`,
    [await uniqueSlug(ctx.db, a.name, a.city), a.name, a.category, a.city, a.ownerPhone ? normalizePhone(a.ownerPhone) : null, a.ownerName ?? null],
  );
  const { status: _s, ownerPhone: _o, ownerName: _n, publish, ...card } = a;
  await adminUpdatePartner(ctx, adminId, p.id, { ...card, discountPremium: card.discountPremium ?? card.discountStandard, status: publish ? 'active' : undefined }, { quiet: true });
  // without publishing, the owner gets access when the admin approves it later
  if (!publish && a.ownerPhone) await addStaff(ctx, p.id, a.ownerPhone, a.ownerName);
  return adminPartner(await one<PartnerRow>(ctx.db, `SELECT ${P_COLS} FROM partners p WHERE p.id = $1`, [p.id]));
}

export async function adminUpdatePartner(ctx: Ctx, adminId: string, id: string, e: z.infer<typeof partnerEditSchema>, o: { quiet?: boolean } = {}) {
  const before = await maybeOne<PartnerRow>(ctx.db, 'SELECT * FROM partners WHERE id = $1', [id]);
  if (!before) throw notFound('No such partner');
  const { status, ...card } = e;
  const clean = Object.fromEntries(Object.entries(card).map(([k, v]) => [k, v === null && (k === 'description' || k === 'email') ? undefined : v]));
  await editPartner(ctx, id, clean as SelfEdit, { userId: adminId, admin: true });
  if (status && status !== before.status) {
    await ctx.db.query(`UPDATE partners SET status = $2${status === 'active' ? ', approved_at = coalesce(approved_at, now())' : ''} WHERE id = $1`, [id, status]);
    if (!o.quiet) await ctx.db.query(`INSERT INTO partner_changes(partner_id, user_id, by_admin, field, old_value, new_value, status) VALUES ($1, $2, true, 'status', $3, $4, 'applied')`, [id, adminId, before.status, status]);
  }
  // first publication: the owner (or whoever applied) gets the partner page and an email
  if (status === 'active' && before.status === 'pending' && before.contact_phone) {
    const staff = await addStaff(ctx, id, before.contact_phone, before.contact_name);
    await mailOwner(ctx, staff, id);
  }
  const p = await one<PartnerRow>(ctx.db, `SELECT ${P_COLS} FROM partners p WHERE p.id = $1`, [id]);
  return adminPartner(p);
}

async function mailOwner(ctx: Ctx, userId: string, partnerId: string) {
  const p = await one<{ email: string | null; name: string }>(ctx.db, 'SELECT email, name FROM partners WHERE id = $1', [partnerId]);
  // the partner's email goes on the owner's account when they have none yet
  if (p.email) await ctx.db.query('UPDATE users SET email = coalesce(email, $2) WHERE id = $1', [userId, p.email]);
  await mailUser(ctx, userId, 'partner_approved', { partner: p.name }).catch((e) => ctx.log('partner email failed', e));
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
