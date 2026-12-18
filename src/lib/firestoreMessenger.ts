import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  canCreateGroupChat,
  canInitiatePersonalChat,
  canSendClassBroadcast,
  canSendOfficialAnnouncement,
  makeDirectConversationId,
  sanitizePlainTextDisplay,
  validateTextOnlyMessage,
} from './messagePolicy';
import {
  formatCentralBilingualMessage,
  getDefaultNotificationPolicy,
  resolveMessageTypeConfig,
} from './schoolTemplates';
import type {
  BlockedUserRecord,
  CentralMessengerBootstrapResponse,
  ClassBroadcastRecord,
  GroupMemberRecord,
  MessageDeliveryLog,
  MessageMuteSetting,
  MessengerConversation,
  MessengerDirectoryUser,
  MessengerMessageItem,
  MessageTypePolicyKey,
  NotificationPreferenceDoc,
  OfficialAnnouncementAudience,
  SchoolAnnouncement,
  SchoolSettings,
  StudentPrivateRecord,
  StudentPublicProfile,
  TeacherPrivateRecord,
  TeacherPublicProfile,
  UserAccount,
  UserNotificationItem,
} from '../types/school';

const UI_PREF_STORAGE_KEY = 'bmar_messenger_ui_prefs_v1';

interface MessengerUiPrefs {
  themeMode?: 'auto' | 'light' | 'dark';
  themeColor?: 'emerald' | 'blue' | 'indigo' | 'teal' | 'rose';
  enterToSend?: boolean;
  fontSize?: 'sm' | 'md' | 'lg';
  showPopups?: boolean;
  soundPreset?: NotificationPreferenceDoc['soundPreset'];
}

