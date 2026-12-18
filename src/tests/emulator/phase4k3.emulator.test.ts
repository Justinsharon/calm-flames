/**
 * Phase 4K-3 against the Firestore + Storage emulators (nothing mocked): photo sizes written to a
 * second bucket (IMAGE_BUCKET), never to the store bucket, and older sets moved over by the backfill.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import crypto from 'crypto';
import sharp from 'sharp';
import { getAdminDb, getAdminBucket, getSizesBucket } from '../../server/firestoreAdmin';
import { backfillImageSets } from '../../server/imageBackfill';
import { downloadUrl } from '../../../scripts/catalog/migrate';
import { parseImageSets, variantUrl } from '../../lib/imageSets';
import { clearFirestore, getData } from './helpers';

const SIZES = 'calm-flames-img-test';
// The real path: IMAGE_BUCKET names the bucket and getSizesBucket() picks it up.
const sizesBucket = () => {
  process.env.IMAGE_BUCKET = SIZES;
  return getSizesBucket();
};
afterAll(() => {
  delete process.env.IMAGE_BUCKET;
});

async function wipe(bucket: ReturnType<typeof getAdminBucket>, prefix: string) {
  const [files] = await bucket.getFiles({ prefix }).catch(() => [[]] as any);
  await Promise.all(files.map((f: any) => f.delete().catch(() => undefined)));
}

beforeEach(async () => {
  await clearFirestore();
  await wipe(getAdminBucket(), 'products/cdn-jar/');
  await wipe(sizesBucket(), 'products/cdn-jar/');
});

async function seedJar() {
  const bucket = getAdminBucket();
  const token = crypto.randomUUID();
  const jpeg = await sharp({ create: { width: 900, height: 700, channels: 3, background: { r: 120, g: 40, b: 50 } } }).jpeg().toBuffer();
  await bucket.file('products/cdn-jar/main.jpg').save(jpeg, { resumable: false, contentType: 'image/jpeg', metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
  const url = downloadUrl(bucket.name, 'products/cdn-jar/main.jpg', token, process.env.FIREBASE_STORAGE_EMULATOR_HOST);
  await getAdminDb().collection('products').doc('cdn-jar').set({ name: 'Jar', isActive: true, price: 500, images: [url] });
  return url;
}

describe('4K-3 sizes in IMAGE_BUCKET', () => {
  it('backfill writes the copies only to the sizes bucket, records it, and the URL serves', async () => {
    const url = await seedJar();
    const r = await backfillImageSets(getAdminDb(), getAdminBucket(), { apply: true, sizesBucket: sizesBucket() });
    expect(r.products[0]).toMatchObject({ added: [url], uploaded: 6, failed: [] });
    const [inStore] = await getAdminBucket().getFiles({ prefix: 'products/cdn-jar/v/' });
    expect(inStore).toHaveLength(0);
    const [inSizes] = await sizesBucket().getFiles({ prefix: 'products/cdn-jar/v/' });
    expect(inSizes).toHaveLength(6);
    for (const f of inSizes) expect((await f.getMetadata())[0].cacheControl).toBe('public, max-age=31536000, immutable');
    const set = parseImageSets((await getData('products', 'cdn-jar'))!.imageSets)[0];
    expect(set.variants.bucket).toBe(SIZES);
    const res = await fetch(variantUrl(set, 400, 'jpg', ''));
    expect(res.status).toBe(200);
    expect((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width).toBe(400);
    // Idempotent.
    expect((await backfillImageSets(getAdminDb(), getAdminBucket(), { apply: true, sizesBucket: sizesBucket() })).products[0]).toMatchObject({ uploaded: 0, changed: false });
  });

  it('sets made before IMAGE_BUCKET (in the store bucket) are remade in the sizes bucket by the backfill', async () => {
    await seedJar();
    await backfillImageSets(getAdminDb(), getAdminBucket(), { apply: true });
    expect(parseImageSets((await getData('products', 'cdn-jar'))!.imageSets)[0].variants.bucket).toBeUndefined();
    const dry = await backfillImageSets(getAdminDb(), getAdminBucket(), { apply: false, sizesBucket: sizesBucket() });
    expect(dry.products[0].added).toHaveLength(1);
    await backfillImageSets(getAdminDb(), getAdminBucket(), { apply: true, sizesBucket: sizesBucket() });
    expect(parseImageSets((await getData('products', 'cdn-jar'))!.imageSets)[0].variants.bucket).toBe(SIZES);
    expect((await sizesBucket().getFiles({ prefix: 'products/cdn-jar/v/' }))[0]).toHaveLength(6);
  });
});
