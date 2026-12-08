import { useEffect, useState, type FormEvent } from 'react';
import { Link, navigate, useApp, useLocation } from '../lib/app';
import { api, fieldErrors } from '../lib/api';
import { errorText } from '../lib/i18n';
import { PLANS, type Me, type Plan } from '../lib/types';
import { Button, dateText, dollars, ErrorBox, Field, Loading, money, Notice, PageHead, PlanBadge, PLAN_KEY, RequireAuth, useData } from '../lib/ui';

export function Account() {
  return <RequireAuth><AccountInner /></RequireAuth>;
}

function AccountInner() {
  const { t, me, refreshMe, signOut } = useApp();
  const { query } = useLocation();
  const wantPlan = query.get('plan') as Plan | null;
  const welcome = query.get('welcome') === '1';
  const portal = query.get('portal') === 'test';
  const m = me!.membership;

  // after checkout the webhook can take a few seconds: ask again until the membership shows up
  const [waiting, setWaiting] = useState(welcome && !m?.active);
  useEffect(() => {
    if (!waiting) return;
    let n = 0;
    const id = setInterval(async () => {
      const fresh = await refreshMe();
      if (fresh?.membership?.active || ++n > 15) {
        setWaiting(false);
        clearInterval(id);
      }
    }, 2000);
    return () => clearInterval(id);
  }, [waiting, refreshMe]);

  return (
    <div className="page account">
      <PageHead title={t('accountTitle')} />
      {welcome ? <Notice tone="ok">{waiting ? t('welcome') : t('welcomeActive')}</Notice> : null}
      {portal ? <Notice tone="info">{t('portalTest')}</Notice> : null}
      <div className="split">
        <div className="stack">
          <MembershipBlock />
          {m ? <Visits /> : null}
        </div>
        <div className="stack">
          <Profile wantPlan={!m?.active && wantPlan && PLANS.includes(wantPlan) ? wantPlan : null} />
          {me!.partners.map((p) => (
            <Notice key={p.id} tone="info">{t('partnerAccess', { name: p.name })} <Link to="/partner">{t('navPartnerPage')} →</Link></Notice>
          ))}
          <button className="linklike" onClick={signOut}>{t('signOut')}</button>
        </div>
      </div>
    </div>
  );
}

