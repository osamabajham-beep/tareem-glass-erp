#!/usr/bin/env python3
"""استخراج بيانات نظام تريم القديم من ملف Excel وإنتاج ملف JSON للاستيراد.

الاستخدام:
    python3 tools/extract_excel.py "اخر نظام مع سندات القبض والصرف والكشف.xlsm" data/import/tareem_excel_data.json

يقوم بقراءة الأوراق (المنتجات، العملاء، الموردون، DB_Invoices, DB_InvoiceItems,
DB_StockMovements, DB_Vouchers, DB_VoucherAlloc, DB_Settings, DB_Stock ...)
ثم يفحص التكرار والمراجع الناقصة قبل الإخراج.
"""
import datetime, json, sys
import openpyxl


def rows(wb, name):
    ws = wb[name]
    out = []
    for r in ws.iter_rows(values_only=True):
        if all(c is None or str(c).strip() == "" for c in r):
            continue
        out.append(list(r))
    return out


def num(v, d=4):
    if v is None or str(v).strip() == "":
        return None
    try:
        return round(float(v), d)
    except Exception:
        return None


def dt(v):
    if isinstance(v, datetime.datetime):
        return v.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(v, datetime.date):
        return v.strftime("%Y-%m-%d")
    return None


def num2(v, d=4):
    if v is None or str(v).strip() in ("", "None"):
        return None
    try:
        return round(float(v), d)
    except Exception:
        return None


def extract(path):
    wb = openpyxl.load_workbook(path, data_only=True)

    st = {}
    for r in rows(wb, "DB_Settings")[1:]:
        if r[0]:
            st[str(r[0]).strip()] = r[1]

    products = []
    for r in rows(wb, "المنتجات")[1:]:
        if not r[0] or not r[1]:
            continue
        products.append(dict(
            code=str(r[0]).strip(), name=str(r[1]).strip(), category=(r[2] or "").strip(),
            unit=(r[3] or "م²"), method=(r[4] or "AREA"), salePrice=num(r[5], 2) or 0,
            costPrice=num(r[6], 2) or 0, boxLinked=(str(r[7]).strip() == "نعم"),
            sheetsPerBox=num(r[8], 2), boardLength=num(r[9], 3), boardWidth=num(r[10], 3),
            boxArea=num(r[11], 4), minStock=num(r[12], 2) or 0, notes=r[13],
            status=(r[14] or "فعال")))

    customers = []
    for r in rows(wb, "العملاء")[1:]:
        if not r[0]:
            continue
        customers.append(dict(
            code=str(r[0]).strip(), name=r[1],
            phone=(str(r[2]).strip() if r[2] is not None else ""),
            address=r[3] or "", notes=r[4] or "", status=(r[5] or "فعال")))

    suppliers = []
    for r in rows(wb, "الموردون")[1:]:
        if not r[0]:
            continue
        suppliers.append(dict(
            code=str(r[0]).strip(), name=r[1],
            phone=(str(r[2]).strip() if r[2] is not None else ""),
            address=r[3] or "", notes=r[4] or "", status=(r[5] or "فعال")))

    stock = []
    for r in rows(wb, "DB_Stock")[1:]:
        if not r[0]:
            continue
        stock.append(dict(code=str(r[0]).strip(), qtyM2=num(r[2], 4) or 0,
                          boxArea=num(r[3], 4), minStock=num(r[5], 2) or 0))

    cats = [str(r[0]).strip() for r in rows(wb, "DB_Categories")[1:] if r[0]]
    units = [str(r[0]).strip() for r in rows(wb, "DB_Units")[1:] if r[0]]

    invoices = []
    for r in rows(wb, "DB_Invoices")[1:]:
        if not r[0]:
            continue
        invoices.append(dict(
            invNo=str(r[0]).strip(), date=dt(r[1]), time=str(r[2]) if r[2] else None,
            custCode=str(r[3]).strip() if r[3] is not None else None, custName=r[4],
            phone=str(r[5]) if r[5] else "", subtotal=num(r[6], 2) or 0,
            discount=num(r[7], 2) or 0, net=num(r[8], 2) or 0, paid=num(r[9], 2) or 0,
            payStatus=r[11], status=(r[12] or "Active"), notes=r[13], user=r[14], items=[]))

    imap = {i["invNo"]: i for i in invoices}
    for r in rows(wb, "DB_InvoiceItems")[1:]:
        if not r[0]:
            continue
        inv = imap.get(str(r[0]).strip())
        if not inv:
            continue
        inv["items"].append(dict(
            line=int(r[1] or 0), code=str(r[2] or "").strip(), name=r[3], unit=r[4],
            method=r[5], length=num(r[6], 3), width=num(r[7], 3), count=num(r[8], 3),
            qty=num(r[9], 4), price=num(r[10], 2), total=num(r[11], 2),
            status=r[12] or "Active"))

    moves = []
    for r in rows(wb, "DB_StockMovements")[1:]:
        if r[0] is None:
            continue
        moves.append(dict(id=int(r[0]), date=dt(r[1]), time=str(r[2]) if r[2] else None,
                          code=str(r[3]).strip(), type=r[4], qty=num(r[5], 4) or 0,
                          ref=r[6], user=r[7], notes=r[8] or ""))

    vouchers = []
    for r in rows(wb, "DB_Vouchers")[1:]:
        if not r[0]:
            continue
        vouchers.append(dict(
            no=str(r[0]).strip(), type=r[1], date=dt(r[2]), time=str(r[3]) if r[3] else None,
            partyType=r[4], partyCode=str(r[5]).strip() if r[5] is not None else None,
            partyName=r[6], amount=num(r[7], 2) or 0, method=r[8], ref=r[9] or "",
            desc=r[10] or "", user=r[11], status=r[12] or "Active", allocs=[]))

    vmap = {v["no"]: v for v in vouchers}
    for r in rows(wb, "DB_VoucherAlloc")[1:]:
        if not r[0]:
            continue
        v = vmap.get(str(r[0]).strip())
        if not v:
            continue
        v["allocs"].append(dict(targetType=r[1], targetNo=str(r[2]).strip(),
                                amount=num(r[3], 2) or 0))

    purchases = []
    for r in rows(wb, "DB_Purchases")[1:]:
        if not r[0]:
            continue
        purchases.append(dict(no=str(r[0]).strip(), date=dt(r[1]),
                              suppCode=str(r[2] or "").strip(), suppName=r[3],
                              total=num(r[4], 2) or 0, notes=r[6] or "",
                              status=r[7] or "Active", items=[]))

    return dict(
        meta=dict(source=path.split("/")[-1],
                  extracted=datetime.datetime.now().strftime("%Y-%m-%d %H:%M")),
        settings={k: v for k, v in st.items()},
        categories=cats, units=units, products=products, customers=customers,
        suppliers=suppliers, stock=stock, invoices=invoices,
        stockMovements=moves, purchases=purchases, vouchers=vouchers)


