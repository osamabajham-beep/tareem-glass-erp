import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Modal, Field, Num, Confirm, SearchBox } from '../components/ui';
import {
  fmtMoney, fmtNum, fmtQty, todayISO, METHODS, fmtDate,
} from '../lib/format';
import PrintInvoice from '../components/PrintInvoice';

type Line = {
  key: string;
  product_id: number | null;
  code: string;
  product_name: string;
  unit: string;
  method: 'AREA' | 'QTY';
  length: number | null;
  width: number | null;
  pieces: number | null;
  qty: number | null;
  price: number | null;
  stock: number;
};

const newLine = (): Line => ({
  key: Math.random().toString(36).slice(2),
  product_id: null, code: '', product_name: '', unit: 'م²', method: 'AREA',
  length: null, width: null, pieces: 1, qty: null, price: null, stock: 0,
});

export function calcLine(l: Line): { qty: number; total: number } {
  let qty = 0;
  if (l.method === 'AREA') {
    qty = (Number(l.length) || 0) * (Number(l.width) || 0) * (Number(l.pieces) || 1);
  } else {
    qty = Number(l.qty) || 0;
  }
  const total = qty * (Number(l.price) || 0);
  return { qty: Math.round(qty * 10000) / 10000, total: Math.round(total * 100) / 100 };
}

