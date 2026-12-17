# The Calm Flame · Launch build prompts (17 Dec 2026)

Run these in Claude Code **in order** (1, 2, 2b, 2c, 3, 4), one branch and one PR each. After each PR, send me the PR link and I review it before you merge. Every prompt ends with `npm run lint && npm test && npm run build`.

**No zip needed:** the launch pack is already on GitHub, on branch `launch-pack` (folder `launch-pack/`: catalogue.json, content/, design/, images/). Prompt 1 starts from that branch; each later prompt starts from main after the previous PR is merged.

Scope agreed with the owner for launch:
- The 4 bouquets launch as "Price coming soon" and can't be bought.
- The Gifting "for every occasion" mapping is not ready, so that section shows "Coming soon".
- Corporate gifting stays enquiry-only.

---

## Prompt 1 · Phase 4G: catalogue with sizes × colours (branch `phase-4g-variants`)

```
First: git fetch origin && git checkout -b phase-4g-variants origin/launch-pack (the launch pack is committed there).
Read CLAUDE.md first and follow its hard rules (no hard-coded prices or images; Firestore `products` is the single source of truth; checkout stays disabled; no secrets in code).

Context: the owner approved a redesigned storefront. Its data is in launch-pack/ in the repo root:
- launch-pack/catalogue.json: 28 products and 136 variants. Each variant = size × option (colour, glass or design) with its own price (₹ incl. GST), weight, burn time and image file. Variants with price null are unpriced (the 4 bouquets).
- launch-pack/images/: every product photo, cut-out and colour image the catalogue names.
- launch-pack/content/reviews.json (30 owner-approved customer reviews, each with productIds), journal.json (10 articles), info-pages.json (Our story, contact, FAQ, shipping, returns, privacy, terms, corporate gifting).
- launch-pack/design/: the approved wireframe boards (*.dc.html), DESIGN.md and blob-map.json (maps each /_blob/<id> used in the boards to a file in launch-pack/images).

Do this:
1. Git: launch-pack/ (including images/) stays committed as the owner's source assets; the live site serves photos from Firebase Storage, never from launch-pack/. Make sure launch-pack/ is excluded from the Docker build context and the client bundle.
2. Data model (src/types, Firestore): products get `optionLabel` ('Colour' | 'Glass' | 'Design' | null), `options: string[]`, `fragrances: string[]`, `cutoutImage`, `optionImages: Record<option, url>`, `galleryImages: string[]`, and `variants: {id, size, option|null, price|null, weight, burnTime, image}[]`. Keep `price` = lowest priced variant (for cards) and `priceStatus` = 'missing' when no variant is priced. Stock: 100 per product at launch (owner decision); keep using the existing inventory/reservation logic per product.
3. Script `scripts/import-launch-pack.ts` (npm run import:launch-pack, dry run by default, `--apply` writes): uploads the images to Storage under products/<id>/, writes products + variants, sets stock 100, imports reviews into the existing reviews system as approved owner-imported testimonials (keep their productIds; source 'owner-import'), journal articles and info pages into the existing `pages` collection as published docs. Idempotent: running twice changes nothing. It prints a report of what it would write.
4. Pricing on the server: cart lines carry `variantId` (+ chosen fragrance). src/server/quote.ts prices every line from the variant in Firestore and ignores any client price. Refuse: unknown variant, unpriced variant, inactive product, fragrance not in the product's list. Orders save size, option, fragrance and variant id on each line; confirmation emails and admin show them.
5. Admin dashboard: edit a product's variants in a table (price, weight, burn time, image upload per option), its options and fragrances.
6. Tests: unit + Firestore-emulator tests for: tampered client price ignored; unpriced variant refused; wrong option/fragrance refused; quote total for a mixed cart; importer dry run vs apply idempotency. Say which tests use mocks and which the emulator.
7. Update CLAUDE.md (data model + new script) and docs/catalog-migration.md.

Run npm run lint && npm test && npm run build. Commit in small steps, open a PR to main, do not merge.
```

---

## Prompt 2 · Phase 4H: the 2027 storefront (branch `phase-4h-storefront-2027`)

