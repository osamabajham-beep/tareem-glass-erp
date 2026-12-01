# 🔄 برومبت — ربط الموقع بالتطبيق (تزامن فوري)

> **طريقة الاستخدام**: انسخ كل النص تحت خط `---` في محادثة جديدة.
> عدّل `[[ ]]` حسب مشروعك.

---

# 🎯 المهمة

أريد **نظامًا واحدًا** يعمل على **اللابتوب (موقع)** و**الموبايل (تطبيق)** بنفس البيانات.

## السيناريو المطلوب

```
١. المحاسب على اللابتوب يُدخل فاتورة جديدة
٢. صاحب الورشة على الموبايل (التطبيق مفتوح في جيبه)
٣. خلال ١٥ ثانية → الفاتورة تظهر عنده تلقائيًا
   دون أن يضغط أي زر تحديث
```

**وينطبق في الاتجاه المعاكس**: أي حركة من الموبايل تظهر على اللابتوب.

---

# ⚠️ المفهوم الأساسي — افهمه قبل أي كود

## الخطأ الشائع رقم ١: نسختان من الكود

```
❌ موقع بـReact + تطبيق بـFlutter/React Native
   ⇒ كل ميزة تُكتب مرتين ⇒ تعارض دائم ⇒ صيانة جحيم
```

## الخطأ الشائع رقم ٢: تطبيقان بقاعدتي بيانات

```
❌ SQLite على الموبايل + SQLite على الخادم → بيانات منفصلة
```

## ✅ الحل الصحيح: تطبيق واحد + قاعدة بيانات واحدة

```
┌──────────────────┐        ┌──────────────────┐
│  متصفح اللابتوب   │        │  تطبيق الموبايل   │
│   (React SPA)     │        │ (WebView لنفس SPA)│
└────────┬─────────┘        └────────┬─────────┘
         │                           │
         │  نفس الـBundle            │
         └───────────┬───────────────┘
                     │ HTTPS REST
                     ▼
         ┌────────────────────────┐
         │  خادم واحد (Python)     │
         │  قاعدة بيانات واحدة    │
         │  SQLite / Postgres      │
         └────────────────────────┘
                     │
              ← مصدر الحقيقة الوحيد
```

**القاعدة الذهبية**:
> التطبيق **ليس** نسخة منفصلة من النظام — هو **نفس الموقع** داخل غلاف أندرويد (WebView).

**النتيجة**: تعديل واحد → يظهر في الاثنين فورًا. بيانات واحدة → لا تعارض.

---

# 1️⃣ المعمارية التقنية

```yaml
الواجهة:      React 18 + TypeScript + Vite (SPA)
التطبيق:      Capacitor 6 → WebView يفتح نفس الـSPA
الخادم:       Python 3 stdlib (http.server + sqlite3)
البروتوكول:   REST + JSON
قاعدة البيانات: SQLite (WAL) على الخادم فقط
```

## ⚠️ قاعدة حاسمة
```
❌ لا قاعدة بيانات محلية على الموبايل كمصدر أساسي
✅ الخادم مصدر الحقيقة — الموبايل يعرض فقط
✅ IndexedDB كـcache للعرض دون اتصال (ليس مصدرًا)
```

**السبب**: لو الموبايل عدّل محليًا، من يحدد الأصح عند التعارض؟ هذا يفتح أبوابًا من الأخطاء المحاسبية.

---

# 2️⃣ كيف يعمل التزامن — الفكرة الذكية

## ❌ الطريقة الساذجة (لا تستخدمها)

```js
setInterval(() => fetch('/api/invoices'), 5000);
```
**المشاكل**:
- يسحب كل الفواتير كل 5 ثوانٍ → بطء + استهلاك باقة
- على 50 فاتورة و30 صنف → مئات الكيلوبايتات كل مرة

## ✅ الطريقة الصحيحة: بصمة تغيير (Change Fingerprint)

بدل سحب البيانات — **اسأل سؤالًا صغيرًا**:

```
الطلب:   GET /api/changes?v=<البصمة_السابقة>
الرد:    {"version": "a120|i7|p45|...", "changed": true}
الحجم:   ~150 بايت
```

