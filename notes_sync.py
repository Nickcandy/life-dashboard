#!/usr/bin/env python3
"""Send the myMD vault's Markdown notes to the dashboard so the assistant can search them.

    python3 notes_sync.py --dry-run          # list what would be sent / skipped
    python3 notes_sync.py                    # sync (only changed notes are uploaded)
    python3 notes_sync.py --include 08-职业发展 # also send a folder that is excluded by default

Excluded by default: hidden folders, career/job-search and interview notes, work-project notes,
env/credential files, and any file that looks like it contains a key, password or card number.
Env: MYMD_VAULT (default ~/Desktop/workspace/myMD), DASHBOARD_URL.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import urllib.request
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "cards"))
from sync_notes import SECRET  # noqa: E402  same secret patterns as the knowledge cards

VAULT = Path(os.environ.get("MYMD_VAULT", Path.home() / "Desktop/workspace/myMD"))
URL = os.environ.get("DASHBOARD_URL", "https://23-100-105-54.sslip.io:8443").rstrip("/")
EXCLUDE = [
    "08-职业发展",                       # 求职、面试准备——AI 走的是公司网关，默认不发
    "90-归档/求职", "90-归档/面试笔记", "90-归档/工作项目",
    "02-项目/skyinsights_neo",           # 工作笔记（之前说过先不导入）
    "05-工具/env", "03-投资/05-工作台/工作台导出", "Users",
]
DENY_NAME = re.compile(r"账号|密钥|密码|证件|token|Token|\.env|财报原件")
MAX_BYTES = 400_000


def collect(include):
    out, skipped = [], []
    excl = [e for e in EXCLUDE if not any(e == i or e.startswith(i.rstrip("/") + "/") or i.startswith(e) for i in include)]
    for p in sorted(VAULT.rglob("*.md")):
        rel = p.relative_to(VAULT).as_posix()
        if any(part.startswith(".") for part in rel.split("/")):
            continue
        if any(rel == e or rel.startswith(e + "/") for e in excl):
            skipped.append((rel, "默认不发的文件夹"))
            continue
        if DENY_NAME.search(rel):
            skipped.append((rel, "文件名像账号/密钥"))
            continue
        if p.stat().st_size > MAX_BYTES:
            skipped.append((rel, "太大"))
            continue
        text = p.read_text(encoding="utf-8", errors="replace")
        if any(rx.search(text) for rx in SECRET):
            skipped.append((rel, "疑似含密钥/卡号"))
            continue
        title = p.stem
        m = re.search(r"^#\s+(.+)$", text, re.M)
        if m and len(m.group(1)) < 80:
            title = m.group(1).strip()
        out.append({"path": rel, "title": title, "folder": rel.rsplit("/", 1)[0] if "/" in rel else "",
                    "mtime": datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                    "sha": hashlib.sha256(text.encode()).hexdigest()[:20], "content": text})
    return out, skipped


def call(method, path, body=None):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"} if data else {})
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.loads(r.read())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--include", action="append", default=[], help="也发送这个默认排除的文件夹")
    a = ap.parse_args()
    files, skipped = collect(a.include)
    if a.dry_run:
        by = {}
        for f in files:
            k = "/".join(f["path"].split("/")[:2]) if f["path"].count("/") >= 2 else f["path"].split("/")[0]
            by[k] = by.get(k, 0) + 1
        for k, n in sorted(by.items()):
            print(f"  发送 {n:4d}  {k}")
        reasons = {}
        for rel, why in skipped:
            reasons.setdefault(why, []).append(rel)
        for why, rels in reasons.items():
            print(f"  跳过 {len(rels):4d}  {why}：{'、'.join(r.split('/')[-1] for r in rels[:5])}{' …' if len(rels) > 5 else ''}")
        print(f"共 {len(files)} 篇，{sum(len(f['content']) for f in files):,} 字")
        return
    have = call("GET", "/api/notes/state")["state"]
    todo = [f for f in files if have.get(f["path"]) != f["sha"]]
    batch, size = [], 0
    for f in todo:
        batch.append(f)
        size += len(f["content"])
        if size > 1_500_000 or len(batch) >= 60:
            call("POST", "/api/notes/sync", {"files": batch})
            batch, size = [], 0
    res = call("POST", "/api/notes/sync", {"files": batch, "keep": [f["path"] for f in files]})
    print(f"notes ok: 上传 {len(todo)} 篇（共 {res['notes']} 篇），删除 {res['removed']} 篇；语义索引 {res['embedded']}/{res['chunks']}")


if __name__ == "__main__":
    main()
