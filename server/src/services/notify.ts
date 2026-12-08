// Emails to members (in their language) and alerts to the team (email + SMS to admin phones).
import type { Ctx } from '../ctx.js';
import { maybeOne } from '../db/db.js';
import { layout } from '../providers/email.js';

type Kind = 'welcome' | 'payment_failed' | 'partner_approved';
type L = 'en' | 'uk' | 'ru' | 'fr';

const PLAN_NAME: Record<L, Record<string, string>> = {
  en: { basic: 'Basic', standard: 'Standard', premium: 'Premium' },
  uk: { basic: 'Базовий', standard: 'Стандарт', premium: 'Преміум' },
  ru: { basic: 'Базовый', standard: 'Стандарт', premium: 'Премиум' },
  fr: { basic: 'Essentiel', standard: 'Standard', premium: 'Premium' },
};

const TEXT: Record<Kind, Record<L, (v: Record<string, string>, brand: string) => { subject: string; title: string; body: string; button: string; path: string }>> = {
  welcome: {
    en: (v, b) => ({ subject: `Welcome to ${b}`, title: `Your ${v.plan} membership is active`, body: 'Your member card is in your account. Show it at any partner before you pay and the discount applies to your bill.\nThe partner list grows every week; check it before booking a service.', button: 'Open my card', path: '/card' }),
    uk: (v, b) => ({ subject: `Ласкаво просимо до ${b}`, title: `Членство «${v.plan}» активне`, body: 'Ваша картка учасника — в особистому кабінеті. Покажіть її партнеру до оплати, і знижка застосується до рахунку.\nСписок партнерів поповнюється щотижня: перевіряйте його перед записом.', button: 'Відкрити картку', path: '/card' }),
    ru: (v, b) => ({ subject: `Добро пожаловать в ${b}`, title: `Членство «${v.plan}» активно`, body: 'Ваша карта участника — в личном кабинете. Покажите её партнёру до оплаты, и скидка применится к счёту.\nСписок партнёров пополняется каждую неделю: проверяйте его перед записью.', button: 'Открыть карту', path: '/card' }),
    fr: (v, b) => ({ subject: `Bienvenue chez ${b}`, title: `Votre abonnement ${v.plan} est actif`, body: 'Votre carte de membre est dans votre compte. Présentez-la au partenaire avant de payer et le rabais s’applique à la facture.\nDe nouveaux partenaires s’ajoutent chaque semaine.', button: 'Ouvrir ma carte', path: '/card' }),
  },
  payment_failed: {
    en: () => ({ subject: 'Your membership payment did not go through', title: 'We could not charge your card', body: 'Stripe will try again over the next few days. Update the card so your membership is not cancelled.', button: 'Update card', path: '/account' }),
    uk: () => ({ subject: 'Оплата членства не пройшла', title: 'Не вдалося списати оплату з картки', body: 'Stripe спробує ще раз протягом кількох днів. Оновіть картку, щоб членство не скасувалося.', button: 'Оновити картку', path: '/account' }),
    ru: () => ({ subject: 'Оплата членства не прошла', title: 'Не удалось списать оплату с карты', body: 'Stripe попробует ещё раз в ближайшие дни. Обновите карту, чтобы членство не отменилось.', button: 'Обновить карту', path: '/account' }),
    fr: () => ({ subject: 'Le paiement de votre abonnement a échoué', title: 'Nous n’avons pas pu débiter votre carte', body: 'Stripe réessaiera dans les prochains jours. Mettez votre carte à jour pour garder votre abonnement.', button: 'Mettre à jour', path: '/account' }),
  },
  partner_approved: {
    en: (v, b) => ({ subject: `${v.partner} is now a ${b} partner`, title: 'Your business is in the catalog', body: 'Members can now find you. When a member shows their card, open the partner page, scan the QR code or type the member number, and record the visit.', button: 'Open partner page', path: '/partner' }),
    uk: (v, b) => ({ subject: `${v.partner} тепер партнер ${b}`, title: 'Ваш бізнес у каталозі', body: 'Учасники вже бачать вас. Коли учасник показує картку, відкрийте сторінку партнера, відскануйте QR-код або введіть номер учасника і запишіть візит.', button: 'Сторінка партнера', path: '/partner' }),
    ru: (v, b) => ({ subject: `${v.partner} теперь партнёр ${b}`, title: 'Ваш бизнес в каталоге', body: 'Участники уже видят вас. Когда участник показывает карту, откройте страницу партнёра, отсканируйте QR-код или введите номер участника и запишите визит.', button: 'Страница партнёра', path: '/partner' }),
    fr: (v, b) => ({ subject: `${v.partner} est maintenant partenaire ${b}`, title: 'Votre entreprise est au catalogue', body: 'Les membres peuvent vous trouver. Quand un membre présente sa carte, ouvrez la page partenaire, scannez le code QR ou saisissez le numéro de membre, puis enregistrez la visite.', button: 'Page partenaire', path: '/partner' }),
  },
};

const FOOTER: Record<L, string> = {
  en: 'You get this email because you have an account on our site.',
  uk: 'Ви отримали цей лист, бо маєте обліковий запис на нашому сайті.',
  ru: 'Вы получили это письмо, потому что у вас есть аккаунт на нашем сайте.',
  fr: 'Vous recevez ce courriel parce que vous avez un compte sur notre site.',
};

export async function mailUser(ctx: Ctx, userId: string, kind: Kind, vars: Record<string, string>) {
  const u = await maybeOne<{ email: string | null; lang: string }>(ctx.db, 'SELECT email, lang FROM users WHERE id = $1', [userId]);
  if (!u?.email) return;
  const lang = (['en', 'uk', 'ru', 'fr'].includes(u.lang) ? u.lang : 'en') as L;
  const v = { ...vars, ...(vars.plan ? { plan: PLAN_NAME[lang][vars.plan] ?? vars.plan } : {}) };
  const t = TEXT[kind][lang](v, ctx.cfg.brand);
  const { html, text } = layout({ brand: ctx.cfg.brand, title: t.title, body: t.body, button: { text: t.button, url: ctx.cfg.publicUrl + t.path }, footer: FOOTER[lang] });
  await ctx.email.send({ to: u.email, subject: t.subject, html, text });
}

/** New partner application, help request, contact message: email the team, and text the admins when it is urgent. */
export async function notifyTeam(ctx: Ctx, subject: string, body: string, o: { sms?: string; path?: string; replyTo?: string } = {}) {
  const jobs: Promise<unknown>[] = [];
  if (ctx.cfg.adminEmail) {
    const { html, text } = layout({ brand: ctx.cfg.brand, title: subject, body, button: o.path ? { text: 'Open', url: ctx.cfg.publicUrl + o.path } : undefined, footer: 'Team notification' });
    jobs.push(ctx.email.send({ to: ctx.cfg.adminEmail, subject, html, text, replyTo: o.replyTo }));
  }
  if (o.sms) for (const phone of ctx.cfg.adminPhones) jobs.push(ctx.sms.send(phone, o.sms));
  const results = await Promise.allSettled(jobs);
  for (const r of results) if (r.status === 'rejected') ctx.log('team notification failed', r.reason);
}
