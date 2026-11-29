#!/usr/bin/env python3
"""Реестр харнесов и мультикорневые маршруты: /api/harnesses*, h-параметр.
Создан red до реализации (TDD, 30.11.2026)."""
import json
import os
import tempfile
import threading
import time
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer

from harness_registry import HarnessRegistry


def _mk_harness(tmp, name, files=('README.md',)):
    """Папка, похожая на харнес: каталог с md-файлами."""
    d = os.path.join(tmp, name)
    os.makedirs(d, exist_ok=True)
    for fn in files:
        with open(os.path.join(d, fn), 'w', encoding='utf-8') as f:
            f.write(f'# {name}/{fn}\n')
    return d


class TestRegistry(unittest.TestCase):
    def setUp(self):
        self.tmp = os.path.realpath(tempfile.mkdtemp())
        self.default = _mk_harness(self.tmp, 'main')
        self.store = os.path.join(self.tmp, 'harnesses.json')
        self.reg = HarnessRegistry(self.store, self.default)

    def test_default_always_present_builtin(self):
        items = self.reg.list()
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['id'], 'default')
        self.assertTrue(items[0]['builtin'])
        self.assertEqual(items[0]['path'], self.default)

    def test_add_valid_dir_returns_entry(self):
        other = _mk_harness(self.tmp, 'second')
        entry, err = self.reg.add(other)
        self.assertIsNone(err)
        self.assertEqual(entry['name'], 'second')
        self.assertEqual(entry['path'], os.path.realpath(other))
        self.assertFalse(entry['builtin'])
        self.assertNotEqual(entry['id'], 'default')

    def test_add_missing_path_rejected(self):
        entry, err = self.reg.add(os.path.join(self.tmp, 'нет-такой'))
        self.assertIsNone(entry)
        self.assertIn('не найден', err)

    def test_add_file_not_dir_rejected(self):
        f = os.path.join(self.tmp, 'main', 'README.md')
        entry, err = self.reg.add(f)
        self.assertIsNone(entry)
        self.assertIn('каталог', err)

    def test_add_duplicate_realpath_rejected(self):
        _mk_harness(self.tmp, 'dup')
        self.reg.add(os.path.join(self.tmp, 'dup'))
        entry, err = self.reg.add(os.path.join(self.tmp, 'dup'))
        self.assertIsNone(entry)
        self.assertIn('уже', err)

    def test_add_default_root_rejected_as_duplicate(self):
        entry, err = self.reg.add(self.default)
        self.assertIsNone(entry)
        self.assertIn('уже', err)

    def test_remove_added_ok_remove_builtin_rejected(self):
        other = _mk_harness(self.tmp, 'temp')
        entry, _ = self.reg.add(other)
        ok, err = self.reg.remove(entry['id'])
        self.assertTrue(ok)
        self.assertIsNone(err)
        self.assertEqual([i['id'] for i in self.reg.list()], ['default'])
        ok, err = self.reg.remove('default')
        self.assertFalse(ok)
        self.assertIn('нельзя', err)

    def test_root_for_known_and_unknown(self):
        other = _mk_harness(self.tmp, 'routed')
        entry, _ = self.reg.add(other)
        self.assertEqual(self.reg.root_for(entry['id']), os.path.realpath(other))
        self.assertEqual(self.reg.root_for('default'), self.default)
        self.assertIsNone(self.reg.root_for('нет-такого'))

    def test_same_path_same_id_stable(self):
        other = _mk_harness(self.tmp, 'stable')
        e1, _ = self.reg.add(other)
        self.reg.remove(e1['id'])
        e2, _ = self.reg.add(other)
        self.assertEqual(e1['id'], e2['id'])

    def test_persistence_across_instances(self):
        other = _mk_harness(self.tmp, 'kept')
        self.reg.add(other)
        reg2 = HarnessRegistry(self.store, self.default)
        items = reg2.list()
        self.assertEqual(len(items), 2)
        self.assertIn('kept', [i['name'] for i in items])


# ---- HTTP: реальный handler serve.H на временном реестре ----

