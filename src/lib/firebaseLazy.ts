/**
 * Phase 4H3: the Firebase client SDK is loaded on demand, never in the first paint of a
 * server-rendered page. Storefront providers call `whenLive()` before subscribing.
 */
export const loadFirebase = () => import('./firebase');
export const loadFirestore = () => import('firebase/firestore');
export const loadAuth = () => import('firebase/auth');

let gate: Promise<void> | null = null;

/**
 * Resolves after the first paint. On a server-rendered page (snapshot present) it waits for an
 * idle moment so the SDK download and parse stay out of the first render; on client-only pages
 * (cart, checkout, account…) the data is needed now, so it resolves on the next frame.
 */
export function whenLive(): Promise<void> {
  if (typeof window === 'undefined') return new Promise(() => {});
  if (!gate) {
    const ssr = Boolean(window.__TCF_DATA__);
    gate = new Promise((resolve) => {
      const afterPaint = () => requestAnimationFrame(() => setTimeout(resolve, 0));
      if (!ssr) return afterPaint();
      const idle = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => void) | undefined;
      const start = () => (idle ? idle(() => resolve(), { timeout: 2500 }) : setTimeout(resolve, 1200));
      if (document.readyState === 'complete') start();
      else window.addEventListener('load', start, { once: true });
    });
  }
  return gate;
}

/** Subscribe once the SDK is loaded; the returned function unsubscribes (even before it loads). */
export function liveSubscription(start: () => Promise<() => void>): () => void {
  let stop: (() => void) | null = null;
  let cancelled = false;
  whenLive()
    .then(start)
    .then((u) => {
      if (cancelled) u();
      else stop = u;
    })
    .catch((e) => console.warn('Live data unavailable:', e));
  return () => {
    cancelled = true;
    stop?.();
  };
}
