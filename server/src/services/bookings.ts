// Visit requests: a member picks three days (morning or afternoon each) and a language at a partner;
// the partner gets an email and a list on the partner page, calls the member back and marks the agreed day.
import { z } from 'zod';
import type { Ctx } from '../ctx.js';
import { maybeOne, one } from '../db/db.js';
import { bad, conflict, forbidden, HttpError, notFound } from '../lib/errors.js';
import { layout } from '../providers/email.js';
import { isActive, type MembershipRow } from './membership.js';
import { carLine, type CarRow } from './users.js';
import { notifyTeam } from './notify.js';
import type { PartnerRow } from './partners.js';
import { locationsOf, P_COLS, type Location } from './locations.js';

const locationText = (l: Location) => [l.label, l.address, l.city && !(l.address ?? '').includes(l.city) ? l.city : ''].filter(Boolean).join(', ');

type L = 'en' | 'uk' | 'ru' | 'fr';
const LANGS: L[] = ['en', 'uk', 'ru', 'fr'];
/** how far ahead a member can ask */
export const BOOK_AHEAD_DAYS = 60;
/** open requests a member may have at once */
const MAX_OPEN = 5;

const slot = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), part: z.enum(['am', 'pm']) });
export const bookingSchema = z.object({
  partnerId: z.string().uuid(),
  slots: z.array(slot).length(3),
  lang: z.string().trim().min(2).max(8),
  note: z.string().trim().max(500).optional(),
  /** which of the partner's addresses (index in partner.locations), when it has more than one */
  location: z.number().int().min(0).max(9).optional(),
});
export const bookingDecisionSchema = z.object({
  status: z.enum(['confirmed', 'declined']),
  /** which of the three days was agreed (0..2), for confirmed */
  chosen: z.number().int().min(0).max(2).optional(),
  note: z.string().trim().max(300).optional(),
});

interface BookingRow {
  id: string;
  user_id: string;
  partner_id: string;
  slots: { date: string; part: 'am' | 'pm' }[];
  lang: string;
  note: string | null;
  car: string | null;
  location: string | null;
  status: 'new' | 'confirmed' | 'declined' | 'cancelled';
  chosen: number | null;
  partner_note: string | null;
  created_at: string;
  updated_at: string;
}

/** Today in Alberta as YYYY-MM-DD. */
function todayAlberta(now: Date) {
  return now.toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });
}
function addDays(d: string, n: number) {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
const validDate = (d: string) => !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;

export async function createBooking(ctx: Ctx, userId: string, b: z.infer<typeof bookingSchema>) {
  const m = await maybeOne<MembershipRow>(ctx.db, 'SELECT * FROM memberships WHERE user_id = $1', [userId]);
  if (!isActive(m, ctx.now())) throw new HttpError(409, 'no_membership', 'Visit requests are for members');
  const p = await maybeOne<PartnerRow>(ctx.db, `SELECT ${P_COLS} FROM partners p WHERE p.id = $1 AND p.status = 'active'`, [b.partnerId]);
  if (!p) throw notFound('No such partner');
  // with several addresses the member says which one
  const locs = locationsOf(p).filter((l) => l.address);
  let location: string | null = null;
  if (locs.length > 1) {
    const l = b.location !== undefined ? locs[b.location] : undefined;
    if (!l) throw bad('booking_location', 'Choose the address');
    location = locationText(l);
  } else if (locs.length === 1) location = locationText(locs[0]!);

  const today = todayAlberta(ctx.now());
  const last = addDays(today, BOOK_AHEAD_DAYS);
  const days = new Set<string>();
  for (const s of b.slots) {
    if (!validDate(s.date) || s.date <= today || s.date > last) throw bad('booking_dates', `Choose days from tomorrow to ${BOOK_AHEAD_DAYS} days ahead`);
    days.add(s.date);
  }
  if (days.size !== 3) throw bad('booking_three_days', 'Choose three different days');
  const langs = p.languages.length ? p.languages : ['en'];
  if (!langs.includes(b.lang)) throw bad('booking_lang', 'Choose one of the languages this partner speaks');

  const open = await one<{ n: number; here: number }>(
    ctx.db,
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE partner_id = $2)::int AS here FROM booking_requests WHERE user_id = $1 AND status = 'new'`,
    [userId, p.id],
  );
  if (open.here) throw conflict('booking_open', 'You already have a request waiting at this partner');
  if (open.n >= MAX_OPEN) throw conflict('booking_too_many', 'Too many requests are waiting: wait for partners to call you back');

  const car = await maybeOne<CarRow>(ctx.db, 'SELECT * FROM member_cars WHERE user_id = $1', [userId]);
  const slots = [...b.slots].sort((x, y) => (x.date + x.part).localeCompare(y.date + y.part));
  const row = await one<BookingRow>(
    ctx.db,
    `INSERT INTO booking_requests(user_id, partner_id, slots, lang, note, car, location) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [userId, p.id, JSON.stringify(slots), b.lang, b.note || null, car ? carLine(car) : null, location],
  );
  await tellPartner(ctx, p, row, userId).catch((e) => ctx.log('booking email to partner failed', e));
  return memberDto(row, p);
}

