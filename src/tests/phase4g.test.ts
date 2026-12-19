/**
 * Phase 4G unit tests: variant pricing in the server quote, product mapping, the launch-pack
 * importer's pure parts (against the real launch-pack/ files) and storefront helpers.
 * No Firestore, no network, no mocks.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import type { Product } from '../types';
import { priceCart } from '../server/quote';
import { productFromDoc } from '../lib/productMapping';
import { lowestVariantPrice, parseVariants, validateVariants, allowedFragrances } from '../lib/variants';
import { quickAddChoice, priceLabel } from '../lib/storefront';
import { lineKey } from '../lib/cartLines';
import { variantDetail } from '../lib/lineDetail';
import { readLaunchPack, validatePack, htmlToMarkdown, journalArticle, slugify, COLLECTION_BY_NAME } from '../../scripts/catalog/importLaunchPack';
import { boxVariants } from '../storefront/pages/BuildBoxPage';

const V = (id: string, size: string, option: string | null, price: number | null, fragrances: string[] | null = null) => ({ id, size, option, price, weight: '', burnTime: '', image: '', fragrances });
// Fixture products (test values, not shop data).
const pillar = productFromDoc('pillar', {
  name: 'Pillar', isActive: true, price: 1, priceStatus: 'active', inStock: true, inventoryStatus: 'in_stock', availableStock: 50,
  optionLabel: 'Colour', options: ['Ivory', 'Burgundy'], fragrances: ['Sandalwood', 'Vanilla'],
  variants: [V('pillar-s-ivory', 'Small', 'Ivory', 499), V('pillar-m-ivory', 'Medium', 'Ivory', 599), V('pillar-l-burgundy', 'Large', 'Burgundy', 899)]
});
const wooden = productFromDoc('wooden', {
  name: 'Wooden Jar', isActive: true, inStock: true, inventoryStatus: 'in_stock', optionLabel: 'Design', options: ['Flowers'], fragrances: [],
  variants: [V('wooden-150-flowers', '150 g', 'Flowers', 549, ['Oud', 'Coffee'])]
});
const coconut = productFromDoc('coconut', { name: 'Coconut', isActive: true, inStock: true, inventoryStatus: 'in_stock', fragrances: [], variants: [V('coconut-100', '100 g', null, 299), V('coconut-200', '200 g', null, 399)] });
const bouquet = productFromDoc('bouquet', { name: 'Bouquet', isActive: true, price: 999, priceStatus: 'active', optionLabel: 'Message card', options: ['No card', 'Add a message card'], fragrances: ['Rose'], variants: [V('bouquet-card', 'One size', 'Add a message card', null), V('bouquet-none', 'One size', 'No card', null)] });
const plain = productFromDoc('plain', { name: 'Plain', isActive: true, price: 350, priceStatus: 'active', inStock: true, inventoryStatus: 'in_stock' });
const catalog = new Map<string, Product>([pillar, wooden, coconut, bouquet, plain].map((p) => [p.id, p]));
const quote = (items: unknown) => priceCart(items, catalog, null, { checkStock: true });

describe('product mapping with variants', () => {
  it('card price = lowest priced variant; the doc price is never trusted', () => {
    expect(pillar).toMatchObject({ price: 499, priceStatus: 'active', optionLabel: 'Colour', options: ['Ivory', 'Burgundy'] });
    expect(bouquet).toMatchObject({ price: 0, priceStatus: 'missing' }); // doc said 999 / active
    expect(lowestVariantPrice(parseVariants([V('a', 'S', null, null), V('b', 'M', null, 0)]))).toBe(0);
    expect(parseVariants([{ id: 'Bad Id', size: 'S' }, { id: 'ok', size: 'S', price: -5 }, { id: 'ok', size: 'M' }])).toEqual([expect.objectContaining({ id: 'ok', price: null })]);
  });
  it('variant fragrance lists override the product list', () => {
    expect(allowedFragrances(wooden, wooden.variants![0])).toEqual(['Oud', 'Coffee']);
    expect(allowedFragrances(pillar, pillar.variants![0])).toEqual(['Sandalwood', 'Vanilla']);
  });
  it('admin validation', () => {
    expect(validateVariants([V('a-1', 'S', 'Teal', 10)], ['Ivory'])).toMatch(/not in the product's options/);
    expect(validateVariants([V('a-1', 'S', null, 10), V('a-1', 'M', null, 10)], [])).toMatch(/twice/);
    expect(validateVariants([V('a-1', 'S', null, 0)], [])).toMatch(/above ₹0/);
    expect(validateVariants([V('a-1', 'S', null, null)], [])).toBeNull();
  });
});

describe('server quote prices every line from the Firestore variant', () => {
  it('ignores a tampered client price and quotes a mixed cart', () => {
    const r = quote([
      { productId: 'pillar', variantId: 'pillar-m-ivory', fragrance: 'Vanilla', quantity: 2, price: 1, unitPrice: 1, totalPrice: 2 },
      { productId: 'wooden', variantId: 'wooden-150-flowers', fragrance: 'Oud', quantity: 1 },
      { productId: 'coconut', variantId: 'coconut-200', quantity: 3 },
      { productId: 'plain', quantity: 1 }
    ]);
    if (!r.ok) throw new Error(r.error);
    expect(r.subtotal).toBe(599 * 2 + 549 + 399 * 3 + 350);
    expect(r.lines[0]).toMatchObject({ variantId: 'pillar-m-ivory', size: 'Medium', option: 'Ivory', optionLabel: 'Colour', fragrance: 'Vanilla', unitPrice: 599, totalPrice: 1198 });
    expect(r.lines[2]).toMatchObject({ size: '200 g', option: null, unitPrice: 399 });
    expect(r.lines[2]).not.toHaveProperty('fragrance');
    expect(r.demand).toEqual(expect.arrayContaining([{ productId: 'pillar', quantity: 2 }, { productId: 'coconut', quantity: 3 }]));
  });
  it.each([
    [{ productId: 'pillar', quantity: 1 }, /Choose a size and colour/],
    [{ productId: 'pillar', variantId: 'pillar-xl-teal', fragrance: 'Vanilla', quantity: 1 }, /not available/],
    [{ productId: 'pillar', variantId: 'coconut-100', fragrance: 'Vanilla', quantity: 1 }, /not available/], // another product's variant
    [{ productId: 'pillar', variantId: 'pillar-s-ivory', quantity: 1 }, /Choose a fragrance/],
    [{ productId: 'pillar', variantId: 'pillar-s-ivory', fragrance: 'Oud', quantity: 1 }, /fragrance is not available/],
    [{ productId: 'wooden', variantId: 'wooden-150-flowers', fragrance: 'Vanilla', quantity: 1 }, /fragrance is not available/], // product list doesn't apply
    [{ productId: 'coconut', variantId: 'coconut-100', fragrance: 'Rose', quantity: 1 }, /no fragrance choice/],
    [{ productId: 'plain', variantId: 'x', quantity: 1 }, /not available/],
    [{ productId: 'bouquet', variantId: 'bouquet-card', fragrance: 'Rose', quantity: 1 }, /verified retail price/]
  ])('refuses %#', (line, re) => {
    const r = quote([line]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(re);
  });
  it('an unpriced variant of an otherwise priced product is refused', () => {
    const mixed = productFromDoc('mixed', { name: 'Mixed', isActive: true, inStock: true, inventoryStatus: 'in_stock', variants: [V('mixed-s', 'S', null, 300), V('mixed-l', 'L', null, null)] });
    const r = priceCart([{ productId: 'mixed', variantId: 'mixed-l', quantity: 1 }], new Map([['mixed', mixed]]), null, { checkStock: true });
    expect(r).toMatchObject({ ok: false, error: 'Mixed (L) does not have a price yet and cannot be ordered.' });
  });
  it('the same product in two variants or fragrances is two cart lines', () => {
    expect(lineKey({ productId: 'pillar', variantId: 'a', fragrance: 'Oud', quantity: 1 })).not.toBe(lineKey({ productId: 'pillar', variantId: 'a', fragrance: 'Vanilla', quantity: 1 }));
    expect(variantDetail({ size: 'Medium', option: 'Ivory', fragrance: 'Vanilla' })).toBe('Medium · Ivory · Vanilla');
  });
});

describe('storefront helpers', () => {
  it('one-tap add only with a single priced choice and no fragrance', () => {
    expect(quickAddChoice(pillar)).toBeNull();
    expect(quickAddChoice(wooden)).toBeNull(); // fragrance choice
    expect(quickAddChoice(plain)).toEqual({});
    expect(quickAddChoice(productFromDoc('one', { name: 'One', isActive: true, inStock: true, inventoryStatus: 'in_stock', variants: [V('one-a', 'One', null, 199)] }))).toEqual({ variantId: 'one-a' });
    expect(quickAddChoice(bouquet)).toBeNull();
    expect(priceLabel(pillar)).toBe('From ₹499');
    expect(priceLabel(bouquet)).toBe('Price coming soon');
    expect(boxVariants(coconut)).toEqual([]); // no box size set
    expect(boxVariants({ ...pillar, boxSize: 'Small' }).every((v) => v.size === 'Small' && v.price! > 0)).toBe(true);
    expect(boxVariants(plain)).toEqual([]);
  });
});

describe('launch pack (real files) and the importer', () => {
  const pack = readLaunchPack(path.resolve(__dirname, '../../launch-pack'));
  it('is valid: 28 products, 136 variants, every image present, 4 unpriced bouquets', () => {
    expect(validatePack(pack)).toEqual([]);
    expect(pack.products).toHaveLength(28);
    expect(pack.variants).toHaveLength(136);
    const unpriced = pack.products.filter((p) => pack.variants.filter((v) => v.productId === p.id).every((v) => v.price === null)).map((p) => p.id);
    expect(unpriced.sort()).toEqual(['blush-rose-hatbox', 'garden-basket-bouquet', 'lavender-peony-bouquet', 'teddy-hatbox-bouquet']);
    expect(new Set(pack.products.map((p) => COLLECTION_BY_NAME[p.collection])).size).toBe(6);
  });
  it('validation catches a broken pack', () => {
    const broken = { ...pack, variants: [...pack.variants, { ...pack.variants[0], variantId: pack.variants[0].variantId }, { ...pack.variants[1], variantId: 'x-1', productId: 'nope' }] };
    expect(validatePack(broken).join(' ')).toMatch(/appears twice.*unknown product nope/s);
  });
  it('HTML content becomes safe Markdown (no raw HTML left)', () => {
    const md = htmlToMarkdown('<h3>Hi</h3><p>One<br>Two <strong>bold</strong> <a href="javascript:x">bad</a> <a href="https://x.in">ok</a></p><details><summary>Q?</summary><div>A.</div></details><script>alert(1)</script>');
    expect(md).toBe('### Hi\n\nOne\nTwo **bold** bad [ok](https://x.in)\n\n## Q?\n\nA.');
    for (const j of pack.journal) {
      const a = journalArticle(j, pack.blobMap, new Set(pack.products.map((p) => p.id)));
      expect(a.body).not.toMatch(/<[a-z]/i);
      expect(a.slug).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(a.heroFile && fs.existsSync(path.join(pack.imagesDir, a.heroFile))).toBeTruthy();
    }
    expect(slugify('Small gifts under ₹500')).toBe('small-gifts-under-500');
  });
  it('launch-pack/ is never part of the app bundle or the Docker image', () => {
    const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    const root = path.resolve(__dirname, '../..');
    const appSources = [...files(path.join(root, 'src')).filter((f) => !f.includes(`${path.sep}tests${path.sep}`)), path.join(root, 'server.ts'), path.join(root, 'index.html')];
    for (const f of appSources) expect(fs.readFileSync(f, 'utf8')).not.toMatch(/launch-pack/);
    expect(fs.readFileSync(path.join(root, '.dockerignore'), 'utf8')).toMatch(/^launch-pack$/m);
  });
  it('exceljs (known advisories, only fix is a downgrade) is a dev-only tool for scripts, never in the app', () => {
    const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    const root = path.resolve(__dirname, '../..');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.dependencies?.exceljs).toBeUndefined();
    expect(pkg.devDependencies?.exceljs).toBeDefined();
    const appSources = [...files(path.join(root, 'src')).filter((f) => !f.includes(`${path.sep}tests${path.sep}`)), path.join(root, 'server.ts')];
    for (const f of appSources) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/exceljs/);
  });
});
