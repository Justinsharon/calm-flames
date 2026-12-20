import React, { useState } from 'react';
import { normalizePhone } from '../../lib/checkoutForm';
import { checkSupportPhoto, sendSupportRequest, uploadSupportPhoto } from '../../services/supportService';
import { Button } from './ui';

const STATUS: Record<string, string> = {
  PAYMENT_PENDING: 'Placed: we are confirming the payment',
  RESERVED: 'Placed',
  CONFIRMED: 'Confirmed: being prepared in our studio',
  PROCESSING: 'Being hand-packed',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  RETURNING: 'Returning to our studio',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Not completed (payment not received)',
  FAILED: 'Not completed',
  RECONCILIATION_REQUIRED: 'Being checked by our team'
};

type TrackResult = { status: string; paymentMethod?: string; trackingUrl: string | null; orderNumber: string; courier?: string | null; trackingEvents?: { at: string; status: string; location: string }[] };

const STEPS = ['Order placed', 'Hand-packed', 'Shipped', 'Out for delivery', 'Delivered'];
/** How far along the timeline an order is; -1 when it is off it (cancelled, returning, unpaid). */
export function trackingStep(r: Pick<TrackResult, 'status' | 'trackingEvents'>): number {
  if (r.status === 'DELIVERED') return 4;
  if (r.status === 'SHIPPED') return (r.trackingEvents || []).some((e) => /out for delivery/i.test(e.status)) ? 3 : 2;
  if (r.status === 'PROCESSING') return 1;
  return ['CONFIRMED', 'RESERVED', 'PAYMENT_PENDING'].includes(r.status) ? 0 : -1;
}
/** The courier's most recent update, e.g. "In transit, Mumbai, 22 Nov". */
const latest = (r: TrackResult) => {
  const e = r.trackingEvents?.[r.trackingEvents.length - 1];
  return e ? [e.status, e.location, e.at].filter(Boolean).join(', ') : '';
};

