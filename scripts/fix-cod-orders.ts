/**
 * Phase 4K-0: cash-on-delivery orders stuck at PAYMENT_PENDING → CONFIRMED + paymentStatus COD_DUE
 * (and their stock reservation committed if still held). Razorpay orders are never touched.
 *
 *   npm run fix:cod-orders            # dry run: lists what would change
 *   npm run fix:cod-orders -- --apply # writes the changes (safe to run again)
 */
import dotenv from 'dotenv';
import { fixCodOrders } from '../src/server/codOrderFix';

dotenv.config({ path: '.env.local' });
dotenv.config();

const apply = process.argv.includes('--apply');

async function main() {
  const r = await fixCodOrders({ apply });
  const tag = apply ? '' : '[DRY RUN] ';
  console.log(`${tag}Orders at PAYMENT_PENDING: ${r.scanned}. Cash on delivery to fix: ${r.changes.length}. Online (left alone): ${r.skipped.length}.`);
  for (const c of r.changes) {
    console.log(`  ${apply ? 'fixed' : 'would fix'} ${c.orderNumber}: ${c.from.status}/${c.from.paymentStatus || '-'} → CONFIRMED/COD_DUE · stock ${c.stock}${c.stockNote ? ` (${c.stockNote})` : ''}`);
  }
  for (const s of r.skipped) console.log(`  left alone ${s.orderNumber}: ${s.reason}`);
  for (const f of r.failed) console.error(`  FAILED ${f.orderNumber}: ${f.error}`);
  if (!apply) console.log('Nothing written. Re-run with -- --apply to make these changes.');
  if (r.failed.length) process.exit(1);
}
main().catch((e) => {
  console.error('fix-cod-orders failed:', e);
  process.exit(1);
});