## كيف تُبنى البصمة في الخادم

```python
def compute_version(conn):
    parts = []
    # 1) آخر حركة في سجل المراجعة (باستثناء الدخول/الخروج)
    row = conn.execute(
        "SELECT COALESCE(MAX(id),0) FROM audit_log "
        "WHERE action NOT IN ('login','logout')"
    ).fetchone()
    parts.append("a%d" % row[0])

    # 2) عدد السجلات في كل جدول مهم
    for t in ("invoices","purchases","vouchers","payments",
              "stock_movements","products","customers","suppliers"):
        c = conn.execute("SELECT COUNT(*) FROM %s" % t).fetchone()[0]
        parts.append("%s%d" % (t[0], c))

    # 3) آخر تعديل — يكشف التعديلات التي لا تغيّر العدد
    for t, col in (("invoices","updated_at"), ("purchases","updated_at"),
                   ("vouchers","created_at"), ("vouchers","cancelled_at")):
        m = conn.execute("SELECT COALESCE(MAX(%s),'') FROM %s" % (col, t)).fetchone()[0]
        parts.append(str(m or "").replace("-","").replace(":","").replace(" ",""))

    m = conn.execute("SELECT COALESCE(MAX(created_at),'') FROM payments").fetchone()[0]
    parts.append(str(m or "").replace("-","").replace(":","").replace(" ",""))

    return "|".join(parts)
```

**لماذا الثلاثة معًا؟**
| المكوّن | يكتشف |
|---|---|
| `MAX(audit_log.id)` | أي عملية (إنشاء/تعديل/إلغاء) |
| `COUNT(*)` | الإضافة والحذف |
| `MAX(updated_at)` | **تعديل** سجل بلا تغيير في العدد |

⚠️ **لكل جدول قابل للتعديل: عمود `updated_at`** — بدونه التعديلات تصبح غير مرئية.

## النقاط المهمة
```
✅ الخادم يخزّن البصمة السابقة في audit_log أو جدول خاص
✅ تغيير كلمة مرور مستخدم لا يعيد تحميل شاشة الفواتير
   → استثنِ 'login'/'logout' من بصمة audit_log
```

---

# 3️⃣ المزامنة في الواجهة (React)

```ts
/** فترة الفحص: 15 ثانية */
const POLL_MS = 15000;

function RefreshProvider({ children }) {
  const versionRef = useRef<string>('');          // آخر بصمة معروفة
  const listenersRef = useRef<Set<() => void>>(new Set());
  const pendingRef = useRef<string | null>(null); // تغيير مؤجّل
  const pauseCountRef = useRef(0);

  /** هل المستخدم مشغول بشيء لا يجوز مقاطعته؟ */
  const userBusy = () => {
    if (document.hidden) return true;                          // التبويب مخفي
    if (document.body.classList.contains('printing-doc')) return true;
    if (document.querySelector('.print-overlay')) return true; // معاينة طباعة

    const el = document.activeElement as HTMLElement | null;
    if (el && ['INPUT','TEXTAREA','SELECT'].includes(el.tagName)) return true;
    if (el?.isContentEditable) return true;

    const sel = window.getSelection();                          // سحب نص
    if (sel && sel.type === 'Range' && String(sel).length > 0) return true;

    return false;
  };

  const emit = () => listenersRef.current.forEach(fn => { try { fn(); } catch {} });

  const check = async () => {
    if (!getToken()) return;              // غير مسجّل
    if (pauseCountRef.current > 0) return; // محمي بـguard
    if (inFlightRef.current) return;       // طلب سابق جارٍ

    // تغيير مؤجّل من جهاز آخر — نطبّقه أول ما المستخدم يفرغ
    if (pendingRef.current) {
      if (userBusy()) return;
      versionRef.current = pendingRef.current;
      pendingRef.current = null;
      emit();
      return;
    }

    if (userBusy()) return;

    const r = await api.get('/api/changes', { v: versionRef.current });
    const server = String(r.version || '');

    if (!versionRef.current) {
      versionRef.current = server;        // أول اتصال: تبنّى بلا إعادة تحميل
    } else if (r.changed && server !== versionRef.current) {
      if (userBusy()) pendingRef.current = server;  // أجّل
      else { versionRef.current = server; emit(); }
    }
  };

  useEffect(() => {
    check();
    const id = setInterval(check, POLL_MS);

    // فحص فوري عند الأحداث
    const onVis = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onVis);

    return () => { clearInterval(id); /* إزالة المستمعين */ };
  }, []);
}

/** في كل صفحة — تسجيل إعادة تحميل */
export function useAutoRefresh(load: () => void) {
  const fnRef = useRef(load);
  fnRef.current = load;
  useEffect(() => onRefresh(() => fnRef.current()), [onRefresh]);
}
```

