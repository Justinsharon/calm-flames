import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { paths } from '../../lib/routes';
import { Markdown } from '../../lib/markdown';
import { splitFaq, type SitePage } from '../../lib/pages';
import { useDocumentMeta } from '../hooks/useMotion';
import { usePublishedPages } from '../hooks/usePages';
import { BACKDROPS } from '../lib/backdrops.generated';
import { BoardHero, BoardPortal } from '../components/Board';
import { Accordion, EmptyNote } from '../components/ui';
import { BOARD_HEROES } from '../lib/boardHeroes';

/** Section order on /info (only the owner's published pages are shown). */
export const INFO_ORDER = ['our-story', 'contact', 'faq', 'shipping', 'returns', 'privacy', 'terms', 'corporate'];

export function orderInfoSections(pages: SitePage[]): SitePage[] {
  const by = new Map(pages.map((p) => [p.slug, p]));
  return INFO_ORDER.map((s) => by.get(s)).filter((p): p is SitePage => Boolean(p));
}

/**
 * /info: Our story, shipping, returns, FAQ & care, contact, corporate, privacy and terms as
 * anchored sections; the left menu follows the scroll and highlights the section in view.
 */
export const InfoAllPage: React.FC = () => {
  useDocumentMeta('Our story & help', 'Our story, shipping, returns, privacy, terms, corporate gifting and FAQ.');
  const { pages: info, loading: l1 } = usePublishedPages('info');
  const { pages: faq } = usePublishedPages('faq');
  const { pages: contact } = usePublishedPages('contact');
  const sections = useMemo(() => orderInfoSections([...info, ...faq, ...contact]), [info, faq, contact]);
  const { hash } = useLocation();
  const [active, setActive] = useState<string>('');

  // Jump to the #section once its content exists.
  useEffect(() => {
    const id = hash.replace(/^#/, '');
    if (id && sections.some((s) => s.slug === id)) document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [hash, sections]);

  // Highlight the section in view.
  useEffect(() => {
    if (!sections.length) return;
    let frame = 0;
    // The last section whose top has passed 40% of the window (none yet = the first).
    const update = () => {
      frame = 0;
      const passed = sections.filter((s) => (document.getElementById(s.slug)?.getBoundingClientRect().top ?? Infinity) < window.innerHeight * 0.4);
      setActive(passed.at(-1)?.slug ?? '');
    };
    const onScroll = () => { frame ||= requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, [sections]);

  return (
    <>
      <BoardHero
        image={BOARD_HEROES.info}
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Help & info' }]}
        eyebrow="Shipping · Returns · Care"
        before="Help &"
        script="info"
        sub="Everything about your order, your candles and the people who make them."
      />
      <section className="b-w b-info" style={{ padding: '70px 0 110px' }} aria-label="Help and info">
        {sections.length === 0 ? (
          !l1 && <EmptyNote>Our story and policies are being written. Please check back soon.</EmptyNote>
        ) : (
          <>
            <nav aria-label="On this page" className="b-hud b-side">
              {sections.map((s) => (
                <a key={s.slug} href={`#${s.slug}`} aria-current={(active || sections[0].slug) === s.slug ? 'true' : undefined}>
                  {s.title}
                </a>
              ))}
            </nav>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
              {sections.map((s) => (
                <section key={s.slug} id={s.slug} className="b-hud b-page" style={{ padding: 'clamp(24px, 4vw, 40px)', scrollMarginTop: 30 }} aria-labelledby={`h-${s.slug}`}>
                  <h2 id={`h-${s.slug}`} className="serif" style={{ margin: '0 0 14px', fontWeight: 400, fontSize: 36, lineHeight: 1.1 }}>{s.title}</h2>
                  {s.type === 'faq' ? (
                    <Accordion items={splitFaq(s.body).map((f) => ({ title: f.question, content: <Markdown source={f.answer} />, open: false }))} />
                  ) : (
                    <Markdown source={s.body} />
                  )}
                </section>
              ))}
            </div>
          </>
        )}
      </section>
      <BoardPortal to={paths.support()} image={BACKDROPS.bP93} eyebrow="Continue · Help & support" before="Talk to" script="us" text="Track an order, start a return, or request a call back." />
    </>
  );
};
