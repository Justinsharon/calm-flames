/**
 * Phase 4G launch-pack importer (owner's approved catalogue + content).
 *
 * Reads launch-pack/ (catalogue.json, content/*.json, images/, design/blob-map.json) and:
 *  - uploads every image the catalogue and journal use to Firebase Storage
 *    (products/<productId>/<file>, pages/<slug>/<file>), reusing an object when its MD5 matches;
 *  - writes products with variants (price = lowest priced variant; priceStatus missing when none);
 *  - creates the inventory doc with stock 100 only if the product has none (never resets stock
 *    or reservations on a re-run);
 *  - imports the reviews as approved, owner-imported testimonials (source 'owner-import');
 *  - imports journal articles and info pages into `pages` as published docs (HTML → safe Markdown);
 *  - creates missing collection docs with the catalogue's names;
 *  - Phase 4H2: sets `boxSize` on products from box.json (null for products not in boxes) and
 *    prints the box sizes/prices/ribbons for the owner to enter in Admin → Store settings (it
 *    never writes settings/store).
 *  - Phase 4K-4: copies each product's stage callouts from its board (design/P-<id>.dc.html) into
 *    `callouts`, create-only: a product that already has `callouts` (edited in Admin) keeps them.
 *    The board's heading / ghost word / card note (`stage`) and `ingredients` are create-only too.
 * Dry run by default; `apply` writes. Idempotent: a second run reports everything unchanged.
 *
 * Phase 4K-2: photos come from images-2x/<name> when the pack has it, else images/<name> (same
 * Storage paths and product fields; an object is re-uploaded only when its bytes changed). Each
 * product photo also gets its fixed sizes (src/server/imageVariants.ts) and an entry in the
 * product's `imageSets`. `imagesOnly` touches photos only: image fields + imageSets of products
 * that already exist; never prices, stock, text, reviews, pages or collections.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Firestore } from 'firebase-admin/firestore';
import { downloadUrl } from './migrate';
import { boardCallouts, boardCardNotes, boardStageCopy, boardSupportFaq } from './boardCallouts';
import { lowestVariantPrice, type ProductVariant } from '../../src/lib/variants';
import { productPhotoUrls, type ImageSet } from '../../src/lib/imageSets';
import { ensureImageSet } from '../../src/server/imageVariants';
import type { CollectionSlug } from '../../src/lib/taxonomy';

export const LAUNCH_STOCK = 100;

export const COLLECTION_BY_NAME: Record<string, CollectionSlug> = {
  'Pillar & Sculptural': 'pillar-sculptural',
  'Jar Candles': 'jar-candles',
  'Coconut Shell': 'coconut-shell',
  'Urli & Centrepieces': 'urli-centrepieces',
  'Flower Candles': 'flower-candles',
  'Candle Bouquets': 'floral-bouquets'
};

/** Info-page headings in content/info-pages.json → page slug + type. */
export const INFO_PAGE_BY_HEADING: Record<string, { slug: string; type: 'info' | 'faq' | 'contact' }> = {
  'Our Story': { slug: 'our-story', type: 'info' },
  Contact: { slug: 'contact', type: 'contact' },
  'FAQ & candle care': { slug: 'faq', type: 'faq' },
  Shipping: { slug: 'shipping', type: 'info' },
  Returns: { slug: 'returns', type: 'info' },
  Privacy: { slug: 'privacy', type: 'info' },
  Terms: { slug: 'terms', type: 'info' },
  'Corporate gifting': { slug: 'corporate', type: 'info' }
};

const JOURNAL_CATEGORY: Record<string, string> = { style: 'Styling', scent: 'Scent guides', gift: 'Gifting', care: 'Candle care' };
/** Journal order is the pack's order (index 0 = newest); dates are fixed so re-runs match. */
const JOURNAL_BASE_DATE = Date.parse('2026-12-01T09:00:00Z');

const CONTENT_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const MAX_IMAGE = 5 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Pack reading + validation (pure)
// ---------------------------------------------------------------------------
export interface PackProduct {
  id: string;
  name: string;
  collection: string;
  short: string;
  description: string;
  fragrances: string[] | null;
  optionLabel: string | null;
  options: string[];
  cutout: string | null;
  optionImages: string[] | null;
  gallery: string[];
  stock: number;
  priceStatus: string;
}
export interface PackVariant {
  productId: string;
  variantId: string;
  size: string;
  option: string | null;
  price: number | null;
  weight: string;
  burnTime: string;
  fragrances: string[] | null;
  image: string | null;
}
/** Owner rules for Build your own box (launch-pack/box.json). */
export interface BoxRules {
  pricing: string;
  sizes: { count: number; name: string; price: number }[];
  ribbons: string[];
  items: { productId: string | string[]; size: string; label?: string }[];
}

