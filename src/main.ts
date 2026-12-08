import './style.css'
import {
  ApiError,
  WS_URL,
  aiCooldown,
  aiRetouch,
  ensureSession,
  fetchCanvas,
  fetchMe,
  adminAccounts,
  setAdmin,
  type AdminAccount,
  loginUrl,
  pixelInfo,
  placePixel,
  placePixels,
  setToken,
  type Me,
  type StockInfo,
} from './api'
import { initTour, tourRender } from './tour'
import { coachActive, coachEvent, coachLayout, initCoach, startCoach, stopCoach, type CoachStep } from './coach'
import { Board, PALETTE, SIZE, Screen, View, WHITE, clamp, hexOf, rgbOf } from './board'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const viewport = $<HTMLDivElement>('viewport')
const board = new Board()
const view = new View()
const screen = new Screen($<HTMLCanvasElement>('board'), board, view)
board.onDirty = () => screen.request()
const reticle = $<HTMLDivElement>('reticle')
const regionBox = $<HTMLDivElement>('region')
const sheet = $<HTMLElement>('sheet')
const placeBtn = $<HTMLButtonElement>('place')
const aiToggle = $<HTMLButtonElement>('ai-toggle')
const aiPanel = $<HTMLDivElement>('ai-panel')
const aiW = $<HTMLSelectElement>('ai-w')
const aiH = $<HTMLSelectElement>('ai-h')
const aiPrompt = $<HTMLInputElement>('ai-prompt')
const aiGo = $<HTMLButtonElement>('ai-go')
const loginCta = $<HTMLDivElement>('login-cta')
const userChip = $<HTMLButtonElement>('user-chip')
const adminBtn = $<HTMLButtonElement>('admin-btn')
const adminEl = $<HTMLDivElement>('admin')
const editToggle = $<HTMLButtonElement>('edit-toggle')

// ───────────────────────── state ─────────────────────────
let me: Me | null = null
let selected: { x: number; y: number } | null = null
/** 지금 색 (RGB 0xRRGGBB) */
let color = 0x000000
let aiMode = false
/** 편집 모드: 여러 칸을 골라 한 번에 찍기. 고를 수 있는 칸 수 = 지금 가진 픽셀 수 */
let editMode = false
let mapView = false // 관리자 지도 보기(시연용) 중인지
/** 소개 체험: 실제 화면 그대로 16×16 연습 캔버스에 그리는 중. 서버에는 아무것도 보내지 않는다 */
let practice: {
  board: Board
  undo: Uint32Array[]
  saved: { x: number; y: number; scale: number; selected: { x: number; y: number } | null }
  onDone: (art: number[]) => void
  onExit: () => void
} | null = null
const editCells = new Map<number, { x: number; y: number }>() // key = y * SIZE + x, 고른 순서 유지
let aiReadyAt = 0
const stock = { n: 0, max: 0, regen: 60, nextAt: 0, unlimited: false }

// ───────────────────────── helpers ─────────────────────────
let toastTimer = 0
function toast(msg: string, ms = 2600) {
  const el = $<HTMLDivElement>('toast')
  el.textContent = msg
  el.hidden = false
  el.style.animation = 'none'
  void el.offsetWidth
  el.style.animation = ''
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (el.hidden = true), ms)
}

const fmtClock = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function timeAgo(epochSec: number) {
  const d = Math.max(0, Date.now() / 1000 - epochSec)
  if (d < 10) return '방금'
  if (d < 60) return `${Math.floor(d)}초 전`
  if (d < 3600) return `${Math.floor(d / 60)}분 전`
  if (d < 86400) return `${Math.floor(d / 3600)}시간 전`
  return `${Math.floor(d / 86400)}일 전`
}

function vibrate(ms: number) {
  try {
    navigator.vibrate?.(ms)
  } catch {
    /* ignore */
  }
}

// ───────────────────────── view / overlay ─────────────────────────
function layoutSheet() {
  if (mapView) return layoutMapView()
  const sheetH = sheet.offsetHeight
  document.documentElement.style.setProperty('--sheet-h', `${sheetH}px`)
  document.documentElement.style.setProperty('--area-h', `${innerHeight - sheetH}px`)
  // 남은 캔버스 영역이 너무 좁으면 확대 바를 숨긴다(핀치·휠은 그대로 된다)
  $<HTMLDivElement>('zoombar').hidden = innerHeight - sheetH < 180
  if (practice) {
    // 연습 캔버스는 가운데 놓이므로, 위 체험 막대에 가리지 않을 만큼만 키운다
    const w = innerWidth
    const h = innerHeight - sheetH
    const top = practiceBar.getBoundingClientRect().bottom + 12
    view.fitPad = clamp(Math.min(w * 0.92, h - 2 * top) / Math.min(w, h), 0.3, 0.95)
  }
  view.setArea(innerWidth, innerHeight - sheetH)
}

function render() {
  screen.request()
  renderZoomBar()
  if (selected && !aiMode && !editMode) {
    reticle.hidden = false
    const pad = view.scale < 4 ? 2 : 0
    reticle.style.transform = `translate(${view.x + selected.x * view.scale - pad}px, ${view.y + selected.y * view.scale - pad}px)`
    reticle.style.width = reticle.style.height = `${Math.max(view.scale, 4) + pad * 2}px`
  } else {
    reticle.hidden = true
  }
  if (selected && aiMode) {
    const r = aiRegion()
    regionBox.hidden = false
    regionBox.style.transform = `translate(${view.x + r.x * view.scale}px, ${view.y + r.y * view.scale}px)`
    regionBox.style.width = `${r.w * view.scale}px`
    regionBox.style.height = `${r.h * view.scale}px`
  } else {
    regionBox.hidden = true
  }
  tourRender()
  coachLayout()
  if (!practice) scheduleUrlUpdate()
}
view.onChange = render

let urlTimer = 0
function scheduleUrlUpdate() {
  clearTimeout(urlTimer)
  urlTimer = window.setTimeout(() => {
    const [cx, cy] = view.toCanvas(view.areaW / 2, view.areaH / 2)
    const p = new URLSearchParams(location.search)
    p.set('x', String(clamp(cx, 0, SIZE - 1)))
    p.set('y', String(clamp(cy, 0, SIZE - 1)))
    p.set('z', view.scale.toFixed(1))
    history.replaceState(null, '', `${location.pathname}?${p}`)
  }, 400)
}

function initialView() {
  const p = new URLSearchParams(location.search)
  const x = Number(p.get('x'))
  const y = Number(p.get('y'))
  const z = Number(p.get('z'))
  if (p.has('x') && p.has('y') && Number.isFinite(x) && Number.isFinite(y)) {
    view.centerOn(clamp(x, 0, SIZE - 1), clamp(y, 0, SIZE - 1), Number.isFinite(z) && z > 0 ? z : 8)
  } else {
    view.fit()
  }
}

// ───────────────────────── zoom bar (오른쪽 확대/축소 바) ─────────────────────────
const zoomTrack = $<HTMLDivElement>('zoom-track')
const zoomThumb = $<HTMLDivElement>('zoom-thumb')
const zoomFill = $<HTMLDivElement>('zoom-fill')

function renderZoomBar() {
  const t = Math.round(view.level * 1000) / 10
  zoomThumb.style.bottom = `${t}%`
  zoomFill.style.height = `${t}%`
}

function zoomFromTrack(clientY: number) {
  const r = zoomTrack.getBoundingClientRect()
  view.zoomTo(view.scaleForLevel(1 - (clientY - r.top) / r.height))
}

zoomTrack.addEventListener('pointerdown', (e) => {
  e.stopPropagation()
  zoomTrack.setPointerCapture(e.pointerId)
  zoomTrack.classList.add('dragging')
  zoomFromTrack(e.clientY)
})
zoomTrack.addEventListener('pointermove', (e) => {
  if (zoomTrack.hasPointerCapture(e.pointerId)) zoomFromTrack(e.clientY)
})
const endZoomDrag = (e: PointerEvent) => {
  if (zoomTrack.hasPointerCapture(e.pointerId)) zoomTrack.releasePointerCapture(e.pointerId)
  zoomTrack.classList.remove('dragging')
}
zoomTrack.addEventListener('pointerup', endZoomDrag)
zoomTrack.addEventListener('pointercancel', endZoomDrag)

