/**
 * Published site content from Firestore `pages`. Only `published == true` docs are readable by
 * visitors (firestore.rules), so queries always filter on it. Server-rendered pages start from
 * the inlined snapshot (Phase 4H3), then follow the realtime listener.
 */
import { useEffect, useState } from 'react';
import { liveSubscription, loadFirebase, loadFirestore } from '../../lib/firebaseLazy';
import { useSnapshot } from '../../lib/snapshotContext';
import type { SiteSnapshot } from '../../lib/siteSnapshot';
import { pageFromDoc, sortJournal, type PageType, type SitePage } from '../../lib/pages';

export function sortPagesOfType(type: PageType, list: SitePage[]): SitePage[] {
  return type === 'journal' ? sortJournal(list) : [...list].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

const fromSnapshot = (s: SiteSnapshot, type: PageType) => sortPagesOfType(type, s.pages.filter((p) => p.type === type && p.published));

export function usePublishedPages(type: PageType): { pages: SitePage[]; loading: boolean } {
  const snapshot = useSnapshot();
  const [pages, setPages] = useState<SitePage[]>(() => (snapshot ? fromSnapshot(snapshot, type) : []));
  const [loading, setLoading] = useState(!snapshot);
  useEffect(
    () =>
      liveSubscription(async () => {
        const [{ db }, { collection, onSnapshot, query, where }] = await Promise.all([loadFirebase(), loadFirestore()]);
        const q = query(collection(db, 'pages'), where('published', '==', true), where('type', '==', type));
        return onSnapshot(
          q,
          (snap) => {
            const list = snap.docs.map((d) => pageFromDoc(d.id, d.data())).filter((p): p is SitePage => Boolean(p && p.published));
            setPages(sortPagesOfType(type, list));
            setLoading(false);
          },
          () => {
            if (!snapshot) setPages([]);
            setLoading(false);
          }
        );
      }),
    [type]
  );
  return { pages, loading };
}

/** One published page by slug (null when missing or unpublished). */
export function usePage(slug: string | undefined): { page: SitePage | null; loading: boolean } {
  const snapshot = useSnapshot();
  const initial = () => (snapshot && slug ? snapshot.pages.find((p) => p.slug === slug && p.published) ?? null : null);
  const [page, setPage] = useState<SitePage | null>(initial);
  const [loading, setLoading] = useState(!snapshot && Boolean(slug));
  useEffect(() => {
    if (!slug) {
      setPage(null);
      setLoading(false);
      return;
    }
    if (!snapshot) setLoading(true);
    else setPage(initial());
    return liveSubscription(async () => {
      const [{ db }, { doc, onSnapshot }] = await Promise.all([loadFirebase(), loadFirestore()]);
      return onSnapshot(
        doc(db, 'pages', slug),
        (snap) => {
          const p = snap.exists() ? pageFromDoc(snap.id, snap.data()) : null;
          setPage(p && p.published ? p : null);
          setLoading(false);
        },
        () => {
          // unpublished docs are not readable by visitors: treat as missing
          setPage(null);
          setLoading(false);
        }
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
  return { page, loading };
}
