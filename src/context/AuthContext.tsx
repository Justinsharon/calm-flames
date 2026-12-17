import React, { createContext, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { liveSubscription, loadAuth, loadFirebase, loadFirestore } from '../lib/firebaseLazy';

/**
 * Google sign-in only (Firebase Auth). Guests browse and buy without an account.
 * The admin role is read ONLY from customers/{uid}.role (set by `npm run grant-admin`);
 * firestore.rules stop users from granting it to themselves.
 */
export interface CustomerProfile {
  uid: string;
  email: string;
  fullName: string;
  role: 'customer' | 'admin';
  createdAt: string;
}

interface AuthContextType {
  user: User | null;
  profile: CustomerProfile | null;
  isAdmin: boolean;
  loading: boolean;
  /** The sign-in modal (the /sign-in page shows the same panel). */
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Fresh Firebase ID token for server calls (links an order to the account). */
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  // Phase 4H3: the Auth SDK loads after first paint; until then the visitor shows as signed out
  // (the same as the server-rendered HTML), with `loading` true.
  useEffect(
    () =>
      liveSubscription(async () => {
      const [{ auth, db }, { onAuthStateChanged }, { doc, getDoc, setDoc }] = await Promise.all([loadFirebase(), loadAuth(), loadFirestore()]);
      return onAuthStateChanged(auth, async (u) => {
        setUser(u);
        if (!u) {
          setProfile(null);
          setLoading(false);
          return;
        }
        const base: CustomerProfile = { uid: u.uid, email: u.email || '', fullName: u.displayName || '', role: 'customer', createdAt: new Date().toISOString() };
        try {
          const ref = doc(db, 'customers', u.uid);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const d = snap.data();
            setProfile({ ...base, fullName: u.displayName || d.firstName || d.fullName || '', role: d.role === 'admin' ? 'admin' : 'customer', createdAt: d.createdAt || base.createdAt });
          } else {
            // Only the name and email from Google are kept.
            await setDoc(ref, { id: u.uid, email: base.email, firstName: base.fullName, role: 'customer', createdAt: base.createdAt });
            setProfile(base);
          }
        } catch (e) {
          console.warn('Could not read the customer profile:', e);
          setProfile(base);
        }
        setLoading(false);
      });
      }),
    []
  );

  const signInWithGoogle = async () => {
    const [{ auth, googleProvider }, { signInWithPopup }] = await Promise.all([loadFirebase(), loadAuth()]);
    await signInWithPopup(auth, googleProvider);
    setIsAuthModalOpen(false);
  };
  const signOut = async () => {
    const [{ auth }, { signOut: firebaseSignOut }] = await Promise.all([loadFirebase(), loadAuth()]);
    await firebaseSignOut(auth);
    setProfile(null);
  };
  const getIdToken = async () => {
    const { auth } = await loadFirebase();
    return auth.currentUser ? auth.currentUser.getIdToken() : null;
  };

  return (
    <AuthContext.Provider value={{ user, profile, isAdmin: profile?.role === 'admin', loading, isAuthModalOpen, setIsAuthModalOpen, signInWithGoogle, signOut, getIdToken }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const c = useContext(AuthContext);
  if (!c) throw new Error('useAuth must be used within an AuthProvider');
  return c;
};
