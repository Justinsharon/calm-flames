import React, { useMemo, useRef, useState } from 'react';
import { GiftBox3D, type GiftBox3DHandle } from '../components/GiftBox3D';
import { useNavigate } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { useCart } from '../../context/CartContext';
import type { Product } from '../../types';
import { allowedFragrances, type ProductVariant } from '../../lib/variants';
import { TAXONOMY_SEED_NAMES } from '../../lib/taxonomy';
import type { BuildABoxSettings } from '../../lib/storeSettings';
import { canAddToCart, formatInr } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { MAX_MESSAGE } from '../../lib/cartLines';
import { useDocumentMeta } from '../hooks/useMotion';
import { PageHero } from '../components/PageHero';
import { Button, EmptyNote } from '../components/ui';
import { NotFoundPage } from './NotFoundPage';
import { BOARD_HEROES, COLLECTION_HEROES, HOME_SLIDES } from '../lib/boardHeroes';
import { ProductImage } from '../components/ProductImage';

/**
 * Phase 4H2 (owner rules for the box). A product goes in boxes at ONE size, its
 * `boxSize`; the customer picks the colour/design option where it has options, and optionally a
 * fragrance from that product's own list. Pricing is flat: the box size price is the whole price.
 */

/** The variants that may go in a box: at the product's box size and priced. [] = none. */
export function boxVariants(p: Product): ProductVariant[] {
  const size = p.boxSize?.trim();
  if (!size) return [];
  return (p.variants || []).filter((v) => v.size === size && v.price !== null && v.price > 0 && (v.option === null || (p.options || []).includes(v.option)));
}

/** Candles that may go in a box: priced, active, in stock, with a box size set by the owner. */
export function boxEligibleProducts(products: Product[]): Product[] {
  return products.filter(
    (p) => canAddToCart(p) && Boolean(p.boxSize?.trim()) && p.inventoryStatus === 'in_stock' && ((p.variants || []).length === 0 || boxVariants(p).length > 0)
  );
}

/** One kind of box candle on the page: one product, or a family of designs (coconut, urli). */
export interface BoxEntry {
  key: string;
  label: string;
  collection?: string;
  /** More than one = the customer chooses the design. */
  designs: Product[];
}

/**
 * Products of one collection that go in boxes at the same size and have no options of their own
 * are designs of one candle (e.g. the coconut shells): they share one card with a design choice.
 */
export function boxEntries(eligible: Product[]): BoxEntry[] {
  const out: BoxEntry[] = [];
  const families = new Map<string, BoxEntry>();
  for (const p of eligible) {
    const plain = (p.options || []).length === 0 && p.collection;
    const famKey = plain ? `${p.collection}|${p.boxSize}` : '';
    const fam = famKey && eligible.filter((q) => (q.options || []).length === 0 && q.collection === p.collection && q.boxSize === p.boxSize).length > 1;
    if (fam) {
      const e = families.get(famKey);
      if (e) e.designs.push(p);
      else {
        const entry: BoxEntry = { key: `fam:${famKey}`, label: `${TAXONOMY_SEED_NAMES.collections[p.collection!] || p.name} · ${p.boxSize}`, collection: p.collection, designs: [p] };
        families.set(famKey, entry);
        out.push(entry);
      }
    } else out.push({ key: p.id, label: p.name, collection: p.collection, designs: [p] });
  }
  return out;
}

/** One filled slot, as sent to the server (which re-checks every field). */
export interface BoxSlot {
  productId: string;
  variantId: string | null;
  fragrance: string | null;
}

/** Box line contents for the cart (variantIds / fragrances only when any slot has one). */
export function boxLineContents(slots: BoxSlot[]): { productIds: string[]; variantIds?: (string | null)[]; fragrances?: (string | null)[] } {
  return {
    productIds: slots.map((s) => s.productId),
    ...(slots.some((s) => s.variantId) ? { variantIds: slots.map((s) => s.variantId) } : {}),
    ...(slots.some((s) => s.fragrance) ? { fragrances: slots.map((s) => s.fragrance) } : {})
  };
}

/**
 * What the customer sees while building: the owner's box size price (flat) plus any add-ons.
 * The server re-prices the box when it is quoted or ordered; this figure is never sent.
 */
export function boxEstimate(cfg: BuildABoxSettings, size: number, addOns: string[]): number | null {
  const s = cfg.sizes.find((z) => z.count === size);
  if (!s) return null;
  return s.price + cfg.addOns.filter((a) => addOns.includes(a.name)).reduce((t, a) => t + a.price, 0);
}

