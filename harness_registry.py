#!/usr/bin/env python3
"""harness_registry.py — реестр харнесов (корней обзора). Только stdlib.

Хранение: JSON-файл {harnesses: [{id, name, path}]}. Корень по умолчанию
получает фиксированный id 'default' и помечен builtin — он не удаляем.
id добавленных — детерминированный хэш realpath: один путь даёт один id
переинициализация за переинициализацией, дедупликация по realpath.
"""
import hashlib
import json
import os
import threading


class HarnessRegistry:
    def __init__(self, store_path, default_root, default_name=None):
        self._store = store_path
        self._default = os.path.realpath(default_root)
        # Отображаемое имя default: по умолчанию — basename корня; для домашнего
        # каталога Hermes вызывающий передаёт 'hermes' (30.11.2026).
        self._default_name = default_name or os.path.basename(self._default)
        self._lock = threading.Lock()
        self._items = []  # [{id, name, path}] без default
        self._load()

    # ---- хранение ----

    def _load(self):
        try:
            with open(self._store, encoding='utf-8') as f:
                data = json.load(f)
            items = data.get('harnesses', [])
        except (OSError, ValueError):
            items = []
        self._items = [
            {'id': i['id'], 'name': i['name'], 'path': i['path']}
            for i in items
            if isinstance(i, dict) and i.get('id') and i.get('path')
            and i['id'] != 'default'
        ]

    def _save(self):
        tmp = self._store + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump({'harnesses': self._items}, f, ensure_ascii=False,
                      indent=1)
        os.replace(tmp, self._store)

    # ---- публичный API (вызывать под блокировкой вызывающего не требуется) ----

    @staticmethod
    def _hid(realpath):
        return 'h' + hashlib.sha1(realpath.encode('utf-8')).hexdigest()[:8]

    def list(self):
        with self._lock:
            out = [{'id': 'default', 'name': self._default_name,
                    'path': self._default, 'builtin': True}]
            out += [dict(i, builtin=False) for i in self._items]
            return out

    def add(self, path):
        """Проверить и зарегистрировать папку. -> (entry, None) | (None, ошибка)."""
        p = os.path.realpath(os.path.expanduser(path or ''))
        if not os.path.exists(p):
            return None, f'папка не найдена: {p}'
        if not os.path.isdir(p):
            return None, f'это не каталог: {p}'
        with self._lock:
            known = [self._default] + [i['path'] for i in self._items]
            if p in known:
                return None, f'этот корень уже в списке: {p}'
            entry = {'id': self._hid(p), 'name': os.path.basename(p), 'path': p}
            self._items.append(entry)
            try:
                self._save()
            except OSError as e:
                self._items.pop()
                return None, f'не удалось сохранить реестр: {e}'
            return dict(entry, builtin=False), None

    def remove(self, hid):
        """Убрать из реестра. default не удаляем. -> (True, None) | (False, ошибка)."""
        if hid == 'default':
            return False, 'корень по умолчанию удалить нельзя'
        with self._lock:
            before = len(self._items)
            self._items = [i for i in self._items if i['id'] != hid]
            if len(self._items) == before:
                return False, f'харнес не найден: {hid}'
            try:
                self._save()
            except OSError as e:
                return False, f'не удалось сохранить реестр: {e}'
            return True, None

    def root_for(self, hid):
        """Абсолютный корень по id или None."""
        with self._lock:
            if hid == 'default':
                return self._default
            for i in self._items:
                if i['id'] == hid:
                    return i['path']
            return None
