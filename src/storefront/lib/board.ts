/**
 * Phase 4K-5: site copy, photos and small pure helpers taken from the 2027 wireframe boards
 * (headings, intros, tile photos). Nothing here is product data: prices, counts, sizes, burn times,
 * settings and page text always come from Firestore and are passed in.
 */
import type { Product } from '../../types';
import type { CodConfig } from '../../lib/storeSettings';
import type { ProductReview } from '../../services/reviewsService';
import { hasVerifiedPrice } from '../../lib/productMapping';
import { formatInr, fragranceOptions, productSizes, productSubtitle } from '../../lib/storefront';
import { BACKDROPS } from './backdrops.generated';
import type { ImageSource } from './backdrops';

// ---- collections ----
/** Every board lists the collections in this order (flowers before bouquets). */
export const BOARD_COLLECTION_ORDER = ['pillar-sculptural', 'jar-candles', 'coconut-shell', 'urli-centrepieces', 'flower-candles', 'floral-bouquets'] as const;
export function inBoardOrder<T extends { slug: string }>(items: T[]): T[] {
  const at = (s: string) => (BOARD_COLLECTION_ORDER as readonly string[]).indexOf(s);
  return [...items].sort((a, b) => (at(a.slug) + 100) % 100 - ((at(b.slug) + 100) % 100));
}

interface CollectionBoard {
  arch: ImageSource;
  /** Photo of the "Continue · First design" card. */
  portal: ImageSource;
  intro: string;
  /** How the Sizes stat reads: a range of the real sizes, or how many there are. */
  sizes: 'range' | 'count';
  /** Fixed second stat where the board does not show sizes. */
  second?: { label: string; value: string };
  /** The extra card in the product grid. */
  card: { kind: 'sizes'; productId: string; lead: string; burn: boolean } | { kind: 'box'; text: string };
}
export const COLLECTION_BOARDS: Record<string, CollectionBoard> = {
  'pillar-sculptural': {
    arch: BACKDROPS.bP13,
    portal: BACKDROPS.bP13,
    intro: 'Soy pillars, ribbed and spiral forms, and sculptural keepsakes that double as décor.',
    sizes: 'range',
    card: { kind: 'box', text: 'Spiral pillars, the teddy bear and the carousel all fit in a box of {sizes}.' }
  },
  'jar-candles': {
    arch: BACKDROPS.tP41,
    portal: BACKDROPS.bX035,
    intro: 'Hand-poured soy candles in glass and wooden vessels, from a 100 g bedside jar to a 250 g statement piece.',
    sizes: 'range',
    card: { kind: 'sizes', productId: 'classic-jar', lead: 'Classic jar,', burn: true }
  },
  'coconut-shell': {
    arch: BACKDROPS.bP93,
    portal: BACKDROPS.bP91x,
    intro: 'Hand-poured soy wax in real coconut shells. Five designs, each in four sizes from 100 g to 250 g.',
    sizes: 'count',
    card: { kind: 'sizes', productId: 'cinnamon-coconut', lead: 'One shell,', burn: true }
  },
  'urli-centrepieces': {
    arch: BACKDROPS.tP102,
    portal: BACKDROPS.bP101x,
    intro: 'Traditional urli forms for festive tables, pooja corners and entryways. Three designs, each from 3.5 to 10 inches.',
    sizes: 'range',
    card: { kind: 'sizes', productId: 'rose-bloom-urli', lead: 'One urli,', burn: false }
  },
  'flower-candles': {
    arch: BACKDROPS.tP112,
    portal: BACKDROPS.bX023,
    intro: 'Hand-moulded rose, daisy, tulip, sunflower and peony candles, priced per flower. Mix them into a gift box.',
    sizes: 'range',
    second: { label: 'Sold', value: 'Per flower' },
    card: { kind: 'box', text: 'Every flower fits a box well. Mix roses, tulips and peonies with any other candle.' }
  },
  'floral-bouquets': {
    arch: BACKDROPS.bP141,
    portal: BACKDROPS.bP141x,
    intro: 'Arrangements of flower candles with dried blooms: wrapped, boxed or in a basket.',
    sizes: 'range',
    second: { label: 'Scent', value: 'One or mixed' },
    card: { kind: 'box', text: 'Prefer to choose every flower yourself? Build a box of {sizes} instead.' }
  }
};

