import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useState } from 'react';
import { Link, useApp } from '../lib/app';
import { api } from '../lib/api';
import { dateText, ErrorBox, Loading, Notice, RequireAuth } from '../lib/ui';
import { MemberCard } from './Brand';

export function Card() {
  return <RequireAuth><CardInner /></RequireAuth>;
}

/** QR as an SVG path: crisp at any size, no canvas. */
export function Qr({ text, label }: { text: string; label: string }) {
  const { path, size } = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
    return { path: d, size: n + 4 };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className="qr">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

function CardInner() {
  const { t, me, lang } = useApp();
  const m = me!.membership;
  const [code, setCode] = useState<{ url: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!m?.active) return;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const c = await api.get<{ url: string; expiresAt: string }>('/v1/membership/card-code');
        setCode(c);
        setError(null);
        // new code a minute before this one expires
        timer = setTimeout(load, Math.max(30_000, new Date(c.expiresAt).getTime() - Date.now() - 60_000));
      } catch (e) {
        setError(e);
        timer = setTimeout(load, 15_000);
      }
    };
    void load();
    // phones pause timers in the background: refresh when the page comes back
    const onShow = () => document.visibilityState === 'visible' && (clearTimeout(timer), void load());
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [m?.active]);

  if (!m?.active)
    return (
      <div className="narrow">
        <Notice tone="warn">{t('cardNoMembership')}</Notice>
        <Link to="/plans" className="btn primary">{t('choosePlan')}</Link>
      </div>
    );

  return (
    <div className="card-page">
      <h1 className="sr-only">{t('cardTitle')}</h1>
      <p className="center lead">{t('cardShow')}</p>
      <MemberCard
        plan={m.plan}
        name={me!.name ?? ''}
        memberNo={me!.memberNo}
        qr={code ? <Qr text={code.url} label={me!.memberNo} /> : <Loading />}
        footer={<span className={m.status === 'past_due' ? 'warn' : 'ok'}>✓ {t('cardValid')}</span>}
      />
      <p className="center">{t('cardPaidUntil', { date: dateText(m.currentPeriodEnd, lang) })}</p>
      {error ? <ErrorBox error={error} /> : null}
      <p className="center muted small">{t('cardCodeNote')}</p>
      <p className="center muted small">{t('cardAddHome')}</p>
    </div>
  );
}
