import { deleteApp, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Query,
} from 'firebase/firestore';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export interface AppFirebaseConfig extends FirebaseOptions {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

function readEnvVal(primary: string | undefined, fallback?: string): string {
  return String(primary ?? fallback ?? '').trim();
}

const injectedCfg =
  typeof __ENV_FIREBASE_CONFIG__ !== 'undefined' && __ENV_FIREBASE_CONFIG__
    ? __ENV_FIREBASE_CONFIG__
    : null;

export const firebaseConfig: AppFirebaseConfig = {
  apiKey: readEnvVal(import.meta.env.VITE_FIREBASE_API_KEY, injectedCfg?.apiKey),
  authDomain: readEnvVal(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, injectedCfg?.authDomain),
  projectId: readEnvVal(import.meta.env.VITE_FIREBASE_PROJECT_ID, injectedCfg?.projectId),
  storageBucket: readEnvVal(
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    injectedCfg?.storageBucket
  ),
  messagingSenderId: readEnvVal(
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    injectedCfg?.messagingSenderId
  ),
  appId: readEnvVal(import.meta.env.VITE_FIREBASE_APP_ID, injectedCfg?.appId),
  measurementId:
    readEnvVal(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID, injectedCfg?.measurementId) ||
    undefined,
  firestoreDatabaseId:
    readEnvVal(import.meta.env.VITE_FIREBASE_DATABASE_ID, injectedCfg?.firestoreDatabaseId) ||
    '(default)',
};

export const FIREBASE_SUPER_ADMIN_EMAIL = readEnvVal(
  import.meta.env.VITE_SUPER_ADMIN_EMAIL,
  typeof __ENV_SUPER_ADMIN_EMAIL__ !== 'undefined' ? __ENV_SUPER_ADMIN_EMAIL__ : ''
)
  .toLowerCase() || 'bondhon.biniyog@gmail.com';

const REQUIRED_ENV_PAIRS: Array<[string, string]> = [
  ['VITE_FIREBASE_API_KEY', firebaseConfig.apiKey],
  ['VITE_FIREBASE_AUTH_DOMAIN', firebaseConfig.authDomain],
  ['VITE_FIREBASE_PROJECT_ID', firebaseConfig.projectId],
  ['VITE_FIREBASE_APP_ID', firebaseConfig.appId],
];

export const missingFirebaseEnvVars: string[] = REQUIRED_ENV_PAIRS.filter(([, v]) => !v).map(
  ([k]) => k
);

export const isFirebaseConfigured: boolean = missingFirebaseEnvVars.length === 0;

let _app: FirebaseApp | null = null;
let _db: Firestore | null = null;
let _auth: Auth | null = null;

if (isFirebaseConfigured) {
  try {
    _app = initializeApp(firebaseConfig);
    const dbId = firebaseConfig.firestoreDatabaseId?.trim();
    _db = dbId && dbId !== '(default)' ? getFirestore(_app, dbId) : getFirestore(_app);
    _auth = getAuth(_app);
  } catch (err) {
    console.error('Firebase initialization failed:', err);
  }
}

export const firebaseApp: FirebaseApp = _app as FirebaseApp;
export const db: Firestore = _db as Firestore;
export const auth: Auth = _auth as Auth;

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function testFirestoreConnection(): Promise<boolean> {
  if (!isFirebaseConfigured || !_db) return false;
  try {
    await getDocFromServer(doc(_db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('the client is offline')) {
      console.error('Please check your Firebase configuration (Firestore client is offline).');
      return false;
    }
    // Permission denied or missing doc still confirms server reachability
    return true;
  }
}

if (isFirebaseConfigured && _db) {
  void testFirestoreConnection();
}

export function normalizePortalIdentifier(raw: string): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) return clean;
  const slug = clean.replace(/[^a-z0-9._-]/g, '_');
  const domain = firebaseConfig.projectId
    ? `${firebaseConfig.projectId}.portal.local`
    : 'school.portal.local';
  return `${slug}@${domain}`;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = _auth?.currentUser || null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId ?? null,
          email: provider.email ?? null,
        })) || [],
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function subscribeFirebaseAuth(cb: (user: User | null) => void): () => void {
  if (!isFirebaseConfigured || !_auth) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(_auth, cb);
}

