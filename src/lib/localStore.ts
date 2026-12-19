export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface LocalAuthUser {
  uid: string;
  userId: string;
  email: string;
  displayName: string;
  role: string;
  photoURL?: string;
  emailVerified: boolean;
  providerData: Array<{ providerId: string }>;
}

export interface LocalCredentialEntry {
  uid: string;
  username: string;
  email: string;
  password: string;
  displayName: string;
  role: string;
  linkedStudentId?: string;
  linkedStudentIds?: string[];
  linkedTeacherId?: string;
}

export const DEMO_LOGIN_ACCOUNTS: ReadonlyArray<{
  username: string;
  password: string;
  role: string;
  labelBn: string;
  labelEn: string;
}> = [
  { username: 'superadmin', password: '123456', role: 'super_admin', labelBn: 'সুপার অ্যাডমিন', labelEn: 'Super Admin' },
  { username: 'schooladmin', password: '123456', role: 'school_admin', labelBn: 'স্কুল অ্যাডমিন', labelEn: 'School Admin' },
  { username: 'headteacher', password: '123456', role: 'head_teacher', labelBn: 'প্রধান শিক্ষক', labelEn: 'Head Teacher' },
  { username: 'teacher1', password: '123456', role: 'teacher', labelBn: 'শিক্ষক', labelEn: 'Teacher' },
  { username: 'accountant1', password: '123456', role: 'accountant', labelBn: 'হিসাবরক্ষক', labelEn: 'Accountant' },
  { username: 'receptionist1', password: '123456', role: 'receptionist', labelBn: 'রিসেপশনিস্ট', labelEn: 'Receptionist' },
  { username: 'student1', password: '123456', role: 'student', labelBn: 'শিক্ষার্থী', labelEn: 'Student' },
  { username: 'parent1', password: '123456', role: 'parent', labelBn: 'অভিভাবক', labelEn: 'Parent' },
  { username: 'scanner1', password: '123456', role: 'scanner', labelBn: 'QR স্ক্যানার', labelEn: 'QR Scanner' },
];

type RecordData = Record<string, unknown>;

const SERVER_TS_MARKER = '__LOCAL_SERVER_TIMESTAMP__';
const DOC_ID_SENTINEL = '__LOCAL_DOCUMENT_ID__';

interface ArrayOpMarker {
  __arrayOp: 'union' | 'remove';
  items: unknown[];
}

function isArrayOpMarker(val: unknown): val is ArrayOpMarker {
  return (
    typeof val === 'object' &&
    val !== null &&
    '__arrayOp' in val &&
    Array.isArray((val as ArrayOpMarker).items)
  );
}

export function serverTimestamp(): string {
  return SERVER_TS_MARKER;
}

export function documentId(): string {
  return DOC_ID_SENTINEL;
}

export function arrayUnion(...items: unknown[]): unknown {
  return { __arrayOp: 'union', items } satisfies ArrayOpMarker;
}

export function arrayRemove(...items: unknown[]): unknown {
  return { __arrayOp: 'remove', items } satisfies ArrayOpMarker;
}

export interface LocalDbHandle {
  readonly __localStore: true;
}

export const localDb: LocalDbHandle = { __localStore: true };

export interface LocalDocRef {
  kind: 'doc';
  collection: string;
  id: string;
  path: string;
}

export interface LocalCollectionRef {
  kind: 'collection';
  collection: string;
  path: string;
}

export type WhereFilterOp =
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | 'in'
  | 'not-in'
  | 'array-contains'
  | 'array-contains-any';

export type QueryConstraint =
  | { kind: 'where'; field: string; op: WhereFilterOp; value: unknown }
  | { kind: 'orderBy'; field: string; direction: 'asc' | 'desc' }
  | { kind: 'limit'; count: number };

export interface LocalQuery {
  kind: 'query';
  collection: string;
  path: string;
  constraints: QueryConstraint[];
}

export interface LocalDocSnapshot {
  id: string;
  ref: LocalDocRef;
  exists: () => boolean;
  data: () => RecordData | undefined;
}

export interface LocalQueryDocSnapshot {
  id: string;
  ref: LocalDocRef;
  exists: () => true;
  data: () => RecordData;
}

export interface LocalQuerySnapshot {
  docs: LocalQueryDocSnapshot[];
  empty: boolean;
  size: number;
  forEach: (cb: (doc: LocalQueryDocSnapshot) => void) => void;
}

