/**
 * Phase 4H3: right-sized product photos. Photos stay in Firebase Storage exactly as the owner
 * uploaded them; the storefront asks our server for a resized copy (`/img?u=…&w=…`, WebP when the
 * browser takes it) of photos in the store's own bucket. Anything else is used as is.
 */
import firebaseConfig from '../../firebase-applet-config.json';

export const IMAGE_WIDTHS = [320, 480, 640, 1080, 1600] as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[number];

const BUCKET = (firebaseConfig as { storageBucket?: string }).storageBucket || '';

/** A Storage download URL of the store's bucket (or the local Storage emulator's). */
export function isStorePhoto(url: string | undefined | null): url is string {
  if (!url || !BUCKET) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const local = u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  return (u.hostname === 'firebasestorage.googleapis.com' || local) && u.pathname.startsWith(`/v0/b/${BUCKET}/o/`);
}

export function sizedImage(url: string, width: ImageWidth): string;
export function sizedImage(url: string | undefined, width: ImageWidth): string | undefined;
export function sizedImage(url: string | undefined, width: ImageWidth): string | undefined {
  return isStorePhoto(url) ? `/img?w=${width}&u=${encodeURIComponent(url)}` : url;
}

/** `srcset` for a store photo at the given widths, or undefined for any other image. */
export function imageSrcSet(url: string | undefined, widths: readonly ImageWidth[]): string | undefined {
  return isStorePhoto(url) ? widths.map((w) => `${sizedImage(url, w)} ${w}w`).join(', ') : undefined;
}

/** Sizes used by the storefront (kept here so the server preloads exactly what the page loads). */
export const STAGE_WIDTHS: readonly ImageWidth[] = [640, 1080];
export const STAGE_SIZES = '(min-width: 700px) 520px, 78vw';
/** Phase 4K-2: largest pre-generated copy offered on the product stage (520 css px × 2). */
export const STAGE_MAX_WIDTH = 1200;
/** The product page's soft backdrop is blurred 26px: a small copy looks the same. */
export const SOFT_BACKDROP_WIDTH: ImageWidth = 480;
export const CARD_WIDTHS: readonly ImageWidth[] = [320, 640];
export const CARD_SIZES = '(min-width: 1100px) 25vw, (min-width: 700px) 33vw, 50vw';
export const FULL_WIDTHS: readonly ImageWidth[] = [640, 1080, 1600];
