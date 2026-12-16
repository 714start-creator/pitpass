// Logo and the member card picture.
import type { ReactNode } from 'react';
import { useApp } from '../lib/app';
import { PLAN_KEY } from '../lib/ui';
import type { Plan } from '../lib/types';

export function Logo() {
  const { site } = useApp();
  return (
    <span className="logo">
      <svg viewBox="0 0 192 192" width="30" height="30" aria-hidden="true" className="logo-mark">
        <rect x="0" y="0" width="192" height="192" rx="44" fill="var(--ink)" />
        <g fill="var(--accent)">
          <rect x="30" y="30" width="44" height="44" />
          <rect x="118" y="30" width="44" height="44" />
          <rect x="74" y="74" width="44" height="44" />
          <rect x="30" y="118" width="44" height="44" />
          <rect x="118" y="118" width="44" height="44" />
        </g>
      </svg>
      <span className="logo-word">{site.brand}</span>
    </span>
  );
}

/** The card as members see it. `qr` is the live code; without it a placeholder pattern is drawn. */
export function MemberCard({ plan, name, memberNo, qr, footer }: { plan: Plan; name: string; memberNo: string; qr?: ReactNode; footer?: ReactNode }) {
  const { t, site } = useApp();
  return (
    <div className={`member-card ${plan}`}>
      <div className="mc-top">
        <span className="mc-brand">{site.brand}</span>
        <span className="mc-plan">{t(PLAN_KEY[plan])}</span>
      </div>
      <div className="mc-body">
        <div className="mc-qr">{qr ?? <QrPlaceholder />}</div>
        <div className="mc-who">
          <div className="mc-name">{name}</div>
          <div className="mc-no">{memberNo}</div>
          {footer ? <div className="mc-foot">{footer}</div> : null}
        </div>
      </div>
      <div className="mc-flag" aria-hidden="true" />
    </div>
  );
}

function QrPlaceholder() {
  // a fixed 21×21 pattern with the three corner squares, so it reads as a QR code without being one
  const n = 21;
  const finder = (x: number, y: number) => {
    for (const [fx, fy] of [[0, 0], [14, 0], [0, 14]] as const) {
      const dx = x - fx, dy = y - fy;
      if (dx >= 0 && dx < 7 && dy >= 0 && dy < 7) return dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4) ? 1 : 2;
    }
    return 0;
  };
  const cells: [number, number][] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const f = finder(x, y);
      if (f === 1 || (f === 0 && ((x * 7 + y * 13 + x * y) % 5 < 2))) cells.push([x, y]);
    }
  return (
    <svg viewBox={`-1 -1 ${n + 2} ${n + 2}`} width="100%" height="100%" aria-hidden="true" shapeRendering="crispEdges">
      <rect x="-1" y="-1" width={n + 2} height={n + 2} fill="#fff" />
      {cells.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#14161a" />)}
    </svg>
  );
}
