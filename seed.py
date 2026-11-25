"""تجهيز قاعدة البيانات مع استيراد بيانات Excel الأصلية."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db import init_db, connect
from migrate import migrate_from_json

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "import", "tareem_excel_data.json")

def main():
    init_db()
    conn = connect()
    try:
        if conn.execute("SELECT COUNT(*) c FROM invoices").fetchone()["c"] > 0:
            print("البيانات موجودة مسبقاً — تم التخطي")
            return
        with open(DATA, encoding="utf-8") as f:
            payload = json.load(f)
        conn.execute("BEGIN")
        res = migrate_from_json(conn, payload, "admin")
        conn.execute("COMMIT" if res.get("ok") else "ROLLBACK")
        print("seed:", res.get("ok"), res.get("created"))
    finally:
        conn.close()

if __name__ == "__main__":
    main()
