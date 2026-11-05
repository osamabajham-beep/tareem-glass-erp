import React, { useEffect } from 'react';
import { fmtNum, fmtDate } from '../lib/format';
import { usePrintMode, usePrintTitle, printDocument } from '../lib/print';
import PrintPortal from './PrintPortal';

export function VoucherPrint({
  voucher, onClose, settings, currency,
}: { voucher: any; onClose: () => void; settings: any; currency: string }) {
  usePrintMode(true);
  usePrintTitle(`${voucher.voucher_no || 'سند'} — ${voucher.vtype === 'receipt' ? 'سند قبض' : 'سند صرف'}`);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);

  const isReceipt = voucher.vtype === 'receipt';
  const allocs = voucher.allocations || [];
  const allocTotal = allocs.reduce((s: number, a: any) => s + (a.amount || 0), 0);

  return (
    <PrintPortal>
    <div className="print-overlay fixed inset-0 z-[100] bg-ink-950/50 backdrop-blur-[2px] overflow-y-auto p-3 sm:p-6" dir="rtl">
      <div className="max-w-[760px] mx-auto">
        <div className="no-print flex items-center justify-between gap-2 mb-3 bg-white rounded-xl p-2.5 shadow-lift sticky top-2 z-10">
          <p className="text-[12.5px] font-bold text-ink-600">معاينة السند — {voucher.voucher_no}</p>
          <div className="flex gap-2">
            <button className="btn-ghost btn-sm" onClick={onClose}>إغلاق</button>
            <button className="btn-primary btn-sm" onClick={() => printDocument(voucher.voucher_no ? `${voucher.voucher_no} — سند` : undefined)}>طباعة / PDF</button>
          </div>
        </div>

        <div className="print-area doc bg-white rounded-xl p-6 sm:p-8 shadow-lift">
          <div className="flex items-start justify-between gap-4 pb-3 border-b-2 border-ink-800">
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 rounded-lg bg-brand-900 text-white flex items-center justify-center shrink-0">
                <svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 3h16v7H4zM4 14h7v7H4zM14 14h6v7h-6z" fill="currentColor" /></svg>
              </div>
              <div>
                <h1 className="text-[18px] font-extrabold">{settings.WorkshopName || 'تريم للزجاج'}</h1>
                <p className="text-[11px] text-ink-600">{settings.Address || ''}</p>
                <p className="text-[11px] text-ink-600">{settings.Phone ? `هاتف: ${settings.Phone}` : ''}</p>
              </div>
            </div>
            <div className="text-left">
              <p className="text-[14px] font-extrabold border border-ink-800 rounded px-3 py-1 inline-block">
                {isReceipt ? 'سند قبض' : 'سند صرف'}
              </p>
              <p className="text-[12px] font-extrabold mt-1.5 text-brand-800">{voucher.voucher_no}</p>
              <p className="text-[11px] text-ink-600">{fmtDate(voucher.v_date)} {voucher.v_time ? `— ${String(voucher.v_time).slice(0, 5)}` : ''}</p>
            </div>
          </div>

          {voucher.status === 'cancelled' && (
            <p className="mt-3 text-center text-[13px] font-extrabold text-red-600 border border-red-300 rounded py-1">
              ⚠ هذا السند ملغى — لا يُحتسب في الأرصدة
            </p>
          )}

          <div className="grid grid-cols-2 gap-3 my-4 text-[12px]">
            <p><span className="text-ink-500">{isReceipt ? 'استلمنا من السيد/السادة: ' : 'صرفنا إلى السيد/السادة: '}</span><b>{voucher.party_name}</b></p>
            <p><span className="text-ink-500">طريقة الدفع: </span><b>{voucher.method || 'نقدي'}</b></p>
            <p><span className="text-ink-500">طبيعة الطرف: </span>
              <b>{voucher.party_type === 'customer' ? 'عميل' : voucher.party_type === 'supplier' ? 'مورد' : 'مصروف'}</b>
              {voucher.expense_category ? ` — ${voucher.expense_category}` : ''}
            </p>
            <p><span className="text-ink-500">المرجع: </span><b>{voucher.ref || '—'}</b></p>
          </div>

          <table className="mt-1">
            <tbody>
              <tr>
                <td style={{ width: '65%', background: '#f7f9fa' }}>المبلغ</td>
                <td style={{ textAlign: 'left', fontWeight: 800, fontSize: 15 }}>
                  {fmtNum(voucher.amount, 2)} {currency}
                </td>
              </tr>
              <tr>
                <td style={{ background: '#f7f9fa' }}>المبلغ كتابة</td>
                <td style={{ textAlign: 'left' }}>{tafqeet(voucher.amount)}</td>
              </tr>
            </tbody>
          </table>

          {allocs.length > 0 && (
            <>
              <p className="text-[11.5px] font-bold mt-3 mb-1">تخصيص المبلغ:</p>
              <table>
                <thead><tr><th>المستند</th><th style={{ width: 120 }}>المبلغ</th></tr></thead>
                <tbody>
                  {allocs.map((a: any, i: number) => (
                    <tr key={i}>
                      <td>{a.target_type === 'invoice' ? 'فاتورة' : 'مشتريات'} — {a.target_no}</td>
                      <td style={{ textAlign: 'left' }}>{fmtNum(a.amount, 2)}</td>
                    </tr>
                  ))}
                  {voucher.amount - allocTotal > 0.004 && (
                    <tr>
                      <td>دفعة على الحساب (بدون تخصيص)</td>
                      <td style={{ textAlign: 'left' }}>{fmtNum(voucher.amount - allocTotal, 2)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </>
          )}

          {voucher.description && <p className="text-[11.5px] mt-3">البيان: {voucher.description}</p>}

          <div className="grid grid-cols-3 gap-6 mt-10 text-[11px] text-center">
            {['المستلم', 'المحاسب', 'المدير'].map((s) => (
              <div key={s}>
                <p className="text-ink-500 mb-7">{s}</p>
                <div className="border-t border-ink-400 pt-1 text-ink-400">التوقيع</div>
              </div>
            ))}
          </div>
          <p className="text-center text-[9.5px] text-ink-400 mt-4 border-t border-ink-100 pt-2">
            {settings.WorkshopName} — سند إلكتروني {voucher.created_by ? `· أنشأه ${voucher.created_by}` : ''}
          </p>
        </div>
      </div>
    </div>
    </PrintPortal>
  );
}

/* تفقيط المبلغ بالعربي */
export function tafqeet(amount: any, currency = 'ريال'): string {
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
      const u = num % 10;
      const t = Math.floor(num / 10);
      return u ? `${ones[u]} و${tens[t]}` : tens[t];
    }
    const h = Math.floor(num / 100);
    const rest = num % 100;
    return rest ? `${hundreds[h]} و${group(rest)}` : hundreds[h];
  };

  const triplet = (num: number): string => {
    const parts: string[] = [];
    const millions = Math.floor(num / 1000000);
    const thousands = Math.floor((num % 1000000) / 1000);
    const rest = num % 1000;
    if (millions) parts.push(millions === 1 ? 'مليون' : millions === 2 ? 'مليونان' : `${group(millions)} مليون`);
    if (thousands) parts.push(thousands === 1 ? 'ألف' : thousands === 2 ? 'ألفان' : `${group(thousands)} ألف`);
    if (rest) parts.push(group(rest));
    return parts.join(' و');
  };

  if (intPart === 0 && frac === 0) return `صفر ${currency} فقط`;
  let out = triplet(intPart);
  out = out ? `${out} ${currency}` : '';
  if (frac) out += `${out ? ' و' : ''}${group(frac)} هللة`;
  return `${out} فقط لا غير`;
}

export default VoucherPrint;
