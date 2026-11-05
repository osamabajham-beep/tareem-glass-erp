export const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function fmtNum(v: number | string | null | undefined, decimals = 2): string {
  const n = Number(v ?? 0);
  if (!isFinite(n)) return '0';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtMoney(v: any, currency = 'ر.س'): string {
  return `${fmtNum(v, 2)} ${currency}`;
}

export function fmtQty(v: any, decimals = 3): string {
  const n = Number(v ?? 0);
  const d = Math.abs(n - Math.round(n)) < 0.0001 ? 0 : decimals;
  return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: decimals });
}

export function todayISO(): string {
  const d = new Date();
  return isoOf(d);
}

export function isoOf(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fmtDate(v?: string | null): string {
  if (!v) return '—';
  const s = String(v).slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y}`;
}

export function fmtDateLong(v?: string | null): string {
  if (!v) return '—';
  const s = String(v).slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return s;
  return `${Number(d)} ${AR_MONTHS[Number(m) - 1]} ${y}`;
}

export function fmtDateTime(v?: string | null, time?: string | null): string {
  const d = fmtDate(v);
  if (!time) return d;
  return `${d} — ${String(time).slice(0, 5)}`;
}

export function startOfMonth(): string {
  const d = new Date();
  return isoOf(new Date(d.getFullYear(), d.getMonth(), 1));
}
export function startOfYear(): string {
  const d = new Date();
  return isoOf(new Date(d.getFullYear(), 0, 1));
}
export function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoOf(d);
}

export function monthLabel(m?: string): string {
  if (!m) return '';
  const [y, mm] = m.split('-');
  if (!mm) return m;
  return `${AR_MONTHS[Number(mm) - 1]} ${y}`;
}

export function fmtShortDate(v?: string): string {
  if (!v) return '';
  const s = String(v).slice(0, 10);
  const [, m, d] = s.split('-');
  if (!m) return s;
  return `${Number(d)}/${Number(m)}`;
}

export const METHODS = ['نقدي', 'شبكة', 'تحويل بنكي', 'شيك', 'آجل'];

export const EXPENSE_CATEGORIES = [
  'رواتب وأجور', 'إيجار الورشة', 'كهرباء ومياه', 'صيانة معدات',
  'قطع غيار', 'نقل وشحن', 'مصروفات تشغيل', 'مصروفات أخرى',
];

export const ROLE_LABELS: Record<string, string> = {
  admin: 'مدير النظام',
  accountant: 'محاسب',
  sales: 'موظف مبيعات',
  inventory: 'موظف مخزون',
};

export function statusChip(payStatus: string): { bg: string; text: string } {
  if (payStatus === 'مدفوع بالكامل') return { bg: 'bg-emerald-50 text-emerald-700', text: 'مدفوع بالكامل' };
  if (payStatus === 'مدفوع جزئياً') return { bg: 'bg-amber-50 text-amber-700', text: 'مدفوع جزئياً' };
  return { bg: 'bg-red-50 text-red-700', text: 'غير مدفوع' };
}

export function stockChip(label: string, lowLabel = 'منخفض', outLabel = 'نفد') {
  if (label === outLabel) return 'bg-red-50 text-red-700';
  if (label === lowLabel) return 'bg-amber-50 text-amber-700';
  return 'bg-emerald-50 text-emerald-700';
}

export function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]) {
  const esc = (x: string | number) => {
    const s = String(x ?? '');
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename.endsWith('.csv') ? filename : filename + '.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
