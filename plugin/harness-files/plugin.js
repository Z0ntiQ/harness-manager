import { haptic, Tip } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx } from 'react/jsx-runtime'

// harness-files — панель файлов харнесов в чат-окне Hermes Desktop.
// Источник данных — serve.py (127.0.0.1:8791): /api/harnesses, /api/tree?h=,
// /api/file?h=, /api/save {h}. Мультикорень: каждый харнес — отдельная секция
// левого блока со своей цветной шапкой; пути в UI с префиксом "<hid>/".
// Управление из скриптов: POST /api/ui {cmd,path} — path без префикса, это
// default-харнес (контракт внешних вызовов не менялся).
// Дизайн-док: ~/MyAiWorkspace/harness-tree-viewer/docs/superpowers/specs/
// 2026-11-29-harness-files-panel-design.md
// Копия для установки: ~/.hermes/hermes-agent/website/public/desktop-plugins/
// harness-files/plugin.js (репозиторий — источник истины).

const API = 'http://127.0.0.1:8791'
const POLL = 2000
const LS_OPEN = 'htv.open'   // fallback до первого /api/ui/state (design 2026-11-29)
const LS_FULL = 'htv.full'
const LS_SIDEBAR = 'htv.sidebar'

const CSS = `
.htv-root{
  --htv-bg:var(--card, var(--color-card, var(--background, #16181d)));
  --htv-fg:var(--foreground, var(--color-foreground, #e6e8ee));
  --htv-mut:var(--muted-foreground, var(--color-muted-foreground, #8b93a1));
  --htv-acc:var(--accent, var(--color-accent, #4f8cff));
  --htv-ok:#3fbf6b; --htv-err:#e05555; --htv-hl:#d9b34a;
  /* маркеры идентичности харнесов — фиксированные оттенки для различения
     секций (не семантические статусы); default = акцент темы. 10% зона
     палитры ui-palette-spec: яркие тона под тёмную тему, #FF6A00 не
    occupied — он занят под правила выделения. */
  --htv-h1:var(--htv-acc); --htv-h2:#b57ce0; --htv-h3:#35b5ab;
  --htv-h4:#e0a94f; --htv-h5:#e0699b; --htv-h6:#a3cc4f;
  font:400 13px/1.5 -apple-system,'SF Pro Text',system-ui,sans-serif;
  color:var(--htv-fg);background:var(--htv-bg);
  display:flex;flex-direction:column;min-height:0;height:100%}
.htv-root button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
/* чип в хедере чата (titleBar.right) — стили из рабочей htm-версии */
.htv-chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 9px;border-radius:7px;
  border:1px solid transparent;background:transparent;color:var(--htv-mut);font:500 12px/1 inherit;cursor:pointer}
.htv-chip:hover{background:var(--chrome-action-hover,rgba(128,128,128,.14));color:var(--htv-fg)}
.htv-chip.on{border-color:var(--htv-acc);color:var(--htv-fg)}
/* панель = глобальное окно виджета: тонкая синяя обводка темы + мягкое свечение;
   позиция/размер на хосте инлайн (fixed, по центру, под хедером) */
.htv-panel{display:flex;flex-direction:column;height:100%;box-sizing:border-box;border:1px solid color-mix(in oklab, var(--htv-acc) 55%, transparent);
  border-radius:10px;overflow:hidden;background:var(--htv-bg);
  box-shadow:0 0 0 3px color-mix(in oklab, var(--htv-acc) 10%, transparent)}
.htv-bar{display:flex;align-items:center;gap:8px;padding:8px 10px;
  border-bottom:1px solid color-mix(in oklab, var(--htv-acc) 35%, transparent);
  background:linear-gradient(180deg,
    color-mix(in oklab, var(--htv-acc) 22%, var(--htv-bg)),
    color-mix(in oklab, var(--htv-acc) 6%, var(--htv-bg)))}
.htv-title{font-weight:600;font-size:13px;white-space:nowrap}
.htv-stats{color:var(--htv-mut);font-size:11px;margin-left:auto;white-space:nowrap}
.htv-filter{flex:1;min-width:80px;background:color-mix(in oklab, var(--htv-fg) 6%, transparent);
  border:1px solid color-mix(in oklab, var(--htv-fg) 12%, transparent);
  border-radius:6px;padding:4px 8px;color:var(--htv-fg);outline:none}
.htv-filter:focus{border-color:var(--htv-acc)}
.htv-toggle{display:flex;align-items:center;gap:5px;color:var(--htv-mut);
  font-size:11px;cursor:pointer;user-select:none}
.htv-toggle input{accent-color:var(--htv-acc)}
.htv-btn{border:1px solid color-mix(in oklab, var(--htv-fg) 15%, transparent);
  border-radius:6px;padding:3px 9px;font-size:11px;color:var(--htv-mut)}
.htv-btn:hover{color:var(--htv-fg);border-color:var(--htv-acc)}
.htv-btn[disabled]{opacity:.5;cursor:progress}
.htv-cols{display:flex;flex:1;min-height:0}
/* левый блок живёт в скролл-боксе: полоса прокрутки у самого края окна,
   дерево в своей колонке, разделимитель — граница блоков */
.htv-treewrap{flex:0 0 var(--htv-tree-w,340px);min-width:0;overflow-y:auto;
  overflow-x:hidden;scrollbar-gutter:stable}
.htv-tree{width:var(--htv-tree-w,340px);box-sizing:border-box;padding:4px 0 12px}
.htv-tree::-webkit-scrollbar,.htv-file::-webkit-scrollbar{width:10px}
.htv-tree::-webkit-scrollbar-track,.htv-file::-webkit-scrollbar-track{background:transparent}
.htv-tree::-webkit-scrollbar-thumb,.htv-file::-webkit-scrollbar-thumb{
  background:color-mix(in oklab, var(--htv-fg) 18%, transparent);
  border-radius:5px;border:2px solid var(--htv-bg)}
.htv-tree::-webkit-scrollbar-thumb:hover,.htv-file::-webkit-scrollbar-thumb:hover{
  background:color-mix(in oklab, var(--htv-fg) 32%, transparent)}
/* секция харнеса: цветная шапка-разделитель + левый цветной рельс */
.htv-hsec{border-top:1px solid color-mix(in oklab, var(--htv-mut) 25%, transparent)}
.htv-hsec:first-child{border-top:0}
.htv-hsec-h{display:flex;align-items:center;gap:7px;width:100%;box-sizing:
  border-box;padding:6px 10px;text-align:left;user-select:none;
  background:color-mix(in oklab, var(--htv-hc,var(--htv-acc)) 10%, transparent)}
.htv-hsec-h:hover{background:color-mix(in oklab, var(--htv-hc,var(--htv-acc)) 18%, transparent)}
.htv-hdot{flex:0 0 8px;width:8px;height:8px;border-radius:50%;
  background:var(--htv-hc,var(--htv-acc))}
.htv-hname{font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;
  text-overflow:ellipsis}
.htv-hpath{color:var(--htv-mut);font-size:10px;white-space:nowrap;overflow:hidden;
  text-overflow:ellipsis;flex:1;min-width:0}
.htv-hcount{color:var(--htv-mut);font-size:10px;white-space:nowrap}
.htv-hdel{color:var(--htv-mut);font-size:12px;padding:0 2px;flex:0 0 auto}
.htv-hdel:hover{color:var(--htv-err)}
.htv-hchev{color:var(--htv-mut);font-size:9px;flex:0 0 10px}
.htv-hbody{border-left:2px solid color-mix(in oklab, var(--htv-hc,var(--htv-acc)) 45%, transparent)}
.htv-row{display:flex;align-items:center;gap:6px;padding:2px 10px;cursor:pointer;
  white-space:nowrap;border-left:2px solid transparent}
.htv-row:hover{background:color-mix(in oklab, var(--htv-fg) 7%, transparent)}
.htv-row.sel{background:color-mix(in oklab, var(--htv-acc) 18%, transparent);
  border-left-color:var(--htv-acc)}
.htv-ico{flex:0 0 14px;width:14px;height:14px;color:var(--htv-mut)}
.htv-n{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
/* подсветка открытого файла: жёлтый маркер имени + левая жёлтая граница
   (правило выделения из design-дока, палитра #FF6A00-семейства жёлтого) */
.htv-row.open .htv-n{background:color-mix(in oklab, var(--htv-hl) 35%, transparent);
  border-radius:3px;padding:0 3px}
.htv-row.open{border-left-color:var(--htv-hl)}
/* жёлтая же строка выделена и синей рамкой, когда она ещё и выбранная */
.htv-row.open.sel{outline:1px solid var(--htv-acc);outline-offset:-1px}
/* маркер «файл менялся на стенке/диске с последней проверки» — жёлтый
   треугольник перед именем (feature request 2026-11-29) */
.htv-dirty{flex:0 0 auto;width:0;height:0;border-left:5px solid transparent;
  border-right:5px solid transparent;border-bottom:8px solid var(--htv-hl)}
.htv-dot{flex:0 0 6px;width:6px;height:6px;border-radius:50%;background:var(--htv-ok)}
.htv-dot.stale{background:var(--htv-err)}
.htv-dot.pending{background:var(--htv-hl)}
.htv-empty{color:var(--htv-mut);padding:8px 12px;font-size:12px}
.htv-file{flex:1;min-width:0;display:flex;flex-direction:column;border-left:1px solid color-mix(in oklab, var(--htv-fg) 10%, transparent)}
.htv-fhead{display:flex;align-items:center;gap:8px;padding:8px 12px;
  border-bottom:1px solid color-mix(in oklab, var(--htv-fg) 10%, transparent)}
.htv-fpath{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.htv-finfo{color:var(--htv-mut);font-size:11px;white-space:nowrap;margin-left:auto}
.htv-fsave{margin-left:8px;font-size:11px;padding:3px 10px;border-radius:6px;
  border:1px solid var(--htv-acc);color:var(--htv-acc)}
.htv-fsave:hover{background:color-mix(in oklab, var(--htv-acc) 15%, transparent)}
.htv-fsave:disabled{opacity:.4;cursor:default}
.htv-fbody{flex:1;min-height:0;position:relative}
.htv-editor{position:absolute;inset:0;width:100%;height:100%;box-sizing:border-box;
  resize:none;border:0;outline:none;background:transparent;color:var(--htv-fg);
  padding:10px 12px;font:12px/1.6 ui-monospace,'SF Mono',Menlo,monospace;tab-size:4}
.htv-img{position:absolute;inset:0;margin:0;width:100%;height:100%;object-fit:contain;
  background:color-mix(in oklab, var(--htv-fg) 4%, transparent)}
.htv-note{position:absolute;inset:0;display:flex;align-items:center;justify-content:
  center;color:var(--htv-mut);font:400 13px/1.6 inherit;text-align:center;padding:20px}
`

