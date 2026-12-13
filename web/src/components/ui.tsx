import React, { useEffect, useState } from 'react';
import { fmtNum } from '../lib/format';

/* ------------------------------------------------------------ Icons */
const paths: Record<string, string> = {
  dashboard: 'M3 13h8V3H3v10Zm0 8h8v-6H3v6Zm10 0h8V11h-8v10Zm0-18v6h8V3h-8Z',
  invoice: 'M7 2h10a2 2 0 0 1 2 2v18l-3-2-3 2-3-2-3 2V4a2 2 0 0 1 2-2Zm1 5h6M8 10h6M8 14h4',
  cart: 'M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 2-1.6L21 8H6',
  users: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0ZM2 21a6 6 0 0 1 12 0M17 7a3 3 0 0 1 0 6M22 21a6 6 0 0 0-4-5.6',
  truck: 'M1 4h12v11H1zM13 8h4l4 4v3h-8M4 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5V8Zm-9 5L3 8m9 5 9-5m-9 5v10',
  in: 'M12 3v13m0 0 5-5m-5 5-5-5M4 21h16',
  out: 'M12 21V8m0 0 5 5m-5-5-5 5M4 3h16',
  report: 'M4 20V6m0 14h16M8 20v-6m4 6V9m4 11v-8',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8.4-3a8.4 8.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a8 8 0 0 0-2-1.2L15.5 3h-4l-.4 2.6a8 8 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a8.4 8.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a8 8 0 0 0 2 1.2l.4 2.6h4l.4-2.6a8 8 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2Z',
  statement: 'M8 3h8l4 4v14H4V3h4Zm0 7h8M8 14h8M8 17h5',
  logout: 'M9 21H4V3h5M16 8l4 4-4 4m4-4H9',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35',
  plus: 'M12 5v14M5 12h14',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M13.7 21a2 2 0 0 1-3.4 0',
  menu: 'M3 6h18M3 12h18M3 18h18',
  close: 'M18 6 6 18M6 6l12 12',
  print: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5h20v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
  edit: 'M11 4H4v16h16v-7M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6m5 4v6m4-6v6',
  check: 'M20 6 9 17l-5-5',
  chevron: 'm9 18 6-6-6-6',
  down: 'm6 9 6 6 6-6',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5-5 5 5M12 5v12',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 0v6h6',
  alert: 'M12 9v4m0 4h.01M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6A2 2 0 0 0 22 18L13.7 3.9a2 2 0 0 0-3.4 0Z',
  wallet: 'M3 7h18v12H3zM3 7l2-4h12l2 4m-4 6h2',
  truckIn: 'M1 4h12v11H1zM13 8h4l4 4v3h-8',
  money: 'M12 1v22M17 5H9.5a8.5 8.5 0 0 0 0 13h7a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H17',
  whatsapp: 'M20.5 3.5A11.4 11.4 0 0 0 12.1 0C5.5 0 .2 5.3.2 11.9c0 2.1.5 4.1 1.6 5.9L0 24l6.4-1.7a11.9 11.9 0 0 0 5.7 1.4h.1c6.6 0 11.9-5.3 11.9-11.9 0-3.2-1.2-6.2-3.4-8.4Zm-8.4 18.3a9.9 9.9 0 0 1-5-1.4l-.4-.2-3.8 1 1-3.7-.2-.4a9.9 9.9 0 0 1-1.5-5.3c0-5.5 4.4-9.9 9.9-9.9 2.6 0 5.1 1.1 6.9 2.9a9.8 9.8 0 0 1 2.9 7c0 5.5-4.5 10-9.8 10Zm5.4-7.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.2-.7.1-.2.3-.8.9-1 1.1-.2.2-.4.3-.7.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.5-.5c.1-.2.2-.3.2-.5.1-.2 0-.4 0-.5 0-.1-.7-1.6-.9-2.2-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.4.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.7-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.2-.6-.4Z',
  backup: 'M21 12a9 9 0 1 1-3-6.7M21 3v6h-6',
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .3 1.9.6 2.8a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.8.5 2.8.6a2 2 0 0 1 1.7 2Z',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  coins: 'M9 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12Zm6 6a6 6 0 1 0 0-12M3 8h12M3 12h12',
};

