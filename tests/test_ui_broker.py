import time
import unittest
from ui_state import UiBroker


class TestUiBroker(unittest.TestCase):
    def test_put_take_roundtrip(self):
        broker = UiBroker()
        broker.put({"cmd": "navigate", "path": "/a/b", "arg": "x"})
        taken = broker.take(time.monotonic())
        self.assertEqual(taken, {"cmd": "navigate", "path": "/a/b", "arg": "x"})
        self.assertIsNone(broker.take(time.monotonic()))

    def test_second_put_replaces_pending(self):
        broker = UiBroker()
        broker.put({"cmd": "first", "path": None, "arg": None})
        broker.put({"cmd": "second", "path": "/p", "arg": "y"})
        taken = broker.take(time.monotonic())
        self.assertEqual(taken, {"cmd": "second", "path": "/p", "arg": "y"})
        self.assertIsNone(broker.take(time.monotonic()))

    def test_take_after_ttl_returns_none_and_clears(self):
        broker = UiBroker()
        broker.put({"cmd": "expire", "path": "/p", "arg": None})
        expired_now = time.monotonic() + 5.1
        self.assertIsNone(broker.take(expired_now))
        fresh_now = time.monotonic()
        self.assertIsNone(broker.take(fresh_now))

    def test_get_state_empty_before_any_set(self):
        broker = UiBroker()
        self.assertEqual(broker.get_state(), {})

    def test_set_state_adds_reported_at(self):
        broker = UiBroker()
        broker.set_state({"status": "ok", "count": 5})
        state = broker.get_state()
        self.assertEqual(state["status"], "ok")
        self.assertEqual(state["count"], 5)
        self.assertIn("reported_at", state)
        self.assertIsInstance(state["reported_at"], float)


if __name__ == "__main__":
    unittest.main()