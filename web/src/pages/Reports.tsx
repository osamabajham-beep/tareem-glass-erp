import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty, Kpi } from '../components/ui';
import { printDocument } from '../lib/print';
import { useAutoRefresh } from '../lib/refresh';
import {
  fmtNum, fmtMoney, fmtDate, fmtShortDate, monthLabel, startOfMonth, startOfYear, todayISO, downloadCSV,
} from '../lib/format';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area, PieChart, Pie, Cell,
} from 'recharts';

const PALETTE = ['#1f6b60', '#48a390', '#d9b26a', '#7f8d9b', '#2d8577', '#ab7d2f', '#a8dacd', '#5b6a79'];

type Tab = 'sales' | 'purchases' | 'financial' | 'inventory' | 'balances';

export default function Reports() {
  const { currency, toast, settings } = useApp();
  const [tab, setTab] = useState<Tab>('sales');
  const [from, setFrom] = useState(startOfMonth());
  const [to, setTo] = useState(todayISO());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.get(`reports/${tab}`, { from, to });
      setData(r);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useAutoRefresh(load);
  useEffect(() => { load(); }, [tab, from, to]);

  const TABS: [Tab, string, string][] = [
    ['sales', 'المبيعات', 'report'],
    ['purchases', 'المشتريات', 'cart'],
    ['financial', 'المالية والخزينة', 'wallet'],
    ['inventory', 'المخزون', 'box'],
    ['balances', 'الأرصدة', 'users'],
  ];

  return (
    <div className="space-y-3 max-w-[1500px] mx-auto print-page">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">مركز التقارير</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">تقارير تفصيلية قابلة للطباعة والتصدير</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={() => printDocument('تقرير — تريم للزجاج')}><Icon name="print" size={14} /> طباعة</button>
        </div>
      </div>

      <div className="flex gap-1 bg-white rounded-xl border border-ink-100 p-1 overflow-x-auto no-print">
        {TABS.map(([k, l, ic]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`flex items-center gap-1.5 px-3.5 h-8 rounded-lg text-[12.5px] font-bold whitespace-nowrap transition ${tab === k ? 'bg-brand-800 text-white' : 'text-ink-500 hover:bg-ink-50'}`}>
            <Icon name={ic} size={14} /> {l}
          </button>
        ))}
      </div>

      <Card className="p-3 flex flex-wrap gap-2 items-center no-print">
        <input type="date" className="field w-[140px] h-9 text-[12px]" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span className="text-ink-300 text-[11px]">←</span>
        <input type="date" className="field w-[140px] h-9 text-[12px]" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn-ghost btn-sm" onClick={() => { setFrom(startOfMonth()); setTo(todayISO()); }}>هذا الشهر</button>
        <button className="btn-ghost btn-sm" onClick={() => { setFrom(startOfYear()); setTo(todayISO()); }}>هذه السنة</button>
        <button className="btn-ghost btn-sm" onClick={() => { setFrom('2000-01-01'); setTo(todayISO()); }}>كل الفترات</button>
      </Card>

      {loading ? <Card><Loading rows={8} /></Card> : (
        <div className="print-area space-y-3">
          <div className="print-doc-header">
            <div className="flex items-start justify-between gap-4 pb-2 mb-3 border-b-2 border-ink-800">
              <div>
                <p className="text-[16px] font-extrabold">{settings.WorkshopName || 'تريم للزجاج'}</p>
                <p className="text-[10.5px] text-ink-600">
                  {settings.Address || ''}{settings.Phone ? ` · هاتف: ${settings.Phone}` : ''}
                </p>
              </div>
              <div className="text-left">
                <p className="text-[12.5px] font-extrabold border border-ink-800 rounded px-2 py-0.5 inline-block">
                  {TABS.find((t) => t[0] === tab)?.[1] || 'تقرير'}
                </p>
                <p className="text-[10.5px] text-ink-600 mt-1">من {fmtDate(from)} إلى {fmtDate(to)}</p>
              </div>
            </div>
          </div>
          {tab === 'sales' && data && <SalesReport d={data} currency={currency} from={from} to={to} />}
          {tab === 'purchases' && data && <PurchasesReport d={data} currency={currency} from={from} to={to} />}
          {tab === 'financial' && data && <FinancialReport data={data} currency={currency} from={from} to={to} />}
          {tab === 'inventory' && data && <InventoryReport data={data} currency={currency} />}
          {tab === 'balances' && data && <BalancesReport data={data} currency={currency} />}
        </div>
      )}
    </div>
  );
}

