// Build-time renderer: turns a public page into HTML (see build.mjs). Runs in Node with a stubbed `location`.
import { renderToString } from 'react-dom/server';
import { App } from './App';
import { StaticAppProvider } from './lib/app';
import type { Lang } from './lib/i18n';

export { APP_PATTERNS, pageMeta, publicPaths, langPath, LANG_PREFIXES, SITE_URL } from './lib/paths';

export function render(path: string, lang: Lang): string {
  (globalThis as any).location = { pathname: path, search: '', hash: '', protocol: 'https:', host: 'localhost', origin: 'https://localhost' };
  return renderToString(
    <StaticAppProvider lang={lang}>
      <App />
    </StaticAppProvider>,
  );
}
