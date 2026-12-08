import { useState, type FormEvent } from 'react';
import { useApp } from '../lib/app';
import { api, fieldErrors } from '../lib/api';
import { errorText } from '../lib/i18n';
import { Button, catKey, Field, langKey, Notice, PageHead, PLAN_KEY } from '../lib/ui';

const LANGS = ['en', 'uk', 'ru', 'fr'];

export function ForPartners() {
  const { t } = useApp();
  return (
    <div className="page">
      <PageHead title={t('fpTitle')} lead={t('fpLead')} kicker={t('navForPartners')} />
      <div className="tiles">
        <div className="tile"><h3>{t('fpB1t')}</h3><p>{t('fpB1d')}</p></div>
        <div className="tile"><h3>{t('fpB2t')}</h3><p>{t('fpB2d')}</p></div>
        <div className="tile"><h3>{t('fpB3t')}</h3><p>{t('fpB3d')}</p></div>
        <div className="tile"><h3>{t('fpB4t')}</h3><p>{t('fpB4d')}</p></div>
      </div>
      <section className="section">
        <h2>{t('fpHowTitle')}</h2>
        <ol className="steps">
          <li><span className="step-n">1</span><p>{t('fpStep1')}</p></li>
          <li><span className="step-n">2</span><p>{t('fpStep2')}</p></li>
          <li><span className="step-n">3</span><p>{t('fpStep3')}</p></li>
        </ol>
      </section>
      <PartnerForm />
    </div>
  );
}

function PartnerForm() {
  const { t, lang, site } = useApp();
  const [f, setF] = useState({ name: '', category: 'repair', city: 'Edmonton', address: '', phone: '', email: '', website: '', contactName: '', description: '', message: '', discountBasic: '10', discountStandard: '15', discountPremium: '' });
  const [langs, setLangs] = useState<string[]>(['en']);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [overOk, setOverOk] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setF({ ...f, [k]: e.target.value });
    if (k.startsWith('discount')) setOverOk(false);
  };
  const dKey = (p: string) => (`discount${p[0]!.toUpperCase()}${p.slice(1)}`) as 'discountBasic' | 'discountStandard' | 'discountPremium';
  // 10% / 20% are a guide, not a limit: above it, ask once before sending
  const over = site.plans.filter((p) => Number(f[dKey(p)]) > site.discountMax[p]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (over.length && !overOk) {
      setError(null);
      setOverOk(true);
      return;
    }
    setBusy(true);
    setError(null);
    setErrs({});
    try {
      const { discountPremium: _p, ...rest } = f;
      await api.post('/v1/partner-applications', {
        ...rest,
        languages: langs,
        discountBasic: Number(f.discountBasic) || 0,
        discountStandard: Number(f.discountStandard) || 0,
        ...(site.plans.includes('premium') ? { discountPremium: Number(f.discountPremium) || 0 } : {}),
      });
      setDone(true);
    } catch (err) {
      setErrs(fieldErrors(err));
      setError(errorText(lang, err));
    } finally {
      setBusy(false);
    }
  }

  if (done) return <Notice tone="ok">{t('fpDone')}</Notice>;
  const id = (k: string) => `fp-${k}`;
  return (
    <form className="card form" onSubmit={submit} id="apply" noValidate>
      <h2>{t('fpFormTitle')}</h2>
      <div className="grid2">
        <Field label={t('fpBusiness')} htmlFor={id('name')} error={errs.name}><input id={id('name')} value={f.name} onChange={set('name')} required autoComplete="organization" /></Field>
        <Field label={t('fpCategory')} htmlFor={id('category')}>
          <select id={id('category')} value={f.category} onChange={set('category')}>
            {site.categories.map((c) => <option key={c} value={c}>{t(catKey(c))}</option>)}
          </select>
        </Field>
        <Field label={t('fpCity')} htmlFor={id('city')} error={errs.city}>
          <input id={id('city')} list="fp-cities" value={f.city} onChange={set('city')} required />
          <datalist id="fp-cities">{site.cities.map((c) => <option key={c.slug} value={c.name} />)}</datalist>
        </Field>
        <Field label={<>{t('fpAddress')} <span className="muted">({t('optional')})</span></>} htmlFor={id('address')}><input id={id('address')} value={f.address} onChange={set('address')} autoComplete="street-address" /></Field>
        <Field label={t('fpPhone')} hint={t('fpPhoneHint')} htmlFor={id('phone')} error={errs.phone}><input id={id('phone')} type="tel" value={f.phone} onChange={set('phone')} required autoComplete="tel" /></Field>
        <Field label={t('fpEmail')} htmlFor={id('email')} error={errs.email}><input id={id('email')} type="email" value={f.email} onChange={set('email')} required autoComplete="email" /></Field>
        <Field label={t('fpContact')} htmlFor={id('contactName')} error={errs.contactName}><input id={id('contactName')} value={f.contactName} onChange={set('contactName')} required autoComplete="name" /></Field>
        <Field label={<>{t('fpWebsite')} <span className="muted">({t('optional')})</span></>} htmlFor={id('website')}><input id={id('website')} value={f.website} onChange={set('website')} /></Field>
      </div>
      <Field label={`${t('fpDescription')} *`} hint={t('fpDescriptionHint')} htmlFor={id('description')} error={errs.description}><textarea id={id('description')} rows={3} required value={f.description} onChange={set('description')} /></Field>
      <fieldset className="field">
        <legend>{t('fpLanguages')} *</legend>
        <div className="chips">
          {LANGS.map((l) => (
            <label key={l} className={`chip ${langs.includes(l) ? 'on' : ''}`}>
              <input type="checkbox" checked={langs.includes(l)} onChange={(e) => setLangs(e.target.checked ? [...langs, l] : langs.filter((x) => x !== l))} />
              {t(langKey(l))}
            </label>
          ))}
        </div>
        {errs.languages || (langs.length === 0 && error) ? <div className="field-error">{t('fpLangRequired')}</div> : null}
      </fieldset>
      <fieldset className="field">
        <legend>{t('fpOffer')} *</legend>
        <div className="grid3">
          {site.plans.map((p) => {
            const k = dKey(p);
            return (
              <Field key={p} label={`${t(PLAN_KEY[p])}, % *`} hint={t('upTo', { n: site.discountMax[p] })} htmlFor={id(k)} error={errs[k]}>
                <input id={id(k)} type="number" min={1} max={100} inputMode="numeric" required value={f[k]} onChange={set(k)} />
              </Field>
            );
          })}
        </div>
      </fieldset>
      {overOk && over.length ? (
        <Notice tone="warn">{over.map((p) => t('fpOverMax', { plan: t(PLAN_KEY[p]), n: f[dKey(p)], max: site.discountMax[p] })).join(' ')}</Notice>
      ) : null}
      <Field label={<>{t('fpMessage')} <span className="muted">({t('optional')})</span></>} htmlFor={id('message')}><textarea id={id('message')} rows={3} value={f.message} onChange={set('message')} /></Field>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button type="submit" kind="primary" busy={busy}>{t('fpSubmit')}</Button>
    </form>
  );
}
