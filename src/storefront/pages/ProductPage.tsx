import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { useCart } from '../../context/CartContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { codLine } from '../../lib/storeSettings';
import { canAddToCart, findProductBySlug, formatInr, inCollection, priceLabel, productSubtitle } from '../../lib/storefront';
import { hasVerifiedPrice } from '../../lib/productMapping';
import { paths } from '../../lib/routes';
import { Markdown } from '../../lib/markdown';
import type { Product } from '../../types';
import { waxName } from '../../lib/callouts';
import { allowedFragrances, sizeScales, sizesOf } from '../../lib/variants';
import { useDocumentMeta } from '../hooks/useMotion';
import { usePage } from '../hooks/usePages';
import { DeliveryEstimateBox } from '../components/DeliveryEstimate';
import { Accordion, Button, MatchAvatar, QtyStepper } from '../components/ui';
import { HeartButton, Portal, Room } from '../components/Room';
import { ProductReviews } from '../components/Reviews';
import { VariantPicker, initialChoice, keepFragrance, selectedVariant, hasCutout, productCallouts, stageImage, stageRatio, type VariantChoice } from '../components/VariantPicker';
import { splitTitle } from './CollectionPage';
import { NotFoundPage } from './NotFoundPage';
import { recordRecentlyViewed } from '../lib/recentlyViewed';
import { useImageSet } from '../../context/CatalogContext';
import { CARD_WIDTHS, STAGE_MAX_WIDTH, STAGE_SIZES, STAGE_WIDTHS } from '../../lib/imageUrl';
import { ProductImage } from '../components/ProductImage';

/** Heading parts: the board's wording when stored on the product, else the last word in script. */
function headingOf(p: Product): { before: string; script: string } {
  if (p.stage?.script) return { before: p.stage.title, script: p.stage.script };
  const t = splitTitle(p.name);
  return { before: t.before || '', script: t.script };
}

