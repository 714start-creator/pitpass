import { Link, navigate, useApp, useLocation } from '../lib/app';
import { api } from '../lib/api';
import { BackLink, CatIcon, catKey, ErrorBox, langKey, Loading, Notice, PageHead, PLAN_KEY, useData } from '../lib/ui';
import { type Partner } from '../lib/types';
import { locationLine, PartnerLogo } from '../lib/partner-media';

const citiesOf = (p: Partner) => [...new Set((p.locations?.length ? p.locations : [{ city: p.city }]).map((l) => l.city))];

export function PartnerCard({ p, city }: { p: Partner; city?: string }) {
  const { t, me, site } = useApp();
  const mine = me?.membership?.active ? me.membership.plan : null;
  const locs = p.locations?.length ? p.locations : [{ city: p.city, address: p.address, label: null }];
  // in a city filter, show the address in that city
  const here = (city && locs.find((l) => l.city.toLowerCase() === city.toLowerCase() && l.address)) || locs.find((l) => l.address);
  return (
    <article className="partner-card">
      <div className="pc-head">
        <PartnerLogo p={p} />
        <div className="grow">
          <h3><Link to={`/partners/${p.slug}`}>{p.name}</Link>{p.demo ? <span className="tag">{t('demo')}</span> : null}</h3>
          <div className="muted small">{t(catKey(p.category))} · {citiesOf(p).join(', ')}</div>
          {here ? <div className="small pc-addr">📍 {locationLine(here, citiesOf(p).length > 1)}{locs.length > 1 ? <span className="muted"> · {t('locCount', { n: locs.length })}</span> : null}</div> : null}
        </div>
      </div>
      <div className={`pc-discounts n${site.plans.length}`} aria-label={t('discountBy')}>
        {site.plans.map((pl) => (
          <div key={pl} className={`pcd ${pl} ${mine === pl ? 'mine' : ''}`}>
            <span>{t(PLAN_KEY[pl])}</span>
            <strong>{p.discounts[pl] ? `−${p.discounts[pl]}%` : '—'}</strong>
          </div>
        ))}
      </div>
      {p.languages.length ? <div className="small muted">{t('speaks')}: {p.languages.map((l) => t(langKey(l))).join(', ')}</div> : null}
    </article>
  );
}

function Filters({ city, category, fixedCity }: { city: string; category: string; fixedCity?: boolean }) {
  const { t, site } = useApp();
  const go = (c: string, cat: string) => {
    const q = new URLSearchParams();
    if (c) q.set('city', c);
    if (cat) q.set('category', cat);
    const base = location.pathname;
    navigate(base + (q.size ? `?${q}` : ''), true);
  };
  return (
    <div className="filters">
      {!fixedCity ? (
        <select aria-label={t('cityLabel')} value={city} onChange={(e) => go(e.target.value, category)}>
          <option value="">{t('allCities')}</option>
          {site.cities.map((c) => <option key={c.slug} value={c.name}>{c.name}</option>)}
        </select>
      ) : null}
      <select aria-label={t('allCategories')} value={category} onChange={(e) => go(fixedCity ? '' : city, e.target.value)}>
        <option value="">{t('allCategories')}</option>
        {site.categories.map((c) => <option key={c} value={c}>{t(catKey(c))}</option>)}
      </select>
    </div>
  );
}

function PartnerList({ city, category }: { city: string; category: string }) {
  const { t } = useApp();
  const q = new URLSearchParams();
  if (city) q.set('city', city);
  if (category) q.set('category', category);
  const { data, error, reload } = useData(() => api.get<Partner[]>(`/v1/partners${q.size ? `?${q}` : ''}`), [city, category]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!data.length)
    return (
      <div className="empty">
        <p>{t('partnersEmpty')}</p>
        <p className="muted">{t('partnersEmptyCta')} <Link to="/for-partners">{t('navForPartners')} →</Link></p>
      </div>
    );
  return <div className="partner-grid">{data.map((p) => <PartnerCard key={p.id} p={p} city={city} />)}</div>;
}

export function PartnersPage() {
  const { t } = useApp();
  const { query } = useLocation();
  const city = query.get('city') ?? '';
  const category = query.get('category') ?? '';
  return (
    <div className="page">
      <PageHead title={t('partnersTitle')} lead={t('partnersLead')} />
      <Filters city={city} category={category} />
      <PartnerList city={city} category={category} />
    </div>
  );
}

