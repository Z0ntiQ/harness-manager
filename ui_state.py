import os
import threading
import time
from collections import deque

# FIFO-очередь команд моста (замена single-slot от 29.11: single-slot терял
# команду при put до выборки — наблюдались «пропавшие» переходы в матрице).
QUEUE_MAX = 20
CMD_TTL = 5.0


def _log(ev, cmd):
    """Мостовой лог для отладки «пропавших» команд: путь в HTV_BRIDGE_LOG."""
    p = os.environ.get("HTV_BRIDGE_LOG")
    if not p:
        return
    try:
        with open(p, "a") as f:
            f.write("%.3f %s %s\n" % (time.time(), ev, cmd))
    except OSError:
        pass


class UiBroker:
    def __init__(self):
        self._lock = threading.Lock()
        self._queue = deque()  # (cmd, monotonic_time)
        self._state = None

    def put(self, cmd):
        with self._lock:
            self._queue.append((cmd, time.monotonic()))
            while len(self._queue) > QUEUE_MAX:
                dropped = self._queue.popleft()
                _log("drop_overflow", dropped[0])
            _log("put", cmd)

    def take(self, now):
        with self._lock:
            while self._queue:
                cmd, ts = self._queue[0]
                if (now - ts) > CMD_TTL:
                    self._queue.popleft()  # просроченная команда не исполняется
                    _log("drop_ttl", cmd)
                    continue
                self._queue.popleft()
                _log("take", cmd)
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
