import { useEffect } from 'react';

/**
 * عند فتح مستند طباعة مستقل (Portal) نضع كلاس على <body>
 * حتى تُخفي قواعد CSS واجهة التطبيق بالكامل وقت الطباعة فقط.
 */
export function usePrintMode(active = true) {
  useEffect(() => {
    if (!active) return;
    document.body.classList.add('printing-doc');
    return () => document.body.classList.remove('printing-doc');
  }, [active]);
}

/**
 * يضبط عنوان الصفحة وقت فتح المستند، فيصبح اسم ملف PDF
 * الذي يحفظه المستخدم هو رقم المستند بدل اسم التطبيق.
 */
export function usePrintTitle(title?: string) {
  useEffect(() => {
    if (!title) return;
    const prev = document.title;
    document.title = title;
    return () => { document.title = prev; };
  }, [title]);
}

/** ينتظر تحميل الخطوط ثم يفتح مربع حوار الطباعة */
export async function printDocument() {
  try {
    const fonts: any = (document as any).fonts;
    if (fonts && fonts.ready) await fonts.ready;
  } catch {
    /* المتصفح لا يدعم FontFaceSet — نتابع */
  }
  // مهلة قصيرة لضمان اكتمال الـ layout قبل الطباعة
  await new Promise((r) => setTimeout(r, 150));
  window.print();
}
