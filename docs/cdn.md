# Google Cloud CDN for product photos (`img.thecalmflames.com`)

Phase 4K-2 makes fixed-size copies of every product photo
(`products/<id>/v/<hash>/<width>.<avif|webp|jpg|png>`). This page puts them behind Google Cloud
CDN at `https://img.thecalmflames.com`, so photos are served from Google's edge close to each
shopper.

Everything below runs in **Cloud Shell** for project `groovy-patrol-413416`. Nothing here changes
the site's design or its own domain.

## Which bucket: a separate public bucket, `calm-flames-img`

Cloud CDN serves a bucket through a load balancer **backend bucket**. That reads objects with
plain Cloud Storage permissions, so the bucket must give `allUsers` read access to the whole
bucket. Firebase Storage rules do not apply to it.

**Why not the store bucket:** the store bucket (`groovy-patrol-413416.firebasestorage.app`) also
holds customers' Help & Support photos (`support/`). Today Firebase rules keep those private.
Making that bucket public for the CDN would expose them, and anything added there later.

So:
- **`calm-flames-img`** (new) holds only the generated photo copies. It is public-read and sits
  behind the CDN.
- **The store bucket** stays as it is. It keeps the original photos and `support/`, still
  governed by the Firebase rules.

The app writes the copies to `calm-flames-img` when the env var **`IMAGE_BUCKET=calm-flames-img`**
is set (Phase 4K-3). Each product records which bucket holds its copies.

Pages build photo URLs like this:

| `IMAGE_CDN_BASE` | `IMAGE_BUCKET` | Photo URL |
|---|---|---|
| set | set | `https://img.thecalmflames.com/products/<id>/v/<hash>/<w>.<ext>` |
| unset | set | `https://storage.googleapis.com/calm-flames-img/products/…` (works before the CDN exists) |
| unset | unset | the Firebase Storage URL in the store bucket (4K-2 behaviour) |

## 0. Variables (paste first, in every new Cloud Shell session)

```bash
PROJECT_ID=groovy-patrol-413416
REGION=asia-south1
SA="calm-flames-run@${PROJECT_ID}.iam.gserviceaccount.com"
IMG_BUCKET=calm-flames-img
IMG_HOST=img.thecalmflames.com
gcloud config set project "$PROJECT_ID"
```

`SA` is the Cloud Run service account from `docs/deploy.md` §0.

## 1. Create the public image bucket

```bash
gcloud services enable compute.googleapis.com storage.googleapis.com
```

```bash
gcloud storage buckets create "gs://$IMG_BUCKET" --location="$REGION" --uniform-bucket-level-access
```

Anyone may read it. It only ever holds the photo copies:

```bash
gcloud storage buckets add-iam-policy-binding "gs://$IMG_BUCKET" --member=allUsers --role=roles/storage.objectViewer
```

The website's service account writes the copies after Admin photo uploads:

```bash
gcloud storage buckets add-iam-policy-binding "gs://$IMG_BUCKET" --member="serviceAccount:$SA" --role=roles/storage.objectAdmin
```

If the `allUsers` step fails with "public access prevention", the organisation forbids public
buckets. Stop here and keep `IMAGE_BUCKET` unset; the site works as before.

## 2. Write the copies to the new bucket

Point both services at the bucket. This creates a new revision, which redeploys the service:

```bash
gcloud run services update calm-flames-staging --region "$REGION" --update-env-vars IMAGE_BUCKET=$IMG_BUCKET
```

```bash
gcloud run services update calm-flames --region "$REGION" --update-env-vars IMAGE_BUCKET=$IMG_BUCKET
```

Remake the copies of the photos already in Storage in the new bucket. This writes only the
products' `imageSets`, never prices, stock or text. Run these from the repo checkout
(`git checkout main && git pull && npm ci`) as in `docs/deploy.md`. Dry run first, then apply:

```bash
IMAGE_BUCKET=$IMG_BUCKET npm run images:backfill
```

```bash
IMAGE_BUCKET=$IMG_BUCKET npm run images:backfill -- --apply
```

Pages now load photos from `https://storage.googleapis.com/calm-flames-img/…`. Open the shop and
check the photos show.

The old copies in the store bucket (`products/*/v/`) are no longer used. They can stay; they cost
very little.

## 3. Load balancer with Cloud CDN

Reserve a global IP address:

```bash
gcloud compute addresses create calm-flames-img-ip --global --ip-version=IPV4
```

```bash
gcloud compute addresses describe calm-flames-img-ip --global --format='value(address)'
```

Write the address down: it goes into GoDaddy in step 4.

Create the backend bucket with Cloud CDN on. The copies carry
`Cache-Control: public, max-age=31536000, immutable`, so the CDN keeps them for a year:

```bash
gcloud compute backend-buckets create calm-flames-img-backend --gcs-bucket-name="$IMG_BUCKET" --enable-cdn --cache-mode=USE_ORIGIN_HEADERS --load-balancing-scheme=EXTERNAL_MANAGED
```

