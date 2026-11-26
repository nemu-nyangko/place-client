import './style.css'
import {
  ApiError,
  WS_URL,
  aiCooldown,
  aiRetouch,
  ensureSession,
  fetchCanvas,
  fetchMe,
  loginUrl,
  pixelInfo,
  placePixel,
  setToken,
  type Me,
  type StockInfo,
} from './api'
import { BASE_COLORS, Board, PALETTE, PICKER_GRAY_START, PICKER_HUES, PICKER_TONES, SIZE, Screen, View, clamp } from './board'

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

// ───────────────────────── state ─────────────────────────
let me: Me | null = null
let selected: { x: number; y: number } | null = null
let color = 3
let aiMode = false
let aiReadyAt = 0
const stock = { n: 0, max: 0, regen: 60, nextAt: 0 }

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
  const sheetH = sheet.offsetHeight
  document.documentElement.style.setProperty('--sheet-h', `${sheetH}px`)
  document.documentElement.style.setProperty('--area-h', `${innerHeight - sheetH}px`)
  // 남은 캔버스 영역이 너무 좁으면 확대 바를 숨긴다(핀치·휠은 그대로 된다)
  $<HTMLDivElement>('zoombar').hidden = innerHeight - sheetH < 180
  view.setArea(innerWidth, innerHeight - sheetH)
}