function stepZoom(dir: 1 | -1) {
  // 선택한 칸이 화면에 있으면 그 칸을 기준으로, 아니면 화면 중앙 기준
  const target = selected
    ? { x: view.x + (selected.x + 0.5) * view.scale, y: view.y + (selected.y + 0.5) * view.scale }
    : null
  const inside = target && target.x >= 0 && target.y >= 0 && target.x <= view.areaW && target.y <= view.areaH
  view.zoomTo(view.scaleForLevel(view.level + dir * 0.12), inside ? target!.x : undefined, inside ? target!.y : undefined)
}
$<HTMLButtonElement>('zoom-in').addEventListener('click', () => stepZoom(1))
$<HTMLButtonElement>('zoom-out').addEventListener('click', () => stepZoom(-1))

// ───────────────────────── input: pan / pinch / tap ─────────────────────────
const pointers = new Map<number, { x: number; y: number }>()
let gesture = { moved: false, multi: false, startX: 0, startY: 0 }
let pinchPrev: { d: number; mx: number; my: number } | null = null
/** 편집 모드에서 한 손가락(마우스 왼쪽) 드래그 = 칸 칠하기. 두 손가락·오른쪽/가운데 버튼·Shift 드래그 = 이동 */
let stroke: { erase: boolean; last: [number, number] | null; capped: boolean } | null = null
let strokeAllowed = false

viewport.addEventListener('pointerdown', (e) => {
  viewport.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pointers.size === 1) {
    gesture = { moved: false, multi: false, startX: e.clientX, startY: e.clientY }
    // 너무 작게 보일 때(칸 < 4px)는 칠하지 않고 이동만 — 잘못 고르는 걸 막는다
    strokeAllowed = editMode && view.scale >= 4 && !e.shiftKey && (e.pointerType !== 'mouse' || e.button === 0)
  } else {
    gesture.multi = true
    endStroke() // 두 번째 손가락이 오면 칠하기를 멈추고 확대/이동
    pinchPrev = pinchState()
  }
})
viewport.addEventListener('contextmenu', (e) => e.preventDefault())

function pinchState() {
  const [a, b] = [...pointers.values()]
  return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }
}

viewport.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId)
  if (!prev) return
  const cur = { x: e.clientX, y: e.clientY }
  pointers.set(e.pointerId, cur)
  if (pointers.size === 1) {
    if (!gesture.moved && Math.hypot(cur.x - gesture.startX, cur.y - gesture.startY) > 6) {
      gesture.moved = true
      if (strokeAllowed && !gesture.multi) {
        beginStroke(...view.toCanvas(gesture.startX, gesture.startY))
      }
    }
    if (stroke) paintTo(...view.toCanvas(cur.x, cur.y))
    // 한 손가락 = 이동. 확대하다 한 손가락을 떼도 남은 손가락으로 계속 이동
    else if (gesture.moved || gesture.multi) view.pan(cur.x - prev.x, cur.y - prev.y)
  } else if (pointers.size === 2 && pinchPrev) {
    const next = pinchState()
    if (pinchPrev.d > 0) view.zoomAt(next.d / pinchPrev.d, next.mx, next.my)
    view.pan(next.mx - pinchPrev.mx, next.my - pinchPrev.my)
    pinchPrev = next
  }
})

function endPointer(e: PointerEvent) {
  if (!pointers.has(e.pointerId)) return
  pointers.delete(e.pointerId)
  if (pointers.size === 1) pinchPrev = null
  if (pointers.size === 0) {
    const wasStroke = stroke !== null
    endStroke()
    if (e.type === 'pointerup' && !gesture.moved && !gesture.multi && !wasStroke) tap(e.clientX, e.clientY, e.pointerType !== 'mouse')
  }
}
viewport.addEventListener('pointerup', endPointer)
viewport.addEventListener('pointercancel', endPointer)

viewport.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))
    view.zoomAt(factor, e.clientX, e.clientY)
  },
  { passive: false },
)

// 확대/축소는 두 손가락(PC 는 휠·확대 바)으로만. 탭으로 화면이 갑자기 확대되지 않게 한다
let zoomHintShown = false
function zoomHint(touch: boolean) {
  if (zoomHintShown) return
  zoomHintShown = true
  toast(touch ? '두 손가락으로 벌려서 확대할 수 있어요' : '마우스 휠로 확대할 수 있어요')
}

function tap(sx: number, sy: number, touch: boolean) {
  if (mapView) return // 지도 보기에서는 칸을 고르지 않는다(탭하면 나가기 버튼만 보임)
  const [x, y] = view.toCanvas(sx, sy)
  if (x < 0 || y < 0 || x >= view.size || y >= view.size) return
  if (editMode) {
    // 너무 작게 보이면 잘못 고르기 쉬워 칸을 넣지 않고 확대 방법만 알려 준다
    if (view.scale < 4) return zoomHint(touch)
    beginStroke(x, y)
    endStroke()
    return
  }
  select(x, y)
  if (view.scale < 6) zoomHint(touch)
}

// ───────────────────────── edit mode (여러 칸) ─────────────────────────
/** 되돌리기 기록: 한 번 긋기(또는 탭) = 한 단계. 각 항목은 그 전의 고른 칸 전체 */
type CellSet = Map<number, { x: number; y: number }>
const undoStack: CellSet[] = []
const redoStack: CellSet[] = []
const HISTORY_MAX = 100
let strokeBefore: CellSet | null = null

function beginStroke(x: number, y: number) {
  strokeBefore = new Map(editCells)
  stroke = { erase: editCells.has(y * SIZE + x), last: null, capped: false }
  paintTo(x, y)
}

function sameCells(a: CellSet, b: CellSet) {
  if (a.size !== b.size) return false
  for (const k of a.keys()) if (!b.has(k)) return false
  return true
}

function endStroke() {
  if (!stroke) return
  stroke = null
  if (strokeBefore && !sameCells(strokeBefore, editCells)) {
    undoStack.push(strokeBefore)
    if (undoStack.length > HISTORY_MAX) undoStack.shift()
    redoStack.length = 0
  }
  strokeBefore = null
  if (practice && editCells.size >= 2) coachEvent('cells')
}

function clearHistory() {
  undoStack.length = 0
  redoStack.length = 0
}

function restoreCells(from: CellSet[], to: CellSet[], label: string, empty: string) {
  const prev = from.pop()
  if (!prev) return toast(empty, 1200)
  to.push(new Map(editCells))
  editCells.clear()
  for (const [k, c] of prev) editCells.set(k, c)
  vibrate(5)
  toast(`${label} · ${editCells.size}칸`, 900)
  screen.request()
  updatePlaceButton()
}
const undoEdit = () => restoreCells(undoStack, redoStack, '되돌림', '되돌릴 게 없어요')
const redoEdit = () => restoreCells(redoStack, undoStack, '다시 실행', '다시 실행할 게 없어요')

// PC: Ctrl+Z(⌘Z) 되돌리기, Ctrl+Shift+Z / Ctrl+Y 다시 실행. 한글 자판이어도 되게 e.code 로 본다
window.addEventListener('keydown', (e) => {
  if (!editMode || !(e.ctrlKey || e.metaKey) || e.altKey) return
  const t = e.target as HTMLElement | null
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
  const redo = (e.code === 'KeyZ' && e.shiftKey) || (e.code === 'KeyY' && !e.shiftKey)
  const undo = e.code === 'KeyZ' && !e.shiftKey
  if (!undo && !redo) return
  e.preventDefault()
  if (stroke || placing) return // 긋는 중·찍는 중에는 무시
  if (redo) redoEdit()
  else undoEdit()
})

/** 직전 칸에서 (x, y)까지 선을 따라 칸을 고르거나 지운다(빠르게 그어도 칸이 비지 않게) */
function paintTo(x: number, y: number) {
  if (!stroke) return
  const [fx, fy] = stroke.last ?? [x, y]
  const steps = Math.max(Math.abs(x - fx), Math.abs(y - fy), 1)
  let changed = false
  for (let i = stroke.last ? 1 : 0; i <= steps; i++) {
    const cx = Math.round(fx + ((x - fx) * i) / steps)
    const cy = Math.round(fy + ((y - fy) * i) / steps)
    if (cx < 0 || cy < 0 || cx >= view.size || cy >= view.size) continue
    const key = cy * SIZE + cx
    if (stroke.erase) {
      changed = editCells.delete(key) || changed
    } else if (!editCells.has(key)) {
      // 체험 연습 캔버스는 픽셀을 쓰지 않으니 제한 없음
      if (!practice && editCells.size >= Math.max(stock.n, 0)) {
        if (!stroke.capped) {
          stroke.capped = true
          vibrate(30)
          toast(
            stock.unlimited
              ? `한 번에 ${stock.n}칸까지 고를 수 있어요`
              : stock.n > 0
                ? `가진 픽셀 ${stock.n}개까지만 고를 수 있어요`
                : '픽셀이 없어요. 충전을 기다려 주세요!',
          )
        }
        break
      }
      editCells.set(key, { x: cx, y: cy })
      changed = true
    }
  }
  stroke.last = [x, y]
  if (changed) {
    vibrate(2)
    screen.request()
    updatePlaceButton()
  }
}

