/**
 * Phase 4H3: the public data a server-rendered page was rendered from. The server reads it with
 * firebase-admin and inlines it as JSON (window.__TCF_DATA__); the client's providers start from
 * the same snapshot (so hydration matches) and then attach their realtime listeners.
 * Public data only: active products, taxonomy, store settings, published pages.
 */
import type { Product } from '../types';
import type { TaxonomyDoc, TaxonomyKind } from './taxonomy';
import type { StoreSettings } from './storeSettings';
import type { SitePage } from './pages';

export interface SiteSnapshot {
  products: Product[];
  taxonomy: Record<TaxonomyKind, TaxonomyDoc[]>;
  settings: StoreSettings;
  pages: SitePage[];
}

declare global {
  interface Window {
    __TCF_DATA__?: SiteSnapshot;
  }
}

/** JSON for an inline <script>: no value can close the tag or start a comment. */
export function snapshotScript(s: SiteSnapshot): string {
  const json = JSON.stringify(s).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<script>window.__TCF_DATA__=${json}</script>`;
}
