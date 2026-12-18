/**
 * Phase 4I: Shiprocket (https://apiv2.shiprocket.in/v1/external).
 *
 * Everything is optional: without SHIPROCKET_EMAIL + SHIPROCKET_PASSWORD the site works and shipping
 * stays on the manual tracking-link flow. Shiprocket has no test mode, so the secrets are mounted on
 * the production service only (docs/deploy.md).
 *
 * - Token: POST /auth/login, cached in Firestore system/shiprocket {token, issuedAt}; refreshed after
 *   8 days or on any 401 (one retry).
 * - Pickup locations: Firestore locations/{id} {nickname, pincode, spoc, active}. pickup_location is
 *   always sent explicitly (never the panel's PRIMARY flag).
 * - Orders: created once per order (transactional claim on order.shiprocket.status).
 * - Webhook: /api/hooks/parcel-status (no "shiprocket"/"sr"/"kr" in the URL), x-api-key checked in
 *   constant time against SHIPROCKET_WEBHOOK_TOKEN.
 */
import { getAdminDb } from './firestoreAdmin';
import { safeEqual } from './safeCompare';
import { type Mailer, getMailer, sendDeliveredEmail, sendShippedEmail, type SendResult } from './mailer';
import { parseVariants } from '../lib/variants';

export const SR_BASE = 'https://apiv2.shiprocket.in/v1/external';
export const TOKEN_MAX_AGE_MS = 8 * 24 * 60 * 60 * 1000;
/** Days we need to make and pack an order before the courier collects it. */
export const MAKING_DAYS = 2;

export interface ShiprocketConfig {
  email: string;
  password: string;
  webhookToken: string | null;
}

export function shiprocketConfig(env: NodeJS.ProcessEnv = process.env): ShiprocketConfig | null {
  const email = (env.SHIPROCKET_EMAIL || '').trim();
  const password = env.SHIPROCKET_PASSWORD || '';
  if (!email || !password) return null;
  return { email, password, webhookToken: env.SHIPROCKET_WEBHOOK_TOKEN || null };
}

// ---------------------------------------------------------------- token + HTTP

export interface TokenRecord {
  token: string;
  issuedAt: string;
}
export interface TokenStore {
  get(): Promise<TokenRecord | null>;
  set(t: TokenRecord): Promise<void>;
}
export const firestoreTokenStore: TokenStore = {
  async get() {
    const d = (await getAdminDb().collection('system').doc('shiprocket').get()).data();
    return d && typeof d.token === 'string' && typeof d.issuedAt === 'string' ? { token: d.token, issuedAt: d.issuedAt } : null;
  },
  async set(t) {
    await getAdminDb().collection('system').doc('shiprocket').set(t);
  }
};

export interface SrDeps {
  config: ShiprocketConfig;
  fetch: typeof fetch;
  tokens: TokenStore;
  now: () => Date;
}

export function defaultDeps(env: NodeJS.ProcessEnv = process.env): SrDeps | null {
  const config = shiprocketConfig(env);
  if (!config) return null;
  return { config, fetch: globalThis.fetch.bind(globalThis), tokens: firestoreTokenStore, now: () => new Date() };
}

export class ShiprocketError extends Error {
  constructor(message: string, readonly status: number, readonly body?: unknown) {
    super(message);
  }
}