function setEditMode(on: boolean) {
  editMode = on
  editCells.clear()
  clearHistory()
  editToggle.classList.toggle('on', on)
  // 모드 중에는 버튼이 '나가기' 역할 — 글자로 분명히 보여 주고, 다른 모드 버튼은 숨긴다
  editToggle.textContent = on ? '✕ 편집 끝' : '편집'
  aiToggle.hidden = on
  if (on && aiMode) aiToggle.click()
  if (practice) coachEvent(on ? 'edit-on' : 'edit-off')
  if (on && !coachActive())
    toast(
      matchMedia('(pointer: fine)').matches
        ? `끌어서 칸을 고르세요 · ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘Z' : 'Ctrl+Z'} 되돌리기`
        : '끌어서 칸을 고르세요 · 두 손가락으로 이동/확대',
      3000,
    )
  else if (!on) {
    $('coords').textContent = selected ? `(${selected.x}, ${selected.y})` : '탭해서 칸을 고르세요'
    $('pixel-owner').textContent = ''
  }
  render()
  updatePlaceButton()
}
editToggle.addEventListener('click', () => {
  vibrate(5)
  setEditMode(!editMode)
})

screen.overlay = (ctx, s, ox, oy) => {
  if (!editMode || editCells.size === 0) return
  const size = Math.max(Math.round(s), 1)
  ctx.fillStyle = hexOf(color)
  for (const c of editCells.values()) ctx.fillRect(Math.round(ox + c.x * s), Math.round(oy + c.y * s), size, size)
  if (s < 5) return
  // 칸마다 검정/흰색 이중 테두리 — 어떤 배경에서도 고른 칸이 보이게
  const lw = Math.max(1, Math.round(s / 14))
  ctx.lineWidth = lw
  for (const [style, inset] of [['rgba(0,0,0,0.75)', lw / 2], ['rgba(255,255,255,0.95)', lw * 1.5]] as const) {
    ctx.strokeStyle = style
    ctx.beginPath()
    for (const c of editCells.values())
      ctx.rect(Math.round(ox + c.x * s) + inset, Math.round(oy + c.y * s) + inset, size - inset * 2, size - inset * 2)
    ctx.stroke()
  }
}

// ───────────────────────── selection / info ─────────────────────────
let infoTimer = 0
function select(x: number, y: number) {
  selected = { x, y }
  $('coords').textContent = `(${x}, ${y})`
  $('pixel-owner').textContent = ''
  render()
  updatePlaceButton()
  clearTimeout(infoTimer)
  if (practice) return coachEvent('select')
  infoTimer = window.setTimeout(async () => {
    try {
      const info = await pixelInfo(x, y)
      if (selected?.x !== x || selected?.y !== y) return
      $('pixel-owner').textContent = info.name
        ? `${info.member ? '' : '👤 '}${info.name} · ${timeAgo(info.placedAt ?? 0)}`
        : '아직 아무도 안 찍었어요'
    } catch {
      /* ignore */
    }
  }, 180)
}

// ───────────────────────── palette ─────────────────────────
// 컬러피커 버튼은 맨 앞(흰색 왼쪽)에 두고, 기본 16색 중 청록(9)은 빼서 16칸을 맞춘다.
// 컬러피커: 색상환(각도 = 색상, 중심에서 거리 = 채도) + 밝기 막대. 고를 수 있는 색은 모든 RGB.
const HIDDEN_BASE = 9
const CUSTOM_KEY = 'gplace.customRgb'
const RECENT_KEY = 'gplace.recentRgb'
const RECENT_MAX = 8
const paletteEl = $<HTMLDivElement>('palette')
const pickerEl = $<HTMLDivElement>('picker')
const wheelCanvas = $<HTMLCanvasElement>('picker-wheel')
const brightEl = $<HTMLDivElement>('picker-bright')
const brightThumb = $<HTMLSpanElement>('picker-bright-thumb')
const pickerPreview = $<HTMLSpanElement>('picker-preview')
const pickerHex = $<HTMLInputElement>('picker-hex')
const recentEl = $<HTMLDivElement>('picker-recent')

const loadStored = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key)
    return v == null ? fallback : (JSON.parse(v) as T)
  } catch {
    return fallback
  }
}
const store = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* ignore */
  }
}
const validRgb = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= WHITE

/** 컬러피커로 마지막에 고른 색 (-1 = 아직 없음) */
let customColor = (() => {
  const v = loadStored<unknown>(CUSTOM_KEY, -1)
  return validRgb(v) ? v : -1
})()
/** 지금 색을 컬러피커로 골랐는지 (기본색 버튼과 같은 색이어도 피커 쪽을 표시) */
let usingPicker = false
let recent: number[] = loadStored<unknown[]>(RECENT_KEY, []).filter(validRgb).slice(0, RECENT_MAX)

/** 색상환 상태: h 0~360, s 0~1, v 0~1 */
const hsv = { h: 0, s: 1, v: 1 }

function hsvToRgb(h: number, s: number, v: number) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
  }
  return (f(5) << 16) | (f(3) << 8) | f(1)
}

function setHsvFromRgb(rgb: number) {
  const r = ((rgb >> 16) & 255) / 255
  const g = ((rgb >> 8) & 255) / 255
  const b = (rgb & 255) / 255
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  hsv.v = max
  hsv.s = max ? d / max : 0
  // 회색(채도 0)이면 색상은 그대로 둔다 → 밝기만 바꿔도 마커가 튀지 않게
  if (d) hsv.h = (((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) + 360) % 360
}

const pickerSwatch = document.createElement('button')
const swatches: HTMLButtonElement[] = []

function renderPalette() {
  swatches.forEach((b, i) => b.setAttribute('aria-checked', String(!usingPicker && PALETTE[i].rgb === color)))
  pickerSwatch.setAttribute('aria-checked', String(usingPicker))
  pickerSwatch.classList.toggle('has-color', customColor >= 0)
  pickerSwatch.style.setProperty('--custom', customColor >= 0 ? hexOf(customColor) : 'transparent')
  if (!pickerEl.hidden) drawPicker()
}

function setColor(c: number, fromPicker = false) {
  const changed = c !== color || fromPicker !== usingPicker
  color = c
  usingPicker = fromPicker
  if (fromPicker) {
    customColor = c
    store(CUSTOM_KEY, c)
  }
  renderPalette()
  if (editMode) screen.request()
  if (practice && changed) coachEvent('color')
}

/** 찍은 색을 최근 색 맨 앞에 (기본색은 버튼에 있으니 빼고) */
function rememberColor(c: number) {
  if (PALETTE.some((p, i) => i !== HIDDEN_BASE && p.rgb === c)) return
  recent = [c, ...recent.filter((r) => r !== c)].slice(0, RECENT_MAX)
  store(RECENT_KEY, recent)
  if (!pickerEl.hidden) renderRecent()
}

function setPickerOpen(open: boolean) {
  pickerEl.hidden = !open
  sheet.classList.toggle('picking', open)
  pickerSwatch.setAttribute('aria-expanded', String(open))
  if (open) {
    setHsvFromRgb(color)
    renderRecent()
    drawPicker()
  }
  layoutSheet()
  render()
}

// 색상환(밝기 1) 이미지는 크기가 바뀔 때만 다시 만든다. 밝기는 위에 검정을 (1 - v) 만큼 덮어 표현 (HSV 의 V 와 같다)
let wheelCache: HTMLCanvasElement | null = null

function wheelImage(px: number) {
  if (wheelCache?.width === px) return wheelCache
  const c = document.createElement('canvas')
  c.width = c.height = px
  const g = c.getContext('2d')!
  const img = g.createImageData(px, px)
  const R = px / 2
  for (let y = 0; y < px; y++)
    for (let x = 0; x < px; x++) {
      const dx = x + 0.5 - R
      const dy = y + 0.5 - R
      const d = Math.hypot(dx, dy)
      if (d > R + 1) continue
      const rgb = hsvToRgb(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, Math.min(d / R, 1), 1)
      const o = (y * px + x) * 4
      img.data[o] = rgb >> 16
      img.data[o + 1] = (rgb >> 8) & 255
      img.data[o + 2] = rgb & 255
      img.data[o + 3] = Math.round(255 * Math.max(0, Math.min(1, R + 0.5 - d))) // 가장자리 부드럽게
    }
  g.putImageData(img, 0, 0)
  wheelCache = c
  return c
}

function drawPicker() {
  const dpr = devicePixelRatio || 1
  const size = wheelCanvas.clientWidth
  if (!size) return
  const px = Math.round(size * dpr)
  if (wheelCanvas.width !== px) wheelCanvas.width = wheelCanvas.height = px
  const g = wheelCanvas.getContext('2d')!
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, px, px)
  g.drawImage(wheelImage(px), 0, 0)
  const R = px / 2
  if (hsv.v < 1) {
    g.fillStyle = `rgba(0,0,0,${1 - hsv.v})`
    g.beginPath()
    g.arc(R, R, R + 0.5, 0, Math.PI * 2)
    g.fill()
  }
  // 마커: 고른 자리의 색으로 채운 원 + 흰/검정 테두리
  const a = (hsv.h * Math.PI) / 180
  const mx = R + Math.cos(a) * hsv.s * R
  const my = R + Math.sin(a) * hsv.s * R
  const mr = 7 * dpr
  g.fillStyle = hexOf(color)
  g.beginPath()
  g.arc(mx, my, mr, 0, Math.PI * 2)
  g.fill()
  g.lineWidth = 2.5 * dpr
  g.strokeStyle = '#fff'
  g.stroke()
  g.lineWidth = 1 * dpr
  g.strokeStyle = 'rgba(0,0,0,.55)'
  g.beginPath()
  g.arc(mx, my, mr + 1.75 * dpr, 0, Math.PI * 2)
  g.stroke()

  // 밝기 막대: 검정 → 지금 색상·채도의 가장 밝은 색
  brightEl.style.setProperty('--bright-max', hexOf(hsvToRgb(hsv.h, hsv.s, 1)))
  brightThumb.style.left = `${hsv.v * 100}%`
  brightThumb.style.background = hexOf(color)
  brightEl.setAttribute('aria-valuenow', String(Math.round(hsv.v * 100)))
  pickerPreview.style.background = hexOf(color)
  if (document.activeElement !== pickerHex) pickerHex.value = usingPicker ? hexOf(color) : ''
  pickerHex.placeholder = '#RRGGBB'
}

