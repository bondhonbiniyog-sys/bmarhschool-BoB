import {
  arrayRemove,
  arrayUnion,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { getApp, getApps, initializeApp } from 'firebase/app';
import { getMessaging, getToken, onMessage, type MessagePayload } from 'firebase/messaging';
import { activeFirebaseConfig, auth, db, isValidFirebaseConfig } from './firebase';
import { triggerCentralNotificationInFirestore } from './firestoreMessenger';
import { getCategoryLabel } from './permissions';
import type {
  GuardianMessengerRecord,
  Language,
  MessageTypePolicyKey,
  MessengerCategory,
  NotificationQueueItem,
  SchoolMessage,
  SchoolSettings,
  StudentPrivateRecord,
  TeacherPrivateRecord,
  UserAccount,
} from '../types/school';

export function cleanMessengerPageUsername(raw?: string): string {
  if (!raw) return '';
  let val = raw.trim();
  if (!val) return '';
  val = val
    .replace(/^https?:\/\/(www\.)?(m\.me|messenger\.com\/t|facebook\.com)\//i, '')
    .replace(/^@/, '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '')
    .trim();
  return val;
}

export function buildMessengerConnectUrl(
  pageUsername: string | undefined,
  code: string | undefined,
  name: string | undefined
): string {
  const cleanPage = cleanMessengerPageUsername(pageUsername);
  if (!cleanPage) return '';
  const safeCode = (code || '').trim();
  const safeName = (name || '').trim();
  const textPayload = [safeCode, safeName].filter(Boolean).join(' ');
  const params = new URLSearchParams();
  if (safeCode) params.set('ref', safeCode);
  if (textPayload) params.set('text', textPayload);
  const qs = params.toString().replace(/\+/g, '%20');
  return `https://m.me/${encodeURIComponent(cleanPage)}${qs ? `?${qs}` : ''}`;
}

export async function checkMessengerConnectionStatus(options: {
  studentId?: string;
  teacherId?: string;
  settings?: SchoolSettings;
}): Promise<{
  connected: boolean;
  pushConnected: boolean;
  pageUsername?: string;
} | null> {
  if (!db || !auth?.currentUser) return null;
  try {
    let connected = false;
    let pushConnected = false;

    const userSnap = await getDoc(doc(db, 'users', auth.currentUser.uid));
    if (userSnap.exists()) {
      const u = userSnap.data() as UserAccount;
      if (Array.isArray(u.pushTokens) && u.pushTokens.length > 0) pushConnected = true;
      if (u.messengerId) connected = true;
    }

    if (options.studentId) {
      const stuSnap = await getDoc(doc(db, 'students', options.studentId)).catch(() => null);
      if (stuSnap?.exists()) {
        const s = stuSnap.data() as StudentPrivateRecord;
        if (s.guardianMessengerId) connected = true;
        if (Array.isArray(s.pushTokens) && s.pushTokens.length > 0) pushConnected = true;
      }
    }

    if (options.teacherId) {
      const tchSnap = await getDoc(doc(db, 'teachers', options.teacherId)).catch(() => null);
      if (tchSnap?.exists()) {
        const t = tchSnap.data() as TeacherPrivateRecord;
        if (t.messengerId) connected = true;
        if (Array.isArray(t.pushTokens) && t.pushTokens.length > 0) pushConnected = true;
      }
    }

    return {
      connected,
      pushConnected,
      pageUsername: options.settings?.messengerPageUsername || undefined,
    };
  } catch {
    return null;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function waitForSwActive(reg: ServiceWorkerRegistration, timeoutMs = 8000): Promise<void> {
  if (reg.active) return Promise.resolve();
  const worker = reg.installing || reg.waiting;
  if (!worker) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      worker.removeEventListener('statechange', onState);
      window.clearTimeout(timer);
      resolve();
    };
    const onState = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        done();
      }
    };
    const timer = window.setTimeout(done, timeoutMs);
    worker.addEventListener('statechange', onState);
  });
}

