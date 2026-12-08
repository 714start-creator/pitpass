import { useState, type FormEvent } from 'react';
import { navigate, useApp, useLocation } from '../lib/app';
import { api } from '../lib/api';
import { errorText } from '../lib/i18n';
import type { Me } from '../lib/types';
import { Button, Field, Notice, PageHead } from '../lib/ui';

export function SignIn() {
  const { t, lang, signedIn } = useApp();
  const { query } = useLocation();
  const next = query.get('next');
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState<{ phone: string; devCode?: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setSent(await api.post<{ phone: string; devCode?: string }>('/v1/auth/start', { phone }));
      setCode('');
    } catch (err) {
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ token: string; user: Me }>('/v1/auth/verify', { phone: sent!.phone, code, lang });
      signedIn(r.token, r.user);
      const safe = next && next.startsWith('/') && !next.startsWith('//') ? next : null;
      navigate(safe ?? (r.user.partners.length && !r.user.membership ? '/partner' : '/account'), true);
    } catch (err) {
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  const pretty = (p: string) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
  return (
    <div className="narrow">
      <PageHead title={t('signInTitle')} lead={t('signInLead')} />
      {!sent ? (
        <form className="card form" onSubmit={start}>
          <Field label={t('phoneLabel')} htmlFor="si-phone">
            <input id="si-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(780) 555-0123" value={phone} onChange={(e) => setPhone(e.target.value)} required autoFocus />
          </Field>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Button type="submit" kind="primary" busy={busy}>{t('sendCode')}</Button>
        </form>
      ) : (
        <form className="card form" onSubmit={verify}>
          <p>{t('codeSentTo', { phone: pretty(sent.phone) })}</p>
          {sent.devCode ? <Notice tone="warn">{t('testCode', { code: sent.devCode })}</Notice> : null}
          <Field label={t('codeLabel')} htmlFor="si-code">
            <input id="si-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus className="code-input" />
          </Field>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Button type="submit" kind="primary" busy={busy} disabled={code.length < 4}>{t('verify')}</Button>
          <div className="row gap">
            <button type="button" className="linklike" onClick={() => { setSent(null); setError(null); }}>{t('otherNumber')}</button>
            <button type="button" className="linklike" onClick={() => start()} disabled={busy}>{t('resend')}</button>
          </div>
        </form>
      )}
    </div>
  );
}
