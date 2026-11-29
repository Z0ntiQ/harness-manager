import threading
import time
from collections import deque

# FIFO-очередь команд моста (замена single-slot от 29.11: single-slot терял
# команду при put до выборки — наблюдались «пропавшие» переходы в матрице).
QUEUE_MAX = 20
CMD_TTL = 5.0


class UiBroker:
    def __init__(self):
        self._lock = threading.Lock()
        self._queue = deque()  # (cmd, monotonic_time)
        self._state = None

    def put(self, cmd):
        with self._lock:
            self._queue.append((cmd, time.monotonic()))
            while len(self._queue) > QUEUE_MAX:
                self._queue.popleft()

    def take(self, now):
        with self._lock:
            while self._queue:
                cmd, ts = self._queue[0]
                if (now - ts) > CMD_TTL:
                    self._queue.popleft()  # просроченная команда не исполняется
                    continue
                self._queue.popleft()
                return cmd
            return None

    def pending(self):
        with self._lock:
            return len(self._queue)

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
