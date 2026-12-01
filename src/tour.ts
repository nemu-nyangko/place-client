// ───────────────────────── 소개 페이지 · 체험 ─────────────────────────
// 왼쪽 아래 "소개" → 시작 카드에서 "시작하기" →
//   ① 10초 소개 애니메이션 → ② 16×16 가상 캔버스에 그리기 → AI 로 다듬기 →
//   ③ 서버가 고른 실제 캔버스의 빈자리에 넣고, 그 자리로 화면이 날아가 보여 준다.
import { ApiError, tutorialRetouch, tutorialStamp, tutorialStatus } from './api'
import { PALETTE, clamp, type Board, type View } from './board'

const N = 16
const MIN_CELLS = 4
const INTRO_SECONDS = 9.5

export interface TourDeps {
  view: View
  board: Board
  toast: (msg: string, ms?: number) => void
  /** 다른 창·모드(편집, AI, 계정 카드 등)를 닫는다 */
  prepare: () => void
}

type Stage = 'start' | 'intro' | 'draw' | 'ai' | 'stamp'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
let d: TourDeps

const overlay = () => $<HTMLDivElement>('tour')
let stage: Stage | null = null
let art: number[] = new Array(N * N).fill(0)
let aiArt: number[] | null = null
let useAi = false
let color = 3 // 검정
let erasing = false
const undoStack: number[][] = []
let status: { aiAvailable: boolean; stamped: boolean } = { aiAvailable: true, stamped: false }
let mark: { x: number; y: number } | null = null
let introRaf = 0

const painted = (p: number[]) => p.reduce((n, c) => n + (c !== 0 ? 1 : 0), 0)
const finalArt = () => (useAi && aiArt ? aiArt : art)

// ───────── 단계 전환 ─────────
function show(next: Stage) {
  stage = next
  for (const s of overlay().querySelectorAll<HTMLElement>('.tour-stage')) s.hidden = s.dataset.stage !== next
  overlay().dataset.stage = next
  if (next !== 'intro') cancelAnimationFrame(introRaf)
  if (next === 'intro') playIntro()
  if (next === 'draw') requestAnimationFrame(drawGrid)
  if (next === 'ai') enterAi()
  if (next === 'stamp') enterStamp()
}

function open() {
  d.prepare()
  overlay().hidden = false
  document.body.classList.add('tour-open')
  show('start')
  tutorialStatus()
    .then((s) => (status = s))
    .catch(() => {})
}

function close() {
  cancelAnimationFrame(introRaf)
  overlay().hidden = true
  document.body.classList.remove('tour-open')
  stage = null
}

// ───────── ① 10초 소개 애니메이션 ─────────
const CAPTIONS: [number, string, string][] = [
  [0, 'g/place', 'GSM 모두가 함께 그리는 실시간 픽셀 캔버스'],
  [2.6, '한 칸씩, 모두에게 실시간으로', '누가 찍든 0.05초 만에 모든 화면에 나타나요'],
  [5.2, 'AI가 그림을 다듬어 줘요', '거친 낙서도 한 번에 완성된 작품으로'],
  [7.6, '이제 직접 해 볼까요?', '16×16 칸에 그려서 진짜 캔버스에 넣어 봐요'],
]

/** 깔끔한 하트(완성본): 3 검정 테두리, 4 빨강, 14 분홍 하이라이트 */
const HEART = [
  '.333...333.',
  '3E443.34443',
  '3E444344443',
  '34444444443',
  '34444444443',
  '.344444443.',
  '..3444443..',
  '...34443...',
  '....343....',
  '.....3.....',
]
const HEART_W = 11
const HEART_H = HEART.length
const heartAt = (c: number, r: number) => {
  const ch = HEART[r]?.[c] ?? '.'
  return ch === '.' ? 0 : ch === 'E' ? 14 : Number(ch)
}

