import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { paths } from '../../lib/routes';
import { Markdown } from '../../lib/markdown';
import { splitFaq, type SitePage } from '../../lib/pages';
import { useDocumentMeta } from '../hooks/useMotion';
import { usePublishedPages } from '../hooks/usePages';
import { PageHero, HeroTitle } from '../components/PageHero';
import { Accordion, EmptyNote } from '../components/ui';
import { BOARD_HEROES, COLLECTION_HEROES, HOME_SLIDES } from '../lib/boardHeroes';
const infoBackdrop = BOARD_HEROES.info;

/** Section order on /info (only the owner's published pages are shown). */
export const INFO_ORDER = ['our-story', 'shipping', 'returns', 'faq', 'contact', 'corporate', 'privacy', 'terms'];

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
    if (!sections.length || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-30% 0px -60% 0px' }
    );
    sections.forEach((s) => {
      const el = document.getElementById(s.slug);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [sections]);

  return (
    <>
      <PageHero image={infoBackdrop} crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Info' }]} eyebrow="Our story & help" title={<HeroTitle before="The small" script="print" />} minHeight={440} />
      <section className="wrap info-layout" style={{ paddingTop: 56, paddingBottom: 110 }}>
        {sections.length === 0 ? (
          !l1 && <EmptyNote>Our story and policies are being written. Please check back soon.</EmptyNote>
        ) : (
          <>
            <nav aria-label="On this page" className="side-menu">
              {sections.map((s) => (
                <a key={s.slug} href={`#${s.slug}`} aria-current={(active || sections[0].slug) === s.slug ? 'true' : undefined}>
                  {s.title}
                </a>
              ))}
            </nav>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 28, minWidth: 0 }}>
              {sections.map((s) => (
                <section key={s.slug} id={s.slug} className="hud" style={{ padding: 'clamp(24px, 4vw, 40px)', scrollMarginTop: 100 }} aria-labelledby={`h-${s.slug}`}>
                  <h2 id={`h-${s.slug}`} className="serif" style={{ margin: '0 0 16px', fontWeight: 400, fontSize: 36 }}>{s.title}</h2>
                  {s.type === 'faq' ? (
                    <Accordion items={splitFaq(s.body).map((f, i) => ({ title: f.question, content: <Markdown source={f.answer} />, open: i === 0 }))} />
                  ) : (
                    <Markdown source={s.body} />
                  )}
                </section>
              ))}
            </div>
          </>
        )}
      </section>
    </>
  );
};
