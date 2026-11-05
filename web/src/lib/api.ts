const TOKEN_KEY = 'tareem_token';
const SERVER_KEY = 'tareem_server';

/** العنوان الافتراضي المُضمَّن في نسخة الأندرويد (يُضبط وقت البناء) */
const DEFAULT_SERVER = String((import.meta as any).env?.VITE_DEFAULT_SERVER || '')
  .trim()
  .replace(/\/+$/, '');

/**
 * عنوان الخادم (Base URL)
 * ------------------------------------------------------------------
 * في المتصفح: فارغ → الطلبات تذهب لنفس النطاق (/api/...) — سلوك طبيعي.
 * في تطبيق الأندرويد (WebView محلي): يجب تحديد عنوان الخادم،
 * لأن المسار النسبي سيشير إلى ملفات الجهاز نفسها ولن يصل للخادم.
 */
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  if (w.Capacitor?.isNativePlatform?.()) return true;
  return window.location.protocol === 'capacitor:' ||
    (window.location.protocol === 'https:' && window.location.hostname === 'localhost' &&
      !!(w.Capacitor));
}

export function getServerUrl(): string {
  try {
    const saved = localStorage.getItem(SERVER_KEY);
    if (saved) return saved.replace(/\/+$/, '');
  } catch { /* الوصول للتخزين محجوب */ }
  return DEFAULT_SERVER;
}

export function setServerUrl(url: string) {
  const clean = (url || '').trim().replace(/\/+$/, '');
  if (clean) localStorage.setItem(SERVER_KEY, clean);
  else localStorage.removeItem(SERVER_KEY);
}

/** يُنتج المسار الكامل للطلب */
export function apiUrl(path: string): string {
  const base = getServerUrl();
  return `${base}/api/${path}`;
}

/**
 * هل يوجد عنوان خادم جاهز للاستخدام؟
 * نعتبره جاهزًا إذا كان محفوظًا على الجهاز **أو** مضمَّنًا وقت البناء،
 * حتى لا تظهر شاشة الربط في النسخ التي تحتوي عنوانًا افتراضيًا.
 */
export function hasServerConfigured(): boolean {
  try {
    if (localStorage.getItem(SERVER_KEY)) return true;
  } catch {
    /* الوصول للتخزين محجوب */
  }
  return Boolean(DEFAULT_SERVER);
}

/** العنوان المُضمَّن (لعرضه كاقتراح في شاشة الإعداد) */
export function defaultServerUrl(): string {
  return DEFAULT_SERVER;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

/** خطأ شبكة (لا يوجد اتصال أو الخادم لا يستجيب) */
export class NetworkError extends Error {
  offline = true;
  constructor(message = 'لا يوجد اتصال بالخادم') {
    super(message);
  }
}

export class ApiError extends Error {
  status: number;
  payload: any;
  constructor(message: string, status: number, payload?: any) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

type Opts = { method?: string; body?: any; query?: Record<string, any> };

/**
 * خطّاف يُنادى بعد نجاح أي عملية كتابة (POST/PUT/DELETE).
 * يستخدمه نظام التحديث الذكي ليعرف أن "هذا التغيير صدر منّي" فلا يُعيد تحميل الشاشة.
 */
let mutationHandler: (() => void) | null = null;
export function setMutationHandler(fn: (() => void) | null) {
  mutationHandler = fn;
}

async function request<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const { method = 'GET', body, query } = opts;
  let url = apiUrl(routePath(path));
  if (query) {
    const qs = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') params_set(qs, k, v);
    });
    const s = qs.toString();
    if (s) url += `?${s}`;
  }
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getApiKey();
  if (token) headers['Authorization'] = 'Bearer ' + token;

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e: any) {
    throw new NetworkError('تعذّر الوصول للخادم');
  }
  const text = await textOf(res);
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `خطأ في الطلب (${res.status})`;
    throw new ApiError(msg, res.status, data);
  }
  // أي عملية كتابة ناجحة = تغيير من نفس المستخدم → نُبلّغ محرّك التحديث الذكي
  if (mutationHandler && method !== 'GET') {
    try { mutationHandler(); } catch { /* تجاهل */ }
  }
  return data as T;
}

/**
 * الطلب الخام (بلا كاش ولا طابور) — يستخدمه محرّك المزامنة نفسه.
 */
export async function rawRequest<T = any>(path: string, opts: Opts = {}): Promise<T> {
  return request<T>(path, opts);
}

function textOf(res: Response) {
  return res.text();
}
function params_set(qs: URLSearchParams, k: string, v: any) {
  if (Array.isArray(v)) v.forEach((x) => qs.append(k, String(x)));
  else qs.set(k, String(v));
}
function routePath(p: string) {
  return p.replace(/^\/+/, '');
}
function getApiKey() {
  return getToken();
}

/* ------------------------------------------------------------ offline glue */
type CacheHooks = {
  get: (path: string, query?: Record<string, any>) => Promise<any>;
  put: (path: string, query: Record<string, any> | undefined, data: any) => Promise<void>;
  enqueue: (item: { path: string; method: string; body?: any; query?: Record<string, any> }) => Promise<any>;
};

let hooks: CacheHooks | null = null;
/** تُركَّب من offline.ts لتفادي الاعتماد الدائري بين الملفين */
export function installOfflineHooks(h: CacheHooks | null) {
  hooks = h;
}

export const api = {
  /** قراءة: من الشبكة، وعند الفشل من الكاش المحلي */
  get: async <T = any>(p: string, query?: Record<string, any>): Promise<T> => {
    try {
      const data = await request<T>(p, { query });
      if (hooks) hooks.put(routePath(p), query, data).catch(() => {});
      return data;
    } catch (e: any) {
      if (e instanceof NetworkError && hooks) {
        const cached = await hooks.get(routePath(p), query);
        if (cached !== undefined) return cached as T;
      }
      throw e;
    }
  },

  /** كتابة: مباشرة، وعند الانقطاع تُحفظ في الطابور وتُرسل لاحقًا */
  post: async <T = any>(p: string, body?: any): Promise<T> => {
    try {
      return await request<T>(p, { method: 'POST', body: body ?? {} });
    } catch (e: any) {
      if (e instanceof NetworkError && hooks) {
        const item = await hooks.enqueue({ path: routePath(p), method: 'POST', body: body ?? {} });
        return { queued: true, offline: true, item } as unknown as T;
      }
      throw e;
    }
  },

  put: async <T = any>(p: string, body?: any): Promise<T> => {
    try {
      return await request<T>(p, { method: 'PUT', body: body ?? {} });
    } catch (e: any) {
      if (e instanceof NetworkError && hooks) {
        const item = await hooks.enqueue({ path: routePath(p), method: 'PUT', body: body ?? {} });
        return { queued: true, offline: true, item } as unknown as T;
      }
      throw e;
    }
  },

  del: async <T = any>(p: string): Promise<T> => {
    try {
      return await request<T>(p, { method: 'DELETE' });
    } catch (e: any) {
      if (e instanceof NetworkError && hooks) {
        const item = await hooks.enqueue({ path: routePath(p), method: 'DELETE' });
        return { queued: true, offline: true, item } as unknown as T;
      }
      throw e;
    }
  },

  /** بلا كاش وبلا طابور — للمزامنة نفسها */
  raw: <T = any>(p: string, opts: Opts = {}) => request<T>(p, opts),
};

export type User = { id: number; username: string; full_name: string; role: string };
export type Settings = Record<string, any>;
