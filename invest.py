"""投资工作台：按《我的投资规则》检查持仓、管理逻辑卡、复核、交易检查、噪音日志、播客笔记和月度复盘。

规则来自 myMD/03-投资/01-当前情况/我的投资规则.md（v2），持仓结构与 05-工作台/holdings.json 相同。
行情：腾讯（A 股/ETF）、Yahoo（美股/加密/金价/汇率）、蛋卷基金（指数 PE 百分位）。只用标准库。

这里不给买卖建议，只按用户自己定的规则做检查和提醒。
"""
import json
import re
import threading
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta

from store import TZ, now_iso, today

UA = {"User-Agent": "Mozilla/5.0"}
LAYER_NAMES = {
    "core_csi300": "核心 · 沪深300", "core_ndx": "核心 · 纳指", "satellite": "卫星",
    "defense": "防守 · 债券", "gold": "黄金", "crypto": "加密", "cash": "现金",
}
LAYER_ORDER = ["core_csi300", "core_ndx", "satellite", "defense", "gold", "crypto", "cash"]
QUESTIONS = [
    ("它怎么赚钱？", "谁付钱、买什么、为什么不自己做？证据：年报“经营情况讨论与分析”的收入拆分、前五大客户占比。"),
    ("赚的钱靠不靠谱？", "收入增速、毛利率、ROE；经营现金流和净利润是否匹配；扣非净利润和一次性收益。"),
    ("凭什么别人抢不走？", "份额、同行对比、客户转换成本、毛利率趋势（价格是否在降）。"),
    ("现在贵不贵？", "当前 PE 和过去 5–10 年区间对比；增速对比；现价隐含了多高的期望。"),
    ("什么会证明我错了？", "把最大的 2–3 个风险写成可观察的事实和阈值，例如“美国客户收入连续两个季度同比下降”。"),
]
BASES = {
    "core_rebalance": "核心仓：比例超出区间 / 新钱补低配",
    "core_valuation": "核心仓：估值档位（<30% 可补到上限，>90% 减到下限）",
    "sat_falsified": "卫星仓：复核结论是“被证伪”，卖出",
    "sat_cheaper": "卫星仓：复核结论是“逻辑成立且更便宜”，加仓",
    "off_rule": "规则外：别人的建议 / 自己的想法",
}
VERDICTS = {"falsified": "被证伪", "holds": "逻辑成立", "unclear": "说不清"}

SCHEMA = """
CREATE TABLE IF NOT EXISTS inv_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS inv_cards (pos_id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS inv_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT, pos_id TEXT NOT NULL, day TEXT NOT NULL, trigger TEXT NOT NULL DEFAULT '',
    verdict TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS inv_trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT, pos_id TEXT, name TEXT NOT NULL, side TEXT NOT NULL, amount REAL NOT NULL,
    basis TEXT NOT NULL, off_rule INTEGER NOT NULL DEFAULT 0, answers TEXT NOT NULL DEFAULT '{}',
    checks TEXT NOT NULL DEFAULT '[]', verdict TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'planned',
    earliest TEXT NOT NULL, deadline TEXT, qty REAL, price REAL, note TEXT NOT NULL DEFAULT '',
    executed_on TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS inv_noise (
    id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, source TEXT NOT NULL, quote TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '', src TEXT NOT NULL DEFAULT '', direction TEXT NOT NULL DEFAULT '',
    price_then REAL, review_on TEXT NOT NULL, price_review REAL, verdict TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS inv_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, title TEXT NOT NULL, source TEXT NOT NULL DEFAULT '',
    data TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS inv_monthly (month TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS inv_snapshots (day TEXT PRIMARY KEY, total REAL NOT NULL, layers TEXT NOT NULL);
"""


