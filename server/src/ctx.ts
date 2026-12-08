import type { Config } from './config.js';
import type { Db } from './db/db.js';
import type { Billing } from './providers/billing.js';
import type { Email } from './providers/email.js';
import type { Sms } from './providers/sms.js';

export interface Ctx {
  cfg: Config;
  db: Db;
  billing: Billing;
  sms: Sms;
  email: Email;
  now: () => Date;
  log: (msg: string, extra?: unknown) => void;
}
