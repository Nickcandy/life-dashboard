"""The assistant: an AI loop with tools over everything in the dashboard (items, journal, scores,
investment, myMD notes). Used by WeChat and the web chat panel.

    a = Assistant(store, invest, notes)
    a.ask("上周我睡得怎么样？", history=[...]) -> {"answer", "writes", "tools", "seconds"}
"""
import json
import re
from copy import copy
import time
from datetime import datetime, timedelta

import ai
from store import TZ, parse_day, today, week_start

WEEKDAYS = "一二三四五六日"
MAX_ROUNDS = 8


def tool_markup(text):
    compact = re.sub(r"[\s|｜_]", "", str(text)).lower()
    return any(tag in compact for tag in ("<dsml", "</dsml", "<toolcall", "</toolcall",
                                          "<functioncall", "<invokename=", "<parametername="))

SYSTEM = """你是用户的私人助理，接在他自己的"生活工作台"里。工作台里有：待办/日程/购物清单、每天的总结和随手记、每日打分、每周目标和周回顾、
投资（持仓、他自己写的投资规则、逻辑卡、交易和噪音日志），以及他 Obsidian 笔记库 myMD 的全文。

做事方式：
1. 先用工具查，再回答。不要凭印象或常识编造他的数据；查不到就直说"没查到"，并说你查了哪里。
2. 涉及时间（上周、这个月、上次）先按日历换算成具体日期再查。一次能并行调用多个工具就并行。
3. 笔记相关：先 search_notes（给 2–5 个关键词，包括同义词/英文写法），看摘要不够再 read_note 读全文；回答时说出处（笔记标题）。
4. 投资：只按他自己写的规则和工作台里的数据说话——可以说明哪条规则被触发、按规则该做什么、数据是什么；
   不做规则以外的个性化买卖建议，不预测涨跌。被问"该不该买/卖"时，就把他的规则套上去给结论，并说明这是"按你的规则"。
5. 写入（record / edit_item / set_scores）只在用户明确要你记、改、打分时才做；只是提问时绝不写入。改完在回答里说清楚改了什么。
6. 回答用中文，口语、具体、简洁。会发到微信，微信不渲染 Markdown：不要用表格和 # 标题，不要用 ** 加粗，列表用"·"。
   一般不超过 300 字；用户要详细时可以更长。不要说"如需更多帮助"之类的客套话。"""

S = lambda **props: {"type": "object", "properties": props}
STR = {"type": "string"}
DAY = {"type": "string", "description": "YYYY-MM-DD"}

