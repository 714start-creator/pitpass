export type Plan = 'basic' | 'standard' | 'premium';
export type Term = 1 | 3 | 6 | 12;

export interface City {
  slug: string;
  name: string;
  province: string;
}

export interface SiteConfig {
  brand: string;
  prices: Record<Plan, number>;
  /** plans offered on the site (Premium hidden for now) */
  plans: Plan[];
  terms: Term[];
  termDiscounts: Record<Term, number>;
  /** total price per plan and term, in cents */
  termPrices: Partial<Record<Plan, Record<Term, number>>>;
  discountMax: Record<Plan, number>;
  guestPlans: string[];
  categories: string[];
  cities: City[];
  helpKinds: string[];
  supportEmail: string;
  supportPhone: string;
  testMode: boolean;
  smsTestMode: boolean;
  stats: { partners: number; cities: number; top: number | null };
}

export interface Membership {
  plan: Plan;
  status: string;
  active: boolean;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  months: Term;
  renewMonthly: boolean;
  since: string;
  /** set by an admin, not paid through Stripe */
  manual: boolean;
}

export interface Car {
  make: string;
  model: string;
  year: number;
  engine: string;
  plate: string;
  changeableFrom: string | null;
}

export interface GuestStatus {
  allowedPlan: boolean;
  available: boolean;
  nextAvailableAt: string | null;
  last: { code: string; guestName: string; guestPhone: string; partner: string; partnerSlug: string; createdAt: string; expiresAt: string; usedAt: string | null } | null;
}

export interface Me {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  lang: string;
  city: string | null;
  memberNo: string;
  isAdmin: boolean;
  termsAccepted: boolean;
  /** upgrade offers by email */
  offers: boolean;
  membership: Membership | null;
  car: Car | null;
  /** what is still needed before checkout: name, email, city, terms, car */
  missing: string[];
  guest: GuestStatus | null;
  partners: { id: string; name: string; slug: string; status: string }[];
}

export interface PartnerLocation {
  city: string;
  address: string | null;
  label: string | null;
}

export interface Partner {
  id: string;
  slug: string;
  name: string;
  category: string;
  city: string;
  address: string | null;
  /** all addresses, the main one first */
  locations: PartnerLocation[];
  /** URL of the logo picture, or null */
  logo: string | null;
  phone: string | null;
  website: string | null;
  description: string | null;
  languages: string[];
  discounts: Record<Plan, number>;
  terms: string | null;
  demo: boolean;
}

export type VerifyResult =
  | { valid: true; memberNo: string; name: string; via: 'qr' | 'number' | 'guest'; plan: Plan; discount: number; paidUntil: string | null; car: string | null; guest?: { name: string; code: string; expiresAt: string } }
  | { valid: false; reason: string; memberNo?: string; name?: string };
