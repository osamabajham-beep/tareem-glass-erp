"""خادم واجهة برمجة تطبيقات نظام تريم لإدارة ورشة الزجاج.

يعتمد على المكتبة القياسية فقط (http.server + sqlite3).
كل عمليات الكتابة المالية تتم داخل معاملة واحدة (transaction).
"""
import json
import os
import re
import sys
import traceback
from datetime import datetime, date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from db import (  # noqa: E402
    DB_PATH, DATA_DIR, connect, init_db, now_str, today_str, r2, r4,
    hash_password, verify_password, get_setting, set_setting, all_settings,
    consume_number, next_number, sync_sequence, audit, rows_to_dicts,
)
import accounts as acc  # noqa: E402
import backup as bk  # noqa: E402
from migrate import migrate_from_json  # noqa: E402

WEB_DIST = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "dist")
# مجلد تنزيل ملف الـAPK (بديل احتياطي لو لم يكن الملف داخل dist)
APK_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dist_apk")

ROLES = {"admin", "accountant", "sales", "inventory"}
PERMS = {
    "admin": {"*"},
    "accountant": {"dashboard", "invoices", "customers", "suppliers", "purchases", "inventory",
                   "vouchers", "statements", "reports", "settings_view"},
    "sales": {"dashboard", "invoices", "customers", "statements_view"},
    "inventory": {"dashboard", "inventory", "purchases", "suppliers", "products"},
}


