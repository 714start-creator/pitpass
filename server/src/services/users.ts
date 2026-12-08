import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { Ctx } from '../ctx.js';
import { isPgCode, maybeOne, one, PgCode } from '../db/db.js';
import type { AuthUser } from '../http/router.js';
import { signToken, verifyToken } from '../lib/crypto.js';
import { bad, HttpError } from '../lib/errors.js';
import { LANG_CODES } from '../data.js';
import { membershipDto, type MembershipRow } from './membership.js';

export interface UserRow {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  lang: string;
  is_admin: boolean;
  blocked: boolean;
  member_no: string;
  city: string | null;
  stripe_customer_id: string | null;
  terms_accepted_at: string | null;
  created_at: string;
}

/** Normalizes a North American number to E.164 (+1XXXXXXXXXX). Returns null when invalid. */
export function normalizePhone(input: string): string | null {
  const d = input.replace(/\D/g, '');
  if (d.length === 10 && /^[2-9]/.test(d)) return `+1${d}`;
  if (d.length === 11 && d.startsWith('1') && /^[2-9]/.test(d.slice(1))) return `+${d}`;
  return null;
}

// PP-482913: no 0/1 at the start so it never looks like a phone prefix
const newMemberNo = () => `PP-${randomInt(200000, 1000000)}`;

export async function startOtp(ctx: Ctx, rawPhone: string) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw bad('invalid_phone', 'Enter a 10-digit Canadian or US number');
  const r = await ctx.sms.start(phone);
  return { phone, devCode: ctx.cfg.prod ? undefined : r.devCode };
}

export async function verifyOtp(ctx: Ctx, rawPhone: string, code: string, lang?: string) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw bad('invalid_phone', 'Enter a 10-digit Canadian or US number');
  if (!(await ctx.sms.check(phone, code.trim()))) throw new HttpError(400, 'invalid_code', 'The code is wrong or has expired');
  const isAdmin = ctx.cfg.adminPhones.includes(phone);
  const language = (LANG_CODES as readonly string[]).includes(lang ?? '') ? lang! : 'en';
  let user: UserRow | undefined;
  for (let i = 0; i < 5 && !user; i++) {
    try {
      user = await one<UserRow>(
        ctx.db,
        `INSERT INTO users(phone, is_admin, member_no, lang) VALUES ($1, $2, $3, $4)
         ON CONFLICT (phone) DO UPDATE SET is_admin = users.is_admin OR EXCLUDED.is_admin
         RETURNING *`,
        [phone, isAdmin, newMemberNo(), language],
      );
    } catch (e) {
      if (!isPgCode(e, PgCode.uniqueViolation)) throw e; // member number taken: draw another
    }
  }
  if (!user) throw new Error('could not assign a member number');
  if (user.blocked) throw new HttpError(403, 'account_blocked', 'This account is blocked');
  return { token: signToken(user.id, ctx.cfg.jwtSecret), user: await getMe(ctx, user.id) };
}

export async function authenticate(ctx: Ctx, token: string): Promise<AuthUser | null> {
  const claims = verifyToken(token, ctx.cfg.jwtSecret);
  if (!claims) return null;
  const u = await maybeOne<UserRow>(ctx.db, 'SELECT * FROM users WHERE id = $1', [claims.sub]);
  if (!u) return null;
  return { id: u.id, phone: u.phone, name: u.name, email: u.email, lang: u.lang, isAdmin: u.is_admin, blocked: u.blocked };
}

export async function getMe(ctx: Ctx, userId: string) {
  const u = await one<UserRow>(ctx.db, 'SELECT * FROM users WHERE id = $1', [userId]);
  const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
  const partners = await ctx.db.query<{ id: string; name: string; slug: string; status: string }>(
    'SELECT p.id, p.name, p.slug, p.status FROM partner_staff s JOIN partners p ON p.id = s.partner_id WHERE s.user_id = $1 ORDER BY p.name',
    [userId],
  );
  return {
    id: u.id,
    phone: u.phone,
    name: u.name,
    email: u.email,
    lang: u.lang,
    city: u.city,
    memberNo: u.member_no,
    isAdmin: u.is_admin,
    termsAccepted: u.terms_accepted_at !== null,
    membership: m ? membershipDto(m, ctx.now()) : null,
    partners,
  };
}

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().max(120).optional(),
  lang: z.enum(LANG_CODES).optional(),
  city: z.string().trim().max(60).optional(),
  acceptTerms: z.literal(true).optional(),
});

export async function updateProfile(ctx: Ctx, userId: string, p: z.infer<typeof profileSchema>) {
  await ctx.db.query(
    `UPDATE users SET name = coalesce($2, name), email = coalesce($3, email), lang = coalesce($4, lang), city = coalesce($5, city),
       terms_accepted_at = CASE WHEN $6 AND terms_accepted_at IS NULL THEN now() ELSE terms_accepted_at END
     WHERE id = $1`,
    [userId, p.name ?? null, p.email?.toLowerCase() ?? null, p.lang ?? null, p.city ?? null, p.acceptTerms === true],
  );
  return getMe(ctx, userId);
}
