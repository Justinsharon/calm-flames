import React, { useEffect, useState } from 'react';
import { listSubscribers } from '../../services/adminNewsletterService';
import { searchSubscribers, subscribersCsv, type SubscriberRow } from '../../lib/newsletter';

const PAGE = 200;

/** Admin → Subscribers: newsletter sign-ups (read-only), search and CSV export. */
export const SubscribersPanel: React.FC = () => {
  const [rows, setRows] = useState<SubscriberRow[] | null>(null);
  const [q, setQ] = useState('');
  const [max, setMax] = useState(PAGE);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    listSubscribers().then(setRows, (e) => setError(e.message));
  }, []);
  if (error) return <p className="text-xs text-red-700" role="alert">{error}</p>;
  if (!rows) return <p className="text-xs text-[#79716B]">Loading…</p>;
  const shown = searchSubscribers(rows, q);
  const active = rows.filter((r) => r.status === 'subscribed').length;
  const failed = rows.filter((r) => r.syncError).length;
  const download = () => {
    // The byte-order mark makes Excel read the file as UTF-8.
    const url = URL.createObjectURL(new Blob(['\uFEFF', subscribersCsv(shown)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `calm-flame-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h4 className="text-sm font-serif font-bold text-[#1F1B18]">
          {active} subscribed{rows.length > active && ` · ${rows.length - active} unsubscribed`}
        </h4>
        <div className="flex flex-wrap gap-2">
          <input type="search" aria-label="Search subscribers" placeholder="Search" value={q} onChange={(e) => { setQ(e.target.value); setMax(PAGE); }} className="px-3 py-1.5 text-xs rounded-lg border border-[#DBC4A9] bg-white" />
          <button type="button" onClick={download} disabled={shown.length === 0} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2A2521] text-white disabled:opacity-50">
            Export CSV ({shown.length})
          </button>
        </div>
      </div>
      {failed > 0 && <p className="text-xs text-amber-800">{failed} not copied to Resend yet. Run newsletter:sync to try again (docs/newsletter.md).</p>}
      {shown.length === 0 ? (
        <p className="text-xs text-[#79716B]">{rows.length ? 'No matches.' : 'No subscribers yet.'}</p>
      ) : (
        <div className="overflow-x-auto bg-white border border-[#E5DCCE] rounded-2xl">
          <table className="w-full text-xs text-left">
            <thead className="text-[#79716B] border-b border-[#E5DCCE]">
              <tr>{['Email', 'Date', 'Status', 'Source'].map((h) => <th key={h} scope="col" className="px-4 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {shown.slice(0, max).map((r) => (
                <tr key={r.email} className="border-b border-[#F1EAE0] last:border-0">
                  <td className="px-4 py-2 font-medium break-all">{r.email}</td>
                  <td className="px-4 py-2 whitespace-nowrap">{r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : ''}</td>
                  <td className="px-4 py-2">{r.status === 'subscribed' ? 'Subscribed' : 'Unsubscribed'}</td>
                  <td className="px-4 py-2">{r.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown.length > max && <button type="button" onClick={() => setMax(max + PAGE)} className="text-xs underline text-[#9E6D47] font-semibold">Show more ({shown.length - max})</button>}
    </div>
  );
};
