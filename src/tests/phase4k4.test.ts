/** Phase 4K-4 unit tests (no network): callouts, board reading, size scaling, Admin form. */
import { describe, it, expect } from 'vitest';
import { parseCallouts, resolveCallouts, validateCallouts, waxName } from '../lib/callouts';
import { sizeScales } from '../lib/variants';
import { detailsFormFromProduct, detailsUpdateFromForm } from '../components/admin/ProductDetailsFields';
import { validateProductDetails } from '../lib/adminValidation';
import { hasCutout, stageRatio } from '../storefront/components/VariantPicker';
import { boardCallouts, boardCardNotes, boardStageCopy } from '../../scripts/catalog/boardCallouts';
import { readLaunchPack } from '../../scripts/catalog/importLaunchPack';

const v = (size: string, option: string | null, burnTime: string | null, weight: string | null = null) => ({ id: size, size, option, price: 1, burnTime, weight, image: '', fragrances: null }) as any;
const product = (extra: object) => ({ id: 'p', name: 'P', variants: [], ...extra }) as any;

describe('callouts', () => {
  const p = product({
    callouts: [
      { label: 'Finish', value: 'Smooth soy', sub: '{colour}', side: 'left', x: 52, y: 44 },
      { label: 'Wax', value: 'Soy pillar', sub: 'Hand-poured' },
      { label: 'Burn', value: '{burn}', sub: '{size} · {weight}' }
    ]
  });
  it('keeps the stored order and follows the chosen size and colour', () => {
    const a = resolveCallouts(p, v('Small', 'Ivory', '5–7 hrs', '250 g'), 'Ivory');
    expect(a.map((c) => [c.label, c.value, c.sub])).toEqual([['Finish', 'Smooth soy', 'Ivory'], ['Wax', 'Soy pillar', 'Hand-poured'], ['Burn', '5–7 hrs', 'Small · 250 g']]);
    expect(a[0]).toMatchObject({ left: true, x: 52 });
    const b = resolveCallouts(p, v('Large', 'Burgundy', '15–17 hrs', '450 g'), 'Burgundy');
    expect(b[0].sub).toBe('Burgundy');
    expect(b[2]).toMatchObject({ value: '15–17 hrs', sub: 'Large · 450 g' });
  });
  it('drops a callout whose live value is missing', () => {
    expect(resolveCallouts(p, v('Small', null, null), null).map((c) => c.label)).toEqual(['Finish', 'Wax']);
  });
  it('falls back to Wax / Finish / Burn from existing fields, dropping missing ones', () => {
    const f = product({ callouts: [], ingredients: 'Soy wax · cotton wick.', description: 'Hand-poured.' });
    expect(resolveCallouts(f, v('S', 'Red', '2 hrs'), 'Red').map((c) => [c.label, c.value, c.sub])).toEqual([['Wax', 'Soy', 'Hand-poured'], ['Finish', 'Red', undefined], ['Burn', '2 hrs', 'S']]);
    expect(resolveCallouts(product({}), v('S', null, '2 hrs'), null).map((c) => c.label)).toEqual(['Burn']);
    expect(waxName({ ingredients: 'Cotton wick' })).toBeUndefined();
    expect(waxName({ ingredients: 'Beeswax · coconut oil' })).toBe('Beeswax');
  });
  it('a product with only a group photo has no cut-out (so no callouts)', () => {
    const c = { size: 'S', option: null, fragrance: '' };
    expect(hasCutout(product({ image: 'group.jpg', variants: [v('S', null, null)] }), c)).toBe(false);
    expect(hasCutout(product({ cutoutImage: 'cut.png' }), c)).toBe(true);
  });
  it('parsing and validation bound the shape', () => {
    expect(parseCallouts(undefined)).toBeUndefined();
    expect(parseCallouts([{ label: 'A' }, { label: 'B', value: 'b', x: 400 }])).toEqual([{ label: 'B', value: 'b', x: 100 }]);
    expect(validateCallouts([{ label: 'A', value: '{price}' }])).toMatch(/Unknown token/);
    expect(validateCallouts([{ label: 'A', value: '' }])).toMatch(/label and a value/);
  });
});

