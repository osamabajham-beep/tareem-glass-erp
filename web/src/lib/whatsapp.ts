/**
 * مساعد واتساب — إرسال الفواتير والسندات وكشوف الحساب للعميل مباشرة.
 *
 * الفكرة:
 *  - نفتح واتساب على رقم العميل برسالة عربية جاهزة ومنسّقة (بدون أي API أو تكلفة).
 *  - داخل تطبيق الأندرويد: نستخدم Intent الأصلي عبر إضافة NativePrint،
 *    لأن window.open لا تفتح تطبيقًا خارجيًا في WebView.
 *  - في المتصفح: نفتح wa.me (يفتح واتساب أو واتساب ويب).
 */

import { fmtNum, fmtDate } from './format';
import { isNativeApp } from './api';
import { NativePrint } from './nativeBridge';

/**
 * تنظيف الرقم وتحويله للصيغة الدولية (مصر 20 افتراضياً).
 *
 * القواعد (بالترتيب) — حتى لا يتكرر كود الدولة:
 *  +20…  → 20…            (نحذف + فقط)
 *  00…   → 20… أو كما هو   (نحذف 00، ونضيف كود الدولة فقط لو لم يكن موجوداً)
 *  20…   → كما هو
 *  0…    → 20…             (نحذف الصفر المحلي ونضيف كود الدولة)
 *  بلا صفر:
 *      - 10 أرقام (مثال 1001234567) → 20 + الرقم
 *      - 9 أرقام (مثال 777621767)   → 20 + الرقم
 *      - 12 رقماً يبدأ بكود الدولة   → كما هو
 */
export function normalizePhone(raw?: string | null, defaultCountry = '20'): string {
  if (!raw) return '';
  // أرقام عربية/فارسية ← إنجليزية
  const ar = '٠١٢٣٤٥٦٧٨٩';
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  let s = String(raw)
    .split('')
    .map((ch) => {
      const i = ar.indexOf(ch);
      if (i >= 0) return String(i);
      const j = fa.indexOf(ch);
      return j >= 0 ? String(j) : ch;
    })
    .join('');
  s = s.replace(/[^\d+]/g, '');
  if (!s) return '';

  // +201234567890 ← نحذف +
  if (s.startsWith('+')) s = s.slice(1);

  // 00201234567890 ← نحذف 00
  if (s.startsWith('00')) s = s.slice(2);

  // بعد التنظيف: لو أصبح فارغاً
  if (!s) return '';

  const cc = defaultCountry; // '20'
  const ccLen = cc.length;

  // يبدأ بكود الدولة فعلاً؟ (20 + 10 أرقام = 12 رقماً)
  if (s.startsWith(cc) && s.length > ccLen + 7) return s;

  // صفر محلي: 01xxxxxxxxx → 201xxxxxxxxx
  if (s.startsWith('0')) return cc + s.slice(1);

  // بلا صفر وبلا كود دولة: 1xxxxxxxxx (10) أو 7xxxxxxxx (9) → نضيف الكود مرة واحدة
  if (s.length >= 8 && s.length <= 10) return cc + s;

  // ما عدا ذلك: نتركه كما هو (أرقام دولية أخرى)
  return s;
}

/**
 * يفتح واتساب برسالة جاهزة.
 * داخل التطبيق (APK) يستخدم Intent أصليًا، وفي المتصفح يفتح رابط wa.me.
 * تُرجِع Promise لأن المسار الأصلي غير متزامن.
 */
export async function openWhatsApp(phone: string, message: string): Promise<void> {
  const num = normalizePhone(phone);
  const url = num
    ? `https://wa.me/${num}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  if (isNativeApp()) {
    try {
      await NativePrint.openWhatsApp({ phone: num, text: message });
      return;
    } catch (e) {
      // لو فشل المسار الأصلي، نجرّب Intent مباشر على الرابط
      try {
        await NativePrint.openUrl({ url });
        return;
      } catch {
        // نكمل للاحتياطي في المتصفح
      }
      // eslint-disable-next-line no-console
      console.warn('Native WhatsApp failed, falling back to browser', e);
    }
  }

  // في المتصفح: window.open قد يُحجب (خصوصًا داخل WebView لتطبيقات أخرى)،
  // لذلك نجرّب عدة مسارات بالترتيب.
  try {
    const w = window.open(url, '_blank', 'noopener,noreferrer');
    if (w) return;
  } catch {
    /* محجوب */
  }
  try {
    // نفس النافذة: يفتح تطبيق واتساب على الهاتف
    window.location.href = url;
  } catch {
    /* تجاهل */
  }
}

/** يفتح تطبيق الهاتف على الرقم (داخل التطبيق فقط، وإلا رابط tel:) */
export async function dialPhone(phone: string): Promise<void> {
  const num = normalizePhone(phone);
  if (!num) return;
  if (isNativeApp()) {
    try {
      await NativePrint.dial({ phone: num });
      return;
    } catch {
      /* نكمل للاحتياطي */
    }
  }
  window.location.href = `tel:${num}`;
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
