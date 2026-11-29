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

    def test_second_put_queues_after_first_fifo(self):
        # FIFO с 29.11.2026: вторая команда не затирает первую —
        # single-slot терял команды, матрица переходов давала ложные FAIL
        broker = UiBroker()
        broker.put({"cmd": "first", "path": None, "arg": None})
        broker.put({"cmd": "second", "path": "/p", "arg": "y"})
        now = time.monotonic()
        self.assertEqual(broker.take(now), {"cmd": "first", "path": None, "arg": None})
        self.assertEqual(broker.take(now), {"cmd": "second", "path": "/p", "arg": "y"})
        self.assertIsNone(broker.take(now))

    def test_take_after_ttl_returns_none_and_clears(self):
        broker = UiBroker()
        broker.put({"cmd": "expire", "path": "/p", "arg": None})
        expired_now = time.monotonic() + 5.1
        self.assertIsNone(broker.take(expired_now))
        fresh_now = time.monotonic()
        self.assertIsNone(broker.take(fresh_now))

    def test_expired_head_dropped_next_fresh_returned(self):
        broker = UiBroker()
        broker.put({"cmd": "stale", "path": None, "arg": None})
        broker.put({"cmd": "fresh", "path": None, "arg": None})
        now = time.monotonic()
        # head помечен просроченным (5.1 с назад), вторая команда свежая —
        # head гасится, свежая отдаётся
        broker._queue[0] = (broker._queue[0][0], now - 5.1)
        self.assertEqual(broker.take(now), {"cmd": "fresh", "path": None, "arg": None})

    def test_queue_capped_at_max(self):
        from ui_state import QUEUE_MAX
        broker = UiBroker()
        for i in range(QUEUE_MAX + 5):
            broker.put({"cmd": str(i), "path": None, "arg": None})
        self.assertEqual(broker.pending(), QUEUE_MAX)
        now = time.monotonic()
        # старейшие выпали, head — самая свежая из оставшихся
        self.assertEqual(broker.take(now), {"cmd": str(5), "path": None, "arg": None})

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