// ---- состояние (single source of truth; репорт на сервер = facts) ----
let host = null            // корень панели; присваивается при регистрации
let H = []                 // [{id,name,path,builtin,children,stats,open:Set,closed}]
let filterQ = ''
let full = localStorage.getItem(LS_FULL) === '1'
let sel = null             // ключ "hid/rel" выбранной строки
let view = null            // {h, path, content, editable, note, dirty}
let dirty = false
let addBusy = false
let barNote = ''           // временная строка статуса в шапке (ошибки добавления)
let treeW = parseInt(localStorage.getItem('htv.treeW') || '340', 10)
let objectStates = {}      // {key: 'ok'|'stale'|'pending'} — из /api/ui/state
let recentList = []        // последние открытые файлы из репорта панели
let lastCmdId = 0          // id последней исполненной команды (для ack)
let lastReport = null      // последний принятый репорт (fallback после reload)

const ICON_DIR = `<svg class="htv-ico" viewBox="0 0 16 16" fill="currentColor"><path d="M1.5 3.5A1.5 1.5 0 0 1 3 2h3.2l1.3 1.5H13A1.5 1.5 0 0 1 14.5 5v7A1.5 1.5 0 0 1 13 13.5H3A1.5 1.5 0 0 1 1.5 12z"/></svg>`
const ICON_FILE = `<svg class="htv-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M4 1.5h5.5L13 5v9.5H4z"/><path d="M9.5 1.5V5H13"/></svg>`

