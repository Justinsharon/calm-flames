# The Calm Flame — project guide for Claude Code

Luxury handcrafted aromatherapy candle store (India, INR). React 19 + Vite 8 + Tailwind 4 frontend,
Express server (`server.ts`), Firebase (Firestore, Auth, Storage), Razorpay payments, Gemini AI features.
Target hosting: Google Cloud Run (same Google project as Firebase).

## Hard rules
- **Never hard-code prices or product images.** Firestore `products` is the single source of truth.
  The storefront reads it, the server prices checkout from it, the admin dashboard edits it.
- **Never invent retail prices** (or shipping/COD/box prices in `settings/store`). The owner enters them in Firebase. Unpriced products (`price: 0`,
  `priceStatus: 'missing'`) must not be purchasable.
- **Checkout stays disabled** (`/api/checkout/readiness` → `checkoutEnabled: false`) until Phase 4.
- **No secrets in code or git.** Razorpay, Gemini and service-account credentials come from env vars only.
- Do not redesign the UI or change branding unless asked.
- After every change run: `npm run lint && npm test && npm run build`. Report honestly which tests use
  mocks vs the Firestore emulator.
- Commit in small, described steps. Do not push to `main` without the owner asking.

## Known critical issues (audit, Nov 2026)
1. ~~`npm install` fails (esbuild vs Vite 8).~~ Fixed in Phase 1 (`esbuild ^0.27`; Dockerfile uses `npm ci`).
2. ~~Server uses the client Firebase SDK.~~ Fixed in Phase 1 (`src/server/firestoreAdmin.ts`, firebase-admin + ADC).
3. ~~Storefront reads static product data.~~ Fixed in Phase 3 (`CatalogContext`, realtime Firestore).
4. ~~Server validates prices against the static catalogue.~~ Fixed in Phase 3 (`src/server/catalogService.ts`).
5. ~~Product images bundled; admin cannot upload photos.~~ Fixed in Phase 3 (Storage + admin upload).
   One image stays bundled as the decorative home hero (`src/data/siteContent.ts`).
6. 33 of 37 products unpriced (owner to fill in Firebase). Phase 4G: the launch pack prices 24 of 28 products;
   the 4 bouquets launch as "Price coming soon" (owner decision).
7. ~~`App.tsx` seeds the catalogue on every visitor load.~~ Fixed in Phase 3 (`scripts/migrate-catalog.ts`).
8. ~~Phase 1.2.2 gaps (payment.failed amount/currency, orphan mapping, unfenced fallback writes).~~ Fixed in
   Phase 2; re-verified in Phase 4f: missing amount/currency → Razorpay API check or reconciliation
   (`server.ts` webhook), `recordOrphanMapping` is transactional and never overwrites, all failure writes go
   through `failAttemptFenced`, no client-SDK `updateDoc` left in `server.ts`. Tests:
   `payments_concurrency.emulator.test.ts` (gap 1, orphan mapping, fencing).
9. ~~Tests hit live Firestore; concurrency tests asserted validation only.~~ Fixed in Phase 1/2: unit tests run with
   `FIRESTORE_DISABLED=1` (no network); emulator suites assert final order/event/inventory state.
10. ~~Admin email hard-coded.~~ Fixed in Phase 3: role from `customers/{uid}.role` (+ `admin` claim for Storage).
11. ~~`/api/payments/verify` writes order status without the claim check.~~ Fixed in Phase 3b
    (`src/server/orderTransitions.ts`: one transaction re-checks order state + creation claim).
12. ~~Stale reservations never expire.~~ Fixed in Phase 3b (`src/server/reservationExpiry.ts`;
    `POST /api/admin/maintenance/expire-reservations` or `npm run expire-reservations`).
    **Phase 4:** schedule it (Cloud Scheduler, see `docs/reservation-expiry.md`).
    Phase 3c: the same sweep expires abandoned Razorpay `PAYMENT_PENDING` orders (`src/server/orderExpiry.ts`)
    after checking Razorpay; late payments on `EXPIRED` orders go to `RECONCILIATION_REQUIRED` (`PAID_AFTER_EXPIRY`).

## Phases
- **Phase 1 — Foundations:** fix npm install; migrate server to firebase-admin; add Firestore emulator
  test setup (`firebase.json`, `npm run test:emulator`); fix the 6 failing tests.
