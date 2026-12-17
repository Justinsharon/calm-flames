import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useWishlist, rememberPendingFavourite } from '../../context/WishlistContext';
import { HeartIcon } from './ui';
import { Picture } from './Picture';
import type { ImageSource } from '../lib/backdrops';
import { SOFT_BACKDROP_WIDTH } from '../../lib/imageUrl';

/** A section over a full-bleed photo with the wine colour grade (sharp hero, or soft section). */
export const Room: React.FC<{ image?: ImageSource; soft?: boolean; eager?: boolean; className?: string; style?: React.CSSProperties; children: React.ReactNode; as?: 'section' | 'div'; label?: string; id?: string }> = ({
  image,
  soft,
  className = '',
  style,
  children,
  as: Tag = 'section',
  label,
  eager,
  id
}) => (
  <Tag id={id} className={`room ${className}`} style={style} aria-label={label}>
    {image && (
      <div className={`backdrop${soft ? ' soft' : ''}`} aria-hidden="true">
        <Picture image={image} eager={eager ?? !soft} widths={soft ? [SOFT_BACKDROP_WIDTH] : undefined} />
      </div>
    )}
    {children}
  </Tag>
);

/** The last block of every page: the next page's opening photo, as a card. */
export const Portal: React.FC<{ to: string; image?: ImageSource; eyebrow: string; before: string; script: string; text?: string; cta?: string }> = ({ to, image, eyebrow, before, script, text, cta = 'Step inside' }) => (
  <section className="wrap" style={{ paddingTop: 40, paddingBottom: 110 }}>
    <Link to={to} className="portal" aria-label={`${eyebrow}: ${before} ${script}`}>
      {image && <Picture image={image} />}
      <span className="inner">
        <span className="micro" style={{ margin: 0 }}>{eyebrow}</span>
        <span className="h2x">
          {before} <span className="script">{script}</span>
        </span>
        {text && <span className="lede" style={{ maxWidth: 460, fontSize: 16 }}>{text}</span>}
        <span className="btn btn-pri" style={{ alignSelf: 'flex-start' }}>{cta} →</span>
      </span>
    </Link>
  </section>
);

/** One toast at a time; disappears after `ms`. */
export function useToast(ms = 2000) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (m: string) => {
    clearTimeout(timer.current);
    setMsg(m);
    timer.current = setTimeout(() => setMsg(null), ms);
  };
  const node = msg ? (
    <div className="toast" role="status" aria-live="polite">
      {msg}
    </div>
  ) : null;
  return { show, node, message: msg };
}

/** What a heart click does: signed out → remember + open sign-in; else toggle and say so. */
export function heartClick(
  signedIn: boolean,
  productId: string,
  deps: { remember: (id: string) => void; openSignIn: () => void; toggle: (id: string) => unknown }
): { toast?: string; float: boolean } {
  if (!signedIn) {
    deps.remember(productId);
    deps.openSignIn();
    return { float: false };
  }
  const r = deps.toggle(productId);
  if (r === 'added') return { toast: 'Saved to favourites', float: true };
  if (r === 'removed') return { toast: 'Removed from favourites', float: false };
  return { float: false };
}

/**
 * Heart next to the collection name: fills with a pop, a second heart floats away, and a toast
 * says "Saved to favourites" / "Removed from favourites" for 2 s. Signed out → the Google
 * sign-in modal opens first and the product is saved right after sign-in.
 */
export const HeartButton: React.FC<{ productId: string; productName: string }> = ({ productId, productName }) => {
  const { user, setIsAuthModalOpen } = useAuth();
  const { isInWishlist, toggleWishlist } = useWishlist();
  const toast = useToast(2000);
  const [floats, setFloats] = useState<number[]>([]);
  const saved = isInWishlist(productId);
  const onClick = () => {
    const out = heartClick(!!user, productId, { remember: rememberPendingFavourite, openSignIn: () => setIsAuthModalOpen(true), toggle: toggleWishlist });
    if (out.float) {
      const id = Date.now();
      setFloats((f) => [...f, id]);
      setTimeout(() => setFloats((f) => f.filter((x) => x !== id)), 1000);
    }
    if (out.toast) toast.show(out.toast);
  };
  return (
    <>
      <button type="button" className="heart-btn" aria-pressed={saved} aria-label={saved ? `Remove ${productName} from favourites` : `Save ${productName} to favourites`} onClick={onClick}>
        <HeartIcon size={20} />
        {floats.map((id) => (
          <span key={id} className="float" aria-hidden="true">
            <HeartIcon size={18} />
          </span>
        ))}
      </button>
      {toast.node}
    </>
  );
};
