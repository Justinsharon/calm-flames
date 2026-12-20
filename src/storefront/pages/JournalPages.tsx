import React from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useCatalog } from '../../context/CatalogContext';
import { readingMinutes, type SitePage } from '../../lib/pages';
import { paths } from '../../lib/routes';
import { Markdown } from '../../lib/markdown';
import { CARD_WIDTHS } from '../../lib/imageUrl';
import { useApprovedReviews } from '../hooks/useReviews';
import { useDocumentMeta } from '../hooks/useMotion';
import { usePage, usePublishedPages } from '../hooks/usePages';
import { BoardCard, BoardHead, BoardHero, BoardPortal, ReviewColumns, SoftPhoto } from '../components/Board';
import { Picture } from '../components/Picture';
import { ProductImage } from '../components/ProductImage';
import { EmptyNote } from '../components/ui';
import { BOARD_HEROES } from '../lib/boardHeroes';
import { BACKDROPS } from '../lib/backdrops.generated';
import { splitName, storyPhoto } from '../lib/board';
import { NotFoundPage } from './NotFoundPage';

/** The Journal's filter chips (2027 board); "All" plus the owner's four categories. */
export const JOURNAL_FILTERS = ['Scent guides', 'Styling', 'Gifting', 'Candle care'] as const;
export function filterJournal<T extends { category?: string }>(pages: T[], cat: string): T[] {
  return cat ? pages.filter((p) => p.category === cat) : pages;
}

const Title: React.FC<{ text: string }> = ({ text }) => {
  const t = splitName(text);
  return (
    <>
      {t.before ? `${t.before} ` : ''}
      <span className="b-script">{t.script}</span>
    </>
  );
};
const StoryPhoto: React.FC<{ story: SitePage; sizes: string }> = ({ story, sizes }) =>
  story.heroImage ? <ProductImage src={story.heroImage} alt="" sizes={sizes} maxWidth={1600} fallbackWidths={CARD_WIDTHS} /> : null;

/** On the list the board uses its own photo per story; the story itself shows its cover. */
const CardPhoto: React.FC<{ story: SitePage; sizes: string }> = ({ story, sizes }) => {
  const image = storyPhoto(story);
  return image ? <Picture image={image} sizes={sizes} widths={CARD_WIDTHS} /> : null;
};

