// Small shared pieces of UI.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, navigate, useApp } from './app';
import { errorText, LANGS, localeOf, type Key, type Lang } from './i18n';
import type { Plan } from './types';

export function Button({ children, kind = 'secondary', small, busy, disabled, onClick, type = 'button', className = '', ...rest }: {
  children: ReactNode;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger';
  small?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  type?: 'button' | 'submit';
  className?: string;
  id?: string;
  'aria-label'?: string;
}) {
  return (
    <button type={type} className={`btn ${kind} ${small ? 'small' : ''} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} onClick={onClick} {...rest}>
      {busy ? <span className="spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children, htmlFor }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; htmlFor?: string }) {
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <div className="hint">{hint}</div> : null}
      {error ? <div className="field-error" role="alert">{error}</div> : null}
    </div>
  );
}

export const Notice = ({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'ok' | 'warn' | 'bad' }) => <div className={`notice ${tone}`} role={tone === 'bad' ? 'alert' : undefined}>{children}</div>;

export function Loading() {
  const { t } = useApp();
  return <div className="loading" role="status"><span className="spin" aria-hidden="true" /> {t('loading')}</div>;
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { lang, t } = useApp();
  return (
    <Notice tone="bad">
      {errorText(lang, error)} {onRetry ? <button className="linklike" onClick={onRetry}>{t('retry')}</button> : null}
    </Notice>
  );
}

export function PageHead({ title, lead, kicker }: { title: string; lead?: ReactNode; kicker?: string }) {
  return (
    <header className="page-head">
      {kicker ? <div className="kicker">{kicker}</div> : null}
      <h1>{title}</h1>
      {lead ? <p className="lead">{lead}</p> : null}
    </header>
  );
}

export const PLAN_KEY: Record<Plan, Key> = { basic: 'planBasic', standard: 'planStandard', premium: 'planPremium' };

export function PlanBadge({ plan }: { plan: Plan }) {
  const { t } = useApp();
  return <span className={`plan-badge ${plan}`}>{t(PLAN_KEY[plan])}</span>;
}

/** Canadian dollars in the visitor's format, always with a plain $ ($15 · 15 $). */
export const money = (cents: number | null | undefined, lang: Lang = 'en') =>
  cents === null || cents === undefined
    ? '—'
    : new Intl.NumberFormat(localeOf(lang), { style: 'currency', currency: 'CAD', minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(cents / 100).replace(/(CA|US)\$|\bCAD\b/, '$');

export const dollars = (cents: number, lang: Lang) => money(cents, lang);

export const dateText = (iso: string | null | undefined, lang: Lang) =>
  iso ? new Intl.DateTimeFormat(localeOf(lang), { dateStyle: 'medium', timeZone: 'America/Edmonton' }).format(new Date(iso)) : '—';

export const dateTimeText = (iso: string | null | undefined, lang: Lang) =>
  iso ? new Intl.DateTimeFormat(localeOf(lang), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Edmonton' }).format(new Date(iso)) : '—';

/** Sends visitors who are not signed in to the sign-in page and back. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, meLoaded } = useApp();
  useEffect(() => {
    if (meLoaded && !me) navigate(`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`, true);
  }, [me, meLoaded]);
  if (!me) return <Loading />;
  return <>{children}</>;
}

export function LangSelect({ id }: { id: string }) {
  const { lang, setLang } = useApp();
  const cur = LANGS.find((l) => l.code === lang) ?? LANGS[0]!;
  // compact pill (globe + code); the real <select> sits on top, invisible, so the native list opens
  return (
    <div className="lang-select">
      <span className="lang-pill" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.9 6h-2.9a15.6 15.6 0 0 0-1.4-3.6A8 8 0 0 1 18.9 8ZM12 4c.8 1.2 1.5 2.5 1.9 4h-3.8c.4-1.5 1.1-2.8 1.9-4ZM4.3 14a8.2 8.2 0 0 1 0-4h3.4a16.5 16.5 0 0 0 0 4H4.3Zm.8 2h2.9c.3 1.3.8 2.5 1.4 3.6A8 8 0 0 1 5.1 16ZM8 8H5.1a8 8 0 0 1 4.3-3.6C8.8 5.5 8.3 6.7 8 8Zm4 12c-.8-1.2-1.5-2.5-1.9-4h3.8c-.4 1.5-1.1 2.8-1.9 4Zm2.3-6H9.7a14.7 14.7 0 0 1 0-4h4.6a14.7 14.7 0 0 1 0 4Zm.3 5.6c.6-1.1 1.1-2.3 1.4-3.6h2.9a8 8 0 0 1-4.3 3.6Zm1.7-5.6a16.5 16.5 0 0 0 0-4h3.4a8.2 8.2 0 0 1 0 4h-3.4Z"/></svg>
        <b>{cur.short}</b>
        <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M7 10l5 5 5-5H7Z"/></svg>
      </span>
      <label htmlFor={id} className="sr-only">Language</label>
      <select id={id} value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
        {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
      </select>
    </div>
  );
}

/** Runs a loader and keeps data / error / reload together. */
export function useData<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setError(null);
    load().then((d) => alive && setData(d)).catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, error, reload: () => setN((x) => x + 1), setData };
}

export const CATEGORY_ICON: Record<string, string> = {
  repair: 'M14.7 6.3a4 4 0 0 0-5.2 5.2L3 18l3 3 6.5-6.5a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z',
  tires: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z',
  body: 'M3 14l2-5h14l2 5v4h-2a2 2 0 0 1-4 0H9a2 2 0 0 1-4 0H3v-4Zm4-3-1 3h12l-1-3H7Z',
  glass: 'M3 7c3-2 15-2 18 0l-2 9c-4 1.5-10 1.5-14 0L3 7Zm3 2 1.3 5.4c3 .8 6.4.8 9.4 0L18 9c-3-1-9-1-12 0Z',
  detailing: 'M12 2s5 6 5 10a5 5 0 0 1-10 0c0-4 5-10 5-10Zm7 11 1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2Z',
  tinting: 'M4 6h16v10H4V6Zm2 2v6l8-6H6Zm-2 10h16v2H4v-2Z',
  towing: 'M2 15V9h7l2 3h4V7h2v5h3l2 3v2h-2a2 2 0 0 1-4 0H8a2 2 0 0 1-4 0H2v-2Z',
  driving_school: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 3a6 6 0 0 1 5.7 4H6.3A6 6 0 0 1 12 6Zm-1 13a6 6 0 0 1-5-6l5 2v4Zm2 0v-4l5-2a6 6 0 0 1-5 6Z',
  insurance: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Zm-1 14-4-4 1.4-1.4L11 13.2l4.6-4.6L17 10l-6 6Z',
  lawyer: 'M11 3h2v2h6l-3 7a3 3 0 0 0 6 0l-3-7V7h-6v12h4v2H7v-2h4V7H5v.5L8 12a3 3 0 0 1-6 0l3-7h6V3Zm-6 5.6L3.4 12h3.2L5 8.6Zm14 0L17.4 12h3.2L19 8.6Z',
  car_buying: 'M3 13l2-5h10l2 5h2a2 2 0 0 1 2 2v2h-2a2 2 0 0 1-4 0H9a2 2 0 0 1-4 0H3v-4Zm16-9h2v2h2v2h-2v2h-2V8h-2V6h2V4Z',
  parts: 'M12 2l2 3 3.5-.5.5 3.5 3 2-2 3 .5 3.5-3.5.5-2 3-3-2-3 2-2-3L2.5 16l.5-3.5-2-3 3-2L4.5 4 8 4.5 10 2h2Zm0 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  electrical: 'M13 2 4 14h6l-1 8 9-12h-6l1-8Z',
  upholstery: 'M6 3h9a2 2 0 0 1 2 2v7h2v8h-2v-2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 2v9h9V5H6Z',
  other: 'M12 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm0 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm0 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z',
};

export function CatIcon({ cat, size = 22 }: { cat: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="cat-icon">
      <path fill="currentColor" d={CATEGORY_ICON[cat] ?? CATEGORY_ICON.other} />
    </svg>
  );
}

export const catKey = (c: string) => `cat_${c}` as Key;
export const kindKey = (k: string) => `kind_${k}` as Key;
export const langKey = (l: string) => `lang_${l}` as Key;

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className="back">← {children}</Link>;
}
