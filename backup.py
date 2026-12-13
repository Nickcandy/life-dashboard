#!/usr/bin/env python3
"""Daily snapshot of the dashboard database.

Writes backups/daily/life-YYYY-MM-DD.db.gz (SQLite online backup + integrity
check, then gzip) and keeps the newest BACKUP_KEEP files (default 30).
Run by the life-dashboard-backup.timer systemd unit; the Mac pulls the folder
with backup/pull.sh so a copy survives if the server disappears.
"""
import gzip
import os
import shutil
import sqlite3
import sys
import tempfile
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
DB = Path(os.environ.get("LIFE_DB", ROOT / "data" / "life.db"))
OUT = Path(os.environ.get("BACKUP_DIR", ROOT / "backups" / "daily"))
KEEP = int(os.environ.get("BACKUP_KEEP", "30"))


def main():
    if not DB.exists():
        sys.exit(f"database not found: {DB}")
    OUT.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(ZoneInfo("Asia/Shanghai")).strftime("%Y-%m-%d")
    target = OUT / f"life-{stamp}.db.gz"
    with tempfile.TemporaryDirectory() as tmp:
        snap = Path(tmp) / "life.db"
        src, dst = sqlite3.connect(DB), sqlite3.connect(snap)
        with dst:
            src.backup(dst)
        src.close()
        status = dst.execute("PRAGMA integrity_check").fetchone()[0]
        counts = {t: dst.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("items", "days", "entries", "goals")}
        dst.close()
        if status != "ok":
            sys.exit(f"integrity check failed: {status}")
        partial = target.with_suffix(".gz.tmp")
        with open(snap, "rb") as f, gzip.open(partial, "wb") as g:
            shutil.copyfileobj(f, g)
        os.replace(partial, target)
    target.chmod(0o644)
    for old in sorted(OUT.glob("life-*.db.gz"))[:-KEEP]:
        old.unlink()
    print(f"backup ok: {target.name} {target.stat().st_size} bytes {counts}")


if __name__ == "__main__":
    main()
