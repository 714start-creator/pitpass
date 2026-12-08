// URLs of the public pages in each language, and their titles for search engines.
// English lives at /, the others under /uk, /ru, /fr.
import { translate, type Key, type Lang } from './i18n';
import { DEFAULT_SITE } from './defaults';

export const SITE_URL = typeof __SITE_URL__ === 'string' ? __SITE_URL__ : 'https://pitpass.ca';
export const LANG_PREFIXES: Lang[] = ['uk', 'ru', 'fr'];

export function splitPath(path: string): { lang: Lang | null; base: string } {
  const m = /^\/(uk|ru|fr)(?=\/|$)(.*)$/.exec(path);
  if (!m) return { lang: null, base: path || '/' };
  return { lang: m[1] as Lang, base: m[2] || '/' };
}

export const langPath = (base: string, lang: Lang) => (lang === 'en' ? base : `/${lang}${base === '/' ? '' : base}`);

const STATIC: { path: string; title: Key; desc: Key }[] = [
  { path: '/plans', title: 'plansTitle', desc: 'metaPlansD' },
  { path: '/partners', title: 'partnersTitle', desc: 'metaPartnersD' },
  { path: '/for-partners', title: 'fpTitle', desc: 'metaFpD' },
  { path: '/faq', title: 'faqTitle', desc: 'metaFaqD' },
  { path: '/help', title: 'helpTitle', desc: 'metaHelpD' },
  { path: '/contact', title: 'contactTitle', desc: 'metaContactD' },
  { path: '/cities', title: 'citiesTitle', desc: 'metaCitiesD' },
];
const LEGAL = ['/terms', '/privacy'];

/** Every public page (without a language prefix). */
export function publicPaths(): string[] {
  return ['/', ...STATIC.map((s) => s.path), ...DEFAULT_SITE.cities.map((c) => `/cities/${c.slug}`), ...LEGAL];
}

export const isPublic = (base: string) => publicPaths().includes(base);

export interface Meta {
  lang: Lang;
  title: string;
  desc: string;
  canonical: string;
  alternates: { hreflang: string; href: string }[];
}

export function pageMeta(path: string, brand = DEFAULT_SITE.brand): Meta | null {
  const { lang: l, base } = splitPath(path);
  const lang = l ?? 'en';
  if (!isPublic(base)) return null;
  const t = (k: Key, v?: Record<string, string | number>) => translate(lang, k, v);
  const range = `${DEFAULT_SITE.discountRange.basic.split('–')[0]}–${DEFAULT_SITE.discountRange.premium.split('–')[1]}`;
  let title: string;
  let desc: string;
  if (base === '/') {
    title = t('metaHome', { brand });
    desc = t('metaHomeD', { range, price: DEFAULT_SITE.prices.basic / 100 });
  } else if (base.startsWith('/cities/')) {
    const city = DEFAULT_SITE.cities.find((c) => `/cities/${c.slug}` === base)!;
    title = `${t('cityTitle', { city: city.name })} · ${brand}`;
    desc = t('cityLead', { city: city.name });
  } else if (LEGAL.includes(base)) {
    title = `${t(base === '/terms' ? 'terms' : 'privacy')} · ${brand}`;
    desc = t('footerNotInsurance');
  } else {
    const s = STATIC.find((x) => x.path === base)!;
    title = `${t(s.title)} · ${brand}`;
    desc = t(s.desc);
  }
  const all: Lang[] = ['en', ...LANG_PREFIXES];
  return {
    lang,
    title,
    desc,
    canonical: SITE_URL + langPath(base, lang),
    alternates: [...all.map((x) => ({ hreflang: x === 'en' ? 'en-CA' : x === 'fr' ? 'fr-CA' : x, href: SITE_URL + langPath(base, x) })), { hreflang: 'x-default', href: SITE_URL + base }],
  };
}

/** Pages behind sign-in or with per-visitor content: served as the app shell, not indexed. */
const APP_BASE = ['/sign-in', '/account', '/card', '/checkout/test', '/partner', '/v/:code', '/admin', '/admin/:tab', '/partners/:slug'];
export const APP_PATTERNS = [...APP_BASE, ...LANG_PREFIXES.flatMap((l) => APP_BASE.map((p) => `/${l}${p}`))];
