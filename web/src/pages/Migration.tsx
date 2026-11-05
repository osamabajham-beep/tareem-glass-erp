import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Confirm } from '../components/ui';
import { fmtNum, fmtMoney } from '../lib/format';

export default function Migration() {
  const { currency, toast } = useApp();
  const [status, setStatus] = useState<any>(null);
  const [payload, setPayload] = useState<any>(null);
  const [fileName, setFileName] = useState('');
  const [report, setReport] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const loadStatus = async () => {
    try { setStatus(await api.get('migrate')); } catch {}
  };
  useEffect(() => { loadStatus(); }, []);

  const onFile = async (f: File | null) => {
    if (!f) return;
    setFileName(f.name);
    try {
      const text = await f.text();
      const json = JSON.parse(jsonSafeParseText(text));
      setJsonData(json);
    } catch (e: any) {
      toast('صيغة الملف غير صحيحة: ' + e.message, 'error');
    }
  };

  const setJsonData = async (json: any) => {
    setPayload(json);
    setReport(null);
    setResult(null);
    setBusy(true);
    try {
      const r = await api.post('migrate/preview', json);
      setReport(r);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const run = async () => {
    setBusy(true);
    try {
      const r = await api.post('migrate/run', payload);
      setResult(r);
      if (r.ok) toast('تم الاستيراد بنجاح');
      else toast(r.message || 'فشل الاستيراد', 'error');
      setConfirm(false);
      loadStatus();
    } catch (e: any) { toast(e.message, 'error'); setConfirm(false); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 max-w-[1100px] mx-auto">
      <div>
        <h1 className="text-[21px] font-extrabold text-ink-900">استيراد البيانات من النظام القديم</h1>
        <p className="text-[12px] text-ink-400 mt-0.5">
          تحويل بيانات ملف Excel إلى قاعدة البيانات الجديدة مع تحقق كامل قبل الاستيراد
        </p>
      </div>

      <Card className="p-4">
        <h2 className="text-[14px] font-extrabold text-ink-900 mb-3">حالة قاعدة البيانات الحالية</h2>
        {status ? (
          <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
            {[['العملاء', 'customers'], ['المنتجات', 'products'], ['الفواتير', 'invoices'],
              ['السندات', 'vouchers'], ['الحركات', 'movements'], ['المشتريات', 'purchases']].map(([l, k]) => (
              <div key={k} className="rounded-xl bg-ink-50 p-2.5 text-center">
                <p className="text-[10.5px] text-ink-400 font-bold">{l}</p>
                <p className="text-[16px] font-extrabold text-ink-800">{fmtNum(status[k], 0)}</p>
              </div>
            ))}
          </div>
        ) : <Loading rows={1} />}
      </Card>

      <Card className="p-5">
        <h2 className="text-[14px] font-extrabold text-ink-900 mb-1">١. حمّل ملف البيانات (JSON مستخرج من Excel)</h2>
        <p className="text-[12px] text-ink-400 mb-3 leading-6">
          ملف الاستيراد يُنتج بأداة الاستخراج المرفقة (tools/extract_excel.py) التي تقرأ أوراق Excel
          وتحوّلها إلى JSON مع فحص التكرار والمراجع الناقصة.
        </p>
        <label className={`flex flex-col items-center justify-center gap-2 py-8 rounded-xl border-2 border-dashed cursor-pointer transition
          ${payload ? 'border-brand-300 bg-brand-50/40' : 'border-ink-200 hover:border-brand-300 hover:bg-ink-50/50'}`}>
          <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => onFile(e.target.files?.[0] || null)} />
          <span className="w-11 h-11 rounded-xl bg-white border border-ink-100 flex items-center justify-center text-brand-700">
            <Icon name={payload ? 'check' : 'upload'} size={20} />
          </span>
          <span className="text-[13px] font-bold text-ink-700">
            {fileName || 'اضغط لاختيار ملف البيانات (JSON)'}
          </span>
          <span className="text-[11px] text-ink-400">لا يتم إرسال أي بيانات قبل التحقق</span>
        </label>
      </Card>

      {busy && <Card className="p-6"><Loading rows={3} /></Card>}

      {report && (
        <Card className="p-5">
          <h2 className="text-[14px] font-extrabold text-ink-900 mb-1">٢. تقرير التحقق</h2>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 my-3">
            {[['منتجات', 'products'], ['عملاء', 'customers'], ['موردون', 'suppliers'],
              ['فواتير', 'invoices'], ['بنود', 'invoice_items'], ['سندات', 'vouchers'],
              ['حركات', 'stock_movements'], ['تصنيفات', 'categories'], ['وحدات', 'units'], ['مشتريات', 'purchases']].map(([l, k]) => (
              <div key={k} className="rounded-xl bg-ink-50 p-2.5 text-center">
                <p className="text-[10.5px] text-ink-400 font-bold">{l}</p>
                <p className="text-[15px] font-extrabold text-ink-800">{fmtNum(report.summary[k], 0)}</p>
              </div>
            ))}
          </div>

          <div className="grid sm:grid-cols-3 gap-2 my-3">
            <div className="p-2.5 rounded-lg bg-brand-50"><p className="text-[10.5px] text-brand-700 font-bold">إجمالي المبيعات</p><p className="font-extrabold text-brand-900">{fmtMoney(report.totals.sales, currency)}</p></div>
            <div className="p-2.5 rounded-lg bg-emerald-50"><p className="text-[10.5px] text-emerald-700 font-bold">سندات قبض</p><p className="font-extrabold text-emerald-800">{fmtMoney(report.totals.receipts, currency)}</p></div>
            <div className="p-2.5 rounded-lg bg-red-50"><p className="text-[10.5px] text-red-600 font-bold">سندات صرف</p><p className="font-extrabold text-red-700">{fmtMoney(report.totals.payments, currency)}</p></div>
          </div>

          {report.issues.length > 0 && (
            <div className="mt-3">
              <p className="text-[12.5px] font-extrabold text-red-700 mb-1.5">
                أخطاء تمنع الاستيراد ({report.issues.length})
              </p>
              <div className="max-h-[200px] overflow-auto space-y-1">
                {report.issues.map((e: any, i: number) => (
                  <div key={i} className="text-[11.5px] px-2 py-1.5 rounded-lg bg-red-50 text-red-800 border border-red-100">
                    <b>[{e.area}]</b> {e.message}
                  </div>
                ))}
              </div>
            </div>
          )}

          {report.warnings.length > 0 && (
            <div className="mt-3">
              <p className="text-[12.5px] font-extrabold text-amber-700 mb-1.5">
                تحذيرات ({report.warnings.length})
              </p>
              <div className="max-h-[160px] overflow-auto space-y-1">
                {report.warnings.map((e: any, i: number) => (
                  <div key={i} className="text-[11.5px] px-2 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-100">
                    <b>[{e.area}]</b> {e.message}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-2 flex-wrap p-3 rounded-xl bg-ink-50">
            <p className="text-[12.5px] font-semibold text-ink-600">
              {report.can_import ? '✓ البيانات صالحة للاستيراد' : '✗ يجب معالجة الأخطاء قبل الاستيراد'}
            </p>
            <button className="btn-primary" disabled={!report.can_import || busy} onClick={() => setConfirm(true)}>
              <Icon name="upload" size={15} /> تنفيذ الاستيراد
            </button>
          </div>
        </Card>
      )}

      {result && (
        <Card className="p-5">
          <div className={`flex items-center gap-2 mb-3 ${result.ok ? 'text-emerald-700' : 'text-red-700'}`}>
            <Icon name={result.ok ? 'check' : 'alert'} size={18} />
            <h2 className="text-[14px] font-extrabold">
              {result.ok ? 'تم الاستيراد بنجاح' : (result.message || 'فشل الاستيراد')}
            </h2>
          </div>
          {result.ok && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {Object.entries(result.created || {}).map(([k, v]) => (
                  <div key={k} className="p-2 rounded-lg bg-ink-50 text-[12px] flex justify-between">
                    <span className="text-ink-500">{k}</span><b>{String(v)}</b>
                  </div>
                ))}
              </div>
              {result.summary && (
                <div className="grid sm:grid-cols-4 gap-2 mt-3">
                  <div className="p-2.5 rounded-lg bg-brand-50"><p className="text-[10.5px] text-brand-700 font-bold">المبيعات</p><p className="font-extrabold text-brand-900">{fmtMoney(result.summary.sales, currency)}</p></div>
                  <div className="p-2.5 rounded-lg bg-emerald-50"><p className="text-[10.5px] text-emerald-700 font-bold">المقبوضات</p><p className="font-extrabold text-emerald-800">{fmtMoney(result.summary.receipts, currency)}</p></div>
                  <div className="p-2.5 rounded-lg bg-red-50"><p className="text-[10.5px] text-red-600 font-bold">المدفوعات</p><p className="font-extrabold text-red-700">{fmtMoney(result.summary.payments, currency)}</p></div>
                  <div className="p-2.5 rounded-lg bg-ink-100"><p className="text-[10.5px] text-ink-600 font-bold">حركات المخزون</p><p className="font-extrabold text-ink-900">{fmtNum(result.summary.movements, 0)}</p></div>
                </div>
              )}
              {(result.adjustments || []).length > 0 && (
                <div className="mt-3">
                  <p className="text-[12.5px] font-extrabold text-ink-700 mb-1">تسويات مخزون مطبقة</p>
                  {result.adjustments.map((a: any, i: number) => (
                    <p key={i} className="text-[11.5px] text-ink-500">
                      {a.code}: {fmtNum(a.from, 3)} → {fmtNum(a.to, 3)} (فرق {fmtNum(a.delta, 3)})
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
        </Card>
      )}

      <Confirm open={confirm} title="تأكيد الاستيراد"
        message={`سيتم استيراد ${report?.summary?.invoices || 0} فاتورة و${report?.summary?.vouchers || 0} سند و${report?.summary?.products || 0} منتج إلى قاعدة البيانات. يُنصح بالنسخ الاحتياطي أولاً. هل تريد المتابعة؟`}
        confirmText="تنفيذ الاستيراد" onConfirm={run} onCancel={() => setConfirm(false)} />
    </div>
  );
}

function jsonSafeParseText(text: string): string {
  return text.replace(/^\uFEFF/, '').trim();
}
