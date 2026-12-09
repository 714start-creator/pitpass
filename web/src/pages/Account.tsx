import { useEffect, useState, type FormEvent } from 'react';
import { Link, navigate, useApp, useLocation } from '../lib/app';
import { api, fieldErrors } from '../lib/api';
import { errorText } from '../lib/i18n';
import type { Me, Partner, Plan, Term } from '../lib/types';
import type { Key } from '../lib/i18n';
import { directionsUrl } from './Partners';
import { Button, dateText, dollars, ErrorBox, Field, Loading, money, Notice, PageHead, PlanBadge, PLAN_KEY, RequireAuth, useData } from '../lib/ui';

export function Account() {
  return <RequireAuth><AccountInner /></RequireAuth>;
}

function AccountInner() {
  const { t, me, refreshMe, signOut, site } = useApp();
  const { query } = useLocation();
  const wantPlan = query.get('plan') as Plan | null;
  const wantMonths = ([1, 3, 6, 12].includes(Number(query.get('months'))) ? Number(query.get('months')) : 1) as Term;
  const wantRenewMonthly = query.get('renew') === 'monthly';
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
      {m?.active ? (
        <div className="actions account-top">
          <Link to="/help" className="btn help-btn">{t('helpTitle')}</Link>
          <Link to="/card" className="btn">{t('openCard')}</Link>
          <Link to="/partners" className="btn ghost">{t('bookBtn')} →</Link>
        </div>
      ) : null}
      {welcome ? <Notice tone="ok">{waiting ? t('welcome') : t('welcomeActive')}</Notice> : null}
      {portal ? <Notice tone="info">{t('portalTest')}</Notice> : null}
      <div className="split">
        <div className="stack">
          <MembershipBlock />
          {m?.active ? <GuestBlock /> : null}
          {m ? <Bookings /> : null}
          {m ? <Visits /> : null}
        </div>
        <div className="stack">
          <Profile want={!m?.active && wantPlan && site.plans.includes(wantPlan) ? { plan: wantPlan, months: wantMonths, renewMonthly: wantRenewMonthly } : null} />
          <CarForm />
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
    return c && site.plans.includes(c) && m?.active && !m.manual && c !== m.plan ? { kind: 'change', plan: c } : null;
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

  if (m.manual) {
    // set by our team (paid in person, a gift...): no card payments to manage here
    return (
      <section className="card membership">
        <div className="row between">
          <h2 className="h3">{t('membershipTitle')}</h2>
          <PlanBadge plan={m.plan} />
        </div>
        <p className="ok"><strong>{t('statusActive')}</strong></p>
        <p>{t('manualUntil', { date: dateText(m.currentPeriodEnd, lang) })}</p>
        <p className="small muted">{t('manualNote')}</p>
        <p className="small muted">{t('memberNoLabel')}: <span className="mono">{me!.memberNo}</span></p>
        <div className="actions"><Link to="/card" className="btn primary">{t('openCard')}</Link></div>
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
      {m.months > 1 ? <p className="small">{t('termPaid', { months: m.months })}</p> : null}
      <p>{m.cancelAtPeriodEnd ? t('endsOn', { date: dateText(m.currentPeriodEnd, lang) }) : t('renewsOn', { date: dateText(m.currentPeriodEnd, lang) })}</p>
      {m.months > 1 && !m.cancelAtPeriodEnd ? (
        <fieldset className="renew">
          <legend>{t('renewalChange')}</legend>
          <label className="check"><input type="radio" name="acc-renew" checked={!m.renewMonthly} disabled={busy} onChange={() => act('/v1/membership/renewal', { monthly: false })} /> <span>{t('renewSame')}</span></label>
          <label className="check"><input type="radio" name="acc-renew" checked={m.renewMonthly} disabled={busy} onChange={() => act('/v1/membership/renewal', { monthly: true })} /> <span>{t('renewMonthly')}</span></label>
        </fieldset>
      ) : null}
      <p className="small muted">{t('memberNoLabel')}: <span className="mono">{me!.memberNo}</span></p>
      <div className="actions">
        <Link to="/card" className="btn primary">{t('openCard')}</Link>
        <Button onClick={() => act('/v1/membership/portal')} busy={busy && !confirm}>{t('billingPortal')}</Button>
      </div>

      <h3 className="h4">{t('changePlan')}</h3>
      <div className="row gap wrap">
        {site.plans.filter((p) => p !== m.plan).map((p) => (
          <Button key={p} small onClick={() => setConfirm({ kind: 'change', plan: p })}>
            {t(PLAN_KEY[p])} · {m.months === 1 ? `${dollars(site.prices[p], lang)}${t('perMonth')}` : `${dollars(site.termPrices[p]?.[m.months] ?? 0, lang)} / ${t(`term_${m.months}` as Key)}`}
          </Button>
        ))}
      </div>

      {confirm?.kind === 'change' ? (
        <div className="confirm" role="dialog" aria-label={t('changePlan')}>
          <p>
            {m.months === 1
              ? t('changeConfirm', { plan: t(PLAN_KEY[confirm.plan]), price: site.prices[confirm.plan] / 100 })
              : t('changeConfirmTerm', { plan: t(PLAN_KEY[confirm.plan]), price: dollars(site.termPrices[confirm.plan]?.[m.months] ?? 0, lang), term: t(`term_${m.months}` as Key) })}
          </p>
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

function Bookings() {
  const { t, lang } = useApp();
  const { data, error, reload } = useData(() => api.get<any[]>('/v1/bookings'), []);
  const [busy, setBusy] = useState<string | null>(null);
  const loc = lang === 'en' ? 'en-CA' : lang === 'fr' ? 'fr-CA' : lang;
  const slotText = (s: { date: string; part: 'am' | 'pm' }) =>
    `${new Date(`${s.date}T12:00:00Z`).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${t(s.part === 'am' ? 'bookAmShort' : 'bookPmShort')}`;
  const cancel = async (id: string) => {
    setBusy(id);
    try {
      await api.post(`/v1/bookings/${id}/cancel`);
      reload();
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="card" id="bookings">
      <h2 className="h3">{t('bookMine')}</h2>
      {error ? <ErrorBox error={error} /> : !data ? <Loading /> : !data.length ? (
        <p className="muted">{t('bookNone')} <Link to="/partners">{t('bookBtn')} →</Link></p>
      ) : (
        <div className="stack">
          {data.map((b) => (
            <div key={b.id} className="booking">
              <div className="row between wrap">
                <Link to={`/partners/${b.partner.slug}`}><strong>{b.partner.name}</strong></Link>
                <span className={`tag st-${b.status}`}>{t(`bk_${b.status}` as Key)}</span>
              </div>
              {b.status === 'confirmed' && b.chosen !== null ? (
                <p className="ok"><strong>{t('bookAgreed', { slot: slotText(b.slots[b.chosen]) })}</strong></p>
              ) : (
                <p className="small">{b.slots.map(slotText).join(' · ')}</p>
              )}
              {b.partnerNote ? <p className="small">{b.partnerNote}</p> : null}
              {b.status === 'confirmed' && b.partner.address ? (
                <p className="small">
                  <a href={directionsUrl(b.partner.name, b.partner.address)} target="_blank" rel="noopener noreferrer">📍 {b.partner.address} ↗</a>
                  {b.partner.phone ? ` · ${b.partner.phone}` : ''}
                </p>
              ) : null}
              {b.status === 'new' || b.status === 'confirmed' ? (
                <div><Button small kind="ghost" busy={busy === b.id} onClick={() => cancel(b.id)}>{t('bookCancel')}</Button></div>
              ) : null}
            </div>
          ))}
        </div>
      )}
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

function Missing() {
  const { t, me } = useApp();
  if (!me!.missing.length) return null;
  return <Notice tone="warn">{t('profileMissing', { list: me!.missing.map((k) => t(`missing_${k}` as Key)).join(', ') })}</Notice>;
}

function Profile({ want }: { want: { plan: Plan; months: Term; renewMonthly: boolean } | null }) {
  const { t, me, lang, site, refreshMe, toast } = useApp();
  const [f, setF] = useState({ name: me!.name ?? '', email: me!.email ?? '', city: me!.city ?? '' });
  const [terms, setTerms] = useState(me!.termsAccepted);
  const [offers, setOffers] = useState(me!.offers);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const complete = Boolean(f.name.trim() && f.email.trim() && f.city && terms);
  // the car is saved in its own form; checkout starts from here once both are done
  const carMissing = me!.missing.includes('car');

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrs({});
    try {
      await api.patch<Me>('/v1/me', { name: f.name, email: f.email, ...(f.city ? { city: f.city } : {}), ...(terms && !me!.termsAccepted ? { acceptTerms: true } : {}), ...(offers !== me!.offers ? { offers } : {}) });
      const fresh = await refreshMe();
      if (want && fresh && !fresh.missing.length) {
        const r = await api.post<{ url: string }>('/v1/membership/checkout', { plan: want.plan, months: want.months, renewMonthly: want.renewMonthly, lang });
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

  const total = want ? site.termPrices[want.plan]?.[want.months] ?? site.prices[want.plan] : 0;
  return (
    <form className="card form" onSubmit={save} noValidate id="profile">
      <h2 className="h3">{t('profileTitle')}</h2>
      {want ? (
        <Notice tone="info">
          <PlanBadge plan={want.plan} /> {dollars(total, lang)}{want.months === 1 ? t('perMonth') : ` / ${t(`term_${want.months}` as Key)}`}
        </Notice>
      ) : null}
      <Missing />
      <Field label={`${t('nameLabel')} *`} hint={t('nameHint')} htmlFor="p-name" error={errs.name}><input id="p-name" value={f.name} onChange={set('name')} required autoComplete="name" /></Field>
      <Field label={`${t('emailLabel')} *`} hint={t('emailHint')} htmlFor="p-email" error={errs.email}><input id="p-email" type="email" value={f.email} onChange={set('email')} required autoComplete="email" /></Field>
      <Field label={`${t('cityLabel')} *`} htmlFor="p-city" error={errs.city}>
        <select id="p-city" value={f.city} onChange={set('city')} required>
          <option value="" disabled>{t('cityChoose')}</option>
          {site.cities.map((c) => <option key={c.slug} value={c.name}>{c.name}</option>)}
        </select>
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
      {me!.membership?.active && me!.membership.plan === 'basic' ? (
        <label className="check">
          <input type="checkbox" checked={offers} onChange={(e) => setOffers(e.target.checked)} />
          <span>{t('offersLabel')}</span>
        </label>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button type="submit" kind="primary" busy={busy} disabled={Boolean(want) && !complete}>
        {want && !carMissing ? `${t('plansChoose', { plan: t(PLAN_KEY[want.plan]) })} →` : t('save')}
      </Button>
    </form>
  );
}

const CURRENT_YEAR = new Date().getFullYear();

function CarForm() {
  const { t, me, lang, refreshMe, toast } = useApp();
  const car = me!.car;
  const [f, setF] = useState({ make: car?.make ?? '', model: car?.model ?? '', year: car ? String(car.year) : '', engine: car?.engine ?? '', plate: car?.plate ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: k === 'plate' ? e.target.value.toUpperCase() : e.target.value });
  const locked = Boolean(car?.changeableFrom);
  const ready = Boolean(f.make.trim() && f.model.trim() && f.year && f.engine.trim() && f.plate.trim());

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrs({});
    try {
      await api.patch('/v1/me/car', { ...f, year: Number(f.year) });
      await refreshMe();
      toast(t('saved'));
    } catch (err) {
      setErrs(fieldErrors(err));
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card form" onSubmit={save} noValidate id="car">
      <h2 className="h3">{t('carTitle')}</h2>
      <p className="small muted">{t('carHint')}</p>
      {locked ? <Notice tone="info">{t('carLocked', { date: dateText(car!.changeableFrom, lang) })}</Notice> : null}
      <fieldset disabled={locked} className="plain">
        <div className="grid2">
          <Field label={`${t('carMake')} *`} htmlFor="car-make" error={errs.make}><input id="car-make" value={f.make} onChange={set('make')} placeholder="Toyota" /></Field>
          <Field label={`${t('carModel')} *`} htmlFor="car-model" error={errs.model}><input id="car-model" value={f.model} onChange={set('model')} placeholder="RAV4" /></Field>
          <Field label={`${t('carYear')} *`} htmlFor="car-year" error={errs.year}>
            <select id="car-year" value={f.year} onChange={set('year')}>
              <option value="" disabled>—</option>
              {Array.from({ length: CURRENT_YEAR + 2 - 1980 }, (_, i) => CURRENT_YEAR + 1 - i).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
          <Field label={`${t('carEngine')} *`} htmlFor="car-engine" error={errs.engine}><input id="car-engine" value={f.engine} onChange={set('engine')} placeholder={t('carEnginePh')} /></Field>
        </div>
        <Field label={`${t('carPlate')} *`} htmlFor="car-plate" error={errs.plate}><input id="car-plate" value={f.plate} onChange={set('plate')} className="mono" placeholder="ABC-1234" autoCapitalize="characters" /></Field>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        {!locked ? <Button type="submit" kind={car ? 'secondary' : 'primary'} busy={busy} disabled={!ready}>{t('carSave')}</Button> : null}
      </fieldset>
    </form>
  );
}

function GuestBlock() {
  const { t, me, lang, site, refreshMe } = useApp();
  const g = me!.guest;
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ partnerId: '', guestName: '', guestPhone: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const partners = useData(() => (open ? api.get<Partner[]>('/v1/partners') : Promise.resolve([] as Partner[])), [open]);
  if (!g) return null;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ code: string; expiresAt: string }>('/v1/membership/guest', f);
      setSent(t('guestSent', { code: r.code, phone: f.guestPhone, date: dateText(r.expiresAt, lang) }));
      setOpen(false);
      await refreshMe();
    } catch (err) {
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  const last = g.last;
  const status = last ? (last.usedAt ? t('guestUsed') : new Date(last.expiresAt) < new Date() ? t('guestExpired') : t('guestWaiting')) : '';
  return (
    <section className="card" id="guest">
      <h2 className="h3">{t('guestTitle')}</h2>
      {!g.allowedPlan ? (
        <>
          <p className="muted">{t('guestBasic')}</p>
          {site.plans.includes('standard') ? <Link to="/account?change=standard" className="btn small">{t('plansSwitch', { plan: t(PLAN_KEY.standard) })}</Link> : null}
        </>
      ) : (
        <>
          <p className="muted small">{t('guestLead')}</p>
          {sent ? <Notice tone="ok">{sent}</Notice> : null}
          {last ? <p className="small">{t('guestLast', { name: last.guestName, partner: last.partner, status })} · <span className="mono">{last.code}</span></p> : null}
          {!g.available && g.nextAvailableAt ? <p className="small muted">{t('guestNext', { date: dateText(g.nextAvailableAt, lang) })}</p> : null}
          {g.available && !open ? <Button kind="primary" onClick={() => setOpen(true)}>{t('guestTitle')} →</Button> : null}
          {open ? (
            <form className="form" onSubmit={send}>
              <Field label={t('guestPartner')} htmlFor="g-partner">
                <select id="g-partner" value={f.partnerId} onChange={set('partnerId')} required>
                  <option value="" disabled>—</option>
                  {(partners.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.city}</option>)}
                </select>
              </Field>
              <div className="grid2">
                <Field label={t('guestName')} htmlFor="g-name"><input id="g-name" value={f.guestName} onChange={set('guestName')} required /></Field>
                <Field label={t('guestPhone')} htmlFor="g-phone"><input id="g-phone" type="tel" value={f.guestPhone} onChange={set('guestPhone')} required /></Field>
              </div>
              {error ? <Notice tone="bad">{error}</Notice> : null}
              <div className="row gap">
                <Button type="submit" kind="primary" busy={busy} disabled={!f.partnerId || f.guestName.trim().length < 2 || f.guestPhone.replace(/\D/g, '').length < 10}>{t('guestSend')}</Button>
                <Button kind="ghost" onClick={() => setOpen(false)}>{t('cancel')}</Button>
              </div>
            </form>
          ) : null}
        </>
      )}
    </section>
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
  const { data, error } = useData(() => api.get<{ plan: Plan; months: Term; amountCents: number }>(`/v1/membership/test-checkout/${encodeURIComponent(id)}`), [id]);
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
        <p><PlanBadge plan={data.plan} /> <strong>{money(data.amountCents, lang)}</strong>{data.months === 1 ? t('perMonth') : ` / ${t(`term_${data.months}` as Key)}`}</p>
        <Button kind="primary" busy={busy} onClick={pay}>{t('checkoutPay', { amount: money(data.amountCents, lang) })}</Button>
      </section>
    </div>
  );
}