export function readBoxRules(dir: string): BoxRules {
  const b = readJson(path.join(dir, 'box.json'));
  return { pricing: b.pricing, sizes: b.sizes, ribbons: b.ribbons || [], items: b.items || [] };
}

/** productId → the size it goes into boxes at (products not listed are not in boxes). */
export function boxSizeByProduct(rules: BoxRules): Map<string, string> {
  const m = new Map<string, string>();
  for (const it of rules.items) for (const id of Array.isArray(it.productId) ? it.productId : [it.productId]) m.set(id, it.size);
  return m;
}

/** The exact values the owner copies into Admin → Store settings → Build-a-box. */
export function formatBoxSettingsForOwner(rules: BoxRules): string {
  return [
    `Build-a-box (enter in Admin → Store settings; pricing: ${rules.pricing} = the size price is the whole box):`,
    ...rules.sizes.map((s) => `  ${s.count} candles · ${s.name} · ₹${s.price}`),
    `  Ribbons: ${rules.ribbons.join(', ') || '(none)'}`
  ].join('\n');
}

export interface LaunchPack {
  products: PackProduct[];
  variants: PackVariant[];
  reviews: { id: string; name: string; city?: string; text: string; title?: string; /** What it is about, e.g. "Scented candle – general". */ prod?: string; productIds: string[]; permission?: boolean; status?: string }[];
  journal: { index: number; category: string; title: string; meta: string; html: string }[];
  infoPages: { id: string; html: string }[];
  blobMap: Record<string, { key: string; file: string | null }>;
  imagesDir: string;
  /** Phase 4K-2: the owner's 2x photos (preferred when a file of the same name is there). */
  images2xDir?: string;
  /** Phase 4H2: box.json (absent in older packs = boxSize left unset). */
  box?: BoxRules;
  /** Phase 4K-4: product board HTML by product id (design/P-<id>.dc.html), for the callouts. */
  boards?: Record<string, string>;
  /** Phase 4K-5: the page boards that carry owner wording (card notes, support questions). */
  pageBoards?: Record<string, string>;
}

const readJson = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));

export function readLaunchPack(dir: string): LaunchPack {
  const cat = readJson(path.join(dir, 'catalogue.json'));
  return {
    products: cat.products,
    variants: cat.variants,
    reviews: readJson(path.join(dir, 'content', 'reviews.json')),
    journal: readJson(path.join(dir, 'content', 'journal.json')),
    infoPages: readJson(path.join(dir, 'content', 'info-pages.json')),
    blobMap: readJson(path.join(dir, 'design', 'blob-map.json')),
    imagesDir: path.join(dir, 'images'),
    ...(fs.existsSync(path.join(dir, 'images-2x')) ? { images2xDir: path.join(dir, 'images-2x') } : {}),
    ...(fs.existsSync(path.join(dir, 'box.json')) ? { box: readBoxRules(dir) } : {}),
    boards: readBoards(path.join(dir, 'design'), cat.products.map((p: { id: string }) => p.id)),
    pageBoards: readBoards(path.join(dir, 'design'), ['Category', 'Pillar', 'Gifting', 'Support'], '')
  };
}

function readBoards(designDir: string, ids: string[], prefix = 'P-'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of ids) {
    const f = path.join(designDir, `${prefix}${id}.dc.html`);
    if (fs.existsSync(f)) out[id] = fs.readFileSync(f, 'utf8');
  }
  return out;
}

