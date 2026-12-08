// All runtime settings. Every outside service is optional: without its keys the server
// uses a local stand-in (SMS code shown on the page, simulated checkout, emails in the log),
// so the whole site runs on a laptop or a free Render test server.

function str(name: string, fallback?: string): string {
  const v = process.env[name]?.trim();
  if (v !== undefined && v !== '') return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required environment variable ${name}`);
}
function opt(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v === undefined || v === '' ? undefined : v;
}
function num(name: string, fallback: number): number {
  const v = process.env[name]?.trim();
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

export const PLANS = ['basic', 'standard', 'premium'] as const;
export type Plan = (typeof PLANS)[number];

/** Prepaid terms in months and their discount off the monthly price, in percent. */
export const TERMS = [1, 3, 6, 12] as const;
export type Term = (typeof TERMS)[number];

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig() {
  const env = str('NODE_ENV', 'development');
  const prod = env === 'production';
  const brand = str('BRAND_NAME', 'PitPass');
  const cfg = {
    env,
    prod,
    port: num('PORT', 8080),
    publicUrl: str('PUBLIC_URL', process.env.RENDER_EXTERNAL_URL || 'http://localhost:8080').replace(/\/+$/, ''),
    brand,
    supportEmail: str('SUPPORT_EMAIL', 'support@pitpass.ca'),
    supportPhone: opt('SUPPORT_PHONE') ?? '',
    databaseUrl: str('DATABASE_URL', 'postgres://postgres@localhost:5432/pitpass'),
    jwtSecret: str('JWT_SECRET', prod ? undefined : 'dev-only-secret-change-me'),
    adminPhones: (opt('ADMIN_PHONES') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    /** where new partner applications and help requests are emailed */
    adminEmail: opt('ADMIN_EMAIL'),
    corsOrigins: (opt('CORS_ORIGINS') ?? '*').split(',').map((s) => s.trim()),

    stripe: {
      secretKey: opt('STRIPE_SECRET_KEY'),
      webhookSecret: opt('STRIPE_WEBHOOK_SECRET'),
      /** optional Stripe Tax Rate id (txr_…), e.g. GST 5%. Only once you are registered for GST. */
      taxRateId: opt('STRIPE_TAX_RATE_ID'),
    },
    twilio: {
      accountSid: opt('TWILIO_ACCOUNT_SID'),
      authToken: opt('TWILIO_AUTH_TOKEN'),
      verifyServiceSid: opt('TWILIO_VERIFY_SERVICE_SID'),
      fromNumber: opt('TWILIO_FROM_NUMBER'),
    },
    email: {
      provider: opt('EMAIL_PROVIDER') as 'resend' | 'postmark' | undefined,
      apiKey: opt('EMAIL_API_KEY'),
      from: str('EMAIL_FROM', `${brand} <no-reply@pitpass.ca>`),
    },

    /** Monthly price of each plan, in cents. Changing a price creates a new Stripe price; existing members keep theirs. */
    prices: {
      basic: num('PRICE_BASIC_CENTS', 1200),
      standard: num('PRICE_STANDARD_CENTS', 1800),
      premium: num('PRICE_PREMIUM_CENTS', 6000),
    } satisfies Record<Plan, number>,
    /** plans offered on the site; the others stay in the code, hidden (Premium for now) */
    visiblePlans: str('VISIBLE_PLANS', 'basic,standard').split(',').map((s) => s.trim()).filter((p): p is Plan => (PLANS as readonly string[]).includes(p)),
    /** discount off the monthly price when paying several months ahead, in percent */
    termDiscounts: {
      1: 0,
      3: num('TERM_DISCOUNT_3', 5),
      6: num('TERM_DISCOUNT_6', 7),
      12: num('TERM_DISCOUNT_12', 10),
    } satisfies Record<Term, number>,
    /** "up to X%" partner discount shown for each plan; a guide for partners, not a hard limit */
    discountMax: {
      basic: num('DISCOUNT_MAX_BASIC', 10),
      standard: num('DISCOUNT_MAX_STANDARD', 20),
      premium: num('DISCOUNT_MAX_PREMIUM', 40),
    } satisfies Record<Plan, number>,
    /** cities shown on the site (Alberta first) */
    serviceProvinces: str('SERVICE_PROVINCES', 'AB').split(',').map((s) => s.trim().toUpperCase()),
    /** how long a QR on the member card stays valid */
    cardCodeTtlSec: num('CARD_CODE_TTL_SEC', 600),
    /** a member may change their car themselves once in this many days; admins can always change it */
    carChangeDays: num('CAR_CHANGE_DAYS', 180),
    /** plans that may pass one visit a month to a friend */
    guestPlans: str('GUEST_PLANS', 'standard,premium').split(',').map((s) => s.trim()),
    guestPassDays: num('GUEST_PASS_DAYS', 30),
  };
  if (!cfg.visiblePlans.length) throw new Error('VISIBLE_PLANS must name at least one plan');
  if (prod) {
    for (const [k, v] of Object.entries({ STRIPE_SECRET_KEY: cfg.stripe.secretKey, STRIPE_WEBHOOK_SECRET: cfg.stripe.webhookSecret })) {
      if (!v) throw new Error(`${k} is required in production`);
    }
  }
  return cfg;
}

/** Total price in cents for a plan paid `months` ahead. */
export function termPrice(cfg: Pick<Config, 'prices' | 'termDiscounts'>, plan: Plan, months: Term): number {
  return Math.round((cfg.prices[plan] * months * (100 - cfg.termDiscounts[months])) / 100);
}
