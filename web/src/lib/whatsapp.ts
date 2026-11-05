/**
 * مساعد واتساب — إرسال الفواتير والسندات وكشوف الحساب للعميل مباشرة.
 *
 * الفكرة:
 *  - نفتح رابط wa.me/mobile برسالة عربية جاهزة ومنسّقة (بدون أي API أو تكلفة).
 *  - على الجوال: يفتح تطبيق واتساب.
 *  - على اللابتوب: يفتح whatsapp web.
 *  - إذا لم يكن للعميل رقم، نطلب اختيار الرقم من الحقل.
 */

import { fmtNum, fmtDate } from './format';

/** تنظيف الرقم وتحويله للصيغة الدولية (مصر 20 افتراضياً). */
export function normalizePhone(raw?: string | null, defaultCountry = '20'): string {
  if (!raw) return '';
  // أرقام عربية ← إنجليزية
  const ar = '٠١٢٣٤٥٦٧٨٩';
  let s = String(raw)
    .split('')
    .map((ch) => {
      const i = ar.indexOf(ch);
      return i >= 0 ? String(i) : ch;
    })
    .join('');
  s = s.replace(/[^\d+]/g, '');
  if (!s) return '';
  if (s.startsWith('+')) return s.slice(1);
  if (s.startsWith('00')) return s.slice(2);
  if (s.startsWith(defaultCountry)) return s;
  if (s.startsWith('0')) return defaultCountry + s.slice(1);
  if (s.length <= 9) return defaultCountry + s;
  return s;
}

/** يفتح واتساب برسالة جاهزة. */
export function openWhatsApp(phone: string, message: string) {
  const num = normalizePhone(phone);
  const base = num ? `https://wa.me/${num}` : 'https://wa.me/';
  const url = `${base}?text=${encodeURIComponent(message)}`;
  const w = window.open(url, '_blank', 'noopener,noreferrer');
  if (!w) window.location.href = url;
}

/** سطر فاصل بصري في رسالة واتساب. */
const KEY_LINE = '━━━━━━━━━━━━━━━';

type Money = (v: number, dec?: number) => string;

function money(v: number, cur: string, dec = 2) {
  return `${fmtNum(v, dec)} ${cur}`;
}

/** رسالة فاتورة مبيعات. */
export function invoiceMessage(inv: any, settings: any, currency: string): string {
  const workshop = settings?.WorkshopName || 'تريم للزجاج';
  const received = inv.received ?? 0;
  const remaining = inv.remaining ?? (inv.net || 0) - received;
  const items: any[] = inv.items || [];

  const rows = items
    .slice(0, 12)
    .map((it, i) => {
      const qty = it.method === 'AREA'
        ? `${fmtNum(it.qty, 2)} م²`
        : `${fmtNum(it.qty, 0)} قطعة`;
      return `${i + 1}) ${it.name}\n    ${qty} × ${money(it.price || 0, currency)} = ${money(it.total || 0, currency)}`;
    })
    .join('\n');
  const more = items.length > 12 ? `\n… و${items.length - 12} صنف آخر` : '';

  const lines = [
    `*${workshop}*`,
    KEY_LINE,
    `*فاتورة مبيعات* — ${inv.inv_no}`,
    `التاريخ: ${fmtDate(inv.inv_date)}`,
    inv.cust_name ? `العميل: ${inv.cust_name}` : '',
    KEY_LINE,
    rows + more,
    KEY_LINE,
    `الإجمالي: ${money(inv.subtotal || 0, currency)}`,
    (inv.discount || 0) > 0 ? `الخصم: − ${money(inv.discount, currency)}` : '',
    `*الصافي: ${money(inv.net || 0, currency)}*`,
    `المدفوع: ${money(received, currency)}`,
    remaining > 0.01 ? `*المتبقي: ${money(remaining, currency)}*` : '✅ مسددة بالكامل',
    KEY_LINE,
    inv.notes ? `ملاحظات: ${inv.notes}` : '',
    settings?.InvoiceFooterText ? `_${settings.InvoiceFooterText}_` : '',
    settings?.Phone ? `للتواصل: ${settings.Phone}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

/** رسالة سند قبض/صرف. */
export function voucherMessage(v: any, settings: any, currency: string): string {
  const workshop = settings?.WorkshopName || 'تريم للزجاج';
  const isRec = v.vtype === 'receipt';
  const lines = [
    `*${workshop}*`,
    KEY_LINE,
    `*${isRec ? 'سند قبض' : 'سند صرف'}* — ${v.voucher_no || ''}`,
    `التاريخ: ${fmtDate(v.v_date)}`,
    `${isRec ? 'من' : 'إلى'}: ${v.party_name || '—'}`,
    KEY_LINE,
    `*المبلغ: ${money(v.amount || 0, currency)}*`,
    v.method ? `طريقة الدفع: ${v.method}` : '',
    v.ref ? `مرجع: ${v.ref}` : '',
    v.description ? `البيان: ${v.description}` : '',
    KEY_LINE,
    settings?.Phone ? `للتواصل: ${settings.Phone}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

/** رسالة كشف حساب ملخّص. */
export function statementMessage(
  data: any,
  opts: { partyName: string; from: string; to: string },
  settings: any,
  currency: string,
): string {
  const lines: any[] = data?.lines || [];
  const shown = lines.slice(-18);
  const body = shown.map((r: any) => {
    const dr = r.debit ? `مدين ${money(r.debit, currency)}` : '';
    const cr = r.credit ? `دائن ${money(r.credit, currency)}` : '';
    return `• ${fmtDate(r.date)} — ${r.doc || ''} ${r.type || ''}\n   ${dr || cr} · رصيد ${money(r.balance || 0, currency)}`;
  });
  const more = lines.length > 18 ? `\n… و${lines.length - 18} حركة أقدم` : '';

  return [
    `*${settings?.WorkshopName || 'تريم للزجاج'}*`,
    KEY_LINE,
    `*كشف حساب / ${data?.party?.name || opts.partyName || ''}*`,
    `الفترة: ${fmtDate(opts.from)} ← ${fmtDate(opts.to)}`,
    KEY_LINE,
    `الرصيد الافتتاحي: ${money(data?.opening || 0, currency)}`,
    ...(body.length ? body : ['لا توجد حركات في هذه الفترة']),
    more,
    KEY_LINE,
    `إجمالي مدين: ${money(data?.total_debit || 0, currency)}`,
    `إجمالي دائن: ${money(data?.total_credit || 0, currency)}`,
    `*الرصيد الختامي: ${money(data?.closing || 0, currency)}*`,
    settings?.Phone ? `\nللتواصل: ${settings.Phone}` : '',
  ].filter(Boolean).join('\n');
}

/** رسالة تذكير بالسداد (تُستخدم من قائمة الفواتير). */
export function reminderMessage(inv: any, settings: any, currency: string): string {
  const workshop = settings?.WorkshopName || 'تريم للزجاج';
  const remaining = inv.remaining ?? 0;
  return [
    `*${workshop}*`,
    KEY_LINE,
    `مرحباً ${inv.cust_name || ''} 👋`,
    '',
    `تذكير ودّي بخصوص الفاتورة *${inv.inv_no}* بتاريخ ${fmtDate(inv.inv_date)}.`,
    `المتبقي: *${money(remaining, currency)}*`,
    '',
    'شكراً لتعاملكم معنا 🌹',
    settings?.Phone ? `للتواصل: ${settings.Phone}` : '',
  ].filter(Boolean).join('\n');
}
