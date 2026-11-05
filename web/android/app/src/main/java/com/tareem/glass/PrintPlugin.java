package com.tareem.glass;

import android.content.Context;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * جسر طباعة أصلي لأندرويد.
 *
 * لماذا؟
 *  WebView في أندرويد لا ينفّذ window.print() (الدالة موجودة لكنها لا تفعل شيئًا).
 *  لذلك نستخدم PrintManager + PrintDocumentAdapter لفتح مربع حوار الطباعة الأصلي
 *  الذي يشمل الطابعات (WiFi / بلوتوث / USB) وخدمة "حفظ كـ PDF".
 *
 * الطريقة:
 *  نستقبل من الواجهة HTML مستند الطباعة الجاهز (المستخرج من .print-area)
 *  مع وسوم الـ CSS، ونحمّله في WebView منفصل ومخفي، ثم نطبع هذا المستند وحده.
 *  ميزة ذلك: لا تُطبع واجهة التطبيق إطلاقًا، ولا نعتمد على قواعد @media print،
 *  والمقاس ثابت A4 مهما كان حجم شاشة الجهاز.
 */
@CapacitorPlugin(name = "NativePrint")
public class PrintPlugin extends Plugin {

    /** هامش 10 ملم تقريبًا (وحدة PrintAttributes = 1/1000 بوصة) */
    private static final int MARGIN_MILS = 394;

    /** نحتفظ بالـ WebView المؤقت حتى لا يُجمع كنسة قبل أن تنتهي الطباعة */
    private WebView printWebView;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        PrintManager pm = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
        JSObject ret = new JSObject();
        ret.put("available", pm != null);
        call.resolve(ret);
    }

    /**
     * يطبع مستند HTML مستقل.
     * @param call يحتاج: { html: string, jobName?: string }
     */
    @PluginMethod
    public void printHtml(PluginCall call) {
        final String html = call.getString("html");
        final String rawName = call.getString("jobName");
        final String jobName = (rawName == null || rawName.trim().isEmpty())
                ? "Tareem ERP" : rawName.trim();

        if (html == null || html.trim().isEmpty()) {
            call.reject("لا يوجد مستند للطباعة");
            return;
        }

        getActivity().runOnUiThread(() -> {
            try {
                PrintManager printManager =
                        (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                if (printManager == null) {
                    call.reject("خدمة الطباعة غير متاحة على هذا الجهاز");
                    return;
                }

                // نُنشئ WebView منفصلًا (غير مرئي) لهذا المستند فقط
                destroyPrintWebView();
                final WebView wv = new WebView(getActivity());
                printWebView = wv;

                WebSettings s = wv.getSettings();
                s.setJavaScriptEnabled(false);
                s.setLoadsImagesAutomatically(true);
                s.setBlockNetworkLoads(false);

                String baseUrl = "https://localhost/";
                try {
                    String appUrl = getBridge().getWebView().getUrl();
                    if (appUrl != null && !appUrl.isEmpty()) baseUrl = appUrl;
                } catch (Exception ignored) {
                    // نُكمل بالعنوان الافتراضي
                }

                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        return true; // لا تنقّل داخل مستند الطباعة
                    }

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        super.onPageFinished(view, url);
                        // مهلة قصيرة لضمان اكتمال رسم الجداول والخطوط
                        view.postDelayed(() -> {
                            try {
                                PrintDocumentAdapter adapter =
                                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP
                                                ? view.createPrintDocumentAdapter(jobName)
                                                : view.createPrintDocumentAdapter();

                                PrintAttributes attrs = new PrintAttributes.Builder()
                                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                        .setMinMargins(new PrintAttributes.Margins(
                                                MARGIN_MILS, MARGIN_MILS, MARGIN_MILS, MARGIN_MILS))
                                        .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                                        .setResolution(new PrintAttributes.Resolution(
                                                "300dpi", "300dpi", 300, 300))
                                        .build();

                                printManager.print(jobName, adapter, attrs);

                                JSObject ret = new JSObject();
                                ret.put("ok", true);
                                call.resolve(ret);
                            } catch (Exception e) {
                                call.reject("تعذر بدء الطباعة: " + e.getMessage(), e);
                            }
                        }, 450);
                    }
                });

                // نضيفه إلى الشجرة (بعرض/ارتفاع صفري) لأن بعض إصدارات أندرويد
                // تحتاج WebView مرتبطًا بواجهة لعرض المستند بشكل صحيح
                ViewGroup root = getActivity().findViewById(android.R.id.content);
                if (root != null) {
                    wv.setVisibility(WebView.INVISIBLE);
                    wv.layout(0, 0, 0, 0);
                }

                wv.loadDataWithBaseURL(baseUrl, html, "text/html", "UTF-8", null);

            } catch (Exception e) {
                call.reject("تعذر الطباعة: " + e.getMessage(), e);
            }
        });
    }

    /**
     * يطبع محتوى WebView التطبيق نفسه (خطة بديلة).
     * يعتمد على قواعد @media print الموجودة في التطبيق.
     */
    @PluginMethod
    public void print(PluginCall call) {
        final String rawName = call.getString("jobName");
        final String jobName = (rawName == null || rawName.trim().isEmpty())
                ? "Tareem ERP" : rawName.trim();

        getActivity().runOnUiThread(() -> {
            try {
                WebView webView = getBridge().getWebView();
                if (webView == null) {
                    call.reject("WebView غير مهيأ");
                    return;
                }
                PrintManager printManager =
                        (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                if (printManager == null) {
                    call.reject("خدمة الطباعة غير متاحة على هذا الجهاز");
                    return;
                }

                PrintDocumentAdapter adapter =
                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP
                                ? webView.createPrintDocumentAdapter(jobName)
                                : webView.createPrintDocumentAdapter();

                PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .setMinMargins(new PrintAttributes.Margins(
                                MARGIN_MILS, MARGIN_MILS, MARGIN_MILS, MARGIN_MILS))
                        .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                        .build();

                printManager.print(jobName, adapter, attrs);

                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("تعذر بدء الطباعة: " + e.getMessage(), e);
            }
        });
    }

    private void destroyPrintWebView() {
        try {
            if (printWebView != null) {
                ViewGroup parent = (ViewGroup) printWebView.getParent();
                if (parent != null) parent.removeView(printWebView);
                printWebView.destroy();
            }
        } catch (Exception ignored) {
            // تجاهل
        } finally {
            printWebView = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        destroyPrintWebView();
        super.handleOnDestroy();
    }
}