## في الصفحة

```tsx
export default function Invoices() {
  const [rows, setRows] = useState([]);

  const load = useCallback(async () => {
    const r = await api.get('/api/invoices');
    setRows(r.invoices);
  }, []);

  useEffect(() => { load(); }, [load]);
  useAutoRefresh(load);          // ← السطر السحري

  return <Table rows={rows} />;
}
```

---

# 4️⃣ احترام المستخدم — ⚠️ لا تتجاهل هذا القسم

**أخطر خطأ**: التحديث يقفز تحت يد المستخدم فيمسح ما كتبه.

## القواعد الإلزامية

| الحالة | السلوك |
|---|---|
| يكتب في حقل إدخال | **لا تحدّث** — أجّل |
| معاينة طباعة مفتوحة | **لا تحدّث** |
| نافذة منبثقة مفتوحة | **لا تحدّث** |
| التبويب في الخلفية | **لا تحدّث** |
| يسحب/يحدّد نصًا | **لا تحدّث** |
| **هو نفسه** حفظ | لا تُعد تحميل ما فعله |
| بعد ما يفرغ | طبّق التغيير المؤجّل |

## منع التحديث الذاتي

```ts
// كل عملية كتابة ناجحة من هذا الجهاز تُسجّل بصمة الخادم الجديدة فورًا
setMutationHandler(() => {
  api.get('/api/changes', { v: '' })
     .then(r => versionRef.current = String(r.version));
});
```
**بدون السطر ده**: المستخدم يحفظ → يُعاد تحميل الشاشة → وميض مزعج.

## حماية العمليات الطويلة

```tsx
export function useRefreshGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    pause();          // إيقاف التحديث
    return resume;    // إعادة عند الإغلاق
  }, [active]);
}

// الاستخدام: أثناء حفظ فاتورة
useRefreshGuard(saving);
```

## مؤشر بصري
```
اعرض نقطة صغيرة «جارٍ الفحص» — حتى يطمئن المستخدم أن النظام حيّ
```

---

# 5️⃣ الأحداث اللحظية (اختياري — للسرعة القصوى)

الـpolling كل 15 ثانية **يكفي 95% من الحالات**. لو أردت **فوريًا**:

## Server-Sent Events — الأبسط

```python
# الخادم
if path == "/api/stream":
    self.send_response(200)
    self.send_header("Content-Type", "text/event-stream")
    self.send_header("Cache-Control", "no-cache")
    self.end_headers()

    last = compute_version(conn)
    while True:
        time.sleep(3)
        cur = compute_version(conn)
        if cur != last:
            self.wfile.write(("data: %s\n\n" % cur).encode())
            self.wfile.flush()
            last = cur
```

```ts
// الواجهة
const es = new EventSource('/api/stream');
es.onmessage = (e) => { versionRef.current = e.data; emit(); };
```

⚠️ **قيود مهمة**:
- `http.server` **متزامن** — كل اتصال SSE يحجز thread. مع 5 مستخدمين فقط؛ لا يصلح لـ100
- الاتصال قد ينقطع — أضف إعادة المحاولة تلقائيًا
- **احتياطي**: ابقِ الـpolling شغّالًا كل 60 ثانية كشبكة أمان

## WebSocket
أفضل تقنيًا لكن يحتاج مكتبة (`websockets`) ويزيد التعقيد.

