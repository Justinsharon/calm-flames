/**
 * Phase 4G against the Firestore + Storage emulators. No mocks: real Express routes, real
 * firebase-admin, real security rules through the browser SDK, and the launch-pack importer
 * run on the real launch-pack/ files (dry run, apply, apply again).
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import path from 'path';
import request from 'supertest';
import { doc, updateDoc } from 'firebase/firestore';
import { app } from '../../../server';
import { getAdminDb, getAdminBucket } from '../../server/firestoreAdmin';
import { importLaunchPack, readLaunchPack } from '../../../scripts/catalog/importLaunchPack';
import { saveProductVariants } from '../../services/adminCatalogService';
import { getApprovedReviews } from '../../services/reviewsService';
import { clearFirestore, getData, seedStoreSettings, TEST_SHIPPING } from './helpers';
import { clientFor, deleteClientApps } from './clientApps';

const ADMIN = { uid: 'admin-uid', email: 'owner@example.com', admin: true };
const SHOPPER = { uid: 'shopper-uid', email: 'shopper@example.com' };
const customer = { fullName: 'Asha Rao', email: 'asha@example.com', phone: '9876543210', addressLine1: '1 Lane', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
const V = (id: string, size: string, option: string | null, price: number | null) => ({ id, size, option, price, weight: '250 g', burnTime: '5–7 hrs', image: '', fragrances: null });

// Fixture product for the EMULATOR (test prices only).
async function seedPillar() {
  const db = getAdminDb();
  await db.collection('products').doc('pillar').set({
    name: 'Classic Pillar', slug: 'pillar', isActive: true, isHistorical: false, price: 499, priceStatus: 'active', inStock: true, inventoryStatus: 'in_stock', availableStock: 10,
    collection: 'pillar-sculptural', optionLabel: 'Colour', options: ['Ivory', 'Burgundy'], fragrances: ['Sandalwood', 'Vanilla'], optionImages: {},
    variants: [V('pillar-s-ivory', 'Small', 'Ivory', 499), V('pillar-m-burgundy', 'Medium', 'Burgundy', 599), V('pillar-l-ivory', 'Large', 'Ivory', null)]
  });
  await db.collection('inventory').doc('pillar').set({ productId: 'pillar', quantity: 10, availableQuantity: 10, reservedQuantity: 0, inStock: true, status: 'in_stock' });
}

beforeEach(async () => {
  await clearFirestore();
  await getAdminDb().collection('customers').doc(ADMIN.uid).set({ role: 'admin' });
  await getAdminDb().collection('customers').doc(SHOPPER.uid).set({ role: 'customer' });
});
afterAll(async () => {
  await deleteClientApps();
});

describe('variant pricing through the real routes', () => {
  beforeEach(async () => {
    await seedStoreSettings({ ...TEST_SHIPPING, codEnabled: true, codFee: 49, codMaxOrder: 5000 });
    await seedPillar();
  });

  it('a tampered client price is ignored; the order stores size, option, fragrance and variant', async () => {
    const items = [{ productId: 'pillar', variantId: 'pillar-m-burgundy', fragrance: 'Vanilla', quantity: 2, price: 1, unitPrice: 1 }];
    const q = await request(app).post('/api/cart/quote').send({ items });
    expect(q.status).toBe(200);
    expect(q.body).toMatchObject({ subtotal: 1198, shipping: 99, total: 1297 });
    const res = await request(app).post('/api/orders/create').set('Idempotency-Key', 'phase4g-order-key-0001').send({ items, customer, paymentMethod: 'cod' });
    expect(res.status).toBe(200);
    expect(res.body.amount).toBe(1198 + 99 + 49);
    const o = await getData('orders', res.body.orderNumber);
    expect(o!.lines[0]).toMatchObject({ productId: 'pillar', variantId: 'pillar-m-burgundy', size: 'Medium', option: 'Burgundy', optionLabel: 'Colour', fragrance: 'Vanilla', unitPrice: 599, totalPrice: 1198 });
    // Phase 4K-0: COD commits the stock at once (2 taken, none left reserved).
    expect(await getData('inventory', 'pillar')).toMatchObject({ availableQuantity: 8, reservedQuantity: 0 });
    const view = await request(app).get(`/api/orders/${res.body.orderNumber}/view`).set('X-Order-Token', res.body.viewToken);
    expect(view.body.lines[0]).toMatchObject({ name: 'Classic Pillar', detail: 'Medium · Burgundy · Vanilla' });
  });

  it('unpriced variant, unknown variant and wrong fragrance are refused; nothing is reserved', async () => {
    const bad = [
      { productId: 'pillar', variantId: 'pillar-l-ivory', fragrance: 'Vanilla', quantity: 1 },
      { productId: 'pillar', variantId: 'pillar-xl-gold', fragrance: 'Vanilla', quantity: 1 },
      { productId: 'pillar', variantId: 'pillar-s-ivory', fragrance: 'Oud', quantity: 1 },
      { productId: 'pillar', variantId: 'pillar-s-ivory', quantity: 1 }
    ];
    for (const [i, line] of bad.entries()) {
      const r = await request(app).post('/api/orders/create').set('Idempotency-Key', `phase4g-bad-key-000${i}`).send({ items: [line], customer, paymentMethod: 'cod' });
      expect(r.status).toBe(400);
    }
    expect(await getData('inventory', 'pillar')).toMatchObject({ availableQuantity: 10, reservedQuantity: 0 });
    expect((await getAdminDb().collection('orders').get()).size).toBe(0);
  });
});

describe('admin variant editing under the security rules', () => {
  beforeEach(seedPillar);
  it('admins save variants (card price recomputed); shoppers cannot; bad shapes are rejected', async () => {
    const admin = clientFor(ADMIN);
    const r = await saveProductVariants('pillar', { optionLabel: 'Colour', options: ['Ivory', 'Burgundy'], fragrances: ['Vanilla'], optionImages: {}, variants: [V('pillar-s-ivory', 'Small', 'Ivory', 450), V('pillar-l-ivory', 'Large', 'Ivory', null)] }, { db: admin.db, storage: admin.storage });
    expect(r).toEqual({ price: 450, priceStatus: 'active' });
    expect(await getData('products', 'pillar')).toMatchObject({ price: 450, priceStatus: 'active', fragrances: ['Vanilla'] });
    await expect(saveProductVariants('pillar', { optionLabel: 'Colour', options: ['Ivory'], fragrances: [], optionImages: {}, variants: [V('pillar-s-ivory', 'Small', 'Teal', 1)] }, { db: admin.db, storage: admin.storage })).rejects.toThrow(/not in the product's options/);
    const shopper = clientFor(SHOPPER);
    await expect(saveProductVariants('pillar', { optionLabel: null, options: [], fragrances: [], optionImages: {}, variants: [V('pillar-s', 'Small', null, 1)] }, { db: shopper.db, storage: shopper.storage })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(admin.db, 'products', 'pillar'), { optionLabel: 'Flavour' })).rejects.toMatchObject({ code: 'permission-denied' });
    // with variants, an "active" card price of 0 is impossible
    await expect(updateDoc(doc(admin.db, 'products', 'pillar'), { price: 0, priceStatus: 'active' })).rejects.toMatchObject({ code: 'permission-denied' });
  });
});

describe('import:launch-pack on the real launch pack', () => {
  const pack = readLaunchPack(path.resolve(__dirname, '../../../launch-pack'));
  const run = (apply: boolean) => importLaunchPack({ db: getAdminDb(), bucket: getAdminBucket(), pack, apply, imageSizes: false, storageEmulatorHost: process.env.FIREBASE_STORAGE_EMULATOR_HOST });

  it('dry run writes nothing; apply writes; a second apply changes nothing and never resets stock', async () => {
    const [files] = await getAdminBucket().getFiles({ prefix: 'products/' });
    await Promise.all(files.map((f: any) => f.delete()));

    const dry = await run(false);
    expect(dry.errors).toEqual([]);
    expect(dry.products.create).toHaveLength(28);
    expect((await getAdminDb().collection('products').get()).size).toBe(0);
    expect((await getAdminBucket().getFiles({ prefix: 'products/' }))[0]).toHaveLength(0);

    const first = await run(true);
    expect(first).toMatchObject({ applied: true, errors: [] });
    expect(first.products.create).toHaveLength(28);
    expect(first.reviews.create).toHaveLength(30);
    expect(first.pages.create).toHaveLength(20); // incl. support-faq (4K-5)
    expect(first.inventory.create).toHaveLength(28);

    const jar = await getData('products', 'classic-jar');
    expect(jar).toMatchObject({ optionLabel: 'Glass', options: ['Clear', 'Amber', 'Frosted'], price: 199, priceStatus: 'active', collection: 'jar-candles' });
    expect(jar!.variants).toHaveLength(12);
    expect(jar!.variants[0].image).toMatch(/products%2Fclassic-jar%2F/);
    expect(await getData('products', 'blush-rose-hatbox')).toMatchObject({ price: 0, priceStatus: 'missing' });
    expect(await getData('inventory', 'classic-jar')).toMatchObject({ quantity: 100, availableQuantity: 100, reservedQuantity: 0 });
    expect(await getData('reviews', 'owner-import-R01')).toMatchObject({ status: 'approved', source: 'owner-import', productIds: ['classic-pillar', 'rosebud-coconut'] });
    expect(await getData('pages', 'faq')).toMatchObject({ type: 'faq', published: true });
    expect(await getData('collections', 'flower-candles')).toMatchObject({ name: 'Flower Candles' });

    // a sale happens between runs: stock must survive a re-import
    await getAdminDb().collection('inventory').doc('classic-jar').update({ availableQuantity: 97, reservedQuantity: 3 });
    const second = await run(true);
    expect(second.images.upload).toEqual([]);
    expect(second.products).toMatchObject({ create: [], update: [] });
    expect(second.reviews).toMatchObject({ create: [], update: [] });
    expect(second.pages).toMatchObject({ create: [], update: [] });
    expect(second.inventory.create).toEqual([]);
    expect(await getData('inventory', 'classic-jar')).toMatchObject({ availableQuantity: 97, reservedQuantity: 3 });

    // the storefront sees owner reviews by any of their productIds (public read, approved only)
    const reviews = await getApprovedReviews('rosebud-coconut', clientFor().db);
    expect(reviews.map((r) => r.id)).toContain('owner-import-R01');
    expect(reviews.every((r) => r.status === 'approved')).toBe(true);
  }, 120000);
});