export function collection(_db: unknown, name: string): LocalCollectionRef {
  return { kind: 'collection', collection: name, path: name };
}

export function doc(
  dbOrCol: unknown,
  collectionOrId?: string,
  docId?: string
): LocalDocRef {
  if (
    dbOrCol &&
    typeof dbOrCol === 'object' &&
    'kind' in dbOrCol &&
    (dbOrCol as LocalCollectionRef).kind === 'collection'
  ) {
    const colName = (dbOrCol as LocalCollectionRef).collection;
    const id = collectionOrId || `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    return { kind: 'doc', collection: colName, id, path: `${colName}/${id}` };
  }
  const colName = collectionOrId || 'default';
  const id = docId || `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return { kind: 'doc', collection: colName, id, path: `${colName}/${id}` };
}

export function where(field: string, op: WhereFilterOp, value: unknown): QueryConstraint {
  return { kind: 'where', field, op, value };
}

export function orderBy(field: string, direction: 'asc' | 'desc' = 'asc'): QueryConstraint {
  return { kind: 'orderBy', field, direction };
}

export function limit(count: number): QueryConstraint {
  return { kind: 'limit', count };
}

export function query(
  target: LocalCollectionRef | LocalQuery,
  ...constraints: QueryConstraint[]
): LocalQuery {
  const prev = target.kind === 'query' ? target.constraints : [];
  return {
    kind: 'query',
    collection: target.collection,
    path: target.path,
    constraints: [...prev, ...constraints],
  };
}

function cloneDeep<T>(val: T): T {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => cloneDeep(item)) as unknown as T;
  if (val instanceof Date) return new Date(val.getTime()) as unknown as T;
  const out: RecordData = {};
  for (const [k, v] of Object.entries(val as RecordData)) {
    if (v !== undefined) {
      out[k] = cloneDeep(v);
    }
  }
  return out as T;
}

function resolveFieldValue(incoming: unknown, existing: unknown): unknown {
  if (incoming === SERVER_TS_MARKER) {
    return new Date().toISOString();
  }
  if (isArrayOpMarker(incoming)) {
    const base = Array.isArray(existing) ? existing.slice() : [];
    if (incoming.__arrayOp === 'union') {
      const next = base.slice();
      for (const item of incoming.items) {
        if (!next.some((x) => JSON.stringify(x) === JSON.stringify(item))) {
          next.push(cloneDeep(item));
        }
      }
      return next;
    }
    return base.filter(
      (x) => !incoming.items.some((rem) => JSON.stringify(x) === JSON.stringify(rem))
    );
  }
  if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
    const obj = incoming as RecordData;
    const prevObj =
      existing && typeof existing === 'object' && !Array.isArray(existing)
        ? (existing as RecordData)
        : {};
    const out: RecordData = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = resolveFieldValue(v, prevObj[k]);
      }
    }
    return out;
  }
  return cloneDeep(incoming);
}

function getNestedField(obj: RecordData, field: string, id: string): unknown {
  if (field === DOC_ID_SENTINEL || field === '__name__') return id;
  if (!field.includes('.')) return obj[field];
  const parts = field.split('.');
  let curr: unknown = obj;
  for (const part of parts) {
    if (!curr || typeof curr !== 'object') return undefined;
    curr = (curr as RecordData)[part];
  }
  return curr;
}

function setNestedField(target: RecordData, field: string, value: unknown): void {
  if (!field.includes('.')) {
    if (value === undefined) {
      delete target[field];
    } else {
      target[field] = resolveFieldValue(value, target[field]);
    }
    return;
  }
  const parts = field.split('.');
  let curr: RecordData = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i];
    if (!curr[part] || typeof curr[part] !== 'object' || Array.isArray(curr[part])) {
      curr[part] = {};
    }
    curr = curr[part] as RecordData;
  }
  const leaf = parts[parts.length - 1];
  if (value === undefined) {
    delete curr[leaf];
  } else {
    curr[leaf] = resolveFieldValue(value, curr[leaf]);
  }
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