def next_trading_day(d):
    d += timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def _get_json(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


class Market:
    """Fetches daily closes (and volume) once per refresh."""

    def __init__(self):
        self.cache, self.warnings = {}, []

    def series(self, src):
        """[(date, close, volume)] ascending. src: tencent:sh510300 / yahoo:^NDX"""
        if src in self.cache:
            return self.cache[src]
        kind, code = src.split(":", 1)
        out = []
        try:
            if kind == "tencent":
                d = _get_json(f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={code},day,,,640,qfq")["data"][code]
                rows = d.get("qfqday") or d.get("day") or []
                out = [(r[0], float(r[2]), float(r[5]) if len(r) > 5 else None) for r in rows]
            elif kind == "yahoo":
                r = _get_json(f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(code)}?range=2y&interval=1d")
                r = r["chart"]["result"][0]
                q = r["indicators"]["quote"][0]
                out = [(datetime.fromtimestamp(t, TZ).strftime("%Y-%m-%d"), c, v)
                       for t, c, v in zip(r["timestamp"], q["close"], q.get("volume") or [None] * len(q["close"])) if c]
        except Exception as e:  # noqa: BLE001
            self.warnings.append(f"行情获取失败 {src}: {e}")
        self.cache[src] = out
        return out

    def last(self, src):
        s = self.series(src)
        return (s[-1][0], s[-1][1]) if s else (None, None)

    def price_on(self, src, day):
        s = [x for x in self.series(src) if x[0] <= day]
        return s[-1][1] if s else None

    def ma(self, src, n):
        s = self.series(src)
        return sum(x[1] for x in s[-n:]) / n if len(s) >= n else None

    def valuations(self, indexes):
        try:
            items = _get_json("https://danjuanfunds.com/djapi/index_eva/dj")["data"]["items"]
        except Exception as e:  # noqa: BLE001
            self.warnings.append(f"估值获取失败: {e}")
            return []
        by = {x["index_code"]: x for x in items}
        out = []
        for ix in indexes:
            x = by.get(ix["code"])
            if not x:
                continue
            p = x.get("pe_percentile")
            band = val_band(p)
            if not ix["layer"].startswith("core"):
                band = (band[0], band[1].split("：")[0] + "（仅参考，卫星仓按逻辑卡决策）")
            out.append({**ix, "pe": x.get("pe"), "pct": p, "date": x.get("date"), "band": list(band)})
        return out


def val_band(p):
    if p is None:
        return ("-", "无数据")
    if p < 0.30:
        return ("cheap", "便宜：新钱可补到区间上限")
    if p < 0.70:
        return ("normal", "正常：按比例规则")
    if p < 0.90:
        return ("rich", "偏贵：停止买入")
    return ("expensive", "很贵：减到区间下限")


def weekly(series):
    """Daily → weekly closes with 13/40-week MAs and the three weekly questions."""
    weeks = {}
    for d, c, v in series:
        y, w, _ = date.fromisoformat(d).isocalendar()
        k = (y, w)
        if k not in weeks:
            weeks[k] = [d, c, 0.0, v is not None]
        weeks[k][0], weeks[k][1] = d, c
        if v is not None:
            weeks[k][2] += v
    rows = [weeks[k] for k in sorted(weeks)]
    closes = [r[1] for r in rows]

    def ma(n, i):
        return sum(closes[i - n + 1:i + 1]) / n if i + 1 >= n else None

    pts = [{"d": r[0], "c": round(r[1], 4), "v": r[2] if r[3] else None,
            "m13": ma(13, i), "m40": ma(40, i)} for i, r in enumerate(rows)]
    pts = pts[-60:]
    if not pts:
        return None
    lastp = pts[-1]
    above = (lastp["c"] > lastp["m40"]) if lastp["m40"] else None
    slope = None
    if len(pts) > 4 and lastp["m40"] and pts[-5]["m40"]:
        ch = lastp["m40"] / pts[-5]["m40"] - 1
        slope = "up" if ch > 0.005 else "down" if ch < -0.005 else "flat"
    spike = None
    vols = [p["v"] for p in pts if p["v"]]
    if len(vols) >= 23:
        base = sorted(vols[-23:-3])[10]
        recent = [p for p in pts[-3:] if p["v"]]
        hit = [p["d"] for p in recent if base and p["v"] > 2 * base]
        spike = hit[-1] if hit else False
    below13 = (lastp["c"] < lastp["m13"]) if lastp["m13"] else None
    for p in pts:
        for k in ("m13", "m40"):
            if p[k] is not None:
                p[k] = round(p[k], 4)
    return {"pts": pts, "above40": above, "slope40": slope, "vol_spike": spike, "below13": below13}


class Invest:
    def __init__(self, store, ai=None):
        self.store, self.ai = store, ai
        self.lock = threading.Lock()
        self.refreshing = False
        with self.store.conn() as c:
            c.executescript(SCHEMA)

    # ---------- kv ----------
    def kv(self, key, default=None):
        with self.store.conn() as c:
            row = c.execute("SELECT value FROM inv_kv WHERE key=?", (key,)).fetchone()
        return json.loads(row["value"]) if row else default

    def kv_meta(self, key):
        with self.store.conn() as c:
            row = c.execute("SELECT updated_at FROM inv_kv WHERE key=?", (key,)).fetchone()
        return row["updated_at"] if row else None

    def set_kv(self, key, value):
        with self.store.conn() as c:
            c.execute("INSERT INTO inv_kv(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET "
                      "value=excluded.value, updated_at=excluded.updated_at",
                      (key, json.dumps(value, ensure_ascii=False, default=str), now_iso()))

    def holdings(self):
        return self.kv("holdings")

    def set_holdings(self, h):
        if not isinstance(h, dict) or not isinstance(h.get("positions"), list) or not isinstance(h.get("limits"), dict):
            raise ValueError("持仓数据格式不对：需要 limits 和 positions")
        ids = [p.get("id") for p in h["positions"]]
        if any(not i for i in ids) or len(set(ids)) != len(ids):
            raise ValueError("每个持仓都要有唯一的 id")
        h["updated"] = today().isoformat()
        self.set_kv("holdings", h)

    # ---------- refresh (port of check.py) ----------
    def refresh(self, market=None):
        h = self.holdings()
        if not h:
            return None
        with self.lock:
            self.refreshing = True
            try:
                res = self._compute(h, market or Market())
            finally:
                self.refreshing = False
        self.set_kv("latest", res)
        if res["total"]:
            with self.store.conn() as c:
                c.execute("INSERT OR REPLACE INTO inv_snapshots(day,total,layers) VALUES(?,?,?)",
                          (today().isoformat(), res["total"], json.dumps(res["layers"])))
        self._market = market
        return res

    def _compute(self, cfg, mk):
        lim = cfg["limits"]
        fx_date, usdcny = mk.last("yahoo:CNY=X")
        if not usdcny:
            usdcny = 6.65
            mk.warnings.append("汇率获取失败，暂用 6.65")
        rows = []
        charts = {}
        for p in cfg["positions"]:
            r = {k: p.get(k) for k in ("id", "name", "code", "layer", "account", "kind", "note")}
            src = p.get("price", "static")
            value = cost = px_date = trend_src = None
            if src.startswith(("tencent:", "yahoo:")):
                px_date, px = mk.last(src)
                trend_src = src
                if px:
                    value = px * float(p.get("qty") or 0) * (usdcny if p.get("fx") else 1)
                    r["price_now"] = px
            elif src == "proxy":
                b = p["base"]
                trend_src = p["proxy"]
                px_date, px = mk.last(p["proxy"])
                p0 = b.get("proxy_price") or mk.price_on(p["proxy"], b["date"])
                if px and p0:
                    ratio = px / p0
                    if "value_usd" in b:
                        value = b["value_usd"] * ratio * usdcny
                    else:
                        value = b["value"] * ratio * ((usdcny / b["fx"]) if b.get("fx") else 1)
                    r["proxy_now"] = px
            elif src == "gold_cny_gram":
                px_date, oz = mk.last("yahoo:GC=F")
                if oz:
                    g = oz / 31.1035 * usdcny
                    value = g * p["qty_gram"]
                    r["price_now"] = round(g, 1)
            elif src == "static":
                value = p.get("value")
                px_date = p.get("value_date")
                r["static"] = True
            if p.get("cost_total") is not None:
                cost = p["cost_total"]
            elif p.get("cost_total_usd") is not None:
                cost = p["cost_total_usd"] * usdcny
            r.update(value=value, cost=cost, px_date=px_date, trend_src=trend_src)
            r["pnl"] = (value / cost - 1) if (value and cost) else None
            if trend_src:
                s = mk.series(trend_src)
                close = s[-1][1] if s else None
                for n in (lim["satellite_ma_days"], lim["core_trend_ma_days"]):
                    m = mk.ma(trend_src, n)
                    r[f"ma{n}"] = m
                    r[f"above_ma{n}"] = (close > m) if (close and m) else None
                if p["layer"] in ("core_csi300", "core_ndx", "satellite", "gold", "crypto") and trend_src not in charts:
                    charts[trend_src] = weekly(s)
            if value is None:
                mk.warnings.append(f"{p['name']} 无法估值")
            rows.append(r)
        total = sum(r["value"] or 0 for r in rows)
        layers = {}
        for r in rows:
            r["weight"] = (r["value"] or 0) / total if total else 0
            layers[r["layer"]] = layers.get(r["layer"], 0) + (r["value"] or 0)
        return {
            "generated": datetime.now(TZ).strftime("%Y-%m-%d %H:%M"), "usdcny": usdcny, "fx_date": fx_date,
            "total": total, "layers": layers, "rows": rows, "valuations": mk.valuations(cfg.get("valuation_indexes", [])),
            "limits": lim, "warnings": mk.warnings, "charts": charts,
        }

    # ---------- cards ----------
    def cards(self):
        with self.store.conn() as c:
            rows = c.execute("SELECT * FROM inv_cards").fetchall()
        return {r["pos_id"]: self._card(r) for r in rows}

    def _card(self, r):
        d = json.loads(r["data"])
        q = d.get("q") or []
        q = (q + [{} for _ in range(5)])[:5]
        d["q"] = [{"mine": x.get("mine", ""), "checked": x.get("checked", "")} for x in q]
        d.setdefault("falsify", [])
        d.setdefault("next_review", "")
        n = sum(1 for i, x in enumerate(d["q"]) if x["mine"].strip() and (x["checked"].strip() or (i == 4 and d["falsify"])))
        d["progress"] = n
        d["complete"] = n == 5 and len([f for f in d["falsify"] if f.strip()]) >= 2
        d["status"] = "完成" if d["complete"] else f"编写中（{n}/5）"
        return {"pos_id": r["pos_id"], "name": r["name"], "updated_at": r["updated_at"], **d}

    def card(self, pos_id):
        with self.store.conn() as c:
            r = c.execute("SELECT * FROM inv_cards WHERE pos_id=?", (pos_id,)).fetchone()
        return self._card(r) if r else None

    def save_card(self, pos_id, p):
        name = str(p.get("name") or "").strip()[:80]
        old = self.card(pos_id)
        if not name:
            name = old["name"] if old else self._pos_name(pos_id)
        data = {
            "q": [{"mine": str(x.get("mine", ""))[:6000], "checked": str(x.get("checked", ""))[:12000]}
                  for x in (p.get("q") or [])[:5]],
            "falsify": [str(f).strip()[:300] for f in (p.get("falsify") or []) if str(f).strip()][:8],
            "next_review": str(p.get("next_review") or "")[:10],
            "notes": str(p.get("notes") or "")[:8000],
        }
        if data["next_review"]:
            date.fromisoformat(data["next_review"])
        with self.store.conn() as c:
            c.execute("INSERT INTO inv_cards(pos_id,name,data,updated_at) VALUES(?,?,?,?) ON CONFLICT(pos_id) DO UPDATE SET "
                      "name=excluded.name, data=excluded.data, updated_at=excluded.updated_at",
                      (pos_id, name, json.dumps(data, ensure_ascii=False), now_iso()))
        return self.card(pos_id)

    def _pos_name(self, pos_id):
        for p in (self.holdings() or {}).get("positions", []):
            if p["id"] == pos_id:
                return p["name"]
        return pos_id

    def card_feedback(self, pos_id, qi):
        card = self.card(pos_id)
        if not card or not (0 <= qi < 5):
            raise KeyError(pos_id)
        q = card["q"][qi]
        if not q["mine"].strip():
            raise ValueError("先用自己的话写下回答，再请 AI 点评")
        others = "\n".join(f"Q{i + 1} {QUESTIONS[i][0]}：{(x['checked'] or x['mine'])[:400]}"
                           for i, x in enumerate(card["q"]) if i != qi and (x["checked"] or x["mine"]))
        return self.ai.card_feedback(card["name"], QUESTIONS[qi][0], QUESTIONS[qi][1], q["mine"], q["checked"], others)

    # ---------- reviews ----------
    def reviews(self, pos_id=None, limit=50):
        sql, args = "SELECT * FROM inv_reviews", ()
        if pos_id:
            sql, args = sql + " WHERE pos_id=?", (pos_id,)
        with self.store.conn() as c:
            return [dict(r) for r in c.execute(sql + " ORDER BY day DESC, id DESC LIMIT ?", args + (limit,))]

    def add_review(self, p):
        pos_id, verdict = str(p.get("pos_id") or ""), str(p.get("verdict") or "")
        if verdict not in VERDICTS:
            raise ValueError("结论只能是：被证伪 / 逻辑成立 / 说不清")
        if not pos_id:
            raise ValueError("pos_id is required")
        note = str(p.get("note") or "").strip()[:3000]
        t = today()
        with self.store.conn() as c:
            c.execute("INSERT INTO inv_reviews(pos_id,day,trigger,verdict,note,created_at) VALUES(?,?,?,?,?,?)",
                      (pos_id, t.isoformat(), str(p.get("trigger") or "")[:200], verdict, note, now_iso()))
        card = self.card(pos_id)
        if card:
            nxt = p.get("next_review") or (t + timedelta(days=14 if verdict == "unclear" else 90)).isoformat()
            card["next_review"] = nxt
            self.save_card(pos_id, card)
        out = {"ok": True, "verdict": verdict}
        if verdict == "falsified":
            out["todo"] = f"按规则：一周内卖出 {self._pos_name(pos_id)}，不等回本（{(t + timedelta(days=7)).isoformat()} 前）"
        elif verdict == "holds":
            out["room"] = self.room(pos_id)
        else:
            out["todo"] = f"不动、不加；{(t + timedelta(days=14)).isoformat()} 前把缺的信息补进逻辑卡"
        return out

    def room(self, pos_id):
        """How much more could be added to a satellite position within the caps."""
        latest, h = self.kv("latest") or {}, self.holdings() or {}
        lim = h.get("limits", {})
        total = latest.get("total") or 0
        sat = (latest.get("layers") or {}).get("satellite", 0)
        sat_room = lim.get("satellite_total_max", 0.15) * total - sat
        row = next((r for r in latest.get("rows", []) if r["id"] == pos_id), None)
        single = None
        if row and row.get("kind") == "stock":
            single = lim.get("single_stock_max_value", 45000) - (row.get("cost") or 0)
        rooms = [x for x in (sat_room, single) if x is not None]
        return {"satellite_room": round(sat_room), "single_room": None if single is None else round(single),
                "max_add": round(max(0, min(rooms))) if rooms else 0}

    # ---------- trades ----------
    def trades(self, limit=100):
        with self.store.conn() as c:
            rows = [dict(r) for r in c.execute("SELECT * FROM inv_trades ORDER BY id DESC LIMIT ?", (limit,))]
        for r in rows:
            r["answers"], r["checks"] = json.loads(r["answers"]), json.loads(r["checks"])
            r["basis_name"] = BASES.get(r["basis"], r["basis"])
        return rows

    def check_trade(self, p):
        latest, h = self.kv("latest") or {}, self.holdings() or {}
        lim = h.get("limits", {})
        side = p.get("side")
        if side not in ("buy", "sell"):
            raise ValueError("side 只能是 buy 或 sell")
        amount = float(p.get("amount") or 0)
        if amount <= 0:
            raise ValueError("金额要大于 0")
        basis = p.get("basis")
        if basis not in BASES:
            raise ValueError("请选这笔操作对应哪条规则")
        pos_id = p.get("pos_id") or None
        row = next((r for r in latest.get("rows", []) if r["id"] == pos_id), None) if pos_id else None
        layer = row["layer"] if row else (p.get("layer") or "satellite")
        name = row["name"] if row else str(p.get("name") or "").strip()
        if not name:
            raise ValueError("选一个持仓，或者填新标的名称")
        if side == "sell" and not row:
            raise ValueError("卖出要选一个已有持仓")
        total = latest.get("total") or 0
        if not total:
            raise ValueError("还没有持仓数据，先刷新")
        layers = latest.get("layers", {})
        checks = []

        def add(level, text):
            checks.append({"level": level, "text": text})

        cur = layers.get(layer, 0)
        new_total = total + amount if side == "buy" else total
        new_w = (cur + (amount if side == "buy" else -amount)) / new_total
        cur_w = cur / total
        add("info", f"{LAYER_NAMES.get(layer, layer)}：现在 {cur_w:.1%} → 操作后约 {new_w:.1%}"
                    + ("（按新钱买入估算）" if side == "buy" else ""))
        is_core = layer.startswith("core")
        val = next((v for v in latest.get("valuations", []) if v["layer"] == layer), None)
        L = lim.get(layer) if is_core else None
        off = basis == "off_rule"

        # --- basis must match the facts ---
        if basis in ("core_rebalance", "core_valuation") and not is_core:
            add("block", "这条规则只适用于核心仓（沪深300 / 纳指）")
        if basis in ("sat_falsified", "sat_cheaper") and layer != "satellite":
            add("block", "这条规则只适用于卫星仓")
        if basis == "core_rebalance" and is_core and L:
            if side == "buy":
                if cur_w >= L["target"]:
                    add("block", f"这一类 {cur_w:.1%} 不低于目标 {L['target']:.0%}，新钱不该补这里")
                elif new_w > L["high"]:
                    add("warn", f"买完 {new_w:.1%} 会超过上限 {L['high']:.0%}，金额减一点，补到目标 {L['target']:.0%} 附近就够")
                else:
                    add("ok", f"低于目标 {L['target']:.0%}，新钱可以补这里")
            else:
                if cur_w <= L["high"]:
                    add("block", f"这一类 {cur_w:.1%} 没超过上限 {L['high']:.0%}，不能按这条卖")
                elif new_w < L["target"] - 0.01:
                    add("warn", f"卖完 {new_w:.1%} 低于目标 {L['target']:.0%}，规则是卖回目标就停")
                else:
                    add("ok", f"超过上限 {L['high']:.0%}，卖回目标 {L['target']:.0%}")
        if basis == "core_valuation" and is_core and L:
            pct = val and val.get("pct")
            if pct is None:
                add("warn", "没有拿到估值数据，先刷新")
            elif side == "buy":
                if pct >= 0.30:
                    add("block", f"PE 分位 {pct:.0%}，不低于 30%，估值规则不支持多买（只能按比例规则）")
                elif new_w > L["high"]:
                    add("warn", f"便宜时最多补到区间上限 {L['high']:.0%}，买完会到 {new_w:.1%}")
                else:
                    add("ok", f"PE 分位 {pct:.0%}（便宜）：新钱可以补到上限 {L['high']:.0%}")
            else:
                if pct < 0.90:
                    add("block", f"PE 分位 {pct:.0%}，没到 90%，估值规则不支持卖出")
                elif new_w < L["low"] - 0.01:
                    add("warn", f"规则是减到下限 {L['low']:.0%}，卖完会到 {new_w:.1%}")
                else:
                    add("ok", f"PE 分位 {pct:.0%}（很贵）：减到区间下限 {L['low']:.0%}")
        if basis == "sat_falsified":
            if side != "sell":
                add("block", "被证伪只能卖")
            rv = [r for r in self.reviews(pos_id, 5) if r["verdict"] == "falsified"
                  and (today() - date.fromisoformat(r["day"])).days <= 14]
            if rv:
                add("ok", f"{rv[0]['day']} 复核结论：被证伪 → 一周内卖出，不等回本")
            else:
                add("block", "最近两周没有“被证伪”的复核记录，先做一次复核")
        if basis == "sat_cheaper":
            if side != "buy":
                add("block", "这条规则只用于加仓")
            rv = [r for r in self.reviews(pos_id, 5) if r["verdict"] == "holds"
                  and (today() - date.fromisoformat(r["day"])).days <= 30] if pos_id else []
            if rv:
                add("ok", f"{rv[0]['day']} 复核结论：逻辑成立")
            else:
                add("block", "最近 30 天没有“逻辑成立”的复核记录，先做一次复核")
            if row and row.get("pnl") is not None and row["pnl"] >= 0:
                add("warn", f"现价比成本高 {row['pnl']:+.1%}，并不比买入时便宜")

        # --- caps & valuation for any buy ---
        if side == "buy" and is_core and val and val.get("band"):
            if val["band"][0] in ("rich", "expensive"):
                add("block", f"{val['label']} PE 分位 {val['pct']:.0%}：{val['band'][1]}")
        if side == "buy" and is_core and row:
            above = row.get("above_ma200")
            if above is True:
                add("info", "价格在 200 日线上方：需要买时可以一次买完")
            elif above is False:
                add("info", f"价格在 200 日线下方：分 3 个月买完（每月约 {amount / 3:,.0f} 元）")
        if side == "buy" and layer == "satellite":
            sat_after = (layers.get("satellite", 0) + amount) / new_total
            cap = lim.get("satellite_total_max", 0.15)
            add("block" if sat_after > cap else "ok", f"卫星合计买完约 {sat_after:.1%}（上限 {cap:.0%}）")
            kind = row.get("kind") if row else p.get("kind")
            if kind == "stock":
                cost_after = (row.get("cost") or 0) + amount if row else amount
                mx = lim.get("single_stock_max_value", 45000)
                add("block" if cost_after > mx * 1.02 else "ok", f"单只个股成本买完约 {cost_after:,.0f}（上限约 {mx:,.0f}）")
            card = self.card(pos_id) if pos_id else None
            if not card or not [f for f in card["falsify"] if f.strip()]:
                add("block", "没有逻辑卡（至少要写出证伪条件），不能加仓")
            elif not card["complete"]:
                add("warn", f"逻辑卡{card['status']}，最好先写完")

        # --- external-advice filter ---
        earliest = today()
        deadline = None
        if off:
            a = p.get("answers") or {}
            missing = [k for k, lbl in (("what", "买卖什么"), ("how_much", "多少"), ("why", "为什么")) if not str(a.get(k, "")).strip()]
            if missing:
                add("block", "三个问题没答全（" + "、".join({"what": "买卖什么", "how_much": "多少", "why": "为什么"}[m] for m in missing)
                    + "）：就什么都不做，把这条记进噪音日志")
            else:
                add("ok", "三个问题都答了")
            month = today().strftime("%Y-%m")
            with self.store.conn() as c:
                used = c.execute("SELECT COUNT(*) FROM inv_trades WHERE off_rule=1 AND status IN ('planned','done') "
                                 "AND substr(created_at,1,7)=?", (month,)).fetchone()[0]
            add("block" if used >= 1 else "ok", f"本月规则外操作已用 {used}/1 次")
            cap3 = 0.03 * total
            add("block" if amount > cap3 else "ok", f"金额 {amount:,.0f}，上限是投资池的 3%（约 {cap3:,.0f}）")
            earliest = next_trading_day(today())
            add("info", f"冷静期一个交易日：今天不做，最早 {earliest.month}月{earliest.day}日 再决定")
        if basis == "sat_falsified":
            deadline = today() + timedelta(days=7)

        blocked = any(c["level"] == "block" for c in checks)
        if blocked:
            verdict = "不可以"
            summary = "按你的规则：不可以。" + next(c["text"] for c in checks if c["level"] == "block")
        elif off:
            verdict = "明天再决定"
            summary = f"按你的规则：明天再决定。这是规则外操作，冷静期过了（{earliest.isoformat()}）还想做再执行。"
        else:
            verdict = "可以"
            summary = f"按你的规则：可以。依据是“{BASES[basis]}”。"
        return {"name": name, "pos_id": pos_id, "layer": layer, "side": side, "amount": amount, "basis": basis,
                "off_rule": off, "checks": checks, "verdict": verdict, "summary": summary,
                "earliest": earliest.isoformat(), "deadline": deadline.isoformat() if deadline else None}

    def plan_trade(self, p):
        res = self.check_trade(p)
        if res["verdict"] == "不可以":
            raise ValueError(res["summary"])
        with self.store.conn() as c:
            cur = c.execute(
                "INSERT INTO inv_trades(pos_id,name,side,amount,basis,off_rule,answers,checks,verdict,status,earliest,deadline,note,created_at)"
                " VALUES(?,?,?,?,?,?,?,?,?,'planned',?,?,?,?)",
                (res["pos_id"], res["name"], res["side"], res["amount"], res["basis"], int(res["off_rule"]),
                 json.dumps(p.get("answers") or {}, ensure_ascii=False), json.dumps(res["checks"], ensure_ascii=False),
                 res["verdict"], res["earliest"], res["deadline"], str(p.get("note") or "")[:500], now_iso()))
        res["id"] = cur.lastrowid
        if p.get("layer") and not res["pos_id"]:
            with self.store.conn() as c:
                c.execute("UPDATE inv_trades SET note=? WHERE id=?",
                          (json.dumps({"layer": p.get("layer"), "code": p.get("code"), "kind": p.get("kind"),
                                       "note": p.get("note") or ""}, ensure_ascii=False), res["id"]))
        return res

    def update_trade(self, trade_id, p):
        with self.store.conn() as c:
            t = c.execute("SELECT * FROM inv_trades WHERE id=?", (trade_id,)).fetchone()
        if not t:
            raise KeyError(trade_id)
        t = dict(t)
        status = p.get("status")
        if status == "cancelled":
            with self.store.conn() as c:
                c.execute("UPDATE inv_trades SET status='cancelled' WHERE id=?", (trade_id,))
            return {"ok": True}
        if status != "done":
            raise ValueError("status 只能是 done 或 cancelled")
        if t["status"] != "planned":
            raise ValueError("这笔已经处理过了")
        if t["earliest"] > today().isoformat():
            raise ValueError(f"冷静期还没过，最早 {t['earliest']}")
        amount = float(p.get("amount") or t["amount"])
        qty = float(p["qty"]) if p.get("qty") not in (None, "") else None
        price = float(p["price"]) if p.get("price") not in (None, "") else None
        self._apply_trade(t, amount, qty, price, bool(p.get("use_cash")))
        with self.store.conn() as c:
            c.execute("UPDATE inv_trades SET status='done', amount=?, qty=?, price=?, executed_on=? WHERE id=?",
                      (amount, qty, price, today().isoformat(), trade_id))
        self.refresh(getattr(self, "_market", None))
        return {"ok": True}

    def _apply_trade(self, t, amount, qty, price, use_cash):
        h = self.holdings()
        latest = self.kv("latest") or {}
        usd = latest.get("usdcny") or 6.65
        sign = 1 if t["side"] == "buy" else -1
        pos = next((x for x in h["positions"] if x["id"] == t["pos_id"]), None)
        if pos is None:
            if t["side"] == "sell":
                raise ValueError("找不到这个持仓")
            extra = {}
            try:
                extra = json.loads(t["note"] or "{}")
            except ValueError:
                pass
            code = str(extra.get("code") or "").strip()
            pid = re.sub(r"\W+", "_", code or t["name"]).strip("_").lower() or f"p{t['id']}"
            pos = {"id": pid, "name": t["name"], "layer": extra.get("layer") or "satellite", "account": "",
                   "cost_total": 0}
            if extra.get("kind"):
                pos["kind"] = extra["kind"]
            if re.fullmatch(r"\d{6}", code):
                pos.update(code=code, price=f"tencent:{'sh' if code[0] in '569' else 'sz'}{code}", qty=0)
                if qty is None and price:
                    qty = amount / price
                if qty is None:
                    raise ValueError("新买的股票/ETF 要填成交数量")
            else:
                pos.update(price="static", value=0, value_date=today().isoformat())
            h["positions"].append(pos)
            t["pos_id"] = pid
            with self.store.conn() as c:
                c.execute("UPDATE inv_trades SET pos_id=? WHERE id=?", (pid, t["id"]))
        row = next((r for r in latest.get("rows", []) if r["id"] == pos["id"]), {})
        kind = pos.get("price", "static")
        before_value = row.get("value") or 0
        if kind.startswith(("tencent:", "yahoo:")) or kind == "gold_cny_gram":
            key = "qty_gram" if kind == "gold_cny_gram" else "qty"
            if qty is None:
                px = row.get("price_now")
                if not px:
                    raise ValueError("请填成交数量")
                qty = amount / (px * (usd if pos.get("fx") else 1))
            old = float(pos.get(key) or 0)
            if sign < 0 and qty > old + 1e-9:
                raise ValueError(f"卖出数量超过持有（{old:g}）")
            frac = qty / old if old else 0
            pos[key] = round(old + sign * qty, 8)
            self._adjust_cost(pos, amount, sign, frac, usd)
        elif kind == "proxy":
            b = pos["base"]
            new_val = max(0.0, before_value + sign * amount)
            frac = amount / before_value if before_value else 0
            px_now = row.get("proxy_now")
            if not px_now:
                raise ValueError("拿不到代理价格，先刷新再记")
            if "value_usd" in b:
                pos["base"] = {"date": today().isoformat(), "value_usd": round(new_val / usd, 2), "proxy_price": px_now}
            else:
                nb = {"date": today().isoformat(), "value": round(new_val, 2), "proxy_price": px_now}
                if b.get("fx"):
                    nb["fx"] = usd
                pos["base"] = nb
            self._adjust_cost(pos, amount, sign, frac, usd)
        else:
            old = float(pos.get("value") or 0)
            frac = amount / old if old else 0
            pos["value"] = round(max(0.0, old + sign * amount), 2)
            pos["value_date"] = today().isoformat()
            if pos.get("cost_total") is not None:
                self._adjust_cost(pos, amount, sign, frac, usd)
        if use_cash:
            cash = next((x for x in h["positions"] if x["layer"] == "cash" and x.get("account") == pos.get("account")), None)
            if cash:
                cash["value"] = round(float(cash.get("value") or 0) - sign * amount, 2)
                cash["value_date"] = today().isoformat()
        self.set_holdings(h)

    @staticmethod
    def _adjust_cost(pos, amount, sign, frac, usd):
        key = "cost_total_usd" if pos.get("cost_total_usd") is not None else "cost_total"
        old = float(pos.get(key) or 0)
        if sign > 0:
            pos[key] = round(old + (amount / usd if key == "cost_total_usd" else amount), 2)
        else:
            pos[key] = round(old * max(0.0, 1 - frac), 2)

    # ---------- noise log ----------
    def noise(self):
        with self.store.conn() as c:
            return [dict(r) for r in c.execute("SELECT * FROM inv_noise ORDER BY day DESC, id DESC LIMIT 200")]

    def _src_for(self, target):
        h = self.holdings() or {}
        t = (target or "").strip()
        if not t:
            return ""
        for p in h.get("positions", []):
            if t in (p["id"], p.get("code"), p["name"]) or (len(t) >= 2 and t in p["name"]):
                s = p.get("price", "")
                return p["proxy"] if s == "proxy" else s if s.startswith(("tencent:", "yahoo:")) else ""
        if re.fullmatch(r"\d{6}", t):
            return f"tencent:{'sh' if t[0] in '569' else 'sz'}{t}"
        if re.fullmatch(r"[A-Za-z^.\-=]{1,10}", t):
            return f"yahoo:{t.upper()}"
        return ""

    def add_noise(self, p):
        source, quote = str(p.get("source") or "").strip()[:60], str(p.get("quote") or "").strip()[:500]
        if not source or not quote:
            raise ValueError("来源和原话都要填")
        target = str(p.get("target") or "").strip()[:60]
        src = str(p.get("src") or "") or self._src_for(target)
        price = None
        if src:
            price = Market().last(src)[1]
        d = today()
        with self.store.conn() as c:
            cur = c.execute("INSERT INTO inv_noise(day,source,quote,target,src,direction,price_then,review_on,created_at)"
                            " VALUES(?,?,?,?,?,?,?,?,?)",
                            (d.isoformat(), source, quote, target, src, str(p.get("direction") or "")[:10], price,
                             (d + timedelta(days=28)).isoformat(), now_iso()))
        return {"id": cur.lastrowid, "price_then": price, "src": src}

    def review_noise(self, nid, p):
        with self.store.conn() as c:
            n = c.execute("SELECT * FROM inv_noise WHERE id=?", (nid,)).fetchone()
        if not n:
            raise KeyError(nid)
        verdict = str(p.get("verdict") or "")
        if verdict not in ("对", "错", "说不清"):
            if p.get("peek"):
                price = Market().last(n["src"])[1] if n["src"] else None
                return {"price_now": price, "price_then": n["price_then"]}
            raise ValueError("结论只能是 对 / 错 / 说不清")
        price = p.get("price_review")
        if price in (None, "") and n["src"]:
            price = Market().last(n["src"])[1]
        with self.store.conn() as c:
            c.execute("UPDATE inv_noise SET verdict=?, price_review=? WHERE id=?", (verdict, price, nid))
        return {"ok": True}

    def delete_noise(self, nid):
        with self.store.conn() as c:
            c.execute("DELETE FROM inv_noise WHERE id=?", (nid,))

    def noise_stats(self):
        stats = {}
        for n in self.noise():
            s = stats.setdefault(n["source"], {"source": n["source"], "n": 0, "right": 0, "wrong": 0})
            s["n"] += 1
            if n["verdict"] == "对":
                s["right"] += 1
            elif n["verdict"] == "错":
                s["wrong"] += 1
        return sorted(stats.values(), key=lambda s: -s["n"])

    # ---------- podcast notes ----------
    def notes(self):
        with self.store.conn() as c:
            rows = [dict(r) for r in c.execute("SELECT * FROM inv_notes ORDER BY day DESC, id DESC LIMIT 100")]
        for r in rows:
            r["data"] = json.loads(r["data"])
        return rows

    def add_note(self, p):
        title, text = str(p.get("title") or "").strip()[:120], str(p.get("text") or "").strip()[:20000]
        if not text:
            raise ValueError("把节目文字稿或要点贴进来")
        h = self.holdings() or {}
        cards = self.cards()
        held = [f"{x['name']}（{LAYER_NAMES.get(x['layer'], x['layer'])}）" for x in h.get("positions", [])
                if x["layer"] in ("core_csi300", "core_ndx", "satellite", "gold", "crypto")]
        theses = [f"{c['name']}：证伪条件 " + "；".join(c["falsify"]) for c in cards.values() if c["falsify"]]
        data = self.ai.podcast_notes(title, text, held, theses)
        with self.store.conn() as c:
            cur = c.execute("INSERT INTO inv_notes(day,title,source,data,created_at) VALUES(?,?,?,?,?)",
                            (today().isoformat(), title or data.get("title") or "播客笔记", str(p.get("source") or "")[:80],
                             json.dumps(data, ensure_ascii=False), now_iso()))
        return {"id": cur.lastrowid, "data": data}

    def delete_note(self, nid):
        with self.store.conn() as c:
            c.execute("DELETE FROM inv_notes WHERE id=?", (nid,))

    # ---------- monthly ----------
    def month_bundle(self, month):
        y, m = map(int, month.split("-"))
        start = date(y, m, 1)
        end = date(y + (m == 12), m % 12 + 1, 1)
        prev_start = date(y - (m == 1), (m - 2) % 12 + 1, 1)
        with self.store.conn() as c:
            snap_end = c.execute("SELECT * FROM inv_snapshots WHERE day<? ORDER BY day DESC LIMIT 1", (end.isoformat(),)).fetchone()
            snap_start = c.execute("SELECT * FROM inv_snapshots WHERE day<? ORDER BY day DESC LIMIT 1", (start.isoformat(),)).fetchone() \
                or c.execute("SELECT * FROM inv_snapshots WHERE day>=? ORDER BY day LIMIT 1", (start.isoformat(),)).fetchone()
            trades = [dict(r) for r in c.execute("SELECT * FROM inv_trades WHERE status='done' AND executed_on>=? AND executed_on<?",
                                                 (start.isoformat(), end.isoformat()))]
            off = c.execute("SELECT COUNT(*) FROM inv_trades WHERE off_rule=1 AND status='done' AND executed_on>=? AND executed_on<?",
                            (start.isoformat(), end.isoformat())).fetchone()[0]
            reviews = [dict(r) for r in c.execute("SELECT * FROM inv_reviews WHERE day>=? AND day<?", (start.isoformat(), end.isoformat()))]
            saved = c.execute("SELECT * FROM inv_monthly WHERE month=?", (month,)).fetchone()
            prev = c.execute("SELECT * FROM inv_monthly WHERE month=?", (prev_start.strftime("%Y-%m"),)).fetchone()
        t0 = snap_start["total"] if snap_start else None
        t1 = snap_end["total"] if snap_end else None
        since = snap_start["day"] if snap_start and snap_start["day"] >= start.isoformat() else ""
        flows = sum(t["amount"] * (1 if t["side"] == "buy" else -1) for t in trades if (t["executed_on"] or "") > since)
        if snap_start and snap_end and snap_start["day"] == snap_end["day"]:
            t0 = t1 = None
        cards = self.cards()
        h = self.holdings() or {}
        sat_ids = [p["id"] for p in h.get("positions", []) if p["layer"] == "satellite"]
        due = [c["name"] for c in cards.values() if c["next_review"] and c["next_review"] < end.isoformat()]
        noise_due = [n for n in self.noise() if not n["verdict"] and n["review_on"] < end.isoformat()]
        latest = self.kv("latest") or {}
        return {
            "month": month, "start_total": t0, "start_day": snap_start["day"] if snap_start else None,
            "end_total": t1, "end_day": snap_end["day"] if snap_end else None, "flows": flows,
            "market": (t1 - t0 - flows) if (t0 and t1) else None,
            "trades": trades, "off_rule": off, "reviews": reviews,
            "cards_done": sum(1 for i in sat_ids if cards.get(i, {}).get("complete")), "cards_total": len(sat_ids),
            "cards_missing": [p["name"] for p in h.get("positions", []) if p["layer"] == "satellite" and p["id"] not in cards],
            "cards_due": due, "noise_due": noise_due, "noise_stats": self.noise_stats(),
            "valuations": latest.get("valuations", []), "layers": latest.get("layers", {}), "total": latest.get("total"),
            "saved": json.loads(saved["data"]) if saved else None,
            "prev": json.loads(prev["data"]) if prev else None,
        }

    def save_month(self, month, p):
        if not re.fullmatch(r"\d{4}-\d{2}", month):
            raise ValueError("month 格式是 YYYY-MM")
        b = self.month_bundle(month)
        data = {"learned": str(p.get("learned") or "")[:2000], "next": [str(x)[:200] for x in (p.get("next") or []) if str(x).strip()][:5],
                "note": str(p.get("note") or "")[:4000], "snapshot": {k: b[k] for k in ("start_total", "end_total", "flows", "market", "off_rule")},
                "done_at": now_iso()}
        with self.store.conn() as c:
            c.execute("INSERT OR REPLACE INTO inv_monthly(month,data,updated_at) VALUES(?,?,?)",
                      (month, json.dumps(data, ensure_ascii=False), now_iso()))
        if p.get("as_todos"):
            for x in data["next"]:
                self.store.create_item({"kind": "todo", "title": f"投资：{x}", "day": None})
        return self.month_bundle(month)

    def year_summary(self, year):
        a, b = f"{year}-01-01", f"{year}-12-31"
        with self.store.conn() as c:
            first = c.execute("SELECT * FROM inv_snapshots WHERE day BETWEEN ? AND ? ORDER BY day LIMIT 1", (a, b)).fetchone()
            last = c.execute("SELECT * FROM inv_snapshots WHERE day BETWEEN ? AND ? ORDER BY day DESC LIMIT 1", (a, b)).fetchone()
            trades = c.execute("SELECT COUNT(*), SUM(off_rule) FROM inv_trades WHERE status='done' AND executed_on BETWEEN ? AND ?", (a, b)).fetchone()
            reviews = c.execute("SELECT COUNT(*) FROM inv_reviews WHERE day BETWEEN ? AND ?", (a, b)).fetchone()[0]
            months = [dict(r) for r in c.execute("SELECT * FROM inv_monthly WHERE month BETWEEN ? AND ? ORDER BY month", (a[:7], b[:7]))]
        learned = [{"month": m["month"], "learned": json.loads(m["data"]).get("learned", "")} for m in months]
        cards = self.cards()
        return {"first": dict(first) if first else None, "last": dict(last) if last else None,
                "trades": trades[0] or 0, "off_rule": trades[1] or 0, "reviews": reviews,
                "learned": [x for x in learned if x["learned"]], "cards_done": sum(1 for c in cards.values() if c["complete"]),
                "cards": len(cards), "noise": len(self.noise()), "noise_stats": self.noise_stats()}

    # ---------- today's list ----------
    def alerts(self):
        """Everything the rules say needs attention, newest data first. Each: kind, text, act, pos_id."""
        latest, h = self.kv("latest"), self.holdings()
        if not latest or not h:
            return []
        lim = h["limits"]
        out = []

        def add(kind, text, act=None, pos_id=None, ref=None):
            out.append({"kind": kind, "text": text, "act": act, "pos_id": pos_id, "ref": ref})

        total, layers = latest["total"] or 1, latest["layers"]
        for key in ("core_csi300", "core_ndx"):
            w, L = layers.get(key, 0) / total, lim[key]
            if w > L["high"]:
                add("sell", f"{LAYER_NAMES[key]} {w:.1%} 超过上限 {L['high']:.0%}：卖回目标 {L['target']:.0%}", "trade")
            elif w < L["low"]:
                add("buy", f"{LAYER_NAMES[key]} {w:.1%} 低于下限 {L['low']:.0%}：新钱优先补这里", "trade")
        for v in latest.get("valuations", []):
            if v["layer"].startswith("core") and v["band"][0] == "expensive":
                add("sell", f"{v['label']} PE 分位 {v['pct']:.0%}：很贵，按规则减到区间下限", "trade")
        sat = layers.get("satellite", 0) / total
        if sat > lim["satellite_total_max"]:
            add("sell", f"卫星仓 {sat:.1%} 超过上限 {lim['satellite_total_max']:.0%}", "trade")
        cards = self.cards()
        recent = {}
        for r in self.reviews(limit=200):
            recent.setdefault(r["pos_id"], r)
        t = today()
        for r in latest["rows"]:
            if r["layer"] != "satellite":
                continue
            why = []
            if r["pnl"] is not None and r["pnl"] <= lim["satellite_review_loss"]:
                why.append(f"较成本 {r['pnl']:+.1%}")
            if r.get("above_ma60") is False:
                why.append("低于 60 日线")
            card = cards.get(r["id"])
            if card and card["next_review"] and card["next_review"] <= t.isoformat():
                why.append("复核日到了")
            last = recent.get(r["id"])
            fresh = last and (t - date.fromisoformat(last["day"])).days < 30
            if why and not (fresh and "复核日到了" not in why):
                tail = "" if card else "；还没有逻辑卡"
                add("review", f"{r['name']}：{'、'.join(why)} → 3 天内对照逻辑卡复核{tail}", "review", r["id"], "、".join(why))
            elif not card:
                add("card", f"{r['name']}：没有逻辑卡，不能加仓；下次复核前写不出就减半", "card", r["id"])
        for tr in self.trades(50):
            if tr["status"] != "planned":
                continue
            if tr["deadline"]:
                add("sell", f"{tr['name']}：已证伪，{tr['deadline']} 前卖出（不等回本）", "execute", tr["pos_id"], tr["id"])
            elif tr["earliest"] <= t.isoformat():
                verb = "买" if tr["side"] == "buy" else "卖"
                text = (f"冷静期过了：还想{verb} {tr['name']} {tr['amount']:,.0f} 元吗？" if tr["off_rule"]
                        else f"计划{verb} {tr['name']} {tr['amount']:,.0f} 元：成交了就记一下")
                add("todo", text, "execute", tr["pos_id"], tr["id"])
        for n in self.noise():
            if not n["verdict"] and n["review_on"] <= t.isoformat():
                add("todo", f"回看噪音：{n['day'][5:]} {n['source']} 说「{n['quote'][:24]}」，说对了吗？", "noise", ref=n["id"])
        prev_month = (t.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
        with self.store.conn() as c:
            done_prev = c.execute("SELECT 1 FROM inv_monthly WHERE month=?", (prev_month,)).fetchone()
            first_snap = c.execute("SELECT MIN(day) FROM inv_snapshots").fetchone()[0]
        if t.day <= 10 and not done_prev and first_snap and first_snap < t.replace(day=1).isoformat():
            add("todo", f"{int(prev_month[5:])} 月的月度复盘还没做（15 分钟）", "monthly", ref=prev_month)
        stale = [p["name"] for p in h["positions"] if p.get("price") == "static" and p["layer"] != "cash"
                 and p.get("value_date") and (t - date.fromisoformat(p["value_date"])).days > 35]
        if stale:
            add("info", f"{len(stale)} 只基金市值是手动登记的，超过一个月没更新了：{'、'.join(s[:8] for s in stale[:3])}", "holdings")
        gen = latest.get("generated", "")
        if gen and (datetime.now(TZ) - datetime.strptime(gen, "%Y-%m-%d %H:%M").replace(tzinfo=TZ)).total_seconds() > 2 * 86400:
            add("info", f"行情停在 {gen}，刷新一下", "refresh")
        rank = {"sell": 0, "review": 1, "buy": 2, "todo": 3, "card": 4, "info": 5}
        out.sort(key=lambda a: rank.get(a["kind"], 9))
        return out

    def overview(self):
        latest = self.kv("latest")
        h = self.holdings()
        return {"ready": bool(h), "latest": latest, "holdings": h, "alerts": self.alerts(), "cards": self.cards(),
                "trades": self.trades(30), "reviews": self.reviews(limit=30), "noise": self.noise(),
                "noise_stats": self.noise_stats(), "notes": self.notes(), "rules_md": self.kv("rules_md", ""),
                "questions": [list(q) for q in QUESTIONS], "bases": BASES, "verdicts": VERDICTS,
                "layer_names": LAYER_NAMES, "layer_order": LAYER_ORDER, "refreshing": self.refreshing,
                "holdings_updated": self.kv_meta("holdings"), "today": today().isoformat(),
                "next_trading_day": next_trading_day(today()).isoformat()}

    def brief_lines(self, limit=4):
        """Short lines for the WeChat morning message / day view."""
        acts = [a for a in self.alerts() if a["kind"] in ("sell", "review", "buy", "todo")]
        lines = [a["text"] for a in acts[:limit]]
        if len(acts) > limit:
            lines.append(f"…还有 {len(acts) - limit} 件")
        return lines

    def text_summary(self):
        latest = self.kv("latest")
        if not latest:
            return "投资工作台还没有持仓数据。"
        out = [f"📈 投资池 ¥{latest['total']:,.0f}（{latest['generated']}）"]
        for k in LAYER_ORDER:
            if k in latest["layers"]:
                out.append(f"{LAYER_NAMES[k]} {latest['layers'][k] / latest['total']:.1%}")
        acts = self.alerts()
        out.append("")
        out += [f"· {a['text']}" for a in acts[:6]] or ["所有规则都满足，不需要操作 ✅"]
        for v in latest.get("valuations", [])[:2]:
            out.append(f"估值 {v['label']} 分位 {v['pct']:.0%} → {v['band'][1]}")
        return "\n".join(out)

    # ---------- import / export (vault sync) ----------
    def import_vault(self, p):
        if p.get("holdings"):
            self.set_holdings(p["holdings"])
        if p.get("rules_md"):
            self.set_kv("rules_md", str(p["rules_md"])[:60000])
        for c in p.get("cards") or []:
            if c.get("pos_id") and (c.get("q") or c.get("falsify")):
                if self.card(c["pos_id"]) and not p.get("overwrite_cards"):
                    continue
                self.save_card(c["pos_id"], c)
        return {"ok": True, "holdings_updated": self.kv_meta("holdings")}

    def export_vault(self):
        cards = self.cards()
        files = {}
        for c in cards.values():
            lines = ["---", "type: thesis-card", f"status: {c['status']}", f"next_review: {c['next_review']}",
                     f"updated: {c['updated_at'][:10]}", "source: 生活工作台（这份是导出副本，在工作台里改）", "---", "",
                     f"# {c['name']} 逻辑卡", ""]
            for i, (qq, _) in enumerate(QUESTIONS):
                x = c["q"][i]
                lines += [f"## Q{i + 1} {qq}", ""]
                if x["mine"].strip():
                    lines += ["**我的回答**：" + x["mine"].strip(), ""]
                if x["checked"].strip():
                    lines += ["**核对后的说法**：", x["checked"].strip(), ""]
                if i == 4 and c["falsify"]:
                    lines += ["**证伪条件**："] + [f"- {f}" for f in c["falsify"]] + [""]
            rv = self.reviews(c["pos_id"], 50)
            if rv:
                lines += ["## 复核记录", ""] + [f"### 复核 {r['day']}｜{r['trigger'] or '主动复核'}｜{VERDICTS[r['verdict']]}｜{r['note']}" for r in rv]
            files[f"逻辑卡/{c['name']}.md"] = "\n".join(lines) + "\n"
        tr = self.trades(500)
        files["交易记录.md"] = "# 交易记录（工作台导出）\n\n| 日期 | 操作 | 标的 | 金额 | 依据 | 规则外 | 状态 |\n|---|---|---|---:|---|---|---|\n" + "".join(
            f"| {t['executed_on'] or t['created_at'][:10]} | {'买入' if t['side'] == 'buy' else '卖出'} | {t['name']} | {t['amount']:,.0f} | "
            f"{t['basis_name']} | {'是' if t['off_rule'] else ''} | {({'planned': '计划', 'done': '已成交', 'cancelled': '取消'})[t['status']]} |\n" for t in tr)
        files["噪音日志.md"] = "# 噪音日志（工作台导出）\n\n| 日期 | 来源 | 原话 | 标的 | 当时价格 | 回看日期 | 回看价格 | 说对了？ |\n|---|---|---|---|---:|---|---:|---|\n" + "".join(
            f"| {n['day']} | {n['source']} | {n['quote'].replace('|', '/')} | {n['target']} | {n['price_then'] or ''} | {n['review_on']} | "
            f"{n['price_review'] or ''} | {n['verdict']} |\n" for n in self.noise())
        for n in self.notes():
            d = n["data"]
            body = [f"# {n['title']}", f"日期：{n['day']}  来源：{n['source']}", "", "## 一句话总结", d.get("summary", ""), "", "## 核心观点"]
            body += [f"- {x.get('view', '')}（依据：{x.get('basis', '')}；{x.get('strength', '')}）" for x in d.get("points", [])]
            body += ["", "## 和我的持仓有什么关系"] + [f"- {x.get('holding', '')}：{x.get('relation', '')}" for x in d.get("relevance", [])]
            body += ["", "## 可以学的概念"] + [f"- **{x.get('term', '')}**：{x.get('explain', '')}" for x in d.get("concepts", [])]
            body += ["", "## 操作类建议 → 过滤器"] + [f"- {x.get('advice', '')}｜什么：{x.get('what', '')}｜多少：{x.get('how_much', '')}｜为什么：{x.get('why', '')}" for x in d.get("actions", [])]
            safe = re.sub(r'[\\/:*?<>|]', '_', n['title'])[:40]
            files[f"播客笔记/{n['day']}-{safe}.md"] = "\n".join(body) + "\n"
        with self.store.conn() as c:
            months = [dict(r) for r in c.execute("SELECT * FROM inv_monthly ORDER BY month")]
        for m in months:
            d = json.loads(m["data"])
            s = d.get("snapshot", {})
            body = [f"# 月度复盘 {m['month']}（工作台导出）", "",
                    f"- 投资池：{s.get('start_total') or 0:,.0f} → {s.get('end_total') or 0:,.0f}",
                    f"- 自己买卖/新增资金：{s.get('flows') or 0:+,.0f}；市场涨跌：{s.get('market') or 0:+,.0f}",
                    f"- 规则外操作：{s.get('off_rule', 0)} 次", "", "## 本月学到的一件事", d.get("learned", ""), "",
                    "## 下个月要做的事"] + [f"- [ ] {x}" for x in d.get("next", [])] + ["", d.get("note", "")]
            files[f"月度复盘/{m['month']}.md"] = "\n".join(body) + "\n"
        return {"holdings": self.holdings(), "holdings_updated": self.kv_meta("holdings"), "files": files}

    # ---------- background ----------
    def start(self):
        threading.Thread(target=self._loop, name="invest-refresh", daemon=True).start()

    def _loop(self):
        done = set()
        while True:
            try:
                now = datetime.now(TZ)
                gen = (self.kv("latest") or {}).get("generated")
                slot = None
                hm = now.strftime("%H:%M")
                if "08:35" <= hm < "09:30":
                    slot = "am"
                elif now.weekday() < 5 and "15:40" <= hm < "17:00":
                    slot = "pm"
                key = (now.date().isoformat(), slot)
                stale = not gen or (now - datetime.strptime(gen, "%Y-%m-%d %H:%M").replace(tzinfo=TZ)).total_seconds() > 12 * 3600
                if self.holdings() and ((slot and key not in done) or stale):
                    done.add(key)
                    self.refresh()
            except Exception:  # noqa: BLE001 - keep the loop alive
                pass
            time.sleep(60)
