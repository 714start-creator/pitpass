import { useState } from 'react';
import { Link, navigate, useApp, useLocation } from '../lib/app';
import { api } from '../lib/api';
import { dollars, ErrorBox, Notice, PageHead, PLAN_KEY } from '../lib/ui';
import type { Plan, Term } from '../lib/types';
import type { Key } from '../lib/i18n';

const PERKS: Record<Plan, 'perksBasic' | 'perksStandard' | 'perksPremium'> = { basic: 'perksBasic', standard: 'perksStandard', premium: 'perksPremium' };
const TERM_KEY = (t: Term) => `term_${t}` as Key;

/** Highest "up to" partner discount among the plans on offer. */
export function useMaxDiscount() {
  const { site } = useApp();
  return Math.max(...site.plans.map((p) => site.discountMax[p]));
}

/** Monthly / 3 / 6 / 12 months switch, with the saving shown on each. */
export function TermPicker({ value, onChange }: { value: Term; onChange: (t: Term) => void }) {
  const { t, site } = useApp();
  return (
    <div className="terms" role="radiogroup" aria-label={t('term_1')}>
      {site.terms.map((m) => (
        <label key={m} className={`term ${value === m ? 'on' : ''}`}>
          <input type="radio" name="term" checked={value === m} onChange={() => onChange(m)} />
          <span>{t(TERM_KEY(m))}</span>
          {site.termDiscounts[m] ? <small>{t('termSave', { pct: site.termDiscounts[m] })}</small> : null}
        </label>
      ))}
    </div>
  );
}

/** Where to send someone who picked a plan: sign in, fill in the account, or straight to checkout. */
export function planLink(plan: Plan, months: Term, renewMonthly: boolean) {
  return `/account?plan=${plan}&months=${months}${renewMonthly ? '&renew=monthly' : ''}`;
}

/** The plan cards; the button signs in, starts checkout or switches plan. */
export function PlanCards({ compact }: { compact?: boolean }) {
  const { t, list, site, me, lang } = useApp();
  const [months, setMonths] = useState<Term>(1);
  const [renewMonthly, setRenewMonthly] = useState(false);
  const [busy, setBusy] = useState<Plan | null>(null);
  const [error, setError] = useState<unknown>(null);
  const current = me?.membership?.active ? me.membership.plan : null;

  async function choose(plan: Plan) {
    setError(null);
    const next = planLink(plan, months, renewMonthly);
    if (!me) return navigate(`/sign-in?next=${encodeURIComponent(next)}`);
    if (current) return navigate(`/account?change=${plan}`);
    if (me.missing.length) return navigate(next);
    setBusy(plan);
    try {
      const r = await api.post<{ url: string }>('/v1/membership/checkout', { plan, months, renewMonthly: months > 1 && renewMonthly, lang });
      location.href = r.url;
    } catch (e) {
      setError(e);
      setBusy(null);
    }
  }

  return (
    <>
      {!current ? <TermPicker value={months} onChange={setMonths} /> : null}
      {error ? <ErrorBox error={error} /> : null}
      <div className={`plans n${site.plans.length} ${compact ? 'compact' : ''}`}>
        {site.plans.map((p) => {
          const total = site.termPrices[p]?.[months] ?? site.prices[p] * months;
          return (
            <article key={p} className={`plan-card ${p} ${p === 'standard' ? 'featured' : ''}`}>
              {p === 'standard' ? <div className="plan-flag">{t('plansPopular')}</div> : null}
              <h3>{t(PLAN_KEY[p])}</h3>
              {months === 1 ? (
                <div className="plan-price"><span className="amount">{dollars(site.prices[p], lang)}</span><span className="per">{t('perMonth')}</span></div>
              ) : (
                <>
                  <div className="plan-price"><span className="amount">{dollars(total, lang)}</span><span className="per">/ {t(TERM_KEY(months))}</span></div>
                  <div className="small muted">
                    {t('termEquiv', { per: dollars(Math.round(total / months), lang) })} · <s>{dollars(site.prices[p] * months, lang)}</s>
                  </div>
                </>
              )}
              <div className="plan-discount">{t('plansDiscounts', { max: site.discountMax[p] })}</div>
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
                  {t(current ? 'plansSwitch' : 'plansChoose', { plan: t(PLAN_KEY[p]) })}
                </button>
              )}
            </article>
          );
        })}
      </div>
      {!current && months > 1 ? (
        <fieldset className="renew">
          <legend>{t('renewTitle')}</legend>
          <label className="check"><input type="radio" name="renew" checked={!renewMonthly} onChange={() => setRenewMonthly(false)} /> <span>{t('renewSame')}</span></label>
          <label className="check"><input type="radio" name="renew" checked={renewMonthly} onChange={() => setRenewMonthly(true)} /> <span>{t('renewMonthly')}</span></label>
          <p className="small muted">{t('termNoRefund')}</p>
        </fieldset>
      ) : null}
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
      <p><Link to="/faq">{t('navFaq')} →</Link></p>
    </div>
  );
}