export async function myBookings(ctx: Ctx, userId: string) {
  const rows = await ctx.db.query<BookingRow & { p_name: string; p_slug: string; p_phone: string | null; p_address: string | null }>(
    `SELECT b.*, p.name AS p_name, p.slug AS p_slug, p.phone AS p_phone, p.address AS p_address
       FROM booking_requests b JOIN partners p ON p.id = b.partner_id
      WHERE b.user_id = $1 ORDER BY b.created_at DESC LIMIT 30`,
    [userId],
  );
  return rows.map((r) => ({ ...memberDto(r), partner: { name: r.p_name, slug: r.p_slug, phone: r.p_phone, address: r.location ?? r.p_address } }));
}

export async function cancelBooking(ctx: Ctx, userId: string, id: string) {
  const r = await ctx.db.query(
    `UPDATE booking_requests SET status = 'cancelled', updated_at = now() WHERE id = $1 AND user_id = $2 AND status IN ('new', 'confirmed') RETURNING id`,
    [id, userId],
  );
  if (!r.length) throw notFound('No such request');
  return { ok: true };
}

function memberDto(r: BookingRow, _p?: PartnerRow) {
  return { id: r.id, slots: r.slots, lang: r.lang, note: r.note, location: r.location, status: r.status, chosen: r.chosen, partnerNote: r.partner_note, createdAt: r.created_at };
}

// ---------------------------------------------------------------- partner side

async function staffPartner(ctx: Ctx, userId: string, partnerId: string) {
  const p = await maybeOne<PartnerRow>(ctx.db, `SELECT ${P_COLS} FROM partners p JOIN partner_staff s ON s.partner_id = p.id WHERE s.user_id = $1 AND p.id = $2`, [userId, partnerId]);
  if (!p) throw forbidden('You are not on the staff of this partner');
  return p;
}

export async function partnerBookings(ctx: Ctx, userId: string, partnerId: string) {
  await staffPartner(ctx, userId, partnerId);
  const rows = await ctx.db.query<BookingRow & { name: string | null; phone: string; email: string | null; member_no: string; plan: string | null }>(
    `SELECT b.*, u.name, u.phone, u.email, u.member_no, m.plan
       FROM booking_requests b JOIN users u ON u.id = b.user_id LEFT JOIN memberships m ON m.user_id = b.user_id
      WHERE b.partner_id = $1 AND (b.status = 'new' OR b.updated_at > now() - interval '60 days')
      ORDER BY (b.status = 'new') DESC, b.created_at DESC LIMIT 100`,
    [partnerId],
  );
  return rows.map((r) => ({
    id: r.id, slots: r.slots, lang: r.lang, note: r.note, car: r.car, location: r.location, status: r.status, chosen: r.chosen, partnerNote: r.partner_note, createdAt: r.created_at,
    member: { name: r.name, phone: r.phone, email: r.email, memberNo: r.member_no, plan: r.plan },
  }));
}

