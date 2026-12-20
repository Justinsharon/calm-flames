import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { SignInModal } from './components/SignInPanel';


// Admin is owner-only: its code loads when the dashboard is opened.
const AdminDashboard = lazy(() => import('../components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));

/**
 * Every storefront route: header (over the page's photo, as on every board), the page, the footer. Wishlist, auth, account and admin stay the existing drawers and
 * modals for now (their redesign is Phase 4D); they render outside `.sf` so the dark theme
 * styles don't leak into them.
 */
export const StorefrontLayout: React.FC = () => {
  const location = useLocation();
  const [isAdminOpen, setIsAdminOpen] = useState(false);

  // New page: start at the top (but keep in-page #anchors working).
  // A link may ask to stay where it is (the scent family picker) with `state.keepScroll`.
  useEffect(() => {
    if (!location.hash) {
      if (!(location.state as { keepScroll?: boolean } | null)?.keepScroll) window.scrollTo(0, 0);
      return;
    }
    // The page (or the part the link names) may still be loading: look for it for a moment.
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const go = () => {
      const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (el) el.scrollIntoView();
      else if (tries++ < 20) timer = setTimeout(go, 100);
    };
    go();
    return () => clearTimeout(timer);
  }, [location.pathname, location.hash, location.state]);

  return (
    <>
      <div className="sf">
        <a href="#main" className="btn btn-pri" style={{ position: 'absolute', left: 12, top: -80, zIndex: 100 }} onFocus={(e) => (e.currentTarget.style.top = '12px')} onBlur={(e) => (e.currentTarget.style.top = '-80px')}>
          Skip to content
        </a>
        <Header />
        <main id="main" tabIndex={-1} style={{ outline: 'none' }}>
          <Suspense fallback={<div style={{ minHeight: '100vh' }} aria-busy="true" />}>
            <Outlet context={{ openAdmin: () => setIsAdminOpen(true) }} />
          </Suspense>
        </main>
        <Footer />
        <SignInModal />
      </div>

      {isAdminOpen && (
        <Suspense fallback={null}>
          <AdminDashboard isOpen onClose={() => setIsAdminOpen(false)} />
        </Suspense>
      )}
    </>
  );
};
