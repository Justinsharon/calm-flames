/**
 * Phase 4K-0 (cash-on-delivery order status) against the Firestore emulator: real firebase-admin,
 * real Express routes, real sweepers. Mocked: only the Razorpay HTTP API (global fetch stubbed
 * for api.razorpay.com; COD orders must never reach it) and, for the parcel event, no mailer.
 */
import crypto from 'crypto';
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { app } from '../../../server';
import { getAdminDb } from '../../server/firestoreAdmin';
import { expireAbandonedOrders } from '../../server/orderExpiry';
import { expireStaleReservations } from '../../server/reservationExpiry';
import { fixCodOrders } from '../../server/codOrderFix';
import { applyParcelEvent } from '../../server/shiprocket';
import { lookupOrder } from '../../server/support';
import { clearFirestore, realFetch, getData, jsonResponse, seedStoreSettings, TEST_SHIPPING } from './helpers';

const customer = { fullName: 'Asha Rao', email: 'asha@example.com', phone: '9876543210', addressLine1: '1 Lane', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
// Fixture values for the EMULATOR only (the owner enters real ones in Firebase).
const COD = { codEnabled: true, codFee: 49, codMaxOrder: 5000 };
const WEBHOOK_SECRET = 'whsec_4k0';
const HOUR_AGO = () => new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();

let rzpCalls = 0;
let keySeq = 0;
const create = (paymentMethod: 'cod' | 'razorpay', quantity = 2) =>
  request(app).post('/api/orders/create').set('Idempotency-Key', `4k0-${Date.now()}-${++keySeq}`).send({ customer, paymentMethod, items: [{ productId: 'laddoo', quantity }] });

beforeAll(() => {
  expect(process.env.FIRESTORE_EMULATOR_HOST, 'run via npm run test:emulator').toBeTruthy();
  vi.stubGlobal('fetch', async (input: any, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith('https://api.razorpay.com/')) {
      rzpCalls++;
      // Orders list for the abandoned-order sweeper: nothing paid.
      if (url.includes('/payments')) return jsonResponse({ items: [] });
      return jsonResponse({ id: `order_rzp_${rzpCalls}` });
    }
    return realFetch(input, init);
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) delete process.env[k];
});
beforeEach(async () => {
  await clearFirestore();
  rzpCalls = 0;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_4k0';
  process.env.RAZORPAY_KEY_SECRET = 'secret_4k0';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  await seedStoreSettings({ ...TEST_SHIPPING, ...COD });
  const db = getAdminDb();
  await db.collection('products').doc('laddoo').set({ id: 'laddoo', slug: 'laddoo', name: 'Laddoo', price: 450, priceStatus: 'active', isActive: true, isHistorical: false, categories: [], moods: [], inStock: true, inventoryStatus: 'in_stock', availableStock: 10 });
  await db.collection('inventory').doc('laddoo').set({ productId: 'laddoo', quantity: 10, availableQuantity: 10, reservedQuantity: 0, inStock: true, status: 'in_stock' });
});

describe('4K-0 new cash-on-delivery orders', () => {
  it('are CONFIRMED with payment COD_DUE, and their stock is committed (reservation CONSUMED)', async () => {
    const res = await create('cod', 2);
    expect(res.status).toBe(200);
    expect(rzpCalls).toBe(0);
    const o = await getData('orders', res.body.orderNumber);
    expect(o).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'COD_DUE', paymentMethod: 'cod', stockCommitted: true, razorpayOrderId: null });
    expect(await getData('inventoryReservations', o!.reservationId)).toMatchObject({ status: 'CONSUMED' });
    expect(await getData('inventory', 'laddoo')).toMatchObject({ availableQuantity: 8, reservedQuantity: 0 });
  });

  it('online orders still wait for payment (PAYMENT_PENDING, stock only reserved)', async () => {
    const res = await create('razorpay', 1);
    expect(res.status).toBe(200);
    const o = await getData('orders', res.body.orderNumber);
    expect(o).toMatchObject({ status: 'PAYMENT_PENDING', paymentStatus: 'PENDING', paymentMethod: 'razorpay' });
    expect(await getData('inventoryReservations', o!.reservationId)).toMatchObject({ status: 'RESERVED' });
    expect(await getData('inventory', 'laddoo')).toMatchObject({ availableQuantity: 9, reservedQuantity: 1 });
  });

  it('payment verify refuses a COD order and writes nothing', async () => {
    const { body } = await create('cod');
    const before = await getData('orders', body.orderNumber);
    // A correctly signed request (so it gets past the signature check to the order).
    const sig = crypto.createHmac('sha256', 'secret_4k0').update('order_x|pay_x').digest('hex');
    const v = await request(app).post('/api/payments/verify').send({ order_number: body.orderNumber, razorpay_order_id: 'order_x', razorpay_payment_id: 'pay_x', razorpay_signature: sig });
    expect(v.status).toBe(409);
    expect(v.body).toMatchObject({ verified: false });
    expect(await getData('orders', body.orderNumber)).toEqual(before);
    expect(rzpCalls).toBe(0);
  });

  it('a Razorpay webhook never changes a COD order', async () => {
    const { body } = await create('cod');
    const before = await getData('orders', body.orderNumber);
    // Even with a (bogus) mapping pointing a Razorpay order at it.
    await getAdminDb().collection('orderMappings').doc('order_bogus').set({ orderNumber: body.orderNumber });
    const payload = JSON.stringify({
      event: 'payment.captured', event_id: 'evt_4k0_1',
      payload: { payment: { entity: { id: 'pay_bogus', order_id: 'order_bogus', amount: Math.round(before!.total * 100), currency: 'INR', status: 'captured' } } }
    });
    const sig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(Buffer.from(payload)).digest('hex');
    const w = await request(app).post('/api/webhooks/razorpay').set('x-razorpay-signature', sig).set('Content-Type', 'application/json').send(payload);
    expect(w.status).toBe(409);
    expect(await getData('orders', body.orderNumber)).toEqual(before);
    expect(await getData('razorpayEvents', 'evt_4k0_1')).toMatchObject({ status: 'FAILED', reconciliationReason: 'COD_ORDER' });
  });

  it('the abandoned-order and reservation sweepers leave COD orders alone, even old ones', async () => {
    const { body } = await create('cod');
    const db = getAdminDb();
    const o = await getData('orders', body.orderNumber);
    await db.collection('orders').doc(body.orderNumber).update({ createdAt: HOUR_AGO() });
    // A pre-fix COD order: still PAYMENT_PENDING with a held reservation, three hours old.
    await db.collection('inventoryReservations').doc('res_legacy').set({ status: 'RESERVED', orderNumber: 'TCF-100001', items: [{ productId: 'laddoo', quantity: 1 }], createdAt: HOUR_AGO() });
    await db.collection('inventory').doc('laddoo').update({ availableQuantity: 7, reservedQuantity: 1 });
    await db.collection('orders').doc('TCF-100001').set({ orderNumber: 'TCF-100001', paymentMethod: 'cod', status: 'PAYMENT_PENDING', paymentStatus: 'PENDING', reservationId: 'res_legacy', total: 499, createdAt: HOUR_AGO() });

    const orders = await expireAbandonedOrders();
    expect(orders.skippedNotRazorpay).toContain('TCF-100001');
    const reservations = await expireStaleReservations();
    expect(reservations.released).toEqual([]);
    expect(await getData('orders', body.orderNumber)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'COD_DUE' });
    expect(await getData('orders', 'TCF-100001')).toMatchObject({ status: 'PAYMENT_PENDING' });
    expect(await getData('inventoryReservations', o!.reservationId)).toMatchObject({ status: 'CONSUMED' });
    expect(await getData('inventoryReservations', 'res_legacy')).toMatchObject({ status: 'RESERVED' });
    expect(await getData('inventory', 'laddoo')).toMatchObject({ availableQuantity: 7, reservedQuantity: 1 });
  });

  it('a delivered COD parcel marks the cash collected', async () => {
    const { body } = await create('cod');
    const r = await applyParcelEvent({ order_id: body.orderNumber, current_status: 'DELIVERED', awb: 'AWB1' }, null);
    expect(r.applied).toBe(true);
    expect(await getData('orders', body.orderNumber)).toMatchObject({ status: 'DELIVERED', paymentStatus: 'COD_COLLECTED' });
  });
});

