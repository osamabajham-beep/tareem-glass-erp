import React, { useState } from 'react';
import { useApp } from '../lib/store';
import { Icon } from '../components/ui';
import { defaultServerUrl, getServerUrl } from '../lib/api';

/**
 * شاشة ربط التطبيق بالخادم.
 * تظهر داخل تطبيق الأندرويد فقط (عندما لا يكون هناك عنوان خادم محفوظ).
 * في المتصفح لا تُستخدم إطلاقاً لأن الطلبات تذهب لنفس النطاق.
 */
export default function ServerSetup() {
  const { reloadSettings } = useApp() as any;
  const [url, setUrl] = useState(getServerUrl() || defaultServerUrl());
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const normalize = (v: string) => {
    let s = (v || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    return s.replace(/\/+$/, '');
  };

  const test = async () => {
    const target = normalize(url);
    if (!target) { setMsg({ ok: false, text: 'أدخل عنوان الخادم أولاً' }); return; }
    setTesting(true);
    setMsg(null);
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 12000);
      const res = await fetch(`${target}/api/health`, { signal: ctrl.signal });
      clearTimeout(t);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        setMsg({ ok: true, text: 'تم الاتصال بالخادم بنجاح ✅' });
      } else {
        setMsg({ ok: false, text: 'الخادم ردّ لكن البيانات غير متوقعة' });
      }
    } catch {
      setMsg({ ok: false, text: 'تعذّر الوصول للخادم — تحقّق من العنوان والإنترنت' });
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    const target = url.trim() ? url.trim().replace(/\/+$/, '') : '';
    localStorage.setItem('tareem_server', target);
    // إعادة تحميل الصفحة لتُبنى كل الطلبات على العنوان الجديد
    window.location.reload();
  };

  return (
    <div className="min-h-screen bg-[#f4f6f8] flex items-center justify-center p-5" dir="rtl">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lift border border-ink-100 p-6">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-brand-400 to-brand-700 flex items-center justify-center shadow-lg shadow-brand-900/25">
            <Icon name="settings" size={20} className="text-white" />
          </div>
          <div>
            <h1 className="text-[17px] font-extrabold text-ink-900">ربط التطبيق بالخادم</h1>
            <p className="text-[11.5px] text-ink-400">خطوة واحدة فقط قبل الدخول</p>
          </div>
        </div>

        <p className="text-[12.5px] text-ink-500 leading-relaxed my-4">
          أدخل عنوان الخادم الذي يعمل عليه نظام تريم (نفس العنوان الذي تفتحه من المتصفح على اللابتوب).
          يُحفظ العنوان على الجهاز، فلن تحتاج إدخاله مرة أخرى.
        </p>

        {defaultServerUrl() && (
          <p className="text-[11.5px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2 mb-3">
            العنوان مُعدّ مسبقاً في هذه النسخة — اضغط «حفظ ومتابعة» للبدء مباشرة.
          </p>
        )}

        <label className="block text-[12px] font-bold text-ink-600 mb-1.5">عنوان الخادم</label>
        <input
          className="field"
          dir="ltr"
          placeholder="https://example.sandbox.novita.ai"
          value={url}
          onChange={(e) => { setUrl(e.target.value); setMsg(null); }}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />

        {msg && (
          <p className={`mt-2 text-[12px] font-bold ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>
            {msg.text}
          </p>
        )}

        <div className="flex gap-2 mt-4">
          <button className="btn-ghost" onClick={test} disabled={testing}>
            {testing ? 'جارٍ الاختبار...' : 'اختبار الاتصال'}
          </button>
          <button className="btn-primary flex-1" onClick={save} disabled={!url.trim()}>
            حفظ ومتابعة
          </button>
        </div>

        <div className="mt-5 pt-4 border-t border-ink-100">
          <p className="text-[11px] text-ink-400 leading-relaxed">
            <strong className="text-ink-600">أين أجد العنوان؟</strong><br />
            على اللابتوب افتح النظام في المتصفح — العنوان الذي يظهر في شريط العنوان هو نفسه
            (بدون أي إضافة في نهايته).
          </p>
        </div>
      </div>
    </div>
  );
}
