import { Portal } from '../components/Room';
import { fragranceOptions, formatInr as _formatInr } from '../../lib/storefront';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import React, { useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import {
  filterAndSort,
  inCollection,
  inScentFamily,
  priceBuckets,
  sizeOptions,
  tileImage,
  withProducts,
  type SortKey
} from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { useDocumentMeta } from '../hooks/useMotion';
import { PageHero, HeroTitle } from '../components/PageHero';
import { ProductGrid } from '../components/ProductCard';
import { ArchTile } from '../components/Tiles';
import { ButtonLink, EmptyNote, SectionHead } from '../components/ui';
import { BOARD_HEROES, COLLECTION_HEROES, HOME_SLIDES } from '../lib/boardHeroes';
import { NotFoundPage } from './NotFoundPage';

const SORTS: { id: SortKey; label: string }[] = [
  { id: 'featured', label: 'Featured' },
  { id: 'price-asc', label: 'Price: low to high' },
  { id: 'price-desc', label: 'Price: high to low' },
  { id: 'name', label: 'Name A–Z' }
];

/** Splits "Jar Candles" into "Jar" + script "Candles" for the hero title. */
export function splitTitle(name: string): { before?: string; script: string } {
  const words = name.split(' ');
  if (words.length === 1) return { script: name };
  return { before: words.slice(0, -1).join(' '), script: words[words.length - 1] };
}

/** /collections/:slug, and /shop (every active product) with `all`. */
export const CollectionPage: React.FC<{ all?: boolean }> = ({ all: shopAll = false }) => {
  const { slug = '' } = useParams();
  const { products, loading } = useCatalog();
  const { collections, scentFamilies } = useTaxonomy();
  const [params, setParams] = useSearchParams();
  const { buildABox } = useStoreSettings();
  const formatInr = _formatInr;
  const found = collections.find((c) => c.slug === slug);
  const collection = shopAll ? { slug: '', name: 'Shop all', description: 'Every candle we pour, from pillars to bouquets.', sortOrder: 0 } : found;
  useDocumentMeta(shopAll ? 'Shop all candles' : collection ? `${collection.name} collection` : 'Page not found', collection?.description);

  const all = useMemo(() => (shopAll ? products.filter((p) => p.isActive !== false && !p.isHistorical) : inCollection(products, slug)), [products, slug, shopAll]);
  const fragrances = fragranceOptions(all);
  const priced = all.filter((p) => p.price > 0).map((p) => p.price);
  const burns = all.flatMap((p) => (p.variants || []).map((v) => v.burnTime)).filter(Boolean);
  const stats = [
    { label: 'Designs', value: String(all.length) },
    sizeOptions(all).length ? { label: 'Sizes', value: String(sizeOptions(all).length) } : null,
    priced.length ? { label: 'From', value: formatInr(Math.min(...priced)) } : null,
    burns.length ? { label: 'Burn', value: burnRange(burns) } : null
  ].filter(Boolean) as { label: string; value: string }[];
  const buckets = useMemo(() => priceBuckets(all), [all]);
  const families = scentFamilies.filter((f) => inScentFamily(all, f.slug).length > 0);
  const sizes = sizeOptions(all);
  const filters = {
    price: params.get('price') || undefined,
    scentFamily: params.get('scent') || undefined,
    size: params.get('size') || undefined,
    fragrance: params.get('fragrance') || undefined,
    inStock: params.get('stock') === '1',
    sort: (params.get('sort') as SortKey) || 'featured'
  };
  const shown = filterAndSort(all, filters, buckets);
  const familyNames = Object.fromEntries(scentFamilies.map((f) => [f.slug, f.name]));
  const others = withProducts(collections, products, inCollection).filter((c) => c.slug !== slug);
  const nextCol = others[0];
  const nextProduct = nextCol ? inCollection(products, nextCol.slug)[0] : undefined;

  const set = (key: string, value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  if (!collection) return <NotFoundPage />;
  const t = splitTitle(collection.name);

  return (
    <>
      <PageHero
        image={shopAll ? BOARD_HEROES.shopAll : COLLECTION_HEROES[collection.slug] || tileImage(collection as any, all)}
        position={shopAll ? '50% 45%' : '50% 40%'}
        side={shopAll ? 0.6 : 0.55}
        crumbs={[{ label: 'Home', to: paths.home() }, ...(shopAll ? [{ label: 'Shop all' }] : [{ label: 'Shop all', to: paths.shop() }, { label: collection.name }])]}
        title={<HeroTitle before={t.before} script={t.script} />}
        sub={collection.description || undefined}
        minHeight={560}
      >
        {stats.length > 0 && (
          <div className="hud-row hud fade-in" style={{ marginTop: 28, maxWidth: 560, animationDelay: '.8s' }} aria-label="About this collection">
            {stats.map((x) => (
              <div key={x.label}>
                <span className="micro" style={{ margin: 0 }}>{x.label}</span>
                <span className="v">{x.value}</span>
              </div>
            ))}
          </div>
        )}
      </PageHero>

      {all.length > 0 && (
        <section className="wrap" style={{ paddingTop: 40 }}>
          <div className="glass" role="group" aria-label="Filter and sort" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '14px 16px', position: 'relative', zIndex: 5 }}>
            <span className="eyebrow" style={{ margin: '0 8px 0 6px' }}>Filter</span>
            {buckets.length > 0 && (
              <select className={`chip${filters.price ? ' on' : ''}`} aria-label="Price" value={filters.price || ''} onChange={(e) => set('price', e.target.value || undefined)}>
                <option value="">Price</option>
                {buckets.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
            )}
            {families.length > 1 && (
              <select className={`chip${filters.scentFamily ? ' on' : ''}`} aria-label="Scent family" value={filters.scentFamily || ''} onChange={(e) => set('scent', e.target.value || undefined)}>
                <option value="">Scent family</option>
                {families.map((f) => <option key={f.slug} value={f.slug}>{f.name}</option>)}
              </select>
            )}
            {sizes.length > 1 && (
              <select className={`chip${filters.size ? ' on' : ''}`} aria-label="Size" value={filters.size || ''} onChange={(e) => set('size', e.target.value || undefined)}>
                <option value="">Size</option>
                {sizes.map((s) => <option key={s} value={s}>{/^[\d.]+$/.test(s) ? `${s} cm` : s}</option>)}
              </select>
            )}
            {fragrances.length > 1 && (
              <select className={`chip${filters.fragrance ? ' on' : ''}`} aria-label="Fragrance" value={filters.fragrance || ''} onChange={(e) => set('fragrance', e.target.value || undefined)}>
                <option value="">Fragrance</option>
                {fragrances.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            )}
            <button type="button" className={`chip${filters.inStock ? ' on' : ''}`} aria-pressed={filters.inStock} onClick={() => set('stock', filters.inStock ? undefined : '1')}>
              In stock
            </button>
            <span style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--color-muted)' }} aria-live="polite">
              {shown.length} candle{shown.length === 1 ? '' : 's'}
            </span>
            <select className="chip" aria-label="Sort" value={filters.sort} onChange={(e) => set('sort', e.target.value === 'featured' ? undefined : e.target.value)}>
              {SORTS.map((s) => <option key={s.id} value={s.id}>Sort: {s.label}</option>)}
            </select>
          </div>
        </section>
      )}

      <section className="wrap" style={{ paddingTop: 48, paddingBottom: 110 }}>
        {loading ? (
          <p role="status" style={{ color: 'var(--color-muted)' }}>Loading the collection…</p>
        ) : all.length === 0 ? (
          <EmptyNote>New pieces for this collection are on their way.</EmptyNote>
        ) : shown.length === 0 ? (
          <EmptyNote>No candles match these filters.</EmptyNote>
        ) : (
          <ProductGrid products={shown} familyNames={familyNames} />
        )}
      </section>

      {buildABox && all.some((p) => Boolean(p.boxSize)) && (
        <section className="wrap" style={{ paddingBottom: 90 }} aria-label="Build your own box">
          <div className="hud" style={{ padding: 28, maxWidth: 420 }}>
            <p className="micro">Gift it</p>
            <h2 className="serif" style={{ margin: '0 0 10px', fontWeight: 400, fontSize: 30 }}>
              Mix it in a <span className="script" style={{ color: 'var(--color-rose)' }}>box</span>
            </h2>
            <div className="hud-row" style={{ margin: '16px 0' }}>
              {buildABox.sizes.map((z) => (
                <div key={z.count}>
                  <span className="v">{z.count}</span>
                  <span className="micro" style={{ margin: 0 }}>+ {formatInr(z.price)}</span>
                </div>
              ))}
            </div>
            <ButtonLink to={paths.buildBox()} style={{ width: '100%' }}>Build your own box</ButtonLink>
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section style={{ background: 'var(--color-ink-2)' }}>
          <div className="wrap" style={{ paddingTop: 100, paddingBottom: 100 }}>
            <SectionHead eyebrow="Keep browsing" before="Other" script="collections" />
            <div className="p3" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 26 }}>
              {others.map((c) => (
                <ArchTile key={c.slug} to={paths.collection(c.slug)} name={c.name} image={tileImage(c, inCollection(products, c.slug))} cta="" />
              ))}
            </div>
          </div>
        </section>
      )}
      {nextCol && (
        <Portal to={paths.collection(nextCol.slug)} image={tileImage(nextCol, inCollection(products, nextCol.slug))} eyebrow={`Continue · ${nextCol.name}`} before={splitTitle(nextCol.name).before || ''} script={splitTitle(nextCol.name).script} text={nextCol.description || nextProduct?.shortDescription} />
      )}
    </>
  );
};

/** "2–17 hrs" from variant burn times like "5–7 hrs", "15–17 hrs". */
export function burnRange(burns: string[]): string {
  const nums = burns.flatMap((b) => (b.match(/\d+(?:\.\d+)?/g) || []).map(Number));
  if (!nums.length) return burns[0];
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  return lo === hi ? `${lo} hrs` : `${lo}–${hi} hrs`;
}
