/**
 * Phase 4H3 server pieces without Firestore (mocks/fixtures only): document assembly, the
 * inlined data escaping, which routes are server-rendered, manifest hints, the admin cache route.
 */
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { finishDocument, isSsrPath, routeChunks, preloadFonts } from '../server/ssr';
import { snapshotScript, type SiteSnapshot } from '../lib/siteSnapshot';
import { app } from '../../server';

const TEMPLATE = `<html><head><title>x</title><meta name="description" content="x" /><script type="module" crossorigin src="/assets/index-e1.js"></script>
<link rel="modulepreload" crossorigin href="/assets/runtime-r1.js">
<link rel="stylesheet" crossorigin href="/assets/index-a1.css"></head><body><div id="root"></div></body></html>`;
const SNAP: SiteSnapshot = { products: [], taxonomy: { collections: [], scentFamilies: [], occasions: [] }, settings: {}, pages: [] };

describe('4H3 server rendering pieces', () => {
  it('server-renders the public pages and 404s; cart, checkout, account, sign-in, build-a-box stay client-only', () => {
    for (const p of ['/', '/shop', '/collections/jar-candles', '/products/x', '/scent', '/gifting', '/journal', '/journal/a', '/info', '/nope']) expect(isSsrPath(p), p).toBe(true);
    for (const p of ['/cart', '/checkout', '/account', '/sign-in', '/build-a-box', '/order/TCF-1/confirmed', '/support']) expect(isSsrPath(p), p).toBe(false);
  });

  it('inlines the data so no value can close the script tag', () => {
    const s = snapshotScript({ ...SNAP, pages: [{ slug: 'a', type: 'journal', title: '</script><script>alert(1)</script>', body: 'x\u2028y', published: true } as any] });
    expect(s.match(/<\/script>/g)).toHaveLength(1);
    expect(s).toContain('\\u003c/script>');
    expect(s).not.toContain('\u2028');
    expect(JSON.parse(s.slice('<script>window.__TCF_DATA__='.length, -'</script>'.length)).pages[0].title).toContain('</script>');
  });

  it('assembles the page: app HTML, data, inlined CSS, font preloads, scripts after paint', () => {
    const html = finishDocument(TEMPLATE, { status: 200, title: 'T', description: 'D' }, {
      appHtml: '<div class="sf">hi</div>',
      snapshot: SNAP,
      route: 'home',
      assets: { css: [{ href: '/assets/index-a1.css', text: 'body{color:red}' }], fonts: ['/assets/nunito-latin-400-normal-x.woff2'], routeChunks: new Map([['home', ['/assets/HomePage-x.js']]]) }
    });
    expect(html).toContain('<div id="root"><div class="sf">hi</div></div><script>window.__TCF_DATA__=');
    expect(html).toContain('<style>body{color:red}</style>');
    expect(html).not.toContain('rel="stylesheet"');
    expect(html).toContain('<link rel="preload" as="font" type="font/woff2" href="/assets/nunito-latin-400-normal-x.woff2" crossorigin />');
    // The app's scripts are not in <head>: the boot script loads entry, preloads and page chunk after paint.
    expect(html).not.toContain('<script type="module"');
    expect(html).not.toContain('rel="modulepreload"');
    expect(html).toContain('var m=["/assets/index-e1.js","/assets/runtime-r1.js","/assets/HomePage-x.js"]');
    expect(html.indexOf('__TCF_DATA__')).toBeLessThan(html.indexOf('var m=['));
    expect(html).toMatch(/addEventListener\('load',soon\)/);
    // Client-only page: empty root, no data, no page-chunk preload.
    const shell = finishDocument(TEMPLATE, { status: 200, title: 'T', description: 'D' }, { route: 'home', assets: { routeChunks: new Map([['home', ['/assets/HomePage-x.js']]]) } });
    expect(shell).toContain('<div id="root"></div>');
    expect(shell).not.toContain('__TCF_DATA__');
    expect(shell).toContain('<script type="module" crossorigin src="/assets/index-e1.js"></script>');
    expect(shell).not.toContain('HomePage-x.js');
    expect(shell).not.toContain('var m=[');
  });

  it('reads page chunks and the two above-the-fold fonts from the Vite manifest', () => {
    const manifest = {
      'index.html': { file: 'assets/index-1.js', isEntry: true, imports: ['_shared'], assets: ['assets/cormorant-garamond-latin-400-normal-a.woff2', 'assets/nunito-latin-400-normal-b.woff2', 'assets/nunito-latin-700-normal-c.woff2', 'assets/pinyon-script-latin-400-normal-d.woff2'] },
      _shared: { file: 'assets/shared-2.js' },
      _card: { file: 'assets/card-3.js' },
      'src/storefront/pages/HomePage.tsx': { file: 'assets/HomePage-4.js', imports: ['_shared', '_card'] }
    };
    expect(routeChunks(manifest).get('home')).toEqual(['/assets/HomePage-4.js', '/assets/card-3.js']);
    expect(preloadFonts(manifest)).toEqual(['/assets/pinyon-script-latin-400-normal-d.woff2', '/assets/cormorant-garamond-latin-400-normal-a.woff2']);
  });

  it('the cache refresh endpoint is admin-only', async () => {
    expect((await request(app).post('/api/admin/storefront-cache/invalidate')).status).toBe(401);
    expect((await request(app).post('/api/admin/storefront-cache/invalidate').set('Authorization', 'Bearer nope')).status).toBe(401);
  });

  it('the Firebase SDK is not imported statically by anything the storefront paints first', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const files = ['context/CatalogContext.tsx', 'context/TaxonomyContext.tsx', 'context/StoreSettingsContext.tsx', 'context/AuthContext.tsx', 'context/CartContext.tsx', 'context/WishlistContext.tsx', 'storefront/hooks/usePages.ts', 'storefront/hooks/useReviews.ts', 'storefront/components/Reviews.tsx', 'App.tsx', 'main.tsx'];
    for (const f of files) {
      const src = fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');
      expect(src, f).not.toMatch(/^import (?!type)[^;]*from '(firebase\/[a-z]+|[./]+lib\/firebase|[./]+services\/(account|reviews)Service)';/m);
    }
  });
});
