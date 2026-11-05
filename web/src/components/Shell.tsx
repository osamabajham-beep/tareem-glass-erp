import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate, Link } from 'react-router-dom';
import { useApp } from '../lib/store';
import { Icon } from './ui';
import { api } from '../lib/api';
import OfflineBar from './OfflineBar';
import { useAutoRefresh, useSmartRefresh } from '../lib/refresh';
import { ROLE_LABELS, fmtMoney, fmtDate } from '../lib/format';

type NavItem = { to: string; label: string; icon: string; perm?: string; group?: string };

const NAV: NavItem[] = [
  { to: '/', label: 'لوحة التحكم', icon: 'dashboard', perm: 'dashboard', group: 'الرئيسية' },
  { to: '/invoices', label: 'الفواتير', icon: 'invoice', perm: 'invoices', group: 'المبيعات' },
  { to: '/invoices/new', label: 'فاتورة جديدة', icon: 'plus', perm: 'invoices', group: 'المبيعات' },
  { to: '/customers', label: 'العملاء', icon: 'users', perm: 'customers', group: 'المبيعات' },
  { to: '/purchases', label: 'المشتريات', icon: 'cart', perm: 'purchases', group: 'المشتريات' },
  { to: '/suppliers', label: 'الموردون', icon: 'truck', perm: 'suppliers', group: 'المشتريات' },
  { to: '/products', label: 'المنتجات', icon: 'box', perm: 'inventory', group: 'المخزون' },
  { to: '/inventory', label: 'المخزون والحركات', icon: 'box', perm: 'inventory', group: 'المخزون' },
  { to: '/receipts', label: 'سندات القبض', icon: 'in', perm: 'vouchers', group: 'الخزينة' },
  { to: '/payments', label: 'سندات الصرف', icon: 'out', perm: 'vouchers', group: 'الخزينة' },
  { to: '/statements', label: 'كشوف الحساب', icon: 'statement', perm: 'statements', group: 'الحسابات' },
  { to: '/reports', label: 'التقارير', icon: 'report', perm: 'reports', group: 'الحسابات' },
  { to: '/migration', label: 'استيراد Excel', icon: 'upload', perm: '*', group: 'النظام' },
  { to: '/settings', label: 'الإعدادات', icon: 'settings', perm: 'settings_view', group: 'النظام' },
  { to: '/backup', label: 'النسخ الاحتياطي', icon: 'backup', perm: 'settings_view', group: 'النظام' },
  { to: '/users', label: 'المستخدمون', icon: 'users', perm: '*', group: 'النظام' },
];

const BREADCRUMB: Record<string, string[]> = {
  '/': ['الرئيسية', 'لوحة التحكم'],
  '/invoices': ['المبيعات', 'الفواتير'],
  '/invoices/new': ['المبيعات', 'فاتورة جديدة'],
  '/customers': ['المبيعات', 'العملاء'],
  '/purchases': ['المشتريات', 'سجل المشتريات'],
  '/suppliers': ['المشتريات', 'الموردون'],
  '/products': ['المخزون', 'المنتجات'],
  '/inventory': ['المخزون', 'الأرصدة والحركات'],
  '/receipts': ['الخزينة', 'سندات القبض'],
  '/payments': ['الخزينة', 'سندات الصرف'],
  '/statements': ['الحسابات', 'كشوف الحساب'],
  '/reports': ['الحسابات', 'مركز التقارير'],
  '/migration': ['النظام', 'استيراد Excel'],
  '/settings': ['النظام', 'الإعدادات'],
  '/backup': ['النظام', 'النسخ الاحتياطي'],
  '/users': ['النظام', 'المستخدمون'],
};