function matchesWhere(docId: string, data: RecordData, c: Extract<QueryConstraint, { kind: 'where' }>): boolean {
  const actual = getNestedField(data, c.field, docId);
  const expected = c.value;
  switch (c.op) {
    case '==':
      return actual === expected;
    case '!=':
      return actual !== expected;
    case '<':
      return compareValues(actual, expected) < 0;
    case '<=':
      return compareValues(actual, expected) <= 0;
    case '>':
      return compareValues(actual, expected) > 0;
    case '>=':
      return compareValues(actual, expected) >= 0;
    case 'in':
      return Array.isArray(expected) && expected.includes(actual);
    case 'not-in':
      return Array.isArray(expected) && !expected.includes(actual);
    case 'array-contains':
      return Array.isArray(actual) && actual.includes(expected);
    case 'array-contains-any':
      return (
        Array.isArray(actual) &&
        Array.isArray(expected) &&
        expected.some((item) => actual.includes(item))
      );
    default:
      return true;
  }
}

// ============================================================
// Pure In-Memory Store State (Resets On Page Refresh)
// ============================================================
const collectionsMap = new Map<string, Map<string, RecordData>>();
const listenersByCollection = new Map<string, Set<() => void>>();

const credentialStore = new Map<string, LocalCredentialEntry>();
let activeAuthUser: LocalAuthUser | null = null;
const authListeners = new Set<(user: LocalAuthUser | null) => void>();

let seederCallback: (() => void) | null = null;
let seededOnce = false;

function getOrCreateCollection(name: string): Map<string, RecordData> {
  ensureSeeded();
  let col = collectionsMap.get(name);
  if (!col) {
    col = new Map<string, RecordData>();
    collectionsMap.set(name, col);
  }
  return col;
}

function getRawCollection(name: string): Map<string, RecordData> {
  let col = collectionsMap.get(name);
  if (!col) {
    col = new Map<string, RecordData>();
    collectionsMap.set(name, col);
  }
  return col;
}

function notifyCollections(names: Iterable<string>): void {
  const unique = new Set(names);
  unique.forEach((colName) => {
    const subs = listenersByCollection.get(colName);
    if (!subs) return;
    subs.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        console.error('Local store listener error:', err);
      }
    });
  });
}

function notifyAuth(): void {
  const snapshot = activeAuthUser ? { ...activeAuthUser } : null;
  authListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch (err) {
      console.error('Local auth listener error:', err);
    }
  });
}

export function normalizeLocalUsername(raw: string): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean.endsWith('@portal.local')) return clean.replace(/@portal\.local$/, '');
  return clean;
}

