// What the site shows before /v1/site answers (and in pre-rendered pages). Keep in step with server/src/config.ts and data.ts.
import type { SiteConfig } from './types';

export const DEFAULT_SITE: SiteConfig = {
  brand: typeof __BRAND__ === 'string' ? __BRAND__ : 'PitPass',
  prices: { basic: 1500, standard: 3000, premium: 6000 },
  discountRange: { basic: '10–15', standard: '15–25', premium: '25–40' },
  categories: ['repair', 'tires', 'body', 'detailing', 'tinting', 'towing', 'driving_school', 'insurance', 'car_buying', 'parts', 'electrical', 'upholstery', 'other'],
  cities: [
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
  ],
  helpKinds: ['tow', 'boost', 'fuel', 'tire', 'lockout', 'stuck', 'repair', 'insurance', 'buying', 'other'],
  supportEmail: 'support@pitpass.ca',
  supportPhone: '',
  testMode: false,
  smsTestMode: false,
  stats: { partners: 0, cities: 0, top: null },
};