async function login(deps: SrDeps): Promise<string> {
  const res = await deps.fetch(`${SR_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: deps.config.email, password: deps.config.password })
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok || typeof body?.token !== 'string') throw new ShiprocketError('Shiprocket login failed.', res.status, body?.message);
  await deps.tokens.set({ token: body.token, issuedAt: deps.now().toISOString() });
  return body.token;
}

/** Cached token unless it is missing, older than 8 days, or `force` (after a 401). */
export async function getToken(deps: SrDeps, force = false): Promise<string> {
  if (!force) {
    const t = await deps.tokens.get();
    if (t && deps.now().getTime() - Date.parse(t.issuedAt) < TOKEN_MAX_AGE_MS) return t.token;
  }
  return login(deps);
}

/** Authorised JSON call; on 401 logs in again and retries once. */
export async function srCall<T = any>(deps: SrDeps, method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getToken(deps, attempt > 0);
    const res = await deps.fetch(`${SR_BASE}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    if (res.status === 401 && attempt === 0) continue;
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new ShiprocketError(String(json?.message || `Shiprocket ${path} failed (${res.status}).`).slice(0, 300), res.status, json);
    return json as T;
  }
  throw new ShiprocketError('Shiprocket rejected the token twice.', 401);
}

// ---------------------------------------------------------------- pickup locations

export interface PickupLocation {
  id: string;
  nickname: string;
  pincode: string;
  spoc: string;
  active: boolean;
}

export function parseLocation(id: string, d: any): PickupLocation | null {
  if (!d || typeof d.nickname !== 'string' || !d.nickname.trim() || !/^\d{6}$/.test(String(d.pincode || ''))) return null;
  return { id, nickname: d.nickname.trim(), pincode: String(d.pincode), spoc: String(d.spoc || ''), active: d.active === true };
}

export async function getLocations(): Promise<PickupLocation[]> {
  const snap = await getAdminDb().collection('locations').get();
  return snap.docs.map((d) => parseLocation(d.id, d.data())).filter((l): l is PickupLocation => !!l);
}

// ---------------------------------------------------------------- serviceability

export interface CourierOption {
  courierId: number | null;
  courier: string;
  days: number;
  rate: number;
  cod: boolean;
}

export function parseCouriers(body: any): CourierOption[] {
  const list = body?.data?.available_courier_companies;
  if (!Array.isArray(list)) return [];
  const out: CourierOption[] = [];
  for (const c of list) {
    const days = Number(c?.estimated_delivery_days ?? c?.etd_days);
    const rate = Number(c?.rate ?? c?.freight_charge);
    if (!Number.isFinite(days) || days <= 0 || !Number.isFinite(rate)) continue;
    out.push({ courierId: Number.isFinite(Number(c.courier_company_id)) ? Number(c.courier_company_id) : null, courier: String(c.courier_name || ''), days, rate, cod: Number(c.cod) === 1 || c.cod === true });
  }
  return out;
}

/** Fastest courier; a tie goes to the cheaper one. */
export function pickBest<T extends { days: number; rate: number }>(options: T[]): T | null {
  let best: T | null = null;
  for (const o of options) if (!best || o.days < best.days || (o.days === best.days && o.rate < best.rate)) best = o;
  return best;
}

export function addDays(d: Date, days: number): Date {
  const x = new Date(d.getTime());
  x.setUTCDate(x.getUTCDate() + days);
  return x;
}

export interface Estimate {
  serviceable: boolean;
  codAvailable: boolean;
  /** ISO date (yyyy-mm-dd): making/packing days + the courier's estimate. */
  deliversBy: string | null;
  courierDays: number | null;
  pickup: string | null;
}

export async function checkServiceability(
  deps: SrDeps,
  locations: PickupLocation[],
  pincode: string,
  weightKg: number,
  cod: boolean
): Promise<Estimate> {
  const none: Estimate = { serviceable: false, codAvailable: false, deliversBy: null, courierDays: null, pickup: null };
  const active = locations.filter((l) => l.active);
  if (!/^[1-9]\d{5}$/.test(pincode) || !active.length) return none;
  const all: (CourierOption & { pickup: string })[] = [];
  let codAnywhere = false;
  for (const loc of active) {
    const qs = new URLSearchParams({ pickup_postcode: loc.pincode, delivery_postcode: pincode, weight: String(weightKg), cod: cod ? '1' : '0' });
    try {
      const couriers = parseCouriers(await srCall(deps, 'GET', `/courier/serviceability/?${qs}`));
      for (const c of couriers) {
        if (c.cod) codAnywhere = true;
        if (cod && !c.cod) continue;
        all.push({ ...c, pickup: loc.id });
      }
    } catch (e: any) {
      if (e instanceof ShiprocketError && (e.status === 404 || e.status === 422)) continue; // not serviceable from here
      throw e;
    }
  }
  const best = pickBest(all);
  if (!best) return { ...none, codAvailable: codAnywhere };
  return {
    serviceable: true,
    codAvailable: codAnywhere,
    courierDays: best.days,
    deliversBy: addDays(deps.now(), MAKING_DAYS + Math.ceil(best.days)).toISOString().slice(0, 10),
    pickup: best.pickup
  };
}