/** Problems that stop the import (nothing is written when there are any). */
export function validatePack(pack: LaunchPack): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const p of pack.products) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(p.id)) errors.push(`Product id "${p.id}" is not a valid slug.`);
    if (ids.has(p.id)) errors.push(`Product ${p.id} appears twice.`);
    ids.add(p.id);
    if (!COLLECTION_BY_NAME[p.collection]) errors.push(`Product ${p.id}: unknown collection "${p.collection}".`);
    if (p.optionImages && p.optionImages.length !== p.options.length) errors.push(`Product ${p.id}: ${p.options.length} options but ${p.optionImages.length} option images.`);
  }
  const vids = new Set<string>();
  for (const v of pack.variants) {
    const p = pack.products.find((x) => x.id === v.productId);
    if (!p) errors.push(`Variant ${v.variantId}: unknown product ${v.productId}.`);
    if (vids.has(v.variantId)) errors.push(`Variant ${v.variantId} appears twice.`);
    vids.add(v.variantId);
    if (v.price !== null && !(typeof v.price === 'number' && v.price > 0)) errors.push(`Variant ${v.variantId}: price must be above 0 or null.`);
    if (p && v.option !== null && !p.options.includes(v.option)) errors.push(`Variant ${v.variantId}: option "${v.option}" is not one of ${p.id}'s options.`);
  }
  for (const p of pack.products) if (!pack.variants.some((v) => v.productId === p.id)) errors.push(`Product ${p.id} has no variants.`);
  for (const r of pack.reviews) for (const pid of r.productIds || []) if (!ids.has(pid)) errors.push(`Review ${r.id}: unknown product ${pid}.`);
  if (pack.box) {
    if (pack.box.pricing !== 'flat') errors.push(`box.json: pricing "${pack.box.pricing}" is not supported (only "flat").`);
    for (const [pid, size] of boxSizeByProduct(pack.box)) {
      if (!ids.has(pid)) errors.push(`box.json: unknown product ${pid}.`);
      else if (!pack.variants.some((v) => v.productId === pid && v.size === size)) errors.push(`box.json: ${pid} has no ${size} variant.`);
    }
  }
  for (const f of imagesUsed(pack)) {
    const full = imageSource(pack, f);
    const shown = path.relative(path.dirname(pack.imagesDir), full);
    if (!fs.existsSync(full)) errors.push(`Image not found: images/${f}`);
    else if (fs.statSync(full).size > MAX_IMAGE) errors.push(`Image larger than 5 MB: ${shown}`);
    else if (!CONTENT_TYPES[path.extname(f).toLowerCase()]) errors.push(`Unsupported image type: images/${f}`);
  }
  return errors;
}

/** Phase 4K-2: the file to upload for `name`: images-2x/<name> when present, else images/<name>. */
export function imageSource(pack: Pick<LaunchPack, 'imagesDir' | 'images2xDir'>, name: string): string {
  if (pack.images2xDir) {
    const hi = path.join(pack.images2xDir, name);
    if (fs.existsSync(hi)) return hi;
  }
  return path.join(pack.imagesDir, name);
}

function imagesUsed(pack: LaunchPack): string[] {
  const s = new Set<string>();
  for (const p of pack.products) for (const f of [p.cutout, ...(p.optionImages || []), ...p.gallery]) if (f) s.add(f);
  for (const v of pack.variants) if (v.image) s.add(v.image);
  for (const j of pack.journal) for (const f of journalImageFiles(j.html, pack.blobMap)) s.add(f);
  return [...s];
}

// ---------------------------------------------------------------------------
// HTML (owner content) → the storefront's safe Markdown subset (pure)
// ---------------------------------------------------------------------------
const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const textOf = (html: string) => decode(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

function inline(html: string): string {
  return decode(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, t) => `**${textOf(t)}**`)
      .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, t) => `*${textOf(t)}*`)
      .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, t) => (/^(https?:|mailto:|tel:)/i.test(href) ? `[${textOf(t)}](${href})` : textOf(t)))
      .replace(/<[^>]+>/g, '')
  )
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .join('\n')
    .trim();
}

/** Owner HTML → Markdown: headings, paragraphs, blockquotes, FAQ (details/summary → ## Q). */
export function htmlToMarkdown(html: string): string {
  const out: string[] = [];
  const re = /<(h2|h3|p|blockquote|details)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const [, tag, inner] = m;
    const t = tag.toLowerCase();
    if (t === 'details') {
      const q = /<summary[^>]*>([\s\S]*?)<\/summary>/i.exec(inner);
      const a = inner.replace(/<summary[^>]*>[\s\S]*?<\/summary>/i, '');
      if (q) out.push(`## ${textOf(q[1])}`, inline(a));
    } else if (t === 'h2') out.push(`## ${textOf(inner)}`);
    else if (t === 'h3') out.push(`### ${textOf(inner)}`);
    else if (t === 'blockquote') out.push(`> ${textOf(inner)}`);
    else {
      const body = inline(inner);
      if (body) out.push(body);
    }
  }
  return out.filter(Boolean).join('\n\n').trim();
}

