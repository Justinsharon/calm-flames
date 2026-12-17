import React, { useMemo } from 'react';
import { Link } from 'react-router';
import { paths } from '../../lib/routes';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { inCollection, withProducts } from '../../lib/storefront';
import { studioFromContact, telHref } from '../../lib/studio';
import { usePage } from '../hooks/usePages';
import { Wordmark } from './ui';

/** Footer (2027 boards): shop links, help, and the studio details from the owner's Contact page. */
export const Footer: React.FC = () => {
  const { buildABox } = useStoreSettings();
  const { products } = useCatalog();
  const { collections } = useTaxonomy();
  const { page: contact } = usePage('contact');
  const studio = useMemo(() => studioFromContact(contact?.body), [contact?.body]);
  const live = withProducts(collections, products, inCollection);
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div>
          <Wordmark size="lg" />
          <p style={{ fontSize: 14, margin: '18px 0 0', maxWidth: 260 }}>Hand-poured soy candles from our studio in Bengaluru.</p>
        </div>
        <nav aria-label="Shop">
          <p className="micro">Shop</p>
          {live.map((c) => (
            <Link key={c.slug} to={paths.collection(c.slug)}>{c.name}</Link>
          ))}
          {buildABox && <Link to={paths.buildBox()}>Build your own box</Link>}
        </nav>
        <nav aria-label="Help">
          <p className="micro">Help</p>
          <Link to={`${paths.support()}#track`}>Track an order</Link>
          <Link to={paths.info('shipping')}>Shipping</Link>
          <Link to={paths.info('returns')}>Returns</Link>
          <Link to={paths.info('faq')}>Care guide</Link>
          <Link to={paths.info('contact')}>Contact</Link>
          <Link to={paths.info('privacy')}>Privacy</Link>
          <Link to={paths.info('terms')}>Terms</Link>
        </nav>
        {(studio.address || studio.email || studio.phone || studio.hours) && (
          <address aria-label="Studio" style={{ fontStyle: 'normal' }}>
            <p className="micro">Studio</p>
            {studio.address && <span>{studio.address}</span>}
            {studio.email && <a href={`mailto:${studio.email}`}>{studio.email}</a>}
            {studio.phone && <a href={telHref(studio.phone)}>Phone / WhatsApp {studio.phone}</a>}
            {studio.hours && <span>{studio.hours}</span>}
          </address>
        )}
      </div>
      <div className="wrap footer-base">
        <span>© The Calm Flame · Handmade in Bengaluru{studio.gstin ? ` · GSTIN ${studio.gstin}` : ''}</span>
        <span>Payments by Razorpay</span>
      </div>
    </footer>
  );
};
