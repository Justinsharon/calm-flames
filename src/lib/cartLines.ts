/**
 * Cart lines as sent to the server (/api/cart/quote, /api/orders/create). Shared by client and
 * server. A box is ONE line holding its size, chosen candles, ribbon, add-ons and note; the
 * server re-validates and prices it (the client never sends a price). Box pricing is flat: the
 * box size price is the whole price of the filled box.
 */
export interface ProductLineInput {
  kind?: 'product';
  productId: string;
  /** Required when the product has variants (size × option). */
  variantId?: string;
  /** Required when the chosen variant offers fragrances; must be one of them. */
  fragrance?: string;
  quantity: number;
}
export interface BoxLineInput {
  kind: 'box';
  /** Number of candles (must match a size in settings/store.buildABox). */
  boxSize: number;
  /** One entry per slot (a candle may repeat). */
  productIds: string[];
  /** Same length as productIds: the variant of each candle (for products with variants). */
  variantIds?: (string | null)[];
  /** Same length as productIds: optional fragrance per candle, from that product's own list. */
  fragrances?: (string | null)[];
  ribbon?: string;
  addOns?: string[];
  message?: string;
  quantity: number;
}
export type CartLineInput = ProductLineInput | BoxLineInput;

export const MAX_LINE_QTY = 100;
export const MAX_BOX_QTY = 10;
export const MAX_LINES = 50;
export const MAX_MESSAGE = 300;

export const isBoxLine = (l: CartLineInput): l is BoxLineInput => (l as BoxLineInput).kind === 'box';

/** One box slot as text: product, variant and fragrance. */
function boxSlotKey(l: BoxLineInput, i: number): string {
  const v = l.variantIds?.[i];
  const f = l.fragrances?.[i];
  return `${l.productIds[i]}${v ? `/${v}` : ''}${f ? `~${f}` : ''}`;
}

/** Stable key for a line (same box contents = same line). */
export function lineKey(l: CartLineInput): string {
  if (!isBoxLine(l)) return `p:${l.productId}${l.variantId ? `:${l.variantId}` : ''}${l.fragrance ? `:${l.fragrance}` : ''}`;
  const items = l.productIds.map((_, i) => boxSlotKey(l, i));
  return `b:${l.boxSize}:${items.sort().join(',')}:${l.ribbon || ''}:${[...(l.addOns || [])].sort().join(',')}:${l.message || ''}`;
}

/** Canonical form for idempotency fingerprints. */
export function normalizeLines(lines: CartLineInput[]): unknown[] {
  return lines
    .map((l) =>
      isBoxLine(l)
        ? {
            kind: 'box',
            boxSize: l.boxSize,
            productIds: l.productIds.map((_, i) => boxSlotKey(l, i)).sort(),
            ribbon: l.ribbon || '',
            addOns: [...(l.addOns || [])].sort(),
            message: (l.message || '').trim(),
            quantity: l.quantity
          }
        : { productId: String(l.productId).trim(), variantId: l.variantId || '', fragrance: l.fragrance || '', quantity: Number(l.quantity) }
    )
    .sort((a: any, b: any) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
