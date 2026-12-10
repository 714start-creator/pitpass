// A partner's addresses (the main one stays on partners.city/address) and logo URL.
import { z } from 'zod';

export interface Location {
  city: string;
  address: string | null;
  label: string | null;
}

/** All the partner's addresses, the main one first. */
export const locationsSchema = z
  .array(
    z.object({
      city: z.string().trim().min(2).max(60),
      // the main address may be empty (a mobile service); every extra one needs a street address
      address: z.string().trim().max(160).nullable().optional().transform((v) => (v ? v : null)),
      label: z.string().trim().max(60).nullable().optional().transform((v) => (v ? v : null)),
    }),
  )
  .min(1)
  .max(10)
  .superRefine((ls, c) => ls.forEach((l, i) => {
    if (i > 0 && (l.address ?? '').length < 3) c.addIssue({ code: 'custom', path: [i, 'address'], message: 'Enter the street address' });
  }));

/** partners columns plus the extra addresses, in order; use with `FROM partners p` */
export const P_COLS = `p.*, (SELECT coalesce(json_agg(json_build_object('city', l.city, 'address', l.address, 'label', l.label) ORDER BY l.position), '[]'::json)
  FROM partner_locations l WHERE l.partner_id = p.id) AS extra_locations`;

interface HasLocations {
  city: string;
  address: string | null;
  location_label: string | null;
  extra_locations?: Location[] | null;
}

/** All the partner's addresses, the main one first. */
export const locationsOf = (p: HasLocations): Location[] => [{ city: p.city, address: p.address, label: p.location_label }, ...(p.extra_locations ?? [])];

export const logoUrl = (p: { id: string; logo_at: string | Date | null }) => (p.logo_at ? `/v1/logos/${p.id}?v=${new Date(p.logo_at).getTime().toString(36)}` : null);