// ---------------------------------------------------------------- parcel weight + size

/** Packed parcel defaults per collection, used when a product has no weight/size of its own. */
export const PARCEL_DEFAULTS: Record<string, { weightG: number; cm: [number, number, number] }> = {
  'candle-bouquets': { weightG: 600, cm: [30, 20, 15] },
  'coconut-shell': { weightG: 400, cm: [15, 15, 12] },
  'flower-candles': { weightG: 300, cm: [15, 15, 10] },
  'jar-candles': { weightG: 500, cm: [15, 15, 15] },
  'pillar-sculptural': { weightG: 600, cm: [20, 15, 15] },
  'urli-centrepieces': { weightG: 900, cm: [25, 25, 12] }
};
export const PARCEL_FALLBACK = { weightG: 500, cm: [20, 15, 15] as [number, number, number] };
/** Packaging added to the goods' weight. */
export const PACKING_G = 150;

export function parseGrams(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
  const m = typeof v === 'string' ? v.trim().match(/^(\d+(?:\.\d+)?)\s*(kg|g)?$/i) : null;
  if (!m) return null;
  const n = Number(m[1]);
  return m[2]?.toLowerCase() === 'kg' ? n * 1000 : n;
}

export function parseDims(v: unknown): [number, number, number] | null {
  const nums = typeof v === 'string' ? (v.match(/\d+(?:\.\d+)?/g) || []).map(Number) : [];
  return nums.length === 3 && nums.every((n) => n > 0) ? [nums[0], nums[1], nums[2]] : null;
}

const slug = (s: unknown) => String(s || '').toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Grams of one unit: the variant's weight, else the product's weightGrams, else the collection default. */
export function unitGrams(product: any, variantId?: string): number {
  const v = variantId ? parseVariants(product?.variants).find((x) => x.id === variantId) : undefined;
  return parseGrams(v?.weight) ?? parseGrams(product?.weightGrams) ?? (PARCEL_DEFAULTS[slug(product?.collection)] || PARCEL_FALLBACK).weightG;
}

/** Parcel for an order: summed weights + packing; the largest product box (or default) as size. */
export function parcelFor(lines: any[], products: Map<string, any>): { weightKg: number; cm: [number, number, number] } {
  let grams = 0;
  let cm: [number, number, number] | null = null;
  const consider = (p: any) => {
    const d = parseDims(p?.sizeCm) || (PARCEL_DEFAULTS[slug(p?.collection)] || PARCEL_FALLBACK).cm;
    if (!cm || d[0] * d[1] * d[2] > cm[0] * cm[1] * cm[2]) cm = d;
  };
  for (const l of lines || []) {
    const qty = Math.max(1, Number(l?.quantity) || 1);
    if (l?.kind === 'box') {
      for (const c of l.contents || []) {
        const p = products.get(c.productId);
        grams += unitGrams(p, c.variantId) * qty;
      }
      cm = cm && cm[0] * cm[1] * cm[2] > 30 * 25 * 15 ? cm : [30, 25, 15];
      continue;
    }
    const p = products.get(l?.productId);
    grams += unitGrams(p, l?.variantId) * qty;
    consider(p);
  }
  const weightKg = Math.max(0.1, Math.round((grams + PACKING_G) / 10) / 100);
  return { weightKg, cm: cm || PARCEL_FALLBACK.cm };
}