function blobIds(html: string): string[] {
  return [...html.matchAll(/\/_blob\/([0-9a-f]{32})/g)].map((x) => x[1]);
}
function journalImageFiles(html: string, blobMap: LaunchPack['blobMap']): string[] {
  return blobIds(html)
    .map((id) => blobMap[id]?.file)
    .filter((f): f is string => Boolean(f))
    .map((f) => f.replace(/^images\//, ''));
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[₹&]/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

/** Pure description of one journal article (images as local file names). */
export function journalArticle(j: LaunchPack['journal'][number], blobMap: LaunchPack['blobMap'], knownProducts: Set<string>) {
  const title = textOf(/<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(j.html)?.[1] || j.title);
  // Drop the meta line, the title (shown by the page) and the product grid at the end.
  let body = j.html.replace(/<p class="micro"[\s\S]*?<\/p>/i, '').replace(/<h2[^>]*>[\s\S]*?<\/h2>/i, '');
  const cut = body.search(/<h3[^>]*>\s*Candles in this/i);
  const tail = cut >= 0 ? body.slice(cut) : '';
  if (cut >= 0) body = body.slice(0, cut);
  const productIds = [...new Set([...tail.matchAll(/href="P-([a-z0-9-]+)\.dc\.html"/g)].map((x) => x[1]))].filter((id) => knownProducts.has(id));
  const markdown = htmlToMarkdown(body);
  const firstPara = markdown.split('\n\n').find((x) => !x.startsWith('#') && !x.startsWith('>')) || '';
  const minutes = Number(/(\d+)\s*min read/.exec(j.meta)?.[1]) || undefined;
  const hero = journalImageFiles(j.html, blobMap)[0];
  return {
    slug: slugify(title),
    title,
    category: JOURNAL_CATEGORY[j.category] || j.meta.split('·')[0].trim(),
    summary: firstPara.replace(/\*+/g, '').slice(0, 300),
    body: markdown,
    heroFile: hero,
    readMinutes: minutes,
    productIds,
    publishedAt: new Date(JOURNAL_BASE_DATE - j.index * 86400000).toISOString()
  };
}

// ---------------------------------------------------------------------------
// The import
// ---------------------------------------------------------------------------
type Bucket = any;
export interface LaunchPackOptions {
  db: Firestore;
  bucket: Bucket;
  /** Phase 4K-3: where photo sizes go (IMAGE_BUCKET); default the store bucket. */
  sizesBucket?: Bucket;
  pack: LaunchPack;
  apply: boolean;
  storageEmulatorHost?: string;
  /** Phase 4K-2: photos only (see the header). */
  imagesOnly?: boolean;
  /** Phase 4K-4: only fill missing board wording (callouts, stage, ingredients, care page) on existing products. */
  boardCopyOnly?: boolean;
  /** Phase 4K-2: make the fixed sizes + imageSets (default true; tests of other parts turn it off). */
  imageSizes?: boolean;
}
type Counts = { create: string[]; update: string[]; unchanged: string[] };
const counts = (): Counts => ({ create: [], update: [], unchanged: [] });
export interface LaunchPackReport {
  applied: boolean;
  errors: string[];
  images: { upload: string[]; unchanged: string[]; from2x: string[]; sizesUploaded: number; sets: number };
  products: Counts;
  /** imagesOnly: products in the pack that are not in Firestore yet (left for a full import). */
  skippedMissing: string[];
  imagesOnly: boolean;
  boardCopyOnly: boolean;
  inventory: { create: string[]; existing: string[] };
  collections: { create: string[]; existing: string[] };
  reviews: Counts;
  pages: Counts;
  /** Phase 4H2: products that go in boxes (id → size) and the owner settings text. */
  box: { products: Record<string, string>; ownerSettings: string | null };
  /** Phase 4K-4: callouts written (new), kept (owner's), and boards that could not be read. */
  callouts: { set: string[]; kept: string[]; unreadable: string[] };
}

/** "Scented candle – general" → "Scented candle · general" (as the boards print it). */
export const reviewLabelOf = (prod?: string): string | null => prod?.trim().replace(/\s+[–-]\s+/g, ' · ') || null;

const md5 = (b: Buffer) => crypto.createHash('md5').update(b).digest('base64');
/** Stable comparison of plain JSON values (key order ignored). */
function same(a: unknown, b: unknown): boolean {
  const norm = (v: any): any => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])])) : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}
function pick(doc: Record<string, any> | undefined, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, doc?.[k] ?? null]));
}

