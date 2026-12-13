import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty, Kpi } from '../components/ui';
import { printDocument } from '../lib/print';
import { useAutoRefresh } from '../lib/refresh';
import {
  fmtNum, fmtMoney, fmtQty, fmtDate, fmtShortDate, monthLabel, startOfMonth, startOfYear, todayISO, downloadCSV,
} from '../lib/format';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area, PieChart, Pie, Cell,
} from 'recharts';

const PALETTE = ['#1f6b60', '#48a390', '#d9b26a', '#7f8d9b', '#2d8577', '#ab7d2f', '#a8dacd', '#5b6a79'];

type Tab = 'sales' | 'purchases' | 'financial' | 'inventory' | 'balances' | 'profit';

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
      // «ربحية الأصناف» لها مسار خاص في الخادم
      const ep = tab === 'profit' ? 'product_profit' : tab;
      const r = await api.get(`reports/${ep}`, { from, to });
      setData(r);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useAutoRefresh(load);
  useEffect(() => { load(); }, [tab, from, to]);

  const TABS: [Tab, string, string][] = [
    ['sales', 'المبيعات', 'report'],
    ['profit', 'ربحية الأصناف', 'trend'],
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
          {tab === 'profit' && data && <ProfitReport data={data} currency={currency} from={from} to={to} />}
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

function ProfitReport({ data, currency, from, to }: any) {
  const [sort, setSort] = useState<'profit' | 'revenue' | 'margin' | 'qty'>('profit');
  const [expanded, setExpanded] = useState<string | null>(null);

  const items = useMemo(() => {
    const arr = [...(data.items || [])];
    arr.sort((a: any, b: any) => (b[sort] || 0) - (a[sort] || 0));
    return arr;
  }, [data, sort]);

  const t = data.totals || {};
  const best = items.length ? items.reduce((a: any, b: any) => ((b.profit || 0) > (a.profit || 0) ? b : a), items[0]) : null;
  const worst = items.length ? items.reduce((a: any, b: any) => ((b.profit || 0) < (a.profit || 0) ? b : a), items[0]) : null;

  const maxRev = Math.max(1, ...items.map((i: any) => i.revenue || 0));

  return (
    <div className="space-y-3">
      {/* ملخص */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Kpi label="إجمالي المبيعات" value={fmtMoney(t.revenue, currency)} icon="invoice" tone="brand" />
        <Kpi label="إجمالي التكلفة (المصروف)" value={fmtMoney(t.cost, currency)} icon="cart" tone="slate" />
        <Kpi label="إجمالي الربح" value={fmtMoney(t.profit, currency)} icon="trend" tone={t.profit >= 0 ? 'green' : 'red'} />
        <Kpi label="نسبة الربح" value={`${fmtNum(t.margin, 1)}%`} icon="report" tone={t.margin >= 15 ? 'green' : 'amber'} />
      </div>

      {items.length > 0 && (
        <Card className="p-4 no-print">
          <Head title="مقارنة: الإيراد مقابل الربح لكل صنف" from={from} to={to} />
          <ResponsiveContainer width="100%" height={Math.max(200, items.length * 52)}>
            <BarChart data={items} layout="vertical" margin={{ top: 4, right: 20, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="code" tick={{ fontSize: 11, fill: '#3d4a56', fontWeight: 700 }} axisLine={false} tickLine={false} width={58} />
              <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid #eceff3', fontFamily: 'Cairo' }} formatter={(v: any) => fmtMoney(v, currency)} />
              <Bar dataKey="revenue" name="الإيراد" fill="#a8dacd" radius={[0, 4, 4, 0]} maxBarSize={16} />
              <Bar dataKey="profit" name="الربح" fill="#1f6b60" radius={[0, 4, 4, 0]} maxBarSize={16} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      )}

      {/* بطاقات لكل صنف */}
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-2.5 print:hidden">
        {items.map((i: any) => {
          const isOpen = expanded === i.code;
          const good = i.margin >= 20, mid = i.margin >= 10 && i.margin < 20;
          return (
            <div key={i.code} className="bg-white rounded-xl border border-ink-100 shadow-soft overflow-hidden">
              <button onClick={() => setExpanded(isOpen ? null : i.code)}
                className="w-full text-right px-3.5 py-3 hover:bg-ink-50/50 transition">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[13px] font-extrabold text-ink-900 truncate">{i.name}</p>
                    <p className="text-[10.5px] text-ink-400 mt-0.5">{i.code} · {i.invoices} فاتورة</p>
                  </div>
                  <span className={`chip shrink-0 ${good ? 'bg-emerald-50 text-emerald-700' : mid ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'}`}>{fmtNum(i.margin, 1)}%</span>
                </div>
                <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-[9.5px] text-ink-400 font-bold">بعت</p>
                    <p className="text-[12.5px] font-extrabold tabular-nums text-ink-800" dir="ltr">{fmtQty(i.qty, 2)}</p>
                  </div>
                  <div>
                    <p className="text-[9.5px] text-ink-400 font-bold">صرفت</p>
                    <p className="text-[12.5px] font-extrabold tabular-nums text-ink-600" dir="ltr">{fmtNum(i.cost, 0)}</p>
                  </div>
                  <div>
                    <p className="text-[9.5px] text-ink-400 font-bold">كسبت</p>
                    <p className={`text-[12.5px] font-extrabold tabular-nums ${i.profit >= 0 ? 'text-emerald-700' : 'text-red-600'}`} dir="ltr">{fmtNum(i.profit, 0)}</p>
                  </div>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-ink-100 overflow-hidden">
                  <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.max(3, (i.revenue / maxRev) * 100)}%` }} />
                </div>
              </button>
              {isOpen && (
                <div className="px-3.5 pb-3 pt-1 border-t border-ink-100 bg-ink-50/40 text-[11.5px] space-y-1.5">
                  <Row k="الإيراد (المبيعات)" v={fmtMoney(i.revenue, currency)} />
                  <Row k={`التكلفة (${i.cost_source})`} v={fmtMoney(i.cost, currency)} />
                  <Row k="تكلفة الوحدة" v={`${fmtNum(i.unit_cost, 2)} ${currency}/م²`} />
                  <Row k="متوسط سعر البيع" v={`${fmtNum(i.avg_price, 2)} ${currency}/م²`} />
                  <Row k="أقل / أعلى سعر بيع" v={`${fmtNum(i.min_price, 2)} — ${fmtNum(i.max_price, 2)}`} />
                  <Row k="الربح من الوحدة" v={`${fmtNum(i.avg_price - i.unit_cost, 2)} ${currency}/م²`} bold />
                  <Row k="المخزون المتبقي" v={`${fmtQty(i.stock, 3)} م² (${fmtMoney(i.stock_value, currency)})`} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* جدول تفصيلي */}
      <Card className="p-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-ink-100">
          <h3 className="text-[13.5px] font-extrabold text-ink-900">تفصيل ربحية الأصناف</h3>
          <div className="flex items-center gap-1.5 no-print">
            <span className="text-[10.5px] text-ink-400 font-bold">ترتيب:</span>
            {([['profit', 'الربح'], ['revenue', 'الإيراد'], ['margin', 'الهامش'], ['qty', 'الكمية']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setSort(k as any)}
                className={`px-2 h-6 rounded-md text-[10.5px] font-bold transition ${sort === k ? 'bg-brand-800 text-white' : 'bg-ink-100 text-ink-500 hover:bg-ink-200'}`}>{l}</button>
            ))}
            <button className="btn-ghost btn-sm" onClick={() => downloadCSV(`ربحية-الأصناف-${todayISO()}`,
              ['الكود', 'الصنف', 'الكمية المباعة', 'الوحدة', 'الإيراد', 'تكلفة الوحدة', 'التكلفة', 'الربح', 'الهامش %', 'عدد الفواتير', 'المخزون المتبقي'],
              items.map((i: any) => [i.code, i.name, i.qty, i.unit, i.revenue, i.unit_cost, i.cost, i.profit, i.margin, i.invoices, i.stock]))}>
              <Icon name="download" size={13} /> تصدير
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[940px]">
            <thead>
              <tr>
                <th className="th w-16">الكود</th>
                <th className="th">الصنف</th>
                <th className="th w-24">بعت (م²)</th>
                <th className="th w-24">الإيراد</th>
                <th className="th w-24">تكلفة الوحدة</th>
                <th className="th w-24">صرفت (تكلفة)</th>
                <th className="th w-24">كسبت (ربح)</th>
                <th className="th w-20">الهامش</th>
                <th className="th w-20">فواتير</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr><td colSpan={9} className="td text-center text-ink-400 py-8">لا توجد مبيعات في هذه الفترة</td></tr>
              ) : items.map((i: any) => (
                <tr key={i.code} className="hover:bg-ink-50/40">
                  <td className="td font-bold text-ink-500 text-[11.5px]">{i.code}</td>
                  <td className="td font-bold text-ink-900">{i.name}</td>
                  <td className="td tabular-nums font-semibold" dir="ltr">{fmtQty(i.qty, 2)}</td>
                  <td className="td tabular-nums font-semibold" dir="ltr">{fmtNum(i.revenue, 2)}</td>
                  <td className="td tabular-nums text-ink-500" dir="ltr">{fmtNum(i.unit_cost, 2)}</td>
                  <td className="td tabular-nums text-ink-600" dir="ltr">{fmtNum(i.cost, 2)}</td>
                  <td className={`td tabular-nums font-extrabold ${i.profit >= 0 ? 'text-emerald-700' : 'text-red-600'}`} dir="ltr">{fmtNum(i.profit, 2)}</td>
                  <td className="td"><span className={`chip ${i.margin >= 20 ? 'bg-emerald-50 text-emerald-700' : i.margin >= 10 ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'}`}>{fmtNum(i.margin, 1)}%</span></td>
                  <td className="td tabular-nums text-ink-500">{fmtNum(i.invoices, 0)}</td>
                </tr>
              ))}
            </tbody>
            {items.length > 0 && (
              <tfoot>
                <tr className="bg-brand-50/60 border-t-2 border-brand-200">
                  <td className="td" colSpan={2}><span className="font-extrabold text-brand-900">الإجمالي</span></td>
                  <td className="td tabular-nums font-extrabold" dir="ltr">{fmtQty(t.qty, 2)}</td>
                  <td className="td tabular-nums font-extrabold" dir="ltr">{fmtNum(t.revenue, 2)}</td>
                  <td className="td">—</td>
                  <td className="td tabular-nums font-extrabold" dir="ltr">{fmtNum(t.cost, 2)}</td>
                  <td className={`td tabular-nums font-extrabold ${t.profit >= 0 ? 'text-emerald-800' : 'text-red-700'}`} dir="ltr">{fmtNum(t.profit, 2)}</td>
                  <td className="td"><span className="chip bg-emerald-50 text-emerald-700">{fmtNum(t.margin, 1)}%</span></td>
                  <td className="td">—</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>

      {/* أفضل وأضعف صنف */}
      {items.length > 1 && best && worst && (
        <div className="grid md:grid-cols-2 gap-2.5 print:hidden">
          <Card className="p-4 border-r-4 border-emerald-500">
            <p className="text-[11px] font-bold text-emerald-700 mb-1">أعلى صنف ربحًا</p>
            <p className="text-[14px] font-extrabold text-ink-900">{best.name}</p>
            <div className="flex items-center justify-between gap-2 mt-1.5 text-[12px]">
              <span className="text-ink-500">الربح</span>
              <span className="font-extrabold text-emerald-700 tabular-nums" dir="ltr">{fmtMoney(best.profit, currency)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="text-ink-500">الهامش</span>
              <span className="font-bold text-ink-700 tabular-nums" dir="ltr">{fmtNum(best.margin, 1)}%</span>
            </div>
          </Card>
          <Card className="p-4 border-r-4 border-red-400">
            <p className="text-[11px] font-bold text-red-600 mb-1">أقل صنف ربحًا</p>
            <p className="text-[14px] font-extrabold text-ink-900">{worst.name}</p>
            <div className="flex items-center justify-between gap-2 mt-1.5 text-[12px]">
              <span className="text-ink-500">الربح</span>
              <span className={`font-extrabold tabular-nums ${worst.profit >= 0 ? 'text-emerald-700' : 'text-red-600'}`} dir="ltr">{fmtMoney(worst.profit, currency)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="text-ink-500">الهامش</span>
              <span className="font-bold text-ink-700 tabular-nums" dir="ltr">{fmtNum(worst.margin, 1)}%</span>
            </div>
          </Card>
        </div>
      )}

      <p className="text-[11px] text-ink-400 leading-relaxed px-1 print:hidden">
        💡 <b>إزاي بنحسب:</b> الإيراد = مجموع بنود الفواتير المعتمدة (الفواتير الملغاة مستبعدة).
        التكلفة = الكمية المباعة × تكلفة الوحدة — ولو فيه مشتريات مسجَّلة بنستخدم <b>المتوسط المرجح الفعلي</b> من المشتريات،
        وإلا بنستخدم <b>سعر التكلفة</b> المسجَّل على الصنف. الربح = الإيراد − التكلفة.
      </p>
    </div>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-2 ${bold ? 'pt-1 mt-1 border-t border-ink-200' : ''}`}>
      <span className={bold ? 'font-extrabold text-ink-800' : 'text-ink-500'}>{k}</span>
      <span className={`tabular-nums ${bold ? 'font-extrabold text-brand-800' : 'font-semibold text-ink-700'}`} dir="ltr">{v}</span>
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