// ---------------------------------------------------------------- create order

const two = (n: number) => String(n).padStart(2, '0');
export function srDate(d: Date): string {
  // Shiprocket wants "YYYY-MM-DD HH:mm" (IST).
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return `${ist.getUTCFullYear()}-${two(ist.getUTCMonth() + 1)}-${two(ist.getUTCDate())} ${two(ist.getUTCHours())}:${two(ist.getUTCMinutes())}`;
}

/** Pure: the /orders/create/adhoc body for one of our orders. Amounts are our own (server-priced) totals. */
export function buildOrderPayload(order: any, pickupNickname: string, parcel: { weightKg: number; cm: [number, number, number] }, now: Date) {
  const c = order.customer || {};
  const [first, ...rest] = String(c.fullName || '').trim().split(/\s+/);
  const items = (order.lines || []).map((l: any) =>
    l.kind === 'box'
      ? { name: `Gift box of ${l.boxSize}`, sku: `box-${l.boxSize}`, units: l.quantity, selling_price: l.unitPrice }
      : {
          name: [l.productName, l.size, l.option].filter(Boolean).join(' · ').slice(0, 200),
          sku: String(l.variantId || l.productId),
          units: l.quantity,
          selling_price: l.unitPrice
        }
  );
  const subTotal = (order.lines || []).reduce((s: number, l: any) => s + Number(l.totalPrice || 0), 0);
  return {
    order_id: order.orderNumber,
    order_date: srDate(now),
    pickup_location: pickupNickname,
    billing_customer_name: first || 'Customer',
    billing_last_name: rest.join(' '),
    billing_address: String(c.addressLine1 || ''),
    billing_address_2: String(c.addressLine2 || ''),
    billing_city: String(c.city || ''),
    billing_pincode: String(c.pincode || ''),
    billing_state: String(c.state || ''),
    billing_country: 'India',
    billing_email: String(c.email || ''),
    billing_phone: String(c.phone || ''),
    shipping_is_billing: true,
    order_items: items,
    payment_method: order.paymentMethod === 'cod' ? 'COD' : 'Prepaid',
    shipping_charges: Number(order.shipping || 0),
    transaction_charges: Number(order.codFee || 0),
    total_discount: Number(order.discount || 0),
    sub_total: subTotal,
    length: parcel.cm[0],
    breadth: parcel.cm[1],
    height: parcel.cm[2],
    weight: parcel.weightKg
  };
}

/** Whether an order may be sent to Shiprocket: COD placed, or prepaid and paid. */
export function shippable(o: any): boolean {
  if (!o || ['FAILED', 'CANCELLED', 'EXPIRED', 'RECONCILIATION_REQUIRED'].includes(o.status)) return false;
  if (o.paymentMethod === 'cod') return true;
  return o.paymentStatus === 'PAID' || o.status === 'CONFIRMED';
}

export type CreateResult =
  | { ok: true; outcome: 'created' | 'exists'; orderId: string | null; shipmentId: string | null; pickupLocation: string }
  | { ok: false; outcome: 'not-configured' | 'not-shippable' | 'in-progress' | 'no-location' | 'failed' | 'not-found'; error: string };

async function chooseLocation(preferred?: string | null): Promise<PickupLocation | null> {
  const locs = await getLocations();
  if (preferred) return locs.find((l) => l.id === preferred && l.active) || null;
  return locs.filter((l) => l.active).sort((a, b) => a.id.localeCompare(b.id))[0] || null;
}

async function loadProducts(lines: any[]): Promise<Map<string, any>> {
  const ids = new Set<string>();
  for (const l of lines || []) {
    if (l?.kind === 'box') for (const c of l.contents || []) ids.add(c.productId);
    else if (l?.productId) ids.add(l.productId);
  }
  const out = new Map<string, any>();
  const db = getAdminDb();
  await Promise.all([...ids].map(async (id) => out.set(id, (await db.collection('products').doc(id).get()).data())));
  return out;
}

