/**
 * harness-files — дерево файлов харнеса, намертво в интерфейсе чата.
 * Чип «Харнес» живёт в хедере чата (titleBar.right, постоянный маунт).
 * Клик открывает плавающую панель поверх чата: она не скроллится вместе с
 * сообщениями. Закрытие панели оставляет только чип — «свёрнут в хедере».
 * Панель: перетаскивается за шапку, ресайзится за угол. Размер запоминается,
 * позиция при каждом открытии — дефолтная (по центру). Контракт пользователя
 * от 29.11.2026.
 * Данные: локальный сервер ~/MyAiWorkspace/harness-tree-viewer/serve.py :8791.
 */
import { haptic, Tip } from '@hermes/plugin-sdk'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'harness-files'
const API = 'http://127.0.0.1:8791'
const LS_OPEN = 'htv.open'
const LS_FULL = 'htv.full'
const LS_SIZE = 'htv.size'
const DEF_W = 800
const DEF_H = 460

// ---- палитра: токены в одном месте, правила только var() ----
const CSS = `
.htv-root{
  --htv-bg:var(--card, var(--color-card, var(--color-popover, #10151c)));
  --htv-fg:var(--foreground, var(--color-foreground, #e6ebf2));
  --htv-mut:var(--muted-foreground, var(--color-muted-foreground, #93a0b0));
  --htv-line:var(--border, var(--color-border, rgba(128,128,128,.22)));
  --htv-acc:var(--accent, var(--color-primary, #4f8cff));
  --htv-code:#1e242c; --htv-code-fg:#d7e0ea;
  --htv-ok:#2f9e63; --htv-err:#d5484a; --htv-hl:#ffe27a;
}
.htv-chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 9px;border-radius:7px;
  border:1px solid transparent;background:transparent;color:var(--htv-mut);font:500 12px/1 inherit;cursor:pointer}
.htv-chip:hover{background:var(--chrome-action-hover,rgba(128,128,128,.14));color:var(--htv-fg)}
.htv-chip.on{border-color:var(--htv-acc);color:var(--htv-fg)}
/* позиция по умолчанию — по центру; во время перетаскивания comes inline left/top */
.htv-panel{position:fixed;left:50%;transform:translateX(-50%);top:44px;z-index:1200;
  max-width:calc(100vw - 24px);min-width:480px;min-height:300px;resize:both;
  display:flex;flex-direction:column;border:1px solid var(--htv-line);border-radius:12px;
  background:var(--htv-bg);color:var(--htv-fg);box-shadow:0 18px 48px rgba(0,0,0,.45);overflow:hidden}
.htv-bar{display:flex;align-items:center;gap:10px;padding:0 12px;height:38px;flex:none;
  border-bottom:1px solid var(--htv-line);cursor:grab;user-select:none}
.htv-bar:active{cursor:grabbing}
.htv-title{font:600 13px/1 inherit}
.htv-stat{font:400 11px/1 inherit;color:var(--htv-mut)}
.htv-spacer{flex:1}
.htv-search{height:26px;width:200px;border-radius:7px;border:1px solid var(--htv-line);background:transparent;
  color:var(--htv-fg);padding:0 8px;font:400 12px/1 inherit;outline:none}
.htv-search:focus{border-color:var(--htv-acc)}
.htv-lbl{display:inline-flex;align-items:center;gap:6px;font:400 12px/1 inherit;color:var(--htv-mut);cursor:pointer;user-select:none}
.htv-btn{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:7px;
  border:1px solid var(--htv-line);background:transparent;color:var(--htv-fg);font:500 12px/1 inherit;cursor:pointer}
.htv-btn:hover{background:var(--chrome-action-hover,rgba(128,128,128,.14))}
.htv-btn.pri{background:var(--htv-acc);border-color:var(--htv-acc);color:#fff}
.htv-btn.ghost{border:none;color:var(--htv-mut)}
.htv-body{display:flex;min-height:0;flex:1}
.htv-tree{width:clamp(220px,32%,380px);flex:none;border-right:1px solid var(--htv-line);overflow:auto;padding:6px 0}
.htv-row{display:flex;align-items:center;gap:6px;padding:3px 10px;cursor:pointer;white-space:nowrap;border-radius:0}
.htv-row:hover{background:var(--chrome-action-hover,rgba(128,128,128,.12))}
.htv-row.sel{background:color-mix(in srgb,var(--htv-acc) 22%,transparent)}
/* Рамка-луч вокруг недавних папок: яркость гаснет вместе со свежестью (--htv-beam-o). */
@property --htv-beam-a{syntax:'<angle>';initial-value:0deg;inherits:false}
.htv-row.dir.recent{position:relative}
.htv-row.dir.recent::after{
  content:'';position:absolute;inset:0;border-radius:4px;pointer-events:none;
  padding:1px;opacity:var(--htv-beam-o,1);
  background:conic-gradient(from var(--htv-beam-a),
    transparent 0 240deg,
    color-mix(in srgb,var(--htv-ok) 25%,transparent) 275deg,
    color-mix(in srgb,var(--htv-ok) 90%,transparent) 315deg,
    color-mix(in srgb,var(--htv-ok) 25%,transparent) 345deg,
    transparent 360deg);
  -webkit-mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite:xor;mask-composite:exclude;
  animation:htv-beam 3.5s linear infinite;
}
@keyframes htv-beam{to{--htv-beam-a:360deg}}
@media (prefers-reduced-motion:reduce){
  .htv-row.dir.recent::after{animation:none;
    background:color-mix(in srgb,var(--htv-ok) 45%,transparent)}
}
.htv-tip{position:fixed;z-index:10000;background:var(--htv-code);color:var(--htv-code-fg);
  border-radius:5px;padding:3px 8px;font-size:11px;pointer-events:none;
  white-space:nowrap;box-shadow:0 2px 10px rgba(0,0,0,.5)}
.htv-arw{display:inline-block;width:10px;font-size:9px;color:var(--htv-mut);transition:transform .12s}
.htv-arw.op{transform:rotate(90deg)}
.htv-nm{font:400 12.5px/1.5 inherit}
.htv-nm.dir{font-weight:500}
.htv-cnt{color:var(--htv-mut);font-size:10.5px;margin-left:6px}
.htv-empty{color:var(--htv-mut);font-size:10.5px;margin-left:6px}
/* просмотр файла — прямо в правой области, без модалки и без карточки метаданных */
.htv-view{flex:1;min-width:0;display:flex;flex-direction:column;position:relative}
.htv-vbar{display:flex;align-items:center;gap:10px;padding:0 12px;height:34px;flex:none;
  border-bottom:1px solid var(--htv-line)}
.htv-ph{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--htv-mut);font:400 13px/1.6 inherit;text-align:center}
.htv-code{font:400 12.5px/1.65 ui-monospace,monospace;background:var(--htv-code);color:var(--htv-code-fg);
  padding:12px 14px;border-radius:9px;overflow:auto;white-space:pre;margin:0;flex:1;min-height:0}
.htv-ta{width:100%;flex:1;min-height:0;resize:none;border:none;outline:none;padding:12px 14px;border-radius:9px;
  font:400 12.5px/1.65 ui-monospace,monospace;background:var(--htv-code);color:var(--htv-code-fg);box-sizing:border-box}
.htv-hl{background:var(--htv-hl);border-radius:3px;padding:0 2px;color:#1c1c1c}
.htv-warn{font:400 11.5px/1.4 inherit;color:#e0a94f}
.htv-save{background:var(--htv-ok);border-color:var(--htv-ok);color:#fff}
.htv-toast{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);padding:7px 14px;border-radius:8px;
  background:var(--htv-acc);color:#fff;font:500 12px/1 inherit;box-shadow:0 8px 24px rgba(0,0,0,.4);z-index:6}
.htv-off{padding:30px;color:var(--htv-mut);font:400 13px/1.7 inherit}
.htv-off code{background:rgba(128,128,128,.16);padding:1px 6px;border-radius:5px}
`

