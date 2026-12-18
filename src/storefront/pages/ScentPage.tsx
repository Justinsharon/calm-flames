import React from 'react';
import { Link, useParams } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { commonNotes, fragranceOptions, inScentFamily, tileImage, withProducts } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { useDocumentMeta } from '../hooks/useMotion';
import { PageHero, HeroTitle } from '../components/PageHero';
import { ProductGrid } from '../components/ProductCard';
import { Room, Portal } from '../components/Room';
import { EmptyNote } from '../components/ui';
import { NotFoundPage } from './NotFoundPage';
import { BOARD_HEROES, COLLECTION_HEROES, HOME_SLIDES } from '../lib/boardHeroes';
import { ProductImage } from '../components/ProductImage';

/**
 * /scent and /scent/:family, on the Scent board (2027): hero with live counts, family picker,
 * the chosen family as a room (description, notes, arch photo), its candles, then a portal to
 * Gifting. Families come from the taxonomy docs; only families with live products are listed.
 * "Signature blends" (recipes with %) is not rendered: there is no data source for blend recipes.
 */
export const ScentPage: React.FC = () => {
  const { family } = useParams();
  const { products, loading } = useCatalog();
  const { scentFamilies } = useTaxonomy();
  const live = withProducts(scentFamilies, products, inScentFamily);
  const unknown = family && !scentFamilies.some((f) => f.slug === family);
  const selected = family ? scentFamilies.find((f) => f.slug === family) : live[0];
  useDocumentMeta(family ? (selected ? `${selected.name} scents` : 'Page not found') : 'Shop by Scent', selected?.description);
  if (unknown) return <NotFoundPage />;

  const inFamily = selected ? inScentFamily(products, selected.slug) : [];
  const familyNames = Object.fromEntries(scentFamilies.map((f) => [f.slug, f.name]));
  const famImage = selected ? tileImage(selected, inFamily) : undefined;
  const oils = fragranceOptions(products.filter((p) => p.isActive !== false && !p.isHistorical));
  const stats = [
    live.length ? { label: 'Families', value: live.length } : null,
    oils.length ? { label: 'Fragrances', value: oils.length } : null,
    { label: 'Candles', value: products.filter((p) => p.isActive !== false && !p.isHistorical).length }
  ].filter((x): x is { label: string; value: number } => Boolean(x && x.value));

  return (
    <>
      <PageHero
        image={BOARD_HEROES.scent}
        side={0.55}
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Shop by scent', to: family ? paths.scent() : undefined }, ...(family && selected ? [{ label: selected.name }] : [])]}
        eyebrow={live.length ? `${live.length} fragrance famil${live.length === 1 ? 'y' : 'ies'}` : 'Fragrance families'}
        title={<HeroTitle before="Shop by" script="Scent" />}
        minHeight={720}
      >
        <div className="hero-row fade-in" style={{ animationDelay: '.6s' }}>
          <p className="serif hero-sub" style={{ margin: 0, maxWidth: 480, fontSize: 24, lineHeight: 1.4, color: 'var(--color-ivory-2)' }}>
            Our core fragrance oils and curated blends. Start with how you want the room to feel.
          </p>
          {!loading && stats.length > 0 && (
            <div className="hud stat-hud" aria-label="Scents at a glance">
              {stats.map((s) => (
                <div key={s.label}>
                  <span className="micro" style={{ margin: 0 }}>{s.label}</span>
                  <span className="v num">{s.value}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </PageHero>

      {loading ? (
        <p className="wrap" role="status" style={{ paddingTop: 48, paddingBottom: 110, color: 'var(--color-muted)' }}>Loading…</p>
      ) : live.length === 0 ? (
        <section className="wrap" style={{ paddingTop: 48, paddingBottom: 110 }}>
          <EmptyNote>Our scent families are being catalogued. Please check back soon.</EmptyNote>
        </section>
      ) : (
        <>
          <section className="wrap" style={{ paddingTop: 40 }} aria-label="Choose a family">
            <nav aria-label="Scent families" className="fam-grid">
              {live.map((f) => {
                const ps = inScentFamily(products, f.slug);
                const img = tileImage(f, ps);
                const on = selected?.slug === f.slug;
                return (
                  <Link key={f.slug} to={paths.scent(f.slug)} className={`hud opt fam-opt${on ? ' on' : ''}`} aria-current={on ? 'page' : undefined}>
                    {img ? <ProductImage src={img} sizes="(min-width: 900px) 25vw, 50vw" maxWidth={800} fallbackWidths={[480]} /> : <span className="noimg" />}
                    <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.3, minWidth: 0 }}>
                      <span className="serif" style={{ fontSize: 24 }}>{f.name}</span>
                      {commonNotes(ps, 3).length > 0 && <span className="muted" style={{ fontSize: 13 }}>{commonNotes(ps, 3).join(' · ')}</span>}
                    </span>
                    <span className="micro num" style={{ margin: '0 0 0 auto' }}>{ps.length}</span>
                  </Link>
                );
              })}
            </nav>
          </section>

          {selected && (
            <Room image={famImage} soft className="fam-room" label={selected.name} style={{ marginTop: 40 }}>
              <div className="wrap fam-split" style={{ paddingTop: 90, paddingBottom: 90 }}>
                <div>
                  <p className="micro" style={{ color: 'var(--color-rose)' }}>{inFamily.length} candle{inFamily.length === 1 ? '' : 's'} in this family</p>
                  <h2 className="h2x">
                    <span className="script" style={{ fontSize: '1.2em' }}>{selected.name}</span>
                  </h2>
                  {selected.description && <p className="lede" style={{ marginTop: 22 }}>{selected.description}</p>}
                  {commonNotes(inFamily, 5).length > 0 && <p className="micro" style={{ margin: '22px 0 0' }}>{commonNotes(inFamily, 5).join(' · ')}</p>}
                  {inFamily.length > 0 && (
                    <a href="#fam-list" className="btn btn-pri" style={{ marginTop: 32 }}>See the candles</a>
                  )}
                </div>
                {famImage && (
                  <div className="arch">
                    <img src={famImage} alt="" loading="lazy" decoding="async" />
                  </div>
                )}
              </div>
            </Room>
          )}

          {selected && (
            <section id="fam-list" className="wrap" style={{ paddingTop: 90, paddingBottom: 100 }} aria-labelledby="h-fl">
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 24, marginBottom: 48 }}>
                <div>
                  <p className="micro">In this family</p>
                  <h2 className="h2x" id="h-fl">
                    {selected.name} <span className="script">candles</span>
                  </h2>
                </div>
                <Link to={paths.shop()} className="q">Shop all candles →</Link>
              </div>
              {inFamily.length ? <ProductGrid products={inFamily} familyNames={familyNames} /> : <EmptyNote>No candles in this family yet. <Link className="lnk" to={paths.scent()}>See all scents</Link></EmptyNote>}
            </section>
          )}
        </>
      )}
      <Portal to={paths.gifting()} image={BOARD_HEROES.gifting} eyebrow="Continue · Gifting" before="The art of" script="gifting" text="Hand-wrapped candles and hampers for the moments that matter." />
    </>
  );
};