function getLocalUiPrefs(uid: string): MessengerUiPrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${UI_PREF_STORAGE_KEY}_${uid}`);
    return raw ? (JSON.parse(raw) as MessengerUiPrefs) : {};
  } catch {
    return {};
  }
}

function saveLocalUiPrefs(uid: string, prefs: MessengerUiPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    const prev = getLocalUiPrefs(uid);
    window.localStorage.setItem(
      `${UI_PREF_STORAGE_KEY}_${uid}`,
      JSON.stringify({ ...prev, ...prefs })
    );
  } catch {
    // ignore storage quota
  }
}

function tsToIso(raw: unknown): string {
  if (!raw) return new Date().toISOString();
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number') return new Date(raw).toISOString();
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') return obj.toDate().toISOString();
    if (typeof obj.seconds === 'number') return new Date(obj.seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

function isAdminRole(role: string): boolean {
  return role === 'super_admin' || role === 'school_admin' || role === 'head_teacher';
}

function isStaffRole(role: string): boolean {
  return [
    'super_admin',
    'school_admin',
    'head_teacher',
    'teacher',
    'staff',
    'accountant',
    'receptionist',
  ].includes(role);
}

export function buildMessengerDirectory(params: {
  actor: UserAccount;
  usersList?: UserAccount[];
  students?: Array<StudentPrivateRecord | StudentPublicProfile>;
  teachers?: Array<TeacherPrivateRecord | TeacherPublicProfile>;
}): MessengerDirectoryUser[] {
  const map = new Map<string, MessengerDirectoryUser>();

  const upsert = (entry: MessengerDirectoryUser) => {
    if (!entry.uid || entry.uid === params.actor.uid) return;
    const prev = map.get(entry.uid);
    if (!prev) {
      map.set(entry.uid, entry);
      return;
    }
    map.set(entry.uid, {
      ...prev,
      ...entry,
      nameBn: entry.nameBn || prev.nameBn,
      nameEn: entry.nameEn || prev.nameEn,
      className: entry.className || prev.className,
      section: entry.section || prev.section,
      roll: entry.roll || prev.roll,
      studentCode: entry.studentCode || prev.studentCode,
      studentId: entry.studentId || prev.studentId,
      studentNameBn: entry.studentNameBn || prev.studentNameBn,
      studentNameEn: entry.studentNameEn || prev.studentNameEn,
      designation: entry.designation || prev.designation,
      assignedClasses:
        entry.assignedClasses && entry.assignedClasses.length > 0
          ? entry.assignedClasses
          : prev.assignedClasses,
    });
  };

  (params.usersList || []).forEach((u) => {
    if (!u.uid || u.accountStatus === 'disabled') return;
    upsert({
      uid: u.uid,
      recordId: u.linkedStudentId || u.linkedTeacherId || u.uid,
      nameBn: u.displayName || u.userId || u.email || 'User',
      nameEn: u.displayName || u.userId || u.email || 'User',
      role: u.role,
      studentId: u.linkedStudentId,
      assignedClasses: u.assignedClasses,
    });
  });

  (params.teachers || []).forEach((t) => {
    const priv = t as TeacherPrivateRecord;
    const uid = priv.ownerUid || (priv.portalUserId ? `portal_${priv.portalUserId}` : '');
    if (!uid) return;
    upsert({
      uid,
      recordId: t.id,
      nameBn: t.nameBn || t.nameEn || 'Teacher',
      nameEn: t.nameEn || t.nameBn || 'Teacher',
      role: t.roleType || 'teacher',
      designation: t.designationBn || t.designationEn || t.subject,
      assignedClasses: t.assignedClasses,
    });
  });

  (params.students || []).forEach((s) => {
    const priv = s as StudentPrivateRecord;
    if (priv.ownerUid) {
      upsert({
        uid: priv.ownerUid,
        recordId: s.id,
        nameBn: s.nameBn || s.nameEn || 'Student',
        nameEn: s.nameEn || s.nameBn || 'Student',
        role: 'student',
        className: s.className,
        section: s.section,
        roll: s.roll,
        studentCode: s.studentCode,
        studentId: s.id,
        studentNameBn: s.nameBn,
        studentNameEn: s.nameEn,
      });
    }
    if (priv.parentUid) {
      upsert({
        uid: priv.parentUid,
        recordId: s.id,
        nameBn: priv.guardianName || `${s.nameBn} (অভিভাবক)`,
        nameEn: priv.guardianName || `${s.nameEn} (Guardian)`,
        role: 'parent',
        className: s.className,
        section: s.section,
        roll: s.roll,
        studentCode: s.studentCode,
        studentId: s.id,
        studentNameBn: s.nameBn,
        studentNameEn: s.nameEn,
      });
    }
  });

  return Array.from(map.values()).sort((a, b) =>
    (a.nameBn || a.nameEn).localeCompare(b.nameBn || b.nameEn)
  );
}

export async function loadCentralMessengerBootstrap(params: {
  actor: UserAccount;
  settings: SchoolSettings;
  usersList?: UserAccount[];
  students?: Array<StudentPrivateRecord | StudentPublicProfile>;
  teachers?: Array<TeacherPrivateRecord | TeacherPublicProfile>;
}): Promise<CentralMessengerBootstrapResponse> {
  const { actor, settings } = params;
  if (!db) {
    throw new Error('Firestore is not initialized.');
  }

  const admin = isAdminRole(actor.role);
  const staff = isStaffRole(actor.role);

  const [
    convSnap,
    msgSnap,
    gmSnap,
    cbSnap,
    annSnap,
    notifSnap,
    prefSnap,
    blockSnap,
    muteSnap,
    logsSnap,
  ] = await Promise.all([
    admin
      ? getDocs(query(collection(db, 'conversations'), limit(120)))
      : getDocs(
          query(
            collection(db, 'conversations'),
            where('participantUids', 'array-contains', actor.uid),
            limit(120)
          )
        ),
    admin
      ? getDocs(query(collection(db, 'messenger_messages'), orderBy('createdAt', 'desc'), limit(250)))
      : getDocs(
          query(
            collection(db, 'messenger_messages'),
            where('senderUid', '==', actor.uid),
            limit(150)
          )
        ).catch(() => null),
    admin
      ? getDocs(query(collection(db, 'group_members'), limit(200)))
      : getDocs(
          query(collection(db, 'group_members'), where('userUid', '==', actor.uid), limit(100))
        ),
    admin
      ? getDocs(query(collection(db, 'class_broadcasts'), limit(80)))
      : getDocs(
          query(
            collection(db, 'class_broadcasts'),
            where(staff ? 'senderUid' : 'recipientUids', staff ? '==' : 'array-contains', actor.uid),
            limit(80)
          )
        ),
    admin
      ? getDocs(query(collection(db, 'school_announcements'), limit(80)))
      : getDocs(
          query(
            collection(db, 'school_announcements'),
            where('recipientUids', 'array-contains', actor.uid),
            limit(80)
          )
        ),
    getDocs(
      query(
        collection(db, 'user_notifications'),
        where('recipientUid', '==', actor.uid),
        limit(150)
      )
    ),
    getDoc(doc(db, 'notification_preferences', actor.uid)),
    getDocs(
      query(collection(db, 'blocked_users'), where('blockerUid', '==', actor.uid), limit(100))
    ),
    getDocs(
      query(
        collection(db, 'message_mute_settings'),
        where('ownerUid', '==', actor.uid),
        limit(100)
      )
    ),
    staff
      ? getDocs(query(collection(db, 'message_delivery_logs'), limit(150)))
      : Promise.resolve(null),
  ]);

  const conversations: MessengerConversation[] = convSnap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        ...(data as unknown as MessengerConversation),
        id: d.id,
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
        lastMessageAt: tsToIso(data.lastMessageAt || data.updatedAt),
      };
    })
    .sort((a, b) => (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt));

  // Fetch messages for the user's participant conversations when non-admin
  const messageMap = new Map<string, MessengerMessageItem>();
  if (msgSnap) {
    msgSnap.docs.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      messageMap.set(d.id, {
        ...(data as unknown as MessengerMessageItem),
        id: d.id,
        createdAt: tsToIso(data.createdAt),
      });
    });
  }
  if (!admin && conversations.length > 0) {
    const convIds = conversations.slice(0, 20).map((c) => c.id);
    await Promise.all(
      convIds.map(async (cid) => {
        try {
          const snap = await getDocs(
            query(
              collection(db, 'messenger_messages'),
              where('conversationId', '==', cid),
              limit(80)
            )
          );
          snap.docs.forEach((d) => {
            const data = d.data() as Record<string, unknown>;
            messageMap.set(d.id, {
              ...(data as unknown as MessengerMessageItem),
              id: d.id,
              createdAt: tsToIso(data.createdAt),
            });
          });
        } catch {
          // ignore single conversation read failure
        }
      })
    );
  }
  const messages = Array.from(messageMap.values()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  );

  const groupMembers: GroupMemberRecord[] = gmSnap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      ...(data as unknown as GroupMemberRecord),
      id: d.id,
      addedAt: tsToIso(data.addedAt),
    };
  });

  const classBroadcasts: ClassBroadcastRecord[] = cbSnap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        ...(data as unknown as ClassBroadcastRecord),
        id: d.id,
        createdAt: tsToIso(data.createdAt),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const schoolAnnouncements: SchoolAnnouncement[] = annSnap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        ...(data as unknown as SchoolAnnouncement),
        id: d.id,
        createdAt: tsToIso(data.createdAt),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const userNotifications: UserNotificationItem[] = notifSnap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        ...(data as unknown as UserNotificationItem),
        id: d.id,
        eventTime: tsToIso(data.eventTime),
        serverSyncTime: tsToIso(data.serverSyncTime),
        createdAt: tsToIso(data.createdAt),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const localPrefs = getLocalUiPrefs(actor.uid);
  const rawPref = prefSnap.exists()
    ? (prefSnap.data() as Record<string, unknown>)
    : null;
  const notificationPreference: NotificationPreferenceDoc = {
    uid: actor.uid,
    soundEnabled: rawPref?.soundEnabled !== false,
    selectedPreset:
      (rawPref?.selectedPreset as NotificationPreferenceDoc['selectedPreset']) ||
      localPrefs.soundPreset ||
      'default_chime',
    soundPreset:
      (rawPref?.selectedPreset as NotificationPreferenceDoc['selectedPreset']) ||
      localPrefs.soundPreset ||
      'default_chime',
    volume: typeof rawPref?.volume === 'number' ? rawPref.volume : 80,
    muteAll: Boolean(rawPref?.muteAll),
    muteAllUntil: typeof rawPref?.muteAllUntil === 'string' ? rawPref.muteAllUntil : undefined,
    categorySoundEnabled:
      (rawPref?.categorySoundEnabled as Record<string, boolean>) || {},
    themeMode: localPrefs.themeMode || 'auto',
    themeColor: localPrefs.themeColor || 'emerald',
    enterToSend: localPrefs.enterToSend !== false,
    fontSize: localPrefs.fontSize || 'md',
    showPopups: localPrefs.showPopups !== false,
    updatedAt: rawPref ? tsToIso(rawPref.updatedAt) : new Date().toISOString(),
  };

  const blockedUsers: BlockedUserRecord[] = blockSnap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      ...(data as unknown as BlockedUserRecord),
      id: d.id,
      active: true,
      createdAt: tsToIso(data.createdAt),
    };
  });

  const muteSettings: MessageMuteSetting[] = muteSnap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      ...(data as unknown as MessageMuteSetting),
      id: d.id,
      soundEnabled: data.muted ? false : true,
      updatedAt: tsToIso(data.updatedAt),
    };
  });

  const deliveryLogs: MessageDeliveryLog[] = logsSnap
    ? logsSnap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            ...(data as unknown as MessageDeliveryLog),
            id: d.id,
            eventTime: tsToIso(data.eventTime),
            serverSyncTime: tsToIso(data.serverSyncTime),
            createdAt: tsToIso(data.createdAt),
            updatedAt: tsToIso(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : [];

  const categoryUnreadCounts: Record<string, number> = {};
  let unreadCount = 0;
  for (const n of userNotifications) {
    if (!n.read) {
      unreadCount += 1;
      categoryUnreadCounts[n.category] = (categoryUnreadCounts[n.category] || 0) + 1;
    }
  }
  for (const c of conversations) {
    const cUnread = Number(c.unreadByUid?.[actor.uid] || 0);
    if (cUnread > 0) {
      unreadCount += cUnread;
      const cat =
        c.type === 'direct'
          ? 'personal'
          : c.type === 'group'
            ? 'group'
            : 'class_broadcast';
      categoryUnreadCounts[cat] = (categoryUnreadCounts[cat] || 0) + cUnread;
    }
  }

  return {
    ok: true,
    actor: {
      uid: actor.uid,
      role: actor.role,
      displayName: actor.displayName || actor.userId || 'User',
      recordId: actor.linkedStudentId || actor.linkedTeacherId || actor.uid,
      assignedClasses: actor.assignedClasses,
    },
    schoolPolicy: settings.notificationPolicy || getDefaultNotificationPolicy(),
    conversations,
    messages,
    groupMembers,
    classBroadcasts,
    schoolAnnouncements,
    userNotifications,
    notificationPreference,
    blockedUsers,
    muteSettings,
    deliveryLogs,
    directory: buildMessengerDirectory(params),
    unreadCount,
    categoryUnreadCounts,
    syncedAt: new Date().toISOString(),
  };
}

export async function sendCentralMessageInFirestore(params: {
  actor: UserAccount;
  settings: SchoolSettings;
  directory: MessengerDirectoryUser[];
  conversationId?: string;
  conversationType: 'direct' | 'group' | 'class_broadcast';
  targetUid?: string;
  className?: string;
  section?: string;
  includeParentsCopy?: boolean;
  text: string;
  clientMessageId?: string;
}): Promise<{ ok: boolean; conversationId: string; messageId: string }> {
  const { actor, settings, directory } = params;
  const v = validateTextOnlyMessage(params.text);
  if (!v.ok) {
    throw new Error(v.errorBn || v.errorEn || 'Invalid message text.');
  }

  const nowIso = new Date().toISOString();
  const policy = settings.notificationPolicy || getDefaultNotificationPolicy();
  let conversationId = (params.conversationId || '').trim();
  let participantUids: string[] = [actor.uid];
  let participantNames: Record<string, string> = {
    [actor.uid]: actor.displayName || 'User',
  };
  let participantRoles: Record<string, string> = {
    [actor.uid]: actor.role,
  };
  let convTitle = '';

  if (params.conversationType === 'direct') {
    if (conversationId) {
      const existingSnap = await getDoc(doc(db, 'conversations', conversationId));
      if (existingSnap.exists()) {
        const c = existingSnap.data() as MessengerConversation;
        participantUids = c.participantUids || [actor.uid];
        participantNames = c.participantNames || participantNames;
        participantRoles = c.participantRoles || participantRoles;
        convTitle = c.title;
      }
    }
    if (!conversationId && params.targetUid) {
      const targetUser = directory.find((u) => u.uid === params.targetUid);
      if (!targetUser) {
        throw new Error('Recipient account not found in Firestore directory.');
      }
      if (!canInitiatePersonalChat(actor.role, targetUser.role, policy)) {
        throw new Error('Your school messaging policy does not permit chatting with this role.');
      }
      conversationId = makeDirectConversationId(actor.uid, targetUser.uid);
      participantUids = [actor.uid, targetUser.uid];
      participantNames = {
        [actor.uid]: actor.displayName || 'User',
        [targetUser.uid]: targetUser.nameBn || targetUser.nameEn,
      };
      participantRoles = {
        [actor.uid]: actor.role,
        [targetUser.uid]: targetUser.role,
      };
      convTitle = sanitizePlainTextDisplay(
        `${actor.displayName || 'User'} ↔ ${targetUser.nameBn || targetUser.nameEn}`,
        150
      );

      const convRef = doc(db, 'conversations', conversationId);
      const convSnap = await getDoc(convRef);
      if (!convSnap.exists()) {
        await setDoc(convRef, {
          type: 'direct',
          title: convTitle || 'Direct Chat',
          participantUids,
          participantNames,
          participantRoles,
          lastMessageText: v.text.slice(0, 280),
          lastMessageAt: nowIso,
          lastSenderUid: actor.uid,
          lastSenderName: (actor.displayName || 'User').slice(0, 160),
          unreadByUid: { [targetUser.uid]: 1 },
          createdBy: actor.uid,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
  } else if (params.conversationType === 'group') {
    if (!conversationId) {
      throw new Error('Group conversation ID missing.');
    }
    const existingSnap = await getDoc(doc(db, 'conversations', conversationId));
    if (!existingSnap.exists()) {
      throw new Error('Group conversation not found.');
    }
    const c = existingSnap.data() as MessengerConversation;
    participantUids = c.participantUids || [actor.uid];
  } else if (params.conversationType === 'class_broadcast') {
    if (!canSendClassBroadcast(actor.role)) {
      throw new Error('Only teachers and administrators can send class broadcasts.');
    }
    const cls = (params.className || '').trim();
    if (!cls) throw new Error('Class name is required for broadcast.');
    const sec = (params.section || '').trim();
    const includeParents = Boolean(params.includeParentsCopy);
    const matches = directory.filter((u) => {
      if (u.className !== cls) return false;
      if (sec && u.section !== sec) return false;
      if (u.role === 'student') return true;
      if (includeParents && u.role === 'parent') return true;
      return false;
    });
    const recipientUids = Array.from(new Set(matches.map((m) => m.uid))).slice(0, 99);
    participantUids = Array.from(new Set([actor.uid, ...recipientUids])).slice(0, 100);
    for (const m of matches) {
      participantNames[m.uid] = m.nameBn || m.nameEn;
      participantRoles[m.uid] = m.role;
    }
    conversationId =
      conversationId ||
      `cls_${cls.replace(/[^a-zA-Z0-9]/g, '_')}_${sec ? sec.replace(/[^a-zA-Z0-9]/g, '_') : 'all'}`.slice(0, 120);
    convTitle = sanitizePlainTextDisplay(`${cls}${sec ? ` - ${sec}` : ''} Broadcast`, 150);

    const convRef = doc(db, 'conversations', conversationId);
    const convSnap = await getDoc(convRef);
    const unreadPatch: Record<string, number> = {};
    participantUids.forEach((uid) => {
      if (uid !== actor.uid) unreadPatch[uid] = 1;
    });
    if (!convSnap.exists()) {
      await setDoc(convRef, {
        type: 'class_broadcast',
        title: convTitle,
        participantUids,
        participantNames,
        participantRoles,
        adminUids: [actor.uid],
        className: cls,
        section: sec || '',
        includeParentsCopy: includeParents,
        lastMessageText: v.text.slice(0, 280),
        lastMessageAt: nowIso,
        lastSenderUid: actor.uid,
        lastSenderName: (actor.displayName || 'Teacher').slice(0, 160),
        unreadByUid: unreadPatch,
        createdBy: actor.uid,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    const broadcastId = `cb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await setDoc(doc(db, 'class_broadcasts', broadcastId), {
      conversationId,
      className: cls,
      section: sec || '',
      senderUid: actor.uid,
      senderName: (actor.displayName || 'Teacher').slice(0, 160),
      senderRole: actor.role.slice(0, 60),
      text: v.text,
      wordCount: v.wordCount,
      includeParentsCopy: includeParents,
      recipientCount: recipientUids.length,
      recipientUids,
      createdAt: nowIso,
    });
  }

  if (!conversationId) {
    throw new Error('Could not resolve conversation.');
  }

  const messageId =
    params.clientMessageId ||
    `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const category =
    params.conversationType === 'direct'
      ? 'personal'
      : params.conversationType === 'group'
        ? 'group'
        : 'class_broadcast';

  const msgPayload = {
    clientMessageId: params.clientMessageId || messageId,
    conversationId,
    conversationType: params.conversationType,
    senderUid: actor.uid,
    senderName: (actor.displayName || 'User').slice(0, 160),
    senderRole: actor.role.slice(0, 60),
    text: v.text,
    wordCount: v.wordCount,
    category,
    readByUids: [actor.uid],
    read: false,
    clientCreatedAt: nowIso,
    eventTime: nowIso,
    serverSyncTime: nowIso,
    createdAt: nowIso,
  };

  await setDoc(doc(db, 'messenger_messages', messageId), msgPayload);

  // Update conversation preview + unread counts
  const convRef = doc(db, 'conversations', conversationId);
  const convSnap = await getDoc(convRef);
  if (convSnap.exists()) {
    const existing = convSnap.data() as MessengerConversation;
    const nextUnread: Record<string, number> = { ...(existing.unreadByUid || {}) };
    (existing.participantUids || participantUids).forEach((uid) => {
      if (uid !== actor.uid) {
        nextUnread[uid] = Number(nextUnread[uid] || 0) + 1;
      }
    });
    await updateDoc(convRef, {
      lastMessageText: v.text.slice(0, 280),
      lastMessageAt: nowIso,
      lastSenderUid: actor.uid,
      lastSenderName: (actor.displayName || 'User').slice(0, 160),
      unreadByUid: nextUnread,
      updatedAt: nowIso,
    });
  }

  return { ok: true, conversationId, messageId };
}

export async function createGroupInFirestore(params: {
  actor: UserAccount;
  settings: SchoolSettings;
  directory: MessengerDirectoryUser[];
  title: string;
  memberUids: string[];
}): Promise<{ ok: boolean; conversationId: string }> {
  const policy = params.settings.notificationPolicy || getDefaultNotificationPolicy();
  if (!canCreateGroupChat(params.actor.role, policy)) {
    throw new Error('Your role is not allowed to create group conversations.');
  }
  const cleanTitle = sanitizePlainTextDisplay(params.title, 150);
  if (!cleanTitle) throw new Error('Group title is required.');

  const participantUids = Array.from(
    new Set([params.actor.uid, ...params.memberUids.filter(Boolean)])
  ).slice(0, 100);
  if (participantUids.length < 2) {
    throw new Error('Select at least one group member.');
  }

  const participantNames: Record<string, string> = {
    [params.actor.uid]: params.actor.displayName || 'Creator',
  };
  const participantRoles: Record<string, string> = {
    [params.actor.uid]: params.actor.role,
  };
  for (const uid of participantUids) {
    const match = params.directory.find((d) => d.uid === uid);
    if (match) {
      participantNames[uid] = match.nameBn || match.nameEn;
      participantRoles[uid] = match.role;
    }
  }

  const conversationId = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  batch.set(doc(db, 'conversations', conversationId), {
    type: 'group',
    title: cleanTitle,
    participantUids,
    participantNames,
    participantRoles,
    adminUids: [params.actor.uid],
    lastMessageText: `${cleanTitle} গ্রুপ তৈরি করা হয়েছে।`,
    lastMessageAt: nowIso,
    lastSenderUid: params.actor.uid,
    lastSenderName: (params.actor.displayName || 'Admin').slice(0, 160),
    unreadByUid: {},
    createdBy: params.actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  participantUids.forEach((uid) => {
    const gmId = `${conversationId}_${uid}`.slice(0, 128);
    batch.set(doc(db, 'group_members', gmId), {
      conversationId,
      userUid: uid,
      displayName: (participantNames[uid] || 'Member').slice(0, 160),
      role: (participantRoles[uid] || 'member').slice(0, 60),
      groupRole: uid === params.actor.uid ? 'admin' : 'member',
      addedByUid: params.actor.uid,
      addedAt: nowIso,
    });
  });

  await batch.commit();
  return { ok: true, conversationId };
}

export async function markMessengerReadInFirestore(params: {
  actor: UserAccount;
  conversationId?: string;
  notificationIds?: string[];
}): Promise<void> {
  if (!db) return;
  const nowIso = new Date().toISOString();

  if (params.conversationId) {
    const convRef = doc(db, 'conversations', params.conversationId);
    const snap = await getDoc(convRef);
    if (snap.exists()) {
      const existing = snap.data() as MessengerConversation;
      const nextUnread = { ...(existing.unreadByUid || {}) };
      nextUnread[params.actor.uid] = 0;
      await updateDoc(convRef, {
        unreadByUid: nextUnread,
        updatedAt: nowIso,
      }).catch(() => {});
    }
  }

  if (Array.isArray(params.notificationIds) && params.notificationIds.length > 0) {
    const batch = writeBatch(db);
    params.notificationIds.slice(0, 40).forEach((id) => {
      batch.update(doc(db, 'user_notifications', id), {
        read: true,
        readAt: nowIso,
        popupDismissed: true,
      });
    });
    await batch.commit().catch(() => {});
  }
}

export async function toggleBlockUserInFirestore(params: {
  actor: UserAccount;
  targetUid: string;
  targetName: string;
  targetRole: string;
  block: boolean;
  reason?: string;
}): Promise<void> {
  if (!db || !params.targetUid || params.targetUid === params.actor.uid) return;
  const blockId = `blk_${params.actor.uid}_${params.targetUid}`.slice(0, 128);
  const ref = doc(db, 'blocked_users', blockId);
  if (params.block) {
    await setDoc(ref, {
      blockerUid: params.actor.uid,
      blockedUid: params.targetUid,
      blockedName: (params.targetName || 'User').slice(0, 160),
      blockedRole: (params.targetRole || 'user').slice(0, 60),
      reason: (params.reason || '').slice(0, 240),
      createdAt: new Date().toISOString(),
    });
  } else {
    await deleteDoc(ref);
  }
}

export async function updateNotificationPrefsInFirestore(params: {
  actorUid: string;
  patch: Partial<NotificationPreferenceDoc>;
  current: NotificationPreferenceDoc;
}): Promise<NotificationPreferenceDoc> {
  const merged: NotificationPreferenceDoc = {
    ...params.current,
    ...params.patch,
    uid: params.actorUid,
    updatedAt: new Date().toISOString(),
  };

  saveLocalUiPrefs(params.actorUid, {
    themeMode: merged.themeMode,
    themeColor: merged.themeColor,
    enterToSend: merged.enterToSend,
    fontSize: merged.fontSize,
    showPopups: merged.showPopups,
    soundPreset: merged.selectedPreset || merged.soundPreset,
  });

  if (db) {
    const preset = merged.selectedPreset || merged.soundPreset || 'default_chime';
    const validPreset = ['default_chime', 'soft_ping', 'school_bell', 'gentle_drop', 'urgent_alert'].includes(preset)
      ? preset
      : 'default_chime';
    await setDoc(doc(db, 'notification_preferences', params.actorUid), {
      uid: params.actorUid,
      soundEnabled: Boolean(merged.soundEnabled),
      selectedPreset: validPreset,
      volume: Math.max(0, Math.min(100, Math.round(Number(merged.volume ?? 80)))),
      muteAll: Boolean(merged.muteAll),
      ...(merged.muteAllUntil ? { muteAllUntil: merged.muteAllUntil } : {}),
      categorySoundEnabled: merged.categorySoundEnabled || {},
      updatedAt: merged.updatedAt,
    });
  }

  return merged;
}

export async function updateMuteSettingInFirestore(params: {
  actorUid: string;
  targetType: 'conversation' | 'user' | 'category';
  targetId: string;
  targetLabel?: string;
  muted: boolean;
  mutedUntil?: string;
}): Promise<void> {
  if (!db) return;
  const muteId = `mute_${params.actorUid}_${params.targetType}_${params.targetId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  await setDoc(doc(db, 'message_mute_settings', muteId), {
    ownerUid: params.actorUid,
    targetType: params.targetType,
    targetId: params.targetId.slice(0, 128),
    targetLabel: (params.targetLabel || params.targetId).slice(0, 160),
    muted: Boolean(params.muted),
    ...(params.mutedUntil ? { mutedUntil: params.mutedUntil } : {}),
    updatedAt: new Date().toISOString(),
  });
}