function renderRecent() {
  recentEl.replaceChildren(
    ...recent.map((c) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'recent-swatch'
      b.style.background = hexOf(c)
      b.title = hexOf(c)
      b.setAttribute('aria-label', `최근 색 ${hexOf(c)}`)
      b.addEventListener('click', () => {
        setHsvFromRgb(c)
        setColor(c, true)
        vibrate(5)
      })
      return b
    }),
  )
  recentEl.hidden = recent.length === 0
  $('picker-recent-label').hidden = recent.length === 0
}

function pickWheel(e: PointerEvent, first: boolean) {
  const r = wheelCanvas.getBoundingClientRect()
  const R = r.width / 2
  const dx = e.clientX - r.left - R
  const dy = e.clientY - r.top - R
  hsv.h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360
  hsv.s = Math.min(Math.hypot(dx, dy) / R, 1)
  // 검정에 가까운 상태에서 색상환을 누르면 색이 안 보이므로 밝기를 올린다
  if (first && hsv.v < 0.1) hsv.v = 1
  setColor(hsvToRgb(hsv.h, hsv.s, hsv.v), true)
}

function pickBright(e: PointerEvent) {
  const r = brightEl.getBoundingClientRect()
  hsv.v = clamp((e.clientX - r.left) / r.width, 0, 1)
  setColor(hsvToRgb(hsv.h, hsv.s, hsv.v), true)
}

PALETTE.forEach((c, i) => {
  if (i === 0) {
    pickerSwatch.type = 'button'
    pickerSwatch.className = 'swatch picker-swatch'
    pickerSwatch.title = '컬러피커'
    pickerSwatch.setAttribute('role', 'radio')
    pickerSwatch.setAttribute('aria-label', '컬러피커로 다른 색 고르기')
    pickerSwatch.addEventListener('click', () => {
      vibrate(5)
      if (pickerEl.hidden) {
        if (customColor >= 0) setColor(customColor, true)
        setPickerOpen(true)
      } else if (!usingPicker && customColor >= 0) {
        setColor(customColor, true)
        setHsvFromRgb(customColor)
        drawPicker()
      } else {
        setPickerOpen(false)
      }
    })
    paletteEl.appendChild(pickerSwatch)
  }
  if (i === HIDDEN_BASE) return
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'swatch'
  b.style.background = c.hex
  b.title = c.name
  b.setAttribute('role', 'radio')
  b.setAttribute('aria-label', c.name)
  b.addEventListener('click', () => {
    setColor(c.rgb)
    if (!pickerEl.hidden) setPickerOpen(false)
    vibrate(5)
  })
  swatches[i] = b
  paletteEl.appendChild(b)
})

wheelCanvas.addEventListener('pointerdown', (e) => {
  wheelCanvas.setPointerCapture(e.pointerId)
  vibrate(3)
  pickWheel(e, true)
})
wheelCanvas.addEventListener('pointermove', (e) => {
  if (wheelCanvas.hasPointerCapture(e.pointerId)) pickWheel(e, false)
})
brightEl.addEventListener('pointerdown', (e) => {
  brightEl.setPointerCapture(e.pointerId)
  pickBright(e)
})
brightEl.addEventListener('pointermove', (e) => {
  if (brightEl.hasPointerCapture(e.pointerId)) pickBright(e)
})
brightEl.addEventListener('keydown', (e) => {
  const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.05 : 0
  if (!step) return
  e.preventDefault()
  hsv.v = clamp(hsv.v + step, 0, 1)
  setColor(hsvToRgb(hsv.h, hsv.s, hsv.v), true)
})
pickerHex.addEventListener('input', () => {
  const c = rgbOf(pickerHex.value)
  if (c == null || pickerHex.value.replace('#', '').length < 6) return
  setHsvFromRgb(c)
  setColor(c, true)
})
pickerHex.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') pickerHex.blur()
})
pickerHex.addEventListener('blur', () => drawPicker())
$<HTMLButtonElement>('picker-done').addEventListener('click', () => setPickerOpen(false))
renderPalette()

// ───────────────────────── stock ─────────────────────────
function applyStock(s: StockInfo) {
  stock.n = s.stock
  stock.max = s.maxStock
  stock.regen = s.regenSeconds
  stock.unlimited = !!s.unlimited
  stock.nextAt = s.stock >= s.maxStock || stock.unlimited ? 0 : Date.now() + s.secondsUntilNextCharge * 1000
  renderStock()
}

function tickStock() {
  const now = Date.now()
  while (stock.n < stock.max && stock.nextAt && now >= stock.nextAt) {
    stock.n++
    stock.nextAt = stock.n >= stock.max ? 0 : stock.nextAt + stock.regen * 1000
  }
  renderStock()
}

function renderStock() {
  if (practice) {
    $('stock-n').textContent = '∞'
    $('stock-max').textContent = ''
    $('stock-fill').style.width = '100%'
    $('stock-next').textContent = '체험 중 · 무제한'
    updatePlaceButton()
    return
  }
  if (stock.unlimited) {
    // 관리자: 찍어도 줄지 않는다 (낙관적 차감 직후에도 가득 찬 것으로 보여 준다)
    stock.n = stock.max
    $('stock-n').textContent = '∞'
    $('stock-max').textContent = ''
    $('stock-fill').style.width = '100%'
    $('stock-next').textContent = '관리자 · 픽셀 무제한'
    updatePlaceButton()
    renderAiCooldown()
    return
  }
  $('stock-n').textContent = String(stock.n)
  $('stock-max').textContent = `/${stock.max}`
  $('stock-fill').style.width = `${stock.max ? (stock.n / stock.max) * 100 : 0}%`
  $('stock-next').textContent =
    stock.n >= stock.max ? '가득 참' : `+1까지 ${fmtClock((stock.nextAt - Date.now()) / 1000)} · ${stock.regen}초마다 충전`
  updatePlaceButton()
  renderAiCooldown()
}