/** Order number + checkout phone; the server checks both and returns status + tracking link only. */
export const TrackOrder: React.FC = () => {
  const [num, setNum] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<TrackResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="b-hud b-split b-track">
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
        onSubmit={async (e) => {
          e.preventDefault();
          setErr(null);
          setRes(null);
          if (!/^TCF-\d{6}$/i.test(num.trim())) return setErr('Order numbers look like TCF-123456.');
          if (!normalizePhone(phone)) return setErr('Enter the 10-digit mobile number used at checkout.');
          setBusy(true);
          try {
            const r = await fetch('/api/orders/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderNumber: num.trim().toUpperCase(), phone }) });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(d.error || 'We could not find that order.');
            setRes(d);
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="b-micro">Order status</p>
        <h2 className="b-h2" id="h-tr" style={{ fontSize: 'clamp(2.2rem, 4vw, 54px)' }}>
          Track your <span className="b-script">order</span>
        </h2>
        <label className="b-lab">Order number<input className="b-in" value={num} onChange={(e) => setNum(e.target.value)} autoComplete="off" placeholder="TCF-" /></label>
        <label className="b-lab">Phone number<input className="b-in" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="+91" /></label>
        <div><Button type="submit" disabled={busy}>{busy ? 'Looking…' : 'Track order'}</Button></div>
      </form>
      <div aria-live="polite" style={{ minWidth: 0, display: 'grid' }}>
        {res ? (
          <>
            <p className="b-serif b-num" style={{ margin: '0 0 22px', fontSize: 28 }}>
              {res.orderNumber} · <span className="b-rose">{res.paymentMethod === 'cod' && res.status === 'CONFIRMED' ? 'Confirmed · Pay on delivery' : STATUS[res.status] || res.status}</span>
            </p>
            {trackingStep(res) >= 0 && (
              <ol className="b-line">
                {STEPS.map((s, i) => (
                  <li key={s} className={i <= trackingStep(res) ? 'on' : undefined}>
                    <strong>{s}</strong>
                    {s === 'Shipped' && i <= trackingStep(res) && <span className="b-muted">{[res.courier || 'Shiprocket', latest(res)].filter(Boolean).join(' · ')}</span>}
                  </li>
                ))}
              </ol>
            )}
            {res.trackingUrl ? (
              <a href={res.trackingUrl} target="_blank" rel="noopener noreferrer" className="b-btn out">Track parcel</a>
            ) : (
              trackingStep(res) >= 0 && <span className="b-muted" style={{ fontSize: 14 }}>We'll add the courier tracking link when it ships.</span>
            )}
          </>
        ) : (
          <div className="b-empty">{err ? <p role="alert" className="b-err">{err}</p> : <span>Enter your order number and phone,<br />then press Track order.</span>}</div>
        )}
      </div>
    </div>
  );
};

/** The board's topics; "Damaged item" is sent as a damaged-item request, the rest as call-backs. */
const TOPICS = ['Order & delivery', 'Damaged item', 'Returns & refunds', 'Corporate gifting', 'Something else'];

/** Call-back / damaged-item request with an optional photo. */
export const SupportForm: React.FC = () => {
  const [topic, setTopic] = useState(TOPICS[0]);
  const type = topic === 'Damaged item' ? 'damaged' : 'callback';
  const [f, setF] = useState({ name: '', phone: '', orderNumber: '', message: '' });
  const [photo, setPhoto] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  if (state === 'sent') {
    return (
      <div className="hud" role="status" style={{ padding: 'clamp(28px, 5vw, 44px)', maxWidth: 940, textAlign: 'center' }}>
        <p className="script" style={{ fontSize: 'clamp(44px, 9vw, 60px)', margin: 0, lineHeight: 1 }}>Thank you</p>
        <p style={{ color: 'var(--color-muted)' }}>We will call you back within one working day.</p>
        {photoNote && <p style={{ color: '#F3B7AE' }}>{photoNote}</p>}
      </div>
    );
  }
  return (
    <form
      className="hud"
      style={{ padding: 'clamp(24px, 5vw, 44px)', maxWidth: 940 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        if (!f.name.trim()) return setErr('Enter your name.');
        if (!normalizePhone(f.phone)) return setErr('Enter a 10-digit Indian mobile number.');
        if (type === 'damaged' && !/^TCF-\d{6}$/i.test(f.orderNumber.trim())) return setErr('Add the order number (TCF-123456) for a damaged item.');
        if (!f.message.trim()) return setErr('Tell us how we can help.');
        setState('busy');
        try {
          const d = await sendSupportRequest({ type, ...f, message: `[${topic}] ${f.message.trim()}`, orderNumber: f.orderNumber.trim().toUpperCase() || undefined, withPhoto: Boolean(photo) });
          if (photo && d.uploadTicket) {
            try {
              await uploadSupportPhoto(d.id, d.uploadTicket, photo);
            } catch (pe: any) {
              setPhotoNote(`Your request was sent, but the photo did not upload (${pe?.message || 'error'}). We'll ask for it when we call.`);
            }
          }
          setState('sent');
        } catch (e: any) {
          setErr(e?.message || 'We could not send your request.');
          setState('idle');
        }
      }}
    >
      <h3 className="serif" style={{ margin: '0 0 22px', fontWeight: 400, fontSize: 'clamp(28px, 5vw, 36px)', lineHeight: 1.1 }}>
        Request a <span className="b-script">call back</span>
      </h3>
      <div className="b-form2">
        <label className="b-lab">Name<input className="b-in" value={f.name} onChange={set('name')} autoComplete="name" placeholder="Your name" maxLength={80} /></label>
        <label className="b-lab">Phone<input className="b-in" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" placeholder="+91" /></label>
        <label className="b-lab">Order number{type === 'damaged' ? '' : ' (optional)'}<input className="b-in" value={f.orderNumber} onChange={set('orderNumber')} placeholder="TCF-" /></label>
        <label className="b-lab">
          Topic
          <select className="b-in" value={topic} onChange={(e) => setTopic(e.target.value)}>
            {TOPICS.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label className="b-lab" style={{ gridColumn: '1 / -1' }}>How can we help?<textarea className="b-in" rows={4} value={f.message} onChange={set('message')} maxLength={960} placeholder="Tell us a little more" /></label>
        <label className="b-lab" style={{ gridColumn: '1 / -1' }}>
          Photo (for damaged items)
          <input
            className="b-in"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            style={{ paddingTop: 12 }}
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              const bad = file ? checkSupportPhoto(file) : null;
              setErr(bad);
              setPhoto(bad ? null : file);
              if (bad) e.target.value = '';
            }}
          />
        </label>
      </div>
      {err && <p role="alert" className="field-err" style={{ marginTop: 14 }}>{err}</p>}
      <div style={{ marginTop: 22 }}>
        <Button type="submit" disabled={state === 'busy'}>{state === 'busy' ? 'Sending…' : 'Send request'}</Button>
      </div>
    </form>
  );
};
