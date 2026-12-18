import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { formatInr } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { sortJournal } from '../../lib/pages';
import { useDocumentMeta } from '../hooks/useMotion';
import { usePublishedPages } from '../hooks/usePages';
import { ButtonLink } from '../components/ui';
import { Room, Portal } from '../components/Room';
import { BOARD_HEROES, COLLECTION_HEROES, HOME_SLIDES } from '../lib/boardHeroes';
import { tokenStorageKey } from './CheckoutPage';

interface OrderView {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: 'razorpay' | 'cod';
  firstName: string;
  city: string;
  pincode: string;
  lines: { kind: string; name: string; detail?: string; quantity: number; total?: number }[];
  subtotal: number;
  discount: number;
  shipping: number;
  codFee: number;
  total: number;
  trackingUrl: string | null;
}

/** Token from the #t= fragment (never sent to the server in a URL), else this tab's storage. */
export function readViewToken(hash: string, orderNumber: string): string | null {
  const m = /(?:^#|&)t=([^&]+)/.exec(hash);
  if (m) {
    try {
      return decodeURIComponent(m[1]);
    } catch {
      return null;
    }
  }
  try {
    return sessionStorage.getItem(tokenStorageKey(orderNumber));
  } catch {
    return null;
  }
}

const SHIPPED = ['SHIPPED', 'DELIVERED'];

export const ConfirmedPage: React.FC = () => {
  useDocumentMeta('Order confirmed', 'Your order at The Calm Flame.');
  const { id = '' } = useParams();
  const { hash } = useLocation();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');
  const { pages: journal } = usePublishedPages('journal');
  const stories = useMemo(() => sortJournal(journal).slice(0, 3), [journal]);

  useEffect(() => {
    const token = readViewToken(hash, id);
    if (!token) {
      setState('missing');
      return;
    }
    let live = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      fetch(`/api/orders/${encodeURIComponent(id)}/view`, { headers: { 'X-Order-Token': token } })
        .then(async (r) => {
          if (!live) return;
          if (r.status === 404) return setState('missing');
          if (!r.ok) return setState('error');
          const d: OrderView = await r.json();
          setOrder(d);
          setState('ok');
          // Online payment confirming (verify/webhook in flight): check again a few times.
          if (d.paymentMethod === 'razorpay' && d.paymentStatus !== 'PAID' && tries++ < 6) timer = setTimeout(load, 4000);
        })
        .catch(() => live && setState('error'));
    void load();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [id, hash]);

  if (state === 'loading') return <div style={{ minHeight: '80vh' }} />;
  if (state !== 'ok' || !order) {
    return (
      <Room image={BOARD_HEROES.confirmed} soft eager label="Order">
        <div className="wrap" style={{ paddingTop: 170, paddingBottom: 140, minHeight: '70vh', textAlign: 'center' }}>
          <h1 className="h2x">
            We couldn't open <span className="script">this order</span>
          </h1>
          <p className="lede" style={{ margin: '20px auto 32px', maxWidth: 560 }}>
            {state === 'error'
              ? 'Something went wrong loading it. Please refresh in a moment.'
              : 'This page opens only from the browser that placed the order. Your confirmation email has the details, or contact us with your order number.'}
          </p>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
            <ButtonLink to={paths.shop()}>Continue shopping</ButtonLink>
            <ButtonLink to={paths.support()} variant="out">Contact us</ButtonLink>
          </div>
        </div>
      </Room>
    );
  }

  const paid = order.paymentStatus === 'PAID';
  const pending = order.paymentMethod === 'razorpay' && !paid;
  const items = order.lines.reduce((s, l) => s + l.quantity, 0);
  const shipped = SHIPPED.includes(order.status);
  const steps = [
    { t: 'Hand-packed', d: 'Wrapped in our studio', on: true },
    { t: 'Shipped', d: order.trackingUrl ? 'Tracking link below' : 'Tracking link by email', on: shipped },
    { t: 'Delivered', d: [order.city, order.pincode].filter(Boolean).join(' '), on: order.status === 'DELIVERED' }
  ];
  const story = stories[0];

  return (
    <>
      <Room image={BOARD_HEROES.confirmed} soft eager label="Order confirmed">
        <div className="wrap" style={{ textAlign: 'center', paddingTop: 170, paddingBottom: 100 }}>
          <div className="match" role="img" aria-label="A matchstick lighting up">
            <span className="m-glow" />
            <span className="m-stick" />
            <span className="m-head" />
            <span className="m-spark" />
            <span className="m-flame" />
          </div>
          <h1 className="h1x after-lit">
            <span className="script" style={{ fontSize: '1.15em', color: 'var(--color-rose)' }}>Thank you{order.firstName ? ',' : ''}</span> {order.firstName}
          </h1>
          <p className="lede after-lit" style={{ animationDelay: '1.9s', margin: '20px auto 0', maxWidth: 560 }} role="status">
            {pending ? (
              <>We're confirming the payment for order <strong>{order.orderNumber}</strong>. This usually takes a moment.</>
            ) : (
              <>Your order <strong>{order.orderNumber}</strong> is {order.paymentMethod === 'cod' ? 'placed' : 'confirmed'}. We have sent the details to your email.</>
            )}
          </p>
        </div>
      </Room>

      <section className="wrap" aria-label="What happens next" style={{ paddingBottom: 90 }}>
        <div className="hud" style={{ maxWidth: 900, margin: '-60px auto 0', padding: 'clamp(24px, 4vw, 44px) clamp(20px, 4vw, 48px)', position: 'relative' }}>
          <p className="micro" style={{ textAlign: 'center', margin: '0 0 24px' }}>What happens next</p>
          <ol className="grid-3" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 24 }}>
            {steps.map((s, i) => (
              <li key={s.t} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <span className={`step${s.on ? ' on' : ''}`}><b>{i + 1}</b></span>
                <p className="serif" style={{ fontSize: 26, margin: '12px 0 4px' }}>{s.t}</p>
                {s.d && <p className="muted" style={{ margin: 0, fontSize: 14 }}>{s.d}</p>}
              </li>
            ))}
          </ol>
          {order.trackingUrl && (
            <p style={{ margin: '24px 0 0', textAlign: 'center' }}>
              <a href={order.trackingUrl} target="_blank" rel="noopener noreferrer" className="lnk">Track your parcel</a>
            </p>
          )}
          <ul style={{ listStyle: 'none', margin: '30px 0 0', padding: '22px 0 0', borderTop: '1px solid rgba(244,237,231,.14)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {order.lines.map((l, i) => (
              <li key={i} className="sum-row">
                <span>
                  {l.name} × {l.quantity}
                  {l.detail && <span className="muted" style={{ display: 'block', fontSize: 13 }}>{l.detail}</span>}
                </span>
                {typeof l.total === 'number' && <span className="num">{formatInr(l.total)}</span>}
              </li>
            ))}
            {order.discount > 0 && <li className="sum-row"><span className="muted">Discount</span><span className="num">−{formatInr(order.discount)}</span></li>}
            <li className="sum-row"><span className="muted">Shipping</span><span className="num">{order.shipping ? formatInr(order.shipping) : 'Free'}</span></li>
            {order.codFee > 0 && <li className="sum-row"><span className="muted">Cash on delivery fee</span><span className="num">{formatInr(order.codFee)}</span></li>}
          </ul>
          <div className="sum-row" style={{ alignItems: 'baseline', marginTop: 22, paddingTop: 22, borderTop: '1px solid rgba(244,237,231,.14)' }}>
            <span>
              {items} item{items === 1 ? '' : 's'} · {order.paymentMethod === 'cod' ? 'Cash on delivery' : paid ? 'Paid online' : 'Payment confirming'}
            </span>
            <span className="serif num" style={{ fontSize: 26 }}>{formatInr(order.total)}</span>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 36, justifyContent: 'center' }}>
          <ButtonLink to={paths.shop()}>Continue shopping</ButtonLink>
          <ButtonLink to={paths.infoAll() + '#faq'} variant="out">Candle care guide</ButtonLink>
          <ButtonLink to={paths.support() + '#track'} variant="out">Track this order</ButtonLink>
        </div>
      </section>

      {story && (
        <Portal to={paths.journal(story.slug)} image={story.heroImage} eyebrow="Continue · From the Journal" before="While you" script="wait" text={story.title} cta="Read →" />
      )}
    </>
  );
};
