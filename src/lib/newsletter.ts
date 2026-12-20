/** Newsletter types and pure helpers shared by the server, the admin tab and tests. */
export type SubscriberStatus = 'subscribed' | 'unsubscribed';

export interface SubscriberRow {
  email: string;
  createdAt: string;
  status: SubscriberStatus;
  source: string;
  /** Set when the last copy to Resend failed; `npm run newsletter:sync` tries again. */
  syncError?: string;
}

export function searchSubscribers(rows: SubscriberRow[], q: string): SubscriberRow[] {
  const t = q.trim().toLowerCase();
  return t ? rows.filter((r) => [r.email, r.status, r.source].some((v) => v.toLowerCase().includes(t))) : rows;
}

/** Quote a CSV cell. Text a spreadsheet would run as a formula gets a leading apostrophe. */
const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

export function subscribersCsv(rows: SubscriberRow[]): string {
  return [['Email', 'Date', 'Status', 'Source'], ...rows.map((r) => [r.email, r.createdAt, r.status, r.source])].map((r) => r.map(cell).join(',')).join('\r\n');
}