function playIntro() {
  const cv = $<HTMLCanvasElement>('tour-anim')
  const cap = $<HTMLDivElement>('tour-cap')
  const fill = $<HTMLDivElement>('tour-progress-fill')
  const ctx = cv.getContext('2d')!
  const dpr = Math.min(devicePixelRatio || 1, 2)
  const W = cv.clientWidth
  const H = cv.clientHeight
  cv.width = Math.round(W * dpr)
  cv.height = Math.round(H * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const cols = 28
  const rows = 16
  const cell = Math.floor(Math.min((W - 24) / cols, (H * 0.55) / rows))
  const gx = Math.round((W - cols * cell) / 2)
  const gy = Math.round(H * 0.42 - (rows * cell) / 2)
  const rand = mulberry(7)
  const pick = () => [4, 5, 6, 8, 10, 12, 13, 14, 3][Math.floor(rand() * 9)]

  // 장면 1: 여기저기 픽셀이 하나씩 / 장면 2: 학생 커서 셋이 찍고 퍼진다
  const pops = Array.from({ length: 70 }, () => ({ c: Math.floor(rand() * cols), r: Math.floor(rand() * rows), color: pick(), t: 0.3 + rand() * 2.3 }))
  const cursors = ['1학년', '2학년', '3학년']
  const placements = Array.from({ length: 24 }, (_, i) => ({
    k: i % 3,
    c: Math.floor(rand() * cols),
    r: Math.floor(rand() * rows),
    color: pick(),
    t: 2.75 + Math.floor(i / 3) * 0.3 + (i % 3) * 0.08,
  }))
  // 장면 3: 거친 낙서(빨강만, 군데군데 빠지고 튀어나옴) → AI 가 위에서부터 훑으며 완성본으로
  const rough: number[] = []
  for (let r = 0; r < HEART_H; r++)
    for (let c = 0; c < HEART_W; c++) {
      const v = heartAt(c, r)
      rough.push(v !== 0 && rand() < 0.82 ? 4 : v === 0 && rand() < 0.05 ? 4 : 0)
    }

  const start = performance.now()
  let capIndex = -1
  const frame = (now: number) => {
    const t = (now - start) / 1000
    fill.style.width = `${Math.min(100, (t / INTRO_SECONDS) * 100)}%`
    const ci = CAPTIONS.reduce((a, [at], i) => (t >= at ? i : a), 0)
    if (ci !== capIndex) {
      capIndex = ci
      cap.classList.remove('show')
      void cap.offsetWidth
      cap.innerHTML = `<b>${CAPTIONS[ci][1]}</b><span>${CAPTIONS[ci][2]}</span>`
      cap.classList.add('show')
    }

    ctx.clearRect(0, 0, W, H)
    const sceneGrid = t < 5.2 ? 1 : t < 5.6 ? 1 - (t - 5.2) / 0.4 : t >= 7.6 ? Math.min(1, (t - 7.6) / 0.4) : 0
    if (sceneGrid > 0) {
      // 끝 장면에서는 캔버스가 멀어지며 하트가 그 안에 들어가 있다
      const zoom = t >= 7.6 ? 1 - Math.min(1, (t - 7.6) / 1.6) * 0.25 : 1
      ctx.save()
      ctx.globalAlpha = sceneGrid
      ctx.translate(W / 2, gy + (rows * cell) / 2)
      ctx.scale(zoom, zoom)
      ctx.translate(-W / 2, -(gy + (rows * cell) / 2))
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(gx, gy, cols * cell, rows * cell)
      ctx.strokeStyle = 'rgba(0,0,0,0.06)'
      ctx.lineWidth = 1
      for (let c = 1; c < cols; c++) line(ctx, gx + c * cell, gy, gx + c * cell, gy + rows * cell)
      for (let r = 1; r < rows; r++) line(ctx, gx, gy + r * cell, gx + cols * cell, gy + r * cell)
      const cellAt = (c: number, r: number, color: number, age: number) => {
        const s = Math.min(1, age / 0.15)
        const inset = (cell * (1 - s)) / 2
        ctx.fillStyle = PALETTE[color].hex
        ctx.fillRect(gx + c * cell + inset, gy + r * cell + inset, cell * s, cell * s)
      }
      for (const p of pops) if (t >= p.t) cellAt(p.c, p.r, p.color, t - p.t)
      for (const p of placements) if (t >= p.t) cellAt(p.c, p.r, p.color, t - p.t)
      if (t >= 7.6) {
        const hc = Math.floor((cols - HEART_W) / 2)
        const hr = Math.floor((rows - HEART_H) / 2)
        for (let r = 0; r < HEART_H; r++) for (let c = 0; c < HEART_W; c++) {
          const v = heartAt(c, r)
          if (v) cellAt(hc + c, hr + r, v, 1)
        }
      }
      // 장면 2: 찍는 순간 퍼지는 물결 + 학년 커서
      if (t >= 2.6 && t < 5.4) {
        for (const p of placements) {
          const age = t - p.t
          if (age < 0 || age > 0.5) continue
          ctx.strokeStyle = PALETTE[p.color].hex
          ctx.globalAlpha = sceneGrid * (1 - age / 0.5)
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(gx + (p.c + 0.5) * cell, gy + (p.r + 0.5) * cell, cell * (0.6 + age * 4), 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.globalAlpha = sceneGrid
        cursors.forEach((label, k) => {
          const mine = placements.filter((p) => p.k === k)
          const next = mine.find((p) => p.t > t) ?? mine[mine.length - 1]
          const prev = [...mine].reverse().find((p) => p.t <= t) ?? { c: k * 9 + 4, r: rows + 1, t: 2.6 }
          const span = Math.max(0.01, next.t - prev.t)
          const f = easeInOut(clamp((t - prev.t) / span, 0, 1))
          const x = gx + (prev.c + (next.c - prev.c) * f + 0.5) * cell
          const y = gy + (prev.r + (next.r - prev.r) * f + 0.5) * cell
          drawCursor(ctx, x, y, label)
        })
      }
      ctx.restore()
    }

    // 장면 3: 낙서 → AI 리터치
    if (t >= 5.2 && t < 7.8) {
      const a = t < 5.5 ? (t - 5.2) / 0.3 : t > 7.5 ? 1 - (t - 7.5) / 0.3 : 1
      const hcell = Math.floor(Math.min((W * 0.6) / (HEART_W + 2), (H * 0.42) / (HEART_H + 2)))
      const hx = Math.round((W - HEART_W * hcell) / 2)
      const hy = Math.round(H * 0.42 - (HEART_H * hcell) / 2)
      const scan = clamp((t - 6.0) / 1.1, 0, 1) * HEART_H // 이 줄 위쪽은 완성본
      ctx.save()
      ctx.globalAlpha = a
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(hx - hcell, hy - hcell, (HEART_W + 2) * hcell, (HEART_H + 2) * hcell)
      for (let r = 0; r < HEART_H; r++)
        for (let c = 0; c < HEART_W; c++) {
          const v = r < scan ? heartAt(c, r) : rough[r * HEART_W + c]
          if (!v) continue
          ctx.fillStyle = PALETTE[v].hex
          ctx.fillRect(hx + c * hcell, hy + r * hcell, hcell, hcell)
        }
      if (t >= 6.0 && t <= 7.15) {
        const sy = hy + scan * hcell
        const grad = ctx.createLinearGradient(0, sy - hcell * 1.5, 0, sy)
        grad.addColorStop(0, 'rgba(120,160,255,0)')
        grad.addColorStop(1, 'rgba(120,160,255,0.55)')
        ctx.fillStyle = grad
        ctx.fillRect(hx - hcell, sy - hcell * 1.5, (HEART_W + 2) * hcell, hcell * 1.5)
        ctx.fillStyle = '#7aa2ff'
        ctx.fillRect(hx - hcell, sy - 2, (HEART_W + 2) * hcell, 3)
      }
      if (t > 7.1) sparkle(ctx, hx + HEART_W * hcell, hy, hcell, t - 7.1)
      ctx.restore()
    }

    if (t >= INTRO_SECONDS) return show('draw')
    introRaf = requestAnimationFrame(frame)
  }
  introRaf = requestAnimationFrame(frame)
}

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  ctx.beginPath()
  ctx.moveTo(x0 + 0.5, y0 + 0.5)
  ctx.lineTo(x1 + 0.5, y1 + 0.5)
  ctx.stroke()
}

function drawCursor(ctx: CanvasRenderingContext2D, x: number, y: number, label: string) {
  ctx.fillStyle = '#111318'
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x, y + 16)
  ctx.lineTo(x + 4.5, y + 12)
  ctx.lineTo(x + 11, y + 12)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.font = '700 11px system-ui, sans-serif'
  const w = ctx.measureText(label).width + 10
  ctx.fillStyle = '#ff4500'
  ctx.beginPath()
  ctx.roundRect(x + 10, y + 14, w, 18, 9)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.fillText(label, x + 15, y + 27)
}

function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, age: number) {
  const a = Math.max(0, 1 - age / 0.7)
  ctx.globalAlpha *= a
  ctx.fillStyle = '#FFD635'
  for (const [dx, dy, k] of [[0, 0, 1], [-1.6, 1.2, 0.6], [0.8, 2, 0.5]] as const) {
    const cx = x + dx * s
    const cy = y + dy * s
    const r = s * k * (0.6 + age)
    ctx.beginPath()
    ctx.moveTo(cx, cy - r)
    ctx.lineTo(cx + r * 0.25, cy - r * 0.25)
    ctx.lineTo(cx + r, cy)
    ctx.lineTo(cx + r * 0.25, cy + r * 0.25)
    ctx.lineTo(cx, cy + r)
    ctx.lineTo(cx - r * 0.25, cy + r * 0.25)
    ctx.lineTo(cx - r, cy)
    ctx.lineTo(cx - r * 0.25, cy - r * 0.25)
    ctx.closePath()
    ctx.fill()
  }
}

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)