export default function InvoiceEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const { currency, toast, settings } = useApp();
  const editing = Boolean(id);

  const [invDate, setInvDate] = useState(todayISO());
  const [custId, setCustId] = useState<number | null>(null);
  const [custName, setCustName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [discount, setDiscount] = useState<number | null>(0);
  const [paid, setPaid] = useState<number | null>(0);
  const [payMethod, setPayMethod] = useState('نقدي');
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [products, setProducts] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [invNo, setInvNo] = useState('');
  const [busy, setBusy] = useState(false);
  const [pickLine, setPickLine] = useState<string | null>(null);
  const [prodSearch, setProdSearch] = useState('');
  const [showPrint, setShowPrint] = useState(false);
  const [savedInvoice, setSavedInvoice] = useState<any>(null);
  const [received, setReceived] = useState(0);
  const [err, setErr] = useState('');
  const [confirmSave, setConfirmSave] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [p, c] = await Promise.all([
          api.get<{ items: any[] }>('products'),
          api.get<{ items: any[] }>('customers'),
        ]);
        setProducts(p.items.filter((x: any) => x.active));
        setCustomers(c.items);
      } catch (e: any) {
        toast(e.message, 'error');
      }
    })();
  }, []);

  useEffect(() => {
    if (editing) {
      api.get(`invoices/${id}`).then((r) => {
        const inv = r.invoice;
        setInvNo(inv.inv_no);
        setInvDate(inv.inv_date);
        setCustId(inv.customer_id);
        setCustName(inv.cust_name);
        setPhone(inv.phone || '');
        setAddress(inv.address || '');
        setNotes(inv.notes || '');
        setDiscount(inv.discount || 0);
        setReceived(inv.received || 0);
        setLines(
          inv.items.map((it: any) => ({
            key: String(it.id),
            product_id: it.product_id,
            code: it.code,
            product_name: it.product_name,
            unit: it.unit,
            method: it.method === 'QTY' ? 'QTY' : 'AREA',
            length: it.length,
            width: it.width,
            pieces: it.pieces ?? 1,
            qty: it.qty,
            price: it.price,
            stock: 0,
          }))
        );
        setSavedInvoice(inv);
      }).catch((e) => toast(e.message, 'error'));
    } else {
      api.get('invoices/next-no').then((r) => setInvNo(r.number)).catch(() => {});
    }
  }, [id]);

  const totals = useMemo(() => {
    let subtotal = 0;
    let area = 0;
    let pieces = 0;
    lines.forEach((l) => {
      const c = calcLine(l);
      subtotal += c.total;
      if (l.method === 'AREA') {
        area += c.qty;
        pieces += Number(l.pieces) || 0;
      } else {
        pieces += Number(l.qty) || 0;
      }
    });
    subtotal = Math.round(subtotal * 100) / 100;
    const disc = Number(discount) || 0;
    const net = Math.round((subtotal - disc) * 100) / 100;
    const paidV = Number(paid) || 0;
    return { subtotal, disc, net, area: Math.round(area * 10000) / 10000, pieces, paid: paidV, remaining: Math.round((net - paidV) * 100) / 100 };
  }, [lines, discount, paid]);

  const updateLine = (key: string, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const chooseProduct = (key: string, p: any) => {
    updateLine(key, {
      product_id: p.id,
      code: p.code,
      product_name: p.name,
      unit: p.unit,
      method: p.method === 'QTY' ? 'QTY' : 'AREA',
      price: p.sale_price,
      stock: p.stock ?? 0,
      qty: p.method === 'QTY' ? (lines.find((x) => x.key === key)?.qty ?? 1) : null,
    });
    setPickLine(null);
    setProdSearch('');
  };

  const chooseCustomer = (c: any) => {
    setCustId(c.id);
    setCustName(c.name);
    setPhone(c.phone || '');
    setAddress(c.address || '');
  };

  const validate = (): string => {
    if (!custName.trim()) return 'اسم العميل مطلوب';
    const valid = lines.filter((l) => l.product_id);
    if (valid.length === 0) return 'أضف صنفاً واحداً على الأقل';
    for (let i = 0; i < valid.length; i++) {
      const l = valid[i];
      const c = calcLine(l);
      if (c.qty <= 0) return `الصنف "${l.product_name}" — الكمية يجب أن تكون أكبر من صفر`;
      if (!l.price) return `الصنف "${l.product_name}" — السعر مطلوب`;
    }
    if (totals.disc > totals.subtotal) return 'الخصم أكبر من إجمالي الفاتورة';
    if (totals.paid > totals.net + 0.01) return 'المبلغ المدفوع أكبر من صافي الفاتورة';
    return '';
  };

  const doSave = async () => {
    const v = validate();
    if (v) { setErr(v); setConfirmSave(false); return; }
    setErr('');
    setBusy(true);
    try {
      const payload = {
        inv_date: invDate,
        customer_id: custId,
        cust_name: custName.trim(),
        phone,
        address,
        discount: Number(discount) || 0,
        notes,
        paid_amount: Number(paid) || 0,
        payment_method: payMethod,
        items: lines.filter((l) => l.product_id).map((l) => {
          const c = calcLine(l);
          return {
            product_id: l.product_id,
            method: l.method,
            length: l.length,
            width: l.width,
            pieces: l.pieces,
            qty: c.qty,
            price: l.price,
          };
        }),
      };
      const r = editing ? await api.put(`invoices/${id}`, payload) : await api.post('invoices', payload);
      toast(editing ? 'تم تحديث الفاتورة بنجاح' : `تم حفظ الفاتورة ${r.invoice.inv_no}`);
      setSavedInvoice(r.invoice);
      setConfirmSave(false);
      setShowPrint(true);
      if (!editing) nav(`/invoices/${r.invoice.id}/edit`, { replace: true });
    } catch (e: any) {
      setErr(e.message);
      setConfirmSave(false);
    } finally {
      setBusy(false);
    }
  };

  const filteredProducts = products.filter(
    (p) => !prodSearch || p.name.includes(prodSearch) || p.code.includes(prodSearch) || (p.category || '').includes(prodSearch)
  );

  const areaLines = lines.filter((l) => l.method === 'AREA' && l.product_id).length;

  return (
    <div className="space-y-3 max-w-[1400px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button className="btn-ghost btn-sm" onClick={() => nav('/invoices')}>
            <Icon name="chevron" size={14} className="rotate-180" /> رجوع
          </button>
          <div>
            <h1 className="text-[19px] font-extrabold text-ink-900">
              {editing ? `تعديل الفاتورة ${invNo}` : 'فاتورة مبيعات جديدة'}
            </h1>
            <p className="text-[11.5px] text-ink-400">
              {editing ? 'تعديل الفاتورة يعكس حركة المخزون السابقة تلقائياً' : `سيتم إنشاء رقم الفاتورة ${invNo || '...'}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {editing && (
            <button className="btn-ghost btn-sm" onClick={() => setShowPrint(true)}>
              <Icon name="print" size={14} /> طباعة
            </button>
          )}
          <button className="btn-primary" onClick={() => setConfirmSave(true)} disabled={busy}>
            <Icon name="check" size={15} /> {busy ? 'جارٍ الحفظ...' : 'حفظ الفاتورة'}
          </button>
        </div>
      </div>

      {err && (
        <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-[12.5px] font-semibold text-red-700 flex items-start gap-2">
          <Icon name="alert" size={15} className="mt-0.5 shrink-0" /> {err}
        </div>
      )}

      <div className="grid lg:grid-cols-[1fr_320px] gap-3 items-start">
        <div className="space-y-3 min-w-0">
          {/* header data */}
          <Card className="p-4">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Field label="رقم الفاتورة">
                <input className="field bg-ink-50 text-ink-500 font-bold" value={invNo} disabled />
              </Field>
              <Field label="التاريخ" required>
                <input type="date" className="field" value={invDate} onChange={(e) => setInvDate(e.target.value)} />
              </Field>
              <Field label="العميل" required className="sm:col-span-2">
                <div className="flex gap-2">
                  <input
                    className="field"
                    list="customers-list"
                    value={custName}
                    onChange={(e) => { setCustName(e.target.value); setCustId(null); }}
                    placeholder="اكتب اسم العميل أو اختر..."
                  />
                  <datalist id="customers-list">
                    {customers.map((c) => (
                      <option key={c.id} value={c.name}>{`${c.code} · ${c.phone || ''}`}</option>
                    ))}
                  </datalist>
                  <button className="btn-ghost btn-sm shrink-0 h-10 px-3" onClick={() => {
                    const found = customers.find((c) => c.name === custName);
                    if (found) chooseCustomer(found);
                  }}>جلب</button>
                </div>
              </Field>
              <Field label="الهاتف">
                <input className="field" value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" placeholder="05xxxxxxxx" />
              </Field>
              <Field label="العنوان" className="lg:col-span-2">
                <input className="field" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="الحي / الشارع" />
              </Field>
              <Field label="ملاحظات">
                <input className="field" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات الفاتورة" />
              </Field>
            </div>
            {custId && (
              <p className="mt-2.5 text-[11.5px] text-emerald-700 font-semibold flex items-center gap-1.5">
                <Icon name="check" size={13} /> عميل مسجل #{custId}
                {' · '}المستحق الحالي: {fmtMoney(customers.find((c) => c.id === custId)?.balance || 0, currency)}
              </p>
            )}
          </Card>

          {/* lines */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-ink-100">
              <div>
                <h3 className="text-[14px] font-extrabold text-ink-900">أصناف الفاتورة</h3>
                <p className="text-[11px] text-ink-400 mt-0.5">
                  {areaLines > 0 ? `${areaLines} صنف بالمقاسات · ` : ''}المساحة الإجمالية {fmtQty(totals.area, 3)} م² · {fmtNum(totals.pieces, 0)} قطعة
                </p>
              </div>
              <button className="btn-soft btn-sm" onClick={() => setLines((l) => [...l, newLine()])}>
                <Icon name="plus" size={14} /> إضافة سطر
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px]">
                <thead>
                  <tr>
                    <th className="th w-8">#</th>
                    <th className="th min-w-[200px]">الصنف</th>
                    <th className="th">الطول (م)</th>
                    <th className="th">العرض (م)</th>
                    <th className="th">العدد</th>
                    <th className="th">الكمية</th>
                    <th className="th">السعر</th>
                    <th className="th">الإجمالي</th>
                    <th className="th w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, idx) => {
                    const c = calcLine(l);
                    const isArea = l.method === 'AREA';
                    const over = l.product_id && isArea && c.qty > l.stock && l.stock >= 0 && !editing;
                    return (
                      <tr key={l.key} className={over ? 'bg-red-50/40' : ''}>
                        <td className="td text-ink-400 text-[11.5px]">{idx + 1}</td>
                        <td className="td">
                          <button
                            onClick={() => setPickLine(l.key)}
                            className={`w-full text-right px-2.5 py-1.5 rounded-lg border transition text-[12.5px] ${
                              l.product_id
                                ? 'border-ink-200 bg-white hover:bg-ink-50'
                                : 'border-dashed border-ink-300 bg-ink-50/60 text-ink-400'
                            }`}
                          >
                            {l.product_id ? (
                              <span className="flex items-center justify-between gap-2">
                                <span className="font-bold text-ink-800 truncate">{l.product_name}</span>
                                <span className="text-[10.5px] text-ink-400 shrink-0">{l.code}</span>
                              </span>
                            ) : (
                              <span className="flex items-center gap-1.5"><Icon name="search" size={12} /> اختر الصنف</span>
                            )}
                          </button>
                          {l.product_id && (
                            <p className={`text-[10.5px] mt-0.5 ${over ? 'text-red-600 font-bold' : 'text-ink-400'}`}>
                              متاح: {fmtQty(l.stock, 2)} {l.unit}
                              {over && ' — غير كافٍ!'}
                            </p>
                          )}
                        </td>
                        <td className="td">
                          <Num value={l.length} disabled={!l.product_id || !isArea}
                            onChange={(v) => updateLine(l.key, { length: v })} className="w-[80px] h-8 text-[12px]" placeholder="0.00" />
                        </td>
                        <td className="td">
                          <Num value={l.width} disabled={!l.product_id || !isArea}
                            onChange={(v) => updateLine(l.key, { width: v })} className="w-[80px] h-8 text-[12px]" placeholder="0.00" />
                        </td>
                        <td className="td">
                          <Num value={l.pieces} disabled={!l.product_id || !isArea}
                            onChange={(v) => updateLine(l.key, { pieces: v })} className="w-[62px] h-8 text-[12px]" placeholder="1" />
                        </td>
                        <td className="td">
                          {isArea ? (
                            <span className="text-[12.5px] font-bold tabular-nums text-brand-800">{fmtQty(c.qty, 3)}</span>
                          ) : (
                            <Num value={l.qty} disabled={!l.product_id}
                              onChange={(v) => updateLine(l.key, { qty: v })} className="w-[70px] h-8 text-[12px]" placeholder="0" />
                          )}
                        </td>
                        <td className="td">
                          <Num value={l.price} disabled={!l.product_id}
                            onChange={(v) => updateLine(l.key, { price: v })} className="w-[82px] h-8 text-[12px]" placeholder="0.00" />
                        </td>
                        <td className="td tabular-nums font-bold text-ink-900 text-[12.5px]">{fmtNum(c.total, 2)}</td>
                        <td className="td">
                          <button
                            onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls.map((x) => (x.key === l.key ? newLine() : x))))}
                            className="w-7 h-7 rounded-lg hover:bg-red-50 text-ink-300 hover:text-red-600 flex items-center justify-center"
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 border-t border-ink-100 flex items-center justify-between flex-wrap gap-2 bg-ink-50/40">
              <button className="link text-[12.5px] flex items-center gap-1.5" onClick={() => setLines((l) => [...l, newLine()])}>
                <Icon name="plus" size={13} /> سطر جديد (Enter)
              </button>
              <p className="text-[11.5px] text-ink-400">
                المساحة = الطول × العرض × العدد — تُحسب تلقائياً
              </p>
            </div>
          </Card>
        </div>

        {/* summary */}
        <div className="space-y-3 lg:sticky lg:top-20">
          <Card className="p-4">
            <h3 className="text-[14px] font-extrabold text-ink-900 mb-3">ملخص الفاتورة</h3>
            <div className="space-y-2 text-[12.5px]">
              <div className="flex justify-between"><span className="text-ink-500">الإجمالي قبل الخصم</span><span className="font-bold tabular-nums">{fmtNum(totals.subtotal, 2)}</span></div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-500 shrink-0">الخصم</span>
                <Num value={discount} onChange={setDiscount} className="w-[92px] h-8 text-[12px]" />
              </div>
              <div className="flex justify-between pt-2 border-t border-ink-100">
                <span className="font-extrabold text-ink-800">الصافي</span>
                <span className="font-extrabold text-[16px] text-brand-800 tabular-nums">{fmtNum(totals.net, 2)}</span>
              </div>
              {editing && received > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>المسدد سابقاً</span><span className="font-bold tabular-nums">{fmtNum(received, 2)}</span>
                </div>
              )}
              {!editing && (
                <>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-ink-100">
                    <span className="text-ink-500 shrink-0">المدفوع الآن</span>
                    <Num value={paid} onChange={setPaid} className="w-[92px] h-8 text-[12px]" />
                  </div>
                  <div>
                    <select className="field h-8 text-[11.5px] mt-1" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                      {METHODS.map((m) => <option key={m}>{m}</option>)}
                    </select>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-ink-100">
                    <span className="font-bold text-ink-700">المتبقي</span>
                    <span className={`font-extrabold tabular-nums ${totals.remaining > 0.01 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {fmtNum(totals.remaining, 2)}
                    </span>
                  </div>
                  <button className="w-full btn-soft btn-sm mt-1" onClick={() => setPaid(totals.net)}>دفع كامل المبلغ</button>
                </>
              )}
              <p className="text-[11px] text-ink-400 pt-1">العملة: {currency}</p>
            </div>
          </Card>

          <Card className="p-4">
            <p className="text-[12px] font-extrabold text-ink-700 mb-2">إحصائيات</p>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl bg-ink-50 p-2.5">
                <p className="text-[10.5px] text-ink-400 font-bold">أسطر</p>
                <p className="text-[15px] font-extrabold text-ink-800">{lines.filter((l) => l.product_id).length}</p>
              </div>
              <div className="rounded-xl bg-ink-50 p-2.5">
                <p className="text-[10.5px] text-ink-400 font-bold">مساحة (م²)</p>
                <p className="text-[15px] font-extrabold text-ink-800">{fmtQty(totals.area, 2)}</p>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* product picker */}
      <Modal open={Boolean(pickLine)} title="اختيار الصنف" onClose={() => setPickLine(null)} width="max-w-2xl">
        <SearchBox value={prodSearch} onChange={setProdSearch} placeholder="ابحث بالاسم أو الكود..." className="mb-3" />
        <div className="max-h-[55vh] overflow-y-auto space-y-1.5">
          {filteredProducts.map((p) => (
            <button
              key={p.id}
              onClick={() => pickLine && chooseProduct(pickLine, p)}
              className="w-full text-right p-2.5 rounded-xl border border-ink-100 hover:border-brand-300 hover:bg-brand-50/40 transition flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-ink-800 truncate">{p.name}</p>
                <p className="text-[11px] text-ink-400">
                  {p.code} · {p.category || 'بدون تصنيف'} · {p.method === 'AREA' ? 'بالمقاسات' : 'بالكمية'}
                </p>
              </div>
              <div className="text-left shrink-0">
                <p className="text-[12.5px] font-extrabold text-brand-800">{fmtNum(p.sale_price, 2)}</p>
                <p className={`text-[10.5px] ${p.stock <= (p.min_stock || 0) ? 'text-amber-600 font-bold' : 'text-ink-400'}`}>
                  مخزون {fmtQty(p.stock, 2)}
                </p>
              </div>
            </button>
          ))}
          {filteredProducts.length === 0 && <p className="p-8 text-center text-[12.5px] text-ink-400">لا توجد منتجات مطابقة</p>}
        </div>
      </Modal>

      <Confirm
        open={confirmSave}
        title={editing ? 'تأكيد تعديل الفاتورة' : 'تأكيد حفظ الفاتورة'}
        message={
          editing
            ? `سيتم تعديل الفاتورة ${invNo} وعكس حركات المخزون السابقة ثم إعادة ترحيل البنود الجديدة. الصافي الجديد: ${fmtMoney(totals.net, currency)}`
            : `سيتم حفظ الفاتورة للعميل "${custName || '—'}" بصافي ${fmtMoney(totals.net, currency)} وخصم المساحات من المخزون.`
        }
        confirmText={busy ? 'جارٍ الحفظ...' : 'تأكيد الحفظ'}
        onConfirm={doSave}
        onCancel={() => setConfirmSave(false)}
      />

      {showPrint && savedInvoice && (
        <PrintInvoice
          invoice={savedInvoice}
          onClose={() => setShowPrint(false)}
          settings={settings}
          currency={currency}
        />
      )}
    </div>
  );
}
