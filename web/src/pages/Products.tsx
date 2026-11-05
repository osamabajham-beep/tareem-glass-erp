import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty, SearchBox, Modal, Field, Num, Confirm, Badge } from '../components/ui';
import { fmtNum, fmtQty, fmtMoney, downloadCSV, todayISO, stockChip } from '../lib/format';
import { useAutoRefresh } from '../lib/refresh';

export default function Products() {
  const { currency, toast, can, settings } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [cats, setCats] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<any>({ method: 'AREA', unit: 'م²', active: true, box_linked: false });
  const [del, setDel] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [p, c, u] = await Promise.all([
        api.get<{ items: any[] }>('products', { q }),
        api.get<{ items: any[] }>('categories').catch(() => ({ items: [] })),
        api.get<{ items: any[] }>('units').catch(() => ({ items: [] })),
      ]);
      setRows(p.items);
      setCats(c.items);
      setUnits(u.items);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useAutoRefresh(load);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [q]);

  const filtered = cat ? rows.filter((r) => r.category === cat) : rows;

  const openNew = () => {
    setEditing(null);
    setForm({
      code: '', name: '', category: cats[0]?.name || '', unit: 'م²', method: 'AREA',
      sale_price: 0, cost_price: 0, box_linked: false, sheets_per_box: null,
      board_length: null, board_width: null, box_area: null, min_stock: 0,
      notes: '', active: true,
    });
    setOpen(true);
  };
  const openEdit = (r: any) => { setEditing(r); setForm({ ...r }); setOpen(true); };

  const save = async () => {
    if (!form.code?.trim() || !form.name?.trim()) { toast('الكود والاسم مطلوبان', 'error'); return; }
    setBusy(true);
    try {
      if (editing) await api.put(`products/${editing.id}`, form);
      else await api.post('products', form);
      toast(editing ? 'تم تحديث المنتج' : 'تمت إضافة المنتج');
      setOpen(false);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!del) return;
    try {
      const r = await api.del(`products/${del.id}`);
      toast(r.message || 'تم الحذف');
      setDel(null); load();
    } catch (e: any) { toast(e.message, 'error'); setDel(null); }
  };

  const calcBoxArea = () => {
    const a = (Number(form.board_length) || 0) * (Number(form.board_width) || 0) * (Number(form.sheets_per_box) || 0);
    if (a > 0) setForm({ ...form, box_area: Math.round(a * 10000) / 10000 });
  };

  const totals = {
    value: rows.reduce((s, r) => s + (r.stock_value || 0), 0),
    low: rows.filter((r) => r.stock <= (r.min_stock || 0)).length,
  };

  return (
    <div className="space-y-3 max-w-[1500px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">المنتجات</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">
            {rows.length} منتج · قيمة المخزون {fmtMoney(totals.value, currency)}
            {totals.low > 0 && <span className="text-amber-600 font-bold"> · {totals.low} تحت الحد الأدنى</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={() => downloadCSV(
            `المنتجات-${todayISO()}`,
            ['الكود', 'الاسم', 'التصنيف', 'الوحدة', 'المخزون', 'مساحة الصندوق', 'سعر البيع', 'سعر التكلفة', 'قيمة المخزون', 'الحالة'],
            filtered.map((r) => [r.code, r.name, r.category || '', r.unit, r.stock, r.box_area || '', r.sale_price, r.cost_price, r.stock_value, r.status_label])
          )}><Icon name="download" size={14} /> تصدير</button>
          {can('*') && <button className="btn-primary" onClick={openNew}><Icon name="plus" size={15} /> منتج جديد</button>}
        </div>
      </div>

      <Card className="p-3 flex flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="بحث بالكود أو الاسم..." className="w-full sm:w-[260px]" />
        <select className="field w-[190px] h-10 text-[12.5px]" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">كل التصنيفات</option>
          {cats.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
      </Card>

      <Card className="overflow-hidden">
        {loading ? <Loading rows={8} /> : filtered.length === 0 ? <Empty msg="لا توجد منتجات" icon="box" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px]">
              <thead>
                <tr>
                  <th className="th w-20">الكود</th>
                  <th className="th">المنتج</th>
                  <th className="th">التصنيف</th>
                  <th className="th">الوحدة</th>
                  <th className="th">المخزون</th>
                  <th className="th">يقابل صناديق</th>
                  <th className="th">سعر البيع</th>
                  <th className="th">التكلفة</th>
                  <th className="th">قيمة المخزون</th>
                  <th className="th">الحالة</th>
                  <th className="th w-20"></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className={`hover:bg-ink-50/40 ${!r.active ? 'opacity-50' : ''}`}>
                    <td className="td font-bold text-ink-500 text-[11.5px]">{r.code}</td>
                    <td className="td">
                      <p className="font-bold text-ink-900">{r.name}</p>
                      <p className="text-[10.5px] text-ink-400">
                        {r.method === 'AREA' ? 'بالمقاسات' : 'بالكمية'}
                        {r.box_area ? ` · صندوق = ${fmtNum(r.box_area, 3)} م²` : ''}
                      </p>
                    </td>
                    <td className="td text-ink-500">{r.category || '—'}</td>
                    <td className="td">{r.unit}</td>
                    <td className="td tabular-nums font-extrabold text-ink-900">{fmtQty(r.stock, 3)}</td>
                    <td className="td tabular-nums text-ink-500">{r.box_area ? fmtNum(r.boxes_eq, 3) : '—'}</td>
                    <td className="td tabular-nums font-semibold">{fmtNum(r.sale_price, 2)}</td>
                    <td className="td tabular-nums text-ink-500">{fmtNum(r.cost_price, 2)}</td>
                    <td className="td tabular-nums">{fmtNum(r.stock_value, 2)}</td>
                    <td className="td"><span className={`chip ${stockChip(r.status_label, settings.LowStockLabel, settings.OutLabel)}`}>{r.status_label}</span></td>
                    <td className="td">
                      {can('*') && (
                        <div className="flex items-center gap-1">
                          <button onClick={() => openEdit(r)} className="w-7 h-7 rounded-lg hover:bg-ink-100 text-ink-500 flex items-center justify-center"><Icon name="edit" size={14} /></button>
                          <button onClick={() => setDel(r)} className="w-7 h-7 rounded-lg hover:bg-red-50 text-ink-400 hover:text-red-600 flex items-center justify-center"><Icon name="trash" size={14} /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={open}
        title={editing ? `تعديل ${editing.name}` : 'منتج جديد'}
        onClose={() => setOpen(false)}
        width="max-w-3xl"
        footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>إلغاء</button>
          <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'جارٍ الحفظ...' : 'حفظ المنتج'}</button></>}
      >
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="كود المنتج" required><input className="field" dir="ltr" value={form.code || ''} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
          <Field label="اسم المنتج" required className="sm:col-span-2"><input className="field" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="التصنيف">
            <input className="field" list="cats" value={form.category || ''} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            <datalist id="cats">{cats.map((c) => <option key={c.id} value={c.name} />)}</datalist>
          </Field>
          <Field label="الوحدة">
            <input className="field" list="units" value={form.unit || 'م²'} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
            <datalist id="units">{units.map((u) => <option key={u.id} value={u.name} />)}</datalist>
          </Field>
          <Field label="طريقة الحساب">
            <select className="field" value={form.method || 'AREA'} onChange={(e) => setForm({ ...form, method: e.target.value })}>
              <option value="AREA">بالمقاسات (طول × عرض × عدد)</option>
              <option value="QTY">بالكمية المباشرة</option>
            </select>
          </Field>
          <Field label="سعر البيع"><Num value={form.sale_price} onChange={(v) => setForm({ ...form, sale_price: v })} /></Field>
          <Field label="سعر التكلفة"><Num value={form.cost_price} onChange={(v) => setForm({ ...form, cost_price: v })} /></Field>
          <Field label="الحد الأدنى للمخزون"><Num value={form.min_stock} onChange={(v) => setForm({ ...form, min_stock: v })} /></Field>
        </div>

        <div className="mt-4 p-3 rounded-xl bg-brand-50/50 border border-brand-100">
          <label className="flex items-center gap-2 text-[12.5px] font-bold text-brand-900 mb-2.5">
            <input type="checkbox" className="w-4 h-4 accent-brand-700" checked={Boolean(form.box_linked)}
              onChange={(e) => setForm({ ...form, box_linked: e.target.checked })} />
            منتج مرتبط بالصناديق (يُشترى بصناديق ويُباع بالمتر المربع)
          </label>
          {form.box_linked && (
            <div className="grid sm:grid-cols-4 gap-3">
              <Field label="ألواح/صندوق"><Num value={form.sheets_per_box} onChange={(v) => setForm({ ...form, sheets_per_box: v })} /></Field>
              <Field label="طول اللوح (م)"><Num value={form.board_length} onChange={(v) => setForm({ ...form, board_length: v })} /></Field>
              <Field label="عرض اللوح (م)"><Num value={form.board_width} onChange={(v) => setForm({ ...form, board_width: v })} /></Field>
              <Field label="مساحة الصندوق (م²)" hint="اضغط حساب">
                <div className="flex gap-1">
                  <Num value={form.box_area} onChange={(v) => setForm({ ...form, box_area: v })} />
                  <button onClick={calcBoxArea} className="btn-soft btn-sm h-10 px-2 shrink-0">حساب</button>
                </div>
              </Field>
            </div>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-3 mt-4">
          <Field label="ملاحظات"><input className="field" value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <Field label="الحالة">
            <select className="field" value={form.active ? '1' : '0'} onChange={(e) => setForm({ ...form, active: e.target.value === '1' })}>
              <option value="1">فعال</option><option value="0">موقوف</option>
            </select>
          </Field>
        </div>
      </Modal>

      <Confirm open={Boolean(del)} title="حذف المنتج"
        message={`سيتم حذف "${del?.name}". إذا كان مستخدماً في فواتير سيتم إيقافه فقط للحفاظ على السجلات.`}
        confirmText="حذف" danger onConfirm={remove} onCancel={() => setDel(null)} />
    </div>
  );
}
