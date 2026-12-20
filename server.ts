import express, { Request, Response } from 'express';
import compression from 'compression';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { getActiveCatalog, getProductsByIds, getStoreSettings } from './src/server/catalogService';
import { getShippingConfig, getCodConfig, computeShipping, type StoreSettings } from './src/lib/storeSettings';
import { hasVerifiedPrice } from './src/lib/productMapping';
import {
  reserveInventoryTransaction,
  fetchInventory,
  planReservationRelease,
  planReservationConsume
} from './src/server/inventoryService';
import { runTestHook } from './src/server/testHooks';
import { rateLimit } from './src/server/rateLimit';
import { suggestGifts } from './src/server/giftGuide';
import { lookupOrder, validateSupport, createSupportRequest, notifySupport, attachSupportPhoto, MAX_PHOTO_BYTES } from './src/server/support';
import { GIFT_GUIDE_MAX_INPUT } from './src/lib/giftGuide';
import { priceCart, computeTotals, productIdsOf } from './src/server/quote';
import { loadCoupon } from './src/server/couponService';
import { newViewToken, hashViewToken, getOrderForViewer } from './src/server/orderView';
import { afterOrderPlaced } from './src/server/purchases';
import { safeEqual } from './src/server/safeCompare';
import { applyResendEvent, listSubscribers, subscribe, unsubscribe, verifyResendWebhook } from './src/server/newsletter';
import {
  applyParcelEvent,
  cancelShiprocketOrder,
  checkServiceability,
  defaultDeps as shiprocketDeps,
  getLocations as getShipLocations,
  shipOrder,
  switchPickup,
  tokenMatches
} from './src/server/shiprocket';
import { setTrackingAndNotify } from './src/server/orderAdmin';
import { normalizeLines } from './src/lib/cartLines';
import { validateCustomer, cleanCustomer } from './src/lib/checkoutForm';
import { confirmOrderPaymentFromVerify, type VerifyTransitionOutcome } from './src/server/orderTransitions';
import { expireStaleReservations, resolveMaxAgeMinutes } from './src/server/reservationExpiry';
import { expireAbandonedOrders, resolveOrderMaxAgeMinutes } from './src/server/orderExpiry';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import fs from 'fs';
import { backdropSrcsets } from './src/server/seo';
import { createImageHandler } from './src/server/imageResize';
import { createStorefrontHandler, invalidateSiteSnapshot, preloadFonts, routeChunks, type RenderFn, type ShellAssets } from './src/server/ssr';
import { pathToFileURL } from 'node:url';
import { redirectWwwToApex, noindexOutsidePublicHost, requestHost, isPublicHost, publicOrigin, robotsTxt, sitemapXml, sitemapEntries } from './src/server/siteIndex';
import { getAdminApp } from './src/server/firestoreAdmin';
import { getAdminDb, getAdminBucket, getSizesBucket, doc, getDoc, runTransaction } from './src/server/firestoreAdmin';
import { syncProductImageSets } from './src/server/productImageSync';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
// Cloud Run injects PORT; 3000 for local dev.
const PORT = Number(process.env.PORT) || 3000;

const CATALOG_UNAVAILABLE = {
  error: 'Product catalogue is temporarily unavailable. Please try again shortly.'
};

// Cloud Run sits behind one Google front end: req.ip = the real client (for rate limits).
app.set('trust proxy', 1);

/** Public POST limits per client IP (see src/server/rateLimit.ts). */
export const limits = {
  quote: rateLimit({ name: 'quote', windowMs: 60_000, max: 60 }),
  order: rateLimit({ name: 'order', windowMs: 10 * 60_000, max: 20 }),
  verify: rateLimit({ name: 'verify', windowMs: 60_000, max: 30 }),
  newsletter: rateLimit({ name: 'newsletter', windowMs: 60 * 60_000, max: 5 }),
  unsubscribe: rateLimit({ name: 'unsubscribe', windowMs: 10 * 60_000, max: 30 }),
  giftGuide: rateLimit({ name: 'giftGuide', windowMs: 10 * 60_000, max: 20 }),
  support: rateLimit({ name: 'support', windowMs: 60 * 60_000, max: 5 }),
  supportPhoto: rateLimit({ name: 'supportPhoto', windowMs: 60 * 60_000, max: 10 }),
  orderLookup: rateLimit({ name: 'orderLookup', windowMs: 10 * 60_000, max: 10 }),
  orderView: rateLimit({ name: 'orderView', windowMs: 60_000, max: 60 })
};

// Only the public host (PUBLIC_SITE_URL) may be indexed; staging and *.run.app never are.
app.use(redirectWwwToApex);
app.use(noindexOutsidePublicHost);

// Phase 4H3: resized store photos (only the store's own Storage bucket; see src/server/imageResize.ts).
app.get('/img', rateLimit({ name: 'img', windowMs: 60_000, max: 600 }), createImageHandler());

app.get('/robots.txt', (req: Request, res: Response) => {
  res.type('text/plain').setHeader('Cache-Control', 'public, max-age=3600');
  res.send(robotsTxt(isPublicHost(requestHost(req)), publicOrigin()));
});

app.get('/sitemap.xml', async (req: Request, res: Response) => {
  const origin = publicOrigin();
  if (!origin || !isPublicHost(requestHost(req))) return res.status(404).type('text/plain').send('Not found');
  try {
    res.type('application/xml').setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(sitemapXml(origin, await sitemapEntries()));
  } catch (e) {
    console.error('Sitemap error:', e);
    return res.status(503).type('text/plain').send('Sitemap unavailable');
  }
});

