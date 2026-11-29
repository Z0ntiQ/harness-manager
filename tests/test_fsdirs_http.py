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


class TestFsSearch(unittest.TestCase):
    """Поиск по последовательности символов в имени вглубь (30.11.2026)."""

    @classmethod
    def setUpClass(cls):
        cls.root = tempfile.mkdtemp(prefix='htv-fssearch-')
        deep = os.path.join(cls.root, 'deep', 'sub')
        os.makedirs(deep)
        os.makedirs(os.path.join(deep, 'target-dir'))
        os.makedirs(os.path.join(cls.root, 'Deep', 'TARGET'))  # регистр не важен
        os.makedirs(os.path.join(cls.root, '.hidden', 'hidden-target'))
        open(os.path.join(deep, 'target-file.txt'), 'w').write('x')
        open(os.path.join(cls.root, 'target-dir.txt'), 'w').write('x')  # частичное не то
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
        if '?' in path:
            base, q = path.split('?', 1)
            path = base + '?' + urllib.parse.quote(q, safe='=&')
        conn = HTTPConnection('127.0.0.1', self.port, timeout=10)
        conn.request('GET', path)
        r = conn.getresponse()
        body = json.loads(r.read().decode())
        conn.close()
        return r.status, body

    def _names(self, q):
        status, body = self._get('/api/fsdirs?path=' + self.root + '&q=' + q)
        self.assertEqual(status, 200)
        return {o['name'] for o in body['objects']}, body

    def test_pattern_finds_deep_dir(self):
        names, body = self._names('target-dir')
        # подстрока: находит и target-dir, и target-dir.txt
        self.assertEqual(names, {'target-dir', 'target-dir.txt'})
        obj = [o for o in body['objects'] if o['name'] == 'target-dir'][0]
        self.assertEqual(obj['type'], 'dir')
        self.assertTrue(obj['path'].endswith('deep/sub/target-dir'))

    def test_exact_file_found(self):
        names, _ = self._names('target-file.txt')
        self.assertEqual(names, {'target-file.txt'})

    def test_pattern_matches_partial(self):
        # правка пользователя 30.11.2026: шаблон = часть имени;
        # 'target' даёт всё, где эта последовательность есть в имени
        names, _ = self._names('target')
        self.assertEqual(names, {'TARGET', 'target-dir', 'target-dir.txt',
                                 'target-file.txt'})

    def test_hidden_dirs_not_walked(self):
        # скрытые каталоги вне обхода: hidden-target лежит в .hidden — не найдётся,
        # но сам .hidden как каталог тоже не отдаётся
        names, _ = self._names('hidden-target')
        self.assertEqual(names, set())

    def test_empty_q_is_plain_listing(self):
        status, body = self._get('/api/fsdirs?path=' + self.root)
        self.assertEqual(status, 200)
        self.assertIn('dirs', body)
        self.assertNotIn('objects', body)


if __name__ == '__main__':
    unittest.main()
