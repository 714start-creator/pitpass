// Partner logos: uploaded by the partner or an admin (the browser shrinks the picture first), stored in Postgres, served with a long cache.
import type { Ctx } from '../ctx.js';
import { maybeOne, one } from '../db/db.js';
import { RawResponse } from '../http/router.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { logoUrl } from './locations.js';
import { notifyTeam } from './notify.js';

export const LOGO_MAX_BYTES = 600_000;

/** The picture type from its first bytes: PNG, JPEG or WebP only (no SVG: it can carry scripts). */
export function sniffImage(b: Buffer): string | null {
  if (b.length > 8 && b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

async function mustBeStaff(ctx: Ctx, userId: string, partnerId: string) {
  const s = await maybeOne(ctx.db, 'SELECT 1 FROM partner_staff WHERE user_id = $1 AND partner_id = $2', [userId, partnerId]);
  if (!s) throw forbidden('You are not on the staff of this partner');
}

export async function setLogo(ctx: Ctx, partnerId: string, data: Buffer, who: { userId: string; admin: boolean }) {
  if (!who.admin) await mustBeStaff(ctx, who.userId, partnerId);
  const p = await maybeOne<{ id: string; name: string; city: string; logo_at: string | null }>(ctx.db, 'SELECT id, name, city, logo_at FROM partners WHERE id = $1', [partnerId]);
  if (!p) throw notFound('No such partner');
  if (!data.length) throw bad('logo_empty', 'Choose a picture');
  if (data.length > LOGO_MAX_BYTES) throw bad('logo_too_big', 'The picture is too big');
  const mime = sniffImage(data);
  if (!mime) throw bad('logo_type', 'Use a PNG, JPEG or WebP picture');
  await ctx.db.query(
    `INSERT INTO partner_logos(partner_id, mime, data) VALUES ($1, $2, $3::bytea)
     ON CONFLICT (partner_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()`,
    [partnerId, mime, `\\x${data.toString('hex')}`],
  );
  const r = await one<{ logo_at: string }>(ctx.db, 'UPDATE partners SET logo_at = now() WHERE id = $1 RETURNING logo_at', [partnerId]);
  await ctx.db.query(`INSERT INTO partner_changes(partner_id, user_id, by_admin, field, old_value, new_value, status) VALUES ($1, $2, $3, 'logo', $4, 'new logo', 'applied')`,
    [partnerId, who.userId, who.admin, p.logo_at ? 'logo' : null]);
  if (!who.admin) await notifyTeam(ctx, `${p.name} uploaded a logo`, `${p.name} (${p.city}) uploaded a new logo. Check it on the admin page.`, { path: '/admin/partners' }).catch(() => {});
  return { logo: logoUrl({ id: partnerId, logo_at: r.logo_at }) };
}

export async function removeLogo(ctx: Ctx, partnerId: string, who: { userId: string; admin: boolean }) {
  if (!who.admin) await mustBeStaff(ctx, who.userId, partnerId);
  await ctx.db.query('DELETE FROM partner_logos WHERE partner_id = $1', [partnerId]);
  const r = await ctx.db.query('UPDATE partners SET logo_at = NULL WHERE id = $1 AND logo_at IS NOT NULL RETURNING id', [partnerId]);
  if (r.length) await ctx.db.query(`INSERT INTO partner_changes(partner_id, user_id, by_admin, field, old_value, new_value, status) VALUES ($1, $2, $3, 'logo', 'logo', NULL, 'applied')`, [partnerId, who.userId, who.admin]);
  return { logo: null };
}

/** The picture itself; the URL carries a version, so it can be cached for a year. */
export async function serveLogo(ctx: Ctx, partnerId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(partnerId)) throw notFound('No logo');
  // bytes travel as base64 text: the same whichever Postgres driver is in use
  const l = await maybeOne<{ mime: string; b64: string }>(ctx.db, `SELECT mime, encode(data, 'base64') AS b64 FROM partner_logos WHERE partner_id = $1`, [partnerId]);
  if (!l) throw notFound('No logo');
  return new RawResponse(200, { 'Content-Type': l.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'" }, Buffer.from(l.b64.replace(/\s+/g, ''), 'base64'));
}