export default function Shell({ children }: { children: React.ReactNode }) {
  const { user, logout, can, settings, toast, toastEl } = useApp();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sb') === '1');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [notifs, setNotifs] = useState<any[]>([]);
  const location = useLocation();
  const navigate = useNavigate();
  const searchRef = useRef<HTMLInputElement>(null);
  const { checking, lastRefresh, refreshNow } = useSmartRefresh();
  const [justSynced, setJustSynced] = useState(false);

  useEffect(() => {
    if (!lastRefresh) return;
    setJustSynced(true);
    const t = setTimeout(() => setJustSynced(false), 3000);
    return () => clearTimeout(t);
  }, [lastRefresh]);

  useEffect(() => {
    localStorage.setItem('sb', collapsed ? '1' : '0');
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
    setSearchOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchRef.current?.focus(), 40);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!q.trim()) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const r = await api.get<{ results: any[] }>('search', { q });
        setResults(r.results);
      } catch {
        setResults([]);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  const loadNotifs = useCallback(async () => {
    try {
      const d = await api.get('dashboard');
      const items: any[] = [];
      (d.low_stock || []).slice(0, 4).forEach((p: any) => {
        items.push({
          kind: 'stock',
          title: `مخزون ${p.status}: ${p.name}`,
          sub: `المتاح ${p.stock} — الحد الأدنى ${p.min_stock}`,
          tone: p.stock <= 0 ? 'red' : 'amber',
          to: '/inventory',
        });
      });
      (d.recent_invoices || []).slice(0, 3).forEach((i: any) => {
        if (i.remaining > 0.01)
          items.push({
            kind: 'inv',
            title: `${i.inv_no} — غير مسدد`,
            sub: `${i.cust_name} · متبقي ${fmtMoney(i.remaining, settings.Currency)}`,
            tone: 'amber',
            to: '/invoices',
          });
      });
      setNotifs(items);
    } catch {
      /* ignore */
    }
  }, [settings.Currency]);

  useEffect(() => { loadNotifs(); }, [loadNotifs]);

  // التحديث الذكي: التنبيهات تُحدَّث أيضاً عند أي تغيير من جهاز آخر
  useAutoRefresh(loadNotifs);

  const groups = useMemo(() => {
    const g: Record<string, NavItem[]> = {};
    NAV.filter((n) => !n.perm || can(n.perm)).forEach((n) => {
      const k = n.group || '';
      (g[k] = g[k] || []).push(n);
    });
    return g;
  }, [can]);

  const crumbs = BREADCRUMB[location.pathname] || ['الرئيسية'];

  const goResult = (r: any) => {
    setSearchOpen(false);
    setQ('');
    if (r.type === 'customer') navigate(`/statements?party=customer&id=${r.id}`);
    else if (r.type === 'product') navigate('/products');
    else if (r.type === 'invoice') navigate(`/invoices?focus=${r.id}`);
    else navigate(`/receipts?focus=${r.id}`);
  };

  return (
    <div className="app-shell min-h-screen flex bg-[#f4f6f8]">
      {/* ---------------- Sidebar ---------------- */}
      <aside
        className={`no-print fixed inset-y-0 right-0 z-40 bg-ink-950 text-ink-200 flex flex-col transition-all duration-200
          ${collapsed ? 'lg:w-[74px]' : 'lg:w-[248px]'} w-[248px]
          ${mobileOpen ? 'translate-x-0' : 'translate-x-full'} lg:translate-x-0`}
      >
        <div className="h-16 flex items-center gap-2.5 px-4 border-b border-white/10 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 flex items-center justify-center shrink-0 shadow-lg shadow-brand-900/40">
            <svg viewBox="0 0 24 24" width="20" height="20" className="text-white">
              <path d="M4 3h16v7H4zM4 14h7v7H4zM14 14h6v7h-6z" fill="currentColor" opacity=".95" />
            </svg>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-white font-extrabold text-[14.5px] leading-tight truncate">تريم للزجاج</p>
              <p className="text-[10.5px] text-ink-400 leading-tight truncate">نظام إدارة الورشة</p>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
          {Object.entries(groups).map(([group, items]) => (
            <div key={group}>
              {!collapsed && (
                <p className="px-3 pb-1.5 text-[10.5px] font-bold text-ink-500 tracking-wide">{group}</p>
              )}
              <div className="space-y-0.5">
                {items.map((n) => (
                  <NavLink
                    key={n.to}
                    to={n.to}
                    end={n.to === '/'}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-semibold transition group
                       ${isActive
                         ? 'bg-brand-600/95 text-white shadow-md shadow-brand-900/30'
                         : 'text-ink-300 hover:bg-white/[.06] hover:text-white'}`
                    }
                    title={n.label}
                  >
                    <span className="shrink-0 opacity-90">
                      <Icon name={n.icon} size={17} />
                    </span>
                    {!collapsed && <span className="truncate">{n.label}</span>}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-2 border-t border-white/10 shrink-0">
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:flex w-full items-center gap-2.5 px-3 py-2.5 rounded-xl text-[12.5px] font-semibold text-ink-400 hover:bg-white/[.06] hover:text-white transition"
          >
            <Icon name="menu" size={16} />
            {!collapsed && <span>تصغير القائمة</span>}
          </button>
          {!collapsed && (
            <div className="mt-1 px-3 py-2 rounded-xl bg-white/[.04]">
              <p className="text-[11px] text-ink-400">الإصدار</p>
              <p className="text-[12px] text-ink-200 font-bold">Tareem ERP 1.0</p>
            </div>
          )}
        </div>
      </aside>

      {mobileOpen && (
        <div className="no-print fixed inset-0 bg-ink-950/50 z-30 lg:hidden" onClick={() => setMobileOpen(false)} />
      )}

      {/* ---------------- Main ---------------- */}
      <div className={`flex-1 min-w-0 flex flex-col ${collapsed ? 'lg:mr-[74px]' : 'lg:mr-[248px]'} mr-0`}>
        <header className="no-print sticky top-0 z-20 h-16 bg-white/90 backdrop-blur border-b border-ink-100 flex items-center gap-2 px-3 sm:px-5">
          <button
            className="lg:hidden w-9 h-9 rounded-lg hover:bg-ink-100 flex items-center justify-center text-ink-600"
            onClick={() => setMobileOpen(true)}
          >
            <Icon name="menu" size={19} />
          </button>

          <div className="hidden md:flex items-center gap-1.5 text-[12px] text-ink-400 font-semibold">
            {crumbs.map((c, i) => (
              <React.Fragment key={c}>
                {i > 0 && <Icon name="chevron" size={12} className="rotate-180 opacity-50" />}
                <span className={i === crumbs.length - 1 ? 'text-ink-800' : ''}>{c}</span>
              </React.Fragment>
            ))}
          </div>

          <div className="flex-1" />

          {/* مؤشر التزامن الذكي */}
          <button
            onClick={refreshNow}
            title="تحديث البيانات الآن"
            className={`hidden sm:flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] font-bold transition
              ${justSynced
                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                : 'text-ink-400 hover:bg-ink-100'}`}
          >
            <span className="relative flex items-center justify-center w-3.5 h-3.5">
              {checking || justSynced ? (
                <span className={`absolute inset-0 rounded-full ${justSynced ? 'bg-emerald-400' : 'bg-brand-400'} opacity-30 animate-ping`} />
              ) : null}
              <span className={`w-2 h-2 rounded-full ${justSynced ? 'bg-emerald-500' : 'bg-emerald-400'}`} />
            </span>
            {justSynced ? 'تم التحديث' : checking ? 'جارٍ الفحص…' : 'متزامن'}
          </button>

          <button
            onClick={() => setSearchOpen(true)}
            className="hidden sm:flex items-center gap-2 h-9 px-3 rounded-xl border border-ink-200 bg-ink-50/60 text-ink-400 text-[12.5px] hover:bg-ink-100 transition min-w-[210px]"
          >
            <Icon name="search" size={15} />
            <span>بحث سريع...</span>
            <kbd className="mr-auto text-[10px] bg-white border border-ink-200 rounded px-1.5 py-0.5 font-sans">Ctrl K</kbd>
          </button>
          <button onClick={() => setSearchOpen(true)} className="sm:hidden w-9 h-9 rounded-lg hover:bg-ink-100 flex items-center justify-center text-ink-600">
            <Icon name="search" size={18} />
          </button>

          <div className="relative">
            <button
              onClick={() => { setNotifOpen((v) => !v); setProfileOpen(false); }}
              className="relative w-9 h-9 rounded-lg hover:bg-ink-100 flex items-center justify-center text-ink-600"
            >
              <Icon name="bell" size={18} />
              {notifs.length > 0 && (
                <span className="absolute -top-0.5 -left-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[9.5px] font-bold flex items-center justify-center">
                  {notifs.length}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute left-0 mt-2 w-[320px] bg-white rounded-2xl shadow-lift border border-ink-100 p-2 jump-anim z-50">
                <p className="px-2 py-1.5 text-[12px] font-extrabold text-ink-500">التنبيهات</p>
                {notifs.length === 0 ? (
                  <p className="px-2 py-6 text-center text-[12.5px] text-ink-400">لا توجد تنبيهات حالياً</p>
                ) : (
                  notifs.map((n, i) => (
                    <button
                      key={i}
                      onClick={() => { setNotifOpen(false); navigate(n.to); }}
                      className="w-full text-right px-2.5 py-2 rounded-xl hover:bg-ink-50 flex items-start gap-2"
                    >
                      <span className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${n.tone === 'red' ? 'bg-red-500' : 'bg-amber-500'}`} />
                      <span className="min-w-0">
                        <span className="block text-[12.5px] font-bold text-ink-800 truncate">{n.title}</span>
                        <span className="block text-[11.5px] text-ink-400 truncate">{n.sub}</span>
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="relative">
            <button
              onClick={() => { setProfileOpen((v) => !v); setNotifOpen(false); }}
              className="flex items-center gap-2 h-9 pr-1 pl-2 rounded-xl hover:bg-ink-100 transition"
            >
              <div className="w-7 h-7 rounded-lg bg-brand-800 text-white text-[12px] font-extrabold flex items-center justify-center">
                {(user?.full_name || 'م').slice(0, 1)}
              </div>
              <div className="hidden sm:block text-right leading-tight">
                <p className="text-[12px] font-bold text-ink-800 max-w-[110px] truncate">{user?.full_name}</p>
                <p className="text-[10px] text-ink-400">{ROLE_LABELS[user?.role || ''] || ''}</p>
              </div>
              <Icon name="down" size={13} className="text-ink-400 hidden sm:block" />
            </button>
            {profileOpen && (
              <div className="absolute left-0 mt-2 w-[220px] bg-white rounded-2xl shadow-lift border border-ink-100 p-1.5 jump-anim z-50">
                <div className="px-2.5 py-2 border-b border-ink-100 mb-1">
                  <p className="text-[12.5px] font-extrabold text-ink-800">{user?.full_name}</p>
                  <p className="text-[11px] text-ink-400">@{user?.username} · {ROLE_LABELS[user?.role || '']}</p>
                </div>
                {can('settings_view') && (
                  <Link to="/settings" className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-ink-50 text-[12.5px] font-semibold text-ink-700">
                    <Icon name="settings" size={15} /> الإعدادات
                  </Link>
                )}
                <button
                  onClick={logout}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-red-50 text-[12.5px] font-semibold text-red-600"
                >
                  <Icon name="logout" size={15} /> تسجيل الخروج
                </button>
              </div>
            )}
          </div>
        </header>

        <OfflineBar />
        <main className="flex-1 p-3 sm:p-5 pb-24 lg:pb-6 min-w-0">{children}</main>
      </div>

      {/* ---------------- Mobile bottom nav ---------------- */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-ink-100 pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-stretch justify-around">
          {[
            { to: '/', label: 'الرئيسية', icon: 'dashboard' },
            { to: '/invoices', label: 'الفواتير', icon: 'invoice' },
            { to: '/invoices/new', label: 'جديدة', icon: 'plus', primary: true },
            { to: '/receipts', label: 'القبض', icon: 'in' },
            { to: '/reports', label: 'التقارير', icon: 'report' },
          ].map((it) => (
            <NavLink
              key={it.to}
              to={it.to}
              end={it.to === '/'}
              className={({ isActive }) =>
                `flex-1 flex flex-col items-center gap-0.5 py-2 text-[10.5px] font-bold transition ${
                  it.primary
                    ? 'text-white'
                    : isActive
                    ? 'text-brand-700'
                    : 'text-ink-400'
                }`
              }
            >
              <span className={it.primary ? 'w-9 h-9 rounded-xl bg-brand-800 flex items-center justify-center -mt-3 shadow-md' : ''}>
                <Icon name={it.icon} size={it.primary ? 19 : 18} />
              </span>
              <span>{it.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {/* ---------------- Global search ---------------- */}
      {searchOpen && (
        <div className="no-print fixed inset-0 z-[90] bg-ink-950/45 backdrop-blur-[2px] p-4 flex items-start justify-center" onClick={() => setSearchOpen(false)}>
          <div className="w-full max-w-xl mt-16 bg-white rounded-2xl shadow-lift overflow-hidden jump-anim" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 px-4 py-3 border-b border-ink-100">
              <Icon name="search" size={17} className="text-ink-400" />
              <input
                ref={searchRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="ابحث عن عميل، منتج، فاتورة، أو سند..."
                className="flex-1 outline-none text-[13.5px] bg-transparent"
                autoFocus
              />
              <button onClick={() => setSearchOpen(false)} className="text-ink-400 hover:text-ink-700">
                <Icon name="close" size={17} />
              </button>
            </div>
            <div className="max-h-[55vh] overflow-y-auto">
              {q && results.length === 0 && (
                <p className="p-8 text-center text-[12.5px] text-ink-400">لا توجد نتائج مطابقة</p>
              )}
              {!q && (
                <div className="p-3 grid grid-cols-2 gap-1.5">
                  {NAV.filter((n) => !n.perm || can(n.perm)).slice(0, 8).map((n) => (
                    <button key={n.to} onClick={() => { setSearchOpen(false); navigate(n.to); }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-ink-50 text-[12.5px] font-semibold text-ink-700 text-right">
                      <Icon name={n.icon} size={15} className="text-ink-400" /> {n.label}
                    </button>
                  ))}
                </div>
              )}
              {results.map((r, i) => (
                <button key={i} onClick={() => goResult(r)}
                  className="w-full text-right px-4 py-2.5 hover:bg-ink-50 flex items-center gap-3 border-b border-ink-50">
                  <span className="w-7 h-7 rounded-lg bg-ink-50 text-ink-500 flex items-center justify-center shrink-0">
                    <Icon name={r.type === 'customer' ? 'users' : r.type === 'product' ? 'box' : r.type === 'invoice' ? 'invoice' : 'wallet'} size={14} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold text-ink-800 truncate">{r.title}</span>
                    <span className="block text-[11.5px] text-ink-400 truncate">{r.subtitle}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {toastEl}
      {toast && null}
    </div>
  );
}