class TestHarnessHttp(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import serve
        cls.tmp = os.path.realpath(tempfile.mkdtemp())
        cls.main = _mk_harness(cls.tmp, 'main')
        cls.second = _mk_harness(cls.tmp, 'second', files=('NOTE.md',))
        cls.serve = serve
        cls._saved = (serve._harnesses, serve._ui)
        from ui_state import UiBroker
        serve._harnesses = HarnessRegistry(
            os.path.join(cls.tmp, 'harnesses.json'), cls.main)
        serve._ui = UiBroker()
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), serve.H)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(
            target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        for _ in range(50):
            c = HTTPConnection('127.0.0.1', cls.port, timeout=0.5)
            try:
                c.request('GET', '/api/harnesses')
                c.getresponse()
                c.close()
                break
            except ConnectionRefusedError:
                c.close()
                time.sleep(0.02)

    @classmethod
    def tearDownClass(cls):
        cls.serve._harnesses, cls.serve._ui = cls._saved
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=1)

    def setUp(self):
        # свежий реестр на тест: тесты не наследуют добавленные корни
        self.serve._harnesses = HarnessRegistry(
            os.path.join(self.tmp, f'reg-{self.id().split(".")[-1]}.json'),
            self.main)

    def _get(self, path):
        c = HTTPConnection('127.0.0.1', self.port, timeout=2)
        try:
            c.request('GET', path)
            r = c.getresponse()
            data = r.read().decode('utf-8')
            return r.status, json.loads(data) if data else {}
        finally:
            c.close()

    def _post(self, path, body):
        c = HTTPConnection('127.0.0.1', self.port, timeout=2)
        try:
            c.request('POST', path, json.dumps(body),
                      {'Content-Type': 'application/json'})
            r = c.getresponse()
            data = r.read().decode('utf-8')
            return r.status, json.loads(data) if data else {}
        finally:
            c.close()

    def test_list_default_only_initially(self):
        status, body = self._get('/api/harnesses')
        self.assertEqual(status, 200)
        self.assertEqual([h['id'] for h in body['harnesses']], ['default'])

    def test_add_then_tree_for_new_root(self):
        status, body = self._post('/api/harnesses/add', {'path': self.second})
        self.assertEqual(status, 200)
        hid = body['harness']['id']
        status, body = self._get('/api/tree?h=' + hid)
        self.assertEqual(status, 200)
        self.assertEqual(body['root'], 'second')
        self.assertEqual(body['children'][0]['name'], 'NOTE.md')
        # корень по умолчанию не изменился
        status, body = self._get('/api/tree')
        self.assertEqual(body['root'], 'main')

    def test_add_bad_path_400_duplicate_409(self):
        status, _ = self._post('/api/harnesses/add',
                               {'path': '/нет/такой/папки'})
        self.assertEqual(status, 400)
        status, _ = self._post('/api/harnesses/add', {'path': self.main})
        self.assertEqual(status, 409)

    def test_pick_mode_uses_injected_dialog(self):
        saved = self.serve.pick_folder
        self.serve.pick_folder = lambda: self.second + os.sep
        try:
            status, body = self._post('/api/harnesses/add', {'pick': True})
        finally:
            self.serve.pick_folder = saved
        self.assertEqual(status, 200)
        self.assertEqual(body['harness']['name'], 'second')

    def test_pick_cancelled_200_flag(self):
        saved = self.serve.pick_folder
        self.serve.pick_folder = lambda: None
        try:
            status, body = self._post('/api/harnesses/add', {'pick': True})
        finally:
            self.serve.pick_folder = saved
        self.assertEqual(status, 200)
        self.assertTrue(body.get('cancelled'))

    def test_file_and_save_scoped_by_h(self):
        status, body = self._post('/api/harnesses/add', {'path': self.second})
        hid = body['harness']['id']
        status, body = self._get('/api/file?h=' + hid + '&path=NOTE.md')
        self.assertEqual(status, 200)
        self.assertIn('second/NOTE.md', body['content'])
        # плагин сохраняет по info.h — сервер обязан вернуть разрешённый корень
        self.assertEqual(body['h'], hid)
        # тот же путь вне своего корня — 404
        status, _ = self._get('/api/file?path=NOTE.md')
        self.assertEqual(status, 404)
        status, body = self._post('/api/save',
                                  {'h': hid, 'path': 'NOTE.md', 'content': 'x\n'})
        self.assertEqual(status, 200)
        with open(os.path.join(self.second, 'NOTE.md'), encoding='utf-8') as f:
            self.assertEqual(f.read(), 'x\n')

    def test_unknown_h_404(self):
        status, _ = self._get('/api/tree?h=net-takogo')
        self.assertEqual(status, 404)

    def test_remove_via_http(self):
        status, body = self._post('/api/harnesses/add', {'path': self.second})
        hid = body['harness']['id']
        status, _ = self._post('/api/harnesses/remove', {'id': hid})
        self.assertEqual(status, 200)
        status, body = self._get('/api/harnesses')
        ids = [h['id'] for h in body['harnesses']]
        self.assertNotIn(hid, ids)
        status, _ = self._post('/api/harnesses/remove', {'id': 'default'})
        self.assertEqual(status, 400)


if __name__ == '__main__':
    unittest.main(verbosity=2)