export async function importLaunchPack(o: LaunchPackOptions): Promise<LaunchPackReport> {
  const report: LaunchPackReport = {
    applied: o.apply,
    errors: validatePack(o.pack),
    images: { upload: [], unchanged: [], from2x: [], sizesUploaded: 0, sets: 0 },
    products: counts(),
    skippedMissing: [],
    imagesOnly: Boolean(o.imagesOnly),
    boardCopyOnly: Boolean(o.boardCopyOnly),
    inventory: { create: [], existing: [] },
    collections: { create: [], existing: [] },
    reviews: counts(),
    pages: counts(),
    box: { products: o.pack.box ? Object.fromEntries(boxSizeByProduct(o.pack.box)) : {}, ownerSettings: o.pack.box ? formatBoxSettingsForOwner(o.pack.box) : null },
    callouts: { set: [], kept: [], unreadable: [] }
  };
  if (report.errors.length) return { ...report, applied: false };
  const { db, pack } = o;
  const cardNotes = boardCardNotes({ ...pack.boards, ...pack.pageBoards });
  /** Board wording the product does not have yet (create-only: anything stored, even [], is the owner's). */
  const boardFieldsFor = (id: string, cur: Record<string, any> | undefined): Record<string, unknown> => {
    const html = pack.boards?.[id];
    const out: Record<string, unknown> = {};
    if (cur?.callouts !== undefined) report.callouts.kept.push(id);
    else {
      const vs = pack.variants.filter((v) => v.productId === id);
      const got = html ? boardCallouts(html, vs.map((v) => v.size), vs.map((v) => v.burnTime).filter(Boolean) as string[]) : { callouts: [], problems: ['no board'] };
      if (got.problems.length) report.callouts.unreadable.push(`${id} (${got.problems.join('; ')})`);
      if (got.callouts.length) {
        out.callouts = got.callouts;
        report.callouts.set.push(id);
      }
    }
    const copy = boardStageCopy(html || '');
    if (copy.stage && cur?.stage === undefined) out.stage = { ...copy.stage, ...(cardNotes[id] ? { note: cardNotes[id] } : {}) };
    // Phase 4K-5: a heading saved before its card note was known gets the note only.
    else if (cur?.stage && cur.stage.note === undefined && cardNotes[id]) out.stage = { ...cur.stage, note: cardNotes[id] };
    if (copy.ingredients && !cur?.ingredients) out.ingredients = copy.ingredients;
    return out;
  };
  /** The boards' "How to burn & care" text → pages/candle-care, only when that page is missing. */
  const carePage = async () => {
    const body = Object.values(pack.boards || {}).map((h) => boardStageCopy(h).care).find(Boolean);
    if (!body) return;
    const ref = db.collection('pages').doc('candle-care');
    if ((await ref.get()).exists) return;
    report.pages.create.push('candle-care');
    const now = new Date().toISOString();
    if (o.apply) await ref.set({ slug: 'candle-care', type: 'care', title: 'How to burn & care', body, published: true, publishedAt: now, source: 'owner-import', updatedAt: now });
  };
  /** Phase 4K-5: the support board's questions → pages/support-faq, only when that page is missing. */
  const supportFaqPage = async () => {
    const body = boardSupportFaq(pack.pageBoards?.Support || '');
    if (!body) return;
    const ref = db.collection('pages').doc('support-faq');
    if ((await ref.get()).exists) return;
    report.pages.create.push('support-faq');
    const now = new Date().toISOString();
    if (o.apply) await ref.set({ slug: 'support-faq', type: 'faq', title: 'Common questions', body, published: true, publishedAt: now, source: 'owner-import', updatedAt: now });
  };
  if (o.boardCopyOnly) {
    for (const p of pack.products) {
      const ref = db.collection('products').doc(p.id);
      const snap = await ref.get();
      if (!snap.exists) {
        report.skippedMissing.push(p.id);
        continue;
      }
      const fields = boardFieldsFor(p.id, snap.data());
      const changed = Object.keys(fields).length > 0;
      report.products[changed ? 'update' : 'unchanged'].push(p.id);
      if (o.apply && changed) await ref.update({ ...fields, updatedAt: new Date().toISOString() });
    }
    await carePage();
    await supportFaqPage();
    // Phase 4K-5: label owner-imported reviews that have none yet.
    for (const r of pack.reviews) {
      const ref = db.collection('reviews').doc(`owner-import-${r.id}`);
      const snap = await ref.get();
      const fill = snap.exists && !snap.data()?.label && reviewLabelOf(r.prod);
      if (snap.exists) report.reviews[fill ? 'update' : 'unchanged'].push(r.id);
      if (fill && o.apply) await ref.update({ label: fill });
    }
    return report;
  }
  const urls = new Map<string, string>();
  /** Phase 4K-2: download URL → the bytes uploaded there (for the fixed sizes). */
  const bytesByUrl = new Map<string, Buffer>();

  /** Upload (when apply and changed) and return the image's download URL. */
  const image = async (file: string, storagePath: string): Promise<string> => {
    const key = storagePath;
    if (urls.has(key)) return urls.get(key)!;
    const src = imageSource(pack, file);
    if (pack.images2xDir && src.startsWith(pack.images2xDir)) report.images.from2x.push(storagePath);
    const buf = fs.readFileSync(src);
    const obj = o.bucket.file(storagePath);
    const [exists] = await obj.exists();
    let token: string | undefined;
    if (exists) {
      const [meta] = await obj.getMetadata();
      token = meta?.metadata?.firebaseStorageDownloadTokens?.split(',')[0];
      if (meta?.md5Hash === md5(buf) && token) {
        report.images.unchanged.push(storagePath);
        const u = downloadUrl(o.bucket.name, storagePath, token, o.storageEmulatorHost);
        urls.set(key, u);
        bytesByUrl.set(u, buf);
        return u;
      }
    }
    token = token || crypto.randomUUID();
    report.images.upload.push(storagePath);
    if (o.apply) {
      await obj.save(buf, {
        resumable: false,
        contentType: CONTENT_TYPES[path.extname(file).toLowerCase()],
        metadata: { cacheControl: 'public, max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } }
      });
    }
    const u = downloadUrl(o.bucket.name, storagePath, token, o.storageEmulatorHost);
    urls.set(key, u);
    bytesByUrl.set(u, buf);
    return u;
  };

  /** Phase 4K-2: the fixed sizes of every photo a product doc uses, in the doc's photo order. */
  const imageSetsFor = async (productId: string, d: Record<string, any>): Promise<ImageSet[] | undefined> => {
    if (o.imageSizes === false) return undefined;
    const sets: ImageSet[] = [];
    for (const url of productPhotoUrls(d)) {
      const buf = bytesByUrl.get(url);
      if (!buf) continue;
      const r = await ensureImageSet(o.sizesBucket || o.bucket, buf, productId, url, o.apply, o.bucket.name);
      report.images.sizesUploaded += r.uploaded;
      sets.push(r.set);
    }
    report.images.sets += sets.length;
    return sets;
  };

  // ---- collections (create-only, names from the catalogue) ----
  const names = o.imagesOnly ? [] : [...new Set(pack.products.map((p) => p.collection))];
  for (const [i, name] of names.entries()) {
    const slug = COLLECTION_BY_NAME[name];
    const ref = db.collection('collections').doc(slug);
    if ((await ref.get()).exists) report.collections.existing.push(slug);
    else {
      report.collections.create.push(slug);
      if (o.apply) await ref.set({ slug, name, sortOrder: i, createdAt: new Date().toISOString() });
    }
  }

  // ---- products + variants + inventory ----
  const PRODUCT_KEYS = ['name', 'slug', 'collection', 'shortDescription', 'description', 'fragrances', 'optionLabel', 'options', 'cutoutImage', 'optionImages', 'images', 'variants', 'price', 'priceStatus', 'isActive', 'isHistorical', 'sortOrder', 'imageSets', ...(pack.box ? ['boxSize'] : [])];
  const IMAGE_KEYS = ['cutoutImage', 'optionImages', 'images', 'variants', 'imageSets'];
  const boxSizes = pack.box ? boxSizeByProduct(pack.box) : null;
  for (const [i, p] of pack.products.entries()) {
    const dir = `products/${p.id}`;
    const variants: ProductVariant[] = [];
    for (const v of pack.variants.filter((x) => x.productId === p.id)) {
      variants.push({
        id: v.variantId,
        size: v.size,
        option: v.option,
        price: v.price,
        weight: v.weight,
        burnTime: v.burnTime,
        image: v.image ? await image(v.image, `${dir}/${v.image}`) : '',
        fragrances: v.fragrances && v.fragrances.length ? v.fragrances : null
      });
    }
    const optionImages: Record<string, string> = {};
    for (const [k, opt] of p.options.entries()) {
      const f = p.optionImages?.[k];
      if (f) optionImages[opt] = await image(f, `${dir}/${f}`);
    }
    const gallery: string[] = [];
    for (const f of p.gallery) gallery.push(await image(f, `${dir}/${f}`));
    const price = lowestVariantPrice(variants);
    const doc = {
      name: p.name,
      slug: p.id,
      collection: COLLECTION_BY_NAME[p.collection],
      shortDescription: p.short,
      description: p.description,
      fragrances: p.fragrances || [],
      optionLabel: p.optionLabel ?? null,
      options: p.options || [],
      cutoutImage: p.cutout ? await image(p.cutout, `${dir}/${p.cutout}`) : null,
      optionImages,
      images: gallery,
      variants,
      price,
      priceStatus: price > 0 ? 'active' : 'missing',
      isActive: true,
      isHistorical: false,
      sortOrder: i,
      ...(boxSizes ? { boxSize: boxSizes.get(p.id) ?? null } : {})
    };
    const ref = db.collection('products').doc(p.id);
    const snap = await ref.get();
    if (o.imagesOnly) {
      // Photos only: the existing doc keeps every other field; variants keep their prices etc.
      if (!snap.exists) {
        report.skippedMissing.push(p.id);
        continue;
      }
      const cur = snap.data() || {};
      const imageById = new Map(variants.map((v) => [v.id, v.image]));
      const curVariants: any[] = Array.isArray(cur.variants) ? cur.variants : [];
      const next: Record<string, any> = {
        cutoutImage: doc.cutoutImage,
        optionImages: doc.optionImages,
        images: doc.images,
        variants: curVariants.map((v) => (imageById.has(v?.id) ? { ...v, image: imageById.get(v.id) } : v))
      };
      const sets = await imageSetsFor(p.id, { ...cur, ...next });
      if (sets) next.imageSets = sets;
      const changed = !same(pick(cur, IMAGE_KEYS), pick(next, IMAGE_KEYS));
      report.products[changed ? 'update' : 'unchanged'].push(p.id);
      if (o.apply && changed) await ref.update({ ...next, updatedAt: new Date().toISOString() });
      continue;
    }
    const sets = await imageSetsFor(p.id, doc);
    if (sets) (doc as Record<string, any>).imageSets = sets;
    const boardFields = boardFieldsFor(p.id, snap.data());
    const invRef = db.collection('inventory').doc(p.id);
    const invExists = (await invRef.get()).exists;
    const stockFields = invExists ? {} : { inStock: true, inventoryStatus: 'in_stock', availableStock: LAUNCH_STOCK };
    const newBoardFields = Object.keys(boardFields).length > 0;
    if (!snap.exists) report.products.create.push(p.id);
    else if (!newBoardFields && same(pick(snap.data(), PRODUCT_KEYS), pick(doc, PRODUCT_KEYS))) report.products.unchanged.push(p.id);
    else report.products.update.push(p.id);
    if (invExists) report.inventory.existing.push(p.id);
    else report.inventory.create.push(p.id);
    if (o.apply) {
      const now = new Date().toISOString();
      if (!snap.exists || newBoardFields || !same(pick(snap.data(), PRODUCT_KEYS), pick(doc, PRODUCT_KEYS)) || !invExists) {
        await ref.set({ id: p.id, ...doc, ...boardFields, ...stockFields, ...(snap.exists ? {} : { createdAt: now }), updatedAt: now }, { merge: true });
      }
      if (!invExists) {
        await invRef.set({ productId: p.id, quantity: LAUNCH_STOCK, availableQuantity: LAUNCH_STOCK, reservedQuantity: 0, inStock: true, status: 'in_stock', updatedAt: now });
      }
    }
  }

  if (o.imagesOnly) return report;

  // ---- reviews: approved owner-imported testimonials ----
  const REVIEW_KEYS = ['productIds', 'productId', 'authorName', 'city', 'title', 'label', 'body', 'status', 'source'];
  for (const r of pack.reviews) {
    if (r.permission === false || (r.status && r.status !== 'approved')) continue;
    const doc = { productIds: r.productIds, productId: r.productIds[0], authorName: r.name, city: r.city || null, title: r.title || null, label: reviewLabelOf(r.prod), body: r.text, status: 'approved', source: 'owner-import' };
    const ref = db.collection('reviews').doc(`owner-import-${r.id}`);
    const snap = await ref.get();
    const kind = !snap.exists ? 'create' : same(pick(snap.data(), REVIEW_KEYS), doc) ? 'unchanged' : 'update';
    report.reviews[kind].push(r.id);
    if (o.apply && kind !== 'unchanged') await ref.set({ ...doc, createdAt: snap.data()?.createdAt || new Date().toISOString() }, { merge: true });
  }

  // ---- pages: journal + info ----
  const PAGE_KEYS = ['slug', 'type', 'title', 'eyebrow', 'summary', 'body', 'heroImage', 'category', 'readMinutes', 'productIds', 'published', 'publishedAt'];
  const known = new Set(pack.products.map((p) => p.id));
  const pages: Record<string, any>[] = [];
  for (const j of pack.journal) {
    const a = journalArticle(j, pack.blobMap, known);
    pages.push({
      slug: a.slug,
      type: 'journal',
      title: a.title,
      eyebrow: a.category,
      category: a.category,
      summary: a.summary || null,
      body: a.body,
      heroImage: a.heroFile ? await image(a.heroFile, `pages/${a.slug}/${a.heroFile}`) : null,
      readMinutes: a.readMinutes ?? null,
      productIds: a.productIds,
      published: true,
      publishedAt: a.publishedAt
    });
  }
  for (const ip of pack.infoPages) {
    const heading = textOf(/<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(ip.html)?.[1] || '');
    const target = INFO_PAGE_BY_HEADING[heading];
    if (!target) {
      report.errors.push(`Info page ${ip.id}: unknown heading "${heading}" (skipped).`);
      continue;
    }
    pages.push({
      slug: target.slug,
      type: target.type,
      title: heading,
      eyebrow: null,
      category: null,
      summary: null,
      body: htmlToMarkdown(ip.html.replace(/<h2[^>]*>[\s\S]*?<\/h2>/i, '')),
      heroImage: null,
      readMinutes: null,
      productIds: [],
      published: true,
      publishedAt: '2026-12-01T09:00:00.000Z'
    });
  }
  for (const pg of pages) {
    // Nulls / empty lists are not stored (the pages rules allow optional fields only when present).
    const clean = Object.fromEntries(Object.entries(pg).filter(([, v]) => v !== null && !(Array.isArray(v) && v.length === 0)));
    const ref = db.collection('pages').doc(pg.slug);
    const snap = await ref.get();
    const kind = !snap.exists ? 'create' : same(pick(snap.data(), PAGE_KEYS), pick(clean, PAGE_KEYS)) ? 'unchanged' : 'update';
    report.pages[kind].push(pg.slug);
    if (o.apply && kind !== 'unchanged') await ref.set({ ...clean, source: 'owner-import', updatedAt: new Date().toISOString() });
  }
  if (pack.infoPages.length) await carePage();
  await supportFaqPage();
  return report;
}

export function formatLaunchPackReport(r: LaunchPackReport): string {
  const line = (label: string, c: Counts) => `${label.padEnd(12)} create ${c.create.length} · update ${c.update.length} · unchanged ${c.unchanged.length}${c.update.length ? `\n             updates: ${c.update.join(', ')}` : ''}`;
  return [
    r.applied ? 'APPLIED' : 'DRY RUN (nothing written; add --apply to write)',
    ...(r.imagesOnly ? ['Photos only (--images-only): prices, stock, text, reviews and pages are not touched.'] : []),
    ...(r.boardCopyOnly ? ['Board wording only (--board-copy): fills missing callouts, headings, ingredients, review labels and the care page; nothing already stored is changed.'] : []),
    ...(r.errors.length ? ['', 'Errors:', ...r.errors.map((e) => `  - ${e}`)] : []),
    '',
    `Images       upload ${r.images.upload.length} · unchanged ${r.images.unchanged.length} · from images-2x ${r.images.from2x.length}`,
    `Image sizes  ${r.images.sets} product photos · ${r.applied ? `${r.images.sizesUploaded} copies uploaded (the rest were already there)` : 'copies are made with --apply'}`,
    ...(r.skippedMissing.length ? [`Not in Firestore yet (run a full import first): ${r.skippedMissing.join(', ')}`] : []),
    line('Products', r.products),
    `Inventory    create ${r.inventory.create.length} (stock ${LAUNCH_STOCK}) · existing ${r.inventory.existing.length} (left as is)`,
    `Collections  create ${r.collections.create.length} · existing ${r.collections.existing.length}`,
    line('Reviews', r.reviews),
    line('Pages', r.pages),
    `Callouts     from boards ${r.callouts.set.length} · kept (already set) ${r.callouts.kept.length}`,
    ...(r.callouts.unreadable.length ? [`             could not read: ${r.callouts.unreadable.join(', ')}`] : []),
    ...(r.box.ownerSettings && !r.boardCopyOnly
      ? ['', `Box items   ${Object.keys(r.box.products).length} products get a boxSize (all others: none)`, ...Object.entries(r.box.products).map(([id, s]) => `             ${id} → ${s}`), '', r.box.ownerSettings, '(Not written by this script: settings/store is entered by the owner.)']
      : [])
  ].join('\n');
}