/** "Other designs" card (board): photo, name, short note, price. */
const DesignCard: React.FC<{ product: Product }> = ({ product: p }) => {
  const note = p.stage?.note || productSubtitle(p);
  const priced = hasVerifiedPrice(p);
  return (
    <Link to={paths.product(p)} className="pdp-card">
      <span className="ph">{p.image && <ProductImage src={p.image} alt="" sizes="(min-width: 900px) 25vw, 50vw" maxWidth={800} fallbackWidths={CARD_WIDTHS} />}{!priced && <span className="tagx">Price coming soon</span>}</span>
      <span className="nm">{p.name}</span>
      {note && <span className="note">{note}</span>}
      {priced && <span className="pr">{priceLabel(p)}</span>}
    </Link>
  );
};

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

  const stageSet = useImageSet(p ? stageImage(p, choice) : undefined);

  if (loading) return <div style={{ minHeight: '100vh' }} role="status" aria-label="Loading" />;
  if (!p) return <div style={{ paddingTop: 110 }}><NotFoundPage /></div>;

  const hasVariants = (p.variants || []).length > 0;
  const variant = hasVariants ? selectedVariant(p, choice) : undefined;
  const fragranceList = variant ? allowedFragrances(p, variant) : [];
  const unitPrice = hasVariants ? variant?.price ?? null : hasVerifiedPrice(p) ? p.price : null;
  const buyable = canAddToCart(p) && unitPrice !== null;
  const collection = collections.find((c) => c.slug === p.collection);
  const t = headingOf(p);
  const cut = stageImage(p, choice);
  const callouts = hasCutout(p, choice) ? productCallouts(p, choice) : [];
  const ratio = stageRatio(p) ?? (stageSet ? stageSet.w / stageSet.h : 396 / 560);
  const gallery = (p.galleryImages || []).filter(Boolean);
  const family = p.collection ? inCollection(products, p.collection).filter((x) => x.isActive !== false && !x.isHistorical) : [];
  const siblings = family.filter((x) => x.id !== p.id);
  // The design after this one in the collection, wrapping round (board "Continue · Next design").
  const next = siblings.length ? family[(family.findIndex((x) => x.id === p.id) + 1) % family.length] : undefined;
  const sizes = hasVariants ? sizesOf(p.variants!) : [];
  const sizeCards = sizes
    .map((s) => {
      const vs = p.variants!.filter((v) => v.size === s);
      const v = vs.find((x) => (x.option ?? null) === (choice.option ?? null)) || vs[0];
      return { size: s, v };
    })
    .filter((x) => x.v);
  const ownImages = new Set(sizeCards.map((c) => c.v!.image).filter(Boolean)).size > 1;
  const scales = ownImages ? sizeCards.map(() => 1) : sizeScales(sizeCards.map((c) => ({ size: c.size, weight: c.v!.weight })));
  const nextTitle = next ? headingOf(next) : null;
  const wax = waxName(p);
  const outOfStock = p.inventoryStatus === 'out_of_stock';
  // Sections are numbered after the hero (01); without size cards Details is 02 (board).
  const detailsNo = sizeCards.length > 1 ? 3 : 2;

  const accordion = [
    p.description ? { title: 'Description', content: <Markdown source={p.description} />, open: true } : null,
    fragranceList.length ? { title: 'The fragrance', content: <p style={{ margin: 0 }}>{(p.fragrances || []).length ? p.fragrances!.join(', ') : 'Fragrances change with size: choose a size to see its list.'}</p> } : null,
    care ? { title: 'How to burn & care', content: <Markdown source={care.body} /> } : null,
    p.ingredients ? { title: 'Ingredients', content: p.ingredients } : null,
    shippingPage ? { title: 'Shipping & returns', content: <><Markdown source={shippingPage.body} /><Link className="lnk" to={paths.info('returns')}>Returns policy</Link></> } : null
  ].filter(Boolean) as { title: string; content: React.ReactNode; open?: boolean }[];

  const needsFragrance = fragranceList.length > 0 && !choice.fragrance;

  return (
    <div className="pdp">
      <Room image={gallery[0] || p.image} soft eager label={p.name}>
        <div className="wrap pdp-hero">
          <div className="pdp-stage-col">
            <nav aria-label="Breadcrumb">
              <p className="crumb micro">
                <Link to={paths.home()}>Home</Link>
                {collection && <> · <Link to={paths.collection(collection.slug)}>{collection.name}</Link></>} · <span aria-current="page">{t.before || t.script}</span>
              </p>
            </nav>
            <span className="glow" aria-hidden="true" />
            <span className="ghost" aria-hidden="true">{p.stage?.ghost || p.name.split(' ')[0]}</span>
            <div className="stage">
              <div className="cutbox" style={{ aspectRatio: String(ratio), '--ar': ratio } as React.CSSProperties}>
                <span className="contact" aria-hidden="true" />
                {cut ? <ProductImage className="cut" src={cut} sizes={STAGE_SIZES} eager maxWidth={STAGE_MAX_WIDTH} fallbackWidths={STAGE_WIDTHS} placeholder={false} alt={[p.name, choice.option].filter(Boolean).join(', ')} width={520} height={520} /> : <MatchAvatar size={120} />}
                {callouts.map((c) => (
                  <span key={c.label + c.value} className={`pdp-co${c.left ? ' l' : ''}`} style={c.left ? { top: `${c.y}%`, right: `${100 - c.x}%` } : { top: `${c.y}%`, left: `${c.x}%` }} aria-hidden="true">
                    <span className="dot" />
                    <span className="ln" />
                    <span className="tg">
                      <span className="micro">{c.label}</span>
                      <b>{c.value}</b>
                      {c.sub && <span className="sub">{c.sub}</span>}
                    </span>
                  </span>
                ))}
              </div>
            </div>
            {callouts.length > 0 && (
              <ul className="pdp-callouts-inline" aria-label="Details">
                {callouts.map((c) => (
                  <li key={c.label + c.value}>
                    <span className="micro">{c.label}</span> {c.value}
                    {c.sub ? ` · ${c.sub}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="hud pdp-buy">
            <div className="pdp-top">
              {collection ? <Link to={paths.collection(collection.slug)} className="micro">{collection.name}</Link> : <span className="micro">The Calm Flame</span>}
              <HeartButton productId={p.id} productName={p.name} />
            </div>
            <h1 className="serif">
              {t.before ? `${t.before} ` : ''}
              <span className="script">{t.script}</span>
            </h1>
            <p className="pdp-price" aria-live="polite">
              <span className="serif">{unitPrice !== null ? formatInr(unitPrice) : 'Price coming soon'}</span>
              <span className="cap">{unitPrice === null ? 'Price to be set by the studio' : `Inclusive of GST · ${outOfStock ? 'Out of stock' : 'In stock'}`}</span>
            </p>
            {(p.shortDescription || p.tagline) && <p className="pdp-short">{p.shortDescription || p.tagline}</p>}
            <hr className="hair" />
            {hasVariants && <VariantPicker product={p} value={choice} onChange={setChoice} />}
            {variant && (
              <div className="hud-row">
                <div><span className="micro">Burn</span><span className="v">{variant.burnTime || 'To confirm'}</span></div>
                <div><span className="micro">Weight</span><span className="v">{variant.weight || 'To confirm'}</span></div>
                {wax && <div><span className="micro">Wax</span><span className="v">{wax}</span></div>}
              </div>
            )}
            {buyable ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                <QtyStepper value={qty} onChange={setQty} label={`Quantity of ${p.name}`} max={typeof p.availableStock === 'number' && p.availableStock > 0 ? Math.min(100, p.availableStock) : 100} />
                <Button style={{ flex: '1 1 150px' }} disabled={needsFragrance} onClick={() => setAdded(addToCart(p, qty, { variantId: variant?.id, fragrance: fragranceList.length ? choice.fragrance : undefined }))}>
                  {needsFragrance ? 'Choose a fragrance' : `Add to cart · ${formatInr((unitPrice || 0) * qty)}`}
                </Button>
                {added && (
                  <p role="status" style={{ margin: 0, flexBasis: '100%', color: 'var(--color-muted)' }}>
                    Added to your cart · <Link to={paths.cart()} className="lnk">View cart</Link>
                  </p>
                )}
              </div>
            ) : (
              <p className="pdp-notice">
                {unitPrice === null ? 'Not on sale yet: it goes live once its price is set.' : 'Out of stock right now.'}
              </p>
            )}
            {buildABox && Boolean(p.boxSize) && (
              <Link to={paths.buildBox()} className="btn btn-out">Add it to Build your own box</Link>
            )}
            {cod && <p className="pdp-cod">{codLine(cod)}</p>}
            <DeliveryEstimateBox label="Check delivery to your pincode" />
          </div>
        </div>
      </Room>

      {sizeCards.length > 1 && (
        <section className="wrap pdp-sec-sizes" aria-label="Sizes">
          <div className="pdp-head">
            <div>
              <p className="micro"><span className="no">02</span> — Sizes</p>
              <h2 className="h2x">One design, <span className="script">{['', '', 'two', 'three', 'four', 'five', 'six'][sizeCards.length] || 'many'} sizes</span></h2>
            </div>
            <p className="pdp-hint">Tap a size to choose it. Fragrances can change with size.</p>
          </div>
          <Room as="div" image={gallery[gallery.length - 1] || p.image} soft className="pdp-sizes" style={{ '--n': sizeCards.length } as React.CSSProperties}>
            {sizeCards.map(({ size, v }, i) => (
              <button key={size} type="button" aria-pressed={choice.size === size} className="pdp-size" onClick={() => setChoice(keepFragrance(p, { ...choice, size, option: v!.option }))}>
                <span className="pic" style={{ '--s': scales[i], '--ar': ratio } as React.CSSProperties}>
                  {v!.image || cut ? <ProductImage src={(ownImages && v!.image) || cut || v!.image} sizes="310px" maxWidth={800} fallbackWidths={[480]} placeholder={false} noDimensions /> : null}
                </span>
                <span className="serif nm">{size}</span>
                <span className="pr">{v!.price !== null ? formatInr(v!.price) : 'Price coming soon'}</span>
                {v!.burnTime && <span className="micro">{v!.burnTime}</span>}
              </button>
            ))}
          </Room>
        </section>
      )}

      <Room image={gallery[1] || gallery[0] || p.image} soft className="pdp-sec-details" label="Details">
        <div className="wrap pdp-details">
          <div>
            <p className="micro"><span className="no">0{detailsNo}</span> — Details</p>
            <h2 className="h2x">
              Made to <span className="script">be kept</span>
            </h2>
            <Accordion items={accordion} />
          </div>
          {gallery.length > 0 && (
            <div className="masonry" aria-label="Photos">
              {gallery.map((src, i) => (
                <ProductImage key={src} src={src} sizes="(min-width: 900px) 30vw, 50vw" maxWidth={1200} fallbackWidths={[640, 1080]} alt={`${p.name}, photo ${i + 1}`} />
              ))}
            </div>
          )}
        </div>
      </Room>

      <ProductReviews productId={p.id} />

      {siblings.length > 0 && (
        <section className="wrap pdp-sec-other" aria-label="Other designs">
          <p className="micro"><span className="no">0{detailsNo + 1}</span> — {collection?.name || 'More'}</p>
          <h2 className="h2x">
            Other <span className="script">designs</span>
          </h2>
          <div className="pdp-cards">
            {siblings.slice(0, 4).map((x) => (
              <DesignCard key={x.id} product={x} />
            ))}
          </div>
        </section>
      )}

      {next && nextTitle ? (
        <Portal to={paths.product(next)} image={next.galleryImages?.[1] || next.galleryImages?.[0] || next.image} eyebrow="Continue · Next design" before={nextTitle.before} script={nextTitle.script} text={next.shortDescription} />
      ) : (
        <div style={{ height: 96 }} />
      )}
    </div>
  );
};
