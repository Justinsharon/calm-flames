import type { Product } from '../types';

/** Storefront display order (shared by the client catalogue and the server snapshot). */
export function sortProducts(list: Product[]): Product[] {
  return [...list].sort(
    (a, b) => (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name)
  );
}