function mulberry(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ───────── 16×16 그림 그리기 ─────────
/** 16×16 그림을 캔버스 요소 크기에 맞춰 그린다 */
function paintArt(cv: HTMLCanvasElement, pixels: number[], grid: boolean) {
  const dpr = Math.min(devicePixelRatio || 1, 2)
  const size = cv.clientWidth
  if (!size) return
  cv.width = cv.height = Math.round(size * dpr)
  const ctx = cv.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const cell = size / N
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, size, size)
  for (let i = 0; i < N * N; i++) {
    if (!pixels[i]) continue
    ctx.fillStyle = PALETTE[pixels[i]].hex
    ctx.fillRect(Math.floor((i % N) * cell), Math.floor(Math.floor(i / N) * cell), Math.ceil(cell), Math.ceil(cell))
  }
  if (grid) {
    ctx.strokeStyle = 'rgba(0,0,0,0.08)'
    ctx.lineWidth = 1
    for (let k = 1; k < N; k++) {
      line(ctx, Math.round(k * cell), 0, Math.round(k * cell), size)
      line(ctx, 0, Math.round(k * cell), size, Math.round(k * cell))
    }
  }
}

function drawGrid() {
  paintArt($('tour-grid'), art, true)
  const n = painted(art)
  const next = $<HTMLButtonElement>('tour-to-ai')
  next.disabled = n < MIN_CELLS
  $('tour-count').textContent = n < MIN_CELLS ? `${MIN_CELLS - n}칸 더 칠해 주세요` : `${n}칸 칠했어요`
  $<HTMLButtonElement>('tour-undo').disabled = undoStack.length === 0
}