Create the Google-managed certificate:

```bash
gcloud compute ssl-certificates create calm-flames-img-cert --domains="$IMG_HOST" --global
```

Create the URL map, HTTPS proxy and forwarding rule (port 443 on the reserved IP):

```bash
gcloud compute url-maps create calm-flames-img-map --default-backend-bucket=calm-flames-img-backend --global
```

```bash
gcloud compute target-https-proxies create calm-flames-img-proxy --url-map=calm-flames-img-map --ssl-certificates=calm-flames-img-cert --global
```

```bash
gcloud compute forwarding-rules create calm-flames-img-https --global --load-balancing-scheme=EXTERNAL_MANAGED --network-tier=PREMIUM --address=calm-flames-img-ip --target-https-proxy=calm-flames-img-proxy --ports=443
```

Only HTTPS is set up. The site only ever links `https://img.…`, so no HTTP listener is needed.

## 4. DNS at GoDaddy: add one record

In GoDaddy → **thecalmflames.com** → DNS → **Add New Record**:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `img` | the IP from step 3 | 1 hour |

**Add only this record.** Do not edit or delete anything else: not the MX/email records, the
Resend records (TXT/CNAME for `resend._domainkey`, `send`), or the website's own A/CNAME records.

The certificate turns ACTIVE once DNS points at the IP. That usually takes 15–60 minutes. Check:

```bash
gcloud compute ssl-certificates describe calm-flames-img-cert --global --format='value(managed.status,managed.domainStatus)'
```

Wait for `ACTIVE`. Then test a real photo copy. Take its path from a page:

```bash
P=$(curl -s https://thecalmflames.com/shop | grep -o 'calm-flames-img/products/[^" ?]*\.avif' | head -1 | sed 's#calm-flames-img/##'); echo "$P"
```

```bash
curl -sI "https://$IMG_HOST/$P" | grep -iE '^(HTTP|content-type|cache-control|age|via)'
```

Expect `HTTP/2 200`, `content-type: image/avif`, and the immutable cache-control.

## 5. Switch the site to the CDN

```bash
gcloud run services update calm-flames-staging --region "$REGION" --update-env-vars IMAGE_CDN_BASE=https://$IMG_HOST
```

Check staging (photos show; in the page source they start with `https://img.thecalmflames.com/`).
Then production:

```bash
gcloud run services update calm-flames --region "$REGION" --update-env-vars IMAGE_CDN_BASE=https://$IMG_HOST
```

`docs/deploy.md` redeploys use `--update-env-vars`, so both values survive later deploys.

**Cache check:** request the same photo twice. The second answer comes from the CDN cache:

```bash
P=$(curl -s https://thecalmflames.com/shop | grep -o "https://$IMG_HOST/[^\" ]*\.avif" | head -1); echo "$P"
```

```bash
curl -sI "$P" > /dev/null; sleep 2; curl -sI "$P" | grep -iE '^(HTTP|age|via|cache-control)'
```

A cache hit shows an **`age:`** header (seconds in the cache, greater than 0) and
`via: 1.1 google`. No `age:` on repeated requests means a miss: check that
`cache-control` is `public, max-age=31536000, immutable`.

The CDN's own logs show it too:

```bash
gcloud logging read 'resource.type="http_load_balancer" AND httpRequest.requestUrl:"'$IMG_HOST'"' --limit=5 --format='value(httpRequest.requestUrl,httpRequest.cacheHit)'
```

## Cost (approximate; check cloud.google.com/cdn/pricing)

- **Forwarding rule** (the fixed cost): about US$0.025 an hour, roughly **US$18 a month**, whatever
  the traffic.
- **CDN egress to shoppers in India / Asia**: about US$0.08–0.09 per GB. Each page's first screen
  of photos is about 0.2–0.5 MB, so 10,000 page views come to roughly 3–5 GB, about US$0.30–0.45.
- **Cache fill** (edge pulling from the bucket) and **requests**: cents at this scale.
- **Bucket storage**: a few hundred MB of copies, well under US$0.05 a month.

If the fixed cost is not worth it yet, skip steps 3–5. With only `IMAGE_BUCKET` set, photos are
served from `storage.googleapis.com` with the same long cache headers.

## Purge the cache

This is rarely needed: every copy's path contains a hash of the photo's bytes, so a changed photo
gets a new URL. To clear everything anyway:

```bash
gcloud compute url-maps invalidate-cdn-cache calm-flames-img-map --path "/*" --global --async
```

To clear one product only:

```bash
gcloud compute url-maps invalidate-cdn-cache calm-flames-img-map --path "/products/<product-id>/*" --global --async
```

## Undo

Remove `IMAGE_CDN_BASE`; photos go back to `storage.googleapis.com` immediately:

```bash
gcloud run services update calm-flames --region "$REGION" --remove-env-vars IMAGE_CDN_BASE
```

To go back to the store bucket as well, remove `IMAGE_BUCKET` the same way, then run
`npm run images:backfill -- --apply` without `IMAGE_BUCKET`.