- **Phase 2 — Payment hardening (1.2.2):** close the four gaps in issue 8; add emulator-backed concurrency
  tests that assert final order/event/inventory state.
- **Phase 3 — Live catalogue:** storefront + server read products from Firestore; images in Firebase Storage
  (URL stored on product doc); admin dashboard can edit price/stock/photo; one-time migration script
  `scripts/migrate-catalog.ts`; remove seeding from `App.tsx`; admin role from Firestore.
- **Phase 3b/3c (done):** fenced payment verify, stale-reservation sweeper, abandoned-payment expiry.
- **Phase 4a — Hosting + data model (done on `phase-4a-hosting-data`):** Dockerfile + Cloud Run staging
  (`docs/deploy.md`, service `calm-flames-staging`, asia-south1, secrets from Secret Manager, all optional);
  product fields v2 (collection, scentFamily slug, notes, burnTimeHours, weightGrams, sizeCm, ingredients,
  description, images[], tags, occasions, boxEligible, mrp); taxonomy docs `collections/`, `scentFamilies/`,
  `occasions/`; `settings/store` (no defaults: unset = feature hidden; shipping unset = no totals);
  admin editors; `scripts/import-catalog.ts`.
- **Phase 4B — Design pages (on `phase-4b-design-pages`):** new storefront from `docs/design/` with real URLs
  (`src/lib/routes.ts`, react-router; server serves index.html with per-URL title/meta, 404s unknown paths).
  Home, Collection, Product, Scent, Gifting, Journal, Info, Support, 404. Content (journal, info pages, FAQ,
  contact, care) lives in Firestore `pages` (Admin → Pages & Journal; only published docs are public).
- **Phase 4C — Cart, box, checkout (on `phase-4c-cart-box-checkout`):** `/cart`, `/build-a-box` (hidden until
  `settings/store.buildABox`), `/checkout` ('Opening soon' unless `CHECKOUT_ENABLED=true` and readiness passes),
  `/order/:id/confirmed` (needs the view token from order creation). One server quote (`src/server/quote.ts`)
  prices products and boxes; coupons in Firestore `coupons/` (admin-only, `npm run migrate:coupons` adds the old
  two INACTIVE); `/api/orders/create` refuses orders unless `CHECKOUT_ENABLED=true`. Confirmation email:
  `MAIL_PROVIDER=resend` + `RESEND_API_KEY` + `MAIL_FROM` (unset = log and skip). Local previews can point the
  storefront at the emulator with `VITE_FIRESTORE_EMULATOR_HOST`.
- **Phase 4D — Accounts, gift guide, support (on `phase-4d-accounts-guide-support`):** Google-only sign-in
  (`/sign-in` + modal), `/account` (Favourites in `customers/{uid}/wishlist`, Orders by `customerId`, saved
  `addresses`), checkout prefill + ID token links orders to accounts. Gift guide `POST /api/gift-guide` (Gemini
  over active/priced/in-stock products only; keyword fallback without `GEMINI_API_KEY`). Help & Support:
  `POST /api/orders/lookup` (number + phone), `POST /api/support` (photo in Storage `support/{uuid}/`),
  Admin → Support; optional `SUPPORT_NOTIFY_EMAIL`. Reviews: verified buyers only (server-written
  `customers/{uid}/purchases`), pending until approved. Rewards, rituals, moodInteractions, analyticsEvents
  removed; per-IP rate limits on public POSTs (`src/server/rateLimit.ts`; tests set `RATE_LIMIT_DISABLED=1`).
- **Phase 4f — Go-live prep (on `phase-4f-go-live`):** production service `calm-flames` + domain + second
  scheduler job + daily backups (`docs/deploy.md` §6, `docs/backups.md`); `npm run golive:check` (read-only).
  SEO: `/robots.txt`, `/sitemap.xml`, canonical + product JSON-LD; only `PUBLIC_SITE_URL`'s host is indexable
  (everything else `noindex`; www → apex 301). Emails once per order: confirmation, `ORDER_NOTIFY_EMAIL` alert,
  "shipped" on the first tracking link (`POST /api/admin/orders/:id/tracking`). Support photos are uploaded
  through the server with a one-time ticket (`POST /api/support/:id/photo`); clients cannot write `support/`.