// ключ строки дерева = "<hid>/<rel>"; hid не содержит '/' — сплит однозначен
const keyOf = (h, rel) => h + '/' + rel
function splitKey(key) {
  const i = key.indexOf('/')
  return i < 0 ? { h: key, rel: '' } : { h: key.slice(0, i), rel: key.slice(i + 1) }
}
const hById = (id) => H.find((x) => x.id === id) || null
const colorVar = (i) => `var(--htv-h${(i % 6) + 1})`

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
}

function loadPersist() {
  // приоритет: живой репорт панели (пережил reload) → localStorage fallback
  if (lastReport && Array.isArray(lastReport.openFiles) && lastReport.openFiles.length) {
    return { open: new Set(lastReport.openFiles) }
  }
  try {
    const raw = JSON.parse(localStorage.getItem(LS_OPEN) || 'null')
    if (raw && Array.isArray(raw.open)) return { open: new Set(raw.open) }
  } catch (e) { /* fallback ниже */ }
  return { open: new Set() }
}
function persist() {
  const open = []
  for (const h of H) for (const k of h.open) open.push(k)
  try { localStorage.setItem(LS_OPEN, JSON.stringify({ v: 1, open })) } catch (e) {}
}

// ---- загрузка: список харнесов + дерево каждого ----
async function api(path) {
  const r = await fetch(API + path)
  if (!r.ok) throw new Error(path + ' -> ' + r.status)
  return r.json()
}

