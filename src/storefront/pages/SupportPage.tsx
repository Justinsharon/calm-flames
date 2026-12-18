import React, { useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../lib/routes';
import { splitFaq, SPECIAL_PAGE_SLUGS } from '../../lib/pages';
import { Markdown } from '../../lib/markdown';
import { TrackOrder, SupportForm } from '../components/SupportForms';
import { useDocumentMeta } from '../hooks/useMotion';
import { usePage } from '../hooks/usePages';
import { PageHero, HeroTitle } from '../components/PageHero';
import { Accordion, RingIcon } from '../components/ui';
import { Room, Portal } from '../components/Room';
import { BOARD_HEROES, COLLECTION_HEROES, HOME_SLIDES } from '../lib/boardHeroes';
import { BACKDROPS } from '../lib/backdrops.generated';

/**
 * Help & Support layout. FAQ and contact details come from the owner's published `pages/faq` and
 * `pages/contact`; the search filters the FAQ. Order tracking (number + phone) and the call-back /
 * damaged-item form (optional photo) go to /api/orders/lookup and /api/support.
 */
export const SupportPage: React.FC = () => {
  useDocumentMeta('Help & Support', 'Track an order, find answers, or talk to our studio.');
  const { page: faqPage } = usePage(SPECIAL_PAGE_SLUGS.faq);
  const { page: contact } = usePage(SPECIAL_PAGE_SLUGS.contact);
  const [q, setQ] = useState('');
  const faq = faqPage ? splitFaq(faqPage.body) : [];
  const needle = q.trim().toLowerCase();
  const shownFaq = needle ? faq.filter((f) => `${f.question} ${f.answer}`.toLowerCase().includes(needle)) : faq;

  const topics = [
    { to: '#track', title: 'Track my order', sub: 'Where is my parcel?', icon: <><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.6" /><circle cx="17" cy="17.5" r="1.6" /></> },
    { to: paths.info('shipping'), title: 'Shipping', sub: 'Delivery times and charges', icon: <><path d="M3 12h13M12 6l6 6-6 6" /></> },
    { to: paths.info('returns'), title: 'Returns', sub: 'How returns and refunds work', icon: <><path d="M4 12a8 8 0 0114-5" /><path d="M18 3v4h-4" /><path d="M20 12a8 8 0 01-14 5" /><path d="M6 21v-4h4" /></> },
    { to: paths.info('corporate'), title: 'Corporate gifting', sub: 'Gifts for your team', icon: <><rect x="3" y="8" width="18" height="12" rx="2" /><path d="M12 8v12M3 12h18" /></> }
  ];

  return (
    <>
      <PageHero
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Help & Support' }]}
        image={BOARD_HEROES.support}
        eyebrow="We're here to help"
        title={<HeroTitle before="Help &" script="support" />}
        sub="Track an order, find an answer, or talk to a real person in our studio."
      >
        {faq.length > 0 && (
          <form role="search" onSubmit={(e) => e.preventDefault()} className="hud fade-in" style={{ animationDelay: '.8s', marginTop: 30, maxWidth: 620, display: 'flex', gap: 8, padding: '8px 8px 8px 20px', borderRadius: 999, alignItems: 'center' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#EBC9BF" strokeWidth="1.6" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
            <input className="in" type="search" aria-label="Search help" placeholder="Search the questions below" value={q} onChange={(e) => setQ(e.target.value)} style={{ border: 0, background: 'transparent', minHeight: 44 }} />
          </form>
        )}
      </PageHero>

      <section className="wrap" aria-label="Help topics" style={{ paddingTop: 70 }}>
        <div className="grid-4" style={{ gap: 14 }}>
          {topics.map((t) => {
            const inner = (<><RingIcon>{t.icon}</RingIcon><span className="serif" style={{ fontSize: 22, lineHeight: 1.15 }}>{t.title}</span><span className="muted" style={{ fontSize: 13 }}>{t.sub}</span></>);
            const style: React.CSSProperties = { padding: '24px 20px', borderRadius: 22, display: 'flex', flexDirection: 'column', gap: 10, textDecoration: 'none' };
            return t.to.startsWith('#') ? (
              <a key={t.title} href={t.to} className="hud opt" style={style}>{inner}</a>
            ) : (
              <Link key={t.title} to={t.to} className="hud opt" style={style}>{inner}</Link>
            );
          })}
        </div>
      </section>

      <Room id="track" image={BACKDROPS.bX026} soft label="Track your order" style={{ marginTop: 70 }}>
        <div className="wrap" style={{ paddingTop: 100, paddingBottom: 100 }}>
          <TrackOrder />
        </div>
      </Room>

      {faq.length > 0 && (
        <section aria-labelledby="h-faq">
          <div className="wrap fam-split" style={{ paddingTop: 100, paddingBottom: 100, alignItems: 'start' }}>
            <div>
              <p className="micro">FAQ</p>
              <h2 className="h2x" id="h-faq">
                Common <span className="script" style={{ fontSize: '1.15em' }}>questions</span>
              </h2>
              <p className="muted" style={{ margin: '20px 0 0' }}>Can't find your answer? Call or email our studio team.</p>
            </div>
            <div style={{ minWidth: 0 }}>
              {shownFaq.length ? (
                <Accordion items={shownFaq.map((f, i) => ({ title: f.question, content: <Markdown source={f.answer} />, open: i === 0 }))} />
              ) : (
                <p className="muted" role="status">No questions match “{q}”.</p>
              )}
            </div>
          </div>
        </section>
      )}

      <Room id="contact" image={BACKDROPS.bX040} soft label="Talk to us">
        <div className="wrap" style={{ paddingTop: 100, paddingBottom: 100 }}>
          <p className="micro">Contact</p>
          <h2 className="h2x" style={{ marginBottom: 40 }}>
            Talk to <span className="script" style={{ fontSize: '1.15em' }}>us</span>
          </h2>
          {contact && (
            <div className="hud" style={{ padding: 'clamp(24px, 4vw, 36px)', maxWidth: 940, marginBottom: 28 }}>
              <Markdown source={contact.body} />
            </div>
          )}
          <SupportForm />
        </div>
      </Room>
      <Portal to={paths.infoAll()} image={BACKDROPS.bX040} eyebrow="Continue · Help & info" before="Shipping, returns" script="& care" text="Everything about your order, your candles and the people who make them." />
    </>
  );
};
