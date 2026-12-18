/**
 * Phase 4K-2: `npm run images:backfill [-- --apply]` — give every product photo already in Storage
 * its fixed sizes and record them on the product (`imageSets`). Dry run by default; idempotent
 * (sizes live in content-hashed folders; a photo that already has its set is skipped).
 */
import type { Firestore } from 'firebase-admin/firestore';
import type { BucketLike } from './imageVariants';
import { syncProductImageSets, type ProductImageSyncResult } from './productImageSync';

export interface BackfillReport {
  apply: boolean;
  products: ProductImageSyncResult[];
}

export async function backfillImageSets(db: Firestore, bucket: BucketLike, opts: { apply: boolean; only?: string[]; sizesBucket?: BucketLike }): Promise<BackfillReport> {
  const ids = opts.only?.length ? opts.only : (await db.collection('products').select().get()).docs.map((d) => d.id).sort();
  const products: ProductImageSyncResult[] = [];
  for (const id of ids) products.push(await syncProductImageSets(db, bucket, id, { apply: opts.apply, sizesBucket: opts.sizesBucket }));
  return { apply: opts.apply, products };
}

export function formatBackfillReport(r: BackfillReport): string {
  const tag = r.apply ? '' : '[DRY RUN] ';
  const touched = r.products.filter((p) => p.added.length || p.dropped || p.failed.length);
  const lines = [
    `${tag}Products checked: ${r.products.length}. Photos ${r.apply ? 'given' : 'to give'} sizes: ${r.products.reduce((n, p) => n + p.added.length, 0)}.` +
      (r.apply ? ` Copies uploaded: ${r.products.reduce((n, p) => n + p.uploaded, 0)}.` : '')
  ];
  for (const p of touched) {
    lines.push(`  ${p.productId}: ${p.added.length} photo(s)${p.dropped ? `, ${p.dropped} unused set(s) dropped` : ''}${p.failed.length ? `, ${p.failed.length} failed` : ''}`);
    for (const f of p.failed) lines.push(`    FAILED ${f.url.slice(0, 120)}: ${f.error}`);
  }
  if (!r.apply) lines.push('Nothing written. Re-run with -- --apply to make the sizes.');
  return lines.join('\n');
}