TOOLS = [
    ("daily_plans", "查询每日计划、今天打卡和本周进度。target=0 表示每天。创建或调整重复计划请引导到今天页每日计划的 AI 填写，不要代建普通待办。",
     {"type": "object", "properties": {}}),
    ("overview", "今天的概况：日期、今天/明天的日程待办、过期未完成、未排期、本周目标、今天的打分。", S()),
    ("find_items", "查待办/日程/购物清单。可按关键词、日期范围、类型、状态过滤。返回 id，后续改动要用。",
     S(keyword=STR, **{"from": DAY, "to": DAY}, kind={"type": "string", "enum": ["todo", "event", "shopping"]},
       status={"type": "string", "enum": ["open", "done", "all"]})),
    ("journal", "某段时间每天的记录：当天总结、明天打算、随手记、完成的事、打分。最多 31 天。",
     {"type": "object", "properties": {"from": DAY, "to": DAY}, "required": ["from", "to"]}),
    ("search_journal", "在所有日记类记录（每日总结、随手记、待办日程的标题和备注）里搜关键词，找某件事发生在哪天。",
     {"type": "object", "properties": {"keywords": {"type": "array", "items": STR}, "from": DAY, "to": DAY},
      "required": ["keywords"]}),
    ("scores", "每日打分的统计（各维度平均分、最高最低的日子、每天的分数）。",
     {"type": "object", "properties": {"from": DAY, "to": DAY}, "required": ["from", "to"]}),
    ("weekly_reviews", "最近几周 AI 写的周回顾。", S(limit={"type": "integer"})),
    ("search_notes", "搜索 myMD 笔记库全文（关键词 + 语义）。返回笔记路径、标题、片段。",
     {"type": "object", "properties": {"query": {"type": "string", "description": "用一句话描述要找什么"},
                                       "keywords": {"type": "array", "items": STR, "description": "2–5 个关键词，含同义词"},
                                       "folder": {"type": "string", "description": "可选，限定文件夹前缀，如 03-投资"}},
      "required": ["query"]}),
    ("read_note", "读一篇笔记全文（分段，每次 6000 字，用 offset 翻页）。",
     {"type": "object", "properties": {"path": STR, "offset": {"type": "integer"}}, "required": ["path"]}),
    ("list_notes", "笔记库的文件夹列表和最近改过的笔记。", S()),
    ("invest_summary", "投资池概况：总额、各层占比、按规则生成的待办提醒、估值分位、每个持仓的市值/占比/盈亏/均线位置。", S()),
    ("invest_position", "某个持仓的详情：持仓数据、逻辑卡、复核记录、相关交易。",
     {"type": "object", "properties": {"name": {"type": "string", "description": "名称或代码的一部分"}}, "required": ["name"]}),
    ("invest_rules", "他自己写的投资规则全文。", S()),
    ("invest_log", "投资日志：交易记录 / 噪音日志（别人的建议） / 播客笔记 / 复核记录。",
     {"type": "object", "properties": {"kind": {"type": "string", "enum": ["trades", "noise", "notes", "reviews"]}},
      "required": ["kind"]}),
    ("record", "写入工作台（仅在用户明确要求时）。actions 每项是："
               '{"op":"add_todo","title","day"(YYYY-MM-DD 或 null),"detail"} / '
               '{"op":"add_event","title","day","time"(HH:MM),"detail"} / {"op":"add_shopping","title"} / '
               '{"op":"add_goal","text","week":"this|next"} / {"op":"complete","id"} / {"op":"reschedule","id","day"} / '
               '{"op":"note","kind":"note|reflection","text"}',
     {"type": "object", "properties": {"actions": {"type": "array", "items": {"type": "object"}}}, "required": ["actions"]}),
    ("edit_item", "修改一条已有待办/日程（标题、日期、时间、备注）。仅在用户明确要求时。",
     {"type": "object", "properties": {"id": {"type": "integer"}, "title": STR, "day": {"type": "string", "description": "YYYY-MM-DD，或 none 表示取消日期"},
                                       "time": STR, "detail": STR}, "required": ["id"]}),
    ("set_scores", "给某天打分（仅在用户明确要求时）。scores 的键用维度名称（如 总分、开心、睡眠），值是整数。",
     {"type": "object", "properties": {"day": DAY, "scores": {"type": "object"}, "note": STR}, "required": ["scores"]}),
]
TOOL_SPECS = [{"type": "function", "function": {"name": n, "description": d, "parameters": p}} for n, d, p in TOOLS]
WRITE_TOOLS = {"record", "edit_item", "set_scores"}


def calendar(t):
    ws = week_start(t)
    lines = [f"本周：{ws} ~ {ws + timedelta(days=6)}；上周：{ws - timedelta(days=7)} ~ {ws - timedelta(days=1)}",
             f"本月：{t.replace(day=1)} 起；上个月：{(t.replace(day=1) - timedelta(days=1)).replace(day=1)} ~ {t.replace(day=1) - timedelta(days=1)}"]
    for i in range(-7, 8):
        d = t + timedelta(days=i)
        tag = {-2: "前天", -1: "昨天", 0: "今天", 1: "明天", 2: "后天"}.get(i, "")
        lines.append(f"{d} 周{WEEKDAYS[d.weekday()]}{' ' + tag if tag else ''}")
    return "\n".join(lines)


def _clip(s, n):
    s = str(s or "")
    return s if len(s) <= n else s[:n] + "…"


