import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { useCart } from '../../context/CartContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { canAddToCart, findProductBySlug, formatInr, inCollection } from '../../lib/storefront';
import { hasVerifiedPrice } from '../../lib/productMapping';
import { paths } from '../../lib/routes';
import { Markdown } from '../../lib/markdown';
import { allowedFragrances, sizesOf } from '../../lib/variants';
import { useDocumentMeta } from '../hooks/useMotion';
import { usePage } from '../hooks/usePages';
import { ProductGrid } from '../components/ProductCard';
import { Accordion, Button, MatchAvatar, QtyStepper } from '../components/ui';
import { HeartButton, Portal, Room } from '../components/Room';
import { ProductReviews } from '../components/Reviews';
import { VariantPicker, initialChoice, selectedVariant, productCallouts, stageImage, type VariantChoice } from '../components/VariantPicker';
import { splitTitle } from './CollectionPage';
import { NotFoundPage } from './NotFoundPage';
import { recordRecentlyViewed } from '../lib/recentlyViewed';
import { imageSrcSet, isStorePhoto, sizedImage, STAGE_SIZES, STAGE_WIDTHS } from '../../lib/imageUrl';

/**
 * Board P-*.dc.html: each callout's dot sits ON the product and the line runs outward to its tag.
 * Spots are relative to the cut-out box (.cutbox): index 1 (colour/design) goes left, 0 and 2 right.
 */
const CALLOUT_SPOTS: React.CSSProperties[] = [
  { left: '60%', top: '30%' },
  { right: '60%', top: '48%' },
  { left: '58%', top: '66%' }
];

/**
 * Product page (2027 board P-*.dc.html): the cut-out floats on a stage with up to three callouts;
 * a glass HUD holds name, price, size/option/fragrance chips and Add to cart. Everything comes
 * from the product doc (variants decide price, burn time, weight and the cut-out).
 */
