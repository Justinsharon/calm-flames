/** Yellow sunflower: launch-pack data, default option and box. Pure functions; no network, no Firestore, no mocks. */
import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { readLaunchPack, validatePack } from '../../scripts/catalog/importLaunchPack';
import { productFromDoc } from '../lib/productMapping';
import { defaultVariant } from '../lib/variants';
import { initialChoice, productCallouts, stageImage } from '../storefront/components/VariantPicker';
import { productStageImage } from '../server/seo';
import { boxEligibleProducts, boxVariants } from '../storefront/pages/BuildBoxPage';

const dir = path.resolve(__dirname, '../../launch-pack');
const pack = readLaunchPack(dir);
const V = (id: string, size: string, option: string | null, price: number | null) => ({ id, size, option, price, weight: '', burnTime: '', image: `${id}.png`, fragrances: null });

describe('launch pack', () => {
  it('lists Yellow first with its own cut-out, in the catalogue and the image map', () => {
    expect(validatePack(pack)).toEqual([]);
    const p = pack.products.find((x) => x.id === 'sunflower-flower')!;
    expect(p.options).toEqual(['Yellow', 'Ivory', 'Lilac', 'Red', 'Blush', 'Burgundy']);
    expect([p.cutout, p.optionImages![0], p.optionImages![1]]).toEqual(['tc_sf.png', 'tc_sf.png', 'r_c_sf__ivory.png']);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'image_map.json'), 'utf8'))['sunflower-flower'].optionImages).toEqual(p.optionImages);
    expect(pack.variants.filter((v) => v.productId === p.id)[0]).toEqual({ productId: p.id, variantId: 'sunflower-flower-one-flower-yellow', size: 'One flower', option: 'Yellow', price: 149, weight: '60 g', burnTime: '2–4 hrs', fragrances: null, image: 'tc_sf.png' });
  });
});

describe('a product opens on its first option', () => {
  it('holds for every launch-pack product, with the same size as before', () => {
    for (const p of pack.products) {
      const variants = pack.variants.filter((v) => v.productId === p.id).map((v) => V(v.variantId, v.size, v.option, v.price));
      const d = defaultVariant({ options: p.options, variants })!;
      expect([p.id, d.option]).toEqual([p.id, p.options[0] ?? null]);
      expect(d.id).toBe((variants.find((v) => v.price !== null) || variants[0]).id);
    }
  });
  it('follows the option order, not the variant order, and skips an option with no price', () => {
    const p = (variants: any[]) => productFromDoc('x', { name: 'X', options: ['A', 'B'], optionImages: { A: 'a.png', B: 'b.png' }, variants });
    const reordered = p([V('b', 'S', 'B', 10), V('a', 'S', 'A', 10)]);
    expect(initialChoice(reordered)).toMatchObject({ size: 'S', option: 'A' });
    expect(productStageImage(reordered)).toBe(stageImage(reordered, initialChoice(reordered)));
    expect(initialChoice(p([V('a', 'S', 'A', null), V('b', 'S', 'B', 10)])).option).toBe('B');
    expect(initialChoice(p([V('a', 'S', 'A', null), V('a2', 'L', 'A', 10), V('b2', 'L', 'B', 10)]))).toMatchObject({ size: 'L', option: 'A' });
    expect(defaultVariant({ variants: [] })).toBeUndefined();
  });
});

it('the sunflower opens on the yellow cut-out, the callout says Yellow, and the box offers it first', () => {
  const s = pack.products.find((x) => x.id === 'sunflower-flower')!;
  const p = productFromDoc(s.id, {
    name: s.name, isActive: true, inStock: true, inventoryStatus: 'in_stock', price: 149, priceStatus: 'active', optionLabel: s.optionLabel, options: s.options, cutoutImage: s.cutout,
    optionImages: Object.fromEntries(s.options.map((o, i) => [o, s.optionImages![i]])), boxSize: pack.box!.items.find((i) => i.productId === s.id)!.size,
    variants: pack.variants.filter((v) => v.productId === s.id).map((v) => ({ ...V(v.variantId, v.size, v.option, v.price), image: v.image })),
    callouts: [{ label: 'Form', value: 'Sunflower', sub: '{colour}' }]
  });
  const c = initialChoice(p);
  expect([c.option, stageImage(p, c), productCallouts(p, c)[0].sub]).toEqual(['Yellow', 'tc_sf.png', 'Yellow']);
  expect(boxEligibleProducts([p])).toHaveLength(1);
  expect(boxVariants(p).map((v) => v.option)).toEqual(['Yellow', 'Ivory', 'Lilac', 'Red', 'Blush', 'Burgundy']);
});