- **Phase 4G — Catalogue with sizes × options (on `phase-4g-variants`):** products carry `optionLabel`
  ('Colour' | 'Glass' | 'Design' | 'Message card' | null), `options`, `fragrances`, `cutoutImage`, `optionImages`
  {option → URL}, `images` (gallery → `galleryImages`) and `variants` [{id, size, option, price|null, weight,
  burnTime, image, fragrances?}] (`src/lib/variants.ts`). `price` = lowest priced variant, `priceStatus` =
  'missing' when none is priced (never typed by hand for variant products). Cart lines carry `variantId` +
  `fragrance`; `src/server/quote.ts` prices from the variant only and refuses unknown/unpriced variants and
  fragrances outside the variant's (or product's) list. Stock stays per product. Owner assets in `launch-pack/`
  (never served; excluded from Docker and the bundle) are imported with `npm run import:launch-pack`.
- **Phase 4H — Storefront 2027 (on `phase-4h-storefront-2027`):** storefront rebuilt to `launch-pack/design/` boards:
  backdrop "rooms" + portals, product stage (option swaps the cut-out, callouts follow size/option, fragrance chips),
  heart with toast (signed out → Google modal), reviews 3 + expand, `/shop` (all products), `/info` (one page, anchors +
  scrollspy; old info URLs redirect), journal filters + all reviews at `/journal#reviews`, Build your own box in 3D
  (`three`, `src/storefront/lib/calmBox3d.ts`; still image without WebGL / with reduced motion). Footer studio details
  come from the published Contact page. Decorative backdrops in `src/assets/backdrops/` are site imagery (like the home
  hero), never product photos; product imagery stays in Firestore.
- **Phase 4H2 — Finish storefront, flat-price box (on `phase-4h2-finish`):** Scent, Cart, Checkout ('Opening soon'
  kept), Confirmed, Sign-in (+ modal), Account and Support restyled to the boards. Products carry `boxSize`
  (string|null; set by the launch-pack importer, editable in admin); a box is one flat price per size (+ add-ons),
  each slot a variant at that size with an optional fragrance; box sizes/prices/ribbons stay owner-entered in
  `settings/store` (the importer only prints them). Backgrounds: originals in `scripts/backdrops/originals/`,
  `npm run build:backdrops` writes AVIF/WebP/JPEG to `src/assets/backdrops/` + `src/storefront/lib/backdrops.generated.ts`;
  `<Picture>` renders them; the server preloads only the first-screen background.
- **Phase 4H3 — Server rendering (on `phase-4h3-ssr`):** `/`, `/shop`, `/collections/:slug`, `/products/:slug`, `/scent`,
  `/gifting`, `/journal(/:slug)`, `/info` and the 404 page are rendered on the server (`src/entry-server.tsx`, React
  `renderToPipeableStream`; `src/server/ssr.ts`) and hydrated (`hydrateRoot` in `src/main.tsx`); cart, checkout, account,
  sign-in, admin and build-a-box stay client-only. The server reads active products, taxonomy, `settings/store` and published
  pages with firebase-admin into a 60 s cache (`getSiteSnapshot`; admin writes call `POST /api/admin/storefront-cache/invalidate`)
  and inlines it as `window.__TCF_DATA__`; the contexts start from it, then attach realtime listeners. The Firebase client SDK
  and the app's scripts load after first paint (`src/lib/firebaseLazy.ts`, `bootScript`). CSS is inlined; fonts are
  self-hosted (`src/fonts.ts`, `@fontsource`, swap; Pinyon Script + Cormorant 400 preloaded). Store photos are served
  resized via `GET /img?u=&w=` (`src/server/imageResize.ts`, sharp, store bucket only, falls back to the original);
  `src/lib/imageUrl.ts` builds the URLs. `npm run build` also writes `dist-ssr/` (copied into the Docker image).
  Dev mode (`npm run dev`) stays a client-rendered SPA.
