/** Phase 4K-5 unit tests (no network; products, pages and settings are plain test objects). */
import { describe, it, expect } from 'vitest';
import {
  beginWith, codAbove, corporateFacts, firstParagraph, giftReviews, inBoardOrder, numberWord, orList, productsInFamily,
  reviewLabel, scentCounts, shortAddress, shortHours, sizeGuide, sizesLabel, splitName, storyPhoto
} from '../storefront/lib/board';
import { BACKDROPS } from '../storefront/lib/backdrops.generated';
import { parseStoreSettings } from '../lib/storeSettings';
import { splitFaq } from '../lib/pages';
import { journalArticle, readLaunchPack, reviewLabelOf } from '../../scripts/catalog/importLaunchPack';
import { boardCardNotes, boardSupportFaq } from '../../scripts/catalog/boardCallouts';

const priced = (id: string, extra: object = {}) => ({ id, slug: id, name: id, price: 100, priceStatus: 'active', isActive: true, tags: [], variants: [], ...extra }) as any;

describe('home page', () => {
  it('collections follow the boards: flowers before bouquets, unknown ones last', () => {
    const at = ['floral-bouquets', 'new-one', 'flower-candles', 'jar-candles', 'pillar-sculptural'].map((slug) => ({ slug }));
    expect(inBoardOrder(at).map((c) => c.slug)).toEqual(['pillar-sculptural', 'jar-candles', 'flower-candles', 'floral-bouquets', 'new-one']);
  });
  it('"Four to begin with": Bestsellers first, then the board designs; never unpriced ones', () => {
    const all = ['single-teddy', 'daisy-flower', 'spiral-pillar', 'flower-jar', 'rose-gold-coconut'].map((id) => priced(id));
    expect(beginWith(all).map((p) => p.id)).toEqual(['rose-gold-coconut', 'flower-jar', 'spiral-pillar', 'daisy-flower', 'single-teddy']);
    const best = priced('carousel', { tags: ['Bestseller'] });
    expect(beginWith([...all, best])[0].id).toBe('carousel');
    expect(beginWith([...all, priced('lavender', { price: 0, priceStatus: 'missing', tags: ['Bestseller'] })]).some((p) => p.id === 'lavender')).toBe(false);
  });
  it('the newsletter offer shows only when the owner set one', () => {
    expect(parseStoreSettings({}).newsletterOffer).toBeUndefined();
    expect(parseStoreSettings({ newsletterOffer: '  ' }).newsletterOffer).toBeUndefined();
    expect(parseStoreSettings({ newsletterOffer: ' 5% off ' }).newsletterOffer).toBe('5% off');
  });
  it('studio tiles and story text come from the published pages', () => {
    expect(shortAddress('91 Prasiddhi Park Vista, Hesaraghatta Hobli, Yelahanka, Bengaluru, Karnataka 561203')).toBe('Yelahanka, Bengaluru');
    expect(shortHours('Mon – Sat, 10am – 6pm · Sunday closed')).toBe('Mon–Sat · 10am–6pm');
    expect(firstParagraph('*Motto.*\n\nThe **story** starts [here](/x).')).toBe('The story starts here.');
    expect(firstParagraph(null)).toBe('');
  });
  it('COD wording follows the owner minimum', () => {
    expect(codAbove({ codFee: 0, codMinOrder: 1000 } as any)).toBe('₹999');
    expect(codAbove({ codFee: 0, codMinOrder: 1250 } as any)).toBe('₹1,250');
  });
});

