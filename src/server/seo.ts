/**
 * Server-side <title> / meta description / Open Graph tags for shareable storefront URLs.
 * The SPA renders the page; this only makes links previewable and indexable. Unknown routes
 * and unknown products/collections get HTTP 404 (the SPA shows its 404 page).
 */
import { matchRoute, pageTitle, metaDescription, INFO_PAGE_TITLES, type InfoPageSlug, DEFAULT_DESCRIPTION } from '../lib/routes';
import { getAdminDb } from './firestoreAdmin';
import { productJsonLd } from './siteIndex';
import { productFromDoc, isActiveProduct } from '../lib/productMapping';
import { defaultVariant } from '../lib/variants';
import { pageFromDoc } from '../lib/pages';
import { TAXONOMY_SEED_NAMES, isOneOf, COLLECTION_SLUGS, SCENT_FAMILY_SLUGS, OCCASION_SLUGS, type TaxonomyKind } from '../lib/taxonomy';
import { imageSrcSet, sizedImage, SOFT_BACKDROP_WIDTH, STAGE_MAX_WIDTH, STAGE_SIZES, STAGE_WIDTHS } from '../lib/imageUrl';
import { findImageSet, offeredWidths, variantSrcSet, type ImageSet } from '../lib/imageSets';

/**
 * Phase 4K-2: preload of a photo with pre-generated sizes. It names the first <source> of the
 * <picture> (AVIF for photos, WebP for cut-outs) with the same widths and sizes, so the browser
 * reuses it; browsers that cannot decode that type skip the hint.
 */
function setPreload(set: ImageSet, maxWidth: number, sizes: string): string {
  const fmt = set.variants.formats[0];
  const ws = offeredWidths(set, maxWidth);
  return `<link rel="preload" as="image" type="image/${fmt}" imagesrcset="${escapeHtml(variantSrcSet(set, fmt, ws))}" imagesizes="${escapeHtml(sizes)}" fetchpriority="high" />`;
}

export interface PageMeta {
  status: number;
  title: string;
  description: string;
  image?: string;
  /** LCP image to preload (product stage cut-out for the first priced variant). */
  preload?: string;
  /** Phase 4H3: the page's first-screen backdrop photo (product pages), preloaded too. */
  preloadBackdrop?: string;
  /** Phase 4H2: bundled backdrop that opens this page (its AVIF srcset is preloaded). */
  backdrop?: BackdropName;
  /** Set on product pages (for JSON-LD). */
  product?: import('../types').Product;
}

/** Bundled first-screen backdrops (file stem in src/assets/backdrops). */
export type BackdropName = 'b-rosewood' | 'b-x029' | 'b-x033' | 'b-x040';

/**
 * name → AVIF srcset ("/assets/x029-640-hash.avif 640w, …") from Vite's build manifest
 * (dist/.vite/manifest.json). Pure: the manifest JSON is passed in.
 */
