"""محرك المحاسبة والتقارير — المصدر الوحيد للحقيقة المالية."""
from db import r2, r4, today_str, now_str


# ---------------------------------------------------------------- المخزون
def stock_map(conn):
    rows = conn.execute(
        "SELECT product_id, SUM(qty) q FROM stock_movements GROUP BY product_id"
    ).fetchall()
    return {r["product_id"]: r4(r["q"] or 0) for r in rows}


def product_stock(conn, product_id):
    r = conn.execute(
        "SELECT COALESCE(SUM(qty),0) q FROM stock_movements WHERE product_id=?", (product_id,)
    ).fetchone()
    return r4(r["q"] or 0)


def stock_status(conn, product, qty):
    s = {r["key"]: r["value"] for r in conn.execute("SELECT key,value FROM settings")}
    if qty <= 0:
        return s.get("OutLabel", "نفد")
    if qty <= (product["min_stock"] or 0):
        return s.get("LowStockLabel", "منخفض")
    return s.get("GoodLabel", "جيد")


# ---------------------------------------------------------------- الفواتير
def invoice_received(conn, invoice_id):
    r = conn.execute(
        "SELECT COALESCE(SUM(amount),0) a FROM payments "
        "WHERE invoice_id=? AND direction='in' AND status='active'",
        (invoice_id,),
    ).fetchone()
    return r2(r["a"] or 0)


def invoice_payment_status(conn, net, received):
    if received <= 0.004:
        return "غير مدفوع"
    if received + 0.004 >= net:
        return "مدفوع بالكامل"
    return "مدفوع جزئياً"


def refresh_invoice(conn, invoice_id):
    inv = conn.execute("SELECT * FROM invoices WHERE id=?", (invoice_id,)).fetchone()
    if not inv:
        return
    sub = conn.execute(
        "SELECT COALESCE(SUM(line_total),0) s, COALESCE(SUM(qty),0) q FROM invoice_items WHERE invoice_id=?",
        (invoice_id,),
    ).fetchone()
    conn.execute(
        "UPDATE invoices SET subtotal=?, net=? WHERE id=?",
        (r2(sub["s"]), r2(sub["s"] - (inv["discount"] or 0)), invoice_id),
    )


# ---------------------------------------------------------------- الأطراف
def customer_balance(conn, cid):
    c = conn.execute("SELECT opening_balance FROM customers WHERE id=?", (cid,)).fetchone()
    if not c:
        return 0.0
    inv = conn.execute(
        "SELECT COALESCE(SUM(net),0) s FROM invoices WHERE customer_id=? AND status='active'", (cid,)
    ).fetchone()
    pay = conn.execute(
        "SELECT COALESCE(SUM(amount),0) s FROM payments "
        "WHERE party_type='customer' AND party_id=? AND direction='in' AND status='active'",
        (cid,),
    ).fetchone()
    return r2((c["opening_balance"] or 0) + (inv["s"] or 0) - (pay["s"] or 0))


def supplier_balance(conn, sid):
    s = conn.execute("SELECT opening_balance FROM suppliers WHERE id=?", (sid,)).fetchone()
    if not s:
        return 0.0
    pur = conn.execute(
        "SELECT COALESCE(SUM(total),0) t FROM purchases WHERE supplier_id=? AND status='active'", (sid,)
    ).fetchone()
    pay = conn.execute(
        "SELECT COALESCE(SUM(amount),0) t FROM payments "
        "WHERE party_type='supplier' AND party_id=? AND direction='out' AND status='active'",
        (sid,),
    ).fetchone()
    return r2((s["opening_balance"] or 0) + (pur["t"] or 0) - (pay["t"] or 0))


def customers_with_balances(conn, q=None):
    sql = (
        "SELECT c.*, "
        " COALESCE((SELECT SUM(net) FROM invoices i WHERE i.customer_id=c.id AND i.status='active'),0) inv_total, "
        " COALESCE((SELECT SUM(amount) FROM payments p WHERE p.party_type='customer' AND p.party_id=c.id "
        "   AND p.direction='in' AND p.status='active'),0) paid_total, "
        " COALESCE((SELECT COUNT(*) FROM invoices i WHERE i.customer_id=c.id AND i.status='active'),0) inv_count "
        "FROM customers c"
    )
    args = []
    if q:
        sql += " WHERE c.name LIKE ? OR c.phone LIKE ? OR c.code LIKE ?"
        args = [f"%{q}%"] * 3
    sql += " ORDER BY c.id"
    out = []
    for r in conn.execute(sql, args):
        d = dict(r)
        d["balance"] = r2((d["opening_balance"] or 0) + d["inv_total"] - d["paid_total"])
        out.append(d)
    return out


