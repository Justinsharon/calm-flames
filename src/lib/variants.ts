/**
 * Product variants (Phase 4G): each variant = size × option (colour, glass, design, message card)
 * with its own price, weight, burn time and image. Firestore `products/{id}.variants` is the only
 * price source; `price` on the product doc is kept = lowest priced variant (for cards) and
 * `priceStatus` = 'missing' when no variant is priced. Shared by storefront, server and admin.
 */
export type OptionLabel = 'Colour' | 'Glass' | 'Design' | 'Message card' | null;
export const OPTION_LABELS = ['Colour', 'Glass', 'Design', 'Message card'] as const;

export interface ProductVariant {
  id: string;
  size: string;
  option: string | null;
  /** ₹ incl. GST; null = not priced yet (cannot be bought). */
  price: number | null;
  weight: string;
  burnTime: string;
  image: string;
  /** Overrides the product's fragrance list for this variant (null = use the product's). */
  fragrances?: string[] | null;
}

const isPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const strList = (v: unknown, max = 40) => (Array.isArray(v) ? v.map((x) => str(x, 80)).filter(Boolean).slice(0, max) : []);

/** Well-formed variants only (anything malformed is dropped, never invented). */
export function parseVariants(raw: unknown): ProductVariant[] {
  if (!Array.isArray(raw)) return [];
  const out: ProductVariant[] = [];
  const seen = new Set<string>();
  for (const v of raw as any[]) {
    const id = str(v?.id, 120);
    if (!id || seen.has(id) || !/^[a-z0-9][a-z0-9-]*$/.test(id)) continue;
    seen.add(id);
    out.push({
      id,
      size: str(v.size, 60),
      option: v.option === null || v.option === undefined || v.option === '' ? null : str(v.option, 60),
      price: isPrice(v.price) ? v.price : null,
      weight: str(v.weight, 40),
      burnTime: str(v.burnTime, 40),
      image: str(v.image, 1000),
      fragrances: Array.isArray(v.fragrances) ? strList(v.fragrances) : null
    });
  }
  return out;
}

export function parseOptionLabel(v: unknown): OptionLabel {
  return (OPTION_LABELS as readonly string[]).includes(v as string) ? (v as OptionLabel) : null;
}
export const parseStringList = strList;
export function parseOptionImages(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, u] of Object.entries(v)) if (str(k, 60) && str(u, 1000)) out[str(k, 60)] = str(u, 1000);
  return out;
}

export const isPricedVariant = (v: ProductVariant) => isPrice(v.price);

/** Lowest priced variant's price, or 0 when none is priced. */
export function lowestVariantPrice(variants: ProductVariant[]): number {
  const prices = variants.filter(isPricedVariant).map((v) => v.price as number);
  return prices.length ? Math.min(...prices) : 0;
}

/** The fragrances a shopper may choose for this variant ([] = no fragrance choice). */
export function allowedFragrances(product: { fragrances?: string[] }, variant: ProductVariant): string[] {
  return variant.fragrances && variant.fragrances.length ? variant.fragrances : product.fragrances || [];
}

export function sizesOf(variants: ProductVariant[]): string[] {
  return [...new Set(variants.map((v) => v.size))];
}

export function findVariant(variants: ProductVariant[] | undefined, size: string, option: string | null): ProductVariant | undefined {
  return (variants || []).find((v) => v.size === size && (v.option ?? null) === (option ?? null));
}

/** Admin validation of a variant table (null = fine). */
export function validateVariants(variants: ProductVariant[], options: string[]): string | null {
  const ids = new Set<string>();
  for (const v of variants) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(v.id)) return `Variant id "${v.id}" may use only a–z, 0–9 and -.`;
    if (ids.has(v.id)) return `Variant id "${v.id}" appears twice.`;
    ids.add(v.id);
    if (!v.size.trim()) return `Variant ${v.id} needs a size.`;
    if (v.option !== null && !options.includes(v.option)) return `Variant ${v.id}: option "${v.option}" is not in the product's options.`;
    if (v.price !== null && !isPrice(v.price)) return `Variant ${v.id}: price must be above ₹0 (or empty = price coming soon).`;
  }
  return null;
}