- **Phase 4I — Shiprocket (on `phase-4i-shiprocket`):** `src/server/shiprocket.ts` (token cached in `system/shiprocket`,
  refresh after 8 days or on 401). The pickup locations live in `locations/{BLR,GGN}` (`npm run seed:locations`, create-only; GGN inactive)
  and `pickup_location` is always sent explicitly. `POST /api/shipping/estimate` (cart/checkout "Delivers by") and
  `GET /api/shipping/status`. Orders are created in Shiprocket once after COD placement or Razorpay payment (`afterOrderPlaced`).
  The admin Ship, pickup and cancel actions go through `/api/admin/orders/:n/{ship,pickup,ship-cancel}`. The webhook is
  `POST /api/hooks/parcel-status` (x-api-key = `SHIPROCKET_WEBHOOK_TOKEN`, always 200), which sends the shipped and
  delivered emails once each. Secrets `SHIPROCKET_EMAIL`/`_PASSWORD`/`_WEBHOOK_TOKEN` go on **production only** (there is
  no test mode). Without them the manual tracking-link flow stays.
- **Phase 4J — Go-live checks (on `phase-4j-go-live`):** security review fixes: constant-time Razorpay signature
  compares (`src/server/safeCompare.ts`), plus optional `settings/store.codMinOrder` (owner-entered; COD only from that
  goods value). `golive:check` also reports bouquets-only unpriced, variants without images, review/journal/page
  counts, Shiprocket secrets, pickup locations, and shipping/COD values. `docs/deploy.md` §6.0 has the launch-day order.
- **Phase 4K-0 — Order status (on `phase-4k0-order-status`):** COD orders are saved `CONFIRMED` + paymentStatus
  `COD_DUE` with their stock reservation committed (`planReservationConsume`) in the post-order transaction; Razorpay
  orders stay `PAYMENT_PENDING`. verify and the Razorpay webhook refuse COD orders (409, no order write); the sweepers
  skip them. A delivered COD parcel sets `COD_COLLECTED`. Labels and dashboard counts live in `src/lib/orderLabels.ts`:
  EXPIRED/FAILED are hidden (Admin "Show abandoned"; never shown to customers), and "Active products" counts
  `isActive` only (Admin "Show retired"). Old data: `npm run fix:cod-orders [-- --apply]` (docs/deploy.md §6.8).
- **Phase 4K-2 — Photo sizes (on `phase-4k2-images`):** the importer prefers `launch-pack/images-2x/<name>` (same Storage
  paths/fields; `--images-only` writes only photo fields + `imageSets`). Product photos get fixed copies made with sharp
  (`src/server/imageVariants.ts`: 400/800/1200/1600 never above the original; AVIF q55 + WebP q82 + JPEG q85, or WebP + PNG
  for cut-outs; 20 px blur placeholder) at `products/<id>/v/<hash>/<w>.<ext>` (immutable cache), recorded as
  `imageSets` [{src, w, h, placeholder, alpha, variants}] on the product (`src/lib/imageSets.ts`). Made by both importers,
  `POST /api/admin/products/:id/image-sets` (called after Admin photo writes) and `npm run images:backfill`.
  `<ProductImage>` renders <picture> (AVIF/WebP/fallback, width/height, placeholder; eager only for the stage cut-out);
  docs without sets fall back to `/img`. `IMAGE_CDN_BASE` (optional) swaps the public Storage URL for a CDN.
- **Phase 4K-3 — Cloud CDN (on `phase-4k3-cdn`):** `IMAGE_BUCKET` (optional) sends photo sizes to a separate public
  bucket (`calm-flames-img`; `getSizesBucket()`), never making the store bucket (which holds `support/`) public; each set
  records `variants.bucket`, and `images:backfill` remakes older sets there. `docs/cdn.md`: backend bucket + Cloud CDN,
  global external HTTPS LB, managed cert for `img.thecalmflames.com`, the one GoDaddy A record, `IMAGE_CDN_BASE`, purge, cost.
- **Phase 4K-4 — Product page as the boards (on `phase-4k4-product-page`):** products carry `callouts` (≤3 {label, value, sub,
  x, y, side}; tokens `{burn}` `{size}` `{weight}` `{colour}` filled from the chosen variant, `src/lib/callouts.ts`) and `stage`
  ({title, script, ghost, note}); both, plus `ingredients` and `pages/candle-care`, are filled from the boards by the importer
  create-only (`scripts/catalog/boardCallouts.ts`; `--board-copy` writes only those) and edited in Admin → Products. No callouts
  (or `[]`) = the Wax / Finish / Burn fallback. Size cards scale one shared picture by inches/cm, else weight (`sizeScales`).