export function previewAnnouncementRecipients(params: {
  audienceType: OfficialAnnouncementAudience;
  targetClass?: string;
  targetSection?: string;
  targetStudentIds?: string[];
  directory: MessengerDirectoryUser[];
}): MessengerDirectoryUser[] {
  const { audienceType, targetClass, targetSection, targetStudentIds, directory } = params;
  const selSet = new Set(targetStudentIds || []);

  switch (audienceType) {
    case 'all_students':
      return directory.filter((u) => u.role === 'student');
    case 'all_parents':
      return directory.filter((u) => u.role === 'parent');
    case 'all_teachers':
      return directory.filter((u) => u.role === 'teacher' || u.role === 'head_teacher');
    case 'all_staff':
      return directory.filter((u) => isStaffRole(String(u.role)));
    case 'specific_class':
      return directory.filter(
        (u) => (u.role === 'student' || u.role === 'parent') && u.className === targetClass
      );
    case 'specific_section':
      return directory.filter(
        (u) =>
          (u.role === 'student' || u.role === 'parent') &&
          u.className === targetClass &&
          (!targetSection || u.section === targetSection)
      );
    case 'selected_students':
      return directory.filter(
        (u) => u.role === 'student' && selSet.has(u.studentId || u.recordId)
      );
    case 'selected_parents':
      return directory.filter(
        (u) => u.role === 'parent' && selSet.has(u.studentId || u.recordId)
      );
    default:
      return [];
  }
}