```
Read CLAUDE.md. Depends on Phase 4G (variants) being merged.

Rebuild the customer-facing storefront to match the approved design in launch-pack/design/ exactly (colours, fonts, spacing, layout, motion). DESIGN.md holds the tokens. The .dc.html boards are 1440 px desktop references: they hold sample content only, so all products, prices, photos, reviews, articles and policy text must come from Firestore (CatalogContext / pages), never be copied into code. Use blob-map.json to find each board image's file; product images come from the product docs.

Routes (keep the existing react-router setup and server-side titles/meta from Phase 4B/4F):
- Main.dc.html → /            Category.dc.html → /shop
- Pillar, Jars, Coconut, Urli, Flowers, Bouquets → /collections/:slug
- P-<slug>.dc.html → /products/:slug   (28 products)
- Scent → /scent   Gifting → /gifting   BuildBox → /build-a-box   Cart → /cart   Checkout → /checkout
- Confirmed → /order/:id/confirmed   SignIn → /sign-in   Favourites → /account (favourites tab)
- Support → /support   Info → /info (sections with anchors)   Journal → /journal and /journal/:slug

Behaviour that must match the wireframe:
- Product page: size and option chips. Changing the option swaps the hero cut-out to that option's image. Price, burn time and weight follow the chosen size (and option, where the price differs). The three callouts pointing at the product update too: burn time + size name, and the selected colour/design. Fragrance chips come from the product's fragrance list.
- Heart button next to the collection name (no "01 / 06" counter, no "Save to favourites" text link): tap fills the heart with a small pop, a second heart floats away, and a toast "Saved to favourites" / "Removed from favourites" shows for 2 s. Signed out → open the Google sign-in modal first. Saved hearts persist in customers/{uid}/wishlist.
- Product reviews: only that product's approved reviews, 3 shown; if more than 3, an "All N reviews" button expands them in place ("Show fewer" collapses). Never link to the all-reviews list from a product page. No product-type label on product-page review cards.
- Gallery: masonry, photos uncropped.
- Home: "Loved in their words" shows 6 reviews and links "Read all reviews →" to /journal#reviews. Journal: all reviews, filter chips (All, Scent guides, Styling, Gifting, Candle care) that really filter, cards that open their own article.
- Info page: left menu follows the scroll and highlights the section in view.
- Build your own box: port launch-pack/design/buildbox-3d-engine.js using the `three` npm package; the lid closes with a bow when the box is added to the cart. Respect prefers-reduced-motion and fall back to a still image without WebGL.
- Bouquets: "Price coming soon", no add to cart. Gifting "for every occasion": show "Coming soon" (mapping not ready).
- Footer: address, email, phone/WhatsApp, hours and GSTIN as in the boards. Logo and favicon from launch-pack/images (favicon-512.png).

Quality: responsive down to 360 px (design sensible tablet/phone layouts from the desktop boards), keyboard and screen-reader accessible (focus rings, aria-pressed on chips and heart, alt text), no layout shift, lazy-load photos, Lighthouse ≥ 90 performance on a product page. Remove the old storefront components this replaces.

Tests: component tests for variant selection (price/image/callouts), heart toggle, review expand rule, journal filter; one Playwright smoke run over the main routes if Playwright is set up. Run npm run lint && npm test && npm run build. Small commits, PR to main, do not merge.
```

---

## Prompt 2b · Phase 4H2: finish the storefront (branch `phase-4h2-finish`)

