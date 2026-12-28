import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut
} from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../config/firebase';

const AuthContext = createContext(null);
const persistenceReady = isFirebaseConfigured
  ? setPersistence(auth, browserSessionPersistence)
  : Promise.resolve();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [authSetupError, setAuthSetupError] = useState('');

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setLoading(false);
      return undefined;
    }
    let active = true;
    let unsubscribe;
    persistenceReady
      .then(() => {
        if (!active) return;
        unsubscribe = onAuthStateChanged(auth, (nextUser) => {
          setUser(nextUser);
          setLoading(false);
        }, (error) => {
          console.error('Firebase authentication state could not be restored.', error);
          if (active) {
            setAuthSetupError('Could not initialize sign-in. Check your browser settings and reload the page.');
            setLoading(false);
          }
        });
      })
      .catch((error) => {
        console.error('Firebase session-only sign-in could not be configured.', error);
        if (active) {
          setAuthSetupError('Could not initialize session-only sign-in. Check your browser settings and reload the page.');
          setLoading(false);
        }
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    authSetupError,
    isConfigured: isFirebaseConfigured,
    login: async (email, password) => {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      setUser(credential.user);
      return credential;
    },
    register: async (email, password) => {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      setUser(credential.user);
      return credential;
    },
    logout: async () => {
      await signOut(auth);
      setUser(null);
    }
  }), [user, loading, authSetupError]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
