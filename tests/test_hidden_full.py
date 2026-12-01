#!/usr/bin/env python3
"""Скрытые файлы в режиме «всё дерево» (запрос пользователя 02.12.2026):
full=1 включает скрытое на общих правилах, обычный режим не трогает,
служебный шум исключён в любом режиме."""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import serve  # noqa: E402


def _names(nodes):
    for n in nodes:
        yield n['name']
        yield from _names(n.get('children') or [])


class TestHiddenInFull(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        root = self.d.name
        os.makedirs(os.path.join(root, '.hidden-dir'))
        os.makedirs(os.path.join(root, '.git', 'objects'))
        os.makedirs(os.path.join(root, 'skills', 's1'))
        for rel in ('.env', '.gitignore', '.hidden-dir/inside.md',
                    '.git/objects/x', 'skills/s1/SKILL.md', 'notes.md',
                    '.debug.log'):
            p = os.path.join(root, rel)
            with open(p, 'w') as f:
                f.write('x')

    def tearDown(self):
        self.d.cleanup()

    def test_normal_mode_excludes_hidden(self):
        names = set(_names(serve.build_tree(self.d.name, full=False)))
        self.assertIn('SKILL.md', names)
        for hidden in ('.env', '.gitignore', '.hidden-dir', '.debug.log'):
            self.assertNotIn(hidden, names)

    def test_full_mode_includes_hidden(self):
        names = set(_names(serve.build_tree(self.d.name, full=True)))
        self.assertIn('.env', names)
        self.assertIn('.gitignore', names)
        self.assertIn('.hidden-dir', names)
        self.assertIn('inside.md', names)

    def test_full_mode_still_excludes_noise(self):
        names = set(_names(serve.build_tree(self.d.name, full=True)))
        # кэш-папки и журналы вне контента — вне дерева всегда
        self.assertNotIn('.git', names)
        self.assertNotIn('.debug.log', names)


if __name__ == '__main__':
    unittest.main()
