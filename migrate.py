"""استيراد بيانات ملف Excel القديم إلى قاعدة البيانات الجديدة مع التحقق الكامل."""
import json
from datetime import datetime
from db import r2, r4, now_str, today_str, set_setting, audit, sync_sequence


def _num(v, d=4):
    if v is None or v == "":
        return None
    try:
        return round(float(v), d)
    except Exception:
        return None


def _date(v):
    if not v:
        return None
    s = str(v)
    if len(s) >= 10:
        return s[:10]
    return None


def _time(v):
    if not v:
        return None
    s = str(v)
    return s[:8] if len(s) >= 8 else s


SETTING_MAP = [
    ("WorkshopName", "WorkshopName"),
    ("Phone", "Phone"),
    ("WhatsApp", "WhatsApp"),
    ("Address", "Address"),
    ("Currency", "Currency"),
    ("InvPrefix", "InvPrefix"),
    ("InvDigits", "InvDigits"),
    ("AllowNegativeStock", "AllowNegativeStock"),
    ("InvoiceFooterText", "InvoiceFooterText"),
    ("PrintTitle", "PrintTitle"),
    ("PurPrefix", "PurPrefix"),
    ("PurDigits", "PurDigits"),
    ("LowStockLabel", "LowStockLabel"),
    ("OutLabel", "OutLabel"),
    ("GoodLabel", "GoodLabel"),
]


def normalize(payload):
    """تحويل الحمولة إلى بنية موحّدة مع قيم افتراضية آمنة."""
    p = payload or {}
    out = {
        "settings": p.get("settings") or {},
        "categories": [c for c in (p.get("categories") or []) if str(c).strip()],
        "units": [u for u in (p.get("units") or []) if str(u).strip()] or ["م²", "م", "قطعة", "صندوق"],
        "products": p.get("products") or [],
        "customers": p.get("customers") or [],
        "suppliers": p.get("suppliers") or [],
        "invoices": p.get("invoices") or [],
        "purchases": p.get("purchases") or [],
        "vouchers": p.get("vouchers") or [],
        "stockMovements": p.get("stockMovements") or [],
        "stock": p.get("stock") or [],
    }
    return out


