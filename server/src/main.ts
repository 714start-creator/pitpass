import { createApp, createContext } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/index.js';
import { migrate } from './db/migrate.js';
import { seedDemo, removeDemo } from './seed.js';
import { sendUpgradeReminders } from './services/upsell.js';

const cfg = loadConfig();
const db = await createDb(cfg.databaseUrl);
await migrate(db);
const ctx = createContext(cfg, db);
// demo partners only on a test server without real payments; with live keys they are removed
if (ctx.billing.kind === 'stripe' && /^(sk|rk)_live_/.test(cfg.stripe.secretKey ?? '')) await removeDemo(ctx);
else if (process.env.SEED_DEMO === '1' && !cfg.prod) await seedDemo(ctx);

const server = createApp(ctx);

// Basic members get an upgrade suggestion every 2 months; checked every 6 hours
const remind = () => sendUpgradeReminders(ctx).catch((e) => ctx.log('upgrade reminders failed', e));
const firstRun = setTimeout(remind, 60_000);
const reminders = setInterval(remind, 6 * 60 * 60_000);
server.listen(cfg.port, () => {
  ctx.log(`${cfg.brand} on :${cfg.port} (billing=${ctx.billing.kind}, sms=${ctx.sms.kind}, email=${ctx.email.kind})`);
});

async function shutdown() {
  clearTimeout(firstRun);
  clearInterval(reminders);
  server.close();
  await db.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
