import React, { useState } from 'react';
import { useApp } from '../lib/store';
import { Icon } from '../components/ui';

export default function Login() {
  const { login, settings } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await login(username.trim(), password);
    } catch (e: any) {
      setErr(e.message || 'فشل تسجيل الدخول');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[#f4f6f8]">
      {/* Brand panel */}
      <div className="hidden lg:flex relative bg-ink-950 overflow-hidden">
        <div className="absolute inset-0 opacity-[.14]"
          style={{ backgroundImage: 'radial-gradient(circle at 25% 20%, #48a390 0, transparent 45%), radial-gradient(circle at 75% 75%, #d9b26a 0, transparent 40%)' }} />
        <div className="absolute inset-0"
          style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.045) 1px, transparent 1px)', backgroundSize: '46px 46px' }} />
        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-brand-400 to-brand-700 flex items-center justify-center shadow-xl shadow-brand-900/50">
              <svg viewBox="0 0 24 24" width="24" height="24" className="text-white">
                <path d="M4 3h16v7H4zM4 14h7v7H4zM14 14h6v7h-6z" fill="currentColor" />
              </svg>
            </div>
            <div>
              <p className="text-white font-extrabold text-[16px] leading-tight">{settings.WorkshopName}</p>
              <p className="text-ink-400 text-[11.5px]">نظام إدارة ورشة الزجاج</p>
            </div>
          </div>

          <div className="max-w-md">
            <h1 className="text-white text-[32px] font-extrabold leading-[1.35]">
              إدارة كاملة لورشة الزجاج<br />
              <span className="text-brand-300">من الفاتورة إلى القيد المحاسبي</span>
            </h1>
            <p className="text-ink-300 text-[13.5px] leading-7 mt-4">
              فواتير بالمقاسات والمساحات، مخزون بالصناديق والمتر المربع، سندات قبض وصرف،
              كشوف حساب وتقارير مالية — كل شيء مترابط ومحسوب بدقة.
            </p>
            <div className="grid grid-cols-2 gap-2.5 mt-7">
              {[
                ['invoice', 'فواتير بالمقاسات'],
                ['box', 'مخزون م² / صناديق'],
                ['wallet', 'سندات قبض وصرف'],
                ['report', 'تقارير وكشوف حساب'],
              ].map(([ic, t]) => (
                <div key={t} className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl bg-white/[.06] border border-white/10">
                  <Icon name={ic} size={16} className="text-brand-300" />
                  <span className="text-[12.5px] font-semibold text-ink-100">{t}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="text-[11.5px] text-ink-500">
            {settings.Address} · {settings.Phone}
          </p>
        </div>
      </div>

      {/* Form */}
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-[380px]">
          <div className="lg:hidden flex items-center gap-3 mb-8 justify-center">
            <div className="w-11 h-11 rounded-2xl bg-brand-800 flex items-center justify-center">
              <svg viewBox="0 0 24 24" width="22" height="22" className="text-white">
                <path d="M4 3h16v7H4zM4 14h7v7H4zM14 14h6v7h-6z" fill="currentColor" />
              </svg>
            </div>
            <div>
              <p className="font-extrabold text-[15px] text-ink-900">{settings.WorkshopName}</p>
              <p className="text-ink-400 text-[11px]">نظام إدارة ورشة الزجاج</p>
            </div>
          </div>

          <h2 className="text-[22px] font-extrabold text-ink-900">تسجيل الدخول</h2>
          <p className="text-[12.5px] text-ink-400 mt-1 mb-7">أدخل بيانات حسابك للوصول إلى النظام</p>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label">اسم المستخدم</label>
              <input
                className="field"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                required
              />
            </div>
            <div>
              <label className="label">كلمة المرور</label>
              <div className="relative">
                <input
                  className="field pl-10"
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg hover:bg-ink-100 flex items-center justify-center text-ink-400 text-[11px] font-bold"
                >
                  {show ? 'إخفاء' : 'إظهار'}
                </button>
              </div>
            </div>

            {err && (
              <div className="px-3 py-2.5 rounded-xl bg-red-50 border border-red-200 text-[12.5px] font-semibold text-red-700 flex items-center gap-2">
                <Icon name="alert" size={15} /> {err}
              </div>
            )}

            <button className="btn-primary w-full h-11 text-[14px]" disabled={busy}>
              {busy ? 'جارٍ الدخول...' : 'دخول النظام'}
            </button>
          </form>

          <div className="mt-6 p-3.5 rounded-xl bg-white border border-ink-100">
            <p className="text-[11.5px] font-extrabold text-ink-500 mb-2">حسابات النظام</p>
            <div className="space-y-1 text-[11.5px] text-ink-500">
              <div className="flex justify-between"><span className="font-semibold text-ink-700">مدير النظام</span><span dir="ltr">admin / admin123</span></div>
              <div className="flex justify-between"><span className="font-semibold text-ink-700">محاسب</span><span dir="ltr">accountant / acc123</span></div>
              <div className="flex justify-between"><span className="font-semibold text-ink-700">مبيعات</span><span dir="ltr">sales / sales123</span></div>
              <div className="flex justify-between"><span className="font-semibold text-ink-700">مخزون</span><span dir="ltr">store / store123</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
