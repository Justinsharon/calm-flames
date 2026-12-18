/**
 * Phase 4H2 unit tests: Build your own box with FLAT pricing (owner rules in launch-pack/box.json),
 * box items as specific variants at the product's `boxSize`, optional per-candle fragrance, and the
 * launch-pack importer's box report. Pure functions only: no Firestore, no network, no mocks.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import type { Product } from '../types';
import { priceCart, resolveBoxSlot } from '../server/quote';
import { productFromDoc } from '../lib/productMapping';
import { lineKey, normalizeLines } from '../lib/cartLines';
import type { StoreSettings } from '../lib/storeSettings';
import { parseStoreSettings } from '../lib/storeSettings';
import { readBoxRules, boxSizeByProduct, formatBoxSettingsForOwner } from '../../scripts/catalog/importLaunchPack';

const V = (id: string, size: string, option: string | null, price: number | null, fragrances: string[] | null = null) => ({ id, size, option, price, weight: '', burnTime: '', image: '', fragrances });
const stock = { isActive: true, inStock: true, inventoryStatus: 'in_stock', availableStock: 50 };
// Fixture products (test values, not shop data).
const pillar = productFromDoc('pillar', {
  name: 'Pillar', ...stock, boxSize: 'Small', optionLabel: 'Colour', options: ['Ivory', 'Burgundy'], fragrances: ['Sandalwood', 'Vanilla'],
  variants: [V('pillar-s-ivory', 'Small', 'Ivory', 499), V('pillar-s-burgundy', 'Small', 'Burgundy', 499), V('pillar-m-ivory', 'Medium', 'Ivory', 599), V('pillar-s-ghost', 'Small', 'Ghost', 499)]
});
const shell = productFromDoc('shell', { name: 'Shell', ...stock, boxSize: '100 g', fragrances: [], variants: [V('shell-100', '100 g', null, 299), V('shell-200', '200 g', null, 399)] });
const flower = productFromDoc('flower', { name: 'Flower', ...stock, boxSize: 'One flower', optionLabel: 'Colour', options: ['Red'], fragrances: ['Rose'], variants: [V('flower-red', 'One flower', 'Red', null)] });
const notInBoxes = productFromDoc('jar', { name: 'Jar', ...stock, boxSize: null, boxEligible: true, variants: [V('jar-100', '100 g', null, 199)] });
const unpriced = productFromDoc('bouquet', { name: 'Bouquet', ...stock, boxSize: 'One size', variants: [V('bouquet-one', 'One size', null, null)] });
const catalog = new Map<string, Product>([pillar, shell, flower, notInBoxes, unpriced].map((p) => [p.id, p]));

// The owner's sizes from launch-pack/box.json (5 → 1250, 7 → 2000, 10 → 3000), as Admin would save them.
const rules = readBoxRules('launch-pack');
const SETTINGS: StoreSettings = parseStoreSettings({ buildABox: { sizes: rules.sizes, ribbons: rules.ribbons, addOns: [] } });
const five = (over: any = {}) => ({
  kind: 'box',
  boxSize: 5,
  productIds: ['pillar', 'pillar', 'shell', 'shell', 'pillar'],
  variantIds: ['pillar-s-ivory', 'pillar-s-burgundy', 'shell-100', 'shell-100', 'pillar-s-ivory'],
  quantity: 1,
  ...over
});
const quote = (items: unknown, s: StoreSettings = SETTINGS) => priceCart(items, catalog, s, { checkStock: true });

describe('box pricing is flat (owner rule)', () => {
  it('the box size price is the whole price of the filled box', () => {
    for (const [count, price] of [[5, 1250], [7, 2000], [10, 3000]]) {
      const ids = Array.from({ length: count }, () => 'shell');
      const r = quote([{ kind: 'box', boxSize: count, productIds: ids, variantIds: ids.map(() => 'shell-100'), quantity: 2 }]);
      if (!r.ok) throw new Error(r.error);
      expect(r.lines[0]).toMatchObject({ kind: 'box', boxSize: count, boxPrice: price, unitPrice: price, totalPrice: price * 2 });
      expect(r.subtotal).toBe(price * 2);
      expect(r.demand).toEqual([{ productId: 'shell', quantity: count * 2 }]);
    }
  });

  it('ignores any price the client sends (tampered box, slot or line prices)', () => {
    const r = quote([five({ price: 1, unitPrice: 1, totalPrice: 1, boxPrice: 1, prices: [1, 1, 1, 1, 1] })]);
    if (!r.ok) throw new Error(r.error);
    expect(r.subtotal).toBe(1250);
  });

  it('add-ons (when the owner configures any) are the only extra', () => {
    const s = parseStoreSettings({ buildABox: { sizes: rules.sizes, ribbons: [], addOns: [{ name: 'Matchbox', price: 99 }] } });
    const r = quote([five({ addOns: ['Matchbox'] })], s);
    if (!r.ok) throw new Error(r.error);
    expect(r.lines[0]).toMatchObject({ unitPrice: 1250 + 99 });
  });

  it('records the chosen variant and optional fragrance per candle', () => {
    const r = quote([five({ fragrances: ['Vanilla', null, null, '', 'Sandalwood'] })]);
    if (!r.ok) throw new Error(r.error);
    const box = r.lines[0] as any;
    expect(box.contents[0]).toEqual({ productId: 'pillar', productName: 'Pillar', variantId: 'pillar-s-ivory', size: 'Small', option: 'Ivory', fragrance: 'Vanilla' });
    expect(box.contents[1]).toEqual({ productId: 'pillar', productName: 'Pillar', variantId: 'pillar-s-burgundy', size: 'Small', option: 'Burgundy' });
    expect(box.contents[2]).not.toHaveProperty('unitPrice');
  });
});

describe('box refusals', () => {
  it.each([
    ['wrong count for the size', five({ productIds: ['shell'], variantIds: ['shell-100'] }), /exactly 5/],
    ['size not configured', five({ boxSize: 6 }), /size is not available/],
    ['item not allowed in boxes', five({ productIds: ['jar', 'shell', 'shell', 'shell', 'shell'], variantIds: ['jar-100', 'shell-100', 'shell-100', 'shell-100', 'shell-100'] }), /cannot go in a gift box/],
    ['wrong size', five({ variantIds: ['pillar-m-ivory', 'pillar-s-burgundy', 'shell-100', 'shell-100', 'pillar-s-ivory'] }), /only at Small/],
    ['wrong size (no-option product)', five({ variantIds: ['pillar-s-ivory', 'pillar-s-burgundy', 'shell-200', 'shell-100', 'pillar-s-ivory'] }), /only at 100 g/],
    ['option not in the product', five({ variantIds: ['pillar-s-ghost', 'pillar-s-burgundy', 'shell-100', 'shell-100', 'pillar-s-ivory'] }), /not available/],
    ['unknown variant', five({ variantIds: ['nope', 'pillar-s-burgundy', 'shell-100', 'shell-100', 'pillar-s-ivory'] }), /not available/],
    ['missing variant', five({ variantIds: undefined }), /Choose a colour/],
    ['fragrance not in the list', five({ fragrances: ['Oud', null, null, null, null] }), /fragrance is not available/],
    ['fragrance on a candle without fragrances', five({ fragrances: [null, null, 'Rose', null, null] }), /fragrance is not available/],
    ['unpriced product', five({ productIds: ['bouquet', 'shell', 'shell', 'shell', 'shell'], variantIds: ['bouquet-one', 'shell-100', 'shell-100', 'shell-100', 'shell-100'] }), /verified retail price/],
    ['unpriced variant', five({ productIds: ['flower', 'shell', 'shell', 'shell', 'shell'], variantIds: ['flower-red', 'shell-100', 'shell-100', 'shell-100', 'shell-100'] }), /verified retail price|does not have a price/],
    ['variantIds of the wrong length', five({ variantIds: ['shell-100'] }), /Invalid gift box contents/],
    ['fragrances of the wrong length', five({ fragrances: ['Vanilla'] }), /Invalid gift box contents/]
  ])('%s', (_n, line, re) => {
    const r = quote([line]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(re);
  });

  it('a product without a box size is refused even if boxEligible is true', () => {
    expect(resolveBoxSlot(notInBoxes, 'jar-100', null)).toMatchObject({ ok: false });
  });
});

describe('box line keys', () => {
  it('a different fragrance or colour is a different box; slot order is not', () => {
    const a = five({ fragrances: ['Vanilla', null, null, null, null] }) as any;
    const b = five({ fragrances: ['Sandalwood', null, null, null, null] }) as any;
    expect(lineKey(a)).not.toBe(lineKey(b));
    const reordered = { ...a, productIds: [...a.productIds].reverse(), variantIds: [...a.variantIds].reverse(), fragrances: [...a.fragrances].reverse() };
    expect(lineKey(reordered)).toBe(lineKey(a));
    expect(normalizeLines([reordered])).toEqual(normalizeLines([a]));
  });
});

describe('launch pack box rules (real launch-pack/box.json)', () => {
  it('reads the owner sizes and maps every listed product to its box size', () => {
    expect(rules.pricing).toBe('flat');
    expect(rules.sizes).toEqual([
      { count: 5, name: 'Petite box', price: 1250 },
      { count: 7, name: 'Classic box', price: 2000 },
      { count: 10, name: 'Grand box', price: 3000 }
    ]);
    const m = boxSizeByProduct(rules);
    expect(m.get('spiral-pillar')).toBe('Small');
    expect(m.get('rose-gold-coconut')).toBe('100 g');
    expect(m.get('gold-leaf-urli')).toBe('3.5 inch');
    expect(m.get('lily-flower')).toBe('One flower');
    expect(m.has('garden-basket-bouquet')).toBe(false);
    expect(m.size).toBe(19);
  });

  it('prints the exact values for the owner to copy into Admin → Store settings', () => {
    const text = formatBoxSettingsForOwner(rules);
    expect(text).toContain('5 candles · Petite box · ₹1250');
    expect(text).toContain('10 candles · Grand box · ₹3000');
    expect(text).toContain('Ribbons: Blush, Ivory, Wine');
  });

  it('box.json is valid JSON with only flat pricing', () => {
    expect(JSON.parse(fs.readFileSync('launch-pack/box.json', 'utf8')).pricing).toBe('flat');
  });
});

describe('4H2 responsive backdrops', () => {
  it('builds srcsets from the Vite manifest and preloads only the page backdrop', async () => {
    const { backdropSrcsets, injectMeta } = await import('../server/seo');
    const map = backdropSrcsets({
      '_b.js': { file: 'assets/b.js', assets: ['assets/x029-640-AbC1.avif', 'assets/x029-1200-dEf2.avif', 'assets/x029-640-zz.webp', 'assets/lotus-urli-640-q_1.avif'] }
    });
    expect(map.get('x029')).toBe('/assets/x029-640-AbC1.avif 640w, /assets/x029-1200-dEf2.avif 1200w');
    expect(map.get('lotus-urli')).toBe('/assets/lotus-urli-640-q_1.avif 640w');
    const html = injectMeta('<html><head><title>x</title></head></html>', { status: 200, title: 't', description: 'd', backdrop: 'x029' } as any, { backdrops: map });
    expect(html).toContain('rel="preload" as="image" type="image/avif"');
    expect(html).toContain('imagesrcset="/assets/x029-640-AbC1.avif 640w, /assets/x029-1200-dEf2.avif 1200w"');
    expect(html.match(/rel="preload" as="image"/g)).toHaveLength(1);
    const none = injectMeta('<html><head><title>x</title></head></html>', { status: 200, title: 't', description: 'd' }, { backdrops: map });
    expect(none).not.toContain('type="image/avif"');
  });

  it('every generated backdrop stays within 180 KB at its widest', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const dir = path.resolve(__dirname, '../assets/backdrops');
    const files = fs.readdirSync(dir);
    const widest = new Map<string, number>();
    for (const f of files) {
      const m = /^(.+)-(\d+)\.(avif|webp|jpg)$/.exec(f);
      if (!m) continue;
      const k = `${m[1]}.${m[3]}`;
      widest.set(k, Math.max(widest.get(k) ?? 0, Number(m[2])));
    }
    expect(widest.size).toBe(30); // 10 backdrops × 3 formats (5 home-hero slides added)
    for (const [k, w] of widest) {
      const [name, ext] = k.split('.');
      expect(fs.statSync(path.join(dir, `${name}-${w}.${ext}`)).size).toBeLessThanOrEqual(180 * 1024);
    }
  });
});
