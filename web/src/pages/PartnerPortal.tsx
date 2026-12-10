// The partner's own page: check a member card (QR via the phone camera, or the member number), record the visit, see visits.
import { fromDrafts, locationLine, LocationsEditor, LogoField, toDrafts, type LocDraft } from '../lib/partner-media';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useApp } from '../lib/app';
import { api, fieldErrors } from '../lib/api';
import { errorText, type Key, type Lang } from '../lib/i18n';
import { type Partner, type VerifyResult } from '../lib/types';
import { Button, catKey, langKey, dateText, dateTimeText, ErrorBox, Field, Loading, money, Notice, PageHead, PlanBadge, PLAN_KEY, RequireAuth, useData } from '../lib/ui';

interface Overview {
  partner: Partner & { status: string; email: string | null; pendingDiscounts: Partial<Record<'basic' | 'standard' | 'premium', number>> | null };
  stats: { month: number; total: number; members: number };
  visits: { id: string; at: string; plan: string; discount: number; amountCents: number | null; savedCents: number | null; paidCents: number | null; note: string | null; memberNo: string; name: string; guest: string | null }[];
}

const PICK_KEY = 'pp.partner';
function usePartnerPick() {
  const { me } = useApp();
  const list = me?.partners ?? [];
  const [pick, setPick] = useState<string | null>(() => {
    try {
      return localStorage.getItem(PICK_KEY);
    } catch {
      return null;
    }
  });
  const id = list.find((p) => p.id === pick)?.id ?? list[0]?.id ?? null;
  const choose = (x: string) => {
    setPick(x);
    try {
      localStorage.setItem(PICK_KEY, x);
    } catch {
      /* ignore */
    }
  };
  return { id, list, choose };
}

