#!/usr/bin/env python3
"""Tests for GET /api/fsdirs — список подпапок для встроенного выбора папки."""
import json
import os
import tempfile
import threading
import unittest
import urllib.parse
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer


def _make_server(port=0):
    import serve
    return ThreadingHTTPServer(('127.0.0.1', port), serve.H)


class TestFsDirs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = tempfile.mkdtemp(prefix='htv-fsdirs-')
        for name in ('beta', 'alpha', '.hidden'):
            os.makedirs(os.path.join(cls.root, name))
        open(os.path.join(cls.root, 'file.txt'), 'w').write('x')
        os.makedirs(os.path.join(cls.root, 'beta', 'inner'))
        cls.server = _make_server()
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.port = cls.server.server_address[1]

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        import shutil
        shutil.rmtree(cls.root, ignore_errors=True)

    def _get(self, path):
        # путь в query кодируем: query-line по стандарту ASCII
        if '?' in path:
            base, q = path.split('?', 1)
            key, _, val = q.partition('=')
            path = base + '?' + key + '=' + urllib.parse.quote(val)
        conn = HTTPConnection('127.0.0.1', self.port, timeout=5)
        conn.request('GET', path)
        resp = conn.getresponse()
        body = json.loads(resp.read().decode())
        conn.close()
        return resp.status, body

    def test_lists_dirs_sorted_skips_hidden_and_files(self):
        status, body = self._get('/api/fsdirs?path=' + self.root)
        self.assertEqual(status, 200)
        self.assertEqual([d['name'] for d in body['dirs']], ['alpha', 'beta'])
        self.assertTrue(all(os.path.isabs(d['path']) for d in body['dirs']))

    def test_parent_for_nested_path(self):
        status, body = self._get('/api/fsdirs?path=' + os.path.join(self.root, 'beta'))
        self.assertEqual(status, 200)
        self.assertEqual(os.path.realpath(body['parent']), os.path.realpath(self.root))

    def test_missing_path_is_error(self):
        status, body = self._get('/api/fsdirs?path=' + os.path.join(self.root, 'нет-такой'))
        self.assertEqual(status, 400)
        self.assertIn('error', body)

    def test_file_path_is_error(self):
        status, body = self._get('/api/fsdirs?path=' + os.path.join(self.root, 'file.txt'))
        self.assertEqual(status, 400)
        self.assertIn('error', body)

    def test_no_path_defaults_to_home(self):
        status, body = self._get('/api/fsdirs')
        self.assertEqual(status, 200)
        self.assertEqual(body['path'], os.path.realpath(os.path.expanduser('~')))


if __name__ == '__main__':
    unittest.main()