// ---- утилиты ----
function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }
function codeHtml(text, term) {
  let body = esc(text)
  if (term) {
    const t = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    body = body.replace(new RegExp(t, 'gi'), m => '<mark class="htv-hl">' + m + '</mark>')
  }
  return '<span class="htv-ln">' + body + '\n</span>'
}

function apiGet(url, opts) {
  return fetch(url, opts).then(r => (r.ok ? r.json() : Promise.reject(new Error('http ' + r.status))))
}

// CSS вставляется под своим id и ПЕРЕЗАПИСЫВАЕТСЯ при каждой загрузке модуля.
// Флаг на window ломал горячую перезагрузку: обновлённый CSS не попадал в документ.
function injectCss() {
  let s = document.getElementById('htv-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'htv-style'
    document.head.appendChild(s)
  }
  s.textContent = CSS
}
injectCss()

function readSize() {
  try {
    const g = JSON.parse(localStorage.getItem(LS_SIZE) || 'null')
    if (g && Number.isFinite(g.w) && Number.isFinite(g.h) && g.w >= 480 && g.h >= 300) return g
  } catch (e) {}
  return { w: DEF_W, h: DEF_H }
}

// ---- недавно изменённые + подсказка с датой (29.11.2026) ----
const RECENT_S = 2 * 3600
let tipTimer = null, tipEl = null
const fmtDate = m => new Date(m * 1000).toLocaleString('ru-RU',
  { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
/* Русская форма множественного числа: 1 файл, 2 файла, 5 файлов (29.11.2026). */
const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100
  return n + ' ' + (m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many)
}
function hoverOn(el, n) {
  hoverOff()
  tipTimer = setTimeout(() => {
    tipEl = jsx('div', { className: 'htv-tip', children: (
      // «обновлён» если правили после создания; иначе «создан» (29.11.2026).
      (!n.btime || n.mtime - n.btime <= 60 ? 'создан: ' : 'обновлён: ')
      + fmtDate(!n.btime || n.mtime - n.btime <= 60 ? n.btime : n.mtime)) })
    document.body.appendChild(tipEl)
    const r = el.getBoundingClientRect()
    tipEl.style.left = Math.max(8, Math.min(r.right + 8, innerWidth - tipEl.offsetWidth - 8)) + 'px'
    tipEl.style.top = Math.max(8, r.top + (r.height - tipEl.offsetHeight) / 2) + 'px'
  }, 2000)
}
function hoverOff() {
  clearTimeout(tipTimer); tipTimer = null
  if (tipEl) { tipEl.remove(); tipEl = null }
}
document.addEventListener('click', hoverOff)

// ---- дерево ----
function Node({ n, depth, open, setOpen, filter, sel, pick }) {
  const hit = filter && n.name.toLowerCase().includes(filter)
  // градиент свежести (правило пользователя 30.11.2026): 0 мин -> жёлто-зелёное свечение,
  // 2 ч -> тусклый зелёный, дальше обычный цвет
  const age = n.mtime ? Date.now() / 1000 - n.mtime : 1e12
  const t = Math.max(0, 1 - age / RECENT_S)
  const rowCls = 'htv-row' + (n.type === 'dir' ? ' dir' : '')
    + (sel === n.path ? ' sel' : '') + (t > 0 ? ' recent' : '')
  const pad = { paddingLeft: 10 + depth * 14 + 'px' }
  const rowStyle = t > 0 ? Object.assign({}, pad, { '--htv-beam-o': t.toFixed(2) }) : pad
  const nmStyle = t > 0 ? {
    color: `color-mix(in srgb, #c8e94f ${Math.round(t * 100)}%, #1e6b40)`,
    textShadow: t > 0.12 ? `0 0 ${Math.round(2 + 7 * t)}px rgba(200,233,79,${(0.55 * t).toFixed(2)})` : 'none'
  } : undefined
  if (n.type === 'dir') {
    const op = open.has(n.path)
    // kids уже отсортированы сервером (папки первыми, имена по алфавиту).
    const kids = (n.children || [])
      .map(c => jsx(Node, { n: c, depth: depth + 1, open, setOpen, filter, sel, pick }, c.path))
    if (filter && !hit && kids.length === 0) return null
    const show = filter || op
    return jsxs('div', {
      children: [
        jsxs('div', {
          className: rowCls, style: rowStyle, 'data-htv': n.path,
          onMouseEnter: e => hoverOn(e.currentTarget, n), onMouseLeave: hoverOff,
          onClick: () => { haptic('tap'); setOpen(s => { const t = new Set(s); t.has(n.path) ? t.delete(n.path) : t.add(n.path); return t }) },
          children: [
            jsx('span', { className: 'htv-arw' + (show && !filter ? ' op' : ''), children: '▶' }),
            jsx('span', { className: 'htv-nm dir', style: nmStyle, children: '📁 ' + n.name }),
            jsx('span', { className: 'htv-cnt', children: plural(n.files || 0, 'файл', 'файла', 'файлов') })
          ]
        }),
        show ? jsx('div', { children: kids }) : null
      ]
    })
  }
  if (filter && !hit) return null
  return jsx('div', {
    className: rowCls, style: rowStyle, 'data-htv': n.path,
    onMouseEnter: e => hoverOn(e.currentTarget, n), onMouseLeave: hoverOff,
    onClick: () => { haptic('tap'); pick(n) },
    children: jsx('span', { className: 'htv-nm', style: nmStyle, children: ['📄 ', n.name] })
  })
}

// ---- панель ----
function TreeApp({ open, setOpen }) {
  const [tree, setTree] = useState(null)
  const [stats, setStats] = useState(null)
  const [openDirs, setOpenDirs] = useState(new Set())
  const [filter, setFilter] = useState('')
  const [full, setFull] = useState(() => localStorage.getItem(LS_FULL) === '1')
  const [sel, setSel] = useState(null)
  const [info, setInfo] = useState(null)          // ответ /api/file
  const [view, setView] = useState(null)          // {content,orig,edit,saved} — просмотр/правка файла
  const [err, setErr] = useState(false)
  const [size, setSize] = useState(readSize)      // {w,h} — переживает закрытие (LS_SIZE)
  const [pos, setPos] = useState(null)            // {x,y} — только в текущем открытии; всегда null при старте
  const panelRef = useRef(null)
  const dragRef = useRef(null)

  // градиент гаснет по-настоящему: переоценка свежести раз в минуту
  useEffect(() => {
    const iv = setInterval(() => setTree(t => (t ? { ...t } : t)), 60000)
    return () => clearInterval(iv)
  }, [])
  // ---- мост управления /api/ui (design 2026-11-29): внешние команды = клики ----
  const treeRef = useRef(null), pendingSel = useRef(null)
  // адаптивная ширина дерева: по самому длинному видимому имени, потолок 25 символов
  const treeBoxRef = useRef(null)
  const [treeW, setTreeW] = useState(null)
  useLayoutEffect(() => {
    const box = treeBoxRef.current
    if (!box || !tree) return
    const prev = box.style.width
    box.style.width = 'max-content' // временный замер до отрисовки, без мерцания
    let need = 0
    for (const r of box.querySelectorAll('.htv-row')) need = Math.max(need, r.scrollWidth)
    const probe = document.createElement('span')
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:inherit'
    probe.textContent = '0'.repeat(25)
    box.appendChild(probe)
    const cap = probe.offsetWidth + 120 // 25 символов + отступы, стрелка, счётчик
    probe.remove()
    box.style.width = prev
    if (need) setTreeW(Math.max(200, Math.min(need + 12, cap)))
  }, [tree, openDirs, filter, full])
  // поллер живёт в замыкании первого рендера — свежие sel/view читаем только через ref
  const selRef = useRef(null), viewRef = useRef(null)
  useEffect(() => { selRef.current = sel; viewRef.current = view }, [sel, view])

  const expandChain = (path, leaf = true) => setOpenDirs(s => {
    const t = new Set(s); t.add('')
    for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) t.add(path.slice(0, i))
    if (leaf) t.add(path)   // лист — только для папок; файл в openDirs не нужен
    return t
  })
  const findNode = (n, path) => {
    if (n.path === path) return n
    for (const c of n.children || []) { const f = findNode(c, path); if (f) return f }
    return null
  }
  const scrollToRow = path => setTimeout(() => {
    const esc = window.CSS && CSS.escape ? CSS.escape(path) : path
    const el = document.querySelector('[data-htv="' + esc + '"]')
    if (el) el.scrollIntoView({ block: 'center' })
  }, 150)
  const doSelect = path => {
    expandChain(path, false)
    const t = treeRef.current
    if (!t) { pendingSel.current = path; return }   // дождётся загрузки дерева
    const n = findNode(t, path)
    if (n && n.type !== 'dir') pick(n)
    scrollToRow(path)
  }
  // внешняя правка файла: перезапросить открытый файл в модалку;
  // несохранённую правку пользователя не перетираем
  const reloadSel = () => {
    const selNow = selRef.current, viewNow = viewRef.current
    if (!selNow) return
    if (viewNow && viewNow.edit && viewNow.content !== viewNow.orig) return
    apiGet(API + '/api/file?path=' + encodeURIComponent(selNow))
      .then(d => {
        setInfo(d)
        if (d.editable) setView({ content: d.content, orig: d.content, edit: false, saved: null })
      })
      .catch(() => {})
  }
  const applyCmd = c => {
    if (c.cmd === 'open') setOpen(true)
    else if (c.cmd === 'close') setOpen(false)
    else if (c.cmd === 'expand' && c.path) expandChain(c.path)
    else if (c.cmd === 'collapse' && c.path) setOpenDirs(s => { const t = new Set(s); t.delete(c.path); return t })
    else if (c.cmd === 'select' && c.path) doSelect(c.path)
    else if (c.cmd === 'close_file') { setView(null); setSel(null) }
    else if (c.cmd === 'reload') reloadSel()
    else if (c.cmd === 'full') setFull(c.arg === 'on')
  }
  // поллер: 300 мс; сетевые ошибки тишины (сервер лёг — не спамим)
  useEffect(() => {
    let stop = false, busy = false
    const tick = () => {
      if (stop || busy) return
      busy = true
      apiGet(API + '/api/ui/next')
        .then(c => { busy = false; if (!stop && c && c.cmd) applyCmd(c) })
        .catch(() => { busy = false })
    }
    const iv = setInterval(tick, 300)
    return () => { stop = true; clearInterval(iv) }
  }, [])
  // карта базовых состояний каждого объекта дерева (решение пользователя 29.11.2026):
  // папка -> open|closed (по openDirs), файл -> open только если его модалка открыта
  const objectStates = () => {
    const t = treeRef.current
    if (!t) return {}
    const out = {}
    const walk = n => {
      for (const c of n.children || []) {
        if (c.type === 'dir') {
          out[c.path] = openDirs.has(c.path) ? 'open' : 'closed'
          walk(c)
        } else {
          out[c.path] = (view && info && info.path === c.path) ? 'open' : 'closed'
        }
      }
    }
    walk(t)
    return out
  }
  // список свежих объектов для проверки градиента: path -> t (1 только что, 0 на границе 2 ч)
  const recentList = () => {
    if (!treeRef.current) return []
    const now = Date.now() / 1000, out = []
    const walk = n => {
      for (const c of n.children || []) {
        if (c.mtime && now - c.mtime < RECENT_S)
          out.push({ path: c.path, t: +(1 - (now - c.mtime) / RECENT_S).toFixed(2) })
        if (c.children) walk(c)
      }
    }
    walk(treeRef.current)
    return out.sort((a, b) => b.t - a.t).slice(0, 12)
  }
  // репортёр: debounce 200 мс после любого изменения состояния
  useEffect(() => {
    const t = setTimeout(() => apiGet(API + '/api/ui/state', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ open, full, openDirs: [...openDirs], selected: view && info ? info.path : null,
                             tree_w: treeW, recent: recentList(), objects: objectStates() })
    }).catch(() => {}), 200)
    return () => clearTimeout(t)
  }, [open, full, openDirs, sel, view, info, treeW])

  const load = () => {
    setErr(false)
    apiGet(API + '/api/tree?full=' + (full ? '1' : '0'))
      .then(t => {
        // контракт serve.py: {root: имя, children: […]}; свод считаем сами
        const root = { name: t.root || 'root', path: '', type: 'dir', children: t.children || [] }
        const walk = n => {
          let d = 0, f = 0
          for (const c of n.children || []) {
            if (c.type === 'dir') { const r = walk(c); d += r.d + 1; f += r.f }
            else { c.size = Number(c.size) || 0; f += 1 }
          }
          n.files = f
          return { d, f }
        }
        const r = walk(root)
        setStats({ files: r.f })
        treeRef.current = root
        setTree(root)
        setOpenDirs(new Set(['']))
        if (pendingSel.current) { const p = pendingSel.current; pendingSel.current = null; doSelect(p) }
      })
      .catch(() => setErr(true))
  }
  useEffect(() => { if (open) load() }, [full, open])
  useEffect(() => { try { localStorage.setItem(LS_FULL, full ? '1' : '0') } catch (e) {} }, [full])
  // позиция всегда дефолтная при каждом открытии (размер при этом сохраняется)
  useEffect(() => { if (open) setPos(null) }, [open])

  const commitSize = () => {
    const el = panelRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const w = Math.round(r.width), h = Math.round(r.height)
    setSize(s => {
      if (s.w === w && s.h === h) return s
      try { localStorage.setItem(LS_SIZE, JSON.stringify({ w, h })) } catch (e) {}
      return { w, h }
    })
  }

  const startDrag = e => {
    if (e.target.closest('input,button,label')) return
    const el = panelRef.current
    if (!el) return
    const start = el.getBoundingClientRect()
    setPos({ x: start.left, y: start.top })
    const sx = e.clientX, sy = e.clientY
    dragRef.current = true
    const onMove = ev => {
      const w = start.width, h = start.height
      const x = Math.min(Math.max(start.left + ev.clientX - sx, 8), window.innerWidth - w - 8)
      const y = Math.min(Math.max(start.top + ev.clientY - sy, 8), window.innerHeight - h - 8)
      setPos({ x, y })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      dragRef.current = false
      commitSize()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const pick = n => {
    setSel(n.path)
    setView(null)
    apiGet(API + '/api/file?path=' + encodeURIComponent(n.path))
      .then(d => {
        setInfo(d)
        if (d.editable) setView({ content: d.content, orig: d.content, edit: false, saved: null })
      })
      .catch(() => setErr(true))
  }
  const closeView = () => { setInfo(null); setView(null); setSel(null) }

  // textarea срезает завершающий перевод строки файла — возвращаем его,
  // иначе сохранение меняет конец файла (найдено E2E-тестом 29.11.2026).
  const keepEol = (next, orig) =>
    (orig.endsWith('\n') && !next.endsWith('\n')) ? next + '\n' : next;
  const save = () => {
    const content = keepEol(view.content, view.orig);
    apiGet(API + '/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: info.path, content })
    })
      .then(() => {
        setView(v => ({ ...v, content, orig: content, saved: 'ok' }))
        setTimeout(() => setView(v => (v ? { ...v, saved: null } : v)), 1600)
      })
      .catch(() => setView(v => (v ? { ...v, saved: 'err' } : v)))
  }
  const revert = () => setView(v => ({ ...v, content: v.orig, edit: false }))

  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape') return
      if (view && view.edit) revert()
      else if (info) closeView()
      else setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view, info, setOpen])

  if (!open) return null
  const term = filter.trim()
  const f = term.length >= 2 ? term.toLowerCase() : ''

  const style = { width: size.w + 'px', height: size.h + 'px' }
  if (pos) { style.left = pos.x + 'px'; style.top = pos.y + 'px'; style.transform = 'none' }

  return jsxs('div', { className: 'htv-root', children: [
    jsxs('div', { className: 'htv-panel', ref: panelRef, style, onPointerUp: commitSize, children: [
      // строка панели — перетаскивание за неё
      jsxs('div', { className: 'htv-bar', onPointerDown: startDrag, children: [
        jsx('span', { className: 'htv-title', children: '🗂 Харнес · файлы' }),
        tree && stats ? jsx('span', { className: 'htv-stat', children: ' ' + plural(stats.files, 'файл', 'файла', 'файлов') }) : null,
        err ? jsx('span', { className: 'htv-stat', children: ' · сервер недоступен' }) : null,
        jsx('span', { className: 'htv-spacer' }),
        jsx('input', { className: 'htv-search', placeholder: 'фильтр по имени…', value: filter,
          onChange: e => setFilter(e.target.value), onPointerDown: e => e.stopPropagation() }),
        jsxs('label', { className: 'htv-lbl', children: [
          jsx('input', { type: 'checkbox', checked: full, onChange: e => setFull(e.target.checked) }),
          'всё дерево'
        ] }),
        jsx('button', { className: 'htv-btn ghost', type: 'button', title: 'Обновить', onClick: load, children: '⟳' }),
        jsx('button', { className: 'htv-btn ghost', type: 'button', title: 'Свернуть в хедер',
          onClick: () => { haptic('tap'); setOpen(false) }, children: '✕' })
      ] }),
      // тело
      jsxs('div', { className: 'htv-body', children: [
        err && !tree
          ? jsx('div', { className: 'htv-ph', style: { flex: 1 }, children: jsxs('div', { className: 'htv-off', children: [
              'Сервер файлов не запущен. Запустить:',
              jsx('div', { style: { marginTop: 8 }, children: jsx('code', { children: 'python3 ~/MyAiWorkspace/harness-tree-viewer/serve.py' }) }),
              jsx('button', { className: 'htv-btn', style: { marginTop: 10 }, type: 'button',
                onClick: () => navigator.clipboard && navigator.clipboard.writeText('python3 ~/MyAiWorkspace/harness-tree-viewer/serve.py'),
                children: 'Скопировать команду' })
            ] }) })
          : jsxs('div', { style: { display: 'contents' }, children: [
              jsx('div', { className: 'htv-tree', ref: treeBoxRef, style: treeW ? { width: treeW + 'px' } : undefined, children: tree ? jsx(Node, {
                n: tree, depth: 0, open: openDirs, setOpen: setOpenDirs, filter: f, sel, pick
              }) : jsx('div', { className: 'htv-empty', style: { padding: 10 }, children: '…' }) }),
              view
                ? jsxs('div', { className: 'htv-view', children: [
                    jsxs('div', { className: 'htv-vbar', children: [
                      jsxs('label', { className: 'htv-lbl', children: [
                        jsx('input', { type: 'checkbox', checked: view.edit,
                          onChange: e => setView(v => ({ ...v, edit: e.target.checked })) }),
                        'режим редактирования'
                      ] }),
                      view.content !== view.orig ? jsx('span', { className: 'htv-warn', children: '● несохранённые изменения' }) : null,
                      jsx('span', { className: 'htv-spacer' }),
                      view.content !== view.orig && !view.edit
                        ? jsx('button', { className: 'htv-btn ghost', type: 'button', onClick: revert, children: '↩ откатить' })
                        : null,
                      view.edit
                        ? jsx('button', { className: 'htv-btn' + (view.content === view.orig ? ' ghost' : ' htv-save'), type: 'button',
                            disabled: view.content === view.orig, onClick: save, children: 'Сохранить' })
                        : null,
                      jsx('button', { className: 'htv-btn ghost', type: 'button', title: 'Закрыть файл (Esc)',
                        onClick: closeView, children: '✕' })
                    ] }),
                    view.edit
                      ? jsx('textarea', { className: 'htv-ta', spellCheck: false, value: view.content,
                          onChange: e => setView(v => ({ ...v, content: e.target.value })) })
                      : jsx('pre', { className: 'htv-code', dangerouslySetInnerHTML: { __html: codeHtml(view.content, term && (info.path.split('/').pop() || '').includes(term) ? term : '') } }),
                    view.saved === 'ok' ? jsx('div', { className: 'htv-toast', children: 'Сохранено на диск' }) : null,
                    view.saved === 'err' ? jsx('div', { className: 'htv-toast', style: { background: 'var(--htv-err)' }, children: 'Ошибка сохранения' }) : null
                  ] })
                : info
                  ? jsx('div', { className: 'htv-ph', children: jsxs('div', { children: [
                      info.note || 'Просмотр этого файла недоступен',
                      jsx('button', { className: 'htv-btn ghost', type: 'button', style: { marginTop: 10 },
                        onClick: closeView, children: 'Закрыть' })
                    ] }) })
                  : jsx('div', { className: 'htv-ph', children: jsxs('div', { children: [
                      '← выбери файл в дереве',
                      jsx('div', { style: { fontSize: '11.5px', marginTop: 4 }, children: 'содержимое откроется прямо здесь' })
                    ] }) })
            ] })
      ] })
    ] })
  ] })
}

// ---- чип в хедере ----
function HeaderChip() {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(LS_OPEN) === '1' } catch (e) { return false }
  })
  useEffect(() => { try { localStorage.setItem(LS_OPEN, open ? '1' : '0') } catch (e) {} }, [open])
  return jsxs('div', { style: { display: 'contents' }, children: [
    jsx(Tip, {
      label: open ? 'Файлы харнеса — скрыть (Esc)' : 'Файлы харнеса — открыть дерево',
      children: jsx('button', {
        className: 'htv-chip' + (open ? ' on' : ''),
        type: 'button',
        onClick: () => { haptic('tap'); setOpen(o => !o) },
        children: '🗂 Харнес'
      })
    }),
    jsx(TreeApp, { open, setOpen })
  ] })
}

export default {
  id: ID,
  name: 'Harness Files',
  register(ctx) {
    // Чип живёт в хедере чата (titleBar.right) и не размонтируется при навигации.
    ctx.register({
      id: 'chip',
      area: 'titleBar.right',
      order: 140,
      render: () => jsx(HeaderChip, {})
    })
  }
}
