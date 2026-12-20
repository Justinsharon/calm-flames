import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { inCollection, withProducts } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { inBoardOrder } from '../lib/board';
import { PersonIcon, Wordmark } from './ui';

/**
 * Header (every board): wordmark · Menu · account · Cart (n), over the page's opening photo. Menu opens a glass panel (Collections | Explore); closes on Escape, outside click
 * and navigation, and returns focus to the Menu button.
 */
export const Header: React.FC = () => {
  const [open, setOpen] = useState(false);
  const { totalItems } = useCart();
  const { buildABox } = useStoreSettings();
  const { user, profile, setIsAuthModalOpen } = useAuth();
  const { products } = useCatalog();
  const { collections } = useTaxonomy();
  const location = useLocation();
  const panelRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  const liveCollections = withProducts(inBoardOrder(collections), products, inCollection);

  useEffect(() => setOpen(false), [location.pathname]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>('a,button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!panelRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  const initial = (profile?.fullName || user?.email || '?').trim().charAt(0).toUpperCase();

  return (
    <header className="site-header overlay">
      <Link to={paths.home()} aria-label="The Calm Flame, home" className="logo">
        <Wordmark />
      </Link>
      <nav aria-label="Main">
        <button ref={btnRef} type="button" className="nav-btn" aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen((o) => !o)}>
          Menu
        </button>
        {user ? (
          <Link to={paths.account()} className="nav-btn" aria-label="Your account">
            <span className="avatar-initial">{initial}</span>
          </Link>
        ) : (
          <button type="button" className="nav-btn" aria-label="Sign in" onClick={() => setIsAuthModalOpen(true)}>
            <PersonIcon />
          </button>
        )}
        <Link to={paths.cart()} className="nav-btn" aria-label={`Cart, ${totalItems} item${totalItems === 1 ? '' : 's'}`}>
          Cart ({totalItems})
        </Link>
      </nav>
      {open && (
        <div ref={panelRef} id="site-menu" className="b-hud site-menu" role="dialog" aria-label="Site menu">
          <div>
            <p className="b-micro">Collections</p>
            <Link to={paths.shop()}>Shop all</Link>
            {liveCollections.map((c) => (
              <Link key={c.slug} to={paths.collection(c.slug)}>{c.name}</Link>
            ))}
          </div>
          <div>
            <p className="b-micro">Explore</p>
            <Link to={paths.scent()}>Shop by Scent</Link>
            <Link to={paths.gifting()}>Gifting</Link>
            {buildABox && <Link to={paths.buildBox()}>Build your own box</Link>}
            <Link to={paths.journal()}>Journal</Link>
            <Link to={paths.info('our-story')}>Our story</Link>
            <Link to={paths.support()}>Help &amp; Support</Link>
            {user ? <Link to={paths.account('favourites')}>Favourites</Link> : <Link to={paths.signIn('/account')}>Sign in · Favourites</Link>}
          </div>
        </div>
      )}
    </header>
  );
};