function seedDefaultCredentials(): void {
  credentialStore.clear();
  const nowIso = new Date().toISOString();
  const usersCol = getRawCollection('users');
  const adminsCol = getRawCollection('admins');

  const entries: LocalCredentialEntry[] = [
    {
      uid: 'local_super_admin',
      username: 'superadmin',
      email: 'superadmin@school.local',
      password: '123456',
      displayName: 'সুপার অ্যাডমিন (Demo)',
      role: 'super_admin',
    },
    {
      uid: 'local_school_admin',
      username: 'schooladmin',
      email: 'schooladmin@school.local',
      password: '123456',
      displayName: 'স্কুল অ্যাডমিন (Demo)',
      role: 'school_admin',
    },
    {
      uid: 'local_head_teacher',
      username: 'headteacher',
      email: 'headteacher@school.local',
      password: '123456',
      displayName: 'ড. শামসুন নাহার বেগম',
      role: 'head_teacher',
      linkedTeacherId: 'demo_teacher_1',
    },
    {
      uid: 'local_teacher_1',
      username: 'teacher1',
      email: 'teacher1@school.local',
      password: '123456',
      displayName: 'মোঃ তানভীর আহমেদ',
      role: 'teacher',
      linkedTeacherId: 'demo_teacher_2',
    },
    {
      uid: 'local_staff_1',
      username: 'staff1',
      email: 'staff1@school.local',
      password: '123456',
      displayName: 'অফিস সহকারী',
      role: 'staff',
    },
    {
      uid: 'local_accountant_1',
      username: 'accountant1',
      email: 'accountant1@school.local',
      password: '123456',
      displayName: 'হিসাবরক্ষক',
      role: 'accountant',
    },
    {
      uid: 'local_receptionist_1',
      username: 'receptionist1',
      email: 'receptionist1@school.local',
      password: '123456',
      displayName: 'রিসেপশনিস্ট',
      role: 'receptionist',
    },
    {
      uid: 'local_student_1',
      username: 'student1',
      email: 'student1@school.local',
      password: '123456',
      displayName: 'রাফসান করিম',
      role: 'student',
      linkedStudentId: 'demo_student_1',
    },
    {
      uid: 'local_parent_1',
      username: 'parent1',
      email: 'parent1@school.local',
      password: '123456',
      displayName: 'করিম উদ্দিন আহমেদ',
      role: 'parent',
      linkedStudentId: 'demo_student_1',
      linkedStudentIds: ['demo_student_1'],
    },
    {
      uid: 'local_scanner_1',
      username: 'scanner1',
      email: 'scanner1@school.local',
      password: '123456',
      displayName: 'গেট QR স্ক্যানার',
      role: 'scanner',
    },
  ];

  for (const e of entries) {
    credentialStore.set(e.username, e);
    usersCol.set(e.uid, {
      uid: e.uid,
      userId: e.username,
      displayName: e.displayName,
      email: e.email,
      role: e.role,
      assignmentStatus: e.linkedStudentId || e.linkedTeacherId ? 'linked' : 'assigned',
      isPrimarySuperAdmin: e.role === 'super_admin',
      accountStatus: 'active',
      emailVerified: true,
      providerId: 'local',
      lastLoginAt: nowIso,
      ...(e.linkedStudentId ? { linkedStudentId: e.linkedStudentId } : {}),
      ...(e.linkedStudentIds ? { linkedStudentIds: e.linkedStudentIds } : {}),
      ...(e.linkedTeacherId ? { linkedTeacherId: e.linkedTeacherId } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    if (e.role === 'super_admin' || e.role === 'school_admin') {
      adminsCol.set(e.uid, {
        uid: e.uid,
        email: e.email,
        role: e.role,
        createdAt: nowIso,
      });
    }
  }
}

export function registerInitialStoreSeeder(fn: () => void): void {
  seederCallback = fn;
}

export function seedRawDoc(collectionName: string, docId: string, data: RecordData): void {
  const col = getRawCollection(collectionName);
  col.set(docId, resolveFieldValue(data, undefined) as RecordData);
}

export function ensureSeeded(): void {
  if (seededOnce) return;
  seededOnce = true;
  seedDefaultCredentials();
  if (seederCallback) {
    seederCallback();
  }
}

export function resetAllLocalData(): void {
  const prevCollections = Array.from(collectionsMap.keys());
  collectionsMap.clear();
  seededOnce = false;
  ensureSeeded();
  const nextCollections = Array.from(collectionsMap.keys());
  notifyCollections([...prevCollections, ...nextCollections, ...listenersByCollection.keys()]);
}

// ============================================================
// Read / Write / Batch / Subscribe Operations
// ============================================================
function applySetInternal(
  colName: string,
  docId: string,
  data: RecordData,
  merge?: boolean
): void {
  const col = getOrCreateCollection(colName);
  const existing = col.get(docId);
  if (merge && existing) {
    const next = cloneDeep(existing);
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined) {
        setNestedField(next, k, v);
      }
    }
    col.set(docId, next);
  } else {
    const next = resolveFieldValue(data, existing) as RecordData;
    col.set(docId, next);
  }
}

function applyUpdateInternal(colName: string, docId: string, patch: RecordData): void {
  const col = getOrCreateCollection(colName);
  const existing = col.get(docId) ? cloneDeep(col.get(docId)!) : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) {
      setNestedField(existing, k, v);
    }
  }
  col.set(docId, existing);
}

function applyDeleteInternal(colName: string, docId: string): void {
  const col = getOrCreateCollection(colName);
  col.delete(docId);
}

function executeQuery(target: LocalCollectionRef | LocalQuery): LocalQuerySnapshot {
  const col = getOrCreateCollection(target.collection);
  let rows: Array<{ id: string; data: RecordData }> = [];
  col.forEach((data, id) => {
    rows.push({ id, data });
  });

  if (target.kind === 'query') {
    for (const c of target.constraints) {
      if (c.kind === 'where') {
        rows = rows.filter((r) => matchesWhere(r.id, r.data, c));
      }
    }
    const orderConstraints = target.constraints.filter(
      (c): c is Extract<QueryConstraint, { kind: 'orderBy' }> => c.kind === 'orderBy'
    );
    if (orderConstraints.length > 0) {
      rows.sort((a, b) => {
        for (const oc of orderConstraints) {
          const av = getNestedField(a.data, oc.field, a.id);
          const bv = getNestedField(b.data, oc.field, b.id);
          const cmp = compareValues(av, bv);
          if (cmp !== 0) return oc.direction === 'desc' ? -cmp : cmp;
        }
        return 0;
      });
    }
    const limitConstraint = target.constraints.find(
      (c): c is Extract<QueryConstraint, { kind: 'limit' }> => c.kind === 'limit'
    );
    if (limitConstraint) {
      rows = rows.slice(0, Math.max(0, limitConstraint.count));
    }
  }

  const docs: LocalQueryDocSnapshot[] = rows.map((r) => ({
    id: r.id,
    ref: { kind: 'doc', collection: target.collection, id: r.id, path: `${target.collection}/${r.id}` },
    exists: () => true,
    data: () => cloneDeep(r.data),
  }));

  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (cb) => docs.forEach(cb),
  };
}

