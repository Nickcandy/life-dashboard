#!/usr/bin/env python3
"""Turn notes from the myMD vault into knowledge cards on the dashboard server.

Only folders on the allowlist are read; files that look like they contain
secrets (keys, passwords, card numbers) are skipped. The server calls
DeepSeek, so the API key never leaves the server. Unchanged notes are skipped
(content hash), so re-running is cheap.

  python3 cards/sync_notes.py --dry-run          # list what would be sent
  python3 cards/sync_notes.py                    # sync notes + general topics
  python3 cards/sync_notes.py --include-work     # also include skyinsights_neo work notes
"""
import argparse
import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

DEFAULT_VAULT = Path.home() / "Desktop/workspace/myMD"
DEFAULT_SERVER = "http://23.100.105.54:8787"

# (folder or file glob relative to vault, domain). First match wins.
ALLOW = [
    ("04-学习/Web3", "Web3"),
    ("04-学习/英语", "英语"),
    ("04-学习/独立开发", "独立开发"),
    ("04-学习", "学习"),
    ("03-投资/02-学习与研究", "投资"),
    ("03-投资/04-研究对象", "投资"),
    ("03-投资/01-当前情况/我的投资规则.md", "投资"),
    ("03-投资/01-当前情况/投资前检查清单.md", "投资"),
    ("02-项目/链上数据底座-nano-indexer", "Web3"),
    ("02-项目/择股研究系统-finance-research-lab", "投资"),
    ("05-工具/常用命令.md", "程序员日常"),
    ("05-工具/AI编码提示词.md", "程序员日常"),
]
WORK = [("02-项目/skyinsights_neo/02-业务与基础", "工作"),
        ("02-项目/skyinsights_neo/03-系统与实现", "工作"),
        ("02-项目/skyinsights_neo/04-标签扩展", "工作")]
DENY_NAME = re.compile(r"账号|密钥|证件|token|Token|账本|持仓|余额|面试|求职|AGENTS\.md$|README\.md$")
SECRET = [re.compile(p) for p in (
    r"sk-[A-Za-z0-9]{20,}",                                           # API keys
    r"-----BEGIN [A-Z ]*PRIVATE KEY",                                 # PEM keys
    r"(?i)\b(password|passwd|api[_-]?key|secret|token)\s*[:=]\s*\S{6,}",
    r"密码\s*[:：]\s*\S{4,}",
    r"(?i)(私钥|private ?key|助记词|mnemonic|seed phrase)[^\n]{0,40}(0x)?[a-fA-F0-9]{64}",
    r"(卡号|银行卡|信用卡|card ?no)[^\n]{0,20}\d{12,19}",
    r"身份证[^\n]{0,20}\d{17}[\dXx]",
)]

GENERAL_TOPICS = [
    "Git 日常与救火（rebase、reset、reflog、cherry-pick、冲突处理）",
    "Linux 线上排查常用命令（top、ss、lsof、strace、journalctl、du/df）",
    "网络排查（DNS、TCP 握手与超时、HTTP 状态码、curl 调试技巧）",
    "SQL 与索引的实际使用（执行计划、慢查询、联合索引、事务隔离）",
    "Go 并发实践（goroutine 泄漏、context 取消、channel、sync 包、data race）",
    "日志、监控与可观测性（结构化日志、指标、链路追踪、告警设计）",
    "Docker 与容器日常（镜像分层、多阶段构建、容器排查）",
    "正则表达式与文本处理（grep/sed/awk/jq）",
    "时间、时区与时间戳的坑",
    "字符编码、浮点数与大数精度的坑（含 uint256 与 decimals）",
    "缓存实践（缓存穿透/击穿/雪崩、失效策略、一致性）",
    "消息队列使用中的常见坑（重复消费、顺序、积压、幂等消费）",
    "性能分析（pprof、火焰图、内存泄漏定位）",
    "安全基础（密钥管理、SQL 注入、SSRF、依赖漏洞）",
    "Shell 脚本与终端效率技巧",
    "API 设计与重试（幂等键、超时、退避、限流）",
]


def pick_domain(rel, rules):
    for prefix, domain in rules:
        if rel == prefix or rel.startswith(prefix.rstrip("/") + "/"):
            return domain
    return None


def collect(vault, include_work):
    rules = (WORK if include_work else []) + ALLOW
    notes, skipped = [], []
    for path in sorted(vault.rglob("*.md")):
        rel = path.relative_to(vault).as_posix()
        if any(part.startswith(".") for part in path.relative_to(vault).parts):
            continue
        domain = pick_domain(rel, rules)
        if not domain:
            continue
        if DENY_NAME.search(path.name):
            skipped.append((rel, "文件名命中排除规则"))
            continue
        text = path.read_text(errors="replace")
        if len(text.strip()) < 300:
            skipped.append((rel, "内容太短"))
            continue
        hit = next((p.pattern for p in SECRET if p.search(text)), None)
        if hit:
            skipped.append((rel, "疑似包含密钥/卡号，跳过"))
            continue
        notes.append({"path": rel, "title": path.stem, "domain": domain, "content": text})
    return notes, skipped


def post(server, path, payload, timeout=180):
    req = urllib.request.Request(f"{server}{path}", data=json.dumps(payload).encode(), method="POST",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--vault", type=Path, default=DEFAULT_VAULT)
    ap.add_argument("--server", default=DEFAULT_SERVER)
    ap.add_argument("--include-work", action="store_true", help="也导入 skyinsights_neo 工作笔记")
    ap.add_argument("--no-general", action="store_true", help="不生成计算机基础/程序员日常卡片")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--force", action="store_true", help="忽略内容哈希，全部重新生成")
    args = ap.parse_args()

    notes, skipped = collect(args.vault, args.include_work)
    print(f"将导入 {len(notes)} 篇笔记，跳过 {len(skipped)} 篇")
    for rel, why in skipped:
        print(f"  跳过 {rel}：{why}")
    if args.dry_run:
        for n in notes:
            print(f"  [{n['domain']}] {n['path']} ({len(n['content'])} 字)")
        return

    total, failed = 0, 0
    jobs = [("/api/cards/ingest", dict(n, force=args.force), n["path"]) for n in notes]
    if not args.no_general:
        jobs += [("/api/cards/general", {"topic": t, "domain": "程序员日常", "force": args.force}, f"通用：{t[:20]}")
                 for t in GENERAL_TOPICS]
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = {pool.submit(post, args.server, ep, payload): label for ep, payload, label in jobs}
        for f in as_completed(futures):
            label = futures[f]
            try:
                r = f.result()
                if r.get("status") == "updated":
                    total += r.get("cards", 0)
                    print(f"  ✓ {label}：{r.get('cards')} 张")
                else:
                    print(f"  · {label}：没有变化")
            except Exception as exc:  # report and continue
                failed += 1
                print(f"  ✗ {label}：{exc}", file=sys.stderr)
    removed = post(args.server, "/api/cards/prune", {"keep": [n["path"] for n in notes]}).get("removed", [])
    print(f"完成：新生成 {total} 张卡，失败 {failed} 篇，清理了 {len(removed)} 篇已删除/已排除笔记的卡片")


if __name__ == "__main__":
    main()
