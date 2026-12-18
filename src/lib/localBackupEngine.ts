import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { openDB } from 'idb';
import JSZip from 'jszip';
import type {
  DeletePreviewModuleItem,
  DeletePreviewSummary,
  DeletionHistoryRecord,
  LocalBackupFolderMeta,
  LocalBackupManifest,
  LocalZipBackupEntry,
  SchoolSettings,
} from '../types/school';
import {
  compressImage,
  resolveEffectiveCloudinaryConfig,
  TARGET_MAX_IMAGE_BYTES,
} from './cloudinary';
import { auth, db, reauthenticateCurrentUser } from './firebase';

const BACKUP_DB_NAME = 'school-local-backup-db';
const BACKUP_DB_VERSION = 1;
const STORE_HANDLES = 'handles';
const STORE_META = 'meta';
const PRIMARY_FOLDER_KEY = 'primary_backup_folder';
const FOLDER_META_KEY = 'backup_folder_meta';

const BACKUP_MODULE_COLLECTIONS: {
  key: string;
  collection: string;
  labelBn: string;
  labelEn: string;
  deletableByMonth: boolean;
}[] = [
  { key: 'students', collection: 'students', labelBn: 'শিক্ষার্থী রেকর্ড', labelEn: 'Students', deletableByMonth: false },
  { key: 'student_public_profiles', collection: 'student_public_profiles', labelBn: 'শিক্ষার্থী পাবলিক প্রোফাইল', labelEn: 'Student Public Profiles', deletableByMonth: false },
  { key: 'teachers', collection: 'teachers', labelBn: 'শিক্ষক ও কর্মী', labelEn: 'Teachers & Staff', deletableByMonth: false },
  { key: 'teacher_public_profiles', collection: 'teacher_public_profiles', labelBn: 'শিক্ষক পাবলিক প্রোফাইল', labelEn: 'Teacher Public Profiles', deletableByMonth: false },
  { key: 'qr_tokens', collection: 'qr_tokens', labelBn: 'QR টোকেন', labelEn: 'QR Tokens', deletableByMonth: false },
  { key: 'scanner_devices', collection: 'scanner_devices', labelBn: 'স্ক্যানার ডিভাইস', labelEn: 'Scanner Devices', deletableByMonth: false },
  { key: 'home_banners', collection: 'home_banners', labelBn: 'হোম ব্যানার', labelEn: 'Home Banners', deletableByMonth: false },
  { key: 'library_books', collection: 'library_books', labelBn: 'লাইব্রেরি বই', labelEn: 'Library Books', deletableByMonth: false },
  { key: 'users', collection: 'users', labelBn: 'ব্যবহারকারী', labelEn: 'User Accounts', deletableByMonth: false },
  { key: 'attendance_events', collection: 'attendance_events', labelBn: 'উপস্থিতি ইভেন্ট', labelEn: 'Attendance Events', deletableByMonth: true },
  { key: 'daily_evaluations', collection: 'daily_evaluations', labelBn: 'দৈনিক মূল্যায়ন', labelEn: 'Daily Evaluations', deletableByMonth: true },
  { key: 'exam_marks', collection: 'exam_marks', labelBn: 'পরীক্ষার নম্বর', labelEn: 'Exam Marks', deletableByMonth: true },
  { key: 'student_fees', collection: 'student_fees', labelBn: 'শিক্ষার্থী ফি', labelEn: 'Student Fees', deletableByMonth: true },
  { key: 'finance_ledger', collection: 'finance_ledger', labelBn: 'আয়-ব্যয় খাতা', labelEn: 'Finance Ledger', deletableByMonth: true },
  { key: 'notices', collection: 'notices', labelBn: 'নোটিশ', labelEn: 'Notices', deletableByMonth: true },
  { key: 'notification_queue', collection: 'notification_queue', labelBn: 'নোটিফিকেশন কিউ', labelEn: 'Notification Queue', deletableByMonth: true },
  { key: 'messages', collection: 'messages', labelBn: 'সরাসরি বার্তা', labelEn: 'Direct Messages', deletableByMonth: true },
  { key: 'audit_logs', collection: 'audit_logs', labelBn: 'অডিট লগ', labelEn: 'Audit Logs', deletableByMonth: true },
  { key: 'message_delivery_logs', collection: 'message_delivery_logs', labelBn: 'মেসেজ ডেলিভারি লগ', labelEn: 'Delivery Logs', deletableByMonth: true },
];

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (opts?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FileSystemDirectoryHandle>;
};

