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

/**
 * Phase 4K-2: after a product's photos change, the server makes the fixed sizes of any new photo
 * (AVIF/WebP/JPEG or PNG, 400–1600 px) with firebase-admin, records them on the product and then
 * refreshes the snapshot. Runs in the background: until it finishes the storefront shows the photo
 * through the /img resizer, so nothing waits on it.
 */
export async function refreshProductImageSets(productId: string): Promise<void> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  try {
    const { auth } = await import('../lib/firebase');
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch(`/api/admin/products/${encodeURIComponent(productId)}/image-sets`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  } catch {
    /* images:backfill catches anything missed */
  }
}

/** Like afterWrite, for writes that change a product's photos (`productId` is the first argument's id). */
export function afterPhotoWrite<F extends (...args: any[]) => Promise<any>>(f: F, productIdOf: (...args: Parameters<F>) => string): F {
  return (async (...args: Parameters<F>) => {
    const r = await f(...args);
    void notifyStorefrontChanged();
    void refreshProductImageSets(productIdOf(...args));
    return r;
  }) as F;
}

/** Wrap an admin write so a successful write refreshes the storefront snapshot. */
export function afterWrite<F extends (...args: any[]) => Promise<any>>(f: F): F {
  return (async (...args: Parameters<F>) => {
    const r = await f(...args);
    void notifyStorefrontChanged();
    return r;
  }) as F;
}
