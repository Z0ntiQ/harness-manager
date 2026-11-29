# Widget Control API — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development
> (веб-делегаты на микро-задачи, интеграция и гейты — локально). Steps use `- [ ]`.

**Goal:** минимальная управляющая дверь для панели плагина: очередь команд + зеркало состояния в `serve.py`, исполнитель-поллер в `plugin.js`.

**Architecture:** `serve.py` (stdlib HTTP :8791) хранит одну активную команду (TTL 5 с) и последний репорт состояния. Плагин опрашивает `GET /api/ui/next` каждые 300 мс и применяет команды теми же сеттерами, что клики мыши; после изменений репортует состояние POST'ом с дебаунсом 200 мс.

**Tech Stack:** Python 3 stdlib (http.server, unittest), plain ESM JS (React runtime из хоста плагинов), без новых зависимостей.

**Spec:** `docs/superpowers/specs/2026-11-29-widget-control-api-design.md`

## Global Constraints

- Только stdlib Python и существующие JS-модули хоста (`@hermes/plugin-sdk`, `react`).
- Данные существующих эндпоинтов (`/api/tree`, `/api/file`, `/api/save`) не меняются.
- API доступен только на 127.0.0.1 (уже так в serve.py).
- Тексты UI — русские; форматирование чисел через существующий `plural()`.
- Плагин: `jsx()` — ключ ТРЕТИМ аргументом; CSS под id `htv-style` перезаписывается при каждой загрузке; живой файл `~/.hermes/desktop-plugins/harness-files/plugin.js` — источник, копия в репо обязана синхронизироваться.
- Тесты Python — `python3 -m unittest` (без pytest-зависимости).

## Review Focus

- Команда `expand` при закрытой панели: состояние обновляется, окно НЕ открывается — тест Task 3.
- Неизвестная команда: HTTP 400, очередь не тронута — тест Task 2.
- Команда старше TTL: `next` отдаёт `{}` и гасит её — тест Task 1.
- `select` несуществующего пути: плагин показывает toast, `state.selected` не меняется — наблюдение Task 4.
- Сервер недоступен: поллер не падает и не спамит, следующий цикл работает — наблюдение Task 4.

---

### Task 1: serve.py — ядро очереди команд (чистая логика)

**Files:**
- Create: `ui_state.py` (модуль без HTTP: класс `UiBroker`)
- Test: `tests/test_ui_broker.py`

**Interfaces:**
- Produces: `UiBroker.put(cmd: dict) -> None` (заменяет активную), `UiBroker.take(now: float) -> dict | None` (TTL 5 с, просроченную гасит), `UiBroker.set_state(state: dict) -> None`, `UiBroker.get_state() -> dict` (с ключом `reported_at`). Командные словари: `{"cmd","path","arg"}`, whitelist `open, close, expand, collapse, select, close_file, full`.

- [ ] **Step 1: Write the failing tests** — put→take roundtrip; вторая put вытесняет первую; take после `now+5.1` → None и очередь пуста; get_state до первого set → `{}`.
- [ ] **Step 2: Run, verify FAIL** — `python3 -m unittest tests.test_ui_broker -v` → ImportError.
- [ ] **Step 3: Implement `UiBroker` in `ui_state.py`** — dict на одну команду + monotonic-время постановки; `threading.Lock` (вызовы из потоков http.server).
- [ ] **Step 4: Run tests, verify PASS.**
- [ ] **Step 5: Commit** `feat: UiBroker command queue core`.

### Task 2: serve.py — HTTP-эндпоинты

**Files:**
- Modify: `serve.py` (роутер + do_POST/do_GET/do_OPTIONS по существующему шаблону)
- Test: `tests/test_ui_http.py`

**Consumes:** Task 1 `UiBroker`.
- Produces: `POST /api/ui` (JSON `{cmd,path?,arg?}` → 200 `{"accepted":true}`; whitelist нарушен → 400 `{"error":"unknown_cmd"}`; не-JSON → 400), `GET /api/ui/next` → команда или `{}`, `POST /api/ui/state` → 200, `GET /api/ui/state` → последний репорт. CORS-заголовки как у `/api/save`, preflight включает Content-Type.

