import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { Ctx } from '../ctx.js';
import { isPgCode, maybeOne, one, PgCode } from '../db/db.js';
import type { AuthUser } from '../http/router.js';
import { signToken, verifyToken } from '../lib/crypto.js';
import { bad, HttpError } from '../lib/errors.js';
import { CITIES, LANG_CODES } from '../data.js';
import { membershipDto, missingForCheckout, type MembershipRow } from './membership.js';
import { guestStatus } from './guests.js';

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
  offers_opt_out: boolean;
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
export const newMemberNo = () => `PP-${randomInt(200000, 1000000)}`;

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
  const car = await maybeOne<CarRow>(ctx.db, 'SELECT * FROM member_cars WHERE user_id = $1', [userId]);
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
    offers: !u.offers_opt_out,
    membership: m ? membershipDto(m, ctx.now()) : null,
    car: car ? carDto(car, ctx.now(), ctx.cfg.carChangeDays) : null,
    missing: await missingForCheckout(ctx, u),
    guest: m ? await guestStatus(ctx, userId, m) : null,
    partners,
  };
}

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().max(120).optional(),
  lang: z.enum(LANG_CODES).optional(),
  city: z.string().trim().max(60).refine((c) => CITIES.some((x) => x.name === c), 'Choose a city from the list').optional(),
  acceptTerms: z.literal(true).optional(),
  /** upgrade offers by email (every 2 months on Basic) */
  offers: z.boolean().optional(),
});

export async function updateProfile(ctx: Ctx, userId: string, p: z.infer<typeof profileSchema>) {
  await ctx.db.query(
    `UPDATE users SET name = coalesce($2, name), email = coalesce($3, email), lang = coalesce($4, lang), city = coalesce($5, city),
       terms_accepted_at = CASE WHEN $6 AND terms_accepted_at IS NULL THEN now() ELSE terms_accepted_at END,
       offers_opt_out = coalesce(NOT $7::boolean, offers_opt_out)
     WHERE id = $1`,
    [userId, p.name ?? null, p.email?.toLowerCase() ?? null, p.lang ?? null, p.city ?? null, p.acceptTerms === true, p.offers ?? null],
  );
  return getMe(ctx, userId);
}

// ---------------------------------------------------------------- the member's car (one per member)

export interface CarRow {
  user_id: string;
  make: string;
  model: string;
  year: number;
  engine: string;
  plate: string;
  self_changed_at: string | null;
  updated_at: string;
}

export const carSchema = z.object({
  make: z.string().trim().min(2).max(40),
  model: z.string().trim().min(1).max(40),
  year: z.coerce.number().int().min(1950).max(new Date().getFullYear() + 1),
  engine: z.string().trim().min(1).max(20),
  plate: z.string().trim().min(2).max(12).transform((p) => p.toUpperCase().replace(/\s+/g, ' ')),
});

export function carDto(c: CarRow, now: Date, changeDays: number) {
  const next = c.self_changed_at ? new Date(new Date(c.self_changed_at).getTime() + changeDays * 86400_000) : null;
  return {
    make: c.make,
    model: c.model,
    year: c.year,
    engine: c.engine,
    plate: c.plate,
    /** when the member may change the car again themselves; null = now */
    changeableFrom: next && next > now ? next.toISOString() : null,
  };
}

/** One line for partners and admins: "Toyota RAV4 2018 · 2.5L · ABC-1234". */
export const carLine = (c: Pick<CarRow, 'make' | 'model' | 'year' | 'engine' | 'plate'>) => `${c.make} ${c.model} ${c.year} · ${c.engine} · ${c.plate}`;

/**
 * Sets the member's car. The first time is free; after that a member may change it once every CAR_CHANGE_DAYS,
 * an admin at any time.
 */
export async function setCar(ctx: Ctx, userId: string, c: z.infer<typeof carSchema>, byAdmin = false) {
  const cur = await maybeOne<CarRow>(ctx.db, 'SELECT * FROM member_cars WHERE user_id = $1', [userId]);
  const same = cur && cur.make === c.make && cur.model === c.model && cur.year === c.year && cur.engine === c.engine && cur.plate === c.plate;
  if (same) return getMe(ctx, userId);
  if (cur && !byAdmin) {
    const d = carDto(cur, ctx.now(), ctx.cfg.carChangeDays);
    if (d.changeableFrom) throw new HttpError(409, 'car_change_too_soon', 'You can change your car once every 6 months. Write to us if it is urgent.', { changeableFrom: d.changeableFrom });
  }
  await ctx.db.query(
    `INSERT INTO member_cars(user_id, make, model, year, engine, plate, self_changed_at) VALUES ($1, $2, $3, $4, $5, $6, NULL)
     ON CONFLICT (user_id) DO UPDATE SET make = $2, model = $3, year = $4, engine = $5, plate = $6, updated_at = now(),
       self_changed_at = CASE WHEN $7 THEN member_cars.self_changed_at ELSE now() END`,
    [userId, c.make, c.model, c.year, c.engine, c.plate, byAdmin],
  );
  return getMe(ctx, userId);
}