function sameApplicationServerKey(
  existingKeyBuf: ArrayBuffer | null | undefined,
  targetBytes: Uint8Array
): boolean {
  if (!existingKeyBuf) return false;
  const existing = new Uint8Array(existingKeyBuf);
  if (existing.length !== targetBytes.length) return false;
  for (let i = 0; i < existing.length; i += 1) {
    if (existing[i] !== targetBytes[i]) return false;
  }
  return true;
}

function resolveFcmClientConfig(settings?: SchoolSettings): {
  apiKey: string;
  projectId: string;
  messagingSenderId: string;
  appId: string;
  vapidKey: string;
} {
  const buildPushCfg =
    typeof __ENV_PUSH_CONFIG__ !== 'undefined' && __ENV_PUSH_CONFIG__
      ? __ENV_PUSH_CONFIG__
      : null;
  const metaEnv = import.meta.env as Record<string, string | undefined>;
  const baseFb = isValidFirebaseConfig(activeFirebaseConfig) ? activeFirebaseConfig : null;

  return {
    apiKey:
      settings?.pushConfig?.apiKey?.trim() ||
      buildPushCfg?.apiKey?.trim() ||
      metaEnv.VITE_FIREBASE_PUSH_API_KEY?.trim() ||
      baseFb?.apiKey ||
      '',
    projectId:
      settings?.pushConfig?.projectId?.trim() ||
      buildPushCfg?.projectId?.trim() ||
      metaEnv.VITE_FIREBASE_PUSH_PROJECT_ID?.trim() ||
      baseFb?.projectId ||
      '',
    messagingSenderId:
      settings?.pushConfig?.messagingSenderId?.trim() ||
      buildPushCfg?.messagingSenderId?.trim() ||
      metaEnv.VITE_FIREBASE_PUSH_MESSAGING_SENDER_ID?.trim() ||
      baseFb?.messagingSenderId ||
      '',
    appId:
      settings?.pushConfig?.appId?.trim() ||
      buildPushCfg?.appId?.trim() ||
      metaEnv.VITE_FIREBASE_PUSH_APP_ID?.trim() ||
      baseFb?.appId ||
      '',
    vapidKey:
      settings?.pushConfig?.vapidKey?.trim() ||
      buildPushCfg?.vapidKey?.trim() ||
      metaEnv.VITE_FIREBASE_VAPID_KEY?.trim() ||
      metaEnv.VITE_FIREBASE_PUSH_VAPID_KEY?.trim() ||
      '',
  };
}

export interface RegisterPushOptions {
  settings: SchoolSettings;
  user: UserAccount;
  studentId?: string;
  teacherId?: string;
}

export interface RegisterPushResult {
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  tokensCount: number;
  error?: string;
}

