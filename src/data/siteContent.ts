/**
 * Decorative brand artwork bundled with the site (CLAUDE.md issue 5: these stay bundled).
 * Not product photos: product, collection, scent and occasion images come from Firestore/Storage.
 * Phase 4H2: backdrops are responsive AVIF/WebP/JPEG (src/storefront/lib/backdrops.generated.ts).
 */
import { BACKDROPS } from '../storefront/lib/backdrops.generated';

/** The home hero (also the sign-in page backdrop). */
export const HERO_ASSET = BACKDROPS.lotusUrli;