export function backdropSrcsets(manifest: Record<string, { file?: string; assets?: string[] }>): Map<string, string> {
  const files = new Set<string>();
  for (const e of Object.values(manifest)) {
    if (e.file) files.add(e.file);
    for (const a of e.assets || []) files.add(a);
  }
  const by = new Map<string, { w: number; f: string }[]>();
  for (const f of files) {
    const m = /^assets\/(.+)-(\d+)-[A-Za-z0-9_-]+\.avif$/.exec(f);
    if (!m) continue;
    const list = by.get(m[1]) || [];
    list.push({ w: Number(m[2]), f });
    by.set(m[1], list);
  }
  return new Map([...by].map(([k, v]) => [k, v.sort((a, b) => a.w - b.w).map((x) => `/${x.f} ${x.w}w`).join(', ')]));
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Replace title/description/og tags in the built index.html (pure). */
export function injectMeta(template: string, meta: PageMeta, opts: { canonicalUrl?: string; backdrops?: Map<string, string> } = {}): string {
  const t = escapeHtml(meta.title);
  const d = escapeHtml(meta.description);
  let html = template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${t}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${d}" />`)
    .replace(/<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${t}" />`)
    .replace(/<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${d}" />`);
  if (meta.image && /^https?:\/\//.test(meta.image)) {
    html = html.replace('</head>', `    <meta property="og:image" content="${escapeHtml(meta.image)}" />\n  </head>`);
  }
  const sets = meta.product?.imageSets;
  if (meta.preloadBackdrop && meta.preloadBackdrop !== meta.preload && /^https?:\/\//.test(meta.preloadBackdrop) && meta.status === 200) {
    // Same URL the page's soft (blurred) backdrop uses: a small copy (Room → Picture, sizes 100vw).
    const set = findImageSet(sets, meta.preloadBackdrop);
    const link = set
      ? setPreload(set, SOFT_BACKDROP_WIDTH, '100vw')
      : `<link rel="preload" as="image" href="${escapeHtml(sizedImage(meta.preloadBackdrop, SOFT_BACKDROP_WIDTH))}" fetchpriority="high" />`;
    html = html.replace('</head>', `    ${link}\n  </head>`);
  }
  const stageSet = meta.preload && meta.status === 200 ? findImageSet(sets, meta.preload) : undefined;
  if (stageSet) {
    html = html.replace('</head>', `    ${setPreload(stageSet, STAGE_MAX_WIDTH, STAGE_SIZES)}\n  </head>`);
  } else if (meta.preload && /^https?:\/\//.test(meta.preload) && meta.status === 200) {
    const set = imageSrcSet(meta.preload, STAGE_WIDTHS);
    const hints = set ? ` imagesrcset="${escapeHtml(set)}" imagesizes="${STAGE_SIZES}"` : '';
    const href = set ? sizedImage(meta.preload, STAGE_WIDTHS[STAGE_WIDTHS.length - 1]) : meta.preload;
    html = html.replace('</head>', `    <link rel="preload" as="image" href="${escapeHtml(href)}"${hints} fetchpriority="high" />\n  </head>`);
  }
  const set = meta.backdrop && meta.status === 200 ? opts.backdrops?.get(meta.backdrop) : undefined;
  if (set) {
    // Only the first screen's background; browsers without AVIF skip it (type) and use <picture>.
    html = html.replace('</head>', `    <link rel="preload" as="image" type="image/avif" imagesrcset="${escapeHtml(set)}" imagesizes="100vw" fetchpriority="high" />\n  </head>`);
  }
  if (opts.canonicalUrl && meta.status === 200) {
    const c = escapeHtml(opts.canonicalUrl);
    html = html.replace('</head>', `    <link rel="canonical" href="${c}" />\n    <meta property="og:url" content="${c}" />\n  </head>`);
  }
  if (meta.product && meta.status === 200) {
    const ld = productJsonLd(meta.product, opts.canonicalUrl || '');
    if (ld) {
      if (!opts.canonicalUrl) {
        delete ld.url;
        delete (ld.offers as any).url;
      }
      // JSON inside <script>: escape "<" so no value can close the tag.
      const json = JSON.stringify(ld).replace(/</g, '\\u003c');
      html = html.replace('</head>', `    <script type="application/ld+json">${json}</script>\n  </head>`);
    }
  }
  return html;
}

async function taxonomyMeta(kind: TaxonomyKind, slug: string, allowed: readonly string[], suffix: string): Promise<PageMeta> {
  if (!isOneOf(allowed, slug)) return { status: 404, title: pageTitle('Page not found'), description: DEFAULT_DESCRIPTION };
  let name = TAXONOMY_SEED_NAMES[kind][slug];
  let description = '';
  let image: string | undefined;
  try {
    const d = (await getAdminDb().collection(kind).doc(slug).get()).data();
    if (d?.name) name = d.name;
    if (d?.description) description = d.description;
    if (d?.headerImage) image = d.headerImage;
  } catch {
    /* fall back to built-in name */
  }
  return { status: 200, title: pageTitle(`${name}${suffix}`), description: metaDescription(description), image };
}

export async function resolveMeta(pathname: string): Promise<PageMeta> {
  const m = matchRoute(pathname);
  const notFound: PageMeta = { status: 404, title: pageTitle('Page not found'), description: DEFAULT_DESCRIPTION };
  if (!m) return notFound;
  const base = (title?: string, description?: string): PageMeta => ({ status: 200, title: pageTitle(title), description: metaDescription(description) });
  try {
    switch (m.name) {
      case 'home':
        return { ...base(), backdrop: 'b-rosewood' };
      case 'product': {
        const db = getAdminDb();
        const slug = m.params.slug;
        let snap = (await db.collection('products').where('slug', '==', slug).limit(1).get()).docs[0];
        if (!snap) {
          const byId = await db.collection('products').doc(slug).get();
          if (byId.exists) snap = byId as any;
        }
        if (!snap) return notFound;
        const p = productFromDoc(snap.id, snap.data()!);
        if (!isActiveProduct(p)) return notFound;
        return { status: 200, title: pageTitle(p.name), description: metaDescription(p.shortDescription || p.description || p.tagline), image: p.image || undefined, preload: productStageImage(p), preloadBackdrop: (p.galleryImages || []).filter(Boolean)[0] || p.image || undefined, product: p };
      }
      case 'collection':
        return taxonomyMeta('collections', m.params.slug, COLLECTION_SLUGS, ' collection');
      case 'scent':
        return base('Shop by Scent');
      case 'scentFamily':
        return taxonomyMeta('scentFamilies', m.params.family, SCENT_FAMILY_SLUGS, ' scents');
      case 'gifting':
        return base('Gifting');
      case 'occasion':
        return taxonomyMeta('occasions', m.params.occasion, OCCASION_SLUGS, ' gifts');
      case 'journal':
        return { ...base('Journal'), backdrop: 'b-x033' };
      case 'article':
      case 'info': {
        const slug = m.params.slug;
        const page = pageFromDoc(slug, (await getAdminDb().collection('pages').doc(slug).get()).data());
        if (m.name === 'article' && (!page || !page.published || page.type !== 'journal')) return notFound;
        if (page && page.published) return { status: 200, title: pageTitle(page.title), description: metaDescription(page.summary || page.body), image: page.heroImage };
        return base(INFO_PAGE_TITLES[slug as InfoPageSlug]);
      }
      case 'support':
        return base('Help & Support');
      case 'cart':
        return base('Your cart');
      case 'checkout':
        return base('Checkout');
      case 'shop':
        return { ...base('Shop all candles', 'Every candle we pour: pillars, jars, coconut shells, urlis, flower candles and bouquets.'), backdrop: 'b-x029' };
      case 'infoAll':
        return { ...base('Our story & help', 'Our story, shipping, returns, privacy, terms, corporate gifting and FAQ.'), backdrop: 'b-x040' };
      case 'signIn':
        return { ...base('Sign in', 'Sign in with Google to keep your favourites and orders in one place.'), backdrop: 'b-rosewood' };
      case 'unsubscribe':
        return base('Unsubscribe', 'Newsletter preferences.');
      case 'account':
        return base('Your account');
      case 'orderConfirmed':
        // Never reveal anything about the order in the HTML (the page loads it with its token).
        return base('Order confirmed');
      case 'buildBox': {
        // Hidden until the owner configures it in settings/store.
        const snap = await getAdminDb().collection('settings').doc('store').get();
        const { getBuildABoxConfig, parseStoreSettings } = await import('../lib/storeSettings');
        if (!getBuildABoxConfig(parseStoreSettings(snap.exists ? snap.data() : {}))) return notFound;
        return base('Build a Box', 'Choose a box, fill it with the candles you love, and we wrap it by hand with a handwritten note.');
      }
    }
  } catch {
    // Firestore unreachable: serve the page with default tags rather than failing.
    return base();
  }
  return base();
}

/** Same image the product page puts on the stage first (see VariantPicker initialChoice + stageImage). */
export function productStageImage(p: { options?: string[]; variants?: { size?: string; price: number | null; option?: string | null; image?: string }[]; optionImages?: Record<string, string>; cutoutImage?: string; image?: string }): string | undefined {
  const v = defaultVariant(p);
  return (v?.option && p.optionImages?.[v.option]) || v?.image || p.cutoutImage || p.image || undefined;
}
