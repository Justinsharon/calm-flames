/**
 * Phase 4I: "Delivers by <date>" for a pincode (POST /api/shipping/estimate). Renders nothing when
 * Shiprocket is not connected, so the cart and checkout look as before.
 */
import React, { useEffect, useState } from 'react';

export interface EstimateResponse {
  configured: boolean;
  serviceable?: boolean;
  codAvailable?: boolean;
  deliversBy?: string | null;
}

/** Pure: the line shown under the pincode. null = show nothing. */
export function estimateText(r: EstimateResponse | null, cod: boolean): string | null {
  if (!r || !r.configured) return null;
  if (!r.serviceable || !r.deliversBy) return cod && r.codAvailable === false ? 'Cash on delivery is not available for this pincode.' : 'Sorry, couriers do not reach this pincode yet.';
  const d = new Date(`${r.deliversBy}T00:00:00+05:30`);
  const label = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  return `Delivers by ${label}${cod && !r.codAvailable ? ' (prepaid only for this pincode)' : ''}.`;
}

async function fetchEstimate(pincode: string, cod: boolean): Promise<EstimateResponse | null> {
  try {
    const res = await fetch('/api/shipping/estimate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pincode, cod }) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Estimate for a pincode the shopper already typed (checkout). */
export const DeliveryEstimateLine: React.FC<{ pincode: string; cod?: boolean }> = ({ pincode, cod = false }) => {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    setText(null);
    if (!/^[1-9]\d{5}$/.test(pincode)) return;
    let live = true;
    const t = setTimeout(() => void fetchEstimate(pincode, cod).then((r) => live && setText(estimateText(r, cod))), 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [pincode, cod]);
  return text ? <p className="muted" aria-live="polite" style={{ margin: '4px 0 0', fontSize: 13 }}>{text}</p> : null;
};

/** Pincode box for the cart summary; `label` = the product page's version. Hidden when Shiprocket is not connected. */
export const DeliveryEstimateBox: React.FC<{ label?: string }> = ({ label }) => {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void fetch('/api/shipping/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => setEnabled(!!r?.configured))
      .catch(() => setEnabled(false));
  }, []);
  if (!enabled) return null;
  return (
    <form
      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!/^[1-9]\d{5}$/.test(pin)) return setText('Enter a 6-digit pincode.');
        setBusy(true);
        setText(estimateText(await fetchEstimate(pin, false), false) || 'Delivery estimate is unavailable right now.');
        setBusy(false);
      }}
    >
      {label && <label htmlFor="est-pin" className="pin-label">{label}</label>}
      <div style={{ display: 'flex', gap: 8 }}>
        {!label && <label htmlFor="est-pin" className="sr-only">Pincode for a delivery estimate</label>}
        <input id="est-pin" className="in" style={{ flex: 1, minWidth: 0 }} inputMode="numeric" maxLength={6} placeholder={label ? '560064' : 'Pincode for delivery date'} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="postal-code" />
        <button type="submit" className="btn btn-out" disabled={busy}>{busy ? '…' : 'Check'}</button>
      </div>
      {text && <p className="muted" aria-live="polite" style={{ margin: 0, fontSize: 13 }}>{text}</p>}
    </form>
  );
};
