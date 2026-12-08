// The partner's own page: check a member card (QR via the phone camera, or the member number), record the visit, see visits.
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useApp } from '../lib/app';
import { api } from '../lib/api';
import { errorText, type Key } from '../lib/i18n';
import { PLANS, type Partner, type VerifyResult } from '../lib/types';
import { Button, dateText, dateTimeText, ErrorBox, Field, Loading, money, Notice, PageHead, PlanBadge, PLAN_KEY, RequireAuth, useData } from '../lib/ui';

interface Overview {
  partner: Partner & { status: string };
  stats: { month: number; total: number; members: number };
  visits: { id: string; at: string; plan: string; discount: number; amountCents: number | null; savedCents: number | null; paidCents: number | null; note: string | null; memberNo: string; name: string }[];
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
  const { t } = useApp();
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
                {PLANS.map((pl) => <div key={pl} className={`pcd ${pl}`}><span>{t(PLAN_KEY[pl])}</span><strong>−{p.discounts[pl]}%</strong></div>)}
              </div>
              {p.terms ? <p className="small">{p.terms}</p> : null}
              <p className="small muted">{t('ppChangeDiscounts')} <Link to="/contact">{t('navContact')}</Link></p>
            </section>
          </div>
        </div>
      )}
      <VisitList visits={data.visits} />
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
                  <td><span className="mono">{v.memberNo}</span> {v.name}<div className="small muted">{t(PLAN_KEY[v.plan as 'basic'])}</div></td>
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
          <input id="pp-no" value={no} onChange={(e) => setNo(e.target.value.toUpperCase())} placeholder="PP-123456" autoComplete="off" className="mono" />
        </Field>
        <Button type="submit" busy={busy && !code} disabled={no.replace(/\D/g, '').length < 6}>{t('ppCheck')}</Button>
      </form>
      {busy && code ? <Loading /> : null}
      {error ? <ErrorBox error={error} /> : null}
      {result ? <Result r={result} partnerId={partnerId} input={result.valid && result.via === 'qr' && code ? { code } : { memberNo: result.memberNo ?? no }} onRecorded={onRecorded} key={JSON.stringify(result)} /> : null}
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
        <dt>{t('ppMember')}</dt><dd>{r.name} · <span className="mono">{r.memberNo}</span></dd>
        <dt>{t('ppPlan')}</dt><dd><PlanBadge plan={r.plan} /></dd>
      </dl>
      <p className="small">{t('cardPaidUntil', { date: dateText(r.paidUntil, lang) })}</p>
      <p className="small muted">{t('ppCompareId')}</p>
      {done ? <Notice tone="ok">{done}</Notice> : (
        <form className="form" onSubmit={record}>
          <div className="grid2">
            <Field label={`${t('ppAmount')} *`} htmlFor="pp-amount"><input id="pp-amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="400" /></Field>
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
