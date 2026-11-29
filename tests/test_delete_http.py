#!/usr/bin/env python3
"""Tests for POST /api/delete. Файлы удаляются; папка — только пустая; вне корня — отказ."""
import json
import os
import shutil
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer


class _FakeReg:
    def __init__(self, root):
        self._root = root

    def root_for(self, hid):
        return self._root if hid == 'default' else None


class TestDeleteApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import serve
        cls.tmp = os.path.realpath(tempfile.mkdtemp(prefix='htv-del-'))  # macOS: /var -> /private/var
        open(os.path.join(cls.tmp, 'a.txt'), 'w').write('a')
        open(os.path.join(cls.tmp, 'b.txt'), 'w').write('b')
        os.makedirs(os.path.join(cls.tmp, 'empty'))
        os.makedirs(os.path.join(cls.tmp, 'full'))
        open(os.path.join(cls.tmp, 'full', 'c.txt'), 'w').write('c')
        cls._orig = serve._harnesses
        serve._harnesses = _FakeReg(cls.tmp)
        cls._orig_trash = serve.TRASH
        cls.trash = tempfile.mkdtemp(prefix='htv-trash-')
        serve.TRASH = cls.trash
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), serve.H)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        import serve
        serve._harnesses = cls._orig
        serve.TRASH = cls._orig_trash
        shutil.rmtree(cls.trash, ignore_errors=True)
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=1)
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def _post(self, path, body):
        c = HTTPConnection('127.0.0.1', self.port, timeout=2)
        try:
            c.request('POST', path, json.dumps(body), {'Content-Type': 'application/json'})
            resp = c.getresponse()
            return resp.status, json.loads(resp.read())
        finally:
            c.close()

    def test_delete_files_and_empty_dir(self):
        status, body = self._post('/api/delete', {'paths': ['a.txt', 'empty']})
        self.assertEqual(status, 200)
        self.assertEqual(sorted(body['deleted']), ['a.txt', 'empty'])
        self.assertEqual(body.get('errors', []), [])
        self.assertFalse(os.path.exists(os.path.join(self.tmp, 'a.txt')))
        self.assertFalse(os.path.exists(os.path.join(self.tmp, 'empty')))
        # удалённое живёт в корзине — восстановимо
        self.assertTrue(os.path.isfile(os.path.join(self.trash, 'a.txt')))
        self.assertTrue(os.path.isdir(os.path.join(self.trash, 'empty')))

    def test_nonempty_dir_rejected(self):
        status, body = self._post('/api/delete', {'paths': ['full']})
        self.assertEqual(status, 200)
        self.assertEqual(body['deleted'], [])
        self.assertEqual(body['errors'][0]['path'], 'full')
        self.assertIn('не пуста', body['errors'][0]['error'])
        self.assertTrue(os.path.isdir(os.path.join(self.tmp, 'full')))

    def test_escape_root_rejected(self):
        status, body = self._post('/api/delete', {'paths': ['../outside.txt']})
        self.assertEqual(status, 200)
        self.assertEqual(body['deleted'], [])
        self.assertIn('вне корня', body['errors'][0]['error'])

    def test_missing_path_reported(self):
        status, body = self._post('/api/delete', {'paths': ['нет-такого']})
        self.assertEqual(status, 200)
        self.assertIn('нет-такого', [e['path'] for e in body['errors']])

    def test_bad_payload_400(self):
        status, body = self._post('/api/delete', {'paths': 'not-a-list'})
        self.assertEqual(status, 400)

    def test_delete_cmds_in_whitelist(self):
        for cmd in ('mark', 'unmark_all', 'del', 'del_yes', 'del_no'):
            status, body = self._post('/api/ui', {'cmd': cmd, 'path': 'b.txt', 'arg': 'on'})
            self.assertEqual(status, 200, cmd)
            self.assertTrue(body.get('accepted'), cmd)


if __name__ == '__main__':
    unittest.main()
