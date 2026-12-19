/**
 * Phase 4H3 server rendering against the Firestore emulator. No mocks: products are seeded with
 * firebase-admin, the snapshot is read by the real loader, pages are rendered by the real
 * renderer (src/entry-server.tsx) through the real storefront handler.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { getAdminDb } from '../../server/firestoreAdmin';
import { createStorefrontHandler, getSiteSnapshot, invalidateSiteSnapshot, readSiteSnapshot } from '../../server/ssr';
import { render } from '../../entry-server';
import { clearFirestore } from './helpers';

const TEMPLATE = `<!doctype html><html lang="en"><head><title>x</title><meta name="description" content="x" /><meta property="og:title" content="x" /><meta property="og:description" content="x" /></head><body><div id="root"></div><script type="module" src="/assets/index.js"></script></body></html>`;
const V = (id: string, size: string, price: number | null) => ({ id, size, option: null, price, weight: '', burnTime: '', image: '', fragrances: null });

async function seed(id: string, data: Record<string, any>) {
  await getAdminDb().collection('products').doc(id).set({ id, slug: id, name: id, isActive: true, isHistorical: false, priceStatus: 'active', inStock: true, inventoryStatus: 'in_stock', availableStock: 10, collection: 'jar-candles', ...data });
}

function site() {
  const a = express();
  a.get('*', createStorefrontHandler({ template: TEMPLATE, render }));
  return a;
}

describe('4H3 server rendering (emulator)', () => {
  beforeEach(async () => {
    await clearFirestore();
    invalidateSiteSnapshot();
    await seed('ssr-jar', { name: 'Seeded Saffron Jar', price: 349, variants: [V('ssr-jar-100', '100 g', 349)] });
    await seed('ssr-unpriced', { name: 'Seeded Bouquet', price: 0, priceStatus: 'missing', variants: [V('ssr-b-1', 'One bouquet', null)] });
    await seed('ssr-hidden', { name: 'Hidden Candle', price: 199, isActive: false });
  });

  it('SSR output contains the name and price of a seeded product, plus its data and JSON-LD', async () => {
    const res = await request(site()).get('/products/ssr-jar');
    expect(res.status).toBe(200);
    const root = /<div id="root">([\s\S]*)<\/div><script>window.__TCF_DATA__=/.exec(res.text)?.[1] || '';
    expect(root).toContain('Seeded Saffron Jar');
    expect(root).toMatch(/aria-live="polite"[^>]*><span class="serif">₹349</);
    expect(root).toContain('Add to cart · ₹349');
    expect(res.text).toContain('window.__TCF_DATA__=');
    expect(res.text).toContain('application/ld+json');
    expect(res.text).toContain('<title>Seeded Saffron Jar');
  });

  it("an unpriced product renders 'Price coming soon' and is not buyable", async () => {
    const res = await request(site()).get('/products/ssr-unpriced');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Price coming soon');
    expect(res.text).not.toMatch(/Add to cart · ₹/);
  });

  it('404 still works: unknown and inactive products, unknown paths', async () => {
    for (const p of ['/products/nope', '/products/ssr-hidden', '/no-such-page']) {
      const res = await request(site()).get(p);
      expect(res.status, p).toBe(404);
      expect(res.text, p).toContain('Error 404');
      expect(res.text, p).not.toContain('application/ld+json');
    }
  });

  it('collections and home render server-side; client-only pages get the empty shell', async () => {
    const coll = await request(site()).get('/collections/jar-candles');
    expect(coll.status).toBe(200);
    expect(coll.text).toContain('Seeded Saffron Jar');
    const home = await request(site()).get('/');
    expect(home.text).toMatch(/<div id="root">(<link [^>]*>)*<div class="sf">/);
    for (const p of ['/cart', '/checkout', '/account', '/sign-in', '/build-a-box']) {
      const res = await request(site()).get(p);
      expect(res.text, p).toContain('<div id="root"></div>');
      expect(res.text, p).not.toContain('__TCF_DATA__');
    }
  });

  it('the snapshot holds public data only and is cached for 60 s until invalidated', async () => {
    const s = await readSiteSnapshot();
    expect(s.products.map((p) => p.id).sort()).toEqual(['ssr-jar', 'ssr-unpriced']);
    const t0 = Date.now();
    const a = await getSiteSnapshot(t0);
    await seed('ssr-new', { name: 'Brand New Candle', price: 149 });
    expect((await getSiteSnapshot(t0 + 30_000)).products.some((p) => p.id === 'ssr-new')).toBe(false);
    expect(await getSiteSnapshot(t0 + 30_000)).toBe(a);
    expect((await getSiteSnapshot(t0 + 61_000)).products.some((p) => p.id === 'ssr-new')).toBe(true);
    await getAdminDb().collection('products').doc('ssr-new').update({ name: 'Renamed Candle' });
    invalidateSiteSnapshot();
    expect((await getSiteSnapshot()).products.find((p) => p.id === 'ssr-new')?.name).toBe('Renamed Candle');
  });
});
