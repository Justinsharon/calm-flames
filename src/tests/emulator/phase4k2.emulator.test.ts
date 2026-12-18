/**
 * Phase 4K-2 against the Firestore + Storage emulators: real firebase-admin, real sharp, real
 * Storage objects. Uses one product of the real launch pack (rose-petal-urli: a 2x cut-out and a
 * 2x photo) so it runs in seconds. Nothing is mocked.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import sharp from 'sharp';
import { app } from '../../../server';
import { getAdminDb, getAdminBucket } from '../../server/firestoreAdmin';
import { importLaunchPack, readLaunchPack, type LaunchPack } from '../../../scripts/catalog/importLaunchPack';
import { backfillImageSets } from '../../server/imageBackfill';
import { downloadUrl } from '../../../scripts/catalog/migrate';
import { parseImageSets, productPhotoUrls, variantUrl } from '../../lib/imageSets';
import { clearFirestore, getData } from './helpers';

const ID = 'rose-petal-urli';
const full = readLaunchPack(path.resolve(__dirname, '../../../launch-pack'));
const pack: LaunchPack = {
  ...full,
  products: full.products.filter((p) => p.id === ID),
  variants: full.variants.filter((v) => v.productId === ID),
  reviews: [],
  journal: [],
  infoPages: [],
  box: undefined
};
const run = (apply: boolean, extra: Record<string, unknown> = {}) =>
  importLaunchPack({ db: getAdminDb(), bucket: getAdminBucket(), pack, apply, storageEmulatorHost: process.env.FIREBASE_STORAGE_EMULATOR_HOST, ...extra });

async function wipeStorage(prefix: string) {
  const [files] = await getAdminBucket().getFiles({ prefix });
  await Promise.all(files.map((f) => f.delete().catch(() => undefined)));
}

beforeEach(async () => {
  await clearFirestore();
  await wipeStorage(`products/${ID}/`);
  await wipeStorage('products/bf-jar/');
});

describe('4K-2 launch-pack import with 2x photos and fixed sizes', () => {
  it('uploads the 2x files at the same Storage paths, makes the sizes and records them; a re-run changes nothing', async () => {
    const dry = await run(false);
    expect(dry.images.from2x.length).toBe(dry.images.upload.length);
    expect(dry.images.upload.length).toBeGreaterThan(0);
    expect((await getAdminBucket().getFiles({ prefix: `products/${ID}/` }))[0]).toHaveLength(0);

    const r = await run(true);
    expect(r.errors).toEqual([]);
    expect(r.images.sizesUploaded).toBeGreaterThan(0);
    const doc = (await getData('products', ID))!;
    // Same paths and fields as before 4K-2 (products/<id>/<file>), now the 2x bytes.
    const [cutFile] = await getAdminBucket().file(`products/${ID}/tc_ru.png`).download();
    expect(crypto.createHash('md5').update(cutFile).digest('hex')).toBe(
      crypto.createHash('md5').update(fs.readFileSync(path.resolve(__dirname, '../../../launch-pack/images-2x/tc_ru.png'))).digest('hex')
    );
    const sets = parseImageSets(doc.imageSets);
    expect(sets.map((s) => s.src)).toEqual(productPhotoUrls(doc));
    const cut = sets.find((s) => s.src === doc.cutoutImage)!;
    expect(cut).toMatchObject({ alpha: true, variants: { formats: ['webp', 'png'] } });
    const photo = sets.find((s) => !s.alpha)!;
    expect(photo.variants.formats).toEqual(['avif', 'webp', 'jpg']);
    for (const s of sets) {
      expect(s.variants.widths.every((w) => w <= s.w)).toBe(true);
      expect(s.variants.path.startsWith(`products/${ID}/v/`)).toBe(true);
      for (const w of s.variants.widths) {
        for (const f of s.variants.formats) {
          const [meta] = await getAdminBucket().file(`${s.variants.path}/${w}.${f}`).getMetadata();
          expect(meta.cacheControl).toBe('public, max-age=31536000, immutable');
        }
      }
    }
    // The URL the storefront builds (no CDN) serves the copy from the emulator, no token needed.
    const res = await fetch(variantUrl(photo, photo.variants.widths[0], 'jpg'));
    expect(res.status).toBe(200);
    expect((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width).toBe(photo.variants.widths[0]);

    const again = await run(true);
    expect(again.images.sizesUploaded).toBe(0);
    expect(again.images.upload).toEqual([]);
    expect(again.products.unchanged).toEqual([ID]);
  });

  it('--images-only touches photos only: prices, stock and text stay as the owner left them', async () => {
    expect((await run(true, { imagesOnly: true })).skippedMissing).toEqual([ID]);
    expect(await getData('products', ID)).toBeUndefined();

    await run(true, { imageSizes: false });
    const db = getAdminDb();
    const before = (await getData('products', ID))!;
    const ownerVariants = before.variants.map((v: any) => ({ ...v, price: 777, weight: 'owner weight' }));
    await db.collection('products').doc(ID).update({ price: 777, description: 'Owner text', variants: ownerVariants, availableStock: 3, imageSets: [] });
    await db.collection('inventory').doc(ID).update({ availableQuantity: 3 });

    const r = await run(true, { imagesOnly: true });
    expect(r.imagesOnly).toBe(true);
    expect(r.products.update).toEqual([ID]);
    expect(r.collections.create).toEqual([]);
    const after = (await getData('products', ID))!;
    expect(after).toMatchObject({ price: 777, description: 'Owner text', availableStock: 3 });
    expect(after.variants.map((v: any) => [v.price, v.weight])).toEqual(ownerVariants.map((v: any) => [777, 'owner weight']));
    expect(parseImageSets(after.imageSets).length).toBe(productPhotoUrls(after).length);
    expect(await getData('inventory', ID)).toMatchObject({ availableQuantity: 3 });
    expect((await run(true, { imagesOnly: true })).products.unchanged).toEqual([ID]);
  });
});

describe('4K-2 images:backfill', () => {
  it('dry run writes nothing; --apply gives photos already in Storage their sizes; idempotent; other hosts left alone', async () => {
    const bucket = getAdminBucket();
    const token = crypto.randomUUID();
    const jpeg = await sharp({ create: { width: 1300, height: 900, channels: 3, background: { r: 90, g: 30, b: 40 } } }).jpeg().toBuffer();
    await bucket.file('products/bf-jar/main.jpg').save(jpeg, { resumable: false, contentType: 'image/jpeg', metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
    const url = downloadUrl(bucket.name, 'products/bf-jar/main.jpg', token, process.env.FIREBASE_STORAGE_EMULATOR_HOST);
    await getAdminDb().collection('products').doc('bf-jar').set({ name: 'Jar', isActive: true, price: 500, images: [url, 'https://example.com/elsewhere.jpg'] });

    const dry = await backfillImageSets(getAdminDb(), bucket, { apply: false });
    expect(dry.products.find((p) => p.productId === 'bf-jar')).toMatchObject({ added: [url], uploaded: 0 });
    expect((await getData('products', 'bf-jar'))!.imageSets).toBeUndefined();
    expect((await bucket.getFiles({ prefix: 'products/bf-jar/v/' }))[0]).toHaveLength(0);

    const r = await backfillImageSets(getAdminDb(), bucket, { apply: true });
    expect(r.products.find((p) => p.productId === 'bf-jar')).toMatchObject({ added: [url], uploaded: 9, failed: [] });
    const d = (await getData('products', 'bf-jar'))!;
    expect(d).toMatchObject({ name: 'Jar', price: 500 });
    const sets = parseImageSets(d.imageSets);
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ src: url, w: 1300, h: 900, variants: { widths: [400, 800, 1200], formats: ['avif', 'webp', 'jpg'] } });

    const again = await backfillImageSets(getAdminDb(), bucket, { apply: true });
    expect(again.products.find((p) => p.productId === 'bf-jar')).toMatchObject({ added: [], uploaded: 0, changed: false });
  });
});

describe('4K-2 admin endpoint', () => {
  it('POST /api/admin/products/:id/image-sets needs an admin sign-in', async () => {
    expect((await request(app).post('/api/admin/products/jar/image-sets')).status).toBe(401);
    expect((await request(app).post('/api/admin/products/jar/image-sets').set('Authorization', 'Bearer nope')).status).toBe(401);
  });
});
