import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty, SearchBox, Modal, Field, Num, Kpi } from '../components/ui';
import { fmtNum, fmtQty, fmtMoney, fmtDate, todayISO, downloadCSV, stockChip } from '../lib/format';
import { useAutoRefresh } from '../lib/refresh';

export default function Inventory() {
  const { currency, toast, can, settings } = useApp();
  const [tab, setTab] = useState<'stock' | 'moves'>('stock');
  const [rows, setRows] = useState<any[]>([]);
  const [totals, setTotals] = useState<any>({});
  const [moves, setMoves] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<any>({ type: 'رصيد افتتاحي', mode: 'boxes' });
  const [busy, setBusy] = useState(false);
  const [mFrom, setMFrom] = useState('');
  const [mTo, setMTo] = useState('');
  const [mType, setMType] = useState('');

  // ============ جرد سريع ============
  const [stOpen, setStOpen] = useState(false);
  const [stRows, setStRows] = useState<any[]>([]);
  const [stDate, setStDate] = useState(todayISO());
  const [stRef, setStRef] = useState('JRD');
  const [stNotes, setStNotes] = useState('');
  const [stBusy, setStBusy] = useState(false);
  const [stConfirm, setStConfirm] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      if (tab === 'stock') {
        const r = await api.get('inventory');
        setRows(r.items);
        setTotals(r.totals);
      } else {
        const r = await api.get('inventory/moves', { from: mFrom, to: mTo, type: mType || undefined });
        setMoves(r.items);
      }
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useAutoRefresh(load);
  useEffect(() => { load(); }, [tab, mFrom, mTo, mType]);

  const stockRows = rows.filter((r) => !q || r.name.includes(q) || r.code.includes(q));

  const saveMove = async () => {
    if (!form.product_id) { toast('اختر المنتج', 'error'); return; }
    setBusy(true);
    try {
      const payload: any = {
        product_id: form.product_id,
        type: form.type,
        move_date: form.move_date || todayISO(),
        notes: form.notes,
        ref: form.ref,
      };
      if (form.mode === 'boxes') {
        payload.boxes = Number(form.boxes) || 0;
        payload.box_area = Number(form.box_area) || null;
      } else {
        payload.qty = Math.abs(Number(form.qty) || 0);
      }
      await api.post('inventory', payload);
      toast('تم تسجيل حركة المخزون');
      setOpen(false);
      setTab('stock');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const selectedProd = rows.find((r) => r.id === form.product_id);

  // ============ جرد سريع ============
  const openStocktake = () => {
    setStRows(rows.map((r) => ({
      product_id: r.id, code: r.code, name: r.name, unit: r.unit,
      system: r.stock, box_area: r.box_area, actual: '',
    })));
    setStDate(todayISO());
    setStRef('JRD');
    setStNotes('');
    setStConfirm(false);
    setStOpen(true);
  };

  const stDiff = (row: any) => {
    if (row.actual === '' || row.actual === null || row.actual === undefined) return null;
    const a = Number(row.actual);
    if (!isFinite(a)) return null;
    return a - Number(row.system || 0);
  };
  const stChanged = stRows.filter((r) => { const d = stDiff(r); return d !== null && Math.abs(d) >= 0.0001; });
  const stTotalIn = stChanged.filter((r) => (stDiff(r) as number) > 0).reduce((s, r) => s + (stDiff(r) as number), 0);
  const stTotalOut = stChanged.filter((r) => (stDiff(r) as number) < 0).reduce((s, r) => s + (stDiff(r) as number), 0);

  const saveStocktake = async () => {
    if (stChanged.length === 0) { toast('لا توجد فروقات — لم تُدخل أي كمية فعلية مختلفة', 'error'); return; }
    if (!stConfirm) { setStConfirm(true); return; }
    setStBusy(true);
    try {
      const r = await api.post('inventory/stocktake', {
        move_date: stDate || todayISO(),
        ref: stRef || 'JRD',
        notes: stNotes,
        items: stChanged.map((x) => ({ product_id: x.product_id, actual_qty: Number(x.actual) })),
      });
      toast(`تم ترحيل الجرد: ${r.count} صنف`);
      if (r.errors && r.errors.length) toast(`${r.errors.length} صنف لم يُرحَّل`, 'error');
      setStOpen(false);
      setStConfirm(false);
      setTab('stock');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setStBusy(false); }
  };

  return (
    <div className="space-y-3 max-w-[1500px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">المخزون والحركات</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">أرصدة المنتجات بالمتر المربع ومعادلها بالصناديق</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={() => {
            if (tab === 'stock') downloadCSV(`المخزون-${todayISO()}`,
              ['الكود', 'المنتج', 'المخزون', 'الوحدة', 'صناديق', 'الحد الأدنى', 'التكلفة', 'قيمة المخزون', 'الحالة'],
              stockRows.map((r) => [r.code, r.name, r.stock, r.unit, r.boxes_eq, r.min_stock, r.cost_price, r.stock_value, r.status_label]));
            else downloadCSV(`حركات-المخزون-${todayISO()}`,
              ['التاريخ', 'المنتج', 'النوع', 'الكمية', 'المرجع', 'ملاحظات', 'المستخدم'],
              moves.map((m) => [fmtDate(m.move_date), m.product_name, m.type, m.qty, m.ref_no || '', m.notes || '', m.created_by || '']));
          }}><Icon name="download" size={14} /> تصدير</button>
          {can('inventory') && (
            <button className="btn-ghost" onClick={openStocktake}>
              <Icon name="report" size={15} /> جرد سريع
            </button>
          )}
          {can('inventory') && (
            <button className="btn-primary" onClick={() => { setForm({ type: 'رصيد افتتاحي', mode: 'boxes', move_date: todayISO() }); setOpen(true); }}>
              <Icon name="plus" size={15} /> حركة مخزون
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Kpi label="قيمة المخزون" value={fmtMoney(totals.value, currency)} icon="box" tone="brand" />
        <Kpi label="عدد المنتجات" value={fmtNum(totals.count, 0)} icon="file" tone="slate" />
        <Kpi label="تحت الحد الأدنى" value={fmtNum(rows.filter((r) => r.stock <= (r.min_stock || 0)).length, 0)} icon="alert" tone="amber" />
        <Kpi label="إجمالي المساحات" value={`${fmtQty(rows.reduce((s, r) => s + (r.stock || 0), 0), 2)} م²`} icon="report" tone="green" />
      </div>

      <div className="flex gap-1 bg-white rounded-xl border border-ink-100 p-1 w-fit">
        {([['stock', 'الأرصدة الحالية'], ['moves', 'سجل الحركات']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 h-8 rounded-lg text-[12.5px] font-bold transition ${tab === k ? 'bg-brand-800 text-white' : 'text-ink-500 hover:bg-ink-50'}`}>
            {l}
          </button>
        ))}
      </div>

      {tab === 'stock' ? (
        <>
          <Card className="p-3"><SearchBox value={q} onChange={setQ} placeholder="بحث بالمنتج..." className="sm:w-[280px]" /></Card>
          <Card className="overflow-hidden">
            {loading ? <Loading rows={8} /> : stockRows.length === 0 ? <Empty msg="لا توجد منتجات" icon="box" /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px]">
                  <thead>
                    <tr>
                      <th className="th w-20">الكود</th>
                      <th className="th">المنتج</th>
                      <th className="th">المخزون</th>
                      <th className="th">الوحدة</th>
                      <th className="th">يعادل صناديق</th>
                      <th className="th">مساحة الصندوق</th>
                      <th className="th">الحد الأدنى</th>
                      <th className="th">قيمة المخزون</th>
                      <th className="th">الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stockRows.map((r) => (
                      <tr key={r.id} className="hover:bg-ink-50/40">
                        <td className="td font-bold text-ink-500 text-[11.5px]">{r.code}</td>
                        <td className="td font-bold text-ink-900">{r.name}</td>
                        <td className="td tabular-nums font-extrabold text-[13.5px]">{fmtQty(r.stock, 3)}</td>
                        <td className="td text-ink-500">{r.unit}</td>
                        <td className="td tabular-nums">{r.box_area ? fmtNum(r.boxes_eq, 4) : '—'}</td>
                        <td className="td tabular-nums text-ink-500">{r.box_area ? fmtNum(r.box_area, 3) : '—'}</td>
                        <td className="td tabular-nums text-ink-400">{fmtNum(r.min_stock, 0)}</td>
                        <td className="td tabular-nums font-semibold">{fmtNum(r.stock_value, 2)}</td>
                        <td className="td"><span className={`chip ${stockChip(r.status_label, settings.LowStockLabel, settings.OutLabel)}`}>{r.status_label}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : (
        <>
          <Card className="p-3 flex flex-wrap gap-2 items-center">
            <input type="date" className="field w-[140px] h-9 text-[12px]" value={mFrom} onChange={(e) => setMFrom(e.target.value)} />
            <span className="text-ink-300 text-[11px]">←</span>
            <input type="date" className="field w-[140px] h-9 text-[12px]" value={mTo} onChange={(e) => setMTo(e.target.value)} />
            <select className="field w-[170px] h-9 text-[12px]" value={mType} onChange={(e) => setMType(e.target.value)}>
              <option value="">كل الأنواع</option>
              {['بيع', 'بيع (استيراد)', 'شراء', 'شراء (استيراد)', 'رصيد افتتاحي', 'نقص تسوية', 'تالف', 'تعديل فاتورة', 'تعديل مشتريات', 'إلغاء فاتورة', 'تسوية استيراد'].map((t) => <option key={t}>{t}</option>)}
            </select>
            <button className="btn-ghost btn-sm" onClick={() => { setMFrom(''); setMTo(''); setMType(''); }}>مسح</button>
          </Card>
          <Card className="overflow-hidden">
            {loading ? <Loading rows={10} /> : moves.length === 0 ? <Empty msg="لا توجد حركات" /> : (
              <div className="overflow-x-auto max-h-[calc(100vh-330px)]">
                <table className="w-full min-w-[900px]">
                  <thead className="sticky top-0">
                    <tr>
                      <th className="th w-14">#</th>
                      <th className="th">التاريخ</th>
                      <th className="th">المنتج</th>
                      <th className="th">النوع</th>
                      <th className="th">الكمية</th>
                      <th className="th">المرجع</th>
                      <th className="th">ملاحظات</th>
                      <th className="th">المستخدم</th>
                    </tr>
                  </thead>
                  <tbody>
                    {moves.map((m) => (
                      <tr key={m.id} className="hover:bg-ink-50/40">
                        <td className="td text-ink-400 text-[11px]">{m.id}</td>
                        <td className="td">{fmtDate(m.move_date)} <span className="text-[10.5px] text-ink-400">{String(m.move_time || '').slice(0, 5)}</span></td>
                        <td className="td"><span className="font-bold text-ink-800">{m.product_name}</span> <span className="text-[10.5px] text-ink-400">{m.code}</span></td>
                        <td className="td"><span className="chip bg-ink-100 text-ink-600">{m.type}</span></td>
                        <td className={`td tabular-nums font-extrabold ${m.qty >= 0 ? 'text-emerald-700' : 'text-red-600'}`} dir="ltr">
                          {m.qty >= 0 ? '+' : ''}{fmtQty(m.qty, 3)}
                        </td>
                        <td className="td text-brand-700 font-semibold text-[11.5px]">{m.ref_no || '—'}</td>
                        <td className="td text-ink-500 max-w-[220px] truncate">{m.notes || '—'}</td>
                        <td className="td text-ink-400 text-[11.5px]">{m.created_by || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      <Modal open={open} title="تسجيل حركة مخزون" onClose={() => setOpen(false)}
        footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>إلغاء</button>
          <button className="btn-primary" onClick={saveMove} disabled={busy}>{busy ? 'جارٍ...' : 'تسجيل الحركة'}</button></>}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="المنتج" required className="sm:col-span-2">
            <select className="field" value={form.product_id || ''} onChange={(e) => {
              const p = rows.find((x) => x.id === Number(e.target.value));
              setForm({ ...form, product_id: p?.id, box_area: p?.box_area, product: p });
            }}>
              <option value="">اختر المنتج...</option>
              {rows.map((r) => <option key={r.id} value={r.id}>{r.code} — {r.name} (متاح {fmtQty(r.stock, 2)})</option>)}
            </select>
          </Field>
          <Field label="نوع الحركة">
            <select className="field" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {['رصيد افتتاحي', 'إضافة تسوية', 'نقص تسوية', 'تالف', 'مرتجع عميل', 'مرتجع مورد'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="التاريخ"><input type="date" className="field" value={form.move_date || ''} onChange={(e) => setForm({ ...form, move_date: e.target.value })} /></Field>
          <Field label="طريقة الإدخال">
            <select className="field" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
              <option value="boxes">بعدد الصناديق</option>
              <option value="qty">بالمتر المربع مباشرة</option>
            </select>
          </Field>
          {form.mode === 'boxes' ? (
            <>
              <Field label="عدد الصناديق"><Num value={form.boxes} onChange={(v) => setForm({ ...form, boxes: v })} /></Field>
              <Field label="مساحة الصندوق (م²)"><Num value={form.box_area} onChange={(v) => setForm({ ...form, box_area: v })} /></Field>
              <div className="sm:col-span-2 p-3 rounded-xl bg-brand-50/60 border border-brand-100 text-[12.5px] font-bold text-brand-900">
                إجمالي الكمية = {fmtQty((Number(form.boxes) || 0) * (Number(form.box_area) || 0), 3)} م²
              </div>
            </>
          ) : (
            <Field label="الكمية (م²)"><Num value={form.qty} onChange={(v) => setForm({ ...form, qty: v })} /></Field>
          )}
          <Field label="ملاحظات" className="sm:col-span-2"><input className="field" value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        </div>
      </Modal>

      {/* ================= جرد سريع ================= */}
      <Modal open={stOpen} title="جرد سريع — تصفير وتعديل الأرصدة" onClose={() => setStOpen(false)} width="max-w-6xl"
        footer={<>
          <button className="btn-ghost" onClick={() => setStOpen(false)}>إلغاء</button>
          {stConfirm && (
            <button className="btn-ghost" onClick={() => setStConfirm(false)}>رجوع للتعديل</button>
          )}
          <button className="btn-primary" onClick={saveStocktake} disabled={stBusy || stChanged.length === 0}>
            {stBusy ? 'جارٍ الترحيل...' : stConfirm ? `تأكيد ترحيل ${stChanged.length} صنف` : `ترحيل التسوية (${stChanged.length})`}
          </button>
        </>}>
        <div className="space-y-3">
          <div className={`p-3 rounded-xl border text-[12.5px] font-bold ${stConfirm ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-brand-50/60 border-brand-100 text-brand-900'}`}>
            {stConfirm
              ? `⚠️ آخر تأكيد: سيتم تسجيل ${stChanged.length} حركة مخزون بتاريخ ${fmtDate(stDate)} وتعديل الأرصدة نهائيًا. لا يمكن الحذف بعد الترحيل (يُصحح بحركة عكسية).`
              : 'اكتب الرصيد الفعلي الموجود عندك في الورشة لكل صنف. اترك الخانة فارغة للأصناف اللي رصيدها صح — البرنامج هيتجاهلها وماراح يعمل لها أي حركة.'}
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="تاريخ الجرد">
              <input type="date" className="field" value={stDate} onChange={(e) => setStDate(e.target.value)} />
            </Field>
            <Field label="رقم المستند / المرجع">
              <input className="field" value={stRef} onChange={(e) => setStRef(e.target.value)} placeholder="JRD" />
            </Field>
            <Field label="ملاحظات">
              <input className="field" value={stNotes} onChange={(e) => setStNotes(e.target.value)} placeholder="جرد نهاية الشهر..." />
            </Field>
          </div>

          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost btn-sm" onClick={() => setStRows(stRows.map((r) => ({ ...r, actual: r.system })))}>
              <Icon name="check" size={13} /> مطابق للكل
            </button>
            <button className="btn-ghost btn-sm" onClick={() => setStRows(stRows.map((r) => ({ ...r, actual: 0 })))}>
              <Icon name="close" size={13} /> تصفير الكل (0)
            </button>
            <button className="btn-ghost btn-sm" onClick={() => setStRows(stRows.map((r) => ({ ...r, actual: '' })))}>
              مسح كل الخانات
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-ink-100">
            <table className="w-full min-w-[760px]">
              <thead>
                <tr>
                  <th className="th w-20">الكود</th>
                  <th className="th">الصنف</th>
                  <th className="th w-28">الرصيد النظامي</th>
                  <th className="th w-32">الرصيد الفعلي</th>
                  <th className="th w-28">الفرق</th>
                  <th className="th w-24">الحركة</th>
                </tr>
              </thead>
              <tbody>
                {stRows.map((r, i) => {
                  const d = stDiff(r);
                  const has = d !== null && Math.abs(d) >= 0.0001;
                  return (
                    <tr key={r.product_id} className={has ? 'bg-amber-50/40' : ''}>
                      <td className="td font-bold text-ink-500 text-[11.5px]">{r.code}</td>
                      <td className="td font-bold text-ink-900">{r.name}</td>
                      <td className="td tabular-nums font-extrabold text-[13px]" dir="ltr">{fmtQty(r.system, 4)}</td>
                      <td className="td">
                        <Num value={r.actual === '' ? null : r.actual} decimals={4}
                          onChange={(v) => {
                            const cp = [...stRows];
                            cp[i] = { ...cp[i], actual: v === null ? '' : v };
                            setStRows(cp);
                            setStConfirm(false);
                          }} className="h-8 text-[12.5px]" />
                      </td>
                      <td className={`td tabular-nums font-extrabold ${d === null ? 'text-ink-300' : d > 0 ? 'text-emerald-700' : d < 0 ? 'text-red-600' : 'text-ink-400'}`} dir="ltr">
                        {d === null ? '—' : `${d > 0 ? '+' : ''}${fmtQty(d, Math.abs(d) < 0.01 ? 4 : 3)}`}
                      </td>
                      <td className="td text-[11px] font-bold text-ink-500">
                        {d === null ? '—' : Math.abs(d) < 0.0001 ? 'مطابق' : d > 0 ? 'إضافة' : 'نقص'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="grid sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-ink-50 border border-ink-100">
              <div className="text-[11px] text-ink-500 font-bold">أصناف بها فرق</div>
              <div className="text-[16px] font-extrabold text-ink-900 tabular-nums">{stChanged.length}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-[11px] text-emerald-700 font-bold">إجمالي الزيادة</div>
              <div className="text-[16px] font-extrabold text-emerald-800 tabular-nums" dir="ltr">+{fmtQty(stTotalIn, 3)} م²</div>
            </div>
            <div className="p-3 rounded-xl bg-red-50 border border-red-200">
              <div className="text-[11px] text-red-700 font-bold">إجمالي النقص</div>
              <div className="text-[16px] font-extrabold text-red-800 tabular-nums" dir="ltr">{fmtQty(stTotalOut, 3)} م²</div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