function updatePlaceButton() {
  if (aiMode) return
  placeBtn.classList.remove('waiting')
  if (practice) {
    const n = editCells.size
    if (editMode) {
      $('coords').textContent = `편집 · ${n}칸`
      $('pixel-owner').textContent = n ? '고른 칸을 다시 끌면 지워져요' : '끌어서 칸 고르기'
      placeBtn.disabled = n === 0
      placeBtn.textContent = n ? `${n}칸 찍기` : '칸 고르기'
    } else {
      placeBtn.disabled = !selected
      placeBtn.textContent = selected ? '찍기' : '칸 선택'
    }
    return
  }
  if (editMode) {
    $('coords').textContent = stock.unlimited ? `편집 · ${editCells.size}칸` : `편집 · ${editCells.size}/${Math.max(stock.n, 0)}칸`
    $('pixel-owner').textContent = editCells.size ? '고른 칸을 다시 끌면 지워져요' : '끌어서 칸 고르기'
  }
  if (editMode && me && editCells.size > 0) {
    placeBtn.disabled = placing
    placeBtn.textContent = `${editCells.size}칸 찍기`
    return
  }
  if (!me) {
    placeBtn.disabled = true
    placeBtn.textContent = '불러오는 중'
  } else if (stock.n <= 0) {
    placeBtn.disabled = true
    placeBtn.classList.add('waiting')
    placeBtn.textContent = fmtClock((stock.nextAt - Date.now()) / 1000)
  } else if (editMode) {
    placeBtn.disabled = true
    placeBtn.textContent = '칸 고르기'
  } else if (!selected) {
    placeBtn.disabled = true
    placeBtn.textContent = '칸 선택'
  } else {
    placeBtn.disabled = false
    placeBtn.textContent = '찍기'
  }
}

// ───────────────────────── place ─────────────────────────
let placing = false

async function handlePlaceError(e: unknown) {
  if (e instanceof ApiError) {
    if (e.status === 429 && typeof e.body.stock === 'number') {
      applyStock(e.body as unknown as StockInfo)
      toast('픽셀이 다 떨어졌어요. 충전을 기다려 주세요!')
    } else if (e.status === 429) {
      toast('이 네트워크에서 게스트 요청이 너무 많아요. 로그인하면 바로 찍을 수 있어요.')
    } else if (e.status === 401) {
      await boot(true)
    } else toast(e.message)
  } else toast('네트워크 오류 — 다시 시도해 주세요')
  refreshMe()
}

/** 편집 모드: 고른 칸을 지금 색으로 한 번에 찍는다 */
async function placeMany() {
  if (practice) return practicePlace([...editCells.values()])
  const cells = [...editCells.values()].slice(0, Math.max(stock.n, 0))
  if (!cells.length || placing) return
  const chosen = color
  const before = cells.map((c) => board.get(c.x, c.y))
  placing = true
  cells.forEach((c) => board.set(c.x, c.y, chosen)) // 낙관적 반영
  stock.n -= cells.length
  if (stock.nextAt === 0) stock.nextAt = Date.now() + stock.regen * 1000
  editCells.clear()
  clearHistory()
  screen.request()
  renderStock()
  vibrate(15)
  const revertFrom = (from: number) => {
    for (let i = from; i < cells.length; i++) if (board.get(cells[i].x, cells[i].y) === chosen) board.set(cells[i].x, cells[i].y, before[i])
  }
  try {
    const res = await placePixels(cells, chosen)
    applyStock(res)
    rememberColor(chosen)
    if (res.placed < cells.length) {
      revertFrom(res.placed)
      toast(`픽셀이 모자라 ${res.placed}칸만 찍었어요`)
    } else toast(`${res.placed}칸 찍었어요`, 1500)
    if (me?.type === 'GUEST' && stock.n === 0) showLoginNudge()
  } catch (e) {
    revertFrom(0)
    await handlePlaceError(e)
  } finally {
    placing = false
    updatePlaceButton()
  }
}

placeBtn.addEventListener('click', async () => {
  if (editMode) return placeMany()
  if (practice) return selected && practicePlace([selected])
  if (!selected || placing || stock.n <= 0) return
  const { x, y } = selected
  const before = board.get(x, y)
  const chosen = color
  placing = true
  board.set(x, y, chosen) // 낙관적 반영 — WS 로 곧 확정된다
  stock.n--
  if (stock.nextAt === 0) stock.nextAt = Date.now() + stock.regen * 1000
  renderStock()
  vibrate(12)
  try {
    applyStock(await placePixel(x, y, chosen))
    rememberColor(chosen)
    $('pixel-owner').textContent = `${me?.type === 'MEMBER' ? me.name : '👤 게스트'} · 방금`
    if (me?.type === 'GUEST' && stock.n === 0) showLoginNudge()
  } catch (e) {
    if (board.get(x, y) === chosen) board.set(x, y, before)
    await handlePlaceError(e)
  } finally {
    placing = false
  }
})

function showLoginNudge() {
  if (!me?.loginAvailable) return
  toast(`DataGSM 로그인하면 픽셀 ${memberStockHint}개를 바로 받아요!`, 3500)
}

// ───────────────────────── AI retouch ─────────────────────────
for (let n = 8; n <= 16; n++) {
  aiW.add(new Option(String(n), String(n), n === 16, n === 16))
  aiH.add(new Option(String(n), String(n), n === 16, n === 16))
}
aiW.addEventListener('change', render)
aiH.addEventListener('change', render)

function aiRegion() {
  const w = Number(aiW.value)
  const h = Number(aiH.value)
  const sx = selected?.x ?? 0
  const sy = selected?.y ?? 0
  return { x: clamp(sx - Math.floor(w / 2), 0, SIZE - w), y: clamp(sy - Math.floor(h / 2), 0, SIZE - h), w, h }
}

aiToggle.addEventListener('click', () => {
  if (!me?.canAiRetouch) {
    toast('AI 리터치는 DataGSM 로그인 후 쓸 수 있어요')
    loginCta.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], 300)
    return
  }
  if (me.aiAvailable === false) {
    toast('AI 리터치는 아직 준비 중이에요')
    return
  }
  if (!aiMode && editMode) setEditMode(false)
  aiMode = !aiMode
  aiToggle.classList.toggle('on', aiMode)
  aiToggle.textContent = aiMode ? '✕ AI 닫기' : 'AI'
  editToggle.hidden = aiMode
  aiPanel.hidden = !aiMode
  placeBtn.hidden = aiMode
  paletteEl.hidden = aiMode
  if (aiMode) pickerEl.hidden = true
  if (aiMode) {
    if (!selected) select(256, 256)
    toast('노란 영역을 AI가 다듬어요. 칸을 탭해서 위치를 옮기세요.')
    aiCooldown().then((c) => (aiReadyAt = Date.now() + c.remainingSeconds * 1000)).catch(() => {})
  }
  layoutSheet()
  render()
  updatePlaceButton()
})

function renderAiCooldown() {
  const left = (aiReadyAt - Date.now()) / 1000
  $('ai-cooldown').textContent = left > 0 ? `다음 사용 ${fmtClock(left)}` : '사용 가능'
  aiGo.disabled = left > 0
}

aiGo.addEventListener('click', async () => {
  if (!selected) return
  const r = aiRegion()
  aiGo.disabled = true
  aiGo.textContent = '작업 중…'
  try {
    const res = await aiRetouch(r.x, r.y, r.w, r.h, aiPrompt.value.trim())
    aiReadyAt = Date.now() + res.cooldownSeconds * 1000
    if (res.changed > 0) toast(`${res.message || 'AI 리터치 완료!'} (${res.changed}칸)`, 4000)
    else toast(`${res.message || '바꿀 곳을 찾지 못했어요'} · 쿨타임은 쓰지 않았어요`, 4000)
  } catch (e) {
    if (e instanceof ApiError && typeof e.body.remainingSeconds === 'number') {
      aiReadyAt = Date.now() + e.body.remainingSeconds * 1000
      toast(`쿨타임 중이에요 (${fmtClock(e.body.remainingSeconds)})`)
    } else if (e instanceof ApiError && e.body.refused) {
      if (typeof e.body.cooldownSeconds === 'number') aiReadyAt = Date.now() + e.body.cooldownSeconds * 1000
      toast(String(e.body.message || '이 요청은 그릴 수 없어요'), 4000)
    } else if (e instanceof ApiError && e.body.aiFailed) {
      toast('AI가 응답하지 않았어요. 잠시 후 다시 해 주세요 (쿨타임은 쓰지 않았어요)', 4000)
    } else if (e instanceof ApiError && e.body.aiUnavailable) {
      toast('AI 리터치는 아직 준비 중이에요')
    } else toast(e instanceof Error ? e.message : 'AI 리터치 실패')
  } finally {
    aiGo.textContent = '리터치'
    renderAiCooldown()
  }
})

