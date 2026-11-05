import React from 'react';

/**
 * ترويسة مستند للطباعة فقط (تظهر على الورق ولا تظهر على الشاشة).
 * تُستخدم في التقارير والكشوف المطبوعة من الصفحة نفسها.
 */
export default function PrintHeader({
  settings, title, period, extra,
}: {
  settings: any;
  title: string;
  period?: string;
  extra?: React.ReactNode;
}) {
  return (
    <div className="hidden print:block print-only-header doc mb-3">
      <div className="flex items-start justify-between gap-4 pb-2 border-b-2 border-ink-800">
        <div>
          <p className="text-[16px] font-extrabold">{settings?.WorkshopName || 'تريم للزجاج'}</p>
          <p className="text-[10.5px] text-ink-600">
            {settings?.Address || ''}
            {settings?.Phone ? ` · هاتف: ${settings.Phone}` : ''}
          </p>
        </div>
        <div className="text-left">
          <p className="text-[12.5px] font-extrabold border border-ink-800 rounded px-2 py-0.5 inline-block">{title}</p>
          {period && <p className="text-[10.5px] text-ink-600 mt-1">{period}</p>}
          {extra}
        </div>
      </div>
    </div>
  );
}
