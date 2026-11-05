import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useApp } from './lib/store';
import Shell from './components/Shell';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Invoices from './pages/Invoices';
import InvoiceEditor from './pages/InvoiceEditor';
import Customers from './pages/Customers';
import Suppliers from './pages/Suppliers';
import Products from './pages/Products';
import Inventory from './pages/Inventory';
import Purchases from './pages/Purchases';
import Receipts from './pages/Receipts';
import Payments from './pages/Payments';
import Statements from './pages/Statements';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import Users from './pages/Users';
import Migration from './pages/Migration';
import Backup from './pages/Backup';
import ServerSetup from './pages/ServerSetup';
import { isNativeApp, hasServerConfigured } from './lib/api';

function Guard({ perm, children }: { perm?: string; children: React.ReactNode }) {
  const { user, can, loading } = useApp();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/login" replace />;
  if (perm && !can(perm)) return <NoAccess />;
  return <Shell>{children}</Shell>;
}

function Splash() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f4f6f8]">
      <div className="flex flex-col items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-brand-800 flex items-center justify-center text-white animate-pulse">
          <svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 3h16v7H4zM4 14h7v7H4zM14 14h6v7h-6z" fill="currentColor"/></svg>
        </div>
        <p className="text-[13px] font-bold text-ink-500">جارٍ تحميل النظام...</p>
      </div>
    </div>
  );
}

function NoAccess() {
  return (
    <div className="card p-10 text-center max-w-md mx-auto mt-10">
      <p className="text-[15px] font-extrabold text-ink-800">لا تملك صلاحية الوصول لهذه الصفحة</p>
      <p className="text-[12.5px] text-ink-400 mt-2">تواصل مع مدير النظام لمنحك الصلاحية المطلوبة.</p>
    </div>
  );
}

export default function App() {
  const { user, loading } = useApp();
  // داخل تطبيق الأندرويد: نطلب عنوان الخادم مرة واحدة قبل أي طلب بيانات
  if (isNativeApp() && !hasServerConfigured()) {
    return <ServerSetup />;
  }
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/" element={<Guard perm="dashboard"><Dashboard /></Guard>} />
      <Route path="/invoices" element={<Guard perm="invoices"><Invoices /></Guard>} />
      <Route path="/invoices/new" element={<Guard perm="invoices"><InvoiceEditor /></Guard>} />
      <Route path="/invoices/:id/edit" element={<Guard perm="invoices"><InvoiceEditor /></Guard>} />
      <Route path="/customers" element={<Guard perm="customers"><Customers /></Guard>} />
      <Route path="/suppliers" element={<Guard perm="suppliers"><Suppliers /></Guard>} />
      <Route path="/products" element={<Guard perm="inventory"><Products /></Guard>} />
      <Route path="/inventory" element={<Guard perm="inventory"><Inventory /></Guard>} />
      <Route path="/purchases" element={<Guard perm="purchases"><Purchases /></Guard>} />
      <Route path="/receipts" element={<Guard perm="vouchers"><Receipts /></Guard>} />
      <Route path="/payments" element={<Guard perm="vouchers"><Payments /></Guard>} />
      <Route path="/statements" element={<Guard perm="statements"><Statements /></Guard>} />
      <Route path="/reports" element={<Guard perm="reports"><Reports /></Guard>} />
      <Route path="/settings" element={<Guard perm="settings_view"><Settings /></Guard>} />
      <Route path="/users" element={<Guard perm="*"><Users /></Guard>} />
      <Route path="/migration" element={<Guard perm="*"><Migration /></Guard>} />
      <Route path="/backup" element={<Guard perm="settings_view"><Backup /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