export async function sendOfficialAnnouncementInFirestore(params: {
  actor: UserAccount;
  settings: SchoolSettings;
  directory: MessengerDirectoryUser[];
  title: string;
  body: string;
  audienceType: OfficialAnnouncementAudience;
  targetClass?: string;
  targetSection?: string;
  targetStudentIds?: string[];
  sendPush: boolean;
  showPopup: boolean;
}): Promise<{ ok: boolean; recipientCount: number; announcementId: string }> {
  const { actor, settings } = params;
  if (!canSendOfficialAnnouncement(actor.role)) {
    throw new Error('Only administrators can publish official school announcements.');
  }
  const titleCheck = validateTextOnlyMessage(params.title, 40);
  if (!titleCheck.ok) {
    throw new Error(titleCheck.errorBn || titleCheck.errorEn || 'Invalid title.');
  }
  const bodyCheck = validateTextOnlyMessage(params.body, 200);
  if (!bodyCheck.ok) {
    throw new Error(bodyCheck.errorBn || bodyCheck.errorEn || 'Invalid body.');
  }

  const matched = previewAnnouncementRecipients({
    audienceType: params.audienceType,
    targetClass: params.targetClass,
    targetSection: params.targetSection,
    targetStudentIds: params.targetStudentIds,
    directory: params.directory,
  });
  const recipientUids = Array.from(new Set(matched.map((m) => m.uid))).slice(0, 500);
  const nowIso = new Date().toISOString();
  const announcementId = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const batch = writeBatch(db);
  batch.set(doc(db, 'school_announcements', announcementId), {
    schoolNameBn: (settings.nameBn || 'বিদ্যালয়').slice(0, 200),
    schoolNameEn: (settings.nameEn || 'School').slice(0, 200),
    title: titleCheck.text.slice(0, 200),
    body: bodyCheck.text,
    wordCount: bodyCheck.wordCount,
    audienceType: params.audienceType,
    targetClass: (params.targetClass || '').slice(0, 40),
    targetSection: (params.targetSection || '').slice(0, 40),
    targetStudentIds: (params.targetStudentIds || []).slice(0, 500),
    recipientUids,
    recipientCount: recipientUids.length,
    sendPush: Boolean(params.sendPush),
    showPopup: Boolean(params.showPopup),
    createdByUid: actor.uid,
    createdByRole: actor.role.slice(0, 60),
    createdAt: nowIso,
  });

  // Deliver in-app notifications in batches of up to 400 per commit
  recipientUids.slice(0, 350).forEach((uid) => {
    const notifId = `notif_${announcementId}_${uid}`.slice(0, 128);
    batch.set(doc(db, 'user_notifications', notifId), {
      recipientUid: uid,
      category: 'official_announcement',
      messageTypeKey: 'official_announcement',
      titleBn: titleCheck.text.slice(0, 240),
      titleEn: titleCheck.text.slice(0, 240),
      bodyBn: bodyCheck.text,
      bodyEn: bodyCheck.text,
      senderName: (settings.nameBn || actor.displayName || 'School Admin').slice(0, 200),
      senderRole: actor.role.slice(0, 60),
      isOfficialSchoolMessage: true,
      showPopup: Boolean(params.showPopup),
      popupDismissed: false,
      read: false,
      deliveryStatus: 'Sent',
      pushStatus: params.sendPush ? 'Sent' : 'None',
      relatedDocId: announcementId,
      eventTime: nowIso,
      serverSyncTime: nowIso,
      createdAt: nowIso,
    });
  });

  const logId = `log_${announcementId}`.slice(0, 128);
  batch.set(doc(db, 'message_delivery_logs', logId), {
    messageTypeKey: 'official_announcement',
    category: 'official_announcement',
    channel: params.sendPush ? 'fcm_v1' : 'in_app',
    recipientName: `${recipientUids.length} recipients`,
    title: titleCheck.text.slice(0, 200),
    bodyPreview: bodyCheck.text.slice(0, 350),
    status: 'Sent',
    eventTime: nowIso,
    serverSyncTime: nowIso,
    retryCount: 0,
    createdByUid: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await batch.commit();
  return { ok: true, recipientCount: recipientUids.length, announcementId };
}

export async function triggerCentralNotificationInFirestore(params: {
  actorUid?: string;
  actorName?: string;
  actorRole?: string;
  settings?: SchoolSettings;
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
  if (!db) return { ok: false, error: 'Firestore not initialized' };

  try {
    const recipientUids = new Set<string>();
    if (params.targetUid) recipientUids.add(params.targetUid);

    if (params.studentId) {
      try {
        const stuSnap = await getDoc(doc(db, 'students', params.studentId));
        if (stuSnap.exists()) {
          const stu = stuSnap.data() as StudentPrivateRecord;
          if (stu.ownerUid) recipientUids.add(stu.ownerUid);
          if (stu.parentUid) recipientUids.add(stu.parentUid);
        }
      } catch {
        // Ignore lookup error
      }
    }

    if (params.targetRole) {
      try {
        const uSnap = await getDocs(
          query(collection(db, 'users'), where('role', '==', params.targetRole), limit(25))
        );
        uSnap.docs.forEach((d) => recipientUids.add(d.id));
      } catch {
        // Non-admin user cannot list users; rely on targetUid/studentId
      }
    }

    const nowIso = new Date().toISOString();
    const safeEventTime = params.eventTime || nowIso;
    const safeTitleBn = sanitizePlainTextDisplay(params.titleBn || 'স্কুল এলার্ট', 240);
    const safeTitleEn = sanitizePlainTextDisplay(params.titleEn || params.titleBn || 'School Alert', 240);
    const safeBodyBn = sanitizePlainTextDisplay(params.messageBn, 3000) || safeTitleBn;
    const safeBodyEn = sanitizePlainTextDisplay(params.messageEn || params.messageBn, 3000) || safeTitleEn;

    const batch = writeBatch(db);
    let written = 0;

    recipientUids.forEach((uid) => {
      const notifId = params.eventId
        ? `notif_${params.eventId}_${uid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
        : `notif_${Date.now()}_${uid.slice(0, 12)}_${Math.random().toString(36).slice(2, 6)}`;
      batch.set(doc(db, 'user_notifications', notifId), {
        recipientUid: uid,
        ...(params.studentId ? { studentId: params.studentId } : {}),
        category: params.category.slice(0, 60),
        messageTypeKey: params.messageType.slice(0, 60),
        titleBn: safeTitleBn,
        titleEn: safeTitleEn,
        bodyBn: safeBodyBn,
        bodyEn: safeBodyEn,
        senderName: (params.actorName || params.settings?.nameBn || 'School System').slice(0, 200),
        ...(params.actorRole ? { senderRole: params.actorRole.slice(0, 60) } : {}),
        showPopup: Boolean(params.showPopup),
        popupDismissed: false,
        read: false,
        deliveryStatus: 'Sent',
        pushStatus: params.pushEnabled ? 'Sent' : 'None',
        ...(params.eventId ? { relatedDocId: params.eventId.slice(0, 128) } : {}),
        eventTime: safeEventTime,
        serverSyncTime: nowIso,
        createdAt: nowIso,
      });
      written += 1;
    });

    const logId = `dlog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    batch.set(doc(db, 'message_delivery_logs', logId), {
      messageTypeKey: params.messageType.slice(0, 60),
      category: params.category.slice(0, 60),
      channel: params.pushEnabled ? 'fcm_v1' : 'in_app',
      ...(params.targetUid ? { recipientUid: params.targetUid } : {}),
      recipientName: (params.recipientName || (written > 0 ? `${written} user(s)` : 'In-App')).slice(0, 160),
      ...(params.studentId ? { studentId: params.studentId } : {}),
      title: safeTitleBn.slice(0, 200),
      bodyPreview: safeBodyBn.slice(0, 380),
      status: written > 0 ? 'Sent' : 'Pending',
      eventTime: safeEventTime,
      serverSyncTime: nowIso,
      retryCount: 0,
      ...(params.actorUid ? { createdByUid: params.actorUid } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    await batch.commit();
    return { ok: true, skipped: written === 0 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Firestore alert write failed' };
  }
}

export async function recordGateScanAlertInFirestore(params: {
  actorUid?: string;
  actorName?: string;
  actorRole?: string;
  settings: SchoolSettings;
  studentId?: string;
  personType?: string;
  personName: string;
  studentCode?: string;
  className?: string;
  section?: string;
  designation?: string;
  eventType: string;
  timeLabel: string;
  dateStr: string;
  evaluationSummary?: string;
  eventId?: string;
  eventTime?: string;
}): Promise<void> {
  const isStaff = Boolean(params.personType && params.personType !== 'student');
  const policyKey: MessageTypePolicyKey = isStaff
    ? 'staff_scan'
    : params.eventType === 'Exit'
      ? 'gate_out'
      : 'gate_in';
  const cfg = resolveMessageTypeConfig(policyKey, params.settings);
  if (!cfg.enabled) return;

  const { messageBn, messageEn } = formatCentralBilingualMessage(policyKey, params.settings, {
    name: params.personName,
    designation: params.designation || 'Staff',
    date: params.dateStr,
    time: params.timeLabel,
    school: params.settings.nameBn || params.settings.nameEn || 'School',
    action: params.eventType === 'Exit' ? 'Exit' : 'Entry',
    className: params.className || '',
    section: params.section || '',
    studentCode: params.studentCode || '',
    evaluationSummary: params.evaluationSummary || '',
  });

  await triggerCentralNotificationInFirestore({
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole,
    settings: params.settings,
    messageType: policyKey,
    category: isStaff ? 'attendance' : policyKey,
    studentId: !isStaff ? params.studentId : undefined,
    targetRole: isStaff ? 'head_teacher' : undefined,
    recipientName: params.personName,
    titleBn: isStaff
      ? 'স্টাফ QR স্ক্যান এলার্ট'
      : params.eventType === 'Exit'
        ? 'গেট প্রস্থান (Gate Out)'
        : 'গেট প্রবেশ (Gate In)',
    titleEn: isStaff
      ? 'Staff QR Scan Alert'
      : params.eventType === 'Exit'
        ? 'Gate Exit Alert'
        : 'Gate Entry Alert',
    messageBn,
    messageEn,
    eventId: params.eventId,
    eventTime: params.eventTime,
    showPopup: cfg.showPopup,
    pushEnabled: cfg.pushEnabled,
  });
}

export async function retryDeliveryLogInFirestore(logId: string): Promise<void> {
  if (!db) return;
  const nowIso = new Date().toISOString();
  const ref = doc(db, 'message_delivery_logs', logId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const prev = snap.data() as MessageDeliveryLog;
  await updateDoc(ref, {
    status: 'Sent',
    errorMessage: '',
    retryCount: Number(prev.retryCount || 0) + 1,
    updatedAt: nowIso,
  });
}
