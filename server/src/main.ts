import { createApp, createContext } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/index.js';
import { migrate } from './db/migrate.js';
import { seedDemo, removeDemo } from './seed.js';

const cfg = loadConfig();
const db = await createDb(cfg.databaseUrl);
await migrate(db);
const ctx = createContext(cfg, db);
// demo partners only on a test server without real payments; with live keys they are removed
if (ctx.billing.kind === 'stripe' && /^(sk|rk)_live_/.test(cfg.stripe.secretKey ?? '')) await removeDemo(ctx);
else if (process.env.SEED_DEMO === '1' && !cfg.prod) await seedDemo(ctx);

const server = createApp(ctx);
server.listen(cfg.port, () => {
  ctx.log(`${cfg.brand} on :${cfg.port} (billing=${ctx.billing.kind}, sms=${ctx.sms.kind}, email=${ctx.email.kind})`);
});

async function shutdown() {
  server.close();
  await db.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
