"""Personal WeChat bridge via Tencent's iLink Bot API (the "ClawBot" plugin).

- QR login is driven from the web page (/api/wechat/login).
- A poller thread long-polls getupdates; messages from the owner are
  organized with DeepSeek and written into the dashboard.
- A scheduler thread sends the morning brief and the evening check-in.

Credentials and state live in data/wechat.json (mode 600).
iLink only lets a bot reply inside a conversation the user started; we reuse
the last context_token, and fall back to a tokenless send when it is stale.
"""
import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timedelta
from pathlib import Path

import ai
import plan_chat
from assistant import looks_like_question
from store import TZ, today

BASE_URL = os.environ.get("WECHAT_BASE_URL", "https://ilinkai.weixin.qq.com")
CHANNEL_VERSION = "2.2.0"
CLIENT_VERSION = str((2 << 16) | (2 << 8) | 0)
MORNING = os.environ.get("WECHAT_MORNING", "08:50")
EVENING = os.environ.get("WECHAT_EVENING", "23:00")
WEEKLY = os.environ.get("WECHAT_WEEKLY", "21:00")  # Sundays
WEEKDAYS = "一二三四五六日"
HELP = ("直接发给我想记的事就行，比如：\n"
        "「明天下午3点开会」「买酱油」「看 section 的事做完了」「今天网球很累」\n\n"
        "也可以直接问我：「上周我睡得怎么样？」「我笔记里怎么写 Kafka 重平衡的？」「按我的规则医药 ETF 现在该怎么办？」"
        "「把明天的会挪到周五」——我会去查你的记录、打分、投资和笔记再回答，接着追问「那上上周呢」也行。\n\n"
        "指令：今天 / 明天 / 总结 / 周报 / 投资 / 打分 7 / 撤销 / 练一下 / 帮助\n"
        "每日计划 / 打卡 编号 / 取消打卡 编号")


class ILinkError(Exception):
    def __init__(self, msg, code=None):
        super().__init__(msg)
        self.code = code


def _uin():
    return base64.b64encode(str(int.from_bytes(os.urandom(4), "big")).encode()).decode()


