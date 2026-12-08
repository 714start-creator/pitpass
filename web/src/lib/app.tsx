// Site-wide state: routing, language, session, site settings, toasts.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api';
import { DEFAULT_SITE } from './defaults';
import { isLang, list, translate, type Key, type Lang } from './i18n';
import type { Dict } from './lang/en';
import { isPublic, langPath, splitPath } from './paths';
import type { Me, SiteConfig } from './types';

// ---------------------------------------------------------------- router

const listeners = new Set<() => void>();
export function navigate(to: string, replace = false) {
  if (to === location.pathname + location.search) return;
  if (replace) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
  window.scrollTo(0, 0);
  listeners.forEach((l) => l());
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') addEventListener('popstate', () => listeners.forEach((l) => l()));

export function useLocation() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return { path: location.pathname, query: new URLSearchParams(location.search) };
}

export function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/').filter(Boolean);
  const b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.startsWith(':')) params[a[i]!.slice(1)] = decodeURIComponent(b[i]!);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

// ---------------------------------------------------------------- language

const LANG_KEY = 'pp.lang';
const storedLang = (): Lang | null => {
  try {
    const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(LANG_KEY);
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
};
const storeLang = (l: Lang) => {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    /* ignore */
  }
};

/** Public pages carry the language in the URL; app pages use the visitor's choice. */
function langFor(path: string, fallback: Lang): Lang {
  const { lang, base } = splitPath(path);
  if (lang) return lang;
  if (isPublic(base)) return 'en';
  return fallback;
}

// ---------------------------------------------------------------- context

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

interface AppState {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: Key, v?: Record<string, string | number>) => string;
  list: <K extends keyof Dict>(k: K) => Dict[K];
  me: Me | null;
  meLoaded: boolean;
  refreshMe: () => Promise<Me | null>;
  signedIn: (token: string, me: Me) => void;
  signOut: () => void;
  site: SiteConfig;
  toast: (text: string, tone?: 'ok' | 'error') => void;
  toasts: Toast[];
  /** link to a page in the current language */
  href: (to: string) => string;
}

const Ctx = createContext<AppState | null>(null);
export const useApp = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside AppProvider');
  return c;
};

function makeHref(lang: Lang) {
  return (to: string) => {
    const [p, q] = to.split('?');
    if (!p || !p.startsWith('/') || splitPath(p).lang) return to;
    return (isPublic(p) ? langPath(p, lang) : p) + (q ? `?${q}` : '');
  };
}

let toastId = 0;

export function AppProvider({ children }: { children: ReactNode }) {
  const { path } = useLocation();
  const [pref, setPref] = useState<Lang>(() => storedLang() ?? 'en');
  const lang = langFor(path, pref);
  const [me, setMe] = useState<Me | null>(null);
  const [meLoaded, setMeLoaded] = useState(!getToken());
  const [site, setSite] = useState<SiteConfig>(DEFAULT_SITE);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const toast = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = ++toastId;
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const refreshMe = useCallback(async () => {
    if (!getToken()) {
      setMe(null);
      setMeLoaded(true);
      return null;
    }
    try {
      const m = await api.get<Me>('/v1/me');
      setMe(m);
      return m;
    } catch {
      return null;
    } finally {
      setMeLoaded(true);
    }
  }, []);

  const signOut = useCallback(() => {
    setToken(null);
    setMe(null);
    navigate('/');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setMe(null);
    });
    void refreshMe();
    api.get<SiteConfig>('/v1/site').then(setSite).catch(() => undefined);
    // first visit to the English home page from a Ukrainian, Russian or French browser: offer that version
    if (!storedLang() && location.pathname === '/') {
      const nav = (navigator.language || '').slice(0, 2);
      if (nav === 'uk' || nav === 'ru' || nav === 'fr') {
        storeLang(nav);
        navigate(langPath('/', nav), true);
      }
    }
  }, [refreshMe]);

  // the visitor's language follows the page they read
  useEffect(() => {
    if (splitPath(path).lang || isPublic(splitPath(path).base)) {
      if (lang !== pref) {
        setPref(lang);
        storeLang(lang);
      }
    }
    document.documentElement.lang = lang;
  }, [path, lang, pref]);

  const setLang = useCallback((l: Lang) => {
    setPref(l);
    storeLang(l);
    const { base } = splitPath(location.pathname);
    if (isPublic(base)) navigate(langPath(base, l) + location.search);
    if (getToken()) api.patch('/v1/me', { lang: l }).catch(() => undefined);
  }, []);

  const value = useMemo<AppState>(() => ({
    lang,
    setLang,
    t: (k, v) => translate(lang, k, v),
    list: (k) => list(lang, k),
    me,
    meLoaded,
    refreshMe,
    signedIn: (token, m) => {
      setToken(token);
      setMe(m);
      setMeLoaded(true);
    },
    signOut,
    site,
    toast,
    toasts,
    href: makeHref(lang),
  }), [lang, setLang, me, meLoaded, refreshMe, signOut, site, toast, toasts]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Build-time renderer: fixed language, nobody signed in. */
export function StaticAppProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value: AppState = {
    lang,
    setLang: () => undefined,
    t: (k, v) => translate(lang, k, v),
    list: (k) => list(lang, k),
    me: null,
    meLoaded: false,
    refreshMe: async () => null,
    signedIn: () => undefined,
    signOut: () => undefined,
    site: DEFAULT_SITE,
    toast: () => undefined,
    toasts: [],
    href: makeHref(lang),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function Link({ to, children, className, onClick, ...rest }: { to: string; children: ReactNode; className?: string; onClick?: () => void; 'aria-current'?: 'page'; id?: string; 'aria-label'?: string }) {
  const { href } = useApp();
  const url = href(to);
  return (
    <a
      href={url}
      className={className}
      {...rest}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onClick?.();
        navigate(url);
      }}
    >
      {children}
    </a>
  );
}