function Head({ title, from, to }: any) {
  return (
    <div className="flex items-end justify-between gap-3 mb-3 pb-2 border-b border-ink-200">
      <h2 className="text-[15px] font-extrabold text-ink-900">{title}</h2>
      {from && <p className="text-[11.5px] text-ink-500">من {fmtDate(from)} إلى {fmtDate(to)}</p>}
    </div>
  );
}

function Sales({ d, currency, from, to }: any) {
  const chart = (d.by_day || []).map((d0: any) => ({ ...d0, label: fmtShortDate(d0.date) }));
  const monthData = (d.by_month || []).map((m: any) => ({ ...m, label: monthLabel(m.month) }));
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Kpi label="إجمالي المبيعات" value={fmtMoney(d.total, currency)} icon="invoice" tone="brand" />
        <Kpi label="عدد الفواتير" value={fmtNum(d.count, 0)} icon="file" tone="slate" />
        <Kpi label="متوسط الفاتورة" value={fmtMoney(d.count ? d.total / d.count : 0, currency)} icon="report" tone="green" />
        <Kpi label="عدد العملاء" value={fmtNum((d.by_customer || []).length, 0)} icon="users" tone="amber" />
      </div>

      <Card className="p-4 no-print">
        <Head title="المبيعات اليومية" from={from} to={to} />
        {chart.length === 0 ? <Empty msg="لا توجد مبيعات" /> : (
          <ResponsiveContainer className="no-print" width="100%" height={240}>
            <AreaChart data={chart} margin={{ top: 4, right: 6, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="r1" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2d8577" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="#2d8577" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} width={54} />
              <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid #eceff3', fontFamily: 'Cairo' }} formatter={(v: any) => fmtMoney(v, currency)} />
              <Area type="monotone" dataKey="total" stroke="#1f6b60" strokeWidth={2} fill="url(#r1)" />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </Card>

      {monthData.length > 1 && (
        <Card className="p-4 no-print">
          <Head title="المبيعات الشهرية" />
          <ResponsiveContainer className="no-print" width="100%" height={190}>
            <BarChart data={monthData} margin={{ top: 4, right: 6, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} width={54} />
              <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid #eceff3', fontFamily: 'Cairo' }} formatter={(v: any) => fmtMoney(v, currency)} />
              <Bar dataKey="total" fill="#1f6b60" radius={[5, 5, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      )}

      <div className="grid lg:grid-cols-2 gap-3">
        <ReportTable
          title="المبيعات حسب العميل"
          columns={['العميل', 'عدد الفواتير', 'الإجمالي']}
          data={(d.by_customer || []).map((c: any) => [c.name, fmtNum(c.count, 0), fmtNum(c.total, 2)])}
          csvName={`مبيعات-العملاء-${todayISO()}`}
        />
        <ReportTable
          title="المبيعات حسب المنتج"
          columns={['المنتج', 'الكمية', 'الإجمالي']}
          data={(d.by_product || []).map((p: any) => [p.name, fmtNum(p.qty, 2), fmtNum(p.total, 2)])}
          csvName={`مبيعات-المنتجات-${todayISO()}`}
        />
      </div>

      <Card className="p-4">
        <Head title="المبيعات حسب التصنيف" />
        {(d.by_category || []).length === 0 ? <Empty msg="لا توجد بيانات" /> : (
          <div className="grid md:grid-cols-2 gap-4 items-center print:block">
            <ResponsiveContainer className="no-print" width="100%" height={220}>
              <PieChart>
                <Pie data={d.by_category} dataKey="total" nameKey="name" innerRadius={45} outerRadius={80} paddingAngle={2} stroke="none">
                  {d.by_category.map((_: any, i: number) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid #eceff3', fontFamily: 'Cairo' }} formatter={(v: any) => fmtMoney(v, currency)} />
              </PieChart>
            </ResponsiveContainer>
            <div className="space-y-1.5">
              {d.by_category.map((c: any, i: number) => (
                <div key={i} className="flex items-center justify-between text-[12px] px-2 py-1.5 rounded-lg bg-ink-50/60">
                  <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />{c.name}</span>
                  <span className="font-bold tabular-nums">{fmtNum(c.total, 2)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

const SalesReport = Sales;
const PurchasesReport = Purchases;

function ReportTable({
  title, columns, data, currency, csvName, cols, rows,
}: any) {
  const headers = columns || cols || [];
  const body = data || rows || [];
  return (
    <Card className="p-0 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-ink-100">
        <h3 className="text-[13.5px] font-extrabold text-ink-900">{title}</h3>
        <button className="btn-ghost btn-sm no-print" onClick={() => downloadCSV(csvName, headers, body)}>
          <Icon name="download" size={13} /> تصدير
        </button>
      </div>
      <div className="max-h-[320px] overflow-auto print-scroll">
        <table className="w-full">
          <thead className="sticky top-0"><tr>{headers.map((h: string) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {body.length === 0 ? (
              <tr><td colSpan={headers.length} className="td text-center text-ink-400 py-6">لا توجد بيانات</td></tr>
            ) : body.map((r: any[], i: number) => (
              <tr key={i} className="hover:bg-ink-50/40">
                {r.map((c, j) => <td key={j} className={`td ${j > 0 ? 'tabular-nums' : 'font-semibold'}`}>{r[j]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Purchases({ d, currency, from, to }: any) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
        <Kpi label="إجمالي المشتريات" value={fmtMoney(d.total, currency)} icon="cart" tone="slate" />
        <Kpi label="عدد الموردين" value={fmtNum((d.by_supplier || []).length, 0)} icon="truck" tone="brand" />
        <Kpi label="عدد الأيام" value={fmtNum((d.by_day || []).length, 0)} icon="file" tone="green" />
      </div>
      <Card className="p-4 no-print">
        <Head title="المشتريات اليومية" from={from} to={to} />
        {(d.by_day || []).length === 0 ? <Empty msg="لا توجد مشتريات" /> : (
          <ResponsiveContainer className="no-print" width="100%" height={220}>
            <BarChart data={d.by_day.map((x: any) => ({ ...x, label: fmtShortDate(x.date) }))} margin={{ top: 4, right: 6, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} width={54} />
              <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid #eceff3', fontFamily: 'Cairo' }} formatter={(v: any) => fmtMoney(v, currency)} />
              <Bar dataKey="total" fill="#7f8d9b" radius={[5, 5, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>
      <ReportTable title="المشتريات حسب المورد" columns={['المورد', 'عدد العمليات', 'الإجمالي']}
        data={(d.by_supplier || []).map((s: any) => [s.name, fmtNum(s.count, 0), fmtNum(s.total, 2)])}
        csvName={`مشتريات-الموردين-${todayISO()}`} />
    </div>
  );
}

function FinancialReport({ data, currency, from, to }: any) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Kpi label="إجمالي المقبوضات" value={fmtMoney(data.cash_in, currency)} icon="in" tone="green" />
        <Kpi label="إجمالي المدفوعات" value={fmtMoney(data.cash_out, currency)} icon="out" tone="red" />
        <Kpi label="الصافي النقدي" value={fmtMoney(data.net, currency)} icon="wallet" tone={data.net >= 0 ? 'brand' : 'red'} />
        <Kpi label="المصروفات التشغيلية" value={fmtMoney(data.expenses_total, currency)} icon="alert" tone="amber" />
      </div>
      <Card className="p-4">
        <Head title="تفصيل المصروفات التشغيلية" from={from} to={to} />
        {(data.expenses || []).length === 0 ? <Empty msg="لا توجد مصروفات مسجلة" /> : (
          <div className="space-y-2">
            {data.expenses.map((e: any, i: number) => {
              const max = data.expenses[0].total || 1;
              return (
                <div key={i}>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span className="font-bold text-ink-700">{e.name}</span>
                    <span className="tabular-nums font-semibold">{fmtMoney(e.total, currency)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-ink-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(4, (e.total / max) * 100)}%`, background: PALETTE[i % PALETTE.length] }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <Card className="p-4">
        <Head title="ملخص التدفق النقدي" />
        <table className="w-full max-w-md">
          <tbody>
            <tr><td className="td">المقبوضات (+)</td><td className="td tabular-nums text-emerald-700 font-bold">{fmtNum(data.cash_in, 2)}</td></tr>
            <tr><td className="td">المدفوعات (−)</td><td className="td tabular-nums text-red-600 font-bold">{fmtNum(data.cash_out, 2)}</td></tr>
            <tr className="bg-ink-50"><td className="td font-extrabold">الصافي</td><td className="td tabular-nums font-extrabold">{fmtNum(data.net, 2)} {currency}</td></tr>
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function InventoryReport({ data, currency }: any) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
        <Kpi label="قيمة المخزون" value={fmtMoney(data.total_value, currency)} icon="box" tone="brand" />
        <Kpi label="عدد المنتجات" value={fmtNum((data.items || []).length, 0)} icon="file" tone="slate" />
        <Kpi label="تحت الحد الأدنى" value={fmtNum((data.low || []).length, 0)} icon="alert" tone="amber" />
      </div>
      <ReportTable title="تقييم المخزون" columns={['الكود', 'المنتج', 'المخزون', 'الوحدة', 'صناديق', 'الحد الأدنى', 'القيمة', 'الحالة']}
        data={(data.items || []).map((i: any) => [i.code, i.name, fmtNum(i.stock, 3), i.unit, i.box_area ? fmtNum(i.boxes_eq, 3) : '—', fmtNum(i.min_stock, 0), fmtNum(i.value, 2), i.status_label])}
        csvName={`تقييم-المخزون-${todayISO()}`} />
      {(data.low || []).length > 0 && (
        <ReportTable title="منتجات تحت الحد الأدنى" columns={['الكود', 'المنتج', 'المخزون', 'الحد الأدنى', 'الحالة']}
          data={data.low.map((i: any) => [i.code, i.name, fmtNum(i.stock, 3), fmtNum(i.min_stock, 0), i.status_label])}
          csvName={`مخزون-منخفض-${todayISO()}`} />
      )}
    </div>
  );
}

function BalancesReport({ data, currency }: any) {
  const cust = (data.customers || []).filter((c: any) => Math.abs(c.balance) > 0.004);
  const supp = (data.suppliers || []).filter((s: any) => Math.abs(s.balance) > 0.004);
  const totalC = cust.reduce((s: number, c: any) => s + c.balance, 0);
  const totalS = supp.reduce((s: number, c: any) => s + c.balance, 0);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5">
        <Kpi label="إجمالي أرصدة العملاء" value={fmtMoney(totalC, currency)} icon="users" tone="amber" />
        <Kpi label="إجمالي أرصدة الموردين" value={fmtMoney(totalS, currency)} icon="truck" tone="red" />
      </div>
      <ReportTable title="أرصدة العملاء" columns={['الكود', 'العميل', 'الهاتف', 'إجمالي الفواتير', 'المسدد', 'الرصيد']}
        data={cust.map((c: any) => [c.code, c.name, c.phone || '', fmtNum(c.inv_total, 2), fmtNum(c.paid_total, 2), fmtNum(c.balance, 2)])}
        csvName={`أرصدة-العملاء-${todayISO()}`} />
      <ReportTable title="أرصدة الموردين" columns={['الكود', 'المورد', 'الهاتف', 'المشتريات', 'المدفوع', 'الرصيد']}
        data={supp.map((c: any) => [c.code, c.name, c.phone || '', fmtNum(c.pur_total, 2), fmtNum(c.paid_total, 2), fmtNum(c.balance, 2)])}
        csvName={`أرصدة-الموردين-${todayISO()}`} />
    </div>
  );
}