def validate_payload(conn, payload):
    """فحص البيانات قبل الاستيراد — لا تُهمل أي سجل بصمت."""
    data = normalize(payload)
    issues = []
    warn = []
    products = data["products"]
    customers = data["customers"]
    suppliers = data["suppliers"]
    pcodes = {str(p.get("code")).strip() for p in products}
    ccodes = {str(c.get("code")).strip() for c in customers}
    scodes = {str(s.get("code")).strip() for s in suppliers}

    seen = set()
    for p in products:
        code = str(p.get("code") or "").strip()
        if not code:
            issues.append({"level": "error", "area": "المنتجات", "message": "منتج بدون كود"})
            continue
        if code in seen:
            issues.append({"level": "error", "area": "المنتجات", "message": f"كود منتج مكرر: {code}"})
        seen.add(code)
        if _num(p.get("salePrice")) is None:
            warn.append({"level": "warning", "area": "المنتجات", "message": f"المنتج {code}: سعر بيع غير محدد"})
        if p.get("boxLinked") and not _num(p.get("boxArea")):
            warn.append({"level": "warning", "area": "المنتجات",
                         "message": f"المنتج {code}: مرتبط بصناديق بدون مساحة صندوق"})

    seen = set()
    for c in customers:
        code = str(c.get("code") or "").strip()
        if not code:
            issues.append({"level": "error", "area": "العملاء", "message": "عميل بدون رقم"})
            continue
        if code in seen:
            issues.append({"level": "error", "area": "العملاء", "message": f"رقم عميل مكرر: {code}"})
        seen.add(code)

    seen = set()
    for s in suppliers:
        code = str(s.get("code") or "").strip()
        if not code:
            issues.append({"level": "error", "area": "الموردون", "message": "مورد بدون رقم"})
            continue
        if code in seen:
            issues.append({"level": "error", "area": "الموردون", "message": f"رقم مورد مكرر: {code}"})
        seen.add(code)

    inv_nos = set()
    item_count = 0
    for inv in data["invoices"]:
        no = str(inv.get("invNo") or "").strip()
        if not no:
            issues.append({"level": "error", "area": "الفواتير", "message": "فاتورة بدون رقم"})
            continue
        if no in inv_nos:
            issues.append({"level": "error", "area": "الفواتير", "message": f"رقم فاتورة مكرر: {no}"})
        inv_nos.add(no)
        items = inv.get("items") or []
        item_count += len(items)
        if not items:
            issues.append({"level": "error", "area": "الفواتير", "message": f"الفاتورة {no} بدون بنود"})
        s = r2(sum(_num(i.get("total")) or 0 for i in items))
        if abs(s - (_num(inv.get("subtotal")) or 0)) > 0.05:
            warn.append({"level": "warning", "area": "الفواتير",
                         "message": f"الفاتورة {no}: مجموع البنود {s} لا يساوي الإجمالي المسجل {inv.get('subtotal')} — سيُعاد الحساب"})
        if not _date(inv.get("date")):
            issues.append({"level": "error", "area": "الفواتير", "message": f"الفاتورة {no}: تاريخ غير صحيح"})
        ccode = str(inv.get("custCode") or "").strip()
        if ccode and ccode not in ccodes:
            issues.append({"level": "error", "area": "الفواتير",
                           "message": f"الفاتورة {no}: العميل {ccode} غير موجود"})
        for it in items:
            code = str(it.get("code") or "").strip()
            if code not in pcodes:
                issues.append({"level": "error", "area": "بنود الفواتير",
                               "message": f"الفاتورة {no}: المنتج {code} غير موجود"})
            q = _num(it.get("qty"))
            if q is None or q <= 0:
                issues.append({"level": "error", "area": "بنود الفواتير",
                               "message": f"الفاتورة {no}: كمية غير صحيحة في السطر {it.get('line')}"})
            pr = _num(it.get("price"))
            if pr is None or pr < 0:
                issues.append({"level": "error", "area": "بنود الفواتير",
                               "message": f"الفاتورة {no}: سعر غير صحيح في السطر {it.get('line')}"})

    v_nos = set()
    for v in data["vouchers"]:
        no = str(v.get("no") or "").strip()
        if not no:
            issues.append({"level": "error", "area": "السندات", "message": "سند بدون رقم"})
            continue
        if no in v_nos:
            issues.append({"level": "error", "area": "السندات", "message": f"رقم سند مكرر: {no}"})
        v_nos.add(no)
        amt = _num(v.get("amount"))
        if amt is None or amt <= 0:
            issues.append({"level": "error", "area": "السندات", "message": f"السند {no}: مبلغ غير صحيح"})
        allocs = v.get("allocs") or []
        tot = r2(sum(_num(a.get("amount")) or 0 for a in allocs))
        if tot - (amt or 0) > 0.01:
            issues.append({"level": "error", "area": "السندات",
                           "message": f"السند {no}: التخصيصات {tot} تتجاوز مبلغ السند {amt}"})
        for a in allocs:
            t = str(a.get("targetNo") or "").strip()
            if a.get("targetType") == "فاتورة" and t not in inv_nos:
                issues.append({"level": "error", "area": "تخصيصات السندات",
                               "message": f"السند {no}: يشير لفاتورة غير موجودة {t}"})
        if str(v.get("type")) == "قبض" and v.get("partyType") == "عميل":
            pc = str(v.get("partyCode") or "").strip()
            if pc and pc not in ccodes:
                warn.append({"level": "warning", "area": "السندات",
                             "message": f"السند {no}: العميل {pc} غير موجود — سيُنشأ تلقائياً"})

    dup_check = conn.execute("SELECT COUNT(*) c FROM invoices").fetchone()["c"]
    if dup_check and data["invoices"]:
        warn.append({"level": "warning", "area": "النظام",
                     "message": f"يوجد حالياً {dup_check} فاتورة في قاعدة البيانات. المطلوب قاعدة فارغة قبل الاستيراد لتجنب التكرار."})

    return {
        "summary": {
            "products": len(products), "customers": len(customers), "suppliers": len(suppliers),
            "invoices": len(data["invoices"]), "invoice_items": item_count,
            "vouchers": len(data["vouchers"]), "stock_movements": len(data["stockMovements"]),
            "purchases": len(data["purchases"]), "categories": len(data["categories"]),
            "units": len(data["units"]),
        },
        "totals": {
            "sales": r2(sum(_num(i.get("net")) or 0 for i in data["invoices"])),
            "receipts": r2(sum(_num(v.get("amount")) or 0 for v in data["vouchers"] if v.get("type") == "قبض")),
            "payments": r2(sum(_num(v.get("amount")) or 0 for v in data["vouchers"] if v.get("type") == "صرف")),
            "stock_value": r2(sum((_num(s.get("qtyM2")) or 0) * 0 for s in data["stock"])),
        },
        "issues": issues,
        "warnings": warn,
        "can_import": len(issues) == 0,
    }


