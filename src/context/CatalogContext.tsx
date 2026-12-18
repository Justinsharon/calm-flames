/**
 * Live product catalogue from Firestore `products` (the single source of truth).
 * Uses a realtime listener so price / stock / photo / active changes made in the admin
 * dashboard appear on the storefront without a redeploy or reload.
 */
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { liveSubscription, loadFirebase, loadFirestore } from '../lib/firebaseLazy';
import { useSnapshot } from '../lib/snapshotContext';
import { productFromDoc } from '../lib/productMapping';
import { sortProducts } from '../lib/catalogOrder';
import { Product } from '../types';
import type { ImageSet } from '../lib/imageSets';

interface CatalogContextType {
  /** Active, non-historical products in display order. */
  products: Product[];
  loading: boolean;
  error: string | null;
  getProductById: (id: string) => Product | undefined;
  /** Phase 4K-2: pre-generated sizes of a product photo, by its URL. */
  getImageSet: (url: string | undefined | null) => ImageSet | undefined;
}

const CatalogContext = createContext<CatalogContextType | undefined>(undefined);

export { sortProducts };

export const CatalogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Server-rendered pages start from the inlined snapshot (same data on server and client).
  const snapshot = useSnapshot();
  const [products, setProducts] = useState<Product[]>(() => (snapshot ? snapshot.products : []));
  const [loading, setLoading] = useState(!snapshot);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => liveSubscription(async () => {
    const [{ db }, { collection, onSnapshot, query, where }] = await Promise.all([loadFirebase(), loadFirestore()]);
    // Rules only allow public reads of active products, so the query must filter on isActive.
    const q = query(collection(db, 'products'), where('isActive', '==', true));
    return onSnapshot(
      q,
      (snapshot) => {
        const live = snapshot.docs
          .map((d) => productFromDoc(d.id, d.data()))
          .filter((p) => p.isActive && !p.isHistorical);
        setProducts(sortProducts(live));
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error('Could not load the product catalogue from Firestore:', err);
        // Keep a server snapshot on screen; only an empty page reports the error.
        if (!snapshot) setError('We could not load the collection right now. Please refresh in a moment.');
        setLoading(false);
      }
    );
  }), []);

  const value = useMemo<CatalogContextType>(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    // Phase 4K-2: photo URL → its pre-generated sizes (same data on server and client).
    const sets = new Map<string, ImageSet>();
    for (const p of products) for (const s of p.imageSets || []) if (!sets.has(s.src)) sets.set(s.src, s);
    return { products, loading, error, getProductById: (id) => byId.get(id), getImageSet: (url) => (url ? sets.get(url) : undefined) };
  }, [products, loading, error]);

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
};

/** Phase 4K-2: the sizes recorded for a photo URL, if any (works outside the provider too). */
export function useImageSet(url: string | undefined | null): ImageSet | undefined {
  return useContext(CatalogContext)?.getImageSet(url);
}

export function useCatalog(): CatalogContextType {
  const ctx = useContext(CatalogContext);
  if (!ctx) throw new Error('useCatalog must be used within a CatalogProvider');
  return ctx;
}