/** "Pillar & Sculptural" → "Pillar" + script "& Sculptural"; "Jar Candles" → "Jar" + script "Candles". */
export function splitName(name: string): { before: string; script: string } {
  const amp = name.indexOf(' & ');
  const cut = amp > 0 ? amp : name.lastIndexOf(' ');
  return cut < 0 ? { before: '', script: name } : { before: name.slice(0, cut), script: name.slice(cut + 1) };
}
/** The owner's two-part product heading, else the name split at its last word. */
export const productHeading = (p: Product) => (p.stage?.script ? { before: p.stage.title, script: p.stage.script } : splitName(p.name));
/** Short line under a product name on cards. */
export const cardNote = (p: Product) => p.stage?.note || productSubtitle(p);

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
export const numberWord = (n: number) => WORDS[n] || String(n);

/** "S · M · L", "100–250 g", "3.5–10 in" from the sizes on sale. '' when there is nothing to show. */
export function sizesLabel(sizes: string[]): string {
  const measured = sizes.map((s) => /^([\d.]+)\s*(g|inch|inches|in|cm)$/i.exec(s.trim())).filter((m): m is RegExpExecArray => Boolean(m));
  if (measured.length > 1) {
    const n = measured.map((m) => Number(m[1]));
    return `${Math.min(...n)}–${Math.max(...n)} ${measured[0][2].toLowerCase().replace(/^inch(es)?$/, 'in')}`;
  }
  if (measured.length === 1) return sizes[0];
  const named = ['Small', 'Medium', 'Large'].filter((s) => sizes.includes(s));
  return named.length > 1 ? named.map((s) => s[0]).join(' · ') : '';
}

/** Rows of the size guide: each size with its lowest price, its burn time and a bar (25 % → 100 %). */
export function sizeGuide(p: Product | undefined): { size: string; price: number; burn: string; bar: number }[] {
  if (!p) return [];
  const sizes = productSizes(p);
  return sizes
    .map((size, i) => {
      const vs = (p.variants || []).filter((v) => v.size === size && v.price !== null && v.price > 0);
      return { size, price: vs.length ? Math.min(...vs.map((v) => v.price as number)) : 0, burn: vs[0]?.burnTime || '', bar: sizes.length > 1 ? Math.floor(25 + (75 * i) / (sizes.length - 1)) : 100 };
    })
    .filter((r) => r.price > 0);
}

