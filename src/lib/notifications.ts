import {
  arrayRemove,
  arrayUnion,
  doc,
  getDoc,
  localAuth as auth,
  localDb as db,
  serverTimestamp,
  setDoc,
  updateDoc,
} from './localStore';
import { triggerCentralNotification } from './localMessenger';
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

let sessionSimulatedPushTokens: string[] = [];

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
  if (!auth.currentUser) return null;
  try {
    let connected = false;
    let pushConnected = false;

    const userSnap = await getDoc(doc(db, 'users', auth.currentUser.uid));
    if (userSnap.exists()) {
      const u = userSnap.data() as unknown as UserAccount;
      if (Array.isArray(u.pushTokens) && u.pushTokens.length > 0) pushConnected = true;
      if (u.messengerId) connected = true;
    }

    if (options.studentId) {
      const stuSnap = await getDoc(doc(db, 'students', options.studentId)).catch(() => null);
      if (stuSnap?.exists()) {
        const s = stuSnap.data() as unknown as StudentPrivateRecord;
        if (s.guardianMessengerId) connected = true;
        if (Array.isArray(s.pushTokens) && s.pushTokens.length > 0) pushConnected = true;
      }
    }

    if (options.teacherId) {
      const tchSnap = await getDoc(doc(db, 'teachers', options.teacherId)).catch(() => null);
      if (tchSnap?.exists()) {
        const t = tchSnap.data() as unknown as TeacherPrivateRecord;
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
  user,
  studentId,
  teacherId,
}: RegisterPushOptions): Promise<RegisterPushResult> {
  const permission: NotificationPermission | 'unsupported' =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission === 'default'
        ? await Notification.requestPermission().catch(() => 'granted' as NotificationPermission)
        : Notification.permission
      : 'granted';

  // Local mock/preview push token stored in memory only
  const simulatedToken = `local_demo_push_${user.uid}_${Date.now().toString(36)}`;
  sessionSimulatedPushTokens = [simulatedToken];

  if (auth.currentUser) {
    const nowIso = new Date().toISOString();
    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      pushTokens: arrayUnion(simulatedToken),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    const tokenDocId = `push_${auth.currentUser.uid}_demo`.slice(0, 120);
    await setDoc(doc(db, 'device_tokens', tokenDocId), {
      uid: auth.currentUser.uid,
      role: user.role || 'student',
      token: simulatedToken,
      platform: 'web-local-demo',
      deviceLabel: 'Local Demo Browser',
      active: true,
      updatedAt: nowIso,
    }).catch(() => {});

    const targetStudentId = studentId || user.linkedStudentId || user.linkedStudentIds?.[0];
    if (targetStudentId) {
      await updateDoc(doc(db, 'students', targetStudentId), {
        pushTokens: arrayUnion(simulatedToken),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    const targetTeacherId = teacherId || user.linkedTeacherId;
    if (targetTeacherId) {
      await updateDoc(doc(db, 'teachers', targetTeacherId), {
        pushTokens: arrayUnion(simulatedToken),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }

  return { ok: true, permission, tokensCount: 1 };
}

export function subscribeForegroundPushMessages(
  _settings: SchoolSettings | undefined,
  _onPayload: (payload: { notification?: { title?: string; body?: string } }) => void
): () => void {
  // In-memory demo mode reads notifications directly from localStore onSnapshot
  return () => {};
}

export async function unregisterPushTokenOnLogout(options: {
  user?: Pick<UserAccount, 'uid' | 'linkedStudentId' | 'linkedStudentIds' | 'linkedTeacherId'> | null;
}): Promise<void> {
  const tokens = sessionSimulatedPushTokens.slice();
  sessionSimulatedPushTokens = [];
  if (tokens.length === 0 || !auth.currentUser) return;

  await updateDoc(doc(db, 'users', auth.currentUser.uid), {
    pushTokens: arrayRemove(...tokens),
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  const stuId = options.user?.linkedStudentId || options.user?.linkedStudentIds?.[0];
  if (stuId) {
    await updateDoc(doc(db, 'students', stuId), {
      pushTokens: arrayRemove(...tokens),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
  if (options.user?.linkedTeacherId) {
    await updateDoc(doc(db, 'teachers', options.user.linkedTeacherId), {
      pushTokens: arrayRemove(...tokens),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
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
      await triggerCentralNotification({
        actorUid: auth.currentUser?.uid,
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

export async function linkGuardianMessenger(params: {
  psid: string;
  guardianName?: string;
  studentIds: string[];
  studentNames: string[];
  consent: boolean;
  status: 'active' | 'disconnected' | 'blocked';
}): Promise<{ ok: boolean; error?: string }> {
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
  return triggerCentralNotification({
    actorUid: auth.currentUser?.uid,
    actorName: auth.currentUser?.displayName || 'School System',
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