export async function decideBooking(ctx: Ctx, userId: string, partnerId: string, id: string, d: z.infer<typeof bookingDecisionSchema>) {
  const p = await staffPartner(ctx, userId, partnerId);
  if (d.status === 'confirmed' && d.chosen === undefined) throw bad('booking_choose', 'Pick the day you agreed on');
  const row = await maybeOne<BookingRow>(
    ctx.db,
    `UPDATE booking_requests SET status = $3, chosen = $4, partner_note = $5, updated_at = now()
      WHERE id = $1 AND partner_id = $2 AND status IN ('new', 'confirmed') RETURNING *`,
    [id, partnerId, d.status, d.status === 'confirmed' ? d.chosen : null, d.note || null],
  );
  if (!row) throw notFound('No such request, or the member cancelled it');
  await tellMember(ctx, p, row).catch((e) => ctx.log('booking email to member failed', e));
  return { ok: true };
}

export async function adminBookings(ctx: Ctx) {
  return ctx.db.query(
    `SELECT b.id, b.slots, b.lang, b.note, b.car, b.location, b.status, b.chosen, b.created_at AS "createdAt", b.updated_at AS "updatedAt",
            u.name, u.phone, u.member_no AS "memberNo", p.name AS partner
       FROM booking_requests b JOIN users u ON u.id = b.user_id JOIN partners p ON p.id = b.partner_id
      ORDER BY b.created_at DESC LIMIT 300`,
  );
}

// ---------------------------------------------------------------- emails

const PART: Record<L, { am: string; pm: string }> = {
  en: { am: 'morning', pm: 'afternoon' },
  uk: { am: 'перша половина дня', pm: 'друга половина дня' },
  ru: { am: 'первая половина дня', pm: 'вторая половина дня' },
  fr: { am: 'matin', pm: 'après-midi' },
};
const LANG_NAME: Record<string, string> = { en: 'English', uk: 'Українська', ru: 'Русский', fr: 'Français' };
const locale = (l: L) => (l === 'en' ? 'en-CA' : l === 'fr' ? 'fr-CA' : l);
const dayText = (d: string, l: L) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale(l), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const slotText = (s: { date: string; part: 'am' | 'pm' }, l: L) => `${dayText(s.date, l)}, ${PART[l][s.part]}`;

async function tellPartner(ctx: Ctx, p: PartnerRow, b: BookingRow, userId: string) {
  const u = await one<{ name: string | null; phone: string; email: string | null; member_no: string }>(ctx.db, 'SELECT name, phone, email, member_no FROM users WHERE id = $1', [userId]);
  const l = (p.languages.find((x) => LANGS.includes(x as L)) ?? 'en') as L;
  const phone = u.phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
  const T = {
    en: { subject: `Visit request from ${u.name ?? 'a member'} (${ctx.cfg.brand})`, title: 'A member wants to visit', intro: 'Call the member back and agree on one of these days, then mark it on your partner page.', days: 'Days that suit them', where: 'Address', lang: 'Preferred language', member: 'Member', car: 'Car', note: 'Note', button: 'Open partner page' },
    uk: { subject: `Запит на візит від ${u.name ?? 'учасника'} (${ctx.cfg.brand})`, title: 'Учасник хоче записатися', intro: 'Зателефонуйте учаснику, узгодьте один із цих днів і позначте його на сторінці партнера.', days: 'Зручні дні', where: 'Адреса', lang: 'Мова спілкування', member: 'Учасник', car: 'Авто', note: 'Коментар', button: 'Сторінка партнера' },
    ru: { subject: `Запрос на визит от ${u.name ?? 'участника'} (${ctx.cfg.brand})`, title: 'Участник хочет записаться', intro: 'Позвоните участнику, согласуйте один из этих дней и отметьте его на странице партнёра.', days: 'Удобные дни', where: 'Адрес', lang: 'Язык общения', member: 'Участник', car: 'Машина', note: 'Комментарий', button: 'Страница партнёра' },
    fr: { subject: `Demande de visite de ${u.name ?? 'un membre'} (${ctx.cfg.brand})`, title: 'Un membre veut prendre rendez-vous', intro: 'Rappelez le membre, convenez d’un de ces jours, puis indiquez-le sur votre page partenaire.', days: 'Jours qui lui conviennent', where: 'Adresse', lang: 'Langue souhaitée', member: 'Membre', car: 'Véhicule', note: 'Note', button: 'Page partenaire' },
  }[l];
  const body = [
    T.intro,
    '',
    `${T.days}:`,
    ...b.slots.map((s, i) => `${i + 1}. ${slotText(s, l)}`),
    '',
    b.location && locationsOf(p).length > 1 ? `${T.where}: ${b.location}` : '',
    `${T.lang}: ${LANG_NAME[b.lang] ?? b.lang}`,
    `${T.member}: ${u.name ?? '—'} · ${phone}${u.email ? ` · ${u.email}` : ''} · ${u.member_no}`,
    b.car ? `${T.car}: ${b.car}` : '',
    b.note ? `${T.note}: ${b.note}` : '',
  ].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
  if (p.email) {
    const { html, text } = layout({ brand: ctx.cfg.brand, title: T.title, body, button: { text: T.button, url: `${ctx.cfg.publicUrl}/partner` }, footer: `${ctx.cfg.brand} · pitpass.ca` });
    await ctx.email.send({ to: p.email, subject: T.subject, html, text, replyTo: u.email ?? undefined });
  }
  // the team sees every request, and is the fallback when the partner has no email
  await notifyTeam(ctx, `Visit request: ${u.name ?? u.member_no} → ${p.name}${p.email ? '' : ' (partner has NO email: call them)'}`, body, { path: '/admin/bookings' });
}

