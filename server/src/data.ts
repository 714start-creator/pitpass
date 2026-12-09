// Fixed lists shared with the website: partner categories and the cities served.

export const CATEGORIES = [
  'repair', // СТО: general repair and maintenance
  'tires', // tires, wheels, alignment
  'body', // body repair, dent work and paint (рихтовка и покраска)
  'glass', // windshields and auto glass
  'detailing', // detailing, car wash, ceramic
  'tinting', // window tint, wraps, PPF
  'towing', // towing and roadside help
  'driving_school',
  'insurance', // insurance brokers
  'lawyer', // accident / injury lawyers (адвокат по ДТП)
  'car_buying', // car selection, pre-purchase inspection, dealers
  'parts', // parts stores, wreckers
  'electrical', // auto electrics, diagnostics, remote starters, audio
  'upholstery', // seat upholstery, interior
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Alberta first. slug is used in /cities/<slug>. */
export const CITIES: { slug: string; name: string; province: string }[] = [
  { slug: 'edmonton', name: 'Edmonton', province: 'AB' },
  { slug: 'calgary', name: 'Calgary', province: 'AB' },
  { slug: 'st-albert', name: 'St. Albert', province: 'AB' },
  { slug: 'sherwood-park', name: 'Sherwood Park', province: 'AB' },
  { slug: 'spruce-grove', name: 'Spruce Grove', province: 'AB' },
  { slug: 'leduc', name: 'Leduc', province: 'AB' },
  { slug: 'fort-saskatchewan', name: 'Fort Saskatchewan', province: 'AB' },
  { slug: 'red-deer', name: 'Red Deer', province: 'AB' },
  { slug: 'airdrie', name: 'Airdrie', province: 'AB' },
  { slug: 'lethbridge', name: 'Lethbridge', province: 'AB' },
  { slug: 'medicine-hat', name: 'Medicine Hat', province: 'AB' },
  { slug: 'grande-prairie', name: 'Grande Prairie', province: 'AB' },
  { slug: 'fort-mcmurray', name: 'Fort McMurray', province: 'AB' },
  { slug: 'camrose', name: 'Camrose', province: 'AB' },
  { slug: 'okotoks', name: 'Okotoks', province: 'AB' },
  { slug: 'cochrane', name: 'Cochrane', province: 'AB' },
  { slug: 'lloydminster', name: 'Lloydminster', province: 'AB' },
];

export const HELP_KINDS = ['tow', 'boost', 'fuel', 'tire', 'lockout', 'stuck', 'repair', 'insurance', 'buying', 'other'] as const;

export const LANG_CODES = ['en', 'uk', 'ru', 'fr'] as const;

export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'partner';
