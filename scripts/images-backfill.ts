/**
 * Phase 4K-2: fixed sizes (400–1600 px; AVIF/WebP/JPEG, or WebP/PNG for cut-outs) for product
 * photos already in Storage. Writes only each product's `imageSets`.
 *
 *   npm run images:backfill                    # dry run: lists what it would do
 *   npm run images:backfill -- --apply         # make the sizes (safe to run again)
 *   npm run images:backfill -- --only <id,id>  # just these products
 */
import dotenv from 'dotenv';
import { getAdminDb, getAdminBucket, getSizesBucket } from '../src/server/firestoreAdmin';
import { backfillImageSets, formatBackfillReport } from '../src/server/imageBackfill';

dotenv.config({ path: '.env.local' });
dotenv.config();

async function main() {
  const args = process.argv.slice(2);
  const oi = args.indexOf('--only');
  const only = oi >= 0 ? String(args[oi + 1] || '').split(',').filter(Boolean) : undefined;
  const r = await backfillImageSets(getAdminDb(), getAdminBucket(), { apply: args.includes('--apply'), only, sizesBucket: getSizesBucket() });
  console.log(formatBackfillReport(r));
  if (r.products.some((p) => p.failed.length)) process.exitCode = 2;
}
main().catch((e) => {
  console.error('images:backfill failed:', e);
  process.exit(1);
});