/** Google Maps with a route from where the person is to the shop (opens the Maps app on phones). */
export const directionsUrl = (name: string, address: string, city?: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([name, address, city && !address.includes(city) ? city : '', /\b(AB|Alberta)\b/i.test(address) ? '' : 'AB'].filter(Boolean).join(', '))}`;

export function PartnerDetail({ slug }: { slug: string }) {
  const { t, me, site } = useApp();
  const { data, error } = useData(() => api.get<Partner>(`/v1/partners/${encodeURIComponent(slug)}`), [slug]);
  if (error) return <div className="page"><BackLink to="/partners">{t('backToPartners')}</BackLink><Notice tone="warn">{t('partnerNotFound')}</Notice></div>;
  if (!data) return <Loading />;
  const p = data;
  const mine = me?.membership?.active ? me.membership.plan : null;
  return (
    <div className="page narrow-page">
      <BackLink to="/partners">{t('backToPartners')}</BackLink>
      <header className="page-head pd-head">
        {p.logo ? <PartnerLogo p={p} size={72} /> : null}
        <div>
        <div className="kicker"><CatIcon cat={p.category} size={18} /> {t(catKey(p.category))} · {citiesOf(p).join(', ')}</div>
        <h1>{p.name}</h1>
        </div>
      </header>
      {p.description ? <p className="lead">{p.description}</p> : null}
      {p.demo ? <Notice tone="warn">{t('demoNote')}</Notice> : null}
      <section className="card">
        <h2 className="h3">{t('discountBy')}</h2>
        <div className={`pc-discounts big n${site.plans.length}`}>
          {site.plans.map((pl) => (
            <div key={pl} className={`pcd ${pl} ${mine === pl ? 'mine' : ''}`}>
              <span>{t(PLAN_KEY[pl])}</span>
              <strong>{p.discounts[pl] ? `−${p.discounts[pl]}%` : '—'}</strong>
            </div>
          ))}
        </div>
        {p.terms ? <p className="small"><strong>{t('conditions')}:</strong> {p.terms}</p> : null}
        <div className="actions">
          {!mine ? <Link to="/plans" className="btn primary">{t('heroJoin')}</Link> : <Link to="/card" className="btn primary">{t('openCard')}</Link>}
          {!p.demo ? <Link to={`/book/${p.slug}`} className="btn">{t('bookBtn')}</Link> : null}
        </div>
      </section>
      <section className="card">
        {(() => {
          const places = (p.locations?.length ? p.locations : [{ city: p.city, address: p.address, label: null }]).filter((l) => l.address);
          if (!places.length) return null;
          return (
            <>
              {places.length > 1 ? <h2 className="h3">{t('locTitle')}</h2> : null}
              <ul className="loc-list big">
                {places.map((l, i) => (
                  <li key={i}>
                    <a className="address-link" href={directionsUrl(p.name, l.address!, l.city)} target="_blank" rel="noopener noreferrer" title={t('routeTo')}>
                      {l.label ? <span className="small muted">{l.label}</span> : null}
                      <strong>📍 {locationLine(l)}</strong> <span className="small">· {t('routeTo')} ↗</span>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          );
        })()}
        {p.languages.length ? <p>{t('speaks')}: {p.languages.map((l) => t(langKey(l))).join(', ')}</p> : null}
        <div className="actions">
          {p.phone ? <a className="btn" href={`tel:${p.phone}`}>{t('call')} {p.phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3')}</a> : null}
          {p.website ? <a className="btn ghost" href={/^https?:/.test(p.website) ? p.website : `https://${p.website}`} target="_blank" rel="noopener noreferrer nofollow">{t('website')} ↗</a> : null}
          {p.address && !(p.locations?.length > 1) ? <a className="btn ghost" href={directionsUrl(p.name, p.address, p.city)} target="_blank" rel="noopener noreferrer">{t('routeTo')} ↗</a> : null}
        </div>
      </section>
    </div>
  );
}

export function CitiesIndex() {
  const { t, site } = useApp();
  return (
    <div className="page">
      <PageHead title={t('citiesTitle')} lead={t('citiesLead')} />
      <div className="city-grid">
        {site.cities.map((c) => <Link key={c.slug} to={`/cities/${c.slug}`} className="city-link">{c.name}<span className="muted">, {c.province}</span></Link>)}
      </div>
    </div>
  );
}

export function CityPage({ slug }: { slug: string }) {
  const { t, site } = useApp();
  const { query } = useLocation();
  const city = site.cities.find((c) => c.slug === slug);
  if (!city) return <Notice tone="warn">{t('notFoundTitle')}</Notice>;
  const category = query.get('category') ?? '';
  return (
    <div className="page">
      <BackLink to="/cities">{t('citiesTitle')}</BackLink>
      <PageHead title={t('cityTitle', { city: city.name })} lead={t('cityLead', { city: city.name })} />
      <Filters city={city.name} category={category} fixedCity />
      <PartnerList city={city.name} category={category} />
      <section className="band soft">
        <h2>{t('plansTitle')}</h2>
        <p>{t('heroText', { max: Math.max(...site.plans.map((pl) => site.discountMax[pl])), price: site.prices.basic / 100 })}</p>
        <Link to="/plans" className="btn primary">{t('heroJoin')}</Link>
      </section>
    </div>
  );
}
