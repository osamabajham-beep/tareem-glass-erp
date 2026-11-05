const TOKEN_KEY = 'tareem_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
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
  let url = `/api/${routePath(path)}`;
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

  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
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

export const api = {
  get: <T = any>(p: string, query?: Record<string, any>) => request<T>(p, { query }),
  post: <T = any>(p: string, body?: any) => request<T>(p, { method: 'POST', body: body ?? {} }),
  put: <T = any>(p: string, body?: any) => request<T>(p, { method: 'PUT', body: body ?? {} }),
  del: <T = any>(p: string) => request<T>(p, { method: 'DELETE' }),
};

export type User = { id: number; username: string; full_name: string; role: string };
export type Settings = Record<string, any>;