export async function signInWithGooglePopup(): Promise<User> {
  if (!isFirebaseConfigured || !_auth) {
    throw new Error('Firebase is not configured yet.');
  }
  const cred = await signInWithPopup(_auth, googleProvider);
  return cred.user;
}

export async function signInWithEmailOrId(identifier: string, password: string): Promise<User> {
  if (!isFirebaseConfigured || !_auth) {
    throw new Error('Firebase is not configured yet.');
  }
  const email = normalizePortalIdentifier(identifier);
  if (!email) {
    throw new Error('Valid email or User ID is required.');
  }
  const cred = await signInWithEmailAndPassword(_auth, email, String(password || ''));
  return cred.user;
}

export async function sendPasswordResetForIdentifier(identifier: string): Promise<string> {
  if (!isFirebaseConfigured || !_auth) {
    throw new Error('Firebase is not configured yet.');
  }
  const clean = String(identifier || '').trim();
  if (!clean || !clean.includes('@')) {
    throw new Error(
      'পাসওয়ার্ড রিসেট করার জন্য নিবন্ধিত ইমেইল ঠিকানা লিখুন। (Enter a valid registered email address.)'
    );
  }
  await sendPasswordResetEmail(_auth, clean.toLowerCase());
  return clean.toLowerCase();
}

export async function signOutFirebase(): Promise<void> {
  if (!isFirebaseConfigured || !_auth) return;
  await signOut(_auth);
}

export async function createFirebaseUserAccount(
  identifierRaw: string,
  password: string,
  displayName?: string
): Promise<{ uid: string; email: string; userId: string }> {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase is not configured yet.');
  }
  const rawClean = String(identifierRaw || '').trim();
  const email = normalizePortalIdentifier(rawClean);
  if (!email || rawClean.length < 3) {
    throw new Error('ইউজার আইডি বা ইমেইল কমপক্ষে ৩ অক্ষরের হতে হবে।');
  }
  const cleanPwd = String(password || '');
  if (cleanPwd.length < 6) {
    throw new Error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
  }

  // Secondary app instance prevents replacing the signed-in admin's auth session
  const secondaryName = `secondary-user-creator-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const secondaryApp = initializeApp(
    {
      apiKey: firebaseConfig.apiKey,
      authDomain: firebaseConfig.authDomain,
      projectId: firebaseConfig.projectId,
      storageBucket: firebaseConfig.storageBucket,
      messagingSenderId: firebaseConfig.messagingSenderId,
      appId: firebaseConfig.appId,
    },
    secondaryName
  );
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, cleanPwd);
    if (displayName?.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
    }
    return {
      uid: cred.user.uid,
      email,
      userId: rawClean.includes('@') ? rawClean.split('@')[0] : rawClean,
    };
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function reauthenticateCurrentUser(password: string): Promise<void> {
  if (!isFirebaseConfigured || !_auth?.currentUser) {
    throw new Error('কোনো সক্রিয় লগইন সেশন নেই। (No active login session.)');
  }
  const user = _auth.currentUser;
  if (!user.email) {
    throw new Error('Current account has no email attached for password verification.');
  }
  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  if (!hasPasswordProvider) {
    // Google-only accounts re-verify via popup
    await signInWithPopup(_auth, googleProvider);
    return;
  }
  const credential = EmailAuthProvider.credential(user.email, String(password || ''));
  await reauthenticateWithCredential(user, credential);
}

export async function updateCurrentUserPassword(newPassword: string): Promise<void> {
  if (!isFirebaseConfigured || !_auth?.currentUser) {
    throw new Error('কোনো সক্রিয় লগইন সেশন নেই।');
  }
  if (String(newPassword || '').length < 6) {
    throw new Error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
  }
  await updatePassword(_auth.currentUser, String(newPassword));
}

export {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Query,
  type User as FirebaseUser,
};
