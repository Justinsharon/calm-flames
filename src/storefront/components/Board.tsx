/** Phase 4K-5: the building blocks every 2027 board shares (styles in board.css). */
import React from 'react';
import { Link } from 'react-router';
import type { Product } from '../../types';
import type { ProductReview } from '../../services/reviewsService';
import { hasVerifiedPrice } from '../../lib/productMapping';
import { priceLabel, productBadge, productSizes } from '../../lib/storefront';
import { paths } from '../../lib/routes';
import { CARD_WIDTHS, SOFT_BACKDROP_WIDTH } from '../../lib/imageUrl';
import type { ImageSource } from '../lib/backdrops';
import { cardNote, reviewLabel } from '../lib/board';
import { usePointerParallax } from '../hooks/useMotion';
import { Picture } from './Picture';
import { ProductImage } from './ProductImage';
import { MatchAvatar } from './ui';

/** The blurred, wine-graded photo behind a section. */
export const SoftPhoto: React.FC<{ image: ImageSource; mask?: 'both' | 'bot' | 'none'; still?: boolean }> = ({ image, mask = 'both', still }) => (
  <div className={`b-bg b-soft${mask === 'none' ? '' : ` b-mask-${mask}`}`} aria-hidden="true">
    <Picture image={image} sizes="400px" widths={[SOFT_BACKDROP_WIDTH]} className={still ? undefined : 'b-drift'} />
    <span className="tint" />
    <span className="vig" />
  </div>
);

/** A page that opens on a blurred (or, for sign-in, dimmed) photo instead of a hero. */
export const BoardRoom: React.FC<{ image: ImageSource; label: string; dim?: boolean; className?: string; children: React.ReactNode }> = ({ image, label, dim, className = '', children }) => (
  <section className={`b-room ${className}`} aria-label={label}>
    {dim ? (
      <div className="b-bg b-dim" aria-hidden="true">
        <Picture image={image} sizes="100vw" className="b-drift" eager />
        <span className="tint" />
        <span className="vig" />
      </div>
    ) : (
      <SoftPhoto image={image} mask="bot" />
    )}
    {children}
  </section>
);

/** "03 — Start here" line above a heading. */
export const Eyebrow: React.FC<{ n?: string; children: React.ReactNode; style?: React.CSSProperties }> = ({ n, children, style }) => (
  <p className="b-micro" style={{ margin: '0 0 18px', ...style }}>
    {n && (
      <>
        <span className="b-num b-rose">{n}</span> &nbsp;—&nbsp;{' '}
      </>
    )}
    {children}
  </p>
);

export const H2: React.FC<{ before?: string; script: string; after?: string; id?: string; as?: 'h1' | 'h2'; style?: React.CSSProperties }> = ({ before, script, after, id, as: Tag = 'h2', style }) => (
  <Tag className="b-h2" id={id} style={style}>
    {before ? `${before} ` : ''}
    <span className="b-script">{script}</span>
    {after ? ` ${after}` : ''}
  </Tag>
);

export const BoardHead: React.FC<{ n?: string; eyebrow: React.ReactNode; before?: string; script: string; after?: string; id?: string; action?: React.ReactNode }> = ({ n, eyebrow, action, ...h }) => (
  <div className="b-head">
    <div>
      <Eyebrow n={n}>{eyebrow}</Eyebrow>
      <H2 {...h} />
    </div>
    {action}
  </div>
);