function renderPalette() {
  const el = $('tour-palette')
  el.replaceChildren(
    ...PALETTE.slice(0, 16).map((c, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'tour-swatch'
      b.style.background = c.hex
      b.title = c.name
      b.setAttribute('aria-label', c.name)
      b.classList.toggle('on', !erasing && i === color)
      b.addEventListener('click', () => {
        color = i
        erasing = false
        renderPalette()
      })
      return b
    }),
  )
  $('tour-erase').classList.toggle('on', erasing)
}

function bindGrid() {
  const cv = $<HTMLCanvasElement>('tour-grid')
  let last: [number, number] | null = null
  let before: number[] | null = null
  const cellOf = (e: PointerEvent): [number, number] => {
    const r = cv.getBoundingClientRect()
    return [Math.floor(((e.clientX - r.left) / r.width) * N), Math.floor(((e.clientY - r.top) / r.height) * N)]
  }
  const paintTo = (x: number, y: number) => {
    const [fx, fy] = last ?? [x, y]
    const steps = Math.max(Math.abs(x - fx), Math.abs(y - fy), 1)
    for (let i = 0; i <= steps; i++) {
      const cx = Math.round(fx + ((x - fx) * i) / steps)
      const cy = Math.round(fy + ((y - fy) * i) / steps)
      if (cx >= 0 && cy >= 0 && cx < N && cy < N) art[cy * N + cx] = erasing ? 0 : color
    }
    last = [x, y]
    drawGrid()
  }
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId)
    before = art.slice()
    last = null
    paintTo(...cellOf(e))
  })
  cv.addEventListener('pointermove', (e) => {
    if (before) paintTo(...cellOf(e))
  })
  const end = () => {
    if (before && before.some((c, i) => c !== art[i])) {
      undoStack.push(before)
      if (undoStack.length > 100) undoStack.shift()
      aiArt = null // 그림이 바뀌면 이전 AI 결과는 버린다
    }
    before = null
    last = null
    drawGrid()
  }
  cv.addEventListener('pointerup', end)
  cv.addEventListener('pointercancel', end)
}

