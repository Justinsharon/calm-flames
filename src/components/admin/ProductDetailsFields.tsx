import React from 'react';
import { Product } from '../../types';
import {
  COLLECTION_SLUGS,
  SCENT_FAMILY_SLUGS,
  OCCASION_SLUGS,
  PRODUCT_BADGE_TAGS,
  TAXONOMY_SEED_NAMES,
  isOneOf
} from '../../lib/taxonomy';
import { MAX_CALLOUTS, type ProductCallout, type StageCopy } from '../../lib/callouts';
import { splitList, type ProductDetailsUpdate } from '../../lib/adminValidation';

/** Editor form state (strings for inputs; blank = clear the field). */
export interface DetailsForm {
  collection: string;
  scentFamily: string;
  notesTop: string;
  notesHeart: string;
  notesBase: string;
  burnTimeHours: string;
  weightGrams: string;
  sizeCm: string;
  ingredients: string;
  shortDescription: string;
  description: string;
  badges: string[];
  occasions: string[];
  boxEligible: boolean;
  /** Phase 4H2: '' = not in gift boxes. */
  boxSize: string;
  mrp: string;
  /** Phase 4K-4: always three rows; a blank row is not saved. */
  callouts: ProductCallout[];
  /** Only saved when edited, so an untouched product can still be filled by the importer. */
  calloutsTouched: boolean;
  stage: StageCopy;
  stageTouched: boolean;
}

export function detailsFormFromProduct(p: Product): DetailsForm {
  const n = p.notes || p.scentNotes || {};
  return {
    collection: p.collection || '',
    // A legacy label with a slug equivalent ('Floral') is shown as that slug and saved as it on
    // the next save; one without ('Earthy') is kept as-is until changed.
    scentFamily: p.scentFamilySlug || p.scentFamily || '',
    notesTop: (n.top || []).join(', '),
    notesHeart: (n.heart || []).join(', '),
    notesBase: (n.base || []).join(', '),
    burnTimeHours: p.burnTimeHours !== undefined ? String(p.burnTimeHours) : '',
    weightGrams: p.weightGrams !== undefined ? String(p.weightGrams) : '',
    sizeCm: p.sizeCm || '',
    ingredients: p.ingredients || '',
    shortDescription: p.shortDescription || '',
    description: p.description || '',
    badges: (p.tags || []).filter((t) => (PRODUCT_BADGE_TAGS as readonly string[]).includes(t)),
    occasions: p.occasions || [],
    boxEligible: p.boxEligible === true,
    boxSize: p.boxSize || '',
    mrp: p.mrp !== undefined ? String(p.mrp) : '',
    callouts: Array.from({ length: MAX_CALLOUTS }, (_, i) => p.callouts?.[i] || { label: '', value: '' }),
    calloutsTouched: false,
    stage: p.stage || { title: '', script: '' },
    stageTouched: false
  };
}

/** Trim, and skip rows with no text at all (a half-filled row is kept so validation reports it). */
function calloutsFromForm(rows: ProductCallout[]): ProductCallout[] {
  return rows
    .map(({ sub, ...c }) => ({ ...c, label: c.label.trim(), value: c.value.trim(), ...(sub?.trim() ? { sub: sub.trim() } : {}) }))
    .filter((c) => c.label || c.value || 'sub' in c);
}

const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s));

export function detailsUpdateFromForm(f: DetailsForm): ProductDetailsUpdate {
  const top = splitList(f.notesTop);
  const heart = splitList(f.notesHeart);
  const base = splitList(f.notesBase);
  return {
    collection: f.collection || null,
    scentFamily: f.scentFamily || null,
    notes: top.length || heart.length || base.length ? { top, heart, base } : null,
    burnTimeHours: numOrNull(f.burnTimeHours),
    weightGrams: numOrNull(f.weightGrams),
    sizeCm: f.sizeCm.trim() || null,
    ingredients: f.ingredients.trim() || null,
    shortDescription: f.shortDescription.trim() || null,
    description: f.description.trim() || null,
    badges: f.badges,
    occasions: f.occasions,
    boxEligible: f.boxEligible,
    boxSize: f.boxSize.trim() || null,
    mrp: numOrNull(f.mrp),
    ...(f.stageTouched ? { stage: { title: f.stage.title.trim(), script: f.stage.script.trim(), ghost: (f.stage.ghost || '').trim(), note: (f.stage.note || '').trim() } } : {}),
    ...(f.calloutsTouched ? { callouts: calloutsFromForm(f.callouts) } : {})
  };
}