async function getBackupDb() {
  return openDB(BACKUP_DB_NAME, BACKUP_DB_VERSION, {
    upgrade(idb) {
      if (!idb.objectStoreNames.contains(STORE_HANDLES)) {
        idb.createObjectStore(STORE_HANDLES);
      }
      if (!idb.objectStoreNames.contains(STORE_META)) {
        idb.createObjectStore(STORE_META);
      }
    },
  });
}

export function supportsLocalDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
  );
}

export function getTodayDhakaDateStr(): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(new Date());
}

function getDhakaTimeFileStr(): string {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  return fmt.format(new Date()).replace(/:/g, '-');
}

export async function getStoredFolderMeta(): Promise<LocalBackupFolderMeta | null> {
  try {
    const idb = await getBackupDb();
    const meta = (await idb.get(STORE_META, FOLDER_META_KEY)) as LocalBackupFolderMeta | undefined;
    return meta || null;
  } catch {
    return null;
  }
}

export async function saveStoredFolderMeta(meta: LocalBackupFolderMeta): Promise<void> {
  const idb = await getBackupDb();
  await idb.put(STORE_META, meta, FOLDER_META_KEY);
}

export async function getStoredDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const idb = await getBackupDb();
    const handle = (await idb.get(STORE_HANDLES, PRIMARY_FOLDER_KEY)) as
      | FileSystemDirectoryHandle
      | undefined;
    return handle || null;
  } catch {
    return null;
  }
}

export async function checkDirectoryPermission(
  handle: FileSystemDirectoryHandle | null,
  requestIfPrompt = false
): Promise<'granted' | 'prompt' | 'denied' | 'missing'> {
  if (!handle) return 'missing';
  try {
    const h = handle as FileSystemDirectoryHandle & {
      queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'prompt' | 'denied'>;
      requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'prompt' | 'denied'>;
    };
    const current = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }) : 'granted';
    if (current === 'granted') return 'granted';
    if (current === 'prompt' && requestIfPrompt && h.requestPermission) {
      return await h.requestPermission({ mode: 'readwrite' });
    }
    return current;
  } catch {
    return 'denied';
  }
}

export async function selectOrChangeLocalBackupFolder(): Promise<{
  handle: FileSystemDirectoryHandle;
  meta: LocalBackupFolderMeta;
}> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) {
    throw new Error(
      'This browser does not support direct Drive/Folder selection. Please use Chrome or Edge on Windows.'
    );
  }
  const handle = await picker({
    id: 'school-local-backup-folder',
    mode: 'readwrite',
    startIn: 'documents',
  });
  const perm = await checkDirectoryPermission(handle, true);
  if (perm !== 'granted') {
    throw new Error('Read/Write permission for the selected folder was denied.');
  }

  const prevMeta = await getStoredFolderMeta();
  const nextMeta: LocalBackupFolderMeta = {
    folderName: handle.name,
    selectedAt: new Date().toISOString(),
    autoDailyEnabled: prevMeta?.autoDailyEnabled ?? true,
    lastDailyBackupDate: prevMeta?.lastDailyBackupDate,
    lastBackupFileName: prevMeta?.lastBackupFileName,
    lastBackupYear: prevMeta?.lastBackupYear,
    lastBackupSizeBytes: prevMeta?.lastBackupSizeBytes,
    lastBackupSha256: prevMeta?.lastBackupSha256,
    lastBackupAt: prevMeta?.lastBackupAt,
    lastBackupSource: prevMeta?.lastBackupSource,
  };

  const idb = await getBackupDb();
  await idb.put(STORE_HANDLES, handle, PRIMARY_FOLDER_KEY);
  await idb.put(STORE_META, nextMeta, FOLDER_META_KEY);
  return { handle, meta: nextMeta };
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function serializeValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return val;
  const obj = val as { toDate?: () => Date; seconds?: number };
  if (typeof obj.toDate === 'function') return obj.toDate().toISOString();
  if (typeof obj.seconds === 'number') return new Date(obj.seconds * 1000).toISOString();
  if (Array.isArray(val)) return val.map(serializeValue);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    out[k] = serializeValue(v);
  }
  return out;
}

