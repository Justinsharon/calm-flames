/**
 * Phase 4H3: server rendering of the public storefront pages.
 *
 * - The data snapshot (active products, taxonomy, store settings, published pages) is read with
 *   firebase-admin and cached for 60 s; admin product/page writes call `invalidateSiteSnapshot()`.
 * - Pages in SSR_ROUTES (and the 404 page) are rendered with React and sent with the snapshot
 *   inlined; everything else (cart, checkout, account, sign-in, build-a-box…) gets the empty shell.
 * - Title/meta, canonical, JSON-LD, backdrop preload: unchanged (seo.ts `injectMeta`).
 */
import type { Request, Response } from 'express';
import { getAdminDb } from './firestoreAdmin';
import { productFromDoc } from '../lib/productMapping';
import { sortProducts } from '../lib/catalogOrder';
import { pageFromDoc, type SitePage } from '../lib/pages';
import { parseStoreSettings } from '../lib/storeSettings';
import type { TaxonomyDoc, TaxonomyKind } from '../lib/taxonomy';
import { matchRoute, type RouteName } from '../lib/routes';
import { normalizeCdnBase, variantUrl } from '../lib/imageSets';
import { snapshotScript, type SiteSnapshot } from '../lib/siteSnapshot';
import { injectMeta, resolveMeta, type PageMeta } from './seo';

export const SSR_ROUTES: ReadonlySet<RouteName> = new Set<RouteName>([
  'home',
  'shop',
  'collection',
  'product',
  'scent',
  'scentFamily',
  'gifting',
  'occasion',
  'journal',
  'article',
  'infoAll',
  'unsubscribe'
]);

/** Server-rendered? (Unknown URLs render the 404 page too.) */
export function isSsrPath(pathname: string): boolean {
  const m = matchRoute(pathname);
  return !m || SSR_ROUTES.has(m.name);
}

// ---- snapshot (60 s cache) ----

export const SNAPSHOT_TTL_MS = 60_000;
let cache: { at: number; gen: number; value: Promise<SiteSnapshot> } | null = null;
let generation = 0;

export async function readSiteSnapshot(): Promise<SiteSnapshot> {
  const db = getAdminDb();
  const kinds: TaxonomyKind[] = ['collections', 'scentFamilies', 'occasions'];
  const [products, settings, pages, ...tax] = await Promise.all([
    db.collection('products').where('isActive', '==', true).get(),
    db.collection('settings').doc('store').get(),
    db.collection('pages').where('published', '==', true).get(),
    ...kinds.map((k) => db.collection(k).get())
  ]);
  const snapshot: SiteSnapshot = {
    products: sortProducts(products.docs.map((d) => productFromDoc(d.id, d.data())).filter((p) => p.isActive && !p.isHistorical)),
    settings: parseStoreSettings(settings.exists ? settings.data() : {}),
    pages: pages.docs.map((d) => pageFromDoc(d.id, d.data())).filter((p): p is SitePage => Boolean(p && p.published)),
    taxonomy: Object.fromEntries(kinds.map((k, i) => [k, tax[i].docs.map((x) => ({ ...(x.data() as TaxonomyDoc), slug: x.id }))])) as SiteSnapshot['taxonomy']
  };
  // Exactly what the browser will parse (no undefined fields, no class instances).
  return JSON.parse(JSON.stringify(snapshot));
}

/**
 * Phase 4K-2: the snapshot a page is rendered from and that is inlined into it. Size records are
 * kept only for photos a page can show from it: each product's card photo and hover photo (and
 * taxonomy header photos), or every photo of the product on its own product page; blur
 * placeholders (base64, they barely compress) only for card photos and that product's photos.
 * The server renders from this same copy, so hydration matches; the live listener brings the rest.
 */
export function snapshotForPage(snapshot: SiteSnapshot, productSlug?: string): SiteSnapshot {
  const headers = new Set(
    Object.values(snapshot.taxonomy || {})
      .flat()
      .map((t) => (t as { headerImage?: string }).headerImage)
      .filter((u): u is string => !!u)
  );
  const products = snapshot.products.map((p) => {
    if (!p.imageSets?.length || (productSlug && p.slug === productSlug)) return p;
    const keep = new Set([p.image, p.galleryImages?.[1]]);
    const sets = p.imageSets
      .filter((s) => keep.has(s.src) || headers.has(s.src))
      .map((s) => (s.src === p.image || !s.placeholder ? s : { ...s, placeholder: '' }));
    return { ...p, imageSets: sets };
  });
  return { ...snapshot, products };
}

