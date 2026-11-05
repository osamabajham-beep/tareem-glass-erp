/**
 * غلاف JavaScript لإضافة الطباعة الأصلية NativePrint
 * (المقابل الأصلي: android/app/src/main/java/com/tareem/glass/PrintPlugin.java)
 *
 * Capacitor ينشئ وكيلًا (proxy) يستدعي الجسر الأصلي مباشرة.
 * على الويب لا تشتغل هذه الإضافة، فنرجع دائمًا إلى window.print().
 */
import { registerPlugin } from '@capacitor/core';

export interface NativePrintPlugin {
  /** يطبع مستند HTML مستقل (الطريقة المُفضّلة) */
  printHtml(options: { html: string; jobName?: string }): Promise<{ ok: boolean }>;
  /** يطبع محتوى WebView التطبيق كما هو (خطة بديلة) */
  print(options: { jobName?: string }): Promise<{ ok: boolean }>;
  /** هل خدمة الطباعة متاحة على هذا الجهاز؟ */
  isAvailable(): Promise<{ available: boolean }>;
}

/** وكيل الإضافة — آمن للاستيراد على الويب أيضًا (يفشل فقط عند الاستدعاء) */
export const NativePrint = registerPlugin<NativePrintPlugin>('NativePrint');
