#!/usr/bin/env python3
"""Tests for /api/excludes — убрать объект из списка без удаления с диска
(запрос пользователя 30.11.2026): папка убирается целиком, с поддеревом."""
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


class TestExcludes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = tempfile.mkdtemp(prefix='htv-excl-')
        # структура: keep/a.md, gone/b.md, gone/deep/c.md — .md контентное
        # расширение, иначе файл вне контентных каталогов не попадает в дерево
        # в не-full режиме (существующая политика build_tree)
        for d in ('keep', 'gone/deep'):
            os.makedirs(os.path.join(cls.root, d))
        for f in ('keep/a.md', 'gone/b.md', 'gone/deep/c.md'):
            open(os.path.join(cls.root, f), 'w').write('x')
        # сервер со своим реестром/исключениями в этой папке
        import serve
        from harness_registry import HarnessRegistry
        from exclude_store import ExcludeStore
        cls._old_h = serve._harnesses
        cls._old_x = serve._excludes
        serve._harnesses = HarnessRegistry(os.path.join(cls.root, 'h.json'), cls.root)
        serve._excludes = ExcludeStore(os.path.join(cls.root, 'x.json'))
        cls.server = _make_server()
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.port = cls.server.server_address[1]

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        import serve
        serve._harnesses = cls._old_h
        serve._excludes = cls._old_x
        import shutil
        shutil.rmtree(cls.root, ignore_errors=True)

    def _req(self, method, path, body=None):
        conn = HTTPConnection('127.0.0.1', self.port, timeout=10)
        headers = {'Content-Type': 'application/json'} if body is not None else {}
        conn.request(method, path, json.dumps(body) if body is not None else None, headers)
        r = conn.getresponse()
        data = json.loads(r.read().decode())
        conn.close()
        return r.status, data

    def _tree_names(self):
        status, body = self._req('GET', '/api/tree')
        self.assertEqual(status, 200)
        return {c['name'] for c in body['children']}

    def test_tree_shows_all_before(self):
        self.assertTrue({'gone', 'keep'} <= self._tree_names())

    def test_add_removes_whole_subtree(self):
        status, body = self._req('POST', '/api/excludes/add', {'h': 'default', 'path': 'gone'})
        self.assertEqual(status, 200)
        self.assertTrue(body['ok'])
        # gone исчез целиком, с поддеревом gone/deep/c.md; keep остался
        names = self._tree_names()
        self.assertNotIn('gone', names)
        self.assertIn('keep', names)
        # файл на диске не тронут
        self.assertTrue(os.path.exists(os.path.join(self.root, 'gone', 'b.md')))
        self._req('POST', '/api/excludes/clear', {'h': 'default'})

    def test_add_file_only(self):
        status, _ = self._req('POST', '/api/excludes/add', {'h': 'default', 'path': 'keep/a.md'})
        self.assertEqual(status, 200)
        # keep становится пустой — пустая ветвь вне дерева (существующее
        # поведение build_tree), поэтому исчезает и она
        names = self._tree_names()
        self.assertNotIn('keep', names)
        self.assertIn('gone', names)
        self._req('POST', '/api/excludes/clear', {'h': 'default'})

    def test_remove_returns(self):
        self._req('POST', '/api/excludes/add', {'h': 'default', 'path': 'gone'})
        status, body = self._req('POST', '/api/excludes/remove', {'h': 'default', 'path': 'gone'})
        self.assertEqual(status, 200)
        self.assertTrue({'gone', 'keep'} <= self._tree_names())

    def test_state_report_contains_excludes(self):
        self._req('POST', '/api/excludes/add', {'h': 'default', 'path': 'gone/deep'})
        status, body = self._req('GET', '/api/ui/state')
        self.assertEqual(status, 200)
        self.assertEqual(body['excludes'], {'default': ['gone/deep']})
        self._req('POST', '/api/excludes/clear', {'h': 'default'})

    def test_root_excludes_whole_harness(self):
        # пустой путь = корень: дерево харнеса пустеет целиком (30.11.2026)
        status, body = self._req('POST', '/api/excludes/add', {'h': 'default', 'path': ''})
        self.assertEqual(status, 200)
        _, body = self._req('GET', '/api/tree')
        self.assertEqual(body['children'], [])
        _, body = self._req('GET', '/api/ui/state')
        self.assertEqual(body['excludes'], {'default': ['.']})
        status, _ = self._req('POST', '/api/excludes/remove', {'h': 'default', 'path': '.'})
        self.assertEqual(status, 200)
        self.assertTrue({'gone', 'keep'} <= self._tree_names())

    def test_absolute_path_inside_root(self):
        # UI шлёт абсолютный path узла — сервер переводит в относительный
        # (найдено пользователем 30.11.2026: ✕ в панели ничего не убирал)
        status, _ = self._req('POST', '/api/excludes/add',
                              {'h': 'default', 'path': os.path.join(self.root, 'gone')})
        self.assertEqual(status, 200)
        self.assertNotIn('gone', self._tree_names())
        _, body = self._req('GET', '/api/ui/state')
        self.assertEqual(body['excludes'], {'default': ['gone']})
        status, _ = self._req('POST', '/api/excludes/remove',
                              {'h': 'default', 'path': os.path.join(self.root, 'gone')})
        self.assertEqual(status, 200)
        self.assertIn('gone', self._tree_names())

    def test_absolute_root_path_excludes_whole_harness(self):
        status, _ = self._req('POST', '/api/excludes/add',
                              {'h': 'default', 'path': self.root})
        self.assertEqual(status, 200)
        _, body = self._req('GET', '/api/tree')
        self.assertEqual(body['children'], [])
        self._req('POST', '/api/excludes/clear', {'h': 'default'})

    def test_bad_paths_rejected(self):
        for bad in ('..', '../x', '/etc/hosts'):
            status, body = self._req('POST', '/api/excludes/add', {'h': 'default', 'path': bad})
            self.assertEqual(status, 400, bad)
        status, _ = self._req('POST', '/api/excludes/add', {'h': 'nosuch', 'path': 'gone'})
        self.assertEqual(status, 400)

    def test_clear_empty_is_400(self):
        status, _ = self._req('POST', '/api/excludes/clear', {'h': 'default'})
        self.assertEqual(status, 400)


if __name__ == '__main__':
    unittest.main()