async function load() {
  const prev = loadPersist()
  const meta = await api('/api/harnesses')
  const trees = await Promise.all(meta.harnesses.map(
    (h) => api(`/api/tree?h=${encodeURIComponent(h.id)}&full=${full ? 1 : 0}`)))
  H = meta.harnesses.map((h, i) => {
    const t = trees[i]
    const st = { files: 0, dirs: 0 }
    walk([t], (n) => { if (n.type === 'dir') st.dirs++; else st.files++ })
    const open = new Set()
    for (const k of prev.open) {
      const { h: hid } = splitKey(k)
      if (hid === h.id) open.add(k)
    }
    return { ...h, children: t.children, stats: st, open, closed: false, idx: i }
  })
  // выбранный файл мог исчезнуть вместе с харнесом
  if (sel && !hById(splitKey(sel).h)) { sel = null; view = null; dirty = false }
  if (view && !hById(view.h)) { view = null; dirty = false }
}

function walk(nodes, fn) {
  for (const n of nodes) {
    fn(n)
    if (n.children) walk(n.children, fn)
  }
}

function matchesFilter(rel, name) {
  if (!filterQ) return true
  return rel.toLowerCase().includes(filterQ) || name.toLowerCase().includes(filterQ)
}

// ---- левая колонка: секции харнесов ----
function Node(n, h, depth) {
  const el = document.createElement('div')
  const key = keyOf(h.id, n.path)
  if (n.type === 'dir') {
    const open = h.open.has(key)
    el.className = 'htv-row'
    el.dataset.k = key
    el.innerHTML =
      `<svg class="htv-ico" viewBox="0 0 16 16" fill="currentColor" style="opacity:.7"><path d="M4.5 6l3.5 4 3.5-4z" transform="${open ? '' : 'rotate(-90 8 8)'}"/></svg>` +
      ICON_DIR + `<span class="htv-n">${esc(n.name)}</span>`
    el.onclick = () => {
      if (open) h.open.delete(key); else h.open.add(key)
      persist(); render()
    }
    el._isDir = true
    el._children = []
    if (open && n.children) {
      for (const c of n.children) {
        const child = Node(c, h, depth + 1)
        if (child) { el._children.push(child); el.appendChild(child) }
      }
    }
  } else {
    el.className = 'htv-row' + (key === sel ? ' sel' : '') + (key === viewKey() ? ' open' : '')
    el.dataset.k = key
    const st = objectStates[key]
    // жёлтый маркер = файл менялся с последней проверки; без статуса — зелёная
    // точка live-подсветки (feature request 2026-11-29)
    const mark = st === 'stale'
      ? '<span class="htv-dirty"></span>'
      : `<span class="htv-dot${st ? ' ' + st : ''}"></span>`
    el.innerHTML = ICON_FILE + `<span class="htv-n">${esc(n.name)}</span>` + mark
    el.onclick = () => doSelect(key)
  }
  el.style.paddingLeft = 10 + depth * 14 + 'px'
  if (el._isDir && !el._children.length) return null
  return el
}

