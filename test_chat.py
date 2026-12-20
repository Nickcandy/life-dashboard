import tempfile
import unittest
from unittest.mock import Mock, patch
from pathlib import Path

from assistant import Assistant
from store import Store, today
from wechat import WeChat
from plan_chat import status_or_match

RAW = '<｜DSML｜calls><｜DSML｜invoke name="read_note">private.md</｜DSML｜invoke></｜DSML｜calls>'


class ChatTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Store(Path(tmp.name)/"test.db", tmp.name)
        self.wx = WeChat(self.store, tmp.name)
        self.wx.state["user_id"] = "owner"
        self.wx.send = Mock()
        self.wx.log = Mock()
        self.plans = self.store.plans
        self.plans.save({"title":"吃药"}, today())

    def test_voice_and_undo(self):
        self.wx._on_message({"message_id":"1","from_user_id":"owner",
                             "item_list":[{"type":3,"voice_item":{"text":"早上吃完药了。"}}]})
        self.assertIn("已打卡", self.wx.send.call_args.args[0])
        self.assertIn("状态未变", self.wx.handle_text("我今天已经吃过药了！"))
        self.assertTrue(self.plans.list(today())[0]["done"])
        self.wx.handle_text("撤销")
        self.assertFalse(self.plans.list(today())[0]["done"])
        self.assertIn("已打卡", self.wx.handle_text("打卡 1"))
        self.assertIn("未打卡", self.wx.handle_text("取消打卡 1"))

    def test_ambiguous(self):
        self.plans.save({"title":"服用痛风药"}, today())
        self.assertIn("编号",self.wx.handle_text("早上吃完药了"))
        self.assertFalse(any(p["done"] for p in self.plans.list(today())))
        self.wx.handle_text("吃完痛风药了")
        self.assertEqual([False, True], [p["done"] for p in self.plans.list(today())])

    def test_non_reports(self):
        for text in ("没吃药","我还没吃完药","昨天吃完药了","吃药了吗？","吃完药了？","提醒我吃药","明天早上吃药","他吃药了"):
            self.assertNotIsInstance(status_or_match(text, self.plans.list(today())), dict, text)

    def test_fitness(self):
        self.plans.save({"title":"健身","target":3}, today())
        self.assertIn("已打卡",self.wx.handle_text("今天健身完成了"))
        self.assertIn("1/3",self.wx.handle_text("今天的打卡任务有哪些？"))

    @patch("ai.chat")
    def test_retry(self, chat):
        chat.side_effect = [{"content":RAW},{"tool_calls":[{"id":"1","function":{"name":"daily_plans","arguments":"{}"}}]}, {"content":"今天还有吃药。"}]
        r = Assistant(self.store).ask("今天的打卡任务", [{"role":"assistant","content":RAW}])
        self.assertEqual(r["tools"],["daily_plans"])
        self.assertNotIn("private.md",str(chat.call_args_list))
        self.assertEqual(r["answer"],"今天还有吃药。")

    @patch("ai.chat", return_value={"content":RAW.replace("｜"," | | ")})
    def test_no_leak(self, chat):
        r = Assistant(self.store).ask("今天的任务")
        self.assertEqual(chat.call_count,2)
        self.assertNotIn("private.md",r["answer"])