export async function registerPushForActiveUser({
  settings,
  user,
  studentId,
  teacherId,
}: RegisterPushOptions): Promise<RegisterPushResult> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator)
  ) {
    return {
      ok: false,
      permission: 'unsupported',
      tokensCount: 0,
      error: 'Browser push notifications are not supported on this device.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      tokensCount: 0,
      error:
        permission === 'denied'
          ? 'Browser notification permission denied.'
          : 'Permission dismissed.',
    };
  }

  const collectedTokens: string[] = [];
  let registration: ServiceWorkerRegistration | null = null;
  try {
    registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: '/firebase-cloud-messaging-push-scope',
    });
    await waitForSwActive(registration);
  } catch (err) {
    return {
      ok: false,
      permission,
      tokensCount: 0,
      error: err instanceof Error ? err.message : 'Service worker registration failed.',
    };
  }

  const cfg = resolveFcmClientConfig(settings);
  let lastPushErr = '';

  // 1. Firebase Cloud Messaging (FCM) Token
  if (cfg.apiKey && cfg.projectId && cfg.vapidKey && cfg.messagingSenderId && cfg.appId && registration) {
    try {
      const pushAppName = 'school_push_client';
      const existingApps = getApps();
      const pushApp =
        existingApps.find((a) => a.name === pushAppName) ||
        initializeApp(
          {
            apiKey: cfg.apiKey,
            projectId: cfg.projectId,
            messagingSenderId: cfg.messagingSenderId,
            appId: cfg.appId,
          },
          pushAppName
        ) ||
        getApp();
      const messaging = getMessaging(pushApp);
      const fcmToken = await getToken(messaging, {
        vapidKey: cfg.vapidKey,
        serviceWorkerRegistration: registration,
      });
      if (fcmToken && !collectedTokens.includes(fcmToken)) {
        collectedTokens.push(fcmToken);
      }
    } catch (err) {
      lastPushErr = err instanceof Error ? err.message : String(err);
    }
  }

  // 2. Standard PushManager Web Push fallback if FCM config is incomplete
  if (collectedTokens.length === 0 && 'PushManager' in window && registration && cfg.vapidKey) {
    try {
      const keyBytes = urlBase64ToUint8Array(cfg.vapidKey);
      let existingSub = await registration.pushManager.getSubscription();
      if (
        existingSub &&
        !sameApplicationServerKey(existingSub.options?.applicationServerKey, keyBytes)
      ) {
        await existingSub.unsubscribe().catch(() => {});
        existingSub = null;
      }
      if (!existingSub) {
        existingSub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes as BufferSource,
        });
      }
      if (existingSub) {
        const jsonStr = JSON.stringify(existingSub.toJSON());
        if (jsonStr && jsonStr.length <= 1500) {
          collectedTokens.push(jsonStr);
        }
      }
    } catch (err) {
      if (!lastPushErr) {
        lastPushErr = err instanceof Error ? err.message : String(err);
      }
    }
  }

  if (collectedTokens.length === 0) {
    const reason = !cfg.vapidKey
      ? 'Missing FCM VAPID public key in Settings -> Push Notification or Vite env.'
      : lastPushErr || 'Check FCM configuration (apiKey, projectId, messagingSenderId, appId, vapidKey).';
    return {
      ok: false,
      permission,
      tokensCount: 0,
      error: `FCM Push token could not be generated (${reason}).`,
    };
  }

  try {
    localStorage.setItem('provati_last_push_tokens', JSON.stringify(collectedTokens));
  } catch {
    // ignore storage quota
  }

  // Persist directly to Firestore (`users/{uid}`, `device_tokens`, `students`, `teachers`)
  if (auth?.currentUser && db) {
    const nowIso = new Date().toISOString();
    const safeTokens = collectedTokens.slice(0, 3);
    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      pushTokens: arrayUnion(...safeTokens),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    for (const tok of safeTokens) {
      const tokHash = Array.from(tok.slice(0, 24)).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
      const tokenDocId = `fcm_${auth.currentUser.uid}_${tokHash}`.slice(0, 120);
      await setDoc(doc(db, 'device_tokens', tokenDocId), {
        uid: auth.currentUser.uid,
        role: user.role || 'student',
        token: tok.slice(0, 990),
        platform: 'web',
        deviceLabel: (typeof navigator !== 'undefined' ? navigator.userAgent : 'Web').slice(0, 110),
        active: true,
        updatedAt: nowIso,
      }).catch(() => {});
    }

    const targetStudentId = studentId || user.linkedStudentId || user.linkedStudentIds?.[0];
    if (targetStudentId) {
      await updateDoc(doc(db, 'students', targetStudentId), {
        pushTokens: arrayUnion(...safeTokens),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    const targetTeacherId = teacherId || user.linkedTeacherId;
    if (targetTeacherId) {
      await updateDoc(doc(db, 'teachers', targetTeacherId), {
        pushTokens: arrayUnion(...safeTokens),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }

  return { ok: true, permission, tokensCount: collectedTokens.length };
}

export function subscribeForegroundFcmMessages(
  settings: SchoolSettings | undefined,
  onPayload: (payload: MessagePayload) => void
): () => void {
  if (typeof window === 'undefined' || !('Notification' in window)) return () => {};
  const cfg = resolveFcmClientConfig(settings);
  if (!cfg.apiKey || !cfg.projectId || !cfg.messagingSenderId || !cfg.appId) {
    return () => {};
  }
  try {
    const pushAppName = 'school_push_client';
    const existingApps = getApps();
    const pushApp =
      existingApps.find((a) => a.name === pushAppName) ||
      initializeApp(
        {
          apiKey: cfg.apiKey,
          projectId: cfg.projectId,
          messagingSenderId: cfg.messagingSenderId,
          appId: cfg.appId,
        },
        pushAppName
      ) ||
      getApp();
    const messaging = getMessaging(pushApp);
    return onMessage(messaging, onPayload);
  } catch {
    return () => {};
  }
}

export async function unregisterPushTokenOnLogout(options: {
  user?: Pick<UserAccount, 'uid' | 'linkedStudentId' | 'linkedStudentIds' | 'linkedTeacherId'> | null;
}): Promise<void> {
  let storedTokens: string[] = [];
  try {
    const raw = localStorage.getItem('provati_last_push_tokens');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) storedTokens = parsed.map((t) => String(t || '')).filter(Boolean);
    }
    localStorage.removeItem('provati_last_push_tokens');
  } catch {
    storedTokens = [];
  }

  if (storedTokens.length === 0) return;

  if (auth?.currentUser && db) {
    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      pushTokens: arrayRemove(...storedTokens),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    const stuId = options.user?.linkedStudentId || options.user?.linkedStudentIds?.[0];
    if (stuId) {
      await updateDoc(doc(db, 'students', stuId), {
        pushTokens: arrayRemove(...storedTokens),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    if (options.user?.linkedTeacherId) {
      await updateDoc(doc(db, 'teachers', options.user.linkedTeacherId), {
        pushTokens: arrayRemove(...storedTokens),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }
}

export interface MultiChannelDispatchParams {
  settings: SchoolSettings;
  targetType: 'student' | 'teacher' | 'head_teacher' | 'all_staff' | 'all_students' | 'broadcast';
  studentId?: string;
  teacherId?: string;
  psid?: string;
  recipientName?: string;
  recipientPhone?: string;
  titleBn?: string;
  messageBn: string;
  url?: string;
  audience?: 'All' | 'Teachers' | 'Students' | 'Guardians';
  targetClass?: string;
  moduleType?: string;
  subject?: string;
  studentCode?: string;
  studentName?: string;
  guardianName?: string;
  sentByName?: string;
  sentByRole?: string;
  tag?: string;
  skipCentralAlert?: boolean;
  centralMessageType?: MessageTypePolicyKey;
  centralCategory?: MessengerCategory;
  eventId?: string;
  eventTime?: string;
  titleEn?: string;
  messageEn?: string;
}

export type DeliveryChannelStatus = 'None' | 'Pending' | 'Sent' | 'Failed';

export function resolveQueueChannelFromFlags(flags: {
  messenger?: boolean;
  push?: boolean;
}): NotificationQueueItem['channel'] {
  const ms = Boolean(flags.messenger);
  const pu = Boolean(flags.push);
  if (ms && pu) return 'Both';
  if (ms) return 'Messenger';
  return 'Push';
}

export function buildInitialQueueState(settings: SchoolSettings | undefined): {
  channel: NotificationQueueItem['channel'];
  status: NotificationQueueItem['status'];
  messengerStatus: DeliveryChannelStatus;
  pushStatus: DeliveryChannelStatus;
  errorReason: string;
} {
  const msOn = Boolean(settings?.messengerEnabled);
  const puOn = settings?.pushEnabled !== false;
  const channel = resolveQueueChannelFromFlags({
    messenger: msOn,
    push: puOn,
  });
  return {
    channel,
    status: 'Sent',
    messengerStatus: msOn ? 'Pending' : 'None',
    pushStatus: puOn ? 'Sent' : 'None',
    errorReason: '',
  };
}

export async function dispatchMultiChannelNotification(
  params: MultiChannelDispatchParams
): Promise<{
  messengerSent?: boolean;
  pushSent?: boolean;
  messengerStatus?: DeliveryChannelStatus;
  pushStatus?: DeliveryChannelStatus;
  error?: string;
}> {
  const { settings } = params;

  if (!params.skipCentralAlert) {
    const inferred = inferCentralMetaFromMultiChannel(params);
    const msgTypeCfg = settings.notificationPolicy?.messageTypes?.[inferred.messageType];
    if (msgTypeCfg?.enabled !== false) {
      await triggerCentralNotificationInFirestore({
        actorUid: auth?.currentUser?.uid,
        actorName: params.sentByName || settings.nameBn || 'School System',
        actorRole: params.sentByRole || 'staff',
        settings,
        messageType: inferred.messageType,
        category: inferred.category,
        studentId: params.studentId,
        targetRole: params.targetType === 'head_teacher' ? 'head_teacher' : undefined,
        recipientName: params.recipientName,
        titleBn: params.titleBn || inferred.defaultTitleBn,
        titleEn: params.titleEn || inferred.defaultTitleEn,
        messageBn: params.messageBn,
        messageEn: params.messageEn || params.messageBn,
        eventId: params.eventId,
        eventTime: params.eventTime || new Date().toISOString(),
        showPopup: msgTypeCfg?.showPopup,
        pushEnabled:
          msgTypeCfg?.pushEnabled !== undefined
            ? msgTypeCfg.pushEnabled
            : settings.pushEnabled !== false,
      });
    }
  }

  return {
    pushSent: settings.pushEnabled !== false,
    pushStatus: settings.pushEnabled !== false ? 'Sent' : 'None',
    messengerStatus: settings.messengerEnabled ? 'Pending' : 'None',
  };
}

const KNOWN_ROLE_CODES = new Set([
  'super_admin',
  'school_admin',
  'head_teacher',
  'teacher',
  'staff',
  'accountant',
  'receptionist',
  'parent',
  'scanner',
  'student',
]);

function findMatchingTeacherProfile(
  senderUid: string | undefined,
  senderName: string | undefined,
  teachers: TeacherPrivateRecord[] | undefined,
  linkedTeacherId?: string
): TeacherPrivateRecord | undefined {
  if (!teachers || teachers.length === 0) return undefined;
  const uid = (senderUid || '').trim();
  if (linkedTeacherId) {
    const byLink = teachers.find((t) => t.id === linkedTeacherId);
    if (byLink) return byLink;
  }
  if (uid) {
    const byUid = teachers.find(
      (t) =>
        (t.ownerUid && t.ownerUid === uid) ||
        t.id === uid ||
        (t.portalUserId && (t.portalUserId === uid || `portal_${t.portalUserId}` === uid))
    );
    if (byUid) return byUid;
  }
  const cleanName = (senderName || '').trim().toLowerCase();
  if (cleanName) {
    return teachers.find(
      (t) =>
        (t.nameBn && t.nameBn.trim().toLowerCase() === cleanName) ||
        (t.nameEn && t.nameEn.trim().toLowerCase() === cleanName) ||
        (t.portalUserId && t.portalUserId.trim().toLowerCase() === cleanName) ||
        (t.teacherCode && t.teacherCode.trim().toLowerCase() === cleanName)
    );
  }
  return undefined;
}

export function buildActorSenderProfile(options: {
  user: Pick<UserAccount, 'uid' | 'userId' | 'displayName' | 'role' | 'linkedTeacherId'>;
  teachers?: TeacherPrivateRecord[];
  lang: Language;
}): { senderName: string; senderRole: string } {
  const { user, teachers, lang } = options;
  const profile = findMatchingTeacherProfile(
    user.uid,
    user.displayName,
    teachers,
    user.linkedTeacherId
  );
  const nameRaw =
    (lang === 'bn' ? profile?.nameBn || profile?.nameEn : profile?.nameEn || profile?.nameBn) ||
    user.displayName ||
    'Teacher';
  const designationRaw =
    (lang === 'bn'
      ? profile?.designationBn || profile?.designationEn
      : profile?.designationEn || profile?.designationBn) ||
    getCategoryLabel(profile?.roleType || user.role, lang) ||
    user.role ||
    'teacher';

  return {
    senderName: nameRaw.trim().slice(0, 160) || 'Teacher',
    senderRole: designationRaw.trim().slice(0, 60) || 'teacher',
  };
}

export function resolveSenderProfileDisplay(options: {
  msg: Pick<SchoolMessage, 'senderUid' | 'senderName' | 'senderRole'>;
  teachers?: TeacherPrivateRecord[];
  user?: Pick<UserAccount, 'uid' | 'displayName' | 'role' | 'linkedTeacherId'> | null;
  lang: Language;
}): { name: string; designation: string } {
  const { msg, teachers, user, lang } = options;
  const isCurrentSender = Boolean(user && msg.senderUid && user.uid === msg.senderUid);
  const matched = findMatchingTeacherProfile(
    msg.senderUid,
    msg.senderName,
    teachers,
    isCurrentSender ? user?.linkedTeacherId : undefined
  );

  const name = (
    (lang === 'bn' ? matched?.nameBn || matched?.nameEn : matched?.nameEn || matched?.nameBn) ||
    (isCurrentSender ? user?.displayName : undefined) ||
    msg.senderName ||
    (lang === 'bn' ? 'প্রশাসন' : 'Administration')
  ).trim();

  const rawRole = (msg.senderRole || '').trim();
  const profileDesig = (
    lang === 'bn'
      ? matched?.designationBn || matched?.designationEn
      : matched?.designationEn || matched?.designationBn
  )?.trim();

  let designation = profileDesig || '';
  if (!designation) {
    if (matched?.roleType) {
      designation = getCategoryLabel(matched.roleType, lang);
    } else if (KNOWN_ROLE_CODES.has(rawRole)) {
      designation =
        rawRole === 'student'
          ? lang === 'bn'
            ? 'শিক্ষার্থী (Student)'
            : 'Student'
          : getCategoryLabel(rawRole, lang);
    } else if (rawRole) {
      designation = rawRole;
    } else if (isCurrentSender && user?.role) {
      designation = getCategoryLabel(user.role, lang);
    }
  }

  return { name, designation };
}

export function formatMessageDateTime(
  msg: Pick<SchoolMessage, 'id' | 'createdAt'>,
  lang: Language
): string {
  const raw = msg.createdAt as
    | { seconds?: number; _seconds?: number; toMillis?: () => number; toDate?: () => Date }
    | string
    | number
    | undefined;

  let dt: Date | null = null;
  let hasTime = true;

  if (raw && typeof raw === 'object') {
    if (typeof raw.toDate === 'function') dt = raw.toDate();
    else if (typeof raw.toMillis === 'function') dt = new Date(raw.toMillis());
    else if (typeof raw.seconds === 'number') dt = new Date(raw.seconds * 1000);
    else if (typeof raw._seconds === 'number') dt = new Date(raw._seconds * 1000);
  } else if (typeof raw === 'string' || typeof raw === 'number') {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) dt = d;
  }

  if (!dt || Number.isNaN(dt.getTime())) {
    const tsMatch = String(msg.id || '').match(/(\d{12,15})/);
    if (tsMatch) {
      const d = new Date(Number(tsMatch[1]));
      if (!Number.isNaN(d.getTime())) dt = d;
    }
  }

  if (!dt || Number.isNaN(dt.getTime())) {
    const ymdMatch = String(msg.id || '').match(/(\d{4}-\d{2}-\d{2})/);
    if (ymdMatch) {
      const d = new Date(`${ymdMatch[1]}T00:00:00`);
      if (!Number.isNaN(d.getTime())) {
        dt = d;
        hasTime = false;
      }
    }
  }

  if (!dt || Number.isNaN(dt.getTime())) return '';

  const locale = lang === 'bn' ? 'bn-BD' : 'en-GB';
  const datePart = dt.toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  if (!hasTime) return datePart;
  const timePart = dt.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart}, ${timePart}`;
}

export async function getActiveBearerToken(): Promise<string> {
  if (auth?.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return '';
    }
  }
  return '';
}

export async function linkGuardianMessengerInFirestore(params: {
  psid: string;
  guardianName?: string;
  studentIds: string[];
  studentNames: string[];
  consent: boolean;
  status: 'active' | 'disconnected' | 'blocked';
}): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'Firestore not initialized' };
  const psid = params.psid.trim();
  if (!psid) return { ok: false, error: 'PSID required' };
  const nowIso = new Date().toISOString();
  const payload: Omit<GuardianMessengerRecord, 'id'> = {
    psid,
    guardianName: (params.guardianName || '').slice(0, 160),
    studentIds: params.studentIds.slice(0, 20),
    studentNames: params.studentNames.slice(0, 20),
    consent: Boolean(params.consent),
    status: params.status,
    linkedSource: 'admin_panel',
    updatedAt: nowIso,
    createdAt: nowIso,
  };
  await setDoc(doc(db, 'guardian_messenger', psid), payload, { merge: true });
  return { ok: true };
}

export async function triggerCentralNotificationAlert(params: {
  messageType: string;
  category: string;
  studentId?: string;
  targetUid?: string;
  targetRole?: string;
  recipientName?: string;
  titleBn: string;
  titleEn?: string;
  messageBn: string;
  messageEn?: string;
  eventId?: string;
  eventTime?: string;
  showPopup?: boolean;
  pushEnabled?: boolean;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  return triggerCentralNotificationInFirestore({
    actorUid: auth?.currentUser?.uid,
    actorName: auth?.currentUser?.displayName || 'School System',
    messageType: params.messageType,
    category: params.category,
    studentId: params.studentId,
    targetUid: params.targetUid,
    targetRole: params.targetRole,
    recipientName: params.recipientName,
    titleBn: params.titleBn,
    titleEn: params.titleEn,
    messageBn: params.messageBn,
    messageEn: params.messageEn,
    eventId: params.eventId,
    eventTime: params.eventTime,
    showPopup: params.showPopup,
    pushEnabled: params.pushEnabled,
  });
}

function inferCentralMetaFromMultiChannel(params: MultiChannelDispatchParams): {
  messageType: MessageTypePolicyKey;
  category: MessengerCategory;
  defaultTitleBn: string;
  defaultTitleEn: string;
} {
  if (params.centralMessageType && params.centralCategory) {
    return {
      messageType: params.centralMessageType,
      category: params.centralCategory,
      defaultTitleBn: params.titleBn || 'স্কুল এলার্ট',
      defaultTitleEn: params.titleEn || 'School Alert',
    };
  }
  const mod = (params.moduleType || '').toLowerCase();
  const title = (params.titleBn || '').toLowerCase();
  if (mod.includes('fee') || title.includes('ফি') || title.includes('বেতন')) {
    return {
      messageType: 'fee_update',
      category: 'fees',
      defaultTitleBn: 'ফি ও পেমেন্ট আপডেট',
      defaultTitleEn: 'Fee & Payment Update',
    };
  }
  if (mod.includes('exam') || mod.includes('result') || title.includes('ফলাফল')) {
    return {
      messageType: 'exam_result',
      category: 'results',
      defaultTitleBn: 'পরীক্ষার ফলাফল প্রকাশ',
      defaultTitleEn: 'Examination Result Published',
    };
  }
  if (title.includes('প্রধান শিক্ষক') || params.targetType === 'head_teacher') {
    return {
      messageType: 'class_absence_head',
      category: 'school_absence',
      defaultTitleBn: 'স্কুল/ক্লাস অনুপস্থিতি এলার্ট',
      defaultTitleEn: 'School/Class Absence Alert',
    };
  }
  if (title.includes('অনুপস্থিত')) {
    return {
      messageType: 'class_absence_guardian',
      category: 'class_absence',
      defaultTitleBn: 'ক্লাস অনুপস্থিতি এলার্ট',
      defaultTitleEn: 'Class Absence Alert',
    };
  }
  if (title.includes('বাড়ির কাজ') || title.includes('মূল্যায়ন')) {
    return {
      messageType: 'homework_incomplete',
      category: 'homework',
      defaultTitleBn: 'দৈনিক মূল্যায়ন ও বাড়ির কাজ',
      defaultTitleEn: 'Daily Evaluation & Homework',
    };
  }
  if (params.targetType === 'broadcast' || title.includes('নোটিশ')) {
    return {
      messageType: 'notice_alert',
      category: 'notice',
      defaultTitleBn: 'নতুন নোটিশ',
      defaultTitleEn: 'New Notice',
    };
  }
  return {
    messageType: 'direct_message',
    category: 'personal',
    defaultTitleBn: 'স্কুল বার্তা',
    defaultTitleEn: 'School Message',
  };
}
