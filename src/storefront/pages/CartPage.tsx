import { DeliveryEstimateBox } from '../components/DeliveryEstimate';
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useCart, type CartLine } from '../../context/CartContext';
import { useCatalog } from '../../context/CatalogContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { canAddToCart, formatInr, productSubtitle } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { MAX_BOX_QTY, MAX_MESSAGE } from '../../lib/cartLines';
import { variantDetail } from '../../lib/lineDetail';
import { useDocumentMeta } from '../hooks/useMotion';

import { BoardCard, BoardPortal, BoardRoom } from '../components/Board';
import { codAbove } from '../lib/board';
import { BOARD_HEROES } from '../lib/boardHeroes';
import { Button, ButtonLink, QtyStepper } from '../components/ui';
import { ProductImage } from '../components/ProductImage';

/** Free-shipping line under the title (no box). Shown only when shipping is configured. */
export function shippingMessage(subtotal: number, threshold: number | null): { text: string; progress: number } | null {
  if (threshold === null || subtotal <= 0) return null;
  if (threshold === 0 || subtotal >= threshold) return { text: 'Your order ships free.', progress: 1 };
  return { text: `You're ${formatInr(threshold - subtotal)} away from free shipping.`, progress: Math.max(0, Math.min(1, subtotal / threshold)) };
}

const Line: React.FC<{ line: CartLine; total?: number }> = ({ line, total }) => {
  const { setQuantity, removeLine } = useCart();
  const title = line.kind === 'box' ? `Build your own box · ${line.input.boxSize} candles` : line.product.name;
  const image =
    line.kind === 'box'
      ? line.products.find((p) => p.cutoutImage || p.image)?.cutoutImage || line.products.find((p) => p.image)?.image
      : (line.variant?.option && line.product.optionImages?.[line.variant.option]) || line.variant?.image || line.product.cutoutImage || line.product.image;
  const sub =
    line.kind === 'box'
      ? [line.products.map((p) => p.name).join(', '), line.input.ribbon && `${line.input.ribbon} ribbon`, ...(line.input.addOns || [])].filter(Boolean).join(' · ')
      : line.variant
        ? variantDetail({ size: line.variant.size, option: line.variant.option, fragrance: (line.input as { fragrance?: string }).fragrance })
        : productSubtitle(line.product);
  const max = line.kind === 'box' ? MAX_BOX_QTY : typeof line.product.availableStock === 'number' && line.product.availableStock > 0 ? Math.min(100, line.product.availableStock) : 100;
  const photo = (
    <span className="mini-room" aria-hidden="true">
      <span className="glow" />
      {image ? <ProductImage src={image} sizes="110px" maxWidth={400} fallbackWidths={[320]} placeholder={false} /> : null}
    </span>
  );
  return (
    <li className="hud line-hud">
      {line.kind === 'product' ? (
        <Link to={paths.product(line.product)} aria-hidden="true" tabIndex={-1} style={{ display: 'block' }}>
          {photo}
        </Link>
      ) : (
        photo
      )}
      <div className="meta">
        {line.kind === 'product' ? (
          <Link to={paths.product(line.product)} className="serif nm" style={{ textDecoration: 'none' }}>
            {title}
          </Link>
        ) : (
          <span className="serif nm">{title}</span>
        )}
        {sub && <span className="muted" style={{ fontSize: 14 }}>{sub}</span>}
        {line.kind === 'box' && line.input.message && <span className="muted" style={{ fontSize: 13, fontStyle: 'italic' }}>“{line.input.message}”</span>}
        <span className="line-acts">
          <QtyStepper value={line.quantity} max={max} onChange={(n) => setQuantity(line.key, n)} label={`Quantity of ${title}`} />
          <button type="button" className="b-q" style={{ fontSize: 16 }} onClick={() => removeLine(line.key)} aria-label={`Remove ${title}`}>
            Remove
          </button>
        </span>
      </div>
      <span className="serif num line-total">{total !== undefined ? formatInr(total) : '…'}</span>
    </li>
  );
};