export async function getDoc(ref: LocalDocRef): Promise<LocalDocSnapshot> {
  const col = getOrCreateCollection(ref.collection);
  const found = col.get(ref.id);
  return {
    id: ref.id,
    ref,
    exists: () => Boolean(found),
    data: () => (found ? cloneDeep(found) : undefined),
  };
}

export async function getDocs(target: LocalCollectionRef | LocalQuery): Promise<LocalQuerySnapshot> {
  return executeQuery(target);
}

export async function setDoc(
  ref: LocalDocRef,
  data: RecordData,
  options?: { merge?: boolean }
): Promise<void> {
  applySetInternal(ref.collection, ref.id, data, options?.merge);
  notifyCollections([ref.collection]);
}

export async function updateDoc(ref: LocalDocRef, patch: RecordData): Promise<void> {
  applyUpdateInternal(ref.collection, ref.id, patch);
  notifyCollections([ref.collection]);
}

export async function deleteDoc(ref: LocalDocRef): Promise<void> {
  applyDeleteInternal(ref.collection, ref.id);
  notifyCollections([ref.collection]);
}

export interface LocalWriteBatch {
  set: (ref: LocalDocRef, data: RecordData, options?: { merge?: boolean }) => LocalWriteBatch;
  update: (ref: LocalDocRef, patch: RecordData) => LocalWriteBatch;
  delete: (ref: LocalDocRef) => LocalWriteBatch;
  commit: () => Promise<void>;
}

export function writeBatch(_db?: unknown): LocalWriteBatch {
  const ops: Array<() => string> = [];
  const batch: LocalWriteBatch = {
    set(ref, data, options) {
      ops.push(() => {
        applySetInternal(ref.collection, ref.id, data, options?.merge);
        return ref.collection;
      });
      return batch;
    },
    update(ref, patch) {
      ops.push(() => {
        applyUpdateInternal(ref.collection, ref.id, patch);
        return ref.collection;
      });
      return batch;
    },
    delete(ref) {
      ops.push(() => {
        applyDeleteInternal(ref.collection, ref.id);
        return ref.collection;
      });
      return batch;
    },
    async commit() {
      const touched = ops.map((fn) => fn());
      notifyCollections(touched);
    },
  };
  return batch;
}

