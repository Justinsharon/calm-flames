/**
 * Import the owner's launch pack (launch-pack/): products with sizes × options, images to
 * Storage, stock 100 for new products, approved owner reviews, journal and info pages.
 * Dry run by default; prints what it would write.
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=… npm run import:launch-pack            # report only
 *   GOOGLE_APPLICATION_CREDENTIALS=… npm run import:launch-pack -- --apply # write
 *   npm run import:launch-pack -- --pack ./other-folder                    # another pack folder
 *   npm run import:launch-pack -- --images-only [--apply]                  # photos + their sizes only
 *   npm run import:launch-pack -- --board-copy [--apply]                   # only missing callouts / headings / ingredients
 */
import dotenv from 'dotenv';
import { getAdminDb, getAdminBucket, getSizesBucket } from '../src/server/firestoreAdmin';
import { importLaunchPack, readLaunchPack, formatLaunchPackReport } from './catalog/importLaunchPack';

dotenv.config({ path: '.env.local' });
dotenv.config();

async function main() {
  const args = process.argv.slice(2);
  const pi = args.indexOf('--pack');
  const dir = pi >= 0 ? args[pi + 1] : 'launch-pack';
  const report = await importLaunchPack({
    db: getAdminDb(),
    bucket: getAdminBucket(),
    sizesBucket: getSizesBucket(),
    pack: readLaunchPack(dir),
    apply: args.includes('--apply'),
    imagesOnly: args.includes('--images-only'),
    boardCopyOnly: args.includes('--board-copy'),
    storageEmulatorHost: process.env.FIREBASE_STORAGE_EMULATOR_HOST
  });
  console.log(formatLaunchPackReport(report));
  if (report.errors.length) process.exitCode = 2;
}

main().catch((err) => {
  console.error('Launch-pack import failed:', err);
  process.exit(1);
});