/**
 * Create the Shiprocket order once. The order's `shiprocket.status` is claimed ('creating') in a
 * transaction; a second caller sees 'creating'/'created' and does nothing. A failure is recorded
 * ('failed') so the admin "Ship" button can retry it.
 */
export async function createShiprocketOrder(orderNumber: string, deps: SrDeps | null = defaultDeps(), pickupId?: string | null): Promise<CreateResult> {
  if (!deps) return { ok: false, outcome: 'not-configured', error: 'Shiprocket is not configured.' };
  const db = getAdminDb();
  const ref = db.collection('orders').doc(orderNumber);
  const loc = await chooseLocation(pickupId);
  if (!loc) return { ok: false, outcome: 'no-location', error: 'No active pickup location.' };
  const claim = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { kind: 'not-found' as const };
    const o = snap.data()!;
    const st = o.shiprocket?.status;
    if (st === 'created' || st === 'shipped' || st === 'cancelled') return { kind: 'exists' as const, o };
    if (st === 'creating') return { kind: 'in-progress' as const };
    if (!shippable(o)) return { kind: 'not-shippable' as const };
    tx.update(ref, { shiprocket: { status: 'creating', pickupLocation: loc.id, claimedAt: deps.now().toISOString() } });
    return { kind: 'claimed' as const, o };
  });
  if (claim.kind === 'not-found') return { ok: false, outcome: 'not-found', error: 'Order not found.' };
  if (claim.kind === 'in-progress') return { ok: false, outcome: 'in-progress', error: 'Shiprocket order is being created.' };
  if (claim.kind === 'not-shippable') return { ok: false, outcome: 'not-shippable', error: 'Order is not paid or placed.' };
  if (claim.kind === 'exists') {
    const s = claim.o.shiprocket;
    return { ok: true, outcome: 'exists', orderId: s.orderId ?? null, shipmentId: s.shipmentId ?? null, pickupLocation: s.pickupLocation };
  }
  try {
    const parcel = parcelFor(claim.o.lines, await loadProducts(claim.o.lines));
    const r: any = await srCall(deps, 'POST', '/orders/create/adhoc', buildOrderPayload(claim.o, loc.nickname, parcel, deps.now()));
    const orderId = r?.order_id != null ? String(r.order_id) : null;
    const shipmentId = r?.shipment_id != null ? String(r.shipment_id) : null;
    if (!orderId) throw new ShiprocketError(String(r?.message || 'Shiprocket returned no order id.'), 502, r);
    await ref.update({
      shiprocket: { status: 'created', orderId, shipmentId, pickupLocation: loc.id, weightKg: parcel.weightKg, dimsCm: parcel.cm, createdAt: deps.now().toISOString() },
      updatedAt: deps.now().toISOString()
    });
    return { ok: true, outcome: 'created', orderId, shipmentId, pickupLocation: loc.id };
  } catch (e: any) {
    const error = String(e?.message || e).slice(0, 300);
    console.error(`[shiprocket] create order ${orderNumber} failed:`, error);
    await ref.update({ shiprocket: { status: 'failed', pickupLocation: loc.id, error, at: deps.now().toISOString() } }).catch(() => {});
    return { ok: false, outcome: 'failed', error };
  }
}

// ---------------------------------------------------------------- admin actions

type AdminResult = { ok: true; [k: string]: unknown } | { ok: false; status: number; error: string };