```
First: git fetch origin && git checkout -b phase-4h2-finish origin/launch-pack-box (main + launch-pack/box.json + updated prompts). Read CLAUDE.md and its hard rules.

Follow-up to Phase 4H (PR #16). Fix these four things:

1. Restyle the remaining pages to the approved boards in launch-pack/design/ (same tokens, components and motion as the pages done in 4H; real data only, never board sample content):
   - ScentPage → Scent.dc.html, CartPage → Cart.dc.html, CheckoutPage → Checkout.dc.html (keep the 'Opening soon' state when checkout is disabled, styled to match), ConfirmedPage → Confirmed.dc.html, SignInPage → SignIn.dc.html (and the sign-in modal), AccountPage favourites tab → Favourites.dc.html (orders and addresses tabs in the same style), SupportPage → Support.dc.html (order lookup, support form with photo upload, FAQ).
   Keep all existing behaviour, validation, rate limits and tests; only the presentation changes. Responsive to 360 px, accessible as in 4H.

2. Build your own box. The owner's rules are in launch-pack/box.json:
   - Pricing is FLAT: the box size price (5 → ₹1,250, 7 → ₹2,000, 10 → ₹3,000) is the whole price of the filled box. Candles inside are not charged on top. Change src/server/quote.ts and boxEstimate accordingly (plus add-ons if any are configured). The server still validates every item.
   - Box items are specific variants, not whole products: each listed product at the listed size; the customer picks the colour/design option where the product has options; for coconut and urli the customer also picks the design (one of the listed productIds). Add `boxSize: string | null` on products (null = not in boxes; replaces relying on boxEligible alone) and set it in scripts/import-launch-pack.ts from box.json (keep the importer idempotent; dry run first). Admin product editor: a field to set/clear boxSize.
   - Fragrance: optional, per candle, from that product's own list.
   - Quote refuses: wrong count for the chosen box size, item not allowed, wrong size, option not in the product, unpriced product.
   - Do NOT write box sizes, prices or ribbons into settings/store from code: the owner enters them in Admin → Store settings. Print the exact values from box.json in the importer report so the owner can copy them.
   - Tests (unit + emulator): flat price, tampered price ignored, wrong count/size/item refused.

3. Bundled page backgrounds: keep them bundled (they are decoration, not product photos) but make them light: convert to AVIF + WebP with a JPEG fallback, generate 640/1280/1920 widths with srcset/sizes, target ≤ 180 KB for the 1920 version, lazy-load everything below the first screen, and preload only the first screen's background. Delete every file under src/assets/ that nothing imports any more (about 25 MB of old static catalogue photos are still in git); list what you deleted in the PR.

4. Re-measure Lighthouse mobile on /, one collection and one product page, and report the numbers (no target in this PR; server rendering comes next).

Run npm run lint && npm test && npm run build. Say which tests use mocks and which the emulator. Small commits, PR to main, do not merge.
```

---

## Prompt 2c · Phase 4H3: server-rendered pages for mobile speed (branch `phase-4h3-ssr`)

```
Start from main after Phase 4H2 is merged. Read CLAUDE.md.

Goal: Lighthouse mobile ≥ 90 performance on /, /collections/:slug and /products/:slug (today ≈ 70), without changing how the pages look.

1. Server rendering in server.ts (Express) with React 19 streaming (renderToPipeableStream) for public read-only routes: /, /shop, /collections/:slug, /products/:slug, /scent, /gifting, /journal, /journal/:slug, /info. The client hydrates with hydrateRoot. Cart, checkout, account, sign-in, admin and build-a-box stay client-only.
2. Data: the server reads the catalogue and pages with firebase-admin (src/server/catalogService.ts), keeps a short in-memory cache (e.g. 60 s, invalidated on admin product/page writes), and inlines the exact data the page needs as JSON in the HTML. CatalogContext starts from that snapshot and then attaches the realtime Firestore listener, so prices stay live and the first paint never waits for Firestore. Prices shown are still only from Firestore data; checkout is still priced by the server quote.
3. Keep the existing per-URL title/meta, canonical, JSON-LD, robots and sitemap behaviour; unknown paths still 404 with the 404 page.
4. Load the Firebase client SDK (auth, firestore) after first paint; inline critical CSS for the first screen; fonts with font-display: swap and preload only the two fonts used above the fold.
5. Tests: SSR output contains product name and price from a seeded emulator product; hydration has no mismatch warnings; an unpriced product renders 'Price coming soon'; 404 still works.

Report Lighthouse mobile scores before and after for the three pages. Run npm run lint && npm test && npm run build. PR to main, do not merge.
```

---

## Prompt 3 · Phase 4I: Shiprocket (branch `phase-4i-shiprocket`)

