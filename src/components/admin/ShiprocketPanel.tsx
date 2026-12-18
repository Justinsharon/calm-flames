/** Phase 4I: Shiprocket actions on the admin order panel (Ship, pickup location, cancel). */
import { useEffect, useState } from 'react';
import { cancelShipment, listPickupLocations, shipOrderNow, switchOrderPickup } from '../../services/dbService';

type Loc = { id: string; nickname: string; pincode: string; spoc: string; active: boolean };

export function ShiprocketPanel({ order, onChange }: { order: any; onChange: (msg: string) => void }) {
  const [locs, setLocs] = useState<Loc[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sr = order.shiprocket || {};
  const [pickup, setPickup] = useState<string>(sr.pickupLocation || '');

  useEffect(() => {
    listPickupLocations()
      .then((r) => {
        setConfigured(r.configured);
        setLocs(r.locations);
        if (!pickup) setPickup(r.locations.find((l) => l.active)?.id || '');
      })
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.orderId]);

  const run = async (fn: () => Promise<any>, done: (r: any) => string) => {
    setBusy(true);
    setError('');
    try {
      onChange(done(await fn()));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!configured) return <p className="text-[11px] text-[#79716B] pt-2">Shiprocket is not connected; use the tracking link below.</p>;
  const shipped = !!sr.awb;
  const cancelled = sr.status === 'cancelled';

  return (
    <div className="pt-2 space-y-2 border-t border-[#DBC4A9]">
      <p className="text-[11px] font-medium text-[#79716B]">
        Shiprocket: {cancelled ? 'cancelled' : shipped ? `AWB ${sr.awb}${sr.courier ? ` · ${sr.courier}` : ''}` : sr.status === 'created' ? `order ${sr.orderId} created` : sr.status === 'failed' ? `not created (${sr.error || 'error'})` : 'not sent yet'}
        {sr.lastStatus ? ` · ${sr.lastStatus}` : ''}
      </p>
      {!shipped && !cancelled && (
        <div className="flex flex-wrap gap-2 items-end">
          <label>
            <span className="block text-[11px] font-medium text-[#79716B] mb-1">Pickup location</span>
            <select
              value={pickup}
              disabled={busy || !locs}
              onChange={(e) => {
                const id = e.target.value;
                setPickup(id);
                if (sr.status === 'created') void run(() => switchOrderPickup(order.orderId, id), () => `Pickup for ${order.orderId} set to ${id}.`);
              }}
              className="px-3 py-2 text-xs rounded-lg border border-[#DBC4A9] bg-white"
            >
              {(locs || []).map((l) => (
                <option key={l.id} value={l.id} disabled={!l.active}>
                  {l.id} · {l.nickname} · {l.pincode}{l.active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy || !pickup}
            onClick={() => run(() => shipOrderNow(order.orderId, pickup), (r) => `${order.orderId} shipped: AWB ${r.awb}${r.courier ? ` (${r.courier})` : ''}. Pickup requested.`)}
            className="px-3 py-2 rounded-lg bg-[#7B1E2E] text-white text-xs font-bold disabled:opacity-50"
          >
            {busy ? 'Working…' : 'Ship'}
          </button>
        </div>
      )}
      {(sr.labelUrl || sr.invoiceUrl) && (
        <p className="text-xs flex gap-3">
          {sr.labelUrl && <a className="underline text-[#7B1E2E]" href={sr.labelUrl} target="_blank" rel="noreferrer">Download label</a>}
          {sr.invoiceUrl && <a className="underline text-[#7B1E2E]" href={sr.invoiceUrl} target="_blank" rel="noreferrer">Download invoice</a>}
        </p>
      )}
      {sr.orderId && !cancelled && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (confirm(`Cancel the Shiprocket order for ${order.orderId}?`)) void run(() => cancelShipment(order.orderId), () => `Shiprocket order for ${order.orderId} cancelled.`);
          }}
          className="text-[11px] underline text-[#79716B]"
        >
          Cancel shipment
        </button>
      )}
      {error && <p role="alert" className="text-[11px] text-red-700">{error}</p>}
    </div>
  );
}
