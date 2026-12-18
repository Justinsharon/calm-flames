/**
 * Phase 4I: Shiprocket pickup locations (Firestore locations/{id}). Nicknames are the exact
 * Shiprocket panel nicknames; pickup_location is always sent explicitly, never the panel's PRIMARY.
 * Create-only: a location already in Firestore is left untouched (the owner may have changed it).
 */
import type { Firestore } from 'firebase-admin/firestore';

export const PICKUP_LOCATIONS = [
  { id: 'BLR', nickname: 'work', pincode: '561203', spoc: 'Kavitha', address: 'Adde Vishwanathapura, Bengaluru', active: true },
  // Inactive until the owner's CA confirms the Haryana GST registration.
  { id: 'GGN', nickname: 'home', pincode: '122098', spoc: 'Tanisha M Hullur', address: 'Sector 59, Gurugram', active: false }
] as const;

export async function seedLocations(db: Firestore, { dryRun }: { dryRun: boolean }) {
  const created: string[] = [];
  const existing: string[] = [];
  for (const loc of PICKUP_LOCATIONS) {
    const ref = db.collection('locations').doc(loc.id);
    if ((await ref.get()).exists) {
      existing.push(loc.id);
      continue;
    }
    const { id, ...data } = loc;
    if (!dryRun) await ref.create({ ...data, createdAt: new Date().toISOString() });
    created.push(id);
  }
  return { created, existing };
}
