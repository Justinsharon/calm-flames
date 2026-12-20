import React, { lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { CartProvider } from './context/CartContext';
import { WishlistProvider } from './context/WishlistContext';
import { AuthProvider } from './context/AuthContext';
import { CatalogProvider } from './context/CatalogContext';
import { StoreSettingsProvider } from './context/StoreSettingsContext';
import { TaxonomyProvider } from './context/TaxonomyContext';
import { whenLive } from './lib/firebaseLazy';
import { SnapshotContext } from './lib/snapshotContext';
import type { SiteSnapshot } from './lib/siteSnapshot';
import { INFO_PAGE_SLUGS } from './lib/routes';
import { StorefrontLayout } from './storefront/StorefrontLayout';

// Pages are split per route so a product page loads only what it needs.
const HomePage = lazy(() => import('./storefront/pages/HomePage').then((m) => ({ default: m.HomePage })));
const CollectionPage = lazy(() => import('./storefront/pages/CollectionPage').then((m) => ({ default: m.CollectionPage })));
const ShopPage = lazy(() => import('./storefront/pages/ShopPage').then((m) => ({ default: m.ShopPage })));
const ProductPage = lazy(() => import('./storefront/pages/ProductPage').then((m) => ({ default: m.ProductPage })));
const ScentPage = lazy(() => import('./storefront/pages/ScentPage').then((m) => ({ default: m.ScentPage })));
const GiftingPage = lazy(() => import('./storefront/pages/GiftingPage').then((m) => ({ default: m.GiftingPage })));
const SupportPage = lazy(() => import('./storefront/pages/SupportPage').then((m) => ({ default: m.SupportPage })));
const NotFoundPage = lazy(() => import('./storefront/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));
const CartPage = lazy(() => import('./storefront/pages/CartPage').then((m) => ({ default: m.CartPage })));
const BuildBoxPage = lazy(() => import('./storefront/pages/BuildBoxPage').then((m) => ({ default: m.BuildBoxPage })));
const CheckoutPage = lazy(() => import('./storefront/pages/CheckoutPage').then((m) => ({ default: m.CheckoutPage })));
const ConfirmedPage = lazy(() => import('./storefront/pages/ConfirmedPage').then((m) => ({ default: m.ConfirmedPage })));
const SignInPage = lazy(() => import('./storefront/pages/SignInPage').then((m) => ({ default: m.SignInPage })));
const InfoAllPage = lazy(() => import('./storefront/pages/InfoAllPage').then((m) => ({ default: m.InfoAllPage })));
const UnsubscribePage = lazy(() => import('./storefront/pages/UnsubscribePage').then((m) => ({ default: m.UnsubscribePage })));
const AccountPage = lazy(() => import('./storefront/pages/AccountPage').then((m) => ({ default: m.AccountPage })));
const JournalPage = lazy(() => import('./storefront/pages/JournalPages').then((m) => ({ default: m.JournalPage })));
const ArticlePage = lazy(() => import('./storefront/pages/JournalPages').then((m) => ({ default: m.ArticlePage })));

/** Route table mirrors src/lib/routes.ts (also used by the server for titles and 404s). */
export function StorefrontRoutes() {
  return (
    <Routes>
      <Route element={<StorefrontLayout />}>
        <Route index element={<HomePage />} />
        <Route path="collections/:slug" element={<CollectionPage />} />
        <Route path="products/:slug" element={<ProductPage />} />
        <Route path="scent" element={<ScentPage />} />
        <Route path="scent/:family" element={<ScentPage />} />
        <Route path="gifting" element={<GiftingPage />} />
        <Route path="gifting/:occasion" element={<GiftingPage />} />
        <Route path="journal" element={<JournalPage />} />
        <Route path="journal/:slug" element={<ArticlePage />} />
        {INFO_PAGE_SLUGS.map((s) => (
          <Route key={s} path={s} element={<Navigate to={`/info#${s}`} replace />} />
        ))}
        <Route path="support" element={<SupportPage />} />
        <Route path="cart" element={<CartPage />} />
        <Route path="build-a-box" element={<BuildBoxPage />} />
        <Route path="checkout" element={<CheckoutPage />} />
        <Route path="order/:id/confirmed" element={<ConfirmedPage />} />
        <Route path="shop" element={<ShopPage />} />
        <Route path="info" element={<InfoAllPage />} />
        <Route path="sign-in" element={<SignInPage />} />
        <Route path="unsubscribe" element={<UnsubscribePage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

/** Data providers shared by the browser app and the server renderer (Phase 4H3). */
export function AppProviders({ snapshot, children }: { snapshot: SiteSnapshot | null; children: React.ReactNode }) {
  return (
    <SnapshotContext.Provider value={snapshot}>
      <AuthProvider>
        <CatalogProvider>
          <TaxonomyProvider>
            <StoreSettingsProvider>
              <CartProvider>
                <WishlistProvider>{children}</WishlistProvider>
              </CartProvider>
            </StoreSettingsProvider>
          </TaxonomyProvider>
        </CatalogProvider>
      </AuthProvider>
    </SnapshotContext.Provider>
  );
}

export default function App({ snapshot = null }: { snapshot?: SiteSnapshot | null }) {
  useEffect(() => {
    whenLive()
      .then(() => import('./lib/firebase'))
      .then((f) => f.testFirestoreConnection())
      .catch(() => {});
  }, []);
  return (
    <BrowserRouter>
      <AppProviders snapshot={snapshot}>
        <StorefrontRoutes />
      </AppProviders>
    </BrowserRouter>
  );
}
