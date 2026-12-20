"""SQLite storage for the life dashboard.

All dashboard data (todos, events, shopping, daily summaries, captures and
weekly goals) lives in one SQLite file. The legacy JSON files are imported
once on first start and then left untouched as a backup.
"""
import json
import sqlite3
from contextlib import closing, contextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from plans import Plans

TZ = ZoneInfo("Asia/Shanghai")
ITEM_KINDS = {"todo", "event", "shopping"}
ENTRY_KINDS = {"note", "reflection", "task"}

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    day TEXT,
    time TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS items_day ON items(day);
CREATE TABLE IF NOT EXISTS days (
    day TEXT PRIMARY KEY,
    summary TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL DEFAULT '',
    updated_at TEXT
);
CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'note',
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    processed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS entries_day ON entries(day);
CREATE TABLE IF NOT EXISTS goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    week TEXT NOT NULL,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS card_sources (
    path TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    domain TEXT NOT NULL,
    hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_path TEXT NOT NULL,
    domain TEXT NOT NULL,
    title TEXT NOT NULL,
    essence TEXT NOT NULL DEFAULT '',
    points TEXT NOT NULL DEFAULT '[]',
    example TEXT NOT NULL DEFAULT '',
    contrast TEXT NOT NULL DEFAULT '',
    recall TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cards_source ON cards(source_path);
CREATE TABLE IF NOT EXISTS card_state (
    card_id INTEGER PRIMARY KEY,
    due TEXT NOT NULL,
    interval_days REAL NOT NULL DEFAULT 0,
    seen INTEGER NOT NULL DEFAULT 0,
    last_result TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS reviews (
    week TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS day_scores (
    day TEXT PRIMARY KEY,
    data TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS practice_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    ref TEXT NOT NULL DEFAULT '',
    result TEXT NOT NULL DEFAULT '',
    at TEXT NOT NULL
);
"""


DEFAULT_SCORE_DIMS = [
    {"id": "overall", "name": "今天总体", "max": 10, "hint": "给今天打个总分"},
    {"id": "happy", "name": "开心", "max": 5, "hint": "过得开不开心"},
    {"id": "time", "name": "没浪费时间", "max": 5, "hint": "时间花在想花的地方了吗"},
    {"id": "energy", "name": "精力", "max": 5, "hint": "身体和精神状态"},
    {"id": "sleep", "name": "睡眠", "max": 5, "hint": "昨晚睡得怎么样"},
]


def today():
    return datetime.now(TZ).date()


def now_iso():
    return datetime.now(TZ).isoformat(timespec="seconds")


def week_start(d):
    return d - timedelta(days=d.weekday())


def parse_day(value, default=None):
    if value in (None, ""):
        return default
    return date.fromisoformat(str(value)[:10])


class Store:
    def __init__(self, db_path, root):
        self.db_path = Path(db_path)
        self.root = Path(root)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with self.transaction() as c:
            c.executescript(SCHEMA)
        self.migrate_legacy()
        self.plans = Plans(self.transaction)

    @contextmanager
    def transaction(self):
        with closing(self.conn()) as c, c:
            yield c

    def conn(self):
        c = sqlite3.connect(self.db_path)
        c.row_factory = sqlite3.Row
        return c

    # ---------- legacy import ----------
    def migrate_legacy(self):
        with self.transaction() as c:
            if c.execute("SELECT 1 FROM meta WHERE key='legacy_import'").fetchone():
                return
            data = self._read_json(self.root / "calendar-data.json", {})
            checks = self._read_json(self.root / "checklist-state.json", {})
            quick = self._read_json(self.root / "quick-notes.json", [])
            ts = now_iso()
            todo_done = checks.get("todos", {}) if isinstance(checks, dict) else {}
            shop_done = checks.get("shopping", {}) if isinstance(checks, dict) else {}
            weekly_done = checks.get("weekly", {}) if isinstance(checks, dict) else {}

            for day, info in (data.get("daily") or {}).items():
                c.execute("INSERT OR IGNORE INTO days(day,summary,plan,updated_at) VALUES(?,?,?,?)",
                          (day, info.get("summary", ""), info.get("tomorrow", ""), ts))
            for ev in data.get("events") or []:
                c.execute("INSERT INTO items(kind,title,detail,day,time,created_at,updated_at) VALUES('event',?,?,?,?,?,?)",
                          (ev.get("title", ""), ev.get("detail", ""), ev.get("date"), ev.get("time", ""), ts, ts))
            for f in data.get("followups") or []:
                text = f.get("text", "")
                done = bool(todo_done.get(text))
                c.execute("INSERT INTO items(kind,title,detail,done,done_at,created_at,updated_at) VALUES('todo',?,?,?,?,?,?)",
                          (text, f"原定：{f.get('due', '')}" if f.get("due") else "", int(done), None, ts, ts))
            for s in data.get("shopping") or []:
                text = s.get("text", "")
                done = bool(shop_done.get(text, s.get("done")))
                c.execute("INSERT INTO items(kind,title,done,done_at,created_at,updated_at) VALUES('shopping',?,?,?,?,?)",
                          (text, int(done), None, ts, ts))
            for g in data.get("weekly_goals") or []:
                for text in g.get("items", []):
                    c.execute("INSERT INTO goals(week,text,done,created_at) VALUES(?,?,?,?)",
                              (g.get("week"), text, int(bool(weekly_done.get(text))), ts))
            for n in data.get("notes") or []:
                text = f"{n['title']}：{n['text']}" if n.get("title") else n.get("text", "")
                day = n.get("date") or today().isoformat()
                c.execute("INSERT INTO entries(day,kind,text,created_at,processed) VALUES(?,?,?,?,1)",
                          (day, "note", text, f"{day}T12:00:00+08:00"))
            for n in quick if isinstance(quick, list) else []:
                kind = n.get("kind") if n.get("kind") in ENTRY_KINDS else "note"
                c.execute("INSERT INTO entries(day,kind,text,created_at) VALUES(?,?,?,?)",
                          (n.get("day") or today().isoformat(), kind, n.get("text", ""), n.get("created_at") or ts))
            c.execute("INSERT INTO meta(key,value) VALUES('legacy_import',?)", (ts,))

    @staticmethod
    def _read_json(path, default):
        try:
            return json.loads(Path(path).read_text())
        except (OSError, json.JSONDecodeError):
            return default

    # ---------- reads ----------
    def day_bundle(self, d):
        t = today()
        tomorrow = d + timedelta(days=1)
        ws = week_start(d)
        with self.conn() as c:
            rows = lambda sql, *a: [dict(r) for r in c.execute(sql, a)]
            info = c.execute("SELECT * FROM days WHERE day=?", (d.isoformat(),)).fetchone()
            prev = c.execute("SELECT plan FROM days WHERE day=?", ((d - timedelta(days=1)).isoformat(),)).fetchone()
            bundle = {
                "today": t.isoformat(),
                "day": d.isoformat(),
                "items": rows("SELECT * FROM items WHERE day=? AND kind!='shopping' ORDER BY id", d.isoformat()),
                "tomorrow": rows("SELECT * FROM items WHERE day=? AND kind!='shopping' ORDER BY id", tomorrow.isoformat()),
                "overdue": rows("SELECT * FROM items WHERE kind='todo' AND done=0 AND day IS NOT NULL AND day<? ORDER BY day, id", t.isoformat()) if d == t else [],
                "unscheduled": rows("SELECT * FROM items WHERE kind='todo' AND day IS NULL AND done=0 ORDER BY id DESC"),
                "shopping": rows("SELECT * FROM items WHERE kind='shopping' AND (done=0 OR done_at>=?) ORDER BY done, id DESC",
                                 (datetime.now(TZ) - timedelta(days=3)).isoformat(timespec="seconds")),
                "summary": info["summary"] if info else "",
                "plan": info["plan"] if info else "",
                "plan_from_yesterday": prev["plan"] if prev else "",
                "entries": rows("SELECT * FROM entries WHERE day=? ORDER BY created_at", d.isoformat()),
                "week": ws.isoformat(),
                "goals": rows("SELECT * FROM goals WHERE week=? ORDER BY id", ws.isoformat()),
                "streak": self._streak(c, t),
                "scores": self._scores(c, d.isoformat()),
                "score_dims": self.score_dims(c),
            }
        return bundle

    # ---------- daily scores ----------
    def score_dims(self, c=None):
        own = c is None
        c = c or self.conn()
        row = c.execute("SELECT value FROM meta WHERE key='score_dims'").fetchone()
        if own:
            c.close()
        return json.loads(row[0]) if row else DEFAULT_SCORE_DIMS

    def set_score_dims(self, dims):
        clean, seen = [], set()
        for d in dims or []:
            name = str(d.get("name", "")).strip()[:12]
            if not name:
                continue
            did = str(d.get("id") or "").strip()[:20] or f"d{len(clean)}_{abs(hash(name)) % 10000}"
            if did in seen:
                continue
            seen.add(did)
            mx = 10 if int(d.get("max") or 5) == 10 else 5
            clean.append({"id": did, "name": name, "max": mx, "hint": str(d.get("hint", "")).strip()[:30]})
        if not clean:
            raise ValueError("至少留一个维度")
        with self.conn() as c:
            c.execute("INSERT OR REPLACE INTO meta(key,value) VALUES('score_dims',?)", (json.dumps(clean[:8], ensure_ascii=False),))
        return clean[:8]

    @staticmethod
    def _scores(c, day):
        row = c.execute("SELECT data FROM day_scores WHERE day=?", (day,)).fetchone()
        return json.loads(row[0]) if row else {}

    def save_scores(self, d, data):
        dims = {x["id"]: x for x in self.score_dims()}
        with self.conn() as c:
            cur = self._scores(c, d.isoformat())
            for k, v in (data or {}).items():
                if k == "note":
                    cur["note"] = str(v or "").strip()[:200]
                    continue
                if k not in dims:
                    continue
                if v in (None, "", 0):
                    cur.pop(k, None)
                else:
                    v = int(v)
                    if not 1 <= v <= dims[k]["max"]:
                        raise ValueError(f"{dims[k]['name']} 的分数要在 1–{dims[k]['max']} 之间")
                    cur[k] = v
            if not cur.get("note"):
                cur.pop("note", None)
            c.execute("INSERT INTO day_scores(day,data,updated_at) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET "
                      "data=excluded.data, updated_at=excluded.updated_at", (d.isoformat(), json.dumps(cur, ensure_ascii=False), now_iso()))
        return cur

    def scores_between(self, a, b):
        with self.conn() as c:
            return {r[0]: json.loads(r[1]) for r in c.execute("SELECT day, data FROM day_scores WHERE day BETWEEN ? AND ?", (a, b))}

    def score_stats(self, a, b):
        """Averages per dimension over [a, b]; blanks are skipped."""
        sc, dims = self.scores_between(a, b), self.score_dims()
        out = []
        for d in dims:
            vals = [(day, s[d["id"]]) for day, s in sorted(sc.items()) if isinstance(s.get(d["id"]), int)]
            if vals:
                out.append({**d, "avg": round(sum(v for _, v in vals) / len(vals), 1), "n": len(vals),
                            "best": max(vals, key=lambda x: x[1])[0], "worst": min(vals, key=lambda x: x[1])[0]})
        return {"dims": out, "days": len(sc), "by_day": sc, "names": {d["id"]: d["name"] for d in dims}}

    def _streak(self, c, t):
        active = {r[0] for r in c.execute(
            "SELECT day FROM entries UNION SELECT day FROM days WHERE summary!='' "
            "UNION SELECT substr(done_at,1,10) FROM items WHERE done_at IS NOT NULL")}
        d = t if t.isoformat() in active else t - timedelta(days=1)
        n = 0
        while d.isoformat() in active:
            n += 1
            d -= timedelta(days=1)
        return {"days": n, "today_logged": t.isoformat() in active}

    def range_bundle(self, start, end):
        with self.conn() as c:
            items = [dict(r) for r in c.execute(
                "SELECT * FROM items WHERE day BETWEEN ? AND ? AND kind!='shopping' ORDER BY day, id",
                (start.isoformat(), end.isoformat()))]
            days = {r["day"]: dict(r) for r in c.execute(
                "SELECT * FROM days WHERE day BETWEEN ? AND ?", (start.isoformat(), end.isoformat()))}
            counts = {r[0]: r[1] for r in c.execute(
                "SELECT day, COUNT(*) FROM entries WHERE day BETWEEN ? AND ? GROUP BY day",
                (start.isoformat(), end.isoformat()))}
            goals = [dict(r) for r in c.execute(
                "SELECT * FROM goals WHERE week BETWEEN ? AND ? ORDER BY week, id",
                (week_start(start).isoformat(), end.isoformat()))]
        return {"today": today().isoformat(), "from": start.isoformat(), "to": end.isoformat(),
                "items": items, "days": days, "entry_counts": counts, "goals": goals,
                "scores": self.scores_between(start.isoformat(), end.isoformat()), "score_dims": self.score_dims()}

    def recent_entries(self, limit=200):
        with self.conn() as c:
            return [dict(r) for r in c.execute("SELECT * FROM entries ORDER BY created_at DESC LIMIT ?", (limit,))]

    # ---------- writes ----------
    def create_item(self, p):
        kind = p.get("kind", "todo")
        if kind not in ITEM_KINDS:
            raise ValueError("invalid kind")
        title = str(p.get("title", "")).strip()[:500]
        if not title:
            raise ValueError("title is required")
        day = parse_day(p.get("day"))
        if kind == "shopping":
            day = None
        ts = now_iso()
        with self.conn() as c:
            cur = c.execute(
                "INSERT INTO items(kind,title,detail,day,time,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                (kind, title, str(p.get("detail", ""))[:4000], day.isoformat() if day else None,
                 str(p.get("time", ""))[:40], ts, ts))
            return dict(c.execute("SELECT * FROM items WHERE id=?", (cur.lastrowid,)).fetchone())

    def update_item(self, item_id, p):
        sets, args = [], []
        for field in ("title", "detail", "time"):
            if field in p:
                sets.append(f"{field}=?")
                args.append(str(p[field])[:4000])
        if "kind" in p:
            if p["kind"] not in ITEM_KINDS:
                raise ValueError("invalid kind")
            sets.append("kind=?")
            args.append(p["kind"])
        if "day" in p:
            d = parse_day(p["day"])
            sets.append("day=?")
            args.append(d.isoformat() if d else None)
        if "done" in p:
            sets += ["done=?", "done_at=?"]
            args += [int(bool(p["done"])), now_iso() if p["done"] else None]
        if not sets:
            raise ValueError("nothing to update")
        sets.append("updated_at=?")
        args += [now_iso(), int(item_id)]
        with self.conn() as c:
            c.execute(f"UPDATE items SET {', '.join(sets)} WHERE id=?", args)
            row = c.execute("SELECT * FROM items WHERE id=?", (int(item_id),)).fetchone()
        if not row:
            raise KeyError(item_id)
        return dict(row)

    def delete_item(self, item_id):
        with self.conn() as c:
            c.execute("DELETE FROM items WHERE id=?", (int(item_id),))

    def save_day(self, d, p):
        with self.conn() as c:
            c.execute("INSERT OR IGNORE INTO days(day) VALUES(?)", (d.isoformat(),))
            for field in ("summary", "plan"):
                if field in p:
                    c.execute(f"UPDATE days SET {field}=?, updated_at=? WHERE day=?",
                              (str(p[field])[:8000], now_iso(), d.isoformat()))
            return dict(c.execute("SELECT * FROM days WHERE day=?", (d.isoformat(),)).fetchone())

    def create_entry(self, p):
        text = str(p.get("text", "")).strip()[:4000]
        if not text:
            raise ValueError("text is required")
        kind = p.get("kind", "note")
        if kind not in ENTRY_KINDS:
            raise ValueError("invalid kind")
        d = parse_day(p.get("day"), today())
        with self.conn() as c:
            cur = c.execute("INSERT INTO entries(day,kind,text,created_at) VALUES(?,?,?,?)",
                            (d.isoformat(), kind, text, now_iso()))
            return dict(c.execute("SELECT * FROM entries WHERE id=?", (cur.lastrowid,)).fetchone())

    def delete_entry(self, entry_id):
        with self.conn() as c:
            c.execute("DELETE FROM entries WHERE id=?", (int(entry_id),))

    def create_goal(self, p):
        text = str(p.get("text", "")).strip()[:500]
        if not text:
            raise ValueError("text is required")
        week = week_start(parse_day(p.get("week"), today()))
        with self.conn() as c:
            cur = c.execute("INSERT INTO goals(week,text,created_at) VALUES(?,?,?)", (week.isoformat(), text, now_iso()))
            return dict(c.execute("SELECT * FROM goals WHERE id=?", (cur.lastrowid,)).fetchone())

    def update_goal(self, goal_id, p):
        with self.conn() as c:
            if "text" in p:
                c.execute("UPDATE goals SET text=? WHERE id=?", (str(p["text"])[:500], int(goal_id)))
            if "done" in p:
                c.execute("UPDATE goals SET done=? WHERE id=?", (int(bool(p["done"])), int(goal_id)))
            row = c.execute("SELECT * FROM goals WHERE id=?", (int(goal_id),)).fetchone()
        if not row:
            raise KeyError(goal_id)
        return dict(row)

    def delete_goal(self, goal_id):
        with self.conn() as c:
            c.execute("DELETE FROM goals WHERE id=?", (int(goal_id),))

    # ---------- AI support ----------
    def organize_context(self):
        t = today()
        with self.conn() as c:
            return [dict(r) for r in c.execute(
                "SELECT id,kind,title,day,time,done FROM items WHERE "
                "(day IN (?,?) AND kind!='shopping') "
                "OR (kind='todo' AND done=0 AND (day IS NULL OR day<?)) "
                "OR (kind='shopping' AND done=0) ORDER BY id DESC LIMIT 80",
                (t.isoformat(), (t + timedelta(days=1)).isoformat(), t.isoformat()))]

    def summary_examples(self, limit=3):
        with self.conn() as c:
            return [r[0] for r in c.execute(
                "SELECT summary FROM days WHERE length(summary)>20 ORDER BY day DESC LIMIT ?", (limit,))]

    def apply_actions(self, actions, entry_day=None):
        """Apply organizer actions; returns a short description per action."""
        entry_day = entry_day or today().isoformat()
        done = []
        for a in actions:
            op = a.get("op")
            if op == "add_todo":
                done.append(self.create_item({"kind": "todo", "title": a["title"], "day": a.get("day"), "detail": a.get("detail", "")}))
            elif op == "add_event":
                done.append(self.create_item({"kind": "event", "title": a["title"], "day": a.get("day"),
                                              "time": a.get("time", ""), "detail": a.get("detail", "")}))
            elif op == "add_shopping":
                with self.conn() as c:
                    dup = c.execute("SELECT * FROM items WHERE kind='shopping' AND done=0 AND title=?", (a["title"],)).fetchone()
                done.append(dict(dup) if dup else self.create_item({"kind": "shopping", "title": a["title"]}))
            elif op == "add_goal":
                wk = week_start(today()) + timedelta(days=7 if a.get("week") == "next" else 0)
                done.append(self.create_goal({"text": a["text"], "week": wk.isoformat()}))
            elif op == "complete":
                done.append(self.update_item(a["id"], {"done": True}))
            elif op == "reschedule":
                done.append(self.update_item(a["id"], {"day": a.get("day")}))
            elif op == "note":
                entry = self.create_entry({"text": a["text"], "kind": a.get("kind", "note"), "day": entry_day})
                with self.conn() as c:
                    c.execute("UPDATE entries SET processed=1 WHERE id=?", (entry["id"],))
                done.append(entry)
        return done

    # ---------- knowledge cards ----------
    def source_hash(self, path):
        with self.conn() as c:
            r = c.execute("SELECT hash FROM card_sources WHERE path=?", (path,)).fetchone()
        return r[0] if r else None

    def replace_cards(self, path, title, domain, digest, cards):
        ts = now_iso()
        with self.conn() as c:
            old = [r[0] for r in c.execute("SELECT id FROM cards WHERE source_path=?", (path,))]
            if old:
                c.execute(f"DELETE FROM card_state WHERE card_id IN ({','.join('?' * len(old))})", old)
            c.execute("DELETE FROM cards WHERE source_path=?", (path,))
            for k in cards:
                c.execute("INSERT INTO cards(source_path,domain,title,essence,points,example,contrast,recall,created_at) "
                          "VALUES(?,?,?,?,?,?,?,?,?)",
                          (path, domain, k["title"], k["essence"], json.dumps(k["points"], ensure_ascii=False),
                           k["example"], k["contrast"], k["recall"], ts))
            c.execute("INSERT INTO card_sources(path,title,domain,hash,updated_at) VALUES(?,?,?,?,?) "
                      "ON CONFLICT(path) DO UPDATE SET title=excluded.title, domain=excluded.domain, "
                      "hash=excluded.hash, updated_at=excluded.updated_at", (path, title, domain, digest, ts))

    def prune_sources(self, keep_paths):
        keep = set(keep_paths)
        with self.conn() as c:
            gone = [r[0] for r in c.execute("SELECT path FROM card_sources")
                    if r[0] not in keep and not r[0].startswith("general/")]
        for path in gone:
            with self.conn() as c:
                ids = [r[0] for r in c.execute("SELECT id FROM cards WHERE source_path=?", (path,))]
                if ids:
                    c.execute(f"DELETE FROM card_state WHERE card_id IN ({','.join('?' * len(ids))})", ids)
                c.execute("DELETE FROM cards WHERE source_path=?", (path,))
                c.execute("DELETE FROM card_sources WHERE path=?", (path,))
        return gone

    def _card_row(self, c, row):
        card = dict(row)
        card["points"] = json.loads(card["points"] or "[]")
        src = c.execute("SELECT title FROM card_sources WHERE path=?", (card["source_path"],)).fetchone()
        card["source_title"] = src[0] if src else card["source_path"]
        return card

    def next_card(self, domain=None, exclude=None):
        now = now_iso()
        where, args = "", []
        if domain:
            where, args = " AND k.domain=?", [domain]
        if exclude:
            where += " AND k.id!=?"
            args.append(int(exclude))
        with self.conn() as c:
            row = c.execute("SELECT k.* FROM cards k JOIN card_state s ON s.card_id=k.id "
                            f"WHERE s.due<=?{where} ORDER BY s.due LIMIT 1", [now] + args).fetchone()
            reason = "review"
            if not row:
                row = c.execute("SELECT k.* FROM cards k LEFT JOIN card_state s ON s.card_id=k.id "
                                f"WHERE s.card_id IS NULL{where} ORDER BY random() LIMIT 1", args).fetchone()
                reason = "new"
            if not row:
                row = c.execute(f"SELECT k.* FROM cards k JOIN card_state s ON s.card_id=k.id WHERE 1=1{where} "
                                "ORDER BY s.due LIMIT 1", args).fetchone()
                reason = "ahead"
            card = self._card_row(c, row) if row else None
            stats = {
                "total": c.execute("SELECT COUNT(*) FROM cards").fetchone()[0],
                "seen": c.execute("SELECT COUNT(*) FROM card_state").fetchone()[0],
                "due": c.execute("SELECT COUNT(*) FROM card_state WHERE due<=?", (now,)).fetchone()[0],
                "domains": {r[0]: r[1] for r in c.execute("SELECT domain, COUNT(*) FROM cards GROUP BY domain ORDER BY 2 DESC")},
            }
        return {"card": card, "reason": reason, "stats": stats}

    def review_card(self, card_id, result):
        if result not in ("got", "again", "skip"):
            raise ValueError("invalid result")
        with self.conn() as c:
            if not c.execute("SELECT 1 FROM cards WHERE id=?", (int(card_id),)).fetchone():
                raise KeyError(card_id)
            st = c.execute("SELECT * FROM card_state WHERE card_id=?", (int(card_id),)).fetchone()
            interval = st["interval_days"] if st else 0
            if result == "got":
                interval = 3 if interval < 3 else min(120, interval * 2.5)
            elif result == "again":
                interval = 1
            else:
                interval = max(interval, 0.25)
            due = (datetime.now(TZ) + timedelta(days=interval)).isoformat(timespec="seconds")
            c.execute("INSERT INTO card_state(card_id,due,interval_days,seen,last_result) VALUES(?,?,?,1,?) "
                      "ON CONFLICT(card_id) DO UPDATE SET due=excluded.due, interval_days=excluded.interval_days, "
                      "seen=card_state.seen+1, last_result=excluded.last_result",
                      (int(card_id), due, interval, result))
            c.execute("INSERT INTO practice_log(kind,ref,result,at) VALUES('card',?,?,?)", (str(card_id), result, now_iso()))
        return {"card_id": int(card_id), "due": due, "interval_days": interval}

    def log_practice(self, kind, ref="", result=""):
        with self.conn() as c:
            c.execute("INSERT INTO practice_log(kind,ref,result,at) VALUES(?,?,?,?)",
                      (str(kind)[:20], str(ref)[:200], str(result)[:200], now_iso()))

    # ---------- weekly review ----------
    def week_bundle(self, d):
        ws = week_start(d)
        we = ws + timedelta(days=6)
        a, b = ws.isoformat(), we.isoformat()
        with self.conn() as c:
            rows = lambda sql, *args: [dict(r) for r in c.execute(sql, args)]
            items = rows("SELECT * FROM items WHERE day BETWEEN ? AND ? AND kind!='shopping' ORDER BY day, id", a, b)
            days = {r["day"]: r for r in rows("SELECT * FROM days WHERE day BETWEEN ? AND ?", a, b)}
            entries = rows("SELECT * FROM entries WHERE day BETWEEN ? AND ? ORDER BY created_at", a, b)
            goals = rows("SELECT * FROM goals WHERE week=? ORDER BY id", a)
            practice = {r["kind"]: r["n"] for r in rows(
                "SELECT kind, COUNT(*) AS n FROM practice_log WHERE substr(at,1,10) BETWEEN ? AND ? GROUP BY kind", a, b)}
            practice_days = c.execute("SELECT COUNT(DISTINCT substr(at,1,10)) FROM practice_log WHERE substr(at,1,10) BETWEEN ? AND ?", (a, b)).fetchone()[0]
            done_elsewhere = rows("SELECT * FROM items WHERE kind='todo' AND done=1 AND substr(done_at,1,10) BETWEEN ? AND ? AND (day IS NULL OR day NOT BETWEEN ? AND ?)", a, b, a, b)
            review = c.execute("SELECT data, created_at FROM reviews WHERE week=?", (a,)).fetchone()
        todos = [i for i in items if i["kind"] == "todo"]
        logged = {d for d, r in days.items() if (r.get("summary") or "").strip()} | {e["day"] for e in entries}
        stats = {
            "todo_done": sum(1 for t in todos if t["done"]) + len(done_elsewhere),
            "todo_open": sum(1 for t in todos if not t["done"] and t["day"] <= today().isoformat()),
            "events": sum(1 for i in items if i["kind"] == "event"),
            "logged_days": len(logged),
            "goals_done": sum(1 for g in goals if g["done"]),
            "goals_total": len(goals),
            "practice": practice,
            "practice_days": practice_days,
            "scores": self.score_stats(a, b),
        }
        return {"week": a, "to": b, "today": today().isoformat(), "items": items, "done_elsewhere": done_elsewhere,
                "days": days, "entries": entries, "goals": goals, "stats": stats,
                "review": dict(json.loads(review["data"]), created_at=review["created_at"]) if review else None}

    # ---------- year ----------
    YEAR_QUESTIONS = [
        ("proud", "今年最骄傲的一件事"),
        ("change", "今年最大的变化"),
        ("lesson", "今年学到最重要的一课"),
        ("thanks", "今年最想感谢的人或事"),
        ("letgo", "今年想放下的东西"),
        ("next", "明年最想要的三件事"),
        ("word", "用一个词形容这一年"),
    ]

    def year_bundle(self, year):
        a, b = f"{year}-01-01", f"{year}-12-31"
        with self.conn() as c:
            rows = lambda sql, *args: [dict(r) for r in c.execute(sql, args)]
            items = rows("SELECT kind, title, day, done, done_at FROM items WHERE (day BETWEEN ? AND ?) OR substr(done_at,1,10) BETWEEN ? AND ?", a, b, a, b)
            days = rows("SELECT day, summary FROM days WHERE day BETWEEN ? AND ? AND summary!='' ORDER BY day", a, b)
            entries = rows("SELECT day, text FROM entries WHERE day BETWEEN ? AND ? ORDER BY created_at", a, b)
            goals = rows("SELECT week, text, done FROM goals WHERE week BETWEEN ? AND ? ORDER BY week", a, b)
            practice = rows("SELECT kind, substr(at,1,10) AS day FROM practice_log WHERE substr(at,1,10) BETWEEN ? AND ?", a, b)
            reviews = rows("SELECT week, data FROM reviews WHERE week BETWEEN ? AND ? ORDER BY week", a, b)
            saved = c.execute("SELECT data, created_at FROM reviews WHERE week=?", (f"Y{year}",)).fetchone()
            meta = c.execute("SELECT value FROM meta WHERE key=?", (f"year_{year}",)).fetchone()
            notes = c.execute("SELECT value FROM meta WHERE key=?", (f"year_notes_{year}",)).fetchone()
        scores = self.scores_between(a, b)
        dims = self.score_dims()
        months = []
        for m in range(1, 13):
            pre = f"{year}-{m:02d}"
            logged = {d["day"] for d in days if d["day"].startswith(pre)} | {e["day"] for e in entries if e["day"].startswith(pre)}
            ov = [s["overall"] for d, s in scores.items() if d.startswith(pre) and isinstance(s.get("overall"), int)]
            months.append({
                "month": pre, "logged": len(logged),
                "done": sum(1 for i in items if i["kind"] == "todo" and i["done"] and (i["done_at"] or i["day"] or "").startswith(pre)),
                "events": sum(1 for i in items if i["kind"] == "event" and (i["day"] or "").startswith(pre)),
                "practice": sum(1 for p in practice if p["day"].startswith(pre)),
                "score": round(sum(ov) / len(ov), 1) if ov else None,
                "headlines": [json.loads(r["data"]).get("headline", "") for r in reviews if r["week"].startswith(pre)],
            })
        ranked = sorted(((d, s["overall"]) for d, s in scores.items() if isinstance(s.get("overall"), int)), key=lambda x: -x[1])
        summ = {d["day"]: d["summary"] for d in days}
        best = [{"day": d, "score": v, "summary": summ.get(d, "")} for d, v in ranked[:5]]
        top = {x["day"] for x in best}
        worst = [{"day": d, "score": v, "summary": summ.get(d, "")} for d, v in ranked[::-1][:3] if v <= 5 and d not in top]
        pk = {}
        for p in practice:
            pk[p["kind"]] = pk.get(p["kind"], 0) + 1
        first = min([d["day"] for d in days] + [e["day"] for e in entries] + [i["day"] for i in items if i["day"]] or [None]) if (days or entries or items) else None
        return {
            "year": year, "today": today().isoformat(), "first_day": first,
            "stats": {"logged_days": len({d["day"] for d in days} | {e["day"] for e in entries}),
                      "summaries": len(days), "entries": len(entries),
                      "todo_done": sum(1 for i in items if i["kind"] == "todo" and i["done"]),
                      "events": sum(1 for i in items if i["kind"] == "event"),
                      "goals_done": sum(1 for g in goals if g["done"]), "goals_total": len(goals),
                      "practice": pk, "practice_days": len({p["day"] for p in practice}),
                      "scored_days": len(scores), "score_avgs": self.score_stats(a, b)["dims"]},
            "months": months, "best": best, "worst": worst, "goals": goals,
            "done_titles": [i["title"] for i in items if i["kind"] == "todo" and i["done"]],
            "summaries": days, "entries": entries,
            "weekly": [{"week": r["week"], **json.loads(r["data"])} for r in reviews],
            "questions": self.YEAR_QUESTIONS,
            "answers": json.loads(meta[0]) if meta else {},
            "notes": json.loads(notes[0]) if notes else None,
            "review": dict(json.loads(saved["data"]), created_at=saved["created_at"]) if saved else None,
        }

    def save_year_answers(self, year, answers):
        keys = {k for k, _ in self.YEAR_QUESTIONS}
        clean = {k: str(v).strip()[:1500] for k, v in (answers or {}).items() if k in keys and str(v).strip()}
        with self.conn() as c:
            c.execute("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)", (f"year_{year}", json.dumps(clean, ensure_ascii=False)))
        return clean

    def save_year_notes(self, year, notes):
        clean = [{"month": str(n.get("month", ""))[:7], "folder": str(n.get("folder", ""))[:40], "title": str(n.get("title", ""))[:80],
                  "kind": "new" if n.get("kind") == "new" else "edit"} for n in (notes or [])[:600]]
        with self.conn() as c:
            c.execute("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)",
                      (f"year_notes_{year}", json.dumps({"items": clean, "updated_at": now_iso()}, ensure_ascii=False)))
        return {"count": len(clean)}

    def save_review(self, week, data):
        with self.conn() as c:
            c.execute("INSERT INTO reviews(week,data,created_at) VALUES(?,?,?) ON CONFLICT(week) DO UPDATE SET data=excluded.data, created_at=excluded.created_at",
                      (week, json.dumps(data, ensure_ascii=False), now_iso()))

    def practice_today(self):
        with self.conn() as c:
            return {r[0]: r[1] for r in c.execute(
                "SELECT kind, COUNT(*) FROM practice_log WHERE substr(at,1,10)=? GROUP BY kind", (today().isoformat(),))}
