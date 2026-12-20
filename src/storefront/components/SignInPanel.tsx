import React, { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { paths } from '../../lib/routes';
import { Button } from './ui';

const BENEFITS: [string, string, React.ReactNode][] = [
  ['Favourites, saved', 'Your liked candles follow you to any device.', <path key="h" d="M12 20s-7-4.4-7-9.5A4 4 0 0 1 12 8a4 4 0 0 1 7 2.5C19 15.6 12 20 12 20z" />],
  ['Faster checkout', 'Saved addresses and gift notes.', <path key="b" d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8" />],
  ['Order history', 'Track every order in one place.', <path key="t" d="M3 7h11v9H3zM14 10h4l3 3v3h-7M5.4 17.5a1.6 1.6 0 103.2 0 1.6 1.6 0 10-3.2 0M15.4 17.5a1.6 1.6 0 103.2 0 1.6 1.6 0 10-3.2 0" />]
];

const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.4 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.3 5.7c4.3-3.9 7-9.7 7-17.1z" />
    <path fill="#FBBC05" d="M10.4 28.7A14.6 14.6 0 0 1 9.5 24c0-1.6.3-3.2.9-4.7l-7.8-6A23.9 23.9 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.8-6z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.3-5.7c-2 1.4-4.7 2.3-8.6 2.3-6.3 0-11.7-3.9-13.6-9.6l-7.8 6C6.6 42.6 14.6 48 24 48z" />
  </svg>
);

/** Google sign-in (SignIn board, 2027). Used by the /sign-in page and the header modal. */
export const SignInPanel: React.FC<{ onGuest: () => void; onSignedIn?: () => void; onClose?: () => void; titleId?: string }> = ({ onGuest, onSignedIn, onClose, titleId = 'sign-in-title' }) => {
  const { signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
      onSignedIn?.();
    } catch (e: any) {
      if (e?.code !== 'auth/popup-closed-by-user' && e?.code !== 'auth/cancelled-popup-request') setError('Sign-in did not finish. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="hud fade-in signin-card">
      {onClose && (
        <button type="button" aria-label="Close" onClick={onClose} className="signin-close">
          ×
        </button>
      )}
      <span aria-hidden="true" className="match-av signin-av">
        <span className="mm-stick" />
        <span className="mm-head" />
        <span className="mm-flame" />
      </span>
      <h1 id={titleId} className="serif" style={{ fontSize: 'clamp(2.2rem, 6vw, 50px)', fontWeight: 400, margin: 0, lineHeight: 1.05 }}>
        Save your <span className="script" style={{ fontSize: '1.2em', color: 'var(--color-rose)' }}>favourites</span>
      </h1>
      <p className="muted" style={{ margin: '14px auto 30px', maxWidth: 380 }}>Sign in to keep the candles you love, your gift boxes and your orders in one place.</p>
      <button type="button" className="google-btn" onClick={go} disabled={busy}>
        <GoogleG />
        {busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      {error && <p role="alert" style={{ margin: '12px 0 0', color: '#F3B7AE' }}>{error}</p>}
      <div className="micro" aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '22px 0' }}>
        <span style={{ flex: 1, height: 1, background: 'rgba(244,237,231,.15)' }} />or<span style={{ flex: 1, height: 1, background: 'rgba(244,237,231,.15)' }} />
      </div>
      <Button variant="out" onClick={onGuest} style={{ width: '100%' }}>Keep browsing as a guest</Button>
      <p className="micro" style={{ margin: '14px 0 0', letterSpacing: '.12em' }}>No account needed to browse or buy</p>
      <ul className="signin-benefits">
        {BENEFITS.map(([t, d, icon]) => (
          <li key={t}>
            <span className="ring" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
            </span>
            <span style={{ fontSize: 14, lineHeight: 1.35 }}>
              <strong style={{ display: 'block' }}>{t}</strong>
              <span className="muted">{d}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="muted" style={{ margin: '26px 0 0', fontSize: 12 }}>
        We only use your name and email from Google. <Link to={paths.info('privacy')} className="q" style={{ fontSize: 12 }}>Privacy</Link>
      </p>
    </div>
  );
};

/** Header modal version (Escape / backdrop closes; focus moves into the dialog). */
export const SignInModal: React.FC = () => {
  const { isAuthModalOpen, setIsAuthModalOpen, user } = useAuth();
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!isAuthModalOpen) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('.google-btn')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setIsAuthModalOpen(false);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [isAuthModalOpen, setIsAuthModalOpen]);
  if (!isAuthModalOpen || user) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sign-in-modal-title"
      onMouseDown={(e) => e.target === e.currentTarget && setIsAuthModalOpen(false)}
      className="signin-scrim"
      style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}
    >
      <div ref={ref} style={{ position: 'relative', width: '100%', maxWidth: 540, margin: 'auto' }}>
        <SignInPanel titleId="sign-in-modal-title" onGuest={() => setIsAuthModalOpen(false)} onClose={() => setIsAuthModalOpen(false)} />
      </div>
    </div>
  );
};