function undo() {
  const prev = undoStack.pop()
  if (!prev) return
  art = prev
  aiArt = null
  drawGrid()
}

// ───────── AI 로 다듬기 ─────────
function enterAi() {
  requestAnimationFrame(() => {
    paintArt($('tour-mine'), art, false)
    renderAiPick()
  })
  const row = $('tour-ai-row')
  row.hidden = !status.aiAvailable
  if (!status.aiAvailable) setAiMsg('지금은 AI를 쓸 수 없어서 내 그림으로 진행해요')
  else if (!aiArt) setAiMsg('')
}

function renderAiPick() {
  const aiCv = $<HTMLCanvasElement>('tour-ai')
  if (aiArt) paintArt(aiCv, aiArt, false)
  else {
    const ctx = aiCv.getContext('2d')!
    aiCv.width = aiCv.height = 1
    ctx.clearRect(0, 0, 1, 1)
  }
  $('tour-pick-ai').classList.toggle('empty', !aiArt)
  $('tour-pick-ai').classList.toggle('on', useAi && !!aiArt)
  $('tour-pick-mine').classList.toggle('on', !(useAi && aiArt))
}

function setAiMsg(msg: string, bad = false) {
  const el = $('tour-ai-msg')
  el.textContent = msg
  el.classList.toggle('bad', bad)
}

async function runAi() {
  const btn = $<HTMLButtonElement>('tour-ai-go')
  btn.disabled = true
  $('tour-pick-ai').classList.add('loading')
  setAiMsg('AI가 그림을 다듬는 중… 10초쯤 걸려요')
  try {
    const res = await tutorialRetouch(art, $<HTMLInputElement>('tour-prompt').value.trim())
    aiArt = res.pixels
    useAi = true
    setAiMsg(res.changed ? res.message || 'AI가 다듬었어요!' : 'AI가 보기엔 이미 충분히 멋지대요!')
    btn.textContent = '다시 다듬기'
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0
    const body = e instanceof ApiError ? e.body : {}
    setAiMsg(
      status === 429
        ? 'AI 체험은 하루 3번까지예요. 내 그림으로 계속할 수 있어요'
        : status === 422
          ? String(body.message || '그 요청은 그릴 수 없어요')
          : status === 503
            ? '지금은 AI를 쓸 수 없어요. 내 그림으로 계속할 수 있어요'
            : 'AI가 잠깐 바빠요. 다시 눌러 보세요',
      true,
    )
  } finally {
    btn.disabled = false
    $('tour-pick-ai').classList.remove('loading')
    renderAiPick()
  }
}

