// Every 2 months a Basic member gets one email: "Standard gives up to 20% off instead of 10%".
// Commercial email under CASL: it names the sender and carries a one-click unsubscribe link.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Ctx } from '../ctx.js';
import { layout } from '../providers/email.js';
import { bad } from '../lib/errors.js';

type L = 'en' | 'uk' | 'ru' | 'fr';

/** How often a Basic member is reminded, and how long after joining the first reminder comes. */
export const UPGRADE_EVERY_DAYS = 60;

const sig = (ctx: Ctx, userId: string) => createHmac('sha256', ctx.cfg.jwtSecret).update('offers-off:' + userId).digest('base64url').slice(0, 22);

export function unsubscribeUrl(ctx: Ctx, userId: string, lang: string) {
  const prefix = lang === 'en' ? '' : `/${lang}`;
  return `${ctx.cfg.publicUrl}${prefix}/unsubscribe?u=${userId}&s=${sig(ctx, userId)}`;
}

/** The link in the email switches offers off without signing in. */
export async function unsubscribe(ctx: Ctx, userId: string, s: string) {
  const want = Buffer.from(sig(ctx, userId));
  const got = Buffer.from(String(s ?? ''));
  if (want.length !== got.length || !timingSafeEqual(want, got) || !/^[0-9a-f-]{36}$/i.test(userId)) {
    throw bad('bad_link', 'This link is not valid');
  }
  await ctx.db.query('UPDATE users SET offers_opt_out = true WHERE id = $1', [userId]);
  return { ok: true };
}

