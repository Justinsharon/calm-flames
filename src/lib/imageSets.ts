/**
 * Phase 4K-2: pre-generated sizes of product photos.
 *
 * When a product photo is uploaded (the owner-pack / catalogue importers, Admin photo upload, or the
 * `images:backfill` script), the server writes fixed resized copies next to it in Storage:
 *
 *   products/<id>/v/<hash>/<width>.<avif|webp|jpg>   (photos)
 *   products/<id>/v/<hash>/<width>.<webp|png>        (cut-outs with transparency)
 *
 * and records one ImageSet per photo on the product doc (`imageSets`), keyed by the photo's own
 * download URL (`src`, as it appears in cutoutImage / images / optionImages / variants[].image).
 * The image fields themselves stay plain URLs, so old docs without `imageSets` still render (the
 * storefront then falls back to the `/img` resizer).
 *
 * Pure module: used by the server (generation, SSR, preload links) and the browser alike.
 */

export type VariantFormat = 'avif' | 'webp' | 'jpg' | 'png';

export interface ImageSet {
  /** The original photo's download URL (the value stored in the product's image fields). */
  src: string;
  /** Size of the original (after EXIF rotation). */
  w: number;
  h: number;
  /** Tiny blurred copy, `data:image/webp;base64,…`, shown until the photo loads (opaque photos). */
  placeholder: string;
  /** True for cut-outs with transparency (no placeholder behind them; PNG fallback). */
  alpha: boolean;
  variants: {
    /** Storage folder of the copies: `products/<id>/v/<hash>`. */
    path: string;
    /**
     * Phase 4K-3: the bucket holding the copies when it is not the store bucket (the public
     * `IMAGE_BUCKET` behind Cloud CDN). Absent = next to the original in the store bucket.
     */
    bucket?: string;
    widths: number[];
    /** Preferred first; the last one is the <img> fallback. */
    formats: VariantFormat[];
  };
}