## 🔔 الإشعارات (Firebase) — للحالات دي فقط
```
✅ مناسبة: تنبيه الموبايل والتطبيق **مغلق**
❌ غير ضرورية: التطبيق مفتوح (الـpolling يكفي)
```
لو اردت: Firebase Cloud Messaging + `firebase_messaging` — لكن **لا تجعلها أساس التزامن** لأنها غير موثوقة 100%.

---

# 6️⃣ التطبيق (Capacitor) — نقاط حرجة

## الإعداد
```ts
// capacitor.config.ts
const config: CapacitorConfig = {
  appId: 'com.company.app',
  appName: 'اسم التطبيق',
  webDir: 'dist',
  server: {
    androidScheme: 'https',   // إلزامي
    cleartext: true,
    allowNavigation: ['*.onrender.com', '*.sandbox.novita.ai'],
  },
  android: { allowMixedContent: true },
};
```

## ⚠️ نقطة حرجة ١: رابط الخادم
```
التطبيق لا يعرف domain الموقع — يجب تضمين الرابط في البناء
```
```env
# .env.production
VITE_DEFAULT_SERVER=https://your-server.com
```
```ts
// قراءة الرابط مع fallback
export function getServerUrl(): string {
  return localStorage.getItem('SERVER_KEY')?.replace(/\/+$/,'') || DEFAULT_SERVER;
}
```
⚠️ **تحقق بـcurl قبل البناء**: رابط ناقص حرفًا = شاشة بيضاء.

## ⚠️ نقطة حرجة ٢: شاشة إعداد الخادم
أضف في الإعدادات (للتطبيق فقط):
```
[ اختبار الاتصال ]  → GET /api/health مع مهلة 12 ثانية
[ حفظ ]             → يعيد التحميل
[ استعادة الافتراضي ]
```
**السبب**: لو تغيّر domain الخادم، المستخدم يصلحه من التطبيق بلا APK جديد.

## ⚠️ نقطة حرجة ٣: الجلسة
```
التوكن يُخزَّن في localStorage — يدوم بين الفتحات
✅ لا تنتهي الجلسة مع كل فتح → المستخدم لا يعيد الدخول كل مرة
```

---

# 7️⃣ العمل دون اتصال — الطبقة الثالثة

```
1. Service Worker يخزّن الواجهة (app shell)
2. IndexedDB يخزّن **آخر بيانات** كل شاشة للعرض فقط
3. العمليات تُحفظ في طابور (queue) بمعرّف فريد client_id
4. عند عودة الشبكة → إرسال الطابور بالترتيب
5. شريط حالة: «متصل / دون اتصال — 3 عمليات معلّقة»
```

## منع التكرار (Idempotency) — إلزامي

```sql
CREATE TABLE idempotency (
  client_id TEXT PRIMARY KEY,
  response  TEXT,
  created_at TEXT
);
```

```python
# في كل طلب كتابة
cid = body.get("client_id")
if cid:
    hit = conn.execute("SELECT response FROM idempotency WHERE client_id=?", (cid,)).fetchone()
    if hit:
        return json.loads(hit[0])   # نفس الرد — بلا تنفيذ جديد
# ... نفّذ العملية ...
conn.execute("INSERT INTO idempotency VALUES (?,?,?)", (cid, json.dumps(result), now))
```

**بدونها**: ضعف الشبكة → المستخدم يضغط مرتين → **فاتورتان**. أو الطابور يُرسَل مرتين بعد انقطاع.

## ⚠️ التعارض بين كلمتين

| الخيار | متى تستخدمه |
|---|---|
| **الخادم يفوز دائمًا** | ✅ الافتراضي — أبسط وأأمن محاسبيًا |
| Last-write-wins | مقبول لبيانات غير حرجة |
| Conflict resolution كامل | للتطبيقات التعاونية — معقّد، لا تبدأ به |

**للنظام المحاسبي**: الخادم يفوز. لو حصل تعارض، أعرض للمستخدم رسالة واضحة.

---

# 8️⃣ الآثار المترتبة — ما يجب أن يدعمه الخادم

