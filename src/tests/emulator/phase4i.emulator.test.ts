/**
 * Phase 4I (Shiprocket) against the Firestore emulator. Shiprocket HTTP is a MOCKED fetch (no
 * network); emails use a fake in-memory mailer. Orders, locations, the token cache and the
 * webhook's writes are real Firestore (emulator) and the webhook is the real Express route.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app } from '../../../server';
import { getAdminDb } from '../../server/firestoreAdmin';
import type { Mailer, MailMessage } from '../../server/mailer';
import {
  type SrDeps,
  applyParcelEvent,
  cancelShiprocketOrder,
  createShiprocketOrder,
  firestoreTokenStore,
  getToken,
  shipOrder,
  switchPickup
} from '../../server/shiprocket';
import { lookupOrder } from '../../server/support';
import { seedLocations } from '../../../scripts/shipping/seedLocations';
import { clearFirestore, getData } from './helpers';

const sent: MailMessage[] = [];
const mailer: Mailer = { name: 'test', send: async (m) => void sent.push(m) };
const N = 'TCF-555001';
const ORDER = {
  orderNumber: N, paymentMethod: 'cod', status: 'RESERVED', paymentStatus: 'PENDING', subtotal: 900, discount: 0, shipping: 99, codFee: 100, total: 1099,
  customer: { fullName: 'Asha Rao', email: 'asha@example.com', phone: '9876543210', addressLine1: '1 Lane', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  lines: [{ kind: 'product', productId: 'jar', productName: 'Amber Jar', variantId: 'jar-200g-amber', quantity: 1, unitPrice: 900, totalPrice: 900 }]
};

/** Mocked Shiprocket: records calls; adhoc create answers after a short delay (to race callers). */
function mock() {
  const calls: { path: string; body: any }[] = [];
  let nextOrder = 9000;
  const deps: SrDeps = {
    config: { email: 'api@example.com', password: 'pw', webhookToken: 'hook' },
    tokens: firestoreTokenStore,
    now: () => new Date('2026-12-18T06:00:00Z'),
    fetch: (async (url: string, init: RequestInit = {}) => {
      const path = url.replace('https://apiv2.shiprocket.in/v1/external', '');
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ path, body });
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
      if (path === '/auth/login') return json({ token: 'T' });
      if (path === '/orders/create/adhoc') {
        await new Promise((r) => setTimeout(r, 30));
        nextOrder++;
        return json({ order_id: nextOrder, shipment_id: nextOrder + 1, status: 'NEW' });
      }
      if (path === '/courier/assign/awb') return json({ awb_assign_status: 1, response: { data: { awb_code: 'AWB123', courier_name: 'Delhivery' } } });
      if (path === '/courier/generate/pickup') return json({ pickup_status: 1 });
      if (path === '/courier/generate/label') return json({ label_url: 'https://labels.example/1.pdf' });
      if (path === '/orders/print/invoice') return json({ invoice_url: 'https://inv.example/1.pdf' });
      if (path === '/orders/cancel') return json({ status: 200 });
      if (path === '/orders/address/pickup') return json({ status: 200 });
      if (path.startsWith('/courier/track/awb/')) return json({ tracking_data: { shipment_track_activities: [{ date: '2026-12-19 10:00', activity: 'Picked up', location: 'Bengaluru' }] } });
      return json({ message: 'unexpected' }, 404);
    }) as typeof fetch
  };
  return { deps, calls, count: (p: string) => calls.filter((c) => c.path === p).length };
}

beforeEach(async () => {
  await clearFirestore();
  sent.length = 0;
  const db = getAdminDb();
  await seedLocations(db, { dryRun: false });
  await db.collection('products').doc('jar').set({ collection: 'Jar Candles', variants: [{ id: 'jar-200g-amber', size: '200 g', option: 'Amber', price: 900, weight: '250 g', burnTime: '', image: '' }] });
  await db.collection('orders').doc(N).set(ORDER);
});

describe('pickup locations', () => {
  it('seed is create-only: BLR "work" active, GGN "home" inactive; owner edits survive a re-run', async () => {
    expect(await getData('locations', 'BLR')).toMatchObject({ nickname: 'work', pincode: '561203', spoc: 'Kavitha', active: true });
    expect(await getData('locations', 'GGN')).toMatchObject({ nickname: 'home', pincode: '122098', spoc: 'Tanisha M Hullur', active: false });
    await getAdminDb().collection('locations').doc('GGN').update({ active: true });
    expect(await seedLocations(getAdminDb(), { dryRun: false })).toEqual({ created: [], existing: ['BLR', 'GGN'] });
    expect(await getData('locations', 'GGN')).toMatchObject({ active: true });
  });
});

