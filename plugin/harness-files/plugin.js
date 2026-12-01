/**
 * harness-files — дерево файлов харнеса, намертво в интерфейсе чата.
 * База дизайна — релиз v1.3.0 (htm/React): чип в хедере, плавающая панель,
 * градиент свежести, мост /api/ui. Поверх — мультихарнес (30.11.2026):
 * кнопка «+ харнес», секции с цветными шапками, h-параметр file/save.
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
let Pctx = null  // контекст плагина: ctx.os.openExternal для кнопки Start
// порядковый номер репорта: сервер отбрасывает опоздавшие. Хранится в
// localStorage — при перемонтировании счётчик не обнуляется, иначе новые
// репорты (seq с нуля) сервер отбрасывал бы как устаревшие.
let rptSeq = parseInt(localStorage.getItem('htv.rseq') || '0', 10) || 0
// личность экземпляра: генерируется при загрузке и НЕ сохраняется.
// Смена inst говорит broker'у, что это свежий экземпляр и его seq
// начинается заново — ворота сбрасываются (иначе перезагрузка плагина
// с чистым localStorage замораживает панель навсегда).
const INST = Math.random().toString(36).slice(2, 10)
const LS_OPEN = 'htv.open'
const LS_FULL = 'htv.full'
const LS_SHOW_DIRS = 'htv.showdirs'   // показывать папки (комбинируемый фильтр, 02.12.2026)
const LS_SHOW_FILES = 'htv.showfiles' // показывать файлы; оба включены — ограничений нет
const LS_EXPANDHITS = 'htv.expandhits'  // содержимое найденной папки целиком (фича 02.12.2026)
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
  /* палитра ui-palette-spec: 1 акцент + 6 различимых тонов харнесов */
  --htv-h1:#4f8cff; --htv-h2:#2f9e63; --htv-h3:#d9822b;
  --htv-h4:#a06bd4; --htv-h5:#c9557a; --htv-h6:#3fa7b8;
  --htv-neon:#c8e94f; /* фирменный салатовый Bunny (тот же тон, что градиент свежести) */
}
.htv-chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 9px;border-radius:7px;
  border:1px solid transparent;background:transparent;color:var(--htv-neon);font:600 12px/1 inherit;cursor:pointer;
  animation:htv-neon 4.5s ease-in-out infinite alternate}
.htv-chip:hover{background:var(--chrome-action-hover,rgba(128,128,128,.14))}
.htv-chip.on{border-color:var(--htv-acc)}
/* медленный неон: дыхание свечения без резких вспышек; покой — по prefers-reduced-motion */
@keyframes htv-neon{
  from{text-shadow:0 0 2px rgba(200,233,79,.25);opacity:.85}
  to{text-shadow:0 0 8px rgba(200,233,79,.85),0 0 18px rgba(200,233,79,.35);opacity:1}}
@media (prefers-reduced-motion: reduce){.htv-chip{animation:none;text-shadow:0 0 6px rgba(200,233,79,.5)}}
/* пометка на удаление и своя модалка подтверждения (не системная) */
.htv-row.marked .htv-nm{text-decoration:line-through;opacity:.65}
.htv-mark{margin-left:auto;accent-color:var(--htv-err);cursor:pointer}
.htv-delmask{position:fixed;inset:0;z-index:1300;background:rgba(8,10,14,.55);display:flex;align-items:center;justify-content:center}
.htv-del{min-width:300px;max-width:70%;max-height:70%;overflow:auto;background:var(--htv-bg);border:1px solid var(--htv-err);border-radius:10px;padding:14px;color:var(--htv-fg)}
.htv-del ul{margin:8px 0;padding-left:18px}
.htv-btn.danger{border-color:var(--htv-err);color:var(--htv-err)}
.htv-btn.neon{border-color:var(--htv-neon);color:var(--htv-neon)}
/* позиция по умолчанию — по центру; во время перетаскивания comes inline left/top */
.htv-panel{position:fixed;left:50%;transform:translateX(-50%);top:44px;z-index:1200;
  max-width:calc(100vw - 24px);min-width:480px;min-height:300px;resize:both;
  display:flex;flex-direction:column;border:1px solid var(--htv-acc);border-radius:12px;
  background:var(--htv-bg);color:var(--htv-fg);overflow:hidden;
  box-shadow:0 18px 48px rgba(0,0,0,.45),0 0 22px color-mix(in srgb,var(--htv-acc) 22%,transparent)}
.htv-bar{display:flex;align-items:center;gap:10px;padding:0 12px;height:38px;flex:none;
  border-bottom:1px solid color-mix(in srgb,var(--htv-acc) 45%,var(--htv-line));cursor:grab;user-select:none;
  background:linear-gradient(90deg,
    color-mix(in srgb,var(--htv-acc) 26%,transparent) 0%,
    color-mix(in srgb,var(--htv-acc) 12%,transparent) 45%,
    color-mix(in srgb,var(--htv-acc) 4%,transparent) 100%)}
.htv-bar:active{cursor:grabbing}
.htv-title{font:600 13px/1 inherit}
.htv-stat{font:400 11px/1 inherit;color:var(--htv-mut)}
.htv-spacer{flex:1}
.htv-search{height:26px;width:200px;border-radius:7px;border:1px solid var(--htv-line);background:transparent;
  color:var(--htv-fg);padding:0 8px;font:400 12px/1 inherit;outline:none}
.htv-search:focus{border-color:var(--htv-acc)}
/* строка добавления харнеса — вместо нативного диалога (он не показывается из LaunchAgent) */
.htv-addrow{display:flex;align-items:center;gap:8px;padding:0 12px;height:36px;flex:none;
  border-bottom:1px solid var(--htv-line);background:color-mix(in srgb,var(--htv-acc) 6%,transparent)}
