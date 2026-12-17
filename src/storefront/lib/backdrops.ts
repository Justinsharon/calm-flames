/**
 * Phase 4H2: bundled decorative backdrops (site imagery, never product photos) in AVIF + WebP
 * with a JPEG fallback, several widths each (src/storefront/lib/backdrops.generated.ts, made by
 * `npm run build:backdrops`). Product and page photos from Firestore stay plain URLs.
 */
export interface Backdrop {
  /** srcset strings ("url 640w, url 1200w"). */
  avif: string;
  webp: string;
  jpg: string;
  /** Widest JPEG (for <img src>, og:image and anywhere a single URL is needed). */
  src: string;
  width: number;
  height: number;
}

/** An image prop: a plain URL (Firestore/Storage) or a bundled responsive backdrop. */
export type ImageSource = string | Backdrop;

export const isBackdrop = (v: unknown): v is Backdrop => Boolean(v && typeof v === 'object' && 'avif' in (v as object) && 'src' in (v as object));
export const imageUrl = (v: ImageSource | undefined): string | undefined => (v === undefined ? undefined : isBackdrop(v) ? v.src : v);
