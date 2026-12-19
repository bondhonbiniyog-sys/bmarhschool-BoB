import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, MessageCircle, ExternalLink, X } from 'lucide-react';
import { isJsonResponse } from './lib/apiClient';
import {
  buildMessengerConnectUrl,
  cleanMessengerPageUsername,
  registerPushForActiveUser,
  subscribeForegroundPushMessages,
  unregisterPushTokenOnLogout,
} from './lib/notifications';
import {
  buildMessengerDirectory,
  loadCentralMessengerBootstrap,
  markMessengerRead,
  recordGateScanAlert,
  sendCentralMessage,
} from './lib/firestoreMessenger';
import { playMessengerSound, shouldPlaySoundForEvent, unlockMessengerAudio } from './lib/messengerSound';
import {
  arrayUnion,
  collection,
  db,
  doc,
  documentId,
  FIREBASE_SUPER_ADMIN_EMAIL,
  getDoc,
  handleFirestoreError as handleStoreError,
  isFirebaseConfigured,
  limit,
  missingFirebaseEnvVars,
  onSnapshot,
  OperationType,
  orderBy,
  query,
  sendPasswordResetForIdentifier,
  serverTimestamp,
  setDoc,
  signInWithEmailOrId,
  signInWithGooglePopup,
  signOutFirebase,
  subscribeFirebaseAuth,
  updateDoc,
  where,
  writeBatch,
  type FirebaseUser,
  type Query,
} from './lib/firebase';
import {
  resolveEffectiveCloudinaryConfig,
  uploadPdfToCloudinary,
  uploadToCloudinary,
  type CloudinaryFolder,
} from './lib/cloudinary';
import { DEFAULT_SCHOOL_SETTINGS } from './lib/defaultSchoolData';
import {
  clearSyncedOperations,
  clearSyncedUploads,
  listPendingMessengerMessages,
  listPendingOperations,
  listPendingUploads,
  removePendingMessengerMessage,
  updateOperationStatus,
  updateUploadStatus,
  type OfflineEntityType,
  type PendingOperation,
  type PendingUploadItem,
} from './lib/offlineSync';
import { getDefaultTabForUser, hasPermission } from './lib/permissions';
import {
  buildSchoolSummaryPayload,
  computeSchoolSummary,
  isRealFacultyOrStaff,
  resolveUnifiedSchoolSummary,
  summaryCountsSignature,
} from './lib/schoolSummary';
import { useT } from './i18n/translations';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicPortal } from './components/PublicPortal';
import { WorkspaceShell, type WorkspaceTab } from './components/WorkspaceShell';
import { DashboardView } from './components/views/DashboardView';
import { StudentsView } from './components/views/StudentsView';
import { TeachersView } from './components/views/TeachersView';
import { DailyEvaluationView } from './components/views/DailyEvaluationView';
import { QrScannerView } from './components/views/QrScannerView';
import { ExamsResultsView } from './components/views/ExamsResultsView';
import { FinanceView } from './components/views/FinanceView';
import { NoticesBannersView } from './components/views/NoticesBannersView';
import { SettingsAndLogsView } from './components/views/SettingsAndLogsView';
import {
  DatabaseManagementView,
  type DatabaseManagementSection,
} from './components/views/DatabaseManagementView';
import { PersonalPortalView } from './components/views/PersonalPortalView';
import { LibraryView } from './components/views/LibraryView';
import { CentralMessenger } from './components/CentralMessenger';
import { OfficialAnnouncementPopup } from './components/OfficialAnnouncementPopup';
import {
  type AttendanceEvent,
  type AuditLog,
  type CentralMessengerBootstrapResponse,
  type DailyEvaluation,
  type ExamMark,
  type FinanceLedgerEntry,
  type GuardianMessengerRecord,
  type HomeBanner,
  type Language,
  type LibraryBook,
  type MessengerCategory,
  type MessengerLogItem,
  type MessengerSettingsDoc,
  type Notice,
  type NotificationQueueItem,
  type QrToken,
  type ScannerDevice,
  type SchoolMessage,
  type SchoolSettings,
  type SchoolSummary,
  type StudentFee,
  type StudentPrivateRecord,
  type StudentPublicProfile,
  type TeacherPrivateRecord,
  type TeacherPublicProfile,
  type UserAccount,
} from './types/school';

const OFFLINE_ENTITY_COLLECTION: Record<OfflineEntityType, string> = {
  attendance: 'attendance_events',
  evaluation: 'daily_evaluations',
  student: 'students',
  teacher: 'teachers',
  fee: 'student_fees',
  ledger: 'finance_ledger',
  library: 'library_books',
  exam_mark: 'exam_marks',
  notice: 'notices',
  banner: 'home_banners',
};

function replaceOfflineQueuedUrls<T>(value: T, urlMap: Map<string, string>): T {
  if (typeof value === 'string') {
    if (value.startsWith('offline-queued://')) {
      return (urlMap.get(value) ?? value) as unknown as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceOfflineQueuedUrls(item, urlMap)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = replaceOfflineQueuedUrls(v, urlMap);
      }
    }
    return out as T;
  }
  return value;
}

