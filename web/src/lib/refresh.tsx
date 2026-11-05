import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, getToken, setMutationHandler } from './api';

/**
 * التحديث الذكي (Smart Refresh)
 * ------------------------------------------------------------------
 * الفكرة: بدل سحب كل البيانات كل فترة، نسأل الخادم سؤالاً صغيراً جداً:
 * "هل تغيّر شيء بعد الطابع الزمني X؟"
 *
 * الخادم يرد بـ {changed: boolean, version: "<طابع زمني>"}
 * - لو changed=false  → لا شيء يُعاد تحميله (تكلفة الطلب ~ مئات البايت).
 * - لو changed=true   → نُطلق حدثاً في كل الصفحات المفتوحة فتُعيد الجلب.
 *
 * الاحترام لحركة المستخدم:
 * - لا تحديث أثناء الكتابة في حقل إدخال (focus داخل input/textarea/select).
 * - لا تحديث أثناء فتح نافذة/معاينة طباعة.
 * - لا تحديث إذا كانت الصفحة في الخلفية (document.hidden).
 * - لا تحديث أثناء سحب/تحديد النص.
 * - بعد أي إجراء يقوم به المستخدم (حفظ/حذف) نُسجّل الطابع الزمني الجديد
 *   فوراً حتى لا يُعاد تحميل ما فعله هو بنفسه.
 */

type Listener = () => void;

type Ctx = {
  /** وقت آخر تغيير معروف على الخادم */
  version: string;
  /** يُسجّل أن المستخدم نفسه عدّل شيئاً (يمنع التحديث الذاتي) */
  markLocalChange: () => void;
  /** تسجيل مستمع لإعادة التحميل؛ يُرجع دالة إلغاء */
  onRefresh: (fn: Listener) => () => void;
  /** إعادة تحميل يدوية فورية لكل الصفحات */
  refreshNow: () => void;
  /** مؤشر بصري: جارٍ فحص التغييرات */
  checking: boolean;
  /** آخر إعادة تحميل حصلت (لعرض مؤشر "تم التحديث") */
  lastRefresh: number | null;
  paused: boolean;
  pause: () => void;
  resume: () => void;
};

const RefreshCtx = createContext<Ctx>(null as any);
export const useSmartRefresh = () => useContext(RefreshCtx);

/** فترة الفحص: 15 ثانية (سؤال صغير فقط) */
const POLL_MS = 15000;