.htv-addrow input{flex:1;min-width:0}
.htv-addrow .err{color:var(--htv-warn);font:400 11px/1 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.htv-bpath{flex:1;min-width:0;color:var(--htv-mut);font:400 11px/1 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.htv-lbl{display:inline-flex;align-items:center;gap:6px;font:400 12px/1 inherit;color:var(--htv-mut);cursor:pointer;user-select:none}
/* выпадашка опций поиска и показа (фича пользователя 02.12.2026) */
.htv-ddwrap{position:relative;display:inline-flex}
.htv-ddmask{position:absolute;inset:0;z-index:39}
.htv-dd{position:absolute;top:30px;right:0;z-index:40;min-width:250px;display:flex;flex-direction:column;gap:9px;
  padding:10px 12px;border-radius:9px;background:var(--htv-bg);border:1px solid var(--htv-acc);
  box-shadow:0 12px 32px rgba(0,0,0,.35)}
/* шестерёнка: салатовый как у «+H» и медленное вращение, когда включена любая
   опция (фича 02.12.2026; цвет по команде пользователя 02.12.2026) */
.htv-gear{display:inline-block;font-size:15px;line-height:1;transition:transform .3s}
.htv-btn.on{border-color:var(--htv-neon);color:var(--htv-neon)}
.htv-btn.on .htv-gear{animation:htv-spin 6s linear infinite}
@keyframes htv-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.htv-btn.on .htv-gear{animation:none}}
.htv-btn{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:7px;
  border:1px solid var(--htv-line);background:transparent;color:var(--htv-fg);font:500 12px/1 inherit;cursor:pointer}
.htv-btn:hover{background:var(--chrome-action-hover,rgba(128,128,128,.14))}
.htv-btn.pri{background:var(--htv-acc);border-color:var(--htv-acc);color:#fff}
.htv-btn.ghost{border:none;color:var(--htv-mut)}
.htv-body{display:flex;min-height:0;flex:1}
.htv-tree{width:clamp(220px,32%,380px);flex:none;border-right:1px solid var(--htv-line);overflow:auto;padding:6px 0}
/* шапка харнеса: цветной тон из --hcolor, визуальная граница между харнесами */
.htv-hd{display:flex;align-items:center;gap:7px;padding:5px 10px;margin:2px 0;cursor:pointer;user-select:none;
  border-left:3px solid var(--hcolor);background:color-mix(in srgb,var(--hcolor) 12%,transparent)}
.htv-hd:hover{background:color-mix(in srgb,var(--hcolor) 20%,transparent)}
.htv-hn{font:600 12px/1.4 inherit;color:var(--hcolor);white-space:nowrap}
.htv-row{display:flex;align-items:center;gap:6px;padding:3px 10px;cursor:pointer;white-space:nowrap;border-radius:0}
.htv-row:hover{background:var(--chrome-action-hover,rgba(128,128,128,.12))}
.htv-row.sel{background:color-mix(in srgb,var(--htv-acc) 22%,transparent)}
/* ✕ «убрать из списка» — доступен всегда, виден при наведении на строку */
.htv-x{margin-left:auto;opacity:0;cursor:pointer;font-size:11px;padding:0 6px;
  color:var(--muted-foreground);flex:none}
.htv-row:hover .htv-x{opacity:.75}
.htv-hd:hover .htv-x{opacity:.75}
.htv-x:hover{color:var(--htv-err);opacity:1}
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

// Ключ дерева — 'hid/path'. Наружу (репорт, команды) default-харнес уходит
// без префикса: внешний контракт api-01 и описания скилла не меняются.
const bare = k => (k.startsWith('default/') ? k.slice('default/'.length) : k)
const splitKey = k => {
  const i = k.indexOf('/')
  return i === -1 ? { hid: k, path: '' } : { hid: k.slice(0, i), path: k.slice(i + 1) }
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

// ---- недавно изменённые (29.11.2026) ----
const RECENT_S = 2 * 3600
/* Русская форма множественного числа: 1 файл, 2 файла, 5 файлов (29.11.2026). */
const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100
  return n + ' ' + (m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many)
}
// ---- дерево (ключи узлов — hid/path) ----
function Node({ n, depth, open, setOpen, filter, showDirs, showFiles, expandHits, sel, pick, markOn, markedSet, toggleMark, hideNode }) {
  const key = n.hid + '/' + n.path
  // Фильтр (правило пользователя 02.12.2026): остаются только объекты,
  // имя которых НАЧИНАЕТСЯ с введённой последовательности, любая длина от 1.
  const hit = filter && n.name.toLowerCase().startsWith(filter)
  // Путь к совпадению серым рядом: предков-контейнеров в списке нет,
  // адрес должен быть виден на самой строке (02.12.2026).
  const parentPath = n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : ''
  // градиент свежести (правило пользователя 30.11.2026): 0 мин -> жёлто-зелёное свечение,
  // 2 ч -> тусклый зелёный, дальше обычный цвет
  const age = n.mtime ? Date.now() / 1000 - n.mtime : 1e12
  const t = Math.max(0, 1 - age / RECENT_S)
  const rowCls = 'htv-row' + (n.type === 'dir' ? ' dir' : '')
    + (sel === key ? ' sel' : '') + (t > 0 ? ' recent' : '')
    + (markedSet && markedSet.has(key) ? ' marked' : '')
  const pad = { paddingLeft: 10 + depth * 14 + 'px' }
  const rowStyle = t > 0 ? Object.assign({}, pad, { '--htv-beam-o': t.toFixed(2) }) : pad
  const nmStyle = t > 0 ? {
    color: `color-mix(in srgb, #c8e94f ${Math.round(t * 100)}%, #1e6b40)`,
    textShadow: t > 0.12 ? `0 0 ${Math.round(2 + 7 * t)}px rgba(200,233,79,${(0.55 * t).toFixed(2)})` : 'none'
  } : undefined
  if (n.type === 'dir') {
    const op = open.has(key)
    // kids уже отсортированы сервером (папки первыми, имена по алфавиту).
    // «всё в найденной папке»: у совпавшей папки дети рисуются без фильтра —
    // всё её дерево целиком (фича пользователя 02.12.2026).
    const kidFilter = (expandHits && hit) ? '' : filter
    const kids = (n.children || [])
      .map(c => jsx(Node, { n: c, depth: depth + 1, open, setOpen, filter: kidFilter, showDirs, showFiles, expandHits, sel, pick,
        markOn, markedSet, toggleMark, hideNode }, c.hid + '/' + c.path))
    // «папки» выключены: строки папок скрыты, обход идёт всегда — файлы
    // видны плоским списком (комбинируемые чекбоксы, 02.12.2026).
    if (!showDirs) {
      return kids.length ? jsx('div', { children: kids }, key) : null
    }
    // Предок без совпадения строку не получает — подходящие потомки
    // поднимаются вверх (правило пользователя 02.12.2026: в списке только совпадения).
    if (filter && !hit) {
      return kids.length ? jsx('div', { children: kids }, key) : null
    }
    const show = filter || op
    return jsxs('div', {
      children: [
        jsxs('div', {
          className: rowCls, style: rowStyle, 'data-htv': key,
          onClick: () => { haptic('tap'); setOpen(s => { const t = new Set(s); t.has(key) ? t.delete(key) : t.add(key); return t }) },
          children: [
            jsx('span', { className: 'htv-arw' + (show && !filter ? ' op' : ''), children: '▶' }),
            jsx('span', { className: 'htv-nm dir', style: nmStyle, children: '📁 ' + n.name }),
            jsx('span', { className: 'htv-cnt', children: filter ? parentPath : plural(n.files || 0, 'файл', 'файла', 'файлов') }),
            markOn ? jsx('input', { type: 'checkbox', className: 'htv-mark', checked: markedSet.has(key),
              title: 'пометить на удаление', onClick: e => e.stopPropagation(),
              onChange: () => toggleMark(key) }) : null,
            // убрать из списка целиком (папка — с поддеревом), без чекбокса
            // редактирования; с диска не удаляется (запрос пользователя 30.11.2026)
            hideNode ? jsx('span', { className: 'htv-x', title: 'убрать из списка',
              onClick: e => { e.stopPropagation(); hideNode(n) }, children: '✕' }) : null
          ]
        }),
        show ? jsx('div', { children: kids }) : null
      ]
    })
  }
  if (!showFiles) return null  // «файлы» выключены: файловые строки скрыты (02.12.2026)
  if (filter && !hit) return null
  return jsxs('div', {
    className: rowCls, style: rowStyle, 'data-htv': key,
    onClick: () => { haptic('tap'); pick(n) },
    children: [
      jsx('span', { className: 'htv-nm', style: nmStyle, children: ['📄 ', n.name] }),
      filter ? jsx('span', { className: 'htv-cnt', children: parentPath }) : null,
      markOn ? jsx('input', { type: 'checkbox', className: 'htv-mark', checked: markedSet.has(key),
        title: 'пометить на удаление', onClick: e => e.stopPropagation(),
        onChange: () => toggleMark(key) }) : null,
      hideNode ? jsx('span', { className: 'htv-x', title: 'убрать из списка',
        onClick: e => { e.stopPropagation(); hideNode(n) }, children: '✕' }) : null
    ]
  })
}

// ---- панель ----
function TreeApp({ open, setOpen }) {
  // H: [{id,name,path,builtin,tree,files,open:Set,collapsed}] — по одному элементу на харнес
  const [H, setH] = useState([])
  const [stats, setStats] = useState(null)
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)                   // строка ввода пути нового харнеса
  const [addPath, setAddPath] = useState('')
  const [addErr, setAddErr] = useState('')
  const [addDirs, setAddDirs] = useState([])
  const [addParent, setAddParent] = useState(null)
  const [full, setFull] = useState(() => localStorage.getItem(LS_FULL) === '1')
  // «папки» / «файлы» — обычные включатели типа, комбинируются (правка
  // пользователя 02.12.2026: слово «только» убрано, оба могут быть включены).
  // Значение чекбокса живёт сразу; тяжёлый перерисов дерева отложен на 120 мс,
  // чтобы клик не подвисал (найдено пользователем 02.12.2026).
  const [dirOn, setDirOn] = useState(() => localStorage.getItem(LS_SHOW_DIRS) !== '0')
  const [fileOn, setFileOn] = useState(() => localStorage.getItem(LS_SHOW_FILES) !== '0')
  const [showDirs, setShowDirs] = useState(dirOn)
  const [showFiles, setShowFiles] = useState(fileOn)
  useEffect(() => {
    const t = setTimeout(() => {
      setShowDirs(dirOn); setShowFiles(fileOn)
      try {
        localStorage.setItem(LS_SHOW_DIRS, dirOn ? '1' : '0')
        localStorage.setItem(LS_SHOW_FILES, fileOn ? '1' : '0')
      } catch (e) {}
    }, 120)
    return () => clearTimeout(t)
  }, [dirOn, fileOn])
  // «всё в найденной папке»: совпала папка — показываем её дерево целиком.
  const [expandHits, setExpandHits] = useState(() => localStorage.getItem(LS_EXPANDHITS) === '1')
  const [dd, setDD] = useState(false)  // выпадашка опций открыта (не сохраняется)
  const [sel, setSel] = useState(null)              // ключ 'hid/path'
  const [info, setInfo] = useState(null)            // ответ /api/file (содержит h)
  const [view, setView] = useState(null)            // {content,orig,edit,saved} — просмотр/правка файла
  const [marked, setMarked] = useState(new Set())   // пометка на удаление, ключ 'hid/path'
  const [delOpen, setDelOpen] = useState(false)     // своя модалка подтверждения (не системная)
  const [delErr, setDelErr] = useState('')
  const [excluded, setExcluded] = useState({})      // {hid: [rel/путь]} — убрано из списка (30.11.2026)
  const [hiddenOpen, setHiddenOpen] = useState(false) // режим «убранное» со списком возврата
  const [err, setErr] = useState(false)
  const errSinceRef = useRef(0)                     // когда сервер перестал отвечать (0 = отвечает)
  const [startFail, setStartFail] = useState(false) // openExternal не смог — показать команду
  const [rTick, setRTick] = useState(0)             // пинг перерисовки для порога 6 с
  const [size, setSize] = useState(readSize)        // {w,h} — переживает закрытие (LS_SIZE)
  const [pos, setPos] = useState(null)              // {x,y} — только в текущем открытии; всегда null при старте
  const panelRef = useRef(null)
  const dragRef = useRef(null)
  const hRef = useRef(null)                         // H для поллера и репортёра (без стел-клозуры)

  // градиент гаснет по-настоящему: переоценка свежести раз в минуту
  useEffect(() => {
    const iv = setInterval(() => setH(list => (list.length ? list.map(x => Object.assign({}, x)) : list)), 60000)
    return () => clearInterval(iv)
  }, [])
  // ---- мост управления /api/ui (design 2026-11-29): внешние команды = клики ----
  const pendingSel = useRef(null)
  // номер загрузки: ответ устаревшей load() не должен перетирать свежую
  const loadSeqRef = useRef(0)
  // адаптивная ширина дерева: по самому длинному видимому имени, потолок 25 символов
  const treeBoxRef = useRef(null)
  const [treeW, setTreeW] = useState(null)
  useLayoutEffect(() => {
    const box = treeBoxRef.current
    if (!box || !H.length) return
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
  }, [H, filter, full])
  // поллер живёт в замыкании первого рендера — свежие sel/view/info читаем только через ref
  const selRef = useRef(null), viewRef = useRef(null), infoRef = useRef(null)
  useEffect(() => { selRef.current = sel; viewRef.current = view; infoRef.current = info }, [sel, view, info])

  // правка одного харнеса без трогания остальных; patch — объект или
  // функция от свежего элемента (для open — как функциональный setState)
  const patchH = (id, patch) => setH(list => {
    const next = list.map(x => {
      if (x.id !== id) return x
      const p = typeof patch === 'function' ? patch(x) : patch
      return Object.assign({}, x, p)
    })
    hRef.current = next
    return next
  })
  const expandChain = (key, leaf = true) => {
    const { hid, path } = splitKey(key)
    setH(list => {
      const next = list.map(x => {
        if (x.id !== hid) return x
        const t = new Set(x.open)
        t.add(hid + '/')
        for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) t.add(hid + '/' + path.slice(0, i))
        if (leaf && path) t.add(key)   // лист — только для папок; файл в open не нужен
        return Object.assign({}, x, { open: t })
      })
      hRef.current = next
      return next
    })
  }
  const findNode = (h, path) => {
    const walk = n => {
      if (n.path === path) return n
      for (const c of n.children || []) { const f = walk(c); if (f) return f }
      return null
    }
    return walk(h.tree)
  }
  const scrollToRow = key => setTimeout(() => {
    const escKey = window.CSS && CSS.escape ? CSS.escape(key) : key
    const el = document.querySelector('[data-htv="' + escKey + '"]')
    if (el) el.scrollIntoView({ block: 'center' })
  }, 150)
  const doSelect = key => {
    expandChain(key, false)
    const { hid, path } = splitKey(key)
    const h = (hRef.current || []).find(x => x.id === hid)
    if (!h || !h.tree) { pendingSel.current = key; return }   // дождётся загрузки дерева
    const n = findNode(h, path)
    if (n && n.type !== 'dir') pick(n)
    scrollToRow(key)
  }
  // внешняя команда принимает путь без префикса default/ — приводим к ключу
  const toKey = k => {
    for (const h of hRef.current || []) if (k.startsWith(h.id + '/')) return k
    return 'default/' + k
  }
  // внешняя правка файла: перезапросить открытый файл;
  // несохранённую правку пользователя не перетираем
  const reloadSel = () => {
    const viewNow = viewRef.current, infoNow = infoRef.current
    if (!infoNow) return
    if (viewNow && viewNow.edit && viewNow.content !== viewNow.orig) return
    apiGet(API + '/api/file?h=' + encodeURIComponent(infoNow.h || 'default') +
           '&path=' + encodeURIComponent(infoNow.path))
      .then(d => {
        setInfo(d)
        if (d.editable) setView({ content: d.content, orig: d.content, edit: false, saved: null })
      })
      .catch(() => {})
  }
  const toggleMark = key => setMarked(s => { const t = new Set(s); t.has(key) ? t.delete(key) : t.add(key); return t })
  const doDelete = () => {
    // /api/delete принимает paths внутри одного корня — группируем по харнесу
    const byH = {}
    for (const k of marked) { const { hid, path } = splitKey(k); (byH[hid] = byH[hid] || []).push(path) }
    const entries = Object.entries(byH)
    Promise.all(entries.map(([hid, paths]) => apiGet(API + '/api/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ h: hid, paths }) })))
      .then(rs => {
        const errs = [], delKeys = []
        entries.forEach(([hid], i) => {
          const r = rs[i] || {}
          for (const p of r.deleted || []) delKeys.push(hid + '/' + p)
          for (const e of r.errors || []) errs.push(e.path + ': ' + e.error)
        })
        if (delKeys.length) {
          setMarked(s => { const t = new Set(s); for (const k of delKeys) t.delete(k); return t })
          // удалённый открытый файл закрываем, иначе в редакторе висит призрак
          if (info && delKeys.includes((info.h || 'default') + '/' + info.path)) { setInfo(null); setView(null); setSel(null) }
          load()
        }
        setDelErr(errs.join('; '))
        if (!errs.length) setDelOpen(false)
      })
      .catch(() => setDelErr('сервер недоступен'))
  }
  const applyCmd = c => {
    if (c.cmd === 'open') setOpen(true)
    else if (c.cmd === 'close') setOpen(false)
    else if (c.cmd === 'expand' && c.path) expandChain(toKey(c.path))
    else if (c.cmd === 'collapse' && c.path) {
      const key = toKey(c.path), { hid } = splitKey(key)
      const h = (hRef.current || []).find(x => x.id === hid)
      if (h) patchH(hid, { open: new Set([...h.open].filter(k => k !== key)) })
    }
    else if (c.cmd === 'select' && c.path) doSelect(toKey(c.path))
    else if (c.cmd === 'close_file') { setInfo(null); setView(null); setSel(null) }
    else if (c.cmd === 'reload') reloadSel()
    else if (c.cmd === 'tree_reload') load()
    else if (c.cmd === 'full') setFull(c.arg === 'on')
    else if (c.cmd === 'dd') setDD(c.arg === 'on')
    else if (c.cmd === 'show_dirs') setDirOn(c.arg === 'on')
    else if (c.cmd === 'show_files') setFileOn(c.arg === 'on')
    else if (c.cmd === 'expand_hits') setExpandHits(c.arg === 'on')
    else if (c.cmd === 'filter') setFilter(String(c.arg == null ? '' : c.arg))
    else if (c.cmd === 'edit') setView(v => (v ? { ...v, edit: c.arg === 'on' } : v))
    else if (c.cmd === 'content') setView(v => (v ? { ...v, edit: true, content: String(c.arg == null ? '' : c.arg) } : v))
    else if (c.cmd === 'save') { const v = viewRef.current; if (v && v.content !== v.orig) save() }
    else if (c.cmd === 'revert') { if (viewRef.current) revert() }
    else if (c.cmd === 'section' && c.arg) {
      const h = (hRef.current || []).find(x => x.id === c.arg)
      if (h) patchH(h.id, { collapsed: !h.collapsed })
    }
    else if (c.cmd === 'add_harness') {
      if (c.arg) submitAdd(String(c.arg))
      else openBrowse()
    }
    else if (c.cmd === 'add_close') addCancel()
    else if (c.cmd === 'add_path') browseCd(String(c.arg || ''))
    else if (c.cmd === 'add_up') browseUp()
    else if (c.cmd === 'add_submit') submitAdd(addPath)
    else if (c.cmd === 'pos') {
      if (c.arg === 'auto') setPos(null)
      else if (c.arg) {
        const m = String(c.arg).match(/^(-?\d+)\s*,\s*(-?\d+)$/)
        if (m) setPos({ x: Math.max(8, +m[1]), y: Math.max(8, +m[2]) })
      }
    }
    else if (c.cmd === 'size' && c.arg) {
      const m = String(c.arg).match(/^(\d+)\s*,\s*(\d+)$/)
      if (m) setSize({ w: Math.max(480, +m[1]), h: Math.max(300, +m[2]) })
    }
    else if (c.cmd === 'treew' && c.arg) {
      const w = parseInt(c.arg, 10)
      if (w) setTreeW(Math.max(200, Math.min(w, window.innerWidth - 100)))
    }
    else if (c.cmd === 'mark' && c.path) {
      const key = toKey(c.path)
      setMarked(s => { const t = new Set(s); c.arg === 'off' ? t.delete(key) : t.add(key); return t })
    }
    else if (c.cmd === 'unmark_all') setMarked(new Set())
    else if (c.cmd === 'del') { if (marked.size) { setDelErr(''); setDelOpen(true) } }
    else if (c.cmd === 'del_yes') doDelete()
    else if (c.cmd === 'del_no') { setDelOpen(false); setDelErr('') }
    else if ((c.cmd === 'hide' || c.cmd === 'unhide') && c.path) {
      // arg/path — ключ дерева 'hid/rel/путь'; hid = до первого '/'
      const key = toKey(c.path)
      const i = key.indexOf('/')
      if (i > 0) {
        const hid = key.slice(0, i), rel = key.slice(i + 1)
        c.cmd === 'hide' ? hideNode({ hid, path: rel }) : unhide(hid, rel)
      }
    }
    else if (c.cmd === 'hide_show') setHiddenOpen(true)
    else if (c.cmd === 'hide_hide') setHiddenOpen(false)
    else if (c.cmd === 'unhide_all') unhideAll()
  }
  // полллер держит applyCmd первой отрисовки — зовём через ref, иначе
  // save/view в новых командах читают устаревшее замыкание
  const applyCmdRef = useRef(null)
  useEffect(() => { applyCmdRef.current = applyCmd })
  // одиночный экземпляр: после hot-reload старый экземпляр не должен есть очередь
  // команд и портить репорт — активен только последний смонтированный
  const tokenRef = useRef(null)
  useEffect(() => { const my = {}; tokenRef.current = my; window.__HTV_ACTIVE = my }, [])
  // поллер: 300 мс; сетевые ошибки тишины (сервер лёг — не спамим)
  useEffect(() => {
    let stop = false, busy = false
    const my = tokenRef.current
    const tick = () => {
      if (stop || busy) return
      if (window.__HTV_ACTIVE !== my) { stop = true; clearInterval(iv); return }
      busy = true
      apiGet(API + '/api/ui/next')
        .then(c => { busy = false; if (!stop && c && c.cmd && applyCmdRef.current) applyCmdRef.current(c) })
        .catch(() => { busy = false })
    }
    const iv = setInterval(tick, 300)
    return () => { stop = true; clearInterval(iv) }
  }, [])
  // карта базовых состояний каждого объекта дерева (решение пользователя 29.11.2026):
  // папка -> open|closed (по open харнеса), файл -> open только если он открыт;
  // ключи наружу — без префикса default/ (внешний контракт)
  const objectStates = () => {
    const out = {}
    for (const h of hRef.current || []) {
      if (!h.tree) continue
      const walk = n => {
        for (const c of n.children || []) {
          const key = c.hid + '/' + c.path
          if (c.type === 'dir') {
            out[bare(key)] = h.open.has(key) ? 'open' : 'closed'
            walk(c)
          } else {
            out[bare(key)] = (view && info && info.h === c.hid && info.path === c.path) ? 'open' : 'closed'
          }
        }
      }
      walk(h.tree)
    }
    return out
  }
  // список свежих объектов для проверки градиента: path -> t (1 только что, 0 на границе 2 ч)
  const recentList = () => {
    const now = Date.now() / 1000, out = []
    for (const h of hRef.current || []) {
      if (!h.tree) continue
      const walk = n => {
        for (const c of n.children || []) {
          if (c.mtime && now - c.mtime < RECENT_S)
            out.push({ path: bare(c.hid + '/' + c.path), t: +(1 - (now - c.mtime) / RECENT_S).toFixed(2) })
          if (c.children) walk(c)
        }
      }
      walk(h.tree)
    }
    return out.sort((a, b) => b.t - a.t).slice(0, 12)
  }
  // репортёр: debounce 200 мс после любого изменения состояния;
  // harnessIds — гейт ранящей версии (GET /api/ui/state)
  useEffect(() => {
    const t = setTimeout(() => {
      if (window.__HTV_ACTIVE !== tokenRef.current) return
      apiGet(API + '/api/ui/state', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inst: INST, seq: (rptSeq += 1, localStorage.setItem('htv.rseq', String(rptSeq)), rptSeq), open, full,
        show_dirs: dirOn, show_files: fileOn, expand_hits: expandHits,
        harnessIds: (hRef.current || []).map(x => x.id),
        openDirs: [...new Set(H.flatMap(x => [...x.open].map(bare)))],
        selected: info && info.path ? bare((info.h || 'default') + '/' + info.path) : null,
        filter: filter || '',
        edit: !!(view && view.edit),
        dirty: !!(view && view.content !== view.orig),
        sections_collapsed: (hRef.current || []).filter(x => x.collapsed).map(x => x.id),
        add_open: adding, add_path: addPath, add_err: addErr,
        hidden_open: hiddenOpen, dd_open: dd,
        marked: [...marked].map(bare), del_open: delOpen, del_err: delErr,
        server_err: err, pos: pos, size: size,
        tree_w: treeW, recent: recentList(), objects: objectStates() })
      }).catch(() => {})
    }, 200)
    return () => clearTimeout(t)
  }, [open, full, dirOn, fileOn, expandHits, dd, H, sel, view, info, treeW, filter, adding,
      addPath, addErr, err, pos, size, marked, delOpen, delErr])

  const load = () => {
    const ls = ++loadSeqRef.current
    apiGet(API + '/api/harnesses')
      .then(d => {
        if (ls !== loadSeqRef.current) return
        const hs = d.harnesses || []
        // список и шапки рисуются сразу; деревья подставляются по мере
        // готовности: один медленный харнес (целая домашняя папка сканируется
        // минуты) не блокирует остальные — раньше связка Promise.all
        // оставляла панель пустой навсегда
        const base = hs.map(h => ({ id: h.id, name: h.name, path: h.path,
                                     builtin: !!h.builtin, tree: null, files: 0,
                                     open: new Set([h.id + '/']), collapsed: false }))
        hRef.current = base
        setH(base.slice())
        setErr(false)
        errSinceRef.current = 0
        setStats({ harnesses: base.length, files: 0 })
        // список убранного — серверная правда, берём вместе с деревом
        apiGet(API + '/api/excludes').then(d => setExcluded(d.paths || {})).catch(() => {})
        hs.forEach(h => {
          apiGet(API + '/api/tree?full=' + (full ? '1' : '0') + '&h=' + encodeURIComponent(h.id))
            .then(t => {
              if (ls !== loadSeqRef.current) return
              // контракт serve.py: {root: имя, children: […]}; свод и hid проставляем сами
              const root = { name: h.name, path: '', type: 'dir', hid: h.id, children: t.children || [] }
              const walk = n => {
                let dd = 0, ff = 0
                for (const c of n.children || []) {
                  c.hid = h.id
                  if (c.type === 'dir') { const r = walk(c); dd += r.d + 1; ff += r.f }
                  else { c.size = Number(c.size) || 0; ff += 1 }
                }
                n.files = ff
                return { d: dd, f: ff }
              }
              const r = walk(root)
              const cur = hRef.current || []
              const i = cur.findIndex(x => x.id === h.id)
              if (i === -1) return
              cur[i] = Object.assign({}, cur[i], { tree: root, files: r.f })
              setH(cur.slice())
              setStats({ harnesses: cur.length, files: cur.reduce((s, x) => s + x.files, 0) })
              if (pendingSel.current && splitKey(pendingSel.current).hid === h.id) {
                const p = pendingSel.current; doSelect(p); pendingSel.current = null
              }
            })
            .catch(() => {})
        })
      })
      .catch(() => {
        if (ls !== loadSeqRef.current) return
        if (!errSinceRef.current) errSinceRef.current = Date.now()
        setErr(true)
      })
  }
  // автопереподключение: пока сервер не отвечает, пробуем каждые 1.5 с.
  // Заглушка «не запущен» показывается только после 6 с тишины — окно
  // планового рестарта сервиса пользователь не видит (запрос 30.11.2026).
  useEffect(() => {
    if (!err) return
    const t = setInterval(load, 1500)
    // единственный рендер по таймеру порога: через 6.2 с показать Start (Date.now() смотрим в рендере)
    const t2 = setTimeout(() => setRTick(t => t + 1), 6200)
    return () => { clearInterval(t); clearTimeout(t2) }
  }, [err])
  const startServer = () => {
    // мини-приложение (AppleScript -> launchctl kickstart): приложение
    // запускается всегда, в отличие от .command, который зависит от
    // пользовательского обработчика файлов (30.11: открывался Finder)
    const u = 'file:///Users/alexandrcherenkov/MyAiWorkspace/harness-tree-viewer/StartHTV.app'
    const p = Pctx && Pctx.os && Pctx.os.openExternal(u)
    Promise.resolve(p).then(ok => { if (!ok) setStartFail(true) }).catch(() => setStartFail(true))
  }
  // ---- выбор папки харнеса: встроенный менеджер папок прямо в панели ----
  // (запрос пользователя 30.11.2026: без модалки и без строки ввода —
  // навигация по файловой системе в правом окне панели)
  const browseCd = (p) => {
    apiGet(API + '/api/fsdirs' + (p ? '?path=' + encodeURIComponent(p) : ''))
      .then(d => { setAddPath(d.path); setAddParent(d.parent || null); setAddDirs(d.dirs || []); setAddErr('') })
      .catch(() => setAddErr('сервер недоступен'))
  }
  // поиск объекта по последовательности символов в имени вглубь от текущей
  // папки (правка пользователя 30.11.2026): папки и файлы
  const browseSearch = (term) => {
    const u = API + '/api/fsdirs' + (addPath ? '?path=' + encodeURIComponent(addPath) : '') +
      '&q=' + encodeURIComponent(term)
    apiGet(u)
      .then(d => {
        const found = d.objects || []
        if (d.truncated) found.push({ name: 'найдлено ' + found.length +
          ', обход остановлен (глубина 6) — уточни имя', path: null })
        setAddDirs(found); setAddErr('')
      })
      .catch(() => setAddErr('сервер недоступен'))
  }
  // поле имени в режиме +H: строка -> поиск вглубь (дебаунс), пусто -> список папок
  useEffect(() => {
    if (!adding) return undefined
    const term = filter.trim()
    const t = setTimeout(() => {
      if (term) browseSearch(term); else browseCd(addPath)
    }, 400)
    return () => clearTimeout(t)
  }, [filter, adding])
  // ---- убрать/вернуть объект из списка (без удаления с диска, 30.11.2026) ----
  const postExcl = (action, body) =>
    apiGet(API + '/api/excludes/' + action, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const hideNode = (n) => {
    if (!n || !n.path) return
    postExcl('add', { h: n.hid, path: n.path }).then(() => load()).catch(() => {})
  }
  const unhide = (hid, path) => {
    postExcl('remove', { h: hid, path }).then(() => load()).catch(() => {})
  }
  const unhideAll = () => {
    Object.keys(excluded || {}).forEach(hid => postExcl('clear', { h: hid }))
    setHiddenOpen(false)
    setTimeout(load, 150)
  }
  const hiddenCount = Object.values(excluded || {}).reduce((s, v) => s + (v ? v.length : 0), 0)
  const hiddenRows = () => {
    const names = {}
    for (const x of H) names[x.id] = x.name
    const rows = [jsxs('div', { className: 'htv-addrow', children: [
      jsx('button', { className: 'htv-btn', type: 'button', onClick: unhideAll, children: '↩ вернуть все' }),
      jsx('button', { className: 'htv-btn ghost', type: 'button', onClick: () => setHiddenOpen(false), children: '✕ к дереву' })
    ] }, 'hidden-bar')]
    // Фильтр в списке убранного — та же логика, что в дереве: начало имени
    // объекта (запрос пользователя 02.12.2026).
    const q = filter.trim().toLowerCase()
    for (const hid of Object.keys(excluded || {})) {
      for (const p of (excluded[hid] || [])) {
        const base = p === '.' ? 'вся папка' : p.slice(p.lastIndexOf('/') + 1)
        if (q && !base.toLowerCase().startsWith(q)) continue
        rows.push(jsxs('div', { className: 'htv-row', style: { paddingLeft: '10px' }, children: [
          jsx('span', { children: p === '.' ? '🗂 вся папка харнеса' : '👁 ' + p }),
          jsx('span', { className: 'htv-cnt', children: names[hid] || hid }),
          jsx('button', { className: 'htv-btn ghost', type: 'button',
            style: { marginLeft: 'auto' }, onClick: () => unhide(hid, p), children: '↩ вернуть' })
        ] }, hid + '/' + p))
      }
    }
    if (rows.length === 1) rows.push(jsx('div', { className: 'htv-ph', children: 'нет убранного' }, 'nohidden'))
    return rows
  }
  const openBrowse = () => { setAddErr(''); setAdding(true); browseCd(null) }
  const browseUp = () => { if (addParent) browseCd(addParent) }
  const addCancel = () => { setAdding(false); setAddPath(''); setAddErr(''); setAddDirs([]); setAddParent(null) }
  // добавление харнеса по явному пути: строка ввода в панели (диалог macOS не виден из LaunchAgent)
  const submitAdd = (p) => {
    const path = String(p || '').trim()
    if (!path) { setAddErr('укажи путь к папке'); return }
    apiGet(API + '/api/harnesses/add', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }) })
      .then(d => {
        if (d && d.harness) { setAdding(false); setAddPath(''); setAddErr(''); load() }
        else setAddErr((d && d.error) || 'ошибка добавления')
      })
      .catch(() => setAddErr('сервер недоступен'))
  }
  useEffect(() => { if (open) load() }, [full, open])
  useEffect(() => { try { localStorage.setItem(LS_FULL, full ? '1' : '0') } catch (e) {} }, [full])
  useEffect(() => { try { localStorage.setItem(LS_EXPANDHITS, expandHits ? '1' : '0') } catch (e) {} }, [expandHits])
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
    setSel(n.hid + '/' + n.path)
    setView(null)
    apiGet(API + '/api/file?h=' + encodeURIComponent(n.hid) + '&path=' + encodeURIComponent(n.path))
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
      body: JSON.stringify({ h: info.h || 'default', path: info.path, content })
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
  // Порога длины нет: одна буква тоже фильтрует (правило пользователя 02.12.2026).
  const f = term.toLowerCase()

  const style = { width: size.w + 'px', height: size.h + 'px' }
  if (pos) { style.left = pos.x + 'px'; style.top = pos.y + 'px'; style.transform = 'none' }

  return jsxs('div', { className: 'htv-root', children: [
    jsxs('div', { className: 'htv-panel', ref: panelRef, style, onPointerUp: commitSize, children: [
      // строка панели — перетаскивание за неё
      jsxs('div', { className: 'htv-bar', onPointerDown: startDrag, children: [
        jsx('span', { className: 'htv-title', children: 'Bunny Harness Manager' }),
        stats ? jsx('span', { className: 'htv-stat',
          children: ' ' + stats.harnesses + ' ' + plural(stats.harnesses, 'харнес', 'харнеса', 'харнесов') +
                    ' · ' + plural(stats.files, 'файл', 'файла', 'файлов') }) : null,
        err ? jsx('span', { className: 'htv-stat', children: ' · сервер недоступен' }) : null,
        jsx('span', { className: 'htv-spacer' }),
        jsx('input', { className: 'htv-search', placeholder: adding ? 'часть имени — поиск вглубь…' : 'фильтр по имени…', value: filter,
          onChange: e => setFilter(e.target.value), onPointerDown: e => e.stopPropagation() }),
        // Все настройки поиска и показа — в выпадашке со списком чекбоксов
        // (фича пользователя 02.12.2026). Открыто/закрыто — по кнопке; клик
        // мимо закрывает (маска под меню).
        jsxs('span', { className: 'htv-ddwrap', children: [
          jsx('button', { className: 'htv-btn ghost' + ((full || dirOn === false || fileOn === false || expandHits) ? ' on' : ''),
            type: 'button',
            title: (full || dirOn === false || fileOn === false || expandHits)
              ? 'Настройки поиска и показа — включена хотя бы одна опция'
              : 'Настройки поиска и показа',
            onClick: () => setDD(d => !d), children: [
              // U+FE0E — текстовое начертание: иначе macOS может рисовать цветной
              // эмодзи и CSS-цвет к глифу не применится.
              jsx('span', { className: 'htv-gear', children: '⚙\uFE0E' }), 'опции'
            ] }),
          dd ? jsxs('div', { className: 'htv-dd', children: [
            jsxs('label', { className: 'htv-lbl', title: 'Включая скрытые файлы и папки', children: [
              jsx('input', { type: 'checkbox', checked: full, onChange: e => setFull(e.target.checked) }),
              'всё дерево'
            ] }),
            jsxs('label', { className: 'htv-lbl', title: 'Показывать папки', children: [
              jsx('input', { type: 'checkbox', checked: dirOn, onChange: e => setDirOn(e.target.checked) }),
              'папки'
            ] }),
            jsxs('label', { className: 'htv-lbl', title: 'Показывать файлы', children: [
              jsx('input', { type: 'checkbox', checked: fileOn, onChange: e => setFileOn(e.target.checked) }),
              'файлы'
            ] }),
            jsxs('label', { className: 'htv-lbl', title: 'Совпала папка — показать её содержимое целиком', children: [
              jsx('input', { type: 'checkbox', checked: expandHits, onChange: e => setExpandHits(e.target.checked) }),
              'всё в найденной папке'
            ] }),
          ] }) : null
        ] }),
        dd ? jsx('div', { className: 'htv-ddmask', onPointerDown: e => { e.stopPropagation(); setDD(false) } }) : null,
        hiddenCount ? jsx('button', { className: 'htv-btn ghost', type: 'button',
          title: 'Убрано из списка: ' + hiddenCount + ' — показать и вернуть',
          onClick: () => setHiddenOpen(true), children: '👁 ' + hiddenCount }) : null,
        jsx('button', { className: 'htv-btn neon', type: 'button', title: 'Добавить харнес — указать путь к папке',
          onClick: openBrowse, children: '+H' }),
        jsx('button', { className: 'htv-btn ghost', type: 'button', title: 'Свернуть в хедер',
          onClick: () => { haptic('tap'); setOpen(false) }, children: '✕' })
      ] }),
      // строка ввода пути нового харнеса — вместо невидимого из LaunchAgent диалога macOS
      adding ? jsxs('div', { className: 'htv-addrow', children: [
        jsx('button', { className: 'htv-btn ghost', type: 'button', disabled: !addParent,
          title: 'вверх', onClick: browseUp, children: '⬆' }),
        jsx('span', { className: 'htv-bpath', title: addPath, children: addPath || '…' }),
        addErr ? jsx('span', { className: 'err', children: addErr }) : null,
        jsx('button', { className: 'htv-btn', type: 'button', disabled: !addPath,
          onClick: () => submitAdd(addPath),
          children: 'добавить ' + (addPath ? addPath.split('/').pop() : 'папку') }),
        jsx('button', { className: 'htv-btn ghost', type: 'button',
          onClick: addCancel, children: 'отмена' })
      ] }) : null,
      // тело
      jsxs('div', { className: 'htv-body', children: [
        err && !H.length
          ? (Date.now() - errSinceRef.current < 6000
              ? jsx('div', { className: 'htv-ph', style: { flex: 1 }, children: jsx('div', { className: 'htv-off', children: 'подключаюсь к серверу…' }) })
              : jsxs('div', { className: 'htv-ph', style: { flex: 1 }, children: [
                  jsxs('div', { className: 'htv-off', children: [
                    'Сервер остановлен.',
                    jsx('button', { className: 'htv-btn', style: { marginTop: 10 }, type: 'button',
                      onClick: startServer, children: 'Start' })
                  ] }),
                  startFail ? jsx('div', { className: 'htv-off', style: { marginTop: 10 }, children: jsxs('code', { children: 'launchctl bootstrap gui/501 ~/Library/LaunchAgents/com.cherenkov.htv.plist' }) }) : null
                ] }))
          : jsxs('div', { style: { display: 'contents' }, children: [
              jsx('div', { className: 'htv-tree', ref: treeBoxRef, style: treeW ? { width: treeW + 'px' } : undefined,
                children: hiddenOpen ? hiddenRows()
                  : adding ? (addDirs || []).map(d => {
                    if (!d.path) return jsx('div', { className: 'htv-ph',
                        style: { paddingLeft: '10px' }, children: d.name }, 'trunc')
                    // клик по файлу — перейти в его папку; по папке — войти
                    const go = () => browseCd(d.type === 'file'
                        ? d.path.slice(0, d.path.lastIndexOf('/')) : d.path)
                    const rel = filter.trim() && addPath &&
                        d.path.startsWith(addPath + '/') && d.path.length > addPath.length + 1
                        ? d.path.slice(addPath.length + 1) : ''
                    return jsxs('div', { className: 'htv-row',
                        style: { paddingLeft: '10px' }, onClick: go, children: [
                            jsx('span', { children: (d.type === 'file' ? '📄 ' : '📁 ') + d.name }),
                            rel ? jsx('span', { className: 'htv-cnt', children: rel }) : null
                        ] }, d.path)
                  })
                  : H.length ? H.map((h, i) => jsxs('div', { children: [
                  jsxs('div', {
                    className: 'htv-hd',
                    style: { '--hcolor': 'var(--htv-h' + (i % 6 + 1) + ')' },
                    title: h.path,
                    onClick: () => { haptic('tap'); patchH(h.id, { collapsed: !h.collapsed }) },
                    children: [
                      jsx('span', { className: 'htv-arw' + (!h.collapsed ? ' op' : ''), children: '▶' }),
                      jsx('span', { className: 'htv-hn', children: '🗂 ' + h.name }),
                      // убрать весь харнес из рабочего списка (path '.' = корень),
                      // без чекбокса редактирования (запрос пользователя 30.11.2026)
                      hideNode ? jsx('span', { className: 'htv-x', title: 'убрать весь харнес из списка',
                        onClick: e => { e.stopPropagation(); hideNode({ hid: h.id, path: '.' }) },
                        children: '✕' }) : null
                    ]
                  }),
                  h.collapsed ? null : (h.tree
                    // корень не рендерим строкой — его роль играет цветная шапка секции
                    ? jsx('div', { children: (h.tree.children || []).map(c => jsx(Node, {
                        n: c, depth: 0, open: h.open,
                        setOpen: upd => patchH(h.id, x => ({ open: upd(x.open) })), filter: f,
                        showDirs, showFiles, expandHits, sel, pick,
                        markOn: !!(view && view.edit), markedSet: marked, toggleMark, hideNode
                      }, c.hid + '/' + c.path)) }, h.id)
                    : jsx('div', { className: 'htv-empty', style: { padding: 10 }, children: 'нет доступа к папке' }))
                ] }, h.id))
                  : jsx('div', { className: 'htv-empty', style: { padding: 10 }, children: '…' }) }),
              view
                ? jsxs('div', { className: 'htv-view', children: [
                    jsxs('div', { className: 'htv-vbar', children: [
                      jsxs('label', { className: 'htv-lbl', children: [
                        jsx('input', { type: 'checkbox', checked: view.edit,
                          onChange: e => setView(v => ({ ...v, edit: e.target.checked })) }),
                        'режим редактирования'
                      ] }),
                      // del — только при активном режиме редактирования (правило пользователя 30.11.2026)
                      view.edit ? jsx('button', { className: 'htv-btn danger', type: 'button',
                        title: 'Удалить помеченное (' + marked.size + ')', disabled: marked.size === 0,
                        onClick: () => { setDelErr(''); setDelOpen(true) },
                        children: 'del' + (marked.size ? ' ' + marked.size : '') }) : null,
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
      ] }),
      // своя модалка подтверждения удаления — как строка добавления харнеса, не системная
      delOpen ? jsxs('div', { className: 'htv-delmask', children: [
        jsxs('div', { className: 'htv-del', children: [
          jsx('div', { children: 'Удалить ' + marked.size + ' ' + plural(marked.size, 'файл', 'файла', 'файлов') + '?' }),
          jsx('ul', { children: [...marked].map(k => jsx('li', { children: k.split('/').pop() }, k)) }),
          delErr ? jsx('div', { style: { color: 'var(--htv-err)' }, children: delErr }) : null,
          jsxs('div', { style: { display: 'flex', gap: 8, marginTop: 10 }, children: [
            jsx('button', { className: 'htv-btn danger', type: 'button', onClick: doDelete, children: 'Удалить' }),
            jsx('button', { className: 'htv-btn ghost', type: 'button',
              onClick: () => { setDelOpen(false); setDelErr('') }, children: 'Отмена' })
          ] })
        ] })
      ] }) : null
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
      label: open ? 'Bunny Harness Manager — скрыть (Esc)' : 'Bunny Harness Manager — открыть дерево',
      children: jsx('button', {
        className: 'htv-chip' + (open ? ' on' : ''),
        type: 'button',
        onClick: () => { haptic('tap'); setOpen(o => !o) },
        children: 'HM+'
      })
    }),
    jsx(TreeApp, { open, setOpen })
  ] })
}

export default {
  id: ID,
  name: 'Bunny Harness Manager',
  register(ctx) {
    Pctx = ctx   // нужен для ctx.os.openExternal (кнопка Start в панели)
    // Чип живёт в хедере чата (titleBar.right) и не размонтируется при навигации.
    ctx.register({
      id: 'chip',
      area: 'titleBar.right',
      order: 140,
      render: () => jsx(HeaderChip, {})
    })
  }
}
// reload-probe 1795990183
