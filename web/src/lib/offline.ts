/**
 * طبقة العمل دون اتصال (Offline Layer)
 * ==================================================================
 * الفكرة:
 *  1. كل قراءة (GET) ناجحة تُخزَّن في IndexedDB (كاش محلي).
 *  2. عند انقطاع الشبكة تُقرأ البيانات من الكاش فورًا → التطبيق لا يتوقف.
 *  3. عمليات الكتابة (POST/PUT/DELETE) أثناء الانقطاع تُحفظ في طابور
 *     (queue) وتُعاد تلقائيًا عند عودة الاتصال.
 *  4. تسجيل الدخول دون اتصال: نتحقق من كلمة المرور عبر hash محلي
 *     مُخزَّن عند أول دخول ناجح على نفس الجهاز.
 *
 * قرارات تصميمية مهمة:
 *  - لا نُعيد إرسال أي عملية كتابة إلا بمعرّف فريد (client_id)
 *    لتفادي التكرار إذا نجح الطلب على الخادم لكن الرد ضاع.
 *  - ترتيب الطابور FIFO حتى تبقى الأرقام والتسلسل صحيحة.
 *  - نسخة الكاش مبنية على بصمة الخادم (/api/changes) لا على الوقت.
 */

import { api, installOfflineHooks } from './api';

/* ------------------------------------------------------------ IndexedDB */
const DB_NAME = 'tareem_offline';
const DB_VER = 1;
const STORE_CACHE = 'cache';
const STORE_QUEUE = 'queue';
const STORE_META = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CACHE)) db.createObjectStore(STORE_CACHE);
      if (!db.objectStoreNames.contains(STORE_QUEUE)) db.createObjectStore(STORE_QUEUE, { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbGet<T>(store: string, key: string): Promise<T | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const r = tx.objectStore(store).get(key);
    r.onsuccess = () => resolve(r.result as T);
    r.onerror = () => reject(r.error);
  });
}

async function idbPut(store: string, key: any, val: any): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(val, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbAll<T>(store: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const r = tx.objectStore(store).getAll();
    r.onsuccess = () => resolve((r.result || []) as T[]);
    r.onerror = () => reject(r.error);
  });
}