/**
 * One row in "Add candles" (board BuildBox.dc.html): photo · name and collection · design/colour
 * choice where there is one · − count +. Fragrance is chosen once for the whole box (step 03).
 */
const EntryRow: React.FC<{ entry: BoxEntry; count: number; full: boolean; onAdd: (slot: BoxSlot) => void; onRemove: () => void }> = ({ entry, count, full, onAdd, onRemove }) => {
  const [designId, setDesignId] = useState(entry.designs[0].id);
  const p = entry.designs.find((d) => d.id === designId) || entry.designs[0];
  const vs = boxVariants(p);
  const [variantId, setVariantId] = useState<string | null>(vs[0]?.id ?? null);
  const v = vs.find((x) => x.id === variantId) || vs[0];
  const img = (v?.option && p.optionImages?.[v.option]) || v?.image || p.cutoutImage || p.image;
  const id = `box-${entry.key.replace(/[^a-z0-9-]/gi, '-')}`;
  const collName = entry.collection ? TAXONOMY_SEED_NAMES.collections[entry.collection] || entry.collection : '';
  const name = entry.designs.length > 1 ? `${collName} · ${p.boxSize}` : p.name;
  return (
    <li className={`pick-row${count ? ' on' : ''}`}>
      {img ? <ProductImage src={img} sizes="64px" maxWidth={400} fallbackWidths={[320]} /> : <span className="noimg" />}
      <span className="pick-main">
        <span className="serif pick-name">{name}</span>
        <span className="micro pick-sub">{[collName, entry.designs.length > 1 ? null : p.boxSize].filter(Boolean).join(' · ')}</span>
        {(entry.designs.length > 1 || vs.length > 1) && (
          <span className="pick-opts">
            {entry.designs.length > 1 && (
              <select id={`${id}-design`} aria-label={`Design for ${name}`} className="in" value={designId} onChange={(e) => { setDesignId(e.target.value); const n = entry.designs.find((d) => d.id === e.target.value); setVariantId(n ? boxVariants(n)[0]?.id ?? null : null); }}>
                {entry.designs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            )}
            {vs.length > 1 && (
              <select id={`${id}-option`} aria-label={`${p.optionLabel || 'Option'} for ${name}`} className="in" value={v?.id} onChange={(e) => setVariantId(e.target.value)}>
                {vs.map((x) => <option key={x.id} value={x.id}>{x.option || x.size}</option>)}
              </select>
            )}
          </span>
        )}
      </span>
      <span className="qty" role="group" aria-label={`${name} in the box`}>
        <button type="button" onClick={onRemove} disabled={count === 0} aria-label={`Take one ${name} out of the box`}>−</button>
        <output aria-live="polite">{count}</output>
        <button type="button" disabled={full} onClick={() => onAdd({ productId: p.id, variantId: v?.id ?? null, fragrance: null })} aria-label={`Add ${p.name}${v?.option ? `, ${v.option}` : ''} to the box`}>+</button>
      </span>
    </li>
  );
};

export const BuildBoxPage: React.FC = () => {
  useDocumentMeta('Build your own box', 'Pick a box, then add candles from any collection. One price for the box, whichever candles you choose.');
  const { buildABox: cfg, loading: settingsLoading } = useStoreSettings();
  const { products, loading } = useCatalog();
  const { addBox } = useCart();
  const navigate = useNavigate();
  const eligible = useMemo(() => boxEligibleProducts(products), [products]);
  const byId = useMemo(() => new Map(eligible.map((p) => [p.id, p])), [eligible]);
  const entries = useMemo(() => boxEntries(eligible), [eligible]);
  const collections = useMemo(() => [...new Set(entries.map((e) => e.collection).filter((c): c is string => Boolean(c)))], [entries]);

  const [size, setSize] = useState<number | null>(null);
  const [slots, setSlots] = useState<BoxSlot[]>([]);
  const [filter, setFilter] = useState('');
  const [ribbon, setRibbon] = useState('');
  const [addOns, setAddOns] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [boxFragrance, setBoxFragrance] = useState('');
  const [closing, setClosing] = useState(false);
  const boxRef = useRef<GiftBox3DHandle>(null);

  if (!cfg) return loading || settingsLoading ? <div style={{ minHeight: '80vh' }} /> : <NotFoundPage />;

  const current = size ?? cfg.sizes[0].count;
  const filled = slots.filter((s) => byId.has(s.productId));
  const chosen = filled.map((s) => byId.get(s.productId)!);
  const full = filled.length === current;
  const total = boxEstimate(cfg, current, addOns);
  const step = !size ? 0 : !full ? 1 : 2;
  const inEntry = (e: BoxEntry) => (s: BoxSlot) => e.designs.some((d) => d.id === s.productId);
  const shown = filter ? entries.filter((e) => e.collection === filter) : entries;

  const chooseSize = (n: number) => {
    setSize(n);
    setSlots((p) => p.slice(0, n));
  };
  const add = (slot: BoxSlot) => {
    if (!size) setSize(current);
    setSlots((p) => (p.length < current ? [...p, slot] : p));
  };
  const removeFrom = (e: BoxEntry) =>
    setSlots((p) => {
      const i = p.map(inEntry(e)).lastIndexOf(true);
      return i < 0 ? p : [...p.slice(0, i), ...p.slice(i + 1)];
    });
  const removeAt = (i: number) => setSlots((p) => [...p.slice(0, i), ...p.slice(i + 1)]);
  // One fragrance for the box (board): applied to each candle whose own list has it; the others
  // stay as listed on that candle. The server re-checks every slot's fragrance.
  const fragranceChoices = [...new Set(chosen.flatMap((p) => p.fragrances || []))].sort();
  const withFragrance = (list: BoxSlot[]): BoxSlot[] =>
    list.map((s) => {
      const p = byId.get(s.productId);
      const v = p?.variants?.find((x) => x.id === s.variantId);
      const ok = boxFragrance && p && (v ? allowedFragrances(p, v) : p.fragrances || []).includes(boxFragrance);
      return { ...s, fragrance: ok ? boxFragrance : null };
    });
  const slotText = (s: BoxSlot) => {
    const p = byId.get(s.productId);
    const v = p?.variants?.find((x) => x.id === s.variantId);
    return [p?.name, v?.option, s.fragrance].filter(Boolean).join(' · ');
  };

  const hero = BOARD_HEROES.buildBox;
  const sizeName = (n: number) => cfg.sizes.find((s) => s.count === n)?.name;

  return (
    <>
      <PageHero
        image={hero}
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Build your own box' }]}
        eyebrow="Three steps · wrapped by hand"
        title={<>Build your own <span className="script">box</span></>}
        sub="Pick a box, then add candles from any collection. Each one is placed in the box as you add it."
        minHeight={480}
      />

      <section className="wrap" style={{ paddingTop: 48 }}>
        <ol style={{ listStyle: 'none', padding: 0, margin: '0 0 40px', display: 'flex', flexWrap: 'wrap', gap: '14px 28px' }} aria-label="Steps">
          {['Choose a box', 'Add candles', 'Wrap it'].map((t, i) => (
            <li key={t} className={`step${step >= i ? ' on' : ''}`} aria-current={step === i ? 'step' : undefined}>
              <b>{i + 1}</b>
              {t}
            </li>
          ))}
        </ol>

        <h2 className="serif" style={{ fontSize: 'clamp(1.8rem, 3.4vw, 40px)', fontWeight: 400, margin: '0 0 20px' }}>
          01 · Choose a <span className="script">box</span>
        </h2>
        <div role="radiogroup" aria-label="Box size" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
          {cfg.sizes.map((s) => (
            <button key={s.count} type="button" role="radio" aria-checked={current === s.count && size !== null} className="glass opt" onClick={() => chooseSize(s.count)} style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <span className="serif" style={{ fontSize: 44, lineHeight: 1 }}>{s.count}</span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span className="serif" style={{ fontSize: 22 }}>{s.name || `Box of ${s.count}`}</span>
                <span style={{ fontWeight: 700 }}>{formatInr(s.price)}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="wrap" style={{ paddingTop: 64 }}>
        <div className="two-col">
          <div style={{ minWidth: 0 }}>
            <h2 className="serif" style={{ fontSize: 'clamp(1.8rem, 3.4vw, 40px)', fontWeight: 400, margin: '0 0 20px' }}>
              02 · Add <span className="script">candles</span>
            </h2>
            {collections.length > 1 && (
              <div role="group" aria-label="Collection" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '0 0 20px' }}>
                {['', ...collections].map((c) => (
                  <button key={c || 'all'} type="button" aria-pressed={filter === c} className={`chip${filter === c ? ' on' : ''}`} onClick={() => setFilter(c)}>
                    {c ? TAXONOMY_SEED_NAMES.collections[c] || c : 'All collections'}
                  </button>
                ))}
              </div>
            )}
            {loading ? null : entries.length === 0 ? (
              <EmptyNote>No candles are available for gift boxes right now.</EmptyNote>
            ) : (
              <ul className="glass pick-list">
                {shown.map((e) => (
                  <EntryRow key={e.key} entry={e} count={filled.filter(inEntry(e)).length} full={full} onAdd={add} onRemove={() => removeFrom(e)} />
                ))}
              </ul>
            )}
          </div>

          <aside className="glass box-aside" aria-label="Your box" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p className="eyebrow" style={{ margin: 0 }}>Your box{sizeName(current) ? ` · ${sizeName(current)}` : ''}</p>
            <GiftBox3D
              ref={boxRef}
              count={current}
              items={chosen}
              ribbon={ribbon}
              note={message}
              fallback={
                <div className="box-stack" aria-hidden="true" style={{ height: '100%' }}>
                  {chosen.slice(-3).map((p, i) => (p.image ? <ProductImage key={`${p.id}${i}`} className={`b${i + 1}`} src={p.image} sizes="(min-width: 900px) 20vw, 50vw" maxWidth={800} /> : null))}
                </div>
              }
            />
            <p className="serif" style={{ fontSize: 22, margin: 0 }} aria-live="polite">
              {filled.length} / {current} chosen
            </p>
            <span className="bar" aria-hidden="true">
              <span style={{ transform: `scaleX(${filled.length / current})` }} />
            </span>
            {filled.length > 0 && (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {filled.map((s, i) => (
                  <li key={`${s.productId}-${i}`}>
                    <button type="button" className="chip" onClick={() => removeAt(i)} aria-label={`Remove ${slotText(s)} from the box`}>
                      {slotText(s)} ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="sum-row" style={{ fontWeight: 700 }}>
              <span>Box total</span>
              <span>{total !== null ? formatInr(total) : '…'}</span>
            </p>
            <p style={{ margin: 0, color: 'var(--color-muted)', fontSize: 14 }}>One price for the box, whichever candles you choose.</p>
          </aside>
        </div>
      </section>

      <section className="wrap" style={{ paddingTop: 64, paddingBottom: 110 }}>
        <h2 className="serif" style={{ fontSize: 'clamp(1.8rem, 3.4vw, 40px)', fontWeight: 400, margin: '0 0 20px' }}>
          03 · Wrap <span className="script">it</span>
        </h2>
        <div className="glass" style={{ padding: 'clamp(20px, 3vw, 36px)', display: 'flex', flexDirection: 'column', gap: 24 }}>
          {cfg.ribbons.length > 0 && (
            <div>
              <p className="lab" id="ribbon-label" style={{ margin: '0 0 10px' }}>Ribbon</p>
              <div role="radiogroup" aria-labelledby="ribbon-label" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {cfg.ribbons.map((r) => (
                  <button key={r} type="button" role="radio" aria-checked={ribbon === r} className={`chip${ribbon === r ? ' on' : ''}`} onClick={() => setRibbon(ribbon === r ? '' : r)}>
                    {r}
                  </button>
                ))}
              </div>
            </div>
          )}
          {fragranceChoices.length > 0 && (
            <label className="lab">
              Fragrance for the box
              <select className="in" value={boxFragrance} onChange={(e) => setBoxFragrance(e.target.value)}>
                <option value="">Mixed (as listed on each candle)</option>
                {fragranceChoices.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
          )}
          <label className="lab">
            Gift note (optional) · it appears inside the lid
            <textarea className="in" rows={3} maxLength={MAX_MESSAGE} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="We'll handwrite it on a card." />
          </label>
          {cfg.addOns.length > 0 && (
            <div>
              <p className="lab" style={{ margin: '0 0 10px' }}>Add-ons</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {cfg.addOns.map((a) => {
                  const on = addOns.includes(a.name);
                  return (
                    <button key={a.name} type="button" aria-pressed={on} className={`chip${on ? ' on' : ''}`} onClick={() => setAddOns(on ? addOns.filter((x) => x !== a.name) : [...addOns, a.name])}>
                      + {a.name} · {formatInr(a.price)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
            <Button
              disabled={!full || closing}
              onClick={async () => {
                // The lid closes with a bow first (instant without WebGL / with reduced motion).
                setClosing(true);
                await boxRef.current?.close();
                addBox({ boxSize: current, ...boxLineContents(withFragrance(filled)), ribbon: ribbon || undefined, addOns, message });
                navigate(paths.cart());
              }}
            >
              {full ? `Add box to cart · ${total !== null ? formatInr(total) : ''}` : `Choose ${current - filled.length} more`}
            </Button>
            <span style={{ color: 'var(--color-muted)', fontSize: 14 }}>{[ribbon && `${ribbon} ribbon`, message.trim() && 'handwritten note'].filter(Boolean).join(' · ') || 'The lid closes when you add it to your cart.'}</span>
          </div>
        </div>
      </section>
    </>
  );
};