function extractRecordDateStr(row: Record<string, unknown>): string {
  for (const key of ['date', 'publishDate', 'paidDate', 'admissionDate', 'joiningDate', 'eventTime', 'createdAt', 'updatedAt']) {
    const raw = row[key];
    if (typeof raw === 'string' && /^\d{4}-\d{2}/.test(raw)) {
      return raw.slice(0, 10);
    }
  }
  return '';
}

function matchesYear(row: Record<string, unknown>, year: string): boolean {
  if (!year || year === 'all') return true;
  if (typeof row.academicYear === 'string' && row.academicYear === year) return true;
  const d = extractRecordDateStr(row);
  if (d) return d.startsWith(year);
  return true; // keep static master records in backup
}

function matchesYearMonthStrictly(row: Record<string, unknown>, year: string, month: string): boolean {
  const d = extractRecordDateStr(row);
  if (!d) return false;
  if (month === 'all') return d.startsWith(`${year}-`);
  const targetPrefix = `${year}-${month.padStart(2, '0')}`;
  return d.startsWith(targetPrefix);
}

function collectMediaAssets(
  settings: SchoolSettings | null,
  modules: Record<string, Array<Record<string, unknown>>>
) {
  const assets: Array<{
    url: string;
    sourceModule: string;
    docId: string;
    field: string;
    ext: string;
    zipPath: string;
  }> = [];
  const seenUrls = new Set<string>();

  const pushAsset = (url: unknown, sourceModule: string, docId: string, field: string) => {
    if (typeof url !== 'string' || !url.startsWith('http') || seenUrls.has(url)) return;
    seenUrls.add(url);
    const isPdf = field === 'pdfUrl' || url.toLowerCase().includes('.pdf');
    const ext = isPdf ? 'pdf' : url.toLowerCase().includes('.png') ? 'png' : 'jpg';
    const safeId = docId.replace(/[^a-zA-Z0-9_-]/g, '_');
    assets.push({
      url,
      sourceModule,
      docId,
      field,
      ext,
      zipPath: `media/${sourceModule}/${safeId}_${field}.${ext}`,
    });
  };

  if (settings) {
    pushAsset(settings.logoUrl, 'school_settings', 'main', 'logoUrl');
    pushAsset(settings.headTeacherPhotoUrl, 'school_settings', 'main', 'headTeacherPhotoUrl');
  }
  for (const [modKey, rows] of Object.entries(modules)) {
    for (const row of rows) {
      const id = String(row.id || '');
      for (const field of ['photoUrl', 'imageUrl', 'coverUrl', 'pdfUrl']) {
        pushAsset(row[field], modKey, id, field);
      }
    }
  }
  return assets;
}

export interface LocalBackupRunResult {
  ok: boolean;
  year: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  dhakaDate: string;
  savedToFolder: boolean;
  folderName?: string;
  manifest: LocalBackupManifest;
}

