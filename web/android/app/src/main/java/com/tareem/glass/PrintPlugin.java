package com.tareem.glass;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * إضافة أصلية تجمع الوظائف التي لا يعمل بها WebView في أندرويد:
 *
 *  1) الطباعة: window.print() معطّلة تمامًا داخل WebView، فنستخدم PrintManager.
 *  2) فتح الروابط الخارجية (واتساب): window.open لا تفتح نافذة جديدة لأن
 *     onCreateWindow غير مطبّق، فنستخدم Intent.ACTION_VIEW.
 *
 * ملاحظة مهمة عن الطباعة:
 *  createPrintDocumentAdapter يعطي صفحات بيضاء إذا كان الـ WebView غير مرتبط
 *  بشجرة الواجهة أو بلا أبعاد. لذلك نُضيفه إلى الجذر بأبعاد A4 حقيقية
 *  (شفاف ومُزاح خارج الشاشة) قبل الطباعة.
 */
@CapacitorPlugin(name = "NativePrint")
public class PrintPlugin extends Plugin {

    /** هامش 10 ملم تقريبًا (وحدة PrintAttributes = 1/1000 بوصة) */
    private static final int MARGIN_MILS = 394;

    /** مقاس A4 بالبكسل عند 96dpi */
    private static final int A4_W_CSS = 794;
    private static final int A4_H_CSS = 1123;

    private WebView printWebView;
    private FrameLayout printHolder;

    /* ------------------------------------------------------------------ */
    /*  الطباعة                                                           */
    /* ================================================================== */

    @PluginMethod
    public void isAvailable(PluginCall call) {
        PrintManager pm = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
        JSObject ret = new JSObject();
        ret.put("available", pm != null);
        call.resolve(ret);
    }

