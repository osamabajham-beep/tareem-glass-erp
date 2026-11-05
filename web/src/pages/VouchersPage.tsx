import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty, SearchBox, Confirm, Kpi } from '../components/ui';
import VoucherForm from './VoucherForm';
import VoucherPrintModal from './VoucherPrintModal';
import { fmtNum, fmtDate, fmtMoney, todayISO, downloadCSV } from '../lib/format';
import { useAutoRefresh } from '../lib/refresh';
import { openWhatsApp, voucherMessage } from '../lib/whatsapp';

export default function VouchersPage({ vtype }: { vtype: 'receipt' | 'payment' }) {
  const { currency, toast, settings, user } = useApp();
  const isReceipt = vtype === 'receipt';
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [open, setOpen] = useState(false);
  const [print, setPrint] = useState<any>(null);
  const [cancel, setCancel] = useState<any>(null);

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.get<{ items: any[] }>('vouchers', { type: vtype, q, from, to });
      setRows(r.items);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useAutoRefresh(load);
  useEffect(() => { load(); }, [q, from, to]);

  const total = rows.filter((r) => r.status === 'active').reduce((s, r) => s + r.amount, 0);
  const todayTotal = rows
    .filter((r) => r.status === 'active' && r.v_date === todayISO())
    .reduce((s, r) => s + r.amount, 0);

  const printVoucher = async (id: number) => {
    try {
      const r = await api.get(`vouchers/${id}`);
      setPrint(r.voucher);
    } catch (e: any) { toast(e.message, 'error'); }
  };

  /** إرسال السند عبر واتساب لرقم الطرف */
  const sendWhatsApp = async (row: any) => {
    try {
      const full = await api.get(`vouchers/${row.id}`);
      const v = full.voucher || {};
      const phone = v.party_phone || row.party_phone || '';
      if (!phone) { toast('لا يوجد رقم هاتف مسجّل لهذا الطرف', 'error'); return; }
      await openWhatsApp(phone, voucherMessage(v, settings, currency));
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const doCancel = async () => {
    if (!cancel) return;
    try {
      await api.put(`vouchers/${cancel.id}`, { action: 'cancel', reason: 'إلغاء يدوي من شاشة السندات' });
      toast(`تم إلغاء السند ${cancel.voucher_no} وعكس أثره المالي`);
      setCancel(null);
      load();
    } catch (e: any) { toast(e.message, 'error'); setCancel(null); }
  };

  return (
    <div className="space-y-3 max-w-[1500px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">{isReceipt ? 'سندات القبض' : 'سندات الصرف'}</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">{rows.length} سند · {rows.filter((r) => r.status === 'active').length} نشط</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={() => downloadCSV(
            `${isReceipt ? 'سندات-القبض' : 'سندات-الصرف'}-${todayISO()}`,
            ['رقم السند', 'التاريخ', 'الطرف', 'المبلغ', 'الطريقة', 'البيان', 'الحالة'],
            rows.map((r) => [r.voucher_no, fmtDate(r.v_date), r.party_name, r.amount, r.method || '', r.description || '', r.status === 'active' ? 'نشط' : 'ملغى'])
          )}><Icon name="download" size={14} /> تصدير</button>
          <button className="btn-primary" onClick={() => setOpen(true)}><Icon name="plus" size={15} /> {isReceipt ? 'سند قبض جديد' : 'سند صرف جديد'}</button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <Kpi label={isReceipt ? 'إجمالي المقبوض' : 'إجمالي المصروف'} value={fmtMoney(total, currency)} icon={isReceipt ? 'in' : 'out'} tone={isReceipt ? 'green' : 'red'} />
        <Kpi label="سندات اليوم" value={fmtMoney(todayTotal, currency)} icon="wallet" tone="brand" />
        <Kpi label="سندات ملغاة" value={fmtNum(rows.filter((r) => r.status === 'cancelled').length, 0)} icon="alert" tone="amber" />
      </div>

      <Card className="p-3 flex flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="رقم السند أو الاسم..." className="w-full sm:w-[240px]" />
        <input type="date" className="field w-[140px] h-10 text-[12px]" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span className="text-ink-300 text-[11px] self-center">←</span>
        <input type="date" className="field w-[140px] h-10 text-[12px]" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn-ghost btn-sm h-10" onClick={() => { setQ(''); setFrom(''); setTo(''); }}>مسح</button>
      </Card>

      <Card className="overflow-hidden">
        {loading ? <Loading rows={6} /> : rows.length === 0 ? <Empty msg={`لا توجد ${isReceipt ? 'سندات قبض' : 'سندات صرف'}`} icon="wallet" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px]">
              <thead>
                <tr>
                  <th className="th">رقم السند</th><th className="th">التاريخ</th><th className="th">الطرف</th>
                  <th className="th">المبلغ</th><th className="th">الطريقة</th><th className="th">البيان</th>
                  <th className="th">الحالة</th><th className="th w-20"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`hover:bg-ink-50/40 ${r.status === 'cancelled' ? 'opacity-50' : ''}`}>
                    <td className="td font-bold text-brand-700">{r.voucher_no}</td>
                    <td className="td">{fmtDate(r.v_date)}</td>
                    <td className="td font-semibold">{r.party_name}{r.expense_category ? ` · ${r.expense_category}` : ''}</td>
                    <td className={`td tabular-nums font-extrabold ${isReceipt ? 'text-emerald-700' : 'text-red-600'}`}>{fmtNum(r.amount, 2)}</td>
                    <td className="td text-ink-500">{r.method || '—'}</td>
                    <td className="td text-ink-500 max-w-[210px] truncate">
                      {r.description || '—'}
                      {Array.isArray(r.allocations) && r.allocations.length > 0 && (
                        <span className="block text-[10.5px] text-brand-600">
                          مخصص: {r.allocations.map((a: any) => a.target_no).join(' · ')}
                        </span>
                      )}
                    </td>
                    <td className="td">
                      {r.status === 'active'
                        ? <span className="chip bg-emerald-50 text-emerald-700">نشط</span>
                        : <span className="chip bg-red-50 text-red-700">ملغى</span>}
                    </td>
                    <td className="td">
                      <div className="flex gap-1">
                        <button onClick={() => printVoucher(r.id)} title="طباعة" className="w-7 h-7 rounded-lg hover:bg-ink-100 text-ink-500 flex items-center justify-center"><Icon name="print" size={14} /></button>
                        <button onClick={() => sendWhatsApp(r)} title="إرسال واتساب" className="w-7 h-7 rounded-lg hover:bg-emerald-50 text-emerald-600 flex items-center justify-center"><Icon name="whatsapp" size={14} /></button>
                        {r.status === 'active' && user?.role === 'admin' && (
                          <button onClick={() => setCancel(r)} title="إلغاء" className="w-7 h-7 rounded-lg hover:bg-red-50 text-ink-400 hover:text-red-600 flex items-center justify-center"><Icon name="trash" size={14} /></button>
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

      {open && (
        <VoucherForm open={open} vtype={vtype} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); load(); }} />
      )}
      {print && <VoucherPrintModal voucher={print} settings={settings} currency={currency} onClose={() => setPrint(null)} />}

      <Confirm open={Boolean(cancel)} title="إلغاء السند"
        message={`سيتم إلغاء السند ${cancel?.voucher_no} بمبلغ ${fmtNum(cancel?.amount, 2)} وعكس أثره على رصيد الطرف. يبقى السجل محفوظاً للمراجعة.`}
        confirmText="إلغاء السند" danger onConfirm={doCancel} onCancel={() => setCancel(null)} />
    </div>
  );
}