describe('collection pages', () => {
  it('size stats, guide rows and headings', () => {
    expect(sizesLabel(['100 g', '250 g', '150 g'])).toBe('100–250 g');
    expect(sizesLabel(['3.5 inch', '10 inch'])).toBe('3.5–10 in');
    expect(sizesLabel(['Small', 'Medium', 'Large'])).toBe('S · M · L');
    const v = (size: string, price: number | null) => ({ id: size, size, option: null, price, burnTime: '2 hrs' });
    expect(sizeGuide(priced('p', { variants: [v('100 g', 199), v('150 g', null), v('200 g', 299)] })).map((r) => [r.size, r.price, r.bar])).toEqual([['100 g', 199, 25], ['200 g', 299, 100]]);
    expect(splitName('Pillar & Sculptural')).toEqual({ before: 'Pillar', script: '& Sculptural' });
    expect(orList([5, 7, 10])).toBe('5, 7 or 10');
    expect(numberWord(4)).toBe('Four');
  });
  it('families read the real fragrance lists and a blend counts once', () => {
    const ps = [priced('a', { fragrances: ['Mogra', 'Rose', 'Rose + Oud'] }), priced('b', { fragrances: ['Coffee', 'Oud + Rose'] })];
    expect(productsInFamily(ps, 'indian-botanical').map((p) => p.id)).toEqual(['a']);
    expect(productsInFamily(ps, 'luxury-woody').map((p) => p.id)).toEqual(['a', 'b']);
    expect(scentCounts(ps)).toEqual({ oils: 2, blends: 1 });
  });
});

describe('reviews, gifting and journal', () => {
  it('labels: stored first, then the candle name', () => {
    const r = (x: object) => ({ id: '1', productId: 'a', ...x }) as any;
    expect(reviewLabel(r({ label: 'Gift candle' }), [priced('a')])).toBe('Gift candle');
    expect(reviewLabel(r({}), [priced('a')])).toBe('a');
    expect(reviewLabel(r({ productId: 'gone' }), [])).toBe('');
    expect(giftReviews([r({ label: 'Gift candle' }), r({ label: 'Jasmine scented candle' }), r({})])).toHaveLength(1);
    expect(reviewLabelOf('Scented candle – general')).toBe('Scented candle · general');
  });
  it('corporate facts only from the published text', () => {
    expect(corporateFacts('Minimum order: 50 pieces. Lead time: 7 days, delivery included.', 'a@b.c').map((f) => f.value)).toEqual(['50 pieces', '7 days, delivery included', 'a@b.c']);
    expect(corporateFacts(undefined, 'a@b.c')).toEqual([]);
  });
  it('every imported story has its board photo, and a cover uploaded in Admin wins', () => {
    const pack = readLaunchPack('launch-pack');
    const known = new Set(pack.products.map((p) => p.id));
    for (const j of pack.journal) expect(typeof storyPhoto({ slug: journalArticle(j, pack.blobMap, known).slug }), j.title).toBe('object');
    const slug = 'small-gifts-under-500';
    const url = (f: string) => `https://x/o/${encodeURIComponent(`pages/${slug}/${f}`)}?alt=media`;
    expect(storyPhoto({ slug, heroImage: url('p1.jpeg') })).toBe(BACKDROPS.tP121);
    expect(storyPhoto({ slug, heroImage: url('1766200000000-mine.jpg') })).toBe(url('1766200000000-mine.jpg'));
    expect(storyPhoto({ slug: 'new', heroImage: 'h.jpg' })).toBe('h.jpg');
  });
});

it('glass blur is written once: a hand-written -webkit- copy makes the build drop the standard one', async () => {
  const fs = await import('fs');
  for (const f of ['src/storefront/board.css', 'src/storefront/storefront.css', 'src/index.css']) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/-webkit-backdrop-filter/);
});

describe('board wording read by the importer', () => {
  const pack = readLaunchPack('launch-pack');
  it('the six support questions', () => {
    const faq = splitFaq(boardSupportFaq(pack.pageBoards!.Support));
    expect(faq.map((f) => f.question)).toEqual(['Where is my order?', 'My candle arrived damaged. What now?', 'Can I change my address after ordering?', 'How do refunds work?', 'Do you offer cash on delivery?', 'Can I add a gift message?']);
    expect(boardSupportFaq('')).toBe('');
  });
  it('card notes shown only on the collection boards', () => {
    expect(boardCardNotes(pack.pageBoards!).carousel).toBe('Sculptural keepsake');
  });
});
