"""النسخ الاحتياطي التلقائي لقاعدة بيانات نظام تريم.

المبدأ:
  - النسخة = ملف SQLite مستقل مأخوذ عبر واجهة SQLite الرسمية (backup API)
    وليس نسخ ملف خام، حتى لا يخرج ملف تالف أثناء الكتابة.
  - يُسجَّل لكل نسخة: الاسم، التاريخ، الحجم، عدد الفواتير، وسبب الإنشاء.
  - التناوب (retention): نحتفظ بآخر N نسخة (افتراضياً 30) ونحذف الأقدم.
  - الجدولة: خيط خفيف داخل الخادم يفحص كل دقيقة إن حان موعد النسخة.
  - الاستعادة: نأخذ نسخة أمان من الحالة الحالية أولاً، ثم نستبدل الملف.
"""
import os
import shutil
import sqlite3
import threading
import time
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.join(BASE_DIR, "data", "tareem.db")
BACKUP_DIR = os.path.join(BASE_DIR, "data", "backups")

_LOCK = threading.Lock()


def ensure_dir():
    os.makedirs(BACKUP_DIR, exist_ok=True)
    return BACKUP_DIR


def _stamp():
    return datetime.now().strftime("%Y%m%d_%H%M%S")


def _human(size):
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024:
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024.0
    return f"{size:.1f} TB"


def _counts(path):
    """إحصاء سريع لمحتوى النسخة — يُستخدم للعرض والتأكيد."""
    out = {}
    try:
        con = sqlite3.connect(path)
        out["invoices"] = out["count"] = 0
        for t in ("invoices", "customers", "suppliers", "products", "vouchers", "purchases"):
            try:
                out[t] = con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
            except Exception:
                out[t] = 0
        out["count"] = out.get("invoices", 0)
        con.close()
    except Exception:
        out.setdefault("count", 0)
    return out


def create_backup(reason="يدوي", keep=None, label=None):
    """إنشاء نسخة احتياطية. يُرجع بيانات النسخة أو يرفع استثناء."""
    ensure_dir()
    with _LOCK:
        if not os.path.exists(DB_PATH):
            raise FileNotFoundError("قاعدة البيانات غير موجودة بعد")
        name = label or f"tareem_{_stamp()}_{reason.replace(' ', '_')}.db"
        target = os.path.join(BACKUP_DIR, name)
        src = sqlite3.connect(DB_PATH)
        dst = sqlite3.connect(target)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        size = os.path.getsize(target)
        info = {
            "name": name,
            "created_at": os.path.getmtime(target),
            "size": size,
            "size_h": human_size(size),
            "reason": reason,
        }
        info.update(count_info(target))
        metadata = {
            "invoices": info.get("invoices", 0),
            "customers": info.get("customers", 0),
            "products": info.get("products", 0),
            "vouchers": info.get("vouchers", 0),
        }
        # كتابة ملف وصف جانبي ليعيش مع النسخة
        try:
            import json

            with open(target + ".json", "w", encoding="utf-8") as f:
                json.dump({**info, "metadata": metadata}, f, ensure_ascii=False, indent=2)
        except Exception:
            pass
        if keep:
            prune(keep)
        return {**info, "metadata": metadata}


def human_size(n):
    return _human(n)


def count_info(path):
    return _counts(path)


def list_backups():
    ensure_dir()
    items = []
    for fn in os.listdir(BACKUP_DIR):
        if not fn.endswith(".db"):
            continue
        full = os.path.join(BACKUP_DIR, fn)
        try:
            st = os.stat(full)
        except FileNotFoundError:
            continue
        meta = {}
        jf = full + ".json"
        if os.path.exists(jf):
            try:
                import json

                with open(jf, encoding="utf-8") as f:
                    meta = json.load(f)
            except Exception:
                meta = {}
        items.append(
            {
                "name": fn,
                "created_at": st.st_mtime,
                "created_at_str": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M"),
                "size": st.st_size,
                "size_h": _human(st.st_size),
                "reason": meta.get("reason", ""),
                "invoices": meta.get("invoices") or meta.get("metadata", {}).get("invoices", None),
                "customers": meta.get("customers") or meta.get("metadata", {}).get("customers", None),
            }
        )
    items.sort(key=lambda x: x["created_at"], reverse=True)
    return items


