// Test harness: a fresh Postgres database per test file, the real HTTP server on a random port,
// and stand-ins for Stripe, SMS and email.
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { createApp, createContext } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Ctx } from '../src/ctx.js';
import { createPsqlDb } from '../src/db/psql.js';
import { migrate } from '../src/db/migrate.js';
import { createFakeBilling, type Billing, type FakeBilling } from '../src/providers/billing.js';
import { createLogEmail, type EmailMessage } from '../src/providers/email.js';
import { createLocalSms } from '../src/providers/sms.js';

const PGHOST = process.env.TEST_PGHOST ?? '/tmp';
const PGPORT = process.env.TEST_PGPORT ?? '54329';
const PGUSER = process.env.TEST_PGUSER ?? 'postgres';

export const ADMIN_PHONE = '+17800000001';

export interface TestApp {
  url: string;
  ctx: Ctx;
  billing: FakeBilling;
  sms: { phone: string; text: string }[];
  emails: EmailMessage[];
  advance(ms: number): void;
  close(): Promise<void>;
}

export async function startTestApp(name: string, o: { billing?: (fake: FakeBilling) => Billing; env?: Record<string, string> } = {}): Promise<TestApp> {
  const db = `pitpass_test_${name}_${process.pid}`;
  const psqlArgs = ['-h', PGHOST, '-p', PGPORT, '-U', PGUSER, '-q', '-v', 'ON_ERROR_STOP=1'];
  execFileSync('psql', [...psqlArgs, '-c', `DROP DATABASE IF EXISTS ${db}`, '-c', `CREATE DATABASE ${db}`], { stdio: 'pipe' });
  const dbUrl = `postgresql://${PGUSER}@/${db}?host=${encodeURIComponent(PGHOST)}&port=${PGPORT}`;
  process.env.NODE_ENV = 'test';
  process.env.ADMIN_PHONES = ADMIN_PHONE;
  process.env.ADMIN_EMAIL = 'team@example.com';
  for (const [k, v] of Object.entries(o.env ?? {})) process.env[k] = v;
  const cfg = loadConfig();
  const conn = createPsqlDb(dbUrl);
  await migrate(conn, () => undefined);
  const sms: { phone: string; text: string }[] = [];
  const emails: EmailMessage[] = [];
  let offset = 0;
  const billing = createFakeBilling(cfg.publicUrl);
  const ctx = createContext(cfg, conn, {
    billing: o.billing ? o.billing(billing) : billing,
    sms: createLocalSms(conn, { exposeCode: true, log: () => undefined, sent: sms }),
    email: createLogEmail(emails),
    now: () => new Date(Date.now() + offset),
    log: (m, extra) => { if (extra !== undefined) console.error(m, extra); },
  });
  const server = createApp(ctx);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url, ctx, billing, sms, emails,
    advance: (ms) => void (offset += ms),
    async close() {
      await new Promise((r) => server.close(r));
      await conn.close();
      execFileSync('psql', [...psqlArgs, '-c', `DROP DATABASE IF EXISTS ${db}`], { stdio: 'pipe' });
    },
  };
}

export function client(base: string, token?: string) {
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, body: json };
  };
  return {
    get: (p: string) => call('GET', p),
    post: (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, b ?? {}, h),
    patch: (p: string, b: unknown) => call('PATCH', p, b),
  };
}

/** Signs in with the SMS code the local stand-in hands back. */
export async function signIn(app: TestApp, phone: string, profile?: { name?: string; email?: string; city?: string; acceptTerms?: true }) {
  const anon = client(app.url);
  const s = await anon.post('/v1/auth/start', { phone });
  if (s.status !== 200) throw new Error(`start: ${JSON.stringify(s.body)}`);
  const v = await anon.post('/v1/auth/verify', { phone, code: s.body.devCode });
  if (v.status !== 200) throw new Error(`verify: ${JSON.stringify(v.body)}`);
  const api = client(app.url, v.body.token);
  if (profile) {
    const p = await api.patch('/v1/me', profile);
    if (p.status !== 200) throw new Error(`profile: ${JSON.stringify(p.body)}`);
  }
  return { api, token: v.body.token as string, user: v.body.user };
}

/** A member with an active plan, through the simulated checkout. */
export async function member(app: TestApp, phone: string, plan: 'basic' | 'standard' | 'premium', name = 'Olena Kovalenko', months: 1 | 3 | 6 | 12 = 1, renewMonthly = false) {
  const s = await signIn(app, phone, { name, email: `${phone.slice(-4)}@example.com`, city: 'Edmonton', acceptTerms: true } as any);
  const car = await s.api.patch('/v1/me/car', { make: 'Toyota', model: 'RAV4', year: 2018, engine: '2.5L', plate: `t${phone.slice(-4)}` });
  if (car.status !== 200) throw new Error(`car: ${JSON.stringify(car.body)}`);
  const c = await s.api.post('/v1/membership/checkout', { plan, months, renewMonthly, lang: 'uk' });
  if (c.status !== 200) throw new Error(`checkout: ${JSON.stringify(c.body)}`);
  const id = new URL(c.body.url).searchParams.get('session')!;
  const done = await s.api.post(`/v1/membership/test-checkout/${id}`);
  if (done.status !== 200) throw new Error(`complete: ${JSON.stringify(done.body)}`);
  return s;
}
