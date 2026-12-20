#!/usr/bin/env python3
import base64
import hashlib
import json
import os
import re
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import ai
import assistant
import invest
import notes
import plans
import wechat
from store import Store, parse_day, today

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("LIFE_DB", ROOT / "data" / "life.db"))
STATIC = ROOT / "static"
STORE = Store(DB_PATH, ROOT)
INVEST = invest.Invest(STORE, ai)
NOTES = notes.Notes(STORE, ai)
ASSISTANT = assistant.Assistant(STORE, INVEST, NOTES)
WECHAT = wechat.WeChat(STORE, DB_PATH.parent, INVEST, ASSISTANT)

# The single-page app answers these paths (old bookmarks included).
APP_PATHS = {"/", "/index.html", "/app.html", "/mobile.html", "/today", "/fragment.html", "/calendar.html"}
STATIC_FILES = {"manifest.json", "icon-180.png", "icon-512.png", "practice.js", "guitar.js", "invest.js", "year.js", "games.js", "ask.js", "plans.js"}
CONTENT_TYPES = {".js": "application/javascript; charset=utf-8", ".json": "application/manifest+json; charset=utf-8",
                 ".png": "image/png", ".html": "text/html; charset=utf-8"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    # ---------- helpers ----------
    def send_json(self, payload, status=200):
        raw = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def send_file(self, path):
        content = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", CONTENT_TYPES.get(path.suffix, "application/octet-stream"))
        if path.suffix == ".html":
            self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def body(self):
        length = int(self.headers.get("Content-Length", 0) or 0)
        if not length:
            return {}
        payload = json.loads(self.rfile.read(length))
        if not isinstance(payload, dict):
            raise ValueError("payload must be an object")
        return payload

    def authorized(self):
        expected = os.environ.get("DASHBOARD_BASIC_AUTH", "")
        if not expected:
            return True
        supplied = self.headers.get("Authorization", "")
        return supplied == "Basic " + base64.b64encode(expected.encode()).decode()

    def require_auth(self):
        if self.authorized():
            return True
        self.send_response(401)
        self.send_header("WWW-Authenticate", 'Basic realm="Life Dashboard"')
        self.send_header("Content-Length", "0")
        self.end_headers()
        return False

    def dispatch(self, method):
        if not self.require_auth():
            return
        url = urlparse(self.path)
        query = {k: v[-1] for k, v in parse_qs(url.query).items()}
        try:
            for pattern, verb, handler in ROUTES:
                if verb != method:
                    continue
                m = re.fullmatch(pattern, url.path)
                if m:
                    return handler(self, query, *m.groups())
            if method == "GET":
                return self.serve_static(url.path)
            self.send_error(404)
        except KeyError:
            self.send_json({"error": "not found"}, 404)
        except (ai.AIError, wechat.ILinkError) as exc:
            self.send_json({"error": str(exc)}, 502)
        except (ValueError, TypeError, json.JSONDecodeError) as exc:
            self.send_json({"error": str(exc)}, 400)

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_PATCH(self):
        self.dispatch("PATCH")

    def do_PUT(self):
        self.dispatch("PUT")

    def do_DELETE(self):
        self.dispatch("DELETE")

    def serve_static(self, path):
        if path in APP_PATHS:
            return self.send_file(STATIC / "app.html")
        name = path.lstrip("/")
        if name in STATIC_FILES:
            return self.send_file(STATIC / name)
        self.send_error(404)

    # ---------- API ----------
    def api_day(self, q):
        bundle = STORE.day_bundle(parse_day(q.get("d"), today()))
        bundle["ai"] = ai.enabled()
        if bundle["day"] == bundle["today"]:
            bundle["plans"] = STORE.plans.list(parse_day(bundle["day"]))
            bundle["plan_wechat"] = WECHAT.connected()
            try:
                bundle["invest"] = [a for a in INVEST.alerts() if a["kind"] in ("sell", "review", "buy", "todo")]
            except Exception:  # investing must never break the day view
                bundle["invest"] = []
        return self.send_json(bundle)

    # ---------- AI ----------
    def api_plan(self, q, pid=None):
        self.send_json(STORE.plans.save(self.body(), today(), pid))

    def api_check(self, q, pid):
        p = self.body()
        day = today()
        if p.get("day") != str(day):
            raise ValueError("日期已变化，请刷新今天页")
        self.send_json(STORE.plans.check(pid, day, p.get("done")))

    def api_plan_draft(self, q):
        text = str(self.body().get("text", "")).strip()
        if not 1 <= len(text) <= 500:
            raise ValueError("请用 500 字以内描述一条计划")
        draft = ai.chat_json(
            '提取单条打卡计划 {"title":"任务原名","target":0,"morning":"","evening":""}。'
            'target 每日为0，每周为1到7天。只提取明确给出的提醒时间，24小时HH:MM，'
            '中午前 morning，之后 evening。禁止推断用药安排、剂量或添加建议。'
            '多个任务、一天多次打卡或频次不明确请返回空对象。', text)
        if not draft:
            raise ValueError("请写明一条任务和频次，多次打卡请分别创建")
        self.send_json(plans.validate(draft))

    def api_ai_organize(self, q):
        text = str(self.body().get("text", "")).strip()[:4000]
        if not text:
            raise ValueError("text is required")
        context = STORE.organize_context()
        if assistant.looks_like_question(text):
            result = {"actions": [], "reply": "", "answer": ""}
        else:
            result = ai.organize(text, context)
        if not result["actions"]:
            r = ASSISTANT.ask(text, channel="web")
            result.update(answer=r["answer"], tools=r["tools"], writes=assistant.describe_writes(r["writes"]))
        result["refs"] = {str(it["id"]): {"title": it["title"], "day": it["day"], "kind": it["kind"]} for it in context}
        return self.send_json(result)

    def api_ask(self, q):
        p = self.body()
        text = str(p.get("text", "")).strip()[:4000]
        if not text:
            raise ValueError("text is required")
        hist = [h for h in (p.get("history") or []) if isinstance(h, dict)][-10:]
        r = ASSISTANT.ask(text, hist, channel="web")
        return self.send_json({"answer": r["answer"], "tools": r["tools"], "seconds": r["seconds"],
                               "writes": assistant.describe_writes(r["writes"])})

    def api_notes_state(self, q):
        return self.send_json({"state": NOTES.state(), **NOTES.stats()})

    def api_notes_sync(self, q):
        p = self.body()
        return self.send_json(NOTES.sync(p.get("files") or [], p.get("keep")))

    def api_notes_search(self, q):
        return self.send_json(NOTES.search(q.get("q", "")))

    def api_ai_apply(self, q):
        p = self.body()
        valid = {it["id"] for it in STORE.organize_context()}
        actions = [a for a in (ai.normalize_action(a, valid) for a in p.get("actions") or []) if a]
        if not actions:
            raise ValueError("no valid actions")
        day = parse_day(p.get("day"), today()).isoformat()
        return self.send_json({"applied": STORE.apply_actions(actions, day)})

    def api_ai_summary(self, q):
        d = parse_day(self.body().get("day"), today())
        return self.send_json(ai.draft_summary(STORE.day_bundle(d), STORE.summary_examples()))

    def api_year(self, q):
        b = STORE.year_bundle(int(q.get("y") or today().year))
        b["invest"] = INVEST.year_summary(b["year"])
        return self.send_json(b)

    def api_year_answers(self, q):
        p = self.body()
        return self.send_json(STORE.save_year_answers(int(p.get("year")), p.get("answers")))

    def api_year_notes(self, q):
        p = self.body()
        return self.send_json(STORE.save_year_notes(int(p.get("year")), p.get("notes")))

    def api_year_generate(self, q):
        y = int(self.body().get("year") or today().year)
        b = STORE.year_bundle(y)
        b["invest"] = INVEST.year_summary(y)
        STORE.save_review(f"Y{y}", ai.year_review(b))
        return self.api_year({"y": y})

    def api_review(self, q):
        return self.send_json(STORE.week_bundle(parse_day(q.get("week"), today())))

    def api_review_generate(self, q):
        bundle = STORE.week_bundle(parse_day(self.body().get("week"), today()))
        STORE.save_review(bundle["week"], ai.weekly_review(bundle))
        return self.send_json(STORE.week_bundle(date.fromisoformat(bundle["week"])))

    def api_range(self, q):
        start = parse_day(q.get("from"), today())
        end = parse_day(q.get("to"), start + timedelta(days=6))
        if (end - start).days > 62:
            raise ValueError("range too large")
        return self.send_json(STORE.range_bundle(start, end))

    def api_item_create(self, q):
        return self.send_json(STORE.create_item(self.body()), 201)

    def api_item_update(self, q, item_id):
        return self.send_json(STORE.update_item(item_id, self.body()))

    def api_item_delete(self, q, item_id):
        STORE.delete_item(item_id)
        return self.send_json({"ok": True})

    def api_day_save(self, q, day):
        return self.send_json(STORE.save_day(parse_day(day), self.body()))

    def api_scores_save(self, q, day):
        return self.send_json(STORE.save_scores(parse_day(day), self.body()))

    def api_score_dims(self, q):
        return self.send_json(STORE.set_score_dims(self.body().get("dims")))

    def api_entry_create(self, q):
        return self.send_json(STORE.create_entry(self.body()), 201)

    def api_entry_delete(self, q, entry_id):
        STORE.delete_entry(entry_id)
        return self.send_json({"ok": True})

    def api_goal_create(self, q):
        return self.send_json(STORE.create_goal(self.body()), 201)

    def api_goal_update(self, q, goal_id):
        return self.send_json(STORE.update_goal(goal_id, self.body()))

    def api_goal_delete(self, q, goal_id):
        STORE.delete_goal(goal_id)
        return self.send_json({"ok": True})

    # ---------- practice ----------
    def api_practice_card(self, q):
        result = STORE.next_card(q.get("domain") or None, q.get("exclude") or None)
        result["today"] = STORE.practice_today()
        return self.send_json(result)

    def api_practice_review(self, q, card_id):
        return self.send_json(STORE.review_card(card_id, self.body().get("result", "")))

    def api_practice_log(self, q):
        p = self.body()
        STORE.log_practice(p.get("kind", ""), p.get("ref", ""), p.get("result", ""))
        return self.send_json({"ok": True, "today": STORE.practice_today()})

    def api_practice_english(self, q):
        p = self.body()
        expression, text = str(p.get("expression", ""))[:200], str(p.get("text", "")).strip()[:1000]
        if not text:
            raise ValueError("text is required")
        result = ai.english_feedback(expression, text)
        STORE.log_practice("english", expression, text)
        return self.send_json(result)

    def api_practice_scene(self, q):
        p = self.body()
        scene, text = str(p.get("scene", "")).strip()[:200], str(p.get("text", "")).strip()[:1000]
        if not scene:
            raise ValueError("scene is required")
        result = ai.scene_feedback(scene, text)
        STORE.log_practice("english", "scene:" + scene[:40], text[:200] or "peek")
        return self.send_json(result)

    def api_practice_fermi(self, q):
        p = self.body()
        if not str(p.get("why", "")).strip():
            raise ValueError("先写下你的拆法")
        return self.send_json(ai.fermi_feedback(str(p.get("q", ""))[:200], str(p.get("unit", ""))[:10], float(p.get("guess") or 0),
                                                float(p.get("answer") or 0), str(p.get("why", ""))[:1500],
                                                [str(x)[:200] for x in (p.get("steps") or [])][:6]))

    def api_cards_ingest(self, q):
        p = self.body()
        path, content = str(p.get("path", "")).strip(), str(p.get("content", ""))
        if not path or not content.strip():
            raise ValueError("path and content are required")
        digest = hashlib.sha256(content.encode()).hexdigest()
        if STORE.source_hash(path) == digest and not p.get("force"):
            return self.send_json({"status": "unchanged"})
        title, domain = str(p.get("title") or path)[:200], str(p.get("domain") or "其他")[:20]
        cards = ai.cards_from_note(title, domain, content)
        STORE.replace_cards(path, title, domain, digest, cards)
        return self.send_json({"status": "updated", "cards": len(cards)})

    def api_cards_general(self, q):
        p = self.body()
        topic, domain = str(p.get("topic", "")).strip()[:100], str(p.get("domain") or "程序员日常")[:20]
        if not topic:
            raise ValueError("topic is required")
        path = f"general/{topic}"
        if STORE.source_hash(path) and not p.get("force"):
            return self.send_json({"status": "unchanged"})
        cards = ai.cards_general(topic)
        STORE.replace_cards(path, topic, domain, "general", cards)
        return self.send_json({"status": "updated", "cards": len(cards)})

    def api_cards_prune(self, q):
        return self.send_json({"removed": STORE.prune_sources(self.body().get("keep") or [])})

    # ---------- invest ----------
    def api_inv(self, q):
        return self.send_json(INVEST.overview())

    def api_inv_refresh(self, q):
        INVEST.refresh()
        return self.send_json(INVEST.overview())

    def api_inv_holdings(self, q):
        INVEST.set_holdings(self.body().get("holdings"))
        INVEST.refresh()
        return self.send_json(INVEST.overview())

    def api_inv_card(self, q, pos_id):
        return self.send_json(INVEST.save_card(pos_id, self.body()))

    def api_inv_card_ai(self, q, pos_id):
        return self.send_json(INVEST.card_feedback(pos_id, int(self.body().get("q", -1))))

    def api_inv_review(self, q):
        return self.send_json(INVEST.add_review(self.body()))

    def api_inv_trade_check(self, q):
        return self.send_json(INVEST.check_trade(self.body()))

    def api_inv_trade(self, q):
        return self.send_json(INVEST.plan_trade(self.body()), 201)

    def api_inv_trade_update(self, q, trade_id):
        return self.send_json(INVEST.update_trade(int(trade_id), self.body()))

    def api_inv_noise(self, q):
        return self.send_json(INVEST.add_noise(self.body()), 201)

    def api_inv_noise_update(self, q, nid):
        return self.send_json(INVEST.review_noise(int(nid), self.body()))

    def api_inv_noise_delete(self, q, nid):
        INVEST.delete_noise(int(nid))
        return self.send_json({"ok": True})

    def api_inv_note(self, q):
        return self.send_json(INVEST.add_note(self.body()), 201)

    def api_inv_note_delete(self, q, nid):
        INVEST.delete_note(int(nid))
        return self.send_json({"ok": True})

    def api_inv_month(self, q):
        return self.send_json(INVEST.month_bundle(q.get("m") or today().strftime("%Y-%m")))

    def api_inv_month_save(self, q):
        p = self.body()
        return self.send_json(INVEST.save_month(str(p.get("month", "")), p))

    def api_inv_import(self, q):
        out = INVEST.import_vault(self.body())
        INVEST.refresh()
        return self.send_json(out)

    def api_inv_export(self, q):
        return self.send_json(INVEST.export_vault())

    # ---------- WeChat ----------
    def api_wechat_status(self, q):
        return self.send_json(WECHAT.info())

    def api_wechat_login_start(self, q):
        return self.send_json(WECHAT.login_start())

    def api_wechat_login_poll(self, q):
        if not q.get("qrcode"):
            raise ValueError("qrcode is required")
        return self.send_json(WECHAT.login_poll(q["qrcode"], q.get("verify_code", "")))

    def api_wechat_logout(self, q):
        WECHAT.logout()
        return self.send_json({"ok": True})

    def api_wechat_test(self, q):
        kind = self.body().get("kind", "ping")
        text = {"morning": WECHAT.morning_text, "evening": WECHAT.evening_text}.get(kind, lambda: "测试消息 ✅ 微信提醒是通的。")()
        WECHAT.send(text)
        return self.send_json({"ok": True, "text": text})

    # Legacy endpoints kept so older clients (and the old mobile page cached
    # on a phone) keep working.
    def api_quick_notes_list(self, q):
        notes = [{"text": e["text"], "kind": e["kind"], "day": e["day"], "created_at": e["created_at"]}
                 for e in reversed(STORE.recent_entries())]
        return self.send_json(notes)

    def api_quick_notes_create(self, q):
        return self.send_json(STORE.create_entry(self.body()), 201)

    def api_health(self, q):
        return self.send_json({"ok": True})


ID = r"(\d+)"
ROUTES = [
    (r"/api/plans", "POST", Handler.api_plan),
    (r"/api/plans/draft", "POST", Handler.api_plan_draft),
    (rf"/api/plans/{ID}", "PUT", Handler.api_plan),
    (rf"/api/plans/{ID}/check", "PUT", Handler.api_check),
    (r"/api/day", "GET", Handler.api_day),
    (r"/api/range", "GET", Handler.api_range),
    (r"/api/items", "POST", Handler.api_item_create),
    (rf"/api/items/{ID}", "PATCH", Handler.api_item_update),
    (rf"/api/items/{ID}", "DELETE", Handler.api_item_delete),
    (r"/api/days/(\d{4}-\d{2}-\d{2})", "PUT", Handler.api_day_save),
    (r"/api/days/(\d{4}-\d{2}-\d{2})/scores", "PUT", Handler.api_scores_save),
    (r"/api/score-dims", "PUT", Handler.api_score_dims),
    (r"/api/entries", "POST", Handler.api_entry_create),
    (rf"/api/entries/{ID}", "DELETE", Handler.api_entry_delete),
    (r"/api/goals", "POST", Handler.api_goal_create),
    (rf"/api/goals/{ID}", "PATCH", Handler.api_goal_update),
    (rf"/api/goals/{ID}", "DELETE", Handler.api_goal_delete),
    (r"/api/ai/organize", "POST", Handler.api_ai_organize),
    (r"/api/ask", "POST", Handler.api_ask),
    (r"/api/notes/state", "GET", Handler.api_notes_state),
    (r"/api/notes/sync", "POST", Handler.api_notes_sync),
    (r"/api/notes/search", "GET", Handler.api_notes_search),
    (r"/api/ai/apply", "POST", Handler.api_ai_apply),
    (r"/api/ai/summary", "POST", Handler.api_ai_summary),
    (r"/api/year", "GET", Handler.api_year),
    (r"/api/year", "POST", Handler.api_year_generate),
    (r"/api/year/answers", "PUT", Handler.api_year_answers),
    (r"/api/year/notes", "PUT", Handler.api_year_notes),
    (r"/api/review", "GET", Handler.api_review),
    (r"/api/review", "POST", Handler.api_review_generate),
    (r"/api/practice/card", "GET", Handler.api_practice_card),
    (rf"/api/practice/card/{ID}", "POST", Handler.api_practice_review),
    (r"/api/practice/log", "POST", Handler.api_practice_log),
    (r"/api/practice/english", "POST", Handler.api_practice_english),
    (r"/api/practice/scene", "POST", Handler.api_practice_scene),
    (r"/api/practice/fermi", "POST", Handler.api_practice_fermi),
    (r"/api/cards/ingest", "POST", Handler.api_cards_ingest),
    (r"/api/cards/general", "POST", Handler.api_cards_general),
    (r"/api/cards/prune", "POST", Handler.api_cards_prune),
    (r"/api/wechat/status", "GET", Handler.api_wechat_status),
    (r"/api/wechat/login", "POST", Handler.api_wechat_login_start),
    (r"/api/wechat/login", "GET", Handler.api_wechat_login_poll),
    (r"/api/wechat/logout", "POST", Handler.api_wechat_logout),
    (r"/api/wechat/test", "POST", Handler.api_wechat_test),
    (r"/api/quick-notes", "GET", Handler.api_quick_notes_list),
    (r"/api/quick-notes", "POST", Handler.api_quick_notes_create),
    (r"/api/invest", "GET", Handler.api_inv),
    (r"/api/invest/refresh", "POST", Handler.api_inv_refresh),
    (r"/api/invest/holdings", "PUT", Handler.api_inv_holdings),
    (r"/api/invest/cards/([\w.\-]+)", "PUT", Handler.api_inv_card),
    (r"/api/invest/cards/([\w.\-]+)/ai", "POST", Handler.api_inv_card_ai),
    (r"/api/invest/reviews", "POST", Handler.api_inv_review),
    (r"/api/invest/trades/check", "POST", Handler.api_inv_trade_check),
    (r"/api/invest/trades", "POST", Handler.api_inv_trade),
    (rf"/api/invest/trades/{ID}", "PATCH", Handler.api_inv_trade_update),
    (r"/api/invest/noise", "POST", Handler.api_inv_noise),
    (rf"/api/invest/noise/{ID}", "PATCH", Handler.api_inv_noise_update),
    (rf"/api/invest/noise/{ID}", "DELETE", Handler.api_inv_noise_delete),
    (r"/api/invest/notes", "POST", Handler.api_inv_note),
    (rf"/api/invest/notes/{ID}", "DELETE", Handler.api_inv_note_delete),
    (r"/api/invest/month", "GET", Handler.api_inv_month),
    (r"/api/invest/month", "POST", Handler.api_inv_month_save),
    (r"/api/invest/import", "POST", Handler.api_inv_import),
    (r"/api/invest/export", "GET", Handler.api_inv_export),
    (r"/health", "GET", Handler.api_health),
]


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8787"))
    host = os.environ.get("HOST", "127.0.0.1")
    if WECHAT.connected():
        WECHAT.start()
    INVEST.start()
    NOTES.embed_async()
    print(f"Life dashboard on http://{host}:{port}/")
    ThreadingHTTPServer((host, port), Handler).serve_forever()