export function getSiteSnapshot(now = Date.now()): Promise<SiteSnapshot> {
  if (cache && cache.gen === generation && now - cache.at < SNAPSHOT_TTL_MS) return cache.value;
  const gen = generation;
  const value = readSiteSnapshot();
  cache = { at: now, gen, value };
  value.catch(() => {
    if (cache?.value === value) cache = null; // never cache a failure
  });
  return value;
}

/** Drop the cached snapshot (admin wrote a product, page, taxonomy doc or the store settings). */
export function invalidateSiteSnapshot(): void {
  generation += 1;
  cache = null;
}

// ---- document assembly ----

export interface ShellAssets {
  /** Stylesheet text inlined into <head> instead of the <link> (critical CSS). */
  css?: { href: string; text: string }[];
  /** Fonts preloaded on every page (the two above the fold). */
  fonts?: string[];
  /** Route name → JS chunks to modulepreload (the lazy page chunk and its imports). */
  routeChunks?: Map<string, string[]>;
  backdrops?: Map<string, string>;
}

/**
 * Server-rendered pages are complete without JavaScript, so the app's scripts start after the
 * page has painted: 0.7 s after the load event (the first-screen photo has painted by then), on the
 * first tap/key/scroll, or after 3.5 s, whichever comes first. Until then links work as plain links. (Client-only pages keep the normal module tag.)
 */
export function bootScript(modules: string[]): string {
  const list = JSON.stringify(modules).replace(/</g, '\\u003c');
  return (
    '<script>(function(){var m=' + list + ',d=0;function go(){if(d)return;d=1;' +
    "for(var i=1;i<m.length;i++){var l=document.createElement('link');l.rel='modulepreload';l.href=m[i];l.crossOrigin='';document.head.appendChild(l)}" +
    "var s=document.createElement('script');s.type='module';s.src=m[0];s.crossOrigin='';document.head.appendChild(s)}" +
    "function soon(){setTimeout(go,700)}if(document.readyState==='complete')soon();else addEventListener('load',soon);" +
    "['pointerdown','keydown','touchstart','scroll'].forEach(function(e){addEventListener(e,go,{once:true,passive:true})});setTimeout(go,3500)})()</script>"
  );
}

/** Origin the page's photo sizes load from (CDN base, else the host of the first set's copies). */
export function photoOrigin(snapshot: SiteSnapshot, cdnBase: string): string {
  try {
    if (cdnBase) return new URL(cdnBase).origin;
    for (const p of snapshot.products) {
      const set = p.imageSets?.[0];
      if (set) return new URL(variantUrl(set, set.variants.widths[0], set.variants.formats[0], '')).origin;
    }
  } catch {
    /* malformed URL: no hint */
  }
  return '';
}

export function finishDocument(template: string, meta: PageMeta, opts: { canonicalUrl?: string; assets?: ShellAssets; appHtml?: string; snapshot?: SiteSnapshot; route?: string }): string {
  let html = injectMeta(template, meta, { canonicalUrl: opts.canonicalUrl, backdrops: opts.assets?.backdrops });
  const ssr = opts.appHtml !== undefined && !!opts.snapshot;
  const head: string[] = [];
  for (const f of opts.assets?.fonts || []) head.push(`<link rel="preload" as="font" type="font/woff2" href="${f}" crossorigin />`);
  // Phase 4K-2: the browser builds the same image URLs as the server render (src/lib/imageSets.ts).
  const cdn = normalizeCdnBase(process.env.IMAGE_CDN_BASE);
  if (cdn) head.push(`<script>window.__TCF_IMG_BASE__=${JSON.stringify(cdn).replace(/</g, '\\u003c')}</script>`);
  // Photo sizes load from the CDN or Storage host, not this origin: open that connection at once.
  const imgOrigin = ssr ? photoOrigin(opts.snapshot!, cdn) : '';
  if (imgOrigin) html = html.replace('<head>', `<head>\n    <link rel="preconnect" href="${imgOrigin}" />`);
  if (head.length) html = html.replace('</head>', `    ${head.join('\n    ')}\n  </head>`);
  for (const c of opts.assets?.css || []) {
    const re = new RegExp(`<link rel="stylesheet"[^>]*href="${c.href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`);
    html = html.replace(re, `<style>${c.text.replace(/<\/style/gi, '<\\/style')}</style>`);
  }
  if (ssr) {
    // Take the entry script and its preloads out of <head>; bootScript loads them after paint.
    const modules: string[] = [];
    html = html.replace(/[ \t]*<script type="module"[^>]*\bsrc="([^"]+)"[^>]*><\/script>\n?/, (_m, src: string) => {
      modules.unshift(src);
      return '';
    });
    html = html.replace(/[ \t]*<link rel="modulepreload"[^>]*\bhref="([^"]+)"[^>]*>\n?/g, (_m, href: string) => {
      modules.push(href);
      return '';
    });
    for (const c of opts.assets?.routeChunks?.get(opts.route || '') || []) if (!modules.includes(c)) modules.push(c);
    const boot = modules.length ? bootScript(modules) : '';
    html = html.replace('<div id="root"></div>', `<div id="root">${opts.appHtml}</div>${snapshotScript(opts.snapshot!)}${boot}`);
  }
  return html;
}

