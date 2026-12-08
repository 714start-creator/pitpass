import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../lib/app';
import { api, fieldErrors } from '../lib/api';
import { errorText } from '../lib/i18n';
import { Button, Field, kindKey, Notice, PageHead } from '../lib/ui';

export function Help() {
  const { t, lang, site, me } = useApp();
  const [f, setF] = useState({ name: '', phone: '', kind: 'tow', location: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  // members do not retype what we know
  useEffect(() => {
    if (me) setF((x) => ({ ...x, name: x.name || me.name || '', phone: x.phone || me.phone.replace(/^\+1/, '') }));
  }, [me]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrs({});
    try {
      await api.post('/v1/help', { ...f, location: f.location || undefined, note: f.note || undefined });
      setDone(f.phone);
    } catch (err) {
      setErrs(fieldErrors(err));
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page narrow-page">
      <PageHead title={t('helpTitle')} lead={t('helpLead')} />
      <Notice tone="warn"><strong>{t('help911')}</strong></Notice>
      {done ? (
        <Notice tone="ok">{t('helpDone', { phone: done })}</Notice>
      ) : (
        <form className="card form" onSubmit={submit} noValidate>
          <Field label={t('helpKind')} htmlFor="h-kind">
            <div className="kinds" role="radiogroup" aria-label={t('helpKind')} id="h-kind">
              {site.helpKinds.map((k) => (
                <label key={k} className={`chip ${f.kind === k ? 'on' : ''}`}>
                  <input type="radio" name="kind" value={k} checked={f.kind === k} onChange={set('kind')} />
                  {t(kindKey(k))}
                </label>
              ))}
            </div>
          </Field>
          <div className="grid2">
            <Field label={t('helpName')} htmlFor="h-name" error={errs.name}><input id="h-name" value={f.name} onChange={set('name')} required autoComplete="name" /></Field>
            <Field label={t('helpPhone')} htmlFor="h-phone" error={errs.phone}><input id="h-phone" type="tel" value={f.phone} onChange={set('phone')} required autoComplete="tel" /></Field>
          </div>
          <Field label={t('helpWhere')} htmlFor="h-where"><input id="h-where" value={f.location} onChange={set('location')} placeholder={t('helpWherePh')} /></Field>
          <Field label={<>{t('helpNote')} <span className="muted">({t('optional')})</span></>} htmlFor="h-note"><textarea id="h-note" rows={3} value={f.note} onChange={set('note')} placeholder={t('helpNotePh')} /></Field>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Button type="submit" kind="primary" busy={busy}>{t('helpSend')}</Button>
          <p className="muted small">{t('helpPaid')} {t('helpMemberNote')}</p>
        </form>
      )}
      {site.supportPhone ? (
        <p>{t('helpCall')} <a className="btn" href={`tel:${site.supportPhone.replace(/[^\d+]/g, '')}`}>{site.supportPhone}</a></p>
      ) : null}
    </div>
  );
}

export function Contact() {
  const { t, lang, site } = useApp();
  const [f, setF] = useState({ name: '', contact: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrs({});
    try {
      await api.post('/v1/contact', f);
      setDone(true);
    } catch (err) {
      setErrs(fieldErrors(err));
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page narrow-page">
      <PageHead title={t('contactTitle')} lead={t('contactLead')} />
      <p>
        <a href={`mailto:${site.supportEmail}`}>{site.supportEmail}</a>
        {site.supportPhone ? <> · <a href={`tel:${site.supportPhone.replace(/[^\d+]/g, '')}`}>{site.supportPhone}</a></> : null}
      </p>
      {done ? (
        <Notice tone="ok">{t('contactDone')}</Notice>
      ) : (
        <form className="card form" onSubmit={submit} noValidate>
          <div className="grid2">
            <Field label={t('contactName')} htmlFor="c-name" error={errs.name}><input id="c-name" value={f.name} onChange={set('name')} required autoComplete="name" /></Field>
            <Field label={t('contactHow')} htmlFor="c-how" error={errs.contact}><input id="c-how" value={f.contact} onChange={set('contact')} required /></Field>
          </div>
          <Field label={t('contactMessage')} htmlFor="c-msg" error={errs.message}><textarea id="c-msg" rows={5} value={f.message} onChange={set('message')} required /></Field>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Button type="submit" kind="primary" busy={busy}>{t('send')}</Button>
        </form>
      )}
    </div>
  );
}
