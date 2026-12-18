import { useApprovedReviews } from '../hooks/useReviews';
import { ReviewCard } from '../components/ReviewCard';
import { Portal } from '../components/Room';
import { canAddToCart } from '../../lib/storefront';
import React, { useState } from 'react';
import { Link } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import {
  commonNotes,
  forOccasion,
  inCollection,
  inScentFamily,
  tileImage,
  withProducts,
  withTag
} from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { BACKDROPS } from '../lib/backdrops.generated';
import { formatInr } from '../../lib/storefront';
import { hasVerifiedPrice } from '../../lib/productMapping';
import { Picture } from '../components/Picture';
import { useDocumentMeta, usePointerParallax } from '../hooks/useMotion';
import { usePage, usePublishedPages } from '../hooks/usePages';
import { ArchTile, OccasionTile, ScentChip } from '../components/Tiles';
import { ProductGrid } from '../components/ProductCard';
import { ButtonLink, RingIcon, SectionHead, Title } from '../components/ui';
import { sizedImage } from '../../lib/imageUrl';

/** Home: Hero → trust strip → Collections → Bestsellers → Build a Box → Shop by Scent → Gifting →
 *  Our story → Reviews (hidden: no review source yet) → Journal → Join the Ritual. */
/**
 * Board Main.dc.html hero: five collection photos (bundled decoration, like the backdrops), one shown
 * at a time, switched from the "Now showing" card. Names, links and "From ₹…" come from live data.
 */
const HERO_SLIDES = [
  { slug: 'coconut-shell', image: BACKDROPS.heroCoconut },
  { slug: 'pillar-sculptural', image: BACKDROPS.heroPillar },
  { slug: 'urli-centrepieces', image: BACKDROPS.heroUrli },
  { slug: 'jar-candles', image: BACKDROPS.heroJars },
  { slug: 'floral-bouquets', image: BACKDROPS.heroBouquets }
] as const;

