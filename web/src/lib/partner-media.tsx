// A partner's logo and addresses: how they show, and the editors used on the partner page and in admin.
import { useRef, useState } from 'react';
import { useApp } from './app';
import { errorText } from './i18n';
import type { Partner, PartnerLocation } from './types';
import { Button, CatIcon, Notice } from './ui';

/** The logo, or the category icon when there is none. */
export function PartnerLogo({ p, size = 42 }: { p: Pick<Partner, 'logo' | 'category' | 'name'>; size?: number }) {
  if (p.logo) return <img className="p-logo" src={p.logo} alt="" width={size} height={size} loading="lazy" decoding="async" style={{ width: size, height: size }} />;
  return <span className="pc-icon" style={{ width: size, height: size }}><CatIcon cat={p.category} size={Math.round(size * 0.52)} /></span>;
}

/** "South · 10450 82 Ave NW, Edmonton" */
export const locationLine = (l: PartnerLocation, withCity = true) =>
  [l.address, withCity && l.city && !(l.address ?? '').includes(l.city) ? l.city : ''].filter(Boolean).join(', ');

/** Shrinks a picture in the browser to fit `max` px (keeps transparency), as WebP, or PNG where WebP is not available. */
export async function shrinkImage(file: File, max = 512): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error('not an image'));
      i.src = url;
    });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    const as = (type: string, q?: number) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, q));
    const webp = await as('image/webp', 0.9);
    if (webp && webp.type === 'image/webp') return webp;
    const png = await as('image/png');
    if (!png) throw new Error('cannot encode');
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Upload / change / remove a logo. `upload` sends the shrunk picture and returns the new URL;
 * without `upload` (a partner not created yet) the picture is handed to `onPick` and sent later.
 */
export function LogoField({ current, name, category, upload, remove, onPick }: {
  current: string | null;
  name: string;
  category: string;
  upload?: (b: Blob) => Promise<string | null>;
  remove?: () => Promise<void>;
  onPick?: (b: Blob | null) => void;
}) {
  const { t, lang, toast } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState<string | null>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    setBusy(true);
    try {
      let b: Blob;
      try {
        b = await shrinkImage(f);
      } catch {
        setError(t('logoBad'));
        return;
      }
      if (upload) {
        const url = await upload(b);
        setShown(url);
        toast(t('logoSaved'));
      } else {
        setShown(URL.createObjectURL(b));
        onPick?.(b);
      }
    } catch (e) {
      setError(errorText(lang, e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  async function drop() {
    setBusy(true);
    setError(null);
    try {
      if (remove) await remove();
      else onPick?.(null);
      setShown(null);
      if (remove) toast(t('logoRemoved'));
    } catch (e) {
      setError(errorText(lang, e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="logo-field">
      <PartnerLogo p={{ logo: shown, category, name }} size={72} />
      <div className="grow">
        <strong className="small">{t('logoTitle')}</strong>
        <p className="small muted">{t('logoHint')}</p>
        <div className="row gap wrap">
          <Button small busy={busy} onClick={() => input.current?.click()}>{shown ? t('logoChange') : t('logoPick')}</Button>
          {shown ? <button type="button" className="linklike danger small" onClick={drop} disabled={busy}>{t('logoRemove')}</button> : null}
        </div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
        {error ? <Notice tone="bad">{error}</Notice> : null}
      </div>
    </div>
  );
}

export interface LocDraft {
  city: string;
  address: string;
  label: string;
}
export const toDrafts = (p?: { city: string; address: string | null; locations?: PartnerLocation[] }, defaultCity = 'Edmonton'): LocDraft[] =>
  p?.locations?.length
    ? p.locations.map((l) => ({ city: l.city, address: l.address ?? '', label: l.label ?? '' }))
    : [{ city: p?.city ?? defaultCity, address: p?.address ?? '', label: '' }];
/** for the API: drops empty extra rows; the main row keeps its city even without a street address */
export const fromDrafts = (d: LocDraft[]) =>
  d.map((l) => ({ city: l.city.trim(), address: l.address.trim(), label: l.label.trim() || null })).filter((l, i) => i === 0 || l.address);

/** The list of addresses: the first is the main one. */
export function LocationsEditor({ value, onChange, idPrefix }: { value: LocDraft[]; onChange: (v: LocDraft[]) => void; idPrefix: string }) {
  const { t, site } = useApp();
  const set = (i: number, k: keyof LocDraft, v: string) => onChange(value.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const listId = `${idPrefix}-cities`;
  return (
    <fieldset className="locations">
      <legend>{t('locTitle')}</legend>
      <p className="small muted">{t('locSaveHint')}</p>
      <datalist id={listId}>{site.cities.map((c) => <option key={c.slug} value={c.name} />)}</datalist>
      {value.map((l, i) => (
        <div key={i} className="loc-row">
          <div className="loc-head">
            <strong className="small">{i === 0 ? t('locMain') : t('locN', { n: i + 1 })}</strong>
            {i > 0 ? <button type="button" className="linklike danger small" onClick={() => onChange(value.filter((_, j) => j !== i))}>{t('locRemove')}</button> : null}
          </div>
          <div className="loc-fields">
            <label className="sr-only" htmlFor={`${idPrefix}-city-${i}`}>{t('cityLabel')}</label>
            <input id={`${idPrefix}-city-${i}`} list={listId} value={l.city} onChange={(e) => set(i, 'city', e.target.value)} placeholder={t('cityLabel')} required autoComplete="address-level2" />
            <label className="sr-only" htmlFor={`${idPrefix}-addr-${i}`}>{t('fpAddress')}</label>
            <input id={`${idPrefix}-addr-${i}`} value={l.address} onChange={(e) => set(i, 'address', e.target.value)} placeholder={t('fpAddress')} required={i > 0} autoComplete="street-address" />
            <label className="sr-only" htmlFor={`${idPrefix}-label-${i}`}>{t('locLabel')}</label>
            <input id={`${idPrefix}-label-${i}`} value={l.label} onChange={(e) => set(i, 'label', e.target.value)} placeholder={t('locLabelPh')} maxLength={60} />
          </div>
        </div>
      ))}
      {value.length < 10 ? <button type="button" className="btn small" onClick={() => onChange([...value, { city: value[0]?.city ?? 'Edmonton', address: '', label: '' }])}>{t('locAdd')}</button> : null}
    </fieldset>
  );
}