async function tellMember(ctx: Ctx, p: PartnerRow, b: BookingRow) {
  const u = await maybeOne<{ email: string | null; lang: string }>(ctx.db, 'SELECT email, lang FROM users WHERE id = $1', [b.user_id]);
  if (!u?.email) return;
  const l = (LANGS.includes(u.lang as L) ? u.lang : 'en') as L;
  const day = b.status === 'confirmed' && b.chosen !== null ? slotText(b.slots[b.chosen]!, l) : '';
  const T = {
    en: b.status === 'confirmed'
      ? { subject: `${p.name}: your visit is set`, title: 'Your visit is agreed', body: `${p.name} expects you on ${day}.` }
      : { subject: `${p.name} could not take your visit`, title: 'The partner cannot take these days', body: `${p.name} could not offer any of the days you chose. Try other days or another partner.` },
    uk: b.status === 'confirmed'
      ? { subject: `${p.name}: візит узгоджено`, title: 'Ваш візит узгоджено', body: `${p.name} чекає на вас: ${day}.` }
      : { subject: `${p.name} не зміг прийняти візит`, title: 'Партнер не може в ці дні', body: `${p.name} не зміг запропонувати жоден із вибраних днів. Спробуйте інші дні або іншого партнера.` },
    ru: b.status === 'confirmed'
      ? { subject: `${p.name}: визит согласован`, title: 'Ваш визит согласован', body: `${p.name} ждёт вас: ${day}.` }
      : { subject: `${p.name} не смог принять визит`, title: 'Партнёр не может в эти дни', body: `${p.name} не смог предложить ни один из выбранных дней. Попробуйте другие дни или другого партнёра.` },
    fr: b.status === 'confirmed'
      ? { subject: `${p.name} : votre visite est fixée`, title: 'Votre visite est confirmée', body: `${p.name} vous attend : ${day}.` }
      : { subject: `${p.name} ne peut pas vous recevoir`, title: 'Le partenaire ne peut pas ces jours-là', body: `${p.name} n’a pu offrir aucun des jours choisis. Essayez d’autres jours ou un autre partenaire.` },
  }[l];
  const extra = [b.partner_note, b.location ?? p.address, p.phone].filter(Boolean).join('\n');
  const { html, text } = layout({
    brand: ctx.cfg.brand, title: T.title, body: extra ? `${T.body}\n${extra}` : T.body,
    button: { text: l === 'ru' ? 'Мои записи' : l === 'uk' ? 'Мої записи' : l === 'fr' ? 'Mes visites' : 'My visits', url: `${ctx.cfg.publicUrl}${l === 'en' ? '' : `/${l}`}/account#bookings` },
    footer: `${ctx.cfg.brand} · pitpass.ca`,
  });
  await ctx.email.send({ to: u.email, subject: T.subject, html, text });
}
