import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Icon, Modal, Field, Num, SearchBox } from '../components/ui';
import { fmtNum, fmtDate, todayISO, METHODS, EXPENSE_CATEGORIES } from '../lib/format';

type Alloc = { key: string; target_id: number | null; target_no: string; remaining: number; amount: number | null };

export default function VoucherForm({
  open, vtype, onClose, onSaved,
}: { open: boolean; vtype: 'receipt' | 'payment'; onClose: () => void; onSaved: () => void }) {
  const { currency, toast } = useApp();
  const isReceipt = vtype === 'receipt';

  const [vDate, setVDate] = useState(todayISO());
  const [vno, setVno] = useState('');
  const [partyType, setPartyType] = useState<'customer' | 'supplier' | 'expense'>(
    isReceipt ? 'customer' : 'supplier'
  );
  const [partyId, setPartyId] = useState<number | null>(null);
  const [partyName, setPartyName] = useState('');
  const [expenseCat, setExpenseCat] = useState(EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState('نقدي');
  const [ref, setRef] = useState('');
  const [desc, setDesc] = useState('');
  const [allocs, setAllocs] = useState<Alloc[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [picker, setPicker] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErr('');
    setAmount(null);
    setRef('');
    setDesc('');
    setAllocs([]);
    setPartyId(null);
    setPartyName('');
    setPartyType(isReceipt ? 'customer' : 'supplier');
    setVDate(todayISO());
    api.get('vouchers/next-no', { type: vtype }).then((r) => setVno(r.number)).catch(() => {});
    (async () => {
      try {
        if (isReceipt) {
          const c = await api.get<{ items: any[] }>('customers');
          setCustomers(c.items);
        } else {
          const s = await api.get<{ items: any[] }>('suppliers');
          setSuppliers(s.items);
        }
      } catch {}
    })();
  }, [open, vtype]);

  // تحميل المستحقات عند اختيار الطرف
  useEffect(() => {
    if (!open || !partyId) { setInvoices([]); setPurchases([]); return; }
    (async () => {
      try {
        if (isReceipt) {
          const r = await api.get<{ items: any[] }>('invoices', { customer_id: partyId, status: 'active' });
          setInvoices(r.items.filter((i: any) => i.remaining > 0.004));
        } else if (partyType === 'supplier') {
          const r = await api.get<{ items: any[] }>('purchases', { supplier_id: partyId });
          setPurchases(r.items.filter((p: any) => p.remaining > 0.004));
        }
      } catch {}
    })();
  }, [partyId, partyType, open]);

  const totalAlloc = useMemo(
    () => Math.round(allocs.reduce((s, a) => s + (Number(a.amount) || 0), 0) * 100) / 100,
    [allocs]
  );
  const unallocated = Math.round(((Number(amount) || 0) - totalAlloc) * 100) / 100;

  const toggleAlloc = (target: any, kind: 'invoice' | 'purchase') => {
    setAllocs((as) => {
      const key = `${kind}-${target.id}`;
      if (as.find((a) => a.key === key)) return as.filter((a) => a.key !== key);
      const rem = kind === 'invoice' ? target.remaining : target.remaining;
      const no = kind === 'invoice' ? target.inv_no : target.pur_no;
      return [...as, { key, target_id: target.id, target_no: no, remaining: rem, amount: rem }];
    });
  };

  const autoAllocate = () => {
    let left = Number(amount) || 0;
    const source = isReceipt ? invoices : purchases;
    const next: Alloc[] = [];
    for (const t of source) {
      if (left <= 0.004) break;
      const take = Math.min(left, t.remaining);
      next.push({
        key: `${isReceipt ? 'invoice' : 'purchase'}-${t.id}`,
        target_id: t.id,
        target_no: isReceipt ? t.inv_no : t.pur_no,
        remaining: t.remaining,
        amount: Math.round(take * 100) / 100,
      });
      left = Math.round((left - take) * 100) / 100;
    }
    setAllocs(next);
  };

  const save = async () => {
    setErr('');
    const amt = Number(amount) || 0;
    if (amt <= 0) { setErr('أدخل مبلغاً صحيحاً'); return; }
    if (partyType !== 'expense' && !partyName.trim()) { setErr('اختر أو اكتب اسم الطرف'); return; }
    if (partyType === 'expense' && !partyName.trim()) { setErr('أدخل اسم المستفيد أو بيان المصروف'); return; }
    if (totalAlloc - amt > 0.01) { setErr('إجمالي التخصيصات يتجاوز مبلغ السند'); return; }
    for (const a of allocs) {
      if ((Number(a.amount) || 0) > a.remaining + 0.01) {
        setErr(`مبلغ التخصيص للسند ${a.target_no} أكبر من المتبقي (${fmtNum(a.remaining, 2)})`);
        return;
      }
    }
    setBusy(true);
    try {
      await api.post('vouchers', {
        vtype,
        v_date: vDate,
        party_type: partyType,
        party_id: partyId,
        party_name: partyType === 'expense' ? `${partyName}${expenseCat ? ` — ${expenseCat}` : ''}` : partyName,
        expense_category: partyType === 'expense' ? expenseCat : null,
        amount: amt,
        method,
        ref,
        description: desc,
        allocations: allocs
          .filter((a) => (Number(a.amount) || 0) > 0)
          .map((a) => ({
            target_type: isReceipt ? 'invoice' : (partyType === 'supplier' ? 'purchase' : 'other'),
            target_id: a.target_id,
            target_no: a.target_no,
            amount: Number(a.amount),
          })),
      });
      toast(isReceipt ? 'تم حفظ سند القبض' : 'تم حفظ سند الصرف');
      onSaved();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const partyList = isReceipt ? customers : suppliers;
  const dueTotal = (isReceipt ? invoices : purchases).reduce((s, x) => s + x.remaining, 0);

  return (
    <Modal
      open={open}
      title={isReceipt ? 'سند قبض جديد' : 'سند صرف جديد'}
      onClose={onClose}
      width="max-w-3xl"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>إلغاء</button>
          <button className="btn-primary" onClick={save} disabled={busy}>
            <Icon name="check" size={15} /> {busy ? 'جارٍ الحفظ...' : 'حفظ السند'}
          </button>
        </>
      }
    >
      {err && (
        <div className="mb-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-[12.5px] font-semibold text-red-700 flex items-start gap-2">
          <Icon name="alert" size={14} className="mt-0.5 shrink-0" /> {err}
        </div>
      )}

      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="رقم السند"><input className="field bg-ink-50 text-ink-500 font-bold" value={vno} disabled /></Field>
        <Field label="التاريخ"><input type="date" className="field" value={vDate} onChange={(e) => setVDate(e.target.value)} /></Field>
        <Field label="طبيعة العملية">
          <select
            className="field"
            value={partyType}
            onChange={(e) => { setPartyType(e.target.value as any); setPartyId(null); setPartyName(''); setAllocs([]); }}
          >
            {isReceipt ? (
              <>
                <option value="customer">عميل</option>
                <option value="expense">مصروف آخر</option>
              </>
            ) : (
              <>
                <option value="supplier">مورد</option>
                <option value="expense">مصروف تشغيلي</option>
              </>
            )}
          </select>
        </Field>
      </div>

      {partyType === 'expense' ? (
        <div className="grid sm:grid-cols-2 gap-3 mt-1">
          <Field label="بند المصروف">
            <select className="field" value={expenseCat} onChange={(e) => setExpenseCat(e.target.value)}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="اسم المستفيد / البيان" required>
            <input className="field" value={partyName} onChange={(e) => setPartyName(e.target.value)} placeholder="مثال: فاتورة كهرباء" />
          </Field>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3 mt-1">
          <Field label={isReceipt ? 'العميل' : 'المورد'} required>
            <select
              className="field"
              value={partyId || ''}
              onChange={(e) => {
                const id = Number(e.target.value);
                const p = partyList.find((x) => x.id === id);
                setPartyId(p?.id || null);
                setPartyName(p?.name || '');
              }}
            >
              <option value="">اختر...</option>
              {partyList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — رصيد {fmtNum(p.balance, 2)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="أو اسم جديد" hint="سيُنشأ تلقائياً إن لم يكن موجوداً">
            <input className="field" value={partyName} onChange={(e) => { setPartyName(e.target.value); setPartyId(null); }} />
          </Field>
        </div>
      )}

      <div className="grid sm:grid-cols-3 gap-3 mt-1">
        <Field label="المبلغ" required>
          <Num value={amount} onChange={setAmount} placeholder="0.00" className="h-11 text-[15px] font-bold" />
        </Field>
        <Field label="طريقة الدفع">
          <select className="field" value={method} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="رقم المرجع"><input className="field" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="رقم شيك/حوالة" /></Field>
      </div>

      {partyType !== 'expense' && partyId && (
        <div className="mt-3 p-3 rounded-xl bg-brand-50/50 border border-brand-100">
          <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
            <p className="text-[12.5px] font-extrabold text-brand-900">
              تخصيص المبلغ على المستندات
              <span className="text-[11px] font-semibold text-brand-700 mr-2">
                (إجمالي المستحق {fmtNum(dueTotal, 2)})
              </span>
            </p>
            <div className="flex gap-1.5">
              <button className="btn-soft btn-sm" onClick={autoAllocate} disabled={!amount}>
                توزيع تلقائي
              </button>
              <button className="btn-ghost btn-sm" onClick={() => setAllocs([])}>مسح</button>
            </div>
          </div>

          {(isReceipt ? invoices : purchases).length === 0 ? (
            <p className="text-[12px] text-ink-400 py-2">
              لا توجد مستندات بمبالغ مستحقة — سيُسجَّل المبلغ كدفعة على الحساب.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[230px] overflow-y-auto">
              {(isReceipt ? invoices : purchases).map((t) => {
                const key = `${isReceipt ? 'invoice' : 'purchase'}-${t.id}`;
                const a = allocs.find((x) => x.key === key);
                const no = isReceipt ? t.inv_no : t.pur_no;
                return (
                  <div key={t.id} className={`flex items-center gap-2 p-2 rounded-lg border ${a ? 'border-brand-300 bg-white' : 'border-ink-100 bg-white/60'}`}>
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-brand-700 shrink-0"
                      checked={Boolean(a)}
                      onChange={() => toggleAlloc(t, isReceipt ? 'invoice' : 'purchase')}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-bold text-ink-800">{no}</p>
                      <p className="text-[10.5px] text-ink-400">
                        {fmtDate(isReceipt ? t.inv_date : t.pur_date)} · متبقي {fmtNum(t.remaining, 2)}
                      </p>
                    </div>
                    {a && (
                      <Num
                        value={a.amount}
                        onChange={(v) => setAllocs((as) => as.map((x) => (x.key === key ? { ...x, amount: v } : x)))}
                        className="w-[100px] h-8 text-[12px]"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-brand-200 text-[12px]">
            <span className="text-ink-600">مخصص: <b>{fmtNum(totalAlloc, 2)}</b></span>
            <span className={`font-bold ${unallocated < -0.01 ? 'text-red-600' : 'text-brand-800'}`}>
              غير مخصص (دفعة على الحساب): {fmtNum(Math.max(0, unallocated), 2)}
            </span>
          </div>
        </div>
      )}

      <Field label="البيان / الوصف" className="mt-3">
        <textarea className="field h-16 py-2" value={desc} onChange={(e) => setDesc(e.target.value)}
          placeholder={isReceipt ? 'دفعة من العميل...' : 'سداد / مصروف...'} />
      </Field>

      <div className="mt-3 p-3 rounded-xl bg-ink-50 text-[12px] flex items-center justify-between">
        <span className="text-ink-500">المبلغ كتابة</span>
        <span className="font-bold text-ink-800">{amount ? tafqeetLocal(Number(amount), 'ريال') : '—'}</span>
      </div>
    </Modal>
  );
}

function tafqeetLocal(amount: number, currency = 'ريال'): string {
  const n = Math.abs(Number(amount) || 0);
  const intPart = Math.floor(n);
  const frac = Math.round((n - intPart) * 100);
  const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة',
    'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const tens = ['', 'عشرة', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const hundreds = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
  const group = (num: number): string => {
    if (num === 0) return '';
    if (num < 20) return ones[num];
    if (num < 100) {
      const u = num % 10, t = Math.floor(num / 10);
      return u ? `${ones[u]} و${tens[t]}` : tens[t];
    }
    const h = Math.floor(num / 100), rest = num % 100;
    return rest ? `${hundreds[h]} و${group(rest)}` : hundreds[h];
  };
  const triplet = (num: number): string => {
    const parts: string[] = [];
    const m = Math.floor(num / 1000000);
    const th = Math.floor((num % 1000000) / 1000);
    const rest = num % 1000;
    if (m) parts.push(m === 1 ? 'مليون' : m === 2 ? 'مليونان' : `${group(m)} مليون`);
    if (th) parts.push(th === 1 ? 'ألف' : th === 2 ? 'ألفان' : `${group(th)} ألف`);
    if (rest) parts.push(group(rest));
    return parts.join(' و');
  };
  if (intPart === 0 && frac === 0) return `صفر ${currency} فقط`;
  let out = triplet(intPart);
  out = out ? `${out} ${currency}` : '';
  if (frac) out += `${out ? ' و' : ''}${group(frac)} هللة`;
  return `${out} فقط لا غير`;
}
