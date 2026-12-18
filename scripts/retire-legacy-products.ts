/**
 * Hide the old (pre-launch-pack) products: every ACTIVE product whose id is not in
 * launch-pack/catalogue.json gets isActive: false. Nothing is deleted and no other field changes,
 * so a product can be shown again by setting isActive back to true (Admin or Firebase console).
 *
 *   npm run retire:legacy            # dry run: lists what would be hidden
 *   npm run retire:legacy -- --apply # writes isActive: false
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { getAdminDb } from '../src/server/firestoreAdmin';

dotenv.config({ path: '.env.local' });
dotenv.config();

const apply = process.argv.includes('--apply');
const catalogue = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'launch-pack', 'catalogue.json'), 'utf8'));
const keep = new Set<string>(catalogue.products.map((p: { id: string }) => p.id));

async function main() {
  const db = getAdminDb();
  const snap = await db.collection('products').where('isActive', '==', true).get();
  const retire = snap.docs.filter((d) => !keep.has(d.id));
  console.log(`${apply ? '' : '[DRY RUN] '}Active products: ${snap.size}. Launch-pack products kept: ${snap.size - retire.length}. To hide: ${retire.length}`);
  for (const d of retire) console.log(`  - ${d.id}  (${d.get('name') ?? 'no name'})`);
  if (!apply) { console.log('Nothing written. Re-run with -- --apply to hide them.'); return; }
  let batch = db.batch(); let n = 0;
  for (const d of retire) {
    batch.update(d.ref, { isActive: false, retiredAt: new Date().toISOString(), retiredReason: 'not in launch catalogue' });
    if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
  }
  await batch.commit();
  console.log(`Hidden ${retire.length} products.`);
}
main().catch((e) => { console.error('retire-legacy-products failed:', e); process.exit(1); });