// ───────────────────────── realtime ─────────────────────────
let ws: WebSocket | null = null
let buffering = true
let buffered: ArrayBuffer[] = []
let retry = 0
let snapshotLoaded = false

async function resync() {
  buffering = true
  buffered = []
  try {
    board.loadRGB(await fetchCanvas())
    snapshotLoaded = true
  } catch {
    toast('캔버스를 불러오지 못했어요')
  }
  for (const buf of buffered) board.applyPacked(new DataView(buf), 1)
  buffered = []
  buffering = false
}

function connect() {
  const conn = $<HTMLDivElement>('conn')
  const socket = new WebSocket(WS_URL)
  socket.binaryType = 'arraybuffer'
  ws = socket
  socket.onopen = () => {
    retry = 0
    conn.hidden = true
    resync()
  }
  socket.onmessage = (e) => {
    if (typeof e.data === 'string') {
      try {
        const msg = JSON.parse(e.data)
        if (msg.type === 'ONLINE') $('online-count').textContent = $('mapview-online').textContent = String(msg.count)
      } catch {
        /* ignore */
      }
      return
    }
    const buf = e.data as ArrayBuffer
    if (new Uint8Array(buf)[0] !== 2) return // 0x02 = RGB 픽셀 변경분
    if (buffering) buffered.push(buf)
    else board.applyPacked(new DataView(buf), 1)
  }
  socket.onclose = () => {
    if (ws !== socket) return
    ws = null
    buffering = true
    conn.hidden = false
    conn.textContent = '실시간 연결이 끊겼어요 · 다시 연결 중…'
    const delay = Math.min(10000, 500 * 2 ** retry++) + Math.random() * 500
    setTimeout(connect, delay)
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return
  if (!ws || ws.readyState === WebSocket.CLOSED) connect()
  refreshMe()
})

// ───────────────────────── session ─────────────────────────
let memberStockHint = 30

function renderUser() {
  if (!me) return
  const member = me.type === 'MEMBER'
  userChip.textContent = member ? `${me.name ?? '회원'}${me.admin ? ' · 관리자' : ''}` : '게스트'
  userChip.classList.toggle('member', member)
  userChip.classList.toggle('admin', !!me.admin)
  // 관리자 기능(소개·체험, 지도 보기, 계정 관리)은 왼쪽 아래 관리자 메뉴 한곳에. 소개·체험은 게스트가 쓰면
  // 캔버스에 16×16 작품을 끝없이 넣을 수 있어 부스(관리자 기기)에서만 연다
  adminBtn.hidden = !me.admin
  if (!me.admin) adminEl.hidden = true
  loginCta.hidden = member || !me.loginAvailable
  aiToggle.classList.toggle('locked', !member)
  if (!member) {
    if (me.memberMaxStock) memberStockHint = me.memberMaxStock
    $('cta-member-stock').textContent = String(memberStockHint)
    if (me.memberRegenSeconds) $('cta-member-regen').textContent = String(me.memberRegenSeconds)
  }
  layoutSheet()
}

async function refreshMe() {
  try {
    me = await fetchMe()
    applyStock(me)
    renderUser()
  } catch {
    /* ignore */
  }
}


function consumeAuthHash() {
  if (!location.hash) return
  const params = new URLSearchParams(location.hash.slice(1))
  const token = params.get('token')
  const error = params.get('auth_error')
  history.replaceState(null, '', location.pathname + location.search)
  if (token) {
    setToken(token)
    setTimeout(() => toast('로그인 완료! 픽셀이 늘어났어요 🎉'), 300)
  } else if (error) {
    const messages: Record<string, string> = {
      access_denied: '로그인을 취소했어요',
      login_unavailable: '아직 로그인을 쓸 수 없어요',
    }
    setTimeout(() => toast(messages[error] ?? '로그인에 실패했어요. 다시 시도해 주세요.'), 300)
  }
}

async function boot(forceGuest = false) {
  if (forceGuest) setToken(null)
  try {
    me = await ensureSession()
    applyStock(me)
    renderUser()
  } catch {
    toast('서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.')
    setTimeout(() => boot(), 4000)
  }
}

$<HTMLButtonElement>('login-btn').addEventListener('click', () => (location.href = loginUrl()))
// 내 계정 창: 브라우저 기본 confirm 대신 사이트 안의 작은 카드
const accountEl = $<HTMLDivElement>('account')
function setAccountOpen(open: boolean) {
  accountEl.hidden = !open
  if (!open || !me) return
  $('account-name').textContent = `${me.name ?? '회원'}${me.admin ? ' · 관리자' : ''}`
  $('account-school').textContent = me.grade ? `${me.grade}학년 ${me.classNum ?? '?'}반 ${me.number ?? '?'}번` : ''
  // 관리자 지정 등에 쓰는 DataGSM 계정 번호를 본인이 확인할 수 있게
  $('account-id').textContent = me.userId.replace(/^m:/, '')
}
$<HTMLButtonElement>('account-close').addEventListener('click', () => setAccountOpen(false))
$<HTMLButtonElement>('account-logout').addEventListener('click', () => {
  setToken(null)
  location.reload()
})
document.addEventListener('pointerdown', (e) => {
  if (!accountEl.hidden && !accountEl.contains(e.target as Node) && e.target !== userChip) setAccountOpen(false)
  if (!adminEl.hidden && !adminEl.contains(e.target as Node) && !adminBtn.contains(e.target as Node)) adminEl.hidden = true
})

// 관리자 메뉴: 로그인한 계정 확인 + 관리자 지정/해제
const adminList = $<HTMLUListElement>('admin-list')
const adminSearch = $<HTMLInputElement>('admin-search')
let adminData: AdminAccount[] = []
let adminNow = Date.now()

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return '방금'
  if (s < 3600) return `${Math.floor(s / 60)}분 전`
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`
  return `${Math.floor(s / 86400)}일 전`
}

function renderAdminList() {
  const q = adminSearch.value.trim()
  const rows = adminData.filter((a) => !q || (a.name ?? '').includes(q) || a.accountId.includes(q))
  const online = adminData.filter((a) => a.online).length
  $('admin-summary').textContent = `${adminData.length}명 · 접속 ${online}`
  adminList.replaceChildren()
  if (!rows.length) {
    const li = document.createElement('li')
    li.className = 'empty'
    li.textContent = adminData.length ? '찾는 계정이 없어요' : '아직 로그인한 계정이 없어요'
    adminList.append(li)
    return
  }
  const myId = me?.userId.replace(/^m:/, '')
  for (const a of rows) {
    const li = document.createElement('li')
    const main = document.createElement('div')
    main.className = 'acc-main'
    const name = document.createElement('div')
    name.className = 'acc-name'
    name.textContent = a.name ?? '회원'
    if (a.admin || a.accountId === myId) {
      const tag = document.createElement('span')
      tag.className = 'tag'
      tag.textContent = [a.accountId === myId ? '나' : '', a.admin ? '관리자' : ''].filter(Boolean).join(' · ')
      name.append(tag)
    }
    const sub = document.createElement('div')
    sub.className = 'acc-sub'
    const school = a.grade ? `${a.grade}-${a.classNum ?? '?'}-${a.number ?? '?'} · ` : ''
    const status = document.createElement('span')
    if (a.online) status.className = 'on'
    status.textContent = a.online ? '● 접속 중' : ago(adminNow - a.lastSeen)
    sub.append(`${school}#${a.accountId} · `, status)
    main.append(name, sub)

    const btn = document.createElement('button')
    btn.type = 'button'
    if (a.fixedAdmin) {
      btn.textContent = '고정'
      btn.disabled = true
      btn.title = '서버 설정으로 지정된 관리자'
    } else if (a.admin) {
      btn.textContent = '해제'
      btn.className = 'revoke'
    } else {
      btn.textContent = '관리자 지정'
      btn.className = 'grant'
    }
    btn.addEventListener('click', () => toggleAdmin(a, btn))
    li.append(main, btn)
    adminList.append(li)
  }
}

async function toggleAdmin(a: AdminAccount, btn: HTMLButtonElement) {
  btn.disabled = true
  const grant = !a.admin
  try {
    await setAdmin(a.accountId, grant)
    a.admin = grant
    toast(`${a.name ?? '회원'}(#${a.accountId}) ${grant ? '관리자로 지정했어요' : '관리자를 해제했어요'}`)
    if (a.accountId === me?.userId.replace(/^m:/, '')) {
      await refreshMe()
      if (!me?.admin) adminEl.hidden = true
    }
  } catch (e) {
    toast(e instanceof ApiError ? e.message : '바꾸지 못했어요. 다시 시도해 주세요.')
  }
  renderAdminList()
}

