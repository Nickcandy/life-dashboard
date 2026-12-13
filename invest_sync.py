#!/usr/bin/env python3
"""投资笔记库 (myMD/03-投资) ⇄ 生活工作台 同步。

    python3 invest_sync.py push     # 笔记库 → 工作台：持仓、规则、逻辑卡（第一次导入，或在笔记库里改了持仓之后）
    python3 invest_sync.py pull     # 工作台 → 笔记库：holdings.json（旧的存 .bak）+ 05-工作台/工作台导出/
    python3 invest_sync.py sync     # 每天自动跑：笔记库里 holdings.json 改过且工作台没改 → push；否则 pull

工作台是持仓的主数据源；逻辑卡、交易、噪音日志、播客、月度复盘导出成 Markdown 副本，
笔记库里的 Claude（check.py、Skill）照样能读。
环境变量：INVEST_VAULT（默认 ~/Desktop/workspace/myMD/03-投资）、DASHBOARD_URL。
"""
import hashlib
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

VAULT = Path(os.environ.get("INVEST_VAULT", Path.home() / "Desktop/workspace/myMD/03-投资"))
URL = os.environ.get("DASHBOARD_URL", "https://23-100-105-54.sslip.io:8443").rstrip("/")
HOLDINGS = VAULT / "05-工作台" / "holdings.json"
RULES = VAULT / "01-当前情况" / "我的投资规则.md"
EXPORT = VAULT / "05-工作台" / "工作台导出"
STATE = VAULT / "05-工作台" / ".工作台同步状态.json"


def call(method, path, body=None):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"} if data else {})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def parse_card(md):
    """Split a 逻辑卡.md into the five questions. Keeps the full text so nothing is lost."""
    fm = {}
    m = re.match(r"^---\n(.*?)\n---\n", md, re.S)
    if m:
        for line in m.group(1).splitlines():
            k, _, v = line.partition(":")
            fm[k.strip()] = v.strip()
        md = md[m.end():]
    parts = re.split(r"^## Q(\d)[^\n]*\n", md, flags=re.M)
    q = [{"mine": "", "checked": ""} for _ in range(5)]
    for i in range(1, len(parts) - 1, 2):
        n, body = int(parts[i]) - 1, parts[i + 1].strip()
        if not 0 <= n < 5:
            continue
        mine = re.search(r"\*\*我的(?:初始)?回答[^*]*\*\*[：:]\s*(.+?)(?:\n\s*\n|$)", body, re.S)
        if mine:
            q[n]["mine"] = mine.group(1).strip()
            body = (body[:mine.start()] + body[mine.end():]).strip()
        q[n]["checked"] = body
    intro = parts[0].strip()
    return {"q": q, "falsify": [], "next_review": fm.get("next_review", ""), "notes": intro}


def push():
    h = json.loads(HOLDINGS.read_text(encoding="utf-8"))
    cards = []
    for p in h["positions"]:
        if p.get("card"):
            f = VAULT / p["card"]
            if f.exists():
                cards.append({"pos_id": p["id"], "name": p["name"], **parse_card(f.read_text(encoding="utf-8"))})
    payload = {"holdings": h, "rules_md": RULES.read_text(encoding="utf-8") if RULES.exists() else "", "cards": cards}
    out = call("POST", "/api/invest/import", payload)
    save_state(HOLDINGS.read_text(encoding="utf-8"), out.get("holdings_updated"))
    print(f"push ok: {len(h['positions'])} 个持仓, {len(cards)} 张逻辑卡, 规则 {len(payload['rules_md'])} 字")


def pull():
    data = call("GET", "/api/invest/export")
    if data.get("holdings"):
        text = json.dumps(data["holdings"], ensure_ascii=False, indent=1) + "\n"
        if HOLDINGS.exists() and HOLDINGS.read_text(encoding="utf-8") != text:
            HOLDINGS.with_suffix(".json.bak").write_text(HOLDINGS.read_text(encoding="utf-8"), encoding="utf-8")
        HOLDINGS.write_text(text, encoding="utf-8")
        save_state(text, data.get("holdings_updated"))
    EXPORT.mkdir(parents=True, exist_ok=True)
    (EXPORT / "README.md").write_text(
        "# 工作台导出\n\n这个文件夹由 `life-dashboard/invest_sync.py` 每天从生活工作台导出，是**只读副本**。\n"
        "要改逻辑卡、记交易、记噪音，在工作台的「投资」页里改；或者在这里让 Claude 改完后运行 `invest_sync.py push`。\n",
        encoding="utf-8")
    for rel, content in data.get("files", {}).items():
        f = EXPORT / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(content, encoding="utf-8")
    print(f"pull ok: holdings.json + {len(data.get('files', {}))} 个文件 → {EXPORT}")


def save_state(holdings_text, server_updated):
    STATE.write_text(json.dumps({"holdings_sha": sha(holdings_text), "server_updated": server_updated}), encoding="utf-8")


def sync():
    st = json.loads(STATE.read_text()) if STATE.exists() else {}
    local_changed = HOLDINGS.exists() and sha(HOLDINGS.read_text(encoding="utf-8")) != st.get("holdings_sha")
    if not st:
        return pull()
    server = call("GET", "/api/invest").get("holdings_updated")
    server_changed = server != st.get("server_updated")
    if local_changed and not server_changed:
        print("笔记库里的 holdings.json 改过了 → 推到工作台")
        return push()
    if local_changed and server_changed:
        conflict = HOLDINGS.with_name("holdings.冲突-笔记库版本.json")
        conflict.write_text(HOLDINGS.read_text(encoding="utf-8"), encoding="utf-8")
        print(f"两边都改了持仓：以工作台为准，笔记库的版本存到 {conflict.name}", file=sys.stderr)
    pull()


if __name__ == "__main__":
    {"push": push, "pull": pull, "sync": sync}.get(sys.argv[1] if len(sys.argv) > 1 else "sync", sync)()
