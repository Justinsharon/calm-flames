/** "Medium · Ivory · Sandalwood" for an order line (Phase 4G variants; empty for plain products). */
export function variantDetail(l: { size?: string | null; option?: string | null; fragrance?: string | null }): string {
  return [l.size, l.option, l.fragrance].filter((x): x is string => typeof x === 'string' && x.length > 0).join(' · ');
}
