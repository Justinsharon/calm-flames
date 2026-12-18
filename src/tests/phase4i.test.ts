/**
 * Phase 4I (Shiprocket), unit level. HTTP to Shiprocket is a MOCKED fetch (no network); the token
 * cache is an in-memory store; Firestore is disabled. Firestore-backed parts (idempotent order
 * creation, webhook writes, emails once) are in emulator/phase4i.emulator.test.ts.
 */
import { describe, it, expect, afterEach } from 'vitest';
import request from 'supertest';
import { app } from '../../server';
import {
  type SrDeps,
  type TokenRecord,
  SR_BASE,
  TOKEN_MAX_AGE_MS,
  buildOrderPayload,
  checkServiceability,
  getToken,
  mergeEvents,
  nextOrderStatus,
  parcelFor,
  parseGrams,
  pickBest,
  shiprocketConfig,
  srCall,
  srDate,
  stageOf,
  tokenMatches,
  shippable
} from '../server/shiprocket';
import { estimateText } from '../storefront/components/DeliveryEstimate';
import { deliveredEmail } from '../server/mailer';

type Call = { url: string; init: RequestInit };
function mockDeps(handler: (url: string, init: RequestInit, n: number) => { status: number; body: unknown }, start?: TokenRecord | null, now = new Date('2026-12-18T06:00:00Z')) {
  const calls: Call[] = [];
  let stored: TokenRecord | null = start ?? null;
  const deps: SrDeps = {
    config: { email: 'api@example.com', password: 'pw', webhookToken: 'hook' },
    now: () => now,
    tokens: { get: async () => stored, set: async (t) => void (stored = t) },
    fetch: (async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      const r = handler(url, init, calls.length);
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch
  };
  return { deps, calls, stored: () => stored };
}
const auth = (c: Call) => (c.init.headers as Record<string, string>)?.Authorization;

describe('config', () => {
  it('is off without email + password; the webhook token is optional', () => {
    expect(shiprocketConfig({})).toBeNull();
    expect(shiprocketConfig({ SHIPROCKET_EMAIL: 'a@b.c' })).toBeNull();
    expect(shiprocketConfig({ SHIPROCKET_EMAIL: 'a@b.c', SHIPROCKET_PASSWORD: 'x' })).toEqual({ email: 'a@b.c', password: 'x', webhookToken: null });
  });
});

describe('token', () => {
  it('logs in once, caches the token, and reuses it', async () => {
    const m = mockDeps((url) => (url.endsWith('/auth/login') ? { status: 200, body: { token: 'T1' } } : { status: 200, body: {} }));
    expect(await getToken(m.deps)).toBe('T1');
    expect(await getToken(m.deps)).toBe('T1');
    expect(m.calls.filter((c) => c.url.endsWith('/auth/login'))).toHaveLength(1);
    expect(JSON.parse(String(m.calls[0].init.body))).toEqual({ email: 'api@example.com', password: 'pw' });
    expect(m.stored()).toEqual({ token: 'T1', issuedAt: '2026-12-18T06:00:00.000Z' });
  });

  it('refreshes a token older than 8 days', async () => {
    const old = { token: 'OLD', issuedAt: new Date(Date.parse('2026-12-18T06:00:00Z') - TOKEN_MAX_AGE_MS - 1000).toISOString() };
    const m = mockDeps(() => ({ status: 200, body: { token: 'NEW' } }), old);
    expect(await getToken(m.deps)).toBe('NEW');
    const fresh = { token: 'FRESH', issuedAt: '2026-12-12T06:00:00Z' };
    expect(await getToken(mockDeps(() => ({ status: 500, body: {} }), fresh).deps)).toBe('FRESH');
  });

  it('on a 401 logs in again and retries once with the new token', async () => {
    const m = mockDeps(
      (url, init) => {
        if (url.endsWith('/auth/login')) return { status: 200, body: { token: 'NEW' } };
        return (init.headers as any).Authorization === 'Bearer NEW' ? { status: 200, body: { ok: 1 } } : { status: 401, body: { message: 'expired' } };
      },
      { token: 'STALE', issuedAt: '2026-12-17T00:00:00Z' }
    );
    expect(await srCall(m.deps, 'GET', '/courier/track/awb/1')).toEqual({ ok: 1 });
    expect(m.calls.map((c) => [c.url.replace(SR_BASE, ''), auth(c)])).toEqual([
      ['/courier/track/awb/1', 'Bearer STALE'],
      ['/auth/login', undefined],
      ['/courier/track/awb/1', 'Bearer NEW']
    ]);
  });

  it('gives up after a second 401', async () => {
    const m = mockDeps((url) => (url.endsWith('/auth/login') ? { status: 200, body: { token: 'X' } } : { status: 401, body: {} }));
    await expect(srCall(m.deps, 'GET', '/x')).rejects.toMatchObject({ status: 401 });
  });
});

describe('serviceability', () => {
  const locs = [
    { id: 'BLR', nickname: 'work', pincode: '561203', spoc: 'Kavitha', active: true },
    { id: 'GGN', nickname: 'home', pincode: '122098', spoc: 'Tanisha', active: false }
  ];
  const couriers = (list: any[]) => ({ status: 200, body: { data: { available_courier_companies: list } } });

  it('fastest wins; a tie goes to the cheaper one', () => {
    expect(pickBest([{ days: 4, rate: 50 }, { days: 2, rate: 90 }, { days: 2, rate: 70 }])).toEqual({ days: 2, rate: 70 });
    expect(pickBest([])).toBeNull();
  });

  it('asks only active pickup locations and adds 2 making days', async () => {
    const m = mockDeps((url) =>
      url.endsWith('/auth/login') ? { status: 200, body: { token: 'T' } } : couriers([{ courier_name: 'Slow', estimated_delivery_days: '5', rate: 40, cod: 1 }, { courier_name: 'Fast', estimated_delivery_days: '3', rate: 80, cod: 0 }])
    );
    const est = await checkServiceability(m.deps, locs, '400001', 0.6, false);
    expect(est).toEqual({ serviceable: true, codAvailable: true, courierDays: 3, deliversBy: '2026-12-23', pickup: 'BLR' });
    const q = m.calls.filter((c) => c.url.includes('/courier/serviceability/'));
    expect(q).toHaveLength(1);
    expect(q[0].url).toContain('pickup_postcode=561203');
    expect(q[0].url).toContain('delivery_postcode=400001');
  });

  it('with COD only COD couriers count; none → not serviceable', async () => {
    const m = mockDeps((url) => (url.endsWith('/auth/login') ? { status: 200, body: { token: 'T' } } : couriers([{ estimated_delivery_days: 3, rate: 80, cod: 0 }])));
    expect(await checkServiceability(m.deps, locs, '400001', 0.5, true)).toMatchObject({ serviceable: false, codAvailable: false });
    const none = mockDeps((url) => (url.endsWith('/auth/login') ? { status: 200, body: { token: 'T' } } : { status: 404, body: { message: 'no courier' } }));
    expect(await checkServiceability(none.deps, locs, '400001', 0.5, false)).toMatchObject({ serviceable: false, deliversBy: null });
    expect(await checkServiceability(none.deps, locs, '012345', 0.5, false)).toMatchObject({ serviceable: false });
  });

  it('storefront text', () => {
    expect(estimateText({ configured: false }, false)).toBeNull();
    expect(estimateText({ configured: true, serviceable: true, codAvailable: true, deliversBy: '2026-12-23' }, false)).toBe('Delivers by Wed, 23 Dec.');
    expect(estimateText({ configured: true, serviceable: true, codAvailable: false, deliversBy: '2026-12-23' }, true)).toContain('prepaid only');
    expect(estimateText({ configured: true, serviceable: false }, false)).toContain('do not reach');
  });
});

describe('order payload and parcel', () => {
  const products = new Map<string, any>([
    ['jar', { collection: 'Jar Candles', variants: [{ id: 'jar-200g-amber', size: '200 g', option: 'Amber', price: 900, weight: '250 g', burnTime: '', image: '' }] }],
    ['bouquet', { collection: 'Candle Bouquets', variants: [{ id: 'b-1', size: 'One', option: null, price: null, weight: 'Sold by size', burnTime: '', image: '' }], sizeCm: '30 x 22 x 16' }]
  ]);
  const order = {
    orderNumber: 'TCF-100001', paymentMethod: 'cod', subtotal: 1800, discount: 100, shipping: 0, codFee: 100, total: 1800,
    customer: { fullName: 'Asha  Rao Kumar', email: 'a@example.com', phone: '9876543210', addressLine1: '1 Lane', addressLine2: '', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
    lines: [{ kind: 'product', productId: 'jar', productName: 'Amber Jar', variantId: 'jar-200g-amber', size: '200 g', option: 'Amber', quantity: 2, unitPrice: 900, totalPrice: 1800 }]
  };

  it('weights come from the variant, else the collection default; size from the product or default', () => {
    expect(parseGrams('250 g')).toBe(250);
    expect(parseGrams('1.2 kg')).toBe(1200);
    expect(parseGrams('Sold by size')).toBeNull();
    expect(parcelFor(order.lines, products)).toEqual({ weightKg: 0.65, cm: [15, 15, 15] });
    expect(parcelFor([{ kind: 'product', productId: 'bouquet', variantId: 'b-1', quantity: 1 }], products)).toEqual({ weightKg: 0.75, cm: [30, 22, 16] });
  });

  it('builds the adhoc body with our own amounts and the explicit pickup nickname', () => {
    const body = buildOrderPayload(order, 'work', { weightKg: 0.65, cm: [15, 15, 15] }, new Date('2026-12-18T06:00:00Z'));
    expect(body).toMatchObject({
      order_id: 'TCF-100001', order_date: '2026-12-18 11:30', pickup_location: 'work', payment_method: 'COD',
      billing_customer_name: 'Asha', billing_last_name: 'Rao Kumar', billing_pincode: '411001', shipping_is_billing: true,
      sub_total: 1800, total_discount: 100, transaction_charges: 100, shipping_charges: 0, weight: 0.65, length: 15
    });
    expect(body.order_items).toEqual([{ name: 'Amber Jar · 200 g · Amber', sku: 'jar-200g-amber', units: 2, selling_price: 900 }]);
    expect(buildOrderPayload({ ...order, paymentMethod: 'razorpay' }, 'work', { weightKg: 1, cm: [1, 1, 1] }, new Date()).payment_method).toBe('Prepaid');
    expect(srDate(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01 01:30');
  });

  it('only placed COD or paid prepaid orders are sent', () => {
    expect(shippable({ paymentMethod: 'cod', status: 'RESERVED' })).toBe(true);
    expect(shippable({ paymentMethod: 'razorpay', status: 'PAYMENT_PENDING', paymentStatus: 'PENDING' })).toBe(false);
    expect(shippable({ paymentMethod: 'razorpay', status: 'CONFIRMED', paymentStatus: 'PAID' })).toBe(true);
    expect(shippable({ paymentMethod: 'cod', status: 'CANCELLED' })).toBe(false);
  });
});

describe('webhook pieces', () => {
  it('token compare is exact and constant-time shaped', () => {
    expect(tokenMatches('hook', 'hook')).toBe(true);
    expect(tokenMatches('hoo', 'hook')).toBe(false);
    expect(tokenMatches(undefined, 'hook')).toBe(false);
    expect(tokenMatches('hook', null)).toBe(false);
    expect(tokenMatches(['hook'], 'hook')).toBe(false);
  });

  it('status stages and forward-only order transitions', () => {
    expect(stageOf('PICKED UP')).toBe('IN_TRANSIT');
    expect(stageOf('In Transit')).toBe('IN_TRANSIT');
    expect(stageOf('OUT FOR DELIVERY')).toBe('OUT_FOR_DELIVERY');
    expect(stageOf('DELIVERED')).toBe('DELIVERED');
    expect(stageOf('RTO INITIATED')).toBe('RTO');
    expect(stageOf('PICKUP SCHEDULED')).toBe('PICKUP');
    expect(stageOf('UNDELIVERED')).toBe('EXCEPTION');
    expect(nextOrderStatus('CONFIRMED', 'IN_TRANSIT')).toBe('SHIPPED');
    expect(nextOrderStatus('SHIPPED', 'IN_TRANSIT')).toBeNull();
    expect(nextOrderStatus('SHIPPED', 'DELIVERED')).toBe('DELIVERED');
    expect(nextOrderStatus('DELIVERED', 'IN_TRANSIT')).toBeNull();
    expect(nextOrderStatus('CANCELLED', 'DELIVERED')).toBeNull();
    expect(nextOrderStatus('SHIPPED', 'RTO')).toBe('RETURNING');
    expect(nextOrderStatus('RESERVED', 'PICKUP')).toBeNull();
  });

  it('tracking events are de-duplicated and capped', () => {
    const a = { at: '1', status: 'X', location: '' };
    expect(mergeEvents([a], [a, { at: '2', status: 'Y', location: 'Pune' }])).toHaveLength(2);
    expect(mergeEvents([], Array.from({ length: 150 }, (_, i) => ({ at: String(i), status: 'S', location: '' })))).toHaveLength(100);
  });

  it('delivered email text', () => {
    const m = deliveredEmail({ orderNumber: 'TCF-100001', customer: { fullName: 'Asha Rao', email: 'a@example.com' } })!;
    expect(m.subject).toBe('Your Calm Flame order TCF-100001 has been delivered');
    expect(m.text).toContain('Hello Asha');
  });
});

describe('routes without Shiprocket configured', () => {
  const env = process.env;
  afterEach(() => {
    process.env = env;
  });

  it('webhook always answers 200; a bad or missing token is ignored', async () => {
    process.env = { ...env, SHIPROCKET_WEBHOOK_TOKEN: 'right' };
    for (const key of [undefined, 'wrong']) {
      const r = request(app).post('/api/hooks/parcel-status').send({ order_id: 'TCF-100001', current_status: 'DELIVERED' });
      const res = await (key ? r.set('x-api-key', key) : r);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
    }
  });

  it('the webhook path contains none of the words Shiprocket forbids', () => {
    expect('/api/hooks/parcel-status').not.toMatch(/shiprocket|sr|kr/i);
  });

  it('estimate: bad pincode 400; not configured → configured:false; status endpoint', async () => {
    process.env = { ...env };
    delete process.env.SHIPROCKET_EMAIL;
    delete process.env.SHIPROCKET_PASSWORD;
    expect((await request(app).post('/api/shipping/estimate').send({ pincode: '12' })).status).toBe(400);
    expect((await request(app).post('/api/shipping/estimate').send({ pincode: '400001' })).body).toEqual({ configured: false });
    expect((await request(app).get('/api/shipping/status')).body).toEqual({ configured: false });
  });

  it('admin Shiprocket routes need an admin token', async () => {
    for (const p of ['ship', 'pickup', 'ship-cancel']) expect((await request(app).post(`/api/admin/orders/TCF-100001/${p}`)).status).toBe(401);
    expect((await request(app).get('/api/admin/shipping/locations')).status).toBe(401);
  });
});