// ───────── 진짜 캔버스에 넣기 ─────────
function enterStamp() {
  requestAnimationFrame(() => paintArt($('tour-final'), finalArt(), false))
  const msg = $('tour-stamp-msg')
  msg.classList.toggle('bad', status.stamped)
  msg.textContent = status.stamped ? '이미 작품을 넣었어요. 한 사람당 한 번만 넣을 수 있어요' : ''
  updateName()
  // 폰에서는 키보드가 그림을 가리므로 PC 에서만 바로 입력 칸으로
  if (!status.stamped && matchMedia('(pointer: fine)').matches) $('tour-name').focus()
}

/** 만든이 이름: 앞뒤 공백 정리, 서버와 같이 1~12글자 */
const nameValue = () => $<HTMLInputElement>('tour-name').value.replace(/\s+/g, ' ').trim()

function updateName() {
  const name = nameValue()
  const preview = $('tour-name-preview')
  preview.replaceChildren('캔버스에는 ', Object.assign(document.createElement('b'), { textContent: `${name || '이름'} (체험)` }), '으로 보여요')
  $<HTMLButtonElement>('tour-stamp-go').disabled = status.stamped || !name
}

async function stamp() {
  const go = $<HTMLButtonElement>('tour-stamp-go')
  const msg = $('tour-stamp-msg')
  const pixels = finalArt()
  const name = nameValue()
  if (!name) {
    $('tour-name').focus()
    return
  }
  go.disabled = true
  msg.classList.remove('bad')
  msg.textContent = '빈자리를 찾는 중…'
  try {
    const res = await tutorialStamp(pixels, name)
    status.stamped = true
    close()
    // WS 로 곧 확정되지만 바로 보이게 먼저 그려 둔다
    pixels.forEach((c, i) => c && d.board.set(res.x + (i % N), res.y + Math.floor(i / N), c))
    await flyTo(res.x, res.y)
    mark = { x: res.x, y: res.y }
    tourRender()
    $('tour-done-text').textContent = `(${res.x + N / 2}, ${res.y + N / 2}) 근처에 내 작품이 들어갔어요`
    $('tour-done').hidden = false
  } catch (e) {
    const s = e instanceof ApiError ? e.status : 0
    if (s === 409) status.stamped = true
    msg.classList.add('bad')
    msg.textContent =
      s === 409
        ? '이미 작품을 넣었어요. 한 사람당 한 번만 넣을 수 있어요'
        : s === 503
          ? '지금은 캔버스에 빈자리가 없어요'
          : s === 429
            ? '지금 체험하는 사람이 많아요. 잠시 후 다시 눌러 주세요'
            : s === 400 && e instanceof ApiError && e.body.invalidName
              ? '이름을 1~12글자로 적어 주세요'
              : s === 400
              ? `칠한 칸이 ${MIN_CELLS}개 이상이어야 해요`
              : '네트워크 오류 — 다시 눌러 주세요'
    go.disabled = s === 409 || !name
  }
}