def migrate_from_json(conn, payload, username):
    report = validate_payload(conn, payload)
    if not report["can_import"]:
        return {"ok": False, "report": report,
                "message": "لا يمكن الاستيراد: توجد أخطاء يجب معالجتها في الملف أولاً"}
    data = normalize(payload)
    stamp = now_str()
    if conn.execute("SELECT COUNT(*) c FROM invoices").fetchone()["c"] > 0:
        return {"ok": False, "report": report,
                "message": "قاعدة البيانات تحتوي بيانات بالفعل. الاستيراد متاح فقط على قاعدة فارغة لتجنّب التكرار."}

    created = {"products": 0, "customers": 0, "suppliers": 0, "invoices": 0, "items": 0,
               "vouchers": 0, "movements": 0, "purchases": 0, "categories": 0, "units": 0}

    # ---------------- إعدادات
    st = data["settings"]
    for src, dst in SETTING_MAP:
        if st.get(src) not in (None, ""):
            set_setting(conn, dst, st.get(src))
    if st.get("Phone"):
        set_setting(conn, "Phone", str(st.get("Phone")))
    if st.get("LastInvSeq"):
        pass

    # ---------------- تصنيفات ووحدات
    for c in data["categories"]:
        exists = conn.execute("SELECT 1 FROM categories WHERE name=?", (c,)).fetchone()
        if not exists:
            conn.execute("INSERT INTO categories(name) VALUES(?)", (c,))
            created["categories"] += 1
    for u in data["units"]:
        exists = conn.execute("SELECT 1 FROM units WHERE name=?", (u,)).fetchone()
        if not exists:
            conn.execute("INSERT INTO units(name) VALUES(?)", (u,))
            created["units"] += 1

    # ---------------- منتجات
    pmap = {}
    for p in data["products"]:
        code = str(p.get("code")).strip()
        unit = p.get("unit") or p.get("Unit") or "م²"
        conn.execute(
            "INSERT INTO products(code,name,category,unit,method,sale_price,cost_price,box_linked,sheets_per_box,"
            "board_length,board_width,box_area,min_stock,notes,active,created_at) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)",
            (code, p.get("name") or code, p.get("category"), unit, p.get("method") or "AREA",
             _num(p.get("salePrice"), 2) or 0, _num(p.get("costPrice"), 2) or 0,
             1 if p.get("boxLinked") else 0, _num(p.get("sheetsPerBox"), 2),
             _num(p.get("boardLength"), 3), _num(p.get("boardWidth"), 3),
             _num(p.get("boxArea"), 4), _num(p.get("minStock"), 2) or 0, p.get("notes"), stamp))
        pmap[code] = conn.execute("SELECT id FROM products WHERE code=?", (code,)).lastrowid
        created["products"] += 1

    # ---------------- عملاء
    cmap = {}
    for c in data["customers"]:
        code = str(c.get("code")).strip()
        conn.execute(
            "INSERT INTO customers(code,name,phone,address,notes,opening_balance,active,created_at) "
            "VALUES(?,?,?,?,?,0,1,?)",
            (code, c.get("name") or code, p_str(c.get("phone")), c.get("address"), c.get("notes"), stamp))
        cmap[code] = conn.execute("SELECT id FROM customers WHERE code=?", (code,)).lastrowid
        created["customers"] += 1

    # ---------------- موردون
    smap = {}
    for s in data["suppliers"]:
        code = str(s.get("code")).strip()
        conn.execute(
            "INSERT INTO suppliers(code,name,phone,address,notes,opening_balance,active,created_at) "
            "VALUES(?,?,?,?,?,0,1,?)",
            (code, s.get("name") or code, p_str(s.get("phone")), s.get("address"), s.get("notes"), stamp))
        smap[code] = conn.execute("SELECT id FROM suppliers WHERE code=?", (code,)).lastrowid
        created["suppliers"] += 1

    # ---------------- فواتير وبنودها
    imap = {}
    max_seq = 0
    for inv in data["invoices"]:
        no = str(inv.get("invNo")).strip()
        ccode = str(inv.get("custCode") or "").strip()
        cid = cmap.get(ccode)
        cname = inv.get("custName") or ""
        if not cid:
            cur = conn.execute(
                "INSERT INTO customers(code,name,phone,address,notes,opening_balance,active,created_at) "
                "VALUES(?,?,?,?,?,0,1,?)",
                ("C" + str(len(cmap) + 1).zfill(5), cname or "عميل مستورد", p_str(inv.get("phone")),
                 None, "أُنشئ أثناء الاستيراد", stamp))
            cid = cur.lastrowid
            cmap[ccode or ("C" + str(len(cmap) + 1))] = cid
            created["customers"] += 1
        items = inv.get("items") or []
        subtotal = r2(sum(_num(i.get("total")) or 0 for i in items))
        discount = r2(_num(inv.get("discount")) or 0)
        net = r2(subtotal - discount)
        cur = conn.execute(
            "INSERT INTO invoices(inv_no,inv_date,inv_time,customer_id,cust_name,phone,address,subtotal,discount,net,"
            "status,notes,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'active',?,?,?)",
            (no, _date(inv.get("date")) or today_str(), _time(inv.get("time")), cid, cname,
             p_str(inv.get("phone")), None, subtotal, discount, net,
             (inv.get("notes") or "مستورد من النظام القديم"), inv.get("user") or "استيراد Excel", stamp))
        iid = cur.lastrowid
        imap[no] = iid
        created["invoices"] += 1
        for it in items:
            code = str(it.get("code") or "").strip()
            pid = pmap.get(code)
            prod = conn.execute("SELECT name,unit FROM products WHERE id=?", (pid,)).fetchone() if pid else None
            qty = r4(_num(it.get("qty")) or 0)
            price = r2(_num(it.get("price")) or 0)
            conn.execute(
                "INSERT INTO invoice_items(invoice_id,line,product_id,code,product_name,unit,method,length,width,"
                "pieces,qty,price,line_total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (iid, int(it.get("line") or 1), pid, code,
                 it.get("name") or (prod["name"] if prod else code),
                 it.get("unit") or (prod["unit"] if prod else "م²"),
                 it.get("method") or "AREA", _num(it.get("length"), 3), _num(it.get("width"), 3),
                 _num(it.get("count"), 3), qty, price, r2(qty * price)))
            created["items"] += 1
            # حركة مخزون مطابقة لبنود الفاتورة (لضمان تطابق التعديل المستقبلي)
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) VALUES(?,?,?,?,'بيع (استيراد)',?,?,?,?,?,?)",
                (_date(inv.get("date")) or today_str(), _time(inv.get("time")) or "00:00:00", pid, code,
                 -qty, "invoice", no, "مرحّل من النظام القديم", "استيراد Excel", stamp))
            created["movements"] += 1
        try:
            seq = int(str(no).split("-")[-1])
            max_seq = max(max_seq, seq)
        except Exception:
            pass
    if max_seq:
        sync_sequence(conn, "invoice", max_seq)

    # ---------------- مشتريات (إن وجدت)
    pur_seq = 0
    for pur in data["purchases"]:
        no = str(pur.get("no")).strip()
        sccode = str(pur.get("suppCode") or "").strip()
        sid = smap.get(sccode)
        sname = pur.get("suppName") or ""
        if not sid:
            cur = conn.execute(
                "INSERT INTO suppliers(code,name,phone,address,notes,opening_balance,active,created_at) "
                "VALUES(?,?,?,?,?,0,1,?)",
                ("S" + str(len(smap) + 1).zfill(5), sname or "مورد مستورد", None, None,
                 "أُنشئ أثناء الاستيراد", stamp))
            sid = cur.lastrowid
            created["suppliers"] += 1
        items = pur.get("items") or []
        total = r2(sum(_num(i.get("total")) or 0 for i in items)) or r2(_num(pur.get("total")) or 0)
        cur = conn.execute(
            "INSERT INTO purchases(pur_no,pur_date,supplier_id,supp_name,total,status,notes,created_by,created_at) "
            "VALUES(?,?,?,?,?,'active',?,?,?)",
            (no, _date(pur.get("date")) or today_str(), sid, sname, total,
             pur.get("notes") or "مستورد من النظام القديم", "استيراد Excel", stamp))
        pid_ = cur.lastrowid
        created["purchases"] += 1
        for it in items:
            code = str(it.get("code") or "").strip()
            prod_id = pmap.get(code)
            qty = r4(_num(it.get("qty")) or 0)
            cost = r2(_num(it.get("cost")) or 0)
            conn.execute(
                "INSERT INTO purchase_items(purchase_id,line,product_id,code,product_name,boxes,box_area,qty,cost,"
                "line_total) VALUES(?,?,?,?,?,?,?,?,?,?)",
                (pid_, int(it.get("line") or 1), prod_id, code, it.get("name") or code,
                 _num(it.get("boxes")), _num(it.get("boxArea")), qty, cost, r2(qty * cost)))
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) VALUES(?,?,?,?,'شراء (استيراد)',?,'purchase',?,?,?,?)",
                (_date(pur.get("date")) or today_str(), "00:00:00", prod_id, code, qty, no,
                 "مرحّل من النظام القديم", "استيراد Excel", stamp))
            created["movements"] += 1
        try:
            pur_seq = max(pur_seq, int(str(no).split("-")[-1]))
        except Exception:
            pass
    if pur_seq:
        sync_sequence(conn, "purchase", pur_seq)

    # ---------------- سندات القبض والصرف
    rcp_seq = pay_seq = 0
    for v in data["vouchers"]:
        no = str(v.get("no")).strip()
        vtype = "receipt" if str(v.get("type")) == "قبض" else "payment"
        ptype_raw = str(v.get("partyType") or "")
        if ptype_raw == "عميل":
            ptype = "customer"
        elif ptype_raw == "مورد":
            ptype = "supplier"
        else:
            ptype = "expense"
        party_code = str(v.get("partyCode") or "").strip()
        pid_party = cmap.get(party_code) if ptype == "customer" else (smap.get(party_code) if ptype == "supplier" else None)
        pname = v.get("partyName") or ""
        if ptype in ("customer", "supplier") and not pid_party:
            table = "customers" if ptype == "customer" else "suppliers"
            row = conn.execute(f"SELECT id FROM {table} WHERE name=?", (pname,)).fetchone()
            if row:
                pid_party = row["id"]
            else:
                pre = "C" if ptype == "customer" else "S"
                cur = conn.execute(
                    f"INSERT INTO {table}(code,name,phone,address,notes,opening_balance,active,created_at) "
                    "VALUES(?,?,?,?,?,0,1,?)",
                    (pre + str(len(cmap) + len(smap) + 1).zfill(5), pname or "طرف مستورد", None, None,
                     "أُنشئ أثناء الاستيراد", stamp))
                pid_party = cur.lastrowid
                created["customers" if ptype == "customer" else "suppliers"] += 1
        amount = r2(_num(v.get("amount")) or 0)
        status = "active" if str(v.get("status") or "Active").lower() != "cancelled" else "cancelled"
        cur = conn.execute(
            "INSERT INTO vouchers(voucher_no,vtype,v_date,v_time,party_type,party_id,party_name,expense_category,"
            "amount,method,ref,description,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (no, vtype, _date(v.get("date")) or today_str(), _time(v.get("time")), ptype, pid_party, pname,
             None, amount, v.get("method") or "نقدي", v.get("ref"), v.get("desc"),
             status, v.get("user") or "استيراد Excel", stamp))
        vid = cur.lastrowid
        created["vouchers"] += 1
        direction = "in" if vtype == "receipt" else "out"
        alloc_total = 0.0
        for a in (v.get("allocs") or []):
            amt = r2(_num(a.get("amount")) or 0)
            if amt <= 0:
                continue
            ttype = "invoice" if str(a.get("targetType")) == "فاتورة" else "purchase"
            tno = str(a.get("targetNo") or "").strip()
            tid = imap.get(tno) if ttype == "invoice" else None
            conn.execute(
                "INSERT INTO voucher_allocations(voucher_id,target_type,target_id,target_no,amount) "
                "VALUES(?,?,?,?,?)", (vid, ttype, tid, tno, amt))
            alloc_total += amt
            conn.execute(
                "INSERT INTO payments(pay_date,pay_time,direction,amount,method,party_type,party_id,party_name,"
                "invoice_id,source,notes,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,'voucher',?,?,?,?)",
                (_date(v.get("date")) or today_str(), _time(v.get("time")) or "00:00:00", direction, amt,
                 v.get("method") or "نقدي", ptype, pid_party, pname, tid, f"سند {no}",
                 status, "استيراد Excel", stamp))
        rest = r2(amount - alloc_total)
        if rest > 0.004 and status == "active":
            conn.execute(
                "INSERT INTO payments(pay_date,pay_time,direction,amount,method,party_type,party_id,party_name,"
                "voucher_id,source,notes,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,'voucher',?,?,?,?)",
                (_date(v.get("date")) or today_str(), _time(v.get("time")) or "00:00:00", direction, rest,
                 v.get("method") or "نقدي", ptype, pid_party, pname, vid, f"سند {no} — دفعة على الحساب",
                 status, "استيراد Excel", stamp))
        try:
            seq = int(str(no).split("-")[-1])
            if vtype == "receipt":
                rcp_seq = max(rcp_seq, seq)
            else:
                pay_seq = max(pay_seq, seq)
        except Exception:
            pass
    if rcp_seq:
        sync_sequence(conn, "receipt", rcp_seq)
    if pay_seq:
        sync_sequence(conn, "payment", pay_seq)

    # ---------------- ترحيل حركات المخزون التاريخية (رصيد افتتاحي / تسويات)
    # حركات البيع تُستخرج من بنود الفواتير نفسها، وحركات "تعديل فاتورة" تُستبعد
    # لأنها تعكس بنوداً قديمة أُعيد إدخالها حالياً.
    legacy_moves = 0
    skipped_sales = 0
    for m in data["stockMovements"]:
        mtype = str(m.get("type") or "").strip()
        if mtype in ("بيع", "تعديل فاتورة", "بيع (استيراد)"):
            skipped_sales += 1
            continue
        code = str(m.get("code") or "").strip()
        pid = pmap.get(code)
        if not pid:
            continue
        conn.execute(
            "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
            "created_by,created_at) VALUES(?,?,?,?,?,?,'migration',?,?,?,?)",
            (_date(m.get("date")) or today_str(), _time(m.get("time")) or "00:00:00", pid, code,
             mtype or "حركة مستوردة", r4(_num(m.get("qty")) or 0), (m.get("ref") or "LEGACY"),
             (m.get("notes") or "مرحّل من النظام القديم"), "استيراد Excel", stamp))
        legacy_moves += 1
        created["movements"] += 1

    # ---------------- تسوية المخزون: مطابقة رصيد Excel الحقيقي
    adjustments = []
    ledger = {}
    for r in conn.execute("SELECT product_id, SUM(qty) q FROM stock_movements GROUP BY product_id"):
        ledger[r["product_id"]] = r4(r["q"] or 0)
    for s in data["stock"]:
        code = str(s.get("code") or "").strip()
        pid = pmap.get(code)
        if not pid:
            continue
        target = r4(_num(s.get("qtyM2")) or 0)
        current = ledger.get(pid, 0)
        delta = r4(target - current)
        if abs(delta) > 0.0001:
            conn.execute(
                "INSERT INTO stock_movements(move_date,move_time,product_id,code,type,qty,ref_type,ref_no,notes,"
                "created_by,created_at) VALUES(?,?,?,?,?,?,'migration','MIG-ADJ',?,?,?)",
                (today_str(), datetime.now().strftime("%H:%M:%S"), pid, code, "تسوية استيراد", delta,
                 f"مطابقة رصيد المخزون مع الملف القديم ({current} → {target})", "استيراد Excel", stamp))
            created["movements"] += 1
            adjustments.append({"code": code, "from": current, "to": target, "delta": delta})

    audit(conn, username, "migration", "excel", "", {"created": created, "adjustments": adjustments})

    acc_summary = compute_summary(conn)
    return {
        "ok": True,
        "created": created,
        "adjustments": adjustments,
        "legacy_reference_movements": legacy_moves,
        "summary": acc_summary,
        "report": report,
    }


def p_str(v):
    if v is None:
        return None
    s = str(v).strip()
    if s in ("", "0", "None"):
        return None
    return s


def compute_summary(conn):
    sales = conn.execute("SELECT COALESCE(SUM(net),0) t FROM invoices WHERE status='active'").fetchone()["t"]
    rec = conn.execute("SELECT COALESCE(SUM(amount),0) t FROM payments WHERE direction='in' "
                       "AND status='active'").fetchone()["t"]
    pay = conn.execute("SELECT COALESCE(SUM(amount),0) t FROM payments WHERE direction='out' "
                       "AND status='active'").fetchone()["t"]
    return {
        "sales": r2(sales), "receipts": r2(rec), "payments": r2(pay),
        "customers": conn.execute("SELECT COUNT(*) c FROM customers").fetchone()["c"],
        "products": conn.execute("SELECT COUNT(*) c FROM products").fetchone()["c"],
        "invoices": conn.execute("SELECT COUNT(*) c FROM invoices").fetchone()["c"],
        "vouchers": conn.execute("SELECT COUNT(*) c FROM vouchers").fetchone()["c"],
        "movements": conn.execute("SELECT COUNT(*) c FROM stock_movements").fetchone()["c"],
    }