export type RenderFn = (url: string, snapshot: SiteSnapshot) => Promise<string>;

/**
 * The storefront GET handler: SSR for public pages (falls back to the empty shell if data or
 * rendering fails, so the client still renders), the shell for client-only pages.
 */
export function createStorefrontHandler(opts: {
  template: string;
  render: RenderFn;
  assets?: ShellAssets;
  publicOrigin?: () => string | null | undefined;
  snapshot?: () => Promise<SiteSnapshot>;
}) {
  const loadSnapshot = opts.snapshot || (() => getSiteSnapshot());
  return async (req: Request, res: Response) => {
    const meta = await resolveMeta(req.path);
    const origin = opts.publicOrigin?.();
    const canonicalUrl = origin ? origin + (req.path === '/' ? '/' : req.path.replace(/\/+$/, '')) : undefined;
    const m = matchRoute(req.path);
    let appHtml: string | undefined;
    let snapshot: SiteSnapshot | undefined;
    if (isSsrPath(req.path)) {
      try {
        snapshot = snapshotForPage(await loadSnapshot(), m?.name === 'product' ? m.params.slug : undefined);
        appHtml = await opts.render(req.originalUrl || req.url, snapshot);
      } catch (e) {
        console.error(`SSR failed for ${req.path}; sending the client shell:`, e);
        appHtml = undefined;
      }
    }
    res.status(meta.status).setHeader('Cache-Control', 'no-cache');
    res.type('html').send(finishDocument(opts.template, meta, { canonicalUrl, assets: opts.assets, appHtml, snapshot, route: m?.name }));
  };
}

// ---- build assets (from dist/.vite/manifest.json) ----

const PAGE_MODULES: Partial<Record<RouteName, string>> = {
  home: 'src/storefront/pages/HomePage.tsx',
  shop: 'src/storefront/pages/ShopPage.tsx',
  collection: 'src/storefront/pages/CollectionPage.tsx',
  product: 'src/storefront/pages/ProductPage.tsx',
  scent: 'src/storefront/pages/ScentPage.tsx',
  scentFamily: 'src/storefront/pages/ScentPage.tsx',
  gifting: 'src/storefront/pages/GiftingPage.tsx',
  occasion: 'src/storefront/pages/GiftingPage.tsx',
  journal: 'src/storefront/pages/JournalPages.tsx',
  article: 'src/storefront/pages/JournalPages.tsx',
  infoAll: 'src/storefront/pages/InfoAllPage.tsx',
  unsubscribe: 'src/storefront/pages/UnsubscribePage.tsx'
};

/**
 * The two fonts above the fold: Pinyon Script (the script word of every hero title, the home
 * page's largest text) and Cormorant Garamond 400 (headings). Nunito body text swaps in.
 */
export const PRELOAD_FONTS = [/pinyon-script-latin-400-normal/, /cormorant-garamond-latin-400-normal/];

type Manifest = Record<string, { file: string; imports?: string[]; assets?: string[]; css?: string[]; isEntry?: boolean }>;

export function routeChunks(manifest: Manifest): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const entry = Object.values(manifest).find((e) => e.isEntry);
  const skip = new Set<string>([entry?.file || '', ...(entry?.imports || []).map((k) => manifest[k]?.file)]);
  for (const [route, mod] of Object.entries(PAGE_MODULES)) {
    const e = manifest[mod!];
    if (!e) continue;
    const files = [e.file, ...(e.imports || []).map((k) => manifest[k]?.file)].filter((f): f is string => Boolean(f) && !skip.has(f!));
    out.set(route, [...new Set(files)].map((f) => `/${f}`));
  }
  return out;
}

export function preloadFonts(manifest: Manifest): string[] {
  const files = new Set<string>();
  for (const e of Object.values(manifest)) for (const a of e.assets || []) if (a.endsWith('.woff2')) files.add(a);
  return PRELOAD_FONTS.map((re) => [...files].find((f) => re.test(f))).filter((f): f is string => Boolean(f)).map((f) => `/${f}`);
}