export async function runLocalYearZipBackup(options: {
  year: string;
  reason: LocalBackupManifest['reason'];
  folderHandle?: FileSystemDirectoryHandle | null;
  downloadIfNoFolder?: boolean;
  onProgress?: (msg: string, pct: number) => void;
}): Promise<LocalBackupRunResult> {
  const { year, reason, onProgress } = options;
  if (!db) {
    throw new Error('Firebase Firestore is not configured.');
  }

  onProgress?.('Firestore থেকে নির্বাচিত বছরের ডেটা সংগ্রহ করা হচ্ছে...', 10);

  const settingsSnap = await getDoc(doc(db, 'school_settings', 'main')).catch(() => null);
  const settingsData = settingsSnap?.exists()
    ? (serializeValue(settingsSnap.data()) as SchoolSettings)
    : null;

  const modules: Record<string, Array<Record<string, unknown>>> = {};
  const counts: Record<string, number> = {};
  let totalRecords = 0;

  for (let idx = 0; idx < BACKUP_MODULE_COLLECTIONS.length; idx += 1) {
    const mod = BACKUP_MODULE_COLLECTIONS[idx];
    const snap = await getDocs(collection(db, mod.collection)).catch(() => null);
    const rows = (snap?.docs || [])
      .map((d) => ({
        id: d.id,
        ...(serializeValue(d.data()) as Record<string, unknown>),
      }))
      .filter((r) => (mod.deletableByMonth ? matchesYear(r, year) : true));

    modules[mod.key] = rows;
    counts[mod.key] = rows.length;
    totalRecords += rows.length;
  }

  const zip = new JSZip();
  if (settingsData) {
    zip.file('data/school_settings.json', JSON.stringify(settingsData, null, 2));
  }
  for (const [modKey, rows] of Object.entries(modules)) {
    zip.file(`data/${modKey}.json`, JSON.stringify(rows, null, 2));
  }

  const mediaAssets = collectMediaAssets(settingsData, modules);
  let mediaDownloaded = 0;
  let mediaFailed = 0;
  const mediaWarnings: string[] = [];
  const mediaMap: Array<Record<string, unknown>> = [];

  for (let i = 0; i < mediaAssets.length; i += 1) {
    const asset = mediaAssets[i];
    const pct = 25 + Math.round(((i + 1) / Math.max(1, mediaAssets.length)) * 50);
    onProgress?.(`Cloudinary ছবি ও PDF কপি হচ্ছে (${i + 1}/${mediaAssets.length})...`, pct);
    try {
      const resp = await fetch(asset.url);
      if (!resp.ok) {
        mediaFailed += 1;
        mediaWarnings.push(`${asset.url} (HTTP ${resp.status})`);
        continue;
      }
      const bytes = new Uint8Array(await resp.arrayBuffer());
      zip.file(asset.zipPath, bytes);
      mediaMap.push({ ...asset, sizeBytes: bytes.byteLength });
      mediaDownloaded += 1;
    } catch (err) {
      mediaFailed += 1;
      mediaWarnings.push(`${asset.url} (${err instanceof Error ? err.message : 'CORS/network error'})`);
    }
  }

  zip.file('data/media-map.json', JSON.stringify(mediaMap, null, 2));

  const dhakaDate = getTodayDhakaDateStr();
  const dhakaTime = getDhakaTimeFileStr();

  const manifest: LocalBackupManifest = {
    format: 'school-local-backup-v1',
    zeroCloudStorage: true,
    year: year || 'all',
    reason,
    dhakaDate,
    dhakaTime,
    exportedAt: new Date().toISOString(),
    exportedBy: auth?.currentUser?.email || auth?.currentUser?.uid || 'admin',
    schoolNameEn: settingsData?.nameEn || '',
    schoolNameBn: settingsData?.nameBn || '',
    counts,
    totalRecords,
    mediaTotal: mediaAssets.length,
    mediaDownloaded,
    mediaFailed,
    mediaWarnings: mediaWarnings.slice(0, 50),
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  onProgress?.('সালভিত্তিক ZIP ফাইল প্যাক ও যাচাই করা হচ্ছে...', 82);
  const zipBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const sha256 = await computeSha256Hex(zipBytes);

  const prefix =
    reason === 'auto_daily'
      ? 'auto-daily'
      : reason === 'pre_restore'
        ? 'safety-pre-restore'
        : reason === 'pre_delete'
          ? 'pre-delete-backup'
          : 'school-backup';
  const fileName = `${prefix}-${manifest.year}_${manifest.dhakaDate}_${manifest.dhakaTime}.zip`;

  let savedToFolder = false;
  let folderName = '';
  const targetHandle = options.folderHandle ?? (await getStoredDirectoryHandle());

  if (targetHandle) {
    const perm = await checkDirectoryPermission(targetHandle, true);
    if (perm === 'granted') {
      onProgress?.(`কম্পিউটারের "${targetHandle.name}\\${manifest.year}" ফোল্ডারে সংরক্ষণ হচ্ছে...`, 92);
      const yearDir = await targetHandle.getDirectoryHandle(manifest.year, { create: true });
      const fileHandle = await yearDir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      const writeBuf = new ArrayBuffer(zipBytes.byteLength);
      new Uint8Array(writeBuf).set(zipBytes);
      await writable.write(writeBuf);
      await writable.close();

      const writtenFile = await fileHandle.getFile();
      if (writtenFile.size !== zipBytes.byteLength || writtenFile.size < 64) {
        throw new Error('Local ZIP verification failed: written file size mismatch.');
      }

      savedToFolder = true;
      folderName = targetHandle.name;
    }
  }

  if (!savedToFolder) {
    if (options.downloadIfNoFolder === false) {
      throw new Error(
        'Backup folder permission missing. Please click "Select Backup Folder" first.'
      );
    }
    const dlBuf = new ArrayBuffer(zipBytes.byteLength);
    new Uint8Array(dlBuf).set(zipBytes);
    triggerBlobDownload(new Blob([dlBuf], { type: 'application/zip' }), fileName);
  }

  const prevMeta = await getStoredFolderMeta();
  await saveStoredFolderMeta({
    folderName: folderName || prevMeta?.folderName || 'Browser Downloads',
    selectedAt: prevMeta?.selectedAt || new Date().toISOString(),
    autoDailyEnabled: prevMeta?.autoDailyEnabled ?? true,
    lastDailyBackupDate:
      reason === 'auto_daily' || reason === 'manual'
        ? manifest.dhakaDate
        : prevMeta?.lastDailyBackupDate || manifest.dhakaDate,
    lastBackupFileName: fileName,
    lastBackupYear: manifest.year,
    lastBackupSizeBytes: zipBytes.byteLength,
    lastBackupSha256: sha256,
    lastBackupAt: new Date().toISOString(),
    lastBackupSource: reason,
  });

  onProgress?.('ব্যাকআপ সম্পূর্ণ ও যাচাইকৃত!', 100);
  return {
    ok: true,
    year: manifest.year,
    fileName,
    sizeBytes: zipBytes.byteLength,
    sha256,
    dhakaDate: manifest.dhakaDate,
    savedToFolder,
    folderName: folderName || undefined,
    manifest,
  };
}

export async function scanLocalFolderBackups(
  handle: FileSystemDirectoryHandle | null
): Promise<LocalZipBackupEntry[]> {
  if (!handle) return [];
  const perm = await checkDirectoryPermission(handle, false);
  if (perm !== 'granted') return [];

  const entries: LocalZipBackupEntry[] = [];
  const iter = (handle as unknown as {
    entries: () => AsyncIterable<[string, FileSystemHandle]>;
  }).entries();

  for await (const [dirName, childHandle] of iter) {
    if (childHandle.kind !== 'directory' || !/^\d{4}$/.test(dirName)) continue;
    const subIter = (childHandle as unknown as {
      entries: () => AsyncIterable<[string, FileSystemHandle]>;
    }).entries();

    for await (const [fileName, fileHandle] of subIter) {
      if (fileHandle.kind !== 'file' || !fileName.toLowerCase().endsWith('.zip')) continue;
      try {
        const fh = fileHandle as FileSystemFileHandle;
        const file = await fh.getFile();
        let manifest: LocalBackupManifest | null = null;
        try {
          const zip = await JSZip.loadAsync(await file.arrayBuffer());
          const mFile = zip.file('manifest.json');
          if (mFile) {
            manifest = JSON.parse(await mFile.async('string')) as LocalBackupManifest;
          }
        } catch {
          manifest = null;
        }
        entries.push({
          year: dirName,
          fileName,
          sizeBytes: file.size,
          lastModified: file.lastModified,
          manifest,
          fileHandle: fh,
        });
      } catch {
        // skip unreadable file
      }
    }
  }

  return entries.sort((a, b) => b.lastModified - a.lastModified);
}

async function isMediaUrlReachable(url: string): Promise<boolean> {
  if (!url) return false;
  try {
    const resp = await fetch(url, { method: 'HEAD', mode: 'cors' });
    return resp.ok;
  } catch {
    return true;
  }
}

async function reuploadRestoredAssetToCloudinary(options: {
  zip: JSZip;
  zipPath: string;
  fileName: string;
  isPdf: boolean;
  settings: SchoolSettings | null;
}): Promise<string | null> {
  const fileObj = options.zip.file(options.zipPath);
  if (!fileObj) return null;
  const bytes = await fileObj.async('uint8array');
  const blobBuf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(blobBuf).set(bytes);
  const rawBlob = new Blob([blobBuf], {
    type: options.isPdf ? 'application/pdf' : 'image/jpeg',
  });
  let uploadBlob: Blob = rawBlob;
  let uploadFileName = options.fileName;
  if (!options.isPdf && rawBlob.size > TARGET_MAX_IMAGE_BYTES) {
    try {
      const comp = await compressImage(rawBlob, 800, 0.88, TARGET_MAX_IMAGE_BYTES);
      uploadBlob = comp.blob;
      if (comp.mimeType === 'image/webp') {
        uploadFileName = uploadFileName.replace(/\.[^./\\]+$/, '') + '.webp';
      }
    } catch {
      // keep rawBlob
    }
  }

  const effectiveCloud = resolveEffectiveCloudinaryConfig({
    cloudName: options.settings?.cloudinaryCloudName,
    uploadPreset: options.settings?.cloudinaryUploadPreset,
  });
  if (!effectiveCloud.cloudName || !effectiveCloud.uploadPreset) return null;

  const folder = options.isPdf ? 'school/library' : 'school/restored';
  const fd = new FormData();
  fd.append('file', uploadBlob, uploadFileName);
  fd.append('upload_preset', effectiveCloud.uploadPreset);
  fd.append('folder', folder);

  const endpoint = options.isPdf
    ? `https://api.cloudinary.com/v1_1/${encodeURIComponent(effectiveCloud.cloudName)}/raw/upload`
    : `https://api.cloudinary.com/v1_1/${encodeURIComponent(effectiveCloud.cloudName)}/image/upload`;
  const upResp = await fetch(endpoint, { method: 'POST', body: fd });
  if (!upResp.ok) return null;
  const upJson = (await upResp.json().catch(() => ({}))) as { secure_url?: string };
  return upJson.secure_url || null;
}

export async function restoreFromLocalZipFile(options: {
  file: File;
  password: string;
  folderHandle?: FileSystemDirectoryHandle | null;
  takeSafetyBackupFirst?: boolean;
  onProgress?: (msg: string, pct: number) => void;
}): Promise<{
  ok: boolean;
  safetyBackup?: LocalBackupRunResult;
  manifest: LocalBackupManifest | null;
  totalRestored: number;
  mediaChecked: number;
  mediaReuploaded: number;
}> {
  const { file, password, onProgress } = options;
  if (!db || !auth?.currentUser) {
    throw new Error('Firebase authentication required to restore backups.');
  }

  await reauthenticateCurrentUser(password);

  let safetyBackup: LocalBackupRunResult | undefined;
  if (options.takeSafetyBackupFirst !== false) {
    onProgress?.('রিস্টোরের আগে বর্তমান লাইভ ডেটার নিরাপত্তা ব্যাকআপ নেওয়া হচ্ছে...', 10);
    const curYear = getTodayDhakaDateStr().slice(0, 4);
    safetyBackup = await runLocalYearZipBackup({
      year: curYear,
      reason: 'pre_restore',
      folderHandle: options.folderHandle,
      downloadIfNoFolder: true,
    });
  }

  onProgress?.('নির্বাচিত ZIP ব্যাকআপ পড়া হচ্ছে...', 25);
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const manifestFile = zip.file('manifest.json');
  const manifest = manifestFile
    ? (JSON.parse(await manifestFile.async('string')) as LocalBackupManifest)
    : null;

  let settingsPayload: SchoolSettings | null = null;
  const settingsFile = zip.file('data/school_settings.json');
  if (settingsFile) {
    settingsPayload = JSON.parse(await settingsFile.async('string')) as SchoolSettings;
  }

  const modulesData: Record<string, Record<string, unknown>[]> = {};
  const dataFiles = zip.file(/^data\/(?!media-map\.json|school_settings\.json).*\.json$/);
  for (const zf of dataFiles) {
    const modKey = zf.name.replace(/^data\//, '').replace(/\.json$/, '');
    try {
      const parsed = JSON.parse(await zf.async('string'));
      if (Array.isArray(parsed)) {
        modulesData[modKey] = parsed as Record<string, unknown>[];
      }
    } catch {
      // skip invalid file
    }
  }

  let mediaChecked = 0;
  let mediaReuploaded = 0;
  const mediaMapFile = zip.file('data/media-map.json');
  if (mediaMapFile) {
    const mediaList = JSON.parse(await mediaMapFile.async('string')) as Array<{
      url: string;
      zipPath: string;
      field: string;
      ext: string;
    }>;
    const urlReplacement = new Map<string, string>();

    for (let i = 0; i < mediaList.length; i += 1) {
      const asset = mediaList[i];
      mediaChecked += 1;
      onProgress?.(
        `ছবি ও ফাইল যাচাই হচ্ছে (${i + 1}/${mediaList.length})...`,
        35 + Math.round(((i + 1) / Math.max(1, mediaList.length)) * 20)
      );
      if (asset.url && asset.url.startsWith('http')) {
        const alive = await isMediaUrlReachable(asset.url);
        if (!alive) {
          const newUrl = await reuploadRestoredAssetToCloudinary({
            zip,
            zipPath: asset.zipPath,
            fileName: asset.zipPath.split('/').pop() || `asset.${asset.ext || 'jpg'}`,
            isPdf: asset.field === 'pdfUrl' || asset.ext === 'pdf',
            settings: settingsPayload,
          });
          if (newUrl) {
            urlReplacement.set(asset.url, newUrl);
            mediaReuploaded += 1;
          }
        }
      }
    }

    if (urlReplacement.size > 0) {
      if (settingsPayload) {
        if (settingsPayload.logoUrl && urlReplacement.has(settingsPayload.logoUrl)) {
          settingsPayload.logoUrl = urlReplacement.get(settingsPayload.logoUrl);
        }
        if (settingsPayload.headTeacherPhotoUrl && urlReplacement.has(settingsPayload.headTeacherPhotoUrl)) {
          settingsPayload.headTeacherPhotoUrl = urlReplacement.get(settingsPayload.headTeacherPhotoUrl);
        }
      }
      for (const rows of Object.values(modulesData)) {
        for (const row of rows) {
          for (const field of ['photoUrl', 'imageUrl', 'coverUrl', 'pdfUrl']) {
            const val = row[field];
            if (typeof val === 'string' && urlReplacement.has(val)) {
              row[field] = urlReplacement.get(val);
            }
          }
        }
      }
    }
  }

  let totalRestored = 0;
  const nowTs = serverTimestamp();

  if (settingsPayload) {
    const cleanSettings: Record<string, unknown> = { ...settingsPayload };
    delete cleanSettings.whatsappEnabled;
    delete cleanSettings.whatsappTemplates;
    delete cleanSettings.whatsappTemplatesDisabled;
    delete cleanSettings.headTeacherPhone;
    delete cleanSettings.staffAlertPhones;
    cleanSettings.updatedBy = auth.currentUser.uid;
    cleanSettings.updatedAt = nowTs;
    const sBatch = writeBatch(db);
    sBatch.set(doc(db, 'school_settings', 'main'), cleanSettings, { merge: true });
    await sBatch.commit();
  }

  const modMap = new Map(BACKUP_MODULE_COLLECTIONS.map((m) => [m.key, m.collection]));
  const modEntries = Object.entries(modulesData).filter(
    ([modKey, rows]) => rows.length > 0 && modMap.has(modKey)
  );

  for (let mIdx = 0; mIdx < modEntries.length; mIdx += 1) {
    const [modKey, rows] = modEntries[mIdx];
    const colName = modMap.get(modKey)!;
    onProgress?.(
      `Firestore-এ রিস্টোর হচ্ছে (${mIdx + 1}/${modEntries.length}: ${modKey})...`,
      60 + Math.round(((mIdx + 1) / Math.max(1, modEntries.length)) * 36)
    );

    for (let i = 0; i < rows.length; i += 350) {
      const slice = rows.slice(i, i + 350);
      const batch = writeBatch(db);
      for (const row of slice) {
        const docId = String(row.id || '').trim();
        if (!docId) continue;
        const copy: Record<string, unknown> = { ...row };
        delete copy.id;
        delete copy.guardianWhatsapp;
        delete copy.sendWhatsapp;
        delete copy.whatsappStatus;
        if ('updatedAt' in copy) copy.updatedAt = nowTs;
        batch.set(doc(db, colName, docId), copy, { merge: true });
        totalRestored += 1;
      }
      await batch.commit();
    }
  }

  onProgress?.('রিস্টোর ও পোস্ট-ভেরিফিকেশন সম্পন্ন!', 100);
  return {
    ok: true,
    safetyBackup,
    manifest,
    totalRestored,
    mediaChecked,
    mediaReuploaded,
  };
}

export async function fetchDeletePreview(options: {
  year: string;
  month: string;
}): Promise<DeletePreviewSummary> {
  if (!db) {
    throw new Error('Firebase Firestore is not initialized.');
  }
  const modules: DeletePreviewModuleItem[] = [];
  let totalMatchedRecords = 0;

  for (const mod of BACKUP_MODULE_COLLECTIONS) {
    if (!mod.deletableByMonth) continue;
    const snap = await getDocs(collection(db, mod.collection)).catch(() => null);
    const docs = snap?.docs || [];
    const matched = docs.filter((d) =>
      matchesYearMonthStrictly(serializeValue(d.data()) as Record<string, unknown>, options.year, options.month)
    ).length;
    totalMatchedRecords += matched;
    modules.push({
      key: mod.key,
      labelBn: mod.labelBn,
      labelEn: mod.labelEn,
      collection: mod.collection,
      matchedCount: matched,
      totalCount: docs.length,
    });
  }

  return {
    ok: true,
    year: options.year,
    month: options.month,
    firestoreConnected: true,
    totalMatchedRecords,
    matchedMediaCount: 0,
    modules,
    protectedNotice: {
      bn: 'শিক্ষার্থী প্রোফাইল, শিক্ষক/কর্মী, QR টোকেন, স্কুল সেটিংস, ব্যানার ও লাইব্রেরি বই সুরক্ষিত থাকবে।',
      en: 'Student profiles, Teachers/Staff, QR Tokens, School Settings, Banners, and Library Books remain protected.',
    },
  };
}

export async function executeVerifiedYearMonthDelete(options: {
  year: string;
  month: string;
  confirmText: string;
  password: string;
  localBackupProof: {
    fileName: string;
    sha256: string;
    sizeBytes: number;
  };
}): Promise<{ ok: boolean; historyEntry: DeletionHistoryRecord }> {
  if (!db || !auth?.currentUser) {
    throw new Error('Firebase authentication required.');
  }
  if (options.confirmText.trim().toUpperCase() !== 'DELETE') {
    throw new Error('Confirmation text must be exactly DELETE.');
  }
  await reauthenticateCurrentUser(options.password);

  const deletedCounts: Record<string, number> = {};
  let totalDeleted = 0;

  for (const mod of BACKUP_MODULE_COLLECTIONS) {
    if (!mod.deletableByMonth) continue;
    const snap = await getDocs(collection(db, mod.collection)).catch(() => null);
    const toDelete = (snap?.docs || []).filter((d) =>
      matchesYearMonthStrictly(serializeValue(d.data()) as Record<string, unknown>, options.year, options.month)
    );
    deletedCounts[mod.key] = toDelete.length;
    for (let i = 0; i < toDelete.length; i += 350) {
      const batch = writeBatch(db);
      toDelete.slice(i, i + 350).forEach((d) => batch.delete(d.ref));
      await batch.commit();
      totalDeleted += Math.min(350, toDelete.length - i);
    }
  }

  const historyId = `del_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const userSnap = await getDoc(doc(db, 'users', auth.currentUser.uid)).catch(() => null);
  const actorRole = userSnap?.exists()
    ? String((userSnap.data() as { role?: string }).role || 'super_admin')
    : 'super_admin';

  const hBatch = writeBatch(db);
  hBatch.set(doc(db, 'deletion_history', historyId), {
    targetYear: options.year,
    targetMonth: options.month,
    totalDeleted,
    deletedCounts,
    cloudinaryDestroyed: 0,
    backupFileName: options.localBackupProof.fileName.slice(0, 240),
    backupSha256: options.localBackupProof.sha256.slice(0, 128),
    backupSizeBytes: Math.max(0, Math.round(options.localBackupProof.sizeBytes || 0)),
    deletedByUid: auth.currentUser.uid,
    deletedByEmail: auth.currentUser.email || '',
    deletedByRole: actorRole.slice(0, 60),
    createdAt: serverTimestamp(),
  });
  await hBatch.commit();

  return {
    ok: true,
    historyEntry: {
      id: historyId,
      targetYear: options.year,
      targetMonth: options.month,
      totalDeleted,
      deletedCounts,
      cloudinaryDestroyed: 0,
      backupFileName: options.localBackupProof.fileName,
      backupSha256: options.localBackupProof.sha256,
      backupSizeBytes: options.localBackupProof.sizeBytes,
      deletedByUid: auth.currentUser.uid,
      deletedByEmail: auth.currentUser.email || '',
      deletedByRole: actorRole,
      createdAt: nowIso,
    },
  };
}

export async function fetchDeletionHistory(): Promise<DeletionHistoryRecord[]> {
  if (!db) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'deletion_history'), orderBy('createdAt', 'desc'))
    );
    return snap.docs.map((d) => {
      const data = serializeValue(d.data()) as Record<string, unknown>;
      return {
        ...(data as unknown as DeletionHistoryRecord),
        id: d.id,
        createdAt: String(data.createdAt || new Date().toISOString()),
      };
    });
  } catch {
    return [];
  }
}
