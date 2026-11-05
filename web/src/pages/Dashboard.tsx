import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAutoRefresh } from '../lib/refresh';
import { useApp } from '../lib/store';
import { Card, Icon, Kpi, Loading, Badge, Empty, SectionTitle } from '../components/ui';
import {
  fmtMoney, fmtNum, fmtDate, fmtShortDate, monthLabel, startOfMonth, todayISO, daysAgo, statusChip,
} from '../lib/format';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, PieChart, Pie, Cell, Legend, LineChart, Line,
} from 'recharts';

const PALETTE = ['#1f6b60', '#48a390', '#d9b26a', '#7f8d9b', '#2d8577', '#ab7d2f', '#a8dacd', '#5b6a79'];

type Range = 'today' | 'week' | 'month' | 'year' | 'custom';

export default function Dashboard() {
  const { currency, settings } = useApp();
  const nav = useNavigate();
  const [range, setRange] = useState<Range>('month');
  const [from, setFrom] = useState(startOfMonth());
  const [to, setTo] = useState(todayISO());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const applyRange = (r: Range) => {
    setRange(r);
    const t = todayISO();
    if (r === 'today') { setFrom(t); setTo(t); }
    if (r === 'week') { setFrom(daysAgo(6)); setTo(t); }
    if (r === 'month') { setFrom(startOfMonth()); setTo(t); }
    if (r === 'year') { setFrom(t.slice(0, 4) + '-01-01'); setTo(t); }
  };

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const d = await api.get('dashboard', { from, to });
      setData(d);
    } catch {
      /* نتجاهل: نعيد المحاولة في الدورة القادمة */
    } finally {
      if (!silent) setLoading(false);
    }
  }, [from, to]);

  useEffect(() => { load(); }, [load]);

  // تحديث ذكي: عند تغيّر البيانات على جهاز آخر تُحدَّث الأرقام بدون إعادة تحميل الصفحة
  useAutoRefresh(() => load(true));

  const k = data?.kpi || {};
  const salesSeries = useMemo(
    () => (data?.daily || []).map((d: any) => ({ ...d, label: fmtShortDate(d.date) })),
    [data]
  );
  const monthSeries = useMemo(
    () => (data?.monthly || []).map((d: any) => ({ ...d, label: monthLabel(d.month) })),
    [data]
  );
  const cashSeries = useMemo(
    () => (data?.cashflow || []).map((d: any) => ({ ...d, label: fmtShortDate(d.date) })),
    [data]
  );

  return (
    <div className="space-y-4 max-w-[1500px] mx-auto">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-extrabold text-ink-900">لوحة التحكم</h1>
          <p className="text-[12.5px] text-ink-400 mt-0.5">
            نظرة شاملة على المبيعات والخزينة والمخزون — {settings.WorkshopName}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 bg-white rounded-xl border border-ink-100 p-1">
          {([
            ['today', 'اليوم'], ['week', 'أسبوع'], ['month', 'الشهر'], ['year', 'السنة'], ['custom', 'مخصص'],
          ] as [Range, string][]).map(([r, l]) => (
            <button
              key={r}
              onClick={() => applyRange(r)}
              className={`px-3 h-8 rounded-lg text-[12px] font-bold transition ${
                range === r ? 'bg-brand-800 text-white' : 'text-ink-500 hover:bg-ink-50'
              }`}
            >
              {l}
            </button>
          ))}
          {range === 'custom' && (
            <div className="flex items-center gap-1.5 pr-2">
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="field h-8 text-[11.5px] w-[125px]" />
              <span className="text-ink-300 text-[11px]">←</span>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="field h-8 text-[11.5px] w-[125px]" />
            </div>
          )}
        </div>
      </div>

      {/* KPIs */}
      {loading && !data ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => <div key={i} className="card h-[92px] skeleton" />)}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Kpi label="إجمالي المبيعات" value={fmtMoney(k.sales, currency)} hint={`${k.sales_count || 0} فاتورة`} icon="invoice" tone="brand" onClick={() => nav('/invoices')} />
            <Kpi label="إجمالي المشتريات" value={fmtMoney(k.purchases, currency)} hint="خلال الفترة" icon="cart" tone="slate" onClick={() => nav('/purchases')} />
            <Kpi label="المقبوضات النقدية" value={fmtMoney(k.cash_in, currency)} hint="سندات القبض والدفعات" icon="in" tone="green" onClick={() => nav('/receipts')} />
            <Kpi label="المدفوعات النقدية" value={fmtMoney(k.cash_out, currency)} hint="سندات الصرف والدفعات" icon="out" tone="red" onClick={() => nav('/payments')} />
            <Kpi label="مستحقات العملاء" value={fmtMoney(k.receivable, currency)} hint="أرصدة مدينة" icon="users" tone="amber" onClick={() => nav('/customers')} />
            <Kpi label="مستحقات الموردين" value={fmtMoney(k.payable, currency)} hint="أرصدة دائنة" icon="truck" tone="amber" onClick={() => nav('/suppliers')} />
            <Kpi label="قيمة المخزون" value={fmtMoney(k.inventory_value, currency)} hint={`${k.products || 0} منتج`} icon="box" tone="brand" onClick={() => nav('/inventory')} />
            <Kpi label="عملاء نشطون" value={fmtNum(k.active_customers, 0)} hint="مسجلون بالنظام" icon="users" tone="slate" onClick={() => nav('/customers')} />
          </div>

          {/* secondary row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="p-3.5">
              <p className="text-[11.5px] font-bold text-ink-400">تكلفة المبيعات (COGS)</p>
              <p className="text-[16px] font-extrabold text-ink-800 mt-1">{fmtMoney(k.cogs, currency)}</p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11.5px] font-bold text-ink-400">الربح الإجمالي</p>
              <p className={`text-[16px] font-extrabold mt-1 ${k.gross_profit >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                {fmtMoney(k.gross_profit, currency)}
              </p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11.5px] font-bold text-ink-400">المصروفات التشغيلية</p>
              <p className="text-[16px] font-extrabold text-red-600 mt-1">{fmtMoney(k.expenses, currency)}</p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11.5px] font-bold text-ink-400">صافي الربح</p>
              <p className={`text-[16px] font-extrabold mt-1 ${k.net_profit >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                {fmtMoney(k.net_profit, currency)}
              </p>
            </Card>
          </div>

          {/* charts */}
          <div className="grid lg:grid-cols-3 gap-3">
            <Card className="p-4 lg:col-span-2">
              <SectionTitle title="حركة المبيعات" sub={`من ${fmtDate(from)} إلى ${fmtDate(to)}`} />
              {salesSeries.length === 0 ? <Empty msg="لا توجد مبيعات في هذه الفترة" /> : (
                <ResponsiveContainer width="100%" height={230}>
                  <AreaChart data={salesSeries} margin={{ top: 4, right: 6, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gSales" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2d8577" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#2d8577" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} width={54} />
                    <Tooltip
                      contentStyle={{ borderRadius: 12, border: '1px solid #eceff3', fontSize: 12, fontFamily: 'Cairo' }}
                      formatter={(v: any) => [fmtMoney(v, currency), 'المبيعات']}
                    />
                    <Area type="monotone" dataKey="sales" stroke="#1f6b60" strokeWidth={2.2} fill="url(#gSales)" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </Card>

            <Card className="p-4">
              <SectionTitle title="المبيعات حسب التصنيف" />
              {(data?.by_category || []).length === 0 ? <Empty msg="لا توجد بيانات" /> : (
                <ResponsiveContainer width="100%" height={230}>
                  <PieChart>
                    <Pie
                      data={data.by_category} dataKey="value" nameKey="name"
                      innerRadius={48} outerRadius={78} paddingAngle={2} stroke="none"
                    >
                      {data.by_category.map((_: any, i: number) => (
                        <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ borderRadius: 12, border: '1px solid #eceff3', fontSize: 12, fontFamily: 'Cairo' }}
                      formatter={(v: any) => fmtMoney(v, currency)}
                    />
                    <Legend wrapperStyle={{ fontSize: 11, fontFamily: 'Cairo' }} iconType="circle" iconSize={7} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </Card>
          </div>

          <div className="grid lg:grid-cols-2 gap-3">
            <Card className="p-4">
              <SectionTitle title="التدفق النقدي" sub="المقبوضات مقابل المدفوعات" />
              {cashSeries.length === 0 ? <Empty msg="لا توجد حركات نقدية" /> : (
                <ResponsiveContainer width="100%" height={210}>
                  <BarChart data={cashSeries} margin={{ top: 4, right: 6, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10.5, fill: '#7f8d9b' }} axisLine={false} tickLine={false} width={54} />
                    <Tooltip
                      contentStyle={{ borderRadius: 12, border: '1px solid #eceff3', fontSize: 12, fontFamily: 'Cairo' }}
                      formatter={(v: any, n: any) => [fmtMoney(v, currency), n === 'in' ? 'مقبوضات' : 'مدفوعات']}
                    />
                    <Bar dataKey="in" fill="#2d8577" radius={[5, 5, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="out" fill="#e08b8b" radius={[5, 5, 0, 0]} maxBarSize={26} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>

            <Card className="p-4">
              <SectionTitle title="الأكثر مبيعاً" sub="حسب قيمة البيع" />
              {(data?.top_products || []).length === 0 ? <Empty msg="لا توجد بيانات" /> : (
                <div className="space-y-2.5">
                  {data.top_products.slice(0, 6).map((p: any, i: number) => {
                    const max = data.top_products[0].sales || 1;
                    return (
                      <div key={i}>
                        <div className="flex items-center justify-between text-[12px] mb-1">
                          <span className="font-bold text-ink-700 truncate">{p.name}</span>
                          <span className="tabular-nums text-ink-500 font-semibold">{fmtMoney(p.sales, currency)}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-ink-100 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${Math.max(3, (p.sales / max) * 100)}%`, background: PALETTE[i % PALETTE.length] }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          <div className="grid lg:grid-cols-3 gap-3">
            <Card className="p-4 lg:col-span-2">
              <SectionTitle
                title="آخر الفواتير"
                action={<button className="link text-[12.5px]" onClick={() => nav('/invoices')}>عرض الكل</button>}
              />
              <div className="overflow-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="th">الفاتورة</th>
                      <th className="th">التاريخ</th>
                      <th className="th">العميل</th>
                      <th className="th">الصافي</th>
                      <th className="th">متبقي</th>
                      <th className="th">الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.recent_invoices || []).map((i: any) => {
                      const ch = statusChip(i.pay_status);
                      return (
                        <tr key={i.id} className="hover:bg-ink-50/50 cursor-pointer" onClick={() => nav(`/invoices?focus=${i.id}`)}>
                          <td className="td font-bold text-brand-700">{i.inv_no}</td>
                          <td className="td">{fmtDate(i.inv_date)}</td>
                          <td className="td">{i.cust_name}</td>
                          <td className="td tabular-nums font-semibold">{fmtNum(i.net, 2)}</td>
                          <td className={`td tabular-nums ${i.remaining > 0.01 ? 'text-red-600 font-bold' : 'text-ink-400'}`}>{fmtNum(i.remaining, 2)}</td>
                          <td className="td"><span className={`chip ${ch.bg}`}>{ch.text}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {(data?.recent_invoices || []).length === 0 && <Empty msg="لا توجد فواتير بعد" />}
              </div>
            </Card>

            <Card className="p-4">
              <SectionTitle title="تنبيهات المخزون" />
              {(data?.low_stock || []).length === 0 ? (
                <div className="py-8 text-center">
                  <div className="w-10 h-10 mx-auto rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2">
                    <Icon name="check" size={19} />
                  </div>
                  <p className="text-[12.5px] text-ink-400 font-semibold">كل المنتجات بمستويات آمنة</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {data.low_stock.map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-ink-50/60">
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-bold text-ink-800 truncate">{p.name}</p>
                        <p className="text-[11px] text-ink-400">{p.code} · متاح {fmtNum(p.stock, 2)} · حد {fmtNum(p.min_stock, 0)}</p>
                      </div>
                      <Badge tone={p.stock <= 0 ? 'red' : 'amber'}>{p.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-4 pt-3 border-t border-ink-100">
                <p className="text-[11.5px] font-extrabold text-ink-500 mb-2">آخر الحركات المالية</p>
                <div className="space-y-1.5">
                  {(data?.recent_vouchers || []).slice(0, 4).map((v: any) => (
                    <div key={v.id} className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${v.vtype === 'receipt' ? 'bg-emerald-500' : 'bg-red-500'}`} />
                        <span className="font-bold text-ink-700 truncate">{v.voucher_no}</span>
                        <span className="text-ink-400 truncate">{v.party_name}</span>
                      </span>
                      <span className={`tabular-nums font-bold shrink-0 ${v.vtype === 'receipt' ? 'text-emerald-700' : 'text-red-600'}`}>
                        {fmtNum(v.amount, 0)}
                      </span>
                    </div>
                  ))}
                  {(data?.recent_vouchers || []).length === 0 && <p className="text-[11.5px] text-ink-400">لا توجد سندات</p>}
                </div>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
