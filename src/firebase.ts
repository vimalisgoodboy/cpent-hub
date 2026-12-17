import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

export const isFirebaseConfigured = Boolean(
  firebaseConfig?.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id' &&
    firebaseConfig.firestoreDatabaseId !== 'remixed-firestore-database-id',
);

export const firebaseProjectId = firebaseConfig.projectId;
export const firebaseStorageBucket = firebaseConfig.storageBucket;

const app = initializeApp(firebaseConfig);

export const db = getFirestore(
  app,
  firebaseConfig.firestoreDatabaseId || '(default)',
);
export const auth = getAuth(app);
export const storage = getStorage(app, firebaseConfig.storageBucket);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGoogle(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function logOut(): Promise<void> {
  await signOut(auth);
}

export async function getFirebaseIdToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) {
    return null;
  }
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export async function testFirestoreConnection(): Promise<{
  connected: boolean;
  error?: string;
}> {
  if (!isFirebaseConfigured) {
    return { connected: false, error: 'Firebase configuration is missing.' };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { connected: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('the client is offline')) {
      return {
        connected: false,
        error:
          'Cloud Firestore client is offline or unreachable. Check network or Firebase configuration.',
      };
    }
    // Note: permission-denied on /test/connection shouldn't happen since rules allow get on 'connection',
    // but any non-offline response indicates network reachability.
    return { connected: true };
  }
}
