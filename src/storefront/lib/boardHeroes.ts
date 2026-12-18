/**
 * Phase 4K-1: the hero / backdrop photo each wireframe board uses (originals in scripts/backdrops/originals/b-*.jpg).
 * Site imagery (bundled, like the home hero), never product data: prices and product photos stay in Firestore.
 */
import { BACKDROPS } from './backdrops.generated';

/** Home slides in the Main board's order (rosewood, p1_1, p10_4, p8_2, p14_1). */
export const HOME_SLIDES = [
  { slug: 'coconut-shell', image: BACKDROPS.bRosewood },
  { slug: 'pillar-sculptural', image: BACKDROPS.bP11 },
  { slug: 'urli-centrepieces', image: BACKDROPS.bP104 },
  { slug: 'jar-candles', image: BACKDROPS.bP82 },
  { slug: 'floral-bouquets', image: BACKDROPS.bP141 }
] as const;

/** Collection boards: Jars, Pillar, Coconut, Flowers, Urli, Bouquets. */
export const COLLECTION_HEROES: Record<string, (typeof BACKDROPS)[keyof typeof BACKDROPS]> = {
  'jar-candles': BACKDROPS.bX034,
  'pillar-sculptural': BACKDROPS.bP11,
  'coconut-shell': BACKDROPS.bRosewood,
  'flower-candles': BACKDROPS.bX024,
  'urli-centrepieces': BACKDROPS.bX042,
  'floral-bouquets': BACKDROPS.bP141
};

export const BOARD_HEROES = {
  shopAll: BACKDROPS.bX029,
  scent: BACKDROPS.bP84,
  gifting: BACKDROPS.bX026,
  buildBox: BACKDROPS.bP142,
  journal: BACKDROPS.bX033,
  info: BACKDROPS.bX040,
  support: BACKDROPS.bP93,
  cart: BACKDROPS.bP95b,
  checkout: BACKDROPS.bP115,
  confirmed: BACKDROPS.bRosewood,
  signIn: BACKDROPS.bRosewood,
  account: BACKDROPS.bP95
};
