import { auth } from '../lib/firebase';
import type { SubscriberRow } from '../lib/newsletter';

/** Admin only: the server checks the ID token and role (browsers cannot read the collection). */
export async function listSubscribers(): Promise<SubscriberRow[]> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Please sign in again.');
  const res = await fetch('/api/admin/newsletter/subscribers', { headers: { Authorization: `Bearer ${token}` } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || 'Could not load subscribers.');
  return d.subscribers;
}
