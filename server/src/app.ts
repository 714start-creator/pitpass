// Wires config, database and providers together, and serves the API and the website from one server.
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { termPrice, type Config } from './config.js';
import type { Ctx } from './ctx.js';
import type { Db } from './db/db.js';
import { createFakeBilling, createStripeBilling, type Billing } from './providers/billing.js';
import { createLogEmail, createPostmarkEmail, createResendEmail, type Email } from './providers/email.js';
import { createLocalSms, createTwilioSms, type Sms } from './providers/sms.js';
import { buildRouter } from './routes.js';

export interface AppOverrides {
  billing?: Billing;
  sms?: Sms;
  email?: Email;
  now?: () => Date;
  log?: (msg: string, extra?: unknown) => void;
}

export function createContext(cfg: Config, db: Db, o: AppOverrides = {}): Ctx {
  const log = o.log ?? ((m: string, extra?: unknown) => (extra === undefined ? console.log(m) : console.error(m, extra)));
  const s = cfg.stripe;
  const billing = o.billing ?? (s.secretKey ? createStripeBilling({ secretKey: s.secretKey, webhookSecret: s.webhookSecret, brand: cfg.brand, price: (plan, months) => termPrice(cfg, plan, months), taxRateId: s.taxRateId }) : createFakeBilling(cfg.publicUrl));
  const t = cfg.twilio;
  const sms = o.sms ?? (t.accountSid && t.authToken && t.verifyServiceSid
    ? createTwilioSms({ accountSid: t.accountSid, authToken: t.authToken, verifyServiceSid: t.verifyServiceSid, fromNumber: t.fromNumber })
    : createLocalSms(db, { exposeCode: !cfg.prod, log }));
  const e = cfg.email;
  const email = o.email ?? (e.provider === 'resend' && e.apiKey ? createResendEmail(e.apiKey, e.from)
    : e.provider === 'postmark' && e.apiKey ? createPostmarkEmail(e.apiKey, e.from)
    : createLogEmail([], cfg.prod ? undefined : (m) => log(m)));
  if (cfg.prod) {
    for (const [name, standIn] of [['billing', billing.kind === 'fake'], ['sms', sms.kind === 'local'], ['email', email.kind === 'log']] as const)
      if (standIn) log(`WARNING: ${name} is running on a local stand-in in production`);
  }
  return { cfg, db, billing, sms, email, log, now: o.now ?? (() => new Date()) };
}

export function createApp(ctx: Ctx): Server {
  const router = buildRouter(ctx);
  return createServer(async (req, res) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && req.url && isSitePath(req.url)) {
      if (req.url === '/robots.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(
          `User-agent: *\nAllow: /\n${APP_DISALLOW.map((p) => `Disallow: ${p}`).join('\n')}\nSitemap: ${ctx.cfg.publicUrl}/sitemap.xml\n`,
        );
        return;
      }
      await serveSite(req, res);
      return;
    }
    await router.handle(req, res);
  });
}

// Rules match by prefix: '/partner' alone would also hide the public /partners catalog, so it ends with $.
const APP_DISALLOW = ['/account', '/card', '/partner$', '/admin', '/sign-in', '/checkout', '/v/'];
const API_PREFIXES = ['/v1/', '/webhooks/', '/health'];
const isSitePath = (url: string) => !API_PREFIXES.some((p) => url === p.replace(/\/$/, '') || url.startsWith(p));

const WEB_DIR = resolve(process.env.WEB_DIST ?? join(dirname(fileURLToPath(import.meta.url)), '../../web/dist'));
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', svg: 'image/svg+xml',
  ico: 'image/x-icon', webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8', json: 'application/json', woff2: 'font/woff2',
  jpg: 'image/jpeg', webp: 'image/webp', xml: 'application/xml; charset=utf-8',
};
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob: https:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.stripe.com",
].join('; ');

let appRoutes: string[] | null = null;
async function isAppRoute(path: string): Promise<boolean> {
  if (!appRoutes) {
    try {
      appRoutes = JSON.parse(await readFile(join(WEB_DIR, 'app-routes.json'), 'utf8')) as string[];
    } catch {
      appRoutes = [];
    }
  }
  const parts = path.split('/').filter(Boolean);
  return appRoutes.some((r) => {
    const a = r.split('/').filter(Boolean);
    return a.length === parts.length && a.every((x, i) => x.startsWith(':') || x === parts[i]);
  });
}

const COMPRESSIBLE = /\.(html|js|css|svg|xml|json|webmanifest|txt)$/;

async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, status: number, headers: Record<string, string>): Promise<boolean> {
  const accept = String(req.headers['accept-encoding'] ?? '');
  const vary = COMPRESSIBLE.test(file) ? { Vary: 'Accept-Encoding' } : {};
  for (const [enc, ext] of [['br', '.br'], ['gzip', '.gz']] as const) {
    if (!vary.Vary || !new RegExp(`\\b${enc}\\b`).test(accept)) continue;
    try {
      const body = await readFile(file + ext);
      res.writeHead(status, { ...headers, ...vary, 'Content-Encoding': enc, 'Content-Length': String(body.length) }).end(req.method === 'HEAD' ? undefined : body);
      return true;
    } catch {
      /* no compressed copy */
    }
  }
  try {
    const body = await readFile(file);
    res.writeHead(status, { ...headers, ...vary, 'Content-Length': String(body.length) }).end(req.method === 'HEAD' ? undefined : body);
    return true;
  } catch {
    return false;
  }
}

async function serveSite(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url!, 'http://x');
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    path = '/';
  }
  const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY', 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' };
  const html = { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' };
  if (path.length > 1 && path.endsWith('/')) {
    res.writeHead(301, { Location: path.replace(/\/+$/, '') + url.search }).end();
    return;
  }
  if (/\.[a-z0-9]+$/i.test(path)) {
    const file = normalize(join(WEB_DIR, path));
    const internal = path.startsWith('/_pages/') || /^\/(app|404)\.html$|^\/app-routes\.json$|\.(br|gz)$/.test(path);
    if (file.startsWith(WEB_DIR + '/') && !internal) {
      const ext = file.split('.').pop() ?? '';
      const immutable = /\.[0-9A-Za-z]{8,}\.(js|css|woff2)$/.test(path);
      if (await sendFile(req, res, file, 200, { ...headers, 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' })) return;
    }
    if (await sendFile(req, res, join(WEB_DIR, '404.html'), 404, html)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    return;
  }
  const page = normalize(join(WEB_DIR, '_pages', path === '/' ? 'index.html' : `${path}.html`));
  if (page.startsWith(join(WEB_DIR, '_pages') + '/') && (await sendFile(req, res, page, 200, html))) return;
  if (await isAppRoute(path)) {
    if (await sendFile(req, res, join(WEB_DIR, 'app.html'), 200, { ...html, 'X-Robots-Tag': 'noindex' })) return;
  } else if (await sendFile(req, res, join(WEB_DIR, '404.html'), 404, { ...html, 'X-Robots-Tag': 'noindex' })) return;
  res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Website is not built. Run: cd web && npm run build');
}