export function onSnapshot(
  target: LocalDocRef,
  onNext: (snap: LocalDocSnapshot) => void,
  onError?: (err: Error) => void
): () => void;
export function onSnapshot(
  target: LocalCollectionRef | LocalQuery,
  onNext: (snap: LocalQuerySnapshot) => void,
  onError?: (err: Error) => void
): () => void;
export function onSnapshot(
  target: LocalDocRef | LocalCollectionRef | LocalQuery,
  onNext: (snap: LocalDocSnapshot & LocalQuerySnapshot) => void,
  onError?: (err: Error) => void
): () => void {
  const emit = () => {
    try {
      if (target.kind === 'doc') {
        const col = getOrCreateCollection(target.collection);
        const found = col.get(target.id);
        onNext({
          id: target.id,
          ref: target,
          exists: () => Boolean(found),
          data: () => (found ? cloneDeep(found) : undefined),
        } as unknown as LocalDocSnapshot & LocalQuerySnapshot);
      } else {
        onNext(executeQuery(target) as unknown as LocalDocSnapshot & LocalQuerySnapshot);
      }
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  };

  let subs = listenersByCollection.get(target.collection);
  if (!subs) {
    subs = new Set();
    listenersByCollection.set(target.collection, subs);
  }
  subs.add(emit);
  emit();

  return () => {
    subs?.delete(emit);
  };
}

// ============================================================
// Local Username & Password Authentication (Pure In-Memory)
// ============================================================
export const localAuth = {
  get currentUser(): LocalAuthUser | null {
    return activeAuthUser;
  },
};

export function subscribeLocalAuth(cb: (user: LocalAuthUser | null) => void): () => void {
  ensureSeeded();
  authListeners.add(cb);
  cb(activeAuthUser ? { ...activeAuthUser } : null);
  return () => {
    authListeners.delete(cb);
  };
}

function findCredentialEntry(identifier: string): LocalCredentialEntry | undefined {
  ensureSeeded();
  const norm = normalizeLocalUsername(identifier);
  if (!norm) return undefined;
  const byUser = credentialStore.get(norm);
  if (byUser) return byUser;
  for (const entry of credentialStore.values()) {
    if (entry.email.toLowerCase() === norm || entry.uid.toLowerCase() === norm) {
      return entry;
    }
  }
  return undefined;
}

export async function signInWithLocalPassword(
  identifier: string,
  password: string
): Promise<LocalAuthUser> {
  ensureSeeded();
  const entry = findCredentialEntry(identifier);
  if (!entry || entry.password !== String(password || '')) {
    throw new Error('ভুল ইউজারনেম অথবা পাসওয়ার্ড। (Invalid username or password)');
  }
  const nowIso = new Date().toISOString();
  const usersCol = getOrCreateCollection('users');
  const existingUser = usersCol.get(entry.uid);
  if (existingUser && existingUser.accountStatus === 'disabled' && entry.role !== 'super_admin') {
    throw new Error('এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। (Account disabled)');
  }
  if (existingUser) {
    existingUser.lastLoginAt = nowIso;
    existingUser.updatedAt = nowIso;
  }

  activeAuthUser = {
    uid: entry.uid,
    userId: entry.username,
    email: entry.email,
    displayName: String(existingUser?.displayName || entry.displayName),
    role: String(existingUser?.role || entry.role),
    emailVerified: true,
    providerData: [{ providerId: 'password' }],
  };
  notifyCollections(['users']);
  notifyAuth();
  return { ...activeAuthUser };
}

export async function signOutLocalAuth(): Promise<void> {
  activeAuthUser = null;
  notifyAuth();
}

export async function createLocalUserAccount(
  usernameRaw: string,
  password: string,
  displayName?: string,
  role = 'student'
): Promise<{ uid: string; email: string; userId: string }> {
  ensureSeeded();
  const username = normalizeLocalUsername(usernameRaw);
  if (!username || username.length < 3) {
    throw new Error('ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে। (Username must be at least 3 characters)');
  }
  const cleanPwd = String(password || '');
  if (cleanPwd.length < 6) {
    throw new Error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে। (Password must be at least 6 characters)');
  }
  const existing = findCredentialEntry(username);
  if (existing) {
    existing.password = cleanPwd;
    if (displayName) existing.displayName = displayName.trim();
    return { uid: existing.uid, email: existing.email, userId: existing.username };
  }
  const safeId = username.replace(/[^a-z0-9_-]/g, '_');
  const uid = `local_${safeId}_${Date.now().toString(36).slice(-4)}`;
  const email = username.includes('@') ? username : `${safeId}@school.local`;
  credentialStore.set(username, {
    uid,
    username,
    email,
    password: cleanPwd,
    displayName: (displayName || username).trim(),
    role,
  });
  return { uid, email, userId: username };
}

export async function verifyCurrentLocalPassword(password: string): Promise<void> {
  if (!activeAuthUser) {
    throw new Error('কোনো সক্রিয় সেশন নেই। (No active session)');
  }
  const entry = findCredentialEntry(activeAuthUser.userId || activeAuthUser.email || activeAuthUser.uid);
  if (!entry || entry.password !== String(password || '')) {
    throw new Error('পাসওয়ার্ড সঠিক নয়। (Incorrect password)');
  }
}

export async function updateLocalUserPassword(uidOrUsername: string, newPassword: string): Promise<void> {
  const entry = findCredentialEntry(uidOrUsername);
  if (!entry) return;
  if (String(newPassword || '').length < 6) {
    throw new Error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
  }
  entry.password = String(newPassword);
}

export function handleStoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const message = error instanceof Error ? error.message : String(error);
  const errInfo = {
    error: message,
    operationType,
    path,
    user: activeAuthUser?.uid || null,
  };
  console.error('Local store error:', errInfo);
  throw new Error(message || `Local store ${operationType} failed on ${path || 'unknown'}`);
}