/** The fixed widths (never above the original's width). */
export const VARIANT_WIDTHS = [400, 800, 1200, 1600] as const;
export const PHOTO_FORMATS: VariantFormat[] = ['avif', 'webp', 'jpg'];
export const CUTOUT_FORMATS: VariantFormat[] = ['webp', 'png'];
export const VARIANT_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export const MIME: Record<VariantFormat, string> = { avif: 'image/avif', webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' };

/** Widths to generate for an original `masterWidth` px wide. */
export function variantWidths(masterWidth: number): number[] {
  const ws = VARIANT_WIDTHS.filter((w) => w <= masterWidth);
  return ws.length ? [...ws] : [Math.max(1, Math.round(masterWidth))];
}

const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
const FORMATS = new Set<VariantFormat>(['avif', 'webp', 'jpg', 'png']);
const PATH_RE = /^products\/[A-Za-z0-9_-]+\/v\/[a-f0-9]{8,64}$/;
/** Cloud Storage bucket names (lowercase letters, digits, dots, dashes, underscores). */
export const BUCKET_RE = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;

/** Well-formed sets only (anything malformed is dropped, so a bad record never breaks a page). */
export function parseImageSets(raw: unknown): ImageSet[] {
  if (!Array.isArray(raw)) return [];
  const out: ImageSet[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const v = (r as any).variants;
    if (typeof r.src !== 'string' || !/^https?:\/\//.test(r.src) || !isPosInt(r.w) || !isPosInt(r.h)) continue;
    if (!v || typeof v.path !== 'string' || !PATH_RE.test(v.path)) continue;
    if (!Array.isArray(v.widths) || !v.widths.length || !v.widths.every(isPosInt)) continue;
    if (!Array.isArray(v.formats) || !v.formats.length || !v.formats.every((f: any) => FORMATS.has(f))) continue;
    if (v.bucket !== undefined && (typeof v.bucket !== 'string' || !BUCKET_RE.test(v.bucket))) continue;
    const placeholder = typeof r.placeholder === 'string' && r.placeholder.startsWith('data:image/') && r.placeholder.length < 4000 ? r.placeholder : '';
    out.push({
      src: r.src,
      w: r.w,
      h: r.h,
      placeholder,
      alpha: r.alpha === true,
      variants: {
        path: v.path,
        widths: [...v.widths].sort((a: number, b: number) => a - b),
        formats: [...v.formats],
        ...(v.bucket ? { bucket: v.bucket } : {})
      }
    });
  }
  return out;
}

// ---- URLs ----

declare global {
  interface Window {
    /** Set by the server in every page when IMAGE_CDN_BASE is configured (see src/server/ssr.ts). */
    __TCF_IMG_BASE__?: string;
  }
}

/** A CDN origin (+ optional path) or '' when unset/invalid. */
export function normalizeCdnBase(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) return '';
    if (u.search || u.hash || u.username || u.password) return '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/** IMAGE_CDN_BASE on the server; the value the server put in the page in the browser. */
export function imageCdnBase(): string {
  if (typeof window !== 'undefined') return normalizeCdnBase(window.__TCF_IMG_BASE__);
  const env = typeof process !== 'undefined' ? process.env?.IMAGE_CDN_BASE : undefined;
  return normalizeCdnBase(env);
}

/** Production Storage hosts; any other host of an original is the local emulator. */
const GOOGLE_STORAGE_HOSTS = new Set(['firebasestorage.googleapis.com', 'storage.googleapis.com']);

/**
 * URL of one copy. With a CDN base: `<base>/<path>/<w>.<ext>`. Otherwise the public Storage URL in
 * the original's own bucket and host (production or the local emulator), no token needed: the
 * Storage rules let anyone read products/**.
 */
export function variantUrl(set: ImageSet, width: number, format: VariantFormat, cdnBase: string = imageCdnBase()): string {
  const object = `${set.variants.path}/${width}.${format}`;
  if (cdnBase) return `${cdnBase}/${object}`;
  const u = new URL(set.src);
  if (set.variants.bucket) {
    // A separate public bucket (Phase 4K-3): plain Cloud Storage URL; on the local emulator, the
    // emulator's download URL for that bucket.
    if (GOOGLE_STORAGE_HOSTS.has(u.hostname)) return `https://storage.googleapis.com/${set.variants.bucket}/${object}`;
    return `${u.origin}/v0/b/${set.variants.bucket}/o/${encodeURIComponent(object)}?alt=media`;
  }
  const m = /^\/v0\/b\/([^/]+)\/o\//.exec(u.pathname);
  const bucket = m ? m[1] : '';
  return `${u.origin}/v0/b/${bucket}/o/${encodeURIComponent(object)}?alt=media`;
}

/** The widths to offer, at most `maxWidth` (the smallest copy is always kept). */
export function offeredWidths(set: ImageSet, maxWidth?: number): number[] {
  if (!maxWidth) return set.variants.widths;
  const ws = set.variants.widths.filter((w) => w <= maxWidth);
  return ws.length ? ws : [set.variants.widths[0]];
}

export function variantSrcSet(set: ImageSet, format: VariantFormat, widths: number[], cdnBase?: string): string {
  return widths.map((w) => `${variantUrl(set, w, format, cdnBase)} ${w}w`).join(', ');
}

/** Find the set recorded for a photo URL. */
export function findImageSet(sets: ImageSet[] | undefined, url: string | undefined | null): ImageSet | undefined {
  if (!url || !sets?.length) return undefined;
  return sets.find((s) => s.src === url);
}

/** Every product photo URL a product doc refers to (cut-out, gallery, option and variant images). */
export function productPhotoUrls(d: Record<string, any>): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    if (typeof v === 'string' && v && !out.includes(v)) out.push(v);
  };
  add(d.cutoutImage);
  for (const u of Array.isArray(d.images) ? d.images : []) add(u);
  for (const u of Array.isArray(d.galleryImageUrls) ? d.galleryImageUrls : []) add(u);
  add(d.imageUrl);
  add(d.image);
  if (d.optionImages && typeof d.optionImages === 'object') for (const u of Object.values(d.optionImages)) add(u);
  for (const v of Array.isArray(d.variants) ? d.variants : []) add(v?.image);
  return out;
}
