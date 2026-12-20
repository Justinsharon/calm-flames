import React, { useState } from 'react';
import { Link } from 'react-router';
import { useStoreSettings } from '../../context/StoreSettingsContext';
import { paths } from '../../lib/routes';
import { studioFromContact, telHref } from '../../lib/studio';
import { splitFaq, SPECIAL_PAGE_SLUGS } from '../../lib/pages';
import { Markdown } from '../../lib/markdown';
import { TrackOrder, SupportForm } from '../components/SupportForms';
import { useDocumentMeta } from '../hooks/useMotion';
import { usePage } from '../hooks/usePages';
import { BoardHead, BoardHero, BoardPortal, H2, SoftPhoto } from '../components/Board';
import { BOARD_HEROES } from '../lib/boardHeroes';
import { BACKDROPS } from '../lib/backdrops.generated';
import { codAbove, shortAddress } from '../lib/board';

/**
 * Help & Support board. FAQ, phone, email, hours and address come from the owner's published
 * `pages/faq` and `pages/contact`, COD terms from `settings/store`; the search filters the FAQ.
 * Tracking and the call-back form go to /api/orders/lookup and /api/support.
 */
export const SupportPage: React.FC = () => {
  useDocumentMeta('Help & Support', 'Track an order, find answers, or talk to our studio.');
  // The board's own questions when published, else the general FAQ.
  const { page: supportFaq } = usePage('support-faq');
  const { page: generalFaq } = usePage(SPECIAL_PAGE_SLUGS.faq);
  const faqPage = supportFaq || generalFaq;
  const { page: contact } = usePage(SPECIAL_PAGE_SLUGS.contact);
  const { cod } = useStoreSettings();
  const [q, setQ] = useState('');
  const faq = faqPage ? splitFaq(faqPage.body) : [];
  const needle = q.trim().toLowerCase();
  const shownFaq = needle ? faq.filter((f) => `${f.question} ${f.answer}`.toLowerCase().includes(needle)) : faq;
  const studio = studioFromContact(contact?.body);
  const hours = studio.hours?.split(' · ')[0];
  const place = shortAddress(studio.address);
  const rest = (studio.address || '').split(',').map((x) => x.trim()).filter((x) => x && !place.includes(x)).pop();

  const topics = [
    { to: '#track', title: 'Track my order', sub: 'Where is my parcel?', icon: <><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.6" /><circle cx="17" cy="17.5" r="1.6" /></> },
    { to: paths.info('returns'), title: 'Returns & refunds', sub: '7 days unopened · damage within 48 hrs', icon: <><path d="M4 12a8 8 0 0114-5" /><path d="M18 3v4h-4" /><path d="M20 12a8 8 0 01-14 5" /><path d="M6 21v-4h4" /></> },
    { to: paths.info('shipping'), title: 'Shipping & delivery', sub: 'Across India with Shiprocket', icon: <><path d="M4 8l8-4 8 4v8l-8 4-8-4z" /><path d="M4 8l8 4 8-4M12 12v8" /></> },
    { to: paths.info('faq'), title: cod ? 'Payments & COD' : 'Payments', sub: cod ? [cod.codMinOrder > 0 && `COD above ${codAbove(cod)}`, cod.codFee > 0 && `₹${cod.codFee} fee`].filter(Boolean).join(' · ') || 'Cash on delivery available' : 'UPI, cards and netbanking', icon: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18M7 15h4" /></> },
    { to: paths.info('faq'), title: 'Candle care', sub: 'Wicks, tunnelling, safe burning', icon: <><path d="M12 3c2.5 3 3.5 4.6 3.5 6.5a3.5 3.5 0 01-7 0C8.5 7.6 9.5 6 12 3z" /><path d="M8 14h8v7H8z" /></> },
    { to: `${paths.gifting()}#corporate`, title: 'Corporate orders', sub: 'Bulk and branded gifting', icon: <><rect x="3" y="8" width="18" height="12" rx="2" /><path d="M12 8v12M3 12h18" /></> }
  ];

  return (
    <>
      <BoardHero
        image={BOARD_HEROES.support}
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Help & support' }]}
        eyebrow={hours ? `We reply ${hours}` : 'We are here to help'}
        before="Help &"
        script="support"
        sub="Track an order, start a return, or talk to a real person in our studio."
      >
        <form
          role="search"
          className="b-hud b-search b-fade"
          style={{ animationDelay: '.8s' }}
          onSubmit={(e) => {
            e.preventDefault();
            document.getElementById('faq')?.scrollIntoView();
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#EBC9BF" strokeWidth="1.6" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <input type="search" aria-label="Search help" placeholder="Search help, e.g. damaged candle" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit" className="b-btn pri b-sm">Search</button>
        </form>
      </BoardHero>

      <section className="b-w" aria-label="Help topics" style={{ paddingTop: 70 }}>
        <div className="b-g b-g6" style={{ gap: 14 }}>
          {topics.map((t) => (
            <Link key={t.title} to={t.to} className="b-hud b-opt" style={{ padding: '24px 20px', borderRadius: 22, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span className="b-ring" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{t.icon}</svg>
              </span>
              <span className="b-serif" style={{ fontSize: 22, lineHeight: 1.15 }}>{t.title}</span>
              <span className="b-muted b-num" style={{ fontSize: 13 }}>{t.sub}</span>
            </Link>
          ))}
        </div>
      </section>

      <section id="track" className="b-room" style={{ marginTop: 70 }} aria-labelledby="h-tr">
        <SoftPhoto image={BACKDROPS.tP83} />
        <div className="b-w" style={{ padding: '100px 0' }}>
          <TrackOrder />
        </div>
      </section>

      {faq.length > 0 && (
        <section id="faq" aria-labelledby="h-faq">
          <div className="b-w b-split b-57" style={{ padding: '100px 0', gap: 72 }}>
            <div>
              <p className="b-micro" style={{ margin: '0 0 18px' }}>FAQ</p>
              <H2 id="h-faq" before="Common" script="questions" />
              <p className="b-muted" style={{ margin: '20px 0 0' }}>Can't find your answer? Call or email our studio team{hours ? `, ${hours.split(',')[0]}` : ''}.</p>
            </div>
            <div style={{ borderBottom: '1px solid rgba(244,237,231,.14)' }}>
              {shownFaq.length ? (
                shownFaq.map((f, i) => (
                  <details key={f.question} className="b-acc" open={i === 0}>
                    <summary>{f.question}</summary>
                    <div className="b"><Markdown source={f.answer} /></div>
                  </details>
                ))
              ) : (
                <p className="b-muted" role="status">No questions match “{q}”.</p>
              )}
            </div>
          </div>
        </section>
      )}

      <section id="contact" className="b-room" aria-labelledby="h-ct">
        <SoftPhoto image={BACKDROPS.bP11} />
        <div className="b-w" style={{ padding: '100px 0' }}>
          <BoardHead eyebrow="Contact" before="Talk to" script="us" id="h-ct" />
          <div className="b-g b-g3 one" style={{ gap: 22, marginBottom: 36 }}>
            {studio.phone && <ContactTile href={telHref(studio.phone)} label="Call us" value={studio.phone} sub={hours} cta="Call now →" />}
            {studio.email && <ContactTile href={`mailto:${studio.email}`} label="Email" value={studio.email} sub="We reply within one working day" cta="Write to us →" />}
            {studio.address && <ContactTile href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`The Calm Flame, ${studio.address}`)}`} label="Studio" value={place} sub={rest} cta="Get directions →" />}
          </div>
          <SupportForm />
        </div>
      </section>
      <BoardPortal to={paths.infoAll()} image={BACKDROPS.bP95b} eyebrow="Continue · Help & info" before="Shipping, returns" script="& care" text="Everything about your order, your candles and the people who make them." />
    </>
  );
};

const ContactTile: React.FC<{ href: string; label: string; value: string; sub?: string; cta: string }> = ({ href, label, value, sub, cta }) => (
  <a href={href} className="b-hud b-opt" style={{ padding: 30, display: 'flex', flexDirection: 'column', gap: 8 }} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
    <span className="b-micro">{label}</span>
    <span className="b-serif b-num" style={{ fontSize: 28, lineHeight: 1.15, overflowWrap: 'anywhere' }}>{value}</span>
    {sub && <span className="b-muted" style={{ fontSize: 14 }}>{sub}</span>}
    <span className="b-q" style={{ marginTop: 8, alignSelf: 'flex-start' }}>{cta}</span>
  </a>
);
