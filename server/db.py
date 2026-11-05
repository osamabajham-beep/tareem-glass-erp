"""قاعدة البيانات والبنية الأساسية لنظام تريم للزجاج."""
import os
import sqlite3
import json
import hashlib
import secrets
import time
from datetime import datetime, date

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_PATH = os.path.join(DATA_DIR, "tareem.db")

SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

-- حماية من تكرار العمليات المرسلة من الأجهزة التي تعمل دون اتصال
CREATE TABLE IF NOT EXISTS idempotency (
  client_id TEXT PRIMARY KEY,
  endpoint  TEXT NOT NULL,
  response  TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sequences (
  name TEXT PRIMARY KEY,
  next_val INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT,
  unit TEXT NOT NULL DEFAULT 'م²',
  method TEXT NOT NULL DEFAULT 'AREA',
  sale_price REAL NOT NULL DEFAULT 0,
  cost_price REAL NOT NULL DEFAULT 0,
  box_linked INTEGER NOT NULL DEFAULT 0,
  sheets_per_box REAL,
  board_length REAL,
  board_width REAL,
  box_area REAL,
  min_stock REAL NOT NULL DEFAULT 0,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  notes TEXT,
  opening_balance REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  notes TEXT,
  opening_balance REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inv_no TEXT UNIQUE NOT NULL,
  inv_date TEXT NOT NULL,
  inv_time TEXT,
  customer_id INTEGER REFERENCES customers(id),
  cust_name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  net REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_inv_date ON invoices(inv_date);
CREATE INDEX IF NOT EXISTS idx_inv_cust ON invoices(customer_id);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  line INTEGER NOT NULL,
  product_id INTEGER REFERENCES products(id),
  code TEXT,
  product_name TEXT,
  unit TEXT,
  method TEXT NOT NULL DEFAULT 'AREA',
  length REAL,
  width REAL,
  pieces REAL,
  qty REAL NOT NULL DEFAULT 0,
  price REAL NOT NULL DEFAULT 0,
  line_total REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_item_inv ON invoice_items(invoice_id);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pur_no TEXT UNIQUE NOT NULL,
  pur_date TEXT NOT NULL,
  supplier_id INTEGER REFERENCES suppliers(id),
  supp_name TEXT NOT NULL,
  total REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pur_date ON purchases(pur_date);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  line INTEGER NOT NULL,
  product_id INTEGER REFERENCES products(id),
  code TEXT,
  product_name TEXT,
  boxes REAL,
  box_area REAL,
  qty REAL NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  line_total REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pitem_pur ON purchase_items(purchase_id);

CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_no TEXT UNIQUE NOT NULL,
  vtype TEXT NOT NULL,
  v_date TEXT NOT NULL,
  v_time TEXT,
  party_type TEXT NOT NULL,
  party_id INTEGER,
  party_name TEXT NOT NULL,
  expense_category TEXT,
  amount REAL NOT NULL DEFAULT 0,
  method TEXT,
  ref TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  cancelled_at TEXT,
  cancel_reason TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_v_date ON vouchers(v_date);
CREATE INDEX IF NOT EXISTS idx_v_type ON vouchers(vtype);

CREATE TABLE IF NOT EXISTS voucher_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_id INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,
  target_id INTEGER,
  target_no TEXT,
  amount REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_alloc_v ON voucher_allocations(voucher_id);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pay_date TEXT NOT NULL,
  pay_time TEXT,
  direction TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  method TEXT,
  party_type TEXT NOT NULL,
  party_id INTEGER,
  party_name TEXT,
  invoice_id INTEGER REFERENCES invoices(id),
  purchase_id INTEGER REFERENCES purchases(id),
  voucher_id INTEGER REFERENCES vouchers(id),
  source TEXT NOT NULL DEFAULT 'document',
  expense_category TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pay_inv ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_pay_pur ON payments(purchase_id);
CREATE INDEX IF NOT EXISTS idx_pay_v ON payments(voucher_id);
CREATE INDEX IF NOT EXISTS idx_pay_party ON payments(party_type, party_id);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  move_date TEXT NOT NULL,
  move_time TEXT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  code TEXT,
  type TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 0,
  ref_type TEXT,
  ref_no TEXT,
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mv_prod ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_mv_date ON stock_movements(move_date);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  user TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  details TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  mime TEXT,
  data BLOB,
  created_at TEXT
);
"""

DEFAULT_SETTINGS = {
    "WorkshopName": "تريم للزجاج",
    "Phone": "777621767",
    "WhatsApp": "777621767",
    "Address": "فوة - الإنشاءات",
    "Currency": "ر.س",
    "InvPrefix": "INV-",
    "InvStart": "1",
    "InvDigits": "5",
    "AllowNegativeStock": "لا",
    "InvoiceFooterText": "شكراً لتعاملكم معنا ( تـــريـــم للزجـــاج ، للتواصل 777621767 )",
    "PrintTitle": "فاتورة مبيعات",
    "PrintOrientation": "Portrait",
    "PurPrefix": "PUR-",
    "PurDigits": "5",
    "RcpPrefix": "RCV-",
    "PayPrefix": "PAY-",
    "LowStockLabel": "منخفض",
    "OutLabel": "نفد",
    "GoodLabel": "جيد",
    "TaxNumber": "",
    "LogoFileId": "",
    "DefaultInvoiceNotes": "",
}


def connect():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=30, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def now_str():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def today_str():
    return date.today().strftime("%Y-%m-%d")


def r2(v):
    try:
        return round(float(v or 0) + 1e-9, 2)
    except Exception:
        return 0.0


def r4(v):
    try:
        return round(float(v or 0) + 1e-9, 4)
    except Exception:
        return 0.0


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120000)
    return f"pbkdf2$120000${salt}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt, digest = stored.split("$")
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iters))
        return secrets.compare_digest(dk.hex(), digest)
    except Exception:
        return False


def init_db(force: bool = False):
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = connect()
    conn.executescript(SCHEMA)
    conn.execute("BEGIN")
    for k, v in DEFAULT_SETTINGS.items():
        conn.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)", (k, v))
    row = conn.execute("SELECT COUNT(*) c FROM users").fetchone()
    if row["c"] == 0:
        conn.execute(
            "INSERT INTO users(username,full_name,role,password_hash,active,created_at) VALUES(?,?,?,?,1,?)",
            ("admin", "مدير النظام", "admin", hash_password("admin123"), now_str()),
        )
        conn.execute(
            "INSERT INTO users(username,full_name,role,password_hash,active,created_at) VALUES(?,?,?,?,1,?)",
            ("accountant", "المحاسب", "accountant", hash_password("acc123"), now_str()),
        )
        conn.execute(
            "INSERT INTO users(username,full_name,role,password_hash,active,created_at) VALUES(?,?,?,?,1,?)",
            ("sales", "موظف المبيعات", "sales", hash_password("sales123"), now_str()),
        )
        conn.execute(
            "INSERT INTO users(username,full_name,role,password_hash,active,created_at) VALUES(?,?,?,?,1,?)",
            ("store", "موظف المخزون", "inventory", hash_password("store123"), now_str()),
        )
    seqs = {
        "invoice": int(get_setting(conn, "InvStart", "1")),
        "purchase": 1,
        "receipt": 1,
        "payment": 1,
        "customer": 1,
        "supplier": 1,
        "movement": 1,
    }
    for name, val in seqs.items():
        conn.execute("INSERT OR IGNORE INTO sequences(name,next_val) VALUES(?,?)", (name, val))
    conn.execute("COMMIT")
    conn.close()


def get_setting(conn, key, default=""):
    row = conn.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    if row is None or row["value"] is None:
        return default
    return row["value"]


def all_settings(conn):
    return {r["key"]: r["value"] for r in conn.execute("SELECT key,value FROM settings")}


def set_setting(conn, key, value):
    conn.execute(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, "" if value is None else str(value)),
    )


def next_number(conn, kind: str, prefix: str, digits: int = 5) -> str:
    """يرجع الرقم التالي من التسلسل بدون استهلاكه (للعرض)."""
    row = conn.execute("SELECT next_val FROM sequences WHERE name=?", (kind,)).fetchone()
    val = row["next_val"] if row else 1
    return f"{prefix}{str(int(val)).zfill(int(digits))}"


def consume_number(conn, kind: str, prefix: str, digits: int = 5) -> str:
    row = conn.execute("SELECT next_val FROM sequences WHERE name=?", (kind,)).fetchone()
    if row is None:
        val = 1
        conn.execute("INSERT INTO sequences(name,next_val) VALUES(?,?)", (kind, val + 1))
    else:
        val = row["next_val"]
        conn.execute("UPDATE sequences SET next_val=? WHERE name=?", (val + 1, kind))
    return f"{prefix}{str(int(val)).zfill(int(digits))}"


def sync_sequence(conn, kind: str, used_value: int):
    row = conn.execute("SELECT next_val FROM sequences WHERE name=?", (kind,)).fetchone()
    cur = row["next_val"] if row else 1
    if used_value + 1 > cur:
        conn.execute(
            "INSERT INTO sequences(name,next_val) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET next_val=excluded.next_val",
            (kind, used_value + 1),
        )


def audit(conn, user, action, entity="", entity_id="", details=None):
    conn.execute(
        "INSERT INTO audit_log(at,user,action,entity,entity_id,details) VALUES(?,?,?,?,?,?)",
        (now_str(), user or "system", action, entity, str(entity_id), json.dumps(details, ensure_ascii=False) if details is not None else None),
    )


def rows_to_dicts(rows):
    return [dict(r) for r in rows]
