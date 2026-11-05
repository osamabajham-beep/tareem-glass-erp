import { useEffect } from 'react';
import { isNativeApp } from './api';
import { NativePrint } from './nativeBridge';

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

/**
 * هل نستخدم الطابعة الأصلية للأندرويد؟
 * WebView في أندرويد لا ينفّذ window.print() فعليًا — لذلك نستخدم PrintManager.
 */
export function hasPrintSupport(): boolean {
  return typeof window !== 'undefined';
}

/* ------------------------------------------------------------------ */
/*  تجميع مستند الطباعة كـ HTML مستقل                                  */
/* ================================================================== */

/** يجمع كل قواعد CSS من الصفحة الحالية (ملفات الأنماط المضمّنة والروابط) */
function collectStyles(): string {
  const chunks: string[] = [];

  // 1) وسوم <style> الموجودة (Vite يحقن أنماط Tailwind داخل <style> أو ملف CSS)
  document.querySelectorAll('style').forEach((el) => {
    const css = el.textContent || '';
    if (css.trim()) chunks.push(css);
  });

  // 2) أوراق الأنماط الخارجية — نحاول قراءتها من CSSOM
  //    (تعمل محليًا في WebView لأن كل شيء من نفس الأصل)
  document.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
    try {
      const sheet = (link as HTMLLinkElement).sheet as CSSStyleSheet | null;
      if (!sheet) return;
      const rules = Array.from(sheet.cssRules || []);
      const text = rules.map((r) => r.cssText).join('\n');
      if (text.trim()) chunks.push(text);
    } catch {
      // ورقة أنماط خارجية (خطوط جوجل) — نتجاهلها، الخط يُطلب في المستند نفسه
    }
  });

  // 3) الخطوط الخارجية (Cairo) — نضمن وجودها في المستند المستقل
  document.querySelectorAll('link[rel="stylesheet"][href]').forEach((link) => {
    const href = (link as HTMLLinkElement).href;
    if (/fonts\.(googleapis|gstatic)\.com/.test(href)) {
      chunks.push(`@import url("${href}");`);
    }
  });

  return chunks.join('\n');
}

/**
 * يبني مستند HTML كاملًا (رأس + أنماط + جسم) من عنصر الطباعة.
 * الناتج مستقل تمامًا ويُطبع بنفس الشكل الذي تراه في المعاينة.
 */
export function buildPrintHtml(source: Element, title: string): string {
  const inner = source.outerHTML;
  const styles = collectStyles();

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  /* إعادة تعيين أساسية لمستند مستقل */
  @page { size: A4 portrait; margin: 10mm; }
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #fff !important;
    color: #111 !important;
    font-family: "Cairo", "Segoe UI", Tahoma, Arial, sans-serif;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  /* المستند نفسه: بلا ظل/حدود/حواف، بعرض الورقة كاملًا */
  .print-area {
    display: block !important;
    position: static !important;
    width: 100% !important;
    max-width: none !important;
    box-shadow: none !important;
    border: 0 !important;
    border-radius: 0 !important;
    padding: 0 !important;
    margin: 0 !important;
    background: #fff !important;
    overflow: visible !important;
    max-height: none !important;
  }
  /* ما لا يُطبع داخل المستند */
  .no-print, .no-print * { display: none !important; }
  /* الجداول: رأس متكرر في كل صفحة، ومنع قطع الصفوف */
  table { width: 100% !important; border-collapse: collapse; page-break-inside: auto; }
  thead { display: table-header-group; }
  tfoot { display: table-footer-group; }
  tr, img { page-break-inside: avoid; }
  th, td { white-space: normal !important; }
  /* لا تمرير داخلي */
  .table-wrap, .table-wrap *, .print-scroll { max-height: none !important; overflow: visible !important; }
</style>
<style>
${styles}
</style>
</head>
<body class="printing-doc">
${inner}
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ------------------------------------------------------------------ */
/*  الدالة الرئيسية للطباعة                                            */
/* ================================================================== */

/** يبحث عن مستند الطباعة الحالي في الصفحة */
function findDocumentElement(): Element | null {
  return (
    document.querySelector('.print-portal .print-area') ||
    document.querySelector('.print-area') ||
    null
  );
}

/**
 * يفتح مربع حوار الطباعة.
 *
 * ترتيب المحاولات:
 *  1) الطباعة الأصلية عبر مستند HTML مستقل (Android PrintManager):
 *     لا تُطبع واجهة التطبيق أبدًا، والمقاس ثابت A4.
 *  2) الطباعة الأصلية لمحتوى WebView (خطة بديلة).
 *  3) window.print() في المتصفح.
 *
 * @param jobName اسم مهمة الطباعة (يظهر في نافذة الطباعة واسم ملف PDF)
 */
export async function printDocument(jobName?: string): Promise<void> {
  // ننتظر الخطوط ثم نمنح مهلة لاكتمال الرسم قبل أخذ لقطة الطباعة
  try {
    const fonts: any = (document as any).fonts;
    if (fonts && fonts.ready) await fonts.ready;
  } catch {
    /* المتصفح لا يدعم FontFaceSet */
  }
  await new Promise((r) => setTimeout(r, 200));

  const name = (jobName || document.title || 'Tareem ERP').trim() || 'Tareem ERP';
  const docEl = findDocumentElement();

  if (isNativeApp()) {
    // (1) مستند مستقل — الأفضل
    if (docEl) {
      try {
        const html = buildPrintHtml(docEl, name);
        await NativePrint.printHtml({ html, jobName: name });
        return;
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('NativePrint.printHtml failed, trying WebView print', e);
      }
    }
    // (2) محتوى WebView كامل
    try {
      await NativePrint.print({ jobName: name });
      return;
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('NativePrint.print failed, falling back to window.print()', e);
    }
  }

  // (3) المتصفح — الأفضل: نافذة مستقلة تحتوي المستند وحده ثم نطبعها
  if (docEl) {
    try {
      const html = buildPrintHtml(docEl, name);
      const win = window.open('', '_blank');
      if (win && win.document) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        setTimeout(() => {
          try {
            win.focus();
            win.print();
          } catch {
            /* تجاهل */
          }
        }, 500);
        return;
      }
    } catch {
      /* نكمل للطباعة المباشرة */
    }
  }

  // (4) آخر محاولة: نافذة الطباعة الأصلية للصفحة
  window.print();
}

/** يتحقق من توفّر خدمة الطباعة على الجهاز (أندرويد فقط) */
export async function nativePrintAvailable(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const r = await NativePrint.isAvailable();
    return Boolean(r && r.available);
  } catch {
    return false;
  }
}

/** هل زر الطباعة مدعوم في هذه البيئة؟ */
export function printSupported(): boolean {
  return true;
}
