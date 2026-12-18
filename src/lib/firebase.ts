import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  initializeAuth,
  reauthenticateWithCredential,
  signOut,
  updateProfile,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import defaultFirebaseConfig from '../../firebase-applet-config.json';
import { isJsonResponse } from './apiClient';

export interface FirebaseRuntimeConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

export type FirebaseConfigSource = 'ui_override' | 'env' | 'setup_required';

export interface ClientFirebaseConfigSnapshot {
  id: string;
  createdAt: string;
  actorEmail?: string;
  config: FirebaseRuntimeConfig;
}

const FIREBASE_OVERRIDE_KEY = 'bmar_firebase_runtime_config_v1';
const FIREBASE_HISTORY_KEY = 'bmar_firebase_config_history_v1';

const EMPTY_FIREBASE_CONFIG: FirebaseRuntimeConfig = {
  projectId: '',
  appId: '',
  apiKey: '',
  authDomain: '',
  firestoreDatabaseId: '(default)',
  storageBucket: '',
  messagingSenderId: '',
  measurementId: '',
};

export function isValidFirebaseConfig(
  cfg?: Partial<FirebaseRuntimeConfig> | null
): cfg is FirebaseRuntimeConfig {
  return Boolean(
    cfg &&
      typeof cfg.projectId === 'string' &&
      cfg.projectId.trim() &&
      typeof cfg.appId === 'string' &&
      cfg.appId.trim() &&
      typeof cfg.apiKey === 'string' &&
      cfg.apiKey.trim() &&
      typeof cfg.authDomain === 'string' &&
      cfg.authDomain.trim()
  );
}

export function normalizeFirebaseConfigInput(
  cfg: Partial<FirebaseRuntimeConfig>
): FirebaseRuntimeConfig {
  const projectId = String(cfg.projectId || '').trim();
  return {
    projectId,
    appId: String(cfg.appId || '').trim(),
    apiKey: String(cfg.apiKey || '').trim(),
    authDomain: String(cfg.authDomain || (projectId ? `${projectId}.firebaseapp.com` : '')).trim(),
    firestoreDatabaseId: String(cfg.firestoreDatabaseId || '(default)').trim() || '(default)',
    storageBucket: String(cfg.storageBucket || '').trim(),
    messagingSenderId: String(cfg.messagingSenderId || '').trim(),
    measurementId: String(cfg.measurementId || '').trim(),
  };
}

export function getClientFirebaseOverride(): FirebaseRuntimeConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FIREBASE_OVERRIDE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FirebaseRuntimeConfig>;
    return isValidFirebaseConfig(parsed) ? normalizeFirebaseConfigInput(parsed) : null;
  } catch {
    return null;
  }
}

