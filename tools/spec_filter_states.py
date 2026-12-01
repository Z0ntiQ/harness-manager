#!/usr/bin/env python3
# Симуляция правил фильтра панели (зеркало Node из plugin.js) на живом дереве HTV.
# Инварианты проверяются программно: PASS/FAIL на каждый кейс.
# Семантика 02.12.2026: «папки»/«файлы» — комбинируемые включатели типа,
# оба включены = без фильтра (слово «только» убрано по команде пользователя).
import json, urllib.request, itertools

API = 'http://127.0.0.1:8791'

def tree(full):
    with urllib.request.urlopen(f'{API}/api/tree?full={1 if full else 0}', timeout=60) as r:
        return json.loads(r.read())['children']

def hit(n, f):
    return bool(f) and n['name'].lower().startswith(f)

def render(ns, f, showDirs, showFiles, expandHits):
    """Точное зеркало Node: возвращает список отрисованных строк (имя, тип, путь)."""
    out = []
    for n in ns:
        if n['type'] == 'dir':
            kids = render(n.get('children') or [],
                          '' if (expandHits and hit(n, f)) else f,
                          showDirs, showFiles, expandHits)
            if not showDirs:                  # строки папок скрыты, обход всегда
                out += kids
                continue
            if f and not hit(n, f):           # предок без совпадения — дети вверх
                out += kids
                continue
            out.append((n['name'], 'dir', n['path']))
            out += kids                       # в режиме фильтра показ всегда
        else:
            if not showFiles:
                continue
            if f and not hit(n, f):
                continue
            out.append((n['name'], 'file', n['path']))
    return out

def subtree_rows(ns):  # содержимое папки целиком (для проверки expandHits)
    out = []
    for n in ns:
        out.append((n['name'], n['type'], n['path']))
        out += subtree_rows(n.get('children') or [])
    return out

def check(rows, f, showDirs, showFiles, expandHits, roots):
    """Инварианты состояния. Возвращает список нарушений."""
    bad = []
    if not showFiles and any(t == 'file' for _, t, _ in rows):
        bad.append('файлы выключены: есть файловые строки')
    if not showDirs and any(t == 'dir' for _, t, _ in rows):
        bad.append('папки выключены: есть строки папок')
    if f and not expandHits:  # только совпадения с начала имени
        for nm, _, _ in rows:
            if not nm.lower().startswith(f):
                bad.append(f'нелицевая строка {nm!r}'); break
    if f and expandHits:
        # всё вне поддеревьев совпавших папок обязано быть совпадением
        allowed = set()
        def collect(ns):
            for n in ns:
                if n['type'] == 'dir' and hit(n, f):
                    allowed.update((r[2], r[1]) for r in subtree_rows(n.get('children') or []))
                    allowed.add((n['path'], 'dir'))
                collect(n.get('children') or [])
        collect(roots)
        for nm, t, p in rows:
            if not nm.lower().startswith(f) and (p, t) not in allowed:
                bad.append(f'строка {nm!r} вне совпадений и вне поддеревьев'); break
    return bad

T = {c: tree(c) for c in (False, True)}
QUERIES = ['', 'con', 'test', 'sk']
# 4 комбинации чекбоксов (папки, файлы) — обе включены = без ограничений
PAIRS = [(True, True), (True, False), (False, True), (False, False)]
STATES = list(itertools.product([False, True], PAIRS, [False, True]))
fails = 0
print(f'{"full":5} {"показ":11} {"expH":5} {"q":7} {"строк":>6}  инварианты')
for full, (sd, sf), eh in STATES:
    label = '+'.join(x for x, on in (('папки', sd), ('файлы', sf)) if on) or 'ничего'
    for q in QUERIES:
        roots = T[full]
        rows = render(roots, q.lower(), sd, sf, eh)
        bad = check(rows, q.lower(), sd, sf, eh, roots)
        st = 'FAIL: ' + bad[0] if bad else 'PASS'
        if bad: fails += 1
        print(f'{str(full):5} {label:11} {str(eh):5} {q or "—":7} {len(rows):6}  {st}')
print()
# точечные сверки чисел
r_all = render(T[True], 'con', True, True, False)
r_eh = render(T[True], 'con', True, True, True)
print(f'expandHits на живом дереве: q="con" без фичи {len(r_all)} строк, с фичей {len(r_eh)} строк '
      f'(прирост = содержимое найденных папок)')
print('ИТОГ:', 'FAILS=' + str(fails) if fails else 'все кейсы PASS')
