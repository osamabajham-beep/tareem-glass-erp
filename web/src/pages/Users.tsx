import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Modal, Field, Confirm } from '../components/ui';
import { ROLE_LABELS, fmtDate } from '../lib/format';

export default function Users() {
  const { toast, user } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<any>({ role: 'sales', username: '', full_name: '', password: '', active: true });
  const [del, setDel] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.get<{ items: any[] }>('users');
      setRows(r.items);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    setBusy(true);
    try {
      if (editing) await api.put(`users/${editing.id}`, form);
      else await api.post('users', form);
      toast(editing ? 'تم تحديث المستخدم' : 'تمت إضافة المستخدم');
      setOpen(false); load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!del) return;
    try {
      await api.del(`users/${del.id}`);
      toast('تم إيقاف المستخدم');
      setDel(null); load();
    } catch (e: any) { toast(e.message, 'error'); setDel(null); }
  };

  return (
    <div className="space-y-3 max-w-[1100px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">المستخدمون والصلاحيات</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">كل عملية تُسجل باسم المستخدم المنفذ</p>
        </div>
        <button className="btn-primary" onClick={() => { setEditing(null); setForm({ role: 'sales', username: '', full_name: '', password: '', active: true }); setOpen(true); }}>
          <Icon name="plus" size={15} /> مستخدم جديد
        </button>
      </div>

      <Card className="overflow-hidden">
        {loading ? <Loading rows={4} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px]">
              <thead><tr>
                <th className="th">المستخدم</th><th className="th">الاسم الكامل</th><th className="th">الدور</th>
                <th className="th">الحالة</th><th className="th">تاريخ الإنشاء</th><th className="th w-20"></th>
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`hover:bg-ink-50/40 ${!r.active ? 'opacity-50' : ''}`}>
                    <td className="td font-bold text-ink-800" dir="ltr">@{r.username}</td>
                    <td className="td">{r.full_name}</td>
                    <td className="td"><span className="chip bg-brand-50 text-brand-700">{ROLE_LABELS[r.role] || r.role}</span></td>
                    <td className="td">{r.active ? <span className="chip bg-emerald-50 text-emerald-700">نشط</span> : <span className="chip bg-red-50 text-red-700">موقوف</span>}</td>
                    <td className="td text-ink-400 text-[11.5px]">{fmtDate(r.created_at)}</td>
                    <td className="td">
                      <div className="flex gap-1">
                        <button onClick={() => { setEditing(r); setForm({ ...r, password: '' }); setOpen(true); }}
                          className="w-7 h-7 rounded-lg hover:bg-ink-100 text-ink-500 flex items-center justify-center"><Icon name="edit" size={14} /></button>
                        {r.id !== user?.id && (
                          <button onClick={() => setDel(r)} className="w-7 h-7 rounded-lg hover:bg-red-50 text-ink-400 hover:text-red-600 flex items-center justify-center"><Icon name="trash" size={14} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-4">
        <p className="text-[12.5px] font-extrabold text-ink-700 mb-2">مصفوفة الصلاحيات</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px]">
            <thead><tr><th className="th">الوحدة</th><th className="th">مدير</th><th className="th">محاسب</th><th className="th">مبيعات</th><th className="th">مخزون</th></tr></thead>
            <tbody>
              {[
                ['لوحة التحكم', 1, 1, 1, 1], ['الفواتير', 1, 1, 1, 0], ['العملاء', 1, 1, 1, 0],
                ['المشتريات', 1, 1, 0, 1], ['الموردون', 1, 1, 0, 1], ['المخزون والمنتجات', 1, 1, 0, 1],
                ['السندات', 1, 1, 0, 0], ['كشوف الحساب', 1, 1, 0, 0], ['التقارير', 1, 1, 0, 0],
                ['الإعدادات', 1, 0, 0, 0], ['المستخدمون', 1, 0, 0, 0], ['استيراد البيانات', 1, 0, 0, 0],
              ].map((r, i) => (
                <tr key={i}>
                  <td className="td font-semibold">{r[0] as string}</td>
                  {[1, 2, 3, 4].map((c) => (
                    <td key={c} className="td text-center">
                      {r[c] ? <span className="text-emerald-600 font-extrabold">✓</span> : <span className="text-ink-300">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={open} title={editing ? `تعديل ${editing.username}` : 'مستخدم جديد'} onClose={() => setOpen(false)} width="max-w-lg"
        footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>إلغاء</button>
          <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'جارٍ...' : 'حفظ'}</button></>}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="اسم المستخدم" required><input className="field" dir="ltr" value={form.username || ''} onChange={(e) => setForm({ ...form, username: e.target.value })} disabled={Boolean(editing)} /></Field>
          <Field label="الاسم الكامل"><input className="field" value={form.full_name || ''} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
          <Field label="الدور">
            <select className="field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label={editing ? 'كلمة مرور جديدة (اختياري)' : 'كلمة المرور'} required={!editing}>
            <input className="field" type="password" value={form.password || ''} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          {editing && (
            <Field label="الحالة">
              <select className="field" value={form.active ? '1' : '0'} onChange={(e) => setForm({ ...form, active: e.target.value === '1' })}>
                <option value="1">نشط</option><option value="0">موقوف</option>
              </select>
            </Field>
          )}
        </div>
      </Modal>

      <Confirm open={Boolean(del)} title="إيقاف المستخدم" message={`سيتم إيقاف حساب "${del?.username}". لن يتمكن من تسجيل الدخول بعد الآن.`}
        confirmText="إيقاف" danger onConfirm={remove} onCancel={() => setDel(null)} />
    </div>
  );
}
