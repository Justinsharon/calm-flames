/**
 * Create-only seed of the Shiprocket pickup locations (BLR active, GGN inactive).
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json npm run seed:locations -- [--dry-run]
 */
import dotenv from 'dotenv';
import { getAdminDb } from '../src/server/firestoreAdmin';
import { seedLocations } from './shipping/seedLocations';

dotenv.config({ path: '.env.local' });
dotenv.config();

const dryRun = process.argv.includes('--dry-run');
seedLocations(getAdminDb(), { dryRun })
  .then((r) => {
    console.log(`${dryRun ? '[DRY RUN] ' : ''}Created ${r.created.length}: ${r.created.join(', ') || '-'}`);
    console.log(`Already present (left untouched) ${r.existing.length}: ${r.existing.join(', ') || '-'}`);
  })
  .catch((err) => {
    console.error('seed-locations failed:', err);
    process.exit(1);
  });