describe('token cache in Firestore system/shiprocket', () => {
  it('stores the token and reuses it', async () => {
    const m = mock();
    expect(await getToken(m.deps)).toBe('T');
    expect(await getToken(m.deps)).toBe('T');
    expect(m.count('/auth/login')).toBe(1);
    expect(await getData('system', 'shiprocket')).toEqual({ token: 'T', issuedAt: '2026-12-18T06:00:00.000Z' });
  });
});

describe('createShiprocketOrder is idempotent', () => {
  it('five concurrent callers create exactly one Shiprocket order, with the explicit BLR pickup', async () => {
    const m = mock();
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => createShiprocketOrder(N, m.deps)));
    expect(m.count('/orders/create/adhoc')).toBe(1);
    expect(results.filter((r) => r.ok && r.outcome === 'created')).toHaveLength(1);
    const body = m.calls.find((c) => c.path === '/orders/create/adhoc')!.body;
    expect(body).toMatchObject({ order_id: N, pickup_location: 'work', payment_method: 'COD', sub_total: 900, weight: 0.4 });
    expect((await getData('orders', N))!.shiprocket).toMatchObject({ status: 'created', orderId: '9001', shipmentId: '9002', pickupLocation: 'BLR' });
    // later calls see it exists
    expect(await createShiprocketOrder(N, m.deps)).toMatchObject({ ok: true, outcome: 'exists', orderId: '9001' });
    expect(m.count('/orders/create/adhoc')).toBe(1);
  });

  it('unpaid prepaid orders are not sent; an inactive pickup is refused', async () => {
    const m = mock();
    await getAdminDb().collection('orders').doc(N).update({ paymentMethod: 'razorpay', status: 'PAYMENT_PENDING' });
    expect(await createShiprocketOrder(N, m.deps)).toMatchObject({ ok: false, outcome: 'not-shippable' });
    await getAdminDb().collection('orders').doc(N).update({ status: 'CONFIRMED', paymentStatus: 'PAID' });
    expect(await createShiprocketOrder(N, m.deps, 'GGN')).toMatchObject({ ok: false, outcome: 'no-location' });
    expect(await createShiprocketOrder(N, m.deps)).toMatchObject({ ok: true, outcome: 'created' });
    expect(m.calls.find((c) => c.path === '/orders/create/adhoc')!.body.payment_method).toBe('Prepaid');
  });

  it('a Shiprocket failure is recorded and can be retried by Ship', async () => {
    const m = mock();
    const failing: SrDeps = { ...m.deps, fetch: (async (url: string, init?: RequestInit) => (url.endsWith('/orders/create/adhoc') ? new Response('{"message":"Wallet balance low"}', { status: 422 }) : m.deps.fetch(url, init))) as typeof fetch };
    expect(await createShiprocketOrder(N, failing)).toMatchObject({ ok: false, outcome: 'failed', error: 'Wallet balance low' });
    expect((await getData('orders', N))!.shiprocket).toMatchObject({ status: 'failed' });
    expect(await shipOrder(N, m.deps)).toMatchObject({ ok: true, awb: 'AWB123' });
  });

  it('without configuration nothing is called', async () => {
    expect(await createShiprocketOrder(N, null)).toMatchObject({ ok: false, outcome: 'not-configured' });
    expect(await getData('orders', N)).not.toHaveProperty('shiprocket');
  });
});

describe('admin Ship, pickup switch, cancel', () => {
  it('Ship: AWB → pickup → label + invoice links; a second Ship changes nothing', async () => {
    const m = mock();
    const r = await shipOrder(N, m.deps);
    expect(r).toEqual({ ok: true, awb: 'AWB123', courier: 'Delhivery', labelUrl: 'https://labels.example/1.pdf', invoiceUrl: 'https://inv.example/1.pdf', shippedAt: '2026-12-18T06:00:00.000Z' });
    expect(m.calls.map((c) => c.path).filter((p) => p !== '/auth/login')).toEqual(['/orders/create/adhoc', '/courier/assign/awb', '/courier/generate/pickup', '/courier/generate/label', '/orders/print/invoice']);
    const o = (await getData('orders', N))!;
    expect(o.trackingUrl).toBe('https://shiprocket.co/tracking/AWB123');
    expect(o.shiprocket).toMatchObject({ status: 'shipped', awb: 'AWB123' });
    expect(sent).toHaveLength(0); // the shipped email waits for the first in-transit event
    await shipOrder(N, m.deps);
    expect(m.count('/courier/assign/awb')).toBe(1);
  });

  it('pickup can switch before shipping (to an active location only); cancel calls /orders/cancel', async () => {
    const m = mock();
    await createShiprocketOrder(N, m.deps);
    expect(await switchPickup(N, 'GGN', m.deps)).toMatchObject({ ok: false, status: 400 });
    await getAdminDb().collection('locations').doc('GGN').update({ active: true });
    expect(await switchPickup(N, 'GGN', m.deps)).toMatchObject({ ok: true, pickupLocation: 'GGN' });
    expect(m.calls.find((c) => c.path === '/orders/address/pickup')!.body).toEqual({ order_id: [9001], pickup_location: 'home' });
    expect(await cancelShiprocketOrder(N, m.deps)).toMatchObject({ ok: true });
    expect(m.calls.find((c) => c.path === '/orders/cancel')!.body).toEqual({ ids: [9001] });
    expect((await getData('orders', N))!.shiprocket.status).toBe('cancelled');
  });
});