class Assistant:
    def __init__(self, store, invest=None, notes=None):
        self.store, self.invest, self.notes = store, invest, notes

    # ---------- main loop ----------
    def ask(self, text, history=None, channel="web"):
        # Keep writes and undo records isolated across web and WeChat requests.
        return copy(self)._ask(text, history, channel)

    def _ask(self, text, history, channel):
        t0 = time.time()
        now = datetime.now(TZ)
        sys = SYSTEM + f"\n\n现在是 {now:%Y-%m-%d %H:%M}（周{WEEKDAYS[now.weekday()]}，上海时间）。你是模型 {ai.model()}。\n日历：\n{calendar(today())}"
        if channel == "web":
            sys += "\n（这次是在网页里聊，可以用简单的 Markdown 列表，但仍然不要用表格。）"
        sys += "\n查询每日计划、打卡或今天的任务先查工作台的 daily_plans 和 overview，除非明确指定笔记，否则不要去笔记库找今日任务。"
        msgs = [{"role": "system", "content": sys}]
        for h in (history or [])[-10:]:
            if h.get("role") in ("user", "assistant") and h.get("content") and not tool_markup(h["content"]):
                msgs.append({"role": h["role"], "content": _clip(h["content"], 3000)})
        msgs.append({"role": "user", "content": text})
        self.writes, used = [], []
        answer = ""
        retried = False
        for rnd in range(MAX_ROUNDS + 1):
            last = rnd == MAX_ROUNDS
            msg = ai.chat(msgs, None if last else TOOL_SPECS)
            calls = msg.get("tool_calls") or []
            if tool_markup(msg.get("content")):
                if calls:
                    msg = dict(msg, content="")
                elif not retried and not last and not self.writes:
                    retried = True
                    msgs.append({"role": "system", "content": "上次格式错误。请使用结构化 tool_calls 调用工具，正文只写给用户的自然语言。"})
                    continue
                else:
                    answer = "工具返回格式异常，请稍后重试。" if not self.writes else "已执行写入，请核对下方记录。"
                    break
            if not calls:
                answer = (msg.get("content") or "").strip()
                break
            msgs.append({"role": "assistant", "content": msg.get("content") or "", "tool_calls": [
                {"id": c["id"], "type": "function", "function": {"name": c["function"]["name"], "arguments": c["function"].get("arguments") or "{}"}}
                for c in calls]})
            for c in calls:
                name = c["function"]["name"]
                try:
                    args = json.loads(c["function"].get("arguments") or "{}")
                except json.JSONDecodeError:
                    args = {}
                used.append(name)
                try:
                    out = getattr(self, "t_" + name)(**args) if name in {t[0] for t in TOOLS} else {"error": "没有这个工具"}
                except Exception as exc:  # noqa: BLE001 — tool errors go back to the model
                    out = {"error": str(exc)[:300]}
                msgs.append({"role": "tool", "tool_call_id": c["id"], "content": _clip(json.dumps(out, ensure_ascii=False, default=str), 9000)})
        return {"answer": answer or "（没有得到回答，再问一次试试）", "writes": self.writes, "tools": used,
                "seconds": round(time.time() - t0, 1)}

    # ---------- read tools ----------
    def t_daily_plans(self):
        return [p for p in self.store.plans.list(today()) if p["active"]]

    def t_overview(self):
        b = self.store.day_bundle(today())
        it = lambda xs: [{"id": x["id"], "kind": x["kind"], "title": x["title"], "day": x["day"], "time": x["time"], "done": bool(x["done"])} for x in xs]
        return {"daily_plans": self.t_daily_plans(), "today": b["day"], "items": it(b["items"]), "tomorrow": it(b["tomorrow"]), "overdue": it(b["overdue"]),
                "unscheduled": it(b["unscheduled"][:20]), "unscheduled_total": len(b["unscheduled"]),
                "shopping": [x["title"] for x in b["shopping"] if not x["done"]],
                "goals": [{"text": g["text"], "done": bool(g["done"])} for g in b["goals"]],
                "summary_written": bool(b["summary"].strip()), "entries_today": len(b["entries"]),
                "scores_today": b["scores"], "score_dims": [d["name"] for d in b["score_dims"]], "streak": b["streak"]}

    def t_find_items(self, keyword="", status="all", kind=None, **kw):
        sql, args = "SELECT * FROM items WHERE 1=1", []
        if keyword:
            sql += " AND (title LIKE ? OR detail LIKE ?)"
            args += [f"%{keyword}%"] * 2
        if kw.get("from"):
            sql += " AND day>=?"
            args.append(kw["from"])
        if kw.get("to"):
            sql += " AND day<=?"
            args.append(kw["to"])
        if kind:
            sql += " AND kind=?"
            args.append(kind)
        if status == "open":
            sql += " AND done=0"
        elif status == "done":
            sql += " AND done=1"
        sql += " ORDER BY COALESCE(day,'9999') DESC, id DESC LIMIT 60"
        with self.store.conn() as c:
            rows = [dict(r) for r in c.execute(sql, args)]
        return [{"id": r["id"], "kind": r["kind"], "title": r["title"], "day": r["day"], "time": r["time"],
                 "done": bool(r["done"]), "done_at": (r["done_at"] or "")[:10], "detail": _clip(r["detail"], 120)} for r in rows]

    def t_journal(self, **kw):
        a, b = parse_day(kw.get("from"), today()), parse_day(kw.get("to"), today())
        if b < a:
            a, b = b, a
        a = max(a, b - timedelta(days=30))
        with self.store.conn() as c:
            days = {r["day"]: dict(r) for r in c.execute("SELECT * FROM days WHERE day BETWEEN ? AND ?", (str(a), str(b)))}
            ents = [dict(r) for r in c.execute("SELECT day, kind, text, created_at FROM entries WHERE day BETWEEN ? AND ? ORDER BY created_at", (str(a), str(b)))]
            items = [dict(r) for r in c.execute("SELECT id, day, kind, title, time, done FROM items WHERE day BETWEEN ? AND ? AND kind!='shopping' ORDER BY day, time", (str(a), str(b)))]
        scores = self.store.scores_between(str(a), str(b))
        names = {d["id"]: d["name"] for d in self.store.score_dims()}
        out = []
        d = a
        long_ = (b - a).days > 10
        while d <= b:
            k = str(d)
            row = {"day": k, "weekday": "周" + WEEKDAYS[d.weekday()]}
            if days.get(k, {}).get("summary"):
                row["summary"] = _clip(days[k]["summary"], 400 if long_ else 1200)
            if days.get(k, {}).get("plan"):
                row["plan"] = _clip(days[k]["plan"], 200)
            e = [f"[{x['kind']} {x['created_at'][11:16]}] {_clip(x['text'], 300 if long_ else 800)}" for x in ents if x["day"] == k]
            if e:
                row["entries"] = e
            its = [f"{'✓' if x['done'] else '·'}{x['kind']} {x['time']} {x['title']}".replace("  ", " ") for x in items if x["day"] == k]
            if its:
                row["items"] = its
            if scores.get(k):
                row["scores"] = {names.get(kk, kk): v for kk, v in scores[k].items()}
            if len(row) > 2:
                out.append(row)
            d += timedelta(days=1)
        return {"from": str(a), "to": str(b), "days_with_data": len(out), "days": out}

    def t_search_journal(self, keywords=None, **kw):
        keywords = [k for k in (keywords or []) if k][:6]
        if not keywords:
            return {"error": "需要关键词"}
        a, b = kw.get("from") or "0000", kw.get("to") or "9999"
        hits = []
        with self.store.conn() as c:
            for k in keywords:
                like = f"%{k}%"
                for r in c.execute("SELECT day, text FROM entries WHERE text LIKE ? AND day BETWEEN ? AND ?", (like, a, b)):
                    hits.append((r[0], "随手记", r[1], k))
                for r in c.execute("SELECT day, summary, plan FROM days WHERE (summary LIKE ? OR plan LIKE ?) AND day BETWEEN ? AND ?", (like, like, a, b)):
                    hits.append((r[0], "当天总结", r[1] if k in r[1] else r[2], k))
                for r in c.execute("SELECT day, kind, title, detail, done FROM items WHERE (title LIKE ? OR detail LIKE ?) AND COALESCE(day,'') BETWEEN ? AND ?",
                                   (like, like, a if a != "0000" else "", b)):
                    hits.append((r[0] or "未排期", f"{r[1]}{'（已完成）' if r[4] else ''}", f"{r[2]} {r[3]}".strip(), k))
        seen, out = set(), []
        for day, src, txt, k in sorted(hits, key=lambda h: h[0], reverse=True):
            key = (day, src, txt[:50])
            if key in seen:
                continue
            seen.add(key)
            i = txt.find(k)
            out.append({"day": day, "source": src, "text": _clip(txt[max(0, i - 80): i + 220] if len(txt) > 300 else txt, 300)})
        return {"count": len(out), "hits": out[:40]}

    def t_scores(self, **kw):
        a, b = kw.get("from") or str(today() - timedelta(days=30)), kw.get("to") or str(today())
        s = self.store.score_stats(a, b)
        return {"dims": [{"name": d["name"], "max": d["max"], "avg": d["avg"], "days": d["n"], "best_day": d["best"], "worst_day": d["worst"]} for d in s["dims"]],
                "days_scored": s["days"], "by_day": {day: {s["names"].get(k, k): v for k, v in x.items()} for day, x in sorted(s["by_day"].items())}}

    def t_weekly_reviews(self, limit=3):
        with self.store.conn() as c:
            rows = c.execute("SELECT week, data FROM reviews WHERE week NOT LIKE 'Y%' ORDER BY week DESC LIMIT ?", (min(int(limit or 3), 8),)).fetchall()
        return [{"week": w, "review": json.loads(d)} for w, d in rows]

    def t_search_notes(self, query="", keywords=None, folder=None):
        if not self.notes:
            return {"error": "笔记库还没同步到工作台"}
        res = self.notes.search(query, keywords, folder)
        st = self.notes.stats()
        return {"results": res, "index": f"{st['notes']} 篇笔记，语义索引 {st['embedded']}/{st['chunks']}"}

    def t_read_note(self, path, offset=0):
        r = self.notes.read(path, offset) if self.notes else None
        return r or {"error": "没找到这篇笔记，先用 search_notes 拿到准确路径"}

    def t_list_notes(self):
        if not self.notes:
            return {"error": "笔记库还没同步到工作台"}
        return {"folders": self.notes.folders(), "recent": self.notes.recent()}

    def t_invest_summary(self):
        if not self.invest:
            return {"error": "没有投资模块"}
        latest = self.invest.kv("latest") or {}
        rows = [{"name": r["name"], "code": r.get("code"), "layer": r["layer"], "value": round(r["value"] or 0),
                 "weight": f"{r['weight']:.1%}", "pnl": f"{r['pnl']:+.1%}" if r.get("pnl") is not None else None,
                 "above_ma60": r.get("above_ma60"), "above_ma200": r.get("above_ma200"), "price_date": r.get("px_date")}
                for r in latest.get("rows", [])]
        return {"summary": self.invest.text_summary(), "alerts": [a["text"] for a in self.invest.alerts()],
                "valuations": [{"index": v["label"], "pe": v.get("pe"), "percentile": v.get("pct"), "rule": v["band"][1]} for v in latest.get("valuations", [])],
                "limits": latest.get("limits"), "positions": rows, "generated": latest.get("generated")}

    def t_invest_position(self, name):
        if not self.invest:
            return {"error": "没有投资模块"}
        latest = self.invest.kv("latest") or {}
        h = self.invest.holdings() or {}
        cand = [p for p in h.get("positions", []) if name in p.get("name", "") or name == str(p.get("code", "")) or name in str(p.get("id", ""))]
        if not cand:
            return {"error": "没找到", "names": [p["name"] for p in h.get("positions", [])]}
        p = cand[0]
        row = next((r for r in latest.get("rows", []) if r["id"] == p["id"]), {})
        row = {k: v for k, v in row.items() if k not in ("trend_src",)}
        trades = [t for t in self.invest.trades(100) if t.get("pos_id") == p["id"] or name in json.dumps(t, ensure_ascii=False)]
        return {"holding": p, "now": row, "card": self.invest.card(p["id"]), "reviews": self.invest.reviews(p["id"], 10),
                "trades": trades[:10], "others": [x["name"] for x in cand[1:]]}

    def t_invest_rules(self):
        return {"rules": _clip(self.invest.kv("rules_md", "") if self.invest else "", 9000)}

    def t_invest_log(self, kind="trades"):
        if not self.invest:
            return {"error": "没有投资模块"}
        if kind == "noise":
            return {"noise": self.invest.noise()[:30], "accuracy": self.invest.noise_stats()}
        if kind == "notes":
            return [{k: _clip(v, 800) for k, v in n.items()} for n in self.invest.notes()[:10]]
        if kind == "reviews":
            return self.invest.reviews(limit=20)
        return self.invest.trades(30)

    # ---------- write tools ----------
    def t_record(self, actions=None):
        with self.store.conn() as c:
            ids = {r[0] for r in c.execute("SELECT id FROM items")}
        clean = [a for a in (ai.normalize_action(a, ids) for a in (actions or [])) if a]
        if not clean:
            return {"error": "没有有效的动作，检查格式和 id"}
        refs = {}
        with self.store.conn() as c:
            for a in clean:
                if a.get("id"):
                    r = c.execute("SELECT id, title, day, kind FROM items WHERE id=?", (a["id"],)).fetchone()
                    if r:
                        refs[r[0]] = dict(r)
        applied = self.store.apply_actions(clean, today().isoformat())
        self.writes.append({"kind": "actions", "actions": clean, "applied": applied, "refs": refs})
        return {"ok": True, "done": [{**a, "id": row.get("id")} for a, row in zip(clean, applied)]}

    def t_edit_item(self, id, **p):
        with self.store.conn() as c:
            r = c.execute("SELECT * FROM items WHERE id=?", (int(id),)).fetchone()
        if not r:
            return {"error": "没有这个 id"}
        prev = dict(r)
        patch = {k: v for k, v in p.items() if k in ("title", "time", "detail", "day") and v is not None}
        if patch.get("day") in ("none", "null", ""):
            patch["day"] = None
        if not patch:
            return {"error": "没有要改的字段"}
        row = self.store.update_item(int(id), patch)
        self.writes.append({"kind": "edit", "id": int(id), "prev": {k: prev[k] for k in patch}})
        return {"ok": True, "item": {k: row[k] for k in ("id", "kind", "title", "day", "time", "detail")}}

    def t_set_scores(self, scores=None, day=None, note=None):
        d = parse_day(day, today())
        dims = self.store.score_dims()
        by = {x["name"]: x["id"] for x in dims} | {x["id"]: x["id"] for x in dims}
        by.update({"总分": dims[0]["id"], "整体": dims[0]["id"]} if dims else {})
        data, unknown = {}, []
        for k, v in (scores or {}).items():
            if k in by:
                data[by[k]] = int(v)
            else:
                unknown.append(k)
        if note:
            data["note"] = note
        if not data:
            return {"error": "没有认识的维度", "dims": [x["name"] for x in dims]}
        with self.store.conn() as c:
            prev = self.store._scores(c, d.isoformat())
        cur = self.store.save_scores(d, data)
        self.writes.append({"kind": "scores", "day": d.isoformat(), "prev": prev})
        return {"ok": True, "day": d.isoformat(), "scores": cur, "unknown_dims": unknown}


