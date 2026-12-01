import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { getAuth, initializeAuth, browserSessionPersistence } from "firebase/auth";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app);
export const storage = getStorage(app);

// Přihlášení platí jen pro aktuální kartu prohlížeče (session persistence).
// Po zavření karty / prohlížeče je potřeba se přihlásit znovu, takže si pokaždé
// zvolíš, za koho se přihlásíš. (Výchozí chování Firebase je pamatovat si
// přihlášení trvale, i po zavření prohlížeče.)
let authInstance;
try {
  authInstance = initializeAuth(app, { persistence: browserSessionPersistence });
} catch {
  // při hot reloadu ve Vite už auth existuje
  authInstance = getAuth(app);
}
export const auth = authInstance;