function viewKey() {
  return view ? keyOf(view.h, view.path) : null
}

// дерево рисует renderTreeInto (ниже, вместе с каркасом панели)

// ---- команды извне: applyCmd + poll ----
function expandChain(key) {
  const { h: hid, rel } = splitKey(key)
  const h = hById(hid)
  if (!h) return
  const parts = rel.split('/')
  let acc = keyOf(hid, '')
  for (let i = 0; i < parts.length - 1; i++) {
    acc = acc + (i ? '/' : '') + parts[i]
    h.open.add(acc)
  }
}

function scrollToRow(key) {
  const row = host.querySelector(`.htv-row[data-k="${CSS.escape(key)}"]`)
  if (row) row.scrollIntoView({ block: 'center' })
}

async function doSelect(key) {
  expandChain(key)
  await openFile(key)
  sel = key
  render()
  scrollToRow(key)
}

function applyCmd(c) {
  // внешние команды адресуют default-харнес (контракт внешних вызовов);
  // явный "<hid>/" префикс позволяет скрипту попасть в добавленный корень
  let key = c.path || ''
  if (key) {
    const i = key.indexOf('/')
    if (!(i > 0 && hById(key.slice(0, i)))) key = 'default/' + key
  }
  if (c.id) lastCmdId = c.id
  if (c.cmd === 'full') {
    full = !!c.arg
    localStorage.setItem(LS_FULL, full ? '1' : '0')
    load().then(render)
    return
  }
  if (c.cmd === 'reload') { load().then(render); return }
  if (!key) return
  const { h: hid } = splitKey(key)
  if (!hById(hid)) return
  if (c.cmd === 'open' || c.cmd === 'select') { doSelect(key); return }
  if (c.cmd === 'expand') { expandChain(key); render(); scrollToRow(key); return }
  if (c.cmd === 'collapse') {
    const h = hById(hid)
    h.open.delete(key)
    render()
    return
  }
  if (c.cmd === 'close' || c.cmd === 'close_file') {
    if (view && keyOf(view.h, view.path) === key) { view = null; dirty = false }
    render()
  }
}

async function poll() {
  try {
    const r = await fetch(API + '/api/ui/next?id=' + lastCmdId)
    const c = await r.json()
    if (c && c.cmd) applyCmd(c)
  } catch (e) { /* сервер панель не держит — working mode без скриптов */ }
}

// ---- правая колонка ----
async function openFile(key) {
  const { h: hid, rel } = splitKey(key)
  const f = await api(`/api/file?h=${encodeURIComponent(hid)}&path=${encodeURIComponent(rel)}`)
  view = { h: hid, path: rel, content: f.content, editable: f.editable, note: f.note || '' }
  dirty = false
}