- **Phase 4K-5 — Every other page as the boards (on `phase-4k5-all-pages`):** Home, Shop all (`ShopPage`), collections, Scent,
  Gifting, Build your own box, Cart, Checkout, Confirmed, Sign-in, Account, Support, Info, Journal, header and footer rebuilt
  section by section. Board styles are `b-` classes in `src/storefront/board.css`, shared pieces in `components/Board.tsx`, site
  copy, tile photos and pure helpers in `lib/board.ts` (never prices, counts or page text: those come from Firestore). Hidden until
  the owner supplies data: signature blends, and the newsletter offer (`settings/store.newsletterOffer`, optional, ≤80 characters,
  needs the new Firestore rules). Reviews carry an optional `label`; `pages/support-faq` holds the Support page's questions (else
  `pages/faq`). Both, plus missing card notes, are filled create-only by `import:launch-pack -- --board-copy`.
- **Newsletter (on `newsletter-resend`):** `POST /api/newsletter` saves `newsletterSubscribers/{sha256(email)}` first, then copies
  the contact to Resend and sends one welcome email (`src/server/newsletter.ts`, `resendContacts.ts`). Resend renamed Audiences to
  Segments: `RESEND_AUDIENCE_ID` holds the segment ID. Firestore is the record; a Resend failure only sets `syncError`, which
  `newsletter:sync` retries. `/unsubscribe?t=` (HMAC, `NEWSLETTER_SECRET`) acts, then redirects to `?status=`. `POST /api/hooks/resend`
  (`RESEND_WEBHOOK_SECRET`) follows `contact.updated`. Admin → Subscribers reads through the server; the rules close the collection
  to every browser. All three secrets go on **production only** (docs/newsletter.md).
- **Phase 4 — Go live:** owner enters prices/photos/settings in Firebase; owner sets Razorpay env vars +
  webhook; test payment; enable checkout; deploy to Cloud Run; point thecalmflames.com.
- **Later:** UI polish.

## Commands
- Install: `npm install`
- Dev: `npm run dev` (port 3000) · Typecheck: `npm run lint` · Tests: `npm test`
- Build: `npm run build` (Vite storefront → `dist/`, server renderer → `dist-ssr/`, bundled server → `dist-server/server.js`) · Prod: `npm start`
- Container: `Dockerfile` (Node 22, listens on `$PORT`); deploy steps in `docs/deploy.md`
- Emulator tests: `npm run test:emulator` (Firestore + Storage emulators; needs Java)
- Catalogue migration (one-time; photos restored from git, see doc): `npm run migrate:catalog -- --images <dir> [--dry-run]` · Admin: `npm run grant-admin -- <email>`
  (steps: `docs/catalog-migration.md`) · Rules deploy uses `firebase.deploy.json` (named database)
- Catalogue import: `npm run import:catalog -- <file.xlsx|.csv> [--photos <dir>] [--apply]` (dry run by default)
- Taxonomy seed (create-only): `npm run seed:taxonomy`
- Backgrounds: `npm run build:backdrops` (after changing `scripts/backdrops/originals/`)
- Launch pack import: `npm run import:launch-pack [-- --apply]` (dry run by default; idempotent; stock 100 only for new
  inventory) · steps in `docs/catalog-migration.md`
- Go-live readiness (read-only): `npm run golive:check [-- --url https://…]`
- COD order fix (Phase 4K-0, once): `npm run fix:cod-orders [-- --apply]` (dry run by default; idempotent)
- Photo sizes (Phase 4K-2): `npm run images:backfill [-- --apply]` (dry run by default; idempotent) · `npm run import:launch-pack -- --images-only [--apply]`
- Board wording (Phase 4K-4, once): `npm run import:launch-pack -- --board-copy [--apply]` (fills missing callouts/headings/ingredients, and since 4K-5 review labels, card notes and support questions)
- Newsletter catch-up (no emails sent): `npm run newsletter:sync [-- --apply]` (dry run by default; idempotent)
- Maintenance sweep: `npm run expire-reservations` (also `POST /api/admin/maintenance/expire-reservations`)
- Real checkout additionally requires `CHECKOUT_ENABLED=true` (Phase 4 only) and shipping set in `settings/store`.
- Env: copy `.env.example` → `.env.local`.
