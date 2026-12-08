export type Plan = 'basic' | 'standard' | 'premium';
export const PLANS: Plan[] = ['basic', 'standard', 'premium'];

export interface City {
  slug: string;
  name: string;
  province: string;
}

export interface SiteConfig {
  brand: string;
  prices: Record<Plan, number>;
  discountRange: Record<Plan, string>;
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
  since: string;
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
  membership: Membership | null;
  partners: { id: string; name: string; slug: string; status: string }[];
}

export interface Partner {
  id: string;
  slug: string;
  name: string;
  category: string;
  city: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  description: string | null;
  languages: string[];
  discounts: Record<Plan, number>;
  terms: string | null;
  demo: boolean;
}

export type VerifyResult =
  | { valid: true; memberNo: string; name: string; via: 'qr' | 'number'; plan: Plan; discount: number; paidUntil: string | null }
  | { valid: false; reason: string; memberNo?: string; name?: string };
