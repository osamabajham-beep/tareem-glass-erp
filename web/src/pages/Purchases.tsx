import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty, Modal, Field, Num, SearchBox, Confirm, Kpi } from '../components/ui';
import { fmtNum, fmtQty, fmtMoney, fmtDate, todayISO, METHODS } from '../lib/format';
import { useAutoRefresh } from '../lib/refresh';

type PLine = {
  key: string; product_id: number | null; code: string; product_name: string;
  boxes: number | null; box_area: number | null; qty: number | null; cost: number | null;
};
const newLine = (): PLine => ({ key: Math.random().toString(36).slice(2), product_id: null, code: '', product_name: '', boxes: null, box_area: null, qty: null, cost: null });

export default function Purchases() {
  const { currency, toast } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<any>(null);
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [payOpen, setPayOpen] = useState<any>(null);
  const [payAmount, setPayAmount] = useState<number | null>(null);
  const [payMethod, setPayMethod] = useState('نقدي');

  const [form, setForm] = useState<any>({ pur_date: todayISO(), supp_name: '', supplier_id: null, notes: '', paid_amount: 0, payment_method: 'نقدي' });
  const [lines, setLines] = useState<PLine[]>([newLine()]);

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.get<{ items: any[] }>('purchases', { from, to, q });
      setRows(r.items);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useAutoRefresh(load);
  useEffect(() => { load(); }, [q, from, to]);

  useEffect(() => {
    (async () => {
      try {
        const [p, s] = await Promise.all([api.get<{ items: any[] }>('products'), api.get<{ items: any[] }>('suppliers')]);
        setProducts(p.items.filter((x: any) => x.active));
        setSuppliers(s.items);
      } catch {}
    })();
  }, []);

  const totals = useMemo(() => {
    let subtotal = 0; let qty = 0;
    lines.forEach((l) => {
      const q0 = Number(l.qty) || (Number(l.boxes) || 0) * (Number(l.box_area) || 0);
      subtotal += q0 * (Number(l.cost) || 0);
      qty += q0;
    });
    return { subtotal: Math.round(subtotal * 100) / 100, qty: Math.round(qty * 10000) / 10000 };
  }, [lines]);

  const update = (key: string, patch: Partial<PLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = async () => {
    setErr('');
    if (!form.supp_name?.trim()) { setErr('اسم المورد مطلوب'); return; }
    const valid = lines.filter((l) => l.product_id);
    if (valid.length === 0) { setErr('أضف صنفاً واحداً على الأقل'); return; }
    setBusy(true);
    try {
      await api.post('purchases', {
        ...form,
        paid_amount: Number(form.paid_amount) || 0,
        items: valid.map((l) => {
          const q0 = Number(l.qty) || (Number(l.boxes) || 0) * (Number(l.box_area) || 0);
          return { product_id: l.product_id, boxes: l.boxes, box_area: l.box_area, qty: q0, cost: l.cost };
        }),
      });
      toast('تم تسجيل المشتريات وتحديث المخزون');
      setOpen(false);
      setLines([newLine()]);
      setForm({ pur_date: todayISO(), supp_name: '', supplier_id: null, notes: '', paid_amount: 0, payment_method: 'نقدي' });
      load();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const openDetail = async (id: number) => {
    try {
      const r = await api.get(`purchases/${id}`);
      setDetail(r.purchase);
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const paySupplier = async () => {
    if (!payOpen) return;
    const amt = Number(payAmount) || 0;
    if (amt <= 0) { toast('أدخل مبلغاً صحيحاً', 'error'); return; }
    if (amt > payOpen.remaining + 0.01) { toast(`المبلغ أكبر من المتبقي (${fmtNum(payOpen.remaining, 2)})`, 'error'); return; }
    try {
      await api.post('vouchers', {
        vtype: 'payment', v_date: todayISO(), amount: amt,
        party_type: 'supplier', party_id: payOpen.supplier_id, party_name: payOpen.supp_name,
        method: payMethod, description: `سداد على المشتريات ${payOpen.pur_no}`,
        allocations: [{ target_type: 'purchase', target_id: payOpen.id, amount: amt }],
      });
      toast('تم تسجيل سند الصرف');
      setPayOpen(null); setPayAmount(null);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const totalPurchases = rows.reduce((s, r) => s + (r.total || 0), 0);
  const totalPaid = rows.reduce((s, r) => s + (r.paid || 0), 0);

  return (
    <div className="space-y-3 max-w-[1500px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">المشتريات</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">{rows.length} عملية شراء</p>
        </div>
        <button className="btn-primary" onClick={() => setOpen(true)}><Icon name="plus" size={15} /> عملية شراء</button>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <Kpi label="إجمالي المشتريات" value={fmtMoney(totalPurchases, currency)} icon="cart" tone="slate" />
        <Kpi label="المدفوع للموردين" value={fmtMoney(totalPaid, currency)} icon="out" tone="green" />
        <Kpi label="المتبقي" value={fmtMoney(totalPurchases - totalPaid, currency)} icon="alert" tone="amber" />
      </div>

      <Card className="p-3 flex flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="رقم الشراء أو المورد..." className="w-full sm:w-[250px]" />
        <input type="date" className="field w-[140px] h-10 text-[12px]" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span className="text-ink-300 text-[11px] self-center">←</span>
        <input type="date" className="field w-[140px] h-10 text-[12px]" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn-ghost btn-sm h-10" onClick={() => { setQ(''); setFrom(''); setTo(''); }}>مسح</button>
      </Card>

      <Card className="overflow-hidden">
        {loading ? <Loading rows={6} /> : rows.length === 0 ? <Empty msg="لا توجد مشتريات مسجلة" icon="cart" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px]">
              <thead>
                <tr>
                  <th className="th">رقم الشراء</th><th className="th">التاريخ</th><th className="th">المورد</th>
                  <th className="th">الإجمالي</th><th className="th">المدفوع</th><th className="th">المتبقي</th>
                  <th className="th">ملاحظات</th><th className="th w-24"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-ink-50/40">
                    <td className="td font-bold text-brand-700">{r.pur_no}</td>
                    <td className="td">{fmtDate(r.pur_date)}</td>
                    <td className="td font-semibold">{r.supp_name}</td>
                    <td className="td tabular-nums font-bold">{fmtNum(r.total, 2)}</td>
                    <td className="td tabular-nums text-emerald-700">{fmtNum(r.paid, 2)}</td>
                    <td className={`td tabular-nums ${r.remaining > 0.01 ? 'text-red-600 font-bold' : 'text-ink-400'}`}>{fmtNum(r.remaining, 2)}</td>
                    <td className="td text-ink-500 max-w-[160px] truncate">{r.notes || '—'}</td>
                    <td className="td">
                      <div className="flex gap-1">
                        <button onClick={() => openDetail(r.id)} className="w-7 h-7 rounded-lg hover:bg-ink-100 text-ink-500 flex items-center justify-center" title="التفاصيل"><Icon name="file" size={14} /></button>
                        {r.remaining > 0.01 && (
                          <button onClick={() => { setPayOpen(r); setPayAmount(r.remaining); }} className="w-7 h-7 rounded-lg hover:bg-emerald-50 text-ink-500 hover:text-emerald-700 flex items-center justify-center" title="سداد"><Icon name="out" size={14} /></button>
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

      {/* new purchase */}
      <Modal open={open} title="عملية شراء جديدة" onClose={() => setOpen(false)} width="max-w-4xl"
        footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>إلغاء</button>
          <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'جارٍ الحفظ...' : 'حفظ المشتريات'}</button></>}>
        {err && <div className="mb-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-[12px] font-semibold text-red-700">{err}</div>}
        <div className="grid sm:grid-cols-4 gap-3">
          <Field label="التاريخ"><input type="date" className="field" value={form.pur_date} onChange={(e) => setForm({ ...form, pur_date: e.target.value })} /></Field>
          <Field label="المورد" required className="sm:col-span-2">
            <input className="field" list="supp-list" value={form.supp_name}
              onChange={(e) => {
                const s = suppliers.find((x) => x.name === e.target.value);
                setForm({ ...form, supp_name: e.target.value, supplier_id: s?.id || null });
              }} placeholder="اسم المورد" />
            <datalist id="supp-list">{suppliers.map((s) => <option key={s.id} value={s.name} />)}</datalist>
          </Field>
          <Field label="المدفوع الآن"><Num value={form.paid_amount} onChange={(v) => setForm({ ...form, paid_amount: v })} /></Field>
        </div>

        <div className="mt-4 border border-ink-100 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 bg-ink-50/60">
            <p className="text-[12.5px] font-extrabold text-ink-700">أصناف المشتريات</p>
            <button className="btn-soft btn-sm" onClick={() => setLines((l) => [...l, newLine()])}><Icon name="plus" size={13} /> سطر</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead><tr>
                <th className="th min-w-[180px]">المنتج</th><th className="th">صناديق</th><th className="th">مساحة الصندوق</th>
                <th className="th">الكمية م²</th><th className="th">التكلفة/م²</th><th className="th">الإجمالي</th><th className="th w-8"></th>
              </tr></thead>
              <tbody>
                {lines.map((l) => {
                  const q0 = Number(l.qty) || (Number(l.boxes) || 0) * (Number(l.box_area) || 0);
                  return (
                    <tr key={l.key}>
                      <td className="td">
                        <select className="field h-8 text-[12px]" value={l.product_id || ''} onChange={(e) => {
                          const p = products.find((x) => x.id === Number(e.target.value));
                          update(l.key, { product_id: p?.id || null, code: p?.code || '', product_name: p?.name || '', box_area: p?.box_area || null, cost: p?.cost_price || null });
                        }}>
                          <option value="">اختر...</option>
                          {products.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
                        </select>
                      </td>
                      <td className="td"><Num value={l.boxes} onChange={(v) => update(l.key, { boxes: v })} className="w-[70px] h-8 text-[12px]" /></td>
                      <td className="td"><Num value={l.box_area} onChange={(v) => update(l.key, { box_area: v })} className="w-[80px] h-8 text-[12px]" /></td>
                      <td className="td"><Num value={l.qty} onChange={(v) => update(l.key, { qty: v })} className="w-[80px] h-8 text-[12px]" placeholder={q0 ? String(q0) : '0'} /></td>
                      <td className="td"><Num value={l.cost} onChange={(v) => update(l.key, { cost: v })} className="w-[80px] h-8 text-[12px]" /></td>
                      <td className="td tabular-nums font-bold text-[12.5px]">{fmtNum(q0 * (Number(l.cost) || 0), 2)}</td>
                      <td className="td"><button onClick={() => setLines((ls) => ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls)} className="w-7 h-7 rounded-lg hover:bg-red-50 text-ink-300 hover:text-red-600"><Icon name="trash" size={13} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-3 py-2 bg-ink-50/60 flex items-center justify-between text-[12.5px]">
            <span className="text-ink-500">إجمالي الكمية: <b className="text-ink-800">{fmtQty(totals.qty, 3)} م²</b></span>
            <span className="font-extrabold text-ink-900">الإجمالي: {fmtMoney(totals.subtotal, currency)}</span>
          </div>
        </div>
        <Field label="ملاحظات" className="mt-3"><input className="field" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </Modal>

      {/* detail */}
      <Modal open={Boolean(detail)} title={`تفاصيل المشتريات ${detail?.pur_no || ''}`} onClose={() => setDetail(null)} width="max-w-2xl">
        {detail && (
          <div>
            <div className="grid sm:grid-cols-3 gap-2 text-[12.5px] mb-3">
              <p><span className="text-ink-400">المورد: </span><b>{detail.supp_name}</b></p>
              <p><span className="text-ink-400">التاريخ: </span><b>{fmtDate(detail.pur_date)}</b></p>
              <p><span className="text-ink-400">الحالة: </span><b>{detail.status === 'active' ? 'نشطة' : 'ملغاة'}</b></p>
            </div>
            <table className="w-full">
              <thead><tr><th className="th">المنتج</th><th className="th">صناديق</th><th className="th">مساحة الصندوق</th><th className="th">الكمية</th><th className="th">التكلفة</th><th className="th">الإجمالي</th></tr></thead>
              <tbody>
                {(detail.items || []).map((it: any) => (
                  <tr key={it.id}>
                    <td className="td">{it.product_name} <span className="text-[10.5px] text-ink-400">{it.code}</span></td>
                    <td className="td">{it.boxes ?? '—'}</td>
                    <td className="td">{it.box_area ? fmtNum(it.box_area, 3) : '—'}</td>
                    <td className="td tabular-nums">{fmtQty(it.qty, 3)}</td>
                    <td className="td tabular-nums">{fmtNum(it.cost, 2)}</td>
                    <td className="td tabular-nums font-bold">{fmtNum(it.line_total, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 grid grid-cols-3 gap-2 text-[12.5px] text-center">
              <div className="p-2 rounded-lg bg-ink-50"><p className="text-ink-400 text-[11px]">الإجمالي</p><p className="font-extrabold">{fmtNum(detail.total, 2)}</p></div>
              <div className="p-2 rounded-lg bg-emerald-50"><p className="text-emerald-600 text-[11px]">المدفوع</p><p className="font-extrabold text-emerald-700">{fmtNum(detail.paid, 2)}</p></div>
              <div className="p-2 rounded-lg bg-red-50"><p className="text-red-500 text-[11px]">المتبقي</p><p className="font-extrabold text-red-600">{fmtNum(detail.remaining, 2)}</p></div>
            </div>
          </div>
        )}
      </Modal>

      {/* quick payment */}
      <Modal open={Boolean(payOpen)} title="سداد للمورد" onClose={() => setPayOpen(null)} width="max-w-md"
        footer={<><button className="btn-ghost" onClick={() => setPayOpen(null)}>إلغاء</button>
          <button className="btn-primary" onClick={paySupplier}>تسجيل السند</button></>}>
        {payOpen && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-ink-50 text-[12.5px]">
              <p><span className="text-ink-400">المورد: </span><b>{payOpen.supp_name}</b></p>
              <p><span className="text-ink-400">المشتريات: </span><b>{payOpen.pur_no}</b></p>
              <p><span className="text-ink-400">المتبقي: </span><b className="text-red-600">{fmtNum(payOpen.remaining, 2)}</b></p>
            </div>
            <Field label="المبلغ"><Num value={payAmount} onChange={setPayAmount} /></Field>
            <Field label="طريقة الدفع"><select className="field" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
