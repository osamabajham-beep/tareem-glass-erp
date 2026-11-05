import React, { useEffect } from 'react';
import { fmtNum, fmtQty, fmtDate } from '../lib/format';
import { usePrintMode, usePrintTitle, printDocument } from '../lib/print';
import { invoiceMessage, openWhatsApp } from '../lib/whatsapp';
import PrintPortal from './PrintPortal';

export default function PrintInvoice({
  invoice, onClose, settings, currency,
}: { invoice: any; onClose: () => void; settings: any; currency: string }) {
  usePrintMode(true);
  usePrintTitle(invoice ? `${invoice.inv_no} — ${invoice.cust_name || 'فاتورة'}` : undefined);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);

  if (!invoice) return null;
  const items = invoice.items || [];
  const totalArea = items.filter((i: any) => i.method === 'AREA').reduce((s: number, i: any) => s + (i.qty || 0), 0);
  const received = invoice.received ?? 0;
  const remaining = invoice.remaining ?? (invoice.net - received);

  return (
    <PrintPortal>
    <div className="print-overlay fixed inset-0 z-[100] bg-ink-950/50 backdrop-blur-[2px] overflow-y-auto p-3 sm:p-6" dir="rtl">
      <div className="max-w-[820px] mx-auto">
        <div className="no-print flex items-center justify-between gap-2 mb-3 bg-white rounded-xl p-2.5 shadow-lift sticky top-2 z-10">
          <p className="text-[12.5px] font-bold text-ink-600">معاينة الطباعة — {invoice.inv_no}</p>
          <div className="flex gap-2">
            <button className="btn-ghost btn-sm" onClick={onClose}>إغلاق</button>
            {invoice.phone ? (
              <button
                className="btn-soft btn-sm !bg-emerald-50 !text-emerald-700 hover:!bg-emerald-100"
                onClick={() => { void openWhatsApp(invoice.phone, invoiceMessage(invoice, settings, currency)); }}
                title={`إرسال إلى ${invoice.phone}`}
              >
                واتساب
              </button>
            ) : null}
            <button className="btn-primary btn-sm" onClick={() => printDocument(`${invoice.inv_no} — ${invoice.cust_name || 'فاتورة'}`)}>
              طباعة / PDF
            </button>
          </div>
        </div>

        <div className="print-area doc bg-white rounded-xl p-6 sm:p-8 shadow-lift">
          {/* header */}
          <div className="flex items-start justify-between gap-4 pb-3 border-b-2 border-ink-800">
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 rounded-lg bg-brand-900 text-white flex items-center justify-center shrink-0">
                <svg viewBox="0 0 24 24" width="24" height="24">
                  <path d="M4 3h16v7H4zM4 14h7v7H4zM14 14h6v7h-6z" fill="currentColor" />
                </svg>
              </div>
              <div>
                <h1 className="text-[18px] font-extrabold text-ink-900">{settings.WorkshopName || 'تريم للزجاج'}</h1>
                <p className="text-[11px] text-ink-600 mt-0.5">{settings.Address || ''}</p>
                <p className="text-[11px] text-ink-600">
                  {settings.Phone ? `هاتف: ${settings.Phone}` : ''}
                  {settings.WhatsApp ? ` · واتساب: ${settings.WhatsApp}` : ''}
                </p>
              </div>
            </div>
            <div className="text-left">
              <p className="text-[14px] font-extrabold text-ink-900 border border-ink-800 rounded px-3 py-1 inline-block">
                {settings.PrintTitle || 'فاتورة مبيعات'}
              </p>
              <p className="text-[12px] font-extrabold mt-1.5 text-brand-800">{invoice.inv_no}</p>
              <p className="text-[11px] text-ink-600">{fmtDate(invoice.inv_date)}</p>
              {invoice.inv_time && <p className="text-[10.5px] text-ink-500">{String(invoice.inv_time).slice(0, 5)}</p>}
            </div>
          </div>

          {/* customer */}
          <div className="grid grid-cols-3 gap-3 my-3 text-[11.5px]">
            <div>
              <span className="text-ink-500">العميل: </span>
              <span className="font-bold">{invoice.cust_name}</span>
            </div>
            <div>
              <span className="text-ink-500">الهاتف: </span>
              <span className="font-bold" dir="ltr">{invoice.phone || '—'}</span>
            </div>
            <div>
              <span className="text-ink-500">العنوان: </span>
              <span className="font-bold">{invoice.address || '—'}</span>
            </div>
          </div>

          {/* items */}
          <table className="mt-2">
            <thead>
              <tr>
                <th style={{ width: 28 }}>#</th>
                <th>الصنف</th>
                <th style={{ width: 62 }}>الطول</th>
                <th style={{ width: 62 }}>العرض</th>
                <th style={{ width: 42 }}>عدد</th>
                <th style={{ width: 66 }}>المساحة/الكمية</th>
                <th style={{ width: 60 }}>السعر</th>
                <th style={{ width: 78 }}>الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it: any, i: number) => (
                <tr key={i}>
                  <td style={{ textAlign: 'center' }}>{i + 1}</td>
                  <td>
                    {it.product_name}
                    <span className="text-[9.5px] text-ink-500"> ({it.code})</span>
                  </td>
                  <td style={{ textAlign: 'center' }}>{it.method === 'AREA' ? fmtNum(it.length, 2) : '—'}</td>
                  <td style={{ textAlign: 'center' }}>{it.method === 'AREA' ? fmtNum(it.width, 2) : '—'}</td>
                  <td style={{ textAlign: 'center' }}>{it.method === 'AREA' ? fmtNum(it.pieces, 0) : '—'}</td>
                  <td style={{ textAlign: 'center' }}>{fmtQty(it.qty, 3)}</td>
                  <td style={{ textAlign: 'center' }}>{fmtNum(it.price, 2)}</td>
                  <td style={{ textAlign: 'left', fontWeight: 700 }}>{fmtNum(it.line_total, 2)}</td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 12 }}>لا توجد أصناف</td></tr>
              )}
            </tbody>
          </table>

          {/* totals */}
          <div className="grid grid-cols-2 gap-4 mt-3">
            <div className="text-[11px] leading-6">
              {totalArea > 0 && <p>إجمالي المساحة: <b>{fmtQty(totalArea, 3)} م²</b></p>}
              <p>عدد الأسطر: <b>{items.length}</b></p>
              {invoice.notes && <p className="mt-1.5">ملاحظات: {invoice.notes}</p>}
              <p className="mt-2 text-ink-500">{settings.InvoiceFooterText || ''}</p>
            </div>
            <div>
              <table>
                <tbody>
                  <tr><td style={{ width: '60%' }}>الإجمالي قبل الخصم</td><td style={{ textAlign: 'left' }}>{fmtNum(invoice.subtotal, 2)}</td></tr>
                  {Number(invoice.discount) > 0 && (
                    <tr><td>الخصم</td><td style={{ textAlign: 'left' }}>({fmtNum(invoice.discount, 2)})</td></tr>
                  )}
                  <tr style={{ background: '#eef2f4' }}>
                    <td style={{ fontWeight: 800 }}>الصافي</td>
                    <td style={{ textAlign: 'left', fontWeight: 800 }}>{fmtNum(invoice.net, 2)} {currency}</td>
                  </tr>
                  <tr><td>المدفوع</td><td style={{ textAlign: 'left' }}>{fmtNum(received, 2)}</td></tr>
                  <tr>
                    <td style={{ fontWeight: 700 }}>المتبقي</td>
                    <td style={{ textAlign: 'left', fontWeight: 700 }}>{fmtNum(remaining, 2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* signatures */}
          <div className="grid grid-cols-3 gap-6 mt-9 text-[11px] text-center">
            {['المستلم', 'المحاسب', 'البائع'].map((s) => (
              <div key={s}>
                <p className="text-ink-500 mb-6">{s}</p>
                <div className="border-t border-ink-400 pt-1 text-ink-400">التوقيع</div>
              </div>
            ))}
          </div>
          <p className="text-center text-[9.5px] text-ink-400 mt-5 border-t border-ink-100 pt-2">
            {settings.WorkshopName} — تم إصدار هذه الفاتورة إلكترونياً
            {invoice.created_by ? ` بواسطة ${invoice.created_by}` : ''}
          </p>
        </div>
      </div>
    </div>
    </PrintPortal>
  );
}