def suppliers_with_balances(conn, q=None):
    sql = (
        "SELECT s.*, "
        " COALESCE((SELECT SUM(total) FROM purchases p WHERE p.supplier_id=s.id AND p.status='active'),0) pur_total, "
        " COALESCE((SELECT SUM(amount) FROM payments p WHERE p.party_type='supplier' AND p.party_id=s.id "
        "   AND p.direction='out' AND p.status='active'),0) paid_total "
        "FROM suppliers s"
    )
    args = []
    if q:
        sql += " WHERE s.name LIKE ? OR s.phone LIKE ? OR s.code LIKE ?"
        args = [f"%{q}%"] * 3
    sql += " ORDER BY s.id"
    out = []
    for r in conn.execute(sql, args):
        d = dict(r)
        d["balance"] = r2((d["opening_balance"] or 0) + d["pur_total"] - d["paid_total"])
        out.append(d)
    return out


# ---------------------------------------------------------------- كشوف الحساب
def customer_statement_full(conn, cid, dfrom, dto):
    c = conn.execute("SELECT * FROM customers WHERE id=?", (cid,)).fetchone()
    if not c:
        return None
    dfrom = dfrom or "0000-01-01"
    dto = dto or "9999-12-31"
    opening = c["opening_balance"] or 0.0
    pre_inv = r2(
        conn.execute(
            "SELECT COALESCE(SUM(net),0) t FROM invoices WHERE customer_id=? AND status='active' AND inv_date < ?",
            (cid, dfrom),
        ).fetchone()["t"]
    )
    pre_pay = r2(
        conn.execute(
            "SELECT COALESCE(SUM(amount),0) t FROM payments WHERE party_type='customer' AND party_id=? "
            "AND direction='in' AND status='active' AND pay_date < ?",
            (cid, dfrom),
        ).fetchone()["t"]
    )
    opening = r2(opening + pre_inv - pre_pay)
    lines = []
    for r in conn.execute(
        "SELECT id, inv_no, inv_date, inv_time, net, status FROM invoices "
        "WHERE customer_id=? AND inv_date BETWEEN ? AND ? ORDER BY inv_date, id",
        (cid, dfrom, dto),
    ):
        if r["status"] != "active":
            continue
        lines.append(
            {
                "date": r["inv_date"],
                "time": r["inv_time"],
                "doc": r["inv_no"],
                "type": "فاتورة مبيعات",
                "debit": r2(r["net"]),
                "credit": 0.0,
                "ref_id": r["id"],
                "ref_kind": "invoice",
            }
        )
    for r in conn.execute(
        "SELECT v.id, v.voucher_no, v.v_date, v.v_time, v.amount, v.method, v.description, v.ref, "
        "  (SELECT GROUP_CONCAT(target_no, ' ') FROM voucher_allocations a WHERE a.voucher_id=v.id) allocs "
        "FROM vouchers v WHERE v.party_type='customer' AND v.party_id=? AND v.status='active' "
        "AND v.v_date BETWEEN ? AND ? ORDER BY v.v_date, v.id",
        (cid, dfrom, dto),
    ):
        lines.append(
            {
                "date": r["v_date"],
                "time": r["v_time"],
                "doc": r["voucher_no"],
                "type": "سند قبض" + (f" — {r['allocs']}" if r["allocs"] else ""),
                "debit": 0.0,
                "credit": r2(r["amount"]),
                "ref_id": r["id"],
                "ref_kind": "voucher",
            }
        )
    lines.sort(key=lambda x: (x["date"] or "", x["time"] or ""))
    run = opening
    for ln in lines:
        run = r2(run + ln["debit"] - ln["credit"])
        ln["balance"] = run
    return {
        "party": dict(c),
        "opening": opening,
        "lines": lines,
        "closing": run,
        "total_debit": r2(sum(l["debit"] for l in lines)),
        "total_credit": r2(sum(l["credit"] for l in lines)),
    }


