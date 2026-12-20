import React, { useMemo, useRef, useState } from 'react';
import { GiftBox3D, ribbonColour, type GiftBox3DHandle } from '../components/GiftBox3D';
import { Link } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { useCart } from '../../context/CartContext';
import type { Product } from '../../types';
import { allowedFragrances, type ProductVariant } from '../../lib/variants';
import { TAXONOMY_SEED_NAMES } from '../../lib/taxonomy';
import type { BuildABoxSettings } from '../../lib/storeSettings';
import { canAddToCart, formatInr } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { MAX_MESSAGE, lineKey, type BoxLineInput } from '../../lib/cartLines';
import { useDocumentMeta } from '../hooks/useMotion';
import { BoardPortal, Crumbs, Eyebrow, SoftPhoto } from '../components/Board';
import { Picture } from '../components/Picture';
import { EmptyNote } from '../components/ui';
import { NotFoundPage } from './NotFoundPage';
import { BOARD_HEROES } from '../lib/boardHeroes';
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
const EntryRow: React.FC<{ entry: BoxEntry; count: number; full: boolean; locked: boolean; onAdd: (slot: BoxSlot) => void; onRemove: () => void }> = ({ entry, count, full, locked, onAdd, onRemove }) => {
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
    <li className="b-pick">
      {img ? <ProductImage src={img} sizes="64px" maxWidth={400} fallbackWidths={[320]} /> : <span className="noimg" />}
      <span style={{ minWidth: 0 }}>
        <span className="b-serif" style={{ fontSize: 20, lineHeight: 1.2, display: 'block' }}>{name}</span>
        <span className="b-micro" style={{ letterSpacing: '.14em' }}>{entry.designs.length > 1 ? `${entry.designs.length} designs` : collName}</span>
        {(entry.designs.length > 1 || vs.length > 1) && (
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {entry.designs.length > 1 && (
              <select id={`${id}-design`} aria-label={`Design for ${name}`} className="b-in" value={designId} onChange={(e) => { setDesignId(e.target.value); const n = entry.designs.find((d) => d.id === e.target.value); setVariantId(n ? boxVariants(n)[0]?.id ?? null : null); }}>
                {entry.designs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            )}
            {vs.length > 1 && (
              <select id={`${id}-option`} aria-label={`${p.optionLabel || 'Option'} for ${name}`} className="b-in" value={v?.id} onChange={(e) => setVariantId(e.target.value)}>
                {vs.map((x) => <option key={x.id} value={x.id}>{x.option || x.size}</option>)}
              </select>
            )}
          </span>
        )}
      </span>
      <span className="b-qty" role="group" aria-label={`${name} in the box`}>
        <button type="button" onClick={onRemove} disabled={count === 0 || locked} aria-label={`Take one ${name} out of the box`}>−</button>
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
  const { addBox, lines, setQuantity, totalItems, quote } = useCart();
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
  /** Cart line key of the box just wrapped (the page then offers the cart, or reopening). */
  const [wrapped, setWrapped] = useState<string | null>(null);
  const boxRef = useRef<GiftBox3DHandle>(null);

  if (!cfg) return loading || settingsLoading ? <div style={{ minHeight: '80vh' }} /> : <NotFoundPage />;

  const current = size ?? cfg.sizes[0].count;
  const filled = slots.filter((s) => byId.has(s.productId));
  const chosen = filled.map((s) => byId.get(s.productId)!);
  const full = filled.length === current;
  const total = boxEstimate(cfg, current, addOns);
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

  const sizeName = (n: number) => cfg.sizes.find((s) => s.count === n)?.name || `Box of ${n}`;
  const line = (): Omit<BoxLineInput, 'kind' | 'quantity'> => ({ boxSize: current, ...boxLineContents(withFragrance(filled)), ribbon: ribbon || undefined, addOns, message: message.trim() || undefined });

  const wrap = async () => {
    // The lid closes with a bow first (instant without WebGL / with reduced motion).
    setClosing(true);
    await boxRef.current?.close();
    addBox(line());
    setWrapped(lineKey({ kind: 'box', ...line(), quantity: 1 }));
    setClosing(false);
  };
  /** Takes the box back out of the cart and opens the lid, so a change never orders two boxes. */
  const reopen = () => {
    const l = lines.find((x) => x.key === wrapped);
    if (l) setQuantity(l.key, l.quantity - 1);
    setWrapped(null);
    boxRef.current?.open();
  };
  const locked = closing || wrapped !== null;

  return (
    <>
      <section className="b-room" style={{ overflow: 'clip' }} aria-labelledby="h-bb">
        <SoftPhoto image={BOARD_HEROES.buildBox} mask="bot" />
        <div className="b-w b-split b-75" style={{ padding: '120px 0 80px', gap: 40 }}>
          <div className="b-stage">
            <div className="b-glow" style={{ left: 0, top: 40, width: 700, height: 700, maxWidth: '100%' }} aria-hidden="true" />
            <span className="b-ghost" style={{ left: 0, top: '2%', fontSize: 'min(260px, 30vw)' }} aria-hidden="true">Gift</span>
            <GiftBox3D
              ref={boxRef}
              count={current}
              items={chosen}
              ribbon={ribbon}
              note={message}
              fallback={<Picture image={BOARD_HEROES.buildBox} alt="Gift box of candles" className="still" sizes="(min-width: 960px) 660px, 100vw" />}
            />
            <p className="b-micro hint" style={{ position: 'absolute', left: 0, top: 0, zIndex: 2 }}>Drag to turn the box</p>
            <div className="b-hud" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '16px 22px', borderRadius: 22, display: 'flex', alignItems: 'center', gap: 18 }}>
              <span className="b-serif b-num" style={{ fontSize: 26, whiteSpace: 'nowrap' }} aria-live="polite">{filled.length} / {current}</span>
              <span className="b-bar" style={{ flex: 1 }} aria-hidden="true"><span style={{ width: `${(100 * filled.length) / current}%` }} /></span>
              <span className="b-micro">{sizeName(current)}</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
            <div className="b-hud b-pad" style={{ padding: 32, display: 'flex', flexDirection: 'column', gap: 22 }}>
              <div>
                <Crumbs items={[{ label: 'Home', to: paths.home() }, { label: 'Build your own box' }]} />
                <h1 id="h-bb" className="b-serif" style={{ margin: '12px 0 0', fontSize: 'clamp(2.6rem, 4vw, 58px)', lineHeight: 1 }}>
                  Build your <span className="b-script" style={{ fontSize: '1.05em' }}>own box</span>
                </h1>
                <p className="b-muted" style={{ margin: '14px 0 0' }}>Pick a box, then add candles from any collection. Each one is placed in the box as you add it.</p>
              </div>
              <div>
                <Eyebrow n="01" style={{ margin: '0 0 12px' }}>Choose a box</Eyebrow>
                <div role="radiogroup" aria-label="Box size" className="b-g b-g3 keep" style={{ gap: 10 }}>
                  {cfg.sizes.map((s) => (
                    <button key={s.count} type="button" role="radio" aria-checked={current === s.count} disabled={locked} className={`b-hud b-opt${current === s.count ? ' on' : ''}`} style={{ padding: 16, borderRadius: 20 }} onClick={() => chooseSize(s.count)}>
                      <span className="b-serif b-num" style={{ fontSize: 38, lineHeight: 1, display: 'block' }}>{s.count}</span>
                      <span className="b-micro" style={{ display: 'block', margin: '6px 0 8px', letterSpacing: '.14em' }}>{s.name || 'candles'}</span>
                      <span className="b-num" style={{ fontWeight: 700 }}>{formatInr(s.price)}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="b-hud b-pad" style={{ padding: '28px 28px 18px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 14, marginBottom: 16 }}>
                <Eyebrow n="02" style={{ margin: 0 }}>Add candles</Eyebrow>
                {collections.length > 1 && (
                  <select className="b-chip" aria-label="Collection" style={{ minWidth: 210 }} value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="">All collections ▾</option>
                    {collections.map((c) => <option key={c} value={c}>{TAXONOMY_SEED_NAMES.collections[c] || c}</option>)}
                  </select>
                )}
              </div>
              {loading ? null : entries.length === 0 ? (
                <EmptyNote>No candles are available for gift boxes right now.</EmptyNote>
              ) : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {shown.map((e) => (
                    <EntryRow key={e.key} entry={e} count={filled.filter(inEntry(e)).length} full={full || locked} locked={locked} onAdd={add} onRemove={() => removeFrom(e)} />
                  ))}
                </ul>
              )}
            </div>

            <div className="b-hud b-pad" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 20 }}>
              <Eyebrow n="03" style={{ margin: 0 }}>Wrap it</Eyebrow>
              {cfg.ribbons.length > 0 && (
                <div>
                  <p className="b-lab" id="ribbon-label" style={{ margin: '0 0 10px' }}>Ribbon</p>
                  <div role="radiogroup" aria-labelledby="ribbon-label" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {cfg.ribbons.map((r) => (
                      <button key={r} type="button" role="radio" aria-checked={ribbon === r} disabled={locked} className={`b-chip${ribbon === r ? ' on' : ''}`} onClick={() => setRibbon(ribbon === r ? '' : r)}>
                        <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 8, background: ribbonColour(r), border: '1px solid rgba(0,0,0,.15)' }} />
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {fragranceChoices.length > 0 && (
                <label className="b-lab">
                  Fragrance for the box
                  <select className="b-in" value={boxFragrance} disabled={locked} onChange={(e) => setBoxFragrance(e.target.value)}>
                    <option value="">Mixed (as listed on each candle)</option>
                    {fragranceChoices.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </label>
              )}
              <label className="b-lab">
                Gift note (optional) · it appears inside the lid
                <input className="b-in" maxLength={MAX_MESSAGE} value={message} disabled={locked} onChange={(e) => setMessage(e.target.value)} placeholder="Happy housewarming, with love" />
              </label>
              {cfg.addOns.length > 0 && (
                <div>
                  <p className="b-lab" style={{ margin: '0 0 10px' }}>Add-ons</p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {cfg.addOns.map((a) => {
                      const on = addOns.includes(a.name);
                      return (
                        <button key={a.name} type="button" aria-pressed={on} disabled={locked} className={`b-chip${on ? ' on' : ''}`} onClick={() => setAddOns(on ? addOns.filter((x) => x !== a.name) : [...addOns, a.name])}>
                          + {a.name} · {formatInr(a.price)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <hr className="b-hair" />
              {wrapped ? (
                <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'flex-start' }}>
                  <p className="b-serif" style={{ margin: 0, fontSize: 26 }}>Wrapped and <span className="b-script">added</span> to your cart</p>
                  <Link to={paths.cart()} className="b-btn pri" style={{ alignSelf: 'stretch' }}>View cart{total !== null ? ` · ${formatInr(total)}` : ''}</Link>
                  <button type="button" className="b-q" onClick={reopen}>Open the box to change something</button>
                </div>
              ) : (
                <>
                  <p style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', margin: 0 }}>
                    <span className="b-muted">Box total</span>
                    <span className="b-serif b-num" style={{ fontSize: 36 }}>{total !== null ? formatInr(total) : '…'}</span>
                  </p>
                  <button type="button" className="b-btn pri" style={{ width: '100%' }} disabled={!full || closing} onClick={() => void wrap()}>
                    {full ? `Add box to cart · ${total !== null ? formatInr(total) : ''}` : `Choose ${current - filled.length} more`}
                  </button>
                  <p className="b-muted" style={{ margin: 0, fontSize: 13 }}>One price for the box, whichever candles you choose. The lid closes when you add it to your cart.</p>
                </>
              )}
            </div>
          </div>
        </div>
      </section>
      <BoardPortal
        to={paths.cart()}
        image={BOARD_HEROES.cart}
        eyebrow="Continue · Your cart"
        before="Your"
        script="cart"
        text={totalItems ? `${totalItems} item${totalItems === 1 ? '' : 's'} in your cart${quote ? `: ${formatInr(quote.total)}` : ''}.` : 'Your cart is empty for now.'}
      />
    </>
  );
};
