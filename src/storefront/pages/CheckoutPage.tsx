import { codLine } from '../../lib/storeSettings';
import { DeliveryEstimateLine } from '../components/DeliveryEstimate';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCart, type CartQuote } from '../../context/CartContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { formatInr } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { INDIAN_STATES, type CheckoutCustomer, type CustomerErrors, validateCustomer } from '../../lib/checkoutForm';
import { useDocumentMeta } from '../hooks/useMotion';
import { payWithRazorpay, type RazorpayMethod } from '../lib/razorpay';
import { Button, ButtonLink } from '../components/ui';
import { Room } from '../components/Room';
import { Ticks } from './CartPage';
import type { ImageSource } from '../lib/backdrops';
import { useAuth } from '../../context/AuthContext';
import { variantDetail } from '../../lib/lineDetail';
import { getAddresses, saveAddress } from '../../services/accountService';
import { BOARD_HEROES, COLLECTION_HEROES, HOME_SLIDES } from '../lib/boardHeroes';
import { ProductImage } from '../components/ProductImage';

type Pay = RazorpayMethod | 'cod';
const PAY_OPTIONS: { id: Pay; label: string; sub: string }[] = [
  { id: 'upi', label: 'UPI', sub: 'GPay, PhonePe, Paytm' },
  { id: 'card', label: 'Card', sub: 'Credit or debit' },
  { id: 'netbanking', label: 'Netbanking', sub: 'All major banks' }
];

const EMPTY: CheckoutCustomer = { fullName: '', email: '', phone: '', addressLine1: '', addressLine2: '', city: '', state: '', pincode: '' };

export const tokenStorageKey = (orderNumber: string) => `tcf_order_view_${orderNumber}`;

function newAttemptKey(): string {
  const c = globalThis.crypto;
  return c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** Shown instead of the form while CHECKOUT_ENABLED is off (Phase 4), styled like the board. */
const OpeningSoon: React.FC<{ image?: ImageSource }> = ({ image }) => (
  <Room image={BOARD_HEROES.checkout} soft eager label="Checkout">
    <div className="wrap" style={{ paddingTop: 150, paddingBottom: 140, minHeight: '70vh' }}>
      <h1 className="h2x">
        Check<span className="script" style={{ fontSize: '1.15em' }}>out</span>
      </h1>
      <div className="hud" style={{ marginTop: 40, maxWidth: 680, padding: 'clamp(26px, 4vw, 44px)', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="micro" style={{ margin: 0 }}>Online checkout</span>
          <Ticks />
        </div>
        <p className="serif" style={{ margin: 0, fontSize: 'clamp(2rem, 4vw, 44px)', lineHeight: 1.05 }}>
          Opening <span className="script" style={{ color: 'var(--color-rose)' }}>soon</span>
        </p>
        <p className="lede" style={{ maxWidth: 560 }}>
          We're putting the finishing touches on our online checkout. Your cart is saved on this device, so it will be waiting for you when we open.
        </p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 6 }}>
          <ButtonLink to={paths.cart()}>Back to cart</ButtonLink>
          <ButtonLink to={paths.support()} variant="out">Contact us</ButtonLink>
        </div>
      </div>
    </div>
  </Room>
);

const Field: React.FC<{
  id: keyof CheckoutCustomer;
  label: string;
  value: string;
  error?: string;
  onChange: (v: string) => void;
  onBlur: () => void;
  type?: string;
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  maxLength?: number;
  optional?: boolean;
  wide?: boolean;
}> = ({ id, label, value, error, onChange, onBlur, type = 'text', autoComplete, inputMode, maxLength, optional, wide }) => (
  <label className={`lab${wide ? ' span-2' : ''}`} htmlFor={`co-${id}`}>
    {label}
    {optional && <span style={{ color: 'var(--color-taupe)' }}> (optional)</span>}
    <input
      id={`co-${id}`}
      className="in"
      type={type}
      value={value}
      autoComplete={autoComplete}
      inputMode={inputMode}
      maxLength={maxLength}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `co-${id}-err` : undefined}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
    />
    {error && (
      <p className="field-err" id={`co-${id}-err`}>
        {error}
      </p>
    )}
  </label>
);

