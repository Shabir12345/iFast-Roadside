/**
 * Build-time prerendering.
 *
 * Runs after `vite build` (client) and `vite build --ssr` (server entry).
 * Renders every valid route to static HTML and writes dist/<route>/index.html.
 * Vercel serves these files directly from the filesystem, so crawlers get full
 * HTML with per-page canonicals, meta tags, and JSON-LD without executing JS.
 *
 * The route list is the union of two sources:
 *   1. public/sitemap.xml — the indexable pages (what we advertise to Google).
 *   2. NOINDEX_COMBOS below — service×city combo pages held back with
 *      `noindex, follow`. They are deliberately kept OUT of the sitemap (a
 *      noindexed URL in a sitemap is a mixed signal that wastes crawl budget),
 *      but they still must be prerendered so they serve a real 200 page that
 *      passes internal link equity.
 *
 * NOTE: NOINDEX_COMBOS must mirror the set of the same name in
 * pages/ServiceCityPage.tsx (that file is the SEO source of truth — it sets the
 * robots meta tag). When a combo is rebuilt to the E-E-A-T standard, remove it
 * from BOTH lists and add it back to sitemap.xml.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { render, warmup } = await import(
  pathToFileURL(join(root, 'dist-server', 'entry-server.js')).href
);

// Routes are code-split (utils/lazyRoute). renderToString cannot render a lazy
// component, so every route module has to be resolved before the render loop.
await warmup();

// Kept in sync with NOINDEX_COMBOS in pages/ServiceCityPage.tsx.
const NOINDEX_COMBOS = [
  'mobile-mechanic/pickering', 'mobile-mechanic/ajax',
  // tire-change/pickering, /whitby, /oshawa released 2026-12-09: rebuilt to the
  // E-E-A-T standard (real review quotes, service list, 5 FAQs each).
  'jump-start/ajax', 'jump-start/whitby', 'jump-start/oshawa',
  'lockout/ajax',
  'fuel/scarborough', 'fuel/ajax', 'fuel/whitby', 'fuel/oshawa',
  'towing/scarborough', 'towing/pickering', 'towing/ajax', 'towing/whitby', 'towing/oshawa',
  // North York wave 2b RELEASED 2026-08-11. The gate above was "measure the four
  // priority combos first" — done: mobile-mechanic/north-york sits at position 8.7
  // (34 impressions), jump-start/north-york at 4.2, and the /areas/north-york hub
  // at 4.7 on 95 impressions. Those are the only page-one positions on the site,
  // so the district template is working and the secondary combos can follow.
  // (tire-change/north-york is still "Discovered - never crawled" — unrelated to
  // the noindex tag, it is the site-wide crawl-demand problem.)
];

const sitemap = readFileSync(join(root, 'public', 'sitemap.xml'), 'utf8');
const sitemapRoutes = [...sitemap.matchAll(/<loc>https:\/\/www\.ifastroadside\.ca([^<]*)<\/loc>/g)]
  .map((m) => m[1] || '/');

if (sitemapRoutes.length === 0) {
  console.error('No routes found in public/sitemap.xml — aborting.');
  process.exit(1);
}

// Union the indexable sitemap routes with the noindexed combo pages, deduped.
const routes = [...new Set([
  ...sitemapRoutes,
  ...NOINDEX_COMBOS.map((c) => `/service/${c}`),
])];

let template = readFileSync(join(root, 'dist', 'index.html'), 'utf8');

// Inline the stylesheet instead of linking it.
//
// The bundled CSS is ~9.5 KiB over the wire but sat on the critical path as a
// render-blocking request, costing ~150ms before first paint. Since every route
// is prerendered to its own HTML file, folding the CSS into <head> removes that
// round trip entirely. The trade is that the CSS is no longer cached across
// pages — acceptable here because the site's traffic is overwhelmingly
// single-page visits from paid search.
//
// If this ever stops matching (Vite changing its emitted <link> shape), the
// build fails loudly rather than silently shipping unstyled pages.
const cssLink = template.match(/<link rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"[^>]*>/);
if (!cssLink) {
  console.error('Could not find the emitted stylesheet <link> in dist/index.html — aborting.');
  process.exit(1);
}
const cssHref = cssLink[1];
const css = readFileSync(join(root, 'dist', cssHref.replace(/^\//, '')), 'utf8');
template = template.replace(cssLink[0], `<style>${css}</style>`);
console.log(`✓ Inlined ${cssHref} (${(css.length / 1024).toFixed(1)} KiB raw)`);

// Sync the JSON-LD aggregateRating to the live Google/Featurable count at build
// time (SEO audit t11) so the schema, the hero "X Reviews" badges, and the
// reviews widget all show a single, accurate number instead of three drifting
// ones. If the API is unreachable the build keeps the hardcoded fallback — this
// must never fail the build.
// Read from data/reviewStats.json — the same file the React components compile
// against (via constants.tsx). scripts/sync-reviews.mjs refreshes it from the
// Featurable API before `vite build` runs.
//
// This deliberately does NOT fetch. It used to, and that was the bug: fetching
// here patched only the static index.html template, while the SSR-rendered
// component markup kept whatever number was hardcoded in the source. The site
// shipped conflicting aggregateRating values on the same URL as a result.
// Reading the one file guarantees the schema in index.html and the schema
// emitted by components agree.
const reviewStats = JSON.parse(
  readFileSync(join(root, 'data', 'reviewStats.json'), 'utf8')
);
template = template.replace(/("reviewCount":\s*")\d+(")/, `$1${reviewStats.count}$2`);
template = template.replace(
  /("ratingValue":\s*")[\d.]+(")/,
  `$1${reviewStats.rating.toFixed(1)}$2`
);
console.log(
  `✓ Schema review stats: ${reviewStats.count} reviews, ${reviewStats.rating}★ (synced ${reviewStats.syncedAt})`
);

const redirectSources = new Set(
  (JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).redirects ?? []).map((r) => r.source)
);
const failures = [];
const linkedFrom = {};
for (const route of routes) {
  const { head, html } = render(route);

  // A page that renders almost nothing (e.g. an unknown :id returning null)
  // would be served as a blank shell — fail the build instead of shipping it.
  if (html.length < 500) {
    failures.push(route);
    console.error(`✗ ${route} rendered only ${html.length} chars — check route data`);
    continue;
  }

  // A route whose data lookup misses renders the in-app "Page Not Found" view,
  // which would ship as HTTP 200 (a soft 404 Google flags). tire-change/ajax was
  // lost this way in Dec 2026 while still listed in the sitemap.
  if (html.includes('>Page Not Found<')) {
    failures.push(route);
    console.error(`✗ ${route} rendered "Page Not Found" — its content entry is missing`);
    continue;
  }
  for (const [, href] of html.matchAll(/href="(\/[^"#?]*)"/g)) {
    const path = href.replace(/\/$/, '') || '/';
    if (!path.includes('.')) (linkedFrom[path] ??= new Set()).add(route);
  }

  const out = template
    .replace('<div id="root"></div>', `<div id="root">${html}</div>`)
    .replace('</head>', `  ${head}\n</head>`);

  const outDir =
    route === '/' ? join(root, 'dist') : join(root, 'dist', ...route.split('/').filter(Boolean));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'index.html'), out);
  console.log(`✓ ${route}`);
}

// Every internal link must point at a page we just built. vercel.json has no
// SPA fallback, so anything else is a hard 404 on production (Dec 2026: eight
// such links sat on 42 pages, e.g. /service/24-hour-roadside/<city>).
const built = new Set(routes);
for (const [path, from] of Object.entries(linkedFrom)) {
  if (built.has(path) || redirectSources.has(path)) continue;
  failures.push(path);
  console.error(`✗ broken internal link ${path} (on ${from.size} pages, e.g. ${[...from][0]})`);
}

console.log(`\nPrerendered ${routes.length - failures.length}/${routes.length} routes.`);
if (failures.length > 0) {
  console.error(`Failed routes:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