def supplier_statement_full(conn, sid, dfrom, dto):
    s = conn.execute("SELECT * FROM suppliers WHERE id=?", (sid,)).fetchone()
    if not s:
        return None
    dfrom = dfrom or "0000-01-01"
    dto = dto or "9999-12-31"
    opening = s["opening_balance"] or 0.0
    pre_pur = r2(
        conn.execute(
            "SELECT COALESCE(SUM(total),0) t FROM purchases WHERE supplier_id=? AND status='active' AND pur_date < ?",
            (sid, dfrom),
        ).fetchone()["t"]
    )
    pre_pay = r2(
        conn.execute(
            "SELECT COALESCE(SUM(amount),0) t FROM payments WHERE party_type='supplier' AND party_id=? "
            "AND direction='out' AND status='active' AND pay_date < ?",
            (sid, dfrom),
        ).fetchone()["t"]
    )
    opening = r2(opening + pre_pur - pre_pay)
    lines = []
    for r in conn.execute(
        "SELECT id, pur_no, pur_date, total, status FROM purchases "
        "WHERE supplier_id=? AND pur_date BETWEEN ? AND ? ORDER BY pur_date, id",
        (sid, dfrom, dto),
    ):
        if r["status"] != "active":
            continue
        lines.append(
            {
                "date": r["pur_date"],
                "time": "",
                "doc": r["pur_no"],
                "type": "فاتورة مشتريات",
                "debit": 0.0,
                "credit": r2(r["total"]),
                "ref_id": r["id"],
                "ref_kind": "purchase",
            }
        )
    for r in conn.execute(
        "SELECT id, voucher_no, v_date, v_time, amount, method, description FROM vouchers "
        "WHERE party_type='supplier' AND party_id=? AND status='active' AND v_date BETWEEN ? AND ? "
        "ORDER BY v_date, id",
        (sid, dfrom, dto),
    ):
        lines.append(
            {
                "date": r["v_date"],
                "time": r["v_time"],
                "doc": r["voucher_no"],
                "type": "سند صرف",
                "debit": r2(r["amount"]),
                "credit": 0.0,
                "ref_id": r["id"],
                "ref_kind": "voucher",
            }
        )
    lines.sort(key=lambda x: (x["date"] or "", x["time"] or ""))
    run = opening
    for ln in lines:
        run = r2(run + ln["credit"] - ln["debit"])
        ln["balance"] = run
    return {
        "party": dict(s),
        "opening": opening,
        "lines": lines,
        "closing": run,
        "total_debit": r2(sum(l["debit"] for l in lines)),
        "total_credit": r2(sum(l["credit"] for l in lines)),
    }


