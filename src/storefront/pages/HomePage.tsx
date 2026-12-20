import React, { useState } from 'react';
import { Link } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { forOccasion, formatInr, inCollection, productSizes } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { hasVerifiedPrice } from '../../lib/productMapping';
import { studioFromContact } from '../../lib/studio';
import type { BuildABoxSettings } from '../../lib/storeSettings';
import { useApprovedReviews } from '../hooks/useReviews';
import { useDocumentMeta, usePointerParallax } from '../hooks/useMotion';
import { usePage } from '../hooks/usePages';
import { ArchCard, BoardCard, BoardHead, BoardPortal, Eyebrow, H2, ReviewColumns, SoftPhoto } from '../components/Board';
import { GiftBox3D } from '../components/GiftBox3D';
import { Picture } from '../components/Picture';
import { HOME_SLIDES } from '../lib/boardHeroes';
import { BACKDROPS } from '../lib/backdrops.generated';
import { COLLECTION_BOARDS, FAMILY_BOARDS, OCCASION_PHOTOS, beginWith, codAbove, firstParagraph, inBoardOrder, numberWord, orList, shortAddress, shortHours, sizesLabel, splitName } from '../lib/board';

/**
 * Home, section by section as on the Main board: hero, trust strip, Our Collections, 03 Four to begin
 * with, 04 Build your own box, 05 Shop by scent, 06 Gifting, 07 Our studio, reviews, 08 Letters from
 * the studio, then the Coconut Shell card. Prices, counts, names, settings and page text are live.
 */
const HERO_SLIDES = HOME_SLIDES;