/** "5, 7 or 10" from the owner's box sizes. */
export function orList(n: (number | string)[], word = 'or'): string {
  return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} ${word} ${n[n.length - 1]}`;
}

// ---- scent families ----
interface FamilyBoard {
  oils: string;
  feel: string;
  room: string;
  text: string;
  photo: ImageSource;
  match: RegExp;
}
/** Family copy and photos from the Scent and Main boards; `match` reads a product's own fragrance list. */
export const FAMILY_BOARDS: Record<string, FamilyBoard> = {
  'indian-botanical': { oils: 'Mysore Sandalwood · Vetiver · Mogra', feel: 'Warm, grounding', room: 'Warm and grounding', text: 'Creamy, smooth sandalwood, earthy khus vetiver and the rich white floral of mogra: the scents of Indian homes and temple courtyards.', photo: BACKDROPS.bP104, match: /sandalwood|vetiver|mogra/i },
  floral: { oils: 'Rose · Neroli · Mogra', feel: 'Soft, romantic', room: 'Soft and romantic', text: 'From a soft rose heart to our Summer Floral blend of orange blossom, mogra, rose and bergamot with a creamy vanilla finish.', photo: BACKDROPS.tP52, match: /rose|neroli|mogra|summer floral/i },
  gourmand: { oils: 'Vanilla · Coffee', feel: 'Warm, comforting', room: 'Warm and comforting', text: 'Creamy vanilla and roasted coffee, alone or blended into our café-inspired Coffee + Vanilla.', photo: BACKDROPS.tP63, match: /vanilla|coffee/i },
  'spicy-resinous': { oils: 'Green Cardamom · Frankincense', feel: 'Warm, festive', room: 'Warm and festive', text: 'Fresh aromatic cardamom with a sweet edge, and frankincense: resinous, balsamic and softly smoky.', photo: BACKDROPS.tP61, match: /cardamom|frankincense/i },
  'luxury-woody': { oils: 'Oud', feel: 'Deep, opulent', room: 'Deep and opulent', text: 'A balanced oud accord, deep and resinous, alone or with rose, vanilla or sandalwood.', photo: BACKDROPS.bP82, match: /\boud\b/i },
  'fresh-citrus': { oils: 'Bergamot · Neroli', feel: 'Bright, airy', room: 'Bright and airy', text: "Bergamot's citrus lift and neroli's fresh white-floral note, at the heart of Summer Floral.", photo: BACKDROPS.tP62, match: /bergamot|neroli|summer floral/i }
};
/** Products in a family: set by the owner on the product, or offered in one of the family's oils. */
export function productsInFamily(products: Product[], slug: string): Product[] {
  const re = FAMILY_BOARDS[slug]?.match;
  return products.filter((p) => p.scentFamilySlug === slug || Boolean(re && fragranceOptions([p]).some((f) => re.test(f))));
}
const isBlend = (f: string) => f.includes('+') || /summer floral/i.test(f);
const notAnOil = /unscented|one scent|mixed/i;
/** Core oils = the single oils of the product with the fullest range; blends = every blend on sale. */
export function scentCounts(products: Product[]): { oils: number; blends: number } {
  return {
    oils: Math.max(0, ...products.map((p) => fragranceOptions([p]).filter((f) => !isBlend(f) && !notAnOil.test(f)).length)),
    // "Rose + Oud" and "Oud + Rose" are one blend.
    blends: new Set(fragranceOptions(products).filter(isBlend).map((f) => f.toLowerCase().split('+').map((x) => x.trim()).sort().join('+'))).size
  };
}

// ---- occasions ----
export const OCCASION_PHOTOS: Record<string, ImageSource> = {
  christmas: BACKDROPS.tP62,
  birthday: BACKDROPS.tP73,
  wedding: BACKDROPS.bP142,
  housewarming: BACKDROPS.bP84,
  corporate: BACKDROPS.bP143
};

/**
 * The Journal board's photo for each owner-imported story card. Only while the story still has its
 * imported cover: a cover the owner uploads in Admin wins.
 */
const STORY_PHOTOS: Record<string, ImageSource> = {
  'urli-candles-styling-a-floating-centrepiece': BACKDROPS.bWoodbowl,
  'how-to-choose-a-candle-fragrance-for-every-room': BACKDROPS.tP62,
  'flower-candle-bouquets-the-gift-that-never-wilts': BACKDROPS.tLavender,
  'coconut-shell-candles-every-shell-is-one-of-a-kind': BACKDROPS.bP95,
  'pillar-candles-styling-a-shelf-table-or-console': BACKDROPS.tP15,
  'our-six-scent-families-explained': BACKDROPS.bP82,
  'festive-gifting-candles-for-diwali-and-every-celebration': BACKDROPS.bX040,
  'small-gifts-under-500': BACKDROPS.tP121,
  'build-your-own-box-mixing-flowers-and-candles': BACKDROPS.tX022,
  'candle-care-how-to-make-every-candle-last': BACKDROPS.tX038
};
export const storyPhoto = (s: { slug: string; heroImage?: string }): ImageSource | undefined =>
  // Admin uploads are saved as `pages/<slug>/<13-digit time>-name`, imported covers without the time.
  STORY_PHOTOS[s.slug] && (!s.heroImage || (decodeURIComponent(s.heroImage).includes(`pages/${s.slug}/`) && !/\/\d{13}-/.test(decodeURIComponent(s.heroImage)))) ? STORY_PHOTOS[s.slug] : s.heroImage;

// ---- Home: "Four to begin with" ----
const BEGIN_WITH = ['rose-gold-coconut', 'flower-jar', 'spiral-pillar', 'daisy-flower', 'single-teddy'];
/** The owner's Bestseller tag (then `featured`) first; the board's designs fill what is left. */
export function beginWith(products: Product[], limit = 5): Product[] {
  const live = products.filter((p) => hasVerifiedPrice(p) && p.isActive !== false && !p.isHistorical);
  const best = live.filter((p) => (p.tags || []).some((t) => t.toLowerCase() === 'bestseller'));
  const flagged = best.length ? best : live.filter((p) => p.featured);
  const board = BEGIN_WITH.map((id) => live.find((p) => p.id === id || p.slug === id)).filter((p): p is Product => Boolean(p));
  return [...new Set([...flagged, ...board, ...live])].slice(0, limit);
}

// ---- settings text ----
/** "On orders above ₹999" when the owner's minimum is ₹1,000 (or ₹999 itself when entered as 999). */
export const codAbove = (cod: CodConfig) => formatInr(cod.codMinOrder % 100 === 0 ? cod.codMinOrder - 1 : cod.codMinOrder);

// ---- studio (from the published Contact page) ----
/** "…, Yelahanka, Bengaluru, Karnataka 561203" → "Yelahanka, Bengaluru". */
export function shortAddress(address?: string): string {
  if (!address) return '';
  const parts = address.split(',').map((s) => s.trim()).filter(Boolean);
  while (parts.length > 2 && /\d{6}|karnataka|india/i.test(parts[parts.length - 1])) parts.pop();
  return parts.slice(-2).join(', ');
}
/** "Mon – Sat, 10am – 6pm · Sunday closed" → "Mon–Sat · 10am–6pm". */
export function shortHours(hours?: string): string {
  return (hours || '').split(' · ')[0].replace(/\s*[–-]\s*/g, '–').replace(/,\s*/, ' · ');
}
/** First real paragraph of a page's text (headings, quotes and one-line mottos skipped). */
export function firstParagraph(body?: string | null): string {
  const p = (body || '').split(/\n\s*\n/).map((x) => x.trim()).filter((x) => x && !/^[#>*-]/.test(x));
  return (p[0] || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*+/g, '').replace(/\s+/g, ' ');
}

// ---- reviews ----
/** What the review is about: the label stored with it, else the name of the candle it was left on. */
export function reviewLabel(r: ProductReview, products: Product[]): string {
  return r.label || products.find((p) => p.id === r.productId)?.name || '';
}
/** Reviews about gifts first (Gifting page "What they said"), by their stored label. */
export function giftReviews(reviews: ProductReview[]): ProductReview[] {
  return reviews.filter((r) => /gift|wedding|favour|bouquet|custom/i.test(r.label || ''));
}

// ---- corporate facts (from the published Corporate gifting page) ----
/** "Minimum order: 50 pieces. Lead time: 7 days, delivery included. Logo printing: yes, …" → rows. */
export function corporateFacts(body: string | undefined | null, email?: string): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  for (const label of ['Minimum order', 'Lead time', 'Logo printing']) {
    const m = new RegExp(`${label}:\\s*([^.\\n]+)`, 'i').exec((body || '').replace(/\*\*/g, ''));
    if (!m) continue;
    const v = m[1].trim().replace(/^yes, we add your logo$/i, 'Yes, with your logo');
    out.push({ label, value: v.charAt(0).toUpperCase() + v.slice(1) });
  }
  if (out.length && email) out.push({ label: 'Enquiries', value: email });
  return out;
}