function renderFile() {
  const body = host.querySelector('#htv-fbody')
  const pathEl = host.querySelector('#htv-fpath')
  const infoEl = host.querySelector('#htv-finfo')
  const saveBtn = host.querySelector('#htv-fsave')
  body.textContent = ''
  if (!view) {
    pathEl.textContent = 'файл не выбран'
    infoEl.textContent = ''
    saveBtn.style.display = 'none'
    const n = document.createElement('div')
    n.className = 'htv-note'
    n.textContent = 'выберите файл в дереве слева'
    body.appendChild(n)
    return
  }
  const h = hById(view.h)
  pathEl.textContent = (h ? h.name + '/' : '') + view.path
  infoEl.textContent = view.editable
    ? (dirty ? 'не сохранено' : 'сохранено')
    : view.note
  saveBtn.style.display = view.editable ? '' : 'none'
  saveBtn.disabled = !dirty
  if (view.editable) {
    const ta = document.createElement('textarea')
    ta.className = 'htv-editor'
    ta.value = view.content
    ta.oninput = () => { dirty = true; saveBtn.disabled = false; infoEl.textContent = 'не сохранено' }
    body.appendChild(ta)
  } else if (view.content === '__image__') {
    const img = document.createElement('img')
    img.className = 'htv-img'
    img.src = `${API}/raw?h=${encodeURIComponent(view.h)}&path=${encodeURIComponent(view.path)}`
    body.appendChild(img)
  } else {
    const n = document.createElement('div')
    n.className = 'htv-note'
    n.textContent = view.note
    body.appendChild(n)
  }
}

async function saveFile() {
  if (!view || !view.editable || !dirty) return
  const ta = host.querySelector('.htv-editor')
  const r = await fetch(API + '/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ h: view.h, path: view.path, content: ta.value }),
  })
  if (r.ok) { view.content = ta.value; dirty = false; render() }
}

// ---- добавление / удаление харнесов ----
async function addHarness() {
  if (addBusy) return
  addBusy = true
  render()
  try {
    const r = await fetch(API + '/api/harnesses/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pick: true }),
    })
    const j = await r.json().catch(() => ({}))
    if (r.ok && !j.cancelled) {
      await load()
      haptic('select')
    } else if (!r.ok) {
      barNote = j.error || 'не удалось добавить'
      setTimeout(() => { barNote = ''; render() }, 6000)
    }
  } catch (e) {
    barNote = 'сервер панели недоступен'
    setTimeout(() => { barNote = ''; render() }, 6000)
  } finally {
    addBusy = false
    render()
  }
}

async function removeHarness(hid) {
  try {
    const r = await fetch(API + '/api/harnesses/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: hid }),
    })
    if (r.ok) { await load(); haptic('select') }
  } catch (e) { /* сервер недоступен — состояние не меняется */ }
}

// ---- репорт состояния на сервер (facts, design 2026-11-29) ----
function report() {
  const openFiles = []
  for (const h of H) for (const k of h.open) openFiles.push(k)
  const selected = sel || (view ? keyOf(view.h, view.path) : null)
  const recent = selected
    ? [selected, ...recentList.filter((p) => p !== selected)].slice(0, 10)
    : recentList
  recentList = recent
  const body = {
    v: 1,
    harnessIds: H.map((h) => h.id),  // маркер ранящей мультикорневой версии
    openFiles,
    selected,
    selectedContent: view && view.editable ? view.content : null,
    dirty: !!dirty,
    full,
    treeW,
    filter: filterQ,
    objectStates,
    lastCmdId,
  }
  fetch(API + '/api/ui/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => r.json()).then((j) => {
    if (j && j.accepted && j.objectStates) {
      objectStates = j.objectStates
      render()
    }
  }).catch(() => {})
  try { localStorage.setItem(LS_OPEN, JSON.stringify({ v: 1, open: openFiles })) } catch (e) {}
}

