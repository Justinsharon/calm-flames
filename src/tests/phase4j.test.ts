/**
 * Phase 4J (go-live checks), unit level: no Firestore, no network, no mocks. The go-live report is
 * pure; the COD minimum is checked through the real quote totals; safeEqual is real crypto.
 */
import { describe, it, expect } from 'vitest';
import { buildReport, formatReport } from '../../scripts/golive/report';
import { getCodConfig, parseStoreSettings, validateStoreSettings } from '../lib/storeSettings';
import { computeTotals } from '../server/quote';
import { safeEqual } from '../server/safeCompare';

const priced = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, price: 900, priceStatus: 'active', isActive: true, collection: 'jar-candles',
  variants: [{ id: `${id}-v`, size: '200 g', option: null, price: 900, weight: '250 g', burnTime: '', image: 'https://img/x.webp' }],
  ...extra
});
const bouquet = (id: string) => ({ id, name: id, price: 0, priceStatus: 'missing', isActive: true, collection: 'floral-bouquets', variants: [{ id: `${id}-v`, size: 'One', option: null, price: null, weight: '', burnTime: '', image: 'https://img/b.webp' }] });
const ALL = { RAZORPAY_KEY_ID: true, RAZORPAY_KEY_SECRET: true, RAZORPAY_WEBHOOK_SECRET: true, SHIPROCKET_EMAIL: true, SHIPROCKET_PASSWORD: true, SHIPROCKET_WEBHOOK_TOKEN: true };
const base = {
  products: [priced('a'), bouquet('b1'), bouquet('b2'), bouquet('b3'), bouquet('b4')],
  inventory: { a: { availableQuantity: 5, status: 'in_stock' } },
  settings: parseStoreSettings({ freeShippingThreshold: 999, shippingFee: 99, codEnabled: true, codFee: 100, codMaxOrder: 20000, codMinOrder: 1000 }),
  present: ALL,
  checkoutEnabledEnv: false,
  admins: 1,
  publicSiteUrl: 'https://thecalmflames.com',
  reviews: { approved: 3, pending: 2, rejected: 1 },
  pages: [{ type: 'journal', published: true }, { type: 'journal', published: false }, { type: 'faq', published: true }],
  locations: [{ id: 'BLR', nickname: 'work', pincode: '561203', active: true }, { id: 'GGN', nickname: 'home', pincode: '122098', active: false }]
};
const area = (r: ReturnType<typeof buildReport>, a: string) => r.find((c) => c.area === a);

describe('golive:check additions', () => {
  it('the 4 unpriced bouquets are expected; anything else unpriced blocks', () => {
    const r = buildReport(base as any);
    expect(area(r, 'Prices')).toMatchObject({ level: 'ok', message: '1 of 5 active products priced.' });
    expect(area(r, 'Price coming soon')).toMatchObject({ level: 'info', message: '4 bouquet(s) unpriced (expected 4): b1, b2, b3, b4.' });
    const bad = buildReport({ ...base, products: [...base.products, { ...priced('jar2'), price: 0, priceStatus: 'missing', variants: [] }] } as any);
    expect(area(bad, 'Prices')).toMatchObject({ level: 'block', message: '1 active product(s) outside the bouquets have no priced variant: jar2.' });
    expect(area(buildReport({ ...base, products: base.products.slice(0, 3) } as any), 'Price coming soon')!.level).toBe('warn');
  });

  it('variants without an image are listed', () => {
    const r = buildReport({ ...base, products: [priced('a', { variants: [{ id: 'a-v', size: '1', option: null, price: 900, weight: '', burnTime: '', image: '' }] })] } as any);
    expect(area(r, 'Variant images')).toMatchObject({ level: 'warn', message: '1 variant(s) without an image: a / a-v.' });
    expect(area(buildReport(base as any), 'Variant images')!.level).toBe('ok');
  });

  it('reports reviews, journal, pages, Shiprocket secrets (names only), pickup locations, shipping and COD', () => {
    const r = buildReport(base as any);
    expect(area(r, 'Reviews')!.message).toBe('3 approved, 2 pending, 1 rejected.');
    expect(area(r, 'Journal')!.message).toBe('1 published, 1 draft.');
    expect(area(r, 'Pages')!.message).toBe('1 published info/FAQ/contact/care page(s), 0 draft.');
    expect(area(r, 'Shiprocket')!.level).toBe('ok');
    expect(area(r, 'Pickup')!.message).toBe('BLR "work" 561203 active · GGN "home" 122098 inactive');
    expect(area(r, 'Shipping')!.message).toBe('Shipping ₹99, free from ₹999.');
    expect(area(r, 'COD')!.message).toBe('On: fee ₹100, from ₹1000, up to ₹20000.');
    expect(formatReport(r)).toContain('No blocking items.');
    const none = buildReport({ ...base, present: { ...ALL, SHIPROCKET_PASSWORD: false }, locations: [] } as any);
    expect(area(none, 'Shiprocket')).toMatchObject({ level: 'warn', message: 'Missing: SHIPROCKET_PASSWORD (shipping stays on manual tracking links).' });
    expect(area(none, 'Pickup')!.message).toContain('npm run seed:locations');
  });
});

describe('COD minimum (owner-entered settings/store.codMinOrder)', () => {
  const s = parseStoreSettings({ freeShippingThreshold: 999, shippingFee: 99, codEnabled: true, codFee: 100, codMaxOrder: 20000, codMinOrder: 1000 });
  it('is parsed and validated; unset means no minimum', () => {
    expect(getCodConfig(s)).toEqual({ codFee: 100, codMaxOrder: 20000, codMinOrder: 1000 });
    expect(getCodConfig(parseStoreSettings({ codEnabled: true, codFee: 100, codMaxOrder: 5000 }))!.codMinOrder).toBe(0);
    expect(validateStoreSettings({ codEnabled: true, codFee: 100, codMaxOrder: 500, codMinOrder: 1000 })).toMatch(/minimum COD order cannot be above/);
  });
  it('COD is refused below the minimum and allowed from it', () => {
    expect(computeTotals(999, s, null, 'cod')).toMatchObject({ ok: false });
    const below = computeTotals(999, s, null, 'razorpay') as any;
    expect(below.totals.cod).toMatchObject({ available: false, reason: 'Cash on delivery is available on orders from ₹1000.' });
    const ok = computeTotals(1000, s, null, 'cod') as any;
    expect(ok).toMatchObject({ ok: true, totals: { shipping: 0, codFee: 100, total: 1100 } });
  });
});

describe('constant-time compare used for Razorpay and Shiprocket', () => {
  it('matches only identical non-empty strings', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(false);
    expect(safeEqual(undefined, 'abc')).toBe(false);
    expect(safeEqual(['abc'], 'abc')).toBe(false);
  });
});