    /**
     * يطبع مستند HTML مستقلًا.
     * @param call { html: string, jobName?: string }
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
                final PrintManager printManager =
                        (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                if (printManager == null) {
                    call.reject("خدمة الطباعة غير متاحة على هذا الجهاز");
                    return;
                }

                detachPrintView();

                final WebView wv = new WebView(getActivity());
                printWebView = wv;

                WebSettings s = wv.getSettings();
                s.setJavaScriptEnabled(false);
                s.setLoadsImagesAutomatically(true);
                s.setBlockNetworkLoads(false);
                s.setUseWideViewPort(true);
                s.setLoadWithOverviewMode(false);

                String baseUrl = "https://localhost/";
                try {
                    String appUrl = getBridge().getWebView().getUrl();
                    if (appUrl != null && !appUrl.isEmpty()) baseUrl = appUrl;
                } catch (Exception ignored) {
                    // نُكمل بالعنوان الافتراضي
                }

                // نُرفق الـ WebView بأبعاد A4 حقيقية — بلا ذلك تخرج الصفحة بيضاء
                attachA4(wv);

                final String finalBaseUrl = baseUrl;
                final boolean[] printed = {false};
                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, String url) {
                        return true;
                    }

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        super.onPageFinished(view, url);
                        if (printed[0]) return;
                        printed[0] = true;
                        // مهلة لضمان رسم الجداول والخطوط قبل بدء الطباعة
                        view.postDelayed(() -> doPrint(printManager, view, jobName, call), 700);
                    }
                });

                wv.setWebChromeClient(new WebChromeClient());
                wv.loadDataWithBaseURL(finalBaseUrl, html, "text/html", "UTF-8", null);

                // شبكة أمان: لو لم يصل onPageFinished (مثلًا حجب خط خارجي) نطبع بعد 3 ثوان
                wv.postDelayed(() -> {
                    if (printed[0]) return;
                    printed[0] = true;
                    doPrint(printManager, wv, jobName, call);
                }, 3000);

            } catch (Exception e) {
                call.reject("تعذر الطباعة: " + e.getMessage(), e);
            }
        });
    }

    /** يطبع محتوى WebView التطبيق نفسه (خطة بديلة) */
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
                doPrint(printManager, webView, jobName, call);
            } catch (Exception e) {
                call.reject("تعذر بدء الطباعة: " + e.getMessage(), e);
            }
        });
    }

    /** ينفّذ الطباعة فعليًا */
    private void doPrint(PrintManager pm, WebView view, String jobName, PluginCall call) {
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
                    .setResolution(new PrintAttributes.Resolution("300dpi", "300dpi", 300, 300))
                    .build();

            pm.print(jobName, adapter, attrs);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("تعذر بدء الطباعة: " + e.getMessage(), e);
        }
    }

    /** يُرفق الـ WebView بشجرة الواجهة بأبعاد A4 (شفاف وخارج الشاشة) */
    private void attachA4(WebView wv) {
        float density = getActivity().getResources().getDisplayMetrics().density;
        int w = Math.round(A4_W_CSS * density);
        int h = Math.round(A4_H_CSS * density);

        ViewGroup root = getActivity().findViewById(android.R.id.content);
        if (root == null) return;

        FrameLayout holder = new FrameLayout(getActivity());
        printHolder = holder;
        holder.setAlpha(0f);
        holder.setTranslationX(-20000f);   // بعيدًا عن الشاشة
        root.addView(holder, new FrameLayout.LayoutParams(w, h));
        holder.addView(wv, new FrameLayout.LayoutParams(w, h));

        int wSpec = View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY);
        int hSpec = View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY);
        wv.measure(wSpec, hSpec);
        wv.layout(0, 0, w, h);
    }

    private void detachPrintView() {
        try {
            if (printWebView != null) {
                printWebView.stopLoading();
                printWebView.destroy();
            }
        } catch (Exception ignored) {
            // تجاهل
        }
        try {
            if (printHolder != null) {
                ViewGroup parent = (ViewGroup) printHolder.getParent();
                if (parent != null) parent.removeView(printHolder);
            }
        } catch (Exception ignored) {
            // تجاهل
        }
        printWebView = null;
        printHolder = null;
    }

    @Override
    protected void handleOnDestroy() {
        detachPrintView();
        super.handleOnDestroy();
    }

    /* ------------------------------------------------------------------ */
    /*  فتح الروابط الخارجية (واتساب / هاتف / بريد)                        */
    /* ================================================================== */

    /**
     * يفتح رابطًا خارجيًا عبر Intent.
     * @param call { url: string }
     */
    @PluginMethod
    public void openUrl(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("رابط فارغ");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (ActivityNotFoundException e) {
            call.reject("لا يوجد تطبيق يفتح هذا الرابط", e);
        } catch (Exception e) {
            call.reject("تعذر فتح الرابط: " + e.getMessage(), e);
        }
    }

    /**
     * يفتح واتساب على رقم معيّن برسالة جاهزة.
     * يجرّب مخطط whatsapp:// أولًا (يفتح التطبيق مباشرة)، ثم wa.me كبديل.
     *
     * @param call { phone: string (دولي بلا +), text: string }
     */
    @PluginMethod
    public void openWhatsApp(PluginCall call) {
        final String phone = call.getString("phone", "");
        final String text = call.getString("text", "");

        final String encoded = Uri.encode(text == null ? "" : text);

        // 1) مخطط واتساب المباشر
        String appUrl = "whatsapp://send?text=" + encoded;
        if (phone != null && !phone.isEmpty()) {
            appUrl += "&phone=" + phone;
        }

        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(appUrl));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("via", "app");
            call.resolve(ret);
            return;
        } catch (ActivityNotFoundException ignored) {
            // واتساب غير مثبت — نجرّب الرابط العام
        } catch (Exception ignored) {
            // نجرّب الرابط العام
        }

        // 2) رابط wa.me (يفتح المتصفح أو واتساب ويب)
        String webUrl = (phone != null && !phone.isEmpty())
                ? "https://wa.me/" + phone + "?text=" + encoded
                : "https://wa.me/?text=" + encoded;

        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(webUrl));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("via", "web");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("تعذّر فتح واتساب — تأكد من تثبيت التطبيق", e);
        }
    }

    /** يفتح تطبيق الهاتف على رقم */
    @PluginMethod
    public void dial(PluginCall call) {
        final String phone = call.getString("phone", "");
        if (phone == null || phone.trim().isEmpty()) {
            call.reject("رقم فارغ");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone.trim()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("تعذّر فتح تطبيق الهاتف", e);
        }
    }
}
