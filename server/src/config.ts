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
      basic: num('PRICE_BASIC_CENTS', 1500),
      standard: num('PRICE_STANDARD_CENTS', 3000),
      premium: num('PRICE_PREMIUM_CENTS', 6000),
    } satisfies Record<Plan, number>,
    /** "up to" discount shown for each plan on the site; real numbers come from each partner's card */
    discountRange: {
      basic: str('DISCOUNT_RANGE_BASIC', '10–15'),
      standard: str('DISCOUNT_RANGE_STANDARD', '15–25'),
      premium: str('DISCOUNT_RANGE_PREMIUM', '25–40'),
    } satisfies Record<Plan, string>,
    /** cities shown on the site (Alberta first) */
    serviceProvinces: str('SERVICE_PROVINCES', 'AB').split(',').map((s) => s.trim().toUpperCase()),
    /** how long a QR on the member card stays valid */
    cardCodeTtlSec: num('CARD_CODE_TTL_SEC', 600),
  };
  if (prod) {
    for (const [k, v] of Object.entries({ STRIPE_SECRET_KEY: cfg.stripe.secretKey, STRIPE_WEBHOOK_SECRET: cfg.stripe.webhookSecret })) {
      if (!v) throw new Error(`${k} is required in production`);
    }
  }
  return cfg;
}