export const HomePage: React.FC = () => {
  useDocumentMeta(undefined, undefined);
  const { products } = useCatalog();
  const { collections, scentFamilies, occasions } = useTaxonomy();
  const { cod, buildABox } = useStoreSettings();
  const { pages: stories } = usePublishedPages('journal');
  const { page: returnsPage } = usePage('returns');
  const { page: storyPage } = usePage('our-story');
  const hero = usePointerParallax<HTMLElement>();
  const [heroIdx, setHeroIdx] = useState(0);
  const tilt = usePointerParallax<HTMLDivElement>();

  const liveCollections = withProducts(collections, products, inCollection);
  const heroCards = HERO_SLIDES.map((h) => {
    const items = inCollection(products, h.slug);
    const prices = items.filter((p) => hasVerifiedPrice(p)).map((p) => p.price);
    const name = collections.find((c) => c.slug === h.slug)?.name || '';
    return { name, price: prices.length ? `From ${formatInr(Math.min(...prices))}` : items.length ? 'Price coming soon' : '' };
  }).filter((c) => c.name);
  const liveFamilies = withProducts(scentFamilies, products, inScentFamily);
  const liveOccasions = withProducts(occasions, products, forOccasion);
  const tagged = withTag(products, 'bestseller');
  // "Four to begin with": the owner's bestseller tags, else the first four priced designs.
  const bestsellers = (tagged.length ? tagged : products.filter((p) => canAddToCart(p))).slice(0, 4);
  const { reviews } = useApprovedReviews();
  const portalCollection = liveCollections[2] || liveCollections[0];
  const botanicals = commonNotes(products, 8);
  const boxProducts = products.filter((p) => Boolean(p.boxSize) && p.image).slice(0, 3);
  const familyNames = Object.fromEntries(scentFamilies.map((f) => [f.slug, f.name]));
  const shopLink = paths.shop();
  const tiltStyle = { transform: `translate3d(${(tilt.pos.x * 14).toFixed(1)}px,0,0) rotateY(${(tilt.pos.x * 3).toFixed(2)}deg) rotateX(${(tilt.pos.y * -2).toFixed(2)}deg)`, transition: 'transform 1s var(--ease-soft)' };

  const trust = [
    { title: 'Handmade', sub: 'Poured in small batches', icon: <><path d="M12 3c2 3 4 4.5 4 8a4 4 0 01-8 0c0-3.5 2-5 4-8z" /><path d="M12 15v6" /></> },
    { title: 'Soy wax', sub: 'Candle-grade fragrance oils', icon: <><path d="M5 19c8 0 14-6 14-14C11 5 5 11 5 19z" /><path d="M5 19l8-8" /></> },
    ...(cod ? [{ title: 'Cash on delivery', sub: cod.codMinOrder ? `On orders above ${formatInr(cod.codMinOrder - 1)}` : 'Or UPI, cards, netbanking', icon: <><rect x="3" y="7" width="18" height="12" rx="2" /><path d="M3 11h18" /></> }] : []),
    { title: 'Delivery', sub: 'Across India with Shiprocket', icon: <><path d="M3 7h11v9H3z" /><path d="M14 10h4l3 3v3h-7" /><circle cx="7" cy="18" r="1.5" /><circle cx="17" cy="18" r="1.5" /></> }
  ];

  return (
    <>
      {/* Hero (board Main.dc.html) */}
      <section ref={hero.ref} className="hero home-hero" style={{ minHeight: 'min(920px, 100svh)' }} aria-label="Welcome">
        <div className="hero-media" style={{ transform: `translate3d(${(hero.pos.x * -30).toFixed(1)}px, ${(hero.pos.y * -30).toFixed(1)}px, 0)` }}>
          {HERO_SLIDES.map((h, i) => (
            <div key={h.slug} className="home-hero-slide" style={{ opacity: i === heroIdx ? 1 : 0 }} aria-hidden={i !== heroIdx}>
              <Picture image={h.image} eager={i === 0} className="drift" style={{ objectPosition: '50% 40%' }} />
            </div>
          ))}
        </div>
        <div className="hero-fade" aria-hidden="true" style={{ background: 'linear-gradient(180deg, rgba(30,11,15,.3) 0%, rgba(30,11,15,0) 22%, rgba(30,11,15,0) 50%, rgba(30,11,15,.5) 74%, rgba(30,11,15,1) 100%)' }} />
        <div className="wrap" style={{ position: 'relative', zIndex: 10, minHeight: 'min(920px, 100svh)', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', paddingTop: 150, paddingBottom: 220 }}>
          <p className="eyebrow fade-in" style={{ animationDelay: '.2s', margin: '0 0 10px' }}>Hand-poured in Bengaluru · Soy wax · Candle-grade fragrance oils</p>
          <h1 aria-label="Light. Breathe. Be." className="script" style={{ margin: 0, fontSize: 'clamp(4.2rem, 13vw, 200px)', lineHeight: 0.95, textShadow: '0 6px 40px rgba(30,11,15,.45)' }}>
            {['Light.', 'Breathe.', 'Be.'].map((w, i) => (
              <React.Fragment key={w}>
                <span className="word" aria-hidden="true" style={{ animationDelay: `${(0.35 + i * 0.22).toFixed(2)}s` }}>{w}</span>{' '}
              </React.Fragment>
            ))}
          </h1>
          <div className="fade-in" style={{ animationDelay: '1.1s', display: 'flex', flexWrap: 'wrap', gap: 28, alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 28 }}>
            <p className="serif hero-sub" style={{ margin: 0, maxWidth: 440, fontSize: 24, lineHeight: 1.4, color: 'var(--color-ivory-2)' }}>
              Candles that slow an evening down: mogra, sandalwood, rose and oud, poured by hand in small batches.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
              <ButtonLink to={shopLink}>Shop the collections</ButtonLink>
              {buildABox ? <ButtonLink to={paths.buildBox()} variant="out">Build a gift box</ButtonLink> : <ButtonLink to={paths.scent()} variant="out">Find your scent</ButtonLink>}
            </div>
          </div>
        </div>
        {heroCards.length > 0 && (
          <div className="glass fade-in home-hero-card" style={{ animationDelay: '1.5s' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="micro">Now showing</span>
              <span className="micro" style={{ color: 'var(--color-rose)' }}>{String(heroIdx + 1).padStart(2, '0')} / {String(HERO_SLIDES.length).padStart(2, '0')}</span>
            </div>
            <Link to={paths.collection(HERO_SLIDES[heroIdx].slug)} className="serif" style={{ display: 'block', fontSize: 28, lineHeight: 1.1, margin: '8px 0 2px', textDecoration: 'none' }}>{heroCards[heroIdx]?.name}</Link>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
              <span style={{ fontWeight: 700 }}>{heroCards[heroIdx]?.price}</span>
              <Link to={paths.collection(HERO_SLIDES[heroIdx].slug)} style={{ fontSize: 13 }}>Explore →</Link>
            </div>
            <hr className="hair" />
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              {HERO_SLIDES.map((h, i) => (
                <button key={h.slug} type="button" className={`thumb${i === heroIdx ? ' on' : ''}`} aria-pressed={i === heroIdx} aria-label={`Show ${heroCards[i]?.name}`} onClick={() => setHeroIdx(i)} style={{ width: 48, height: 48 }}>
                  <Picture image={h.image} sizes="48px" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                </button>
              ))}
            </div>
          </div>
        )}
        <div aria-hidden="true" className="fade-in home-hero-scroll" style={{ animationDelay: '1.6s' }}>
          Scroll<span><span className="scroll-cue" /></span>
        </div>
      </section>

      {/* Trust strip */}
      <section aria-label="Why The Calm Flame" className="wrap" style={{ position: 'relative', zIndex: 15, marginTop: -130, perspective: 1000 }}>
        <div ref={tilt.ref} className="glass" style={{ background: 'rgba(92,22,34,.34)', boxShadow: '0 30px 80px rgba(0,0,0,.4)', overflow: 'hidden', ...tiltStyle }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 24, padding: '32px 36px' }}>
            {trust.map((t) => {
              const inner = (
                <>
                  <RingIcon>{t.icon}</RingIcon>
                  <span style={{ fontSize: 14 }}>
                    <strong style={{ display: 'block', fontSize: 15 }}>{t.title}</strong>
                    <span style={{ color: 'var(--color-muted)' }}>{t.sub}</span>
                  </span>
                </>
              );
              return 'to' in t && t.to ? (
                <Link key={t.title} to={t.to} style={{ display: 'flex', gap: 14, alignItems: 'center', textDecoration: 'none' }}>{inner}</Link>
              ) : (
                <div key={t.title} style={{ display: 'flex', gap: 14, alignItems: 'center' }}>{inner}</div>
              );
            })}
          </div>
          {botanicals.length >= 3 && (
            <div className="marquee" aria-label={`Our botanicals: ${botanicals.join(', ')}`}>
              <div className="marquee-track" aria-hidden="true">
                {[...botanicals, ...botanicals].map((b, i) => (
                  <span key={i} style={{ padding: '0 30px', fontSize: 12, fontWeight: 700, letterSpacing: '.3em', textTransform: 'uppercase', color: 'rgba(244,237,231,.6)', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 30 }}>
                    {b}<span style={{ color: 'var(--color-taupe)' }}>✦</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Collections */}
      {liveCollections.length > 0 && (
        <section className="wrap" style={{ paddingTop: 120, paddingBottom: 100 }}>
          <SectionHead center eyebrow="Shop by collection" before="Our" script="Collections" />
          <div className="p3 arch-row">
            {liveCollections.map((c) => (
              <ArchTile key={c.slug} to={paths.collection(c.slug)} name={c.name} image={tileImage(c, inCollection(products, c.slug))} />
            ))}
          </div>
        </section>
      )}

      {/* Bestsellers */}
      {bestsellers.length > 0 && (
        <section className="wrap" style={{ paddingTop: liveCollections.length ? 0 : 120, paddingBottom: 110 }}>
          <SectionHead eyebrow="01 — Start here" before="Four to" script="begin with" action={<Link to={shopLink} className="lnk">See all {products.filter((p) => p.isActive !== false && !p.isHistorical).length} candles →</Link>} />
          <ProductGrid products={bestsellers} familyNames={familyNames} />
        </section>
      )}

      {/* Build a Box: only when the owner has configured it in settings/store */}
      {buildABox && boxProducts.length > 0 && (
        <section className="wrap" style={{ paddingBottom: 110 }}>
          <div className="glass" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 40, padding: 'clamp(28px, 4vw, 56px)', background: 'linear-gradient(135deg, rgba(123,30,46,.55), rgba(92,22,34,.25))' }}>
            <div className="box-stack" aria-hidden="true" style={{ flex: '1 1 420px', minWidth: 0 }}>
              {boxProducts.map((p, i) => <img key={p.id} className={`b${i + 1}`} src={sizedImage(p.image, 640)} alt="" loading="lazy" decoding="async" />)}
            </div>
            <div style={{ flex: '1 1 380px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
              <p className="eyebrow" style={{ margin: 0 }}>Build a Box</p>
              <Title before="The gift," script="made by you" />
              <p style={{ margin: 0, color: 'var(--color-muted)' }}>
                Boxes of {buildABox.sizes.map((s) => s.count).join(', ')} candles. Pick the ones you love; we wrap it.
              </p>
              <div>
                <ButtonLink to={paths.buildBox()}>Build your box</ButtonLink>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Shop by Scent */}
      {liveFamilies.length > 0 && (
        <section style={{ position: 'relative', background: 'var(--color-ink-2)', overflow: 'hidden' }}>
          <div aria-hidden="true" style={{ position: 'absolute', width: 700, height: 700, left: -200, top: -200, background: 'radial-gradient(circle, rgba(123,30,46,.6), rgba(123,30,46,0) 65%)' }} />
          <div className="wrap" style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', gap: 56, alignItems: 'center', paddingTop: 110, paddingBottom: 110 }}>
            <div style={{ flex: '1 1 320px', minWidth: 0 }}>
              <p className="eyebrow">Shop by scent</p>
              <Title before="Find your" script="scent" style={{ marginBottom: 20 }} />
              <p style={{ color: 'var(--color-muted)', margin: '0 0 30px', maxWidth: 360 }}>Start with how you want the room to feel.</p>
              <ButtonLink to={paths.scent()} variant="out">Explore all scents</ButtonLink>
            </div>
            <div className="p3" style={{ flex: '2 1 560px', minWidth: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 14 }}>
              {liveFamilies.map((f) => {
                const ps = inScentFamily(products, f.slug);
                return <ScentChip key={f.slug} to={paths.scent(f.slug)} name={f.name} notes={commonNotes(ps, 3)} image={tileImage(f, ps)} />;
              })}
            </div>
          </div>
        </section>
      )}

      {/* Gifting: the occasion mapping is not ready for launch (owner decision) */}
      <section className="wrap" style={{ paddingTop: 110, paddingBottom: 20 }} aria-label="Gifts for every occasion">
        <SectionHead eyebrow="Gifting" before="Gifts for every" script="occasion" action={<Link to={paths.info('corporate')} className="lnk">Corporate orders →</Link>} />
        <div className="hud" style={{ padding: 'clamp(24px, 4vw, 40px)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 20 }}>
          <p className="serif" style={{ margin: 0, fontSize: 28 }}>
            Coming <span className="script" style={{ color: 'var(--color-rose)' }}>soon</span>
          </p>
          <p style={{ margin: 0, color: 'var(--color-muted)', maxWidth: 520 }}>Gift ideas by occasion are on their way. Meanwhile, every candle can be gift-wrapped with a note.</p>
          <ButtonLink to={paths.gifting()} variant="out">Explore gifting</ButtonLink>
        </div>
      </section>

      {/* Our story */}
      <section className="wrap" style={{ paddingTop: 110, paddingBottom: 60, perspective: 1000 }}>
        <div className="glass" style={{ background: 'rgba(92,22,34,.3)', textAlign: 'center', padding: 'clamp(40px, 6vw, 88px) clamp(24px, 6vw, 96px)', boxShadow: '0 30px 80px rgba(0,0,0,.4)', ...tiltStyle }}>
          <p className="serif" style={{ margin: '0 0 24px', fontStyle: 'italic', fontSize: 20, color: 'rgba(244,237,231,.75)' }}>Our story</p>
          <h2 className="serif" style={{ margin: '0 auto', maxWidth: 1000, fontWeight: 400, fontSize: 'clamp(2.2rem, 4.6vw, 68px)', lineHeight: 1.12 }}>
            Poured by hand with <span className="script" style={{ color: 'var(--color-rose)' }}>mogra</span>,{' '}
            <span className="script" style={{ color: 'var(--color-rose)' }}>sandalwood</span> and{' '}
            <span className="script" style={{ color: 'var(--color-rose)' }}>rose</span>, so every evening can slow to the pace of a <em>flame</em>.
          </h2>
          {storyPage && (
            <div style={{ marginTop: 36 }}>
              <ButtonLink to={paths.info('our-story')} variant="out">Read our story</ButtonLink>
            </div>
          )}
        </div>
      </section>

      {/* Reviews: approved only; hidden while there are none */}
      {reviews.length > 0 && (
        <section className="wrap" style={{ paddingTop: 60, paddingBottom: 60 }} aria-label="Customer reviews">
          <SectionHead eyebrow="Customer reviews" before="Loved in" script="their words" action={<Link to={`${paths.journal()}#reviews`} className="lnk">Read all reviews →</Link>} />
          <ul style={{ margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
            {reviews.slice(0, 6).map((r) => (
              <ReviewCard key={r.id} review={r} />
            ))}
          </ul>
        </section>
      )}

      {/* Journal */}
      {stories.length > 0 && (
        <section className="wrap" style={{ paddingTop: 60, paddingBottom: 110 }}>
          <SectionHead before="From the" script="Journal" action={<Link to={paths.journal()} className="lnk">All stories →</Link>} />
          <div className="p3" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 28 }}>
            {stories.slice(0, 3).map((s) => (
              <Link key={s.slug} to={paths.journal(s.slug)} className="tilt" style={{ borderRadius: 18 }}>
                <div style={{ overflow: 'hidden', borderRadius: 18, position: 'relative', background: 'var(--color-ink-2)', height: 250 }}>
                  {s.heroImage && <img src={s.heroImage} alt="" loading="lazy" style={{ width: '100%', height: 250, objectFit: 'cover', display: 'block' }} />}
                  <span className="shine" aria-hidden="true" />
                </div>
                {s.category && <span style={{ display: 'block', paddingTop: 16, fontSize: 12, letterSpacing: '.2em', textTransform: 'uppercase', color: 'var(--color-muted)' }}>{s.category}</span>}
                <span className="serif" style={{ display: 'block', fontSize: 27, lineHeight: 1.2, marginTop: 6 }}>{s.title}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <JoinTheRitual />
      {portalCollection && (
        <Portal
          to={paths.collection(portalCollection.slug)}
          image={tileImage(portalCollection, inCollection(products, portalCollection.slug))}
          eyebrow={`Continue · ${portalCollection.name}`}
          before={portalCollection.name.split(' ').slice(0, -1).join(' ') || portalCollection.name}
          script={portalCollection.name.split(' ').length > 1 ? portalCollection.name.split(' ').slice(-1)[0] : ''}
          text={portalCollection.description}
        />
      )}
    </>
  );
};

/** Newsletter sign-up, stored server-side (POST /api/newsletter). */
const JoinTheRitual: React.FC = () => {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('sending');
    try {
      const res = await fetch('/api/newsletter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Please try again.');
      setState('done');
    } catch (err: any) {
      setState('error');
      setMsg(err?.message || 'Please try again.');
    }
  };
  return (
    <section style={{ position: 'relative', overflow: 'hidden', background: 'var(--color-ink-2)', marginTop: 50 }}>
      <div aria-hidden="true" style={{ position: 'absolute', width: 800, height: 800, right: -250, top: -300, background: 'radial-gradient(circle, rgba(123,30,46,.6), rgba(123,30,46,0) 65%)' }} />
      <div className="wrap" style={{ position: 'relative', textAlign: 'center', paddingTop: 96, paddingBottom: 96 }}>
        <Title before="Join the" script="Ritual" style={{ marginBottom: 12 }} />
        <p style={{ color: 'var(--color-muted)', margin: '0 0 30px' }}>New scents and festive drops, straight to your inbox.</p>
        {state === 'done' ? (
          <p className="script" role="status" style={{ fontSize: 44, color: 'var(--color-rose)', margin: 0 }}>Thank you</p>
        ) : (
          <form onSubmit={submit} className="glass" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', alignItems: 'flex-end', maxWidth: 560, margin: '0 auto', padding: 10, borderRadius: 999 }}>
            <label style={{ flex: '1 1 240px', display: 'flex', flexDirection: 'column', textAlign: 'left', fontSize: 11, letterSpacing: '.14em', textTransform: 'uppercase', color: 'var(--color-muted)', paddingLeft: 18 }}>
              Email address
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email"
                style={{ marginTop: 2, minHeight: 36, padding: 0, border: 0, background: 'transparent', color: 'var(--color-ivory)', font: 'inherit', fontSize: 15, letterSpacing: 0, textTransform: 'none', outlineOffset: 4 }} />
            </label>
            <button type="submit" className="btn btn-pri" disabled={state === 'sending'}>{state === 'sending' ? 'Joining…' : 'Subscribe'}</button>
          </form>
        )}
        {state === 'error' && <p role="alert" style={{ color: 'var(--color-rose)', marginTop: 14 }}>{msg}</p>}
      </div>
    </section>
  );
};
