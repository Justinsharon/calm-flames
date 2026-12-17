/**
 * Phase 4H3: server-rendered pages use a 60 s data snapshot. After an admin write the dashboard
 * asks the server to drop it, so the change shows on the next page load. Best effort: if this
 * fails the snapshot still expires within 60 s.
 */
export async function notifyStorefrontChanged(): Promise<void> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  try {
    const { auth } = await import('../lib/firebase');
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch('/api/admin/storefront-cache/invalidate', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  } catch {
    /* expires on its own */
  }
}

/** Wrap an admin write so a successful write refreshes the storefront snapshot. */
export function afterWrite<F extends (...args: any[]) => Promise<any>>(f: F): F {
  return (async (...args: Parameters<F>) => {
    const r = await f(...args);
    void notifyStorefrontChanged();
    return r;
  }) as F;
}
