import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, User, Settings, getToken, setToken, getToken as gt } from './api';
import { cachedIdentity, offlineLogin, rememberLogin, isOnline } from './offline';

type Ctx = {
  user: User | null;
  permissions: string[];
  settings: Settings;
  currency: string;
  loading: boolean;
  login: (u: string, p: string) => Promise<void>;
  logout: () => void;
  can: (perm: string) => boolean;
  reloadSettings: () => Promise<void>;
  toast: (msg: string, kind?: 'success' | 'error' | 'info') => void;
  toastEl: React.ReactNode;
};

const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

export const DEFAULT_SETTINGS: Settings = {
  WorkshopName: 'تريم للزجاج',
  Phone: '777621767',
  Address: 'فوة - الإنشاءات',
  Currency: 'ر.س',
};

type Toast = { id: number; msg: string; kind: string };

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const toast = useCallback((msg: string, kind: 'success' | 'error' | 'info' = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 5200 : 3200);
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const r = await api.get<{ settings: Settings }>('settings');
      setSettings({ ...DEFAULT_SETTINGS, ...r.settings });
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    (async () => {
      if (!getToken()) {
        setLoading(false);
        return;
      }
      try {
        const me = await api.get<{ user: User; permissions: string[] }>('auth/me');
        setUser(me.user);
        setPermissions(me.permissions);
        await loadSettings();
      } catch (e: any) {
        // لا اتصال؟ نُبقي المستخدم داخل النظام بصلاحياته المحفوظة
        const ident = await cachedIdentity();
        if (ident && !isOnline()) {
          setUser(ident.user);
          setPermissions(ident.permissions);
          await loadSettings();
        } else {
          setToken(null);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [loadSettings]);

  const login = useCallback(
    async (username: string, password: string) => {
      let r: { token: string; user: User; permissions: string[] };
      try {
        r = await api.post<{ token: string; user: User; permissions: string[] }>('auth/login', {
          username,
          password,
        });
      } catch (e: any) {
        // انقطاع الشبكة: نتحقق من البصمة المحفوظة على هذا الجهاز
        const local = await offlineLogin(username.trim(), password);
        if (local) {
          setToken('offline-session');
          setUser(local.user);
          setPermissions(local.permissions);
          await loadSettings();
          return;
        }
        throw e;
      }
      setToken(r.token);
      setUser(r.user);
      setPermissions(r.permissions);
      // نحفظ بصمة كلمة المرور محليًا حتى يمكن الدخول دون اتصال لاحقًا
      rememberLogin(username.trim(), password, r.user, r.permissions).catch(() => {});
      await loadSettings();
    },
    [loadSettings]
  );

  const logout = useCallback(() => {
    api.post('auth/logout').catch(() => {});
    setToken(null);
    setUser(null);
    setPermissions([]);
  }, []);

  const can = useCallback(
    (perm: string) => permissions.includes('*') || permissions.includes(perm),
    [permissions]
  );

  const currency = settings.Currency || 'ر.س';

  const toastEl = (
    <div className="fixed bottom-5 left-5 z-[200] flex flex-col gap-2 no-print">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`jump-anim flex items-start gap-2.5 px-4 py-3 rounded-xl shadow-lift text-[13px] font-semibold max-w-sm border ${
            t.kind === 'error'
              ? 'bg-red-50 text-red-800 border-red-200'
              : t.kind === 'info'
              ? 'bg-ink-900 text-white border-ink-800'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          <span className="text-base leading-none mt-0.5">
            {t.kind === 'error' ? '⚠' : t.kind === 'info' ? 'ℹ' : '✓'}
          </span>
          <span className="leading-6">{t.msg}</span>
        </div>
      ))}
    </div>
  );

  const value = useMemo(
    () => ({ user, permissions, settings, currency, loading, login, logout, can, reloadSettings: loadSettings, toast, toastEl }),
    [user, permissions, settings, currency, loading, login, logout, can, loadSettings, toast, toasts]
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export const _unused = gt;