app.use(
  express.json({
    limit: '100kb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

// Razorpay API calls must finish well inside the 60s claim/lease window so a slow gateway call
// cannot outlive this worker's ownership of the attempt.
const RAZORPAY_TIMEOUT_MS = 20 * 1000;

/**
 * Persist a Razorpay order ID -> internal order mapping for reconciliation WITHOUT ever
 * overwriting an existing mapping. A conflicting existing mapping is left intact and the
 * attempted one is kept in `orderMappingConflicts` for manual reconciliation.
 */
async function recordOrphanMapping(
  razorpayOrderId: string,
  orderNumber: string,
  reason: string
): Promise<'created' | 'exists_same' | 'conflict' | 'error'> {
  try {
    const db = getAdminDb();
    return await runTransaction(db, async (tx) => {
      const mapRef = doc(db, 'orderMappings', razorpayOrderId);
      const mapSnap = await tx.get(mapRef);
      const now = new Date().toISOString();
      if (!mapSnap.exists()) {
        tx.set(mapRef, {
          orderNumber,
          reconciliationRequired: true,
          reconciliationReason: reason,
          createdAt: now
        });
        return 'created';
      }
      const existing = mapSnap.data();
      if (existing.orderNumber === orderNumber) return 'exists_same';
      tx.set(doc(db, 'orderMappingConflicts', `${razorpayOrderId}__${orderNumber}`), {
        razorpayOrderId,
        attemptedOrderNumber: orderNumber,
        existingOrderNumber: existing.orderNumber ?? null,
        reconciliationRequired: true,
        reconciliationReason: reason,
        createdAt: now
      });
      return 'conflict';
    });
  } catch (e) {
    console.error('Could not record Razorpay order mapping for reconciliation:', e);
    return 'error';
  }
}

// Shipping and COD come from Firestore settings/store (owner-entered). Unset = not available.
const SHIPPING_NOT_CONFIGURED = {
  error: 'Shipping is not configured yet, so totals cannot be calculated. Checkout is unavailable.'
};
async function loadStoreSettings(): Promise<StoreSettings | null> {
  try {
    return await getStoreSettings();
  } catch (e) {
    console.error('Could not read settings/store:', e);
    return null;
  }
}

/**
 * Global Checkout Readiness Gate
 * Validates that all production checkout prerequisites are active:
 * 1. Verified retail prices for catalogue products (missing price count must be 0)
 * 2. Database operations availability
 * 3. Inventory management capability
 * 4. Razorpay key configuration
 * 5. Webhook verification secret
 */
app.get('/api/checkout/readiness', async (_req: Request, res: Response) => {
  const razorpayKeyId = process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID;
  const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

  // Live catalogue from Firestore; an unreadable catalogue counts as "no priced products".
  let activeProducts: any[] = [];
  let catalogueAvailable = false;
  try {
    activeProducts = Object.values(await getActiveCatalog());
    catalogueAvailable = true;
  } catch (catErr) {
    activeProducts = [];
  }
  const pricedProductsCount = activeProducts.filter((p) => hasVerifiedPrice(p)).length;
  const missingPriceCount = activeProducts.length - pricedProductsCount;

  // Operational database check
  let databaseAvailable = false;
  let inventoryConfigured = false;
  try {
    const db = getAdminDb();
    databaseAvailable = Boolean(db) && catalogueAvailable;
    // Verify inventory collection access or structure
    const invRecords = await fetchInventory();
    inventoryConfigured = Array.isArray(invRecords);
  } catch (dbErr) {
    databaseAvailable = false;
    inventoryConfigured = false;
  }

  const hasPaymentCredentials = Boolean(razorpayKeyId && razorpayKeySecret);
  const hasWebhookSecret = Boolean(webhookSecret);
  // Launch decision: some active products may stay unpriced on purpose ("Price coming soon", e.g. the
  // bouquets). They can never be bought (the quote refuses unpriced variants), so they must not block
  // checkout. The gate is: at least one priced product. missingPriceCount is still reported.
  const hasPricedCatalogue = pricedProductsCount > 0;
  // Explicit owner switch (Phase 4). Prices are now editable live in Firebase, so a fully priced
  // catalogue alone must never turn real checkout on.
  const checkoutSwitchOn = process.env.CHECKOUT_ENABLED === 'true';
  const storeSettingsConfigured = Boolean(getShippingConfig(await loadStoreSettings()));

  // Real checkout must remain disabled unless every condition is satisfied
  const isCheckoutEnabled =
    checkoutSwitchOn &&
    storeSettingsConfigured &&
    databaseAvailable &&
    inventoryConfigured &&
    hasPaymentCredentials &&
    hasWebhookSecret &&
    hasPricedCatalogue;

  return res.json({
    checkoutEnabled: isCheckoutEnabled,
    status: isCheckoutEnabled ? 'READY' : 'DISABLED',
    checks: {
      catalogueTotal: activeProducts.length,
      pricedProductsCount,
      missingPriceCount,
      retailPricesReady: hasPricedCatalogue,
      databaseAvailable,
      inventoryConfigured,
      paymentCredentialsConfigured: hasPaymentCredentials,
      webhookSecretConfigured: hasWebhookSecret,
      checkoutSwitchOn,
      storeSettingsConfigured,
    },
    message: isCheckoutEnabled
      ? 'All production checkout gates verified.'
      : 'Real checkout is disabled. Catalogue products have pending retail prices, inventory is unverified, or payment credentials are not configured.',
  });
});

/**
 * 1. Cart quote (authoritative prices, box contents, coupon, shipping, COD availability).
 * `/api/cart/validate` is the older name for the same endpoint.
 */
async function quoteHandler(req: Request, res: Response) {
  try {
    const { items, couponCode, paymentMethod } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Cart is empty or invalid format.' });
    }
    let catalog: Map<string, any>;
    try {
      catalog = await getProductsByIds(productIdsOf(items));
    } catch (catErr) {
      console.error('Cart quote could not read the catalogue:', catErr);
      return res.status(503).json(CATALOG_UNAVAILABLE);
    }
    const settings = await loadStoreSettings();
    const priced = priceCart(items, catalog, settings, { checkStock: true });
    if (!priced.ok) return res.status(priced.status).json({ error: priced.error });
    const coupon = await loadCoupon(couponCode);
    const method = paymentMethod === 'cod' ? 'cod' : paymentMethod === 'razorpay' ? 'razorpay' : undefined;
    const t = computeTotals(priced.subtotal, settings, coupon, method);
    if (!t.ok) return res.status(t.status).json({ error: t.error });
    return res.json({
      valid: true,
      items: priced.lines,
      ...t.totals,
      currency: 'INR',
      checkoutEnabled: process.env.CHECKOUT_ENABLED === 'true'
    });
  } catch (err: any) {
    console.error('Cart quote error:', err);
    return res.status(500).json({ error: 'Server error during price validation.' });
  }
}
app.post('/api/cart/quote', limits.quote, quoteHandler);
app.post('/api/cart/validate', limits.quote, quoteHandler);

/**
 * 2. Create Order & Razorpay Order (Strict Server-Calculated Totals, Live Inventory Reservation & Durable Idempotency)
 * Connects live inventory to order creation via atomic reservation.
 * Idempotent: Tracks requests via durable orderIdempotency collection and payload fingerprinting.
 * Fail-closed: Safely reconciles uncertain gateway timeouts and releases reservations on definitive failures.
 */
app.post('/api/orders/create', limits.order, async (req: Request, res: Response) => {
  try {
    // Phase 4 owner switch: no orders at all until checkout is opened.
    if (process.env.CHECKOUT_ENABLED !== 'true') {
      return res.status(503).json({ error: 'Checkout is not open yet.', checkoutEnabled: false });
    }
    const { items, customer: rawCustomer, paymentMethod, couponCode } = req.body || {};
    const giftMessage = typeof req.body?.giftMessage === 'string' ? req.body.giftMessage.trim() : '';

    if (!Array.isArray(items) || items.length === 0 || !rawCustomer) {
      return res.status(400).json({ error: 'Missing required order payload.' });
    }
    const customerErrors = validateCustomer(rawCustomer);
    if (Object.keys(customerErrors).length > 0) {
      return res.status(400).json({ error: Object.values(customerErrors)[0], fields: customerErrors });
    }
    const customer = cleanCustomer(rawCustomer);

    // Signed-in shoppers send their Firebase ID token so the order appears in their account.
    let customerId: string | null = null;
    const authz = String(req.headers.authorization || '');
    if (authz.startsWith('Bearer ')) {
      try {
        customerId = (await getAdminAuth(getAdminApp()).verifyIdToken(authz.slice(7))).uid;
      } catch {
        return res.status(401).json({ error: 'Your sign-in has expired. Please sign in again or check out as a guest.' });
      }
    }
    if (giftMessage.length > 300) {
      return res.status(400).json({ error: 'Gift messages can be up to 300 characters.' });
    }

    // 1. Mandatory Unique Client Checkout-Attempt Idempotency Key (Fix C)
    const rawIdempotencyKey =
      (req.headers['idempotency-key'] as string) ||
      (req.headers['x-idempotency-key'] as string) ||
      req.body.idempotencyKey;

    if (
      !rawIdempotencyKey ||
      typeof rawIdempotencyKey !== 'string' ||
      rawIdempotencyKey.trim().length < 16 ||
      rawIdempotencyKey.trim().length > 128 ||
      !/^[A-Za-z0-9_\-\.]+$/.test(rawIdempotencyKey.trim())
    ) {
      return res.status(400).json({
        error:
          'Missing or invalid checkout idempotency key. A unique client-generated key (16-128 characters matching [A-Za-z0-9_.-]) is required.'
      });
    }

    const cleanIdempotencyKey = rawIdempotencyKey.trim();
    // Derives a safe Firestore-compatible document ID scoped to order checkout
    const idempDocId =
      'order_' + crypto.createHash('sha256').update(cleanIdempotencyKey).digest('hex');

    // 2. Authoritative prices from the live Firestore catalogue (boxes re-validated and priced)
    let catalog: Map<string, any>;
    try {
      catalog = await getProductsByIds(productIdsOf(items));
    } catch (catErr) {
      console.error('Order creation could not read the catalogue:', catErr);
      return res.status(503).json(CATALOG_UNAVAILABLE);
    }
    const storeSettings = await loadStoreSettings();
    const priced = priceCart(items, catalog, storeSettings, { checkStock: false });
    if (!priced.ok) return res.status(priced.status).json({ error: priced.error });
    if (paymentMethod !== 'razorpay' && paymentMethod !== 'cod') {
      return res.status(400).json({ error: 'Unsupported payment method.' });
    }

    // 3. Coupon, shipping and COD from Firestore (coupons/, settings/store)
    const coupon = await loadCoupon(couponCode);
    const quoted = computeTotals(priced.subtotal, storeSettings, coupon, paymentMethod);
    if (!quoted.ok) return res.status(quoted.status).json({ error: quoted.error });
    const { subtotal, discount, shipping, codFee, total } = quoted.totals;
    const appliedCoupon = quoted.totals.couponCode;
    const pricedLines = priced.lines;

    const payloadFingerprint = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          items: normalizeLines(items),
          email: customer.email,
          paymentMethod: String(paymentMethod).trim().toLowerCase(),
          couponCode: couponCode ? String(couponCode).trim().toUpperCase() : '',
          giftMessage
        })
      )
      .digest('hex');

    // 4. ATOMIC IDEMPOTENCY CLAIM VIA FIRESTORE TRANSACTION WITH ABANDONED CLAIM RECOVERY
    const db = getAdminDb();
    const idempDocRef = doc(db, 'orderIdempotency', idempDocId);

    const initialClaimToken = crypto.randomUUID();
    // Unguessable token for the order-confirmed page; only its hash goes on the order.
    const initialViewToken = newViewToken();
    const initialOrderNumber = `TCF-${Math.floor(100000 + Math.random() * 900000)}`;
    const initialReservationId = `res_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    let claimResult: any = null;
    try {
      claimResult = await runTransaction(db, async (transaction) => {
        const idempSnap = await transaction.get(idempDocRef);
        if (idempSnap.exists()) {
          const existing = idempSnap.data() as any;
          // Detect reused key with different request payload and reject safely
          if (existing.payloadHash && existing.payloadHash !== payloadFingerprint) {
            return { action: 'MISMATCHED_PAYLOAD' };
          }
          if (
            existing.status === 'COMPLETED' ||
            existing.status === 'PAYMENT_PENDING'
          ) {
            return { action: 'RETURN_EXISTING', orderNumber: existing.orderNumber };
          }
          if (existing.status === 'RECONCILIATION_REQUIRED') {
            return { action: 'RECONCILIATION_REQUIRED', orderNumber: existing.orderNumber };
          }
          if (existing.status === 'FAILED') {
            return { action: 'PREVIOUSLY_FAILED' };
          }

          if (existing.status === 'CREATING' || existing.status === 'RESERVED') {
            const claimTime = existing.updatedAt
              ? new Date(existing.updatedAt).getTime()
              : (existing.createdAt ? new Date(existing.createdAt).getTime() : 0);
            const now = Date.now();
            const CLAIM_TIMEOUT_MS = 60 * 1000; // 60-second lease

            if (now - claimTime < CLAIM_TIMEOUT_MS) {
              return { action: 'IN_PROGRESS' };
            }

            // STALE ABANDONED CLAIM RECOVERY (Fix C.C):
            // Check whether order or mapping was already persisted
            if (existing.orderNumber) {
              const existingOrderRef = doc(db, 'orders', existing.orderNumber);
              const existingOrderSnap = await transaction.get(existingOrderRef);

              if (existingOrderSnap.exists()) {
                const ordData = existingOrderSnap.data();
                // Any takeover of a stale claim bumps the generation and token so the
                // previous worker's fenced writes can no longer succeed.
                const takeover = {
                  claimGeneration: (existing.claimGeneration || 1) + 1,
                  claimToken: initialClaimToken
                };
                if (ordData.paymentStatus === 'PAID' || ordData.status === 'CONFIRMED') {
                  transaction.update(idempDocRef, {
                    ...takeover,
                    status: 'COMPLETED',
                    updatedAt: new Date().toISOString()
                  });
                  return { action: 'RETURN_EXISTING', orderNumber: existing.orderNumber };
                }
                if (ordData.razorpayOrderId) {
                  transaction.update(idempDocRef, {
                    ...takeover,
                    status: 'PAYMENT_PENDING',
                    razorpayOrderId: ordData.razorpayOrderId,
                    updatedAt: new Date().toISOString()
                  });
                  return { action: 'RETURN_EXISTING', orderNumber: existing.orderNumber };
                }
                // Order persisted in RESERVED state without razorpayOrderId:
                // Uncertain if gateway call occurred; transition to RECONCILIATION_REQUIRED
                transaction.update(idempDocRef, {
                  ...takeover,
                  status: 'RECONCILIATION_REQUIRED',
                  reconciliationReason: 'ABANDONED_RESERVED_ORDER',
                  updatedAt: new Date().toISOString()
                });
                return { action: 'RECONCILIATION_REQUIRED', orderNumber: existing.orderNumber };
              }
            }

            // Previous worker crashed before order creation; reclaim attempt with incremented generation
            const nextGen = (existing.claimGeneration || 1) + 1;
            const newOrderNum = `TCF-${Math.floor(100000 + Math.random() * 900000)}`;
            const newResId = `res_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

            transaction.update(idempDocRef, {
              status: 'CREATING',
              orderNumber: newOrderNum,
              reservationId: newResId,
              claimGeneration: nextGen,
              claimToken: initialClaimToken,
              viewToken: initialViewToken,
              updatedAt: new Date().toISOString()
            });

            return {
              action: 'CLAIMED',
              orderNumber: newOrderNum,
              reservationId: newResId,
              claimGeneration: nextGen,
              claimToken: initialClaimToken,
              viewToken: initialViewToken
            };
          }
        }

        // Fresh claim: claim idempotency key in CREATING state with generation 1
        transaction.set(idempDocRef, {
          idempotencyKey: cleanIdempotencyKey,
          clientKey: cleanIdempotencyKey,
          orderNumber: initialOrderNumber,
          reservationId: initialReservationId,
          claimGeneration: 1,
          claimToken: initialClaimToken,
          viewToken: initialViewToken,
          status: 'CREATING',
          payloadHash: payloadFingerprint,
          amount: total,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });

        return {
          action: 'CLAIMED',
          orderNumber: initialOrderNumber,
          reservationId: initialReservationId,
          claimGeneration: 1,
          claimToken: initialClaimToken,
          viewToken: initialViewToken
        };
      });
    } catch (claimErr) {
      console.error('Atomic idempotency claim transaction failed:', claimErr);
      return res.status(500).json({ error: 'Atomic idempotency claim failed. Order creation stopped.' });
    }

    if (claimResult.action === 'MISMATCHED_PAYLOAD') {
      return res.status(400).json({
        error: 'Idempotency key reuse detected with mismatched request payload.'
      });
    }

    if (claimResult.action === 'IN_PROGRESS') {
      return res.status(409).json({
        error: 'Order creation is currently in progress for this request.'
      });
    }

    if (claimResult.action === 'RECONCILIATION_REQUIRED') {
      return res.status(409).json({
        error: 'Previous order creation requires manual reconciliation. Please contact support.'
      });
    }

    if (claimResult.action === 'PREVIOUSLY_FAILED') {
      return res.status(400).json({
        error: 'Previous order creation attempt with this idempotency key failed. Please use a new checkout attempt.'
      });
    }

    if (claimResult.action === 'RETURN_EXISTING') {
      try {
        const existingOrderRef = doc(db, 'orders', claimResult.orderNumber);
        const orderSnap = await getDoc(existingOrderRef);
        const idempSnapForToken = await getDoc(idempDocRef);
        if (orderSnap.exists()) {
          const ord = orderSnap.data();
          return res.json({
            viewToken: idempSnapForToken.exists() ? idempSnapForToken.data().viewToken || null : null,
            razorpayKeyId: ord.razorpayOrderId ? process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID : undefined,
            codFee: ord.codFee || 0,
            orderNumber: ord.orderNumber,
            razorpayOrderId: ord.razorpayOrderId,
            amount: ord.total,
            currency: ord.currency || 'INR',
            subtotal: ord.subtotal,
            discount: ord.discount || 0,
            shipping: ord.shipping || 0,
            paymentMethod: ord.paymentMethod
          });
        }
      } catch (fetchErr) {
        console.error('Could not retrieve existing order from Firestore:', fetchErr);
      }
      return res.status(500).json({ error: 'Failed to retrieve existing completed order.' });
    }

    // Use claimed orderNumber and reservationId
    const claimedOrderNumber = claimResult.orderNumber;
    const claimedReservationId = claimResult.reservationId;
    const workerClaimGeneration = claimResult.claimGeneration || 1;
    const workerClaimToken = claimResult.claimToken;
    const orderViewToken: string = claimResult.viewToken;

    const orderDocRef = doc(db, 'orders', claimedOrderNumber);

    const ownsClaim = (data: any, allowedStatuses: string[]) =>
      Boolean(data) &&
      data.claimGeneration === workerClaimGeneration &&
      data.claimToken === workerClaimToken &&
      allowedStatuses.includes(data.status);

    /**
     * Fenced failure/recovery write. In ONE transaction:
     *  - verifies this worker still owns the claim (generation + token + expected status);
     *  - optionally releases this attempt's reservation;
     *  - updates the order (if it exists) and the idempotency record.
     * A fenced-off (stale) worker writes nothing, except releasing its own orphaned reservation
     * when no order document references it (the newer worker always uses a new reservation ID).
     */
    const failAttemptFenced = async (opts: {
      allowedStatuses: string[];
      release: boolean;
      orderUpdates?: Record<string, any>;
      idempUpdates: Record<string, any>;
    }): Promise<{ fencedOff: boolean; released: boolean; error?: string }> => {
      try {
        return await runTransaction(db, async (tx) => {
          const idempSnap = await tx.get(idempDocRef);
          const orderSnap = await tx.get(orderDocRef);
          const plan = opts.release ? await planReservationRelease(tx, db, claimedReservationId) : null;
          const owns = idempSnap.exists() && ownsClaim(idempSnap.data(), opts.allowedStatuses);
          const now = new Date().toISOString();

          if (!owns) {
            if (plan?.kind === 'release' && !orderSnap.exists()) {
              plan.apply();
              return { fencedOff: true, released: true };
            }
            return { fencedOff: true, released: false };
          }

          let released = false;
          if (plan?.kind === 'release') {
            plan.apply();
            released = true;
          }
          if (orderSnap.exists() && opts.orderUpdates) {
            tx.update(orderDocRef, { ...opts.orderUpdates, updatedAt: now });
          }
          tx.update(idempDocRef, { ...opts.idempUpdates, updatedAt: now });
          return { fencedOff: false, released };
        });
      } catch (e: any) {
        console.error('Fenced failure write could not be committed:', e);
        return { fencedOff: false, released: false, error: e?.message };
      }
    };

    await runTestHook('order.afterClaim', { orderNumber: claimedOrderNumber, idempDocId });

    // 5. Perform live atomic inventory reservation in Firestore with idempotency claim fence
    const reservationResult = await reserveInventoryTransaction(
      priced.demand,
      claimedReservationId,
      claimedOrderNumber,
      {
        idempDocId,
        claimGeneration: workerClaimGeneration,
        claimToken: workerClaimToken
      }
    );

    if (!reservationResult.success) {
      if (reservationResult.error?.includes('WORKER_FENCED_OFF')) {
        return res.status(409).json({
          error: 'Worker was fenced off. Idempotency claim was reclaimed by another worker.'
        });
      }
      // Release in case an uncertain reservation commit actually landed (no-op if missing).
      await failAttemptFenced({
        allowedStatuses: ['CREATING'],
        release: true,
        idempUpdates: { status: 'FAILED', error: reservationResult.error || 'Reservation failed.' }
      });
      return res.status(400).json({
        error: reservationResult.error || 'Could not reserve inventory for requested items.'
      });
    }

    const reservedItems = reservationResult.reservedItems || [];

    await runTestHook('order.afterReserve', { orderNumber: claimedOrderNumber, idempDocId, reservationId: claimedReservationId });

    // 6. Persist initial order record and update idempotency status in ONE fenced Firestore transaction
    try {
      await runTransaction(db, async (tx) => {
        const idempSnap = await tx.get(idempDocRef);
        if (!idempSnap.exists()) {
          throw new Error('WORKER_FENCED_OFF: Idempotency claim document does not exist.');
        }
        const idempData = idempSnap.data() as any;
        if (
          idempData.claimGeneration !== workerClaimGeneration ||
          idempData.claimToken !== workerClaimToken ||
          idempData.status !== 'CREATING'
        ) {
          throw new Error('WORKER_FENCED_OFF: Idempotency claim was reclaimed or updated by another worker.');
        }

        // The reservation must still be held. The stale-reservation sweeper may have released it
        // (it only releases reservations with no order, so this check and the sweeper serialize).
        const resSnap = await tx.get(doc(db, 'inventoryReservations', claimedReservationId));
        if (!resSnap.exists() || resSnap.data().status !== 'RESERVED') {
          throw new Error('RESERVATION_NOT_HELD: Inventory reservation expired or was released before the order was saved.');
        }

        tx.set(orderDocRef, {
          orderId: claimedOrderNumber,
          orderNumber: claimedOrderNumber,
          idempotencyKey: cleanIdempotencyKey,
          razorpayOrderId: null,
          subtotal,
          discount,
          shipping,
          codFee,
          total,
          expectedAmountPaise: Math.round(total * 100),
          currency: 'INR',
          paymentMethod,
          items: reservedItems,
          lines: pricedLines,
          couponCode: appliedCoupon || null,
          giftMessage: giftMessage || null,
          viewTokenHash: hashViewToken(orderViewToken),
          customerId,
          customer,
          reservationId: claimedReservationId,
          status: 'RESERVED',
          paymentStatus: 'PENDING',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });

        tx.update(idempDocRef, {
          status: 'RESERVED',
          updatedAt: new Date().toISOString()
        });
      });
    } catch (orderPersistErr: any) {
      console.error('Could not persist initial order in Firestore:', orderPersistErr);
      if (orderPersistErr?.message?.includes('WORKER_FENCED_OFF')) {
        // Stale worker: only its own orphaned reservation is released; nothing else is written.
        await failAttemptFenced({ allowedStatuses: [], release: true, idempUpdates: {} });
        return res.status(409).json({
          error: 'Worker was fenced off. Attempt was reclaimed by a newer worker.'
        });
      }
      if (orderPersistErr?.message?.includes('RESERVATION_NOT_HELD')) {
        await failAttemptFenced({
          allowedStatuses: ['CREATING'],
          release: true,
          idempUpdates: { status: 'FAILED', error: 'Inventory reservation expired before the order was saved.' }
        });
        return res.status(409).json({
          error: 'Your items were held too long and have been released. Please start checkout again.'
        });
      }
      // The persist may have committed despite the error, so accept CREATING or RESERVED.
      await failAttemptFenced({
        allowedStatuses: ['CREATING', 'RESERVED'],
        release: true,
        orderUpdates: { status: 'FAILED' },
        idempUpdates: { status: 'FAILED', error: 'Order persistence failed.' }
      });
      return res.status(500).json({
        error: 'Order persistence failed. Inventory reservation released.'
      });
    }

    // 7. Razorpay Order Creation (if paymentMethod === 'razorpay')
    const razorpayKeyId = process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID;
    const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;
    let razorpayOrderId: string | undefined = undefined;

    if (paymentMethod === 'razorpay') {
      if (!razorpayKeyId || !razorpayKeySecret) {
        // Fail closed: release reservation and fail the attempt in one fenced transaction
        await failAttemptFenced({
          allowedStatuses: ['RESERVED'],
          release: true,
          orderUpdates: { status: 'FAILED' },
          idempUpdates: { status: 'FAILED' }
        });
        return res.status(503).json({
          error: 'Razorpay payment gateway is not configured with active merchant credentials on the server. Online payment is unavailable.'
        });
      }

      // Transactional fence check + lease heartbeat before the external call, so no stale worker
      // creates a provider order and the 60s lease restarts from now.
      let stillOwner = false;
      try {
        stillOwner = await runTransaction(db, async (tx) => {
          const snap = await tx.get(idempDocRef);
          if (!snap.exists() || !ownsClaim(snap.data(), ['RESERVED'])) return false;
          tx.update(idempDocRef, { updatedAt: new Date().toISOString() });
          return true;
        });
      } catch (e) {
        console.error('Fence check before payment gateway failed:', e);
        await failAttemptFenced({
          allowedStatuses: ['RESERVED'],
          release: true,
          orderUpdates: { status: 'FAILED' },
          idempUpdates: { status: 'FAILED', error: 'Fence check before gateway failed.' }
        });
        return res.status(503).json({ error: 'Durable storage unavailable before payment gateway interaction.' });
      }
      if (!stillOwner) {
        // The order exists and now belongs to a newer claim; a stale worker must not touch it.
        return res.status(409).json({
          error: 'Worker was fenced off before payment gateway interaction.'
        });
      }

      await runTestHook('order.beforeGateway', { orderNumber: claimedOrderNumber, idempDocId });

      try {
        const authHeader = Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString('base64');
        const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${authHeader}`
          },
          signal: AbortSignal.timeout(RAZORPAY_TIMEOUT_MS),
          body: JSON.stringify({
            amount: Math.round(total * 100),
            currency: 'INR',
            receipt: claimedOrderNumber,
            notes: {
              customer_name: customer.fullName,
              customer_email: customer.email,
              order_number: claimedOrderNumber
            }
          })
        });

        if (!rzpResponse.ok) {
          const errBody = await rzpResponse.json().catch(() => ({}));
          console.error('Razorpay order creation API error:', errBody);
          // Gateway definitively rejected order: release reservation and fail, fenced
          await runTestHook('order.afterGatewayReject', { orderNumber: claimedOrderNumber, idempDocId });
          await failAttemptFenced({
            allowedStatuses: ['RESERVED'],
            release: true,
            orderUpdates: { status: 'FAILED' },
            idempUpdates: { status: 'FAILED' }
          });
          return res.status(502).json({
            error: 'Failed to create payment order with Razorpay gateway. Please try again or select Cash on Delivery.'
          });
        }

        const rzpData = await rzpResponse.json();
        razorpayOrderId = rzpData.id;
      } catch (err: any) {
        console.error('Razorpay server order creation network exception or timeout:', err);
        // Uncertain outcome: do NOT assume order was not created; keep the reservation and hold
        // for reconciliation (fenced, so a stale worker cannot overwrite a newer claim)
        await failAttemptFenced({
          allowedStatuses: ['RESERVED'],
          release: false,
          orderUpdates: { status: 'RECONCILIATION_REQUIRED', reconciliationReason: 'RAZORPAY_CREATE_TIMEOUT' },
          idempUpdates: { status: 'RECONCILIATION_REQUIRED', reconciliationReason: 'RAZORPAY_CREATE_TIMEOUT' }
        });
        return res.status(502).json({
          error: 'Payment gateway communication timed out with uncertain outcome. Order held for reconciliation.'
        });
      }
    }

    await runTestHook('order.afterGateway', { orderNumber: claimedOrderNumber, idempDocId, razorpayOrderId });

    // 8. Atomically Persist Razorpay Order ID & Order Mapping with claim fencing
    try {
      await runTransaction(db, async (tx) => {
        const idempSnap = await tx.get(idempDocRef);
        if (!idempSnap.exists()) {
          throw new Error('WORKER_FENCED_OFF: Idempotency claim record missing.');
        }
        if (!ownsClaim(idempSnap.data(), ['RESERVED'])) {
          throw new Error('WORKER_FENCED_OFF: Claim was reclaimed during gateway interaction.');
        }

        const curOrderSnap = await tx.get(orderDocRef);
        if (!curOrderSnap.exists()) {
          throw new Error('ORDER_MISSING');
        }

        // Never overwrite an existing mapping that points at a different order.
        let mappingExists = false;
        if (razorpayOrderId) {
          const mapSnap = await tx.get(doc(db, 'orderMappings', razorpayOrderId));
          if (mapSnap.exists()) {
            if (mapSnap.data().orderNumber !== claimedOrderNumber) {
              throw new Error('MAPPING_CONFLICT: Razorpay order ID already mapped to another order.');
            }
            mappingExists = true;
          }
        }

        // Phase 4K-0: a cash-on-delivery order is placed now: CONFIRMED, payment due on delivery,
        // stock committed in this same transaction. Online orders wait for payment.
        let codConsume: Awaited<ReturnType<typeof planReservationConsume>> | null = null;
        if (paymentMethod === 'cod') {
          codConsume = await planReservationConsume(tx, db, claimedReservationId);
          if (codConsume.kind === 'blocked') throw new Error(`COD_STOCK_NOT_HELD: ${codConsume.error}`);
        }

        const nowIso = new Date().toISOString();
        if (paymentMethod === 'cod') {
          if (codConsume?.kind === 'consume') codConsume.apply();
          tx.update(orderDocRef, {
            razorpayOrderId: null,
            status: 'CONFIRMED',
            paymentStatus: 'COD_DUE',
            stockCommitted: true,
            confirmedAt: nowIso,
            updatedAt: nowIso
          });
        } else {
          tx.update(orderDocRef, {
            razorpayOrderId: razorpayOrderId || null,
            status: 'PAYMENT_PENDING',
            updatedAt: nowIso
          });
        }

        if (razorpayOrderId && !mappingExists) {
          const mapDocRef = doc(db, 'orderMappings', razorpayOrderId);
          tx.set(mapDocRef, {
            orderNumber: claimedOrderNumber,
            createdAt: new Date().toISOString()
          });
        }

        tx.update(idempDocRef, {
          status: 'COMPLETED',
          razorpayOrderId: razorpayOrderId || null,
          updatedAt: new Date().toISOString()
        });
      });
    } catch (mappingErr: any) {
      console.error('Post-order persistence transaction error:', mappingErr);
      if (mappingErr?.message?.includes('WORKER_FENCED_OFF')) {
        // The provider order exists but this worker no longer owns the attempt: keep the
        // Razorpay ID for reconciliation without overwriting any existing mapping.
        if (razorpayOrderId) {
          await recordOrphanMapping(razorpayOrderId, claimedOrderNumber, 'WORKER_FENCED_OFF_AFTER_GATEWAY_CREATE');
        }
        return res.status(409).json({
          error: 'Worker was fenced off. A newer attempt has taken ownership.'
        });
      }

      const reason = mappingErr?.message?.includes('MAPPING_CONFLICT')
        ? 'ORDER_MAPPING_CONFLICT'
        : mappingErr?.message?.includes('COD_STOCK_NOT_HELD')
        ? 'COD_STOCK_NOT_HELD'
        : 'ORDER_MAPPING_PERSISTENCE_FAILED';
      if (razorpayOrderId) {
        await recordOrphanMapping(razorpayOrderId, claimedOrderNumber, reason);
      }
      await failAttemptFenced({
        allowedStatuses: ['RESERVED'],
        release: false,
        orderUpdates: {
          status: 'RECONCILIATION_REQUIRED',
          reconciliationReason: reason,
          razorpayOrderId: razorpayOrderId || null
        },
        idempUpdates: { status: 'RECONCILIATION_REQUIRED', reconciliationReason: reason }
      });
      return res.status(500).json({
        error: 'Order mapping persistence failed. Order held for reconciliation.'
      });
    }

    // Cash on delivery: the order is placed now (Razorpay orders confirm on payment).
    if (paymentMethod === 'cod') void afterOrderPlaced(claimedOrderNumber);

    return res.json({
      orderNumber: claimedOrderNumber,
      viewToken: orderViewToken,
      razorpayOrderId,
      // The key ID is public (Razorpay Checkout needs it in the browser); the secret never leaves.
      razorpayKeyId: razorpayOrderId ? razorpayKeyId : undefined,
      amount: total,
      currency: 'INR',
      subtotal,
      discount,
      shipping,
      codFee,
      paymentMethod
    });
  } catch (err: any) {
    console.error('Order creation error:', err);
    return res.status(500).json({ error: 'Failed to create order.' });
  }
});

/**
 * 3. Verify Payment Signature (Authoritative & Durable)
 * Validates internal stored order, expected amounts in paise, currency, order association,
 * requires authenticated Razorpay API payment verification, fails closed on any error,
 * and consumes inventory reservation upon successful payment verification.
 */
app.post('/api/payments/verify', limits.verify, async (req: Request, res: Response) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, order_number } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !order_number) {
      return res.status(400).json({ error: 'Missing payment verification credentials or order number.' });
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      return res.status(503).json({
        verified: false,
        status: 'UNVERIFIED',
        error: 'Payment verification secret is not configured on the server. Contact store support.',
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id
      });
    }

    if (!razorpay_signature) {
      return res.status(400).json({
        verified: false,
        status: 'UNVERIFIED',
        error: 'Payment signature missing from verification payload.'
      });
    }

    // 1. Verify HMAC signature using server key secret
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    if (!safeEqual(razorpay_signature, expectedSignature)) {
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        error: 'Signature verification failed. Invalid authenticity token.'
      });
    }

    // 2. Load matching internal pending order from durable storage
    let storedOrder: any = null;
    let orderDocRef: any = null;
    try {
      const db = getAdminDb();
      orderDocRef = doc(db, 'orders', order_number);
      const snap = await getDoc(orderDocRef);
      if (snap.exists()) {
        storedOrder = snap.data();
      }
    } catch (dbErr) {
      console.warn('Could not read stored order from Firestore:', dbErr);
    }

    if (!storedOrder) {
      return res.status(404).json({
        verified: false,
        status: 'FAILED',
        error: `Matching pending order ${order_number} not found in authoritative storage.`
      });
    }

    // Phase 4K-0: cash-on-delivery orders take no online payment; never confirm or report one paid.
    if (storedOrder.paymentMethod === 'cod') {
      return res.status(409).json({
        verified: false,
        status: 'FAILED',
        error: 'This is a cash-on-delivery order; it takes no online payment.'
      });
    }

    // 3. Idempotent check: if already verified and confirmed, return existing confirmation
    if (storedOrder.paymentStatus === 'PAID' || storedOrder.status === 'CONFIRMED') {
      return res.json({
        verified: true,
        status: 'PAID',
        paymentId: storedOrder.razorpayPaymentId || razorpay_payment_id,
        orderId: storedOrder.razorpayOrderId || razorpay_order_id,
        orderNumber: storedOrder.orderNumber || order_number,
        amount: storedOrder.total,
        currency: storedOrder.currency || 'INR',
        timestamp: storedOrder.verifiedAt || new Date().toISOString()
      });
    }

    // 4. Validate order state: do not allow failed or cancelled orders to become paid without reconciliation
    if (storedOrder.status === 'FAILED' || storedOrder.status === 'CANCELLED') {
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        error: 'Order is in a non-payable terminal state (FAILED/CANCELLED). Reconciliation required.'
      });
    }

    // 5. Validate order association: verify that razorpayOrderId exists and matches incoming provider ID
    if (!storedOrder.razorpayOrderId || storedOrder.razorpayOrderId !== razorpay_order_id) {
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        error: 'Razorpay order ID does not match stored order record.'
      });
    }

    // 6. Authoritative Gateway API Verification: retrieve payment from Razorpay API
    const keyId = process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID;
    if (!keyId) {
      return res.status(503).json({
        verified: false,
        status: 'UNVERIFIED',
        error: 'Razorpay merchant API credentials not configured on the server. Authoritative verification required.'
      });
    }

    let payData: any = null;
    try {
      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);
      const rzpPayResp = await fetch(`https://api.razorpay.com/v1/payments/${razorpay_payment_id}`, {
        headers: { Authorization: `Basic ${authHeader}` },
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!rzpPayResp.ok) {
        console.error('Razorpay payment fetch failed with status:', rzpPayResp.status);
        return res.status(502).json({
          verified: false,
          status: 'UNVERIFIED',
          error: 'Razorpay API verification failed. Payment status could not be established.'
        });
      }
      payData = await rzpPayResp.json();
    } catch (payFetchErr: any) {
      console.error('Razorpay payment API network exception or timeout:', payFetchErr);
      return res.status(502).json({
        verified: false,
        status: 'UNVERIFIED',
        error: 'Razorpay API verification request failed or timed out. Failing closed.'
      });
    }

    // 7. Verify provider-confirmed payment belongs to expected Razorpay order
    if (!payData.order_id || payData.order_id !== storedOrder.razorpayOrderId) {
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        error: 'Payment does not belong to the expected Razorpay order.'
      });
    }

    // 8. Verify provider-confirmed amount in paise matches server-persisted expectedAmountPaise
    if (typeof payData.amount !== 'number' || payData.amount !== storedOrder.expectedAmountPaise) {
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        error: 'Payment amount mismatch between gateway and stored order.'
      });
    }

    // 9. Verify currency matches stored currency
    if (!payData.currency || payData.currency !== (storedOrder.currency || 'INR')) {
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        error: 'Payment currency mismatch between gateway and stored order.'
      });
    }

    // 10. Require appropriate captured status
    if (payData.status !== 'captured') {
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        error: `Payment is not in captured status (current status: ${payData.status}).`
      });
    }

    await runTestHook('verify.beforeTransition', { orderNumber: order_number });

    // 11. Confirm the order and consume its reservation in ONE transaction that re-checks the
    // order and its idempotency claim. The reads above may be stale (the webhook can cancel or
    // confirm the order meanwhile), so nothing above is trusted for the write.
    let outcome: VerifyTransitionOutcome;
    try {
      outcome = await confirmOrderPaymentFromVerify({
        orderNumber: order_number,
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id
      });
    } catch (txErr) {
      console.error('Payment verification transaction failed:', txErr);
      return res.status(500).json({
        verified: false,
        status: 'UNVERIFIED',
        error: 'Payment confirmed by gateway but the order could not be updated. Please retry; the webhook will also reconcile it.'
      });
    }

    if (outcome.kind === 'already_paid') {
      return res.json({
        verified: true,
        status: 'PAID',
        paymentId: outcome.order.razorpayPaymentId || razorpay_payment_id,
        orderId: razorpay_order_id,
        orderNumber: order_number,
        amount: outcome.order.total,
        currency: outcome.order.currency || 'INR',
        timestamp: outcome.order.verifiedAt || new Date().toISOString()
      });
    }
    if (outcome.kind === 'rejected') {
      return res.status(outcome.httpStatus).json({ verified: false, status: outcome.status, error: outcome.error });
    }
    void afterOrderPlaced(order_number);
    return res.json({
      verified: true,
      status: 'PAID',
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      orderNumber: order_number,
      amount: storedOrder.total,
      currency: storedOrder.currency || 'INR',
      timestamp: new Date().toISOString()
    });
  } catch (err: any) {
    console.error('Payment verification error:', err);
    return res.status(500).json({ verified: false, error: 'Internal verification failure.' });
  }
});