def prune(keep=30):
    items = list_backups()
    removed = []
    for it in items[keep:]:
        full = os.path.join(BACKUP_DIR, it["name"])
        for p in (full, full + ".json"):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except Exception:
                pass
        removed.append(it["name"])
    return removed


def delete_backup(name):
    if "/" in name or "\\" in name or ".." in name:
        raise ValueError("اسم ملف غير صالح")
    full = os.path.join(BACKUP_DIR, name)
    if not os.path.exists(full):
        raise FileNotFoundError("النسخة غير موجودة")
    os.remove(full)
    if os.path.exists(full + ".json"):
        try:
            os.remove(full + ".json")
        except Exception:
            pass
    return True


def restore_backup(name):
    """استعادة نسخة. تأخذ نسخة أمان من الحالة الحالية قبل الاستبدال."""
    if "/" in name or "\\" in name or ".." in name:
        raise ValueError("اسم ملف غير صالح")
    full = os.path.join(BACKUP_DIR, name)
    if not os.path.exists(full):
        raise FileNotFoundError("النسخة غير موجودة")

    # 1) نسخة أمان من الحالة الراهنة (قبل أي استبدال)
    safety = None
    try:
        safety = create_backup(reason="قبل الاستعادة", keep=None)["name"]
    except Exception:
        safety = None

    # 2) استبدال آمن: نحذف ملفات WAL/SHM ثم ننسخ
    for suffix in ("-wal", "-shm"):
        p = DB_PATH + suffix
        try:
            if os.path.exists(p):
                os.remove(p)
        except Exception:
            pass
    shutil.copyfile(full, DB_PATH)
    return {"ok": True, "restored": name, "safety": safety}


# ------------------------------------------------------------------ scheduler
_state = {"thread": None, "stop": False}
_last_run = {"date": None}


def _read_setting(key, default):
    try:
        con = sqlite3.connect(DB_PATH)
        try:
            row = con.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
            return row[0] if row else default
        finally:
            con.close()
    except Exception:
        return default


def _scheduler_loop(interval=60):
    while not _state["stop"]:
        try:
            enabled = str(_read_setting("BackupAuto", "نعم")).strip() in ("نعم", "1", "true", "yes")
            if enabled:
                freq = str(_read_setting("BackupFreq", "daily")).strip()
                hour = int(_read_setting("BackupHour", "23") or 23)
                keep = int(_read_setting("BackupKeep", "30") or 30)
                now = datetime.now()
                today = now.strftime("%Y-%m-%d")
                should = False
                if freq == "daily" and now.hour >= hour and _last_run["date"] != today:
                    should = True
                if freq == "weekly" and now.weekday() == 5 and now.hour >= hour and _last_run["date"] != today:
                    should = True
                if freq == "hourly":
                    slot = now.strftime("%Y-%m-%d %H")
                    if _last_run.get("hour") != slot:
                        _last_run["hour"] = slot
                        should = True
                if should:
                    try:
                        create_backup(reason="تلقائي", keep=keep)
                        _last_run["date"] = today
                    except Exception:
                        pass
        except Exception:
            pass
        time.sleep(interval)


def start_scheduler():
    if _state["thread"] and _state["thread"].is_alive():
        return
    _state["stop"] = False
    t = threading.Thread(target=_scheduler_loop, name="backup-scheduler", daemon=True)
    t.start()
    _state["thread"] = t


def stop_scheduler():
    _state["stop"] = True


def stats():
    items = list_backups()
    total = sum(i["size"] for i in items)
    return {
        "count": len(items),
        "total_size": total,
        "total_size_h": _human(total),
        "latest": items[0] if items else None,
        "dir": BACKUP_DIR,
    }
