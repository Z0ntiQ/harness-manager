#!/usr/bin/env python3
"""serve.py — файл-дерево харнеса тестирования. Только stdlib.

Маршруты:
  GET  /              -> index.html
  GET  /api/tree      -> JSON: дерево репозитория (шум excluded); ?h=<id> — корень харнеса
  GET  /api/file      -> JSON: {h, path, content, editable, note}; ?h=<id> — корень харнеса
  POST /api/save      -> JSON {path, content, h?} -> запись файла
  GET  /api/harnesses -> JSON: список харнесов (default первый)
  POST /api/harnesses/add    -> {path} или {pick:true} (диалог macOS) -> добавить корень
  POST /api/harnesses/remove -> {id} -> убрать корень (default не удаляем)
  POST /api/ui        -> JSON {cmd,path?,arg?} -> команда панели (whitelist)
  GET  /api/ui/next   -> одна активная команда плагина или {}
  POST /api/ui/state  -> репорт состояния панели
  GET  /api/ui/state  -> последний репорт + reported_at
Порт по умолчанию 8791. Корень дерева — путь аргументом (default: ~/.hermes —
собственные настройки Hermes, решение пользователя 30.11.2026).
Команды /api/ui адресуют default-харнес (путь относительный; явный "<id>/"
префикс выбирает добавленный корень). Пути в репорте /api/ui/state — все с
префиксом "<id>/"; репорт содержит harnessIds — маркер ранящей версии плагина,
и поля наблюдения элементов панели: filter, edit, dirty, sections_collapsed.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote

from ui_state import UiBroker
from harness_registry import HarnessRegistry
from exclude_store import ExcludeStore, norm_rel

# команды панели — тот же whitelist, что валидируется до put (design 2026-11-29)
UI_CMDS = {'open', 'close', 'expand', 'collapse', 'select', 'close_file', 'full',
           'show_dirs', 'show_files', 'expand_hits',
           'reload', 'tree_reload', 'filter', 'edit', 'content', 'save', 'revert',
           'section', 'add_harness', 'add_close', 'add_path', 'add_up', 'add_submit',
           'hide', 'unhide', 'hide_show', 'hide_hide', 'unhide_all',
           'pos', 'size', 'treew', 'dd',
           'mark', 'unmark_all', 'del', 'del_yes', 'del_no'}
_ui = UiBroker()

# Дефолтный корень = собственный домашний каталог Hermes: виджет пишется для
# Hermes, дефолтным харнесом является его конфигурация (решение пользователя
# 30.11.2026). Аргументом можно задать любой другой корень.
HERMES_HOME = os.path.realpath(os.path.expanduser('~/.hermes'))
ROOT = os.path.realpath(
    sys.argv[1] if len(sys.argv) > 1 else HERMES_HOME)
PORT = int(os.environ.get('HTV_PORT', '8791'))
HERE = os.path.dirname(os.path.abspath(__file__))
# корзина: удалённое остаётся восстановимым (HTV_TRASH — для тестов)
TRASH = os.path.realpath(os.environ.get('HTV_TRASH') or os.path.expanduser('~/.Trash'))


def _to_trash(p):
    base = os.path.basename(p)
    dst = os.path.join(TRASH, base)
    if os.path.exists(dst):  # коллизия имён — суффикс времени, как делает Finder
        stem, ext = os.path.splitext(base)
        dst = os.path.join(TRASH, f'{stem}-{int(time.time())}{ext}')
    shutil.move(p, dst)
# Реестр дополнительных харнесов: файл рядом с сервером, default = ROOT.
_harnesses = HarnessRegistry(
    os.path.join(HERE, 'harnesses.json'), ROOT,
    default_name='hermes' if ROOT == HERMES_HOME else None)
# Пользовательские исключения дерева (убрать из списка, не удаляя с диска).
_excludes = ExcludeStore(os.path.join(HERE, 'excludes.json'))

EXCLUDE_DIRS = {'.git', '.venv', 'vendor', '__pycache__', '.pytest_cache',
                '.ruff_cache', '.data', '.mypy_cache', 'graphify-out',
                'node_modules', '.hg', '.svn'}
# Служебные расширения файлов — в дереве окна не показываются никогда (29.11.2026).
EXCLUDE_EXTS = {'pyc', 'pyo', 'log', 'lock', 'tmp', 'swp', 'swo', 'bak',
                'orig', 'pid', 'sig'}
# Белый список окна (решение пользователя 29.11.2026): файлы харнеса — это md-правила
# и всё, что связано со скиллами. Обычный режим показывает только это;
# full=1 — всё остальное, кроме служебного шума.
CONTENT_EXTS = {'md'}
# Контентные каталоги: содержимое целиком (код скиллов, конфиги, журналы задач).
CONTENT_DIRS = {'skills', 'defaults', 'runs'}
CONTENT_PATHS = {'logs/task_scripts'}
# Домашний корень Hermes (default при отсутствии аргумента): шум рантайма
# отсекается только при обходе этого корня — другие харнесы живут общей
# политикой. Контент домашнего корня — настройки Hermes (решение пользователя
# 30.11.2026). hermes-agent — исходники приложения, не настройки: вне обхода,
# добавить можно отдельно через +H.
HOME_NOISE = {
    'cache', 'models', 'installs', 'bin', 'tools', 'audio_cache',
    'image_cache', 'bootstrap-cache', 'composer-pastes', 'attachments',
    'images', 'assets', 'bot_relay', 'desktop', 'gateway', 'state',
    'sessions', 'telemetry', 'pairing', 'pending', 'pending_messages',
    'locks', 'runtime', 'runtimes', 'sandboxes', 'scrape_profiles',
    'source-checks', 'pets', 'kanban', 'platforms', 'plugin-update-checks',
    'lsp', 'shared', 'backups', 'automation_ui', 'hop-lite-tool',
    'sso_snapshots', 'vault', 'hermes-agent', 'venvs',
}
HOME_CONTENT_DIRS = {'memories', 'cron', 'plugins', 'plugins-disabled',
                     'desktop-plugins', 'hooks', 'scripts', 'uiscripts'}
HOME_CONTENT_PATHS = {'config.yaml'}
# Журналы допустимы только внутри контентных каталогов (серверные логи — шум).
LOG_EXTS = {'log'}
# Границы строгого поиска объектов в менеджере папок (30.11.2026): обход
# конечён даже от домашнего каталога.
SEARCH_VISITED_MAX = 50000
SEARCH_RESULTS_MAX = 200
SEARCH_DEPTH_MAX = 6
MAX_EDIT_BYTES = 512 * 1024


def in_content_area(rel, cdirs=None, cpaths=None):
    """Путь внутри контентного каталога скиллов."""
    cdirs = CONTENT_DIRS if cdirs is None else cdirs
    cpaths = CONTENT_PATHS if cpaths is None else cpaths
    return any(rel == p or rel.startswith(p + '/')
               for p in cdirs | cpaths)


def tree_policy(root_abs):
    """(исключаемые каталоги, контентные каталоги, контентные пути) для корня.

    Домашний корень Hermes получает свою политику: шум рантайма отсекается на
    уровне обхода, настройки становятся контентом. Остальные корни — общая.
    """
    if os.path.realpath(root_abs) == ROOT:
        return (EXCLUDE_DIRS | HOME_NOISE,
                CONTENT_DIRS | HOME_CONTENT_DIRS,
                CONTENT_PATHS | HOME_CONTENT_PATHS)
    return EXCLUDE_DIRS, CONTENT_DIRS, CONTENT_PATHS

_lock = threading.Lock()


def safe_path(rel, root=None):
    """Относительный путь репозитория -> абсолютный, строго внутри корня харнеса."""
    root = root or ROOT
    p = os.path.realpath(os.path.join(root, rel))
    if p != root and not p.startswith(root + os.sep):
        return None
    return p


def pick_folder():
    """Нативный диалог macOS «выбор папки». -> путь с '/' | None (отмена).

    Вызывается только из HTTP-обработчика (ThreadingHTTPServer — поток на запрос,
    диалог не блокирует остальные маршруты). Тесты подменяют эту функцию."""
    try:
        r = subprocess.run(
            ['osascript', '-e',
             'tell application "Finder" to activate\n'
             'tell application "Finder" to POSIX path of '
             '(choose folder with prompt "Папка харнеса")'],
            capture_output=True, text=True, timeout=120)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if r.returncode != 0:
        return None  # отмена (-128) или нет osascript
    return r.stdout.strip() or None



def _mtime(p):
    try:
        return int(os.path.getmtime(p))
    except OSError:
        return 0


def build_tree(abs_dir, rel='', full=False, excl=None, cdirs=None,
               cpaths=None, user_excl=None):
    excl = EXCLUDE_DIRS if excl is None else excl
    # Пользовательские исключения: точное совпадение относительного пути
    # убирает объект целиком — папка со всем поддеревом не обходится вовсе
    # (запрос пользователя 30.11.2026).
    user_excl = set() if user_excl is None else user_excl
    entries = []
    try:
        # Порядок как в UI: без учёта регистра, затем точный (29.11.2026).
        names = sorted(os.listdir(abs_dir), key=lambda s: (s.lower(), s))
    except OSError:
        return entries
    dirs, files = [], []
    for name in names:
        # Скрытое: в обычном режиме вне дерева; в «всё дерево» (full) входит
        # на общих правилах — фильтр по имени их находит (запрос пользователя
        # 02.12.2026). Служебный шум (EXCLUDE_DIRS, HOME_NOISE) исключён всегда.
        if name.startswith('.') and not full:
            continue
        full_path = os.path.join(abs_dir, name)
        r = f'{rel}/{name}' if rel else name
        if r in user_excl:
            continue
        if os.path.isdir(full_path):
            # Кэш-папки — вне дерева в любом режиме (29.11.2026).
            if name in excl:
                continue
            children = build_tree(full_path, r, full, excl, cdirs, cpaths,
                                  user_excl=user_excl)
            if not children:  # пустая после фильтрации ветвь не нужна
                continue
            # «Последнее изменение» папки — самый свежий mtime поддерева,
            # плюс mtime самой папки (добавление/удаление записи, 29.11.2026).
            m = max([_mtime(full_path)] + [c['mtime'] for c in children])
            dirs.append({'name': name, 'path': r, 'type': 'dir', 'mtime': m,
                         'children': children})
        elif os.path.isfile(full_path):
            ext = name.rsplit('.', 1)[1].lower() if '.' in name else ''
            # Контент: каталог-родитель в контентном списке ИЛИ файл назван
            # явно (HOME_CONTENT_PATHS: config.yaml, 30.11.2026).
            _cp = CONTENT_PATHS if cpaths is None else cpaths
            in_content = (in_content_area(rel, cdirs, _cp) or r in _cp)
            # Журналы — только в контентных каталогах скиллов.
            noise = EXCLUDE_EXTS - (LOG_EXTS if in_content else set())
            if ext in noise or '.bak' in name.lower():  # любые бэкапы
                continue
            if not full and not in_content and ext not in CONTENT_EXTS:
                continue
            try:
                size = os.path.getsize(full_path)
            except OSError:
                size = 0
            files.append({'name': name, 'path': r, 'type': 'file', 'size': size,
                          'mtime': _mtime(full_path)})
    return dirs + files


def read_file(p):
    try:
        size = os.path.getsize(p)
        with open(p, 'rb') as f:
            raw = f.read(min(size, MAX_EDIT_BYTES))
    except OSError:
        return {'error': 'файл не найден'}
    if size > MAX_EDIT_BYTES:
        return {'content': raw.decode('utf-8', 'replace'),
                'editable': False, 'size': size,
                'note': f'файл больше {MAX_EDIT_BYTES // 1024} КБ — показаны первые байты, редактирование выключено'}
    try:
        text = raw.decode('utf-8')
    except UnicodeDecodeError:
        return {'content': '', 'editable': False, 'size': size,
                'note': 'бинарный файл — просмотр и правка недоступны'}
    return {'content': text, 'editable': True, 'size': size, 'note': ''}


class H(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype='application/json; charset=utf-8'):
        data = body if isinstance(body, bytes) else body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj, ensure_ascii=False))

    def do_OPTIONS(self):
        # CORS preflight для кросс-origin POST (вкладка десктоп-приложения)
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Max-Age', '600')
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        if u.path in ('/', '/index.html'):
            with open(os.path.join(HERE, 'index.html'), 'rb') as f:
                self._send(200, f.read(), 'text/html; charset=utf-8')
        elif u.path == '/api/tree':
            qs = parse_qs(u.query)
            full = qs.get('full', [''])[0] in ('1', 'true')
            root = _harnesses.root_for(qs.get('h', ['default'])[0])
            if root is None:
                self._json(404, {'error': 'харнес не найден'})
                return
            excl, cdirs, cpaths = tree_policy(root)
            hid = qs.get('h', [''])[0] or 'default'
            user_excl = _excludes.get(hid)
            # '.' — исключён весь харнес: дерево пустое, обход не начинаем
            if '.' in user_excl:
                self._json(200, {'root': os.path.basename(root), 'children': []})
                return
            self._json(200, {'root': os.path.basename(root),
                             'children': build_tree(root, full=full,
                                                    excl=excl, cdirs=cdirs,
                                                    cpaths=cpaths,
                                                    user_excl=user_excl)})
        elif u.path == '/api/harnesses':
            self._json(200, {'harnesses': _harnesses.list()})
        elif u.path == '/api/fsdirs':
            self._fsdirs(parse_qs(u.query))
        elif u.path == '/api/file':
            qs = parse_qs(u.query)
            rel = qs.get('path', [''])[0]
            root = _harnesses.root_for(qs.get('h', ['default'])[0])
            if root is None:
                self._json(404, {'error': 'харнес не найден'})
                return
            p = safe_path(rel, root)
            if not p or not os.path.isfile(p):
                self._json(404, {'error': 'путь вне дерева или файл не найден'})
                return
            res = read_file(p)
            res['path'] = rel
            # клиент сохраняет по этому полю: без эха файл из чужого корня
            # уехал бы в default (найдено ревью 30.11.2026)
            res['h'] = qs.get('h', ['default'])[0]
            self._json(200, res)
        elif u.path == '/api/ui/next':
            # одна активная команда; просроченная (TTL в UiBroker) гасится
            self._json(200, _ui.take(time.monotonic()) or {})
        elif u.path == '/api/ui/state':
            st = _ui.get_state()
            # исключения — серверная правда, не репорт панели (тестируем по API);
            # до первого репорта состояния стейта нет — отдаём хотя бы исключения
            st = dict(st or {}, excludes=_excludes.get())
            self._json(200, st)
        elif u.path == '/api/excludes':
            qs = parse_qs(u.query)
            h = qs.get('h', [''])[0]
            self._json(200, {'h': h, 'paths': _excludes.get(h or None)})
        else:
            self._json(404, {'error': 'no route'})

    def do_POST(self):
        path = urlparse(self.path).path
        if path == '/api/ui':
            self._post_ui_command()
        elif path == '/api/ui/state':
            self._post_ui_state()
        elif path == '/api/harnesses/add':
            self._post_harness_add()
        elif path == '/api/harnesses/remove':
            self._post_harness_remove()
        elif path.startswith('/api/excludes/'):
            self._post_excludes(path.rsplit('/', 1)[-1])
        elif path == '/api/delete':
            self._post_delete()
        elif path != '/api/save':
            self._json(404, {'error': 'no route'})
        else:
            self._post_save()

    def _fsdirs(self, qs):
        """Список подпапок для встроенного менеджера выбора папки (read-only).
        path пустой -> домашний каталог. Скрытые и файлы пропускаем, сортировка
        по имени; parent — чтобы кнопка «вверх» не считала на клиенте.
        q задан -> поиск объекта по последовательности символов в имени
        вглубь от path (папки и файлы; запрос пользователя 30.11.2026)."""
        raw = qs.get('path', [''])[0] or os.path.expanduser('~')
        p = os.path.realpath(os.path.expanduser(raw))
        if not os.path.exists(p):
            self._json(400, {'error': f'папка не найдена: {p}'})
            return
        if not os.path.isdir(p):
            self._json(400, {'error': f'это не каталог: {p}'})
            return
        q = (qs.get('q', [''])[0] or '').strip().lower()
        if q:
            self._fssearch(p, q)
            return
        try:
            names = sorted(n for n in os.listdir(p)
                           if not n.startswith('.')
                           and os.path.isdir(os.path.join(p, n)))
        except OSError as e:
            self._json(400, {'error': f'не удалось прочитать папку: {e}'})
            return
        self._json(200, {'path': p,
                         'parent': os.path.dirname(p) if p != '/' else None,
                         'dirs': [{'name': n, 'path': os.path.join(p, n)} for n in names]})

    def _fssearch(self, root, q):
        """Поиск по последовательности символов в имени (q уже lower) вглубь
        от root. BFS: мелкие срабатывания раньше глубоких; обход ограничен,
        чтобы один запрос не сканировал весь дом. Скрытые и служебные
        каталоги пропускаем, Library — данные приложений macOS (миллионы
        каталогов, вне поиска)."""
        out, truncated = [], False
        visited = 0
        queue = [(root, 0)]
        skip = EXCLUDE_DIRS | {'Library'}
        while queue and not truncated:
            d, depth = queue.pop(0)
            try:
                with os.scandir(d) as it:
                    for e in it:
                        visited += 1
                        if visited > SEARCH_VISITED_MAX:
                            truncated = True
                            break
                        if e.name.startswith('.') or e.name in skip:
                            continue
                        try:
                            is_dir = e.is_dir()
                        except OSError:
                            continue
                        # шаблон = часть имени, регистр не важен (правка
                        # пользователя 30.11.2026: «harness» находит
                        # «harness-core»; точное имя — тоже совпадение)
                        if q in e.name.lower():
                            out.append({'name': e.name, 'path': e.path,
                                        'type': 'dir' if is_dir else 'file'})
                            if len(out) >= SEARCH_RESULTS_MAX:
                                truncated = True
                                break
                        if is_dir and depth < SEARCH_DEPTH_MAX:
                            queue.append((e.path, depth + 1))
            except OSError:
                continue
        self._json(200, {'path': root,
                         'parent': os.path.dirname(root) if root != '/' else None,
                         'q': q, 'objects': out, 'truncated': truncated})

    def _post_harness_add(self):
        try:
            payload = self._read_json_body()
        except ValueError:
            self._json(400, {'error': 'ожидается JSON'})
            return
        if payload.get('pick'):
            picked = pick_folder()
            if picked is None:
                self._json(200, {'cancelled': True})
                return
            path = picked
        else:
            path = payload.get('path', '')
        entry, err = _harnesses.add(path)
        if entry is None:
            code = 409 if err and 'уже' in err else 400
            self._json(code, {'error': err})
            return
        self._json(200, {'harness': entry})

    def _post_harness_remove(self):
        try:
            payload = self._read_json_body()
        except ValueError:
            self._json(400, {'error': 'ожидается JSON'})
            return
        ok, err = _harnesses.remove(payload.get('id', ''))
        if not ok:
            self._json(400, {'error': err})
            return
        self._json(200, {'ok': True})

    def _post_excludes(self, action):
        """Убрать/вернуть объект из списка дерева: add|remove|clear.
        Тело {h, path}; path — относительный от корня харнеса, как в /api/tree.
        На диске ничего не меняется (запрос пользователя 30.11.2026)."""
        try:
            payload = self._read_json_body()
        except ValueError:
            self._json(400, {'error': 'ожидается JSON'})
            return
        h = str(payload.get('h', 'default'))
        if _harnesses.root_for(h) is None:
            self._json(400, {'error': f'харнес не найден: {h}'})
            return
        if action == 'clear':
            ok, err = _excludes.clear(h)
            self._json(200 if ok else 400,
                       {'ok': True} if ok else {'error': err})
            return
        raw = str(payload.get('path', ''))
        # UI шлёт path узла — абсолютный; принимаем и его, переводя в
        # относительный к корню харнеса (найдено пользователем 30.11.2026:
        # ✕ в панели молча получал 400 и ничего не убирало)
        if raw.startswith('/'):
            inside = os.path.relpath(os.path.realpath(os.path.expanduser(raw)),
                                     _harnesses.root_for(h))
            if inside.split(os.sep)[0] == '..':
                self._json(400, {'error': 'путь вне папки харнеса'})
                return
            raw = inside
        rel = norm_rel(raw)
        if rel.split('/')[0] == '..':
            # rel == '.' — весь харнес (корень), это допустимо
            self._json(400, {'error': 'нужен путь внутри харнеса'})
            return
        if action == 'add':
            ok, err = _excludes.add(h, rel)
        elif action == 'remove':
            ok, err = _excludes.remove(h, rel)
        else:
            self._json(404, {'error': 'no route'})
            return
        self._json(200 if ok else 400,
                   {'ok': True} if ok else {'error': err})

    def _post_delete(self):
        # удаление = перенос в корзину (правило пользователя 30.11.2026:
        # файл должен быть восстановим); папка — только пустая
        # (сначала вложения, потом папка)
        try:
            payload = self._read_json_body()
            paths = payload['paths']
        except (ValueError, KeyError, TypeError):
            self._json(400, {'error': 'ожидается JSON {paths: [...]}'})
            return
        if not isinstance(paths, list):
            self._json(400, {'error': 'ожидается JSON {paths: [...]}'})
            return
        root = _harnesses.root_for(payload.get('h') or 'default')
        if root is None:
            self._json(404, {'error': 'харнес не найден'})
            return
        deleted, errors = [], []
        for rel in paths:
            p = safe_path(str(rel), root)
            if not p or not os.path.exists(p):
                errors.append({'path': rel, 'error': 'вне корня или не найдено'})
                continue
            if os.path.isdir(p):
                if os.listdir(p):
                    errors.append({'path': rel, 'error': 'папка не пуста'})
                    continue
                try:
                    _to_trash(p)
                    deleted.append(rel)
                except OSError as e:
                    errors.append({'path': rel, 'error': str(e)})
            else:
                try:
                    _to_trash(p)
                    deleted.append(rel)
                except OSError as e:
                    errors.append({'path': rel, 'error': str(e)})
        self._json(200, {'deleted': deleted, 'errors': errors})

    def _read_json_body(self):
        n = int(self.headers.get('Content-Length', '0'))
        return json.loads(self.rfile.read(n))

    def _post_ui_command(self):
        # очередь одной команды: валидация whitelist до put (design 2026-11-29)
        try:
            payload = self._read_json_body()
        except (ValueError):
            self._json(400, {'error': 'ожидается JSON'})
            return
        cmd = payload.get('cmd')
        if cmd not in UI_CMDS:
            self._json(400, {'error': 'unknown_cmd'})
            return
        _ui.put({'cmd': cmd, 'path': payload.get('path'), 'arg': payload.get('arg')})
        self._json(200, {'accepted': True})

    def _post_ui_state(self):
        try:
            payload = self._read_json_body()
        except (ValueError):
            self._json(400, {'error': 'ожидается JSON'})
            return
        if not isinstance(payload, dict):
            self._json(400, {'error': 'ожидается JSON-объект'})
            return
        _ui.set_state(payload)
        self._json(200, {'accepted': True})

    def _post_save(self):
        try:
            payload = self._read_json_body()
            rel, content = payload['path'], payload['content']
        except (ValueError, KeyError):
            self._json(400, {'error': 'ожидается JSON {path, content}'})
            return
        root = _harnesses.root_for(payload.get('h') or 'default')
        if root is None:
            self._json(404, {'error': 'харнес не найден'})
            return
        p = safe_path(rel, root)
        if not p or not os.path.isfile(p):
            self._json(404, {'error': 'путь вне дерева или файл не найден'})
            return
        with _lock:
            fd, tmp = tempfile.mkstemp(dir=os.path.dirname(p))
            try:
                with os.fdopen(fd, 'w', encoding='utf-8') as f:
                    f.write(content)
                os.replace(tmp, p)
            except OSError as e:
                try:
                    os.unlink(tmp)
                except OSError:
                    pass
                self._json(500, {'error': str(e)})
                return
        self._json(200, {'ok': True, 'path': rel, 'size': os.path.getsize(p)})

    def log_message(self, fmt, *args):
        sys.stderr.write('[htv] %s\n' % (fmt % args))


if __name__ == '__main__':
    if not os.path.isdir(ROOT):
        sys.exit(f'корень не найден: {ROOT}')
    print(f'файлы харнеса: http://127.0.0.1:{PORT}/  корень: {ROOT}')
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