function PartnerPicker({ id, list, choose }: ReturnType<typeof usePartnerPick>) {
  const { t } = useApp();
  if (list.length < 2) return null;
  return (
    <Field label={t('ppWhich')} htmlFor="pp-which">
      <select id="pp-which" value={id ?? ''} onChange={(e) => choose(e.target.value)}>
        {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </Field>
  );
}

export function PartnerPortal() {
  return <RequireAuth><PortalInner /></RequireAuth>;
}

function PortalInner() {
  const { t, site } = useApp();
  const pick = usePartnerPick();
  const [n, setN] = useState(0);
  const { data, error, reload } = useData(() => (pick.id ? api.get<Overview>(`/v1/partner/${pick.id}`) : Promise.resolve(null)), [pick.id, n]);
  if (!pick.id) return <div className="narrow"><PageHead title={t('ppTitle')} /><Notice tone="info">{t('ppNone')}</Notice></div>;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const p = data.partner;
  return (
    <div className="page">
      <PageHead title={p.name} kicker={t('ppTitle')} />
      <PartnerPicker {...pick} />
      {p.status !== 'active' ? <Notice tone="warn">{t('ppPending')}</Notice> : (
        <div className="split">
          <div className="stack">
            <CheckCard partnerId={pick.id} onRecorded={() => setN((x) => x + 1)} />
          </div>
          <div className="stack">
            <section className="card">
              <div className="stat-row">
                <div><strong>{data.stats.month}</strong><span>{t('ppStatsMonth')}</span></div>
                <div><strong>{data.stats.total}</strong><span>{t('ppStatsTotal')}</span></div>
                <div><strong>{data.stats.members}</strong><span>{t('ppStatsMembers')}</span></div>
              </div>
            </section>
            <section className="card">
              <h2 className="h3">{t('ppYourDiscounts')}</h2>
              <div className="pc-discounts">
                {site.plans.map((pl) => <div key={pl} className={`pcd ${pl}`}><span>{t(PLAN_KEY[pl])}</span><strong>−{p.discounts[pl]}%</strong></div>)}
              </div>
              {p.terms ? <p className="small">{p.terms}</p> : null}
              {p.pendingDiscounts ? (
                <Notice tone="warn">
                  {t('ppPendingCut', { list: site.plans.filter((pl) => p.pendingDiscounts![pl] !== undefined).map((pl) => `${t(PLAN_KEY[pl])} ${p.discounts[pl]}% → ${p.pendingDiscounts![pl]}%`).join(', ') })}
                </Notice>
              ) : null}
            </section>
            <EditDetails partnerId={pick.id} p={p} onSaved={() => setN((x) => x + 1)} />
          </div>
        </div>
      )}
      {p.status === 'active' ? <PartnerBookings partnerId={pick.id} /> : null}
      <VisitList visits={data.visits} />
    </div>
  );
}

function PartnerBookings({ partnerId }: { partnerId: string }) {
  const { t, lang } = useApp();
  const { data, error, reload } = useData(() => api.get<any[]>(`/v1/partner/${partnerId}/bookings`), [partnerId]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  return (
    <section className="card" id="bookings">
      <h2 className="h3">{t('ppBookings')}{data.filter((b) => b.status === 'new').length ? ` (${data.filter((b) => b.status === 'new').length})` : ''}</h2>
      {!data.length ? <p className="muted">{t('ppBookNone')}</p> : (
        <div className="stack">{data.map((b) => <BookingItem key={b.id} b={b} partnerId={partnerId} lang={lang} onDone={reload} />)}</div>
      )}
    </section>
  );
}

function BookingItem({ b, partnerId, lang, onDone }: { b: any; partnerId: string; lang: string; onDone: () => void }) {
  const { t, toast } = useApp();
  const [chosen, setChosen] = useState<number | null>(b.chosen);
  const [note, setNote] = useState(b.partnerNote ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loc = lang === 'en' ? 'en-CA' : lang === 'fr' ? 'fr-CA' : lang;
  const slotText = (s: { date: string; part: 'am' | 'pm' }) =>
    `${new Date(`${s.date}T12:00:00Z`).toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}, ${t(s.part === 'am' ? 'bookAmShort' : 'bookPmShort')}`;
  const phone = String(b.member.phone).replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
  async function decide(status: 'confirmed' | 'declined') {
    setBusy(status);
    setError(null);
    try {
      await api.post(`/v1/partner/${partnerId}/bookings/${b.id}`, { status, chosen: status === 'confirmed' ? chosen ?? undefined : undefined, note: note.trim() || undefined });
      toast(t('saved'));
      onDone();
    } catch (err) {
      setError(errorText(lang as Lang, err));
    } finally {
      setBusy(null);
    }
  }
  const open = b.status === 'new' || b.status === 'confirmed';
  return (
    <div className="booking">
      <div className="row between wrap">
        <strong>{b.member.name ?? b.member.memberNo}</strong>
        <span className={`tag st-${b.status}`}>{b.status === 'new' ? t('ppBookNew') : t(`bk_${b.status}` as Key)}</span>
      </div>
      <p className="small">
        <a href={`tel:${b.member.phone}`}>{phone}</a>{b.member.email ? <> · <a href={`mailto:${b.member.email}`}>{b.member.email}</a></> : null} · <span className="mono">{b.member.memberNo}</span>
        {' · '}{t('ppBookLang')}: <strong>{t(langKey(b.lang))}</strong>
      </p>
      {b.location ? <p className="small">📍 <strong>{b.location}</strong></p> : null}
      {b.car ? <p className="small">{b.car}</p> : null}
      {b.note ? <p className="small">“{b.note}”</p> : null}
      {open ? <p className="small muted">{t('ppBookCall')}</p> : null}
      <div className="seg" role="radiogroup" aria-label={t('ppBookCall')}>
        {b.slots.map((s: any, i: number) => (
          <label key={i} className={`chip ${chosen === i ? 'on' : ''}`}>
            <input type="radio" name={`bk-${b.id}`} disabled={!open} checked={chosen === i} onChange={() => setChosen(i)} />
            {slotText(s)}
          </label>
        ))}
      </div>
      {open ? (
        <>
          <input aria-label={t('ppBookNote')} placeholder={t('ppBookNote')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          <div className="row gap wrap">
            <Button small kind="primary" disabled={chosen === null} busy={busy === 'confirmed'} onClick={() => decide('confirmed')}>{t('ppBookConfirm')}</Button>
            <Button small kind="ghost" busy={busy === 'declined'} onClick={() => decide('declined')}>{t('ppBookDecline')}</Button>
          </div>
        </>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </div>
  );
}

function VisitList({ visits }: { visits: Overview['visits'] }) {
  const { t, lang } = useApp();
  return (
    <section className="card">
      <h2 className="h3">{t('ppVisits')}</h2>
      {!visits.length ? <p className="muted">{t('ppNoVisits')}</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>{t('colDate')}</th><th>{t('colMember')}</th><th>{t('colWork')}</th><th className="num">{t('colBefore')}</th><th className="num">{t('colDiscount')}</th><th className="num">{t('colToPay')}</th></tr>
            </thead>
            <tbody>
              {visits.map((v) => (
                <tr key={v.id}>
                  <td>{dateTimeText(v.at, lang)}</td>
                  <td>
                    {v.guest ? <><strong>{v.guest}</strong> <span className="tag">{t('ppGuestName')}</span><div className="small muted">{t('ppGuestFrom', { member: `${v.name} ${v.memberNo}` })}</div></>
                      : <><span className="mono">{v.memberNo}</span> {v.name}</>}
                    <div className="small muted">{t(PLAN_KEY[v.plan as 'basic'])}</div>
                  </td>
                  <td>{v.note ?? '—'}</td>
                  <td className="num">{money(v.amountCents, lang)}</td>
                  <td className="num">−{v.discount}%{v.savedCents ? <div className="small muted">−{money(v.savedCents, lang)}</div> : null}</td>
                  <td className="num"><strong>{money(v.paidCents, lang)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function CheckCard({ partnerId, onRecorded, code }: { partnerId: string; onRecorded?: () => void; code?: string }) {
  const { t } = useApp();
  const [no, setNo] = useState('');
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function check(input: { code?: string; memberNo?: string }) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api.post<VerifyResult>(`/v1/partner/${partnerId}/verify`, input));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  // opened from the QR: check right away
  useEffect(() => {
    if (code) void check({ code });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, partnerId]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void check({ memberNo: no });
  };

  return (
    <section className="card">
      <h2 className="h3">{t('ppCheckTitle')}</h2>
      {!code ? <p className="small muted">{t('ppScanHint')}</p> : null}
      <form className="row gap end" onSubmit={submit}>
        <Field label={t('ppNumber')} htmlFor="pp-no">
          <input id="pp-no" value={no} onChange={(e) => setNo(e.target.value.toUpperCase())} placeholder="PP-123456 / G-123456" autoComplete="off" className="mono" />
        </Field>
        <Button type="submit" busy={busy && !code} disabled={no.replace(/\D/g, '').length < 6}>{t('ppCheck')}</Button>
      </form>
      {busy && code ? <Loading /> : null}
      {error ? <ErrorBox error={error} /> : null}
      {result ? <Result r={result} partnerId={partnerId} input={result.valid && result.via === 'guest' && result.guest ? { memberNo: result.guest.code } : result.valid && result.via === 'qr' && code ? { code } : { memberNo: result.memberNo ?? no }} onRecorded={onRecorded} key={JSON.stringify(result)} /> : null}
    </section>
  );
}

function Result({ r, partnerId, input, onRecorded }: { r: VerifyResult; partnerId: string; input: { code?: string; memberNo?: string }; onRecorded?: () => void }) {
  const { t, lang } = useApp();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!r.valid)
    return (
      <div className="verdict bad" role="status">
        <strong>✕ {t('ppInvalid')}</strong>
        <p>{t(`ppReason_${r.reason}` as Key)}</p>
        {r.memberNo ? <p className="small"><span className="mono">{r.memberNo}</span> {r.name}</p> : null}
      </div>
    );

  const cents = Math.round(Number(amount.replace(',', '.')) * 100);
  const amountOk = Number.isFinite(cents) && cents > 0;
  const savedCents = amountOk ? Math.round((cents * r.discount) / 100) : 0;
  const ready = amountOk && note.trim().length >= 2;

  async function record(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const v = await api.post<{ discount: number; amountCents: number; savedCents: number; paidCents: number }>(`/v1/partner/${partnerId}/visits`, { ...input, amountCents: cents, note: note.trim() });
      setDone(t('ppRecorded', { before: money(v.amountCents, lang), paid: money(v.paidCents, lang), discount: v.discount, saved: money(v.savedCents, lang) }));
      onRecorded?.();
    } catch (err) {
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="verdict ok" role="status">
      <strong className="verdict-big">✓ {t('ppValid', { discount: r.discount })}</strong>
      <dl className="kv">
        {r.guest ? (
          <>
            <dt>{t('ppGuestName')}</dt><dd>{r.guest.name} · <span className="mono">{r.guest.code}</span></dd>
            <dt>{t('ppMember')}</dt><dd className="small">{t('ppGuestFrom', { member: `${r.name} ${r.memberNo}` })}</dd>
          </>
        ) : (
          <><dt>{t('ppMember')}</dt><dd>{r.name} · <span className="mono">{r.memberNo}</span></dd></>
        )}
        <dt>{t('ppPlan')}</dt><dd><PlanBadge plan={r.plan} /></dd>
        {r.car ? <><dt>{t('ppCar')}</dt><dd className="car-line">{r.car}</dd></> : null}
      </dl>
      {r.car ? <p className="small"><strong>{t('ppCarCheck')}</strong></p> : null}
      <p className="small">{t('cardPaidUntil', { date: dateText(r.paidUntil, lang) })}</p>
      <p className="small muted">{t('ppCompareId')}</p>
      {done ? <Notice tone="ok">{done}</Notice> : (
        <form className="form" onSubmit={record}>
          <div className="grid2">
            <Field label={`${t('ppAmount')} *`} htmlFor="pp-amount"><input id="pp-amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="150" /></Field>
            <Field label={`${t('ppNote')} *`} htmlFor="pp-note"><input id="pp-note" required value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={t('ppNotePh')} /></Field>
          </div>
          {amountOk ? (
            <div className="to-pay" aria-live="polite">
              <span>{money(cents, lang)}</span>
              <span className="muted">{t('ppDiscountLine', { discount: r.discount, saved: money(savedCents, lang) })}</span>
              <strong>{t('ppToPay', { paid: money(cents - savedCents, lang) })}</strong>
            </div>
          ) : null}
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Button type="submit" kind="primary" busy={busy} disabled={!ready}>{t('ppRecord')}</Button>
        </form>
      )}
    </div>
  );
}

/** Where the QR on a member card leads: the partner's phone camera opens it. */
export function VerifyLanding({ code }: { code: string }) {
  const { t, me, meLoaded } = useApp();
  const pick = usePartnerPick();
  if (!meLoaded) return <Loading />;
  if (!me)
    return (
      <div className="narrow">
        <PageHead title={t('vTitle')} lead={t('vSignIn')} />
        <Link to={`/sign-in?next=${encodeURIComponent(`/v/${code}`)}`} className="btn primary">{t('signIn')}</Link>
      </div>
    );
  if (!pick.id)
    return (
      <div className="narrow">
        <PageHead title={t('vTitle')} lead={me.membership?.active ? t('vMember') : t('vNotPartner')} />
        <Link to="/card" className="btn primary">{t('openCard')}</Link>
      </div>
    );
  return (
    <div className="narrow wide">
      <PageHead title={t('vTitle')} />
      <PartnerPicker {...pick} />
      <CheckCard partnerId={pick.id} code={code} />
      <Link to="/partner">{t('navPartnerPage')} →</Link>
    </div>
  );
}

/** The partner edits their own card: raising a discount applies at once, lowering it waits for an admin. */
function EditDetails({ partnerId, p, onSaved }: { partnerId: string; p: Overview['partner']; onSaved: () => void }) {
  const { t, lang, site } = useApp();
  const [open, setOpen] = useState(false);
  const init = () => ({
    name: p.name, category: p.category, phone: p.phone ?? '', email: p.email ?? '', website: p.website ?? '',
    description: p.description ?? '', terms: p.terms ?? '', basic: String(p.discounts.basic), standard: String(p.discounts.standard),
  });
  const [f, setF] = useState(init);
  const [langs, setLangs] = useState<string[]>(p.languages);
  const [locs, setLocs] = useState<LocDraft[]>(() => toDrafts(p));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);
  const set = (k: keyof ReturnType<typeof init>) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrs({});
    try {
      const body = {
        name: f.name, category: f.category, locations: fromDrafts(locs), phone: f.phone, email: f.email, website: f.website, description: f.description, terms: f.terms,
        languages: langs, discountBasic: Number(f.basic), discountStandard: Number(f.standard),
      };
      const r = await api.patch<{ changes: { status: string }[] }>(`/v1/partner/${partnerId}`, body);
      setDone(r.changes.some((c) => c.status === 'pending') ? t('ppEditPending') : t('ppEditSaved'));
      setOpen(false);
      onSaved();
    } catch (err) {
      setErrs(fieldErrors(err));
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="row between wrap gap">
        <h2 className="h3">{t('ppEditTitle')}</h2>
        {!open ? <Button small onClick={() => { setF(init()); setLangs(p.languages); setLocs(toDrafts(p)); setDone(null); setOpen(true); }}>{t('ppEdit')}</Button> : null}
      </div>
      {done ? <Notice tone="ok">{done}</Notice> : null}
      <LogoField
        key={p.logo ?? 'none'}
        current={p.logo} name={p.name} category={p.category}
        upload={async (b) => (await api.upload<{ logo: string | null }>(`/v1/partner/${partnerId}/logo`, b)).logo}
        remove={async () => { await api.del(`/v1/partner/${partnerId}/logo`); }}
      />
      {!open ? (
        <div className="small">
          <ul className="loc-list">
            {p.locations.map((l, i) => <li key={i}>📍 {l.label ? <strong>{l.label}: </strong> : null}{locationLine(l) || l.city}</li>)}
          </ul>
          <p>{p.phone ?? '—'}</p>
          {p.description ? <p className="muted">{p.description}</p> : null}
        </div>
      ) : (
        <form className="form" onSubmit={save} noValidate>
          <div className="grid2">
            <Field label={t('fpBusiness')} htmlFor="pe-name" error={errs.name}><input id="pe-name" value={f.name} onChange={set('name')} /></Field>
            <Field label={t('fpCategory')} htmlFor="pe-cat">
              <select id="pe-cat" value={f.category} onChange={set('category')}>{site.categories.map((c) => <option key={c} value={c}>{t(catKey(c))}</option>)}</select>
            </Field>
            <Field label={t('fpPhone')} htmlFor="pe-phone"><input id="pe-phone" type="tel" value={f.phone} onChange={set('phone')} /></Field>
            <Field label={t('ppEmail')} htmlFor="pe-email" error={errs.email}><input id="pe-email" type="email" value={f.email} onChange={set('email')} /></Field>
            <Field label={t('fpWebsite')} htmlFor="pe-web"><input id="pe-web" value={f.website} onChange={set('website')} /></Field>
          </div>
          <LocationsEditor value={locs} onChange={setLocs} idPrefix="pe-loc" />
          {Object.keys(errs).some((k) => k.startsWith('locations')) ? <div className="field-error">{Object.entries(errs).filter(([k]) => k.startsWith('locations')).map(([, v]) => v)[0]}</div> : null}
          <Field label={t('fpDescription')} hint={t('fpDescriptionHint')} htmlFor="pe-desc" error={errs.description}><textarea id="pe-desc" rows={3} value={f.description} onChange={set('description')} /></Field>
          <fieldset className="field">
            <legend>{t('fpLanguages')}</legend>
            <div className="chips">
              {['en', 'uk', 'ru', 'fr'].map((l) => (
                <label key={l} className={`chip ${langs.includes(l) ? 'on' : ''}`}>
                  <input type="checkbox" checked={langs.includes(l)} onChange={(e) => setLangs(e.target.checked ? [...langs, l] : langs.filter((x) => x !== l))} />
                  {t(langKey(l))}
                </label>
              ))}
            </div>
            {errs.languages ? <div className="field-error">{t('fpLangRequired')}</div> : null}
          </fieldset>
          <fieldset className="field">
            <legend>{t('ppYourDiscounts')}</legend>
            <div className="grid2">
              <Field label={`${t('planBasic')}, %`} htmlFor="pe-basic" error={errs.discountBasic}><input id="pe-basic" type="number" min={1} max={100} inputMode="numeric" value={f.basic} onChange={set('basic')} /></Field>
              <Field label={`${t('planStandard')}, %`} htmlFor="pe-std" error={errs.discountStandard}><input id="pe-std" type="number" min={1} max={100} inputMode="numeric" value={f.standard} onChange={set('standard')} /></Field>
            </div>
            <p className="small muted">{t('ppCutNote')}</p>
          </fieldset>
          <Field label={t('conditions')} htmlFor="pe-terms"><input id="pe-terms" value={f.terms} onChange={set('terms')} /></Field>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <div className="row gap">
            <Button type="submit" kind="primary" busy={busy}>{t('ppEditSave')}</Button>
            <Button kind="ghost" onClick={() => setOpen(false)}>{t('cancel')}</Button>
          </div>
        </form>
      )}
    </section>
  );
}
