import { initializeApp } from 'firebase/app';
import { getAuth, browserLocalPersistence, setPersistence, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getDatabase, connectDatabaseEmulator } from 'firebase/database';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import type { FirebaseStorage } from 'firebase/storage';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: env.VITE_FIREBASE_DATABASE_URL || 'https://school-bus-tracker-app-sanjay-default-rtdb.firebaseio.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

export const configMissing = !firebaseConfig.apiKey || !firebaseConfig.projectId;

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Session persistence: stay signed in across reloads until explicit logout.
setPersistence(auth, browserLocalPersistence).catch(() => undefined);
export const db = getFirestore(app);
export const rtdb = getDatabase(app);
export const functions = getFunctions(app, env.VITE_FUNCTIONS_REGION || 'asia-south1');
// Storage is only used for the optional institution logo upload, so its SDK is loaded on demand
// (kept out of the start-up bundle).
let storagePromise: Promise<FirebaseStorage> | null = null;
export function getStorageLazy(): Promise<FirebaseStorage> {
  storagePromise ??= import('firebase/storage').then(({ getStorage, connectStorageEmulator }) => {
    const s = getStorage(app);
    if (env.DEV && env.VITE_USE_EMULATORS === 'true') connectStorageEmulator(s, '127.0.0.1', 9199);
    return s;
  });
  return storagePromise;
}

// Local development against the Firebase Emulator Suite (`firebase emulators:start`).
if (env.DEV && env.VITE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectDatabaseEmulator(rtdb, '127.0.0.1', 9000);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

export const MAPS_API_KEY: string = env.VITE_GOOGLE_MAPS_API_KEY || '';
export const MAPS_MAP_ID: string = env.VITE_GOOGLE_MAPS_MAP_ID || '';