describe('boards', () => {
  it('all 28 boards are readable, three callouts each, and no burn time is frozen', () => {
    const pack = readLaunchPack('launch-pack');
    expect(pack.products).toHaveLength(28);
    for (const p of pack.products) {
      const vs = pack.variants.filter((x) => x.productId === p.id);
      const r = boardCallouts(pack.boards![p.id], vs.map((x) => x.size), vs.map((x) => x.burnTime).filter(Boolean) as string[]);
      expect(r.problems, p.id).toEqual([]);
      expect(r.callouts, p.id).toHaveLength(3);
      expect(JSON.stringify(r.callouts), p.id).not.toMatch(/\{\{|\d hrs/);
      expect(validateCallouts(r.callouts), p.id).toBeNull();
      expect(boardStageCopy(pack.boards![p.id]).stage?.script, p.id).toBeTruthy();
    }
    expect(boardCallouts(pack.boards!['rosebud-coconut']).callouts[1]).toMatchObject({ label: 'Shell', value: 'Real coconut', sub: 'Every shell unique', side: 'right' });
  });
  it('reports a board it cannot read', () => {
    expect(boardCallouts('<html></html>')).toEqual({ callouts: [], problems: ['no stage box'] });
  });
  it('reports a callout without a label, and more than three, instead of mixing or hiding them', () => {
    const box = '<div style="position: absolute; left: 0px; top: 0px; width: 100px; height: 100px; perspective: 1px">';
    const co = (top: number, inner: string) => `<div class="co" style="left: 10px; top: ${top}px">${inner}</div>`;
    const ok = (l: string) => `<span class="micro">${l}</span><b>v</b>`;
    const r = boardCallouts(box + co(1, '<b>lost</b>') + co(54, ok('Two')));
    expect(r.callouts).toMatchObject([{ label: 'Two', y: 90 }]);
    expect(r.problems).toEqual(['1 callout(s) without a readable label']);
    const four = boardCallouts(box + ['A', 'B', 'C', 'D'].map((l) => co(1, ok(l))).join(''));
    expect(four.callouts).toHaveLength(3);
    expect(four.problems).toEqual(['4 callouts on the board, only the first 3 kept']);
  });
  it('a card without a note does not take the next card\'s note', () => {
    const card = (id: string, note: string) => `<a href="P-${id}.dc.html" class="pc"><span class="nm">N</span>${note}</a>`;
    expect(boardCardNotes({ a: card('x', '') + card('y', '<span class="muted">Y note</span>') })).toEqual({ y: 'Y note' });
  });
});

describe('size cards', () => {
  it('scale by length, else weight, relative to the largest; else even steps', () => {
    expect(sizeScales([{ size: '3.5 inch' }, { size: '7 inch' }, { size: '10 inch' }])).toEqual([0.35, 0.7, 1]);
    expect(sizeScales([{ size: 'Small', weight: '250 g' }, { size: 'Medium', weight: '350 g' }, { size: 'Large', weight: '450 g' }])).toEqual([0.556, 0.778, 1]);
    expect(sizeScales([{ size: 'A' }, { size: 'B', weight: '1 kg' }])).toEqual([0.4, 1]);
  });
  it('reads fractions, decimal commas, thousands and spelled-out units', () => {
    const w = (...ws: string[]) => sizeScales(ws.map((weight, i) => ({ size: `S${i}`, weight })));
    expect(sizeScales([{ size: '1/2 inch' }, { size: '3/4 inch' }, { size: '1 1/2 inches' }])).toEqual([0.333, 0.5, 1]);
    expect(w('750 g', '1,5 kg')).toEqual([0.5, 1]);
    expect(w('500 grams', '1 kg')).toEqual([0.5, 1]);
    expect(w('750 g', '1,500 g')).toEqual([0.5, 1]);
    expect(sizeScales([{ size: '1/0 inch' }, { size: '2 inch' }])).toEqual([0.4, 1]);
  });
});

describe('Admin form', () => {
  const p = product({ callouts: [{ label: 'Shell', value: 'Real coconut', x: 80, y: 20, side: 'right' }] });
  it('leaves callouts alone until edited, then saves filled rows with their dot position', () => {
    const f = detailsFormFromProduct(p);
    expect(f.callouts).toHaveLength(3);
    expect('callouts' in detailsUpdateFromForm(f)).toBe(false);
    const u = detailsUpdateFromForm({ ...f, calloutsTouched: true, callouts: [{ ...f.callouts[0], value: ' Coconut ' }, f.callouts[1], f.callouts[2]] });
    expect(u.callouts).toEqual([{ label: 'Shell', value: 'Coconut', x: 80, y: 20, side: 'right' }]);
  });
  it('clearing every row saves an empty list; a half-filled row is refused', () => {
    const f = detailsFormFromProduct(p);
    const blank = { label: '', value: '' };
    expect(detailsUpdateFromForm({ ...f, calloutsTouched: true, callouts: [blank, blank, blank] }).callouts).toEqual([]);
    expect(validateProductDetails(detailsUpdateFromForm({ ...f, calloutsTouched: true, callouts: [{ label: 'X', value: '' }] }))).toMatch(/label and a value/);
  });
});

describe('stage box shape', () => {
  const set = (src: string, w: number, h: number) => ({ src, w, h }) as any;
  it('follows the shape most option cut-outs share, else the main cut-out', () => {
    const imageSets = [set('main', 200, 100), set('a', 100, 100), set('b', 60, 100), set('c', 60, 100)];
    const base = { cutoutImage: 'main', imageSets, options: ['A', 'B', 'C'] };
    expect(stageRatio(product({ ...base, optionImages: { A: 'a', B: 'b', C: 'c' } }))).toBe(0.6);
    expect(stageRatio(product({ ...base, optionImages: { A: 'a', B: 'b' } }))).toBe(1);
    expect(stageRatio(product({ ...base, options: [] }))).toBe(2);
    expect(stageRatio(product({}))).toBeUndefined();
  });
});