const money = (cents: number, lang: L) => new Intl.NumberFormat(lang === 'en' ? 'en-CA' : lang === 'fr' ? 'fr-CA' : lang, { style: 'currency', currency: 'CAD', maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);

function text(lang: L, v: { brand: string; basicMax: number; stdMax: number; diff: string; std: string; bill: string; saveBasic: string; saveStd: string }) {
  const b = v.brand;
  switch (lang) {
    case 'ru': return {
      subject: `Экономьте больше с ${b} Стандарт`,
      title: `Скидки до ${v.stdMax}% вместо ${v.basicMax}%`,
      body: `Сейчас у вас Базовый тариф: партнёры дают до ${v.basicMax}%. На тарифе Стандарт скидки до ${v.stdMax}%, и раз в месяц можно передать визит другу или родственнику.\nПример: ремонт на ${v.bill}. С Базовым вы экономите до ${v.saveBasic}, со Стандартом до ${v.saveStd}. Разница в цене тарифа ${v.diff} в месяц (Стандарт ${v.std}/мес).\nПерейти можно в личном кабинете за минуту, оплата пересчитается автоматически.`,
      button: 'Перейти на Стандарт',
      footer: `Это письмо от ${b} (pitpass.ca, Эдмонтон, Альберта), потому что у вас есть членство. Такие предложения приходят не чаще раза в 2 месяца.`,
      unsub: 'Не присылать предложения',
    };
    case 'uk': return {
      subject: `Заощаджуйте більше з ${b} Стандарт`,
      title: `Знижки до ${v.stdMax}% замість ${v.basicMax}%`,
      body: `Зараз у вас Базовий тариф: партнери дають до ${v.basicMax}%. На тарифі Стандарт знижки до ${v.stdMax}%, і раз на місяць можна передати візит другові чи родичу.\nПриклад: ремонт на ${v.bill}. З Базовим ви заощаджуєте до ${v.saveBasic}, зі Стандартом до ${v.saveStd}. Різниця в ціні тарифу ${v.diff} на місяць (Стандарт ${v.std}/міс).\nПерейти можна в особистому кабінеті за хвилину, оплата перерахується автоматично.`,
      button: 'Перейти на Стандарт',
      footer: `Цей лист від ${b} (pitpass.ca, Едмонтон, Альберта), бо у вас є членство. Такі пропозиції надходять не частіше ніж раз на 2 місяці.`,
      unsub: 'Не надсилати пропозиції',
    };
    case 'fr': return {
      subject: `Économisez plus avec ${b} Standard`,
      title: `Jusqu’à ${v.stdMax} % de rabais au lieu de ${v.basicMax} %`,
      body: `Vous avez le forfait Essentiel : les partenaires accordent jusqu’à ${v.basicMax} %. Avec Standard, c’est jusqu’à ${v.stdMax} %, et vous pouvez offrir une visite par mois à un proche.\nExemple : une réparation de ${v.bill}. Avec Essentiel vous économisez jusqu’à ${v.saveBasic}, avec Standard jusqu’à ${v.saveStd}. La différence de prix est de ${v.diff} par mois (Standard ${v.std}/mois).\nLe changement se fait en une minute dans votre compte; le paiement est ajusté automatiquement.`,
      button: 'Passer à Standard',
      footer: `Courriel de ${b} (pitpass.ca, Edmonton, Alberta), envoyé parce que vous êtes membre. Ces offres arrivent au plus une fois tous les 2 mois.`,
      unsub: 'Ne plus recevoir d’offres',
    };
    default: return {
      subject: `Save more with ${b} Standard`,
      title: `Up to ${v.stdMax}% off instead of ${v.basicMax}%`,
      body: `You are on Basic: partners take up to ${v.basicMax}% off. On Standard it is up to ${v.stdMax}%, and once a month you can pass a visit to a friend or family member.\nExample: a ${v.bill} repair. With Basic you save up to ${v.saveBasic}, with Standard up to ${v.saveStd}. Standard costs ${v.diff} more a month (${v.std}/month).\nSwitching takes a minute in your account; the payment is adjusted automatically.`,
      button: 'Switch to Standard',
      footer: `This email is from ${b} (pitpass.ca, Edmonton, Alberta) because you are a member. Offers like this come at most once every 2 months.`,
      unsub: 'Stop these offers',
    };
  }
}

/** Sends the reminders that are due. Safe to run often: each member gets at most one per 60 days. */
export async function sendUpgradeReminders(ctx: Ctx): Promise<number> {
  if (!ctx.cfg.visiblePlans.includes('standard')) return 0;
  const rows = await ctx.db.query<{ user_id: string; email: string; lang: string }>(
    `SELECT m.user_id, u.email, u.lang
       FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.plan = 'basic' AND m.status IN ('active', 'trialing') AND NOT m.cancel_at_period_end
        AND m.stripe_subscription_id IS NOT NULL
        AND u.email IS NOT NULL AND NOT u.offers_opt_out
        AND COALESCE(m.upgrade_reminded_at, m.started_at) <= now() - make_interval(days => $1)
      ORDER BY m.started_at
      LIMIT 200`,
    [UPGRADE_EVERY_DAYS],
  );
  let sent = 0;
  for (const r of rows) {
    // mark first, so a crash or a second server never sends twice
    const claimed = await ctx.db.query(
      `UPDATE memberships SET upgrade_reminded_at = now()
        WHERE user_id = $1 AND COALESCE(upgrade_reminded_at, started_at) <= now() - make_interval(days => $2)
        RETURNING user_id`,
      [r.user_id, UPGRADE_EVERY_DAYS],
    );
    if (!claimed.length) continue;
    const lang = (['en', 'uk', 'ru', 'fr'].includes(r.lang) ? r.lang : 'en') as L;
    const p = ctx.cfg.prices;
    const bill = 15000; // the same $150 example as on the site
    const basicMax = ctx.cfg.discountMax.basic;
    const stdMax = ctx.cfg.discountMax.standard;
    const t = text(lang, {
      brand: ctx.cfg.brand, basicMax, stdMax,
      diff: money(p.standard - p.basic, lang), std: money(p.standard, lang), bill: money(bill, lang),
      saveBasic: money((bill * basicMax) / 100, lang), saveStd: money((bill * stdMax) / 100, lang),
    });
    const prefix = lang === 'en' ? '' : `/${lang}`;
    const unsub = unsubscribeUrl(ctx, r.user_id, lang);
    const { html, text: plain } = layout({
      brand: ctx.cfg.brand, title: t.title, body: t.body,
      button: { text: t.button, url: `${ctx.cfg.publicUrl}${prefix}/account?change=standard` },
      footer: `${t.footer}<br><a href="${unsub}" style="color:#5c6862">${t.unsub}</a>`,
    });
    try {
      await ctx.email.send({ to: r.email, subject: t.subject, html, text: `${plain}\n${t.unsub}: ${unsub}` });
      sent++;
    } catch (e) {
      ctx.log(`upgrade reminder failed for ${r.user_id}`, e);
      await ctx.db.query('UPDATE memberships SET upgrade_reminded_at = NULL WHERE user_id = $1 AND upgrade_reminded_at > now() - interval \'1 hour\'', [r.user_id]);
    }
  }
  if (sent) ctx.log(`upgrade reminders sent: ${sent}`);
  return sent;
}