/**
 * 4. Secure & Concurrency-Safe Razorpay Webhook Handler
 * Verifies X-Razorpay-Signature using raw request bytes and webhook secret.
 * Rejects missing secrets, missing signatures, or signature mismatches.
 * Uses durable Firestore transaction to claim event ID with active lease checking.
 * Reconciles missing orders safely without marking unverified events completed.
 * Fail closed: returns 500 on database failure so provider retries.
 */
app.post('/api/webhooks/razorpay', async (req: Request, res: Response) => {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers['x-razorpay-signature'] as string;

    if (!webhookSecret) {
      console.warn('Webhook received but RAZORPAY_WEBHOOK_SECRET is not configured on the server.');
      return res.status(503).json({
        error: 'Webhook verification secret not configured on the server. Webhook processing disabled.'
      });
    }

    if (!signature) {
      return res.status(400).json({ error: 'Missing X-Razorpay-Signature header.' });
    }

    // Verify using exact raw request body buffer
    const rawBodyBuffer = (req as any).rawBody;
    if (!rawBodyBuffer) {
      return res.status(400).json({ error: 'Raw request body not available for signature verification.' });
    }

    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBodyBuffer)
      .digest('hex');

    if (!safeEqual(signature, expectedSignature)) {
      console.warn('Razorpay webhook signature mismatch.');
      return res.status(400).json({ error: 'Webhook signature verification failed.' });
    }

    const event = req.body;
    const eventId = event?.event_id || event?.id;
    if (!eventId || typeof eventId !== 'string' || !eventId.trim()) {
      return res.status(400).json({ error: 'Missing event ID in webhook payload.' });
    }

    const eventType = event.event;
    if (!eventType || typeof eventType !== 'string') {
      return res.status(400).json({ error: 'Missing or invalid event type in webhook payload.' });
    }

    // Acknowledge unsupported event types safely without altering order or inventory state (Fix A.C)
    const SUPPORTED_EVENTS = ['order.paid', 'payment.captured', 'payment.failed'];
    if (!SUPPORTED_EVENTS.includes(eventType)) {
      return res.status(200).json({
        status: 'ignored_unsupported_event',
        event: eventType,
        eventId
      });
    }

    // Extract event-specific payload entities safely (Fix A.A & Fix A.B)
    const paymentEntity = event.payload?.payment?.entity;
    const orderEntity = event.payload?.order?.entity;

    let rzpOrderId: string | undefined = undefined;
    let rzpPaymentId: string | undefined = undefined;
    let incomingAmountPaise: number | undefined = undefined;
    let incomingCurrency: string | undefined = undefined;
    // Set when the event cannot be verified: it is then recorded for reconciliation and must not
    // change any order or inventory state.
    let reconciliationOnly: { reason: string; detail: string } | null = null;

    if (eventType === 'payment.captured') {
      if (!paymentEntity) {
        return res.status(400).json({ error: 'Missing payment entity in payment.captured webhook payload.' });
      }
      rzpOrderId = paymentEntity.order_id;
      rzpPaymentId = paymentEntity.id;
      incomingAmountPaise = paymentEntity.amount;
      incomingCurrency = paymentEntity.currency;

      if (!rzpOrderId || typeof rzpOrderId !== 'string' || !rzpOrderId.trim()) {
        return res.status(400).json({ error: 'Missing order ID in payment.captured payload.' });
      }
      if (!rzpPaymentId || typeof rzpPaymentId !== 'string' || !rzpPaymentId.trim()) {
        return res.status(400).json({ error: 'Missing payment ID in payment.captured payload.' });
      }
      if (typeof incomingAmountPaise !== 'number' || !Number.isInteger(incomingAmountPaise) || incomingAmountPaise <= 0) {
        return res.status(400).json({ error: 'Missing or invalid amount in payment.captured payload.' });
      }
      if (!incomingCurrency || typeof incomingCurrency !== 'string' || !incomingCurrency.trim()) {
        return res.status(400).json({ error: 'Missing currency in payment.captured payload.' });
      }
      if (paymentEntity.status !== 'captured') {
        return res.status(400).json({ error: `Invalid payment status for payment.captured: ${paymentEntity.status}` });
      }
    } else if (eventType === 'order.paid') {
      rzpOrderId = orderEntity?.id || paymentEntity?.order_id;
      rzpPaymentId = paymentEntity?.id;
      incomingAmountPaise = orderEntity?.amount ?? paymentEntity?.amount;
      incomingCurrency = orderEntity?.currency || paymentEntity?.currency;

      if (!rzpOrderId || typeof rzpOrderId !== 'string' || !rzpOrderId.trim()) {
        return res.status(400).json({ error: 'Missing order ID in order.paid payload.' });
      }
      if (typeof incomingAmountPaise !== 'number' || !Number.isInteger(incomingAmountPaise) || incomingAmountPaise <= 0) {
        return res.status(400).json({ error: 'Missing or invalid amount in order.paid payload.' });
      }
      if (!incomingCurrency || typeof incomingCurrency !== 'string' || !incomingCurrency.trim()) {
        return res.status(400).json({ error: 'Missing or empty currency in order.paid payload.' });
      }
      if (orderEntity?.status && orderEntity.status !== 'paid') {
        return res.status(400).json({ error: `Invalid order status in order.paid payload: ${orderEntity.status}` });
      }

      // If order.paid payload lacks payment ID, query authenticated Razorpay API (Fix A.B)
      if (!rzpPaymentId) {
        const keyId = process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID;
        const keySecret = process.env.RAZORPAY_KEY_SECRET;
        if (!keyId || !keySecret) {
          return res.status(503).json({
            error: 'Razorpay merchant API credentials not configured to retrieve missing payment entity for order.paid.'
          });
        }

        try {
          const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
          const fetchRes = await fetch(`https://api.razorpay.com/v1/orders/${rzpOrderId}/payments`, {
            headers: { Authorization: `Basic ${authHeader}` }
          });
          if (!fetchRes.ok) {
            return res.status(502).json({
              error: 'Failed to retrieve payment records from Razorpay API for order.paid verification.'
            });
          }
          const payList = await fetchRes.json();
          const validPay = payList.items?.find(
            (p: any) =>
              p.status === 'captured' &&
              p.order_id === rzpOrderId &&
              p.amount === incomingAmountPaise &&
              p.currency === incomingCurrency
          );
          if (!validPay) {
            return res.status(400).json({
              error: 'No captured payment matching order and expected amount found on Razorpay.'
            });
          }
          rzpPaymentId = validPay.id;
        } catch (apiErr) {
          console.error('Razorpay API payment retrieval exception:', apiErr);
          return res.status(502).json({
            error: 'Razorpay API communication failure while retrieving payment for order.paid.'
          });
        }
      }
    } else if (eventType === 'payment.failed') {
      if (!paymentEntity) {
        return res.status(400).json({ error: 'Missing payment entity in payment.failed webhook payload.' });
      }
      rzpOrderId = paymentEntity.order_id || orderEntity?.id;
      rzpPaymentId = paymentEntity.id;
      incomingAmountPaise = paymentEntity.amount !== undefined ? paymentEntity.amount : orderEntity?.amount;
      incomingCurrency = paymentEntity.currency !== undefined ? paymentEntity.currency : orderEntity?.currency;

      if (!rzpOrderId || typeof rzpOrderId !== 'string' || !rzpOrderId.trim()) {
        return res.status(400).json({ error: 'Missing order ID in payment.failed payload.' });
      }
      if (!rzpPaymentId || typeof rzpPaymentId !== 'string' || !rzpPaymentId.trim()) {
        return res.status(400).json({ error: 'Missing payment ID in payment.failed payload.' });
      }
      if (incomingAmountPaise !== undefined) {
        if (typeof incomingAmountPaise !== 'number' || !Number.isInteger(incomingAmountPaise) || incomingAmountPaise <= 0) {
          return res.status(400).json({ error: 'Missing or invalid amount in payment.failed payload.' });
        }
      }
      if (incomingCurrency !== undefined) {
        if (typeof incomingCurrency !== 'string' || !incomingCurrency.trim()) {
          return res.status(400).json({ error: 'Missing or empty currency in payment.failed payload.' });
        }
      }
      if (paymentEntity.status && paymentEntity.status === 'captured') {
        return res.status(400).json({ error: 'Invalid payment status: captured payment received in payment.failed event.' });
      }

      // Gap 1.2.2-a: amount/currency missing -> never trust the event as-is. Verify the payment
      // against the authenticated Razorpay API, otherwise hold the event for reconciliation.
      if (incomingAmountPaise === undefined || incomingCurrency === undefined) {
        const keyId = process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID;
        const keySecret = process.env.RAZORPAY_KEY_SECRET;
        if (!keyId || !keySecret) {
          reconciliationOnly = {
            reason: 'PAYMENT_FAILED_UNVERIFIED',
            detail: 'payment.failed missing amount/currency and Razorpay API credentials are not configured.'
          };
        } else {
          try {
            const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
            const payRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(rzpPaymentId)}`, {
              headers: { Authorization: `Basic ${authHeader}` },
              signal: AbortSignal.timeout(RAZORPAY_TIMEOUT_MS)
            });
            if (!payRes.ok) {
              reconciliationOnly = {
                reason: 'PAYMENT_FAILED_UNVERIFIED',
                detail: `Razorpay API returned ${payRes.status} while verifying payment ${rzpPaymentId}.`
              };
            } else {
              const pay = await payRes.json();
              const apiAmountOk = typeof pay?.amount === 'number' && Number.isInteger(pay.amount) && pay.amount > 0;
              const apiCurrencyOk = typeof pay?.currency === 'string' && pay.currency.trim() !== '';
              if (pay?.id !== rzpPaymentId || pay?.order_id !== rzpOrderId) {
                reconciliationOnly = {
                  reason: 'PAYMENT_FAILED_API_MISMATCH',
                  detail: `Razorpay API payment ${pay?.id} / order ${pay?.order_id} does not match webhook.`
                };
              } else if (pay.status !== 'failed') {
                reconciliationOnly = {
                  reason: 'PAYMENT_FAILED_API_STATUS',
                  detail: `Razorpay API reports payment status "${pay.status}", not "failed".`
                };
              } else if (!apiAmountOk || !apiCurrencyOk) {
                reconciliationOnly = {
                  reason: 'PAYMENT_FAILED_UNVERIFIED',
                  detail: 'Razorpay API response lacks a valid amount or currency.'
                };
              } else if (
                (incomingAmountPaise !== undefined && incomingAmountPaise !== pay.amount) ||
                (incomingCurrency !== undefined && incomingCurrency !== pay.currency)
              ) {
                reconciliationOnly = {
                  reason: 'PAYMENT_FAILED_API_MISMATCH',
                  detail: 'Webhook amount/currency disagrees with the Razorpay API.'
                };
              } else {
                incomingAmountPaise = pay.amount;
                incomingCurrency = pay.currency;
              }
            }
          } catch (apiErr: any) {
            console.error('Razorpay API payment verification exception:', apiErr);
            reconciliationOnly = {
              reason: 'PAYMENT_FAILED_UNVERIFIED',
              detail: `Razorpay API unreachable while verifying payment: ${apiErr?.message || apiErr}`
            };
          }
        }
      }
    }

    // 1. Claim event ID durably with monotonic lease generation and UUID fence token (Fix B)
    let workerLeaseGeneration = 1;
    const workerLeaseToken = crypto.randomUUID();

    try {
      const db = getAdminDb();

      const txResult = await runTransaction(db, async (transaction) => {
        const eventDocRef = doc(db, 'razorpayEvents', eventId);
        const eventDocSnap = await transaction.get(eventDocRef);

        if (eventDocSnap.exists()) {
          const eventData = eventDocSnap.data();
          if (eventData.status === 'COMPLETED') {
            return { outcome: 'already_completed' };
          }
          if (eventData.status === 'PROCESSING') {
            const claimTime = eventData.claimedAt ? new Date(eventData.claimedAt).getTime() : 0;
            const now = Date.now();
            const LEASE_DURATION_MS = 60 * 1000; // 60-second processing lease
            if (now - claimTime < LEASE_DURATION_MS) {
              return { outcome: 'in_progress' };
            }
            // Stale claim lease expired; increment monotonic lease generation (Fix B)
            workerLeaseGeneration = (eventData.leaseGeneration || 1) + 1;
          } else {
            workerLeaseGeneration = (eventData.leaseGeneration || 1) + 1;
          }
        }

        // Atomically claim event in progress with lease generation and fence token
        transaction.set(
          eventDocRef,
          {
            eventId,
            event: eventType,
            status: 'PROCESSING',
            leaseToken: workerLeaseToken,
            leaseGeneration: workerLeaseGeneration,
            claimedAt: new Date().toISOString(),
            receivedAt: eventDocSnap.exists()
              ? eventDocSnap.data().receivedAt || new Date().toISOString()
              : new Date().toISOString()
          },
          { merge: true }
        );

        return { outcome: 'claimed', leaseGeneration: workerLeaseGeneration, leaseToken: workerLeaseToken };
      });

      if (txResult.outcome === 'already_completed') {
        return res.status(200).json({ status: 'already_processed', eventId });
      }

      if (txResult.outcome === 'in_progress') {
        return res.status(409).json({
          status: 'in_progress',
          message: 'Event is currently being processed by concurrent delivery.'
        });
      }

      // Fenced helper for updating razorpayEvents during validation & early return paths
      const fencedUpdateEvent = async (updates: Record<string, any>) => {
        try {
          return await runTransaction(db, async (tx) => {
            const eventDocRef = doc(db, 'razorpayEvents', eventId);
            const snap = await tx.get(eventDocRef);
            if (!snap.exists()) return { success: false, fencedOff: true };
            const cur = snap.data();
            if (
              cur.leaseGeneration !== workerLeaseGeneration ||
              cur.leaseToken !== workerLeaseToken ||
              cur.status !== 'PROCESSING'
            ) {
              return { success: false, fencedOff: true };
            }
            tx.update(eventDocRef, {
              ...updates,
              updatedAt: new Date().toISOString()
            });
            return { success: true };
          });
        } catch (e) {
          return { success: false };
        }
      };

      // Unverifiable event: record it for reconciliation without touching order/inventory state.
      // A later redelivery reclaims the event (new lease generation) and may verify it then.
      if (reconciliationOnly) {
        const updateRes = await fencedUpdateEvent({
          status: 'RECONCILIATION_REQUIRED',
          requiresReconciliation: true,
          reconciliationReason: reconciliationOnly.reason,
          error: reconciliationOnly.detail,
          razorpayOrderId: rzpOrderId || null,
          razorpayPaymentId: rzpPaymentId || null
        });
        if (updateRes.fencedOff) {
          return res.status(409).json({ error: 'Worker was fenced off.' });
        }
        if (!updateRes.success) {
          return res.status(500).json({ error: 'Durable storage unavailable to record webhook for reconciliation.' });
        }
        return res.status(202).json({
          status: 'reconciliation_required',
          eventId,
          reason: reconciliationOnly.reason
        });
      }

      // Defence in depth: a state-changing payment.failed must carry verified amount + currency.
      if (eventType === 'payment.failed' && (incomingAmountPaise === undefined || incomingCurrency === undefined)) {
        throw new Error('INVARIANT: payment.failed reached state transition without verified amount/currency.');
      }

      await runTestHook('webhook.afterClaim', { eventId, leaseGeneration: workerLeaseGeneration });

      // 2. Resolve matching internal order via receipt or durable orderMappings
      let orderDocRef: any = null;
      let orderData: any = null;
      const receipt = event.payload?.order?.entity?.receipt;

      if (receipt) {
        const rRef = doc(db, 'orders', receipt);
        const rSnap = await getDoc(rRef);
        if (rSnap.exists()) {
          orderDocRef = rRef;
          orderData = rSnap.data();
        }
      }

      if (!orderDocRef && rzpOrderId) {
        const mapRef = doc(db, 'orderMappings', rzpOrderId);
        const mapSnap = await getDoc(mapRef);
        if (mapSnap.exists()) {
          const mapData = mapSnap.data();
          if (mapData.orderNumber) {
            const oRef = doc(db, 'orders', mapData.orderNumber);
            const oSnap = await getDoc(oRef);
            if (oSnap.exists()) {
              orderDocRef = oRef;
              orderData = oSnap.data();
            }
          }
        }
      }

      // 3. If no matching order exists, DO NOT mark completed. Fail safely and record reconciliation state.
      if (!orderDocRef || !orderData) {
        const updateRes = await fencedUpdateEvent({
          status: 'FAILED',
          requiresReconciliation: true,
          reconciliationReason: 'NO_MATCHING_ORDER',
          error: `No internal order found for Razorpay order ID ${rzpOrderId || 'unknown'} or receipt ${receipt || 'unknown'}`
        });
        if (updateRes.fencedOff) {
          return res.status(409).json({
            error: 'Worker was fenced off. Event lease was reclaimed by a newer generation worker.'
          });
        }
        return res.status(404).json({
          error: 'Matching order record not found in authoritative storage. Preserved for reconciliation.'
        });
      }

      // Phase 4K-0: a Razorpay event never changes a cash-on-delivery order.
      if (orderData.paymentMethod === 'cod') {
        const updateRes = await fencedUpdateEvent({
          status: 'FAILED',
          requiresReconciliation: true,
          reconciliationReason: 'COD_ORDER',
          error: `Order ${orderData.orderNumber} is cash on delivery; Razorpay event ignored.`
        });
        if (updateRes.fencedOff) {
          return res.status(409).json({ error: 'Worker was fenced off.' });
        }
        return res.status(409).json({ error: 'Cash-on-delivery order: Razorpay event not applied. Preserved for reconciliation.' });
      }

      // 4. Mandatory Business-State Validation against stored order (Fix A & Fix 2/3)
      // Validation A: Terminal failed or cancelled order state protection
      if (orderData.status === 'FAILED' || orderData.status === 'CANCELLED') {
        if (eventType === 'order.paid' || eventType === 'payment.captured') {
          const updateRes = await fencedUpdateEvent({
            status: 'FAILED',
            requiresReconciliation: true,
            reconciliationReason: 'ORDER_IN_TERMINAL_FAILED_STATE',
            error: `Cannot confirm payment for order in terminal ${orderData.status} state without reconciliation.`
          });
          if (updateRes.fencedOff) {
            return res.status(409).json({ error: 'Worker was fenced off.' });
          }
          return res.status(400).json({
            error: `Cannot process payment webhook: order ${orderData.orderNumber} is in terminal ${orderData.status} state. Reconciliation required.`
          });
        } else if (eventType === 'payment.failed') {
          const updateRes = await fencedUpdateEvent({
            status: 'COMPLETED',
            completedAt: new Date().toISOString(),
            note: `Order was already in terminal ${orderData.status} state.`
          });
          if (updateRes.fencedOff) {
            return res.status(409).json({ error: 'Worker was fenced off.' });
          }
          return res.status(200).json({
            status: 'already_cancelled',
            eventId,
            orderNumber: orderData.orderNumber
          });
        }
      }

      // Validation B: Razorpay Order ID must match stored record exactly across all event types
      if (!orderData.razorpayOrderId || orderData.razorpayOrderId !== rzpOrderId) {
        const updateRes = await fencedUpdateEvent({
          status: 'FAILED',
          requiresReconciliation: true,
          reconciliationReason: 'ORDER_ID_MISMATCH',
          error: `Razorpay order ID mismatch. Webhook: ${rzpOrderId}, Stored: ${orderData.razorpayOrderId}`
        });
        if (updateRes.fencedOff) {
          return res.status(409).json({ error: 'Worker was fenced off.' });
        }
        return res.status(400).json({
          error: 'Razorpay order ID in webhook payload does not match stored order record.'
        });
      }

      // Validation C: Payment Amount in Paise must match expectedAmountPaise exactly
      if (
        incomingAmountPaise !== undefined &&
        (typeof orderData.expectedAmountPaise !== 'number' || incomingAmountPaise !== orderData.expectedAmountPaise)
      ) {
        const updateRes = await fencedUpdateEvent({
          status: 'FAILED',
          requiresReconciliation: true,
          reconciliationReason: 'AMOUNT_MISMATCH',
          error: `Payment amount in paise (${incomingAmountPaise}) does not match stored order expected amount (${orderData.expectedAmountPaise})`
        });
        if (updateRes.fencedOff) {
          return res.status(409).json({ error: 'Worker was fenced off.' });
        }
        return res.status(400).json({
          error: 'Payment amount mismatch between webhook payload and stored order.'
        });
      }

      // Validation D: Payment Currency must match stored currency exactly
      const expectedCurrency = orderData.currency || 'INR';
      if (incomingCurrency !== undefined && incomingCurrency !== expectedCurrency) {
        const updateRes = await fencedUpdateEvent({
          status: 'FAILED',
          requiresReconciliation: true,
          reconciliationReason: 'CURRENCY_MISMATCH',
          error: `Payment currency (${incomingCurrency}) does not match stored order currency (${expectedCurrency})`
        });
        if (updateRes.fencedOff) {
          return res.status(409).json({ error: 'Worker was fenced off.' });
        }
        return res.status(400).json({
          error: 'Payment currency mismatch between webhook payload and stored order.'
        });
      }

      // Validation E: Already paid / confirmed (idempotency check & out-of-order protection)
      if (orderData.paymentStatus === 'PAID' || orderData.status === 'CONFIRMED') {
        if (eventType === 'order.paid' || eventType === 'payment.captured') {
          const updateRes = await fencedUpdateEvent({
            status: 'COMPLETED',
            completedAt: new Date().toISOString(),
            note: 'Order was already confirmed and paid.'
          });
          if (updateRes.fencedOff) {
            return res.status(409).json({ error: 'Worker was fenced off.' });
          }
          return res.status(200).json({ status: 'already_paid', eventId, orderNumber: orderData.orderNumber });
        } else if (eventType === 'payment.failed') {
          const updateRes = await fencedUpdateEvent({
            status: 'COMPLETED',
            completedAt: new Date().toISOString(),
            note: 'Ignored payment.failed for already paid order'
          });
          if (updateRes.fencedOff) {
            return res.status(409).json({ error: 'Worker was fenced off.' });
          }
          return res.status(200).json({
            status: 'ignored_delayed_failure',
            eventId,
            orderNumber: orderData.orderNumber
          });
        }
      }

      // 5. ATOMIC FENCED STATE TRANSITION (Fix B)
      // Enforces lease generation, order state, reservation state, and inventory mutations in ONE transaction
      const eventDocRef = doc(db, 'razorpayEvents', eventId);

      await runTestHook('webhook.beforeTransition', { eventId, leaseGeneration: workerLeaseGeneration });

      let transitionResult: any;
      try {
      transitionResult = await runTransaction(db, async (transaction) => {
        // Authoritative Fencing Check inside transaction:
        const curEventSnap = await transaction.get(eventDocRef);
        if (!curEventSnap.exists()) {
          throw new Error('WORKER_FENCED_OFF: Event document does not exist.');
        }
        const curEventData = curEventSnap.data();
        if (
          curEventData.leaseGeneration !== workerLeaseGeneration ||
          curEventData.leaseToken !== workerLeaseToken ||
          curEventData.status !== 'PROCESSING'
        ) {
          throw new Error('WORKER_FENCED_OFF: Lease reclaimed by newer worker generation.');
        }

        const curOrderSnap = await transaction.get(orderDocRef);
        if (!curOrderSnap.exists()) {
          throw new Error('ORDER_NOT_FOUND');
        }
        const curOrderData = curOrderSnap.data() as any;

        if (eventType === 'order.paid' || eventType === 'payment.captured') {
          if (curOrderData.status === 'FAILED' || curOrderData.status === 'CANCELLED') {
            throw new Error('ORDER_TERMINAL_STATE');
          }
          if (curOrderData.paymentStatus === 'PAID' || curOrderData.status === 'CONFIRMED') {
            transaction.update(eventDocRef, {
              status: 'COMPLETED',
              completedAt: new Date().toISOString(),
              note: 'Order already confirmed by concurrent transition.'
            });
            return { outcome: 'already_paid' };
          }

          // Late payment for an order the abandoned-order sweeper already EXPIRED (its stock was
          // released). Never drop it: record the payment and hold the order for manual
          // fulfil-or-refund. Inventory is not touched.
          if (curOrderData.status === 'EXPIRED') {
            transaction.update(orderDocRef, {
              paymentStatus: 'PAID',
              status: 'RECONCILIATION_REQUIRED',
              reconciliationReason: 'PAID_AFTER_EXPIRY',
              razorpayPaymentId: rzpPaymentId || curOrderData.razorpayPaymentId || null,
              paidAfterExpiryAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            });
            transaction.update(eventDocRef, {
              status: 'COMPLETED',
              completedAt: new Date().toISOString(),
              completedByGeneration: workerLeaseGeneration,
              note: 'Payment arrived after the order expired; order held for reconciliation.'
            });
            return { outcome: 'paid_after_expiry' };
          }

          // Consume inventory reservation atomically inside this transaction
          const resId = curOrderData.reservationId || curOrderData.reservationToken;
          if (resId) {
            const resRef = doc(db, 'inventoryReservations', resId);
            const resSnap = await transaction.get(resRef);
            if (!resSnap.exists()) {
              throw new Error(`RESERVATION_MISSING: Reservation ${resId} not found.`);
            }
            const resData = resSnap.data() as any;
            if (resData.status === 'RELEASED') {
              throw new Error('CANNOT_CONSUME_RELEASED_RESERVATION');
            }
            if (resData.status === 'RESERVED') {
              const invUpdates: { ref: any; newReserved: number }[] = [];
              for (const item of resData.items || []) {
                const invRef = doc(db, 'inventory', item.productId);
                const invSnap = await transaction.get(invRef);
                if (!invSnap.exists()) {
                  throw new Error(`MISSING_INVENTORY_DOC: Product ${item.productId} inventory missing.`);
                }
                const invData = invSnap.data() as any;
                const currentReserved = invData.reservedQuantity ?? 0;
                if (currentReserved < item.quantity) {
                  throw new Error(`INCONSISTENT_RESERVED_QUANTITY for product ${item.productId}`);
                }
                invUpdates.push({
                  ref: invRef,
                  newReserved: currentReserved - item.quantity
                });
              }

              for (const u of invUpdates) {
                transaction.update(u.ref, {
                  reservedQuantity: u.newReserved,
                  updatedAt: new Date().toISOString()
                });
              }

              transaction.update(resRef, {
                status: 'CONSUMED',
                consumedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              });
            }
          }

          // Mark order paid and confirmed
          transaction.update(orderDocRef, {
            paymentStatus: 'PAID',
            status: 'CONFIRMED',
            razorpayPaymentId: rzpPaymentId || curOrderData.razorpayPaymentId || null,
            verifiedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          });

          // Mark webhook event completed with lease generation signature
          transaction.update(eventDocRef, {
            status: 'COMPLETED',
            completedAt: new Date().toISOString(),
            completedByGeneration: workerLeaseGeneration
          });

          return { outcome: 'confirmed' };
        } else if (eventType === 'payment.failed') {
          if (curOrderData.paymentStatus === 'PAID' || curOrderData.status === 'CONFIRMED') {
            transaction.update(eventDocRef, {
              status: 'COMPLETED',
              completedAt: new Date().toISOString(),
              note: 'Ignored payment.failed for already confirmed order'
            });
            return { outcome: 'ignored_delayed_failure' };
          }
          if (curOrderData.status === 'EXPIRED') {
            transaction.update(eventDocRef, {
              status: 'COMPLETED',
              completedAt: new Date().toISOString(),
              note: 'Ignored payment.failed for an expired order (stock already released).'
            });
            return { outcome: 'already_expired' };
          }

          // Release inventory reservation atomically inside this transaction
          const resId = curOrderData.reservationId || curOrderData.reservationToken;
          if (resId) {
            const resRef = doc(db, 'inventoryReservations', resId);
            const resSnap = await transaction.get(resRef);
            if (!resSnap.exists()) {
              throw new Error(`RESERVATION_MISSING: Reservation ${resId} not found.`);
            }
            const resData = resSnap.data() as any;
            if (resData.status === 'CONSUMED') {
              throw new Error('CANNOT_RELEASE_CONSUMED_RESERVATION');
            }
            if (resData.status === 'RESERVED') {
              const invUpdates: { ref: any; newAvail: number; newReserved: number }[] = [];
              for (const item of resData.items || []) {
                const invRef = doc(db, 'inventory', item.productId);
                const invSnap = await transaction.get(invRef);
                if (!invSnap.exists()) {
                  throw new Error(`MISSING_INVENTORY_DOC: Product ${item.productId} inventory missing.`);
                }
                const invData = invSnap.data() as any;
                const currentAvail = invData.availableQuantity ?? invData.quantity ?? 0;
                const currentReserved = invData.reservedQuantity ?? 0;
                if (currentReserved < item.quantity) {
                  throw new Error(`INCONSISTENT_RESERVED_QUANTITY for product ${item.productId}`);
                }
                invUpdates.push({
                  ref: invRef,
                  newAvail: currentAvail + item.quantity,
                  newReserved: currentReserved - item.quantity
                });
              }

              for (const u of invUpdates) {
                transaction.update(u.ref, {
                  availableQuantity: u.newAvail,
                  reservedQuantity: u.newReserved,
                  inStock: u.newAvail > 0,
                  status: u.newAvail > 0 ? 'in_stock' : 'out_of_stock',
                  updatedAt: new Date().toISOString()
                });
              }

              transaction.update(resRef, {
                status: 'RELEASED',
                releasedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              });
            }
          }

          // Mark order failed & cancelled
          transaction.update(orderDocRef, {
            paymentStatus: 'FAILED',
            status: 'CANCELLED',
            updatedAt: new Date().toISOString()
          });

          // Mark webhook event completed with lease generation signature
          transaction.update(eventDocRef, {
            status: 'COMPLETED',
            completedAt: new Date().toISOString(),
            completedByGeneration: workerLeaseGeneration
          });

          return { outcome: 'cancelled' };
        }
      });
      } catch (transitionErr: any) {
        const msg: string = transitionErr?.message || '';
        // Business-state conflicts are not retryable: record them for reconciliation (fenced)
        // instead of leaving the event PROCESSING forever.
        const businessError = /^(ORDER_TERMINAL_STATE|ORDER_NOT_FOUND|RESERVATION_MISSING|CANNOT_CONSUME_RELEASED_RESERVATION|CANNOT_RELEASE_CONSUMED_RESERVATION|MISSING_INVENTORY_DOC|INCONSISTENT_RESERVED_QUANTITY)/.exec(msg);
        if (businessError) {
          const updateRes = await fencedUpdateEvent({
            status: 'FAILED',
            requiresReconciliation: true,
            reconciliationReason: businessError[1],
            error: msg
          });
          if (updateRes.fencedOff) {
            return res.status(409).json({ error: 'Worker was fenced off.' });
          }
          if (updateRes.success) {
            return res.status(422).json({
              error: 'Webhook conflicts with stored order/inventory state. Preserved for reconciliation.',
              reason: businessError[1]
            });
          }
        }
        throw transitionErr;
      }

      if (transitionResult?.outcome === 'confirmed' && orderDocRef) void afterOrderPlaced(orderDocRef.id);

      return res.status(200).json({
        status: 'success',
        eventId,
        outcome: transitionResult?.outcome,
        orderId: rzpOrderId,
        amount: incomingAmountPaise,
        currency: incomingCurrency
      });
    } catch (durableErr: any) {
      console.error('Durable webhook transition error:', durableErr);

      if (durableErr?.message?.includes('WORKER_FENCED_OFF')) {
        return res.status(409).json({
          error: 'Worker was fenced off. Event lease was reclaimed by a newer generation worker.'
        });
      }

      // FAIL CLOSED: Return 500 so provider retries when storage is available
      return res.status(500).json({
        error: 'Durable storage unavailable to complete webhook transition safely. Please retry.'
      });
    }
  } catch (err: any) {
    console.error('Webhook processing exception:', err);
    return res.status(500).json({ error: 'Webhook processing error.' });
  }
});

/**
 * Newsletter ("Join the Ritual"). Stored server-side only (clients cannot read or write the
 * collection). Idempotent per email: re-subscribing changes nothing.
 */
/**
 * Order-confirmed page data. Needs the order's view token (header X-Order-Token), returned once by
 * /api/orders/create. Unknown order and wrong token both answer 404.
 */
app.get('/api/orders/:orderNumber/view', limits.orderView, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const summary = await getOrderForViewer(req.params.orderNumber, req.headers['x-order-token']);
    if (!summary) return res.status(404).json({ error: 'Order not found.' });
    return res.json(summary);
  } catch (e) {
    console.error('Order view error:', e);
    return res.status(503).json({ error: 'Could not load the order right now.' });
  }
});

/**
 * AI gift guide (Gifting page). Grounded on active, priced, in-stock Firestore products only;
 * deterministic keyword match without GEMINI_API_KEY. Rate-limited; input capped.
 */
app.post('/api/gift-guide', limits.giftGuide, async (req: Request, res: Response) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message) return res.status(400).json({ error: 'Tell us a little about who the gift is for.' });
  if (message.length > GIFT_GUIDE_MAX_INPUT) return res.status(400).json({ error: `Please keep it under ${GIFT_GUIDE_MAX_INPUT} characters.` });
  let catalog: Record<string, any>;
  try {
    catalog = await getActiveCatalog();
  } catch {
    return res.status(503).json(CATALOG_UNAVAILABLE);
  }
  return res.json(await suggestGifts(message, catalog));
});

// ---------------------------------------------------------------- Phase 4I: Shiprocket
/** Admin ID token → uid, or an HTTP error already sent. */
async function requireAdmin(req: Request, res: Response): Promise<string | null> {
  const authz = String(req.headers.authorization || '');
  if (!authz.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }
  try {
    const uid = (await getAdminAuth(getAdminApp()).verifyIdToken(authz.slice(7))).uid;
    const profile = await getAdminDb().collection('customers').doc(uid).get();
    if (profile.data()?.role !== 'admin') {
      res.status(403).json({ error: 'Admin role required.' });
      return null;
    }
    return uid;
  } catch {
    res.status(401).json({ error: 'Invalid or expired sign-in token.' });
    return null;
  }
}

const ORDER_NO = /^TCF-\d{6}$/;
const shippingLimit = rateLimit({ name: 'shippingEstimate', windowMs: 60_000, max: 20 });

/** Whether delivery estimates are switched on (Shiprocket connected). No secrets, no network. */
app.get('/api/shipping/status', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ configured: !!shiprocketDeps() });
});

/** Cart/checkout pincode box: "Delivers by <date>" and whether COD is possible. */
app.post('/api/shipping/estimate', shippingLimit, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const pincode = String(req.body?.pincode || '').trim();
  if (!/^[1-9]\d{5}$/.test(pincode)) return res.status(400).json({ error: 'Enter a 6-digit pincode.' });
  const deps = shiprocketDeps();
  if (!deps) return res.json({ configured: false });
  const grams = Number(req.body?.weightGrams);
  const weightKg = Number.isFinite(grams) && grams > 0 ? Math.min(30, Math.max(0.1, (grams + 150) / 1000)) : 0.5;
  try {
    const est = await checkServiceability(deps, await getShipLocations(), pincode, Math.round(weightKg * 100) / 100, req.body?.cod === true);
    return res.json({ configured: true, ...est });
  } catch (e: any) {
    console.error('Shipping estimate failed:', e?.message || e);
    return res.status(503).json({ error: 'Delivery estimate is unavailable right now.' });
  }
});

app.post('/api/admin/orders/:orderNumber/ship', async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;
  if (!ORDER_NO.test(req.params.orderNumber)) return res.status(404).json({ error: 'Order not found.' });
  try {
    const pickup = typeof req.body?.pickupLocation === 'string' ? req.body.pickupLocation : null;
    const r = await shipOrder(req.params.orderNumber, shiprocketDeps(), pickup);
    return r.ok ? res.json(r) : res.status(r.status).json({ error: r.error });
  } catch (e: any) {
    console.error('Ship error:', e?.message || e);
    return res.status(502).json({ error: String(e?.message || 'Shiprocket request failed.').slice(0, 300) });
  }
});

app.post('/api/admin/orders/:orderNumber/pickup', async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;
  if (!ORDER_NO.test(req.params.orderNumber)) return res.status(404).json({ error: 'Order not found.' });
  try {
    const r = await switchPickup(req.params.orderNumber, String(req.body?.pickupLocation || ''), shiprocketDeps());
    return r.ok ? res.json(r) : res.status(r.status).json({ error: r.error });
  } catch (e: any) {
    return res.status(502).json({ error: String(e?.message || 'Shiprocket request failed.').slice(0, 300) });
  }
});

app.post('/api/admin/orders/:orderNumber/ship-cancel', async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;
  if (!ORDER_NO.test(req.params.orderNumber)) return res.status(404).json({ error: 'Order not found.' });
  try {
    const r = await cancelShiprocketOrder(req.params.orderNumber, shiprocketDeps());
    return r.ok ? res.json(r) : res.status(r.status).json({ error: r.error });
  } catch (e: any) {
    return res.status(502).json({ error: String(e?.message || 'Shiprocket request failed.').slice(0, 300) });
  }
});

/** Admin: active/inactive pickup locations for the order page's location picker. */
app.get('/api/admin/shipping/locations', async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;
  return res.json({ configured: !!shiprocketDeps(), locations: await getShipLocations() });
});

/**
 * Courier status webhook (the URL must not contain "shiprocket", "sr" or "kr"). The x-api-key
 * header must equal SHIPROCKET_WEBHOOK_TOKEN (constant-time). Always answers 200 so the panel
 * does not disable the hook; a bad token changes nothing.
 */
app.post('/api/hooks/parcel-status', async (req: Request, res: Response) => {
  const expected = process.env.SHIPROCKET_WEBHOOK_TOKEN || null;
  if (!tokenMatches(req.headers['x-api-key'], expected)) return res.status(200).json({ ok: true });
  const r = await applyParcelEvent(req.body || {});
  return res.status(200).json({ ok: true, applied: r.applied });
});

/**
 * Admin saves (or clears) an order's tracking link. The first time a link is saved, the customer
 * gets one "your order has shipped" email (if a mail provider is configured). Admin ID token only.
 */
app.post('/api/admin/orders/:orderNumber/tracking', async (req: Request, res: Response) => {
  const authz = String(req.headers.authorization || '');
  if (!authz.startsWith('Bearer ')) return res.status(401).json({ error: 'Authentication required.' });
  let uid: string;
  try {
    uid = (await getAdminAuth(getAdminApp()).verifyIdToken(authz.slice(7))).uid;
  } catch {
    return res.status(401).json({ error: 'Invalid or expired sign-in token.' });
  }
  try {
    const profile = await getAdminDb().collection('customers').doc(uid).get();
    if (profile.data()?.role !== 'admin') return res.status(403).json({ error: 'Admin role required.' });
    const r = await setTrackingAndNotify(req.params.orderNumber, req.body?.trackingUrl);
    if (!r.ok) return res.status(r.status).json({ error: r.error });
    return res.json(r);
  } catch (e) {
    console.error('Tracking update error:', e);
    return res.status(503).json({ error: 'Could not save the tracking link.' });
  }
});

/** Help & Support order tracking: order number AND checkout phone must match (404 otherwise). */
app.post('/api/orders/lookup', limits.orderLookup, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const found = await lookupOrder(req.body?.orderNumber, req.body?.phone);
    if (!found) return res.status(404).json({ error: 'We could not find an order with that number and phone.' });
    return res.json(found);
  } catch (e) {
    console.error('Order lookup error:', e);
    return res.status(503).json({ error: 'Order tracking is unavailable right now. Please try again shortly.' });
  }
});

/** Call-back / damaged-item requests. `withPhoto: true` returns a one-time upload ticket. */
app.post('/api/support', limits.support, async (req: Request, res: Response) => {
  const v = validateSupport(req.body);
  if (!v.ok) return res.status(400).json({ error: v.error });
  try {
    const r = await createSupportRequest(v.value);
    void notifySupport(r.id, v.value);
    return res.json({ ok: true, ...r });
  } catch (e) {
    console.error('Support request error:', e);
    return res.status(503).json({ error: 'We could not send your request right now. Please try again shortly.' });
  }
});

/** The photo for a pending support request (raw image body, X-Upload-Ticket header). */
app.post(
  '/api/support/:id/photo',
  limits.supportPhoto,
  express.raw({ type: () => true, limit: MAX_PHOTO_BYTES + 1 }),
  async (req: Request, res: Response) => {
    try {
      const r = await attachSupportPhoto(req.params.id, req.headers['x-upload-ticket'], req.headers['content-type'], req.body);
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      return res.json({ ok: true });
    } catch (e) {
      console.error('Support photo error:', e);
      return res.status(503).json({ error: 'We could not save the photo right now.' });
    }
  }
);

app.post('/api/newsletter', limits.newsletter, async (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  try {
    await subscribe(email);
    return res.json({ subscribed: true });
  } catch (err) {
    console.error('Newsletter sign-up failed:', err);
    return res.status(503).json({ error: 'Sign-up is unavailable right now. Please try again later.' });
  }
});

/**
 * Signed unsubscribe link (GET from the email; POST = the mail app's one-click button). Acts, then
 * redirects to the same page with ?status= so the token leaves the address bar.
 */
app.all('/unsubscribe', limits.unsubscribe, async (req: Request, res: Response, next) => {
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.method !== 'GET' && req.method !== 'POST') return next();
  if (req.method === 'GET' && req.query.t === undefined) return next(); // the page itself
  let status: 'done' | 'invalid' | 'error';
  try {
    status = await unsubscribe(req.query.t);
  } catch (err) {
    console.error('Newsletter unsubscribe failed:', err);
    status = 'error';
  }
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'POST') return res.status(status === 'done' ? 200 : status === 'invalid' ? 400 : 503).json({ status });
  return res.redirect(303, `/unsubscribe?status=${status}`);
});

/** Resend contact events (a broadcast's own unsubscribe link). Off unless RESEND_WEBHOOK_SECRET is set. */
app.post('/api/hooks/resend', async (req: Request, res: Response) => {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ error: 'Not configured.' });
  if (!verifyResendWebhook((req as any).rawBody, req.headers, secret)) return res.status(401).json({ error: 'Invalid signature.' });
  try {
    return res.json({ ok: true, applied: await applyResendEvent(req.body) });
  } catch (err) {
    console.error('Resend webhook failed:', err);
    return res.status(500).json({ error: 'Please retry.' }); // Resend sends it again
  }
});

/** Admin → Subscribers. The collection is closed to every browser by the Firestore rules. */
app.get('/api/admin/newsletter/subscribers', async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    return res.json({ subscribers: await listSubscribers() });
  } catch (err) {
    console.error('Subscriber list failed:', err);
    return res.status(503).json({ error: 'Could not load subscribers right now.' });
  }
});

/**
 * Maintenance: release stale inventory reservations that never became an order.
 * Auth (either):
 *  - `X-Maintenance-Key: <MAINTENANCE_SECRET>` (for Cloud Scheduler / cron), or
 *  - `Authorization: Bearer <Firebase ID token>` of a user whose customers/{uid}.role is 'admin'.
 * Body (optional): { "maxAgeMinutes": number } (never below 15).
 */
async function isMaintenanceAuthorized(req: Request): Promise<{ ok: boolean; status: number; error?: string }> {
  const secret = process.env.MAINTENANCE_SECRET;
  const key = req.headers['x-maintenance-key'];
  if (typeof key === 'string' && key) {
    if (!secret || secret.length < 16) return { ok: false, status: 503, error: 'Maintenance key auth is not configured.' };
    const a = Buffer.from(key);
    const b = Buffer.from(secret);
    return a.length === b.length && crypto.timingSafeEqual(a, b)
      ? { ok: true, status: 200 }
      : { ok: false, status: 403, error: 'Invalid maintenance key.' };
  }
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    try {
      const decoded = await getAdminAuth(getAdminApp()).verifyIdToken(auth.slice(7));
      const profile = await getAdminDb().collection('customers').doc(decoded.uid).get();
      return profile.exists && profile.data()?.role === 'admin'
        ? { ok: true, status: 200 }
        : { ok: false, status: 403, error: 'Admin role required.' };
    } catch {
      return { ok: false, status: 401, error: 'Invalid or expired sign-in token.' };
    }
  }
  return { ok: false, status: 401, error: 'Authentication required.' };
}

app.post('/api/admin/maintenance/expire-reservations', async (req: Request, res: Response) => {
  const authz = await isMaintenanceAuthorized(req);
  if (!authz.ok) return res.status(authz.status).json({ error: authz.error });
  try {
    // 1. Abandoned PAYMENT_PENDING orders (checks Razorpay first; expires order + releases stock)
    const orderMaxAgeMinutes = resolveOrderMaxAgeMinutes(req.body?.orderMaxAgeMinutes);
    const abandonedOrders = await expireAbandonedOrders({ maxAgeMinutes: orderMaxAgeMinutes });
    // 2. Reservations that never became an order
    const maxAgeMinutes = resolveMaxAgeMinutes(req.body?.maxAgeMinutes);
    const report = await expireStaleReservations({ maxAgeMinutes });
    return res.json({ maxAgeMinutes, ...report, abandonedOrders: { maxAgeMinutes: orderMaxAgeMinutes, ...abandonedOrders } });
  } catch (err: any) {
    console.error('Maintenance sweep failed:', err);
    return res.status(500).json({ error: 'Maintenance sweep failed; each order/reservation is all-or-nothing. Safe to retry.' });
  }
});

/**
 * Every secret is optional (staging can run with none). Log which features are off so a missing
 * Secret Manager mapping is obvious in Cloud Run logs. Never logs secret values.
 */
export function featureStatus(env: NodeJS.ProcessEnv = process.env): { feature: string; on: boolean; whenOff: string }[] {
  return [
    {
      feature: 'Razorpay payments (RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET)',
      on: Boolean((env.RAZORPAY_KEY_ID || env.VITE_RAZORPAY_KEY_ID) && env.RAZORPAY_KEY_SECRET),
      whenOff: 'online payment, payment verification and the abandoned-order Razorpay check are disabled'
    },
    {
      feature: 'Razorpay webhook (RAZORPAY_WEBHOOK_SECRET)',
      on: Boolean(env.RAZORPAY_WEBHOOK_SECRET),
      whenOff: 'webhooks are rejected with 503'
    },
    {
      feature: 'Gemini AI (GEMINI_API_KEY)',
      on: Boolean(env.GEMINI_API_KEY),
      whenOff: 'the gift guide uses its deterministic keyword match'
    },
    {
      feature: 'Maintenance key (MAINTENANCE_SECRET)',
      on: Boolean(env.MAINTENANCE_SECRET && env.MAINTENANCE_SECRET.length >= 16),
      whenOff: 'Cloud Scheduler cannot call the maintenance sweep (admin sign-in still can)'
    },
    {
      feature: 'Real checkout (CHECKOUT_ENABLED=true)',
      on: env.CHECKOUT_ENABLED === 'true',
      whenOff: 'checkout readiness reports DISABLED and /api/orders/create refuses orders'
    },
    {
      feature: 'Order emails (MAIL_PROVIDER=resend + RESEND_API_KEY + MAIL_FROM)',
      on: env.MAIL_PROVIDER === 'resend' && Boolean(env.RESEND_API_KEY && env.MAIL_FROM),
      whenOff: 'confirmation emails are logged and skipped'
    },
    {
      feature: 'Newsletter audience (RESEND_API_KEY + RESEND_AUDIENCE_ID)',
      on: Boolean(env.RESEND_API_KEY && env.RESEND_AUDIENCE_ID),
      whenOff: 'sign-ups are saved in Firestore only'
    },
    {
      feature: 'Newsletter welcome email and unsubscribe links (NEWSLETTER_SECRET)',
      on: Boolean(env.NEWSLETTER_SECRET && env.NEWSLETTER_SECRET.length >= 16),
      whenOff: 'no welcome email is sent'
    }
  ];
}

function logFeatureStatus() {
  for (const f of featureStatus()) {
    console.log(`[startup] ${f.on ? 'ON ' : 'OFF'} ${f.feature}${f.on ? '' : ` -> ${f.whenOff}`}`);
  }
}

// Phase 4K-2: after an admin photo change, make the fixed sizes of the product's new photos
// (firebase-admin + sharp; see src/server/productImageSync.ts) and refresh the storefront snapshot.
// Writes only the product's imageSets. Photos not in the store bucket are left as plain URLs.
app.post('/api/admin/products/:id/image-sets', async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;
  const id = String(req.params.id || '');
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return res.status(400).json({ error: 'Invalid product id.' });
  try {
    const r = await syncProductImageSets(getAdminDb(), getAdminBucket(), id, { apply: true, sizesBucket: getSizesBucket() });
    if (r.changed) invalidateSiteSnapshot();
    return res.json({ ok: r.failed.length === 0, added: r.added.length, uploaded: r.uploaded, dropped: r.dropped, failed: r.failed });
  } catch (e: any) {
    console.error(`image-sets for ${id} failed:`, e);
    return res.status(503).json({ error: 'Could not make the photo sizes right now; images:backfill can do it later.' });
  }
});

// Phase 4H3: admin product/page/settings writes go straight to Firestore from the dashboard, which
// then calls this so server-rendered pages stop using the cached snapshot (60 s otherwise).
app.post('/api/admin/storefront-cache/invalidate', async (req: Request, res: Response) => {
  const authz = String(req.headers.authorization || '');
  if (!authz.startsWith('Bearer ')) return res.status(401).json({ error: 'Authentication required.' });
  let uid: string;
  try {
    uid = (await getAdminAuth(getAdminApp()).verifyIdToken(authz.slice(7))).uid;
  } catch {
    return res.status(401).json({ error: 'Invalid or expired sign-in token.' });
  }
  try {
    const profile = await getAdminDb().collection('customers').doc(uid).get();
    if (profile.data()?.role !== 'admin') return res.status(403).json({ error: 'Admin role required.' });
    invalidateSiteSnapshot();
    return res.json({ ok: true });
  } catch (e) {
    console.error('Storefront cache invalidation error:', e);
    return res.status(503).json({ error: 'Could not refresh the storefront cache.' });
  }
});

// Unknown API paths are JSON 404s, never the storefront.
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Not found.' });
});

async function startServer() {
  logFeatureStatus();
  if (process.env.NODE_ENV === 'production') {
    // Built storefront (vite build). Resolved from the working directory so it works both from
    // source (tsx server.ts) and from the bundled server (dist-server/server.js) in the container.
    const staticDir = process.env.STATIC_DIR || path.resolve(process.cwd(), 'dist');
    const template = fs.readFileSync(path.resolve(staticDir, 'index.html'), 'utf8');
    // Phase 4H2/4H3: hashed backdrops (first-screen preload), fonts and page chunks from the
    // Vite manifest. A missing manifest only turns those hints off.
    const assets: ShellAssets = {};
    try {
      const manifest = JSON.parse(fs.readFileSync(path.resolve(staticDir, '.vite', 'manifest.json'), 'utf8'));
      assets.backdrops = backdropSrcsets(manifest);
      assets.fonts = preloadFonts(manifest);
      assets.routeChunks = routeChunks(manifest);
    } catch {
      console.warn('No Vite manifest: backdrop, font and page-chunk preloads are off.');
    }
    // Critical CSS: the storefront's one stylesheet is inlined so the first paint needs no extra request.
    assets.css = [...template.matchAll(/<link rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"[^>]*>/g)].map((m) => ({
      href: m[1],
      text: fs.readFileSync(path.resolve(staticDir, '.' + m[1]), 'utf8')
    }));
    // Server renderer built by `vite build --ssr` (dist-ssr/entry-server.js).
    const ssrEntry = process.env.SSR_ENTRY || path.resolve(process.cwd(), 'dist-ssr', 'entry-server.js');
    let render: RenderFn;
    try {
      render = (await import(pathToFileURL(ssrEntry).href)).render;
    } catch (e) {
      console.error(`Server renderer missing (${ssrEntry}); pages render in the browser only.`, e);
      render = () => Promise.reject(new Error('No server renderer'));
    }
    // Gzip text responses; Vite's hashed /assets/* never change, so they cache for a year.
    app.use(compression());
    app.use('/assets', express.static(path.resolve(staticDir, 'assets'), { index: false, maxAge: '1y', immutable: true }));
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }));
    // Every non-API GET: server-rendered public pages, the client shell for the rest (404 status if unknown).
    app.get('*', createStorefrontHandler({ template, render, assets, publicOrigin }));
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return app.listen(PORT, () => {
    console.log(`The Calm Flame server listening on port ${PORT}`);
  });
}

// Only launch listening server if not running in a test suite runner
if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
  startServer();
}

export { app, startServer };