const EXTRAS = ['rose-flower', 'tulip-flower', 'daisy-flower'];

/** Decorative tick marks on the summary card (as on the board). */
export const Ticks: React.FC = () => (
  <span className="ticks" aria-hidden="true">
    {[14, 9, 9, 6, 6, 4, 9, 14, 4].map((h, i) => (
      <i key={i} style={{ height: h }} />
    ))}
  </span>
);

export const CartPage: React.FC = () => {
  useDocumentMeta('Your cart', 'Your cart at The Calm Flame.');
  const { lines, giftMessage, setGiftMessage, quote, quoteError, quoting, couponCode, setCouponCode, totalItems } = useCart();
  const { products, loading } = useCatalog();
  const { cod, buildABox, shipping } = useStoreSettings();
  const [codeDraft, setCodeDraft] = useState(couponCode);
  const { collections } = useTaxonomy();

  // Totals are always the server's. Before the first quote, nothing is shown as a number.
  const ship = quote ? shippingMessage(quote.subtotal, quote.freeShippingThreshold) : null;
  // The board's "Add a little extra": single flowers, then anything else small that is for sale.
  const suggestions = useMemo(() => {
    const inCart = new Set(lines.flatMap((l) => (l.kind === 'product' ? [l.product.id] : l.products.map((p) => p.id))));
    const free = products.filter((p) => canAddToCart(p) && !inCart.has(p.id));
    const flowers = EXTRAS.map((id) => free.find((p) => p.id === id)).filter((p): p is (typeof free)[number] => Boolean(p));
    return [...new Set([...flowers, ...free.filter((p) => p.collection === 'flower-candles'), ...free])].slice(0, 3);
  }, [lines, products]);
  const collName = (slug?: string | null) => collections.find((c) => c.slug === slug)?.name || '';
  const perFlower = suggestions.length > 0 && suggestions.every((p) => p.collection === 'flower-candles');
  const freeOver = quote?.freeShippingThreshold || 0;

  if (!loading && lines.length === 0) {
    return (
      <BoardRoom image={BOARD_HEROES.cart} className="cart-room" label="Your cart">
        <div className="b-w" style={{ paddingTop: 160, paddingBottom: 140, minHeight: '70vh' }}>
          <p className="b-micro">Your cart · 0 items</p>
          <h1 className="b-h2">
            Your <span className="b-script">cart</span>
          </h1>
          <p className="lede" style={{ margin: '22px 0 32px' }}>Your cart is empty.</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <ButtonLink to={paths.shop()}>Explore candles</ButtonLink>
            {buildABox && <ButtonLink to={paths.buildBox()} variant="out">Build your own box</ButtonLink>}
          </div>
        </div>
      </BoardRoom>
    );
  }

  return (
    <>
      <BoardRoom image={BOARD_HEROES.cart} className="cart-room" label="Your cart">
        <div className="b-w cart-grid" style={{ paddingTop: 140, paddingBottom: 100 }}>
          <div style={{ minWidth: 0 }}>
            <p className="b-micro" style={{ margin: '0 0 18px' }}>
              Your cart · <span className="num">{totalItems}</span> item{totalItems === 1 ? '' : 's'}
            </p>
            <h1 className="b-h2">
              Your <span className="b-script">cart</span>
            </h1>
            <ul style={{ listStyle: 'none', margin: '40px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 18 }} aria-label="Items in your cart">
              {lines.map((l, i) => (
                <Line key={l.key} line={l} total={quote?.items[i]?.totalPrice} />
              ))}
            </ul>
            {suggestions.length > 0 && (
              <div style={{ marginTop: 60 }}>
                <p className="b-micro" style={{ margin: '0 0 18px' }}>Add a little extra{perFlower ? ' · priced per flower' : ''}</p>
                <div className="b-g b-g3" style={{ gap: 20 }}>
                  {suggestions.map((p) => <BoardCard key={p.id} product={p} square sizes={false} note={collName(p.collection)} />)}
                </div>
              </div>
            )}
            <label className="b-lab" style={{ marginTop: 48 }}>
              Gift message (optional)
              <textarea className="b-in" rows={3} maxLength={MAX_MESSAGE} value={giftMessage} onChange={(e) => setGiftMessage(e.target.value)} placeholder="We'll handwrite it on a card." />
            </label>
          </div>

          <aside className="hud summary" aria-label="Order summary">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="b-micro" style={{ margin: 0 }}>Order summary</span>
              <Ticks />
            </div>
            {quoteError ? (
              <p role="alert" style={{ margin: 0, color: '#F3B7AE' }}>{quoteError}</p>
            ) : (
              <div aria-live="polite" aria-busy={quoting} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <p className="sum-row"><span className="muted">Subtotal</span><span className="num" style={{ fontWeight: 700 }}>{quote ? formatInr(quote.subtotal) : '…'}</span></p>
                {quote && quote.discount > 0 && <p className="sum-row"><span className="muted">Discount ({quote.couponCode})</span><span className="num">−{formatInr(quote.discount)}</span></p>}
                <p className="sum-row"><span className="muted">Shipping</span><span className="num">{quote ? (quote.shipping === 0 ? 'Free' : formatInr(quote.shipping)) : '…'}</span></p>
                {freeOver > 0 && <p className="muted" style={{ margin: '-8px 0 0', fontSize: 13 }}>Free over {formatInr(freeOver)}{shipping?.shippingFee ? ` · else ${formatInr(shipping.shippingFee)}` : ''}</p>}
                {ship && (
                  <div>
                    <span className="bar" aria-hidden="true">
                      <span style={{ transform: `scaleX(${ship.progress})` }} />
                    </span>
                    <p className="muted" style={{ margin: '8px 0 0', fontSize: 13 }}>{ship.text}</p>
                  </div>
                )}
              </div>
            )}
            <DeliveryEstimateBox />
            <form
              style={{ display: 'flex', gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                setCouponCode(codeDraft.trim().toUpperCase());
              }}
            >
              <label htmlFor="coupon" className="sr-only">Coupon code</label>
              <input id="coupon" className="b-in" style={{ flex: 1, minWidth: 0 }} placeholder="Coupon code" value={codeDraft} onChange={(e) => setCodeDraft(e.target.value)} autoComplete="off" />
              {couponCode ? (
                <button type="button" className="chip" onClick={() => { setCouponCode(''); setCodeDraft(''); }}>Remove</button>
              ) : (
                <button type="submit" className="chip" disabled={!codeDraft.trim()}>Apply</button>
              )}
            </form>
            {couponCode && quote?.couponMessage && (
              <p role="status" style={{ margin: 0, fontSize: 13, color: quote.discount > 0 ? 'var(--color-muted)' : '#F3B7AE' }}>{quote.couponMessage}</p>
            )}
            <hr className="hair" />
            <p className="sum-row" style={{ alignItems: 'baseline' }}>
              <span className="serif" style={{ fontSize: 24 }}>Total</span>
              <span className="serif num" style={{ fontSize: 36 }}>{quote ? formatInr(quote.total) : '…'}</span>
            </p>
            {quote && !quoteError ? <ButtonLink to={paths.checkout()}>Checkout securely</ButtonLink> : <Button disabled>Checkout securely</Button>}
            <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>
              UPI · Cards · Netbanking{cod ? ` · Cash on delivery${cod.codMinOrder > 0 ? ` above ${codAbove(cod)}` : ''}${cod.codFee > 0 ? ` (${formatInr(cod.codFee)} fee)` : ''}` : ''}
            </p>
          </aside>
        </div>
      </BoardRoom>
      <BoardPortal to={paths.checkout()} image={BOARD_HEROES.checkout} eyebrow="Continue · Checkout" before="Check" script="out" text={`UPI, cards, netbanking${cod ? `, or cash on delivery${cod.codMinOrder > 0 ? ` above ${codAbove(cod)}` : ''}` : ''}.`} />
    </>
  );
};
