import React, { useEffect, useState } from 'react';
import type { Product } from '../../types';
import { OPTION_LABELS, type OptionLabel, type ProductVariant, validateVariants, lowestVariantPrice } from '../../lib/variants';
import { saveProductVariants, uploadOptionImage } from '../../services/adminCatalogService';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

/**
 * Admin → Products → edit: options (colour / glass / design / card), fragrances and the variant
 * table (size × option, price, weight, burn time). An empty price = "Price coming soon" for that
 * variant (it cannot be bought). Saving recomputes the card price (lowest priced variant).
 */
export const VariantsEditor: React.FC<{ product: Product; onMessage: (m: string) => void }> = ({ product, onMessage }) => {
  const [label, setLabel] = useState<OptionLabel>(product.optionLabel ?? null);
  const [options, setOptions] = useState((product.options || []).join(', '));
  const [fragrances, setFragrances] = useState((product.fragrances || []).join(', '));
  const [optionImages, setOptionImages] = useState<Record<string, string>>(product.optionImages || {});
  const [rows, setRows] = useState<ProductVariant[]>(product.variants || []);
  const [prices, setPrices] = useState<string[]>((product.variants || []).map((v) => (v.price === null ? '' : String(v.price))));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    setLabel(product.optionLabel ?? null);
    setOptions((product.options || []).join(', '));
    setFragrances((product.fragrances || []).join(', '));
    setOptionImages(product.optionImages || {});
    setRows(product.variants || []);
    setPrices((product.variants || []).map((v) => (v.price === null ? '' : String(v.price))));
    // Reload only when a different product is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  const opts = list(options);
  const current = (): ProductVariant[] =>
    rows.map((r, i) => ({ ...r, price: prices[i].trim() === '' ? null : Number(prices[i]) }));
  const setRow = (i: number, patch: Partial<ProductVariant>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const addRow = () => {
    setRows([...rows, { id: '', size: '', option: opts[0] ?? null, price: null, weight: '', burnTime: '', image: '' }]);
    setPrices([...prices, '']);
  };
  const removeRow = (i: number) => {
    setRows(rows.filter((_, k) => k !== i));
    setPrices(prices.filter((_, k) => k !== i));
  };

  const save = async () => {
    setError(null);
    const vs = current().map((v) => ({ ...v, id: v.id || slug(`${product.id}-${v.size}-${v.option || ''}`) }));
    if (vs.some((v) => v.price !== null && !Number.isFinite(v.price))) return setError('Prices must be numbers (or empty).');
    const err = validateVariants(vs, opts);
    if (err) return setError(err);
    setBusy('save');
    try {
      const r = await saveProductVariants(product.id, { optionLabel: label, options: opts, fragrances: list(fragrances), optionImages, variants: vs });
      setRows(vs);
      onMessage(`${product.name}: ${vs.length} variants saved. Card price ${r.priceStatus === 'active' ? `₹${r.price}` : 'coming soon'}.`);
    } catch (e: any) {
      setError(e?.message || 'Could not save the variants.');
    } finally {
      setBusy(null);
    }
  };

  const upload = async (option: string, file: File | undefined) => {
    if (!file) return;
    setBusy(option);
    setError(null);
    try {
      const url = await uploadOptionImage(product.id, file);
      setOptionImages({ ...optionImages, [option]: url });
      // Variants of this option use the new photo too.
      setRows(rows.map((r) => (r.option === option ? { ...r, image: url } : r)));
      onMessage(`Photo for ${option} uploaded; press "Save variants" to keep it.`);
    } catch (e: any) {
      setError(e?.message || 'Upload failed.');
    } finally {
      setBusy(null);
    }
  };

  const input = 'w-full px-2 py-1.5 rounded-lg border border-[#DBC4A9] bg-white text-xs';
  const preview = lowestVariantPrice(current().filter((v) => v.price === null || Number.isFinite(v.price)));
  return (
    <div className="p-4 bg-[#FAF7F2] border border-[#E5DCCE] rounded-2xl space-y-3">
      <div className="flex justify-between items-center">
        <h5 className="text-xs font-bold text-[#1F1B18]">Sizes × options</h5>
        <span className="text-[11px] text-[#79716B]">Card price: {preview > 0 ? `from ₹${preview}` : 'coming soon'}</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="text-[11px] text-[#79716B]">
          Option type
          <select className={input} value={label ?? ''} onChange={(e) => setLabel((e.target.value || null) as OptionLabel)}>
            <option value="">None</option>
            {OPTION_LABELS.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-[#79716B]">
          Options (comma-separated)
          <input className={input} value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Ivory, Burgundy" />
        </label>
        <label className="text-[11px] text-[#79716B]">
          Fragrances (comma-separated)
          <input className={input} value={fragrances} onChange={(e) => setFragrances(e.target.value)} placeholder="Sandalwood, Vanilla" />
        </label>
      </div>
      {opts.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {opts.map((o) => (
            <label key={o} className="flex items-center gap-2 text-[11px] text-[#4A2F22] border border-[#E5DCCE] rounded-xl px-2 py-1 bg-white">
              {optionImages[o] ? <img src={optionImages[o]} alt="" className="w-8 h-8 rounded object-cover" /> : <span className="w-8 h-8 rounded bg-stone-200" />}
              {o}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="w-28 text-[10px]" disabled={busy !== null} onChange={(e) => upload(o, e.target.files?.[0])} aria-label={`Photo for ${o}`} />
              {busy === o && <span>Uploading…</span>}
            </label>
          ))}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-[#79716B] text-left">
            <tr>
              <th className="py-1 pr-2">Size</th>
              <th className="py-1 pr-2">Option</th>
              <th className="py-1 pr-2">Price ₹ (empty = coming soon)</th>
              <th className="py-1 pr-2">Weight</th>
              <th className="py-1 pr-2">Burn time</th>
              <th className="py-1 pr-2">Fragrances (override)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="align-top">
                <td className="pr-2 py-1"><input className={input} value={r.size} onChange={(e) => setRow(i, { size: e.target.value })} aria-label="Size" /></td>
                <td className="pr-2 py-1">
                  <select className={input} value={r.option ?? ''} onChange={(e) => setRow(i, { option: e.target.value || null })} aria-label="Option">
                    <option value="">—</option>
                    {opts.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </td>
                <td className="pr-2 py-1"><input className={input} inputMode="decimal" value={prices[i]} onChange={(e) => setPrices(prices.map((p, k) => (k === i ? e.target.value : p)))} aria-label="Price" /></td>
                <td className="pr-2 py-1"><input className={input} value={r.weight} onChange={(e) => setRow(i, { weight: e.target.value })} aria-label="Weight" /></td>
                <td className="pr-2 py-1"><input className={input} value={r.burnTime} onChange={(e) => setRow(i, { burnTime: e.target.value })} aria-label="Burn time" /></td>
                <td className="pr-2 py-1"><input className={input} value={(r.fragrances || []).join(', ')} onChange={(e) => setRow(i, { fragrances: list(e.target.value) })} placeholder="(product list)" aria-label="Fragrance override" /></td>
                <td className="py-1"><button type="button" className="text-[11px] text-red-700" onClick={() => removeRow(i)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={addRow} className="px-3 py-1.5 rounded-lg border border-[#DBC4A9] text-xs">+ Add variant</button>
        <button type="button" onClick={save} disabled={busy !== null} className="px-3 py-1.5 rounded-lg bg-[#2A2521] text-white text-xs font-bold disabled:opacity-50">{busy === 'save' ? 'Saving…' : 'Save variants'}</button>
      </div>
    </div>
  );
};
