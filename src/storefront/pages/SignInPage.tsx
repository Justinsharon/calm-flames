import React, { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useDocumentMeta } from '../hooks/useMotion';
import { SignInPanel } from '../components/SignInPanel';
import { BoardRoom } from '../components/Board';
import { safeNext } from '../lib/recentlyViewed';
import { BOARD_HEROES, COLLECTION_HEROES, HOME_SLIDES } from '../lib/boardHeroes';
import { PENDING_FAVOURITE_KEY } from '../../context/WishlistContext';

export const SignInPage: React.FC = () => {
  useDocumentMeta('Sign in', 'Sign in with Google to keep your favourites and orders in one place.');
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'), '/account');

  useEffect(() => {
    if (!loading && user) navigate(next, { replace: true });
  }, [user, loading, next, navigate]);

  return (
    <BoardRoom image={BOARD_HEROES.signIn} dim className="signin-room" label="Sign in">
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at 50% 50%, rgba(30,11,15,.35), rgba(30,11,15,.85))' }} />
      <div className="b-w b-signin" style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: 140, paddingBottom: 80 }}>
        <SignInPanel
          onClose={() => navigate(safeNext(params.get('next'), '/'))}
          onGuest={() => {
            try {
              sessionStorage.removeItem(PENDING_FAVOURITE_KEY);
            } catch {
              /* ignore */
            }
            navigate(safeNext(params.get('next'), '/'));
          }}
        />
      </div>
    </BoardRoom>
  );
};
