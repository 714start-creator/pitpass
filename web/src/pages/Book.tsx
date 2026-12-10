// Plan a visit at a partner: pick 3 days on a calendar, morning or afternoon for each, and a language.
// The partner gets the request and calls the member back to agree on one of the days.
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useApp } from '../lib/app';
import { api } from '../lib/api';
import { errorText, type Key } from '../lib/i18n';
import type { Partner } from '../lib/types';
import { locationLine } from '../lib/partner-media';
import { BackLink, Button, ErrorBox, Field, langKey, Loading, Notice, PageHead, RequireAuth, useData } from '../lib/ui';

type Part = 'am' | 'pm';
interface Pick { date: string; part: Part | null }
const AHEAD = 60;

/** Today in Alberta, YYYY-MM-DD: the server checks dates the same way. */
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });
function addDays(d: string, n: number) {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
const locale = (l: string) => (l === 'en' ? 'en-CA' : l === 'fr' ? 'fr-CA' : l);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Book({ slug }: { slug: string }) {
  return <RequireAuth><BookInner slug={slug} /></RequireAuth>;
}

function BookInner({ slug }: { slug: string }) {
  const { t, me } = useApp();
  const { data: p, error } = useData(() => api.get<Partner>(`/v1/partners/${encodeURIComponent(slug)}`), [slug]);
  if (error) return <div className="page narrow-page"><ErrorBox error={error} /></div>;
  if (!p) return <Loading />;
  if (!me?.membership?.active) {
    return (
      <div className="page narrow-page">
        <BackLink to={`/partners/${p.slug}`}>{p.name}</BackLink>
        <PageHead title={t('bookTitle')} />
        <Notice tone="info">{t('bookMembersOnly')}</Notice>
        <Link to="/plans" className="btn primary">{t('heroJoin')}</Link>
      </div>
    );
  }
  return <BookForm p={p} />;
}

function BookForm({ p }: { p: Partner }) {
  const { t, lang, me, toast } = useApp();
  const first = addDays(today(), 1);
  const last = addDays(today(), AHEAD);
  const langs = p.languages.length ? p.languages : ['en'];
  const [picks, setPicks] = useState<Pick[]>([]);
  const [talk, setTalk] = useState(langs.includes(lang) ? lang : langs[0]!);
  const [note, setNote] = useState('');
  // several addresses: the member picks one (index among those with a street address, as the server counts them)
  const places = p.locations.filter((l) => l.address);
  const [where, setWhere] = useState<number | null>(places.length > 1 ? null : 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const toggle = (d: string) => {
    setWarn(null);
    if (picks.some((x) => x.date === d)) setPicks(picks.filter((x) => x.date !== d));
    else if (picks.length >= 3) setWarn(t('bookFull'));
    else setPicks([...picks, { date: d, part: null }].sort((a, b) => a.date.localeCompare(b.date)));
  };
  const setPart = (d: string, part: Part) => setPicks(picks.map((x) => (x.date === d ? { ...x, part } : x)));
  const ready = picks.length === 3 && picks.every((x) => x.part) && where !== null;

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/bookings', { partnerId: p.id, slots: picks, lang: talk, note: note.trim() || undefined, location: places.length > 1 ? where : undefined });
      setSent(true);
      toast(t('bookSent', { name: p.name }));
    } catch (err) {
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  const phone = me!.phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
  const dayLabel = (d: string) => cap(new Date(`${d}T12:00:00Z`).toLocaleDateString(locale(lang), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }));

  if (sent) {
    return (
      <div className="page narrow-page">
        <PageHead title={t('bookTitle')} kicker={p.name} />
        <Notice tone="ok">{t('bookSent', { name: p.name })}</Notice>
        <div className="actions">
          <Link to="/account#bookings" className="btn primary">{t('bookMine')}</Link>
          <Link to={`/partners/${p.slug}`} className="btn">{p.name}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page narrow-page">
      <BackLink to={`/partners/${p.slug}`}>{p.name}</BackLink>
      <PageHead title={t('bookTitle')} kicker={p.name} lead={t('bookLead')} />
      <Notice tone="info">{t('bookExplain', { name: p.name, phone })}</Notice>
      <form className="card form book" onSubmit={send}>
        {places.length > 1 ? (
          <fieldset className="field">
            <legend>{t('bookWhere')}</legend>
            <div className="loc-pick">
              {places.map((l, i) => (
                <label key={i} className={`chip ${where === i ? 'on' : ''}`}>
                  <input type="radio" name="b-where" checked={where === i} onChange={() => setWhere(i)} />
                  <span>{l.label ? <strong>{l.label}</strong> : null}{l.label ? ' · ' : ''}{locationLine(l)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <Calendar first={first} last={last} picked={picks.map((x) => x.date)} onPick={toggle} />
        <p className={`small ${picks.length === 3 ? 'ok' : 'muted'}`} aria-live="polite">{t('bookPicked', { n: picks.length })}</p>
        {warn ? <Notice tone="warn">{warn}</Notice> : null}
        {picks.length ? (
          <ul className="book-picks">
            {picks.map((x) => (
              <li key={x.date}>
                <strong>{dayLabel(x.date)}</strong>
                <div className="seg" role="radiogroup" aria-label={t('bookChoosePart')}>
                  {(['am', 'pm'] as const).map((part) => (
                    <label key={part} className={`chip ${x.part === part ? 'on' : ''}`}>
                      <input type="radio" name={`part-${x.date}`} checked={x.part === part} onChange={() => setPart(x.date, part)} />
                      {t(part === 'am' ? 'bookAm' : 'bookPm')}
                    </label>
                  ))}
                </div>
                <button type="button" className="linklike small" onClick={() => toggle(x.date)}>{t('bookRemove')}</button>
              </li>
            ))}
          </ul>
        ) : null}
        <Field label={t('bookLang')} htmlFor="b-lang">
          <select id="b-lang" value={talk} onChange={(e) => setTalk(e.target.value)}>
            {langs.map((l) => <option key={l} value={l}>{t(langKey(l)) || l.toUpperCase()}</option>)}
          </select>
        </Field>
        <Field label={<>{t('bookNote')} <span className="muted">({t('optional')})</span></>} htmlFor="b-note">
          <textarea id="b-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('bookNotePh')} />
        </Field>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Button type="submit" kind="primary" busy={busy} disabled={!ready}>{t('bookSend')}</Button>
      </form>
    </div>
  );
}

/** Month grid, Monday first. Only days from `first` to `last` can be picked. */
function Calendar({ first, last, picked, onPick }: { first: string; last: string; picked: string[]; onPick: (d: string) => void }) {
  const { t, lang } = useApp();
  const [month, setMonth] = useState(first.slice(0, 7));
  const lastMonth = last.slice(0, 7);
  const cells = useMemo(() => {
    const start = `${month}-01`;
    const dow = (new Date(`${start}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
    const out: (string | null)[] = Array.from({ length: dow }, () => null);
    for (let d = start; d.startsWith(month); d = addDays(d, 1)) out.push(d);
    return out;
  }, [month]);
  const shift = (n: number) => {
    const t2 = new Date(`${month}-15T12:00:00Z`);
    t2.setUTCMonth(t2.getUTCMonth() + n);
    setMonth(t2.toISOString().slice(0, 7));
  };
  const title = cap(new Date(`${month}-15T12:00:00Z`).toLocaleDateString(locale(lang), { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i, 12)).toLocaleDateString(locale(lang), { weekday: 'short', timeZone: 'UTC' }));
  return (
    <div className="cal">
      <div className="cal-head">
        <button type="button" className="btn small ghost" onClick={() => shift(-1)} disabled={month <= first.slice(0, 7)} aria-label={t('monthPrev')}>‹</button>
        <strong>{title}</strong>
        <button type="button" className="btn small ghost" onClick={() => shift(1)} disabled={month >= lastMonth} aria-label={t('monthNext')}>›</button>
      </div>
      <div className="cal-grid" role="grid">
        {weekdays.map((w) => <span key={w} className="cal-wd">{w}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const ok = d >= first && d <= last;
          const on = picked.includes(d);
          return (
            <button
              key={d}
              type="button"
              className={`cal-day ${on ? 'on' : ''}`}
              disabled={!ok}
              aria-pressed={on}
              aria-label={new Date(`${d}T12:00:00Z`).toLocaleDateString(locale(lang), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}
              onClick={() => onPick(d)}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const bookingStatusKey = (s: string) => `bk_${s}` as Key;
