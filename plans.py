"""Recurring check-ins. Dates are local to the dashboard."""
import re
from datetime import timedelta

SCHEMA = """
CREATE TABLE IF NOT EXISTS plans (
 id INTEGER PRIMARY KEY, title TEXT NOT NULL, target INTEGER NOT NULL,
 morning TEXT NOT NULL, evening TEXT NOT NULL, active INTEGER NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plan_checks (
 plan_id INTEGER, day TEXT, PRIMARY KEY(plan_id,day)
);
CREATE TABLE IF NOT EXISTS plan_notifications (
 plan_id INTEGER, day TEXT, slot TEXT, PRIMARY KEY(plan_id,day,slot)
);
"""


def validate(p):
    if not isinstance(p, dict):
        raise ValueError("计划格式错误")
    title = p.get("title")
    if not isinstance(title, str) or not 1 <= len(title.strip()) <= 60 or not title.isprintable():
        raise ValueError("请输入 1–60 字的单行名称")
    target = p.get("target", 0)
    if type(target) is not int or not 0 <= target <= 7:
        raise ValueError("每日填 0，每周目标为 1–7 天")
    times = {}
    for slot in ("morning", "evening"):
        value = p.get(slot, "")
        if value and (not isinstance(value, str) or not re.fullmatch(r"([01][0-9]|2[0-3]):[0-5][0-9]", value)
                      or (value < "12:00") != (slot == "morning")):
            raise ValueError("早提醒请选中午前，晚提醒请选中午及以后")
        times[slot] = value or ""
    return dict(title=title.strip(), target=target, **times)


class Plans:
    def __init__(self, conn):
        self.conn = conn
        with conn() as c:
            c.executescript(SCHEMA)

    def save(self, p, day, pid=None):
        data = validate(p)
        active = p.get("active", True)
        if type(active) is not bool:
            raise ValueError("启用状态错误")
        with self.conn() as c:
            c.execute("BEGIN IMMEDIATE")
            if active and c.execute("SELECT 1 FROM plans WHERE active AND title=? AND id!=?",
                                    (data["title"], pid or 0)).fetchone():
                raise ValueError("已有同名计划，请修改名称或编辑原计划")
            if pid is None:
                pid = c.execute("""INSERT INTO plans(title,target,morning,evening,active,created)
                                   VALUES(:title,:target,:morning,:evening,:active,:day)""",
                                dict(data, active=active, day=str(day))).lastrowid
            elif not c.execute("""UPDATE plans SET title=:title,target=:target,morning=:morning,
                                  evening=:evening,active=:active WHERE id=:id""",
                               dict(data, active=active, id=pid)).rowcount:
                raise ValueError("计划不存在")
        return {"id": int(pid)}

    def check(self, pid, day, done):
        if type(done) is not bool:
            raise ValueError("打卡状态错误")
        with self.conn() as c:
            c.execute("BEGIN IMMEDIATE")
            if not c.execute("SELECT 1 FROM plans WHERE id=? AND active AND created<=?",
                             (pid, str(day))).fetchone():
                raise ValueError("请检查计划编号或启用状态")
            if done:
                changed = c.execute("INSERT OR IGNORE INTO plan_checks VALUES(?,?)", (pid, str(day)))
            else:
                changed = c.execute("DELETE FROM plan_checks WHERE plan_id=? AND day=?", (pid, str(day)))
        return {"done": done, "changed": bool(changed.rowcount)}

    def list(self, day):
        start = day - timedelta(days=day.weekday())
        with self.conn() as c:
            rows = c.execute("""SELECT p.*,group_concat(h.day) AS dates FROM plans p
                LEFT JOIN plan_checks h ON h.plan_id=p.id AND h.day BETWEEN ? AND ?
                WHERE p.created<=? GROUP BY p.id ORDER BY p.active DESC,p.id""", (str(start), str(day), str(day)))
            result = []
            for row in rows:
                p = dict(row)
                dates = sorted(filter(None, (p.pop("dates") or "").split(",")))
                result.append(dict(p, active=bool(p["active"]), dates=dates, done=str(day) in dates))
            return result

    def notify(self, now, send):
        failure = None
        day = str(now.date())
        minute = now.hour * 60 + now.minute
        for p in self.list(now.date()):
            if not p["active"] or p["done"] or (p["target"] and len(p["dates"]) >= p["target"]):
                continue
            for slot in ("morning", "evening"):
                if not p[slot]:
                    continue
                h, m = map(int, p[slot].split(":"))
                if not 0 <= minute - (h * 60 + m) < 15:
                    continue
                key = (p["id"], day, slot)
                with self.conn() as c:
                    if not c.execute("""INSERT OR IGNORE INTO plan_notifications
                            SELECT id,?,? FROM plans WHERE id=? AND active AND title=?
                            AND morning=? AND evening=? AND NOT EXISTS
                            (SELECT 1 FROM plan_checks WHERE plan_id=plans.id AND day=?)""",
                            (day, slot, p["id"], p["title"], p["morning"], p["evening"], day)).rowcount:
                        continue
                try:
                    send(f"每日计划 · {p[slot]}\n{p['title']} 尚未打卡。若已完成，回复「打卡 {p['id']}」。")
                except Exception as exc:
                    with self.conn() as c:
                        c.execute("DELETE FROM plan_notifications WHERE plan_id=? AND day=? AND slot=?", key)
                    failure = exc
        if failure:
            raise failure
