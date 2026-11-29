#!/usr/bin/env python3
"""Tests for /api/ui HTTP endpoints. Expected to fail (red) until implementation lands."""
import json
import threading
import time
import unittest
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

try:
    from ui_state import UiBroker
except ImportError:
    UiBroker = None  # type: ignore


def _make_server(broker, port=0):
    """Реальный handler из serve.py на эфемерном порту; broker — изолированный."""
    import serve
    serve._ui = broker
    return ThreadingHTTPServer(('127.0.0.1', port), serve.H)


class TestUiHttpEndpoints(unittest.TestCase):
    server: ThreadingHTTPServer
    thread: threading.Thread
    base_url: str
    port: int

    @classmethod
    def setUpClass(cls):
        broker = UiBroker() if UiBroker else object()  # real broker or dummy
        cls.server = _make_server(broker, port=0)
        cls.port = cls.server.server_address[1]
        cls.base_url = f'http://127.0.0.1:{cls.port}'
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        # Wait for server to be ready
        for _ in range(50):
            c = HTTPConnection('127.0.0.1', cls.port, timeout=0.5)
            try:
                c.request('GET', '/')
                c.getresponse()
                c.close()
                break
            except ConnectionRefusedError:
                c.close()
                time.sleep(0.02)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=1)

    def _post_json(self, path, body):
        c = HTTPConnection('127.0.0.1', self.port, timeout=2)
        try:
            c.request('POST', path, json.dumps(body), {'Content-Type': 'application/json'})
            resp = c.getresponse()
            data = resp.read().decode('utf-8')
            return resp.status, json.loads(data) if data else {}
        finally:
            c.close()

    def _get(self, path):
        c = HTTPConnection('127.0.0.1', self.port, timeout=2)
        try:
            c.request('GET', path)
            resp = c.getresponse()
            data = resp.read().decode('utf-8')
            return resp.status, json.loads(data) if data else {}
        finally:
            c.close()

    def _options(self, path):
        c = HTTPConnection('127.0.0.1', self.port, timeout=2)
        try:
            c.request('OPTIONS', path, headers={
                'Access-Control-Request-Method': 'POST',
                'Access-Control-Request-Headers': 'Content-Type'
            })
            resp = c.getresponse()
            return resp.status, dict(resp.getheaders())
        finally:
            c.close()

    def test_reload_cmd_accepted(self):
        """reload is in the whitelist: 200 accepted, queue delivers it."""
        status, body = self._post_json('/api/ui', {'cmd': 'reload'})
        self.assertEqual(status, 200)
        self.assertTrue(body.get('accepted'))
        status, body = self._get('/api/ui/next')
        self.assertEqual(body.get('cmd'), 'reload')

    def test_new_control_cmds_accepted(self):
        """Мост-дополнение: filter/edit/content/save/revert/tree_reload/section в whitelist."""
        cases = [
            {'cmd': 'filter', 'arg': 'README'},
            {'cmd': 'edit', 'arg': 'on'},
            {'cmd': 'content', 'arg': 'текст'},
            {'cmd': 'save'},
            {'cmd': 'revert'},
            {'cmd': 'tree_reload'},
            {'cmd': 'section', 'arg': 'default'},
            {'cmd': 'add_harness', 'arg': '/tmp/some-dir'},
            {'cmd': 'add_harness'},
            {'cmd': 'add_close'},
            {'cmd': 'add_path', 'arg': '/tmp/some-dir'},
            {'cmd': 'add_up'},
            {'cmd': 'add_submit'},
            {'cmd': 'pos', 'arg': '100,100'},
            {'cmd': 'pos', 'arg': 'auto'},
            {'cmd': 'size', 'arg': '900,600'},
            {'cmd': 'treew', 'arg': '400'},
        ]
        for payload in cases:
            status, body = self._post_json('/api/ui', payload)
            self.assertEqual(status, 200, payload)
            self.assertTrue(body.get('accepted'), payload)
            status, got = self._get('/api/ui/next')
            self.assertEqual(got.get('cmd'), payload['cmd'], payload)

    def test_state_passes_control_fields(self):
        """Репорт проходит поля наблюдения элементов 11-15 без изменений."""
        payload = {'open': True, 'filter': 'README', 'edit': True, 'dirty': True,
                   'sections_collapsed': ['default'], 'harnessIds': ['default'],
                   'pos': {'x': 120, 'y': 80}, 'size': {'w': 900, 'h': 600},
                   'add_open': True, 'add_path': '/tmp/x', 'add_err': 'нет',
                   'server_err': False, 'tree_w': 350}
        status, _ = self._post_json('/api/ui/state', payload)
        self.assertEqual(status, 200)
        status, got = self._get('/api/ui/state')
        self.assertEqual(got.get('filter'), 'README')
        self.assertTrue(got.get('edit'))
        self.assertTrue(got.get('dirty'))
        self.assertEqual(got.get('sections_collapsed'), ['default'])
        self.assertEqual(got.get('pos'), {'x': 120, 'y': 80})
        self.assertEqual(got.get('size'), {'w': 900, 'h': 600})
        self.assertTrue(got.get('add_open'))
        self.assertEqual(got.get('add_path'), '/tmp/x')
        self.assertEqual(got.get('tree_w'), 350)

    def test_post_command_then_next_returns_it(self):
        """POST /api/ui with valid cmd -> 200 accepted; GET /api/ui/next returns the command."""
        # Valid command
        status, body = self._post_json('/api/ui', {'cmd': 'open', 'path': '/a/b', 'arg': 'x'})
        self.assertEqual(status, 200)
        self.assertTrue(body.get('accepted'))

        # Next should return the command
        status, body = self._get('/api/ui/next')
        self.assertEqual(status, 200)
        self.assertEqual(body.get('cmd'), 'open')
        self.assertEqual(body.get('path'), '/a/b')
        self.assertEqual(body.get('arg'), 'x')

    def test_unknown_cmd_400_and_queue_untouched(self):
        """Unknown cmd -> 400 error, queue not touched."""
        # First, add a valid command to the queue
        self._post_json('/api/ui', {'cmd': 'open', 'path': '/a/b'})

        # Now send unknown cmd
        status, body = self._post_json('/api/ui', {'cmd': 'invalid_cmd', 'path': '/x'})
        self.assertEqual(status, 400)
        self.assertEqual(body.get('error'), 'unknown_cmd')

        # Queue should still have the original command
        status, body = self._get('/api/ui/next')
        self.assertEqual(status, 200)
        self.assertEqual(body.get('cmd'), 'open')

    def test_non_json_body_400(self):
        """Non-JSON body -> 400."""
        c = HTTPConnection('127.0.0.1', self.port, timeout=2)
        try:
            c.request('POST', '/api/ui', 'not json', {'Content-Type': 'application/json'})
            resp = c.getresponse()
            self.assertEqual(resp.status, 400)
        finally:
            c.close()

    def test_state_post_then_get_has_reported_at(self):
        """POST /api/ui/state stores state; GET returns it with reported_at."""
        state = {'files': ['a.py'], 'selection': 'a.py'}
        status, body = self._post_json('/api/ui/state', state)
        self.assertEqual(status, 200)

        status, body = self._get('/api/ui/state')
        self.assertEqual(status, 200)
        self.assertEqual(body.get('files'), ['a.py'])
        self.assertEqual(body.get('selection'), 'a.py')
        self.assertIn('reported_at', body)
        self.assertIsInstance(body['reported_at'], (int, float))

    def test_options_preflight_allows_content_type(self):
        """OPTIONS /api/ui returns CORS headers with Content-Type allowed."""
        status, headers = self._options('/api/ui')
        self.assertEqual(status, 204)
        self.assertEqual(headers.get('Access-Control-Allow-Origin'), '*')
        allow_methods = headers.get('Access-Control-Allow-Methods', '')
        self.assertIn('POST', allow_methods)
        allow_headers = headers.get('Access-Control-Allow-Headers', '')
        self.assertIn('Content-Type', allow_headers)


if __name__ == '__main__':
    unittest.main(verbosity=2)