```
Read CLAUDE.md and the plan below. Checkout stays disabled. Secrets only from env vars (Secret Manager): SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD, SHIPROCKET_WEBHOOK_TOKEN (already created in Secret Manager under exactly these names, without a _PROD suffix, and readable by the runtime account). Shiprocket has no test mode, so in docs/deploy.md mount them on the PRODUCTION service only, never on staging. All optional: without them the site works and shipping falls back to the current manual tracking-link flow. Note: the owner uses live Razorpay keys only (RAZORPAY_KEY_ID_PROD / RAZORPAY_KEY_SECRET_PROD); staging has no Razorpay keys, so checkout there stays 'Opening soon'.

Build src/server/shiprocket.ts (base https://apiv2.shiprocket.in/v1/external):
- getToken(): POST /auth/login, cache in Firestore system/shiprocket {token, issuedAt}; refresh after 8 days or on any 401.
- checkServiceability(pincode, weightKg, cod): GET /courier/serviceability/ from each active pickup location; return best estimate (fastest, tie → cheaper) and whether COD is possible. Used by a new POST /api/shipping/estimate (rate-limited) for the cart/checkout pincode box: "Delivers by <date>" = 2 making/packing days + courier estimate.
- createOrder(order): POST /orders/create/adhoc after Razorpay payment.captured (prepaid) or when a COD order is placed. pickup_location = chosen location's exact panel nickname; sub_total computed by us; payment_method Prepaid/COD; weight (kg) and box size (cm) from the variant/product (default per collection if missing). Save shiprocket.orderId, shipmentId, pickupLocation on the order. Must be idempotent (never create twice for one order).
- Admin order page "Ship" button: POST /courier/assign/awb (Shiprocket's recommended courier) → POST /courier/generate/pickup → label + invoice download links. Admin can switch pickup location before shipping. Cancel → POST /orders/cancel.
- Webhook POST /api/hooks/parcel-status (the URL must not contain "shiprocket", "sr" or "kr"): check x-api-key against SHIPROCKET_WEBHOOK_TOKEN (constant-time compare), update order status + trackingEvents, always reply 200, send the existing "shipped" email once on first in-transit event and a "delivered" email once.
- Track order (Help & Support): show Shiprocket tracking events; fall back to GET /courier/track/awb/{awb}.

Pickup locations in Firestore locations/{BLR,GGN} {nickname, pincode, spoc, active}. Panel nicknames are exactly 'work' (BLR, Adde Vishwanathapura, Bengaluru 561203, SPOC Kavitha) and 'home' (GGN, Sector 59, Gurugram 122098, SPOC Tanisha M Hullur). Never rely on the panel's PRIMARY flag (it is on 'home'); always send pickup_location explicitly. BLR active. GGN created but active:false until the owner's CA confirms the Haryana GST registration.

Shipping rules (settings/store, not code): free shipping from ₹999, ₹99 below; COD only above ₹999 with ₹100 fee; deliver wherever a courier serves the pincode.

Tests with mocked HTTP: token refresh on 401, serviceability choice, idempotent createOrder, webhook auth (bad token → no change), status transitions, emails once. Update docs/deploy.md with the three secrets and the webhook setup steps. Run npm run lint && npm test && npm run build. PR to main, do not merge.
```

---

## Prompt 4 · Phase 4J: go-live checks (branch `phase-4j-go-live`)

```
Read CLAUDE.md and docs/deploy.md. Do not enable checkout in code.
1. Run a security review of everything since Phase 4F: auth on all admin routes, Razorpay and Shiprocket webhook verification, rate limits, Firestore/Storage rules for the new fields (variants, reviews, pages), no secrets in the repo or client bundle. Fix what you find.
2. Extend `npm run golive:check` to also report: products with no priced variant (should be the 4 bouquets only), variants missing an image, reviews/journal/pages counts, Shiprocket secrets present, pickup locations, settings/store shipping and COD values.
3. Update docs/deploy.md §6 with the exact launch-day order: deploy staging → owner test order with real UPI → refund → set CHECKOUT_ENABLED=true on production → Razorpay webhook to production URL → DNS for thecalmflames.com.
Run npm run lint && npm test && npm run build. PR to main, do not merge.
```

---

## What the owner does alongside (with me guiding)
1. Razorpay: regenerate the live key (T28), confirm the account is activated for live payments (T32). Keys go only into Secret Manager.
2. GitHub: revoke the exposed token (T28).
3. Shiprocket panel: KYC (pickup addresses 'work' = BLR and 'home' = GGN already added and verified), wallet recharge, create an API user (separate email); store the credentials in Secret Manager.
4. Firebase: enable Google sign-in and add thecalmflames.com (T30).
5. After staging is up: Razorpay webhook (T33) and Shiprocket webhook to the URLs I send.
6. Launch day: test order, refund, say go (T38–T39), DNS (T34).