describe('4K-0 fix:cod-orders', () => {
  async function seedLegacy() {
    const db = getAdminDb();
    await db.collection('inventory').doc('laddoo').update({ availableQuantity: 6, reservedQuantity: 4 });
    const legacy = (n: string, res: string, qty: number, extra: Record<string, unknown> = {}) =>
      Promise.all([
        db.collection('inventoryReservations').doc(res).set({ status: 'RESERVED', orderNumber: n, items: [{ productId: 'laddoo', quantity: qty }], createdAt: HOUR_AGO() }),
        db.collection('orders').doc(n).set({ orderNumber: n, paymentMethod: 'cod', status: 'PAYMENT_PENDING', paymentStatus: 'PENDING', reservationId: res, total: 499, customer, createdAt: HOUR_AGO(), ...extra })
      ]);
    await legacy('TCF-786611', 'res_a', 2, { giftMessage: 'Happy Diwali' });
    await legacy('TCF-786612', 'res_b', 1);
    // Online order waiting for payment: must not be touched.
    await db.collection('inventoryReservations').doc('res_c').set({ status: 'RESERVED', orderNumber: 'TCF-786613', items: [{ productId: 'laddoo', quantity: 1 }], createdAt: HOUR_AGO() });
    await db.collection('orders').doc('TCF-786613').set({ orderNumber: 'TCF-786613', paymentMethod: 'razorpay', status: 'PAYMENT_PENDING', paymentStatus: 'PENDING', reservationId: 'res_c', razorpayOrderId: 'order_c', total: 499 });
  }

  it('dry run lists the COD orders and writes nothing', async () => {
    await seedLegacy();
    const r = await fixCodOrders({ apply: false });
    expect(r.changes.map((c) => c.orderNumber).sort()).toEqual(['TCF-786611', 'TCF-786612']);
    expect(r.skipped).toEqual([{ orderNumber: 'TCF-786613', reason: 'payment method razorpay' }]);
    expect(await getData('orders', 'TCF-786611')).toMatchObject({ status: 'PAYMENT_PENDING', paymentStatus: 'PENDING' });
    expect(await getData('inventory', 'laddoo')).toMatchObject({ availableQuantity: 6, reservedQuantity: 4 });
  });

  it('--apply confirms COD orders, commits their stock, keeps other fields; Razorpay untouched; idempotent', async () => {
    await seedLegacy();
    const r = await fixCodOrders({ apply: true });
    expect(r.changes.every((c) => c.stock === 'committed')).toBe(true);
    expect(await getData('orders', 'TCF-786611')).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'COD_DUE', stockCommitted: true, giftMessage: 'Happy Diwali', total: 499, customer });
    expect(await getData('inventoryReservations', 'res_a')).toMatchObject({ status: 'CONSUMED' });
    expect(await getData('orders', 'TCF-786613')).toMatchObject({ status: 'PAYMENT_PENDING', paymentStatus: 'PENDING' });
    expect(await getData('inventoryReservations', 'res_c')).toMatchObject({ status: 'RESERVED' });
    // 3 of the 4 reserved units belonged to the two COD orders.
    expect(await getData('inventory', 'laddoo')).toMatchObject({ availableQuantity: 6, reservedQuantity: 1 });

    const again = await fixCodOrders({ apply: true });
    expect(again.changes).toEqual([]);
    expect(await getData('inventory', 'laddoo')).toMatchObject({ availableQuantity: 6, reservedQuantity: 1 });
  });

  it('a COD order whose stock was already released is still confirmed, and the report says so', async () => {
    await seedLegacy();
    await getAdminDb().collection('inventoryReservations').doc('res_b').update({ status: 'RELEASED' });
    const r = await fixCodOrders({ apply: true });
    expect(r.changes.find((c) => c.orderNumber === 'TCF-786612')).toMatchObject({ stock: 'not-held' });
    expect(await getData('orders', 'TCF-786612')).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'COD_DUE', stockCommitted: false });
  });
});

describe('4K-0 customers never see orders that did not complete', () => {
  it('order lookup answers "not found" for EXPIRED and FAILED orders; COD orders carry their method', async () => {
    const db = getAdminDb();
    for (const [n, status] of [['TCF-200001', 'EXPIRED'], ['TCF-200002', 'FAILED'], ['TCF-200003', 'CONFIRMED']] as const) {
      await db.collection('orders').doc(n).set({ orderNumber: n, status, paymentMethod: status === 'CONFIRMED' ? 'cod' : 'razorpay', paymentStatus: status === 'CONFIRMED' ? 'COD_DUE' : 'PENDING', customer });
    }
    expect(await lookupOrder('TCF-200001', customer.phone)).toBeNull();
    expect(await lookupOrder('TCF-200002', customer.phone)).toBeNull();
    expect(await lookupOrder('TCF-200003', customer.phone)).toMatchObject({ status: 'CONFIRMED', paymentMethod: 'cod' });
    const http = await request(app).post('/api/orders/lookup').send({ orderNumber: 'TCF-200001', phone: customer.phone });
    expect(http.status).toBe(404);
  });
});
