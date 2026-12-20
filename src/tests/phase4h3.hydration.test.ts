// @vitest-environment jsdom
/**
 * Phase 4H3: hydrating server-rendered pages produces no mismatch warnings. The HTML comes from the
 * real renderer (src/entry-server.tsx) and is hydrated by the real browser App from the same
 * snapshot. Mocked: the lazy Firebase gate (no SDK, no network), so this is a unit test.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { createElement } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import path from 'path';
import type { ViteDevServer } from 'vite';
import type { SiteSnapshot } from '../lib/siteSnapshot';

/**
 * The server render runs in its own Vite SSR module graph (its own react-router and app modules,
 * as on the real server), so nothing it provides leaks into the browser-side hydration below.
 */
let vite: ViteDevServer;
let serverRender: (url: string, s: SiteSnapshot) => Promise<string>;
beforeAll(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const { createServer } = await import('vite');
  vite = await createServer({ configFile: false, root: path.resolve(__dirname, '../..'), logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, ssr: { noExternal: ['react-router'] } });
  serverRender = (await vite.ssrLoadModule('/src/entry-server.tsx')).render;
}, 60000);
afterAll(() => vite?.close());

vi.mock('../lib/firebaseLazy', () => ({
  whenLive: () => new Promise(() => {}),
  liveSubscription: () => () => {},
  loadFirebase: () => new Promise(() => {}),
  loadFirestore: () => new Promise(() => {}),
  loadAuth: () => new Promise(() => {})
}));

const V = (id: string, size: string, price: number | null, option: string | null = null) => ({ id, size, option, price, weight: '100 g', burnTime: '20 hrs', image: '', fragrances: null });
const product = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, slug: id, name, price: 349, priceStatus: 'active', isActive: true, isHistorical: false, inStock: true, inventoryStatus: 'in_stock', collection: 'jar-candles',
  image: `https://img.example/${id}.jpg`, description: `${name} description.`, fragrances: ['Vanilla', 'Rose'], variants: [V(`${id}-100`, '100 g', 349), V(`${id}-200`, '200 g', 449)], ...extra
});
export const SNAPSHOT: SiteSnapshot = JSON.parse(
  JSON.stringify({
    products: [product('saffron-jar', 'Saffron Jar'), product('teddy', 'Teddy Candle', { collection: 'flower-candles' }), product('bouquet', 'Rose Bouquet', { price: 0, priceStatus: 'missing', variants: [V('b-1', 'One bouquet', null)] })],
    taxonomy: { collections: [{ slug: 'jar-candles', name: 'Jar Candles', description: 'Poured in glass.' }], scentFamilies: [], occasions: [] },
    settings: {},
    pages: [
      { slug: 'first-light', type: 'journal', title: 'First light', body: 'A short story.', published: true, publishedAt: '2026-11-01' },
      { slug: 'shipping', type: 'info', title: 'Shipping', body: 'We ship across India.', published: true, sortOrder: 1 },
      { slug: 'contact', type: 'contact', title: 'Contact', body: 'Studio, Pune', published: true }
    ]
  })
);

let root: Root | null = null;
beforeEach(() => {
  (window as any).scrollTo = () => {};
  (window as any).matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
  (window as any).IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  delete window.__TCF_DATA__;
  document.body.innerHTML = '';
  localStorage.clear();
});

async function hydrate(url: string, before?: () => void) {
  const html = await serverRender(url, SNAPSHOT);
  window.history.pushState({}, '', url);
  document.body.innerHTML = `<div id="root">${html}</div>`;
  window.__TCF_DATA__ = SNAPSHOT;
  before?.();
  const { default: App } = await import('../App');
  const errors: unknown[] = [];
  const consoleErr = vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')));
  const container = document.getElementById('root')!;
  await act(async () => {
    root = hydrateRoot(container, createElement(App, { snapshot: SNAPSHOT }), { onRecoverableError: (e) => void errors.push(e) });
  });
  // Lazy page chunks resolve, then hydration of the suspended page finishes.
  for (let i = 0; i < 20 && container.querySelector('[aria-busy="true"]'); i++) await act(() => new Promise((r) => setTimeout(r, 25)));
  await act(() => new Promise((r) => setTimeout(r, 50)));
  consoleErr.mockRestore();
  return { html, errors, container };
}

describe('4H3 hydration', () => {
  for (const url of ['/', '/products/saffron-jar', '/collections/jar-candles', '/shop', '/journal', '/journal/first-light', '/info', '/scent', '/gifting', '/products/bouquet', '/no-such-page']) {
    it(`${url} hydrates with no mismatch warnings`, async () => {
      const { html, errors, container } = await hydrate(url);
      expect(html.length).toBeGreaterThan(500);
      expect(errors).toEqual([]);
      expect(container.querySelector('.sf')).not.toBeNull();
    });
  }

  it('a saved cart on this device does not break hydration (restored right after)', async () => {
    const { errors, container } = await hydrate('/products/saffron-jar', () =>
      localStorage.setItem('the_calm_flame_cart_v2', JSON.stringify([{ productId: 'saffron-jar', variantId: 'saffron-jar-100', fragrance: 'Vanilla', quantity: 2 }]))
    );
    expect(errors).toEqual([]);
    expect(container.querySelector('a[href="/cart"]')?.getAttribute('aria-label')).toMatch(/2 items/);
  });

  it("renders the server snapshot: names, prices, 'Price coming soon'", async () => {
    const render = serverRender;
    // The page's own price (not just a card's): the first priced variant is chosen on the server.
    const page = await render('/products/saffron-jar', SNAPSHOT);
    expect(page).toMatch(/aria-live="polite"[^>]*><span class="serif">₹349</);
    expect(page).toContain('Choose a fragrance'); // fixture offers fragrances: one must be picked first
    expect(await render('/products/bouquet', SNAPSHOT)).toContain('Price coming soon');
    expect(await render('/collections/jar-candles', SNAPSHOT)).toContain('Saffron Jar');
  });
});