async function loadAdmin() {
  try {
    const res = await adminAccounts()
    adminData = res.accounts
    adminNow = res.now
    renderAdminList()
  } catch (e) {
    toast(e instanceof ApiError && e.status === 403 ? '관리자만 볼 수 있어요' : '목록을 불러오지 못했어요')
    if (e instanceof ApiError && e.status === 403) adminEl.hidden = true
  }
}

adminBtn.addEventListener('click', () => {
  if (!adminEl.hidden) {
    adminEl.hidden = true
    return
  }
  setAccountOpen(false)
  adminEl.hidden = false
  adminSearch.value = ''
  adminData = []
  adminList.replaceChildren()
  $('admin-summary').textContent = '불러오는 중…'
  loadAdmin()
})
$<HTMLButtonElement>('admin-refresh').addEventListener('click', loadAdmin)

// ───────────────────────── 지도 보기 (관리자 시연용) ─────────────────────────
// 아래 색칠 창·상단 바·버튼을 모두 숨기고 캔버스만 화면 가득 보여 준다. 실시간 반영은 그대로.
// 확대/이동은 휠·드래그·두 손가락으로 되고, Esc 나 오른쪽 위 버튼으로 나간다.
let mapIdleTimer = 0
let wakeLock: { release(): Promise<void> } | null = null
let enteredFullscreen = false

/** 지도 보기 배치: 가로 화면은 오른쪽에, 세로 화면은 아래에 QR 띠를 두고 나머지를 캔버스가 꽉 채운다 */
function layoutMapView() {
  const W = innerWidth
  const H = innerHeight
  const side = W >= H
  document.body.classList.toggle('mapview-side', side)
  document.body.classList.toggle('mapview-bottom', !side)
  const root = document.documentElement.style
  root.setProperty('--sheet-h', '0px')
  root.setProperty('--area-h', `${H}px`)
  // 남는 공간을 [왼쪽 여백 | 캔버스 | 사이 | QR | 오른쪽 여백] 으로 고르게 나눠 한쪽으로 쏠려 보이지 않게
  if (side) {
    const w = Math.round(clamp(W * 0.24, 220, 420))
    const canvas = Math.min(W - w, H) * view.fitPad
    const m = Math.round(Math.max(12, (W - w - canvas) / 3))
    root.setProperty('--mq-w', `${w}px`)
    root.setProperty('--mq-m', `${m}px`)
    // 세로가 낮은 화면(가로로 든 폰)은 제목·안내를 빼고 QR 을 카드 안에 들어가게 줄인다
    const short = H < 560
    document.body.classList.toggle('mapview-short', short)
    root.setProperty('--mq-qr', `${Math.round(Math.min(w - 40, short ? H - 150 : H * 0.6))}px`)
    view.setArea(W - w - m, H)
  } else {
    const h = Math.round(clamp(H * 0.22, 150, 300))
    const canvas = Math.min(W, H - h) * view.fitPad
    const m = Math.round(Math.max(12, (H - h - canvas) / 3))
    root.setProperty('--mq-h', `${h}px`)
    root.setProperty('--mq-m', `${m}px`)
    root.setProperty('--mq-qr', `${h - 40}px`)
    view.setArea(W, H - h - m)
  }
}

function mapViewWake() {
  if (!mapView) return
  document.body.classList.remove('mapview-idle')
  clearTimeout(mapIdleTimer)
  mapIdleTimer = window.setTimeout(() => document.body.classList.add('mapview-idle'), 2500)
}

async function setMapView(on: boolean) {
  if (on === mapView) return
  if (on && !me?.admin) return
  mapView = on
  if (on) {
    setAccountOpen(false)
    adminEl.hidden = true
    if (editMode) setEditMode(false)
    if (aiMode) aiToggle.click()
    setQrOpen(false)
  }
  document.body.classList.toggle('mapview', on)
  if (!on) document.body.classList.remove('mapview-side', 'mapview-bottom', 'mapview-short')
  view.fitPad = on ? 0.99 : 0.94 // 시연 때는 여백 없이 꽉
  layoutSheet()
  if (on) {
    view.fit()
    $('mapview-online').textContent = $('online-count').textContent
    if (!$('mapview-qr-code').firstChild) {
      $('mapview-qr-url').textContent = shareUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')
      qrSvg(shareUrl)
        .then((svg) => ($('mapview-qr-code').innerHTML = svg))
        .catch(() => ($('mapview-qr').hidden = true))
    }
    mapViewWake()
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
        enteredFullscreen = true
      }
    } catch {
      /* iOS 사파리 등 전체화면이 안 되는 곳은 화면 안에서만 가득 채운다 */
    }
    try {
      // 시연 중 화면이 꺼지지 않게
      wakeLock = (await (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')) ?? null
    } catch {
      wakeLock = null
    }
  } else {
    clearTimeout(mapIdleTimer)
    document.body.classList.remove('mapview-idle')
    wakeLock?.release().catch(() => {})
    wakeLock = null
    if (enteredFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {})
    enteredFullscreen = false
    view.fit()
  }
  render()
}

