// Builds the website into dist/ (served by the API server at /).
//  - JS split into chunks, CSS and fonts with content hashes (cached forever)
//  - every public page pre-rendered in four languages, with its title, description, canonical and hreflang
//  - sitemap.xml, the app shell for signed-in pages, the 404 page, .br/.gz copies
// SITE_URL (https://your-domain) and BRAND_NAME come from the environment.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const SITE_URL = (process.env.SITE_URL || process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || 'https://pitpass.ca').replace(/\/+$/, '');
const BRAND = process.env.BRAND_NAME || 'PitPass';
const define = { 'process.env.NODE_ENV': '"production"', __SITE_URL__: JSON.stringify(SITE_URL), __BRAND__: JSON.stringify(BRAND) };

const hash = (b) => createHash('sha256').update(b).digest('hex').slice(0, 10);
const write = async (file, body) => {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body);
};

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });

// ---------------------------------------------------------------- browser JS
const r = await build({
  entryPoints: { app: 'src/main.tsx' },
  loader: { '.md': 'text' },
  bundle: true,
  minify: true,
  splitting: true,
  format: 'esm',
  target: 'es2020',
  jsx: 'automatic',
  charset: 'utf8',
  outdir: 'dist',
  entryNames: '[name].[hash]',
  chunkNames: 'chunk.[hash]',
  metafile: true,
  define,
  logLevel: 'warning',
});
const jsName = Object.entries(r.metafile.outputs).find(([, o]) => o.entryPoint === 'src/main.tsx')[0].replace(/^dist\//, '');

// ---------------------------------------------------------------- fonts (self-hosted, Latin + Cyrillic only)
const FONTS = [
  ['unbounded', 'Unbounded', [600, 700]],
  ['manrope', 'Manrope', [400, 500, 600, 700]],
];
const SUBSETS = ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'];
let fontCss = '';
const fontFile = {};
for (const [pkg, family, weights] of FONTS) {
  for (const w of weights) {
    const css = await readFile(`node_modules/@fontsource/${pkg}/${w}.css`, 'utf8');
    for (const block of css.split('@font-face').slice(1)) {
      const src = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(block)?.[1];
      const subset = src && /-(latin-ext|latin|cyrillic-ext|cyrillic|greek-ext|greek|vietnamese)-\d+-normal\.woff2$/.exec(src)?.[1];
      if (!subset || !SUBSETS.includes(subset)) continue;
      const range = /unicode-range:\s*([^;]+);/.exec(block)?.[1];
      const body = await readFile(`node_modules/@fontsource/${pkg}/files/${src}`);
      const name = src.replace('.woff2', `.${hash(body)}.woff2`);
      fontFile[src] = name;
      await write(`dist/fonts/${name}`, body);
      fontCss += `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${w};src:url(/fonts/${name}) format('woff2');${range ? `unicode-range:${range};` : ''}}\n`;
    }
  }
}
const css = Buffer.from(fontCss + (await readFile('src/styles.css', 'utf8')));
const cssName = `styles.${hash(css)}.css`;
await writeFile(`dist/${cssName}`, css);
const preload = ['manrope-latin-400-normal.woff2', 'unbounded-latin-700-normal.woff2']
  .filter((f) => fontFile[f])
  .map((f) => `<link rel="preload" href="/fonts/${fontFile[f]}" as="font" type="font/woff2" crossorigin>`)
  .join('\n');

await cp('src/public', 'dist', { recursive: true });
const manifest = JSON.parse(await readFile('dist/manifest.webmanifest', 'utf8'));
await writeFile('dist/manifest.webmanifest', JSON.stringify({ ...manifest, name: BRAND, short_name: BRAND }, null, 2));

// ---------------------------------------------------------------- pre-rendered pages
await build({
  entryPoints: ['src/ssr.tsx'],
  loader: { '.md': 'text' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  jsx: 'automatic',
  charset: 'utf8',
  outfile: '.ssr/ssr.mjs',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  define,
  logLevel: 'warning',
});
const ssr = await import(pathToFileURL(join(process.cwd(), '.ssr/ssr.mjs')).href + `?t=${Date.now()}`);

const template = (await readFile('src/index.html', 'utf8')).replace('/app.js', `/${jsName}`).replace('/styles.css', `/${cssName}`).replace('%PRELOAD%', preload);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const page = ({ lang, head, app, ssrFlag }) => template.replace('%LANG%', lang).replace('%HEAD%', head).replace('%SSR%', ssrFlag ? ' data-ssr="1"' : '').replace('%APP%', app);
const OG_LOCALE = { en: 'en_CA', fr: 'fr_CA', uk: 'uk_UA', ru: 'ru_RU' };

function headFor(m) {
  return [
    `<title>${esc(m.title)}</title>`,
    `<meta name="description" content="${esc(m.desc)}">`,
    `<link rel="canonical" href="${m.canonical}">`,
    ...m.alternates.map((a) => `<link rel="alternate" hreflang="${a.hreflang}" href="${a.href}">`),
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(BRAND)}">`,
    `<meta property="og:locale" content="${OG_LOCALE[m.lang]}">`,
    `<meta property="og:title" content="${esc(m.title)}">`,
    `<meta property="og:description" content="${esc(m.desc)}">`,
    `<meta property="og:url" content="${m.canonical}">`,
    `<meta property="og:image" content="${SITE_URL}/icon-512.png?v=2">`,
    `<meta name="twitter:card" content="summary">`,
  ].join('\n');
}

const pages = [];
for (const base of ssr.publicPaths()) {
  for (const lang of ['en', ...ssr.LANG_PREFIXES]) {
    const path = ssr.langPath(base, lang);
    const m = ssr.pageMeta(path, BRAND);
    if (!m) throw new Error(`no meta for ${path}`);
    const app = ssr.render(path, lang);
    if (!app.includes('<h1')) throw new Error(`no <h1> on ${path}`);
    const file = path === '/' ? 'index' : path.slice(1);
    await write(`dist/_pages/${file}.html`, page({ lang, head: headFor(m), app, ssrFlag: true }));
    pages.push({ path, alternates: m.alternates });
  }
}

const noindex = (title) => `<title>${esc(title)}</title>\n<meta name="robots" content="noindex">`;
await writeFile('dist/app.html', page({ lang: 'en', head: noindex(BRAND), app: '', ssrFlag: false }));
await writeFile('dist/404.html', page({ lang: 'en', head: noindex(`Page not found · ${BRAND}`), app: ssr.render('/404-not-found', 'en'), ssrFlag: true }));
await writeFile('dist/app-routes.json', JSON.stringify(ssr.APP_PATTERNS));

const today = new Date().toISOString().slice(0, 10);
const urls = pages.map((p) => `<url><loc>${SITE_URL}${p.path}</loc><lastmod>${today}</lastmod>${p.alternates.map((a) => `<xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${a.href}"/>`).join('')}</url>`);
await writeFile('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`);
await rm('.ssr', { recursive: true, force: true });

// ---------------------------------------------------------------- compressed copies
async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}
for await (const f of walk('dist')) {
  if (!/\.(html|js|css|svg|xml|json|webmanifest|txt)$/.test(f)) continue;
  const body = await readFile(f);
  if (body.length < 1024) continue;
  await writeFile(f + '.br', brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }));
  await writeFile(f + '.gz', gzipSync(body, { level: 9 }));
}
const first = r.metafile.outputs[`dist/${jsName}`].bytes;
console.log(`built ${jsName} (${(first / 1024).toFixed(0)} KB), ${cssName}, ${pages.length} pre-rendered pages for ${SITE_URL}`);
