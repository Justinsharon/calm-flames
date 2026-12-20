import React, { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { Product } from '../../types';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { filterAndSort, formatInr, fragranceOptions, inCollection, priceBuckets, sizeOptions, tileImage, type SortKey } from '../../lib/storefront';
import { hasVerifiedPrice } from '../../lib/productMapping';
import type { BuildABoxSettings } from '../../lib/storeSettings';
import { paths } from '../../lib/routes';
import { useDocumentMeta } from '../hooks/useMotion';
import { ArchCard, BoardCard, BoardHead, BoardHero, BoardPortal, SoftPhoto, Stats } from '../components/Board';
import { EmptyNote } from '../components/ui';
import { COLLECTION_HEROES } from '../lib/boardHeroes';
import { BACKDROPS } from '../lib/backdrops.generated';
import { COLLECTION_BOARDS, inBoardOrder, numberWord, orList, productHeading, sizeGuide, sizesLabel, splitName } from '../lib/board';
import { NotFoundPage } from './NotFoundPage';

const SORTS: { id: SortKey; label: string }[] = [
  { id: 'featured', label: 'Featured' },
  { id: 'price-asc', label: 'Price, low to high' },
  { id: 'price-desc', label: 'Price, high to low' },
  { id: 'name', label: 'Name A–Z' }
];

/** Splits "Jar Candles" into "Jar" + script "Candles" for the product page's headings. */
export function splitTitle(name: string): { before?: string; script: string } {
  const words = name.split(' ');
  if (words.length === 1) return { script: name };
  return { before: words.slice(0, -1).join(' '), script: words[words.length - 1] };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** /collections/:slug, the six collection boards. Every number comes from the products. */
export const CollectionPage: React.FC = () => {
  const { slug = '' } = useParams();
  const { products, loading } = useCatalog();
  const { collections } = useTaxonomy();
  const [params, setParams] = useSearchParams();
  const { buildABox } = useStoreSettings();
  const ordered = inBoardOrder(collections);
  const collection = ordered.find((c) => c.slug === slug);
  const board = COLLECTION_BOARDS[slug];
  const intro = collection?.description || board?.intro;
  useDocumentMeta(collection ? `${collection.name} collection` : 'Page not found', intro);

  const all = useMemo(() => inCollection(products, slug), [products, slug]);
  const fragrances = fragranceOptions(all);
  const sizes = sizeOptions(all);
  const buckets = useMemo(() => priceBuckets(all), [all]);
  const priced = all.filter(hasVerifiedPrice).map((p) => p.price);
  const burns = all.flatMap((p) => (p.variants || []).map((v) => v.burnTime)).filter(Boolean);
  const range = board?.sizes === 'count' ? (sizes.length ? String(sizes.length) : '') : sizesLabel(sizes);
  const stats = [
    { label: 'Designs', value: all.length ? String(all.length) : '' },
    board?.second ?? { label: 'Sizes', value: range },
    priced.length ? { label: 'From', value: formatInr(Math.min(...priced)) } : { label: 'Price', value: all.length ? 'Coming soon' : '' },
    { label: 'Burn', value: priced.length && burns.length ? burnRange(burns) : '' }
  ].filter((x) => x.value);

  const filters = {
    price: params.get('price') || undefined,
    size: params.get('size') || undefined,
    fragrance: params.get('fragrance') || undefined,
    // The boards open with "In stock" chosen; ?stock=all shows sold-out designs too.
    inStock: params.get('stock') !== 'all',
    sort: (params.get('sort') as SortKey) || 'featured'
  };
  const shown = filterAndSort(all, filters, buckets);
  const set = (key: string, value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  if (!collection) return <NotFoundPage />;
  const others = ordered.filter((c) => c.slug !== slug && inCollection(products, c.slug).length > 0);
  const inOrder = filterAndSort(all, {});
  const first = inOrder[0];
  const t = splitName(collection.name);

  const select = (key: 'size' | 'fragrance' | 'price', label: string, options: { value: string; label: string }[]) => (
    <select className={`b-chip${filters[key] ? ' on' : ''}`} aria-label={label} disabled={options.length < 2} value={filters[key] || ''} onChange={(e) => set(key, e.target.value || undefined)}>
      <option value="">{label} ▾</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );

  return (
    <>
      <BoardHero
        image={COLLECTION_HEROES[collection.slug] || tileImage(collection, all)}
        position="50% 40%"
        side={0.55}
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Shop all', to: paths.shop() }, { label: collection.name }]}
        eyebrow={`${pad(ordered.indexOf(collection) + 1)} / ${pad(ordered.length)}`}
        {...t}
        sub={intro}
        subMax={480}
        aside={<Stats items={stats} label="About this collection" />}
      />

      <section aria-label="Products">
        <div className="b-w" style={{ padding: '56px 0 110px' }}>
          {all.length > 0 && (
            <div className="b-filter" role="group" aria-label="Filter and sort">
              <span className="b-micro" style={{ marginRight: 10 }}>Filter</span>
              {select('size', 'Size', sizes.map((s) => ({ value: s, label: s })))}
              {select('fragrance', 'Fragrance', fragrances.map((f) => ({ value: f, label: f })))}
              {select('price', 'Price', buckets.map((b) => ({ value: b.id, label: b.label })))}
              <button type="button" className={`b-chip${filters.inStock ? ' on' : ''}`} aria-pressed={filters.inStock} onClick={() => set('stock', filters.inStock ? 'all' : undefined)}>In stock</button>
              <span className="b-micro b-num end" style={{ marginLeft: 'auto' }} aria-live="polite">{shown.length} design{shown.length === 1 ? '' : 's'}</span>
              <select className="b-chip" aria-label="Sort" value={filters.sort} onChange={(e) => set('sort', e.target.value === 'featured' ? undefined : e.target.value)}>
                {SORTS.map((s) => <option key={s.id} value={s.id}>Sort: {s.label} ▾</option>)}
              </select>
            </div>
          )}
          {loading ? (
            <p role="status" className="b-muted">Loading the collection…</p>
          ) : all.length === 0 ? (
            <EmptyNote>New pieces for this collection are on their way.</EmptyNote>
          ) : (
            <div className="b-g b-g3" style={{ gap: '48px 28px' }}>
              {shown.map((p) => <BoardCard key={p.id} product={p} photoSizes="(min-width: 960px) 33vw, 50vw" />)}
              {shown.length === 0 && <p className="b-muted" style={{ margin: 0 }}>No candles match these filters.</p>}
              <GridCard slug={slug} products={inOrder} box={buildABox} />
            </div>
          )}
        </div>
      </section>

      {others.length > 0 && (
        <section className="b-room" aria-labelledby="h-more">
          <SoftPhoto image={slug === 'pillar-sculptural' ? BACKDROPS.tP41 : BACKDROPS.bP13} />
          <div className="b-w" style={{ padding: '100px 0' }}>
            <BoardHead eyebrow="Keep browsing" before="Other" script="collections" id="h-more" />
            <div className="b-p3 b-g b-g5" style={{ gap: 22 }}>
              {others.map((c) => <ArchCard key={c.slug} to={paths.collection(c.slug)} name={c.name} image={COLLECTION_BOARDS[c.slug]?.arch} cta="Explore →" />)}
            </div>
          </div>
        </section>
      )}
      {first && <BoardPortal to={paths.product(first)} image={board?.portal || first.image} eyebrow="Continue · First design" {...productHeading(first)} text={first.shortDescription} />}
    </>
  );
};

/** The extra card at the end of the grid: a size guide with live prices, or "Mix it in a box". */
const GridCard: React.FC<{ slug: string; products: Product[]; box: BuildABoxSettings | null }> = ({ slug, products, box }) => {
  const card = COLLECTION_BOARDS[slug]?.card;
  if (card?.kind === 'sizes') {
    const rows = sizeGuide(products.find((p) => p.id === card.productId) || products[0]);
    if (rows.length < 2) return null;
    return (
      <div className="b-hud" style={{ padding: 30, alignSelf: 'start' }}>
        <span className="b-micro">Size guide</span>
        <h3 className="b-h3" style={{ margin: '10px 0 20px' }}>
          {card.lead} <span className="b-script">{numberWord(rows.length).toLowerCase()} sizes</span>
        </h3>
        {rows.map((r) => (
          <React.Fragment key={r.size}>
            <div className="b-sg">
              <span className="b-serif" style={{ fontSize: 22 }}>{r.size}</span>
              <span className="b-bar" aria-hidden="true"><span style={{ width: `${r.bar}%` }} /></span>
              <span className="b-num" style={{ fontWeight: 700 }}>{formatInr(r.price)}</span>
            </div>
            {card.burn && r.burn && <p className="b-micro" style={{ margin: '-6px 0 8px 88px' }}>{r.burn}</p>}
          </React.Fragment>
        ))}
      </div>
    );
  }
  if (card?.kind !== 'box' || !box) return null;
  return (
    <div className="b-hud" style={{ padding: 30, alignSelf: 'start', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <span className="b-micro">Gift it</span>
      <h3 className="b-h3">
        Mix it in a <span className="b-script">box</span>
      </h3>
      <p className="b-muted" style={{ margin: 0, fontSize: 15 }}>{card.text.replace('{sizes}', orList(box.sizes.map((s) => s.count)))}</p>
      <div className="b-cells">
        {box.sizes.map((z) => (
          <div key={z.count}>
            <span className="b-serif b-num v">{z.count}</span>
            <span className="b-micro b-num">{formatInr(z.price)}</span>
          </div>
        ))}
      </div>
      <Link to={paths.buildBox()} className="b-btn pri">Build your own box</Link>
    </div>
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
