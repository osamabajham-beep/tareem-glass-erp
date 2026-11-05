import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Field, Loading } from '../components/ui';

export default function Settings() {
  const { settings, reloadSettings, toast, can } = useApp();
  const [form, setForm] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'general' | 'numbering' | 'policies'>('general');
  const [cats, setCats] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [newCat, setNewCat] = useState('');
  const [newUnit, setNewUnit] = useState('');

  useEffect(() => { setForm({ ...settings }); }, [settings]);

  useEffect(() => {
    (async () => {
      try {
        const [c, u] = await Promise.all([api.get<{ items: any[] }>('categories'), api.get<{ items: any[] }>('units')]);
        setCats(c.items); setUnits(u.items);
      } catch {}
    })();
  }, []);

  const save = async () => {
    if (!can('*')) { toast('التعديل متاح لمدير النظام فقط', 'error'); return; }
    setBusy(true);
    try {
      await api.post('settings', form);
      await reloadSettings();
      toast('تم حفظ الإعدادات');
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const addCat = async () => {
    if (!newCat.trim()) return;
    try { await api.post('categories', { name: newCat.trim() }); setNewCat(''); const c = await api.get<{ items: any[] }>('categories'); setCats(c.items); toast('تمت الإضافة'); }
    catch (e: any) { toast(e.message, 'error'); }
  };
  const addUnit = async () => {
    if (!newUnit.trim()) return;
    try { await api.post('units', { name: newUnit.trim() }); setNewUnit(''); const u = await api.get<{ items: any[] }>('units'); setUnits(u.items); toast('تمت الإضافة'); }
    catch (e: any) { toast(e.message, 'error'); }
  };

  const F = ({ k, label, hint, type = 'text' }: any) => (
    <Field label={label} hint={hint}>
      <input className="field" type={type} value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} disabled={!can('*')} />
    </Field>
  );

  return (
    <div className="space-y-3 max-w-[1100px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">الإعدادات</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">بيانات الورشة، الترقيم، وسياسات التشغيل</p>
        </div>
        {can('*') && <button className="btn-primary" onClick={save} disabled={busy}><Icon name="check" size={15} /> {busy ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}</button>}
      </div>

      <div className="flex gap-1 bg-white rounded-xl border border-ink-100 p-1 w-fit">
        {([['general', 'بيانات الورشة'], ['numbering', 'الترقيم والطباعة'], ['policies', 'التصنيفات والسياسات']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-3.5 h-8 rounded-lg text-[12.5px] font-bold ${tab === k ? 'bg-brand-800 text-white' : 'text-ink-500 hover:bg-ink-50'}`}>{l}</button>
        ))}
      </div>

      {tab === 'general' && (
        <Card className="p-5">
          <h2 className="text-[14px] font-extrabold text-ink-900 mb-3">بيانات الورشة</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <F k="WorkshopName" label="اسم الورشة" />
            <F k="Currency" label="العملة" />
            <F k="Phone" label="الهاتف" />
            <F k="WhatsApp" label="واتساب" />
            <F k="TaxNumber" label="الرقم الضريبي (اختياري)" />
            <F k="Address" label="العنوان" />
            <Field label="نص أسفل الفاتورة" className="sm:col-span-2">
              <textarea className="field h-20 py-2" value={form.InvoiceFooterText ?? ''} onChange={(e) => setForm({ ...form, InvoiceFooterText: e.target.value })} disabled={!can('*')} />
            </Field>
          </div>
        </Card>
      )}

      {tab === 'numbering' && (
        <Card className="p-5">
          <h2 className="text-[14px] font-extrabold text-ink-900 mb-3">الترقيم والطباعة</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <F k="InvPrefix" label="بادئة الفاتورة" hint="مثال: INV-" />
            <F k="InvDigits" label="عدد خانات رقم الفاتورة" type="number" />
            <F k="PurPrefix" label="بادئة المشتريات" />
            <F k="PurDigits" label="خانات رقم الشراء" type="number" />
            <F k="RcpPrefix" label="بادئة سند القبض" />
            <F k="PayPrefix" label="بادئة سند الصرف" />
            <F k="PrintTitle" label="عنوان الفاتورة المطبوعة" />
            <Field label="اتجاه الطباعة">
              <select className="field" value={form.PrintOrientation ?? 'Portrait'} onChange={(e) => setForm({ ...form, PrintOrientation: e.target.value })} disabled={!can('*')}>
                <option value="Portrait">طولي (Portrait)</option>
                <option value="Landscape">عرضي (Landscape)</option>
              </select>
            </Field>
          </div>
        </Card>
      )}

      {tab === 'policies' && (
        <div className="space-y-3">
          <Card className="p-5">
            <h2 className="text-[14px] font-extrabold text-ink-900 mb-3">سياسات المخزون</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="السماح بالبيع أكبر من المخزون">
                <select className="field" value={form.AllowNegativeStock ?? 'لا'} onChange={(e) => setForm({ ...form, AllowNegativeStock: e.target.value })} disabled={!can('*')}>
                  <option value="لا">لا — منع البيع بدون رصيد</option>
                  <option value="نعم">نعم — السماح للسالب</option>
                </select>
              </Field>
              <F k="LowStockLabel" label="مسمى المخزون المنخفض" />
              <F k="OutLabel" label="مسمى المخزون المنتهي" />
              <F k="GoodLabel" label="مسمى المخزون الجيد" />
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-[14px] font-extrabold text-ink-900 mb-3">التصنيفات</h2>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {cats.map((c) => <span key={c.id} className="chip bg-ink-100 text-ink-600">{c.name}</span>)}
              {cats.length === 0 && <span className="muted">لا توجد تصنيفات</span>}
            </div>
            {can('*') && (
              <div className="flex gap-2">
                <input className="field" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="تصنيف جديد" />
                <button className="btn-soft shrink-0" onClick={addCat}>إضافة</button>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-[14px] font-extrabold text-ink-900 mb-3">وحدات القياس</h2>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {units.map((u) => <span key={u.id} className="chip bg-ink-100 text-ink-600">{u.name}</span>)}
            </div>
            {can('*') && (
              <div className="flex gap-2">
                <input className="field" value={newUnit} onChange={(e) => setNewUnit(e.target.value)} placeholder="وحدة جديدة" />
                <button className="btn-soft shrink-0" onClick={addUnit}>إضافة</button>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
