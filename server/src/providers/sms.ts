// Phone verification and transactional SMS: Twilio Verify + Messaging,
// or a local stand-in that stores hashed codes in the database.
import type { Db } from '../db/db.js';
import { digits, sha256 } from '../lib/crypto.js';

export interface Sms {
  readonly kind: 'twilio' | 'local';
  /** Sends a code. The local stand-in returns it so dev builds can show it. */
  start(phone: string): Promise<{ devCode?: string }>;
  check(phone: string, code: string): Promise<boolean>;
  send(phone: string, text: string): Promise<void>;
}

/** Sends a plain SMS; used for notifications. */
export type SmsSender = (phone: string, text: string) => Promise<void>;

/** Plivo Messages API (https://www.plivo.com/docs/messaging/api/message). */
export function createPlivoSender(cfg: { authId: string; authToken: string; fromNumber: string }, fetchImpl: typeof fetch = fetch): SmsSender {
  const auth = 'Basic ' + Buffer.from(`${cfg.authId}:${cfg.authToken}`).toString('base64');
  return async (phone, text) => {
    const res = await fetchImpl(`https://api.plivo.com/v1/Account/${cfg.authId}/Message/`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ src: cfg.fromNumber, dst: phone, text }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as any;
      throw new Error(`Plivo ${res.status}: ${body?.error ?? 'error'}`);
    }
  };
}

/** Splits text into SMS-sized parts (VoIP.ms accepts at most 160 characters per message). */
/** Typographic punctuation to plain ASCII, so English texts fit the 160-character GSM limit. */
export const plainSms = (text: string) =>
  text.replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D\u00AB\u00BB]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u00A0/g, ' ');

/** One SMS holds 160 plain (GSM) characters, but only 70 when any other character (Cyrillic, emoji) is in it. */
export const smsLimit = (text: string) => (/^[\x0A\x0D\x20-\x7E]*$/.test(text) ? 160 : 70);

export function splitSms(text: string, max = smsLimit(text)): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf(' ', max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** VoIP.ms REST API, sendSMS (https://voip.ms/m/apidocs.php). Numbers are 10-digit NANP without +1. */
export function createVoipMsSender(cfg: { username: string; password: string; did: string }, fetchImpl: typeof fetch = fetch): SmsSender {
  const ten = (n: string) => n.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return async (phone, text) => {
    for (const part of splitSms(plainSms(text))) {
      const q = new URLSearchParams({ api_username: cfg.username, api_password: cfg.password, method: 'sendSMS', did: ten(cfg.did), dst: ten(phone), message: part });
      const res = await fetchImpl(`https://voip.ms/api/v1/rest.php?${q.toString()}`);
      const body = (await res.json().catch(() => null)) as any;
      if (!res.ok || body?.status !== 'success') throw new Error(`VoIP.ms: ${body?.status ?? res.status}`);
    }
  };
}

export function createTwilioSms(cfg: { accountSid: string; authToken: string; verifyServiceSid: string; fromNumber?: string; sender?: SmsSender }): Sms {
  const auth = 'Basic ' + Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');
  async function post(url: string, params: Record<string, string>) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });
    const json = (await res.json()) as any;
    if (!res.ok) throw new Error(`Twilio ${res.status}: ${json?.message ?? 'error'}`);
    return json;
  }
  return {
    kind: 'twilio',
    async start(phone) {
      await post(`https://verify.twilio.com/v2/Services/${cfg.verifyServiceSid}/Verifications`, { To: phone, Channel: 'sms' });
      return {};
    },
    async check(phone, code) {
      try {
        const r = await post(`https://verify.twilio.com/v2/Services/${cfg.verifyServiceSid}/VerificationCheck`, { To: phone, Code: code });
        return r.status === 'approved';
      } catch {
        return false; // expired / too many attempts
      }
    },
    async send(phone, text) {
      if (cfg.sender) return cfg.sender(phone, text);
      if (!cfg.fromNumber) return;
      await post(`https://api.twilio.com/2010-04-01/Accounts/${cfg.accountSid}/Messages.json`, { To: phone, From: cfg.fromNumber, Body: text });
    },
  };
}

export function createLocalSms(db: Db, opts: { exposeCode: boolean; log?: (m: string) => void; sent?: { phone: string; text: string }[] }): Sms {
  const log = opts.log ?? ((m: string) => console.log(m));
  return {
    kind: 'local',
    async start(phone) {
      const code = digits(6);
      await db.query(
        `INSERT INTO otp_codes(phone, code_hash, expires_at, attempts) VALUES ($1, $2, now() + interval '10 minutes', 0)
         ON CONFLICT (phone) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0, created_at = now()`,
        [phone, sha256(phone + code)],
      );
      log(`[sms] code for ${phone}: ${code}`);
      return opts.exposeCode ? { devCode: code } : {};
    },
    async check(phone, code) {
      const rows = await db.query<{ code_hash: string; attempts: number; expired: boolean }>(
        `UPDATE otp_codes SET attempts = attempts + 1 WHERE phone = $1 RETURNING code_hash, attempts, expires_at < now() AS expired`,
        [phone],
      );
      const r = rows[0];
      if (!r || r.expired || r.attempts > 5) return false;
      if (r.code_hash !== sha256(phone + code)) return false;
      await db.query('DELETE FROM otp_codes WHERE phone = $1', [phone]);
      return true;
    },
    async send(phone, text) {
      opts.sent?.push({ phone, text });
      log(`[sms] to ${phone}: ${text}`);
    },
  };
}