describe('parcel-status webhook', () => {
  const env = process.env;
  afterEach(() => {
    process.env = env;
  });

  const event = (status: string, extra: Record<string, unknown> = {}) => ({ awb: 'AWB123', order_id: N, current_status: status, current_timestamp: `2026-12-19 ${status}`, scans: [], ...extra });

  it('bad or missing token: 200 and nothing changes', async () => {
    process.env = { ...env, SHIPROCKET_WEBHOOK_TOKEN: 'secret-token' };
    for (const key of [null, 'wrong', 'secret-tokeN']) {
      const r = request(app).post('/api/hooks/parcel-status').send(event('DELIVERED'));
      const res = await (key ? r.set('x-api-key', key) : r);
      expect(res.status).toBe(200);
    }
    expect(await getData('orders', N)).toEqual(ORDER);
  });

  it('good token: status moves forward, events recorded, shipped email once, delivered email once', async () => {
    process.env = { ...env, SHIPROCKET_WEBHOOK_TOKEN: 'secret-token' };
    await getAdminDb().collection('orders').doc(N).update({ status: 'CONFIRMED' });
    const post = (b: object) => request(app).post('/api/hooks/parcel-status').set('x-api-key', 'secret-token').send(b);
    expect((await post(event('PICKUP SCHEDULED'))).body).toEqual({ ok: true, applied: true });
    expect((await getData('orders', N))!.status).toBe('CONFIRMED');

    // route uses the real mailer (none configured → skipped); call the function with the fake mailer
    expect(await applyParcelEvent(event('IN TRANSIT', { scans: [{ date: '2026-12-19 09:00', activity: 'Picked up', location: 'Bengaluru' }] }), mailer)).toMatchObject({ applied: true, stage: 'IN_TRANSIT', emails: { shipped: 'sent' } });
    expect(await applyParcelEvent(event('OUT FOR DELIVERY'), mailer)).toMatchObject({ emails: { shipped: 'duplicate' } });
    let o = (await getData('orders', N))!;
    expect(o.status).toBe('SHIPPED');
    expect(o.trackingUrl).toBe('https://shiprocket.co/tracking/AWB123');
    expect(o.trackingEvents.map((e: any) => e.status)).toEqual(['PICKUP SCHEDULED', 'Picked up', 'IN TRANSIT', 'OUT FOR DELIVERY']);

    expect(await applyParcelEvent(event('DELIVERED'), mailer)).toMatchObject({ stage: 'DELIVERED', emails: { shipped: 'duplicate', delivered: 'sent' } });
    expect(await applyParcelEvent(event('DELIVERED'), mailer)).toMatchObject({ emails: { delivered: 'duplicate' } });
    expect(await applyParcelEvent(event('IN TRANSIT', { current_timestamp: 'late' }), mailer)).toMatchObject({ applied: true });
    o = (await getData('orders', N))!;
    expect(o.status).toBe('DELIVERED'); // never goes back
    expect(sent.map((m) => m.subject)).toEqual(['Your Calm Flame order TCF-555001 has shipped', 'Your Calm Flame order TCF-555001 has been delivered']);
    expect(await applyParcelEvent({ awb: 'NOPE', current_status: 'DELIVERED' }, mailer)).toEqual({ applied: false, reason: 'unknown-order' });
  });
});

describe('Help & Support tracking', () => {
  it('shows webhook events; falls back to tracking by AWB when none are stored', async () => {
    const env = process.env;
    try {
      // No Shiprocket secrets → the AWB fallback returns nothing, the lookup still works.
      process.env = { ...env };
      delete process.env.SHIPROCKET_EMAIL;
      await getAdminDb().collection('orders').doc(N).update({ shiprocket: { awb: 'AWB123', courier: 'Delhivery' } });
      expect(await lookupOrder(N, '9876543210')).toMatchObject({ courier: 'Delhivery', trackingEvents: [] });
      await getAdminDb().collection('orders').doc(N).update({ trackingEvents: [{ at: '2026-12-19 09:00', status: 'Picked up', location: 'Bengaluru' }] });
      expect((await lookupOrder(N, '9876543210'))!.trackingEvents).toEqual([{ at: '2026-12-19 09:00', status: 'Picked up', location: 'Bengaluru' }]);
      expect(await lookupOrder(N, '9000000000')).toBeNull();
    } finally {
      process.env = env;
    }
  });
});