def describe_writes(writes, store=None):
    out = []
    for w in writes:
        if w["kind"] == "actions":
            for a in w["actions"]:
                t = a.get("title") or a.get("text") or w["refs"].get(a.get("id"), {}).get("title", "")
                label = {"add_todo": "待办", "add_event": "日程", "add_shopping": "购物", "add_goal": "目标", "complete": "完成",
                         "reschedule": "改期", "note": "记录"}.get(a["op"], a["op"])
                out.append(f"{label}：{_clip(t, 40)}")
        elif w["kind"] == "edit":
            out.append(f"修改了 #{w['id']}")
        elif w["kind"] == "scores":
            out.append(f"打分 {w['day'][5:]}")
    return out


_Q_END = ("?", "？", "吗", "呢", "么", "嘛")
_Q_START = ("问", "查", "搜", "找", "帮我查", "帮我找", "帮我看", "看看", "总结", "分析", "解释", "为什么", "怎么", "如何", "哪", "谁",
            "是不是", "有没有", "能不能", "要不要", "该不该", "多少", "几", "什么", "列出", "统计", "对比", "比较", "回顾", "讲讲", "说说")
_RECORD_HINT = ("记得", "提醒我", "别忘", "记一下", "记下", "要买", "买", "明天", "后天", "今晚", "下周", "周一", "周二", "周三", "周四", "周五", "周六", "周日")


def looks_like_question(text):
    """Cheap pre-routing so obvious questions skip the organizer. Ambiguous text still goes to the organizer,
    which also detects questions (it returns no actions)."""
    t = text.strip()
    if not t or len(t) > 400:
        return False
    if t.startswith(("记得", "提醒我", "记一下", "记下")):
        return False
    if t.endswith(_Q_END):
        return True
    if t.startswith(_Q_START) and not any(h in t[:6] for h in _RECORD_HINT[:6]):
        return True
    return any(k in t for k in ("我笔记", "笔记里", "我的规则", "按我的规则", "上次", "上周我", "这个月我", "最近我"))
