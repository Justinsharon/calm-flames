/**
 * Phase 4H unit/component tests: variant selection (price, stage image, callouts, fragrance),
 * the heart toggle, the product review expand rule, the journal filter, /info ordering, footer
 * studio details and the gift-box helpers. Server-rendered markup via react-dom/server; no
 * Firestore, no network, no mocks.
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { productFromDoc } from '../lib/productMapping';
import { VariantPicker, initialChoice, keepFragrance, productCallouts, stageImage, selectedVariant } from '../storefront/components/VariantPicker';
import { heartClick } from '../storefront/components/Room';
import { REVIEWS_SHOWN, visibleReviews } from '../storefront/components/Reviews';
import { JOURNAL_FILTERS, filterJournal } from '../storefront/pages/JournalPages';
import { INFO_ORDER, orderInfoSections } from '../storefront/pages/InfoAllPage';
import { studioFromContact, telHref } from '../lib/studio';
import { makerIndex, ribbonColour } from '../storefront/components/GiftBox3D';
import { burnRange } from '../storefront/pages/CollectionPage';
import type { SitePage } from '../lib/pages';

const V = (id: string, size: string, option: string | null, price: number | null, extra: Record<string, unknown> = {}) => ({ id, size, option, price, weight: '', burnTime: '', image: '', fragrances: null, ...extra });
// Fixture product (test values, not shop data).
const pillar = productFromDoc('pillar', {
  name: 'Pillar', isActive: true, inStock: true, inventoryStatus: 'in_stock', optionLabel: 'Colour', options: ['Ivory', 'Burgundy'],
  fragrances: ['Sandalwood', 'Vanilla'], cutoutImage: 'cut.png', optionImages: { Burgundy: 'burg.png' },
  variants: [
    V('s-ivory', 'Small', 'Ivory', 499, { burnTime: '15–17 hrs', weight: '180 g' }),
    V('l-ivory', 'Large', 'Ivory', 899, { burnTime: '40 hrs', weight: '500 g', fragrances: ['Vanilla'] }),
    V('s-burg', 'Small', 'Burgundy', 549, { burnTime: '15–17 hrs', weight: '180 g' })
  ]
});

describe('variant selection', () => {
  it('price, stage image and callouts follow the chosen size/option', () => {
    const c = initialChoice(pillar);
    expect(c).toMatchObject({ size: 'Small', option: 'Ivory' });
    expect(selectedVariant(pillar, c)?.price).toBe(499);
    expect(stageImage(pillar, c)).toBe('cut.png');
    expect(productCallouts(pillar, c)).toEqual([
      { label: 'Burn', value: '15–17 hrs', sub: 'Small' },
      { label: 'Colour', value: 'Ivory' },
      { label: 'Weight', value: '180 g', sub: 'Small' }
    ]);
    const burg = { ...c, option: 'Burgundy' };
    expect(selectedVariant(pillar, burg)?.price).toBe(549);
    expect(stageImage(pillar, burg)).toBe('burg.png'); // option swaps the hero cut-out
    const large = { ...c, size: 'Large' };
    expect(selectedVariant(pillar, large)?.price).toBe(899);
    expect(productCallouts(pillar, large)[0]).toEqual({ label: 'Burn', value: '40 hrs', sub: 'Large' });
  });
  it('drops a fragrance the new variant does not offer', () => {
    expect(keepFragrance(pillar, { size: 'Large', option: 'Ivory', fragrance: 'Sandalwood' }).fragrance).toBe('');
    expect(keepFragrance(pillar, { size: 'Large', option: 'Ivory', fragrance: 'Vanilla' }).fragrance).toBe('Vanilla');
  });
  it('renders chips with aria-pressed and fragrance chips from the product list', () => {
    const html = renderToStaticMarkup(React.createElement(VariantPicker, { product: pillar, value: { size: 'Small', option: 'Ivory', fragrance: 'Vanilla' }, onChange: () => {} }));
    expect(html).toMatch(/aria-pressed="true"[^>]*>Small/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Large/);
    expect(html).toContain('Sandalwood');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Vanilla/);
  });
});

describe('heart toggle', () => {
  const deps = () => ({ remember: vi.fn(), openSignIn: vi.fn(), toggle: vi.fn() });
  it('signed out opens sign-in first and remembers the product', () => {
    const d = deps();
    expect(heartClick(false, 'p1', d)).toEqual({ float: false });
    expect(d.remember).toHaveBeenCalledWith('p1');
    expect(d.openSignIn).toHaveBeenCalled();
    expect(d.toggle).not.toHaveBeenCalled();
  });
  it('signed in toggles with a toast and a floating heart on save', () => {
    const d = deps();
    d.toggle.mockReturnValueOnce('added').mockReturnValueOnce('removed');
    expect(heartClick(true, 'p1', d)).toEqual({ toast: 'Saved to favourites', float: true });
    expect(heartClick(true, 'p1', d)).toEqual({ toast: 'Removed from favourites', float: false });
    expect(d.openSignIn).not.toHaveBeenCalled();
  });
});

describe('product reviews expand rule', () => {
  const r = Array.from({ length: 7 }, (_, i) => i);
  it('shows 3, all when expanded', () => {
    expect(REVIEWS_SHOWN).toBe(3);
    expect(visibleReviews(r, false)).toEqual([0, 1, 2]);
    expect(visibleReviews(r, true)).toHaveLength(7);
    expect(visibleReviews([1, 2], false)).toEqual([1, 2]);
  });
});

describe('journal filter', () => {
  const pages = [{ category: 'Styling' }, { category: 'Gifting' }, { category: 'Styling' }, {}];
  it('really filters by category; All shows everything', () => {
    expect(JOURNAL_FILTERS).toEqual(['Scent guides', 'Styling', 'Gifting', 'Candle care']);
    expect(filterJournal(pages, 'Styling')).toHaveLength(2);
    expect(filterJournal(pages, 'Candle care')).toHaveLength(0);
    expect(filterJournal(pages, '')).toHaveLength(4);
  });
});

describe('/info sections and footer details', () => {
  it('orders published pages and skips missing ones', () => {
    const pg = (slug: string) => ({ slug }) as SitePage;
    expect(orderInfoSections([pg('terms'), pg('faq'), pg('our-story'), pg('unknown')]).map((p) => p.slug)).toEqual(['our-story', 'faq', 'terms']);
    expect(INFO_ORDER[0]).toBe('our-story');
  });
  it('reads studio details from the Contact page body', () => {
    const s = studioFromContact('**Phone / WhatsApp:** +91 90000 00000\nEmail: [a@b.c](mailto:a@b.c)\nHours: Mon–Sat\nStudio: Somewhere\nGSTIN: X1');
    expect(s).toEqual({ phone: '+91 90000 00000', email: 'a@b.c', hours: 'Mon–Sat', address: 'Somewhere', gstin: 'X1' });
    expect(telHref('+91 90000 00000')).toBe('tel:+919000000000');
    expect(studioFromContact(undefined)).toEqual({});
  });
});

describe('gift box helpers', () => {
  it('maps products to 3D makers and ribbon colours', () => {
    expect(makerIndex({ id: 'x', name: 'Coconut Shell' })).toBe(6);
    expect(makerIndex({ id: 'x', name: 'Amber Jar' })).toBe(4);
    expect(makerIndex({ id: 'x', name: 'Mystery' })).toBe(1);
    expect(ribbonColour(' Wine ')).toBe('#6E1424');
    expect(burnRange(['5–7 hrs', '15–17 hrs'])).toBe('5–17 hrs');
  });
});

describe('product page LCP preload', () => {
  it('matches the image the stage shows first and is injected into the HTML', async () => {
    const { productStageImage, injectMeta } = await import('../server/seo');
    expect(productStageImage(pillar)).toBe(stageImage(pillar, initialChoice(pillar)));
    const html = injectMeta('<html><head><title>x</title></head></html>', { status: 200, title: 't', description: 'd', preload: 'https://x/y.png' });
    expect(html).toContain('<link rel="preload" as="image" href="https://x/y.png" fetchpriority="high" />');
  });
});