class ApiError(Exception):
    def __init__(self, message, status=400, details=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.details = details


def fnum(v, default=0.0):
    if v is None or v == "":
        return default
    try:
        return float(v)
    except Exception:
        raise ApiError("قيمة رقمية غير صحيحة: %s" % v)


def fdate(v, default=None):
    if not v:
        return default
    m = re.match(r"^(\d{4}-\d{2}-\d{2})", str(v))
    if m:
        return m.group(1)
    raise ApiError("تاريخ غير صحيح: %s" % v)


def fint(v, default=None):
    if v is None or v == "":
        return default
    try:
        return int(v)
    except Exception:
        raise ApiError("قيمة غير صحيحة: %s" % v)


class Handler(BaseHTTPRequestHandler):
    server_version = "TareemERP/1.0"
    protocol_version = "HTTP/1.1"

    # ------------------------------------------------------------ utilities
    def log_message(self, fmt, *args):
        pass

    def _send(self, status, payload=None, content_type="application/json; charset=utf-8", raw=None,
              extra_headers=None):
        body = raw if raw is not None else json.dumps(
            payload, ensure_ascii=False, default=str).encode("utf-8")
        if raw is None and not isinstance(body, bytes):
            body = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-User")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for _k, _v in extra_headers.items():
                self.send_header(_k, _v)
        self.end_headers()
        try:
            self.wfile.write(body)
        except BrokenPipeError:
            pass

    def _json_body_safe(self):
        """يقرأ البيان مرة واحدة ويُخزّنه، لأن _dispatch قد يحتاجه أيضاً."""
        cached = getattr(self, "_body_cache", None)
        if cached is not None:
            return cached
        length = int(self.headers.get("Content-Length") or 0)
        if length == 0:
            self._body_cache = {}
            return {}
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ApiError("صيغة JSON غير صحيحة")
        self._body_cache = parsed if isinstance(parsed, dict) else {}
        return self._body_cache

    def _json_body(self):
        return self._json_body_safe()

    def _user(self):
        auth = self.headers.get("Authorization") or ""
        if auth.startswith("Bearer "):
            token = auth[7:].strip()
            conn = connect()
            try:
                row = conn.execute(
                    "SELECT s.token,u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?",
                    (token,),
                ).fetchone()
                if not row:
                    raise ApiError("الجلسة منتهية، يرجى تسجيل الدخول", 401)
                conn.execute("UPDATE sessions SET last_seen=? WHERE token=?", (now_str(), token))
                return dict(row)
            finally:
                conn.close()
        raise ApiError("يجب تسجيل الدخول", 401)

    def _require(self, user, perm):
        role = user.get("role")
        perms = PERMS.get(role, set())
        if "*" in perms or perm in perms:
            return
        raise ApiError("لا تملك صلاحية تنفيذ هذه العملية", 403)

    def do_OPTIONS(self):
        self._send(204, {})

    # ------------------------------------------------------------ routing
    def do_GET(self):
        self._route("GET")

    def do_POST(self):
        self._route("POST")

    def do_PUT(self):
        self._route("PUT")

    def do_DELETE(self):
        self._route("DELETE")

    def _route(self, method):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        self.query = {k: v[0] for k, v in parse_qs(parsed.query).items()}
        try:
            if path.startswith("/api/"):
                self._api(method, path[5:])
                return
            self._serve_static(path)
        except ApiError as e:
            self._send(e.status, {"error": e.message, "details": e.details})
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            self._send(500, {"error": "خطأ في الخادم: %s" % e})

    def _serve_static(self, path):
        if not os.path.isdir(WEB_DIST):
            self._send(200, {"message": "الخادم يعمل، لكن مجلد الواجهة dist غير موجود. شغّل npm run build."})
            return
        rel = path.lstrip("/")

        # أي مسار بامتداد ملف (مثل tareem-glass-erp.apk) لا يُحوَّل إلى index.html
        # حتى لا يستلم المستخدم صفحة HTML بدلًا من الملف المطلوب.
        wants_file = bool(os.path.splitext(rel)[1])

        if rel == "" or not os.path.exists(os.path.join(WEB_DIST, rel)):
            if wants_file:
                # ربما الملف في مجلد التنزيلات المنفصل
                alt = os.path.join(APK_DIR, os.path.basename(rel))
                if os.path.isfile(alt):
                    self._send_file(alt, os.path.basename(rel))
                    return
                self._send(404, {"error": "الملف غير موجود"})
                return
            rel = "index.html"
        full = os.path.join(WEB_DIST, rel)
        if os.path.isdir(full):
            full = os.path.join(WEB_DIST, "index.html")
        self._send_file(full, os.path.basename(full))

    def _send_file(self, full, name=""):
        ctype = {
            ".html": "text/html; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".webp": "image/webp",
            ".woff2": "font/woff2",
            ".woff": "font/woff",
            ".ico": "image/x-icon",
            ".apk": "application/vnd.android.package-archive",
            ".pdf": "application/pdf",
            ".txt": "text/plain; charset=utf-8",
        }.get(os.path.splitext(full)[1].lower(), "application/octet-stream")
        try:
            with open(full, "rb") as f:
                data = f.read()
            extra = {}
            if full.lower().endswith(".apk"):
                # المتصفح ينزّله كملف لا يعرضه كنص
                extra["Content-Disposition"] = 'attachment; filename="%s"' % (name or "app.apk")
                extra["Cache-Control"] = "no-cache"
            self._send(200, raw=data, content_type=ctype, extra_headers=extra)
        except FileNotFoundError:
            self._send(404, {"error": "not found"})

    def _api(self, method, route):
        route = route.rstrip("/")
        parts = route.split("/") if route else []
        head = parts[0] if parts else ""

        # ------------------------------------------------ public
        if head == "health":
            self._send(200, {"ok": True, "time": now_str()})
            return
        if head == "auth" and len(parts) > 1 and parts[1] == "login" and method == "POST":
            self._login()
            return

        user = self._user()

        if head == "auth" and len(parts) > 1 and parts[1] == "me":
            self._send(200, {"user": {k: user[k] for k in ("id", "username", "full_name", "role")},
                             "permissions": sorted(PERMS.get(user["role"], set()))})
            return
        if head == "auth" and len(parts) > 1 and parts[1] == "logout":
            conn = connect()
            try:
                auth = (self.headers.get("Authorization") or "")[7:].strip()
                conn.execute("DELETE FROM sessions WHERE token=?", (auth,))
            finally:
                conn.close()
            self._send(200, {"ok": True})
            return

        # ------------------------------------------------ منع التكرار
        # الأجهزة التي تعمل دون اتصال ترسل client_id فريداً مع كل عملية.
        # إذا وصلت العملية مرتين (ضاع الرد الأول) نُرجع نفس الرد بلا تنفيذ جديد.
        cid = ""
        if method in ("POST", "PUT", "DELETE"):
            try:
                peek = self._json_body_safe()
                cid = str(peek.get("client_id") or "").strip()
            except Exception:
                cid = ""
            if cid:
                conn0 = connect()
                try:
                    row = conn0.execute(
                        "SELECT response FROM idempotency WHERE client_id=?", (cid,)
                    ).fetchone()
                finally:
                    conn0.close()
                if row and row["response"]:
                    try:
                        self._send(200, json.loads(row["response"]))
                    except Exception:
                        self._send(200, {"ok": True, "duplicate": True})
                    return
            self._body_cache = peek

        conn = connect()
        try:
            conn.execute("BEGIN")
            result = self._dispatch(method, head, parts, user, conn)
            if cid and result is not None:
                try:
                    conn.execute(
                        "INSERT OR REPLACE INTO idempotency(client_id, endpoint, response, created_at)"
                        " VALUES(?,?,?,?)",
                        (cid, route, json.dumps(result, ensure_ascii=False, default=str), now_str()),
                    )
                except Exception:
                    pass
            conn.execute("COMMIT")
            if result is not None:
                self._send(200, result)
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    # ------------------------------------------------ auth
    def _login(self):
        body = self._json_body()
        username = (body.get("username") or "").strip()
        password = body.get("password") or ""
        conn = connect()
        try:
            row = conn.execute("SELECT * FROM users WHERE username=? AND active=1", (username,)).fetchone()
            if not row or not verify_password(password, row["password_hash"]):
                raise ApiError("اسم المستخدم أو كلمة المرور غير صحيحة", 401)
            import secrets
            token = secrets.token_urlsafe(32)
            conn.execute("BEGIN")
            conn.execute(
                "INSERT INTO sessions(token,user_id,created_at,last_seen) VALUES(?,?,?,?)",
                (token, row["id"], now_str(), now_str()),
            )
            audit(conn, username, "login", "user", row["id"])
            conn.execute("COMMIT")
            self._send(200, {
                "token": token,
                "user": {"id": row["id"], "username": row["username"],
                         "full_name": row["full_name"], "role": row["role"]},
                "permissions": sorted(PERMS.get(row["role"], set())),
            })
        finally:
            conn.close()

    # ------------------------------------------------ dispatch
    def _dispatch(self, method, head, parts, user, conn):
        sub = parts[1] if len(parts) > 1 else ""
        ident = parts[2] if len(parts) > 2 else None
        # دعم المسارات من نوع /invoices/12 حيث يكون المعرّف في الموضع الثاني
        if ident is None and sub.isdigit():
            ident = sub

        if head == "settings":
            if method == "GET":
                self._require(user, "settings_view")
                return {"settings": all_settings(conn)}
            if method in ("POST", "PUT"):
                self._require(user, "*")
                body = self._json_body()
                for k, v in body.items():
                    set_setting(conn, k, v)
                audit(conn, user["username"], "update", "settings", "", body)
                return {"ok": True, "settings": all_settings(conn)}

        if head == "dashboard" and method == "GET":
            self._require(user, "dashboard")
            return acc.dashboard(conn, self.query.get("from"), self.query.get("to"))

        # ---------------------------------------------------- كشف التغييرات
        # تُستخدم للتحديث الذكي بين الأجهزة: الواجهة تسأل "هل تغيّر شيء؟"
        if head == "changes" and method == "GET":
            return self._changes()

        # ---------------------------------------------------- النسخ الاحتياطي
        if head == "backups":
            return self._backups(method, sub, ident, user, conn)

        if head == "users":
            return self._users(method, sub, ident, user, conn)

        if head == "categories":
            return self._simple_table(method, sub, ident, user, conn, "categories", "products")
        if head == "units":
            return self._simple_table(method, sub, ident, user, conn, "units", "products")

        if head == "products":
            return self._products(method, sub, ident, user, conn)
        if head == "customers":
            return self._parties(method, sub, ident, user, conn, "customers")
        if head == "suppliers":
            return self._parties(method, sub, ident, user, conn, "suppliers")
        if head == "invoices":
            return self._invoices(method, sub, ident, user, conn)
        if head == "purchases":
            return self._purchases(method, sub, ident, user, conn)
        if head == "vouchers":
            return self._vouchers(method, sub, ident, user, conn)
        if head == "inventory":
            return self._inventory(method, sub, ident, user, conn)
        if head == "statements":
            return self._statements(method, sub, ident, user, conn)
        if head == "reports":
            return self._reports(method, sub, ident, user, conn)
        if head == "migrate":
            return self._migrate(method, sub, user, conn)
        if head == "search" and method == "GET":
            return self._global_search(user, conn)
        if head == "audit" and method == "GET":
            self._require(user, "*")
            rows = conn.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT 200").fetchall()
            return {"items": rows_to_dicts(rows)}

        raise ApiError("المسار غير موجود: %s" % ("/" + head), 404)

    # ------------------------------------------------ users
    # ------------------------------------------------ كشف التغييرات
    def _changes(self):
        """بصمة رقمية لحالة البيانات — تُستخدم للتحديث الذكي بين الأجهزة.

        البصمة = مجموعة عدّادات وأزمنة قصيرة تُقرأ بسرعة:
          - أعلى معرّف في سجل التدقيق (مع تجاهل تسجيل الدخول)
          - عدد السجلات في الجداول المؤثرة
          - آخر تعديل في الفواتير/المشتريات/السندات/الدفعات

        لا تُعيد أي بيانات أعمال، فقط بصمة صغيرة (بضع مئات البايت)،
        فإن تساوت مع بصمة العميل فلا حاجة لأي تحميل.
        """
        since = (self.query.get("v") or "").strip()
        conn = connect()
        try:
            parts = []

            row = conn.execute(
                "SELECT COALESCE(MAX(id),0) m FROM audit_log WHERE action NOT IN ('login','logout')"
            ).fetchone()
            parts.append("a%d" % int(row["m"]))

            for table in ("invoices", "purchases", "vouchers", "payments",
                          "stock_movements", "products", "customers", "suppliers"):
                r = conn.execute("SELECT COUNT(*) c FROM %s" % table).fetchone()
                parts.append("%s%d" % (table[0], int(r["c"])))

            for table, col in (("invoices", "updated_at"), ("purchases", "updated_at"),
                               ("vouchers", "created_at"), ("vouchers", "cancelled_at")):
                r = conn.execute(
                    "SELECT COALESCE(MAX(%s),'') m FROM %s" % (col, table)
                ).fetchone()
                parts.append(str(r["m"] or "").replace("-", "").replace(":", "").replace(" ", ""))

            r = conn.execute("SELECT COALESCE(MAX(created_at),'') m FROM payments").fetchone()
            parts.append(str(r["m"] or "").replace("-", "").replace(":", "").replace(" ", ""))

            version = "|".join(parts)
            changed = bool(since) and since != version
            return {
                "version": version,
                "changed": changed,
                "server_time": now_str(),
            }
        finally:
            conn.close()

    def _users(self, method, sub, ident, user, conn):
        self._require(user, "*")
        if method == "GET":
            rows = conn.execute("SELECT id,username,full_name,role,active,created_at FROM users").fetchall()
            return {"items": rows_to_dicts(rows)}
        body = self._json_body()
        if method == "POST":
            if not body.get("username") or not body.get("password"):
                raise ApiError("اسم المستخدم وكلمة المرور مطلوبان")
            try:
                conn.execute(
                    "INSERT INTO users(username,full_name,role,password_hash,active,created_at) VALUES(?,?,?,?,1,?)",
                    (body["username"].strip(), body.get("full_name", ""), body.get("role", "sales"),
                     hash_password(body["password"]), now_str()),
                )
            except Exception:
                raise ApiError("اسم المستخدم مستخدم مسبقاً")
            audit(conn, user["username"], "create", "user", body.get("username"))
            return {"ok": True}
        if method == "PUT" and ident:
            if body.get("password"):
                conn.execute("UPDATE users SET password_hash=? WHERE id=?",
                             (hash_password(body["password"]), ident))
            conn.execute(
                "UPDATE users SET full_name=COALESCE(?,full_name), role=COALESCE(?,role), "
                "active=COALESCE(?,active) WHERE id=?",
                (body.get("full_name"), body.get("role"),
                 (1 if body.get("active") else 0) if "active" in body else None, ident),
            )
            audit(conn, user["username"], "update", "user", ident, body)
            return {"ok": True}
        if method == "DELETE" and ident:
            if int(ident) == int(user["id"]):
                raise ApiError("لا يمكنك حذف حسابك الحالي")
            conn.execute("UPDATE users SET active=0 WHERE id=?", (ident,))
            return {"ok": True}
        raise ApiError("عملية غير مدعومة", 405)

    # ------------------------------------------------ simple tables
    def _simple_table(self, method, sub, ident, user, conn, table, used_by):
        if method == "GET":
            rows = conn.execute(f"SELECT * FROM {table} ORDER BY id").fetchall()
            return {"items": rows_to_dicts(rows)}
        self._require(user, {"admin": "*", "inventory": "inventory", "accountant": "settings_view"})
        body = self._json_body()
        if method == "POST":
            name = (body.get("name") or "").strip()
            if not name:
                raise ApiError("الاسم مطلوب")
            try:
                if table == "categories":
                    conn.execute("INSERT INTO categories(name) VALUES(?)", (name,))
                else:
                    conn.execute("INSERT INTO units(name) VALUES(?)", (name,))
            except Exception:
                raise ApiError("الاسم مسجل مسبقاً")
            return {"ok": True}
        if method == "PUT" and ident:
            name = (body.get("name") or "").strip()
            conn.execute(f"UPDATE {table} SET name=? WHERE id=?", (name, ident))
            return {"ok": True}
        if method == "DELETE" and ident:
            conn.execute(f"DELETE FROM {table} WHERE id=?", (ident,))
            return {"ok": True}
        raise ApiError("عملية غير مدعومة", 405)

    # ------------------------------------------------ products
    def _products(self, method, sub, ident, user, conn):
        if method == "GET":
            self._require(user, "products" if user["role"] == "inventory" else "inventory")
            q = self.query.get("q")
            sql = "SELECT * FROM products"
            args = []
            if q:
                sql += " WHERE code LIKE ? OR name LIKE ? OR category LIKE ?"
                args = [f"%{q}%"] * 3
            sql += " ORDER BY code"
            rows = rows_to_dicts(conn.execute(sql, args).fetchall())
            stock = acc.stock_map(conn)
            for p in rows:
                q0 = stock.get(p["id"], 0)
                p["stock"] = r4(q0)
                ba = p["box_area"] or 0
                p["boxes_eq"] = r4(q0 / ba) if ba else 0
                p["stock_value"] = r2(q0 * (p["cost_price"] or 0))
                p["status_label"] = acc.stock_status(conn, p, q0)
            return {"items": rows}
        self._require(user, {"*": "*"})
        body = self._json_body()
        fields = ["code", "name", "category", "unit", "method", "sale_price", "cost_price",
                  "box_linked", "sheets_per_box", "board_length", "board_width", "box_area",
                  "min_stock", "notes", "active"]
        if method == "POST":
            code = (body.get("code") or "").strip()
            name = (body.get("name") or "").strip()
            if not code or not name:
                raise ApiError("كود المنتج واسمه مطلوبان")
            try:
                conn.execute(
                    "INSERT INTO products(code,name,category,unit,method,sale_price,cost_price,box_linked,"
                    "sheets_per_box,board_length,board_width,box_area,min_stock,notes,active,created_at) "
                    "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (code, name, body.get("category"), body.get("unit", "م²"), body.get("method", "AREA"),
                     fnum(body.get("sale_price")), fnum(body.get("cost_price")),
                     1 if body.get("box_linked") else 0, fnum(body.get("sheets_per_box"), None),
                     fnum(body.get("board_length"), None), fnum(body.get("board_width"), None),
                     fnum(body.get("box_area"), None), fnum(body.get("min_stock")),
                     body.get("notes"), 1 if body.get("active", True) else 0, now_str()),
                )
            except Exception:
                raise ApiError("كود المنتج مستخدم مسبقاً")
            audit(conn, user["username"], "create", "product", code)
            return {"ok": True}
        if method == "PUT" and ident:
            sets = []
            args = []
            for f in fields:
                if f in body:
                    v = body[f]
                    if f in ("sale_price", "cost_price", "min_stock"):
                        v = fnum(v)
                    elif f in ("sheets_per_box", "board_length", "board_width", "box_area"):
                        v = fnum(v, None)
                    elif f in ("box_linked", "active"):
                        v = 1 if v else 0
                    sets.append(f"{f}=?")
                    args.append(v)
            if sets:
                args.append(ident)
                conn.execute(f"UPDATE products SET {', '.join(sets)} WHERE id=?", args)
            audit(conn, user["username"], "update", "product", ident, body)
            return {"ok": True}
        if method == "DELETE" and ident:
            used = conn.execute("SELECT COUNT(*) c FROM invoice_items WHERE product_id=?", (ident,)).fetchone()["c"]
            if used:
                conn.execute("UPDATE products SET active=0 WHERE id=?", (ident,))
                return {"ok": True, "deactivated": True,
                        "message": "المنتج مستخدم في فواتير، تم إيقافه بدلاً من حذفه"}
            conn.execute("DELETE FROM stock_movements WHERE product_id=?", (ident,))
            conn.execute("DELETE FROM products WHERE id=?", (ident,))
            return {"ok": True}
        raise ApiError("عملية غير مدعومة", 405)

    # ------------------------------------------------ customers / suppliers
    def _parties(self, method, sub, ident, user, conn, table):
        party = "customer" if table == "customers" else "supplier"
        if method == "GET":
            self._require(user, "customers" if party == "customer" else "suppliers")
            if ident and sub == ident:
                pass
            items = (acc.customers_with_balances(conn, self.query.get("q"))
                     if party == "customer" else acc.suppliers_with_balances(conn, self.query.get("q")))
            return {"items": items}
        self._require(user, {"*": "*", "accountant": "*", "sales": "customers" if party == "customer" else "x"})
        body = self._json_body()
        if method == "POST":
            name = (body.get("name") or "").strip()
            if not name:
                raise ApiError("اسم الطرف مطلوب")
            kind = "customer" if party == "customer" else "supplier"
            pre = "C" if party == "customer" else "S"
            code = (body.get("code") or "").strip()
            if not code:
                nxt = conn.execute(f"SELECT COALESCE(MAX(id),0)+1 n FROM {table}").fetchone()["n"]
                code = f"{pre}{str(nxt).zfill(5)}"
            try:
                conn.execute(
                    f"INSERT INTO {table}(code,name,phone,address,notes,opening_balance,active,created_at) "
                    "VALUES(?,?,?,?,?,?,1,?)",
                    (code, name, body.get("phone"), body.get("address"), body.get("notes"),
                     fnum(body.get("opening_balance")), now_str()),
                )
            except Exception:
                raise ApiError("كود الطرف مستخدم مسبقاً")
            audit(conn, user["username"], "create", kind, code)
            return {"ok": True, "code": code}
        if method == "PUT" and ident:
            for f in ("name", "phone", "address", "notes", "opening_balance", "active", "code"):
                if f in body:
                    v = body[f]
                    if f == "opening_balance":
                        v = fnum(v)
                    if f == "active":
                        v = 1 if v else 0
                    conn.execute(f"UPDATE {table} SET {f}=? WHERE id=?", (v, ident))
            audit(conn, user["username"], "update", party, ident, body)
            return {"ok": True}
        if method == "DELETE" and ident:
            ref = ("invoices" if party == "customer" else "purchases")
            col = "customer_id" if party == "customer" else "supplier_id"
            used = conn.execute(f"SELECT COUNT(*) c FROM {ref} WHERE {col}=?", (ident,)).fetchone()["c"]
            if used:
                conn.execute(f"UPDATE {table} SET active=0 WHERE id=?", (ident,))
                return {"ok": True, "deactivated": True,
                        "message": "الطرف لديه حركات مسجلة، تم إيقافه بدلاً من حذفه"}
            conn.execute(f"DELETE FROM payments WHERE party_type=? AND party_id=?", (party, ident))
            conn.execute(f"DELETE FROM {table} WHERE id=?", (ident,))
            return {"ok": True}
        raise ApiError("عملية غير مدعومة", 405)

    # ------------------------------------------------ invoices
    def _invoices(self, method, sub, ident, user, conn):
        self._require(user, "invoices")
        if method == "GET":
            if sub == "next-no":
                return {"number": next_number(conn, "invoice", get_setting(conn, "InvPrefix", "INV-"),
                                              get_setting(conn, "InvDigits", "5"))}
            if ident and sub == ident:
                return self._invoice_detail(conn, ident)
            return self._invoice_list(conn)
        if method == "POST":
            body = self._json_body()
            return self._invoice_save(conn, user, body, None)
        if method == "PUT" and ident:
            body = self._json_body()
            return self._invoice_save(conn, user, body, int(ident))
        if method == "DELETE" and ident:
            self._require(user, {"*": "*"})
            inv = conn.execute("SELECT * FROM invoices WHERE id=?", (ident,)).fetchone()
            if not inv:
                raise ApiError("الفاتورة غير موجودة")
            conn.execute("UPDATE invoices SET status='cancelled', updated_at=? WHERE id=?", (now_str(), ident))
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) SELECT ?,?,product_id,code,'إلغاء فاتورة',SUM(qty),'invoice',?,?,?,? "
                "FROM invoice_items WHERE invoice_id=? GROUP BY product_id",
                (today_str(), datetime.now().strftime("%H:%M:%S"), inv["inv_no"],
                 "إلغاء الفاتورة وعكس أثر المخزون", user["username"], now_str(), ident),
            )
            # إلغاء استلامات الفاتورة (عكس الأثر المالي دون حذف السجل)
            conn.execute("UPDATE payments SET status='cancelled' WHERE invoice_id=? AND status='active'", (ident,))
            audit(conn, user["username"], "cancel", "invoice", inv["inv_no"])
            return {"ok": True}
        raise ApiError("عملية غير مدعومة", 405)

    def _invoice_list(self, conn):
        q = self.query
        sql = "SELECT * FROM invoices WHERE 1=1"
        args = []
        if q.get("from"):
            sql += " AND inv_date >= ?"
            args.append(fdate(q["from"]))
        if q.get("to"):
            sql += " AND inv_date <= ?"
            args.append(fdate(q["to"]))
        if q.get("customer_id"):
            sql += " AND customer_id = ?"
            args.append(fint(q["customer_id"]))
        if q.get("status"):
            sql += " AND status = ?"
            args.append(q["status"])
        if q.get("q"):
            sql += " AND (inv_no LIKE ? OR cust_name LIKE ? OR phone LIKE ?)"
            args += [f"%{q['q']}%"] * 3
        sql += " ORDER BY inv_date DESC, id DESC"
        limit = fint(q.get("limit"), 300)
        sql += f" LIMIT {limit}"
        rows = rows_to_dicts(conn.execute(sql, args).fetchall())
        for inv in rows:
            rec = conn.execute(
                "SELECT COALESCE(SUM(amount),0) a FROM payments WHERE invoice_id=? AND direction='in' "
                "AND status='active'", (inv["id"],)).fetchone()["a"]
            inv["received"] = r2(rec)
            inv["remaining"] = r2((inv["net"] or 0) - rec)
            inv["pay_status"] = acc.invoice_payment_status(conn, inv["net"], rec)
        return {"items": rows}

    def _invoice_detail(self, conn, ident):
        inv = conn.execute("SELECT * FROM invoices WHERE id=?", (ident,)).fetchone()
        if not inv:
            raise ApiError("الفاتورة غير موجودة", 404)
        d = dict(inv)
        d["items"] = rows_to_dicts(
            conn.execute("SELECT * FROM invoice_items WHERE invoice_id=? ORDER BY line", (ident,)).fetchall())
        rec = conn.execute(
            "SELECT COALESCE(SUM(amount),0) a FROM payments WHERE invoice_id=? AND direction='in' "
            "AND status='active'", (ident,)).fetchone()["a"]
        d["received"] = r2(rec)
        d["remaining"] = r2((d["net"] or 0) - rec)
        d["pay_status"] = acc.invoice_payment_status(conn, d["net"], rec)
        d["payments"] = rows_to_dicts(
            conn.execute(
                "SELECT p.*, v.voucher_no FROM payments p LEFT JOIN vouchers v ON v.id=p.voucher_id "
                "WHERE p.invoice_id=? AND p.status='active' ORDER BY p.id", (ident,)).fetchall())
        return {"invoice": d}

    def _invoice_save(self, conn, user, body, inv_id):
        items = body.get("items") or []
        if not items:
            raise ApiError("يجب إضافة صنف واحد على الأقل للفاتورة")
        inv_date = fdate(body.get("inv_date"), today_str())
        discount = r2(fnum(body.get("discount")))
        allow_neg = get_setting(conn, "AllowNegativeStock", "لا").strip() in ("نعم", "yes", "true", "1")
        stock = acc.stock_map(conn)

        # تجميع الكميات المطلوبة لكل منتج للتحقق من المخزون
        need = {}
        cleaned = []
        for i, it in enumerate(items, 1):
            pid = fint(it.get("product_id"))
            prod = conn.execute("SELECT * FROM products WHERE id=?", (pid,)).fetchone() if pid else None
            if not prod:
                raise ApiError(f"الصنف رقم {i}: المنتج غير موجود")
            method = it.get("method") or prod["method"] or "AREA"
            length = fnum(it.get("length"), None)
            width = fnum(it.get("width"), None)
            pieces = fnum(it.get("pieces"), None)
            if method == "AREA":
                if not length or not width:
                    raise ApiError(f"الصنف رقم {i}: الطول والعرض مطلوبان")
                qty = r4(length * width * (pieces or 1))
            else:
                qty = r4(fnum(it.get("qty")))
            if qty <= 0:
                raise ApiError(f"الصنف رقم {i}: الكمية يجب أن تكون أكبر من صفر")
            price = fnum(it.get("price"), prod["sale_price"] or 0)
            total = r2(qty * price)
            cleaned.append({
                "line": i, "product_id": prod["id"], "code": prod["code"],
                "product_name": prod["name"], "unit": prod["unit"], "method": method,
                "length": length, "width": width, "pieces": pieces, "qty": qty,
                "price": r2(price), "line_total": total,
            })
            look = conn.execute("SELECT * FROM products WHERE id=?", (prod["id"],)).fetchone()
            if (look["unit"] or "") in ("م²", "م2") or method == "AREA":
                need[prod["id"]] = need.get(prod["id"], 0) + qty

        if inv_id:
            old = conn.execute(
                "SELECT COALESCE(SUM(qty),0) q FROM invoice_items WHERE invoice_id=? AND method='AREA' "
                "AND product_id IN (SELECT id FROM products WHERE unit LIKE 'م%')", (inv_id,)).fetchone()["q"]
            # المخزون المتاح = الحالي + الكميات القديمة للفاتورة (لأنها ستُعاد)
            for r in conn.execute(
                    "SELECT ii.product_id, SUM(ii.qty) q FROM invoice_items ii JOIN products p ON p.id=ii.product_id "
                    "WHERE ii.invoice_id=? GROUP BY ii.product_id", (inv_id,)):
                stock[r["product_id"]] = r4(stock.get(r["product_id"], 0) + (r["q"] or 0))

        if not allow_neg:
            for pid, qty in need.items():
                avail = stock.get(pid, 0)
                if qty - avail > 0.0001:
                    p = conn.execute("SELECT code,name FROM products WHERE id=?", (pid,)).fetchone()
                    raise ApiError(
                        f"المخزون غير كافٍ للمنتج {p['code']} - {p['name']}: المتاح {avail:.3f} والمطلوب {qty:.3f}")

        subtotal = r2(sum(c["line_total"] for c in cleaned))
        if discount > subtotal:
            raise ApiError("الخصم لا يمكن أن يتجاوز إجمالي الفاتورة")
        net = r2(subtotal - discount)

        cust_name = (body.get("cust_name") or "").strip()
        if not cust_name:
            raise ApiError("اسم العميل مطلوب")
        cust_id = fint(body.get("customer_id"))
        if not cust_id:
            existing = conn.execute("SELECT id FROM customers WHERE name=?", (cust_name,)).fetchone()
            if existing:
                cust_id = existing["id"]
            else:
                nxt = conn.execute("SELECT COALESCE(MAX(id),0)+1 n FROM customers").fetchone()["n"]
                code = f"C{str(nxt).zfill(5)}"
                cur = conn.execute(
                    "INSERT INTO customers(code,name,phone,address,notes,opening_balance,active,created_at) "
                    "VALUES(?,?,?,?,?,0,1,?)",
                    (code, cust_name, body.get("phone"), body.get("address"), "أُنشئ تلقائياً من فاتورة", now_str()))
                cust_id = cur.lastrowid

        if inv_id:
            old = conn.execute("SELECT * FROM invoices WHERE id=?", (inv_id,)).fetchone()
            if not old:
                raise ApiError("الفاتورة غير موجودة", 404)
            if old["status"] == "cancelled":
                raise ApiError("لا يمكن تعديل فاتورة ملغاة")
            # عكس حركات المخزون السابقة بشكل صريح قبل إعادة الإدخال
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) SELECT ?,?,product_id,code,'تعديل فاتورة',SUM(qty),'invoice',?,?,?,? "
                "FROM invoice_items WHERE invoice_id=? GROUP BY product_id",
                (today_str(), datetime.now().strftime("%H:%M:%S"), old["inv_no"],
                 "عكس بنود الفاتورة قبل التعديل", user["username"], now_str(), inv_id))
            conn.execute("DELETE FROM invoice_items WHERE invoice_id=?", (inv_id,))
            conn.execute(
                "UPDATE invoices SET inv_date=?, customer_id=?, cust_name=?, phone=?, address=?, discount=?, "
                "subtotal=?, net=?, notes=?, updated_at=? WHERE id=?",
                (inv_date, cust_id, cust_name, body.get("phone"), body.get("address"), discount,
                 subtotal, net, body.get("notes"), now_str(), inv_id))
            inv_no = old["inv_no"]
        else:
            inv_no = consume_number(conn, "invoice", get_setting(conn, "InvPrefix", "INV-"),
                                    get_setting(conn, "InvDigits", "5"))
            cur = conn.execute(
                "INSERT INTO invoices(inv_no,inv_date,inv_time,customer_id,cust_name,phone,address,subtotal,"
                "discount,net,status,notes,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'active',?,?,?)",
                (inv_no, inv_date, datetime.now().strftime("%H:%M:%S"), cust_id, cust_name, body.get("phone"),
                 body.get("address"), subtotal, discount, net, body.get("notes"), user["username"], now_str()))
            inv_id = cur.lastrowid

        for c in cleaned:
            conn.execute(
                "INSERT INTO invoice_items(invoice_id,line,product_id,code,product_name,unit,method,length,width,"
                "pieces,qty,price,line_total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (inv_id, c["line"], c["product_id"], c["code"], c["product_name"], c["unit"], c["method"],
                 c["length"], c["width"], c["pieces"], c["qty"], c["price"], c["line_total"]))
        for pid, qty in need.items():
            p = conn.execute("SELECT code FROM products WHERE id=?", (pid,)).fetchone()
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                (inv_date, datetime.now().strftime("%H:%M:%S"), pid, p["code"], "بيع", -qty, "invoice",
                 inv_no, None, user["username"], now_str()))

        # الدفعة المقدمة المرتبطة بالفاتورة (إن وجدت)
        paid = r2(fnum(body.get("paid_amount")))
        if paid > 0:
            if paid > net + 0.01:
                raise ApiError("المبلغ المدفوع أكبر من صافي الفاتورة")
            method_pay = body.get("payment_method") or "نقدي"
            conn.execute(
                "INSERT INTO payments(pay_date,pay_time,direction,amount,method,party_type,party_id,party_name,"
                "invoice_id,source,notes,status,created_by,created_at) VALUES(?,?,'in',?,?,'customer',?,?,?,?,?,"
                "'active',?,?)",
                (inv_date, datetime.now().strftime("%H:%M:%S"), paid, method_pay, cust_id, cust_name,
                 inv_id, "invoice", "دفعة على الفاتورة " + inv_no, user["username"], now_str()))

        acc.refresh_invoice(conn, inv_id)
        audit(conn, user["username"], "save", "invoice", inv_no,
              {"net": net, "items": len(cleaned), "paid": paid})
        detail = self._invoice_detail(conn, inv_id)["invoice"]
        return {"ok": True, "invoice": detail}

    # ------------------------------------------------ purchases
    def _purchases(self, method, sub, ident, user, conn):
        self._require(user, "purchases")
        if method == "GET":
            if sub == "next-no":
                return {"number": next_number(conn, "purchase", get_setting(conn, "PurPrefix", "PUR-"),
                                              get_setting(conn, "PurDigits", "5"))}
            if ident and sub == ident:
                pur = conn.execute("SELECT * FROM purchases WHERE id=?", (ident,)).fetchone()
                if not pur:
                    raise ApiError("المشتريات غير موجودة", 404)
                d = dict(pur)
                d["items"] = rows_to_dicts(conn.execute(
                    "SELECT * FROM purchase_items WHERE purchase_id=? ORDER BY line", (ident,)).fetchall())
                d["paid"] = r2(conn.execute(
                    "SELECT COALESCE(SUM(amount),0) a FROM payments WHERE purchase_id=? AND status='active'",
                    (ident,)).fetchone()["a"])
                d["remaining"] = r2((d["total"] or 0) - d["paid"])
                return {"purchase": d}
            sql = ("SELECT p.*, COALESCE((SELECT SUM(amount) FROM payments x WHERE x.purchase_id=p.id "
                   "AND x.status='active'),0) paid FROM purchases p WHERE 1=1")
            args = []
            if self.query.get("from"):
                sql += " AND p.pur_date >= ?"
                args.append(fdate(self.query["from"]))
            if self.query.get("to"):
                sql += " AND p.pur_date <= ?"
                args.append(fdate(self.query["to"]))
            if self.query.get("supplier_id"):
                sql += " AND p.supplier_id = ?"
                args.append(fint(self.query["supplier_id"]))
            sql += " ORDER BY p.pur_date DESC, p.id DESC LIMIT 300"
            items = rows_to_dicts(conn.execute(sql, args).fetchall())
            for x in items:
                x["remaining"] = r2((x["total"] or 0) - (x["paid"] or 0))
            return {"items": items}
        body = self._json_body()
        items = body.get("items") or []
        if not items:
            raise ApiError("يجب إضافة صنف واحد على الأقل")
        pur_date = fdate(body.get("pur_date"), today_str())
        supp_name = (body.get("supp_name") or "").strip()
        if not supp_name:
            raise ApiError("اسم المورد مطلوب")
        supp_id = fint(body.get("supplier_id"))
        if not supp_id:
            ex = conn.execute("SELECT id FROM suppliers WHERE name=?", (supp_name,)).fetchone()
            if ex:
                supp_id = ex["id"]
            else:
                nxt = conn.execute("SELECT COALESCE(MAX(id),0)+1 n FROM suppliers").fetchone()["n"]
                cur = conn.execute(
                    "INSERT INTO suppliers(code,name,phone,address,notes,opening_balance,active,created_at) "
                    "VALUES(?,?,?,?,?,0,1,?)",
                    (f"S{str(nxt).zfill(5)}", supp_name, body.get("supp_phone"), None,
                     "أُنشئ تلقائياً من عملية شراء", now_str()))
                supp_id = cur.lastrowid

        cleaned = []
        for i, it in enumerate(items, 1):
            pid = fint(it.get("product_id"))
            prod = conn.execute("SELECT * FROM products WHERE id=?", (pid,)).fetchone() if pid else None
            if not prod:
                raise ApiError(f"الصنف رقم {i}: المنتج غير موجود")
            boxes = fnum(it.get("boxes"), None)
            box_area = fnum(it.get("box_area"), prod["box_area"])
            qty = fnum(it.get("qty"), None)
            if qty is None:
                if boxes is not None and box_area:
                    qty = r4(boxes * box_area)
                else:
                    raise ApiError(f"الصنف رقم {i}: أدخل الكمية أو عدد الصناديق مع مساحة الصندوق")
            if qty <= 0:
                raise ApiError(f"الصنف رقم {i}: الكمية يجب أن تكون أكبر من صفر")
            cost = fnum(it.get("cost"), prod["cost_price"] or 0)
            cleaned.append({"line": i, "product_id": prod["id"], "code": prod["code"],
                            "product_name": prod["name"], "boxes": boxes, "box_area": box_area,
                            "qty": r4(qty), "cost": r2(cost), "line_total": r2(qty * cost)})
        total = r2(sum(c["line_total"] for c in cleaned))

        if ident:
            old = conn.execute("SELECT * FROM purchases WHERE id=?", (ident,)).fetchone()
            if not old:
                raise ApiError("المشتريات غير موجودة", 404)
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) SELECT ?,?,product_id,code,'تعديل مشتريات',-SUM(qty),'purchase',?,?,?,? "
                "FROM purchase_items WHERE purchase_id=? GROUP BY product_id",
                (today_str(), datetime.now().strftime("%H:%M:%S"), old["pur_no"],
                 "عكس بنود المشتريات قبل التعديل", user["username"], now_str(), ident))
            conn.execute("DELETE FROM purchase_items WHERE purchase_id=?", (ident,))
            conn.execute(
                "UPDATE purchases SET pur_date=?, supplier_id=?, supp_name=?, total=?, notes=?, updated_at=? "
                "WHERE id=?",
                (pur_date, supp_id, supp_name, total, body.get("notes"), now_str(), ident))
            pur_no = old["pur_no"]
        else:
            pur_no = consume_number(conn, "purchase", get_setting(conn, "PurPrefix", "PUR-"),
                                    get_setting(conn, "PurDigits", "5"))
            cur = conn.execute(
                "INSERT INTO purchases(pur_no,pur_date,supplier_id,supp_name,total,status,notes,created_by,"
                "created_at) VALUES(?,?,?,?,?,'active',?,?,?)",
                (pur_no, pur_date, supp_id, supp_name, total, body.get("notes"), user["username"], now_str()))
            ident = cur.lastrowid

        for c in cleaned:
            conn.execute(
                "INSERT INTO purchase_items(purchase_id,line,product_id,code,product_name,boxes,box_area,qty,cost,"
                "line_total) VALUES(?,?,?,?,?,?,?,?,?,?)",
                (ident, c["line"], c["product_id"], c["code"], c["product_name"], c["boxes"], c["box_area"],
                 c["qty"], c["cost"], c["line_total"]))
            p = conn.execute("SELECT code FROM products WHERE id=?", (c["product_id"],)).fetchone()
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) VALUES(?,?,?,?,'شراء',?,?,?,?,?,?)",
                (pur_date, datetime.now().strftime("%H:%M:%S"), c["product_id"], p["code"], c["qty"],
                 "purchase", pur_no,
                 (f"عدد الصناديق: {c['boxes']} × {c['box_area']} م²" if c["boxes"] else None),
                 user["username"], now_str()))
            # تحديث سعر التكلفة بمتوسط مرجح
            st = acc.product_stock(conn, c["product_id"])
            if st > 0 and c["qty"] > 0:
                avg = (st * (0 or 0))
            conn.execute("UPDATE products SET cost_price=? WHERE id=? AND ? > 0",
                         (r2(c["cost"]), c["product_id"], c["cost"]))

        paid = r2(fnum(body.get("paid_amount")))
        if paid > 0:
            if paid > total + 0.01:
                raise ApiError("المبلغ المدفوع أكبر من إجمالي المشتريات")
            conn.execute(
                "INSERT INTO payments(pay_date,pay_time,direction,amount,method,party_type,party_id,party_name,"
                "purchase_id,source,notes,status,created_by,created_at) VALUES(?,?,'out',?,?,'supplier',?,?,?,?,?,"
                "'active',?,?)",
                (pur_date, datetime.now().strftime("%H:%M:%S"), paid, body.get("payment_method") or "نقدي",
                 supp_id, supp_name, ident, "purchase", "دفعة على المشتريات " + pur_no,
                 user["username"], now_str()))
        audit(conn, user["username"], "save", "purchase", pur_no, {"total": total})
        return {"ok": True, "pur_no": pur_no, "total": total}

    # ------------------------------------------------ vouchers
    def _vouchers(self, method, sub, ident, user, conn):
        self._require(user, "vouchers")
        if method == "GET":
            if sub == "next-no":
                vtype = self.query.get("type", "receipt")
                pre = get_setting(conn, "RcpPrefix", "RCV-") if vtype == "receipt" else get_setting(conn, "PayPrefix", "PAY-")
                kind = "receipt" if vtype == "receipt" else "payment"
                return {"number": next_number(conn, "receipt" if vtype == "receipt" else "payment", pre, "5")}
            if ident and sub == ident:
                v = conn.execute("SELECT * FROM vouchers WHERE id=?", (ident,)).fetchone()
                if not v:
                    raise ApiError("السند غير موجود", 404)
                d = dict(v)
                d["allocations"] = rows_to_dicts(conn.execute(
                    "SELECT * FROM voucher_allocations WHERE voucher_id=?", (ident,)).fetchall())
                return {"voucher": d}
            sql = "SELECT * FROM vouchers WHERE 1=1"
            args = []
            if self.query.get("type"):
                sql += " AND vtype=?"
                args.append(self.query["type"])
            if self.query.get("from"):
                sql += " AND v_date >= ?"
                args.append(fdate(self.query["from"]))
            if self.query.get("to"):
                sql += " AND v_date <= ?"
                args.append(fdate(self.query["to"]))
            if self.query.get("party_id"):
                sql += " AND party_id=?"
                args.append(fint(self.query["party_id"]))
            if self.query.get("q"):
                sql += " AND (voucher_no LIKE ? OR party_name LIKE ? OR description LIKE ?)"
                args += [f"%{self.query['q']}%"] * 3
            sql += " ORDER BY v_date DESC, id DESC LIMIT 300"
            items = rows_to_dicts(conn.execute(sql, args).fetchall())
            for v in items:
                v["allocations"] = rows_to_dicts(conn.execute(
                    "SELECT * FROM voucher_allocations WHERE voucher_id=?", (v["id"],)).fetchall())
            return {"items": items}
        if method == "POST":
            body = self._json_body()
            return self._voucher_save(conn, user, body)
        if method == "PUT" and ident:
            body = self._json_body()
            if body.get("action") == "cancel":
                v = conn.execute("SELECT * FROM vouchers WHERE id=?", (ident,)).fetchone()
                if not v:
                    raise ApiError("السند غير موجود", 404)
                if v["status"] == "cancelled":
                    raise ApiError("السند ملغى مسبقاً")
                conn.execute(
                    "UPDATE vouchers SET status='cancelled', cancelled_at=?, cancel_reason=? WHERE id=?",
                    (now_str(), body.get("reason"), ident))
                conn.execute("UPDATE payments SET status='cancelled' WHERE voucher_id=? AND status='active'",
                             (ident,))
                audit(conn, user["username"], "cancel", "voucher", v["voucher_no"], body)
                return {"ok": True}
            raise ApiError("عملية غير مدعومة", 405)
        raise ApiError("عملية غير مدعومة", 405)

    def _voucher_save(self, conn, user, body):
        vtype = body.get("vtype")
        if vtype not in ("receipt", "payment"):
            raise ApiError("نوع السند غير صحيح")
        amount = r2(fnum(body.get("amount")))
        if amount <= 0:
            raise ApiError("مبلغ السند يجب أن يكون أكبر من صفر")
        v_date = fdate(body.get("v_date"), today_str())
        party_type = body.get("party_type") or ("customer" if vtype == "receipt" else "supplier")
        party_name = (body.get("party_name") or "").strip()
        party_id = fint(body.get("party_id"))
        expense_category = body.get("expense_category")
        if party_type in ("customer", "supplier"):
            table = "customers" if party_type == "customer" else "suppliers"
            if party_id:
                row = conn.execute(f"SELECT id,name FROM {table} WHERE id=?", (party_id,)).fetchone()
                if not row:
                    raise ApiError("الطرف غير موجود")
                party_name = row["name"]
            elif party_name:
                row = conn.execute(f"SELECT id,name FROM {table} WHERE name=?", (party_name,)).fetchone()
                if row:
                    party_id = row["id"]
                    party_name = row["name"]
                else:
                    nxt = conn.execute(f"SELECT COALESCE(MAX(id),0)+1 n FROM {table}").fetchone()["n"]
                    code = ("C" if party_type == "customer" else "S") + str(nxt).zfill(5)
                    cur = conn.execute(
                        f"INSERT INTO {table}(code,name,phone,address,notes,opening_balance,active,created_at) "
                        "VALUES(?,?,?,?,?,0,1,?)",
                        (code, party_name, body.get("party_phone"), None,
                         "أُنشئ تلقائياً من سند", now_str()))
                    party_id = cur.lastrowid
            else:
                raise ApiError("يجب تحديد الطرف (الاسم أو الاختيار من القائمة)")
        else:
            if not party_name:
                raise ApiError("يجب إدخال اسم المستفيد/البند")
            party_id = None

        allocs = body.get("allocations") or []
        alloc_total = r2(sum(fnum(a.get("amount")) for a in allocs))
        if alloc_total - amount > 0.01:
            raise ApiError(f"إجمالي التخصيصات ({alloc_total}) يتجاوز مبلغ السند ({amount})")

        # التحقق من أرصدة الفواتير المتبقية
        for a in allocs:
            amt = r2(fnum(a.get("amount")))
            if amt <= 0:
                continue
            inv_id = fint(a.get("target_id"))
            if vtype == "receipt":
                inv = conn.execute("SELECT * FROM invoices WHERE id=?", (inv_id,)).fetchone()
                if not inv:
                    raise ApiError("فاتورة غير موجودة في التخصيص")
                if inv["status"] != "active":
                    raise ApiError(f"الفاتورة {inv['inv_no']} ملغاة ولا يمكن التخصيص لها")
                if party_id and inv["customer_id"] != party_id:
                    raise ApiError(f"الفاتورة {inv['inv_no']} لا تنتمي لهذا العميل")
                rec = acc.invoice_received(conn, inv_id)
                remaining = r2((inv["net"] or 0) - rec)
                if amt - remaining > 0.01:
                    raise ApiError(
                        f"مبلغ التخصيص ({amt}) أكبر من المتبقي على الفاتورة {inv['inv_no']} ({remaining})")

        pre = get_setting(conn, "RcpPrefix", "RCV-") if vtype == "receipt" else get_setting(conn, "PayPrefix", "PAY-")
        vno = consume_number(conn, "receipt" if vtype == "receipt" else "payment", pre, "5")
        cur = conn.execute(
            "INSERT INTO vouchers(voucher_no,vtype,v_date,v_time,party_type,party_id,party_name,expense_category,"
            "amount,method,ref,description,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?)",
            (vno, vtype, v_date, datetime.now().strftime("%H:%M:%S"), party_type, party_id, party_name,
             expense_category, amount, body.get("method") or "نقدي", body.get("ref"), body.get("description"),
             user["username"], now_str()))
        vid = cur.lastrowid

        direction = "in" if vtype == "receipt" else "out"
        for a in allocs:
            amt = r2(fnum(a.get("amount")))
            if amt <= 0:
                continue
            target_type = a.get("target_type") or ("invoice" if vtype == "receipt" else "purchase")
            target_id = fint(a.get("target_id"))
            target_no = a.get("target_no")
            if target_type == "invoice":
                inv = conn.execute("SELECT inv_no FROM invoices WHERE id=?", (target_id,)).fetchone()
                target_no = inv["inv_no"] if inv else target_no
            elif target_type == "purchase":
                pur = conn.execute("SELECT pur_no FROM purchases WHERE id=?", (target_id,)).fetchone()
                target_no = pur["pur_no"] if pur else target_no
            conn.execute(
                "INSERT INTO voucher_allocations(voucher_id,target_type,target_id,target_no,amount) "
                "VALUES(?,?,?,?,?)", (vid, target_type, target_id, target_no, amt))
            conn.execute(
                "INSERT INTO payments(pay_date,pay_time,direction,amount,method,party_type,party_id,party_name,"
                "invoice_id,purchase_id,voucher_id,source,notes,status,created_by,created_at) "
                "VALUES(?,?,?,?,?,?,?,?,?,?,?,'voucher',?, 'active',?,?)",
                (v_date, datetime.now().strftime("%H:%M:%S"), direction, amt, body.get("method") or "نقدي",
                 party_type, party_id, party_name,
                 target_id if target_type == "invoice" else None,
                 target_id if target_type == "purchase" else None,
                 vid, f"سند {vno}", user["username"], now_str()))

        unalloc = r2(amount - alloc_total)
        if unalloc > 0.004:
            conn.execute(
                "INSERT INTO payments(pay_date,pay_time,direction,amount,method,party_type,party_id,party_name,"
                "voucher_id,source,notes,status,created_by,created_at) "
                "VALUES(?,?,?,?,?,?,?,?,?,'voucher',?, 'active',?,?)",
                (v_date, datetime.now().strftime("%H:%M:%S"), direction, unalloc, body.get("method") or "نقدي",
                 party_type, party_id, party_name, vid, f"سند {vno} — دفعة على الحساب",
                 user["username"], now_str()))
        audit(conn, user["username"], "create", "voucher", vno,
              {"type": vtype, "amount": amount, "allocs": len(allocs)})
        return {"ok": True, "voucher_no": vno, "id": vid}

    # ------------------------------------------------ inventory
    def _inventory(self, method, sub, ident, user, conn):
        self._require(user, "inventory")
        if method == "GET":
            if sub == "moves":
                sql = ("SELECT m.*, p.name product_name, p.unit FROM stock_movements m "
                       "LEFT JOIN products p ON p.id=m.product_id WHERE 1=1")
                args = []
                if self.query.get("product_id"):
                    sql += " AND m.product_id=?"
                    args.append(fint(self.query["product_id"]))
                if self.query.get("from"):
                    sql += " AND m.move_date >= ?"
                    args.append(fdate(self.query["from"]))
                if self.query.get("to"):
                    sql += " AND m.move_date <= ?"
                    args.append(fdate(self.query["to"]))
                if self.query.get("type"):
                    sql += " AND m.type = ?"
                    args.append(self.query["type"])
                sql += " ORDER BY m.move_date DESC, m.id DESC LIMIT 500"
                return {"items": rows_to_dicts(conn.execute(sql, args).fetchall())}
            stock = acc.stock_map(conn)
            rows = rows_to_dicts(conn.execute("SELECT * FROM products ORDER BY code").fetchall())
            out = []
            for p in rows:
                q = stock.get(p["id"], 0)
                ba = p["box_area"] or 0
                out.append({
                    "id": p["id"], "code": p["code"], "name": p["name"], "category": p["category"],
                    "unit": p["unit"], "stock": r4(q), "box_area": ba,
                    "boxes_eq": r4(q / ba) if ba else 0, "min_stock": p["min_stock"],
                    "cost_price": p["cost_price"], "stock_value": r2(q * (p["cost_price"] or 0)),
                    "status_label": acc.stock_status(conn, p, q),
                })
            return {"items": out,
                    "totals": {"value": r2(sum(x["stock_value"] for x in out)),
                               "count": len(out)}}
        # ---------- جرد سريع: ترحيل فروقات الجرد الفعلي دفعة واحدة
        if method == "POST" and sub == "stocktake":
            return self._stocktake(conn, user)
        if method == "POST":
            body = self._json_body()
            pid = fint(body.get("product_id"))
            prod = conn.execute("SELECT * FROM products WHERE id=?", (pid,)).fetchone()
            if not prod:
                raise ApiError("المنتج غير موجود")
            mtype = body.get("type") or "رصيد افتتاحي"
            boxes = fnum(body.get("boxes"), None)
            qty = fnum(body.get("qty"), None)
            box_area = fnum(body.get("box_area"), prod["box_area"])
            if qty is None:
                if boxes is not None and box_area:
                    qty = boxes * box_area
                else:
                    raise ApiError("أدخل الكمية بالمتر المربع أو عدد الصناديق")
            if mtype in ("نقص تسوية", "تالف") and qty > 0:
                qty = -qty
            if qty == 0:
                raise ApiError("الكمية يجب أن تكون مختلفة عن صفر")
            if qty < 0 and not (get_setting(conn, "AllowNegativeStock", "لا") in ("نعم", "1", "true")):
                cur_stock = acc.product_stock(conn, pid)
                if cur_stock + qty < -0.0001:
                    raise ApiError(f"المخزون غير كافٍ. المتاح {cur_stock:.3f} م²")
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) VALUES(?,?,?,?,?,?,'manual',?,?,?,?)",
                (fdate(body.get("move_date"), today_str()), datetime.now().strftime("%H:%M:%S"), pid,
                 prod["code"], mtype, r4(qty), body.get("ref") or "ADJ",
                 (f"عدد الصناديق: {boxes}" if boxes is not None else body.get("notes")),
                 user["username"], now_str()))
            audit(conn, user["username"], "stock", "product", prod["code"], {"qty": qty, "type": mtype})
            return {"ok": True, "new_stock": acc.product_stock(conn, pid)}
        raise ApiError("عملية غير مدعومة", 405)

    # ------------------------------------------------ جرد سريع (تصفير/تسوية جماعية)
    def _stocktake(self, conn, user):
        """ترحيل فروقات الجرد الفعلي لعدة منتجات دفعة واحدة داخل معاملة واحدة.
        لكل منتج: الفرق = الفعلي - الرصيد الحالي، ويُسجَّل كحركة «نقص تسوية» أو «إضافة تسوية».
        كل حركة تُسجَّل مستقلة في stock_movements مع مرجع JRD — لا يُحذف أي سجل قديم."""
        body = self._json_body()
        rows = body.get("items") or []
        if not isinstance(rows, list) or not rows:
            raise ApiError("لا توجد أصناف للجرد")
        move_date = fdate(body.get("move_date"), today_str())
        ref_no = (body.get("ref") or "JRD").strip()[:20] or "JRD"
        note = (body.get("notes") or "").strip()[:200]
        allow_neg = get_setting(conn, "AllowNegativeStock", "لا") in ("نعم", "1", "true")
        stock = acc.stock_map(conn)
        moved, skipped, errors = [], [], []
        now_t = datetime.now().strftime("%H:%M:%S")
        stamp = now_str()
        for it in rows:
            try:
                pid = fint((it or {}).get("product_id"))
            except Exception:
                pid = None
            if not pid:
                continue
            prod = conn.execute("SELECT * FROM products WHERE id=?", (pid,)).fetchone()
            if not prod:
                errors.append({"product_id": pid, "error": "المنتج غير موجود"})
                continue
            actual = fnum(it.get("actual_qty"), None)
            if actual is None:
                continue
            if actual < 0:
                actual = 0.0
            cur = stock.get(pid, 0)
            diff = r4(actual - cur)
            if abs(diff) < 0.0001:
                skipped.append({"product_id": pid, "code": prod["code"]})
                continue
            if diff < 0 and not allow_neg and actual < -0.0001:
                errors.append({"product_id": pid, "code": prod["code"],
                               "error": "لا يمكن أن يكون الفعلي سالبًا"})
                continue
            mtype = "نقص تسوية" if diff < 0 else "إضافة تسوية"
            notes = "جرد سريع" + (f" — {note}" if note else "")
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) VALUES(?,?,?,?,?,?,'stocktake',?,?,?,?)",
                (move_date, now_t, pid, prod["code"], mtype, r4(diff), ref_no, notes,
                 user["username"], stamp),
            )
            moved.append({"product_id": pid, "code": prod["code"], "name": prod["name"],
                          "before": cur, "actual": r4(actual), "diff": r4(diff), "type": mtype})
        if errors and not moved:
            raise ApiError(errors[0].get("error") or "تعذر ترحيل الجرد")
        if errors:
            # ذرّية: أي صنف به خطأ يلغي الجرد بالكامل (المعاملة تُرجع للخلف)
            raise ApiError("تعذر ترحيل الجرد: " + "؛ ".join(
                "%s — %s" % (e.get("code") or e.get("product_id"), e.get("error")) for e in errors))
        if moved:
            audit(conn, user["username"], "stocktake", "inventory", ref_no,
                  {"count": len(moved), "moved": moved})
        stock2 = acc.stock_map(conn)
        for m in moved:
            m["after"] = r4(stock2.get(m["product_id"], 0))
        return {"ok": True, "moved": moved, "skipped": skipped, "errors": errors,
                "count": len(moved)}

    # ------------------------------------------------ statements
    # ---------------------------------------------- backups
    def _backups(self, method, sub, ident, user, conn):
        """إدارة النسخ الاحتياطية: عرض/إنشاء/تنزيل/استعادة/حذف."""
        self._require(user, "settings_view")

        # ---------- تنزيل ملف نسخة (يرجع الملف نفسه لا JSON)
        if method == "GET" and sub == "download" and ident:
            import os as _os
            name = unquote(ident)
            if "/" in name or "\\" in name or ".." in name:
                raise ApiError("اسم ملف غير صالح")
            full = _os.path.join(bk.BACKUP_DIR, name)
            if not _os.path.exists(full):
                raise ApiError("النسخة غير موجودة", 404)
            with open(full, "rb") as f:
                data = f.read()
            audit(conn, user["username"], "download", "backup", name)
            import urllib.parse as _up
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.send_header(
                "Content-Disposition",
                'attachment; filename="backup.db"; filename*=UTF-8\'\'%s' % _up.quote(name),
            )
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Expose-Headers", "Content-Disposition")
            self.end_headers()
            try:
                self.wfile.write(data)
            except BrokenPipeError:
                pass
            return None

        # ---------- الحالة والإحصاءات
        if sub == "stats":
            return {
                **bk.stats(),
                "settings": {
                    "BackupAuto": get_setting(conn, "BackupAuto", "نعم"),
                    "BackupFreq": get_setting(conn, "BackupFreq", "daily"),
                    "BackupHour": get_setting(conn, "BackupHour", "23"),
                    "BackupKeep": get_setting(conn, "BackupKeep", "30"),
                },
            }

        # ---------- القائمة
        if method == "GET" and not sub:
            return {"items": bk.list_backups()}

        # ---------- إنشاء نسخة
        if method == "POST" and not sub:
            body = self._json_body() if (self.headers.get("Content-Length") or "0") != "0" else {}
            keep = fint(body.get("keep"), fint(get_setting(conn, "BackupKeep", "30"), 30))
            info = bk.create_backup(reason=body.get("reason") or "يدوي", keep=keep)
            audit(conn, user["username"], "create", "backup", info["name"])
            return {"ok": True, "backup": info}

        # ---------- حذف نسخة
        if method == "DELETE" and ident:
            name = unquote(ident)
            bk.delete_backup(name)
            audit(conn, user["username"], "delete", "backup", name)
            return {"ok": True}

        # ---------- استعادة نسخة
        if method == "POST" and sub == "restore" and ident:
            name = unquote(ident)
            res = bk.restore_backup(name)
            audit(conn, user["username"], "restore", "backup", name)
            return res

        # ---------- حفظ إعدادات الجدولة
        if method == "POST" and sub == "settings":
            body = self._json_body()
            allowed = ("BackupAuto", "BackupFreq", "BackupHour", "BackupKeep")
            for k in allowed:
                if k in body:
                    set_setting(conn, k, str(body[k]))
            audit(conn, user["username"], "update", "settings", "backup", body)
            return {"ok": True, "settings": {k: get_setting(conn, k, "") for k in allowed}}

        raise ApiError("عملية نسخ احتياطي غير معروفة", 404)

    def _statements(self, method, sub, ident, user, conn):
        self._require(user, "statements")
        if method != "GET":
            raise ApiError("عملية غير مدعومة", 405)
        if sub == "customer":
            data = acc.customer_statement_full(conn, fint(self.query.get("id")),
                                               fdate(self.query.get("from")), fdate(self.query.get("to")))
            if not data:
                raise ApiError("العميل غير موجود", 404)
            return data
        if sub == "supplier":
            data = acc.supplier_statement_full(conn, fint(self.query.get("id")),
                                               fdate(self.query.get("from")), fdate(self.query.get("to")))
            if not data:
                raise ApiError("المورد غير موجود", 404)
            return data
        raise ApiError("نوع الكشف غير معروف", 404)

    # ------------------------------------------------ reports
    def _reports(self, method, sub, ident, user, conn):
        self._require(user, "reports")
        dfrom = fdate(self.query.get("from"), "0000-01-01")
        dto = fdate(self.query.get("to"), "9999-12-31")
        if sub == "sales":
            by_day = rows_to_dicts(conn.execute(
                "SELECT inv_date date, COUNT(*) count, ROUND(SUM(net),2) total FROM invoices "
                "WHERE status='active' AND inv_date BETWEEN ? AND ? GROUP BY inv_date ORDER BY inv_date",
                (dfrom, dto)).fetchall())
            by_cust = rows_to_dicts(conn.execute(
                "SELECT cust_name name, COUNT(*) count, ROUND(SUM(net),2) total FROM invoices "
                "WHERE status='active' AND inv_date BETWEEN ? AND ? GROUP BY cust_name ORDER BY total DESC",
                (dfrom, dto)).fetchall())
            by_prod = rows_to_dicts(conn.execute(
                "SELECT ii.product_name name, ROUND(SUM(ii.qty),2) qty, ROUND(SUM(ii.line_total),2) total "
                "FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id "
                "WHERE i.status='active' AND i.inv_date BETWEEN ? AND ? GROUP BY ii.product_name "
                "ORDER BY total DESC", (dfrom, dto)).fetchall())
            by_cat = rows_to_dicts(conn.execute(
                "SELECT COALESCE(p.category,'غير مصنف') name, ROUND(SUM(ii.line_total),2) total "
                "FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id "
                "LEFT JOIN products p ON p.id=ii.product_id "
                "WHERE i.status='active' AND i.inv_date BETWEEN ? AND ? GROUP BY name ORDER BY total DESC",
                (dfrom, dto)).fetchall())
            by_month = rows_to_dicts(conn.execute(
                "SELECT substr(inv_date,1,7) month, ROUND(SUM(net),2) total FROM invoices "
                "WHERE status='active' AND inv_date BETWEEN ? AND ? GROUP BY month ORDER BY month",
                (dfrom, dto)).fetchall())
            tot = r2(conn.execute(
                "SELECT COALESCE(SUM(net),0) t FROM invoices WHERE status='active' "
                "AND inv_date BETWEEN ? AND ?", (dfrom, dto)).fetchone()["t"])
            return {"by_day": by_day, "by_customer": by_cust, "by_product": by_prod,
                    "by_category": by_cat, "by_month": by_month, "total": tot,
                    "count": conn.execute("SELECT COUNT(*) c FROM invoices WHERE status='active' "
                                          "AND inv_date BETWEEN ? AND ?", (dfrom, dto)).fetchone()["c"]}
        if sub == "purchases":
            by_supp = rows_to_dicts(conn.execute(
                "SELECT supp_name name, COUNT(*) count, ROUND(SUM(total),2) total FROM purchases "
                "WHERE status='active' AND pur_date BETWEEN ? AND ? GROUP BY supp_name ORDER BY total DESC",
                (dfrom, dto)).fetchall())
            by_day = rows_to_dicts(conn.execute(
                "SELECT pur_date date, ROUND(SUM(total),2) total FROM purchases WHERE status='active' "
                "AND pur_date BETWEEN ? AND ? GROUP BY pur_date ORDER BY pur_date", (dfrom, dto)).fetchall())
            tot = r2(conn.execute("SELECT COALESCE(SUM(total),0) t FROM purchases WHERE status='active' "
                                  "AND pur_date BETWEEN ? AND ?", (dfrom, dto)).fetchone()["t"])
            return {"by_supplier": by_supp, "by_day": by_day, "total": tot}
        if sub == "financial":
            cash_in = r2(conn.execute("SELECT COALESCE(SUM(amount),0) t FROM payments WHERE direction='in' "
                                      "AND status='active' AND pay_date BETWEEN ? AND ?",
                                      (dfrom, dto)).fetchone()["t"])
            cash_out = r2(conn.execute("SELECT COALESCE(SUM(amount),0) t FROM payments WHERE direction='out' "
                                       "AND status='active' AND pay_date BETWEEN ? AND ?",
                                       (dfrom, dto)).fetchone()["t"])
            expenses = rows_to_dicts(conn.execute(
                "SELECT COALESCE(expense_category,'أخرى') name, ROUND(SUM(amount),2) total FROM vouchers "
                "WHERE vtype='payment' AND party_type='expense' AND status='active' "
                "AND v_date BETWEEN ? AND ? GROUP BY name ORDER BY total DESC", (dfrom, dto)).fetchall())
            return {"cash_in": cash_in, "cash_out": cash_out, "net": r2(cash_in - cash_out),
                    "expenses": expenses,
                    "expenses_total": r2(sum(e["total"] for e in expenses))}
        if sub == "inventory":
            stock = acc.stock_map(conn)
            rows = rows_to_dicts(conn.execute("SELECT * FROM products ORDER BY code").fetchall())
            items = []
            for p in rows:
                q = stock.get(p["id"], 0)
                items.append({"id": p["id"], "code": p["code"], "name": p["name"], "stock": r4(q),
                              "unit": p["unit"], "box_area": p["box_area"],
                              "boxes_eq": r4(q / p["box_area"]) if p["box_area"] else 0,
                              "min_stock": p["min_stock"],
                              "value": r2(q * (p["cost_price"] or 0)),
                              "status_label": acc.stock_status(conn, p, q)})
            return {"items": items, "total_value": r2(sum(i["value"] for i in items)),
                    "low": [i for i in items if i["stock"] <= (i["min_stock"] or 0)]}
        if sub == "balances":
            return {"customers": acc.customers_with_balances(conn), "suppliers": acc.suppliers_with_balances(conn)}
        if sub == "product_profit":
            return self._product_profit(conn, dfrom, dto)
        raise ApiError("تقرير غير معروف", 404)

    # ------------------------------------------------ ربحية الأصناف
    def _product_profit(self, conn, dfrom, dto):
        """ربحية كل صنف: الكمية المباعة، الإيراد، التكلفة (اللي صرفته)، والربح.
        التكلفة تُحسب بالمتوسط المرجح من المشتريات الفعلية، ولو مافيش مشتريات
        نستخدم سعر التكلفة المسجَّل على الصنف. الفواتير الملغاة مستبعدة تمامًا."""
        # متوسط تكلفة فعلي من المشتريات (المعتمدة فقط)
        pur = {}
        for r in conn.execute(
                "SELECT pi.product_id, SUM(pi.qty) q, SUM(pi.line_total) t "
                "FROM purchase_items pi JOIN purchases p ON p.id=pi.purchase_id "
                "WHERE p.status='active' GROUP BY pi.product_id"):
            if r["product_id"] and (r["q"] or 0) > 0:
                pur[r["product_id"]] = (r["t"] or 0) / r["q"]
        # مبيعات الفترة (بنود الفواتير المعتمدة فقط)
        sold = {}
        for r in conn.execute(
                "SELECT ii.product_id, SUM(ii.qty) qty, SUM(ii.line_total) revenue, "
                "COUNT(DISTINCT ii.invoice_id) inv_count, MAX(ii.price) max_price, MIN(ii.price) min_price "
                "FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id "
                "WHERE i.status='active' AND i.inv_date BETWEEN ? AND ? AND ii.product_id IS NOT NULL "
                "GROUP BY ii.product_id", (dfrom, dto)):
            sold[r["product_id"]] = r
        prods = rows_to_dicts(conn.execute("SELECT * FROM products ORDER BY code").fetchall())
        stock = acc.stock_map(conn)
        items, total_rev, total_cost, total_qty = [], 0.0, 0.0, 0.0
        for p in prods:
            s = sold.get(p["id"])
            if not s:
                continue
            qty = r4(s["qty"] or 0)
            if abs(qty) < 0.0001:
                continue
            revenue = r2(s["revenue"] or 0)
            unit_cost = pur.get(p["id"]) or (p["cost_price"] or 0)
            cost = r2(qty * unit_cost)
            profit = r2(revenue - cost)
            margin = r2((profit / revenue * 100) if revenue else 0)
            cur = stock.get(p["id"], 0)
            items.append({
                "product_id": p["id"], "code": p["code"], "name": p["name"],
                "unit": p["unit"], "category": p["category"],
                "qty": qty,
                "revenue": revenue,
                "avg_price": r4(revenue / qty) if qty else 0,
                "min_price": r2(s["min_price"] or 0), "max_price": r2(s["max_price"] or 0),
                "unit_cost": r4(unit_cost), "cost": cost,
                "cost_source": "مشتريات" if pur.get(p["id"]) else "سعر الصنف",
                "profit": profit, "margin": margin,
                "invoices": s["inv_count"],
                "stock": r4(cur), "stock_value": r2(cur * unit_cost),
            })
            total_rev += revenue
            total_cost += cost
            total_qty += qty
        items.sort(key=lambda x: x["profit"], reverse=True)
        return {
            "items": items,
            "totals": {
                "revenue": r2(total_rev), "cost": r2(total_cost),
                "profit": r2(total_rev - total_cost),
                "margin": r2((total_rev - total_cost) / total_rev * 100 if total_rev else 0),
                "qty": r4(total_qty), "count": len(items),
            },
            "from": dfrom, "to": dto,
        }

    # ------------------------------------------------ migration
    def _migrate(self, method, sub, user, conn):
        self._require(user, "*")
        if method == "GET":
            return {"status": migration_status(conn)}
        body = self._json_body()
        if sub == "preview":
            return preview_migration(conn, body)
        if sub == "run":
            return migrate_from_json(conn, body, user["username"])
        raise ApiError("عملية غير مدعومة", 405)

    # ------------------------------------------------ search
    def _global_search(self, user, conn):
        q = self.query.get("q", "").strip()
        if not q:
            return {"results": []}
        res = []
        for r in conn.execute("SELECT id,code,name,phone FROM customers WHERE name LIKE ? OR phone LIKE ? "
                              "OR code LIKE ? LIMIT 6", [f"%{q}%"] * 3):
            res.append({"type": "customer", "id": r["id"],
                        "title": r["name"], "subtitle": f"{r['code']} · {r['phone'] or ''}"})
        for r in conn.execute("SELECT id,code,name,sale_price FROM products WHERE name LIKE ? OR code LIKE ? LIMIT 6",
                              [f"%{q}%"] * 2):
            res.append({"type": "product", "id": r["id"],
                        "title": r["name"], "subtitle": f"{r['code']} · {r['sale_price']}"})
        for r in conn.execute("SELECT id,inv_no,cust_name,net FROM invoices WHERE inv_no LIKE ? OR cust_name LIKE ? "
                              "LIMIT 6", [f"%{q}%"] * 2):
            res.append({"type": "invoice", "id": r["id"],
                        "title": r["inv_no"], "subtitle": f"{r['cust_name']} · {r['net']}"})
        for r in conn.execute("SELECT id,voucher_no,party_name,amount FROM vouchers WHERE voucher_no LIKE ? "
                              "OR party_name LIKE ? LIMIT 6", [f"%{q}%"] * 2):
            res.append({"type": "voucher", "id": r["id"],
                        "title": r["voucher_no"], "subtitle": f"{r['party_name']} · {r['amount']}"})
        return {"results": res}


def migration_status(conn):
    return {
        "customers": conn.execute("SELECT COUNT(*) c FROM customers").fetchone()["c"],
        "products": conn.execute("SELECT COUNT(*) c FROM products").fetchone()["c"],
        "invoices": conn.execute("SELECT COUNT(*) c FROM invoices").fetchone()["c"],
        "vouchers": conn.execute("SELECT COUNT(*) c FROM vouchers").fetchone()["c"],
        "movements": conn.execute("SELECT COUNT(*) c FROM stock_movements").fetchone()["c"],
        "purchases": conn.execute("SELECT COUNT(*) c FROM purchases").fetchone()["c"],
    }


def preview_migration(conn, payload):
    from migrate import validate_payload
    return validate_payload(conn, payload)


def main():
    port = int(os.environ.get("PORT", "5060"))
    init_db()
    # جدولة النسخ الاحتياطي التلقائي (تعمل في الخلفية، تتحقق من الإعدادات كل دقيقة)
    try:
        bk.start_scheduler()
    except Exception:
        pass
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"Tareem ERP server running on http://0.0.0.0:{port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