$<HTMLButtonElement>('admin-mapview').addEventListener('click', () => {
  adminEl.hidden = true
  setMapView(true)
})
// 소개·체험 자체는 tour.ts 가 연다. 여기서는 메뉴만 닫는다
$<HTMLButtonElement>('admin-tour').addEventListener('click', () => (adminEl.hidden = true))
$<HTMLButtonElement>('mapview-exit').addEventListener('click', () => setMapView(false))
window.addEventListener('keydown', (e) => {
  if (mapView && e.key === 'Escape') setMapView(false)
})
// 브라우저 전체화면을 Esc 로 풀면(이때 keydown 은 안 온다) 지도 보기도 같이 끝낸다
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && enteredFullscreen && mapView) {
    enteredFullscreen = false
    setMapView(false)
  }
})
for (const t of ['pointermove', 'pointerdown', 'wheel'] as const) window.addEventListener(t, mapViewWake, { passive: true })
// 화면이 다시 보이면 꺼졌던 화면 꺼짐 방지를 다시 건다
document.addEventListener('visibilitychange', async () => {
  // 화면을 가리면 브라우저가 잠금을 자동으로 풀어 버리므로, 돌아오면 늘 새로 건다
  if (mapView && document.visibilityState === 'visible') {
    try {
      wakeLock = (await (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')) ?? null
    } catch {
      /* ignore */
    }
  }
})
$<HTMLButtonElement>('admin-close').addEventListener('click', () => (adminEl.hidden = true))
adminSearch.addEventListener('input', renderAdminList)

userChip.addEventListener('click', () => {
  if (me?.type === 'MEMBER') {
    setAccountOpen(accountEl.hidden)
  } else if (me?.loginAvailable) {
    location.href = loginUrl()
  } else {
    toast('지금은 게스트로 참여 중이에요')
  }
})

window.addEventListener('resize', () => {
  screen.resize()
  layoutSheet()
  if (mapView || practice) view.fit() // 시연 중 화면을 돌리거나 전체화면이 되면 다시 꽉 맞춘다
  render()
})

// ───────────────────────── QR 공유 ─────────────────────────
// 옆 사람에게 바로 보여줄 수 있게 이 기기에서 직접 QR 을 만든다(외부 서비스 안 씀)
const qrEl = $<HTMLDivElement>('qr')
const shareUrl = location.origin + '/'

async function qrSvg(text: string): Promise<string> {
  // 첫 화면 로딩을 가볍게: QR 라이브러리는 버튼을 눌렀을 때만 받는다
  const { default: qrcode } = await import('qrcode-generator')
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const n = qr.getModuleCount()
  let d = ''
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path d="${d}" fill="#000"/></svg>`
}

function setQrOpen(open: boolean) {
  qrEl.hidden = !open
  document.body.classList.toggle('qr-open', open)
}

async function openQr() {
  setAccountOpen(false)
  adminEl.hidden = true
  setQrOpen(true)
  if (!$('qr-code').firstChild) {
    try {
      $('qr-code').innerHTML = await qrSvg(shareUrl)
    } catch {
      setQrOpen(false)
      toast('QR 을 만들지 못했어요. 링크 복사를 이용해 주세요.')
      return
    }
    $('qr-url').textContent = shareUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')
  }
  $('qr-share').hidden = typeof navigator.share !== 'function'
}

$<HTMLButtonElement>('qr-btn').addEventListener('click', openQr)
$<HTMLButtonElement>('qr-close').addEventListener('click', () => setQrOpen(false))
qrEl.addEventListener('click', (e) => {
  if (e.target === qrEl) setQrOpen(false)
})
$<HTMLButtonElement>('qr-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shareUrl)
    toast('링크를 복사했어요')
  } catch {
    toast(shareUrl, 4000)
  }
})
$<HTMLButtonElement>('qr-share').addEventListener('click', () => {
  navigator.share({ title: 'g/place', text: '우리 학교 픽셀 캔버스에 같이 그려요!', url: shareUrl }).catch(() => {})
})

// ───────────────────────── start ─────────────────────────
consumeAuthHash()
layoutSheet()
initialView()
updatePlaceButton()
connect()
// WS 가 막힌 네트워크에서도 최소한 그림은 보이도록
setTimeout(() => {
  if (!snapshotLoaded) resync()
}, 2500)
boot()
setInterval(tickStock, 250)
// 회원은 1분마다 내 정보를 다시 받는다: 관리자 화면의 '접속 중' 표시 + 관리자 지정/해제가 새로고침 없이 반영
setInterval(() => {
  if (document.visibilityState === 'visible' && me?.type === 'MEMBER') refreshMe()
}, 60_000)

// ───────────────────────── 소개 · 체험 (왼쪽 아래 "소개") ─────────────────────────
// ───────────────────────── 소개 체험: 16×16 연습 캔버스 ─────────────────────────
// 실제 캔버스와 같은 화면(팔레트·컬러피커·편집·찍기)을 그대로 쓰고, 보드만 16×16 연습 보드로 바꾼다.
const PRACTICE_N = 16
const PRACTICE_MIN = 4
const practiceBar = $<HTMLDivElement>('practice-bar')

const practiceArt = () => (practice ? Array.from(practice.board.pixels) : [])

/** 연습 보드에 칠하기 (찍기·N칸 찍기 공통). 되돌리기 기록을 남긴다 */
function practicePlace(cells: { x: number; y: number }[]) {
  if (!practice || !cells.length) return
  practice.undo.push(practice.board.pixels.slice())
  if (practice.undo.length > 100) practice.undo.shift()
  for (const c of cells) practice.board.set(c.x, c.y, color)
  rememberColor(color)
  vibrate(12)
  if (editMode) {
    editCells.clear()
    clearHistory()
    coachEvent('place-many')
    if (!coachActive()) toast(`${cells.length}칸 칠했어요`, 1200)
  } else {
    coachEvent('place')
  }
  screen.request()
  updatePlaceButton()
  renderPracticeBar()
}

function practiceUndo() {
  const prev = practice?.undo.pop()
  if (!practice || !prev) return
  practice.board.restore(prev)
  vibrate(5)
  renderPracticeBar()
}

function renderPracticeBar() {
  if (!practice) return
  const n = practiceArt().filter((c) => c !== WHITE).length
  $('practice-count').textContent = n < PRACTICE_MIN ? `${PRACTICE_MIN - n}칸 더 칠해 주세요` : `${n}칸 칠했어요`
  $<HTMLButtonElement>('practice-done').disabled = n < PRACTICE_MIN
  $<HTMLButtonElement>('practice-undo').disabled = practice.undo.length === 0
}

const fine = () => matchMedia('(pointer: fine)').matches
/** 화면에서 연습 보드 칸 (x, y)~(x+w, y+h) 영역 */
const cellsRect = (x: number, y: number, w: number, h: number) =>
  new DOMRect(view.x + x * view.scale, view.y + y * view.scale, w * view.scale, h * view.scale)
const elRect = (id: string) => {
  const el = document.getElementById(id)
  return el && !el.hidden ? el.getBoundingClientRect() : null
}

const COACH_STEPS: CoachStep[] = [
  { id: 'select', target: () => cellsRect(7, 5, 1, 1), text: () => `칸을 하나 ${fine() ? '클릭' : '탭'}해서 골라요`, done: ['select'] },
  {
    id: 'color',
    target: () => elRect('palette'),
    text: () => '칠할 색을 골라요\n맨 왼쪽 무지개 버튼을 누르면 더 많은 색이 나와요',
    done: ['color'],
  },
  { id: 'place', target: () => elRect('place'), text: () => '‘찍기’를 누르면 고른 칸이 칠해져요', done: ['place'] },
  { id: 'edit', target: () => elRect('edit-toggle'), text: () => '여러 칸을 한 번에 칠하려면 ‘편집’을 눌러요', done: ['edit-on'] },
  {
    id: 'drag',
    target: () => cellsRect(4, 10, 8, 1),
    text: () =>
      `칸 위를 ${fine() ? '드래그해서' : '손가락으로 끌어서'} 여러 칸을 골라요\n고른 칸을 다시 끌면 지워져요${fine() ? ` · ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘Z' : 'Ctrl+Z'} 되돌리기` : ''}`,
    done: ['cells'],
    back: ['edit-off', 'edit'],
  },
  {
    id: 'place-many',
    target: () => elRect('place'),
    text: () => `‘${editCells.size}칸 찍기’로 한 번에 칠해요`,
    done: ['place-many'],
    back: ['edit-off', 'edit'],
  },
  {
    id: 'finish',
    target: () => elRect('practice-done'),
    text: () => '이제 마음껏 그려 보세요!\n흰색으로 찍으면 지워지고, 위의 되돌리기 버튼으로 되돌릴 수 있어요. 다 그렸으면 여기를 눌러요',
    done: ['done'],
    final: true,
  },
]

function startPractice(art: number[], opts: { coach: boolean; onDone: (art: number[]) => void; onExit: () => void }) {
  if (editMode) setEditMode(false)
  if (aiMode) aiToggle.click()
  if (!pickerEl.hidden) setPickerOpen(false)
  const pb = new Board(PRACTICE_N)
  art.forEach((c, i) => c !== WHITE && pb.set(i % PRACTICE_N, Math.floor(i / PRACTICE_N), c))
  pb.onDirty = () => screen.request()
  practice = { board: pb, undo: [], saved: { x: view.x, y: view.y, scale: view.scale, selected }, onDone: opts.onDone, onExit: opts.onExit }
  selected = null
  screen.board = pb
  view.size = PRACTICE_N
  view.max = 400
  document.body.classList.add('practicing')
  practiceBar.hidden = false
  $('coords').textContent = `${fine() ? '클릭' : '탭'}해서 칸을 고르세요`
  $('pixel-owner').textContent = ''
  layoutSheet()
  view.fit()
  renderStock()
  renderPracticeBar()
  if (opts.coach) startCoach(COACH_STEPS)
  render()
}

function stopPractice() {
  if (!practice) return
  const { saved } = practice
  if (editMode) setEditMode(false)
  stopCoach()
  practice = null
  screen.board = board
  view.size = SIZE
  view.fitPad = mapView ? 0.99 : 0.94
  view.max = 48
  document.body.classList.remove('practicing')
  practiceBar.hidden = true
  selected = saved.selected
  view.scale = saved.scale
  view.x = saved.x
  view.y = saved.y
  layoutSheet() // 위치 제한을 다시 건다
  $('coords').textContent = selected ? `(${selected.x}, ${selected.y})` : '탭해서 칸을 고르세요'
  $('pixel-owner').textContent = ''
  renderStock()
  render()
}

$<HTMLButtonElement>('practice-exit').addEventListener('click', () => practice?.onExit())
$<HTMLButtonElement>('practice-undo').addEventListener('click', practiceUndo)
$<HTMLButtonElement>('practice-done').addEventListener('click', () => {
  if (!practice) return
  coachEvent('done')
  practice.onDone(practiceArt())
})
window.addEventListener('keydown', (e) => {
  if (!practice || e.key !== 'Escape') return
  const t = e.target as HTMLElement | null
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
  if (!pickerEl.hidden) return setPickerOpen(false)
  if (editMode) return setEditMode(false)
  practice.onExit()
})
initCoach(() => renderPracticeBar())

initTour({
  view,
  board,
  toast,
  isAdmin: () => !!me?.admin,
  prepare() {
    setAccountOpen(false)
    adminEl.hidden = true
    setQrOpen(false)
    if (editMode) setEditMode(false)
    if (aiMode) aiToggle.click()
  },
  practice: { start: startPractice, stop: stopPractice },
})