export function Icon({ name, size = 18, className = '' }: { name: keyof typeof paths | string; size?: number; className?: string }) {
  const d = paths[name] || paths.dashboard;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

/* ------------------------------------------------------------ Card */
export function Card({ children, className = '', ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`card ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function SectionTitle({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
      <div>
        <h2 className="text-[17px] font-extrabold text-ink-900">{title}</h2>
        {sub && <p className="text-[12.5px] text-ink-400 mt-0.5">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------ KPI */
export function Kpi({
  label, value, hint, icon, tone = 'brand', onClick,
}: {
  label: string; value: string; hint?: string; icon?: string;
  tone?: 'brand' | 'green' | 'red' | 'amber' | 'slate'; onClick?: () => void;
}) {
  const tones: Record<string, string> = {
    brand: 'bg-brand-50 text-brand-700 ring-brand-100',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
    red: 'bg-red-50 text-red-600 ring-red-100',
    amber: 'bg-amber-50 text-amber-700 ring-amber-100',
    slate: 'bg-ink-100 text-ink-600 ring-ink-200',
  };
  return (
    <div
      onClick={onClick}
      className={`card p-3.5 sm:p-4 flex items-start justify-between gap-2 sm:gap-3 transition ${
        onClick ? 'cursor-pointer hover:shadow-lift hover:-translate-y-0.5' : ''
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[11.5px] sm:text-[12px] font-bold text-ink-400 leading-snug">{label}</p>
        <p className="text-[16px] sm:text-[20px] font-extrabold text-ink-900 mt-1.5 leading-tight tabular-nums break-words">
          {value}
        </p>
        {hint && <p className="text-[10.5px] sm:text-[11.5px] text-ink-400 mt-1 leading-snug">{hint}</p>}
      </div>
      {icon && (
        <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl ring-1 flex items-center justify-center shrink-0 ${tones[tone]}`}>
          <Icon name={icon} size={16} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ Modal */
export function Modal({
  open, title, onClose, children, footer, width = 'max-w-2xl', printId,
}: {
  open: boolean; title: string; onClose: () => void; children: React.ReactNode;
  footer?: React.ReactNode; width?: string; printId?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', h);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="print-overlay fixed inset-0 z-[100] bg-ink-950/45 backdrop-blur-[2px] flex items-start justify-center overflow-y-auto p-3 sm:p-6 no-print-bg">
      <div
        id={printId}
        className={`print-area bg-white rounded-2xl shadow-lift w-full ${width} my-2 sm:my-6 jump-anim`}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-ink-100 no-print sticky top-0 bg-white rounded-t-2xl z-10">
          <h3 className="text-[15px] font-extrabold text-ink-900">{title}</h3>
          <button onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-ink-100 flex items-center justify-center text-ink-500">
            <Icon name="close" size={17} />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="px-5 py-3.5 border-t border-ink-100 bg-ink-50/50 rounded-b-2xl no-print flex gap-2 justify-end flex-wrap">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ Confirm */
export function Confirm({
  open, title = 'تأكيد العملية', message, onConfirm, onCancel, confirmText = 'تأكيد', danger,
}: {
  open: boolean; title?: string; message: string; onConfirm: () => void; onCancel: () => void;
  confirmText?: string; danger?: boolean;
}) {
  if (!open) return null;
  return (
    <Modal open={open} title={title} onClose={onCancel} width="max-w-md"
      footer={
        <>
          <button className="btn-ghost" onClick={onCancel}>إلغاء</button>
          <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm}>{confirmText}</button>
        </>
      }
    >
      <p className="text-[13.5px] text-ink-700 leading-7">{message}</p>
    </Modal>
  );
}

/* ------------------------------------------------------------ Table */
export function Table({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`overflow-auto ${className}`}>
      <table className="w-full border-separate border-spacing-0 min-w-full">{children}</table>
    </div>
  );
}

export function Empty({ msg = 'لا توجد بيانات', icon = 'file' }: { msg?: string; icon?: string }) {
  return (
    <div className="py-14 flex flex-col items-center justify-center text-center gap-3">
      <div className="w-12 h-12 rounded-2xl bg-ink-50 text-ink-300 flex items-center justify-center">
        <Icon name={icon} size={22} />
      </div>
      <p className="text-[13px] text-ink-400 font-semibold">{msg}</p>
    </div>
  );
}

export function Loading({ rows = 5 }: { rows?: number }) {
  return (
    <div className="p-4 space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 rounded-lg skeleton" />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ Badge */
export function Badge({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'green' | 'red' | 'amber' | 'brand' }) {
  const map = {
    slate: 'bg-ink-100 text-ink-600',
    green: 'bg-emerald-50 text-emerald-700',
    red: 'bg-red-50 text-red-700',
    amber: 'bg-amber-50 text-amber-700',
    brand: 'bg-brand-50 text-brand-700',
  };
  return <span className={`chip ${map[tone]}`}>{children}</span>;
}

/* ------------------------------------------------------------ SearchBox */
export function SearchBox({
  value, onChange, placeholder = 'بحث...', className = '',
}: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={`relative ${className}`}>
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-300">
        <Icon name="search" size={16} />
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="field pr-9"
      />
    </div>
  );
}

/* ------------------------------------------------------------ Field primitives */
export function Field({
  label, children, hint, required, className = '',
}: { label?: string; children: React.ReactNode; hint?: string; required?: boolean; className?: string }) {
  return (
    <div className={className}>
      {label && (
        <label className="label">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      )}
      {children}
      {hint && <p className="text-[11px] text-ink-400 mt-1">{hint}</p>}
    </div>
  );
}

export function Num({ value, onChange, placeholder, decimals, className = '', disabled }: {
  value: any; onChange: (v: number | null) => void; placeholder?: string; decimals?: number; className?: string; disabled?: boolean;
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      step="any"
      disabled={disabled}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      placeholder={placeholder}
      className={`field text-left ${className}`}
      dir="ltr"
    />
  );
}

export function Money({ value, currency }: { value: any; currency?: string }) {
  const { currency: cur } = { currency: '' } as any;
  return <span className="tabular-nums">{fmtNum(value, 2)} {currency ?? ''}</span>;
}