```
□ GET  /api/changes?v=<بصمة>       ← التزامن (الأهم)
□ GET  /api/health                 ← فحص الاتصال من التطبيق
□ عمود updated_at في كل جدول قابل للتعديل
□ audit_log يستثني login/logout من البصمة
□ idempotency لكل طلب كتابة
□ CORS: Access-Control-Allow-Origin
□ معالجة OPTIONS (preflight)
```

## CORS

```python
self.send_header("Access-Control-Allow-Origin", "*")
self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
if method == "OPTIONS":
    self.send_response(204); self.end_headers(); return
```

⚠️ **بدون OPTIONS**: كل طلب من التطبيق يرجع خطأ CORS، ويظهر كـ«لا يوجد اتصال».

---

# 9️⃣ الاختبار — كيف تثبت أنه يعمل

## اختبار يدوي (الأهم)

```bash
# 1) افتح الموقع على اللابتوب — سجّل دخول
# 2) افتح التطبيق/نافذة أخرى على الموبايل — سجّل دخول
# 3) على اللابتوب: أنشئ فاتورة جديدة → احفظ
# 4) على الموبايل: راقب الشاشة (بلا أي لمس)
```

**النتيجة المطلوبة**:
```
خلال ≤ 15 ثانية → الفاتورة تظهر تلقائيًا
```

## اختبار التحديث الذاتي
```
أنشئ فاتورة من الموبايل نفسه → هل تُعاد الشاشة وتومض؟ ❌ لا يجب
```

## اختبار عدم المقاطعة
```
1. على اللابتوب: ابدأ كتابة فاتورة (لا تحفظ)
2. على الموبايل: أنشئ فاتورة
3. على اللابتوب: هل مُسح ما كتبته؟ ❌ لا يجب
4. أكمل الكتابة → احفظ → بعدها يظهر تحديث الموبايل
```

## اختبار انقطاع الشبكة
```
1. أفصل الشبكة على الموبايل
2. أنشئ فاتورة → تُحفظ في الطابور + يظهر «عملية معلّقة»
3. أعِد الشبكة
4. هل رُفعت مرة واحدة فقط؟ ✅ (تحقق من عدد الفواتير في الخادم)
```

## اختبار الصلاحيات
```
سجّل بحساب 'sales' على الموبايل
أنشئ سند صرف من اللابتوب
هل يظهر في الموبايل؟ ❌ لا (لأن sales لا يملك صلاحية vouchers)
```

---

# 🔟 الفخاخ — كل واحدة منها حصلت فعلًا

## ❌ فخ ١: نسيان `updated_at`
```
تعديل فاتورة موجودة → العدد لم يتغير → البصمة لم تتغير → لا تحديث
```
**الحل**: بصمة تشمل `MAX(updated_at)` لكل جدول.

## ❌ فخ ٢: البصمة تتغير بلا سبب
```
max(created_at) في payments = NULL في البداية → البصمة تتأرجح
```
**الحل**: `COALESCE(...,'')` في كل استعلام بصمة.

## ❌ فخ ٣: كل تبويب يعمل polling
```
3 تبويبات مفتوحة × كل 15 ثانية = 3 أضعاف الطلبات
```
**الحل**: `inFlightRef` يمنع التزامن، وشارك البصمة عبر `BroadcastChannel`.

## ❌ فخ ٤: التحديث يقطع الكتابة
```
المستخدم يكتب ملاحظة الفاتورة → قفزة → فقد النص
```
**الحل**: فحص `document.activeElement` + تأجيل.

## ❌ فخ ٥: polling يعمل بلا تسجيل دخول
```
قبل تسجيل الدخول: 401 كل 15 ثانية → سجل مليء بالأخطاء
```
**الحل**: `if (!getToken()) return;`

## ❌ فخ ٦: نسيان CORS OPTIONS
```
كل طلبات التطبيق تفشل، ويظهر «لا خادم» — مع أن الموقع يعمل
```
**الحل**: رد `204` على كل OPTIONS.

## ❌ فخ ٧: رابط خادم ناقص حرفًا
```
https://xxx-abc.novita.ai     ← ناقص .sandbox
curl → 000 → التطبيق لا يفتح
```
**الحل**: `curl -I <الرابط>` قبل كل بناء.

