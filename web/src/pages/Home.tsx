import { Link, useApp } from '../lib/app';
import { CatIcon, catKey, dateText, PLAN_KEY } from '../lib/ui';
import { MemberCard } from './Brand';
import { PlanCards, useMaxDiscount } from './Plans';

const FEATURED_CATS = ['repair', 'tires', 'detailing', 'tinting', 'towing', 'body', 'driving_school', 'insurance'];

export function Home() {
  const { t, site, me, lang } = useApp();
  const max = useMaxDiscount();
  const s = site.stats;
  // a member sees their card and, on Basic, the step up; everyone else is invited to choose a plan
  const m = me?.membership?.active ? me.membership : null;
  const canUpgrade = m?.plan === 'basic' && !m.manual && site.plans.includes('standard');
  return (
    <div className="home">
      <section className="hero">
        <div className="hero-text">
          <div className="kicker">{t('heroKicker')}</div>
          <h1>{t('heroTitle')}</h1>
          <p className="lead">{t('heroText', { max, price: site.prices.basic / 100 })}</p>
          {m ? (
            <>
              <p className="member-line">
                {t('heroMember', { plan: t(PLAN_KEY[m.plan]) })}
                {m.currentPeriodEnd ? ` · ${t('paidUntil', { date: dateText(m.currentPeriodEnd, lang) })}` : ''}
              </p>
              <div className="actions">
                <Link to="/card" className="btn primary big">{t('navCard')}</Link>
                <Link to="/help" className="btn big help-btn">{t('helpTitle')}</Link>
                {canUpgrade
                  ? <Link to="/account?change=standard" className="btn big">{t('heroUpgrade', { max: site.discountMax.standard })}</Link>
                  : <Link to="/partners" className="btn big">{t('heroPartners')}</Link>}
              </div>
            </>
          ) : (
            <div className="actions">
              <Link to="/plans" className="btn primary big">{t('heroJoin')}</Link>
              <Link to="/partners" className="btn big">{t('heroPartners')}</Link>
            </div>
          )}
        </div>
        <div className="hero-art" aria-hidden="true">
          <MemberCard plan="standard" name="Olena Kovalenko" memberNo="PP-482913" footer={<span className="mc-discount">−20%</span>} />
          <MemberCard plan="basic" name="Mike Tremblay" memberNo="PP-730245" />
        </div>
      </section>

      <section className="stats" aria-label="Numbers">
        {s.partners > 0 ? (
          <>
            <div><strong>{s.partners}</strong><span>{t('statPartners')}</span></div>
            <div><strong>{s.cities}</strong><span>{t('statCities')}</span></div>
            {s.top ? <div><strong>{s.top}%</strong><span>{t('statTop')}</span></div> : null}
          </>
        ) : (
          <>
            <div><strong>{t('upTo', { n: max })}</strong><span>{t('discountBy')}</span></div>
            <div><strong>{site.cities.length}</strong><span>{t('statCities')}</span></div>
            <div><strong>4</strong><span>EN · UA · RU · FR</span></div>
          </>
        )}
      </section>

      <section className="section" aria-labelledby="how">
        <h2 id="how">{t('howTitle')}</h2>
        <ol className="steps">
          <li><span className="step-n">1</span><h3>{t('how1t')}</h3><p>{t('how1d')}</p></li>
          <li><span className="step-n">2</span><h3>{t('how2t')}</h3><p>{t('how2d')}</p></li>
          <li><span className="step-n">3</span><h3>{t('how3t')}</h3><p>{t('how3d')}</p></li>
        </ol>
      </section>

      <section className="section" aria-labelledby="cats">
        <h2 id="cats">{t('catsTitle')}</h2>
        <div className="cats">
          {FEATURED_CATS.map((c) => (
            <Link key={c} to={`/partners?category=${c}`} className="cat"><CatIcon cat={c} size={26} /><span>{t(catKey(c))}</span></Link>
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="why">
        <h2 id="why">{t('whyTitle')}</h2>
        <div className="tiles">
          <div className="tile"><h3>{t('why1t')}</h3><p>{t('why1d')}</p></div>
          <div className="tile"><h3>{t('why2t')}</h3><p>{t('why2d')}</p></div>
          <div className="tile"><h3>{t('why3t')}</h3><p>{t('why3d')}</p></div>
          <div className="tile"><h3>{t('why4t')}</h3><p>{t('why4d')}</p></div>
        </div>
      </section>

      <section className="section" aria-labelledby="plans">
        <h2 id="plans">{t('plansTitle')}</h2>
        <PlanCards compact />
        <p><Link to="/plans">{t('plansTitle')} →</Link></p>
      </section>

      <section className="band dark">
        <div>
          <h2>{t('newcomersTitle')}</h2>
          <p>{t('newcomersText')}</p>
        </div>
        <Link to="/help" className="btn primary">{t('helpCtaBtn')}</Link>
      </section>

      <div className="two-up">
        <section className="band accent">
          <h2>{t('partnerCtaTitle')}</h2>
          <p>{t('partnerCtaText')}</p>
          <Link to="/for-partners" className="btn">{t('partnerCtaBtn')}</Link>
        </section>
        <section className="band soft">
          <h2>{t('helpCtaTitle')}</h2>
          <p>{t('helpCtaText')}</p>
          <Link to="/help" className="btn primary">{t('helpCtaBtn')}</Link>
        </section>
      </div>
    </div>
  );
}
