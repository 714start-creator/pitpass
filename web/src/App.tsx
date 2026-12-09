// Layout and routes. Shared by the browser entry (main.tsx) and the build-time pre-renderer (ssr.tsx).
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, match, useApp, useLocation } from './lib/app';
import { splitPath } from './lib/paths';
import { LangSelect, Loading } from './lib/ui';
import { Home } from './pages/Home';
import { Plans } from './pages/Plans';
import { CitiesIndex, CityPage, PartnerDetail, PartnersPage } from './pages/Partners';
import { ForPartners } from './pages/ForPartners';
import { Faq } from './pages/Faq';
import { Contact, Help } from './pages/Help';
import { Legal } from './pages/Legal';
import { Logo } from './pages/Brand';

const named = <K extends string>(load: () => Promise<Record<K, (p: any) => ReactNode>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] as (p: any) => ReactNode })));
const SignIn = named(() => import('./pages/SignIn'), 'SignIn');
const Account = named(() => import('./pages/Account'), 'Account');
const Card = named(() => import('./pages/Card'), 'Card');
const TestCheckout = named(() => import('./pages/Account'), 'TestCheckout');
const PartnerPortal = named(() => import('./pages/PartnerPortal'), 'PartnerPortal');
const VerifyLanding = named(() => import('./pages/PartnerPortal'), 'VerifyLanding');
const Admin = named(() => import('./pages/Admin'), 'Admin');
const Unsubscribe = named(() => import('./pages/Unsubscribe'), 'Unsubscribe');
const Book = named(() => import('./pages/Book'), 'Book');

type Route = [string, (p: Record<string, string>) => ReactNode];
const ROUTES: Route[] = [
  ['/', () => <Home />],
  ['/plans', () => <Plans />],
  ['/partners', () => <PartnersPage />],
  ['/partners/:slug', (p) => <PartnerDetail slug={p.slug!} />],
  ['/for-partners', () => <ForPartners />],
  ['/faq', () => <Faq />],
  ['/help', () => <Help />],
  ['/contact', () => <Contact />],
  ['/cities', () => <CitiesIndex />],
  ['/cities/:slug', (p) => <CityPage slug={p.slug!} />],
  ['/terms', () => <Legal doc="terms" />],
  ['/privacy', () => <Legal doc="privacy" />],
  ['/sign-in', () => <SignIn />],
  ['/account', () => <Account />],
  ['/card', () => <Card />],
  ['/checkout/test', () => <TestCheckout />],
  ['/partner', () => <PartnerPortal />],
  ['/v/:code', (p) => <VerifyLanding code={p.code!} />],
  ['/unsubscribe', () => <Unsubscribe />],
  ['/book/:slug', (p) => <Book slug={p.slug!} />],
  ['/admin', () => <Admin tab="overview" />],
  ['/admin/:tab', (p) => <Admin tab={p.tab!} />],
];