const input = 'w-full px-3 py-2 rounded-xl border border-[#DBC4A9] bg-white text-xs text-[#1F1B18]';
const label = 'block text-[11px] font-medium text-[#79716B] mb-1';

/**
 * `sizes` = the product's variant sizes: the box size must be one of them (a free-text field is
 * shown only for products without variants).
 */
export const ProductDetailsFields: React.FC<{ form: DetailsForm; onChange: (f: DetailsForm) => void; sizes?: string[] }> = ({ form, onChange, sizes = [] }) => {
  const set = (patch: Partial<DetailsForm>) => onChange({ ...form, ...patch });
  const setCallouts = (callouts: ProductCallout[]) => set({ callouts, calloutsTouched: true });
  const toggle = (key: 'badges' | 'occasions', v: string) =>
    set({ [key]: form[key].includes(v) ? form[key].filter((x) => x !== v) : [...form[key], v] } as Partial<DetailsForm>);
  const legacyScent = form.scentFamily && !isOneOf(SCENT_FAMILY_SLUGS, form.scentFamily);

  return (
    <div className="space-y-3 border-t border-[#E5DCCE] pt-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label}>Collection</label>
          <select value={form.collection} onChange={(e) => set({ collection: e.target.value })} className={input}>
            <option value="">— None —</option>
            {COLLECTION_SLUGS.map((s) => (
              <option key={s} value={s}>{TAXONOMY_SEED_NAMES.collections[s]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Scent Family</label>
          <select value={form.scentFamily} onChange={(e) => set({ scentFamily: e.target.value })} className={input}>
            <option value="">— None —</option>
            {legacyScent && <option value={form.scentFamily}>{form.scentFamily} (current)</option>}
            {SCENT_FAMILY_SLUGS.map((s) => (
              <option key={s} value={s}>{TAXONOMY_SEED_NAMES.scentFamilies[s]}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className={label}>Top notes</label>
          <input value={form.notesTop} onChange={(e) => set({ notesTop: e.target.value })} placeholder="comma separated" className={input} />
        </div>
        <div>
          <label className={label}>Heart notes</label>
          <input value={form.notesHeart} onChange={(e) => set({ notesHeart: e.target.value })} className={input} />
        </div>
        <div>
          <label className={label}>Base notes</label>
          <input value={form.notesBase} onChange={(e) => set({ notesBase: e.target.value })} className={input} />
        </div>
      </div>

      <div className="grid grid-cols-4 gap-3">
        <div>
          <label className={label}>Burn time (h)</label>
          <input type="number" min={0} value={form.burnTimeHours} onChange={(e) => set({ burnTimeHours: e.target.value })} className={input} />
        </div>
        <div>
          <label className={label}>Weight (g)</label>
          <input type="number" min={0} value={form.weightGrams} onChange={(e) => set({ weightGrams: e.target.value })} className={input} />
        </div>
        <div>
          <label className={label}>Size (cm)</label>
          <input value={form.sizeCm} onChange={(e) => set({ sizeCm: e.target.value })} placeholder="e.g. 8 x 10" className={input} />
        </div>
        <div>
          <label className={label}>MRP (₹, optional)</label>
          <input type="number" min={0} value={form.mrp} onChange={(e) => set({ mrp: e.target.value })} className={input} />
        </div>
      </div>

      <div>
        <label className={label}>Short description</label>
        <input value={form.shortDescription} onChange={(e) => set({ shortDescription: e.target.value })} className={input} />
      </div>
      <div>
        <label className={label}>Description</label>
        <textarea rows={3} value={form.description} onChange={(e) => set({ description: e.target.value })} className={input} />
      </div>
      <div>
        <label className={label}>Ingredients</label>
        <textarea rows={2} value={form.ingredients} onChange={(e) => set({ ingredients: e.target.value })} className={input} />
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#1F1B18]">
        <span className="text-[11px] font-medium text-[#79716B] w-full">Tags</span>
        {PRODUCT_BADGE_TAGS.map((t) => (
          <label key={t} className="flex items-center gap-1.5">
            <input type="checkbox" checked={form.badges.includes(t)} onChange={() => toggle('badges', t)} />
            {t}
          </label>
        ))}
        <label className="flex items-center gap-1.5 ml-auto">
          <input type="checkbox" checked={form.boxEligible} onChange={(e) => set({ boxEligible: e.target.checked })} />
          Build-a-box eligible
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="box-size">Build your own box: size that goes in boxes</label>
          {sizes.length > 0 ? (
            <select id="box-size" value={form.boxSize} onChange={(e) => set({ boxSize: e.target.value })} className={input}>
              <option value="">— Not in boxes —</option>
              {form.boxSize && !sizes.includes(form.boxSize) && <option value={form.boxSize}>{form.boxSize} (not a size of this product)</option>}
              {sizes.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          ) : (
            <input id="box-size" value={form.boxSize} onChange={(e) => set({ boxSize: e.target.value })} placeholder="blank = not in boxes" className={input} />
          )}
        </div>
        <p className="text-[11px] text-[#79716B] self-end">Customers pick the colour/design and (optionally) a fragrance per candle. The box price is the size price in Store settings.</p>
      </div>
      <fieldset className="space-y-2">
        <legend className={label}>Product page wording (blank = from the product name)</legend>
        <div className="grid grid-cols-2 gap-2">
          {([['title', 'Heading, e.g. Ribbed Pillar'], ['script', 'Script part, e.g. Candle'], ['ghost', 'Big word behind the candle'], ['note', 'Card note, e.g. Multiple heights']] as const).map(([k, ph]) => (
            <input key={k} aria-label={ph} value={form.stage[k] || ''} maxLength={60} placeholder={ph} onChange={(e) => set({ stage: { ...form.stage, [k]: e.target.value }, stageTouched: true })} className={input} />
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={label}>Callouts on the product photo (up to 3, in order)</legend>
        {form.callouts.map((c, i) => {
          const edit = (patch: Partial<ProductCallout>) => setCallouts(form.callouts.map((x, k) => (k === i ? { ...x, ...patch } : x)));
          // Wording moves; each place on the photo (dot + side) stays where it is.
          const swap = (j: number) =>
            setCallouts(
              form.callouts.map((x, k) => {
                if (k !== i && k !== j) return x;
                const from = form.callouts[k === i ? j : i];
                const { label: _l, value: _v, sub: _s, ...place } = x;
                return { ...place, label: from.label, value: from.value, ...(from.sub ? { sub: from.sub } : {}) };
              })
            );
          return (
            <div key={i} className="flex gap-2 items-center">
              <input aria-label={`Callout ${i + 1} label`} value={c.label} maxLength={60} placeholder="Label" onChange={(e) => edit({ label: e.target.value })} className={input} />
              <input aria-label={`Callout ${i + 1} value`} value={c.value} maxLength={60} placeholder="Value" onChange={(e) => edit({ value: e.target.value })} className={input} />
              <input aria-label={`Callout ${i + 1} sub-line`} value={c.sub || ''} maxLength={60} placeholder="Sub-line" onChange={(e) => edit({ sub: e.target.value })} className={input} />
              <button type="button" aria-label={`Move callout ${i + 1} up`} disabled={i === 0} onClick={() => swap(i - 1)} className="px-2 text-xs disabled:opacity-30">↑</button>
              <button type="button" aria-label={`Move callout ${i + 1} down`} disabled={i === form.callouts.length - 1} onClick={() => swap(i + 1)} className="px-2 text-xs disabled:opacity-30">↓</button>
              <button type="button" onClick={() => edit({ label: '', value: '', sub: '' })} className="px-2 text-xs underline">Clear</button>
            </div>
          );
        })}
        <p className="text-[11px] text-[#79716B]">{'{burn} {size} {weight} {colour}'} follow what the customer picks. All blank = Wax / Finish / Burn from the product&apos;s own details.</p>
      </fieldset>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#1F1B18]">
        <span className="text-[11px] font-medium text-[#79716B] w-full">Occasions</span>
        {OCCASION_SLUGS.map((o) => (
          <label key={o} className="flex items-center gap-1.5">
            <input type="checkbox" checked={form.occasions.includes(o)} onChange={() => toggle('occasions', o)} />
            {TAXONOMY_SEED_NAMES.occasions[o]}
          </label>
        ))}
      </div>
    </div>
  );
};