class WeChat:
    def __init__(self, store, data_dir, invest=None, assistant=None):
        self.store = store
        self.invest = invest
        self.assistant = assistant
        self.path = Path(data_dir) / "wechat.json"
        self.lock = threading.RLock()
        self.state = self._load()
        self.status = {"polling": False, "last_error": "", "last_poll_at": "", "session_expired": False}
        self.logins = {}  # qrcode -> base url (after IDC redirect)
        self.seen = []
        self._started = False

    # ---------- persistence ----------
    def _load(self):
        try:
            return json.loads(self.path.read_text())
        except (OSError, json.JSONDecodeError):
            return {}

    def _save(self):
        with self.lock:
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.state, ensure_ascii=False, indent=1))
            os.chmod(tmp, 0o600)
            tmp.replace(self.path)

    def log(self, **entry):
        entry["at"] = datetime.now(TZ).isoformat(timespec="seconds")
        with self.lock:
            self.state["log"] = (self.state.get("log") or [])[-59:] + [entry]
            self._save()

    def token_age_min(self, user):
        at = (self.state.get("context_token_at") or {}).get(user)
        if not at:
            return None
        return round((datetime.now(TZ) - datetime.fromisoformat(at)).total_seconds() / 60)

    def connected(self):
        return bool(self.state.get("bot_token") and self.state.get("user_id"))

    # ---------- HTTP ----------
    def _request(self, method, path, body=None, base=None, token=None, timeout=15):
        url = f"{(base or self.state.get('base_url') or BASE_URL).rstrip('/')}/{path}"
        headers = {"iLink-App-Id": "bot", "iLink-App-ClientVersion": CLIENT_VERSION}
        data = None
        if body is not None:
            body = dict(body, base_info={"channel_version": CHANNEL_VERSION})
            data = json.dumps(body, ensure_ascii=False).encode()
            headers.update({"Content-Type": "application/json", "AuthorizationType": "ilink_bot_token",
                            "X-WECHAT-UIN": _uin()})
            if token:
                headers["Authorization"] = f"Bearer {token}"
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
        except urllib.error.HTTPError as exc:
            raise ILinkError(f"HTTP {exc.code}: {exc.read()[:200]!r}") from exc
        except (urllib.error.URLError, OSError) as exc:
            raise ILinkError(f"网络错误：{exc}") from exc
        payload = json.loads(raw or b"{}")
        code = payload.get("ret") or payload.get("errcode")
        if code:
            raise ILinkError(f"iLink 错误 {code}: {payload.get('errmsg', '')}", code)
        return payload

    # ---------- login ----------
    def login_start(self):
        r = self._request("GET", "ilink/bot/get_bot_qrcode?bot_type=3", base=BASE_URL)
        qr = r.get("qrcode")
        if not qr:
            raise ILinkError("没有拿到二维码")
        self.logins[qr] = BASE_URL
        return {"qrcode": qr, "qr_url": r.get("qrcode_img_content", "")}

    def login_poll(self, qrcode, verify_code=""):
        base = self.logins.get(qrcode, BASE_URL)
        q = "qrcode=" + urllib.parse.quote(qrcode)
        if verify_code:
            q += "&verify_code=" + urllib.parse.quote(verify_code)
        try:
            r = self._request("GET", f"ilink/bot/get_qrcode_status?{q}", base=base, timeout=38)
        except ILinkError as exc:
            if "timed out" in str(exc):
                return {"status": "wait"}
            raise
        status = r.get("status", "wait")
        if status == "scaned_but_redirect" and r.get("redirect_host"):
            self.logins[qrcode] = f"https://{r['redirect_host']}"
        if status == "confirmed" and r.get("bot_token"):
            with self.lock:
                self.state.update({
                    "bot_token": r["bot_token"], "bot_id": r.get("ilink_bot_id", ""),
                    "base_url": r.get("baseurl") or base, "user_id": r.get("ilink_user_id", ""),
                    "updates_buf": "", "context_tokens": {}, "logged_in_at": datetime.now(TZ).isoformat(timespec="seconds"),
                })
                self._save()
            self.status.update(session_expired=False, last_error="")
            self.logins.pop(qrcode, None)
            self.start()
            threading.Thread(target=self._greet, daemon=True).start()
        return {"status": status}

    def _greet(self):
        time.sleep(2)
        try:
            self.send("连上了 👋 以后想记什么直接发给我。\n\n" + HELP)
        except ILinkError as exc:
            self.status["last_error"] = f"打招呼失败（先给我发条消息就好）：{exc}"

    def logout(self):
        with self.lock:
            self.state = {k: v for k, v in self.state.items() if k == "sent"}
            self._save()

    # ---------- sending ----------
    def send(self, text, to=None):
        to = to or self.state.get("user_id")
        if not (self.connected() and to):
            raise ILinkError("微信还没连接")
        msg = {"from_user_id": "", "to_user_id": to, "client_id": f"life-{uuid.uuid4().hex}",
               "message_type": 2, "message_state": 2, "item_list": [{"type": 1, "text_item": {"text": text[:3800]}}]}
        token = (self.state.get("context_tokens") or {}).get(to)
        if token:
            msg["context_token"] = token
        age = self.token_age_min(to)
        try:
            r = self._request("POST", "ilink/bot/sendmessage", {"msg": msg}, token=self.state["bot_token"])
            self.log(dir="out", ok=True, token=bool(token), token_age_min=age, text=text[:24])
            return r
        except ILinkError as exc:
            self.log(dir="out", ok=False, token=bool(token), token_age_min=age, text=text[:24], err=str(exc)[:80])
            if token and exc.code in (-14, -2):
                msg.pop("context_token")
                r = self._request("POST", "ilink/bot/sendmessage", {"msg": msg}, token=self.state["bot_token"])
                self.log(dir="out", ok=True, token=False, token_age_min=age, text="(无 token 重试)")
                return r
            raise

    # ---------- threads ----------
    def start(self):
        if self._started:
            return
        self._started = True
        threading.Thread(target=self._poll_loop, name="wechat-poll", daemon=True).start()
        threading.Thread(target=self._schedule_loop, name="wechat-schedule", daemon=True).start()

    def _poll_loop(self):
        failures = 0
        while True:
            if not self.connected():
                self.status["polling"] = False
                time.sleep(5)
                continue
            try:
                self.status["polling"] = True
                r = self._request("POST", "ilink/bot/getupdates",
                                  {"get_updates_buf": self.state.get("updates_buf", "")},
                                  token=self.state["bot_token"], timeout=40)
                self.status.update(last_poll_at=datetime.now(TZ).isoformat(timespec="seconds"), session_expired=False)
                failures = 0
                if r.get("get_updates_buf") and r["get_updates_buf"] != self.state.get("updates_buf"):
                    with self.lock:
                        self.state["updates_buf"] = r["get_updates_buf"]
                        self._save()
                for m in r.get("msgs") or []:
                    try:
                        self._on_message(m)
                    except Exception as exc:  # keep polling whatever happens
                        self.status["last_error"] = f"处理消息出错：{exc}"
            except ILinkError as exc:
                if "timed out" in str(exc):
                    continue
                failures += 1
                self.status["last_error"] = str(exc)
                if exc.code == -14:
                    self.status["session_expired"] = True
                    time.sleep(600)
                else:
                    time.sleep(min(60, 2 ** failures))
            except Exception as exc:
                failures += 1
                self.status["last_error"] = f"轮询出错：{exc}"
                time.sleep(min(60, 2 ** failures))

    def _schedule_loop(self):
        while True:
            try:
                self._tick()
            except Exception as exc:
                self.status["last_error"] = f"提醒出错：{exc}"
            time.sleep(20)

    def _tick(self, now=None):
        if not self.connected():
            return
        now = now or datetime.now(TZ)
        hm, day = now.strftime("%H:%M"), now.date().isoformat()
        sent = self.state.setdefault("sent", {})
        try:
            self.store.plans.notify(now, self.send)
        except Exception as exc:
            self.status["last_error"] = f"每日计划提醒失败：{exc}"
        slots = [("morning", MORNING, self.morning_text), ("evening", EVENING, self.evening_text)]
        if now.weekday() == 6:
            slots.append(("weekly", WEEKLY, lambda: self.weekly_text(generate=True)))
        for slot, at, build in slots:
            end = (datetime.strptime(at, "%H:%M") + timedelta(minutes=50)).strftime("%H:%M")
            if at <= hm < end and sent.get(slot) != day:
                with self.lock:
                    sent[slot] = day
                    if slot == "evening":
                        self.state["evening_sent_at"] = now.isoformat(timespec="seconds")
                    self._save()
                try:
                    self.send(build())
                    sent[f"{slot}_result"] = "ok"
                except ILinkError as exc:
                    sent[f"{slot}_result"] = str(exc)
                    self.status["last_error"] = f"{ {'morning': '早上', 'evening': '晚上', 'weekly': '周报'}[slot]}提醒没发出去：{exc}"
                self._save()

    # ---------- message handling ----------
    def _on_message(self, m):
        mid = m.get("message_id")
        if mid in self.seen:
            return
        self.seen = (self.seen + [mid])[-200:]
        sender = m.get("from_user_id", "")
        if not sender or sender == self.state.get("bot_id") or m.get("message_type") == 2:
            return
        if m.get("context_token"):
            with self.lock:
                self.state.setdefault("context_tokens", {})[sender] = m["context_token"]
                self.state.setdefault("context_token_at", {})[sender] = datetime.now(TZ).isoformat(timespec="seconds")
                self._save()
        self.log(dir="in", owner=sender == self.state.get("user_id"),
                 types=[it.get("type") for it in m.get("item_list") or []], msg_type=m.get("message_type"))
        if sender != self.state.get("user_id"):
            return  # only the owner can write into the dashboard
        text = "\n".join(filter(None, (
            (it.get("text_item") or {}).get("text") if it.get("type") == 1 else
            (it.get("voice_item") or {}).get("text") if it.get("type") == 3 else None
            for it in m.get("item_list") or []))).strip()
        if not text:
            return self.send("现在只能看懂文字和语音转文字，图片和文件先不支持。", sender)
        self.send(self.handle_text(text), sender)

    def entry_day(self, now=None):
        now = now or datetime.now(TZ)
        return (now - timedelta(hours=4)).date().isoformat()  # 00:00–04:00 still counts as "tonight"

    def check_plan(self, plan, day, done):
        try:
            result = self.store.plans.check(plan["id"], day, done)
        except ValueError as exc:
            return str(exc)
        if result["changed"]:
            with self.lock:
                self.state["last_batch"] = [{"undo": "plan", "id": plan["id"],
                                             "day": str(day), "done": not done}]
                self._save()
        status = "已打卡" if done else "未打卡"
        note = "回复「撤销」可恢复。" if result["changed"] else "状态未变。"
        return f"{plan['title']} · 今天{status}。{note}"

    def handle_text(self, text):
        cmd = text.strip().strip("。.!！?？").lower()
        day = today()
        rows = self.store.plans.list(day)
        active = [p for p in rows if p["active"]]
        match = re.fullmatch(r"(取消打卡|打卡)\s*([0-9]{1,12})", text.strip().rstrip("。.!！"))
        if match:
            plan = next((p for p in active if p["id"] == int(match[2])), None)
            if not plan:
                return "请发送「每日计划」核对编号。"
            return self.check_plan(plan, day, match[1] == "打卡")
        if cmd in ("每日计划", "打卡", "取消打卡"):
            return plan_chat.listing(active) if active else "请先在今天页添加计划。"
        result = plan_chat.status_or_match(text, active)
        if isinstance(result, dict):
            return self.check_plan(result, day, True)
        if result:
            return result
        if cmd in ("帮助", "help", "菜单"):
            return HELP
        if cmd in ("今天", "今日", "今天安排"):
            return self.day_text(self.entry_day())
        if cmd in ("明天", "明日"):
            return self.day_text((datetime.fromisoformat(self.entry_day()) + timedelta(days=1)).date().isoformat())
        if cmd in ("撤销", "撤回", "undo"):
            return self.undo()
        if cmd in ("总结", "帮我写", "写总结"):
            return self.write_summary(self.entry_day(), force=True)
        if cmd in ("周报", "本周", "这周", "周回顾", "回顾"):
            return self.weekly_text(generate=True)
        m = re.fullmatch(r"(?:打分|评分|今天)\s*(\d{1,2})\s*分?", cmd)
        if m and 1 <= int(m.group(1)) <= 10:
            self.store.save_scores(datetime.fromisoformat(self.entry_day()).date(), {"overall": int(m.group(1))})
            return f"记下了：今天 {m.group(1)} 分。其他维度（开心、有没有浪费时间…）可以在网页上点。"
        if cmd in ("投资", "持仓", "看盘", "检查表") and self.invest:
            return self.invest.text_summary()
        if cmd in ("练一下", "练习", "卡片", "来一张", "再来一张", "下一张"):
            return self.card_text()
        if self.state.get("last_card") and cmd in ("懂了", "懂", "记得", "会了", "再看", "再看看", "没懂", "不懂"):
            result = "got" if cmd in ("懂了", "懂", "记得", "会了") else "again"
            try:
                self.store.review_card(self.state["last_card"], result)
            except KeyError:
                pass
            with self.lock:
                self.state["last_card"] = None
                self._save()
            return ("好，过几天再考你。" if result == "got" else "好，明天再看一次。") + "\n回「练一下」再来一张。"

        day = self.entry_day()
        if not ai.enabled():
            self.store.create_entry({"text": text, "kind": "note", "day": day})
            return "记下了（AI 还没配置，先原样存成随手记）。"
        if self.assistant and (looks_like_question(text) or self._in_chat(text)):
            return self.ask(text)
        context = self.store.organize_context()
        refs = {it["id"]: it for it in context}
        try:
            result = ai.organize(text, context)
        except ai.AIError as exc:
            self.store.create_entry({"text": text, "kind": "note", "day": day})
            return f"AI 暂时用不了（{exc}），先原样存成随手记了。"
        actions = result["actions"]
        if not actions:
            if self.assistant:
                return self.ask(text)
            return result.get("answer") or result.get("reply") or "嗯？"
        applied = self.store.apply_actions(actions, day)
        self._remember_batch(actions, applied, refs)
        lines = [result["answer"]] if result.get("answer") else []
        if result.get("reply"):
            lines.append(result["reply"])
        lines.append("✓ " + "\n✓ ".join(self.describe(a, refs) for a in actions))
        if self._evening_window() and any(a["op"] == "note" for a in actions):
            lines.append(self.write_summary(day, force=True))
        lines.append("（回「撤销」可以撤回这次）")
        return "\n".join(lines)

    def _safe_send(self, text):
        try:
            self.send(text)
        except Exception:  # noqa: BLE001 — a progress note is best-effort
            pass

    def _in_chat(self, text):
        """A short follow-up right after an assistant answer (e.g. "那上上周呢") continues the conversation."""
        chat = self.state.get("chat") or {}
        at = chat.get("at")
        if not at or datetime.now(TZ) - datetime.fromisoformat(at) > timedelta(minutes=10):
            return False
        t = text.strip()
        return len(t) <= 30 and t.startswith(("那", "再", "还有", "继续", "详细", "展开", "具体", "为啥", "然后", "所以", "换", "比", "跟", "和"))

    def ask(self, text):
        chat = self.state.get("chat") or {}
        at = chat.get("at")
        history = chat.get("history", []) if at and datetime.now(TZ) - datetime.fromisoformat(at) < timedelta(minutes=30) else []
        timer = threading.Timer(8, lambda: self._safe_send("🔎 在查，稍等一下…"))
        timer.start()
        try:
            r = self.assistant.ask(text, history, channel="wechat")
        except ai.AIError as exc:
            return f"AI 暂时用不了：{exc}"
        finally:
            timer.cancel()
        history = (history + [{"role": "user", "content": text}, {"role": "assistant", "content": r["answer"]}])[-10:]
        with self.lock:
            self.state["chat"] = {"at": datetime.now(TZ).isoformat(timespec="seconds"), "history": history}
            self._save()
        out = r["answer"]
        if r["writes"]:
            batch = []
            for w in r["writes"]:
                if w["kind"] == "actions":
                    batch += self._undo_items(w["actions"], w["applied"], w["refs"])
                elif w["kind"] == "edit":
                    batch.append({"undo": "restore_item", "id": w["id"], "prev": w["prev"]})
                elif w["kind"] == "scores":
                    batch.append({"undo": "restore_scores", "day": w["day"], "prev": w["prev"]})
            with self.lock:
                self.state["last_batch"] = batch
                self._save()
            out += "\n（回「撤销」可以撤回这次的改动）"
        return out

    def _evening_window(self):
        sent_at = self.state.get("evening_sent_at")
        if not sent_at:
            return False
        return datetime.now(TZ) - datetime.fromisoformat(sent_at) < timedelta(hours=5)

    def write_summary(self, day, force=False):
        bundle = self.store.day_bundle(datetime.fromisoformat(day).date())
        if bundle["summary"].strip() and not force:
            return "📝 今天的总结已经写过了，回「总结」可以按新记录重写。"
        try:
            draft = ai.draft_summary(bundle, self.store.summary_examples())
        except ai.AIError as exc:
            return f"总结没写成：{exc}"
        self.store.save_day(datetime.fromisoformat(day).date(), {k: v for k, v in draft.items() if v})
        out = f"📝 今日总结：\n{draft['summary']}"
        if draft.get("plan"):
            out += f"\n\n明天打算：{draft['plan']}"
        return out + "\n（网页上可以改）"

    @staticmethod
    def _when(day, time_=""):
        if not day:
            return "未排期"
        d = datetime.fromisoformat(day).date()
        rel = {0: "今天", 1: "明天", 2: "后天"}.get((d - today()).days, "")
        return f"{rel or f'{d.month}月{d.day}日'} 周{WEEKDAYS[d.weekday()]}{' ' + time_ if time_ else ''}"

    def describe(self, a, refs):
        op = a["op"]
        if op == "add_todo":
            return f"待办：{a['title']}（{self._when(a.get('day'))}）"
        if op == "add_event":
            return f"日程：{a['title']}（{self._when(a.get('day'), a.get('time', ''))}）"
        if op == "add_shopping":
            return f"购物：{a['title']}"
        if op == "add_goal":
            return f"本周目标：{a['text']}"
        if op == "complete":
            return f"完成：{refs.get(a['id'], {}).get('title', a['id'])}"
        if op == "reschedule":
            return f"改期：{refs.get(a['id'], {}).get('title', a['id'])} → {self._when(a.get('day'))}"
        return f"{'感想' if a.get('kind') == 'reflection' else '随手记'}：{a['text']}"

    def _remember_batch(self, actions, applied, refs):
        batch = self._undo_items(actions, applied, refs)
        with self.lock:
            self.state["last_batch"] = batch
            self._save()

    @staticmethod
    def _undo_items(actions, applied, refs):
        batch = []
        for a, row in zip(actions, applied):
            op = a["op"]
            if op in ("add_todo", "add_event", "add_shopping"):
                batch.append({"undo": "delete_item", "id": row["id"]})
            elif op == "add_goal":
                batch.append({"undo": "delete_goal", "id": row["id"]})
            elif op == "note":
                batch.append({"undo": "delete_entry", "id": row["id"]})
            elif op == "complete":
                batch.append({"undo": "uncomplete", "id": a["id"]})
            elif op == "reschedule":
                batch.append({"undo": "reschedule", "id": a["id"], "day": refs.get(a["id"], {}).get("day")})
        return batch

    def undo(self):
        batch = self.state.get("last_batch") or []
        if not batch:
            return "没有可以撤销的。"
        for b in batch:
            try:
                if b["undo"] == "plan":
                    if b["day"] != str(today()):
                        return "这条打卡已跨天，未修改。"
                    try:
                        self.store.plans.check(b["id"], today(), b["done"])
                    except ValueError as exc:
                        return str(exc)
                elif b["undo"] == "delete_item":
                    self.store.delete_item(b["id"])
                elif b["undo"] == "delete_goal":
                    self.store.delete_goal(b["id"])
                elif b["undo"] == "delete_entry":
                    self.store.delete_entry(b["id"])
                elif b["undo"] == "uncomplete":
                    self.store.update_item(b["id"], {"done": False})
                elif b["undo"] == "reschedule":
                    self.store.update_item(b["id"], {"day": b.get("day")})
                elif b["undo"] == "restore_item":
                    self.store.update_item(b["id"], b["prev"])
                elif b["undo"] == "restore_scores":
                    with self.store.conn() as c:
                        c.execute("UPDATE day_scores SET data=? WHERE day=?", (json.dumps(b["prev"], ensure_ascii=False), b["day"]))
            except KeyError:
                pass
        with self.lock:
            self.state["last_batch"] = []
            self._save()
        return f"已撤销上一次的 {len(batch)} 项。"

    def card_text(self):
        r = self.store.next_card()
        k = r["card"]
        if not k:
            return "还没有知识卡，在 Mac 上运行 cards/sync_notes.py 生成。"
        with self.lock:
            self.state["last_card"] = k["id"]
            self._save()
        out = [f"🧩 {k['title']}（{k['domain']}）", "", k["essence"]]
        out += [f"· {p}" for p in k["points"]]
        if k.get("example"):
            out += ["", f"例子：{k['example']}"]
        if k.get("contrast"):
            out += [f"区别：{k['contrast']}"]
        out += ["", f"来自《{k['source_title']}》", "回「懂了」或「再看看」，或者「下一张」"]
        return "\n".join(out)

    # ---------- message texts ----------
    def _items_lines(self, items, limit=8):
        lines = []
        for it in sorted(items, key=lambda i: (i["done"], i["kind"] != "event", i.get("time") or "99")):
            mark = "✓" if it["done"] else ("🕒" if it["kind"] == "event" else "·")
            lines.append(f"{mark} {it['time'] + ' ' if it['kind'] == 'event' and it.get('time') else ''}{it['title']}")
        if len(lines) > limit:
            lines = lines[:limit] + [f"…还有 {len(lines) - limit} 项"]
        return lines

    def day_text(self, day):
        b = self.store.day_bundle(datetime.fromisoformat(day).date())
        d = datetime.fromisoformat(day).date()
        out = [f"{d.month}月{d.day}日 周{WEEKDAYS[d.weekday()]}"]
        items = self._items_lines(b["items"])
        out += items or ["还没有安排"]
        if b["overdue"]:
            out.append(f"⚠️ 之前没做完 {len(b['overdue'])} 件：" + "、".join(i["title"] for i in b["overdue"][:4]))
        return "\n".join(out)

    def morning_text(self):
        t = today()
        b = self.store.day_bundle(t)
        out = [f"早上好 ☀️ 今天 {t.month}月{t.day}日 周{WEEKDAYS[t.weekday()]}"]
        if b["plan_from_yesterday"].strip():
            out.append(f"\n昨晚的打算：{b['plan_from_yesterday'].strip()}")
        items = self._items_lines([i for i in b["items"] if not i["done"]])
        out.append("\n今天：\n" + "\n".join(items) if items else "\n今天还没有安排。")
        if b["overdue"]:
            out.append(f"\n⚠️ 之前没做完 {len(b['overdue'])} 件：" + "、".join(i["title"] for i in b["overdue"][:4]))
        if self.invest:
            try:
                inv = self.invest.brief_lines()
            except Exception:  # never let investing break the morning message
                inv = []
            if inv:
                out.append("\n📈 投资（按你的规则）：\n" + "\n".join(f"· {x}" for x in inv))
        out.append("\n想到什么直接发我，我帮你记。")
        return "\n".join(out)

    def evening_text(self):
        t = today()
        b = self.store.day_bundle(t)
        out = ["今天过得怎么样？🌙 回我一两句就行——做了什么、状态、睡得好不好，我帮你写进今日总结。\n也可以回「打分 7」给今天打个总分（1–10）。"]
        left = [i for i in b["items"] if i["kind"] == "todo" and not i["done"]]
        if left:
            out.append("\n今天还没勾掉的：\n" + "\n".join(f"· {i['title']}" for i in left[:6]) +
                       "\n（做完了就告诉我「xx 做完了」，没做的我明天早上再提醒）")
        tomorrow = self._items_lines(b["tomorrow"], limit=5)
        if tomorrow:
            out.append("\n明天已排：\n" + "\n".join(tomorrow))
        return "\n".join(out)

    def weekly_text(self, generate=False):
        b = self.store.week_bundle(today())
        if generate and not b["review"] and ai.enabled():
            try:
                self.store.save_review(b["week"], ai.weekly_review(b))
                b = self.store.week_bundle(today())
            except ai.AIError as exc:
                self.status["last_error"] = f"周回顾没生成：{exc}"
        st, r = b["stats"], b["review"] or {}
        ws = datetime.fromisoformat(b["week"])
        out = [f"📒 本周回顾 · {ws.month}月{ws.day}日 – {(ws + timedelta(days=6)).day}日"]
        if r.get("headline"):
            out.append(r["headline"])
        nums = f"\n记录了 {st['logged_days']}/7 天 · 完成 {st['todo_done']} 件"
        if st["goals_total"]:
            nums += f" · 目标 {st['goals_done']}/{st['goals_total']}"
        if st["practice_days"]:
            nums += f" · 练习 {st['practice_days']} 天"
        out.append(nums)
        for title, key in (("✨ 做成的", "highlights"), ("🐢 还拖着的", "stuck"), ("👉 下周试试", "next")):
            if r.get(key):
                out.append(f"\n{title}：\n" + "\n".join(f"· {x}" for x in r[key]))
        if r.get("state"):
            out.append(f"\n{r['state']}")
        out.append("\n下周想推进什么？直接回我「本周目标 xxx」，我帮你记上。")
        return "\n".join(out)

    def info(self):
        sent = self.state.get("sent", {})
        return {"connected": self.connected(), "user_id": self.state.get("user_id", ""),
                "logged_in_at": self.state.get("logged_in_at", ""), "morning": MORNING, "evening": EVENING,
                "sent": sent, "log": (self.state.get("log") or [])[-15:],
                "token_age_min": self.token_age_min(self.state.get("user_id", "")), **self.status}