function Header() {
  const { me, t } = useApp();
  const { path } = useLocation();
  const base = splitPath(path).base;
  const [open, setOpen] = useState(false);
  const headRef = useRef<HTMLElement>(null);
  // the mobile menu closes on a tap outside it, on Esc, and when the page changes (also with Back)
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (headRef.current && !headRef.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const nav: [string, string][] = [
    ['/plans', t('navPlans')],
    ['/partners', t('navPartners')],
    ['/for-partners', t('navForPartners')],
    ['/help', t('navHelp')],
    ['/faq', t('navFaq')],
  ];
  if (me?.partners.length) nav.push(['/partner', t('navPartnerPage')]);
  if (me?.isAdmin) nav.push(['/admin', t('navAdmin')]);
  const on = (to: string) => base === to || (to !== '/' && base.startsWith(to + '/'));
  return (
    <header className="site-head" ref={headRef}>
      <div className="head-inner">
        <Link to="/" className="brand" aria-label="Home"><Logo /></Link>
        <nav className={`nav ${open ? 'open' : ''}`} aria-label="Main">
          {nav.map(([to, label]) => (
            <Link key={to} to={to} className={on(to) ? 'on' : ''} aria-current={on(to) ? 'page' : undefined} onClick={() => setOpen(false)}>{label}</Link>
          ))}
        </nav>
        <div className="head-tools">
          <LangSelect id="lang-head" />
          {me ? (
            <>
              {me.membership?.active ? <Link to="/card" className="btn small primary">{t('navCard')}</Link> : null}
              <Link to="/account" className="btn small acct" aria-label={me.name?.split(' ')[0] || t('navAccount')}>
                <svg className="acct-ic" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.2-8 5v2h16v-2c0-2.8-3.6-5-8-5Z" /></svg>
                <span className="acct-name">{me.name?.split(' ')[0] || t('navAccount')}</span>
              </Link>
            </>
          ) : (
            <Link to="/sign-in" className="btn small primary">{t('signIn')}</Link>
          )}
          <button className="btn small ghost burger" aria-label={t('menu')} aria-expanded={open} onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M3 6h18v2H3V6Zm0 5h18v2H3v-2Zm0 5h18v2H3v-2Z" /></svg>
          </button>
        </div>
      </div>
      {me?.membership?.active && !/\/help$/.test(path) ? (
        // members: help is one tap away on every page
        <div className="sos-bar">
          <span className="sos-text">{t('sosText')}</span>
          <Link to="/help" className="btn small sos-btn">{t('helpTitle')}</Link>
        </div>
      ) : null}
    </header>
  );
}

function Footer() {
  const { t, site } = useApp();
  return (
    <footer className="site-foot">
      <div className="foot-inner">
        <div className="foot-about">
          <Logo />
          <p>{t('footerAbout')}</p>
          <p className="muted small">{t('footerNotInsurance')}</p>
        </div>
        <nav className="foot-links" aria-label="Footer">
          <Link to="/plans">{t('navPlans')}</Link>
          <Link to="/partners">{t('navPartners')}</Link>
          <Link to="/cities">{t('citiesTitle')}</Link>
          <Link to="/for-partners">{t('navForPartners')}</Link>
          <Link to="/help">{t('navHelp')}</Link>
          <Link to="/faq">{t('navFaq')}</Link>
          <Link to="/contact">{t('navContact')}</Link>
          <Link to="/terms">{t('terms')}</Link>
          <Link to="/privacy">{t('privacy')}</Link>
        </nav>
        <div className="foot-contact">
          {site.supportPhone ? <a href={`tel:${site.supportPhone.replace(/[^\d+]/g, '')}`}>{site.supportPhone}</a> : null}
          <a href={`mailto:${site.supportEmail}`}>{site.supportEmail}</a>
          <span className="muted small">© {new Date().getFullYear()} {site.brand} · Alberta, Canada</span>
        </div>
      </div>
    </footer>
  );
}

function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((x) => <div key={x.id} className={`toast ${x.tone}`}>{x.text}</div>)}
    </div>
  );
}

export function NotFound() {
  const { t } = useApp();
  return (
    <div className="center-page">
      <h1>{t('notFoundTitle')}</h1>
      <p className="lead">{t('notFoundText')}</p>
      <Link to="/" className="btn primary">{t('toHome')}</Link>
    </div>
  );
}

export function App() {
  const { path } = useLocation();
  const { t, site } = useApp();
  const base = splitPath(path).base;
  let page: ReactNode = <NotFound />;
  for (const [pattern, render] of ROUTES) {
    const p = match(pattern, base);
    if (p) {
      page = render(p);
      break;
    }
  }
  return (
    <>
      <a href="#main" className="skip">{t('skip')}</a>
      {site.testMode ? <div className="test-banner">{t('testBanner')}</div> : null}
      <Header />
      <main id="main" className="main">
        <Suspense fallback={<Loading />}>{page}</Suspense>
      </main>
      <Footer />
      <Toasts />
    </>
  );
}