/** 지금 보는 곳 → 전체 캔버스 → 작품 자리로 날아가며 확대 */
function flyTo(x: number, y: number): Promise<void> {
  const v = d.view
  const [sx, sy] = v.toCanvas(v.areaW / 2, v.areaH / 2)
  const s0 = v.scale
  const fit = v.fitScale()
  // 위 상단 바(약 50px)와 아래 완성 카드·소개/QR 버튼(약 110px) 사이 공간의 가운데에 크게
  const free = Math.max(120, v.areaH - 160)
  const target = clamp(Math.min(v.areaW * 0.6, free * 0.7) / N, fit, 24)
  const tx = x + N / 2 - 0.5
  const ty = y + N / 2 - 0.5 + 30 / target
  const legs = [
    { from: [sx, sy, s0], to: [255.5, 255.5, fit], ms: 650 },
    { from: [255.5, 255.5, fit], to: [tx, ty, target], ms: 1300 },
  ]
  return new Promise((resolve) => {
    let leg = 0
    let start = performance.now()
    const step = (now: number) => {
      const { from, to, ms } = legs[leg]
      const f = easeInOut(clamp((now - start) / ms, 0, 1))
      const scale = Math.exp(Math.log(from[2]) + (Math.log(to[2]) - Math.log(from[2])) * f)
      v.centerOn(from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, scale)
      if (f >= 1) {
        leg++
        start = now
        if (leg >= legs.length) return resolve()
      }
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
}

/** 화면이 움직일 때마다 main 의 render 에서 부른다: 작품 테두리 위치 */
export function tourRender() {
  const el = document.getElementById('tour-mark')
  if (!el || !d) return
  el.hidden = !mark
  if (!mark) return
  const v = d.view
  el.style.transform = `translate(${v.x + mark.x * v.scale}px, ${v.y + mark.y * v.scale}px)`
  el.style.width = el.style.height = `${N * v.scale}px`
}

export function initTour(deps: TourDeps) {
  d = deps
  $('tour-btn').addEventListener('click', open)
  $('tour-close').addEventListener('click', close)
  $('tour-go').addEventListener('click', () => show('intro'))
  $('tour-skip').addEventListener('click', () => show('draw'))
  $('tour-to-ai').addEventListener('click', () => show('ai'))
  $('tour-back').addEventListener('click', () => show('draw'))
  $('tour-to-stamp').addEventListener('click', () => show('stamp'))
  $('tour-back2').addEventListener('click', () => show('ai'))
  $('tour-ai-go').addEventListener('click', runAi)
  $('tour-prompt').addEventListener('keydown', (e) => e.key === 'Enter' && runAi())
  $('tour-pick-mine').addEventListener('click', () => {
    useAi = false
    renderAiPick()
  })
  $('tour-pick-ai').addEventListener('click', () => {
    if (!aiArt) return status.aiAvailable ? runAi() : undefined
    useAi = true
    renderAiPick()
  })
  $('tour-stamp-go').addEventListener('click', stamp)
  const nameInput = $<HTMLInputElement>('tour-name')
  nameInput.addEventListener('input', updateName)
  nameInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') e.stopPropagation() // 편집 단축키(Ctrl+Z 등)가 캔버스로 가지 않게
    if (e.key === 'Enter' && !e.isComposing && !$<HTMLButtonElement>('tour-stamp-go').disabled) stamp()
  })
  $('tour-erase').addEventListener('click', () => {
    erasing = !erasing
    renderPalette()
  })
  $('tour-undo').addEventListener('click', undo)
  $('tour-clear').addEventListener('click', () => {
    if (!painted(art)) return
    undoStack.push(art.slice())
    art = new Array(N * N).fill(0)
    aiArt = null
    drawGrid()
  })
  $('tour-done-close').addEventListener('click', () => {
    $('tour-done').hidden = true
    mark = null
    tourRender()
  })
  window.addEventListener('keydown', (e) => {
    if (overlay().hidden) return
    if (e.key === 'Escape') return close()
    if (stage === 'draw' && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault()
      undo()
    }
  })
  window.addEventListener('resize', () => {
    if (stage === 'draw') drawGrid()
    else if (stage === 'ai') enterAi()
    else if (stage === 'stamp') paintArt($('tour-final'), finalArt(), false)
  })
  bindGrid()
  renderPalette()
}
