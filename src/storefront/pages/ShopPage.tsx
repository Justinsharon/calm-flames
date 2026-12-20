import React from 'react';
import { Link } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { filterAndSort, inCollection } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { useDocumentMeta } from '../hooks/useMotion';
import { BoardCard, BoardHero, BoardPortal } from '../components/Board';
import { EmptyNote } from '../components/ui';
import { BOARD_HEROES } from '../lib/boardHeroes';
import { inBoardOrder, numberWord, orList, splitName } from '../lib/board';

const pad = (n: number) => String(n).padStart(2, '0');

/** /shop, the Category board: every collection in turn, its candles four to a row. */
export const ShopPage: React.FC = () => {
  const { products, loading } = useCatalog();
  const { collections } = useTaxonomy();
  const { buildABox } = useStoreSettings();
  const live = products.filter((p) => p.isActive !== false && !p.isHistorical);
  const groups = inBoardOrder(collections)
    .map((c) => ({ c, items: filterAndSort(inCollection(live, c.slug), {}) }))
    .filter((g) => g.items.length > 0);
  // Safety net: an active product without a collection is still for sale.
  const others = live.filter((p) => !groups.some((g) => g.items.includes(p)));
  const intro = `Every Calm Flame candle in one place${groups.length ? `: ${live.length} designs across ${numberWord(groups.length).toLowerCase()} collection${groups.length === 1 ? '' : 's'}` : ''}.`;
  useDocumentMeta('Shop all candles', intro);

  return (
    <>
      <BoardHero
        image={BOARD_HEROES.shopAll}
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Shop all' }]}
        before="Shop"
        script="all"
        sub={intro}
        subMax={440}
        aside={
          <nav aria-label="Collections" className="b-jump">
            {groups.map((g) => (
              <a key={g.c.slug} href={`#${g.c.slug}`} className="b-chip b-dark">{g.c.name} · {g.items.length}</a>
            ))}
          </nav>
        }
      />
      {live.length === 0 && (
        <section className="b-w" style={{ padding: '56px 0 110px' }}>
          {loading ? <p role="status" className="b-muted">Loading the candles…</p> : <EmptyNote>New candles are on their way.</EmptyNote>}
        </section>
      )}
      {groups.map(({ c, items }, i) => {
        const t = splitName(c.name);
        return (
          <section key={c.slug} id={c.slug} aria-labelledby={`h-${c.slug}`}>
            <div className="b-w" style={{ padding: `${i === 0 ? 56 : 40}px 0 70px` }}>
              <div className="b-colhead">
                <div>
                  <p className="b-micro b-num b-rose" style={{ margin: '0 0 10px' }}>{pad(i + 1)} / {pad(groups.length)}</p>
                  <h2 className="b-h2" id={`h-${c.slug}`} style={{ fontSize: 'clamp(2.2rem, 3.6vw, 52px)' }}>
                    {t.before ? `${t.before} ` : ''}
                    <span className="b-script">{t.script}</span>
                  </h2>
                </div>
                <Link to={paths.collection(c.slug)} className="b-q">View collection →</Link>
              </div>
              <div className="b-g b-g4" style={{ gap: '40px 24px' }}>
                {items.map((p) => <BoardCard key={p.id} product={p} square />)}
              </div>
            </div>
          </section>
        );
      })}
      {others.length > 0 && (
        <section className="b-w" style={{ padding: '40px 0 70px' }} aria-label="More candles">
          <div className="b-g b-g4" style={{ gap: '40px 24px' }}>
            {others.map((p) => <BoardCard key={p.id} product={p} square />)}
          </div>
        </section>
      )}
      {buildABox && (
        <BoardPortal
          to={paths.buildBox()}
          image={BOARD_HEROES.buildBox}
          eyebrow="Continue · Build your own box"
          before="Build your"
          script="own box"
          text={`Mix any ${orList(buildABox.sizes.map((s) => numberWord(s.count).toLowerCase()))} candles from every collection.`}
        />
      )}
    </>
  );
};