/** Move a created (not yet shipped) order to another active pickup location. */
export async function switchPickup(orderNumber: string, pickupId: string, deps: SrDeps | null = defaultDeps()): Promise<AdminResult> {
  const ref = getAdminDb().collection('orders').doc(orderNumber);
  const o = (await ref.get()).data();
  if (!o) return { ok: false, status: 404, error: 'Order not found.' };
  const loc = await chooseLocation(pickupId);
  if (!loc) return { ok: false, status: 400, error: 'That pickup location is not active.' };
  const s = o.shiprocket || {};
  if (s.awb) return { ok: false, status: 409, error: 'Already shipped; cancel first to change the pickup.' };
  if (s.status === 'created' && s.orderId) {
    if (!deps) return { ok: false, status: 503, error: 'Shiprocket is not configured.' };
    await srCall(deps, 'PATCH', '/orders/address/pickup', { order_id: [Number(s.orderId)], pickup_location: loc.nickname });
  }
  await ref.update({ 'shiprocket.pickupLocation': loc.id, updatedAt: new Date().toISOString() });
  return { ok: true, pickupLocation: loc.id };
}

/** "Ship": create (if needed) → assign AWB (recommended courier) → schedule pickup → label + invoice links. */
export async function shipOrder(orderNumber: string, deps: SrDeps | null = defaultDeps(), pickupId?: string | null): Promise<AdminResult> {
  if (!deps) return { ok: false, status: 503, error: 'Shiprocket is not configured.' };
  const ref = getAdminDb().collection('orders').doc(orderNumber);
  let o = (await ref.get()).data();
  if (!o) return { ok: false, status: 404, error: 'Order not found.' };
  if (o.shiprocket?.awb) return { ok: true, ...pickShipFields(o.shiprocket) };
  if (o.shiprocket?.status !== 'created') {
    if (o.shiprocket?.status === 'failed') await ref.update({ 'shiprocket.status': 'retry' });
    const c = await createShiprocketOrder(orderNumber, deps, pickupId);
    if (!c.ok) return { ok: false, status: c.outcome === 'not-found' ? 404 : 409, error: c.error };
    o = (await ref.get()).data()!;
  }
  const shipmentId = o.shiprocket.shipmentId;
  if (!shipmentId) return { ok: false, status: 409, error: 'Shiprocket order has no shipment yet.' };
  const awbRes: any = await srCall(deps, 'POST', '/courier/assign/awb', { shipment_id: Number(shipmentId) });
  const data = awbRes?.response?.data || {};
  const awb = data.awb_code ? String(data.awb_code) : null;
  if (!awb) return { ok: false, status: 502, error: String(awbRes?.message || data?.awb_assign_error || 'No AWB assigned.').slice(0, 300) };
  const courier = String(data.courier_name || '');
  await srCall(deps, 'POST', '/courier/generate/pickup', { shipment_id: [Number(shipmentId)] }).catch((e) => console.error('[shiprocket] pickup request failed:', e?.message));
  const label: any = await srCall(deps, 'POST', '/courier/generate/label', { shipment_id: [Number(shipmentId)] }).catch(() => null);
  const invoice: any = await srCall(deps, 'POST', '/orders/print/invoice', { ids: [Number(o.shiprocket.orderId)] }).catch(() => null);
  const fields = {
    awb,
    courier,
    labelUrl: typeof label?.label_url === 'string' ? label.label_url : null,
    invoiceUrl: typeof invoice?.invoice_url === 'string' ? invoice.invoice_url : null,
    shippedAt: deps.now().toISOString()
  };
  await ref.update({
    'shiprocket.status': 'shipped',
    ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [`shiprocket.${k}`, v])),
    trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(awb)}`,
    fulfillmentStatus: 'AWAITING_PICKUP',
    updatedAt: deps.now().toISOString()
  });
  return { ok: true, ...fields };
}

const pickShipFields = (s: any) => ({ awb: s.awb, courier: s.courier ?? '', labelUrl: s.labelUrl ?? null, invoiceUrl: s.invoiceUrl ?? null, shippedAt: s.shippedAt ?? null });

export async function cancelShiprocketOrder(orderNumber: string, deps: SrDeps | null = defaultDeps()): Promise<AdminResult> {
  if (!deps) return { ok: false, status: 503, error: 'Shiprocket is not configured.' };
  const ref = getAdminDb().collection('orders').doc(orderNumber);
  const o = (await ref.get()).data();
  if (!o) return { ok: false, status: 404, error: 'Order not found.' };
  if (!o.shiprocket?.orderId) return { ok: false, status: 409, error: 'No Shiprocket order to cancel.' };
  await srCall(deps, 'POST', '/orders/cancel', { ids: [Number(o.shiprocket.orderId)] });
  await ref.update({ 'shiprocket.status': 'cancelled', 'shiprocket.cancelledAt': deps.now().toISOString(), updatedAt: deps.now().toISOString() });
  return { ok: true, cancelled: true };
}

// ---------------------------------------------------------------- webhook

export function tokenMatches(given: unknown, expected: string | null): boolean {
  return safeEqual(given, expected);
}

export type ParcelStage = 'PICKUP' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'RTO' | 'CANCELLED' | 'EXCEPTION' | 'OTHER';

export function stageOf(status: unknown): ParcelStage {
  const s = String(status || '').toUpperCase();
  if (/\bRTO\b|RETURN/.test(s)) return 'RTO';
  if (s.includes('CANCEL')) return 'CANCELLED';
  if (s.includes('UNDELIVERED') || s.includes('LOST') || s.includes('DAMAGED')) return 'EXCEPTION';
  if (s === 'DELIVERED' || s.startsWith('DELIVERED')) return 'DELIVERED';
  if (s.includes('OUT FOR DELIVERY')) return 'OUT_FOR_DELIVERY';
  if (s.includes('PICKED UP') || s.includes('IN TRANSIT') || s.includes('SHIPPED') || s.includes('REACHED') || s.includes('TRANSIT')) return 'IN_TRANSIT';
  if (s.includes('PICKUP')) return 'PICKUP';
  return 'OTHER';
}

/** Order-level status for a parcel stage, forward only (delivered never goes back to shipped). */
const RANK: Record<string, number> = { CONFIRMED: 0, PROCESSING: 0, SHIPPED: 1, DELIVERED: 2 };
export function nextOrderStatus(current: string, stage: ParcelStage): string | null {
  const target = stage === 'DELIVERED' ? 'DELIVERED' : stage === 'IN_TRANSIT' || stage === 'OUT_FOR_DELIVERY' ? 'SHIPPED' : stage === 'RTO' ? 'RETURNING' : null;
  if (!target) return null;
  if (target === 'RETURNING') return current === 'DELIVERED' ? null : target;
  const cur = RANK[current] ?? (current === 'RESERVED' || current === 'PENDING' ? 0 : -1);
  return cur >= 0 && RANK[target] > cur ? target : null;
}

export interface TrackingEvent {
  at: string;
  status: string;
  location: string;
}

export function eventsFromPayload(p: any): TrackingEvent[] {
  const scans = Array.isArray(p?.scans) ? p.scans : [];
  const out: TrackingEvent[] = scans
    .map((s: any) => ({ at: String(s?.date || s?.['date'] || ''), status: String(s?.activity || s?.status || '').slice(0, 200), location: String(s?.location || '').slice(0, 120) }))
    .filter((e: TrackingEvent) => e.at && e.status);
  const cur = String(p?.current_status || '').trim();
  if (cur) out.push({ at: String(p?.current_timestamp || p?.etd || new Date().toISOString()), status: cur.slice(0, 200), location: '' });
  return out;
}

export function mergeEvents(existing: TrackingEvent[], incoming: TrackingEvent[], max = 100): TrackingEvent[] {
  const seen = new Set(existing.map((e) => `${e.at}|${e.status}`));
  const merged = [...existing];
  for (const e of incoming) {
    const k = `${e.at}|${e.status}`;
    if (!seen.has(k)) {
      seen.add(k);
      merged.push(e);
    }
  }
  return merged.slice(-max);
}

export type HookResult = { applied: boolean; reason?: string; orderNumber?: string; stage?: ParcelStage; emails?: Record<string, SendResult> };

/** Find the order the event is about: our order number (channel order id) or the AWB. */
async function findOrderRef(p: any) {
  const db = getAdminDb();
  const id = String(p?.order_id || p?.channel_order_id || '').trim().toUpperCase();
  if (/^TCF-\d{6}$/.test(id)) {
    const ref = db.collection('orders').doc(id);
    if ((await ref.get()).exists) return ref;
  }
  const awb = String(p?.awb || '').trim();
  if (awb) {
    const q = await db.collection('orders').where('shiprocket.awb', '==', awb).limit(1).get();
    if (!q.empty) return q.docs[0].ref;
  }
  return null;
}

/** Applies a parcel-status event (caller has already checked the token). Never throws. */
export async function applyParcelEvent(p: any, mailer: Mailer | null = getMailer()): Promise<HookResult> {
  try {
    const ref = await findOrderRef(p);
    if (!ref) return { applied: false, reason: 'unknown-order' };
    const stage = stageOf(p?.current_status ?? p?.shipment_status);
    const incoming = eventsFromPayload(p);
    const now = new Date().toISOString();
    await getAdminDb().runTransaction(async (tx) => {
      const o = (await tx.get(ref)).data() || {};
      const updates: Record<string, unknown> = {
        trackingEvents: mergeEvents(Array.isArray(o.trackingEvents) ? o.trackingEvents : [], incoming),
        'shiprocket.lastStatus': String(p?.current_status || '').slice(0, 100),
        'shiprocket.lastEventAt': now,
        updatedAt: now
      };
      if (p?.awb && !o.shiprocket?.awb) {
        updates['shiprocket.awb'] = String(p.awb);
        if (!o.trackingUrl) updates.trackingUrl = `https://shiprocket.co/tracking/${encodeURIComponent(String(p.awb))}`;
      }
      const next = nextOrderStatus(String(o.status || ''), stage);
      if (next) updates.status = next;
      // Phase 4K-0: the courier collects cash on delivery, so a delivered COD parcel is paid.
      if (next === 'DELIVERED' && o.paymentMethod === 'cod' && o.paymentStatus !== 'COD_COLLECTED') {
        updates.paymentStatus = 'COD_COLLECTED';
        updates.codCollectedAt = now;
      }
      if (stage !== 'OTHER') updates.fulfillmentStatus = stage;
      tx.update(ref, updates);
    });
    const emails: Record<string, SendResult> = {};
    if (stage === 'IN_TRANSIT' || stage === 'OUT_FOR_DELIVERY' || stage === 'DELIVERED') emails.shipped = await sendShippedEmail(ref.id, mailer);
    if (stage === 'DELIVERED') emails.delivered = await sendDeliveredEmail(ref.id, mailer);
    return { applied: true, orderNumber: ref.id, stage, emails };
  } catch (e: any) {
    console.error('[shiprocket] parcel event failed:', e?.message || e);
    return { applied: false, reason: 'error' };
  }
}

/** Live tracking for Help & Support when we hold no events yet. */
export async function trackAwb(awb: string, deps: SrDeps | null = defaultDeps()): Promise<TrackingEvent[]> {
  if (!deps || !awb) return [];
  try {
    const r: any = await srCall(deps, 'GET', `/courier/track/awb/${encodeURIComponent(awb)}`);
    const acts = r?.tracking_data?.shipment_track_activities;
    if (!Array.isArray(acts)) return [];
    return acts
      .map((a: any) => ({ at: String(a?.date || ''), status: String(a?.activity || a?.['sr-status-label'] || '').slice(0, 200), location: String(a?.location || '').slice(0, 120) }))
      .filter((e: TrackingEvent) => e.at && e.status)
      .reverse();
  } catch {
    return [];
  }
}