def validate(data):
    issues = []
    pcodes = {p["code"] for p in data["products"]}
    ccodes = {c["code"] for c in data["customers"]}
    invnos = [i["invNo"] for i in data["invoices"]]
    if len(invnos) != len(set(invnos)):
        issues.append("أرقام فواتير مكررة")
    for i in data["invoices"]:
        if not i["items"]:
            issues.append(f"{i['invNo']}: بدون بنود")
        s = round(sum(x["total"] or 0 for x in i["items"]), 2)
        if abs(s - (i["subtotal"] or 0)) > 0.05:
            issues.append(f"{i['invNo']}: مجموع البنود {s} ≠ الإجمالي {i['subtotal']}")
        if i["custCode"] and i["custCode"] not in ccodes:
            issues.append(f"{i['invNo']}: عميل غير موجود {i['custCode']}")
        for it in i["items"]:
            if it["code"] not in pcodes:
                issues.append(f"{i['invNo']}: منتج غير موجود {it['code']}")
    for v in data["vouchers"]:
        tot = round(sum(a["amount"] for a in v["allocs"]), 2)
        if tot - v["amount"] > 0.01:
            issues.append(f"{v['no']}: التخصيصات {tot} تتجاوز مبلغ السند {v['amount']}")
    return issues


if __name__ == "__main__":
    src = sys.argv[1]
    dst = sys.argv[2] if len(sys.argv) > 2 else "data/import/tareem_excel_data.json"
    data = extract(src)
    issues = validate(data)
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"تم استخراج: {len(data['products'])} منتج، {len(data['customers'])} عميل، "
          f"{len(data['invoices'])} فاتورة، {len(data['vouchers'])} سند، "
          f"{len(data['movements']) if 'movements' in data else len(data['stockMovements'])} حركة")
    print("مشاكل:", len(issues))
    for x in issues[:20]:
        print(" -", x)
    print("تم الحفظ في", dst)
