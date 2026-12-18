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

/** Order number + checkout phone; the server checks both and returns status + tracking link only. */
export const TrackOrder: React.FC = () => {
  const [num, setNum] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ status: string; paymentMethod?: string; trackingUrl: string | null; orderNumber: string; courier?: string | null; trackingEvents?: { at: string; status: string; location: string }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="hud" style={{ display: 'flex', flexWrap: 'wrap', gap: 'clamp(28px, 5vw, 56px)', padding: 'clamp(24px, 5vw, 52px)', background: 'rgba(92,22,34,.3)' }}>
      <form
        style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: 16 }}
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
        <p className="micro" style={{ margin: 0 }}>Order status</p>
        <h2 className="h2x" style={{ fontSize: 'clamp(2.2rem, 5vw, 54px)' }}>
          Track your <span className="script" style={{ fontSize: '1.15em' }}>order</span>
        </h2>
        <label className="lab">Order number<input className="in" value={num} onChange={(e) => setNum(e.target.value)} autoComplete="off" placeholder="TCF-" /></label>
        <label className="lab">Phone used at checkout<input className="in" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="+91" /></label>
        <div><Button type="submit" disabled={busy}>{busy ? 'Looking…' : 'Track order'}</Button></div>
      </form>
      <div aria-live="polite" style={{ flex: '1 1 320px', minWidth: 0, minHeight: 220, border: '1px dashed rgba(244,237,231,.22)', borderRadius: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 24, gap: 10 }}>
        {err ? (
          <p role="alert" style={{ margin: 0, color: '#F3B7AE' }}>{err}</p>
        ) : res ? (
          <>
            <p className="serif" style={{ margin: 0, fontSize: 28 }}>
              {res.orderNumber} · <span style={{ color: 'var(--color-rose)' }}>{res.paymentMethod === 'cod' && res.status === 'CONFIRMED' ? 'Confirmed · Pay on delivery' : STATUS[res.status] || res.status}</span>
            </p>
            {!!res.trackingEvents?.length && (
              <ol aria-label="Parcel updates" style={{ listStyle: 'none', margin: 0, padding: 0, textAlign: 'left', fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6, maxWidth: '100%' }}>
                {res.trackingEvents.slice(-5).reverse().map((e, i) => (
                  <li key={i}>
                    <span style={{ fontWeight: i === 0 ? 700 : 400 }}>{e.status}</span>
                    <span className="muted">{[e.location, e.at].filter(Boolean).length ? ` · ${[e.location, e.at].filter(Boolean).join(' · ')}` : ''}</span>
                  </li>
                ))}
              </ol>
            )}
            {res.trackingUrl ? (
              <a href={res.trackingUrl} target="_blank" rel="noopener noreferrer" className="btn btn-out">Track parcel</a>
            ) : (
              <span className="muted" style={{ fontSize: 14 }}>We'll add the courier tracking link when it ships.</span>
            )}
          </>
        ) : (
          <span className="muted">Enter your order number and phone,<br />then press Track order.</span>
        )}
      </div>
    </div>
  );
};

/** Call-back / damaged-item request with an optional photo. */
export const SupportForm: React.FC = () => {
  const [type, setType] = useState<'callback' | 'damaged'>('callback');
  const [f, setF] = useState({ name: '', phone: '', email: '', orderNumber: '', preferredTime: '', message: '' });
  const [photo, setPhoto] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  if (state === 'sent') {
    return (
      <div className="hud" role="status" style={{ padding: 'clamp(28px, 5vw, 44px)', maxWidth: 940, textAlign: 'center' }}>
        <p className="script" style={{ fontSize: 'clamp(44px, 9vw, 60px)', margin: 0, lineHeight: 1 }}>Thank you</p>
        <p style={{ color: 'var(--color-muted)' }}>We've got your request and will call you back soon.</p>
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
          const d = await sendSupportRequest({ type, ...f, orderNumber: f.orderNumber.trim().toUpperCase() || undefined, email: f.email.trim() || undefined, withPhoto: Boolean(photo) });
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
      <h3 className="serif" style={{ margin: '0 0 22px', fontWeight: 400, fontSize: 'clamp(28px, 5vw, 36px)' }}>
        Request a <span className="script" style={{ color: 'var(--color-rose)' }}>call back</span>
      </h3>
      <div role="radiogroup" aria-label="What do you need?" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
        {([['callback', 'Call me back'], ['damaged', 'Damaged item']] as const).map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={type === v} className={`chip${type === v ? ' on' : ''}`} onClick={() => setType(v)}>{l}</button>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
        <label className="lab">Name<input className="in" value={f.name} onChange={set('name')} autoComplete="name" maxLength={80} /></label>
        <label className="lab">Phone<input className="in" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" placeholder="+91" /></label>
        <label className="lab">Email (optional)<input className="in" type="email" value={f.email} onChange={set('email')} autoComplete="email" /></label>
        <label className="lab">Order number{type === 'damaged' ? '' : ' (optional)'}<input className="in" value={f.orderNumber} onChange={set('orderNumber')} placeholder="TCF-" /></label>
        {type === 'callback' && <label className="lab">Best time to call (optional)<input className="in" value={f.preferredTime} onChange={set('preferredTime')} maxLength={60} placeholder="e.g. weekdays after 6 pm" /></label>}
        <label className="lab" style={{ gridColumn: '1 / -1' }}>How can we help?<textarea className="in" rows={4} value={f.message} onChange={set('message')} maxLength={1000} /></label>
        <label className="lab" style={{ gridColumn: '1 / -1' }}>
          Photo (optional · JPG, PNG or WebP up to 5 MB)
          <input
            className="in"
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
