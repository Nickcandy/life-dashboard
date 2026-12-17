"""AI organizing (DeepSeek by default; any OpenAI-compatible gateway via AI_API_URL / AI_MODEL / AI_API_KEY): turn free text into todos/events/notes,
and draft the daily summary.

The API key comes from the DEEPSEEK_API_KEY environment variable or from a
`secrets.env` file next to this module (KEY=value lines). It is re-read on
every call, so setting it needs no restart.
"""
import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

from store import TZ, today

ROOT = Path(__file__).resolve().parent
WEEKDAYS = "一二三四五六日"


class AIError(Exception):
    pass


def setting(*names, default=""):
    """First non-empty value among names, from the environment, then secrets.env (re-read every call)."""
    for n in names:
        v = os.environ.get(n, "").strip()
        if v:
            return v
    try:
        vals = {}
        for line in (ROOT / "secrets.env").read_text().splitlines():
            name, _, value = line.partition("=")
            vals[name.strip()] = value.strip().strip('"').strip("'")
        for n in names:
            if vals.get(n):
                return vals[n]
    except OSError:
        pass
    return default


def _custom():
    """AI_* settings take effect only together with AI_API_KEY, so the DeepSeek key is never sent elsewhere."""
    return bool(setting("AI_API_KEY"))


def api_key():
    return setting("AI_API_KEY") if _custom() else setting("DEEPSEEK_API_KEY")


def api_url():
    if _custom():
        url = setting("AI_API_URL", default="https://api.deepseek.com")
    else:
        url = setting("DEEPSEEK_API_URL", default="https://api.deepseek.com/chat/completions")
    url = url.rstrip("/")
    if url.endswith("/chat/completions"):
        return url
    return url + ("/chat/completions" if url.endswith("/v1") else "/v1/chat/completions")


def model():
    return setting("AI_MODEL", default="deepseek-chat") if _custom() else setting("DEEPSEEK_MODEL", default="deepseek-chat")


def enabled():
    return bool(api_key())


def parse_json(text):
    text = (text or "").strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1] if "\n" in text else text[3:]
        text = text.rsplit("```", 1)[0]
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        a, b = text.find("{"), text.rfind("}")
        if a >= 0 and b > a:
            return json.loads(text[a:b + 1])
        raise


