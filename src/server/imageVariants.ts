/**
 * Phase 4K-2: make and store the fixed sizes of a product photo (see src/lib/imageSets.ts).
 *
 * - widths 400/800/1200/1600 (never above the original), AVIF q55 + WebP q82 + JPEG q85 for
 *   photos, WebP (alpha) + PNG for cut-outs with transparency;
 * - a 20 px blurred WebP placeholder (base64) and the original's width/height;
 * - stored at products/<id>/v/<hash>/<w>.<ext> with Cache-Control "public, max-age=31536000, immutable".
 *
 * The folder name is a hash of the original's bytes, so the same photo always lands in the same
 * place: re-runs find the copies already there and upload nothing.
 */
import crypto from 'crypto';
import sharp from 'sharp';
import {
  CUTOUT_FORMATS,
  MIME,
  PHOTO_FORMATS,
  VARIANT_CACHE_CONTROL,
  variantWidths,
  type ImageSet,
  type VariantFormat
} from '../lib/imageSets';

/** Minimal Storage bucket surface (firebase-admin's Bucket fits). */
export interface BucketLike {
  name: string;
  file(path: string): {
    exists(): Promise<[boolean]>;
    save(data: Buffer, opts: Record<string, any>): Promise<unknown>;
    download?(): Promise<[Buffer]>;
  };
}

export const PLACEHOLDER_WIDTH = 20;
const QUALITY = { avif: 55, webp: 82, jpg: 85 } as const;

export function contentHash(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 20);
}

/** The record for a photo (no encoding of the sizes yet; cheap enough for a dry run). */
export async function describeImage(buf: Buffer, productId: string, src: string): Promise<ImageSet> {
  if (!/^[A-Za-z0-9_-]+$/.test(productId)) throw new Error(`Unsafe product id for a Storage path: ${productId}`);
  const img = sharp(buf, { failOn: 'error' }).rotate();
  const meta = await img.metadata();
  // .rotate() applies EXIF orientation: swap sides for 90°/270° orientations.
  const turned = (meta.orientation ?? 1) >= 5;
  const w = (turned ? meta.height : meta.width) || 0;
  const h = (turned ? meta.width : meta.height) || 0;
  if (!w || !h) throw new Error('Could not read the photo size.');
  let alpha = false;
  if (meta.hasAlpha) {
    const { isOpaque } = await sharp(buf).stats();
    alpha = !isOpaque;
  }
  const ph = await sharp(buf)
    .rotate()
    .resize({ width: PLACEHOLDER_WIDTH })
    .blur(1.2)
    .webp({ quality: 40, alphaQuality: 40 })
    .toBuffer();
  return {
    src,
    w,
    h,
    placeholder: `data:image/webp;base64,${ph.toString('base64')}`,
    alpha,
    variants: {
      path: `products/${productId}/v/${contentHash(buf)}`,
      widths: variantWidths(w),
      formats: alpha ? [...CUTOUT_FORMATS] : [...PHOTO_FORMATS]
    }
  };
}

export async function encodeVariant(buf: Buffer, width: number, format: VariantFormat): Promise<Buffer> {
  const base = sharp(buf).rotate().resize({ width, withoutEnlargement: true });
  switch (format) {
    case 'avif':
      // tune 'ssim' pinned: sharp 0.35's aom 'auto' tune makes ~20% bigger files at the same quality.
      return base.avif({ quality: QUALITY.avif, effort: 4, tune: 'ssim' }).toBuffer();
    case 'webp':
      return base.webp({ quality: QUALITY.webp, alphaQuality: 90 }).toBuffer();
    case 'jpg':
      return base.flatten({ background: '#ffffff' }).jpeg({ quality: QUALITY.jpg, mozjpeg: true, progressive: true }).toBuffer();
    case 'png':
      return base.png({ compressionLevel: 9, palette: false }).toBuffer();
  }
}

export interface EnsureResult {
  set: ImageSet;
  /** Copies written now (0 when they were all already in Storage). */
  uploaded: number;
}

/**
 * Describe the photo and, when `apply`, upload any copies that are not in Storage yet. The last
 * copy is written last, so "it exists" means the whole set is there.
 */
export async function ensureImageSet(
  bucket: BucketLike,
  buf: Buffer,
  productId: string,
  src: string,
  apply: boolean,
  /** Phase 4K-3: the store bucket's name; when `bucket` is another (IMAGE_BUCKET), the set records it. */
  storeBucketName?: string
): Promise<EnsureResult> {
  const set = await describeImage(buf, productId, src);
  if (storeBucketName && bucket.name !== storeBucketName) set.variants.bucket = bucket.name;
  if (!apply) return { set, uploaded: 0 };
  const files: { w: number; f: VariantFormat }[] = [];
  for (const w of set.variants.widths) for (const f of set.variants.formats) files.push({ w, f });
  const last = files[files.length - 1];
  const [complete] = await bucket.file(`${set.variants.path}/${last.w}.${last.f}`).exists();
  if (complete) return { set, uploaded: 0 };
  // Encode the copies of one photo in parallel (sharp uses its own thread pool); the last one
  // (the "complete" marker) is written only after all the others are in Storage.
  const save = async ({ w, f }: { w: number; f: VariantFormat }) =>
    bucket.file(`${set.variants.path}/${w}.${f}`).save(await encodeVariant(buf, w, f), {
      resumable: false,
      contentType: MIME[f],
      metadata: { cacheControl: VARIANT_CACHE_CONTROL }
    });
  const rest = files.slice(0, -1);
  const missing = (await Promise.all(rest.map(async (x) => ((await bucket.file(`${set.variants.path}/${x.w}.${x.f}`).exists())[0] ? null : x)))).filter(
    (x): x is { w: number; f: VariantFormat } => !!x
  );
  await Promise.all(missing.map(save));
  await save(last);
  const uploaded = missing.length + 1;
  return { set, uploaded };
}

/** Storage object path of a download URL of `bucketName` (production or emulator), else null. */
export function storagePathFromUrl(url: string, bucketName: string): string | null {
  try {
    const u = new URL(url);
    const prefix = `/v0/b/${bucketName}/o/`;
    if (!u.pathname.startsWith(prefix)) return null;
    return decodeURIComponent(u.pathname.slice(prefix.length));
  } catch {
    return null;
  }
}

/** Keep the sets in `urls` order, one per URL, dropping sets for photos no longer used. */
export function mergeImageSets(existing: ImageSet[], fresh: ImageSet[], urls: string[]): ImageSet[] {
  const by = new Map<string, ImageSet>();
  for (const s of existing) by.set(s.src, s);
  for (const s of fresh) by.set(s.src, s);
  return urls.map((u) => by.get(u)).filter((s): s is ImageSet => !!s);
}