// ---- каркас панели ----
function panel() {
  const root = document.createElement('div')
  root.className = 'htv-root'
  const total = H.reduce((a, h) => a + h.stats.files, 0)
  const bar = document.createElement('div')
  bar.className = 'htv-bar'
  bar.innerHTML =
    `<span class="htv-title">Харнесы</span>` +
    `<input class="htv-filter" placeholder="фильтр по именам и путям" />` +
    `<label class="htv-toggle"><input type="checkbox" ${full ? 'checked' : ''}/> всё дерево</label>` +
    `<button class="htv-btn" id="htv-add" ${addBusy ? 'disabled' : ''} title="выбрать папку харнеса">+ харнес</button>` +
    `<button class="htv-btn" id="htv-refresh" title="обновить дерево">⟳</button>` +
    `<span class="htv-stats">${barNote || total + ' файлов · ' + H.length + ' харнесов'}</span>`
  const cols = document.createElement('div')
  cols.className = 'htv-cols'
  const wrap = document.createElement('div')
  wrap.className = 'htv-treewrap'
  const tree = document.createElement('div')
  tree.className = 'htv-tree'
  tree.id = 'htv-tree'
  wrap.appendChild(tree)
  const file = document.createElement('div')
  file.className = 'htv-file'
  file.innerHTML =
    `<div class="htv-fhead"><span class="htv-fpath" id="htv-fpath"></span>` +
    `<span class="htv-finfo" id="htv-finfo"></span>` +
    `<button class="htv-fsave" id="htv-fsave">Сохранить</button></div>` +
    `<div class="htv-fbody" id="htv-fbody"></div>`
  cols.appendChild(wrap)
  cols.appendChild(file)
  root.appendChild(bar)
  root.appendChild(cols)

  const f = bar.querySelector('.htv-filter')
  f.value = filterQ
  f.oninput = () => { filterQ = f.value.trim().toLowerCase(); render() }
  bar.querySelector('.htv-toggle input').onchange = (e) => {
    full = e.target.checked
    localStorage.setItem(LS_FULL, full ? '1' : '0')
    load().then(render)
  }
  bar.querySelector('#htv-refresh').onclick = () => load().then(render)
  bar.querySelector('#htv-add').onclick = () => addHarness()
  file.querySelector('#htv-fsave').onclick = () => saveFile()
  return root
}

// ширина дерева: измеренная min(max(содержимое, 220), 560); resize — drag
// за границу блоков (feature request 2026-11-29)
function applyTreeWidth() {
  const box = host.querySelector('.htv-tree')
  if (box) treeW = Math.min(560, Math.max(220, box.scrollWidth))
  host.style.setProperty('--htv-tree-w', treeW + 'px')
  try { localStorage.setItem('htv.treeW', String(treeW)) } catch (e) {}
}

function startTreeResize() {
  const cols = host.querySelector('.htv-cols')
  if (!cols) return
  cols.onmousedown = (e) => {
    const wrap = host.querySelector('.htv-treewrap')
    const rect = wrap.getBoundingClientRect()
    if (Math.abs(e.clientX - rect.right) > 6) return
    e.preventDefault()
    const move = (ev) => {
      treeW = Math.min(560, Math.max(220, ev.clientX - rect.left))
      host.style.setProperty('--htv-tree-w', treeW + 'px')
    }
    const up = () => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
      applyTreeWidth()
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
  }
}

function render() {
  host.textContent = ''
  host.appendChild(panel())
  renderTreeInto()
  applyTreeWidth()
  startTreeResize()
}

