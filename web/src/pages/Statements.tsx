import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty } from '../components/ui';
import { fmtNum, fmtDate, todayISO, startOfYear, downloadCSV } from '../lib/format';
import { printDocument } from '../lib/print';
import { useAutoRefresh } from '../lib/refresh';
import { openWhatsApp, statementMessage } from '../lib/whatsapp';

export default function Statements() {
  const { currency, settings, toast } = useApp();
  const [params, setParams] = useSearchParams();
  const [kind, setKind] = useState<'customer' | 'supplier'>((params.get('party') as any) || 'customer');
  const [partyId, setPartyId] = useState<number | null>(params.get('id') ? Number(params.get('id')) : null);
  const [parties, setParties] = useState<any[]>([]);
  const [from, setFrom] = useState(startOfYear());
  const [to, setTo] = useState(todayISO());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get<{ items: any[] }>(kind === 'customer' ? 'customers' : 'suppliers');
        setParties(r.items);
      } catch {}
    })();
    setData(null);
  }, [kind]);

  const load = async () => {
    if (!partyId) { toast('اختر الطرف أولاً', 'error'); return; }
    setLoading(true);
    try {
      const r = await api.get(`statements/${kind}`, { id: partyId, from, to });
      setData(r);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    if (partyId) load();
  }, [partyId, kind, from, to]);

  // تحديث ذكي: كشف الحساب يُحدَّث تلقائياً عند أي حركة جديدة من جهاز آخر
  useAutoRefresh(() => { if (partyId) load(); });

  const exportCsv = () => {
    if (!data) return;
    downloadCSV(
      `كشف-${kind === 'customer' ? 'عميل' : 'مورد'}-${data.party.name}-${todayISO()}`,
      ['التاريخ', 'المستند', 'البيان', 'مدين', 'دائن', 'الرصيد'],
      [
        ['', '', 'رصيد سابق', '', '', data.opening],
        ...data.lines.map((l: any) => [fmtDate(l.date), l.doc, l.type, l.debit || '', l.credit || '', l.balance]),
      ]
    );
  };

  const label = kind === 'customer' ? 'العميل' : 'المورد';
  const isCust = kind === 'customer';

  return (
    <div className="space-y-3 max-w-[1400px] mx-auto print-page">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">كشوف الحساب</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">أرصدة سابقة، حركات، ورصيد جاري لكل عميل ومورد</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={exportCsv} disabled={!data}><Icon name="download" size={14} /> تصدير</button>
          <button
            className="btn-soft btn-sm !bg-emerald-50 !text-emerald-700 hover:!bg-emerald-100"
            disabled={!data || !data?.party?.phone}
            onClick={() => { void openWhatsApp(data.party.phone, statementMessage(data, { partyName: data.party.name, from, to }, settings, currency)); }}
            title={data?.party?.phone ? 'إرسال الكشف عبر واتساب' : 'لا يوجد رقم هاتف للطرف'}
          ><Icon name="whatsapp" size={14} /> واتساب</button>
          <button className="btn-primary btn-sm" onClick={() => printDocument(data ? `كشف حساب — ${data.party?.name || ''}` : undefined)} disabled={!data}><Icon name="print" size={14} /> طباعة / PDF</button>
        </div>
      </div>

      <Card className="p-3 no-print">
        <div className="flex flex-wrap gap-2 items-end">
          <div className="flex gap-1 bg-ink-50 rounded-lg p-1">
            {(['customer', 'supplier'] as const).map((k) => (
              <button key={k} onClick={() => { setKind(k); setPartyId(null); }}
                className={`px-3 h-8 rounded-md text-[12px] font-bold ${kind === k ? 'bg-white shadow-sm text-brand-800' : 'text-ink-500'}`}>
                {k === 'customer' ? 'عملاء' : 'موردون'}
              </button>
            ))}
          </div>
          <div className="min-w-[220px] flex-1">
            <select className="field h-10" value={partyId || ''} onChange={(e) => setPartyId(Number(e.target.value) || null)}>
              <option value="">اختر {label}...</option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>{p.name} — رصيد {fmtNum(p.balance, 2)}</option>
              ))}
            </select>
          </div>
          <input type="date" className="field w-[140px] h-10 text-[12px]" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-ink-300 text-[11px] pb-3">←</span>
          <input type="date" className="field w-[140px] h-10 text-[12px]" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </Card>

      {loading ? <Card><Loading rows={8} /></Card> : !data ? <Card><Empty msg="اختر طرفاً لعرض كشف الحساب" icon="statement" /></Card> : (
        <Card className="p-4 sm:p-6 print-area" id="statement">
          <div className="flex items-start justify-between gap-4 pb-3 border-b-2 border-ink-800">
            <div>
              <p className="text-[16px] font-extrabold text-ink-900">{settings.WorkshopName}</p>
              <p className="text-[11px] text-ink-500">{settings.Address} · {settings.Phone}</p>
            </div>
            <div className="text-left">
              <p className="text-[13px] font-extrabold border border-ink-800 rounded px-2.5 py-0.5 inline-block">كشف حساب {label}</p>
              <p className="text-[11px] text-ink-500 mt-1">{fmtDate(from)} — {fmtDate(to)}</p>
            </div>
          </div>

          <div className="grid sm:grid-cols-4 gap-2 my-3 text-[12px]">
            <div><span className="text-ink-400">الاسم: </span><b>{data.party.name}</b></div>
            <div><span className="text-ink-400">الكود: </span><b>{data.party.code}</b></div>
            <div><span className="text-ink-400">الهاتف: </span><b dir="ltr">{data.party.phone || '—'}</b></div>
            <div><span className="text-ink-400">الرصيد النهائي: </span>
              <b className={data.closing > 0.01 ? 'text-red-600' : 'text-emerald-700'}>{fmtNum(data.closing, 2)} {currency}</b>
            </div>
          </div>

          <div className="overflow-x-auto print-scroll">
            <table className="w-full min-w-[720px]">
              <thead>
                <tr>
                  <th className="th w-28">التاريخ</th>
                  <th className="th w-32">المستند</th>
                  <th className="th">البيان</th>
                  <th className="th w-28">مدين</th>
                  <th className="th w-28">دائن</th>
                  <th className="th w-32">الرصيد</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-ink-50/70">
                  <td className="td">—</td>
                  <td className="td">—</td>
                  <td className="td font-bold">رصيد سابق</td>
                  <td className="td">—</td>
                  <td className="td">—</td>
                  <td className="td tabular-nums font-extrabold">{fmtNum(data.opening, 2)}</td>
                </tr>
                {data.lines.map((l: any, i: number) => (
                  <tr key={i} className="hover:bg-ink-50/40">
                    <td className="td">{fmtDate(l.date)}</td>
                    <td className="td font-bold text-brand-700">{l.doc}</td>
                    <td className="td">{l.type}</td>
                    <td className="td tabular-nums">{l.debit ? fmtNum(l.debit, 2) : '—'}</td>
                    <td className="td tabular-nums text-emerald-700">{l.credit ? fmtNum(l.credit, 2) : '—'}</td>
                    <td className="td tabular-nums font-bold">{fmtNum(l.balance, 2)}</td>
                  </tr>
                ))}
                {data.lines.length === 0 && (
                  <tr><td colSpan={6} className="td text-center text-ink-400 py-6">لا توجد حركات في هذه الفترة</td></tr>
                )}
              </tbody>
              <tfoot>
                <tr className="bg-ink-100/70">
                  <td className="td font-extrabold" colSpan={3}>الإجمالي</td>
                  <td className="td tabular-nums font-extrabold">{fmtNum(data.total_debit, 2)}</td>
                  <td className="td tabular-nums font-extrabold">{fmtNum(data.total_credit, 2)}</td>
                  <td className="td tabular-nums font-extrabold text-brand-900">{fmtNum(data.closing, 2)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="mt-5 p-3 rounded-xl bg-ink-50 text-[12.5px] flex flex-wrap items-center justify-between gap-2">
            <span className="text-ink-500">
              {isCust ? 'الرصيد المستحق على العميل' : 'الرصيد المستحق للمورد'}
            </span>
            <span className={`font-extrabold text-[15px] ${data.closing > 0.01 ? 'text-red-600' : data.closing < -0.01 ? 'text-emerald-700' : 'text-ink-500'}`}>
              {fmtNum(Math.abs(data.closing), 2)} {currency}
              {data.closing < -0.01 && (isCust ? ' (رصيد دائن للعميل)' : ' (دفعة مقدمة)')}
            </span>
          </div>

          <p className="mt-6 text-[10.5px] text-ink-400 text-center border-t border-ink-100 pt-2">
            {settings.WorkshopName} — كشف حساب صادر إلكترونياً
          </p>
        </Card>
      )}
    </div>
  );
}