function MembershipBlock() {
  const { t, me, lang, site, refreshMe, toast } = useApp();
  const { query } = useLocation();
  const m = me!.membership;
  const [confirm, setConfirm] = useState<null | { kind: 'cancel' } | { kind: 'change'; plan: Plan }>(() => {
    const c = query.get('change') as Plan | null;
    return c && PLANS.includes(c) && m?.active && c !== m.plan ? { kind: 'change', plan: c } : null;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function act(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ url?: string }>(path, body);
      if (r.url) {
        location.href = r.url;
        return;
      }
      await refreshMe();
      setConfirm(null);
      toast(t('saved'));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  if (!m || !m.active) {
    return (
      <section className="card">
        <h2 className="h3">{t('membershipTitle')}</h2>
        {m && !m.active ? <p><PlanBadge plan={m.plan} /> {t('statusEnded')}</p> : <p>{t('noMembership')}</p>}
        <Link to="/plans" className="btn primary">{t('choosePlan')}</Link>
        <p className="small muted">{t('memberNoLabel')}: <span className="mono">{me!.memberNo}</span></p>
      </section>
    );
  }

  return (
    <section className="card membership">
      <div className="row between">
        <h2 className="h3">{t('membershipTitle')}</h2>
        <PlanBadge plan={m.plan} />
      </div>
      <p className={m.status === 'past_due' ? 'err' : 'ok'}><strong>{m.status === 'past_due' ? t('statusPastDue') : t('statusActive')}</strong></p>
      <p>{m.cancelAtPeriodEnd ? t('endsOn', { date: dateText(m.currentPeriodEnd, lang) }) : t('renewsOn', { date: dateText(m.currentPeriodEnd, lang) })}</p>
      <p className="small muted">{t('memberNoLabel')}: <span className="mono">{me!.memberNo}</span></p>
      <div className="actions">
        <Link to="/card" className="btn primary">{t('openCard')}</Link>
        <Button onClick={() => act('/v1/membership/portal')} busy={busy && !confirm}>{t('billingPortal')}</Button>
      </div>

      <h3 className="h4">{t('changePlan')}</h3>
      <div className="row gap wrap">
        {PLANS.filter((p) => p !== m.plan).map((p) => (
          <Button key={p} small onClick={() => setConfirm({ kind: 'change', plan: p })}>{t(PLAN_KEY[p])} · {dollars(site.prices[p], lang)}{t('perMonth')}</Button>
        ))}
      </div>

      {confirm?.kind === 'change' ? (
        <div className="confirm" role="dialog" aria-label={t('changePlan')}>
          <p>{t('changeConfirm', { plan: t(PLAN_KEY[confirm.plan]), price: site.prices[confirm.plan] / 100 })}</p>
          <div className="row gap">
            <Button kind="primary" busy={busy} onClick={() => act('/v1/membership/plan', { plan: confirm.plan })}>{t('changeYes')}</Button>
            <Button kind="ghost" onClick={() => setConfirm(null)}>{t('cancel')}</Button>
          </div>
        </div>
      ) : null}

      <div className="divider" />
      {m.cancelAtPeriodEnd ? (
        <Button kind="primary" busy={busy} onClick={() => act('/v1/membership/resume')}>{t('resumeMembership')}</Button>
      ) : confirm?.kind === 'cancel' ? (
        <div className="confirm" role="dialog" aria-label={t('cancelMembership')}>
          <p>{t('cancelConfirm', { date: dateText(m.currentPeriodEnd, lang) })}</p>
          <div className="row gap">
            <Button kind="danger" busy={busy} onClick={() => act('/v1/membership/cancel')}>{t('cancelYes')}</Button>
            <Button kind="ghost" onClick={() => setConfirm(null)}>{t('resumeMembership')}</Button>
          </div>
        </div>
      ) : (
        <button className="linklike danger" onClick={() => setConfirm({ kind: 'cancel' })}>{t('cancelMembership')}</button>
      )}
      {error ? <ErrorBox error={error} /> : null}
    </section>
  );
}

function Visits() {
  const { t, lang } = useApp();
  const { data, error } = useData(() => api.get<{ id: string; at: string; discount: number; amountCents: number | null; savedCents: number | null; paidCents: number | null; note: string | null; partner: string; slug: string }[]>('/v1/membership/visits'), []);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const total = data.reduce((s, v) => s + (v.savedCents ?? 0), 0);
  return (
    <section className="card">
      <h2 className="h3">{t('visitsTitle')}</h2>
      {!data.length ? <p className="muted">{t('noVisits')}</p> : (
        <>
          {total > 0 ? <p className="ok"><strong>{t('savedTotal', { amount: money(total, lang) })}</strong></p> : null}
          <ul className="visit-list">
            {data.map((v) => (
              <li key={v.id}>
                <div className="row between wrap gap">
                  <Link to={`/partners/${v.slug}`}><strong>{v.partner}</strong></Link>
                  <span className="muted small">{dateText(v.at, lang)}</span>
                </div>
                {v.note ? <div>{v.note}</div> : null}
                {v.amountCents !== null ? (
                  <div className="visit-sum">
                    <s className="muted">{money(v.amountCents, lang)}</s> → <strong>{money(v.paidCents, lang)}</strong>
                    <span className="ok"> (−{v.discount}%, {t('visitSaved', { amount: money(v.savedCents, lang) })})</span>
                  </div>
                ) : <div className="small muted">−{v.discount}%</div>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Profile({ wantPlan }: { wantPlan: Plan | null }) {
  const { t, me, lang, site, refreshMe, toast } = useApp();
  const [f, setF] = useState({ name: me!.name ?? '', email: me!.email ?? '', city: me!.city ?? 'Edmonton' });
  const [terms, setTerms] = useState(me!.termsAccepted);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrs({});
    try {
      await api.patch<Me>('/v1/me', { name: f.name, ...(f.email ? { email: f.email } : {}), city: f.city, ...(terms && !me!.termsAccepted ? { acceptTerms: true } : {}) });
      await refreshMe();
      if (wantPlan && terms) {
        const r = await api.post<{ url: string }>('/v1/membership/checkout', { plan: wantPlan, lang });
        location.href = r.url;
        return;
      }
      toast(t('saved'));
    } catch (err) {
      setErrs(fieldErrors(err));
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card form" onSubmit={save} noValidate id="profile">
      <h2 className="h3">{t('profileTitle')}</h2>
      {wantPlan ? <Notice tone="info"><PlanBadge plan={wantPlan} /> {dollars(site.prices[wantPlan], lang)}{t('perMonth')}</Notice> : null}
      <Field label={t('nameLabel')} hint={t('nameHint')} htmlFor="p-name" error={errs.name}><input id="p-name" value={f.name} onChange={set('name')} required autoComplete="name" /></Field>
      <Field label={t('emailLabel')} hint={t('emailHint')} htmlFor="p-email" error={errs.email}><input id="p-email" type="email" value={f.email} onChange={set('email')} autoComplete="email" /></Field>
      <Field label={t('cityLabel')} htmlFor="p-city">
        <input id="p-city" list="p-cities" value={f.city} onChange={set('city')} />
        <datalist id="p-cities">{site.cities.map((c) => <option key={c.slug} value={c.name} />)}</datalist>
      </Field>
      {!me!.termsAccepted ? (
        <label className="check">
          <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
          <span>
            {t('acceptTerms', { terms: '\u0000', privacy: '\u0001' }).split(/(\u0000|\u0001)/).map((part, i) =>
              part === '\u0000' ? <a key={i} href="/terms" target="_blank" rel="noopener">{t('terms')}</a>
              : part === '\u0001' ? <a key={i} href="/privacy" target="_blank" rel="noopener">{t('privacy')}</a>
              : part)}
          </span>
        </label>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button type="submit" kind="primary" busy={busy} disabled={Boolean(wantPlan) && (!terms || !f.name.trim())}>
        {wantPlan ? `${t('plansChoose', { plan: t(PLAN_KEY[wantPlan]) })} →` : t('save')}
      </Button>
    </form>
  );
}

/** Simulated checkout on the test server (no Stripe keys). */
export function TestCheckout() {
  return <RequireAuth><TestCheckoutInner /></RequireAuth>;
}

function TestCheckoutInner() {
  const { t, lang, refreshMe } = useApp();
  const { query } = useLocation();
  const id = query.get('session') ?? '';
  const { data, error } = useData(() => api.get<{ plan: Plan; amountCents: number }>(`/v1/membership/test-checkout/${encodeURIComponent(id)}`), [id]);
  const [busy, setBusy] = useState(false);
  async function pay() {
    setBusy(true);
    await api.post(`/v1/membership/test-checkout/${encodeURIComponent(id)}`);
    await refreshMe();
    navigate('/account?welcome=1', true);
  }
  if (error) return <div className="narrow"><Notice tone="warn">{t('checkoutExpired')}</Notice><Link to="/plans" className="btn">{t('plansTitle')}</Link></div>;
  if (!data) return <Loading />;
  return (
    <div className="narrow">
      <PageHead title={t('checkoutTitle')} lead={t('checkoutText')} />
      <section className="card">
        <p><PlanBadge plan={data.plan} /> <strong>{money(data.amountCents, lang)}</strong>{t('perMonth')}</p>
        <Button kind="primary" busy={busy} onClick={pay}>{t('checkoutPay', { amount: money(data.amountCents, lang) })}</Button>
      </section>
    </div>
  );
}
