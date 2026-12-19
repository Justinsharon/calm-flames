/**
 * Phase 4K-2: bring one product's `imageSets` in line with the photos it uses (cut-out, gallery,
 * option and variant images). Photos already in Storage are read back from the store bucket; photos
 * elsewhere (not ours) are left alone and keep using the plain URL. Used by `npm run images:backfill`
 * and by the Admin photo upload (POST /api/admin/products/:id/image-sets).
 *
 * Writes only `imageSets` (and `imageSetsUpdatedAt`) on the product: never prices, stock or text.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { parseImageSets, productPhotoUrls, type ImageSet } from '../lib/imageSets';
import { ensureImageSet, mergeImageSets, storagePathFromUrl, type BucketLike } from './imageVariants';

export interface ProductImageSyncResult {
  productId: string;
  /** Photo URLs that got a new set (or would, in a dry run). */
  added: string[];
  /** Sets dropped because the product no longer uses the photo. */
  dropped: number;
  /** Copies uploaded now. */
  uploaded: number;
  /** Store photos that could not be read or processed, with the reason. */
  failed: { url: string; error: string }[];
  changed: boolean;
}

const sameSets = (a: ImageSet[], b: ImageSet[]) => JSON.stringify(a) === JSON.stringify(b);

export async function syncProductImageSets(
  db: Firestore,
  bucket: BucketLike,
  productId: string,
  opts: { apply: boolean; sizesBucket?: BucketLike }
): Promise<ProductImageSyncResult> {
  // Phase 4K-3: copies go to IMAGE_BUCKET when set; sets still in the other bucket are remade there.
  const sizes = opts.sizesBucket || bucket;
  const ref = db.collection('products').doc(productId);
  const snap = await ref.get();
  const res: ProductImageSyncResult = { productId, added: [], dropped: 0, uploaded: 0, failed: [], changed: false };
  if (!snap.exists) return res;
  const d = snap.data() || {};
  const urls = productPhotoUrls(d).filter((u) => storagePathFromUrl(u, bucket.name));
  const existing = parseImageSets(d.imageSets);
  const have = new Set(
    existing
      .filter((s) => s.variants.path.startsWith(`products/${productId}/v/`) && (s.variants.bucket || bucket.name) === sizes.name)
      .map((s) => s.src)
  );
  const fresh: ImageSet[] = [];
  for (const url of urls) {
    if (have.has(url)) continue;
    try {
      const path = storagePathFromUrl(url, bucket.name)!;
      const file = bucket.file(path);
      if (!file.download) throw new Error('This bucket cannot download files.');
      const [buf] = await file.download();
      const r = await ensureImageSet(sizes, buf, productId, url, opts.apply, bucket.name);
      fresh.push(r.set);
      res.added.push(url);
      res.uploaded += r.uploaded;
    } catch (e: any) {
      res.failed.push({ url, error: e?.message || String(e) });
    }
  }
  // Start from every existing set, not only those in `have`: a set that could not be remade in the
  // sizes bucket stays as it was until a later run succeeds. Fresh sets replace old ones by URL.
  const merged = mergeImageSets(existing, fresh, urls);
  res.dropped = existing.filter((s) => !urls.includes(s.src)).length;
  const current = Array.isArray(d.imageSets) ? (d.imageSets as ImageSet[]) : [];
  res.changed = !sameSets(current, merged);
  if (opts.apply && res.changed) {
    // Re-check inside a transaction so a concurrent photo edit is not overwritten with stale sets.
    await db.runTransaction(async (tx) => {
      const again = await tx.get(ref);
      if (!again.exists) return;
      const nowUrls = productPhotoUrls(again.data() || {});
      const keep = mergeImageSets(parseImageSets(again.data()?.imageSets), merged, nowUrls);
      tx.update(ref, { imageSets: keep, imageSetsUpdatedAt: new Date().toISOString() });
    });
  }
  return res;
}