function render() {
  screen.request()
  renderZoomBar()
  if (selected && !aiMode) {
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
  scheduleUrlUpdate()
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

viewport.addEventListener('pointerdown', (e) => {
  viewport.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pointers.size === 1) gesture = { moved: false, multi: false, startX: e.clientX, startY: e.clientY }
  else {
    gesture.multi = true
    pinchPrev = pinchState()
  }
})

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
    if (!gesture.moved && Math.hypot(cur.x - gesture.startX, cur.y - gesture.startY) > 6) gesture.moved = true
    if (gesture.moved) view.pan(cur.x - prev.x, cur.y - prev.y)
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
  if (pointers.size === 0 && e.type === 'pointerup' && !gesture.moved && !gesture.multi) tap(e.clientX, e.clientY)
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

function tap(sx: number, sy: number) {
  const [x, y] = view.toCanvas(sx, sy)
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return
  select(x, y)
  // 멀리서 탭하면 해당 위치로 확대해 정확히 고를 수 있게
  if (view.scale < 6) view.centerOn(x, y, 14)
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
// 청록은 피커 안의 비슷한 색으로 대신 고를 수 있고, 이미 캔버스에 찍힌 청록 픽셀은 그대로 보인다.
const HIDDEN_BASE = 9
const CUSTOM_KEY = 'gplace.custom'
const paletteEl = $<HTMLDivElement>('palette')
const pickerEl = $<HTMLDivElement>('picker')
const pickerCanvas = $<HTMLCanvasElement>('picker-grid')
const pickerPreview = $<HTMLSpanElement>('picker-preview')
const pickerLabel = $<HTMLSpanElement>('picker-label')
const PICKER_COLS = PICKER_HUES
const PICKER_ROWS = PICKER_TONES.length + 1 // 마지막 줄은 회색

let customColor = (() => {
  try {
    const v = Number(localStorage.getItem(CUSTOM_KEY))
    return v >= BASE_COLORS && v < PALETTE.length ? v : -1
  } catch {
    return -1
  }
})()

const pickerSwatch = document.createElement('button')
const swatches: HTMLButtonElement[] = []

function cellIndex(col: number, row: number) {
  return row < PICKER_TONES.length ? BASE_COLORS + row * PICKER_HUES + col : PICKER_GRAY_START + col
}

function renderPalette() {
  swatches.forEach((b, i) => b.setAttribute('aria-checked', String(i === color)))
  const custom = color >= BASE_COLORS
  pickerSwatch.setAttribute('aria-checked', String(custom))
  pickerSwatch.classList.toggle('has-color', customColor >= 0)
  pickerSwatch.style.setProperty('--custom', customColor >= 0 ? PALETTE[customColor].hex : 'transparent')
  if (!pickerEl.hidden) drawPicker()
}

function setColor(c: number) {
  color = c
  if (c >= BASE_COLORS) {
    customColor = c
    try {
      localStorage.setItem(CUSTOM_KEY, String(c))
    } catch {
      /* ignore */
    }
  }
  renderPalette()
}

function setPickerOpen(open: boolean) {
  pickerEl.hidden = !open
  sheet.classList.toggle('picking', open)
  pickerSwatch.setAttribute('aria-expanded', String(open))
  if (open) drawPicker()
  layoutSheet()
  render()
}

function drawPicker() {
  const dpr = devicePixelRatio || 1
  const w = pickerCanvas.clientWidth
  const h = pickerCanvas.clientHeight
  if (!w || !h) return
  pickerCanvas.width = Math.round(w * dpr)
  pickerCanvas.height = Math.round(h * dpr)
  const g = pickerCanvas.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  const cw = w / PICKER_COLS
  const gap = 4 // 회색 줄 앞 간격
  const ch = (h - gap) / PICKER_ROWS
  const rect = (col: number, row: number) => [col * cw, row * ch + (row >= PICKER_TONES.length ? gap : 0), cw, ch] as const
  for (let row = 0; row < PICKER_ROWS; row++)
    for (let col = 0; col < PICKER_COLS; col++) {
      g.fillStyle = PALETTE[cellIndex(col, row)].hex
      const [x, y, rw, rh] = rect(col, row)
      g.fillRect(Math.floor(x), Math.floor(y), Math.ceil(rw), Math.ceil(rh))
    }
  if (color >= BASE_COLORS) {
    const isGray = color >= PICKER_GRAY_START
    const col = isGray ? color - PICKER_GRAY_START : (color - BASE_COLORS) % PICKER_HUES
    const row = isGray ? PICKER_TONES.length : Math.floor((color - BASE_COLORS) / PICKER_HUES)
    const [x, y, rw, rh] = rect(col, row)
    g.lineWidth = 2
    g.strokeStyle = '#000'
    g.strokeRect(x - 1, y - 1, rw + 2, rh + 2)
    g.strokeStyle = '#fff'
    g.strokeRect(x - 3, y - 3, rw + 6, rh + 6)
    pickerPreview.style.background = PALETTE[color].hex
    pickerLabel.textContent = PALETTE[color].hex
  } else {
    pickerPreview.style.background = 'transparent'
    pickerLabel.textContent = '색을 끌어서 골라요'
  }
}

function pickAt(e: PointerEvent) {
  const r = pickerCanvas.getBoundingClientRect()
  const col = clamp(Math.floor(((e.clientX - r.left) / r.width) * PICKER_COLS), 0, PICKER_COLS - 1)
  const row = clamp(Math.floor(((e.clientY - r.top) / r.height) * PICKER_ROWS), 0, PICKER_ROWS - 1)
  const c = cellIndex(col, row)
  if (c !== color) {
    setColor(c)
    vibrate(3)
  }
}

PALETTE.slice(0, BASE_COLORS).forEach((c, i) => {
  if (i === 0) {
    pickerSwatch.type = 'button'
    pickerSwatch.className = 'swatch picker-swatch'
    pickerSwatch.title = '컬러피커'
    pickerSwatch.setAttribute('role', 'radio')
    pickerSwatch.setAttribute('aria-label', '컬러피커로 다른 색 고르기')
    pickerSwatch.addEventListener('click', () => {
      vibrate(5)
      if (pickerEl.hidden) {
        if (customColor >= 0) setColor(customColor)
        setPickerOpen(true)
      } else if (color < BASE_COLORS && customColor >= 0) {
        setColor(customColor)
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
    setColor(i)
    if (!pickerEl.hidden) setPickerOpen(false)
    vibrate(5)
  })
  swatches[i] = b
  paletteEl.appendChild(b)
})

pickerCanvas.addEventListener('pointerdown', (e) => {
  pickerCanvas.setPointerCapture(e.pointerId)
  pickAt(e)
})
pickerCanvas.addEventListener('pointermove', (e) => {
  if (pickerCanvas.hasPointerCapture(e.pointerId)) pickAt(e)
})
$<HTMLButtonElement>('picker-done').addEventListener('click', () => setPickerOpen(false))
renderPalette()

// ───────────────────────── stock ─────────────────────────
function applyStock(s: StockInfo) {
  stock.n = s.stock
  stock.max = s.maxStock
  stock.regen = s.regenSeconds
  stock.nextAt = s.stock >= s.maxStock ? 0 : Date.now() + s.secondsUntilNextCharge * 1000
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
  if (!me) {
    placeBtn.disabled = true
    placeBtn.textContent = '불러오는 중'
  } else if (stock.n <= 0) {
    placeBtn.disabled = true
    placeBtn.classList.add('waiting')
    placeBtn.textContent = fmtClock((stock.nextAt - Date.now()) / 1000)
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
placeBtn.addEventListener('click', async () => {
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
    $('pixel-owner').textContent = `${me?.type === 'MEMBER' ? me.name : '👤 게스트'} · 방금`
    if (me?.type === 'GUEST' && stock.n === 0) showLoginNudge()
  } catch (e) {
    if (board.get(x, y) === chosen) board.set(x, y, before)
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
  aiMode = !aiMode
  aiToggle.classList.toggle('on', aiMode)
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
    board.load(await fetchCanvas())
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
        if (msg.type === 'ONLINE') $('online-count').textContent = String(msg.count)
      } catch {
        /* ignore */
      }
      return
    }
    const buf = e.data as ArrayBuffer
    if (new Uint8Array(buf)[0] !== 1) return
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
  userChip.textContent = member ? (me.name ?? '회원') : '게스트'
  userChip.classList.toggle('member', member)
  loginCta.hidden = member || !me.loginAvailable
  aiToggle.classList.toggle('locked', !member)
  if (!member) {
    $('cta-member-stock').textContent = String(memberStockHint)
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
userChip.addEventListener('click', () => {
  if (me?.type === 'MEMBER') {
    if (confirm(`${me.name ?? '회원'}님, 로그아웃할까요?`)) {
      setToken(null)
      location.reload()
    }
  } else if (me?.loginAvailable) {
    location.href = loginUrl()
  } else {
    toast('지금은 게스트로 참여 중이에요')
  }
})

window.addEventListener('resize', () => {
  screen.resize()
  layoutSheet()
  render()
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
