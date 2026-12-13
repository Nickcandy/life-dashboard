#!/usr/bin/env python3
"""把笔记库这一年新写/改过的笔记【标题】发给工作台，给年度回顾用（不发内容）。

  python3 cards/year_notes.py            # 今年
  python3 cards/year_notes.py 2026 --dry-run

跳过：隐藏目录、工作项目 skyinsights_neo（之前决定不导入）、名字里带账号/密钥/持仓/面试等的文件。
"""
import json
import os
import re
import sys
import urllib.request
from datetime import datetime
from pathlib import Path

VAULT = Path(os.environ.get("NOTES_VAULT", Path.home() / "Desktop/workspace/myMD"))
SERVER = os.environ.get("DASHBOARD_URL", "https://23-100-105-54.sslip.io:8443").rstrip("/")
SKIP_DIRS = re.compile(r"(^|/)(\.|node_modules|skyinsights_neo|工作台导出|财报原件)")
DENY_NAME = re.compile(r"账号|密钥|证件|token|Token|账本|持仓|余额|面试|求职|AGENTS\.md$|README\.md$|CLAUDE\.md$|SKILL\.md$")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    year = int(args[0]) if args else datetime.now().year
    out = []
    for f in VAULT.rglob("*.md"):
        rel = f.relative_to(VAULT).as_posix()
        if SKIP_DIRS.search(rel) or DENY_NAME.search(f.name):
            continue
        st = f.stat()
        born = datetime.fromtimestamp(getattr(st, "st_birthtime", st.st_mtime))
        mod = datetime.fromtimestamp(st.st_mtime)
        when, kind = (born, "new") if born.year == year else (mod, "edit") if mod.year == year else (None, None)
        if not when:
            continue
        parts = rel.split("/")
        folder = re.sub(r"^\d+-", "", parts[0]) if len(parts) > 1 else "根目录"
        out.append({"month": when.strftime("%Y-%m"), "folder": folder, "title": f.stem, "kind": kind})
    out.sort(key=lambda x: (x["month"], x["folder"]))
    if "--dry-run" in sys.argv:
        for x in out:
            print(x["month"], x["kind"], x["folder"], x["title"])
        print(len(out), "篇")
        return
    req = urllib.request.Request(SERVER + "/api/year/notes", method="PUT",
                                 data=json.dumps({"year": year, "notes": out[:600]}, ensure_ascii=False).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        print("ok", json.loads(r.read()))


if __name__ == "__main__":
    main()
