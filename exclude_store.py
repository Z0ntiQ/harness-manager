#!/usr/bin/env python3
"""Хранилище пользовательских исключений дерева: убрать объект из списка
без удаления с диска (запрос пользователя 30.11.2026).

Файл excludes.json рядом с harnesses.json: {hid: [rel/путь, ...]} — пути
относительные от корня харнеса, ровно как 'path' в /api/tree. Убирается
папка — убирается всё её поддерево (сверка по префиксу на этапе дерева).
"""
import json
import os
import threading


def norm_rel(p):
    """Нормализация относительного пути: без '/', '\\', без '..' наружу.
    Пустой путь -> '.' — корень харнеса целиком (исключается вся папка,
    запрос пользователя 30.11.2026)."""
    parts = [x for x in str(p).replace('\\', '/').split('/') if x not in ('', '.')]
    return '/'.join(parts) or '.'


class ExcludeStore:
    def __init__(self, path):
        self.path = path
        self._lock = threading.Lock()
        self._data = {}
        self._load()

    def _load(self):
        try:
            with open(self.path, encoding='utf-8') as f:
                raw = json.load(f)
        except (OSError, ValueError):
            raw = {}
        self._data = {}
        if isinstance(raw, dict):
            for hid, paths in raw.items():
                if isinstance(paths, list):
                    clean = sorted({norm_rel(p) for p in paths if norm_rel(p)})
                    if clean:
                        self._data[str(hid)] = clean

    def _save(self):
        tmp = self.path + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(self._data, f, ensure_ascii=False, indent=1, sort_keys=True)
        os.replace(tmp, self.path)

    def get(self, hid=None):
        with self._lock:
            if hid is None:
                return {k: list(v) for k, v in self._data.items()}
            return list(self._data.get(str(hid), []))

    def add(self, hid, rel):
        rel = norm_rel(rel)
        if not rel:
            return False, 'пустой путь'
        with self._lock:
            lst = self._data.setdefault(str(hid), [])
            if rel in lst:
                return False, 'уже убрано'
            lst.append(rel)
            lst.sort()
            self._save()
            return True, None

    def remove(self, hid, rel):
        rel = norm_rel(rel)
        with self._lock:
            lst = self._data.get(str(hid), [])
            if rel not in lst:
                return False, 'не найдено'
            lst.remove(rel)
            if not lst:
                self._data.pop(str(hid), None)
            self._save()
            return True, None

    def clear(self, hid):
        with self._lock:
            if self._data.pop(str(hid), None) is None:
                return False, 'пусто'
            self._save()
            return True, None