export const HomePage: React.FC = () => {
  useDocumentMeta(undefined, undefined);
  const { products } = useCatalog();
  const { collections, scentFamilies, occasions } = useTaxonomy();
  const { cod, buildABox, settings } = useStoreSettings();
  const { page: storyPage } = usePage('our-story');
  const { page: contact } = usePage('contact');
  const { reviews } = useApprovedReviews();
  const hero = usePointerParallax<HTMLElement>();
  const [heroIdx, setHeroIdx] = useState(0);

  const live = products.filter((p) => p.isActive !== false && !p.isHistorical);
  const liveCollections = inBoardOrder(collections).filter((c) => inCollection(live, c.slug).length > 0);
  const heroCards = HERO_SLIDES.map((h) => {
    const items = inCollection(products, h.slug);
    const prices = items.filter((p) => hasVerifiedPrice(p)).map((p) => p.price);
    const name = collections.find((c) => c.slug === h.slug)?.name || '';
    return { name, price: prices.length ? `From ${formatInr(Math.min(...prices))}` : items.length ? 'Price coming soon' : '' };
  }).filter((c) => c.name);
  const four = beginWith(live);
  const studio = studioFromContact(contact?.body);
  const story = firstParagraph(storyPage?.body);
  const tiles = [
    { label: 'Studio', value: shortAddress(studio.address), serif: true },
    { label: 'Hours', value: shortHours(studio.hours), serif: true },
    { label: 'Write to us', value: studio.email },
    { label: 'Delivery', value: 'Across India with Shiprocket' }
  ].filter((t) => t.value);
  const coconut = collections.find((c) => c.slug === 'coconut-shell');
  const shells = inCollection(live, 'coconut-shell');
  const shellSizes = [...new Set(shells.flatMap(productSizes))];
  const range = sizesLabel(shellSizes).match(/^([\d.]+)–([\d.]+) (\w+)$/);

  const trust = [
    { title: 'Handmade', sub: 'Poured in small batches' },
    { title: 'Soy wax', sub: 'Candle-grade fragrance oils' },
    ...(cod ? [{ title: 'Cash on delivery', sub: cod.codMinOrder ? `On orders above ${codAbove(cod)}` : 'On every order' }] : []),
    { title: 'Delivery', sub: 'Across India with Shiprocket' }
  ];

  return (
    <>
      {/* Hero (board Main.dc.html) */}
      <section ref={hero.ref} className="hero home-hero" aria-label="Welcome">
        <div className="hero-media" style={{ transform: `translate3d(${(hero.pos.x * -30).toFixed(1)}px, ${(hero.pos.y * -30).toFixed(1)}px, 0)` }}>
          {HERO_SLIDES.map((h, i) => (
            <div key={h.slug} className="home-hero-slide" style={{ opacity: i === heroIdx ? 1 : 0 }} aria-hidden={i !== heroIdx}>
              <Picture image={h.image} eager={i === 0} className="drift" style={{ objectPosition: '50% 40%' }} />
            </div>
          ))}
        </div>
        <div className="hero-fade" aria-hidden="true" style={{ background: 'linear-gradient(180deg, rgba(30,11,15,.3) 0%, rgba(30,11,15,0) 22%, rgba(30,11,15,0) 50%, rgba(30,11,15,.5) 74%, rgba(30,11,15,1) 100%)' }} />
        <div className="b-welcome">
          <p className="b-micro fade-in" style={{ animationDelay: '.2s', margin: '0 0 10px', color: '#E0C9C3', fontSize: 12, letterSpacing: '.3em' }}>Hand-poured in Bengaluru · Soy wax · Candle-grade fragrance oils</p>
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
              <Link to={paths.shop()} className="b-btn pri">Shop the collections</Link>
              {buildABox ? <Link to={paths.buildBox()} className="b-btn out">Build a gift box</Link> : <Link to={paths.scent()} className="b-btn out">Find your scent</Link>}
            </div>
          </div>
        </div>
        {heroCards.length > 0 && (
          <div className="b-hud fade-in home-hero-card" style={{ animationDelay: '1.5s' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="b-micro">Now showing</span>
              <span className="b-micro b-num b-rose">{String(heroIdx + 1).padStart(2, '0')} / {String(HERO_SLIDES.length).padStart(2, '0')}</span>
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

      <section aria-label="Why The Calm Flame" className="b-w" style={{ zIndex: 15, marginTop: -150 }}>
        <div className="b-hud b-trust">
          {trust.map((t) => (
            <div key={t.title}>
              <span className="b-micro">{t.title}</span>
              <span className="b-serif">{t.sub}</span>
            </div>
          ))}
        </div>
      </section>

      {liveCollections.length > 0 && (
        <section aria-labelledby="h-col">
          <div className="b-w" style={{ padding: '130px 0 110px' }}>
            <div style={{ textAlign: 'center', marginBottom: 56 }}>
              <p className="b-micro" style={{ margin: '0 0 14px', fontSize: 12, letterSpacing: '.3em', color: '#E0C9C3' }}>Shop by collection</p>
              <h2 className="b-h2" id="h-col">
                Our <span className="b-script" style={{ fontSize: '1.3em' }}>Collections</span>
              </h2>
            </div>
            <div className="b-p3 b-g b-g6" style={{ gap: 22 }}>
              {liveCollections.map((c) => (
                <ArchCard key={c.slug} to={paths.collection(c.slug)} name={c.name} image={COLLECTION_BOARDS[c.slug]?.arch} cta="Explore →" />
              ))}
            </div>
          </div>
        </section>
      )}

      {four.length > 0 && (
        <section className="b-room" aria-labelledby="h-start">
          <SoftPhoto image={BACKDROPS.tP51} />
          <div className="b-w" style={{ padding: '110px 0' }}>
            <BoardHead n="03" eyebrow="Start here" before="Four to" script="begin with" id="h-start" action={<Link to={paths.shop()} className="b-q">See all {live.length} candles →</Link>} />
            <div className="b-four">
              {four.map((p, i) => (
                <BoardCard key={p.id} product={p} square={i > 0} fill={i === 0} photoSizes={i === 0 ? '(min-width: 960px) 36vw, 100vw' : '(min-width: 960px) 29vw, 50vw'} />
              ))}
            </div>
          </div>
        </section>
      )}

      {buildABox && <BoxSection cfg={buildABox} />}

      <section id="scent" className="b-room" style={{ overflow: 'clip' }} aria-labelledby="h-scent">
        <SoftPhoto image={BACKDROPS.tP61} />
        <div className="b-w b-split b-57" style={{ padding: '110px 0', gap: 72 }}>
          <div className="b-sticky" style={{ position: 'sticky', top: 40 }}>
            <Eyebrow n="05">Shop by scent</Eyebrow>
            <H2 id="h-scent" before="Six scent" script="families" />
            <Link to={paths.scent()} className="b-pc" style={{ marginTop: 36 }} aria-label="Shop by scent">
              <span className="ph"><Picture image={BACKDROPS.tP63} alt="Cinnamon spice jar candle with dried orange and star anise" sizes="(min-width: 960px) 38vw, 100vw" /></span>
            </Link>
          </div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, borderTop: '1px solid rgba(244,237,231,.12)' }}>
            {scentFamilies.map((f, i) => (
              <li key={f.slug}>
                <Link to={paths.scent(f.slug)} className="b-fam">
                  <span className="b-micro b-num">{String(i + 1).padStart(2, '0')}</span>
                  <span>
                    <span className="b-serif" style={{ fontSize: 32, display: 'block', lineHeight: 1.1 }}>{f.name}</span>
                    <span className="b-muted" style={{ fontSize: 15 }}>{FAMILY_BOARDS[f.slug]?.oils}</span>
                  </span>
                  <span className="b-micro">{FAMILY_BOARDS[f.slug]?.feel}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="gifting" className="b-room" aria-labelledby="h-gift">
        <SoftPhoto image={BACKDROPS.tP62} />
        <div className="b-w" style={{ padding: '110px 0' }}>
          <BoardHead n="06" eyebrow="Gifting" before="Gifts for every" script="occasion" id="h-gift" action={<Link to={`${paths.gifting()}#corporate`} className="b-q">Corporate orders →</Link>} />
          <div className="b-g b-g5" style={{ gap: 22 }}>
            {occasions.map((o) => {
              const corporate = o.slug === 'corporate';
              const to = corporate ? `${paths.gifting()}#corporate` : forOccasion(live, o.slug).length ? paths.gifting(o.slug) : paths.gifting();
              return (
                <Link key={o.slug} to={to} className="b-pc">
                  <span className="ph arch">{OCCASION_PHOTOS[o.slug] && <Picture image={OCCASION_PHOTOS[o.slug]} sizes="(min-width: 1100px) 240px, 50vw" />}</span>
                  <span className="b-script" style={{ fontSize: 38, lineHeight: 1, whiteSpace: 'nowrap', marginTop: 6 }}>{o.name}</span>
                  <span className="b-micro">{corporate ? 'Bulk orders →' : 'Shop gifts →'}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section id="studio" className="b-room" style={{ minHeight: 860 }} aria-labelledby="h-studio">
        <SoftPhoto image={BACKDROPS.bP11} />
        <div className="b-w b-split b-11" style={{ minHeight: 860, gap: 80, alignItems: 'center' }}>
          <div className="b-arch" style={{ height: 680, maxHeight: '140vw' }}>
            <Picture image={BACKDROPS.bP11} alt="Burgundy pillar candles on a table" sizes="(min-width: 960px) 600px, 100vw" />
          </div>
          <div>
            <Eyebrow n="07">Our studio</Eyebrow>
            <H2 id="h-studio" before="Poured by hand in" script="Bengaluru" />
            {story && <p className="b-lede" style={{ marginTop: 22 }}>{story}</p>}
            <div className="b-g" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14, marginTop: 36 }}>
              {tiles.map((t) => (
                <div key={t.label} className="b-hud" style={{ padding: 20 }}>
                  <span className="b-micro">{t.label}</span>
                  <p className={t.serif ? 'b-serif' : undefined} style={{ margin: '6px 0 0', fontSize: t.serif ? 22 : 16, overflowWrap: 'anywhere' }}>{t.value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {reviews.length > 0 && (
        <section aria-labelledby="h-rv">
          <div className="b-w" style={{ padding: '100px 0' }}>
            <BoardHead eyebrow="Customer reviews" before="Loved in" script="their words" id="h-rv" action={<Link to={`${paths.journal()}#reviews`} className="b-q">Read all reviews →</Link>} />
            <ReviewColumns reviews={reviews.slice(0, 6)} products={products} />
          </div>
        </section>
      )}

      <Letters offer={settings.newsletterOffer} />

      {coconut && shells.length > 0 && (
        <BoardPortal
          to={paths.collection(coconut.slug)}
          image={BACKDROPS.bP94}
          eyebrow={`Continue · ${coconut.name}`}
          {...splitName(coconut.name)}
          text={range ? `${numberWord(shells.length)} designs, each in ${numberWord(shellSizes.length).toLowerCase()} sizes from ${range[1]} ${range[3]} to ${range[2]} ${range[3]}.` : coconut.description}
        />
      )}
    </>
  );
};

/** The candles shown in the closed-up box on Home: the board's five shapes (decoration, not products). */
const BOX_SHAPES = [6, 8, 2, 3, 10];

const BoxSection: React.FC<{ cfg: BuildABoxSettings }> = ({ cfg }) => (
  <section className="b-room" style={{ height: 900 }} aria-labelledby="h-box">
    <SoftPhoto image={BACKDROPS.bP142} />
    <div className="b-w b-split b-75" style={{ height: '100%', alignItems: 'center', gap: 40 }}>
      <div className="b-box3d">
        <div className="b-glow" style={{ left: '10%', top: 0, width: 620, height: 620, maxWidth: '100%' }} aria-hidden="true" />
        <GiftBox3D
          count={cfg.sizes[0].count}
          shapes={BOX_SHAPES}
          ribbon="blush"
          note=""
          label="3D gift box with candles inside. Drag to turn it."
          fallback={<Picture image={BACKDROPS.bP142} alt="Gift box of candles" className="still" sizes="(min-width: 960px) 660px, 100vw" />}
        />
        <p className="b-micro hint">Drag to turn the box</p>
      </div>
      <div style={{ position: 'relative', zIndex: 2 }}>
        <Eyebrow n="04">Build your own box</Eyebrow>
        <H2 id="h-box" before="Fill a box," script="your" after="way" />
        <p className="b-lede" style={{ marginTop: 22 }}>
          Pick a box of {orList(cfg.sizes.map((s) => s.count))} and mix candles from any collection: pillars, jars, coconut shells, urlis and flowers. We wrap it by hand with your note.
        </p>
        <div className="b-g b-g3 keep" style={{ gap: 12, margin: '32px 0' }}>
          {cfg.sizes.map((s) => (
            <Link key={s.count} to={paths.buildBox()} className="b-hud b-opt" style={{ padding: '18px 16px', borderRadius: 20 }}>
              <span className="b-serif b-num" style={{ fontSize: 40, lineHeight: 1, display: 'block' }}>{s.count}</span>
              <span className="b-micro" style={{ display: 'block', margin: '6px 0 10px' }}>candles</span>
              <span className="b-num" style={{ fontWeight: 700 }}>{formatInr(s.price)}</span>
            </Link>
          ))}
        </div>
        <Link to={paths.buildBox()} className="b-btn pri">Start your box</Link>
      </div>
    </div>
  </section>
);

/** Newsletter sign-up, stored server-side (POST /api/newsletter). The offer is the owner's, or not shown. */
const Letters: React.FC<{ offer?: string }> = ({ offer }) => {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('sending');
    try {
      const res = await fetch('/api/newsletter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      const body = await res.json().catch(() => ({}));
      setState(res.ok ? 'done' : 'error');
      if (!res.ok) setMsg(body.error || 'Something went wrong. Please try again.');
    } catch {
      setState('error');
      setMsg('We could not reach the studio. Check your connection and try again.');
    }
  };
  return (
    <section className="b-room" aria-labelledby="h-join">
      <SoftPhoto image={BACKDROPS.bRosewood} />
      <div className="b-w b-split b-11" style={{ padding: '100px 0', gap: 80, alignItems: 'center' }}>
        <div>
          <Eyebrow n="08">Join the ritual</Eyebrow>
          <H2 id="h-join" before="Letters from the" script="studio" />
          <p className="b-lede" style={{ marginTop: 18 }}>{offer ? `New pours, seasonal blends and ${offer.replace(/\.$/, '')}.` : 'New pours and seasonal blends.'}</p>
        </div>
        {state === 'done' ? (
          <p className="b-script" role="status" style={{ fontSize: 44, lineHeight: 1.15, margin: 0 }}>You're in. Check your inbox.</p>
        ) : (
          <form onSubmit={submit}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
              <label className="b-lab" style={{ flex: '1 1 220px' }}>
                Email address
                <input className="b-in" type="email" required autoComplete="email" placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <button type="submit" className="b-btn pri" disabled={state === 'sending'}>{state === 'sending' ? 'Joining…' : 'Subscribe'}</button>
            </div>
            {state === 'error' && <p role="alert" className="b-err" style={{ marginTop: 12 }}>{msg}</p>}
            <p className="b-muted" style={{ margin: '14px 0 0', fontSize: 14 }}>
              We'll only email you about new scents and offers. Unsubscribe any time. <Link to={paths.info('privacy')} style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>Privacy</Link>
            </p>
          </form>
        )}
      </div>
    </section>
  );
};
