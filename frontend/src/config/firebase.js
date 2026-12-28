import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';

const configured = Boolean(import.meta.env.VITE_FIREBASE_API_KEY);
const useFirebaseEmulators = import.meta.env.DEV && import.meta.env.VITE_USE_AUTH_EMULATOR === 'true';
const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
let firebaseApp = null;
let auth = { currentUser: null };
let db = null;

if (configured) {
  const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID
  };

  try {
    firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(firebaseApp);
    db = getFirestore(firebaseApp);

    if (useFirebaseEmulators) {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
  } catch (error) {
    console.error('Firebase web initialization failed.', error);
  }
}

export { firebaseApp, auth, db, configured as isFirebaseConfigured };