- [ ] **Step 1: Write the failing tests** — сервер на эфемерном порту в потоке; тесты: valid command 200→next выдаёт её; unknown cmd 400 и next пуст; не-JSON 400; state post→get с `reported_at`; OPTIONS preflight содержит Allow-Headers: Content-Type.
- [ ] **Step 2: Run, verify FAIL (404 на /api/ui).**
- [ ] **Step 3: Implement routes in `serve.py`** — один экземпляр `UiBroker` на процесс; валидация cmd до put.
- [ ] **Step 4: Run tests, verify PASS.**
- [ ] **Step 5: Restart service** — `launchctl kickstart -k gui/$(id -u)/com.cherenkov.htv`; smoke: `curl -s localhost:8791/api/ui/state` → `{}`.
- [ ] **Step 6: Commit** `feat: /api/ui endpoints (queue + state mirror)`.

### Task 3: plugin.js — поллер, исполнитель, репорт состояния

**Files:**
- Modify: `plugin/harness-files/plugin.js` (в TreeApp: поллер + applier + репорт)

**Consumes:** Task 2 контракты `next`/`state`.
- Produces: поведение — `open/close` = та же смена открытости, что клик чипа (пишет `htv.open`); `expand/collapse` — правка `openDirs` по `path`; `select` — раскрыть родителей, прокрутить `scrollIntoView({block:'center'})`, открыть файл как двойной клик; `close_file` — закрыть модалку; `full` — тумблер режима. Репорт `{open, full, openDirs, selected}` POST на `/api/ui/state` с дебаунсом 200 мс после изменений; ошибки fetch тихие.

- [ ] **Step 1: Implement applier + poller + reporter** — эффекты в существующих компонентах, без новых сущностей; `expand` при закрытой панели меняет только `openDirs`.
- [ ] **Step 2: `node --check` OK; sync в `~/.hermes/desktop-plugins/harness-files/`; `touch` для хот-релоада.**
- [ ] **Step 3: E2E closed-panel expand:** `POST /api/ui {"cmd":"expand","path":"defaults"}` при закрытой панели → через 1 с `GET /api/ui/state`: `open:false, openDirs:["defaults"]`; скриншот — окно не открылось.
- [ ] **Step 4: Commit** `feat: plugin executes /api/ui commands, reports state`.

### Task 4: Приёмочный гейт (5 сценариев spec)

**Files:** без правок кода; артефакт — протокол в `docs/superpowers/plans/2026-11-29-widget-control-api-acceptance.md`

- [ ] **Step 1:** `open` → state.open=true + скриншот панели.
- [ ] **Step 2:** `expand` два уровня → state.openDirs содержит оба пути + скриншот раскрытого дерева.
- [ ] **Step 3:** `select` файла → state.selected=path, файл виден в модалке (скриншот).
- [ ] **Step 4:** `close` → state.open=false, панель закрыта (скриншот).
- [ ] **Step 5:** TTL: `POST` команду, не трогать 6 с → state не изменился, команда съедена/сброшена.
- [ ] **Step 6:** Записать протокол (команда→факт по каждому шагу), коммит.


---

## Ретро (29.11.2026) — только шаги, давшие результат

### 1. Подготовка до первого кода
1. Три уточняющих вопроса по очереди — фиксация объёма в design-doc за 3 реплики (14:01).
2. План из 4 задач с готовыми брифами (writing-plans) — 14:04, делегаты стартовали через минуту.

### 2. Реализация
3. Два параллельных делегата на red-тесты (134 с) — 10 тестов, red подтверждён их прогонами.
4. Валидация делегатов по оригиналу контракта — поймана подмена stub-handler вместо serve.H; починка одной правкой.
5. Свой путь без ожидания: маршруты serve.py и мост plugin.js — к возврату ui_state.py всё готово к гейту.
6. Делегат ui_state.py с критерием «5 passed фактическим прогоном» — 21 с, контракт совпал.

### 3. Проверка (двойное подтверждение)
7. `python3 -m unittest discover -s tests` — Ran 10, OK (14:12).
8. Живой E2E state-эндпоинтами: expand/select/close_file/close; промах select дал ловушку «путь от корня дерева» — записана в скилл.
9. Публичный прогон 7 ручек с state-подтверждением каждой — задержка конца ~1 с (поллер 300 мс + debounce 200 мс).

### 4. Оформление
10. Коммит 1a72c9c (14:15), пуш + v1.0.0 + релиз по github-release-spec, сверка gh api.

### Побочные находки
- LaunchAgent com.cherenkov.htv поднимает сервер сам за 2 с с исходными аргументами.
- terminal отвергает nohup &; фон только background=true.

Узкое место: 4 мин на починку делегатских тестов — рецепт записан в гейт скилла (api-02). Остальное нормативно.
