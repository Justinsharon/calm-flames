import { findImageSet } from '../../lib/imageSets';
import React from 'react';
import type { Product } from '../../types';
import { type ProductVariant, allowedFragrances, sizesOf } from '../../lib/variants';
import { resolveCallouts, type ResolvedCallout } from '../../lib/callouts';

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

/** The product stage's callouts for the choice (src/lib/callouts.ts). */
export function productCallouts(p: Product, c: VariantChoice): ResolvedCallout[] {
  return resolveCallouts(p, selectedVariant(p, c), c.option);
}

/** The cut-out on the stage follows the chosen option (option image, else variant photo, else product cut-out). */
export function stageImage(p: Product, c: VariantChoice): string | undefined {
  const v = selectedVariant(p, c);
  return (c.option && p.optionImages?.[c.option]) || v?.image || p.cutoutImage || p.image || undefined;
}

/**
 * Width ÷ height of the stage box, fixed while options change: the shape most option cut-outs
 * share (first on a tie), else the main cut-out's. Undefined when no photo size is known.
 */
export function stageRatio(p: Product): number | undefined {
  const of = (url?: string) => {
    const set = findImageSet(p.imageSets, url);
    return set && set.h > 0 ? set.w / set.h : undefined;
  };
  const ratios = (p.options || []).map((o) => of(p.optionImages?.[o])).filter((r): r is number => r !== undefined);
  const votes = ratios.map((r) => ratios.filter((x) => Math.abs(x - r) < 0.01).length);
  return ratios[votes.indexOf(Math.max(...votes))] ?? of(p.cutoutImage);
}

/** False when the stage has only a group photo: it is shown without callouts. */
export function hasCutout(p: Product, c: VariantChoice): boolean {
  return Boolean((c.option && p.optionImages?.[c.option]) || selectedVariant(p, c)?.image || p.cutoutImage);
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {sizes.length > 1 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="micro">Size</legend>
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
          <legend className="micro">
            {p.optionLabel}
          </legend>
          <div role="group" aria-label={p.optionLabel} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {options.map((o) => (
              <button key={o} type="button" aria-pressed={value.option === o} className={`chip${value.option === o ? ' on' : ''}`} onClick={() => onChange(keepFragrance(p, { ...value, option: o }))}>
                {o}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {frs.length > 0 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="micro">
            Fragrance{value.fragrance && <> · <span className="pick">{value.fragrance}</span></>}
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