function SchoolAppContent() {
  const [lang, setLang] = useState<Language>('bn');
  const [darkMode, setDarkMode] = useState(false);
  const [mode, setMode] = useState<'public' | 'workspace'>('public');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [databaseSection, setDatabaseSection] = useState<DatabaseManagementSection>('backup');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [authBannerMsg, setAuthBannerMsg] = useState<string | null>(null);

  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);

  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SCHOOL_SETTINGS);
  const [banners, setBanners] = useState<HomeBanner[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [studentsPublic, setStudentsPublic] = useState<StudentPublicProfile[]>([]);
  const [teachersPublic, setTeachersPublic] = useState<TeacherPublicProfile[]>([]);
  const [schoolSummaryDoc, setSchoolSummaryDoc] = useState<SchoolSummary | null>(null);

  // Authenticated collections
  const [students, setStudents] = useState<StudentPrivateRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherPrivateRecord[]>([]);
  const [peerTeachers, setPeerTeachers] = useState<TeacherPrivateRecord[]>([]);
  const [qrTokens, setQrTokens] = useState<QrToken[]>([]);
  const [scanners, setScanners] = useState<ScannerDevice[]>([]);
  const [attendance, setAttendance] = useState<AttendanceEvent[]>([]);
  const [evaluations, setEvaluations] = useState<DailyEvaluation[]>([]);
  const [examMarks, setExamMarks] = useState<ExamMark[]>([]);
  const [fees, setFees] = useState<StudentFee[]>([]);
  const [ledger, setLedger] = useState<FinanceLedgerEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationQueueItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [usersList, setUsersList] = useState<UserAccount[]>([]);
  const [messages, setMessages] = useState<SchoolMessage[]>([]);
  const [libraryBooks, setLibraryBooks] = useState<LibraryBook[]>([]);
  const [publicLibraryBooks, setPublicLibraryBooks] = useState<LibraryBook[]>([]);
  const [guardianMessengerRecords, setGuardianMessengerRecords] = useState<GuardianMessengerRecord[]>([]);
  const [messengerLogs, setMessengerLogs] = useState<MessengerLogItem[]>([]);
  const [messengerSettings, setMessengerSettings] = useState<MessengerSettingsDoc | null>(null);

  const [evalContext, setEvalContext] = useState<{
    subject?: string;
    className?: string;
    section?: string;
    date?: string;
    fromProfile?: boolean;
  }>({});

  const [pendingOps, setPendingOps] = useState<PendingOperation[]>([]);
  const [pendingUploads, setPendingUploads] = useState<PendingUploadItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [serverCapabilities, setServerCapabilities] = useState<{
    cloudinarySignedReady: boolean;
    cloudinaryUnsignedReady?: boolean;
    cloudinaryStatus?: 'connected' | 'not_configured' | 'configuration_error';
    messengerReady?: boolean;
    pushReady?: boolean;
    vapidPublicKey?: string;
    envSources?: {
      cloudinary?: boolean;
      push?: boolean;
      messenger?: boolean;
    };
  }>(() => {
    const cloudCfg = resolveEffectiveCloudinaryConfig();
    const hasCloudUnsigned = Boolean(cloudCfg.cloudName && cloudCfg.uploadPreset);
    return {
      cloudinarySignedReady: false,
      cloudinaryUnsignedReady: hasCloudUnsigned,
      cloudinaryStatus: hasCloudUnsigned ? 'connected' : 'not_configured',
      messengerReady: false,
      pushReady: true,
      vapidPublicKey: '',
      envSources: {
        cloudinary: hasCloudUnsigned,
        push: false,
        messenger: false,
      },
    };
  });
  const [showPushPrompt, setShowPushPrompt] = useState(false);
  const [pushPromptBusy, setPushPromptBusy] = useState(false);
  const pushAutoRegisteredUidRef = useRef<string | null>(null);

  const [messengerOpen, setMessengerOpen] = useState(false);
  const [messengerLoading, setMessengerLoading] = useState(false);
  const [messengerBootstrap, setMessengerBootstrap] =
    useState<CentralMessengerBootstrapResponse | null>(null);
  const [messengerInitialCategory, setMessengerInitialCategory] =
    useState<MessengerCategory>('all');
  const [messengerInitialConversationId, setMessengerInitialConversationId] = useState('');
  const seenNotificationIdsRef = useRef<Set<string> | null>(null);
  const messengerSignatureRef = useRef<string>('');
  const lastAuthUidRef = useRef<string | null>(null);
  const messengerChannelRef = useRef<BroadcastChannel | null>(null);

  const t = useT(lang);
  const activeUser = userAccount;
  const activeUserRef = useRef(activeUser);
  activeUserRef.current = activeUser;

  const historyReadyRef = useRef(false);
  const skipHistoryPushRef = useRef(false);
  const hasUserRef = useRef(false);
  hasUserRef.current = Boolean(activeUser);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const primarySuperAdminRef = useRef(false);
  const directoryInputsRef = useRef({ usersList, students, teachers, settings });
  directoryInputsRef.current = { usersList, students, teachers, settings };

  useEffect(() => {
    document.title = 'School Management System';
    try {
      window.localStorage.removeItem('bmar_portal_session_v1');
    } catch {
      // ignore
    }
  }, []);

  // Mobile & browser Back button navigation support
  useEffect(() => {
    const initialState = window.history.state as {
      portalView?: 'public' | 'workspace';
      activeTab?: WorkspaceTab;
    } | null;
    if (!initialState || !initialState.portalView) {
      window.history.replaceState(
        { portalView: 'public', activeTab: 'dashboard' },
        '',
        window.location.href
      );
    }
    historyReadyRef.current = true;

    const handlePopState = (event: PopStateEvent) => {
      const st = event.state as {
        portalView?: 'public' | 'workspace';
        activeTab?: WorkspaceTab;
      } | null;
      skipHistoryPushRef.current = true;
      if (st?.portalView === 'workspace' && hasUserRef.current) {
        setMode('workspace');
        if (st.activeTab) {
          setActiveTab(st.activeTab);
        }
      } else {
        setMode('public');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const hasActiveUser = Boolean(activeUser);

  useEffect(() => {
    if (!historyReadyRef.current) return;
    if (skipHistoryPushRef.current) {
      skipHistoryPushRef.current = false;
      return;
    }
    const effectiveMode: 'public' | 'workspace' =
      mode === 'workspace' && hasActiveUser ? 'workspace' : 'public';
    const current = window.history.state as {
      portalView?: 'public' | 'workspace';
      activeTab?: WorkspaceTab;
    } | null;
    if (
      current?.portalView === effectiveMode &&
      (effectiveMode === 'public' || current?.activeTab === activeTab)
    ) {
      return;
    }
    window.history.pushState(
      { portalView: effectiveMode, activeTab },
      '',
      window.location.pathname + window.location.search
    );
  }, [mode, activeTab, hasActiveUser]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Network online/offline listeners (pure in-memory mode: domain data resets cleanly on refresh)
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void (async () => {
      const [cPending, cUploads] = await Promise.all([
        listPendingOperations(),
        listPendingUploads(),
      ]);
      setPendingOps(cPending.filter((o) => o.status !== 'Synced'));
      setPendingUploads(cUploads.filter((u) => u.status !== 'Synced'));
    })();

    fetch('/api/health')
      .then((r) => (r.ok && isJsonResponse(r) ? r.json() : null))
      .then((data) => {
        if (data) {
          const hasHealthCloud = Boolean(data.cloudinaryConfigured);
          setServerCapabilities((prev) => ({
            ...prev,
            cloudinaryUnsignedReady: prev.cloudinaryUnsignedReady || hasHealthCloud,
            cloudinaryStatus:
              prev.cloudinaryUnsignedReady || hasHealthCloud ? 'connected' : 'not_configured',
          }));
        }
      })
      .catch(() => {
        // Static host or offline
      });

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshPending = useCallback(async () => {
    const [ops, uploads] = await Promise.all([listPendingOperations(), listPendingUploads()]);
    setPendingOps(ops.filter((o) => o.status !== 'Synced'));
    setPendingUploads(uploads.filter((u) => u.status !== 'Synced'));
  }, []);

  const fetchCentralBootstrap = useCallback(async (silent = false) => {
    const currentActiveUser = activeUserRef.current;
    if (!currentActiveUser) {
      messengerSignatureRef.current = '';
      setMessengerBootstrap(null);
      return;
    }
    if (!silent) setMessengerLoading(true);
    try {
      const inputs = directoryInputsRef.current;
      const data = await loadCentralMessengerBootstrap({
        actor: currentActiveUser,
        settings: inputs.settings,
        usersList: inputs.usersList,
        students: inputs.students,
        teachers: inputs.teachers,
      });
      if (!data.ok) return;

      const convs = data.conversations || [];
      const msgs = data.messages || [];
      const notifs = data.userNotifications || [];
      const bcasts = data.classBroadcasts || [];
      const blocked = data.blockedUsers || [];
      const mutes = data.muteSettings || [];
      const dir = data.directory || [];
      const pref = data.notificationPreference;
      const latestMsgId = msgs.length > 0 ? msgs[msgs.length - 1]?.id || '' : '';
      const latestConvAt = convs.reduce(
        (acc, c) => (c.lastMessageAt && c.lastMessageAt > acc ? c.lastMessageAt : acc),
        ''
      );
      const unreadNotifCount = notifs.filter((n) => !n.read).length;
      const unreadConvTotal = convs.reduce(
        (sum, c) => sum + Number(c.unreadByUid?.[currentActiveUser.uid] || 0),
        0
      );
      const sig = [
        data.unreadCount || 0,
        convs.length,
        latestConvAt,
        unreadConvTotal,
        msgs.length,
        latestMsgId,
        notifs.length,
        unreadNotifCount,
        bcasts.length,
        blocked.filter((b) => b.active !== false).length,
        mutes.length,
        dir.length,
        pref?.updatedAt || '',
        pref?.soundEnabled !== false ? '1' : '0',
        pref?.soundPreset || pref?.selectedPreset || '',
        pref?.volume ?? '',
        pref?.muteAll ? '1' : '0',
        (pref?.mutedCategories || []).join(','),
        pref?.themeMode || '',
        pref?.themeColor || '',
        pref?.enterToSend ? '1' : '0',
        pref?.fontSize || '',
        pref?.showPopups !== false ? '1' : '0',
      ].join('|');

      if (sig !== messengerSignatureRef.current) {
        messengerSignatureRef.current = sig;
        setMessengerBootstrap(data);
      }

      const incoming = notifs;
      if (seenNotificationIdsRef.current === null) {
        seenNotificationIdsRef.current = new Set(incoming.map((n) => n.id));
      } else {
        const newlyArrived = incoming.filter(
          (n) => !n.read && !seenNotificationIdsRef.current!.has(n.id)
        );
        incoming.forEach((n) => seenNotificationIdsRef.current!.add(n.id));
        if (newlyArrived.length > 0) {
          const newest = newlyArrived[0];
          if (
            shouldPlaySoundForEvent({
              prefs: data.notificationPreference,
              muteSettings: data.muteSettings,
              category: newest.category as MessengerCategory,
              conversationId: newest.conversationId,
              senderUid: undefined,
            })
          ) {
            const preset =
              data.notificationPreference?.soundPreset ||
              data.notificationPreference?.selectedPreset ||
              'default_chime';
            const vol = Math.round((data.notificationPreference?.volume ?? 0.75) * 100);
            void playMessengerSound(preset, vol);
          }
        }
      }
    } catch {
      // ignore in-memory bootstrap error
    } finally {
      if (!silent) setMessengerLoading(false);
    }
  }, []);

  const flushOfflineMessengerQueue = useCallback(async () => {
    const currentActiveUser = activeUserRef.current;
    if (!currentActiveUser) return;
    const pendingMsgs = await listPendingMessengerMessages();
    if (pendingMsgs.length === 0) return;
    const inputs = directoryInputsRef.current;
    const directory = buildMessengerDirectory({
      actor: currentActiveUser,
      usersList: inputs.usersList,
      students: inputs.students,
      teachers: inputs.teachers,
    });
    for (const item of pendingMsgs) {
      try {
        const p = item.payload || {};
        await sendCentralMessage({
          actor: currentActiveUser,
          settings: inputs.settings,
          directory,
          conversationId: item.conversationId,
          conversationType: item.conversationType,
          className: typeof p.className === 'string' ? p.className : undefined,
          section: typeof p.section === 'string' ? p.section : undefined,
          includeParentsCopy: Boolean(p.includeParents),
          text: item.text,
          clientMessageId: item.clientMessageId,
        });
        await removePendingMessengerMessage(item.clientMessageId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('not permitted') || msg.includes('Invalid message') || msg.includes('not found')) {
          await removePendingMessengerMessage(item.clientMessageId);
        }
      }
    }
    await fetchCentralBootstrap(true);
  }, [fetchCentralBootstrap]);

  // Bootstrap Central Messenger, silent background sync & listen for Service Worker deep-links
  useEffect(() => {
    seenNotificationIdsRef.current = null;
    messengerSignatureRef.current = '';
    if (!activeUser?.uid) {
      setMessengerBootstrap(null);
      return;
    }
    void fetchCentralBootstrap(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void fetchCentralBootstrap(true);
      }
    }, 8_000);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void fetchCentralBootstrap(true);
      }
    };
    const onNetworkOnline = () => {
      void flushOfflineMessengerQueue();
      void fetchCentralBootstrap(true);
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('school_messenger_sync');
        messengerChannelRef.current = bc;
        bc.onmessage = (ev) => {
          if (ev.data?.type === 'MESSENGER_UPDATED') {
            void fetchCentralBootstrap(true);
          }
        };
      }
    } catch {
      // ignore BroadcastChannel unsupported
    }

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('online', onNetworkOnline);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('online', onNetworkOnline);
      if (bc) {
        bc.close();
        if (messengerChannelRef.current === bc) {
          messengerChannelRef.current = null;
        }
      }
    };
  }, [activeUser?.uid, fetchCentralBootstrap, flushOfflineMessengerQueue]);

  // Foreground simulated push listener
  useEffect(() => {
    if (!activeUser?.uid || settings.pushEnabled === false) return;
    const unsub = subscribeForegroundPushMessages(settings, (payload) => {
      void fetchCentralBootstrap(true);
      const title = payload.notification?.title || settings.nameBn || 'School Alert';
      const body = payload.notification?.body || '';
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && body) {
        try {
          new Notification(title, { body, icon: '/pwa-192x192.png' });
        } catch {
          // ignore OS notification display error
        }
      }
    });
    return unsub;
  }, [activeUser?.uid, settings, fetchCentralBootstrap]);

  useEffect(() => {
    const applyDeepLink = (params: {
      openMessenger?: boolean;
      conversationId?: string;
      category?: string;
    }) => {
      if (!activeUserRef.current) return;
      if (params.openMessenger || params.conversationId || params.category) {
        if (params.category) {
          setMessengerInitialCategory(params.category as MessengerCategory);
        }
        if (params.conversationId) {
          setMessengerInitialConversationId(params.conversationId);
        }
        setMessengerOpen(true);
      }
    };

    try {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('openMessenger') === '1' || sp.get('conversationId') || sp.get('category')) {
        applyDeepLink({
          openMessenger: sp.get('openMessenger') === '1',
          conversationId: sp.get('conversationId') || '',
          category: sp.get('category') || 'all',
        });
      }
    } catch {
      // ignore
    }

    const onSwMessage = (ev: MessageEvent) => {
      const d = ev.data as {
        type?: string;
        conversationId?: string;
        category?: string;
      } | null;
      if (d?.type === 'MESSENGER_DEEP_LINK') {
        applyDeepLink({
          openMessenger: true,
          conversationId: d.conversationId || '',
          category: d.category || 'all',
        });
        void fetchCentralBootstrap(true);
      }
    };

    navigator.serviceWorker?.addEventListener?.('message', onSwMessage);
    const unlockOnce = () => unlockMessengerAudio();
    window.addEventListener('pointerdown', unlockOnce, { once: true });
    return () => {
      navigator.serviceWorker?.removeEventListener?.('message', onSwMessage);
      window.removeEventListener('pointerdown', unlockOnce);
    };
  }, [activeUser?.uid, fetchCentralBootstrap]);

  const handleSyncNow = useCallback(async () => {
    if (!activeUser) return;

    await flushOfflineMessengerQueue();

    if (!authUser) return;

    const [uploads, ops] = await Promise.all([listPendingUploads(), listPendingOperations()]);
    const uploadsToSync = uploads.filter((u) => u.status === 'Pending' || u.status === 'Failed');
    const opsToSync = ops.filter((o) => o.status === 'Pending' || o.status === 'Failed');

    if (uploadsToSync.length === 0 && opsToSync.length === 0) return;

    setSyncing(true);
    const uploadedUrlMap = new Map<string, string>();

    try {
      // ১. আগে pending_uploads (ছবি/PDF) Cloudinary-তে আপলোড করা
      for (const item of uploads) {
        if (item.status === 'Synced' && item.secureUrl) {
          uploadedUrlMap.set(`offline-queued://${item.uploadId}`, item.secureUrl);
        }
      }

      for (const item of uploadsToSync) {
        await updateUploadStatus(item.uploadId, 'Syncing');
        try {
          const fileObj = new File([item.blob], item.fileName || 'offline-file', {
            type:
              item.mimeType ||
              item.blob.type ||
              (item.resourceType === 'raw' ? 'application/pdf' : 'image/jpeg'),
          });

          const folder = (item.folder || 'school/students') as CloudinaryFolder;
          const uploadRes =
            item.resourceType === 'raw'
              ? await uploadPdfToCloudinary({
                  file: fileObj,
                  folder,
                  cloudName: settingsRef.current.cloudinaryCloudName,
                  uploadPreset: settingsRef.current.cloudinaryUploadPreset,
                })
              : await uploadToCloudinary({
                  file: fileObj,
                  folder,
                  cloudName: settingsRef.current.cloudinaryCloudName,
                  uploadPreset: settingsRef.current.cloudinaryUploadPreset,
                });

          uploadedUrlMap.set(`offline-queued://${item.uploadId}`, uploadRes.secureUrl);
          await updateUploadStatus(item.uploadId, 'Synced', {
            secureUrl: uploadRes.secureUrl,
            publicId: uploadRes.publicId,
            errorMessage: undefined,
          });
        } catch (err) {
          await updateUploadStatus(
            item.uploadId,
            'Failed',
            {
              errorMessage: err instanceof Error ? err.message : 'Upload failed',
            }
          );
        }
      }

      // ২. এরপর সকল মডিউলের pending_ops ইন-মেমোরি স্টোরে সিঙ্ক করা
      for (const op of opsToSync) {
        await updateOperationStatus(op.operationId, 'Syncing');
        try {
          const batch = writeBatch(db);
          const now = serverTimestamp();
          const resolvedPayload = replaceOfflineQueuedUrls(op.payload || {}, uploadedUrlMap);
          const resolvedSecondary = op.secondaryWrites
            ? replaceOfflineQueuedUrls(op.secondaryWrites, uploadedUrlMap)
            : undefined;

          const gateAlertMeta = resolvedPayload._gateAlertMeta as
            | {
                messageType: string;
                studentId: string;
                studentNameBn: string;
                studentNameEn: string;
                personType?: string;
                className?: string;
                section?: string;
                studentCode?: string;
                designation?: string;
                timeLabel?: string;
                dateStr?: string;
                evaluationSummary?: string;
                scanMode: string;
                eventId: string;
                eventTime: string;
                messageBn: string;
                messageEn: string;
                recipientName: string;
                ownerUid: string;
                parentUid: string;
                guardianOptIn: boolean;
              }
            | null
            | undefined;

          const cleanBase: Record<string, unknown> = { ...resolvedPayload };
          delete cleanBase.id;
          delete cleanBase.createdAt;
          delete cleanBase.updatedAt;
          delete cleanBase._gateAlertMeta;
          delete cleanBase._portalRawToken;
          delete cleanBase._portalScanMode;
          delete cleanBase.eventTime;

          const collectionName = OFFLINE_ENTITY_COLLECTION[op.type];
          const primaryRef = doc(db, collectionName, op.docId);

          if (op.action === 'delete') {
            batch.delete(primaryRef);
          } else if (op.type === 'attendance') {
            batch.set(primaryRef, {
              ...cleanBase,
              createdAt: now,
            });
          } else if (op.type === 'evaluation') {
            batch.set(primaryRef, {
              ...cleanBase,
              createdAt: now,
              updatedAt: now,
            });
          } else {
            const existingSnap = await getDoc(primaryRef).catch(() => null);
            const dataToWrite: Record<string, unknown> = { ...cleanBase };
            if (existingSnap && existingSnap.exists()) {
              const ex = existingSnap.data();
              dataToWrite.createdAt = ex?.createdAt || now;
            } else {
              dataToWrite.createdAt = now;
            }
            dataToWrite.updatedAt = now;
            batch.set(primaryRef, dataToWrite, { merge: true });
          }

          if (Array.isArray(resolvedSecondary)) {
            for (const sec of resolvedSecondary) {
              if (!sec?.collection || !sec?.docId) continue;
              const secRef = doc(db, sec.collection, sec.docId);
              if (sec.deleteDoc) {
                batch.delete(secRef);
              } else {
                batch.set(
                  secRef,
                  {
                    ...(sec.data || {}),
                    updatedAt: now,
                  },
                  { merge: true }
                );
              }
            }
          }

          await batch.commit();
          await updateOperationStatus(op.operationId, 'Synced', undefined);

          if (op.type === 'attendance' && gateAlertMeta && gateAlertMeta.guardianOptIn !== false) {
            void recordGateScanAlert({
              actorUid: authUser.uid,
              actorName: activeUser.displayName || 'Scanner',
              actorRole: activeUser.role,
              settings: settingsRef.current,
              studentId: gateAlertMeta.studentId || undefined,
              personType: gateAlertMeta.personType || 'student',
              personName:
                gateAlertMeta.studentNameBn ||
                gateAlertMeta.studentNameEn ||
                gateAlertMeta.recipientName ||
                'Student',
              studentCode: gateAlertMeta.studentCode || '',
              className: gateAlertMeta.className || '',
              section: gateAlertMeta.section || '',
              designation: gateAlertMeta.designation || '',
              eventType: gateAlertMeta.scanMode || 'Entry',
              timeLabel: gateAlertMeta.timeLabel || '',
              dateStr: gateAlertMeta.dateStr || '',
              evaluationSummary: gateAlertMeta.evaluationSummary || '',
              eventId: gateAlertMeta.eventId,
              eventTime: gateAlertMeta.eventTime,
            }).catch(() => {});
          }
        } catch (err) {
          await updateOperationStatus(
            op.operationId,
            'Failed',
            err instanceof Error ? err.message : 'Sync failed'
          );
        }
      }

      await clearSyncedUploads();
      await clearSyncedOperations();
      await refreshPending();
      await fetchCentralBootstrap();
    } finally {
      setSyncing(false);
    }
  }, [
    activeUser,
    authUser,
    refreshPending,
    flushOfflineMessengerQueue,
    fetchCentralBootstrap,
  ]);

  useEffect(() => {
    if (!isOffline && activeUser) {
      void handleSyncNow();
    }
  }, [isOffline, activeUser, handleSyncNow]);

  // Firebase auth listener & verified profile bootstrap
  useEffect(() => {
    const unsub = subscribeFirebaseAuth(async (fbUser) => {
      setAuthUser(fbUser);
      if (!fbUser) {
        lastAuthUidRef.current = null;
        primarySuperAdminRef.current = false;
        setUserAccount(null);
        setAuthReady(true);
        setMode('public');
        return;
      }

      try {
        const userRef = doc(db, 'users', fbUser.uid);
        const nowIso = new Date().toISOString();
        const fbEmail = String(fbUser.email || '').trim().toLowerCase();
        const isBootstrappedSuperAdmin = Boolean(
          fbUser.emailVerified && fbEmail && fbEmail === FIREBASE_SUPER_ADMIN_EMAIL
        );
        const snap = await getDoc(userRef).catch(() => null);
        const snapData = snap?.exists() ? (snap.data() as unknown as UserAccount) : null;
        const isPrimarySuperAdmin = Boolean(
          isBootstrappedSuperAdmin ||
            snapData?.isPrimarySuperAdmin ||
            snapData?.role === 'super_admin'
        );
        primarySuperAdminRef.current = isPrimarySuperAdmin;

        if (snapData) {
          if (!isPrimarySuperAdmin && snapData.accountStatus === 'disabled') {
            await signOutFirebase().catch(() => {});
            setUserAccount(null);
            setMode('public');
            setAuthBannerMsg(
              'এই অ্যাকাউন্টটি অ্যাডমিন কর্তৃক নিষ্ক্রিয় (Disabled) করা হয়েছে। অনুগ্রহ করে স্কুল প্রশাসনের সাথে যোগাযোগ করুন।'
            );
            return;
          }
          const account: UserAccount = {
            ...snapData,
            uid: fbUser.uid,
            role: isBootstrappedSuperAdmin ? 'super_admin' : snapData.role || 'student',
            isPrimarySuperAdmin: isPrimarySuperAdmin,
            emailVerified: fbUser.emailVerified,
            lastLoginAt: nowIso,
          };
          await updateDoc(userRef, {
            lastLoginAt: nowIso,
            emailVerified: fbUser.emailVerified,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          setUserAccount(account);
          if (lastAuthUidRef.current !== fbUser.uid) {
            lastAuthUidRef.current = fbUser.uid;
            setActiveTab(getDefaultTabForUser(account, settingsRef.current));
          }
        } else {
          const newAccount: UserAccount = {
            uid: fbUser.uid,
            displayName: fbUser.displayName || fbUser.email || 'School User',
            email: fbUser.email || '',
            userId: fbUser.email ? fbUser.email.split('@')[0] : fbUser.uid,
            role: isBootstrappedSuperAdmin ? 'super_admin' : 'student',
            assignmentStatus: isBootstrappedSuperAdmin ? 'assigned' : 'pending',
            isPrimarySuperAdmin: isBootstrappedSuperAdmin,
            accountStatus: 'active',
            emailVerified: fbUser.emailVerified,
            providerId: fbUser.providerData?.[0]?.providerId || 'password',
            lastLoginAt: nowIso,
          };
          await setDoc(userRef, {
            ...newAccount,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          setUserAccount(newAccount);
          if (lastAuthUidRef.current !== fbUser.uid) {
            lastAuthUidRef.current = fbUser.uid;
            setActiveTab(getDefaultTabForUser(newAccount, settingsRef.current));
          }
        }
      } catch (err) {
        console.error('Auth initialization warning:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Real-time role, accountStatus, and profile-link listener
  useEffect(() => {
    if (!authReady || !authUser) return;
    const unsub = onSnapshot(
      doc(db, 'users', authUser.uid),
      (snap) => {
        if (!snap.exists()) return;
        const snapData = snap.data() as unknown as UserAccount;
        const effectivePrimary = Boolean(primarySuperAdminRef.current || snapData.isPrimarySuperAdmin);

        if (!effectivePrimary && snapData.accountStatus === 'disabled') {
          void signOutFirebase().catch(() => {});
          setUserAccount(null);
          setMode('public');
          setAuthBannerMsg(
            'এই অ্যাকাউন্টটি অ্যাডমিন কর্তৃক নিষ্ক্রিয় (Disabled) করা হয়েছে। অনুগ্রহ করে স্কুল প্রশাসনের সাথে যোগাযোগ করুন।'
          );
          return;
        }

        const effectiveRole = effectivePrimary ? 'super_admin' : snapData.role || 'student';

        setUserAccount((prev) => {
          const nextLinkedIds = Array.isArray(snapData.linkedStudentIds)
            ? snapData.linkedStudentIds
            : [];
          const prevLinkedIds = Array.isArray(prev?.linkedStudentIds)
            ? prev.linkedStudentIds
            : [];
          const nextAccount: UserAccount = {
            ...(prev || {}),
            ...snapData,
            uid: authUser.uid,
            role: effectiveRole,
            isPrimarySuperAdmin: effectivePrimary,
            accountStatus: effectivePrimary ? 'active' : snapData.accountStatus || 'active',
            linkedStudentIds: nextLinkedIds,
          };
          if (
            prev &&
            prev.role === nextAccount.role &&
            prev.accountStatus === nextAccount.accountStatus &&
            Boolean(prev.isPrimarySuperAdmin) === Boolean(nextAccount.isPrimarySuperAdmin) &&
            (prev.linkedStudentId || '') === (nextAccount.linkedStudentId || '') &&
            (prev.linkedTeacherId || '') === (nextAccount.linkedTeacherId || '') &&
            (prev.userId || '') === (nextAccount.userId || '') &&
            (prev.assignmentStatus || '') === (nextAccount.assignmentStatus || '') &&
            (prev.displayName || '') === (nextAccount.displayName || '') &&
            JSON.stringify(prevLinkedIds) === JSON.stringify(nextLinkedIds)
          ) {
            return prev;
          }
          return nextAccount;
        });
      },
      (err) => console.warn('User profile listener warning:', err)
    );
    return unsub;
  }, [authReady, authUser]);

  // Keep active workspace tab valid whenever a user's role or permission matrix changes
  useEffect(() => {
    if (!activeUser || mode !== 'workspace') return;
    const tabAllowed = (tab: WorkspaceTab): boolean => {
      switch (tab) {
        case 'dashboard':
          return hasPermission(activeUser, settings, 'view_dashboard');
        case 'students':
          return (
            hasPermission(activeUser, settings, 'students_view') ||
            hasPermission(activeUser, settings, 'students_admission')
          );
        case 'teachers':
          return hasPermission(activeUser, settings, 'teachers_manage');
        case 'dailyEval':
          return (
            hasPermission(activeUser, settings, 'daily_eval') ||
            hasPermission(activeUser, settings, 'class_attendance')
          );
        case 'qrScanner':
          return (
            hasPermission(activeUser, settings, 'qr_scan') ||
            hasPermission(activeUser, settings, 'scanner_status')
          );
        case 'exams':
          return hasPermission(activeUser, settings, 'exams_marks');
        case 'finance':
          return (
            hasPermission(activeUser, settings, 'finance_fees') ||
            hasPermission(activeUser, settings, 'finance_ledger')
          );
        case 'bannersNotices':
          return hasPermission(activeUser, settings, 'notices_manage');
        case 'settings':
          return (
            hasPermission(activeUser, settings, 'settings_manage') ||
            hasPermission(activeUser, settings, 'system_settings')
          );
        case 'databaseManagement':
          return activeUser.role === 'super_admin' || activeUser.role === 'school_admin';
        case 'library':
          return hasPermission(activeUser, settings, 'library_access');
        case 'myPortal':
          return true;
        default:
          return false;
      }
    };
    if (!tabAllowed(activeTab)) {
      setActiveTab(getDefaultTabForUser(activeUser, settings));
    }
  }, [activeUser, settings, activeTab, mode]);

  // Public collections listeners (zero PII, non-truncated central counts)
  useEffect(() => {
    const unsubSettings = onSnapshot(
      doc(db, 'school_settings', 'main'),
      (snap) => {
        if (snap.exists()) {
          setSettings(snap.data() as unknown as SchoolSettings);
        }
      },
      (err) => console.warn('Public settings listener warning:', err)
    );

    const unsubSummary = onSnapshot(
      doc(db, 'school_summary', 'main'),
      (snap) => {
        if (snap.exists()) {
          setSchoolSummaryDoc(snap.data() as unknown as SchoolSummary);
        } else {
          setSchoolSummaryDoc(null);
        }
      },
      (err) => console.warn('Public school_summary listener warning:', err)
    );

    const unsubBanners = onSnapshot(
      query(collection(db, 'home_banners'), limit(100)),
      (snap) => {
        setBanners(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as HomeBanner));
      },
      (err) => console.warn('Public banners listener warning:', err)
    );

    const unsubStuPub = onSnapshot(
      query(collection(db, 'student_public_profiles'), limit(5000)),
      (snap) => {
        setStudentsPublic(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as StudentPublicProfile));
      },
      (err) => console.warn('Public students listener warning:', err)
    );

    const unsubTchPub = onSnapshot(
      query(collection(db, 'teacher_public_profiles'), limit(5000)),
      (snap) => {
        setTeachersPublic(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as TeacherPublicProfile));
      },
      (err) => console.warn('Public teachers listener warning:', err)
    );

    const unsubPubLib = onSnapshot(
      query(
        collection(db, 'library_books'),
        where('published', '==', true),
        where('visibility', '==', 'Public'),
        limit(200)
      ),
      (snap) => {
        setPublicLibraryBooks(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as LibraryBook));
      },
      (err) => console.warn('Public library listener warning:', err)
    );

    return () => {
      unsubSettings();
      unsubSummary();
      unsubBanners();
      unsubStuPub();
      unsubTchPub();
      unsubPubLib();
    };
  }, []);

  // Notices listener (respects audience rules)
  useEffect(() => {
    const role = userAccount?.role;
    const isStaff =
      role &&
      !['student', 'parent', 'scanner'].includes(role);
    const noticesQ = isStaff
      ? query(collection(db, 'notices'), limit(500))
      : userAccount && role !== 'scanner'
        ? query(
            collection(db, 'notices'),
            where('audience', 'in', ['All', 'Students', 'Guardians']),
            limit(300)
          )
        : query(collection(db, 'notices'), where('audience', '==', 'All'), limit(200));

    const unsub = onSnapshot(
      noticesQ,
      (snap) => {
        setNotices(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Notice));
      },
      (err) => console.warn('Notices listener warning:', err)
    );
    return unsub;
  }, [userAccount]);

  // Role-gated authenticated listeners
  const activeLinkedStudentIdsKey = JSON.stringify(
    Array.isArray(userAccount?.linkedStudentIds) ? userAccount.linkedStudentIds : []
  );

  useEffect(() => {
    if (!authReady || !authUser || !userAccount) return;

    const uid = authUser.uid;
    const role = userAccount.role;
    const unsubs: (() => void)[] = [];

    const chunkArray = <T,>(arr: T[], size: number): T[][] => {
      const out: T[][] = [];
      for (let i = 0; i < arr.length; i += size) {
        out.push(arr.slice(i, i + size));
      }
      return out;
    };

    const subscribeMergedQueries = <T extends { id: string }>(
      queriesList: Query[],
      onData: (rows: T[]) => void,
      pathLabel: string
    ) => {
      if (queriesList.length === 1) {
        unsubs.push(
          onSnapshot(
            queriesList[0],
            (s) => onData(s.docs.map((d) => ({ id: d.id, ...d.data() }) as T)),
            (e) => handleStoreError(e, OperationType.LIST, pathLabel)
          )
        );
        return;
      }
      const buckets = new Map<number, Map<string, T>>();
      queriesList.forEach((qItem, idx) => {
        unsubs.push(
          onSnapshot(
            qItem,
            (s) => {
              const bucket = new Map<string, T>();
              s.docs.forEach((d) => {
                bucket.set(d.id, { id: d.id, ...d.data() } as T);
              });
              buckets.set(idx, bucket);
              const combined = new Map<string, T>();
              buckets.forEach((b) => b.forEach((val, key) => combined.set(key, val)));
              onData(Array.from(combined.values()));
            },
            (e) => handleStoreError(e, OperationType.LIST, pathLabel)
          )
        );
      });
    };

    // Dedicated Scanner Device account
    if (role === 'scanner') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'qr_tokens'), limit(5000)),
          (s) => setQrTokens(s.docs.map((d) => ({ id: d.id, ...d.data() }) as QrToken)),
          (e) => handleStoreError(e, OperationType.LIST, 'qr_tokens')
        ),
        onSnapshot(
          query(collection(db, 'scanner_devices'), limit(100)),
          (s) => setScanners(s.docs.map((d) => ({ id: d.id, ...d.data() }) as ScannerDevice)),
          (e) => handleStoreError(e, OperationType.LIST, 'scanner_devices')
        ),
        onSnapshot(
          query(collection(db, 'attendance_events'), limit(2000)),
          (s) => setAttendance(s.docs.map((d) => ({ id: d.id, ...d.data() }) as AttendanceEvent)),
          (e) => handleStoreError(e, OperationType.LIST, 'attendance_events')
        )
      );
      return () => {
        unsubs.forEach((fn) => fn());
      };
    }

    const isAdmin = role === 'super_admin' || role === 'school_admin';
    const isHead = isAdmin || role === 'head_teacher';
    const isTeacher = isHead || role === 'teacher';
    const isAccountant = isHead || role === 'accountant';
    const isStaff = isTeacher || isAccountant || role === 'receptionist' || role === 'staff';
    const isParent = role === 'parent';
    const ownershipField = isParent ? 'parentUid' : 'ownerUid';

    const linkedChildIds = Array.from(
      new Set(
        [
          userAccount.linkedStudentId || '',
          ...(Array.isArray(userAccount.linkedStudentIds) ? userAccount.linkedStudentIds : []),
        ]
          .map((v) => String(v || '').trim())
          .filter((v) => /^[a-zA-Z0-9_-]{1,128}$/.test(v))
      )
    ).slice(0, 30);

    const linkedChildChunks = chunkArray(linkedChildIds, 10);

    // Students
    if (isStaff) {
      subscribeMergedQueries<StudentPrivateRecord>(
        [query(collection(db, 'students'), limit(5000))],
        setStudents,
        'students'
      );
    } else {
      const stuQueries: Query[] = [
        query(collection(db, 'students'), where(ownershipField, '==', uid), limit(50)),
        ...linkedChildChunks.map((chunk) =>
          query(collection(db, 'students'), where(documentId(), 'in', chunk))
        ),
      ];
      subscribeMergedQueries<StudentPrivateRecord>(stuQueries, setStudents, 'students');
    }

    // Attendance
    if (isStaff) {
      subscribeMergedQueries<AttendanceEvent>(
        [query(collection(db, 'attendance_events'), limit(5000))],
        setAttendance,
        'attendance_events'
      );
    } else {
      const attQueries: Query[] = [
        query(collection(db, 'attendance_events'), where(ownershipField, '==', uid), limit(500)),
        ...linkedChildChunks.map((chunk) =>
          query(collection(db, 'attendance_events'), where('studentId', 'in', chunk), limit(500))
        ),
      ];
      subscribeMergedQueries<AttendanceEvent>(attQueries, setAttendance, 'attendance_events');
    }

    // Daily Evaluations
    if (isStaff) {
      subscribeMergedQueries<DailyEvaluation>(
        [query(collection(db, 'daily_evaluations'), limit(5000))],
        setEvaluations,
        'daily_evaluations'
      );
    } else {
      const evalQueries: Query[] = [
        query(collection(db, 'daily_evaluations'), where(ownershipField, '==', uid), limit(500)),
        ...linkedChildChunks.map((chunk) =>
          query(collection(db, 'daily_evaluations'), where('studentId', 'in', chunk), limit(500))
        ),
      ];
      subscribeMergedQueries<DailyEvaluation>(evalQueries, setEvaluations, 'daily_evaluations');
    }

    // Exam Marks
    if (isTeacher) {
      subscribeMergedQueries<ExamMark>(
        [query(collection(db, 'exam_marks'), limit(5000))],
        setExamMarks,
        'exam_marks'
      );
    } else {
      const marksQueries: Query[] = [
        query(
          collection(db, 'exam_marks'),
          where('published', '==', true),
          where(ownershipField, '==', uid),
          limit(500)
        ),
        ...linkedChildChunks.map((chunk) =>
          query(
            collection(db, 'exam_marks'),
            where('published', '==', true),
            where('studentId', 'in', chunk),
            limit(500)
          )
        ),
      ];
      subscribeMergedQueries<ExamMark>(marksQueries, setExamMarks, 'exam_marks');
    }

    // Fees
    if (isAccountant || role === 'receptionist') {
      subscribeMergedQueries<StudentFee>(
        [query(collection(db, 'student_fees'), limit(5000))],
        setFees,
        'student_fees'
      );
    } else if (!isStaff) {
      const feeQueries: Query[] = [
        query(collection(db, 'student_fees'), where(ownershipField, '==', uid), limit(500)),
        ...linkedChildChunks.map((chunk) =>
          query(collection(db, 'student_fees'), where('studentId', 'in', chunk), limit(500))
        ),
      ];
      subscribeMergedQueries<StudentFee>(feeQueries, setFees, 'student_fees');
    }

    // QR tokens, Scanners & Notification queue
    if (isStaff) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'qr_tokens'), limit(5000)),
          (s) => setQrTokens(s.docs.map((d) => ({ id: d.id, ...d.data() }) as QrToken)),
          (e) => handleStoreError(e, OperationType.LIST, 'qr_tokens')
        ),
        onSnapshot(
          query(collection(db, 'scanner_devices'), limit(100)),
          (s) => setScanners(s.docs.map((d) => ({ id: d.id, ...d.data() }) as ScannerDevice)),
          (e) => handleStoreError(e, OperationType.LIST, 'scanner_devices')
        ),
        onSnapshot(
          query(collection(db, 'notification_queue'), limit(1000)),
          (s) =>
            setNotifications(
              s.docs.map((d) => ({ id: d.id, ...d.data() }) as NotificationQueueItem)
            ),
          (e) => handleStoreError(e, OperationType.LIST, 'notification_queue')
        )
      );
    } else if (!isParent) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'qr_tokens'), where('ownerUid', '==', uid), limit(20)),
          (s) => setQrTokens(s.docs.map((d) => ({ id: d.id, ...d.data() }) as QrToken)),
          (e) => handleStoreError(e, OperationType.LIST, 'qr_tokens')
        ),
        onSnapshot(
          query(collection(db, 'notification_queue'), where('ownerUid', '==', uid), limit(200)),
          (s) =>
            setNotifications(
              s.docs.map((d) => ({ id: d.id, ...d.data() }) as NotificationQueueItem)
            ),
          (e) => handleStoreError(e, OperationType.LIST, 'notification_queue')
        )
      );
    } else {
      const parentNotifQueries: Query[] = [
        query(collection(db, 'notification_queue'), where('parentUid', '==', uid), limit(200)),
        ...linkedChildChunks.map((chunk) =>
          query(collection(db, 'notification_queue'), where('studentId', 'in', chunk), limit(200))
        ),
      ];
      subscribeMergedQueries<NotificationQueueItem>(
        parentNotifQueries,
        setNotifications,
        'notification_queue'
      );
    }

    // Teachers & Audit logs
    if (isHead) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'teachers'), limit(5000)),
          (s) => setTeachers(s.docs.map((d) => ({ id: d.id, ...d.data() }) as TeacherPrivateRecord)),
          (e) => handleStoreError(e, OperationType.LIST, 'teachers')
        ),
        onSnapshot(
          query(collection(db, 'audit_logs'), limit(300)),
          (s) => setAuditLogs(s.docs.map((d) => ({ id: d.id, ...d.data() }) as AuditLog)),
          (e) => handleStoreError(e, OperationType.LIST, 'audit_logs')
        )
      );
    } else if (isStaff) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'teachers'), where('ownerUid', '==', uid), limit(10)),
          (s) => setTeachers(s.docs.map((d) => ({ id: d.id, ...d.data() }) as TeacherPrivateRecord)),
          (e) => handleStoreError(e, OperationType.LIST, 'teachers')
        )
      );
    }

    // Messages listener
    if (isHead) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'messages'), orderBy('createdAt', 'desc'), limit(400)),
          (s) => setMessages(s.docs.map((d) => ({ id: d.id, ...d.data() }) as SchoolMessage)),
          (e) => handleStoreError(e, OperationType.LIST, 'messages')
        )
      );
    } else {
      const msgQueries: Query[] = [
        query(collection(db, 'messages'), where('recipientUid', '==', uid), limit(200)),
        query(collection(db, 'messages'), where('senderUid', '==', uid), limit(200)),
      ];
      if (isStaff) {
        msgQueries.push(
          query(collection(db, 'messages'), where('recipientType', '==', 'all_staff'), limit(150))
        );
      } else {
        linkedChildChunks.forEach((chunk) => {
          msgQueries.push(
            query(collection(db, 'messages'), where('recipientId', 'in', chunk), limit(150))
          );
        });
      }
      subscribeMergedQueries<SchoolMessage>(msgQueries, setMessages, 'messages');
    }

    if (isAccountant) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'finance_ledger'), limit(5000)),
          (s) =>
            setLedger(s.docs.map((d) => ({ id: d.id, ...d.data() }) as FinanceLedgerEntry)),
          (e) => handleStoreError(e, OperationType.LIST, 'finance_ledger')
        )
      );
    }

    if (isHead) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(5000)),
          (s) => setUsersList(s.docs.map((d) => d.data() as unknown as UserAccount)),
          (e) => handleStoreError(e, OperationType.LIST, 'users')
        )
      );
    }

    // Library Books
    const libQ = isStaff
      ? query(collection(db, 'library_books'), limit(500))
      : query(
          collection(db, 'library_books'),
          where('published', '==', true),
          where('visibility', 'in', ['Public', 'All', 'Students', 'Specific_Class']),
          limit(300)
        );
    unsubs.push(
      onSnapshot(
        libQ,
        (s) => setLibraryBooks(s.docs.map((d) => ({ id: d.id, ...d.data() }) as LibraryBook)),
        (e) => handleStoreError(e, OperationType.LIST, 'library_books')
      )
    );

    if (isStaff) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'guardian_messenger'), limit(500)),
          (s) =>
            setGuardianMessengerRecords(
              s.docs.map((d) => ({ id: d.id, ...d.data() }) as GuardianMessengerRecord)
            ),
          (e) => handleStoreError(e, OperationType.LIST, 'guardian_messenger')
        ),
        onSnapshot(
          query(collection(db, 'messenger_logs'), orderBy('createdAt', 'desc'), limit(300)),
          (s) =>
            setMessengerLogs(
              s.docs.map((d) => ({ id: d.id, ...d.data() }) as MessengerLogItem)
            ),
          (e) => handleStoreError(e, OperationType.LIST, 'messenger_logs')
        ),
        onSnapshot(
          doc(db, 'messenger_settings', 'main'),
          (s) => {
            if (s.exists()) {
              setMessengerSettings(s.data() as MessengerSettingsDoc);
            } else {
              setMessengerSettings(null);
            }
          },
          (e) => handleStoreError(e, OperationType.GET, 'messenger_settings/main')
        )
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [
    authReady,
    authUser,
    userAccount?.uid,
    userAccount?.role,
    userAccount?.linkedStudentId,
    activeLinkedStudentIdsKey,
  ]);

  const activeRole = activeUser?.role || '';
  const isStaffActive = Boolean(
    activeUser && !['student', 'parent', 'scanner'].includes(activeRole)
  );
  const isHeadActive = Boolean(
    activeUser && ['super_admin', 'school_admin', 'head_teacher'].includes(activeRole)
  );

  const unifiedSummary = useMemo(() => {
    return resolveUnifiedSchoolSummary({
      centralDoc: schoolSummaryDoc,
      settings,
      hasFullStudents: isStaffActive,
      students,
      studentsPublic,
      hasFullTeachers: isHeadActive,
      teachers,
      teachersPublic,
      notices,
      banners,
      hasFullAttendance: isStaffActive,
      attendance,
      hasFullEvaluations: isStaffActive,
      evaluations,
    });
  }, [
    schoolSummaryDoc,
    settings,
    isStaffActive,
    isHeadActive,
    students,
    studentsPublic,
    teachers,
    teachersPublic,
    notices,
    banners,
    attendance,
    evaluations,
  ]);

  // Keep central in-memory school_summary/main synchronized whenever live staff data changes
  useEffect(() => {
    if (!authUser || !userAccount) return;
    const role = userAccount.role;
    const isAdmin = role === 'super_admin' || role === 'school_admin';
    const isHead = isAdmin || role === 'head_teacher';
    const isStaff =
      isHead || ['teacher', 'accountant', 'receptionist', 'staff'].includes(role);
    if (!isStaff) return;

    const timer = window.setTimeout(() => {
      const candidate = computeSchoolSummary({
        settings,
        students,
        teachers: isHead ? teachers : teachersPublic,
        notices,
        banners,
        attendance,
        evaluations,
      });
      if (!isHead && schoolSummaryDoc && teachersPublic.length === 0) {
        candidate.totalTeachers = schoolSummaryDoc.totalTeachers;
      }
      if (summaryCountsSignature(candidate) === summaryCountsSignature(schoolSummaryDoc)) {
        return;
      }
      void setDoc(
        doc(db, 'school_summary', 'main'),
        buildSchoolSummaryPayload(candidate, authUser.uid, serverTimestamp())
      ).catch(() => {
        // Non-blocking background sync
      });
    }, 600);

    return () => window.clearTimeout(timer);
  }, [
    authUser,
    userAccount,
    settings,
    students,
    teachers,
    teachersPublic,
    notices,
    banners,
    attendance,
    evaluations,
    schoolSummaryDoc,
  ]);

  const handleGoogleLogin = async (): Promise<string | null> => {
    try {
      setAuthBannerMsg(null);
      await signInWithGooglePopup();
      setMode('workspace');
      return null;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return lang === 'bn' ? 'Google লগইন বাতিল করা হয়েছে।' : 'Google sign-in was cancelled.';
      }
      if (code === 'auth/unauthorized-domain') {
        return lang === 'bn'
          ? 'এই ডোমেইনটি Firebase Authentication → Authorized domains-এ যুক্ত করা হয়নি।'
          : 'This domain is not listed in Firebase Authentication → Authorized domains.';
      }
      if (code === 'auth/operation-not-allowed') {
        return lang === 'bn'
          ? 'Firebase Console থেকে Google Sign-In প্রোভাইডার চালু করুন।'
          : 'Please enable the Google Sign-In provider in Firebase Console.';
      }
      return lang === 'bn'
        ? 'Google দিয়ে লগইন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
        : 'Unable to sign in with Google. Please try again.';
    }
  };

  const handleCredentialLogin = async (
    identifier: string,
    password: string
  ): Promise<string | null> => {
    try {
      setAuthBannerMsg(null);
      await signInWithEmailOrId(identifier, password);
      setMode('workspace');
      return null;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/user-disabled') {
        return lang === 'bn'
          ? 'এই অ্যাকাউন্টটি সাময়িকভাবে বন্ধ রয়েছে।'
          : 'This account has been disabled.';
      }
      if (code === 'auth/operation-not-allowed') {
        return lang === 'bn'
          ? 'Firebase Console থেকে Email/Password লগইন চালু করুন।'
          : 'Please enable Email/Password sign-in in Firebase Console.';
      }
      if (code === 'auth/too-many-requests') {
        return lang === 'bn'
          ? 'অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'
          : 'Too many failed attempts. Please try again later.';
      }
      return lang === 'bn'
        ? 'ইমেইল / User ID অথবা পাসওয়ার্ড সঠিক নয়।'
        : 'Invalid Email / User ID or password.';
    }
  };

  const handlePasswordReset = async (
    identifier: string
  ): Promise<{ ok: boolean; message: string }> => {
    try {
      const email = await sendPasswordResetForIdentifier(identifier);
      return {
        ok: true,
        message:
          lang === 'bn'
            ? `${email} ঠিকানায় পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে।`
            : `Password reset link sent to ${email}.`,
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : lang === 'bn'
              ? 'পাসওয়ার্ড রিসেট লিংক পাঠানো যায়নি।'
              : 'Could not send password reset email.',
      };
    }
  };

  const handleSignOut = async () => {
    setAuthBannerMsg(null);
    await unregisterPushTokenOnLogout({
      user: activeUser || undefined,
    }).catch(() => {});
    setMessengerOpen(false);
    setMessengerBootstrap(null);
    seenNotificationIdsRef.current = null;
    setLibraryBooks([]);
    setGuardianMessengerRecords([]);
    setMessengerLogs([]);
    setMessengerSettings(null);
    await signOutFirebase();
    setMode('public');
  };

  const handleSeedDemo = async () => {
    setSeeding(false);
  };

  const handleStartDailyEval = (
    subject?: string,
    classSection?: string,
    date?: string,
    fromProfile?: boolean
  ) => {
    let className: string | undefined;
    let section: string | undefined;
    if (classSection) {
      const parts = classSection.split(' - ').map((s) => s.trim());
      if (parts[0]) className = parts[0];
      if (parts[1]) section = parts[1];
    }
    setEvalContext({ subject, className, section, date, fromProfile });
    setActiveTab('dailyEval');
  };

  const isHeadOrAdmin = Boolean(
    activeUser && ['super_admin', 'school_admin', 'head_teacher'].includes(activeUser.role)
  );

  const fallbackPeerTeachers: TeacherPrivateRecord[] =
    peerTeachers.length > 0
      ? peerTeachers.filter(isRealFacultyOrStaff)
      : isHeadOrAdmin
        ? teachers.filter(isRealFacultyOrStaff)
        : teachersPublic.filter(isRealFacultyOrStaff).map((tp) => ({
            id: tp.id,
            teacherCode: tp.teacherCode,
            roleType: tp.roleType || 'teacher',
            nameBn: tp.nameBn,
            nameEn: tp.nameEn,
            designationBn: tp.designationBn,
            designationEn: tp.designationEn,
            subject: tp.subject,
            phone: '',
            status: tp.status,
          }));

  useEffect(() => {
    if (mode !== 'workspace' || !activeUser) {
      setShowPushPrompt(false);
      return;
    }
    if (settings.pushEnabled === false) {
      setShowPushPrompt(false);
      return;
    }
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      !('serviceWorker' in navigator)
    ) {
      return;
    }

    if (Notification.permission === 'granted') {
      setShowPushPrompt(false);
      if (pushAutoRegisteredUidRef.current !== activeUser.uid) {
        pushAutoRegisteredUidRef.current = activeUser.uid;
        void registerPushForActiveUser({
          settings,
          user: activeUser,
        });
      }
      return;
    }

    if (Notification.permission === 'denied') {
      setShowPushPrompt(false);
      return;
    }

    try {
      const key = `notif_prompted_${activeUser.uid}`;
      if (!window.localStorage.getItem(key)) {
        setShowPushPrompt(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, [mode, activeUser, settings]);

  const handleAllowPushPrompt = async () => {
    if (!activeUser) return;
    setPushPromptBusy(true);
    try {
      window.localStorage.setItem(`notif_prompted_${activeUser.uid}`, '1');
    } catch {
      // ignore
    }
    try {
      await registerPushForActiveUser({
        settings,
        user: activeUser,
      });
    } finally {
      setPushPromptBusy(false);
      setShowPushPrompt(false);
    }
  };

  const handleDismissPushPrompt = () => {
    if (activeUser) {
      try {
        window.localStorage.setItem(`notif_prompted_${activeUser.uid}`, '1');
      } catch {
        // ignore
      }
    }
    setShowPushPrompt(false);
  };

  const totalPendingCount = pendingOps.length + pendingUploads.length;
  const messengerUnreadCount = messengerBootstrap?.unreadCount || 0;

  const handleDismissAnnouncementPopup = async (notifId: string) => {
    if (!activeUser) return;
    try {
      await markMessengerRead({
        actor: activeUser,
        notificationIds: [notifId],
      });
      await fetchCentralBootstrap(true);
    } catch {
      // ignore
    }
  };

  const handleOpenPopupNotification = async (notif: {
    id: string;
    category: string;
    conversationId?: string;
  }) => {
    if (activeUser) {
      void markMessengerRead({
        actor: activeUser,
        notificationIds: [notif.id],
        conversationId: notif.conversationId || undefined,
      }).then(() => fetchCentralBootstrap(true));
    }
    setMessengerInitialCategory((notif.category || 'all') as MessengerCategory);
    setMessengerInitialConversationId(notif.conversationId || '');
    setMessengerOpen(true);
  };

  if (mode === 'public' || !activeUser) {
    return (
      <>
        {authBannerMsg && (
          <div className="bg-rose-700 text-white text-xs font-medium px-6 py-2.5 text-center">
            {authBannerMsg}
          </div>
        )}
        <PublicPortal
          lang={lang}
          onLangChange={setLang}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          settings={settings}
          schoolSummary={unifiedSummary}
          banners={banners}
          notices={notices}
          studentsPublic={studentsPublic}
          teachersPublic={teachersPublic}
          publicBooks={publicLibraryBooks}
          user={activeUser}
          isOffline={isOffline}
          onGoogleLogin={handleGoogleLogin}
          onCredentialLogin={handleCredentialLogin}
          onPasswordReset={handlePasswordReset}
          onOpenPortal={() => setMode('workspace')}
          messengerUnreadCount={messengerUnreadCount}
          onOpenMessenger={() => {
            setMessengerInitialCategory('all');
            setMessengerInitialConversationId('');
            setMessengerOpen(true);
          }}
        />
        {activeUser && (
          <>
            {messengerBootstrap?.notificationPreference?.showPopups !== false && (
              <OfficialAnnouncementPopup
                lang={lang}
                schoolNameBn={settings.nameBn}
                schoolNameEn={settings.nameEn}
                notifications={messengerBootstrap?.userNotifications || []}
                onDismissPopup={(id) => void handleDismissAnnouncementPopup(id)}
                onOpenNotification={(n) => void handleOpenPopupNotification(n)}
              />
            )}
            <CentralMessenger
              open={messengerOpen}
              onClose={() => setMessengerOpen(false)}
              lang={lang}
              user={activeUser}
              settings={settings}
              students={students}
              bootstrap={messengerBootstrap}
              loading={messengerLoading}
              isOffline={isOffline}
              portalDarkMode={darkMode}
              onTogglePortalDarkMode={() => setDarkMode((d) => !d)}
              initialCategory={messengerInitialCategory}
              initialConversationId={messengerInitialConversationId}
              onRefresh={(silent) => fetchCentralBootstrap(Boolean(silent))}
            />
          </>
        )}
      </>
    );
  }

  return (
    <>
    <WorkspaceShell
      lang={lang}
      onLangChange={setLang}
      darkMode={darkMode}
      onToggleDark={() => setDarkMode((d) => !d)}
      user={activeUser}
      settings={settings}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      isOffline={isOffline}
      pendingCount={totalPendingCount}
      onBackToPublic={() => setMode('public')}
      onSignOut={() => void handleSignOut()}
      messengerUnreadCount={messengerUnreadCount}
      onOpenMessenger={() => {
        setMessengerInitialCategory('all');
        setMessengerInitialConversationId('');
        setMessengerOpen(true);
      }}
    >
      {authBannerMsg && (
        <div className="mb-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
          <span>{authBannerMsg}</span>
          <button
            type="button"
            onClick={() => setAuthBannerMsg(null)}
            className="p-1 rounded-md hover:bg-amber-200/50 dark:hover:bg-amber-900/50 shrink-0"
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {activeTab === 'dashboard' && hasPermission(activeUser, settings, 'view_dashboard') && (
        <DashboardView
          lang={lang}
          user={activeUser}
          settings={settings}
          schoolSummary={unifiedSummary}
          students={students}
          teachers={teachers}
          attendance={attendance}
          evaluations={evaluations}
          fees={fees}
          notices={notices}
          scanners={scanners}
          notifications={notifications}
          pendingOps={pendingOps}
          isOffline={isOffline}
          syncing={syncing}
          seeding={seeding}
          onSyncNow={() => void handleSyncNow()}
          onSeedDemo={() => void handleSeedDemo()}
          onNavigate={(tab) => setActiveTab(tab as WorkspaceTab)}
          onOpenDatabaseSection={(sec) => {
            setDatabaseSection(sec);
            setActiveTab('databaseManagement');
          }}
        />
      )}

      {activeTab === 'students' &&
        (hasPermission(activeUser, settings, 'students_view') ||
          hasPermission(activeUser, settings, 'students_admission')) && (
          <StudentsView
            lang={lang}
            user={activeUser}
            settings={settings}
            students={students}
            qrTokens={qrTokens}
            attendance={attendance}
            evaluations={evaluations}
            examMarks={examMarks}
            fees={fees}
            isOffline={isOffline}
            onPendingChanged={() => void refreshPending()}
            onOpenSettings={() => setActiveTab('settings')}
          />
        )}

      {activeTab === 'teachers' && hasPermission(activeUser, settings, 'teachers_manage') && (
        <TeachersView
          lang={lang}
          user={activeUser}
          settings={settings}
          teachers={teachers}
          students={students}
          qrTokens={qrTokens}
          messages={messages}
          isOffline={isOffline}
          onPendingChanged={() => void refreshPending()}
          onOpenSettings={() => setActiveTab('settings')}
          onStartDailyEval={handleStartDailyEval}
        />
      )}

      {activeTab === 'dailyEval' &&
        (hasPermission(activeUser, settings, 'daily_eval') ||
          hasPermission(activeUser, settings, 'class_attendance')) && (
          <DailyEvaluationView
            lang={lang}
            user={activeUser}
            settings={settings}
            students={students}
            teachers={fallbackPeerTeachers}
            evaluations={evaluations}
            examMarks={examMarks}
            attendance={attendance}
            isOffline={isOffline}
            onPendingChanged={() => void refreshPending()}
            initialClass={evalContext.className}
            initialSection={evalContext.section}
            initialSubject={evalContext.subject}
            initialDate={evalContext.date}
            fromProfile={evalContext.fromProfile}
          />
        )}

      {activeTab === 'qrScanner' &&
        (hasPermission(activeUser, settings, 'qr_scan') ||
          hasPermission(activeUser, settings, 'scanner_status')) && (
          <QrScannerView
            lang={lang}
            user={activeUser}
            settings={settings}
            students={students}
            teachers={teachers}
            qrTokens={qrTokens}
            scanners={scanners}
            attendance={attendance}
            evaluations={evaluations}
            isOffline={isOffline}
            onPendingChanged={() => void refreshPending()}
          />
        )}

      {activeTab === 'exams' && hasPermission(activeUser, settings, 'exams_marks') && (
        <ExamsResultsView
          lang={lang}
          user={activeUser}
          settings={settings}
          students={students}
          examMarks={examMarks}
          isOffline={isOffline}
          onPendingChanged={() => void refreshPending()}
        />
      )}

      {activeTab === 'finance' &&
        (hasPermission(activeUser, settings, 'finance_fees') ||
          hasPermission(activeUser, settings, 'finance_ledger')) && (
          <FinanceView
            lang={lang}
            user={activeUser}
            settings={settings}
            students={students}
            fees={fees}
            ledger={ledger}
            isOffline={isOffline}
            onPendingChanged={() => void refreshPending()}
          />
        )}

      {activeTab === 'bannersNotices' && hasPermission(activeUser, settings, 'notices_manage') && (
        <NoticesBannersView
          lang={lang}
          user={activeUser}
          settings={settings}
          banners={banners}
          notices={notices}
          onOpenSettings={() => setActiveTab('settings')}
        />
      )}

      {activeTab === 'settings' &&
        (hasPermission(activeUser, settings, 'settings_manage') ||
          hasPermission(activeUser, settings, 'system_settings')) && (
          <SettingsAndLogsView
            lang={lang}
            user={activeUser}
            settings={settings}
            usersList={usersList}
            students={students}
            teachers={teachers}
            qrTokens={qrTokens}
            notifications={notifications}
            auditLogs={auditLogs}
            guardianMessengerRecords={guardianMessengerRecords}
            messengerLogs={messengerLogs}
            messengerSettings={messengerSettings}
            serverCapabilities={serverCapabilities}
            centralBootstrap={messengerBootstrap}
            onRefreshCentralBootstrap={fetchCentralBootstrap}
            onCapabilitiesChange={setServerCapabilities}
          />
        )}

      {activeTab === 'databaseManagement' &&
        (activeUser.role === 'super_admin' || activeUser.role === 'school_admin') && (
          <DatabaseManagementView
            lang={lang}
            user={activeUser}
            settings={settings}
            initialSection={databaseSection}
            onDataChanged={() => {}}
          />
        )}

      {activeTab === 'library' &&
        hasPermission(activeUser, settings, 'library_access') && (
          <LibraryView
            lang={lang}
            user={activeUser}
            settings={settings}
            books={libraryBooks}
            myStudents={students}
            isOffline={isOffline}
            onPendingChanged={() => void refreshPending()}
            onOpenSettings={() => setActiveTab('settings')}
          />
        )}

      {activeTab === 'myPortal' && (
        <PersonalPortalView
          lang={lang}
          user={activeUser}
          settings={settings}
          schoolSummary={unifiedSummary}
          myStudents={students}
          myTeachers={teachers}
          peerTeachers={fallbackPeerTeachers}
          qrTokens={qrTokens}
          attendance={attendance}
          evaluations={evaluations}
          examMarks={examMarks}
          fees={fees}
          notices={notices}
          messages={messages}
          isOffline={isOffline}
          onPendingChanged={() => void refreshPending()}
          onStartDailyEval={(subject, classSection, date) =>
            handleStartDailyEval(subject, classSection, date, true)
          }
          onOpenSettings={() => setActiveTab('settings')}
        />
      )}

      {showPushPrompt && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-950 dark:text-white">
                    {lang === 'bn' ? 'Notification Allow করবেন?' : 'Allow Notifications?'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {lang === 'bn'
                      ? 'তাৎক্ষণিক স্কুল সতর্কতা ও বার্তা পান'
                      : 'Receive instant school alerts & messages'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDismissPushPrompt}
                aria-label="Close"
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {lang === 'bn'
                ? 'উপস্থিতি (Entry/Exit), অনুপস্থিতি, দৈনিক মূল্যায়ন, জরুরি নোটিশ ও সরাসরি বার্তা ব্রাউজার বা মোবাইল বন্ধ থাকলেও সঙ্গে সঙ্গে পেতে Allow করুন।'
                : 'Enable push notifications to get Entry/Exit, attendance, evaluation, notice, and direct message alerts even when the browser is closed.'}
            </p>
            {(() => {
              const targetStu =
                students.find((s) => s.id === activeUser.linkedStudentId) ||
                (['student', 'parent'].includes(activeUser.role) ? students[0] : undefined);
              const targetTch =
                teachers.find(
                  (t) =>
                    t.id === activeUser.linkedTeacherId ||
                    t.ownerUid === activeUser.uid ||
                    (t.portalUserId && t.portalUserId === activeUser.userId)
                ) || undefined;
              const pCode = targetStu
                ? targetStu.studentCode || targetStu.id
                : targetTch
                  ? targetTch.teacherCode || targetTch.id
                  : activeUser.userId || activeUser.uid;
              const pName = targetStu
                ? targetStu.nameEn || targetStu.nameBn
                : targetTch
                  ? targetTch.nameEn || targetTch.nameBn
                  : activeUser.displayName || activeUser.userId;
              const hasPage = Boolean(cleanMessengerPageUsername(settings.messengerPageUsername));
              const mUrl = hasPage
                ? buildMessengerConnectUrl(settings.messengerPageUsername, pCode, pName)
                : '';
              const previewText = [pCode, pName].filter(Boolean).join(' ');
              return (
                <div className="space-y-2 pt-1">
                  {mUrl ? (
                    <a
                      href={mUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition-colors text-center"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>
                        {lang === 'bn'
                          ? 'Facebook Messenger এ মেসেজ পেতে Connect করুন'
                          : 'Connect Facebook Messenger for Alerts'}
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setShowPushPrompt(false);
                        if (hasPermission(activeUser, settings, 'settings_manage')) {
                          setActiveTab('settings');
                        } else {
                          setActiveTab('myPortal');
                        }
                      }}
                      className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition-colors text-center"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>
                        {lang === 'bn'
                          ? 'Facebook Messenger এ মেসেজ পেতে Connect করুন'
                          : 'Connect Facebook Messenger for Alerts'}
                      </span>
                    </button>
                  )}
                  <p className="text-[11px] text-slate-500 text-center">
                    {lang === 'bn'
                      ? `Messenger খুললে "${previewText}" লেখা থাকবে — Send করলেই Connect হবে`
                      : `Opens Messenger with "${previewText}" pre-filled`}
                  </p>
                </div>
              );
            })()}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleDismissPushPrompt}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {lang === 'bn' ? 'Later (পরে)' : 'Later'}
              </button>
              <button
                type="button"
                disabled={pushPromptBusy}
                onClick={() => void handleAllowPushPrompt()}
                className="px-4 py-2 rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {pushPromptBusy ? '...' : lang === 'bn' ? 'Allow (অনুমতি দিন)' : 'Allow'}
              </button>
            </div>
          </div>
        </div>
      )}
    </WorkspaceShell>
    {messengerBootstrap?.notificationPreference?.showPopups !== false && (
      <OfficialAnnouncementPopup
        lang={lang}
        schoolNameBn={settings.nameBn}
        schoolNameEn={settings.nameEn}
        notifications={messengerBootstrap?.userNotifications || []}
        onDismissPopup={(id) => void handleDismissAnnouncementPopup(id)}
        onOpenNotification={(n) => void handleOpenPopupNotification(n)}
      />
    )}
    <CentralMessenger
      open={messengerOpen}
      onClose={() => setMessengerOpen(false)}
      lang={lang}
      user={activeUser}
      settings={settings}
      students={students}
      bootstrap={messengerBootstrap}
      loading={messengerLoading}
      isOffline={isOffline}
      portalDarkMode={darkMode}
      onTogglePortalDarkMode={() => setDarkMode((d) => !d)}
      initialCategory={messengerInitialCategory}
      initialConversationId={messengerInitialConversationId}
      onRefresh={(silent) => fetchCentralBootstrap(Boolean(silent))}
    />
    </>
  );
}

function ManualFirebaseSetupNotice() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-xl w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5 shadow-sm">
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-emerald-950 dark:text-white">
            ম্যানুয়াল Firebase সেটআপ প্রয়োজন
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            আপনার নিজস্ব Firebase প্রজেক্ট সংযোগ করতে নিচের Environment Variables-গুলো Cloudflare Pages (অথবা লোকাল <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">.env.local</code> ফাইল)-এ যুক্ত করে পুনরায় বিল্ড/ডিপ্লয় করুন।
          </p>
        </div>

        <div className="rounded-xl bg-slate-950 text-slate-100 p-4 font-mono text-xs space-y-1 overflow-x-auto">
          {missingFirebaseEnvVars.map((name) => (
            <div key={name}>{name}=...</div>
          ))}
          <div className="text-slate-400">VITE_FIREBASE_STORAGE_BUCKET=...</div>
          <div className="text-slate-400">VITE_FIREBASE_MESSAGING_SENDER_ID=...</div>
          <div className="text-slate-400">VITE_FIREBASE_DATABASE_ID=(default)</div>
          <div className="text-slate-400">
            VITE_SUPER_ADMIN_EMAIL={FIREBASE_SUPER_ADMIN_EMAIL}
          </div>
        </div>

        <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside leading-relaxed">
          <li>Firebase Console-এ নতুন প্রজেক্ট তৈরি করে Web App যুক্ত করুন ও Firestore Database চালু করুন।</li>
          <li>Authentication → Sign-in method থেকে <strong>Google</strong> এবং <strong>Email/Password</strong> চালু করুন।</li>
          <li>Authentication → Settings → Authorized domains-এ আপনার Cloudflare (<code className="font-mono">*.pages.dev</code>) ডোমেইন যোগ করুন।</li>
          <li>রিপোজিটরির <code className="font-mono">firestore.rules</code> ফাইলটি Firestore Rules-এ পেস্ট করে Publish করুন।</li>
          <li>Cloudflare Pages → Environment variables-এ উপরের মানগুলো বসিয়ে Deploy করুন।</li>
        </ol>
      </div>
    </div>
  );
}

export default function App() {
  if (!isFirebaseConfigured) {
    return <ManualFirebaseSetupNotice />;
  }
  return (
    <ErrorBoundary>
      <SchoolAppContent />
    </ErrorBoundary>
  );
}