export function RefreshProvider({ children }: { children: React.ReactNode }) {
  const [version, setVersion] = useState<string>('');
  const [checking, setChecking] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);

  const versionRef = useRef<string>('');
  const listenersRef = useRef<Set<Listener>>(new Set());
  const pauseCountRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  /** بصمة جهاز آخر تنتظر إعادة التحميل عند أول لحظة مناسبة (المستخدم لم يعد مشغولاً) */
  const pendingVersionRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const setVer = useCallback((v: string) => {
    versionRef.current = v;
    if (mountedRef.current) setVersion(v);
  }, []);

  const emit = useCallback(() => {
    listenersRef.current.forEach((fn) => {
      try { fn(); } catch { /* مستمع معطّل — نتجاهله */ }
    });
    if (mountedRef.current) setLastRefresh(Date.now());
  }, []);

  /** هل المستخدم مشغول بشيء لا يصح مقاطعته؟ */
  const userBusy = useCallback((): boolean => {
    if (typeof document === 'undefined') return false;
    if (document.hidden) return true;
    if (document.body.classList.contains('printing-doc')) return true;
    // نافذة منبثقة / معاينة طباعة مفتوحة
    if (document.querySelector('.print-overlay')) return true;
    // الكتابة في حقل إدخال
    const el = document.activeElement as HTMLElement | null;
    if (el) {
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.isContentEditable) return true;
    }
    // سحب/تحديد نص جارٍ
    const sel = window.getSelection();
    if (sel && sel.type === 'Range' && String(sel).length > 0) return true;
    return false;
  }, []);

  const check = useCallback(async () => {
    if (!getToken()) return;
    if (pauseCountRef.current > 0) return;
    if (inFlightRef.current) return;

    // يوجد تغيير مؤجّل من جهاز آخر: نطبّقه الآن إن كان المستخدم غير مشغول
    if (pendingVersionRef.current) {
      if (userBusy()) return; // ننتظر حتى يفرغ
      const v = pendingVersionRef.current;
      pendingVersionRef.current = null;
      setVer(v);
      emit();
      return;
    }

    if (userBusy()) return;

    inFlightRef.current = true;
    if (mountedRef.current) setChecking(true);
    try {
      const r = await api.get<{ version: string; changed: boolean }>('changes', {
        v: versionRef.current || '',
      });
      const serverVer = String(r.version || '');
      if (!versionRef.current) {
        // أول مرة: نتبنى إصدار الخادم بدون إعادة تحميل
        setVer(serverVer);
      } else if (r.changed && serverVer !== versionRef.current) {
        if (userBusy()) {
          // المستخدم يكتب الآن: نؤجّل التطبيق لتفادي مقاطعته
          pendingVersionRef.current = serverVer;
        } else {
          setVer(serverVer);
          emit();
        }
      }
    } catch {
      /* الشبكة متعطلة مؤقتاً — نحاول في الدورة القادمة */
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setChecking(false);
    }
  }, [emit, setVer, userBusy]);

  // الدورة الدورية
  useEffect(() => {
    // ملاحظة: لا نصدر حكماً بوجود الرمز هنا، لأن المزوّد يُركَّب قبل تسجيل الدخول.
    // check() نفسها تتوقف بهدوء إذا لم يوجد رمز دخول.
    check();
    const id = window.setInterval(check, POLL_MS);

    // فحص فوري عند الرجوع للتبويب أو عودة الشبكة
    const onVis = () => { if (!document.hidden) check(); };
    const onOnline = () => check();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onVis);
    };
  }, [check]);

  const markLocalChange = useCallback(() => {
    // المستخدم نفسه عدّل: نتجاهل أول فحص بعده بتحديث الطابع الزمني
    api.get<{ version: string }>('changes', { v: '' })
      .then((r) => setVer(String(r.version || '')))
      .catch(() => {});
  }, [setVer]);

  // كل عملية كتابة ناجحة من هذا الجهاز تُسجَّل تلقائياً (بدون استدعاء يدوي في كل صفحة)
  useEffect(() => {
    setMutationHandler(markLocalChange);
    return () => setMutationHandler(null);
  }, [markLocalChange]);

  const onRefresh = useCallback((fn: Listener) => {
    listenersRef.current.add(fn);
    return () => { listenersRef.current.delete(fn); };
  }, []);

  const refreshNow = useCallback(() => {
    api.get<{ version: string }>('changes', { v: '' })
      .then((r) => setVer(String(r.version || '')))
      .catch(() => {});
    emit();
  }, [emit, setVer]);

  const pause = useCallback(() => { pauseCountRef.current += 1; setPaused(true); }, []);
  const resume = useCallback(() => {
    pauseCountRef.current = Math.max(0, pauseCountRef.current - 1);
    if (pauseCountRef.current === 0) setPaused(false);
  }, []);

  const value = {
    version, markLocalChange, onRefresh, refreshNow, checking, lastRefresh, paused, pause, resume,
  };

  return <RefreshCtx.Provider value={value}>{children}</RefreshCtx.Provider>;
}

/**
 * تسجيل دالة إعادة تحميل في صفحة.
 * تُستدعى الدالة تلقائياً عند تغيّر البيانات على جهاز آخر.
 *
 * مثال:
 *   useAutoRefresh(load);
 */
export function useAutoRefresh(fn: () => void) {
  const { onRefresh } = useSmartRefresh();
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    return onRefresh(() => fnRef.current());
  }, [onRefresh]);
}

/** يحمي عملية أثناء تنفيذها من إعادة التحميل المفاجئة */
export function useRefreshGuard(active: boolean) {
  const { pause, resume } = useSmartRefresh();
  useEffect(() => {
    if (!active) return;
    pause();
    return resume;
  }, [active, pause, resume]);
}
