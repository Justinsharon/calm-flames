import React, { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { forOccasion, hampers } from '../../lib/storefront';
import { studioFromContact } from '../../lib/studio';
import { paths } from '../../lib/routes';
import { useDocumentMeta } from '../hooks/useMotion';
import { usePage } from '../hooks/usePages';
import { useApprovedReviews } from '../hooks/useReviews';
import { ArchCard, BoardCard, BoardHead, BoardHero, BoardPortal, Eyebrow, H2, ReviewColumns, SoftPhoto } from '../components/Board';
import { GiftGuide } from '../components/GiftGuide';
import { EmptyNote } from '../components/ui';
import { BOARD_HEROES } from '../lib/boardHeroes';
import { BACKDROPS } from '../lib/backdrops.generated';
import { OCCASION_PHOTOS, corporateFacts, giftReviews, numberWord, orList } from '../lib/board';
import { NotFoundPage } from './NotFoundPage';

/** The board's "Ready to gift" row, used until the owner tags products `hamper`. */
const READY = ['teddy-hatbox-bouquet', 'blush-rose-hatbox', 'teddy-jar', 'carousel'];

/** /gifting (Gifting board) and /gifting/:occasion (the same page, opened on one occasion's candles). */
export const GiftingPage: React.FC = () => {
  const { occasion } = useParams();
  const [guideOpen, setGuideOpen] = useState(false);
  const { products } = useCatalog();
  const { occasions, collections } = useTaxonomy();
  const { buildABox } = useStoreSettings();
  const { page: corporatePage } = usePage('corporate');
  const { page: contact } = usePage('contact');
  const { reviews } = useApprovedReviews();
  const selected = occasion ? occasions.find((o) => o.slug === occasion) : undefined;
  useDocumentMeta(occasion ? (selected ? `${selected.name} gifts` : 'Page not found') : 'Gifting', selected?.description);
  if (occasion && !selected) return <NotFoundPage />;

  const live = products.filter((p) => p.isActive !== false && !p.isHistorical);
  const chosen = selected ? forOccasion(live, selected.slug) : [];
  const tagged = hampers(live);
  const ready = (tagged.length ? tagged : READY.map((id) => live.find((p) => p.id === id || p.slug === id)).filter((p): p is (typeof live)[number] => Boolean(p))).slice(0, 4);
  const said = giftReviews(reviews);
  const email = studioFromContact(contact?.body).email;
  const facts = corporateFacts(corporatePage?.body, email);
  const bouquets = collections.find((c) => c.slug === 'floral-bouquets');

  return (
    <>
      <BoardHero
        image={BOARD_HEROES.gifting}
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Gifting', to: selected ? paths.gifting() : undefined }, ...(selected ? [{ label: selected.name }] : [])]}
        eyebrow="Shop by occasion"
        {...(selected ? { script: selected.name, after: 'gifts' } : { before: 'The art of', script: 'gifting' })}
        sub={selected?.description || 'Hand-wrapped candles and bouquets for the moments that matter: Christmas, birthdays, weddings, new homes and your team.'}
      >
        <div className="b-fade" style={{ animationDelay: '.8s', display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 32 }}>
          <button type="button" className="b-btn pri" onClick={() => setGuideOpen(true)}>Ask the gift guide</button>
          {buildABox && <Link to={paths.buildBox()} className="b-btn out">Build a gift box</Link>}
        </div>
      </BoardHero>

      {selected && (
        <section aria-label={`${selected.name} gifts`}>
          <div className="b-w" style={{ padding: '70px 0 0' }}>
            {chosen.length ? (
              <div className="b-g b-g4" style={{ gap: 28 }}>
                {chosen.map((p) => <BoardCard key={p.id} product={p} />)}
              </div>
            ) : (
              <EmptyNote>Gifts for {selected.name.toLowerCase()} are being chosen. Please check back soon.</EmptyNote>
            )}
          </div>
        </section>
      )}

      <section aria-labelledby="h-occ">
        <div className="b-w" style={{ padding: '100px 0' }}>
          <BoardHead n="01" eyebrow="Occasions" before="Gifts for every" script="occasion" id="h-occ" />
          <div className="b-p3 b-g b-g5" style={{ gap: 22 }}>
            {occasions.map((o) => {
              const corporate = o.slug === 'corporate';
              const to = corporate ? `${paths.gifting()}#corporate` : forOccasion(live, o.slug).length ? paths.gifting(o.slug) : paths.shop();
              return <ArchCard key={o.slug} occasion to={to} name={o.name} image={OCCASION_PHOTOS[o.slug]} cta={corporate ? 'Bulk orders →' : 'Shop gifts →'} />;
            })}
          </div>
        </div>
      </section>

      {ready.length > 0 && (
        <section className="b-room" aria-labelledby="h-ready">
          <SoftPhoto image={BACKDROPS.bP142} />
          <div className="b-w" style={{ padding: '110px 0' }}>
            <BoardHead n="02" eyebrow="Wrapped and ready" before="Ready to" script="gift" id="h-ready" action={bouquets && <Link to={paths.collection(bouquets.slug)} className="b-q">All {bouquets.name.toLowerCase()} →</Link>} />
            <div className="b-g b-g4" style={{ gap: 28 }}>
              {ready.map((p) => <BoardCard key={p.id} product={p} sizes={false} />)}
            </div>
          </div>
        </section>
      )}

      {said.length > 0 && (
        <section aria-labelledby="h-said">
          <div className="b-w" style={{ padding: '100px 0' }}>
            <BoardHead eyebrow="Gift-givers say" before="What they" script="said" id="h-said" action={<Link to={`${paths.journal()}#reviews`} className="b-q">All reviews →</Link>} />
            <ReviewColumns reviews={said.slice(0, 6)} products={products} />
          </div>
        </section>
      )}

      <section id="corporate" aria-labelledby="h-corp">
        <div className="b-w" style={{ padding: '100px 0' }}>
          <div className="b-room b-split b-65" style={{ borderRadius: 32, padding: 'clamp(28px, 4.5vw, 64px)', gap: 56, alignItems: 'center' }}>
            <SoftPhoto image={BACKDROPS.bP143} mask="none" still />
            <div style={{ position: 'relative' }}>
              <Eyebrow n="03">Corporate</Eyebrow>
              <H2 id="h-corp" before="Gifts for your" script="team" />
              <p className="b-lede" style={{ marginTop: 20 }}>Candles and boxes in bulk for festivals, onboarding and client thank-yous.</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 30 }}>
                <Link to={`${paths.support()}#contact`} className="b-btn pri">Send an enquiry</Link>
                {email && <a href={`mailto:${email}`} className="b-btn out">{email}</a>}
              </div>
            </div>
            {facts.length > 0 && (
              <div className="b-hud" style={{ position: 'relative', padding: 0 }}>
                {facts.map((f, i) => (
                  <div key={f.label} style={{ padding: '20px 26px', borderTop: i ? '1px solid rgba(244,237,231,.14)' : undefined }}>
                    <span className="b-micro">{f.label}</span>
                    <span className="b-serif b-num" style={{ display: 'block', fontSize: 24, overflowWrap: 'anywhere' }}>{f.value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {buildABox && (
        <BoardPortal
          to={paths.buildBox()}
          image={BOARD_HEROES.buildBox}
          eyebrow="Continue · Build your own box"
          before="Build your"
          script="own box"
          text={`Mix any ${orList(buildABox.sizes.map((s) => numberWord(s.count).toLowerCase()))} candles from every collection, wrapped by hand with your note.`}
        />
      )}
      <GiftGuide open={guideOpen} setOpen={setGuideOpen} />
    </>
  );
};
