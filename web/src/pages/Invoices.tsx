import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty, Badge, SearchBox, Confirm } from '../components/ui';
import {
  fmtMoney, fmtNum, fmtDate, statusChip, downloadCSV, todayISO, startOfMonth,
} from '../lib/format';
import PrintInvoice from '../components/PrintInvoice';
import { useAutoRefresh } from '../lib/refresh';
import { invoiceMessage, openWhatsApp, reminderMessage } from '../lib/whatsapp';

export default function Invoices() {
  const { currency, settings, toast, user } = useApp();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState('');
  const [printData, setPrintData] = useState<any>(null);
  const [cancelTarget, setCancelTarget] = useState<any>(null);
  const focusId = params.get('focus');

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.get<{ items: any[] }>('invoices', { from, to, q, status: status || undefined });
      setRows(r.items);
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  };
  useAutoRefresh(load);

  useEffect(() => { load(); }, [q, from, to, status]);

  useEffect(() => {
    if (focus) {
      const el = document.getElementById(`inv-${focus}`);
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [focus, rows]);

  const totals = useMemo(() => {
    const total = rows.reduce((s, r) => s + (r.net || 0), 0);
    const paid = rows.reduce((s, r) => s + (r.received || 0), 0);
    return { total, paid, due: total - paid };
  }, [rows]);

  const openPrint = async (id: number) => {
    try {
      const r = await api.get(`invoices/${id}`);
      setPrintReady(r.invoice);
    } catch (e: any) { alert(e.message); }
  };
  const [ready, setPrintReady] = useState<any>(null);

  /** إرسال الفاتورة كاملة عبر واتساب */
  const sendWhatsApp = async (r: any) => {
    if (!r.phone) {
      toast('لا يوجد رقم هاتف لهذا العميل — أضِفه من شاشة العملاء', 'error');
      return;
    }
    try {
      const full = r.items ? r : (await api.get(`invoices/${r.id}`)).invoice;
      await openWhatsApp(r.phone, invoiceMessage(full, settings, currency));
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  /** تذكير ودّي بالمتبقي */
  const sendReminder = async (r: any) => {
    if (!r.phone) {
      toast('لا يوجد رقم هاتف لهذا العميل', 'error');
      return;
    }
    await openWhatsApp(r.phone, reminderMessage(r, settings, currency));
  };

  const doCancel = async (inv: any) => {
    try {
      await api.del(`invoices/${inv.id}`);
      toast(`تم إلغاء الفاتورة ${inv.inv_no} وعكس أثرها`);
      setCancelTarget(null);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
      setCancelTarget(null);
    }
  };

  const exportCsv = () => {
    downloadCSV(
      `فواتير-${todayISO()}`,
      ['رقم الفاتورة', 'التاريخ', 'العميل', 'الهاتف', 'الإجمالي', 'الخصم', 'الصافي', 'المدفوع', 'المتبقي', 'الحالة'],
      rows.map((r) => [
        r.inv_no, fmtDate(r.inv_date), r.cust_name, r.phone || '', r.subtotal, r.discount, r.net, r.received,
        r.remaining, r.status === 'cancelled' ? 'ملغاة' : r.pay_status,
      ])
    );
  };

  return (
    <div className="space-y-3 max-w-[1500px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">سجل الفواتير</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">{rows.length} فاتورة · إجمالي {fmtMoney(totals.total, currency)}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={exportCsv}><Icon name="download" size={14} /> تصدير</button>
          <button className="btn-primary" onClick={() => nav('/invoices/new')}><Icon name="plus" size={15} /> فاتورة جديدة</button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <Card className="p-3"><p className="text-[11px] font-bold text-ink-400">إجمالي الفواتير</p><p className="text-[16px] font-extrabold text-ink-900 mt-0.5">{fmtNum(totals.total, 2)}</p></Card>
        <Card className="p-3"><p className="text-[11px] font-bold text-ink-400">المحصل</p><p className="text-[16px] font-extrabold text-emerald-700 mt-0.5">{fmtNum(totals.paid, 2)}</p></Card>
        <Card className="p-3"><p className="text-[11px] font-bold text-ink-400">المتبقي</p><p className="text-[16px] font-extrabold text-red-600 mt-0.5">{fmtNum(totals.due, 2)}</p></Card>
      </div>

      <Card className="p-3">
        <div className="flex flex-wrap gap-2 items-center">
          <SearchBox value={q} onChange={setQ} placeholder="رقم الفاتورة أو العميل..." className="w-full sm:w-[240px]" />
          <input type="date" className="field w-[140px] h-9 text-[12px]" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-ink-300 text-[11px]">←</span>
          <input type="date" className="field w-[140px] h-9 text-[12px]" value={to} onChange={(e) => setTo(e.target.value)} />
          <select className="field w-[140px] h-9 text-[12px]" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">كل الحالات</option>
            <option value="active">نشطة</option>
            <option value="cancelled">ملغاة</option>
          </select>
          <button className="btn-ghost btn-sm" onClick={() => { setQ(''); setFrom(''); setTo(''); setStatus(''); }}>مسح</button>
          <button className="btn-ghost btn-sm" onClick={() => { setFrom(startOfMonth()); setTo(todayISO()); }}>هذا الشهر</button>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loading ? <Loading rows={8} /> : rows.length === 0 ? <Empty msg="لا توجد فواتير مطابقة" icon="invoice" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px]">
              <thead>
                <tr>
                  <th className="th">الفاتورة</th>
                  <th className="th">التاريخ</th>
                  <th className="th">العميل</th>
                  <th className="th">الهاتف</th>
                  <th className="th">الصافي</th>
                  <th className="th">المدفوع</th>
                  <th className="th">المتبقي</th>
                  <th className="th">الحالة</th>
                  <th className="th w-20"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const ch = statusChip(r.pay_status);
                  const cancelled = r.status === 'cancelled';
                  return (
                    <tr key={r.id} id={`inv-${r.id}`} className={`hover:bg-ink-50/40 ${cancelled ? 'opacity-55' : ''}`}>
                      <td className="td font-bold text-brand-700">{r.inv_no}</td>
                      <td className="td">{fmtDate(r.inv_date)}</td>
                      <td className="td">{r.cust_name}</td>
                      <td className="td" dir="ltr">{r.phone || '—'}</td>
                      <td className="td tabular-nums font-bold">{fmtNum(r.net, 2)}</td>
                      <td className="td tabular-nums text-emerald-700">{fmtNum(r.received, 2)}</td>
                      <td className={`td tabular-nums ${r.remaining > 0.01 ? 'text-red-600 font-bold' : 'text-ink-400'}`}>{fmtNum(r.remaining, 2)}</td>
                      <td className="td">
                        {cancelled ? <Badge tone="red">ملغاة</Badge> : <span className={`chip ${ch.bg}`}>{ch.text}</span>}
                      </td>
                      <td className="td">
                        <div className="flex items-center gap-1">
                          <button title="طباعة" onClick={() => openPrint(r.id)} className="w-7 h-7 rounded-lg hover:bg-ink-100 text-ink-500 flex items-center justify-center">
                            <Icon name="print" size={14} />
                          </button>
                          {!cancelled && (
                            <button title="إرسال واتساب" onClick={() => sendWhatsApp(r)} className="w-7 h-7 rounded-lg hover:bg-emerald-50 text-emerald-600 flex items-center justify-center">
                              <Icon name="whatsapp" size={14} />
                            </button>
                          )}
                          {!cancelled && r.remaining > 0.01 && (
                            <button title="تذكير بالسداد" onClick={() => sendReminder(r)} className="w-7 h-7 rounded-lg hover:bg-amber-50 text-amber-600 flex items-center justify-center">
                              <Icon name="bell" size={14} />
                            </button>
                          )}
                          {!cancelled && (
                            <button title="تعديل" onClick={() => nav(`/invoices/${r.id}/edit`)} className="w-7 h-7 rounded-lg hover:bg-ink-100 text-ink-500 flex items-center justify-center">
                              <Icon name="edit" size={14} />
                            </button>
                          )}
                          {!cancelled && user?.role === 'admin' && (
                            <button title="إلغاء" onClick={() => setCancelTarget(r)} className="w-7 h-7 rounded-lg hover:bg-red-50 text-ink-400 hover:text-red-600 flex items-center justify-center">
                              <Icon name="trash" size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Confirm
        open={Boolean(cancelTarget)}
        title="إلغاء الفاتورة"
        message={`سيتم إلغاء الفاتورة ${cancelTarget?.inv_no} وعكس أثرها على المخزون وإلغاء الدفعات المرتبطة بها. يبقى السجل محفوظاً للمراجعة. هل تريد المتابعة؟`}
        confirmText="نعم، إلغاء الفاتورة"
        danger
        onConfirm={() => doCancel(cancelTarget)}
        onCancel={() => setCancelTarget(null)}
      />

      {ready && (
        <PrintInvoice invoice={ready} settings={settings} currency={currency} onClose={() => setPrintReady(null)} />
      )}
    </div>
  );
}
