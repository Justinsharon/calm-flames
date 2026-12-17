import React from 'react';
import type { Product } from '../../types';
import { type ProductVariant, allowedFragrances, sizesOf } from '../../lib/variants';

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
    onChange({ ...value, size, option: opt });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {sizes.length > 1 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="lab" style={{ marginBottom: 8 }}>Size</legend>
          <div role="radiogroup" aria-label="Size" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {sizes.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={value.size === s} className={`chip${value.size === s ? ' on' : ''}`} onClick={() => pickSize(s)}>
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
          <div role="radiogroup" aria-label={p.optionLabel} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {options.map((o) => (
              <button key={o} type="button" role="radio" aria-checked={value.option === o} className={`chip${value.option === o ? ' on' : ''}`} onClick={() => onChange({ ...value, option: o })}>
                {p.optionImages?.[o] && <img src={p.optionImages[o]} alt="" style={{ width: 22, height: 22, borderRadius: 11, objectFit: 'cover' }} />}
                {o}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {frs.length > 0 && (
        <label className="lab" htmlFor="fragrance-pick">
          Fragrance
          <select id="fragrance-pick" className="in" value={value.fragrance} onChange={(e) => onChange({ ...value, fragrance: e.target.value })}>
            <option value="">Choose a fragrance…</option>
            {frs.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </label>
      )}
      {variant && (variant.weight || variant.burnTime) && (
        <p style={{ margin: 0, fontSize: 14, color: 'var(--color-muted)' }}>{[variant.weight, variant.burnTime && `${variant.burnTime} burn time`].filter(Boolean).join(' · ')}</p>
      )}
    </div>
  );
};
