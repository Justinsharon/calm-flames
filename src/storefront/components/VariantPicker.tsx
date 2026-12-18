import React from 'react';
import type { Product } from '../../types';
import { type ProductVariant, allowedFragrances, sizesOf } from '../../lib/variants';
import { ProductImage } from './ProductImage';

export interface VariantChoice {
  size: string;
  option: string | null;
  fragrance: string;
}

/** First size that has a priced variant (else the first size), and its first option. */
export function initialChoice(p: Product): VariantChoice {
  const vs = p.variants || [];
  const first = vs.find((v) => v.price !== null) || vs[0];
  return { size: first?.size || '', option: first?.option ?? null, fragrance: '' };
}

/** Drop a chosen fragrance the newly chosen variant does not offer. */
export function keepFragrance(p: Product, c: VariantChoice): VariantChoice {
  const v = selectedVariant(p, c);
  return v && c.fragrance && !allowedFragrances(p, v).includes(c.fragrance) ? { ...c, fragrance: '' } : c;
}

/** The three callouts on the product stage: burn time + size, the chosen option, weight. */
export function productCallouts(p: Product, c: VariantChoice): { label: string; value: string; sub?: string }[] {
  const v = selectedVariant(p, c);
  const out: { label: string; value: string; sub?: string }[] = [];
  if (v?.burnTime) out.push({ label: 'Burn', value: v.burnTime, sub: v.size });
  if (p.optionLabel && c.option) out.push({ label: p.optionLabel, value: c.option });
  if (v?.weight) out.push({ label: 'Weight', value: v.weight, sub: v.size });
  return out.slice(0, 3);
}

/** The cut-out on the stage follows the chosen option (option image, else variant photo, else product cut-out). */
export function stageImage(p: Product, c: VariantChoice): string | undefined {
  const v = selectedVariant(p, c);
  return (c.option && p.optionImages?.[c.option]) || v?.image || p.cutoutImage || p.image || undefined;
}

export function selectedVariant(p: Product, c: VariantChoice): ProductVariant | undefined {
  return (p.variants || []).find((v) => v.size === c.size && (v.option ?? null) === (c.option ?? null));
}

/** Size, option (colour / glass / design / card) and fragrance choices for a product with variants. */
export const VariantPicker: React.FC<{ product: Product; value: VariantChoice; onChange: (c: VariantChoice) => void }> = ({ product: p, value, onChange }) => {
  const vs = p.variants || [];
  const sizes = sizesOf(vs);
  const forSize = vs.filter((v) => v.size === value.size);
  const options = (p.options || []).filter((o) => forSize.some((v) => v.option === o));
  const variant = selectedVariant(p, value);
  const frs = variant ? allowedFragrances(p, variant) : [];
  const pickSize = (size: string) => {
    const has = vs.some((v) => v.size === size && (v.option ?? null) === (value.option ?? null));
    const opt = has ? value.option : vs.find((v) => v.size === size)?.option ?? null;
    onChange(keepFragrance(p, { ...value, size, option: opt }));
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {sizes.length > 1 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="lab" style={{ marginBottom: 8 }}>Size</legend>
          <div role="group" aria-label="Size" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {sizes.map((s) => (
              <button key={s} type="button" aria-pressed={value.size === s} className={`chip${value.size === s ? ' on' : ''}`} onClick={() => pickSize(s)}>
                {s}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {p.optionLabel && options.length > 0 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="lab" style={{ marginBottom: 8 }}>
            {p.optionLabel}
            {value.option ? `: ${value.option}` : ''}
          </legend>
          <div role="group" aria-label={p.optionLabel} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {options.map((o) => (
              <button key={o} type="button" aria-pressed={value.option === o} className={`chip${value.option === o ? ' on' : ''}`} onClick={() => onChange(keepFragrance(p, { ...value, option: o }))}>
                {p.optionImages?.[o] && <ProductImage src={p.optionImages[o]} sizes="22px" maxWidth={400} fallbackWidths={[320]} style={{ width: 22, height: 22, borderRadius: 11, objectFit: 'cover' }} />}
                {o}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {frs.length > 0 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="lab" style={{ marginBottom: 8 }}>
            Fragrance{value.fragrance ? `: ${value.fragrance}` : ''}
          </legend>
          <div role="group" aria-label="Fragrance" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {frs.map((f) => (
              <button key={f} type="button" aria-pressed={value.fragrance === f} className={`chip${value.fragrance === f ? ' on' : ''}`} onClick={() => onChange({ ...value, fragrance: f })}>
                {f}
              </button>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
};
