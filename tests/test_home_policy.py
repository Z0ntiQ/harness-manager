#!/usr/bin/env python3
"""Политика домашнего корня Hermes (решение пользователя 30.11.2026):
default-харнес = ~/.hermes, шум рантайма отсекается, настройки — контент."""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import serve  # noqa: E402
from harness_registry import HarnessRegistry  # noqa: E402


class TestHomePolicy(unittest.TestCase):
    def test_home_root_gets_home_policy(self):
        excl, cdirs, cpaths = serve.tree_policy(serve.ROOT)
        # шум рантайма — вне обхода
        for noise in ('cache', 'models', 'hermes-agent', 'tools', 'sessions'):
            self.assertIn(noise, excl)
        # настройки — контент
        self.assertIn('memories', cdirs)
        self.assertIn('config.yaml', cpaths)

    def test_other_root_gets_base_policy(self):
        excl, cdirs, cpaths = serve.tree_policy('/tmp/any-harness')
        self.assertNotIn('cache', excl)
        self.assertNotIn('memories', cdirs)
        self.assertNotIn('config.yaml', cpaths)
        # общая политика остаётся
        self.assertIn('skills', cdirs)

    def test_home_tree_shape(self):
        excl, cdirs, cpaths = serve.tree_policy(serve.ROOT)
        with tempfile.TemporaryDirectory() as d:
            for sub in ('cache/x', 'models', 'skills/s1', 'memories'):
                os.makedirs(os.path.join(d, sub))
            open(os.path.join(d, 'config.yaml'), 'w').close()
            open(os.path.join(d, 'cache', 'junk.json'), 'w').close()
            open(os.path.join(d, 'skills', 's1', 'SKILL.md'), 'w').close()
            open(os.path.join(d, 'memories', 'MEMORY.md'), 'w').close()
            open(os.path.join(d, 'notes.txt'), 'w').close()  # не контент
            t = serve.build_tree(d, full=False, excl=excl, cdirs=cdirs,
                                 cpaths=cpaths)
            names = {c['name'] for c in t}
            self.assertIn('config.yaml', names)
            self.assertIn('skills', names)
            self.assertIn('memories', names)
            self.assertNotIn('cache', names)
            self.assertNotIn('models', names)
            self.assertNotIn('notes.txt', names)


class TestDefaultName(unittest.TestCase):
    def test_explicit_default_name(self):
        with tempfile.TemporaryDirectory() as d:
            r = HarnessRegistry(os.path.join(d, 'h.json'), d,
                               default_name='hermes')
            self.assertEqual(r.list()[0]['name'], 'hermes')
            self.assertEqual(r.list()[0]['id'], 'default')

    def test_default_name_falls_back_to_basename(self):
        with tempfile.TemporaryDirectory() as d:
            r = HarnessRegistry(os.path.join(d, 'h.json'), d)
            self.assertEqual(r.list()[0]['name'], os.path.basename(d))


if __name__ == '__main__':
    unittest.main()