## ❌ فخ ٨: الاعتماد على الإشعارات للتزامن
```
Firebase FCM قد تتأخر أو تُحجب → البيانات لا تظهر
```
**الحل**: الـpolling هو الأساس، الإشعارات مكمّل اختياري.

## ❌ فخ ٩: polling كل ثانية
```
بطارية الموبايل تنفد + باقة الإنترنت تستهلك
```
**الحل**: 15 ثانية كافية جدًا. للفوري استخدم SSE.

## ❌ فخ ١٠: خادم متزامن مع طلبات كثيرة
```
http.server متزامن — polling من عدة مستخدمين قد يبطئ الخادم
```
**الحل**: `ThreadingHTTPServer` (موجود في stdlib).

---

# 1️⃣1️⃣ جدول القرارات السريع

| السؤال | الجواب |
|---|---|
| نسختان من الكود؟ | ❌ **واحد فقط** — WebView |
| قاعدة بيانات على الموبايل؟ | ❌ عرض فقط — cache |
| فترة الفحص؟ | **15 ثانية** |
| حجم طلب الفحص؟ | ~150 بايت |
| التزامن اللحظي؟ | SSE اختياري |
| وقت التعارض؟ | **الخادم يفوز** |
| الإشعارات؟ | اختيارية — للتطبيق المغلق |
| منع التكرار؟ | **client_id + idempotency** |
| تعديل سجل موجود؟ | يحتاج `updated_at` في البصمة |

---

# 1️⃣2️⃣ خطة التنفيذ المطلوبة

```
المرحلة ١: الخادم
  □ ThreadingHTTPServer
  □ updated_at في كل جدول قابل للتعديل
  □ GET /api/changes?v=
  □ GET /api/health
  □ CORS + OPTIONS
  □ idempotency

المرحلة ٢: الواجهة
  □ RefreshProvider (15 ثانية)
  □ useAutoRefresh(fn) في كل صفحة
  □ useRefreshGuard(active)
  □ setMutationHandler (منع التحديث الذاتي)
  □ شريط اتصال

المرحلة ٣: التطبيق
  □ Capacitor + .env.production
  □ شاشة إعداد الخادم (اختبار/حفظ/استعادة)
  □ curl يتحقق من الرابط قبل البناء

المرحلة ٤: الدون اتصال
  □ Service Worker + IndexedDB
  □ طابور عمليات + client_id
  □ إعادة إرسال عند العودة

المرحلة ٥: الاختبار
  □ الاختبار الخمسة في القسم 9
  □ توثيق النتائج الفعلية
```

---

# 1️⃣3️⃣ أسلوب العمل المطلوب

```
1. ابدأ بخطة مكتوبة — قبل أي كود
2. اعرض الخطة عليّ للموافقة
3. نفّذ مرحلة مرحلة — كل مرحلة تعمل بذاتها
4. اختبر **قبل** أن تعلن النجاح
5. لا تدّعِ اختبارًا لم تجرِه
6. لو فشل شيء: اشرح السبب الحقيقي
7. كن صريحًا فيما لا تستطيع فعله
```

---

# 🔑 الجواب المختصر على سؤالك

> «لو أحد دخل فاتورة من الموقع على اللابتوب — تكون موجودة عندي بالتطبيق؟»

## ✅ نعم — بالطريقة دي:

```
١. الموقع والتطبيق = نفس الكود + نفس الخادم + نفس قاعدة البيانات
٢. التطبيق يسأل الخادم سؤالًا صغيرًا كل 15 ثانية:
      "هل تغيّر شيء؟"  (~150 بايت)
٣. رد الخادم: لا → لا شيء يحدث
٤. رد الخادم: نعم → الواجهة تُعيد جلب البيانات
٥. الفاتورة تظهر تلقائيًا — بلا زر، بلا لمس
```

**خلاصة الثلاثة أسطر**:
```
🏗️  بنية واحدة (SPA + WebView)
🔄  سؤال صغير دوري (لا سحب كامل)
🧠  بصمة تشمل: العدد + آخر تعديل + آخر إجراء
```

**ابدأ بعرض الخطة — ولا تكتب أي كود قبل موافقتي.**
