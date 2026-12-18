/**
 * Phase 4H2 against the Firestore + Storage emulators. No mocks: real Express routes, real
 * firebase-admin, real security rules through the browser SDK, and the launch-pack importer on
 * the real launch-pack/ files (dry run, apply, apply again).
 *
 * Build your own box is priced FLAT: the box size price is the whole price of the filled box.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import path from 'path';
import request from 'supertest';
import { doc, updateDoc } from 'firebase/firestore';
import { app } from '../../../server';
import { getAdminDb, getAdminBucket } from '../../server/firestoreAdmin';
import { importLaunchPack, readLaunchPack, formatLaunchPackReport } from '../../../scripts/catalog/importLaunchPack';
import { clearFirestore, getData, seedStoreSettings, TEST_SHIPPING } from './helpers';
import { clientFor, deleteClientApps } from './clientApps';

const ADMIN = { uid: 'admin-uid', email: 'owner@example.com', admin: true };
const SHOPPER = { uid: 'shopper-uid', email: 'shopper@example.com' };
const customer = { fullName: 'Asha Rao', email: 'asha@example.com', phone: '9876543210', addressLine1: '1 Lane', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
const V = (id: string, size: string, option: string | null, price: number | null) => ({ id, size, option, price, weight: '', burnTime: '', image: '', fragrances: null });

// Box sizes as the owner would enter them (values from launch-pack/box.json; EMULATOR only).
const BOX = { sizes: [{ count: 5, name: 'Petite box', price: 1250 }, { count: 7, name: 'Classic box', price: 2000 }], ribbons: ['Blush'], addOns: [] };

async function seed(id: string, data: Record<string, any>, stock = 20) {
  const db = getAdminDb();
  await db.collection('products').doc(id).set({ id, slug: id, name: id, isActive: true, isHistorical: false, priceStatus: 'active', inStock: true, inventoryStatus: 'in_stock', availableStock: stock, ...data });
  await db.collection('inventory').doc(id).set({ productId: id, quantity: stock, availableQuantity: stock, reservedQuantity: 0, inStock: true, status: 'in_stock' });
}
async function seedShop() {
  await seedStoreSettings({ ...TEST_SHIPPING, codEnabled: true, codFee: 49, codMaxOrder: 10000, buildABox: BOX });
  await seed('pillar', { price: 499, boxSize: 'Small', optionLabel: 'Colour', options: ['Ivory', 'Burgundy'], fragrances: ['Vanilla'], variants: [V('pillar-s-ivory', 'Small', 'Ivory', 499), V('pillar-m-ivory', 'Medium', 'Ivory', 599)] });
  await seed('shell', { price: 299, boxSize: '100 g', fragrances: [], variants: [V('shell-100', '100 g', null, 299)] });
  await seed('jar', { price: 199, boxEligible: true, boxSize: null, variants: [V('jar-100', '100 g', null, 199)] });
}
const box5 = (over: Record<string, any> = {}) => ({
  kind: 'box',
  boxSize: 5,
  productIds: ['pillar', 'pillar', 'shell', 'shell', 'shell'],
  variantIds: ['pillar-s-ivory', 'pillar-s-ivory', 'shell-100', 'shell-100', 'shell-100'],
  fragrances: ['Vanilla', null, null, null, null],
  ribbon: 'Blush',
  quantity: 1,
  ...over
});
let seq = 0;
const create = (items: unknown[]) => request(app).post('/api/orders/create').set('Idempotency-Key', `phase4h2-key-${Date.now()}-${++seq}`).send({ items, customer, paymentMethod: 'cod' });

beforeEach(async () => {
  await clearFirestore();
  await getAdminDb().collection('customers').doc(ADMIN.uid).set({ role: 'admin' });
  await getAdminDb().collection('customers').doc(SHOPPER.uid).set({ role: 'customer' });
});
afterAll(async () => {
  await deleteClientApps();
});

describe('flat box price through the real routes', () => {
  beforeEach(seedShop);

  it('quote and order charge the box size price only; a tampered price is ignored', async () => {
    const q = await request(app).post('/api/cart/quote').send({ items: [{ ...box5(), price: 1, unitPrice: 1, totalPrice: 1 }] });
    expect(q.status).toBe(200);
    expect(q.body).toMatchObject({ subtotal: 1250, shipping: 99, total: 1250 + 99 });

    const res = await create([{ ...box5(), price: 1, boxPrice: 1 }]);
    expect(res.status).toBe(200);
    expect(res.body.amount).toBe(1250 + 99 + 49);
    const o = await getData('orders', res.body.orderNumber);
    expect(o!.subtotal).toBe(1250);
    expect(o!.lines[0]).toMatchObject({ kind: 'box', boxSize: 5, boxPrice: 1250, unitPrice: 1250, totalPrice: 1250, ribbon: 'Blush' });
    expect(o!.lines[0].contents[0]).toEqual({ productId: 'pillar', productName: 'pillar', variantId: 'pillar-s-ivory', size: 'Small', option: 'Ivory', fragrance: 'Vanilla' });
    // every candle inside is taken from stock (Phase 4K-0: COD commits at once)
    expect(await getData('inventory', 'pillar')).toMatchObject({ availableQuantity: 18, reservedQuantity: 0 });
    expect(await getData('inventory', 'shell')).toMatchObject({ availableQuantity: 17, reservedQuantity: 0 });
  });

  it.each([
    ['wrong count', box5({ productIds: ['shell'], variantIds: ['shell-100'], fragrances: undefined }), /exactly 5/],
    ['wrong size', box5({ variantIds: ['pillar-m-ivory', 'pillar-s-ivory', 'shell-100', 'shell-100', 'shell-100'] }), /only at Small/],
    ['item not allowed', box5({ productIds: ['jar', 'pillar', 'shell', 'shell', 'shell'], variantIds: ['jar-100', 'pillar-s-ivory', 'shell-100', 'shell-100', 'shell-100'], fragrances: undefined }), /cannot go in a gift box/],
    ['fragrance not in the product', box5({ fragrances: ['Oud', null, null, null, null] }), /fragrance is not available/]
  ])('refuses a box: %s (quote and order; nothing reserved)', async (_n, line, re) => {
    const q = await request(app).post('/api/cart/quote').send({ items: [line] });
    expect(q.status).toBe(400);
    expect(q.body.error).toMatch(re);
    const res = await create([line]);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(re);
    expect(await getData('inventory', 'pillar')).toMatchObject({ availableQuantity: 20, reservedQuantity: 0 });
    expect((await getAdminDb().collection('orders').get()).size).toBe(0);
  });
});

describe('boxSize under the security rules', () => {
  beforeEach(async () => {
    await seed('pillar', { price: 499, variants: [V('pillar-s-ivory', 'Small', 'Ivory', 499)] });
  });
  it('an admin can set and clear boxSize; a shopper cannot; bad values are refused', async () => {
    const admin = clientFor(ADMIN).db;
    await updateDoc(doc(admin, 'products', 'pillar'), { boxSize: 'Small' });
    expect(await getData('products', 'pillar')).toMatchObject({ boxSize: 'Small' });
    await updateDoc(doc(admin, 'products', 'pillar'), { boxSize: null });
    expect((await getData('products', 'pillar'))!.boxSize).toBeNull();
    await expect(updateDoc(doc(admin, 'products', 'pillar'), { boxSize: 5 })).rejects.toThrow();
    await expect(updateDoc(doc(admin, 'products', 'pillar'), { boxSize: '' })).rejects.toThrow();
    await expect(updateDoc(doc(clientFor(SHOPPER).db, 'products', 'pillar'), { boxSize: 'Small' })).rejects.toThrow();
  });
});

describe('import:launch-pack sets boxSize from box.json and never writes settings/store', () => {
  const pack = readLaunchPack(path.resolve(__dirname, '../../../launch-pack'));
  const run = (apply: boolean) => importLaunchPack({ db: getAdminDb(), bucket: getAdminBucket(), pack, apply, imageSizes: false, storageEmulatorHost: process.env.FIREBASE_STORAGE_EMULATOR_HOST });

  it('dry run first, then apply, then apply again (idempotent)', async () => {
    const dry = await run(false);
    expect(dry.errors).toEqual([]);
    expect(Object.keys(dry.box.products)).toHaveLength(19);
    expect(formatLaunchPackReport(dry)).toContain('5 candles · Petite box · ₹1250');
    expect((await getAdminDb().collection('products').get()).size).toBe(0);

    await run(true);
    expect(await getData('products', 'spiral-pillar')).toMatchObject({ boxSize: 'Small' });
    expect(await getData('products', 'babys-breath-coconut')).toMatchObject({ boxSize: '100 g' });
    expect(await getData('products', 'rose-petal-urli')).toMatchObject({ boxSize: '3.5 inch' });
    expect((await getData('products', 'garden-basket-bouquet'))!.boxSize).toBeNull();
    expect(await getData('settings', 'store')).toBeUndefined();

    const again = await run(true);
    expect(again.products).toMatchObject({ create: [], update: [] });

    // the imported catalogue fills a real box at the flat price once the owner enters the sizes
    await seedStoreSettings({ ...TEST_SHIPPING, buildABox: BOX });
    const ids = ['spiral-pillar', 'rose-flower', 'rose-gold-coconut', 'gold-leaf-urli', 'classic-jar'];
    const variantIds = ['spiral-pillar-small-ivory', 'rose-flower-one-flower-red', 'rose-gold-coconut-100-g', 'gold-leaf-urli-3-5-inch', 'classic-jar-100-g-amber'];
    const products = await Promise.all(ids.map((id) => getData('products', id)));
    for (const [i, p] of products.entries()) expect(p!.variants.map((v: any) => v.id)).toContain(variantIds[i]);
    const q = await request(app).post('/api/cart/quote').send({ items: [{ kind: 'box', boxSize: 5, productIds: ids, variantIds, quantity: 1 }] });
    expect(q.status).toBe(200);
    expect(q.body.subtotal).toBe(1250);
  });
});