/** Journal board: hero, filter chips, featured story, the other stories, the featured article, reviews, Scent. */
export const JournalPage: React.FC = () => {
  useDocumentMeta('Journal', 'Slow evenings, scent notes and the botanical heritage behind every candle.');
  const { pages, loading } = usePublishedPages('journal');
  const { products } = useCatalog();
  const { reviews } = useApprovedReviews();
  const [params, setParams] = useSearchParams();
  const cat = params.get('category') || '';
  const [featured, ...rest] = filterJournal(pages, cat);
  const chip = (label: string, value: string) => (
    <button key={label} type="button" className={`b-chip${cat === value ? ' on' : ''}`} aria-pressed={cat === value} onClick={() => setParams(value ? { category: value } : {}, { replace: true })}>{label}</button>
  );

  return (
    <>
      <BoardHero
        image={BOARD_HEROES.journal}
        crumbs={[{ label: 'Home', to: paths.home() }, { label: 'Journal' }]}
        eyebrow="Stories, rituals & reviews"
        before="The"
        script="Journal"
        sub="Slow evenings, scent notes and the botanical heritage behind every candle."
      />
      <section className="b-w" style={{ padding: '50px 0 90px' }} aria-label="Stories">
        {pages.length > 0 && (
          <div role="group" aria-label="Filter stories" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 36 }}>
            {chip('All', '')}
            {JOURNAL_FILTERS.map((c) => chip(c, c))}
          </div>
        )}
        {loading ? (
          <p role="status" className="b-muted">Loading…</p>
        ) : !featured ? (
          <EmptyNote>{cat ? 'No stories here yet.' : 'Our first stories are being written.'}</EmptyNote>
        ) : (
          <>
            <Link to={paths.journal(featured.slug)} className="b-hud b-opt b-split b-75 b-feature" style={{ overflow: 'hidden', marginBottom: 36 }}>
              <span className="pic"><CardPhoto story={featured} sizes="(min-width: 960px) 750px, 100vw" /></span>
              <span className="tx">
                <span className="b-micro">{['Featured', featured.category, `${readingMinutes(featured)} min read`].filter(Boolean).join(' · ')}</span>
                <span className="b-serif" style={{ fontSize: 'clamp(2rem, 3.4vw, 46px)', lineHeight: 1.08 }}><Title text={featured.title} /></span>
                {featured.summary && <span className="b-muted">{featured.summary}</span>}
                <span className="b-q" style={{ alignSelf: 'flex-start' }}>Read the story →</span>
              </span>
            </Link>
            {rest.length > 0 && (
              <div className="b-g b-g3" style={{ gap: 28 }}>
                {rest.map((s) => (
                  <Link key={s.slug} to={paths.journal(s.slug)} className="b-pc">
                    <span className="ph wide"><CardPhoto story={s} sizes="(min-width: 960px) 33vw, 50vw" /></span>
                    <span className="b-micro">{[s.category, `${readingMinutes(s)} min`].filter(Boolean).join(' · ')}</span>
                    <span className="nm">{s.title}</span>
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </section>
      {featured && <Story article={featured} as="h2" />}
      {reviews.length > 0 && (
        <section id="reviews" aria-labelledby="h-reviews">
          <div className="b-w" style={{ padding: '100px 0' }}>
            <BoardHead eyebrow="In our customers' words" before="Customer" script="reviews" id="h-reviews" action={<span className="b-muted b-num" style={{ fontSize: 15 }}>{reviews.length} review{reviews.length === 1 ? '' : 's'}</span>} />
            <ReviewColumns reviews={reviews} products={products} />
          </div>
        </section>
      )}
      <ScentPortal />
    </>
  );
};

const ScentPortal = () => <BoardPortal to={paths.scent()} image={BACKDROPS.bP84} eyebrow="Continue · Shop by scent" before="Six scent" script="families" text="Start with how you want the room to feel." />;

/** One story as the board sets it: title, photo, text, "Candles in this story". */
const Story: React.FC<{ article: SitePage; as: 'h1' | 'h2' }> = ({ article, as: Tag }) => {
  const { products } = useCatalog();
  const shown = (article.productIds || []).map((id) => products.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
  return (
    <section id="article" className="b-room" aria-labelledby="h-article">
      <SoftPhoto image={BACKDROPS.bRosewood} mask={Tag === 'h1' ? 'bot' : 'both'} />
      <div className="b-w" style={{ padding: `${Tag === 'h1' ? 170 : 110}px 0 110px` }}>
        <article className="b-story">
          <p className="b-micro" style={{ textAlign: 'center', margin: '0 0 18px' }}>{[article.category, `${readingMinutes(article)} min read`, article.eyebrow !== article.category && article.eyebrow].filter(Boolean).join(' · ')}</p>
          <Tag className="b-h2" id="h-article" style={{ textAlign: 'center', marginBottom: 36 }}><Title text={article.title} /></Tag>
          {article.heroImage && <div className="pic"><StoryPhoto story={article} sizes="(min-width: 900px) 820px, 100vw" /></div>}
          <Markdown source={article.body} />
          {shown.length > 0 && (
            <>
              <h3 className="b-h3" style={{ margin: '48px 0 24px' }}>Candles in this <span className="b-script">story</span></h3>
              <div className="b-g" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 24 }}>
                {shown.map((p) => <BoardCard key={p.id} product={p} square sizes={false} />)}
              </div>
            </>
          )}
        </article>
      </div>
    </section>
  );
};

/** /journal/:slug */
export const ArticlePage: React.FC = () => {
  const { slug } = useParams();
  const { page, loading } = usePage(slug);
  const article = page && page.type === 'journal' ? page : null;
  useDocumentMeta(article?.title || (loading ? 'Journal' : 'Page not found'), article?.summary || article?.body);
  if (loading) return <p className="b-w" role="status" style={{ padding: '160px 0 200px', color: 'var(--color-muted)' }}>Loading…</p>;
  if (!article) return <NotFoundPage />;
  return (
    <>
      <Story article={article} as="h1" />
      <ScentPortal />
    </>
  );
};
