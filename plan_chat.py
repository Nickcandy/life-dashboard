"""Conservative matching of explicit, same-day completion reports in WeChat."""
import re


def status_or_match(text, rows):
    """Return a reply, a unique plan to mark, or None for the normal chat flow."""
    s = re.sub(r"[\s，,。！!]", "", text)
    active = [p for p in rows if p["active"]]
    if not active:
        return None
    if re.fullmatch(r"(?:我)?(?:今天|今日)?(?:的)?(?:每日计划|打卡任务|打卡|计划打卡)(?:还有哪些|有哪些|情况|进度|完成了吗|怎么样了)?[?？]?", s):
        return listing(active)
    prefix = r"(?:我)?(?:今天|今日)?(早上|上午|早晨|中午|下午|晚上|今晚)?(?:我)?(?:已经|刚刚|刚)?"
    drug = re.fullmatch(prefix + r"(?:把)?(?:(?:吃|服用|服)(?:完了?|过了?|了)?(痛风药|药)(?:了)?|(痛风药|药)(?:已经)?(?:吃|服用)(?:完了?|过了?|了))", s)
    if "药" in s and re.search(r"没|未|忘|不确定|记不清|吗|[?？]", s) and "提醒" not in s:
        return "未修改打卡记录。以下仅为记录状态。\n" + listing(active)
    if drug and re.search(r"完|过|了", s):
        specific = (drug[2] or drug[3]) == "痛风药"
        matches = [p for p in active if "药" in p["title"] and (not specific or "痛风" in p["title"])]
        if len(matches) == 1:
            title = matches[0]["title"]
            if not re.fullmatch(r"(?:早上|早晨|晚上|早|晚)?(?:吃|服用|服)?(?:痛风)?药", title) or ("痛风" in title) != specific:
                return "请确认具体打卡项目。\n" + listing(matches)
            if (drug[1] in ("早上","早晨","上午") and title.startswith("晚")) or (
                    drug[1] in ("晚上","今晚") and title.startswith("早")):
                return "请核对时段。\n" + listing(matches)
    else:
        matches = [p for p in active if "药" not in p["title"] and re.fullmatch(
            prefix + re.escape(p["title"]) + r"(?:完成了?|完了|打卡了?|过了|了)", s)]
    if len(matches) == 1:
        return matches[0]
    if matches:
        return "有多个可能的项目，请按编号选择。\n" + listing(matches)
    if re.fullmatch(r"(?:我)?(?:今天|今日)?(?:早上|晚上)?(?:吃药|吃痛风药|药吃|痛风药吃|打卡)(?:了|完了|过了)?(?:吗|没|没有)?[？?]?", s):
        return listing(active)
    return None


def listing(rows):
    lines = ["每日计划"]
    for p in rows:
        progress = f" 本周{len(p['dates'])}/{p['target']}" if p["target"] else ""
        lines.append(f"{'✓' if p['done'] else '○'} {p['id']} {p['title']}{progress}")
    return "\n".join(lines + ["回复「打卡 编号」或「取消打卡 编号」"])
