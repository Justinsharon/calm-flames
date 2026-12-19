# Catalogue migration: run it against the real Firebase project

This copies the product photos into Firebase Storage and writes every product into Firestore
`products` (with an `imageUrl`). It is safe to run more than once: it never overwrites anything
already in Firestore (prices, price status, active flags, photos, stock), and it never invents a
price. The 33 active products are written as `price: 0`, `priceStatus: 'missing'`.

Project: `groovy-patrol-413416` · Firestore database:
`ai-studio-thecalmflamearti-86cdffef-0b22-4392-a1f1-a015f3743f8e` · Storage bucket:
`groovy-patrol-413416.firebasestorage.app` (all taken from `firebase-applet-config.json`).

## Order matters

1. Migrate (steps 1–5).
2. Make yourself admin (step 6).
3. Deploy the security rules (step 7).
4. Only then deploy the new site code. The new storefront shows photos only from `imageUrl`,
   so deploying it before the migration shows products without photos.

**Do not open the currently deployed (old) site while signed in as admin after you start entering
prices.** The old build still runs the old seeding on page load for admins, and it can reset
products to `price: 0` / `priceStatus: 'missing'`. That code is removed on this branch.

## 1. Prerequisites (on your computer)

- Node.js 22 and this repository checked out on the `phase-3-catalogue` branch.
- `npm install`
- Firebase Storage enabled: Firebase console → **Storage** → **Get started** (skip if a bucket
  already appears there).

## 2. Download a service-account key

Firebase console → ⚙ **Project settings** → **Service accounts** → **Generate new private key**.
Save the file **outside** the repository, e.g. `~/keys/calm-flames-admin.json`. Never commit it.

```bash
export GOOGLE_APPLICATION_CREDENTIALS="$HOME/keys/calm-flames-admin.json"
```

## 3. Dry run (writes nothing)

Phase 4H2 removed the old catalogue photos from `src/assets/images` (nothing in the app used them).
The one-time migration now reads them from a folder you pass with `--images`. Restore them first:

```bash
mkdir -p /tmp/old-catalogue && git archive 06e14b4 src/assets/images | tar -x -C /tmp/old-catalogue
```

```bash
npm run migrate:catalog -- --images /tmp/old-catalogue/src/assets/images --dry-run
```

Check the first line names project `groovy-patrol-413416`, the `ai-studio-…` database and the
`groovy-patrol-413416.firebasestorage.app` bucket. Read any `WARNING:` lines: a product that
already has a price but no price status is listed there and stays **not buyable** until you
confirm its price in the admin dashboard.

## 4. Run the migration

```bash
npm run migrate:catalog -- --images /tmp/old-catalogue/src/assets/images
```

Expect on a first run: `Images: 22 uploaded`, `Products: … created`, `Inventory docs created: …`.
Products that already exist only gain the fields they are missing (listed at the end).

## 5. Run it again to confirm nothing changes

```bash
npm run migrate:catalog -- --images /tmp/old-catalogue/src/assets/images
```

Expect `Images: 0 uploaded, 22 unchanged` and `0 created, 0 updated`.

## 6. Make yourself admin

Sign up / sign in on the site once with your admin email, then:

```bash
npm run grant-admin -- <your-admin-email>
```

This sets `role: 'admin'` on `customers/{your uid}` (used by the app and Firestore rules) and the
`admin` custom claim (used by Storage rules for photo uploads). **Sign out and back in** afterwards.

## 7. Deploy the security rules

```bash
npx firebase login
```

```bash
npx firebase deploy --config firebase.deploy.json --only firestore,storage --project groovy-patrol-413416
```

`firebase.deploy.json` targets the named `ai-studio-…` database. (`firebase.json` is for the local
emulators only.)

## 8. Check

- Firebase console → Firestore → `products`: 37 documents, each with `imageUrl`.
- Storage → `products/`: 22 photos.
- Open the site (once the new code is deployed): products show photos and "Price Pending".
- Admin dashboard → Products → Edit: set a price, choose **Active (verified retail price)**,
  save. The storefront updates within a second, without a redeploy.

Checkout stays disabled regardless (it also needs `CHECKOUT_ENABLED=true`, which is Phase 4).

---

# Importing / updating products from a spreadsheet

`npm run import:catalog` reads an **.xlsx** (first sheet) or **.csv** and updates Firestore
`products`, matched on the **ID** column. It is a **dry run by default**: it prints what it would
do per row and writes nothing until you add `--apply`.

## Columns

`ID, Name, Collection, Price, Stock, Short description, Full description, Scent family, Top notes,
Heart notes, Base notes, Burn time, Weight, Size, Ingredients, Tags, Occasions, Box eligible`