export const CheckoutPage: React.FC = () => {
  useDocumentMeta('Checkout', 'Checkout at The Calm Flame.');
  const navigate = useNavigate();
  const { lines, inputs, couponCode, giftMessage, clearCart } = useCart();
  const { cod: codCfg } = useStoreSettings();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [form, setForm] = useState<CheckoutCustomer>(EMPTY);
  const [touched, setTouched] = useState<Partial<Record<keyof CheckoutCustomer, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [pay, setPay] = useState<Pay>('upi');
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef<{ fp: string; key: string } | null>(null);
  const { user, profile, getIdToken } = useAuth();
  const [hasSaved, setHasSaved] = useState<boolean | null>(null);
  const [saveForLater, setSaveForLater] = useState(false);

  // Signed in: prefill contact details and the default saved address (never overwrite typing).
  useEffect(() => {
    if (!user) return;
    let live = true;
    getAddresses(user.uid)
      .then((list) => {
        if (!live) return;
        setHasSaved(list.length > 0);
        setSaveForLater(list.length === 0);
        const a = list.find((x) => x.isDefault) || list[0];
        setForm((f) => {
          const blank = Object.values(f).every((v) => !v);
          if (!blank) return f;
          return a
            ? { fullName: a.fullName, email: profile?.email || '', phone: a.phone, addressLine1: a.addressLine1, addressLine2: a.addressLine2 || '', city: a.city, state: a.state, pincode: a.pincode }
            : { ...f, email: profile?.email || '', fullName: profile?.fullName || '' };
        });
      })
      .catch(() => live && setHasSaved(false));
    return () => {
      live = false;
    };
  }, [user, profile?.email, profile?.fullName]);

  useEffect(() => {
    let live = true;
    fetch('/api/checkout/readiness')
      .then((r) => r.json())
      .then((d) => live && setEnabled(d?.checkoutEnabled === true))
      .catch(() => live && setEnabled(false));
    return () => {
      live = false;
    };
  }, []);

  // Quote for the chosen payment method (COD adds its fee) — always the server's numbers.
  const method = pay === 'cod' ? 'cod' : 'razorpay';
  useEffect(() => {
    if (inputs.length === 0) return;
    let live = true;
    fetch('/api/cart/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: inputs, couponCode: couponCode || undefined, paymentMethod: method })
    })
      .then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))
      .then(({ ok, d }) => {
        if (!live) return;
        if (ok) {
          setQuote(d);
          setQuoteError(null);
        } else {
          setQuote(null);
          setQuoteError(d.error || 'We could not price your order.');
          // COD over the limit: fall back to online payment rather than block the page.
          if (method === 'cod') setPay('upi');
        }
      })
      .catch(() => live && setQuoteError('We could not reach the shop. Please try again.'));
    return () => {
      live = false;
    };
  }, [inputs, couponCode, method]);

  const errors: CustomerErrors = useMemo(() => validateCustomer(form), [form]);
  const show = (k: keyof CheckoutCustomer) => (submitted || touched[k] ? errors[k] : undefined);
  const set = (k: keyof CheckoutCustomer) => (v: string) => setForm((f) => ({ ...f, [k]: k === 'pincode' ? v.replace(/\D/g, '').slice(0, 6) : v }));
  const blur = (k: keyof CheckoutCustomer) => () => setTouched((t) => ({ ...t, [k]: true }));

  const backdrop = lines.flatMap((l) => (l.kind === 'product' ? [l.product.image] : l.products.map((p) => p.image))).find(Boolean);
  if (enabled === null) return <div style={{ minHeight: '80vh' }} />;
  if (!enabled) return <OpeningSoon image={backdrop} />;
  if (lines.length === 0) {
    return (
      <Room image={BOARD_HEROES.checkout} soft eager label="Checkout">
        <div className="wrap" style={{ paddingTop: 150, paddingBottom: 140, minHeight: '70vh' }}>
          <h1 className="h2x">
            Check<span className="script" style={{ fontSize: '1.15em' }}>out</span>
          </h1>
          <p className="lede" style={{ margin: '22px 0 32px' }}>Your cart is empty.</p>
          <ButtonLink to={paths.shop()}>Explore candles</ButtonLink>
        </div>
      </Room>
    );
  }

  const codShown = Boolean(codCfg);
  const codBlocked = quote ? !quote.cod.available : false;

  const placeOrder = async () => {
    setSubmitted(true);
    setError(null);
    if (Object.keys(errors).length > 0) {
      document.getElementById(`co-${Object.keys(errors)[0]}`)?.focus();
      return;
    }
    const body = { items: inputs, customer: form, paymentMethod: method, couponCode: couponCode || undefined, giftMessage: giftMessage.trim() || undefined };
    // Same cart + details + method = same attempt (the server returns the same order).
    const fp = JSON.stringify(body);
    if (!attempt.current || attempt.current.fp !== fp) attempt.current = { fp, key: newAttemptKey() };
    setBusy(true);
    try {
      const res = await fetch('/api/orders/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': attempt.current.key,
          // Signed in: the order is linked to the account (Orders tab, verified-buyer reviews).
          ...(user ? { Authorization: `Bearer ${await getIdToken()}` } : {})
        },
        body: JSON.stringify(body)
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status !== 409) attempt.current = null;
        throw new Error(d.error || 'We could not place your order. Please try again.');
      }
      if (user && saveForLater) {
        saveAddress(user.uid, { ...form, isDefault: !hasSaved }).catch(() => {});
      }
      if (d.viewToken) {
        try {
          sessionStorage.setItem(tokenStorageKey(d.orderNumber), d.viewToken);
        } catch {
          /* the token is in the URL fragment too */
        }
      }
      if (d.paymentMethod === 'razorpay') {
        if (!d.razorpayOrderId || !d.razorpayKeyId) throw new Error('Online payment is not available right now.');
        const r = await payWithRazorpay({
          keyId: d.razorpayKeyId,
          orderId: d.razorpayOrderId,
          amountPaise: Math.round(d.amount * 100),
          orderNumber: d.orderNumber,
          method: pay as RazorpayMethod,
          prefill: { name: form.fullName, email: form.email, contact: form.phone }
        });
        // The webhook also confirms the payment, so a failed call here is not final.
        await fetch('/api/payments/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...r, order_number: d.orderNumber })
        }).catch(() => null);
      }
      attempt.current = null;
      clearCart();
      navigate(paths.orderConfirmed(d.orderNumber, d.viewToken || undefined));
    } catch (e: any) {
      setError(e?.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const cta = busy ? 'Placing your order…' : quote ? (pay === 'cod' ? `Place order · ${formatInr(quote.total)}` : `Pay ${formatInr(quote.total)}`) : 'Place order';

  const contactDone = !errors.fullName && !errors.email && !errors.phone;
  const deliveryDone = !errors.addressLine1 && !errors.city && !errors.state && !errors.pincode;
  const lineImage = (l: (typeof lines)[number]) =>
    l.kind === 'box'
      ? l.products.find((p) => p.cutoutImage)?.cutoutImage || l.products.find((p) => p.image)?.image
      : (l.variant?.option && l.product.optionImages?.[l.variant.option]) || l.variant?.image || l.product.cutoutImage || l.product.image;

  return (
    <Room image={BOARD_HEROES.checkout} soft eager label="Checkout">
      <form
        noValidate
        className="wrap co-grid"
        style={{ paddingTop: 140, paddingBottom: 110 }}
        onSubmit={(e) => {
          e.preventDefault();
          void placeOrder();
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 40, minWidth: 0 }}>
          <div>
            <nav aria-label="Breadcrumb">
              <p className="micro">
                <Link to={paths.cart()} style={{ color: 'inherit' }}>Cart</Link> · <span aria-current="page">Checkout</span>
              </p>
            </nav>
            <h1 className="h2x">
              Check<span className="script" style={{ fontSize: '1.15em' }}>out</span>
            </h1>
            <ol aria-label="Steps" style={{ listStyle: 'none', padding: 0, margin: '24px 0 0', display: 'flex', flexWrap: 'wrap', gap: '12px 26px' }}>
              {['Contact', 'Delivery', 'Payment'].map((t, i) => (
                <li key={t} className={`step${i === 0 || (i === 1 && contactDone) || (i === 2 && contactDone && deliveryDone) ? ' on' : ''}`}>
                  <b>{i + 1}</b>
                  {t}
                </li>
              ))}
            </ol>
          </div>

          <fieldset className="co-fields">
            <legend className="micro">01 · Contact</legend>
            <Field id="fullName" label="Full name" autoComplete="name" value={form.fullName} error={show('fullName')} onChange={set('fullName')} onBlur={blur('fullName')} />
            <Field id="phone" label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} error={show('phone')} onChange={set('phone')} onBlur={blur('phone')} />
            <Field id="email" label="Email for your receipt" type="email" autoComplete="email" wide value={form.email} error={show('email')} onChange={set('email')} onBlur={blur('email')} />
          </fieldset>

          <fieldset className="co-fields">
            <legend className="micro">02 · Delivery address</legend>
            <Field id="addressLine1" label="House, street and area" autoComplete="address-line1" wide value={form.addressLine1} error={show('addressLine1')} onChange={set('addressLine1')} onBlur={blur('addressLine1')} />
            <div>
              <Field id="pincode" label="Pincode" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={form.pincode} error={show('pincode')} onChange={set('pincode')} onBlur={blur('pincode')} />
              <DeliveryEstimateLine pincode={form.pincode} cod={method === 'cod'} />
            </div>
            <Field id="city" label="City" autoComplete="address-level2" value={form.city} error={show('city')} onChange={set('city')} onBlur={blur('city')} />
            <label className="lab" htmlFor="co-state">
              State
              <select
                id="co-state"
                className="in"
                value={form.state}
                autoComplete="address-level1"
                aria-invalid={show('state') ? true : undefined}
                aria-describedby={show('state') ? 'co-state-err' : undefined}
                onChange={(e) => set('state')(e.target.value)}
                onBlur={blur('state')}
              >
                <option value="">Choose…</option>
                {INDIAN_STATES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              {show('state') && <p className="field-err" id="co-state-err">{show('state')}</p>}
            </label>
            <Field id="addressLine2" label="Landmark" optional autoComplete="address-line2" value={form.addressLine2 || ''} error={show('addressLine2')} onChange={set('addressLine2')} onBlur={blur('addressLine2')} />
            {user ? (
              <label className="span-2" style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 14 }}>
                <input type="checkbox" checked={saveForLater} onChange={(e) => setSaveForLater(e.target.checked)} /> Save this address to my account
              </label>
            ) : (
              <p className="span-2 muted" style={{ margin: 0, fontSize: 14 }}>
                Checking out as a guest. <Link to={paths.signIn('/checkout')} className="lnk">Sign in</Link> to use saved addresses.
              </p>
            )}
          </fieldset>

          <fieldset className="co-fields" style={{ display: 'block' }}>
            <legend className="micro">03 · Payment</legend>
            <div role="radiogroup" aria-label="Payment method" className="grid-2" style={{ gap: 12 }}>
              {PAY_OPTIONS.map((o) => (
                <button key={o.id} type="button" role="radio" aria-checked={pay === o.id} className="hud opt" style={{ borderRadius: 20 }} onClick={() => setPay(o.id)}>
                  <span className="serif" style={{ fontSize: 24 }}>{o.label}</span>
                  <span className="muted" style={{ fontSize: 13 }}>{o.sub}</span>
                </button>
              ))}
              {codShown && (
                <button type="button" role="radio" aria-checked={pay === 'cod'} className="hud opt" style={{ borderRadius: 20 }} disabled={codBlocked} onClick={() => setPay('cod')}>
                  <span className="serif" style={{ fontSize: 24 }}>Cash on delivery</span>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {codBlocked && quote?.cod.reason ? quote.cod.reason : codLine(codCfg!)}
                  </span>
                </button>
              )}
            </div>
            <p className="muted" style={{ margin: '14px 0 0', fontSize: 13 }}>
              {pay === 'cod' ? 'Pay in cash when your order arrives.' : 'Payments are processed by Razorpay. We never store card details.'}
            </p>
          </fieldset>
        </div>

        <aside className="hud summary" aria-label="Your order">
          <span className="micro" style={{ margin: 0 }}>Your order</span>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {lines.map((l, i) => {
              const img = lineImage(l);
              const name = l.kind === 'box' ? `Build your own box · ${l.input.boxSize} candles` : l.product.name;
              const detail = l.kind === 'product' && l.variant ? variantDetail({ size: l.variant.size, option: l.variant.option, fragrance: (l.input as { fragrance?: string }).fragrance }) : l.kind === 'box' ? l.products.map((p) => p.name).join(', ') : '';
              return (
                <li key={l.key} style={{ display: 'grid', gridTemplateColumns: '64px minmax(0, 1fr) auto', gap: 14, alignItems: 'center' }}>
                  <span className="mini-room" style={{ width: 64, height: 64, borderRadius: 14 }} aria-hidden="true">
                    {img ? <ProductImage src={img} sizes="64px" maxWidth={400} fallbackWidths={[320]} placeholder={false} style={{ padding: 6 }} /> : null}
                  </span>
                  <span style={{ fontSize: 15, lineHeight: 1.35, minWidth: 0 }}>
                    {name}
                    <br />
                    <span className="muted" style={{ fontSize: 13 }}>{detail ? `${detail} · ` : ''}Qty {l.quantity}</span>
                  </span>
                  <span className="num" style={{ fontWeight: 700 }}>{quote?.items[i] ? formatInr(quote.items[i].totalPrice) : '…'}</span>
                </li>
              );
            })}
          </ul>
          <hr className="hair" />
          {quoteError ? (
            <p role="alert" style={{ margin: 0, color: '#F3B7AE' }}>{quoteError}</p>
          ) : (
            <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p className="sum-row"><span className="muted">Subtotal</span><span className="num">{quote ? formatInr(quote.subtotal) : '…'}</span></p>
              {quote && quote.discount > 0 && <p className="sum-row"><span className="muted">Discount ({quote.couponCode})</span><span className="num">−{formatInr(quote.discount)}</span></p>}
              <p className="sum-row"><span className="muted">Shipping</span><span className="num">{quote ? (quote.shipping === 0 ? 'Free' : formatInr(quote.shipping)) : '…'}</span></p>
              {quote && quote.codFee > 0 && <p className="sum-row"><span className="muted">Cash on delivery fee</span><span className="num">{formatInr(quote.codFee)}</span></p>}
            </div>
          )}
          <hr className="hair" />
          <p className="sum-row" style={{ alignItems: 'baseline' }}>
            <span className="serif" style={{ fontSize: 24 }}>Total</span>
            <span className="serif num" style={{ fontSize: 36 }}>{quote ? formatInr(quote.total) : '…'}</span>
          </p>
          {error && <p role="alert" style={{ margin: 0, color: '#F3B7AE' }}>{error}</p>}
          <Button type="submit" disabled={busy || !quote}>{cta}</Button>
          <Link to={paths.cart()} className="lnk" style={{ textAlign: 'center' }}>Back to cart</Link>
        </aside>
      </form>
    </Room>
  );
};
