import type { ReactNode } from 'react';
import { useApp } from '../lib/app';
import { Notice } from '../lib/ui';
import terms from '../legal/terms.md';
import privacy from '../legal/privacy.md';

const DOCS = { terms, privacy };
const UPDATED = '2026-12-08';

/** Minimal markdown: # headings, - lists, **bold**, paragraphs. */
function render(md: string): ReactNode[] {
  const out: ReactNode[] = [];
  let items: string[] = [];
  const inline = (s: string, k: number) => s.split(/(\*\*[^*]+\*\*)/).map((p, i) => (p.startsWith('**') ? <strong key={`${k}-${i}`}>{p.slice(2, -2)}</strong> : p));
  const flush = () => {
    if (items.length) out.push(<ul key={`ul${out.length}`}>{items.map((x, i) => <li key={i}>{inline(x, i)}</li>)}</ul>);
    items = [];
  };
  md.split('\n').forEach((line, i) => {
    if (line.startsWith('- ')) return void items.push(line.slice(2));
    flush();
    if (line.startsWith('## ')) out.push(<h2 key={i}>{line.slice(3)}</h2>);
    else if (line.startsWith('# ')) out.push(<h1 key={i}>{line.slice(2)}</h1>);
    else if (line.trim()) out.push(<p key={i}>{inline(line, i)}</p>);
  });
  flush();
  return out;
}

export function Legal({ doc }: { doc: 'terms' | 'privacy' }) {
  const { t, site } = useApp();
  const md = DOCS[doc].replaceAll('{BRAND}', site.brand).replaceAll('{EMAIL}', site.supportEmail).replaceAll('{DATE}', UPDATED);
  return (
    <article className="page narrow-page legal">
      <Notice tone="warn">{t('legalDraft')}</Notice>
      <div lang="en">{render(md)}</div>
    </article>
  );
}
