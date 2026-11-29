import threading
import time


class UiBroker:
    def __init__(self):
        self._lock = threading.Lock()
        self._cmd = None
        self._cmd_time = None
        self._state = None

    def put(self, cmd):
        with self._lock:
            self._cmd = cmd
            self._cmd_time = time.monotonic()

    def take(self, now):
        with self._lock:
            if self._cmd is None:
                return None
            if self._cmd_time is not None and (now - self._cmd_time) > 5.0:
                self._cmd = None
                self._cmd_time = None
                return None
            cmd = self._cmd
            self._cmd = None
            self._cmd_time = None
            return cmd

    def set_state(self, state):
        with self._lock:
            self._state = state

    def get_state(self):
        with self._lock:
            if self._state is None:
                return {}
            state_copy = dict(self._state)
            state_copy["reported_at"] = time.time()
            return state_copy