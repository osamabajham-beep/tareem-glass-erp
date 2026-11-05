import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty, SearchBox, Modal, Field, Num, Confirm } from '../components/ui';
import { fmtNum, fmtMoney, downloadCSV, todayISO } from '../lib/format';
import { useAutoRefresh } from '../lib/refresh';

type Row = any;

export function PartyPage({
  kind,
}: { kind: 'customer' | 'supplier' }) {
  const isCust = kind === 'customer';
  const { currency, toast, can } = useApp();
  const nav = useNavigate();
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Row | null>(null);
  const [open, setOpen] = useState(false);
  const [del, setDel] = useState<Row | null>(null);
  const [form, setForm] = useState<any>({});
  const [busy, setBusy] = useState(false);

  const endpoint = isCust ? 'customers' : 'suppliers';

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.get<{ items: Row[] }>(endpoint, { q });
      setRows(r.items);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useAutoRefresh(load);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [q]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: '', phone: '', address: '', notes: '', opening_balance: 0, code: '' });
    setOpen(true);
  };
  const openEdit = (r: Row) => {
    setEditing(r);
    setForm({ ...r });
    setOpen(true);
  };

  const save = async () => {
    if (!form.name?.trim()) { toast('الاسم مطلوب', 'error'); return; }
    setBusy(true);
    try {
      if (editing) await api.put(`${endpoint}/${editing.id}`, form);
      else await api.post(endpoint, form);
      toast(editing ? 'تم تحديث البيانات' : 'تمت الإضافة بنجاح');
      setOpen(false);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!del) return;
    try {
      const r = await api.del(`${endpoint}/${del.id}`);
      toast(r.message || 'تم الحذف');
      setDel(null);
      load();
    } catch (e: any) { toast(e.message, 'error'); setDel(null); }
  };

  const totals = {
    balance: rows.reduce((s, r) => s + (r.balance || 0), 0),
    active: rows.filter((r) => r.active).length,
  };

  return (
    <div className="space-y-3 max-w-[1500px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">{isCust ? 'العملاء' : 'الموردون'}</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">
            {rows.length} {isCust ? 'عميل' : 'مورد'} · إجمالي الأرصدة {fmtMoney(totals.balance, currency)}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={() => downloadCSV(
            `${isCust ? 'العملاء' : 'الموردون'}-${todayISO()}`,
            ['الكود', 'الاسم', 'الهاتف', 'العنوان', 'الرصيد'],
            rows.map((r) => [r.code, r.name, r.phone || '', r.address || '', r.balance]),
          )}><Icon name="download" size={14} /> تصدير</button>
          <button className="btn-primary" onClick={openNew}><Icon name="plus" size={15} /> {isCust ? 'عميل جديد' : 'مورد جديد'}</button>
        </div>
      </div>

      <Card className="p-3">
        <SearchBox value={q} onChange={setQ} placeholder={isCust ? 'ابحث بالاسم أو الهاتف...' : 'ابحث باسم المورد...'} className="sm:w-[300px]" />
      </Card>

      <Card className="overflow-hidden">
        {loading ? <Loading rows={8} /> : rows.length === 0 ? <Empty msg={`لا يوجد ${isCust ? 'عملاء' : 'موردون'} بعد`} icon="users" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px]">
              <thead>
                <tr>
                  <th className="th w-20">الكود</th>
                  <th className="th">الاسم</th>
                  <th className="th">الهاتف</th>
                  <th className="th">العنوان</th>
                  <th className="th">{isCust ? 'إجمالي المشتريات' : 'إجمالي الفواتير'}</th>
                  <th className="th">{isCust ? 'المسدد' : 'المدفوع'}</th>
                  <th className="th">الرصيد</th>
                  <th className="th w-24"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`hover:bg-ink-50/40 ${!r.active ? 'opacity-50' : ''}`}>
                    <td className="td font-bold text-ink-600 text-[11.5px]">{r.code}</td>
                    <td className="td font-bold text-ink-900">{r.name} {!r.active && <span className="text-[10px] text-red-500">(موقوف)</span>}</td>
                    <td className="td" dir="ltr">{r.phone || '—'}</td>
                    <td className="td text-ink-500 max-w-[180px] truncate">{r.address || '—'}</td>
                    <td className="td tabular-nums">{fmtNum(isCust ? r.inv_total : r.pur_total, 2)}</td>
                    <td className="td tabular-nums text-emerald-700">{fmtNum(r.paid_total, 2)}</td>
                    <td className={`td tabular-nums font-extrabold ${r.balance > 0.01 ? 'text-red-600' : r.balance < -0.01 ? 'text-emerald-700' : 'text-ink-400'}`}>
                      {fmtNum(r.balance, 2)}
                    </td>
                    <td className="td">
                      <div className="flex items-center gap-1">
                        {can('statements') && (
                          <button title="كشف حساب" onClick={() => nav(`/statements?party=${kind}&id=${r.id}`)}
                            className="w-7 h-7 rounded-lg hover:bg-brand-50 text-ink-500 hover:text-brand-700 flex items-center justify-center">
                            <Icon name="statement" size={14} />
                          </button>
                        )}
                        {can('*') && (
                          <>
                            <button title="تعديل" onClick={() => openEdit(r)} className="w-7 h-7 rounded-lg hover:bg-ink-100 text-ink-500 flex items-center justify-center">
                              <Icon name="edit" size={14} />
                            </button>
                            <button title="حذف" onClick={() => setDel(r)} className="w-7 h-7 rounded-lg hover:bg-red-50 text-ink-400 hover:text-red-600 flex items-center justify-center">
                              <Icon name="trash" size={14} />
                            </button>
                          </>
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

      <Modal
        open={open}
        title={editing ? `تعديل ${editing.name}` : (isCust ? 'عميل جديد' : 'مورد جديد')}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn-ghost" onClick={() => setOpen(false)}>إلغاء</button>
            <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'جارٍ الحفظ...' : 'حفظ'}</button>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="الاسم" required className="sm:col-span-2">
            <input className="field" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </Field>
          <Field label="الهاتف">
            <input className="field" dir="ltr" value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="الكود" hint="اتركه فارغاً للتوليد التلقائي">
            <input className="field" dir="ltr" value={form.code || ''} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          </Field>
          <Field label="العنوان" className="sm:col-span-2">
            <input className="field" value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label="رصيد افتتاحي" hint={isCust ? 'موجب = مستحق على العميل' : 'موجب = مستحق للمورد'}>
            <Num value={form.opening_balance} onChange={(v) => setForm({ ...form, opening_balance: v })} />
          </Field>
          <Field label="الحالة">
            <select className="field" value={form.active === 0 ? '0' : '1'} onChange={(e) => setForm({ ...form, active: e.target.value === '1' })}>
              <option value="1">فعال</option>
              <option value="0">موقوف</option>
            </select>
          </Field>
          <Field label="ملاحظات" className="sm:col-span-2">
            <textarea className="field h-20 py-2" value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
        </div>
      </Modal>

      <Confirm
        open={Boolean(del)}
        title="حذف السجل"
        message={`هل تريد حذف "${del?.name}"؟ إذا كان لديه حركات مسجلة سيتم إيقافه فقط للحفاظ على السجلات المحاسبية.`}
        confirmText="حذف"
        danger
        onConfirm={remove}
        onCancel={() => setDel(null)}
      />
    </div>
  );
}

export default function Customers() {
  return <PartyPage kind="customer" />;
}