async function idbDel(store: string, key: any): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbClear(store: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* ------------------------------------------------------------ cache keys */
function cacheKey(path: string, query?: Record<string, any>): string {
  if (!query) return path;
  const parts = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`);
  return parts.length ? `${path}?${parts.join('&')}` : path;
}

export async function cacheGet<T>(path: string, query?: Record<string, any>): Promise<T | undefined> {
  try {
    const row = await idbGet<{ data: T; at: number }>(STORE_CACHE, cacheKey(path, query));
    return row?.data;
  } catch {
    return undefined;
  }
}

export async function cachePut(path: string, query: Record<string, any> | undefined, data: any): Promise<void> {
  try {
    await idbPut(STORE_CACHE, cacheKey(path, query), { data, at: Date.now() });
  } catch {
    /* التخزين ممتلئ أو محجوب — نتجاهل بهدوء */
  }
}

export async function cacheClear(): Promise<void> {
  try {
    await idbClear(STORE_CACHE);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------ queue */
export type QueueItem = {
  id?: number;
  path: string;
  method: string;
  body?: any;
  query?: Record<string, any>;
  client_id: string;
  at: number;
  label: string;
};

/** وصف عربي مقروء لكل عملية ليعرضه المستخدم في الطابور */
function describe(path: string, method: string, body?: any): string {
  const p = path.replace(/^\/+/, '');
  const head = p.split('/')[0];
  const verb = method === 'POST' ? 'إضافة' : method === 'PUT' ? 'تعديل' : method === 'DELETE' ? 'حذف' : method;
  const names: Record<string, string> = {
    invoices: 'فاتورة', vouchers: 'سند', customers: 'عميل', suppliers: 'مورد',
    products: 'منتج', purchases: 'فاتورة مشتريات', settings: 'إعدادات',
  };
  const base = `${verb} ${names[head] || head}`;
  return body?.cust_name ? `${base} — ${body.cust_name}`
    : body?.name ? `${base} — ${body.name}`
    : body?.party_name ? `${base} — ${body.party_name}`
    : base;
}

export async function enqueue(item: Omit<QueueItem, 'id' | 'at' | 'client_id' | 'label'>): Promise<QueueItem> {
  const full: QueueItem = {
    ...item,
    client_id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    at: Date.now(),
    label: describe(item.path, item.method, item.body),
  };
  const body = item.body ? { ...item.body, client_id: full.client_id } : { client_id: full.client_id };
  full.body = body;
  await idbPut(STORE_QUEUE, undefined as any, full);
  return full;
}

export async function queueAll(): Promise<QueueItem[]> {
  try {
    const rows = await idbAll<QueueItem>(STORE_QUEUE);
    return rows.sort((a, b) => (a.id || 0) - (b.id || 0));
  } catch {
    return [];
  }
}

export async function queueCount(): Promise<number> {
  return (await queueAll()).length;
}

async function loadQueue(): Promise<QueueItem[]> {
  return queueAll();
}

/**
 * ينفّذ الطابور بالترتيب. يُرجع نتيجة كل عملية.
 * نتوقف عند أول خطأ شبكة (لنحاول لاحقًا)، أما أخطاء 4xx (بيانات مرفوضة)
 * فتُسقَط من الطابور حتى لا تعطّل بقية العمليات إلى الأبد.
 */
export async function flushQueue(
  onProgress?: (done: number, total: number) => void,
): Promise<{ ok: number; failed: number; dropped: number; remaining: number }> {
  const items = await loadQueue();
  const total = items.length;
  let ok = 0;
  let failed = 0;
  let dropped = 0;

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    try {
      await api.raw(it.path, { method: it.method, body: it.body, query: it.query });
      await idbDel(STORE_QUEUE, it.id);
      ok += 1;
    } catch (e: any) {
      const status = e?.status ?? 0;
      if (status >= 400 && status < 500 && status !== 401) {
        // بيانات غير صالحة — لا فائدة من إعادة المحاولة
        await idbDel(STORE_QUEUE, it.id);
        dropped += 1;
      } else {
        // شبكة/سيرفر — نتوقف ونحاول في المرة القادمة
        failed += 1;
        if (onProgress) onProgress(i, total);
        return { ok, failed, dropped, remaining: total - i };
      }
    }
    if (onProgress) onProgress(i + 1, total);
  }
  return { ok, failed, dropped, remaining: 0 };
}

export async function clearQueue(): Promise<void> {
  try {
    await idbClear(STORE_QUEUE);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------ offline auth */
export type LocalUser = { user: any; permissions: string[]; hash: string; salt: string };

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomSalt(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder().encode(salt + ':' + password);
  const key = await crypto.subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc, iterations: 120000, hash: 'SHA-256' }, key, 256,
  );
  return toHex(bits);
}

/** يُحفظ عند كل دخول ناجح (على الإنترنت) حتى نستطيع الدخول دون اتصال */
export async function rememberLogin(username: string, password: string, user: any, permissions: string[]): Promise<void> {
  try {
    let salt = '';
    const prev = await idbGet<{ salt: string; username: string }>(STORE_META, 'auth_salt');
    if (prev && prev.username === username) salt = prev.salt;
    else salt = randomSalt();
    if (!salt) salt = randomSalt();
    const hash = await hashPassword(password, salt);
    await idbPut(STORE_META, 'auth', { user, permissions } as any);
    await idbPut(STORE_META, 'auth_salt', { salt, username });
    await idbPut(STORE_META, 'auth_hash', { username, hash } as any);
  } catch {
    /* ignore */
  }
}

export async function offlineLogin(username: string, password: string): Promise<{ user: any; permissions: string[] } | null> {
  try {
    const meta = await idbGet<{ username: string; hash: string }>(STORE_META, 'auth_hash');
    const saltRow = await idbGet<{ salt: string; username: string }>(STORE_META, 'auth_salt');
    const auth = await idbGet<{ user: any; permissions: string[] }>(STORE_META, 'auth');
    if (!meta || !saltRow || !auth) return null;
    if (meta.username !== username) return null;
    const h = await hashPassword(password, saltRow.salt);
    if (h !== meta.hash) return null;
    return auth;
  } catch {
    return null;
  }
}

export async function cachedIdentity(): Promise<{ user: any; permissions: string[] } | null> {
  try {
    return (await idbGet<{ user: any; permissions: string[] }>(STORE_META, 'auth')) || null;
  } catch {
    return null;
  }
}

export async function clearOfflineIdentity(): Promise<void> {
  try {
    await idbDel(STORE_META, 'auth');
    await idbDel(STORE_META, 'auth_hash');
    await idbDel(STORE_META, 'auth_salt');
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------ status */
const listeners = new Set<(online: boolean, pending: number) => void>();
let online = typeof navigator !== 'undefined' ? navigator.onLine : true;
let pending = 0;

export function onOfflineChange(fn: (online: boolean, pending: number) => void): () => void {
  listeners.add(fn);
  fn(online, pending);
  return () => listeners.delete(fn);
}

function emit() {
  listeners.forEach((fn) => {
    try { fn(online, pending); } catch { /* ignore */ }
  });
}

export function isOnline(): boolean {
  return online;
}

export function setOnline(v: boolean) {
  if (online === v) return;
  online = v;
  emit();
  if (v) {
    // بمجرد عودة الاتصال ندفع ما في الطابور
    flushQueue(async () => {
      pending = await queueCount();
      emit();
    }).then(async (r) => {
      pending = await queueCount();
      emit();
      if (r.ok > 0) window.dispatchEvent(new CustomEvent('tareem:synced', { detail: r }));
    }).catch(() => {});
  }
}

export async function refreshPending() {
  pending = await queueCount();
  emit();
}

// ربط الطبقة بمحرّك الطلبات (كاش + طابور)
installOfflineHooks({
  get: (path, query) => cacheGet(path, query),
  put: (path, query, val) => cachePut(path, query, val),
  enqueue: (item) => enqueue(item),
});

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => setOnline(true));
  window.addEventListener('offline', () => setOnline(false));
  refreshPending();
}