| Column | Accepts |
|---|---|
| ID | lowercase letters, digits, hyphens (the product's Firestore ID, e.g. `peony-bloom`) |
| Collection | `pillar-sculptural`, `jar-candles`, `coconut-shell`, `urli-centrepieces`, `floral-bouquets` (or their names) |
| Price | rupees, e.g. `899` or `₹1,299`. **> 0 makes the product buyable**; `0` makes it unbuyable |
| Stock | whole number of units available (reserved units in open checkouts are kept) |
| Scent family | `indian-botanical`, `floral`, `gourmand`, `spicy-resinous`, `luxury-woody`, `fresh-citrus` (or names) |
| Top / Heart / Base notes | comma-separated |
| Burn time | hours, e.g. `40` or `40 hours` |
| Weight | grams, e.g. `200`, `200g` or `0.2 kg` |
| Size | free text in cm, e.g. `8 x 10` |
| Tags | `bestseller`, `new`, `limited` (comma-separated) |
| Occasions | `christmas`, `birthday`, `wedding`, `housewarming`, `corporate` |
| Box eligible | `yes` / `no` |

## Rules

- **A blank cell never changes anything.** To clear a field, use the admin dashboard.
- **Prices only come from the Price column.** Nothing else sets a price.
- **New IDs create hidden products** (`isActive: false`). Activate them in the admin dashboard.
- **A row with any error is skipped entirely**; the other rows still apply.
- Duplicate IDs in the file: the later row is reported as an error.

## Photos

Put photos in one folder named `<ID>-1.jpg`, `<ID>-2.jpg`, … (`.jpg`, `.jpeg`, `.png`, `.webp`, up
to 5 MB). `-1` becomes the main photo, `-2` the hover photo. For a product with photos in the
folder, the product's photo list is **replaced** by those files, in number order. Products with no
photos in the folder are not touched. Re-running with the same files uploads nothing new.

## Run it

```bash
export GOOGLE_APPLICATION_CREDENTIALS="$HOME/keys/calm-flames-admin.json"
```

```bash
npm run import:catalog -- catalogue.xlsx --photos ./photos
```

Read the report: every row is `NEW`, `UPDATED` (with the fields that change), `UNCHANGED` or
`ERROR` (with the reason). When it looks right:

```bash
npm run import:catalog -- catalogue.xlsx --photos ./photos --apply
```

Running the same file again should report every row `UNCHANGED`.

## Taxonomy (collections, scent families, occasions)

Create the 5 collections, 6 scent families and 5 occasions once (existing ones are never touched),
then edit names, descriptions and header images in Admin → Collections & Scents:

```bash
npm run seed:taxonomy
```

# Launch pack (Phase 4G): sizes × options, reviews, journal, info pages

The owner's approved launch catalogue lives in the repo under `launch-pack/` (the owner's source
assets: `catalogue.json`, `content/`, `images/`, `design/`). The live site **never** serves files from
there: the importer copies every photo it needs into Firebase Storage, and the folder is excluded from
the Docker build context and from the app bundle.

## What it writes

| Firestore / Storage | From | Notes |
|---|---|---|
| `products/{id}` | `catalogue.json` products + variants | `optionLabel` (Colour, Glass, Design, Message card or none), `options`, `fragrances`, `cutoutImage`, `optionImages` {option → URL}, `images` (gallery), `variants` [{id, size, option, price, weight, burnTime, image, fragrances}]. `price` = lowest priced variant; `priceStatus` = `missing` when no variant has a price (the 4 bouquets). |
| Storage `products/<id>/<file>` | `images/` | Re-uses an object whose MD5 already matches. |
| `inventory/{id}` | stock 100 (owner decision) | **Only created when missing**; a re-run never resets stock or reservations. |
| `collections/{slug}` | collection names | Create-only (`Candle Bouquets` → `floral-bouquets`, new `flower-candles`). |
| `reviews/owner-import-<id>` | `content/reviews.json` | Approved owner-imported testimonials (`source: 'owner-import'`, `productIds`, no star rating). |
| `pages/{slug}` | `content/journal.json`, `content/info-pages.json` | Published; HTML converted to the site's safe Markdown; journal hero images go to Storage `pages/<slug>/`. |

## Run it

Same credentials as the migration above. Dry run first (prints what it would write, writes nothing):

```bash
npm run import:launch-pack
```

Then write:

```bash
npm run import:launch-pack -- --apply
```

Run the apply once more: every line should say `create 0 · update 0` and images `upload 0`.

The owner reviews need one composite index (`productIds` array-contains + `status`). Deploy it with
the rules (step 7 above), using the same deploy config:

```bash
npx firebase-tools deploy --only firestore:indexes --config firebase.deploy.json --project groovy-patrol-413416
```

After the import, edit prices, options, fragrances and per-option photos in **Admin → Products →
edit → Sizes × options**. An empty variant price means "Price coming soon": that size/option cannot
be bought, and the server refuses it at checkout.

### Product-page wording from the boards (Phase 4K-4)

Products already in Firestore need their callouts, heading split and ingredients once. Deploy the
Firestore rules first (they allow the new `callouts` and `stage` fields to be edited in Admin):

```bash
npx firebase-tools deploy --only firestore:rules --config firebase.deploy.json --project groovy-patrol-413416
```

Then the wording. This mode never touches prices, stock, photos or anything already filled in:

```bash
npm run import:launch-pack -- --board-copy
```

```bash
npm run import:launch-pack -- --board-copy --apply
```

Edit them later in **Admin → Products → edit**. In a callout, `{burn}`, `{size}`, `{weight}` and
`{colour}` follow what the shopper picks; clearing all three brings back the Wax / Finish / Burn set.
