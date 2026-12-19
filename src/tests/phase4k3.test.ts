/**
 * Phase 4K-3: photo sizes in a separate public bucket (IMAGE_BUCKET) behind Cloud CDN. sharp runs
 * for real; Storage is in-memory fake buckets (no network, no emulator). Emulator side:
 * src/tests/emulator/phase4k3.emulator.test.ts.
 */
import { describe, it, expect, afterEach } from 'vitest';
import sharp from 'sharp';
import { parseImageSets, variantUrl, type ImageSet } from '../lib/imageSets';
import { ensureImageSet, type BucketLike } from '../server/imageVariants';
import { photoOrigin } from '../server/ssr';
import { getSizesBucket } from '../server/firestoreAdmin';
import config from '../../firebase-applet-config.json';

const BUCKET = (config as { storageBucket: string }).storageBucket;
const PHOTO = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/products%2Fjar%2Fp1.jpeg?alt=media&token=abc`;
const SET: ImageSet = {
  src: PHOTO,
  w: 1000,
  h: 1000,
  placeholder: '',
  alpha: false,
  variants: { path: 'products/jar/v/0123456789abcdef0123', widths: [400, 800], formats: ['avif', 'webp', 'jpg'], bucket: 'calm-flames-img' }
};

function fakeBucket(name: string) {
  const objects = new Map<string, Record<string, any>>();
  const bucket: BucketLike = {
    name,
    file: (p: string) => ({
      exists: async () => [objects.has(p)] as [boolean],
      save: async (_d: Buffer, opts: Record<string, any>) => void objects.set(p, opts)
    })
  };
  return { bucket, objects };
}

afterEach(() => {
  delete process.env.IMAGE_BUCKET;
});

describe('4K-3 sizes in a separate public bucket', () => {
  it('copies go to the sizes bucket, the store bucket gets nothing, and the record names the bucket', async () => {
    const store = fakeBucket(BUCKET);
    const sizes = fakeBucket('calm-flames-img');
    const buf = await sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 90, g: 30, b: 40 } } }).jpeg().toBuffer();
    const r = await ensureImageSet(sizes.bucket, buf, 'jar', PHOTO, true, BUCKET);
    expect(r.set.variants.bucket).toBe('calm-flames-img');
    expect(sizes.objects.size).toBe(6);
    expect(store.objects.size).toBe(0);
    for (const o of sizes.objects.values()) expect(o.metadata.cacheControl).toBe('public, max-age=31536000, immutable');
    // Same bucket as the store (IMAGE_BUCKET unset): no bucket field, as in 4K-2.
    expect((await ensureImageSet(store.bucket, buf, 'jar', PHOTO, true, BUCKET)).set.variants.bucket).toBeUndefined();
  });

  it('URLs: CDN when set, else the public Cloud Storage URL of that bucket (emulator: its download URL)', () => {
    expect(variantUrl(SET, 800, 'avif', 'https://img.thecalmflames.com')).toBe('https://img.thecalmflames.com/products/jar/v/0123456789abcdef0123/800.avif');
    expect(variantUrl(SET, 800, 'avif', '')).toBe('https://storage.googleapis.com/calm-flames-img/products/jar/v/0123456789abcdef0123/800.avif');
    const emu = { ...SET, src: `http://127.0.0.1:9199/v0/b/${BUCKET}/o/products%2Fjar%2Fp1.jpeg?alt=media` };
    expect(variantUrl(emu, 400, 'jpg', '')).toBe(`http://127.0.0.1:9199/v0/b/calm-flames-img/o/${encodeURIComponent('products/jar/v/0123456789abcdef0123/400.jpg')}?alt=media`);
    // A photo stored with its plain Cloud Storage URL is production too, not the emulator.
    const gcs = { ...SET, src: `https://storage.googleapis.com/${BUCKET}/products/jar/p1.jpeg` };
    expect(variantUrl(gcs, 800, 'avif', '')).toBe('https://storage.googleapis.com/calm-flames-img/products/jar/v/0123456789abcdef0123/800.avif');
    const snap = { products: [{ imageSets: [SET] }] } as any;
    expect(photoOrigin(snap, '')).toBe('https://storage.googleapis.com');
    expect(photoOrigin(snap, 'https://img.thecalmflames.com')).toBe('https://img.thecalmflames.com');
  });

  it('records keep a valid bucket and drop a malformed one', () => {
    expect(parseImageSets([SET])[0].variants.bucket).toBe('calm-flames-img');
    expect(parseImageSets([{ ...SET, variants: { ...SET.variants, bucket: 'Evil/Bucket' } }])).toEqual([]);
    const { bucket: _b, ...noBucket } = SET.variants;
    expect(parseImageSets([{ ...SET, variants: noBucket }])[0].variants).not.toHaveProperty('bucket');
  });

  it('IMAGE_BUCKET picks the sizes bucket; unset = the store bucket; a bad name is refused', () => {
    expect(getSizesBucket().name).toBe(process.env.FIREBASE_STORAGE_BUCKET || BUCKET);
    process.env.IMAGE_BUCKET = 'calm-flames-img';
    expect(getSizesBucket().name).toBe('calm-flames-img');
    process.env.IMAGE_BUCKET = 'Not A Bucket';
    expect(() => getSizesBucket()).toThrow(/IMAGE_BUCKET/);
  });
});