// имя render было одной функцией; разделение: каркас + дерево
function renderTreeInto() {
  const box = host.querySelector('#htv-tree')
  if (!box) return
  box.textContent = ''
  let shown = 0
  for (const h of H) {
    const sec = document.createElement('div')
    sec.className = 'htv-hsec'
    sec.style.setProperty('--htv-hc', colorVar(h.idx))
    const hdr = document.createElement('div')
    hdr.className = 'htv-hsec-h'
    hdr.innerHTML =
      `<span class="htv-hchev">${h.closed ? '▶' : '▼'}</span>` +
      `<span class="htv-hdot"></span>` +
      `<span class="htv-hname">${esc(h.name)}</span>` +
      `<span class="htv-hpath">${esc(h.path)}</span>` +
      `<span class="htv-hcount">${h.stats.files}</span>` +
      (h.builtin ? '' : '<button class="htv-hdel" title="убрать из панели">✕</button>')
    hdr.onclick = () => { h.closed = !h.closed; renderTreeInto(); report() }
    const del = hdr.querySelector('.htv-hdel')
    if (del) del.onclick = (e) => { e.stopPropagation(); removeHarness(h.id) }
    sec.appendChild(hdr)
    if (!h.closed) {
      const body = document.createElement('div')
      body.className = 'htv-hbody'
      for (const n of h.children) {
        const el = Node(n, h, 0)
        if (el) body.appendChild(el)
      }
      sec.appendChild(body)
    }
    if (filterQ && sec.querySelectorAll('.htv-row').length === 0) continue
    box.appendChild(sec)
    shown += sec.querySelectorAll('.htv-row').length
  }
  if (!shown) {
    const e = document.createElement('div')
    e.className = 'htv-empty'
    e.textContent = filterQ ? 'нет совпадений' : 'дерево пустое'
    box.appendChild(e)
  }
  renderFile()
  report()
}

// ---- контракт плагина: default export + чип в titleBar.right ----
// (references/desktop-plugin.md; DOM-панель живёт внутри как plain-поддерево)
function HeaderChip() {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(LS_SIDEBAR) === '1' } catch (e) { return false }
  })
  useEffect(() => {
    try { localStorage.setItem(LS_SIDEBAR, open ? '1' : '0') } catch (e) {}
    if (host) host.style.display = open ? '' : 'none'
    if (open) applyTreeWidth()
  }, [open])
  useEffect(() => {
    // Esc: не трогать несохранённую правку; затем закрыть файл; потом панель
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (dirty) return
      if (view) { view = null; dirty = false; render() } else setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return jsx(Tip, {
    label: open ? 'Файлы харнеса — скрыть (Esc)' : 'Файлы харнеса — открыть дерево',
    children: jsx('button', {
      className: 'htv-chip' + (open ? ' on' : ''),
      type: 'button',
      onClick: () => { haptic('tap'); setOpen((o) => !o) },
      children: '🗂 Харнес',
    }),
  })
}

export default {
  id: 'harness-files',
  name: 'Harness Files',
  register(ctx) {
    // Чип живёт в хедере чата (titleBar.right) и не размонтируется при навигации.
    ctx.register({
      id: 'chip',
      area: 'titleBar.right',
      order: 140,
      render: () => jsx(HeaderChip, {}),
    })
  },
}

// ---- панель: создаётся при загрузке модуля, чип только показывает ----
// load() идёт сразу — state-репорт жив даже при закрытой панели
// (гейт ранящей версии: поле harnessIds в GET /api/ui/state).
function injectCss() {
  // id htv-style: ПЕРЕЗАПИСЫВАЕТСЯ при каждой загрузке модуля — флаг-защита
  // на window ломает горячую перезагрузку (скилл, баг 29.11.2026)
  let s = document.getElementById('htv-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'htv-style'
    document.head.appendChild(s)
  }
  s.textContent = CSS
}
injectCss()

host = document.createElement('div')
host.className = 'htv-panel'
host.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:44px;' +
  'width:min(1100px,calc(100vw - 24px));height:calc(100vh - 56px);z-index:1200;display:none'
document.body.appendChild(host)
try { if (localStorage.getItem(LS_SIDEBAR) === '1') host.style.display = '' } catch (e) {}

load().then(() => {
  render()
  if (host.style.display !== 'none') applyTreeWidth()
}).catch(() => {
  host.innerHTML = '<div style="padding:20px;font:13px sans-serif;color:#888">' +
    'Панель не отвечает. Проверь: <code>launchctl kickstart -k gui/$(id -u)/com.cherenkov.htv</code></div>'
})
setInterval(poll, POLL)
window.addEventListener('resize', () => { applyTreeWidth() })
