/** Yellow sunflower: the real importer and quote endpoint against the Firestore + Storage emulators (no mocks). */
import { beforeEach, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../../../server';
import { getAdminBucket, getAdminDb } from '../../server/firestoreAdmin';
import { importLaunchPack, readLaunchPack, type LaunchPack } from '../../../scripts/catalog/importLaunchPack';
import { clearFirestore, getData, seedStoreSettings, TEST_SHIPPING } from './helpers';

const ID = 'sunflower-flower';
const YELLOW = `${ID}-one-flower-yellow`;
const full = readLaunchPack('launch-pack');
const ids = [ID, 'rose-flower'];
const pack: LaunchPack = { ...full, products: full.products.filter((p) => ids.includes(p.id)), variants: full.variants.filter((v) => ids.includes(v.productId)), reviews: [], journal: [], infoPages: [], box: { ...full.box!, items: full.box!.items.filter((i) => ids.includes(i.productId as string)) } };
/** The pack as it was before Yellow. */
const before: LaunchPack = {
  ...pack,
  products: pack.products.map((p) => (p.id === ID ? { ...p, options: p.options.slice(1), optionImages: p.optionImages!.slice(1) } : p)),
  variants: pack.variants.filter((v) => v.variantId !== YELLOW)
};
const run = (p: LaunchPack, apply: boolean) => importLaunchPack({ db: getAdminDb(), bucket: getAdminBucket(), pack: p, apply, imageSizes: false, storageEmulatorHost: process.env.FIREBASE_STORAGE_EMULATOR_HOST });
beforeEach(clearFirestore);

it('adds Yellow to an imported sunflower only, keeps stock, and the quote accepts it alone and in a box', async () => {
  await run(before, true);
  await getAdminDb().doc(`inventory/${ID}`).update({ quantity: 7, availableQuantity: 7 });
  const dry = await run(pack, false);
  expect(dry.errors).toEqual([]);
  expect(dry.products).toEqual({ create: [], update: [ID], unchanged: ['rose-flower'] });
  expect(dry.images.upload).toEqual([]);
  expect((await getData('products', ID))!.variants).toHaveLength(5);

  await run(pack, true);
  const p = (await getData('products', ID))!;
  expect(p.options[0]).toBe('Yellow');
  expect(p.variants.map((v: any) => v.option)).toEqual(['Yellow', 'Ivory', 'Lilac', 'Red', 'Blush', 'Burgundy']);
  expect(p.variants[0]).toMatchObject({ id: YELLOW, size: 'One flower', price: 149, weight: '60 g', burnTime: '2–4 hrs' });
  expect(p.variants[0].image).toContain(encodeURIComponent(`products/${ID}/tc_sf.png`));
  expect([p.optionImages.Yellow, p.cutoutImage]).toEqual([p.variants[0].image, p.variants[0].image]);
  expect((await getData('inventory', ID))!.quantity).toBe(7);
  expect((await run(pack, true)).products.update).toEqual([]);

  await seedStoreSettings({ ...TEST_SHIPPING, buildABox: { sizes: [{ count: 2, price: 300 }], ribbons: [], addOns: [] } }); // test values
  const quote = (items: unknown[]) => request(app).post('/api/cart/quote').send({ items });
  const one = await quote([{ productId: ID, variantId: YELLOW, fragrance: 'Vanilla', quantity: 2 }]);
  expect([one.status, one.body.subtotal]).toEqual([200, 298]);
  const box = await quote([{ kind: 'box', boxSize: 2, productIds: [ID, ID], variantIds: [YELLOW, YELLOW], quantity: 1 }]);
  expect([box.status, box.body.subtotal]).toEqual([200, 300]);
}, 60_000);