export interface Crumb {
  label: string;
  to?: string;
}
export const Crumbs: React.FC<{ items: Crumb[] }> = ({ items }) => (
  <nav aria-label="Breadcrumb">
    <p className="b-micro">
      {items.map((c, i) => (
        <React.Fragment key={c.label}>
          {i > 0 && ' · '}
          {c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
        </React.Fragment>
      ))}
    </p>
  </nav>
);

/** The 860 px photo opening of Shop all, collections, Scent, Gifting, Support, Info and Journal. */
export const BoardHero: React.FC<{
  image?: ImageSource;
  crumbs: Crumb[];
  eyebrow?: string;
  before?: string;
  script: string;
  after?: string;
  sub?: string;
  subMax?: number;
  position?: string;
  side?: number;
  /** Sits on the same row as the sub line, at the right (collection and scent stats). */
  aside?: React.ReactNode;
  children?: React.ReactNode;
}> = ({ image, crumbs, eyebrow, before, script, after, sub, subMax = 560, position = '50% 45%', side = 0.6, aside, children }) => {
  const { ref, pos } = usePointerParallax<HTMLElement>();
  const line = sub ? <p className="b-serif sub b-fade" style={{ maxWidth: subMax, animationDelay: '.6s' }}>{sub}</p> : null;
  return (
    <section ref={ref} className="b-hero" aria-labelledby="h-top">
      <div className="b-bg" aria-hidden="true" style={{ transform: `translate3d(${(pos.x * -24).toFixed(1)}px, ${(pos.y * -24).toFixed(1)}px, 0)`, transition: 'transform 1.5s cubic-bezier(.2,.7,.2,1)' }}>
        {image && <Picture image={image} eager className="b-drift" style={{ objectPosition: position }} />}
      </div>
      <div
        className="shade"
        aria-hidden="true"
        style={{ background: `linear-gradient(180deg, rgba(30,11,15,.35) 0%, rgba(30,11,15,0) 22%, rgba(30,11,15,0) 45%, rgba(30,11,15,.55) 72%, rgba(30,11,15,1) 100%), linear-gradient(90deg, rgba(30,11,15,${side}), rgba(30,11,15,0) 60%)` }}
      />
      <div className="b-w">
        <Crumbs items={crumbs} />
        {eyebrow ? <p className="b-micro b-rose b-num" style={{ margin: '10px 0 18px' }}>{eyebrow}</p> : <span style={{ height: 18 }} />}
        <h1 className="b-h1 b-fade" id="h-top" style={{ animationDelay: '.2s' }}>
          {before ? `${before} ` : ''}
          <span className="b-script">{script}</span>
          {after ? ` ${after}` : ''}
        </h1>
        {aside ? (
          <div className="b-hero-row">
            {line}
            {aside}
          </div>
        ) : (
          line
        )}
        {children}
      </div>
    </section>
  );
};

/** Glass stat row: "Designs 5 | Sizes 100–250 g | …". */
export const Stats: React.FC<{ items: { label: string; value: React.ReactNode }[]; label: string }> = ({ items, label }) =>
  items.length ? (
    <div className="b-hud b-stats b-fade" aria-label={label} role="group" style={{ animationDelay: '.6s' }}>
      {items.map((s) => (
        <div key={s.label}>
          <span className="b-micro">{s.label}</span>
          <span className="b-serif b-num v">{s.value}</span>
        </div>
      ))}
    </div>
  ) : null;

/** Product card: photo, name, short note, size chips, price. Photo and facts come from the product. */
export const BoardCard: React.FC<{ product: Product; square?: boolean; fill?: boolean; sizes?: boolean; note?: boolean | string; nameSize?: number; photoSizes?: string; onClick?: () => void }> = ({
  product: p,
  square,
  fill,
  sizes = true,
  note = true,
  nameSize,
  photoSizes = '(min-width: 1100px) 25vw, 50vw'
}) => {
  const priced = hasVerifiedPrice(p);
  const tag = !priced ? 'Price coming soon' : p.inventoryStatus === 'out_of_stock' ? 'Out of stock' : productBadge(p);
  const chips = sizes ? productSizes(p) : [];
  const text = typeof note === 'string' ? note : note ? cardNote(p) : '';
  return (
    <Link to={paths.product(p)} className="b-pc">
      <span className={`ph${square ? ' sq' : ''}${fill ? ' fill' : ''}`}>
        {p.image ? (
          <ProductImage src={p.image} alt={p.name} sizes={photoSizes} maxWidth={1200} fallbackWidths={CARD_WIDTHS} />
        ) : (
          <span aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <MatchAvatar size={56} />
          </span>
        )}
        {tag && <span className="b-tagx">{tag}</span>}
      </span>
      <span className="nm" style={nameSize ? { fontSize: nameSize } : undefined}>{p.name}</span>
      {text && <span className="note">{text}</span>}
      {chips.length > 1 && (
        <span className="b-szs">
          {chips.map((s) => (
            <span key={s}>{s}</span>
          ))}
        </span>
      )}
      {priced && <span className="pr b-num">{priceLabel(p)}</span>}
    </Link>
  );
};

/** Arch tile with a tilt on hover: collections (serif name) and occasions (script name). */
export const ArchCard: React.FC<{ to: string; name: string; image?: ImageSource; cta: string; occasion?: boolean }> = ({ to, name, image, cta, occasion }) => (
  <Link to={to} className={`b-t3${occasion ? ' occ' : ''}`}>
    <span className="b-arch2" style={{ display: 'block' }}>
      {image && <Picture image={image} sizes="(min-width: 1100px) 260px, 50vw" widths={CARD_WIDTHS} />}
      <span className="shade" aria-hidden="true" />
      <span className="shine" aria-hidden="true" />
    </span>
    <span className="lift">
      <span className={occasion ? 'b-script' : 'b-serif'}>{name}</span>
      <span className="cta">{cta}</span>
    </span>
  </Link>
);

/** The last block of a page: the next page's photo as a card. */
export const BoardPortal: React.FC<{ to: string; image?: ImageSource; eyebrow: string; before?: string; script: string; text?: string }> = ({ to, image, eyebrow, before, script, text }) => (
  <section style={{ position: 'relative' }} aria-label={`Next: ${[before, script].filter(Boolean).join(' ')}`}>
    <div className="b-w" style={{ padding: '40px 0 120px' }}>
      <Link to={to} className="b-portal">
        <span className="b-bg" style={{ display: 'block' }}>{image && <Picture image={image} className="b-drift" />}</span>
        <span className="shade" aria-hidden="true" />
        <span className="in">
          <span className="b-micro">{eyebrow}</span>
          <span className="b-serif t">
            {before ? `${before} ` : ''}
            <span className="b-script">{script}</span>
          </span>
          {text && <span className="b-muted x">{text}</span>}
          <span className="b-btn pri">Step inside →</span>
        </span>
      </Link>
    </div>
  </section>
);

/** Approved reviews in three uneven columns: label, title, quote, name and city. */
export const ReviewColumns: React.FC<{ reviews: ProductReview[]; products: Product[] }> = ({ reviews, products }) => (
  <div className="b-revs">
    {reviews.map((r) => {
      const label = reviewLabel(r, products);
      return (
        <figure key={r.id} className="b-hud">
          {label && <p className="b-micro b-rose" style={{ margin: '0 0 14px' }}>{label}</p>}
          {r.title && <p className="b-serif t">{r.title}</p>}
          <blockquote>“{r.body}”</blockquote>
          <figcaption>{[r.authorName, r.city].filter(Boolean).join(', ')}</figcaption>
        </figure>
      );
    })}
  </div>
);