# ---------------------------------------------------------------- لوحة التحكم
def dashboard(conn, dfrom=None, dto=None):
    dfrom = dfrom or "0000-01-01"
    dto = dto or "9999-12-31"
    sales = r2(
        conn.execute(
            "SELECT COALESCE(SUM(net),0) t FROM invoices WHERE status='active' AND inv_date BETWEEN ? AND ?",
            (dfrom, dto),
        ).fetchone()["t"]
    )
    sales_count = conn.execute(
        "SELECT COUNT(*) c FROM invoices WHERE status='active' AND inv_date BETWEEN ? AND ?", (dfrom, dto)
    ).fetchone()["c"]
    purchases = r2(
        conn.execute(
            "SELECT COALESCE(SUM(total),0) t FROM purchases WHERE status='active' AND pur_date BETWEEN ? AND ?",
            (dfrom, dto),
        ).fetchone()["t"]
    )
    cash_in = r2(
        conn.execute(
            "SELECT COALESCE(SUM(amount),0) t FROM payments WHERE direction='in' AND status='active' "
            "AND pay_date BETWEEN ? AND ?",
            (dfrom, dto),
        ).fetchone()["t"]
    )
    cash_out = r2(
        conn.execute(
            "SELECT COALESCE(SUM(amount),0) t FROM payments WHERE direction='out' AND status='active' "
            "AND pay_date BETWEEN ? AND ?",
            (dfrom, dto),
        ).fetchone()["t"]
    )
    expenses = r2(
        conn.execute(
            "SELECT COALESCE(SUM(amount),0) t FROM vouchers WHERE vtype='payment' AND party_type='expense' "
            "AND status='active' AND v_date BETWEEN ? AND ?",
            (dfrom, dto),
        ).fetchone()["t"]
    )
    cogs = r2(
        conn.execute(
            "SELECT COALESCE(SUM(ii.qty * COALESCE(p0.cost_price,0)),0) t "
            "FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id "
            "LEFT JOIN products p0 ON p0.id=ii.product_id "
            "WHERE i.status='active' AND i.inv_date BETWEEN ? AND ?",
            (dfrom, dto),
        ).fetchone()["t"]
    )
    customers = customers_with_balances(conn)
    suppliers = suppliers_with_balances(conn)
    receivable = r2(sum(c["balance"] for c in customers if c["balance"] > 0))
    payable = r2(sum(s["balance"] for s in suppliers if s["balance"] > 0))
    stock = stock_map(conn)
    prods = conn.execute("SELECT * FROM products WHERE active=1").fetchall()
    inv_value = r2(sum(stock.get(p["id"], 0) * (p["cost_price"] or 0) for p in prods))
    low = []
    for p in prods:
        q = stock.get(p["id"], 0)
        if q <= (p["min_stock"] or 0):
            low.append(
                {
                    "id": p["id"],
                    "code": p["code"],
                    "name": p["name"],
                    "stock": r4(q),
                    "min_stock": p["min_stock"],
                    "status": stock_status(conn, p, q),
                }
            )
    # سلاسل زمنية
    daily = []
    for r in conn.execute(
        "SELECT inv_date d, ROUND(SUM(net),2) s, COUNT(*) c FROM invoices WHERE status='active' "
        "AND inv_date BETWEEN ? AND ? GROUP BY inv_date ORDER BY inv_date",
        (dfrom, dto),
    ):
        daily.append({"date": r["d"], "sales": r["s"], "count": r["c"]})
    monthly = []
    for r in conn.execute(
        "SELECT substr(inv_date,1,7) m, ROUND(SUM(net),2) s FROM invoices WHERE status='active' "
        "AND inv_date BETWEEN ? AND ? GROUP BY m ORDER BY m",
        (dfrom, dto),
    ):
        monthly.append({"month": r["m"], "sales": r["s"]})
    by_cat = []
    for r in conn.execute(
        "SELECT COALESCE(p0.category,'غير مصنف') cat, ROUND(SUM(ii.line_total),2) s "
        "FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id "
        "LEFT JOIN products p0 ON p0.id=ii.product_id "
        "WHERE i.status='active' AND i.inv_date BETWEEN ? AND ? GROUP BY cat ORDER BY s DESC",
        (dfrom, dto),
    ):
        by_cat.append({"name": r["cat"], "value": r["s"]})
    top = []
    for r in conn.execute(
        "SELECT ii.product_name name, ROUND(SUM(ii.line_total),2) s, ROUND(SUM(ii.qty),2) q "
        "FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id "
        "WHERE i.status='active' AND i.inv_date BETWEEN ? AND ? "
        "GROUP BY ii.product_name ORDER BY s DESC LIMIT 8",
        (dfrom, dto),
    ):
        top.append({"name": r["name"], "sales": r["s"], "qty": r["q"]})
    cashflow = []
    for r in conn.execute(
        "SELECT pay_date d, "
        " ROUND(SUM(CASE WHEN direction='in' THEN amount ELSE 0 END),2) cin, "
        " ROUND(SUM(CASE WHEN direction='out' THEN amount ELSE 0 END),2) cout "
        "FROM payments WHERE status='active' AND pay_date BETWEEN ? AND ? GROUP BY pay_date ORDER BY pay_date",
        (dfrom, dto),
    ):
        cashflow.append({"date": r["d"], "in": r["cin"], "out": r["cout"]})

    recent_inv = [
        dict(r)
        for r in conn.execute(
            "SELECT i.id,i.inv_no,i.inv_date,i.cust_name,i.net,i.status,"
            " COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id=i.id AND p.status='active' "
            " AND p.direction='in'),0) received FROM invoices i ORDER BY i.id DESC LIMIT 6"
        )
    ]
    for x in recent_inv:
        x["remaining"] = r2((x["net"] or 0) - (x["received"] or 0))
        x["pay_status"] = invoice_payment_status(conn, x["net"], x["received"])

    recent_v = [
        dict(r)
        for r in conn.execute(
            "SELECT id,voucher_no,vtype,v_date,party_name,amount,status FROM vouchers ORDER BY id DESC LIMIT 6"
        )
    ]
    return {
        "kpi": {
            "sales": sales,
            "sales_count": sales_count,
            "purchases": purchases,
            "cash_in": cash_in,
            "cash_out": cash_out,
            "receivable": receivable,
            "payable": payable,
            "inventory_value": inv_value,
            "active_customers": conn.execute("SELECT COUNT(*) c FROM customers WHERE active=1").fetchone()["c"],
            "expenses": expenses,
            "cogs": cogs,
            "gross_profit": r2(sales - cogs),
            "net_profit": r2(sales - cogs - expenses),
            "cash_balance": r2(cash_in - cash_out),
            "products": len(prods),
        },
        "daily": daily,
        "monthly": monthly,
        "by_category": by_cat,
        "top_products": top,
        "cashflow": cashflow,
        "low_stock": low[:10],
        "recent_invoices": recent_inv,
        "recent_vouchers": recent_v,
    }
