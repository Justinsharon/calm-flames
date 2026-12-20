import React from 'react';
import { Link, useParams } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { paths } from '../../lib/routes';
import { useDocumentMeta } from '../hooks/useMotion';
import { BoardCard, BoardHead, BoardHero, BoardPortal, SoftPhoto, Stats } from '../components/Board';
import { Picture } from '../components/Picture';
import { EmptyNote } from '../components/ui';
import { BOARD_HEROES } from '../lib/boardHeroes';
import { BACKDROPS } from '../lib/backdrops.generated';
import { FAMILY_BOARDS, numberWord, productsInFamily, scentCounts } from '../lib/board';
import { NotFoundPage } from './NotFoundPage';

/** The board's family list opens on eight candles; the rest are one tap away. */
const FIRST = 8;

/**
 * /scent and /scent/:family (Scent board): hero with live counts, the six families, the chosen one as
 * a room, its candles, then Gifting. The board's "Signature blends" recipes are not shown: there is
 * no blend data in Firestore, and the board's percentages are examples.
 */
export const ScentPage: React.FC = () => {
  const { family } = useParams();
  const { products, loading } = useCatalog();
  const { scentFamilies } = useTaxonomy();
  const [showAll, setShowAll] = React.useState<string | null>(null);
  const live = products.filter((p) => p.isActive !== false && !p.isHistorical);
  const unknown = family && !scentFamilies.some((f) => f.slug === family);
  const selected = (family ? scentFamilies.find((f) => f.slug === family) : undefined) || scentFamilies[0];
  const copy = FAMILY_BOARDS[selected?.slug];
  const text = selected?.description || copy?.text;
  useDocumentMeta(family ? (unknown ? 'Page not found' : `${selected.name} scents`) : 'Shop by Scent', family ? text : undefined);
  if (unknown || !selected) return <NotFoundPage />;

  const inFamily = productsInFamily(live, selected.slug);
  const shown = showAll === selected.slug ? inFamily : inFamily.slice(0, FIRST);
  const counts = scentCounts(live);
  const photo = selected.headerImage || copy?.photo;
  const stats = [
    { label: 'Families', value: scentFamilies.length },
    { label: 'Core oils', value: counts.oils },
    { label: 'Blends', value: counts.blends }
  ].filter((s) => s.value > 0);

  return (
    <>
      <BoardHero
        image={BOARD_HEROES.scent}
        side={0.55}
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Shop by scent' }]}
        eyebrow="Six fragrance families"
        before="Shop by"
        script="Scent"
        sub={`${counts.oils ? `${numberWord(counts.oils)} core` : 'Our core'} fragrance oils and our curated blends. Start with how you want the room to feel.`}
        subMax={480}
        aside={<Stats items={stats} label="Scents at a glance" />}
      />

      <section aria-label="Choose a family">
        <nav className="b-w b-g b-g3 one" style={{ padding: '40px 0 0', gap: 14 }} aria-label="Scent families">
          {scentFamilies.map((f) => {
            const on = f.slug === selected.slug;
            const img = f.headerImage || FAMILY_BOARDS[f.slug]?.photo;
            return (
              <Link key={f.slug} to={paths.scent(f.slug)} state={{ keepScroll: true }} className={`b-hud b-opt b-famopt${on ? ' on' : ''}`} aria-current={on ? 'true' : undefined}>
                {img && <Picture image={img} sizes="58px" widths={[320]} />}
                <span className="tx">
                  <span className="b-serif" style={{ fontSize: 24 }}>{f.name}</span>
                  <span className="b-muted" style={{ fontSize: 13 }}>{FAMILY_BOARDS[f.slug]?.oils}</span>
                </span>
                <span className="b-micro b-num" style={{ marginLeft: 'auto' }}>{productsInFamily(live, f.slug).length}</span>
              </Link>
            );
          })}
        </nav>
      </section>

      <section className="b-room" style={{ marginTop: 40, height: 640 }} aria-labelledby="h-fam">
        {photo && <SoftPhoto image={photo} />}
        <div className="b-w b-split b-65 b-fam-split" style={{ height: '100%', gap: 72, alignItems: 'center' }}>
          <div>
            <p className="b-micro b-rose" style={{ margin: '0 0 18px' }}>{copy?.room}</p>
            <h2 className="b-h2" id="h-fam">
              <span className="b-script" style={{ fontSize: '1.2em' }}>{selected.name}</span>
            </h2>
            {text && <p className="b-lede" style={{ marginTop: 22 }}>{text}</p>}
            {copy && <p className="b-micro" style={{ margin: '22px 0 0' }}>{copy.oils}</p>}
            {inFamily.length > 0 && (
              <>
                <a href="#fam-list" className="b-btn pri" style={{ marginTop: 32 }}>See the candles</a>
                <span className="b-micro b-num" style={{ marginLeft: 18 }}>{inFamily.length} candle{inFamily.length === 1 ? '' : 's'} in this family</span>
              </>
            )}
          </div>
          <div className="b-arch" style={{ height: 520, boxShadow: '0 50px 90px -30px rgba(0,0,0,.8)' }}>
            {photo && <Picture image={photo} sizes="(min-width: 960px) 540px, 100vw" />}
          </div>
        </div>
      </section>

      <section id="fam-list" aria-labelledby="h-fl">
        <div className="b-w" style={{ padding: '90px 0 100px' }}>
          <BoardHead eyebrow="In this family" before={selected.name} script="candles" id="h-fl" action={<Link to={paths.shop()} className="b-q">Shop all candles →</Link>} />
          {loading ? (
            <p role="status" className="b-muted">Loading…</p>
          ) : inFamily.length ? (
            <>
              <div className="b-g b-g4" style={{ gap: '40px 24px' }}>
                {shown.map((p) => <BoardCard key={p.id} product={p} square sizes={false} note={false} nameSize={23} />)}
              </div>
              {inFamily.length > shown.length && (
                <p style={{ margin: '48px 0 0', textAlign: 'center' }}>
                  <button type="button" className="b-btn out" onClick={() => setShowAll(selected.slug)}>Show all {inFamily.length} candles</button>
                </p>
              )}
            </>
          ) : (
            <EmptyNote>No candles in this family yet.</EmptyNote>
          )}
        </div>
      </section>

      <BoardPortal to={paths.gifting()} image={BACKDROPS.bRosewood} eyebrow="Continue · Gifting" before="The art of" script="gifting" text="Hand-wrapped candles for Christmas, birthdays, weddings, new homes and your team." />
    </>
  );
};