export const ProductPage: React.FC = () => {
  const { slug = '' } = useParams();
  const { products, loading } = useCatalog();
  const { collections } = useTaxonomy();
  const { addToCart } = useCart();
  const { cod, buildABox } = useStoreSettings();
  const { page: care } = usePage('candle-care');
  const { page: shippingPage } = usePage('shipping');
  const [added, setAdded] = useState(false);
  const p = findProductBySlug(products, slug);
  const [qty, setQty] = useState(1);
  // Start from the product's first priced variant so the server-rendered page shows its price.
  const [choice, setChoice] = useState<VariantChoice>(() => (p ? initialChoice(p) : { size: '', option: null, fragrance: '' }));
  useEffect(() => {
    setQty(1);
    setAdded(false);
    setChoice(p ? initialChoice(p) : { size: '', option: null, fragrance: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, p?.id]);
  useEffect(() => {
    if (p?.id) recordRecentlyViewed(p.id);
  }, [p?.id]);
  useDocumentMeta(p?.name || (loading ? undefined : 'Page not found'), p?.shortDescription || p?.description || p?.tagline);

  if (loading) return <div style={{ minHeight: '100vh' }} role="status" aria-label="Loading" />;
  if (!p) return <NotFoundPage />;

  const hasVariants = (p.variants || []).length > 0;
  const variant = hasVariants ? selectedVariant(p, choice) : undefined;
  const fragranceList = variant ? allowedFragrances(p, variant) : [];
  const unitPrice = hasVariants ? variant?.price ?? null : hasVerifiedPrice(p) ? p.price : null;
  const buyable = canAddToCart(p) && unitPrice !== null;
  const collection = collections.find((c) => c.slug === p.collection);
  const t = splitTitle(p.name);
  const cut = stageImage(p, choice);
  const callouts = productCallouts(p, choice);
  const gallery = (p.galleryImages || []).filter(Boolean);
  const siblings = p.collection ? inCollection(products, p.collection).filter((x) => x.id !== p.id && x.isActive !== false && !x.isHistorical) : [];
  const next = siblings[0];
  const sizes = hasVariants ? sizesOf(p.variants!) : [];
  const sizeCards = sizes
    .map((s) => {
      const vs = p.variants!.filter((v) => v.size === s);
      const v = vs.find((x) => (x.option ?? null) === (choice.option ?? null)) || vs[0];
      return { size: s, v };
    })
    .filter((x) => x.v);
  const nextTitle = next ? splitTitle(next.name) : null;

  const accordion = [
    p.description ? { title: 'Description', content: <Markdown source={p.description} />, open: true } : null,
    fragranceList.length ? { title: 'The fragrance', content: <p style={{ margin: 0 }}>Choose from {fragranceList.join(', ')}.</p> } : null,
    care ? { title: 'How to burn & care', content: <Markdown source={care.body} /> } : null,
    p.ingredients ? { title: 'Ingredients', content: p.ingredients } : null,
    shippingPage ? { title: 'Shipping & returns', content: <><Markdown source={shippingPage.body} /><Link className="lnk" to={paths.info('returns')}>Returns policy</Link></> } : null
  ].filter(Boolean) as { title: string; content: React.ReactNode; open?: boolean }[];

  const needsFragrance = fragranceList.length > 0 && !choice.fragrance;

  return (
    <>
      <Room image={gallery[0] || p.image} soft eager label={p.name}>
        <div className="wrap pdp-hero" style={{ paddingTop: 110, paddingBottom: 72 }}>
          <div className="pdp-stage-col">
            <nav aria-label="Breadcrumb">
              <p className="crumb">
                <Link to={paths.home()}>Home</Link>
                {collection && <> · <Link to={paths.collection(collection.slug)}>{collection.name}</Link></>} · <span aria-current="page">{p.name}</span>
              </p>
            </nav>
            <div className="stage">
              <span className="ghost" aria-hidden="true">{t.before || t.script}</span>
              <span className="glow" aria-hidden="true" />
              <span className="contact" aria-hidden="true" />
              <div className="cutbox">
              {cut ? <img className="cut" src={sizedImage(cut, 1080)} srcSet={imageSrcSet(cut, STAGE_WIDTHS)} sizes={isStorePhoto(cut) ? STAGE_SIZES : undefined} alt={[p.name, choice.option].filter(Boolean).join(', ')} width={520} height={520} decoding="async" fetchPriority="high" /> : <MatchAvatar size={120} />}
              {callouts.map((c, i) => (
                <span key={c.label} className={`callout ${i === 1 ? 'left' : ''} pdp-callout`} style={CALLOUT_SPOTS[i]} aria-hidden="true">
                  <span className="dot" />
                  <span className="lead" />
                  <span className="tag">
                    <span className="micro" style={{ display: 'block' }}>{c.label}</span>
                    {c.value}
                    {c.sub && <span style={{ display: 'block', fontSize: 12, color: 'var(--color-muted)' }}>{c.sub}</span>}
                  </span>
                </span>
              ))}
              </div>
            </div>
            {callouts.length > 0 && (
              <ul className="pdp-callouts-inline" aria-label="Details">
                {callouts.map((c) => (
                  <li key={c.label}>
                    <span className="micro">{c.label}</span> {c.value}
                    {c.sub ? ` · ${c.sub}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="hud pdp-buy" style={{ padding: 'clamp(22px, 3vw, 32px)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <p className="micro" style={{ margin: 0 }}>{collection?.name || 'The Calm Flame'}</p>
              <HeartButton productId={p.id} productName={p.name} />
            </div>
            <h1 className="h1x" style={{ fontSize: 'clamp(2.4rem, 4vw, 56px)', margin: '10px 0 14px' }}>
              {t.before ? `${t.before} ` : ''}
              <span className="script" style={{ color: 'var(--color-rose)' }}>{t.script}</span>
            </h1>
            <p className="serif" aria-live="polite" style={{ fontSize: 34, margin: '0 0 10px' }}>
              {unitPrice !== null ? formatInr(unitPrice) : <span style={{ color: 'var(--color-muted)', fontSize: 26 }}>Price coming soon</span>}
            </p>
            {(p.shortDescription || p.tagline) && <p style={{ margin: '0 0 20px', color: 'var(--color-ivory-2)' }}>{p.shortDescription || p.tagline}</p>}
            {hasVariants && <VariantPicker product={p} value={choice} onChange={setChoice} />}
            {variant && (variant.burnTime || variant.weight) && (
              <div className="hud-row" style={{ margin: '20px 0' }}>
                {variant.burnTime && (
                  <div>
                    <span className="micro" style={{ margin: 0 }}>Burn</span>
                    <span className="v">{variant.burnTime}</span>
                  </div>
                )}
                {variant.weight && (
                  <div>
                    <span className="micro" style={{ margin: 0 }}>Weight</span>
                    <span className="v">{variant.weight}</span>
                  </div>
                )}
                <div>
                  <span className="micro" style={{ margin: 0 }}>Size</span>
                  <span className="v">{variant.size}</span>
                </div>
              </div>
            )}
            {buyable ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginTop: 8 }}>
                <QtyStepper value={qty} onChange={setQty} label={`Quantity of ${p.name}`} max={typeof p.availableStock === 'number' && p.availableStock > 0 ? Math.min(100, p.availableStock) : 100} />
                <Button style={{ flex: '1 1 180px' }} disabled={needsFragrance} onClick={() => setAdded(addToCart(p, qty, { variantId: variant?.id, fragrance: fragranceList.length ? choice.fragrance : undefined }))}>
                  {needsFragrance ? 'Choose a fragrance' : `Add to cart · ${formatInr((unitPrice || 0) * qty)}`}
                </Button>
                {added && (
                  <p role="status" style={{ margin: 0, flexBasis: '100%', color: 'var(--color-muted)' }}>
                    Added to your cart · <Link to={paths.cart()} className="lnk">View cart</Link>
                  </p>
                )}
              </div>
            ) : (
              <p className="glass" style={{ padding: '14px 18px', borderRadius: 18, margin: '8px 0 0', fontSize: 14, color: 'var(--color-muted)' }}>
                {unitPrice === null ? 'Price coming soon. This one is not on sale yet.' : 'Out of stock right now.'}
              </p>
            )}
            {buildABox && Boolean(p.boxSize) && (
              <Link to={paths.buildBox()} className="btn btn-out" style={{ width: '100%', marginTop: 14 }}>Add it to Build your own box</Link>
            )}
            {cod && <p style={{ margin: '14px 0 0', fontSize: 13, color: 'var(--color-taupe)' }}>Cash on delivery on orders {cod.codMinOrder > 0 ? `from ${formatInr(cod.codMinOrder)} ` : ''}up to {formatInr(cod.codMaxOrder)} · {formatInr(cod.codFee)} fee</p>}
          </div>
        </div>
      </Room>

      {sizeCards.length > 1 && (
        <section className="wrap" style={{ paddingTop: 72 }} aria-label="Sizes">
          <div className="pdp-head">
            <div>
              <p className="micro">02 — Sizes</p>
              <h2 className="h2x">One design, <span className="script">{['', '', 'two', 'three', 'four', 'five'][sizeCards.length] || 'many'} sizes</span></h2>
            </div>
            <p style={{ margin: 0, maxWidth: 260, color: 'var(--color-muted)', fontSize: 14 }}>Tap a size to choose it.</p>
          </div>
          <div className="hud pdp-sizes">
            {sizeCards.map(({ size, v }, i) => (
              <button key={size} type="button" aria-pressed={choice.size === size} className="pdp-size" onClick={() => setChoice({ ...choice, size, option: v!.option })}>
                {v!.image || cut ? <img src={sizedImage(v!.image || cut, 480)} alt="" loading="lazy" style={{ height: `${60 + (i / Math.max(1, sizeCards.length - 1)) * 40}%` }} /> : null}
                <span className="serif" style={{ fontSize: 24 }}>{size}</span>
                <span style={{ fontWeight: 700 }}>{v!.price !== null ? formatInr(v!.price) : 'Coming soon'}</span>
                {v!.burnTime && <span className="micro" style={{ margin: 0 }}>{v!.burnTime}</span>}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="wrap pdp-details" style={{ paddingTop: 96 }} aria-label="Details">
        <div>
          <p className="micro">03 — Details</p>
          <h2 className="h2x" style={{ marginBottom: 28 }}>
            Made to <span className="script">be kept</span>
          </h2>
          <Accordion items={accordion} />
        </div>
        {gallery.length > 0 && (
          <div className="masonry" aria-label="Photos">
            {gallery.map((src, i) => (
              <img key={src} src={sizedImage(src, 1080)} srcSet={imageSrcSet(src, [640, 1080])} sizes={isStorePhoto(src) ? '(min-width: 900px) 30vw, 50vw' : undefined} alt={`${p.name}, photo ${i + 1}`} loading="lazy" decoding="async" />
            ))}
          </div>
        )}
      </section>

      <div style={{ paddingTop: 40 }}>
        <ProductReviews productId={p.id} />
      </div>

      {siblings.length > 0 && (
        <section className="wrap" style={{ paddingTop: 96 }} aria-label="Other designs">
          <p className="micro">04 — {collection?.name || 'More'}</p>
          <h2 className="h2x" style={{ marginBottom: 36 }}>
            Other <span className="script">designs</span>
          </h2>
          <ProductGrid products={siblings.slice(0, 4)} />
        </section>
      )}

      {next && nextTitle ? (
        <Portal to={paths.product(next)} image={next.galleryImages?.[0] || next.image} eyebrow="Continue · next design" before={nextTitle.before || ''} script={nextTitle.script} text={next.shortDescription} />
      ) : (
        <div style={{ height: 96 }} />
      )}
    </>
  );
};