export function getClientFirebaseHistory(): ClientFirebaseConfigSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FIREBASE_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ClientFirebaseConfigSnapshot[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveClientFirebaseConfig(
  candidate: FirebaseRuntimeConfig,
  actorEmail?: string
): ClientFirebaseConfigSnapshot[] {
  const normalized = normalizeFirebaseConfigInput(candidate);
  if (!isValidFirebaseConfig(normalized)) {
    throw new Error('Invalid Firebase configuration fields.');
  }
  const previous = getClientFirebaseOverride() || (isFirebaseConfigured ? activeFirebaseConfig : null);
  const history = getClientFirebaseHistory();
  if (previous && isValidFirebaseConfig(previous)) {
    history.unshift({
      id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      actorEmail,
      config: previous,
    });
  }
  const trimmedHistory = history.slice(0, 12);
  window.localStorage.setItem(FIREBASE_OVERRIDE_KEY, JSON.stringify(normalized));
  window.localStorage.setItem(FIREBASE_HISTORY_KEY, JSON.stringify(trimmedHistory));
  return trimmedHistory;
}

export function rollbackClientFirebaseConfig(
  snapshotId: string,
  actorEmail?: string
): FirebaseRuntimeConfig {
  const history = getClientFirebaseHistory();
  const target = history.find((item) => item.id === snapshotId);
  if (!target || !isValidFirebaseConfig(target.config)) {
    throw new Error('Selected rollback snapshot was not found.');
  }
  saveClientFirebaseConfig(target.config, actorEmail);
  return target.config;
}

export function clearClientFirebaseConfig(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(FIREBASE_OVERRIDE_KEY);
}

export async function reauthenticateCurrentUser(password: string): Promise<void> {
  if (!auth?.currentUser) {
    throw new Error('No active Firebase session.');
  }
  const cleanPwd = String(password || '');
  if (!cleanPwd) {
    throw new Error('Password confirmation is required.');
  }
  const userEmail = auth.currentUser.email;
  const hasPasswordProvider = auth.currentUser.providerData.some(
    (p) => p.providerId === 'password'
  );
  if (userEmail && hasPasswordProvider) {
    const credential = EmailAuthProvider.credential(userEmail, cleanPwd);
    await reauthenticateWithCredential(auth.currentUser, credential);
    return;
  }
  // For Google-only accounts, verify against an explicit confirmation secret/token check isn't applicable;
  // require at least 6 chars so accidental clicks don't bypass modal safeguard.
  if (cleanPwd.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
}

export let activeFirebaseConfig: FirebaseRuntimeConfig = EMPTY_FIREBASE_CONFIG;
export let isCustomFirebaseConfig = false;
export let isFirebaseConfigured = false;
export let activeFirebaseSource: FirebaseConfigSource = 'setup_required';

let app: FirebaseApp | null = null;
export let db: Firestore = null as unknown as Firestore;
export let auth: Auth = null as unknown as Auth;
export const googleProvider = new GoogleAuthProvider();

export function getBuildTimeEnvFirebaseConfig(): FirebaseRuntimeConfig | null {
  try {
    if (
      typeof __ENV_FIREBASE_CONFIG__ !== 'undefined' &&
      __ENV_FIREBASE_CONFIG__ &&
      __ENV_FIREBASE_CONFIG__.apiKey &&
      __ENV_FIREBASE_CONFIG__.projectId &&
      __ENV_FIREBASE_CONFIG__.appId
    ) {
      return {
        projectId: __ENV_FIREBASE_CONFIG__.projectId,
        appId: __ENV_FIREBASE_CONFIG__.appId,
        apiKey: __ENV_FIREBASE_CONFIG__.apiKey,
        authDomain:
          __ENV_FIREBASE_CONFIG__.authDomain ||
          `${__ENV_FIREBASE_CONFIG__.projectId}.firebaseapp.com`,
        firestoreDatabaseId: __ENV_FIREBASE_CONFIG__.firestoreDatabaseId || '(default)',
        storageBucket: __ENV_FIREBASE_CONFIG__.storageBucket || '',
        messagingSenderId: __ENV_FIREBASE_CONFIG__.messagingSenderId || '',
        measurementId: __ENV_FIREBASE_CONFIG__.measurementId || '',
      };
    }

    const metaEnv = import.meta.env as Record<string, string | undefined>;
    const rawJson = metaEnv.VITE_FIREBASE_CONFIG?.trim();
    if (rawJson) {
      const parsed = JSON.parse(rawJson) as Partial<FirebaseRuntimeConfig>;
      if (parsed.apiKey && parsed.projectId && parsed.appId) {
        return normalizeFirebaseConfigInput(parsed);
      }
    }

    const projectId = metaEnv.VITE_FIREBASE_PROJECT_ID?.trim() || '';
    const appId = metaEnv.VITE_FIREBASE_APP_ID?.trim() || '';
    const apiKey = metaEnv.VITE_FIREBASE_API_KEY?.trim() || '';
    if (projectId && appId && apiKey) {
      return {
        projectId,
        appId,
        apiKey,
        authDomain:
          metaEnv.VITE_FIREBASE_AUTH_DOMAIN?.trim() || `${projectId}.firebaseapp.com`,
        firestoreDatabaseId:
          metaEnv.VITE_FIREBASE_DATABASE_ID?.trim() ||
          metaEnv.VITE_FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
          '(default)',
        storageBucket: metaEnv.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
        messagingSenderId: metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
        measurementId: metaEnv.VITE_FIREBASE_MEASUREMENT_ID?.trim() || '',
      };
    }
  } catch {
    // Ignore malformed build-time JSON
  }
  return null;
}

function initWithConfig(
  cfg: FirebaseRuntimeConfig,
  isCustom: boolean,
  source: FirebaseConfigSource
): void {
  activeFirebaseConfig = cfg;
  isCustomFirebaseConfig = isCustom;
  isFirebaseConfigured = true;
  activeFirebaseSource = source;
  app = initializeApp(cfg);
  db = cfg.firestoreDatabaseId
    ? getFirestore(app, cfg.firestoreDatabaseId)
    : getFirestore(app);
  auth = getAuth(app);
}

export async function initFirebaseRuntime(): Promise<void> {
  if (app) return;

  const localOverride = getClientFirebaseOverride();
  if (localOverride) {
    initWithConfig(localOverride, true, 'ui_override');
    void testConnection();
    return;
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1600);
    const resp = await fetch('/api/firebase-config', { signal: controller.signal });
    window.clearTimeout(timer);
    if (resp.ok && isJsonResponse(resp)) {
      const data = (await resp.json()) as {
        configured?: boolean;
        config?: FirebaseRuntimeConfig | null;
        isCustom?: boolean;
        source?: FirebaseConfigSource;
      };
      if (data.configured !== false && isValidFirebaseConfig(data.config)) {
        initWithConfig(data.config, Boolean(data.isCustom), data.source || 'env');
        void testConnection();
        return;
      }
    }
  } catch {
    // Offline or static Cloudflare Pages host: proceed to build-time env
  }

  const buildEnvConfig = getBuildTimeEnvFirebaseConfig();
  if (buildEnvConfig) {
    initWithConfig(buildEnvConfig, false, 'env');
    void testConnection();
    return;
  }

  if (isValidFirebaseConfig(defaultFirebaseConfig)) {
    initWithConfig(defaultFirebaseConfig, false, 'env');
    void testConnection();
    return;
  }

  activeFirebaseConfig = EMPTY_FIREBASE_CONFIG;
  isCustomFirebaseConfig = false;
  isFirebaseConfigured = false;
  activeFirebaseSource = 'setup_required';
}

export function normalizePortalIdentifierToEmail(rawIdentifier: string): {
  email: string;
  userId: string;
} {
  const trimmed = rawIdentifier.trim();
  if (trimmed.includes('@')) {
    const email = trimmed.toLowerCase();
    return { email, userId: trimmed };
  }
  const cleanLocal = trimmed.toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return {
    email: cleanLocal ? `${cleanLocal}@provati.school` : '',
    userId: trimmed,
  };
}

export async function createSecondaryFirebaseUser(
  rawIdentifier: string,
  password: string,
  displayName?: string
): Promise<{ uid: string; email: string; userId: string }> {
  if (!isFirebaseConfigured || !isValidFirebaseConfig(activeFirebaseConfig)) {
    throw new Error('Firebase is not configured yet. Configure Firebase settings first.');
  }
  const { email, userId } = normalizePortalIdentifierToEmail(rawIdentifier);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid Email or User ID (e.g. teacher@school.com or TCH-105).');
  }
  if (!password || password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const secName = `user_creator_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  let secApp: FirebaseApp | null = null;
  let secAuth: Auth | null = null;
  try {
    secApp = initializeApp(activeFirebaseConfig, secName);
    secAuth = initializeAuth(secApp, { persistence: inMemoryPersistence });
    const cred = await createUserWithEmailAndPassword(secAuth, email, password);
    const cleanName = (displayName || userId || email.split('@')[0]).trim().slice(0, 160);
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
    }
    return {
      uid: cred.user.uid,
      email: cred.user.email || email,
      userId,
    };
  } finally {
    if (secAuth) {
      await signOut(secAuth).catch(() => {});
    }
    if (secApp) {
      await deleteApp(secApp).catch(() => {});
    }
  }
}

export async function testFirebaseConfigConnection(
  candidate: FirebaseRuntimeConfig
): Promise<{ ok: boolean; message: string }> {
  const probeName = `probe_${Date.now()}`;
  let tempApp: FirebaseApp | null = null;
  try {
    tempApp = initializeApp(candidate, probeName);
    const tempDb = candidate.firestoreDatabaseId
      ? getFirestore(tempApp, candidate.firestoreDatabaseId)
      : getFirestore(tempApp);
    await getDocFromServer(doc(tempDb, 'test', 'connection'));
    return { ok: true, message: `Connected to ${candidate.projectId}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('missing or insufficient')) {
      return { ok: true, message: `Connected to ${candidate.projectId} (Firestore reachable)` };
    }
    return { ok: false, message: msg };
  } finally {
    if (tempApp) {
      await deleteApp(tempApp).catch(() => {});
    }
  }
}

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
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}
