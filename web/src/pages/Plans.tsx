import { useState } from 'react';
import { Link, navigate, useApp, useLocation } from '../lib/app';
import { api } from '../lib/api';
import { dollars, ErrorBox, Notice, PageHead, PLAN_KEY } from '../lib/ui';
import { PLANS, type Plan } from '../lib/types';
import type { Key } from '../lib/i18n';

const PERKS: Record<Plan, 'perksBasic' | 'perksStandard' | 'perksPremium'> = { basic: 'perksBasic', standard: 'perksStandard', premium: 'perksPremium' };

/** The three plan cards; the button signs in, starts checkout or switches plan. */
export function PlanCards({ compact }: { compact?: boolean }) {
  const { t, list, site, me, lang } = useApp();
  const [busy, setBusy] = useState<Plan | null>(null);
  const [error, setError] = useState<unknown>(null);
  const current = me?.membership?.active ? me.membership.plan : null;

  async function choose(plan: Plan) {
    setError(null);
    if (!me) return navigate(`/sign-in?next=${encodeURIComponent(`/account?plan=${plan}`)}`);
    if (current) return navigate(`/account?change=${plan}`);
    if (!me.name || !me.termsAccepted) return navigate(`/account?plan=${plan}`);
    setBusy(plan);
    try {
      const r = await api.post<{ url: string }>('/v1/membership/checkout', { plan, lang });
      location.href = r.url;
    } catch (e) {
      setError(e);
      setBusy(null);
    }
  }

  return (
    <>
      {error ? <ErrorBox error={error} /> : null}
      <div className={`plans ${compact ? 'compact' : ''}`}>
        {PLANS.map((p) => (
          <article key={p} className={`plan-card ${p} ${p === 'standard' ? 'featured' : ''}`}>
            {p === 'standard' ? <div className="plan-flag">{t('plansPopular')}</div> : null}
            <h3>{t(PLAN_KEY[p])}</h3>
            <div className="plan-price"><span className="amount">{dollars(site.prices[p], lang)}</span><span className="per">{t('perMonth')}</span></div>
            <div className="plan-discount">{t('plansDiscounts', { range: site.discountRange[p] })}</div>
            {!compact ? (
              <ul className="perks">
                {list(PERKS[p]).map((x) => <li key={x}>{x}</li>)}
              </ul>
            ) : null}
            {current === p ? (
              <span className="btn ghost block" aria-disabled="true">{t('plansCurrent')}</span>
            ) : (
              <button className={`btn block ${p === 'standard' ? 'primary' : ''}`} onClick={() => choose(p)} disabled={busy !== null} aria-busy={busy === p || undefined}>
                {busy === p ? <span className="spin" aria-hidden="true" /> : null}
                {t(current ? 'plansSwitch' : 'plansChoose', { plan: t(PLAN_KEY[p] as Key) })}
              </button>
            )}
          </article>
        ))}
      </div>
    </>
  );
}

export function Plans() {
  const { t } = useApp();
  const { query } = useLocation();
  return (
    <div className="page">
      <PageHead title={t('plansTitle')} lead={t('plansLead')} />
      {query.get('cancelled') ? <Notice tone="warn">{t('plansCancelled')}</Notice> : null}
      <PlanCards />
      <p className="muted small">{t('plansTax')} {t('plansNote')}</p>
      <section className="band soft">
        <h2>{t('plansNotTitle')}</h2>
        <p>{t('plansNotText')}</p>
      </section>
      <SavingsCalc />
      <p><Link to="/faq">{t('navFaq')} →</Link></p>
    </div>
  );
}

/** Mid-point of a "10–15" range, as a fraction. */
const mid = (range: string) => {
  const [a, b] = range.split(/[–-]/).map(Number);
  return ((a ?? 0) + (b ?? a ?? 0)) / 200;
};

export function SavingsCalc() {
  const { t, site, lang } = useApp();
  const [spend, setSpend] = useState(2000);
  const rows = PLANS.map((p) => {
    const saves = Math.round(spend * mid(site.discountRange[p]) * 100);
    const costs = site.prices[p] * 12;
    return { p, saves, costs, net: saves - costs };
  });
  const best = rows.filter((r) => r.net > 0).sort((a, b) => b.net - a.net)[0];
  const breakEven = Math.ceil((site.prices.basic * 12) / mid(site.discountRange.basic) / 10000) * 100;
  return (
    <section className="calc" aria-labelledby="calc-title">
      <h2 id="calc-title">{t('calcTitle')}</h2>
      <p className="muted">{t('calcLead')}</p>
      <label htmlFor="calc-spend" className="calc-label">{t('calcSpend')}: <strong>{dollars(spend * 100, lang)}</strong></label>
      <input id="calc-spend" type="range" min={0} max={6000} step={100} value={spend} onChange={(e) => setSpend(Number(e.target.value))} />
      <div className="calc-rows">
        {rows.map((r) => (
          <div key={r.p} className={`calc-row ${best?.p === r.p ? 'best' : ''}`}>
            <strong>{t(PLAN_KEY[r.p])}</strong>
            <span>{t('calcSaves', { amount: dollars(r.saves, lang) })}</span>
            <span className="muted">{t('calcCosts', { amount: dollars(r.costs, lang) })}</span>
            <span className={r.net >= 0 ? 'pos' : 'neg'}>{t('calcNet', { amount: (r.net >= 0 ? '+' : '−') + dollars(Math.abs(r.net), lang) })}</span>
          </div>
        ))}
      </div>
      <p className="calc-verdict">{best ? t('calcBest', { plan: t(PLAN_KEY[best.p]) }) : t('calcNone', { amount: dollars(breakEven * 100, lang) })}</p>
      <p className="muted small">{t('calcNote')}</p>
    </section>
  );
}