def _post(body, key, url=None):
    req = urllib.request.Request(url or api_url(), data=json.dumps(body).encode(), method="POST", headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    with urllib.request.urlopen(req, timeout=180) as resp:
        return json.loads(resp.read())


def providers():
    """Gateway first (if AI_API_KEY is set), DeepSeek as automatic fallback (if its key is set)."""
    out = []
    if _custom():
        out.append({"name": model(), "url": api_url(), "key": setting("AI_API_KEY"), "model": model(),
                    "gpt": model().startswith(("gpt", "o1", "o3", "o4"))})
    ds = setting("DEEPSEEK_API_KEY")
    if ds:
        url = setting("DEEPSEEK_API_URL", default="https://api.deepseek.com/chat/completions")
        out.append({"name": "DeepSeek", "url": url, "key": ds, "model": setting("DEEPSEEK_MODEL", default="deepseek-chat"), "gpt": False})
    return out


def _complete(messages, max_tokens=1500, temperature=0.2, json_mode=False, tools=None):
    provs = providers()
    if not provs:
        raise AIError("还没有配置 AI 的 API key")
    err = None
    for p in provs:
        if p["gpt"]:
            body = {"model": p["model"], "messages": messages, "max_completion_tokens": max(4000, max_tokens * 3),
                    "reasoning_effort": setting("AI_REASONING", default="low")}
        else:
            body = {"model": p["model"], "messages": messages, "max_tokens": max_tokens, "temperature": temperature}
        if json_mode:
            body["response_format"] = {"type": "json_object"}
        if tools:
            body["tools"] = tools
        try:
            try:
                return _post(body, p["key"], p["url"])["choices"][0]["message"]
            except urllib.error.HTTPError as exc:
                if exc.code != 400:
                    raise
                # 有的模型不认 json 模式 / reasoning_effort / temperature：去掉再试一次
                body = {k: v for k, v in body.items() if k not in ("response_format", "reasoning_effort", "temperature")}
                return _post(body, p["key"], p["url"])["choices"][0]["message"]
        except urllib.error.HTTPError as exc:
            err = f"{p['name']} 返回 {exc.code}：{exc.read().decode('utf-8', 'replace')[:200]}"
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            err = f"连不上 {p['name']}：{exc}"
        except (KeyError, IndexError, TypeError, ValueError):
            err = f"{p['name']} 返回的内容无法解析"
    raise AIError(err)


def chat_json(system, user, temperature=0.2, max_tokens=1500):
    msg = _complete([{"role": "system", "content": system + "\n\n只输出一个 JSON 对象，不要任何其他文字。"},
                     {"role": "user", "content": user}], max_tokens, temperature, json_mode=True)
    try:
        return parse_json(msg.get("content"))
    except (TypeError, json.JSONDecodeError) as exc:
        raise AIError("AI 返回的内容无法解析") from exc


def embed_enabled():
    """Embeddings only through a custom gateway (DeepSeek has none)."""
    return _custom()


def _base_url():
    return api_url()[: -len("/chat/completions")]


def embed(texts):
    key = api_key()
    if not key or not embed_enabled():
        raise AIError("没有可用的向量模型")
    body = {"model": setting("AI_EMBED_MODEL", default="text-embedding-3-small"), "input": [t[:6000] for t in texts],
            "dimensions": 512}
    req = urllib.request.Request(_base_url() + "/embeddings", data=json.dumps(body).encode(), method="POST", headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read())["data"]
    except urllib.error.HTTPError as exc:
        raise AIError(f"向量接口返回 {exc.code}：{exc.read().decode('utf-8', 'replace')[:200]}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise AIError(f"连不上向量接口：{exc}") from exc
    out = []
    for d in sorted(data, key=lambda d: d["index"]):
        v = d["embedding"]
        n = sum(x * x for x in v) ** 0.5 or 1
        out.append([x / n for x in v])
    return out


def chat(messages, tools=None, max_tokens=3000):
    """One chat-completions call with optional tools; returns the assistant message dict."""
    return _complete(messages, max_tokens, 0.3, tools=tools)


def calendar_hint(t):
    lines = []
    for i in range(-2, 15):
        d = t + timedelta(days=i)
        tag = {-2: "前天", -1: "昨天", 0: "今天", 1: "明天", 2: "后天"}.get(i, "")
        lines.append(f"{d.isoformat()} 周{WEEKDAYS[d.weekday()]}{' ' + tag if tag else ''}")
    return "\n".join(lines)


def fmt_items(items):
    if not items:
        return "（无）"
    out = []
    for it in items:
        when = " ".join(x for x in (it.get("day") or "未排期", it.get("time") or "") if x)
        out.append(f"- id={it['id']} [{it['kind']}{' 已完成' if it['done'] else ''}] {it['title']}（{when}）")
    return "\n".join(out)


ORGANIZE_SYSTEM = """你是用户的个人助理，负责把用户随手写的一段话整理进他的工作台。
只输出 JSON：{"actions": [...], "reply": "一句简短、自然的中文回应（不超过 30 字）", "answer": "用户在提问时的回答，否则留空"}

先判断用户是在【记东西】还是在【问你问题 / 跟你聊天】：
- 问句（"是不是""是什么""怎么""为什么""哪个""吗""？"）、问你是谁/什么模型、让你解释或查点什么——这是提问，**不要记录任何东西**：actions 为空数组，用 answer 直接回答（简洁、口语化，一般不超过 200 字；问到他工作台里的事项就根据下面的已有事项回答；不知道就直说）。reply 留空。
- 一段话里既有要记的事又有问题：只把明确要记的事放进 actions，问题在 answer 里回答。
- "记得问一下 XX""明天问老王…"这种是待办，不是在问你。

actions 里每一项是以下之一：
- {"op":"add_todo","title":"...","day":"YYYY-MM-DD 或 null","detail":""}      要做但没有具体时刻的事；没说哪天就用 null
- {"op":"add_event","title":"...","day":"YYYY-MM-DD","time":"HH:MM 或 上午/下午/晚上/全天","detail":""}  有具体时间或约好的安排（开会、吃饭、上课、约人）
- {"op":"add_shopping","title":"..."}     要买的东西，一样东西一条
- {"op":"add_goal","text":"...","week":"this 或 next"}  用户明确说是"本周目标"/"下周目标"的；周日晚上回复周回顾时说的目标算 next
- {"op":"complete","id":123}              用户说某件已有的事做完了；id 必须来自下面给出的已有事项
- {"op":"reschedule","id":123,"day":"YYYY-MM-DD 或 null"}  用户说某件已有的事改期/推迟
- {"op":"note","kind":"reflection 或 note","text":"..."}  已经发生的事、感受、状态、想法。感受和状态用 reflection，客观的事情或灵感用 note。

规则：
1. 一段话里可能有多件事，逐条拆开。不要编造用户没说的内容，不要给建议。
2. 相对日期（明天、周三、下周一）按下面的日历换算成具体日期。"今晚"是今天。
3. 时间统一 24 小时制 HH:MM，"下午3点"=15:00，"晚上8点半"=20:30。
4. title 简短（一般不超过 20 字），保留人名和关键信息；detail 放补充说明，没有就留空。
5. note 的 text 尽量保留用户原话，只去掉口头禅和重复，不要改写成书面总结。
6. 如果用户说做完了某事，并且能明确对应到已有事项，用 complete；对应不上就当作 note 记下。
7. 用户在补记过去的事时（例如"昨天和 Luke 吃了饭"），记成 note，不要新建日程。
8. 已有事项里已经有的（同一件事、同一样要买的东西），不要重复添加。
9. 不是提问、又什么都识别不出来时，整段作为一条 note。拿不准是在问你还是在记东西时，当作提问（不记录），用户想记会再说。"""


def organize(text, context):
    t = today()
    now = datetime.now(TZ)
    user = f"""（你是模型 {model()}，被接在用户的个人工作台里。）
现在是 {now.strftime('%Y-%m-%d %H:%M')}（周{WEEKDAYS[now.weekday()]}，上海时间）。

日历：
{calendar_hint(t)}

已有事项（今天、明天、过期未完成、未排期、购物清单）：
{fmt_items(context)}

用户写的：
{text}"""
    result = chat_json(ORGANIZE_SYSTEM, user, max_tokens=2000)
    actions = result.get("actions") if isinstance(result, dict) else None
    if not isinstance(actions, list):
        raise AIError("AI 没有给出可用的整理结果")
    valid_ids = {it["id"] for it in context}
    clean = [a for a in (normalize_action(a, valid_ids) for a in actions) if a]
    answer = str(result.get("answer") or "").strip()[:1500]
    if not clean and not answer:
        clean = [{"op": "note", "kind": "note", "text": text.strip()}]
    return {"actions": clean, "reply": str(result.get("reply") or "")[:80], "answer": answer}


def _day_or_none(value):
    if value in (None, "", "null"):
        return None
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date().isoformat()
    except ValueError:
        return None


def normalize_action(a, valid_ids):
    if not isinstance(a, dict):
        return None
    op = a.get("op")
    s = lambda k, n=500: str(a.get(k) or "").strip()[:n]
    if op == "add_todo" and s("title"):
        return {"op": op, "title": s("title"), "day": _day_or_none(a.get("day")), "detail": s("detail", 2000)}
    if op == "add_event" and s("title"):
        return {"op": op, "title": s("title"), "day": _day_or_none(a.get("day")) or today().isoformat(),
                "time": s("time", 40), "detail": s("detail", 2000)}
    if op == "add_shopping" and s("title"):
        return {"op": op, "title": s("title")}
    if op == "add_goal" and s("text"):
        return {"op": op, "text": s("text"), "week": "next" if a.get("week") == "next" else "this"}
    if op in ("complete", "reschedule"):
        try:
            item_id = int(a.get("id"))
        except (TypeError, ValueError):
            return None
        if item_id not in valid_ids:
            return None
        if op == "complete":
            return {"op": op, "id": item_id}
        return {"op": op, "id": item_id, "day": _day_or_none(a.get("day"))}
    if op == "note" and s("text", 4000):
        kind = a.get("kind") if a.get("kind") in ("reflection", "note") else "note"
        return {"op": op, "kind": kind, "text": s("text", 4000)}
    return None


SUMMARY_SYSTEM = """你帮用户写当天的日记式总结和明天打算。只输出 JSON：{"summary":"...","plan":"..."}
- summary：2–4 句，用用户自己的口吻（不要用"你"，也不要用"我"开头堆砌），写今天做了什么、状态如何（工作、运动、睡眠、娱乐、情绪里有信息的才写）。只根据给出的材料，不编造，不评价，不说教。
- plan：明天最重要的 1–3 件事，一句话或用顿号分隔。优先来自明天已排的事项和今天没完成的待办，以及用户在记录里提到的打算。没有就写空字符串。
- 如果已有总结，保留其中的信息并补充新内容，不要删掉用户自己写的内容。
- 风格参考（用户以前的总结）：
{examples}"""


def draft_summary(bundle, examples):
    day = bundle["day"]
    entries = "\n".join(f"- {e['created_at'][11:16]} {e['text']}" for e in bundle["entries"]) or "（无）"
    user = f"""日期：{day}

今天的记录：
{entries}

今天的事项：
{fmt_items(bundle['items'])}

明天已排：
{fmt_items(bundle['tomorrow'])}

昨晚写的今日计划：{bundle['plan_from_yesterday'] or '（无）'}
已有总结：{bundle['summary'] or '（无）'}
已有明天打算：{bundle['plan'] or '（无）'}"""
    ex = "\n".join(f"「{x}」" for x in examples) or "（无）"
    result = chat_json(SUMMARY_SYSTEM.replace("{examples}", ex), user, temperature=0.4)
    return {"summary": str(result.get("summary", "")).strip()[:4000], "plan": str(result.get("plan", "")).strip()[:2000]}


# ---------- knowledge cards ----------
CARD_SYSTEM = """你把用户自己的笔记提炼成"知识小卡片"，给他在等代码、等消息的 1–2 分钟里翻着看。
只输出 JSON：{"cards":[{"title":"","essence":"","points":["",""],"example":"","contrast":"","recall":""}]}

每张卡讲一个能独立看懂的知识点：一个概念、一个机制、一个方法、一条规则或一个判断框架。
- 粒度适中：看标题就知道在讲什么。不要考某个字段、某个参数这种琐碎细节，也不要把整篇笔记塞进一张卡。
- title：知识点名称，不超过 16 字，可以带英文术语，例如"剥皮链（Peel Chain）"。
- essence：一句话讲清楚本质，不超过 45 字。
- points：2–4 条要点，每条不超过 45 字，讲"为什么、怎么用、要注意什么"。
- example：一个具体例子或场景，没有就留空。
- contrast：和容易混淆的概念有什么区别，没有就留空。
- recall：翻卡前给自己的一个轻松回想提示，例如"它靠什么特征被识别？"，不超过 25 字。
- 只用笔记里的信息，不编造；笔记有明显错误时按正确的写。全部用中文（术语可以保留英文）。
- 跳过这些内容：个人账户、金额、持仓、密钥、私人生活记录、待办清单、日记流水账、面试准备和求职内容。
- 笔记没有可提炼的知识点时，返回 {"cards":[]}。"""

ENGLISH_CARD_HINT = """这是英语学习笔记。每张卡讲一个实用的英文表达或词汇：
title=英文表达；essence=中文意思和语气；points=什么场合用、常见搭配、易错点；example=一句贴近程序员工作的英文例句（附中文）；recall="用中文说出它的意思"之类的提示。"""

GENERAL_SYSTEM = """你为一位有 8 年经验的后端程序员（Go/Java，现在做 Web3 链上数据）写"知识小卡片"，主题是计算机基础和程序员日常用得上的东西。
目的是在碎片时间里温故知新，不是面试题。只输出 JSON，格式同下：
{"cards":[{"title":"","essence":"","points":["",""],"example":"","contrast":"","recall":""}]}
要求：讲实际工作里会遇到的知识点和技巧（命令、排查思路、原理、坑），粒度适中，中文书写，术语可保留英文，内容准确，不写面试套话。"""


def _clean_cards(result):
    cards = []
    for k in (result.get("cards") if isinstance(result, dict) else None) or []:
        if not isinstance(k, dict) or not str(k.get("title", "")).strip():
            continue
        pts = k.get("points") if isinstance(k.get("points"), list) else []
        cards.append({
            "title": str(k["title"]).strip()[:60],
            "essence": str(k.get("essence", "")).strip()[:200],
            "points": [str(p).strip()[:200] for p in pts if str(p).strip()][:5],
            "example": str(k.get("example", "")).strip()[:400],
            "contrast": str(k.get("contrast", "")).strip()[:300],
            "recall": str(k.get("recall", "")).strip()[:80],
        })
    return cards


def cards_from_note(title, domain, content):
    n = max(2, min(12, len(content) // 1500 + 1))
    system = CARD_SYSTEM + ("\n\n" + ENGLISH_CARD_HINT if domain == "英语" else "")
    user = f"笔记标题：{title}\n领域：{domain}\n最多生成 {n} 张卡，宁缺毋滥。\n\n笔记内容：\n{content[:24000]}"
    return _clean_cards(chat_json(system, user, temperature=0.3, max_tokens=4000))


def cards_general(topic, n=8):
    user = f"主题：{topic}\n生成 {n} 张卡，覆盖这个主题里最常用、最容易踩坑的知识点。"
    return _clean_cards(chat_json(GENERAL_SYSTEM, user, temperature=0.4, max_tokens=4000))


ENGLISH_FEEDBACK_SYSTEM = """你是英语口语教练，学生是中文母语的程序员，水平 B1–B2。他刚用一个指定表达说/写了一句话。
只输出 JSON：{"ok":true/false,"better":"更地道的完整说法","tip":"一条最有用的中文建议（不超过 50 字）"}
ok 表示表达用得基本正确、意思清楚。better 要保留他的原意，只做必要修改；他说得已经很好就给一个同样自然的变体。"""


def english_feedback(expression, text):
    return chat_json(ENGLISH_FEEDBACK_SYSTEM, f"指定表达：{expression}\n他说的：{text}", temperature=0.3)


# ---------- weekly review ----------
REVIEW_SYSTEM = """你帮用户写一周回顾，语气像一个了解他的朋友：具体、温和、实在，不说教，不灌鸡汤，不用"加油"之类的空话。
只根据给出的记录写，不编造没发生的事；记录很少时就简短地说记录少，不要硬凑。
只输出 JSON：
{"headline":"一句话概括这周，不超过 30 字",
 "highlights":["这周做成的事或值得记住的瞬间，1–4 条，每条不超过 40 字"],
 "stuck":["反复推迟、一直没动的事，0–3 条，每条不超过 40 字，没有就给空数组"],
 "state":"从总结、随手记和每日打分里看到的状态与情绪，1–2 句（打分低的日子发生了什么）；记录太少就写空字符串",
 "goals":"本周目标完成情况的一句点评；没有设目标就写空字符串",
 "next":["下周可以试试的具体小建议，1–3 条，每条不超过 40 字，要能落地，比如把某件拖着的事拆小"]}"""


def weekly_review(bundle):
    lines = []
    for i in range(7):
        d = (datetime.fromisoformat(bundle["week"]) + timedelta(days=i)).date().isoformat()
        day_items = [it for it in bundle["items"] if it["day"] == d]
        ents = [e["text"] for e in bundle["entries"] if e["day"] == d]
        summary = (bundle["days"].get(d) or {}).get("summary", "").strip()
        sc = bundle["stats"].get("scores", {})
        score = "、".join(f"{sc['names'].get(k, k)} {v}" for k, v in (sc.get("by_day", {}).get(d) or {}).items() if k in sc.get("names", {}))
        if not (day_items or ents or summary or score):
            continue
        lines.append(f"## {d} 周{WEEKDAYS[i]}")
        for it in day_items:
            mark = "✓" if it["done"] else "·" if it["kind"] != "todo" else "（还没到）" if d > bundle["today"] else "✗未完成"
            lines.append(f"- [{'日程' if it['kind'] == 'event' else '待办'}] {mark} {it['title']}")
        for t in ents:
            lines.append(f"- 随手记：{t}")
        if summary:
            lines.append(f"- 当天总结：{summary}")
        if score:
            lines.append(f"- 自己打的分：{score}")
    extra = "\n".join(f"- ✓ {it['title']}" for it in bundle["done_elsewhere"]) or "（无）"
    goals = "\n".join(f"- {'✓' if g['done'] else '○'} {g['text']}" for g in bundle["goals"]) or "（没有设）"
    st = bundle["stats"]
    practice = "、".join(f"{ {'card': '知识卡', 'guitar': '吉他', 'english': '英语', 'stretch': '拉伸', 'game': '小游戏'}.get(k, k)} {n} 次" for k, n in st["practice"].items()) or "没有"
    avg = "、".join(f"{x['name']} 平均 {x['avg']}/{x['max']}（{x['n']} 天）" for x in st.get("scores", {}).get("dims", [])) or "没打分"
    user = f"""本周：{bundle['week']} 至 {bundle['to']}
每日打分：{avg}
有记录的天数：{st['logged_days']}/7；完成待办 {st['todo_done']} 件，未完成 {st['todo_open']} 件；碎片练习：{practice}

本周目标：
{goals}

逐日记录：
{chr(10).join(lines) or '（这周几乎没有记录）'}

本周完成的其他事（原本不在这周或没排日期）：
{extra}"""
    r = chat_json(REVIEW_SYSTEM, user, temperature=0.5, max_tokens=1200)
    strs = lambda v, n: [str(x).strip()[:120] for x in (v or []) if str(x).strip()][:n]
    return {"headline": str(r.get("headline", "")).strip()[:80], "highlights": strs(r.get("highlights"), 4),
            "stuck": strs(r.get("stuck"), 3), "state": str(r.get("state", "")).strip()[:300],
            "goals": str(r.get("goals", "")).strip()[:200], "next": strs(r.get("next"), 3)}


# ---------- investing ----------
CARD_FEEDBACK_SYSTEM = """你是用户的投资研究搭档，不是持牌顾问，不给买卖建议。用户正在用 5 个问题给一只持仓写"逻辑卡"，
方法是：先用自己的话回答，再用证据核对。你看他这一题的回答，像一个耐心的老师那样点评：
- 先肯定说对的地方（具体指出）；
- 再指出漏掉的、说得太绝对的（"都""一定""肯定"）、或把别人观点当事实的地方；
- 告诉他去哪里找证据核对（年报哪一部分、哪个指标、怎么算），不要直接替他给出完整答案；
- 第 5 题（证伪条件）要帮他把风险改写成"可观察的事实 + 阈值"。
不确定的事实不要编造，说明需要核对。中文，少用术语，必须用的术语用一句话解释。
只输出 JSON：{"right":["说对的，1–3 条"],"gaps":["漏掉或说过头的，1–4 条"],"check":["去哪核对、怎么核对，1–4 条"],
"rewrite":"如果是第 5 题，给出改写后的 2–3 条证伪条件（用换行分隔）；其他题给空字符串","next":"一句话：下一步做什么"}"""


def card_feedback(name, question, hint, mine, checked, others):
    user = f"""标的：{name}
问题：{question}
这一题的证据去哪找：{hint}
他自己的回答：{mine}
他已经核对过的内容（可能为空）：{checked or '（无）'}
其他问题的进展（参考）：
{others or '（无）'}"""
    r = chat_json(CARD_FEEDBACK_SYSTEM, user, temperature=0.3, max_tokens=1200)
    strs = lambda v, n: [str(x).strip()[:300] for x in (v or []) if str(x).strip()][:n]
    return {"right": strs(r.get("right"), 3), "gaps": strs(r.get("gaps"), 4), "check": strs(r.get("check"), 4),
            "rewrite": str(r.get("rewrite") or "").strip()[:800], "next": str(r.get("next") or "").strip()[:200]}


PODCAST_SYSTEM = """你帮用户整理投资播客/视频/文章/群聊的内容。用户是长期投资者，有自己的规则：别人说"快跑""快买"，
必须先回答三个问题（买卖什么、多少、为什么——对应他的哪条规则或证伪条件），答不全就不操作，只记进噪音日志。
你的任务是提炼，不是复述，也不要给买卖建议。区分嘉宾的事实和观点。
只输出 JSON：
{"title":"节目名｜本期主题（如果能看出来）",
 "summary":"一句话总结，不超过 50 字",
 "points":[{"view":"核心观点","basis":"嘉宾给出的数据或逻辑","strength":"有数据 / 只有逻辑 / 只是感觉"}],
 "relevance":[{"holding":"涉及的持仓（只能从给出的持仓列表里选）","relation":"支持还是挑战哪条逻辑/证伪条件，一句话"}],
 "concepts":[{"term":"节目里出现的经济或投资概念","explain":"一两句话解释"}],
 "actions":[{"advice":"操作类建议原话","what":"买卖什么，没说就空","how_much":"多少，没说就空","why":"为什么，没说就空",
   "rule_match":"能对应他的哪条规则；对应不上就写'对应不上'","target":"标的代码或名称，没有就空","direction":"看涨 / 看跌 / 空"}]}
points 3–5 条；relevance、concepts、actions 没有就给空数组。"""


def podcast_notes(title, text, held, theses):
    user = f"""标题：{title or '（未填）'}
我的持仓：{'、'.join(held) or '（无）'}
我的逻辑卡证伪条件：
{chr(10).join(theses) or '（还没写）'}

内容：
{text}"""
    r = chat_json(PODCAST_SYSTEM, user, temperature=0.3, max_tokens=2500)
    lst = lambda k, n: [x for x in (r.get(k) or []) if isinstance(x, dict)][:n]
    return {"title": str(r.get("title") or "").strip()[:120], "summary": str(r.get("summary") or "").strip()[:200],
            "points": lst("points", 6), "relevance": lst("relevance", 6), "concepts": lst("concepts", 6),
            "actions": lst("actions", 6)}


# ---------- year ----------
YEAR_SYSTEM = """你帮用户写年度回顾，语气像一个了解他、真心为他高兴的老朋友：具体、温和、实在，不说教，不灌鸡汤。
只根据给出的材料写，不编造没发生的事。材料可能不全（工作台是年底才开始用的），就诚实地说"这部分记录少"，
并更多依靠他自己写的年度问题回答和笔记标题来理解这一年。
只输出 JSON：
{"title":"给这一年起个名字，不超过 12 字",
 "headline":"一句话概括这一年，不超过 40 字",
 "chapters":[{"period":"时间段，比如 上半年 / 3–5 月 / 11 月","text":"这段时间在忙什么、状态如何，1–2 句"}],
 "highlights":["值得记住的事，3–6 条，每条不超过 40 字"],
 "patterns":["从打分、总结里看出的规律，比如好日子都有什么共同点，0–3 条；材料不够就空数组"],
 "growth":["这一年的成长或变化，1–3 条"],
 "stuck":["一直想做却拖着的事，0–3 条"],
 "next_year":["明年可以试试的具体建议，2–4 条，要能落地"],
 "letter":"以朋友的口吻给明年的他写几句话，不超过 120 字"}"""


def year_review(b):
    st = b["stats"]
    lines = [f"年份：{b['year']}；工作台第一条记录：{b['first_day'] or '无'}",
             f"有记录 {st['logged_days']} 天，写总结 {st['summaries']} 天，随手记 {st['entries']} 条，完成待办 {st['todo_done']} 件，日程 {st['events']} 个，"
             f"周目标完成 {st['goals_done']}/{st['goals_total']}，碎片练习 {st['practice_days']} 天"]
    if st["score_avgs"]:
        lines.append("每日打分平均：" + "、".join(f"{x['name']} {x['avg']}/{x['max']}（{x['n']} 天）" for x in st["score_avgs"]))
    lines.append("\n逐月：")
    for m in b["months"]:
        if m["logged"] or m["done"] or m["headlines"]:
            lines.append(f"- {m['month']}：记录 {m['logged']} 天，完成 {m['done']} 件" + (f"，总体打分均值 {m['score']}" if m["score"] else "")
                         + ("；周回顾：" + " / ".join(h for h in m["headlines"] if h) if m["headlines"] else ""))
    if b["best"]:
        lines.append("\n打分最高的日子：" + "；".join(f"{x['day']} {x['score']} 分 {x['summary'][:60]}" for x in b["best"]))
    if b["worst"]:
        lines.append("打分最低的日子：" + "；".join(f"{x['day']} {x['score']} 分 {x['summary'][:60]}" for x in b["worst"]))
    if b["goals"]:
        lines.append("\n周目标：" + "；".join(f"{'✓' if g['done'] else '○'}{g['text']}" for g in b["goals"][:40]))
    if b["done_titles"]:
        lines.append("\n完成的事（节选）：" + "；".join(b["done_titles"][-80:]))
    budget = 5000
    picked = []
    for d in b["summaries"]:
        t = f"{d['day']}：{d['summary'][:200]}"
        if budget - len(t) < 0:
            break
        budget -= len(t)
        picked.append(t)
    if picked:
        lines.append("\n每日总结（节选）：\n" + "\n".join(picked))
    if b["entries"]:
        lines.append("\n随手记（节选）：" + "；".join(e["text"][:80] for e in b["entries"][-40:]))
    n = (b.get("notes") or {}).get("items") or []
    if n:
        by = {}
        for x in n:
            by.setdefault(x["month"], []).append(f"{x['folder']}/{x['title']}")
        lines.append("\n这一年在笔记库里新写/改过的笔记（按月，只有标题）：")
        for mth in sorted(by):
            bulk = "（这个月有 %d 篇，多半是一次性迁移进笔记库的，不代表那个月写了这么多）" % len(by[mth]) if len(by[mth]) > 60 else ""
            lines.append(f"- {mth}{bulk}：" + "、".join(by[mth][:25]))
    inv = b.get("invest") or {}
    if inv.get("first") or inv.get("trades") or inv.get("learned"):
        lines.append(f"\n投资（按自己定的规则）：成交 {inv.get('trades', 0)} 笔，规则外 {inv.get('off_rule', 0)} 笔，复核 {inv.get('reviews', 0)} 次，"
                     f"逻辑卡完成 {inv.get('cards_done', 0)}/{inv.get('cards', 0)}，噪音日志 {inv.get('noise', 0)} 条"
                     + "；月度复盘学到的：" + "；".join(x["learned"][:80] for x in inv.get("learned", [])))
    ans = b.get("answers") or {}
    if ans:
        lines.append("\n他自己回答的年度问题：")
        for k, q in b["questions"]:
            if ans.get(k):
                lines.append(f"- {q}：{ans[k]}")
    r = chat_json(YEAR_SYSTEM, "\n".join(lines), temperature=0.6, max_tokens=2200)
    strs = lambda v, k: [str(x).strip()[:160] for x in (v or []) if str(x).strip()][:k]
    return {"title": str(r.get("title", "")).strip()[:30], "headline": str(r.get("headline", "")).strip()[:100],
            "chapters": [{"period": str(c.get("period", ""))[:20], "text": str(c.get("text", ""))[:200]}
                         for c in (r.get("chapters") or []) if isinstance(c, dict)][:6],
            "highlights": strs(r.get("highlights"), 6), "patterns": strs(r.get("patterns"), 3),
            "growth": strs(r.get("growth"), 3), "stuck": strs(r.get("stuck"), 3),
            "next_year": strs(r.get("next_year"), 4), "letter": str(r.get("letter", "")).strip()[:300]}


# ---------- games ----------
SCENE_SYSTEM = """你是英语口语教练，学生是中文母语的程序员（B1–B2），在练“把日常生活里的小状况用英语说出来”。
给你一个中文情景和他的英文描述（可能为空，表示他不会、想直接看）。
只输出 JSON：
{"ok":true/false（他的描述是否基本说清楚了；为空时 false）,
 "feedback":"一两句中文点评：哪里说得好、哪个词用得不对或不自然；为空时写空字符串",
 "natural":"母语者在日常对话里会怎么说这个情况，1–2 句，口语、自然",
 "alternatives":["另外 1–2 种说法"],
 "vocab":[{"en":"关键词或短语","zh":"中文意思","note":"用法提示，可空"}]（3–5 个，优先挑他可能不会的具体名词和动词短语，比如 grout、uneven、jammed、pilling）,
 "tip":"一条最有用的中文小提示，比如说不出具体名词时怎么绕着说"}"""


def scene_feedback(scene, text):
    r = chat_json(SCENE_SYSTEM, f"情景：{scene}\n他的描述：{text or '（空，他想直接看答案）'}", temperature=0.4, max_tokens=900)
    vocab = [{"en": str(v.get("en", ""))[:60], "zh": str(v.get("zh", ""))[:40], "note": str(v.get("note", ""))[:80]}
             for v in (r.get("vocab") or []) if isinstance(v, dict) and v.get("en")][:6]
    return {"ok": bool(r.get("ok")) and bool(text), "feedback": str(r.get("feedback") or "")[:300], "natural": str(r.get("natural") or "")[:400],
            "alternatives": [str(x)[:200] for x in (r.get("alternatives") or [])][:3], "vocab": vocab, "tip": str(r.get("tip") or "")[:200]}


FERMI_SYSTEM = """你是一个擅长费米估算的朋友。用户估算了一个数量，并写了他的拆法。
用中文点评他的拆法：哪一步拆得好，哪一步的假设偏差最大、应该怎么估更合理。不要重复参考答案的全部推导，简短具体。
只输出 JSON：{"comment":"2–3 句点评","tip":"一条通用的估算技巧，可空"}"""


def fermi_feedback(q, unit, guess, answer, why, steps):
    user = f"题目：{q}\n单位：{unit}\n他的估计：{guess:g}\n参考值：{answer:g}\n参考拆法：{'；'.join(steps)}\n他的拆法：{why}"
    r = chat_json(FERMI_SYSTEM, user, temperature=0.4, max_tokens=500)
    return {"comment": str(r.get("comment") or "")[:400], "tip": str(r.get("tip") or "")[:200]}
