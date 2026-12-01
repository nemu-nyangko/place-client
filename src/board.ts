export const SIZE = 512

/** 팔레트 버튼으로 보이는 기본 16색 (0~15) */
export const BASE_COLORS = 16
const BASE: { name: string; hex: string }[] = [
  { name: '흰색', hex: '#FFFFFF' },
  { name: '밝은 회색', hex: '#D4D7D9' },
  { name: '어두운 회색', hex: '#898D90' },
  { name: '검정', hex: '#000000' },
  { name: '빨강', hex: '#FF4500' },
  { name: '주황', hex: '#FFA800' },
  { name: '노랑', hex: '#FFD635' },
  { name: '연두', hex: '#00A368' },
  { name: '초록', hex: '#00CC78' },
  { name: '청록', hex: '#009EAA' },
  { name: '하늘', hex: '#3690EA' },
  { name: '파랑', hex: '#0052CC' },
  { name: '남색', hex: '#493AC1' },
  { name: '보라', hex: '#811E9F' },
  { name: '분홍', hex: '#FF99AA' },
  { name: '갈색', hex: '#6D482F' },
]

/** 컬러피커: 24색상 × 9톤(16~231) + 회색 24단계(232~255). 서버 Palette.kt 와 같은 공식 */
export const PICKER_HUES = 24
export const PICKER_TONES = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.22, 0.14]
export const PICKER_GRAY_START = BASE_COLORS + PICKER_HUES * PICKER_TONES.length

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0')
const toHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`

function hsl(h: number, s: number, l: number) {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return toHex(Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255))
}

/** 색상 인덱스(0~255) → 색. 픽셀은 1바이트 인덱스로 저장·전송된다 */
export const PALETTE: { name: string; hex: string }[] = [
  ...BASE,
  ...PICKER_TONES.flatMap((l, t) =>
    Array.from({ length: PICKER_HUES }, (_, h) => ({ name: `색상 ${h * 15}° · 톤 ${t + 1}`, hex: hsl(h * 15, 0.85, l) })),
  ),
  ...Array.from({ length: 24 }, (_, i) => {
    const v = Math.round((255 * (24 - i)) / 25)
    return { name: `회색 ${i + 1}`, hex: toHex(v, v, v) }
  }),
]

// ImageData 는 RGBA 바이트 순서 → little-endian Uint32 로는 ABGR
const RGBA32 = new Uint32Array(
  PALETTE.map(({ hex }) => {
    const n = parseInt(hex.slice(1), 16)
    const r = (n >> 16) & 255
    const g = (n >> 8) & 255
    const b = n & 255
    return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
  }),
)

/**
 * 512×512 색상 인덱스 버퍼.
 * 실제 픽셀은 화면에 붙지 않은 512×512 오프스크린 캔버스에 두고,
 * 화면 표시는 [Screen] 이 기기 해상도(devicePixelRatio)에 맞춰 직접 확대해 그린다.
 * (CSS transform 으로 512px 캔버스를 키우면 모바일에서 레이어가 비트맵째 늘어나 흐려진다)
 */
export class Board {
  readonly size: number
  readonly pixels: Uint8Array
  readonly source: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly image: ImageData
  private readonly rgba: Uint32Array
  private dirty = true
  onDirty: () => void = () => {}

  /** [size] 는 실제 캔버스면 512, 소개 체험의 연습 캔버스면 16 */
  constructor(size = SIZE) {
    this.size = size
    this.pixels = new Uint8Array(size * size)
    this.source = document.createElement('canvas')
    this.source.width = size
    this.source.height = size
    this.ctx = this.source.getContext('2d', { alpha: false })!
    this.image = this.ctx.createImageData(size, size)
    this.rgba = new Uint32Array(this.image.data.buffer)
    this.rgba.fill(RGBA32[0])
  }

  load(snapshot: Uint8Array) {
    const n = Math.min(snapshot.length, this.pixels.length)
    for (let i = 0; i < n; i++) {
      const c = snapshot[i]
      this.pixels[i] = c
      this.rgba[i] = RGBA32[c]
    }
    this.markDirty()
  }

  set(x: number, y: number, color: number) {
    const i = y * this.size + x
    this.pixels[i] = color
    this.rgba[i] = RGBA32[color & 255]
    this.markDirty()
  }

  get(x: number, y: number): number {
    return this.pixels[y * this.size + x]
  }

  /** 서버 바이너리 프레임: N × (x:u16, y:u16, color:u8) */
  applyPacked(view: DataView, offset: number) {
    for (let i = offset; i + 5 <= view.byteLength; i += 5) {
      const x = view.getUint16(i)
      const y = view.getUint16(i + 2)
      const c = view.getUint8(i + 4)
      if (x < this.size && y < this.size) this.set(x, y, c)
    }
  }

  /** 변경이 있었다면 오프스크린 캔버스를 갱신 (화면 그리기 직전에 호출) */
  flush() {
    if (!this.dirty) return
    this.dirty = false
    this.ctx.putImageData(this.image, 0, 0)
  }

  private markDirty() {
    this.dirty = true
    this.onDirty()
  }
}

/** 화면 전체 크기의 캔버스에 보드를 기기 해상도로 선명하게 그린다 */
export class Screen {
  private readonly ctx: CanvasRenderingContext2D
  private scheduled = false
  private dpr = 1
  private readonly canvas: HTMLCanvasElement
  /** 보여 줄 보드 — 소개 체험 중에는 16×16 연습 보드로 바뀐다 */
  board: Board
  private readonly view: View
  /** 캔버스 위에 덧그리기(편집 모드 선택 칸). s = 칸 하나의 기기 픽셀 크기, (ox, oy) = 캔버스 원점 */
  overlay: ((ctx: CanvasRenderingContext2D, s: number, ox: number, oy: number) => void) | null = null

  constructor(canvas: HTMLCanvasElement, board: Board, view: View) {
    this.canvas = canvas
    this.board = board
    this.view = view
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.resize()
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 3)
    this.canvas.width = Math.round(window.innerWidth * this.dpr)
    this.canvas.height = Math.round(window.innerHeight * this.dpr)
    this.request()
  }

  request() {
    if (this.scheduled) return
    this.scheduled = true
    requestAnimationFrame(() => {
      this.scheduled = false
      this.draw()
    })
  }

  private draw() {
    this.board.flush()
    const { ctx, dpr, view } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = BACKDROP
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
    // 픽셀 경계가 기기 픽셀에 맞도록 위치를 반올림
    const s = view.scale * dpr
    const ox = Math.round(view.x * dpr)
    const oy = Math.round(view.y * dpr)
    const n = this.board.size
    ctx.fillStyle = 'rgba(0,0,0,0.45)'
    ctx.fillRect(ox - 2 * dpr, oy - 2 * dpr, n * s + 4 * dpr, n * s + 4 * dpr)
    ctx.imageSmoothingEnabled = false
    ctx.setTransform(s, 0, 0, s, ox, oy)
    ctx.drawImage(this.board.source, 0, 0)
    if (n <= 64 && s >= 8) {
      // 작은 연습 캔버스는 칸 경계를 옅게 보여 준다
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.strokeStyle = 'rgba(0,0,0,0.09)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let k = 1; k < n; k++) {
        const gx = Math.round(ox + k * s) + 0.5
        const gy = Math.round(oy + k * s) + 0.5
        ctx.moveTo(gx, oy)
        ctx.lineTo(gx, oy + n * s)
        ctx.moveTo(ox, gy)
        ctx.lineTo(ox + n * s, gy)
      }
      ctx.stroke()
    }
    if (this.overlay) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      this.overlay(ctx, s, ox, oy)
    }
  }
}

const BACKDROP = '#15181e'

/**
 * 화면 이동/확대 상태.
 * [area] 는 하단 시트를 뺀 실제로 보이는 영역 — 맞춤·이동 제한의 기준.
 */
export class View {
  x = 0
  y = 0
  scale = 1
  min = 0.5
  max = 48
  /** 보이는 보드의 한 변 칸 수 (실제 512, 연습 16) */
  size = SIZE
  areaW = 1
  areaH = 1
  /** 화면 맞춤 때 남기는 여백 비율(1 = 꽉 채움) */
  fitPad = 0.94
  onChange: () => void = () => {}

  /** 보이는 영역이 바뀌면(회전, 시트 높이 변화) 최소 배율과 위치 제한을 다시 계산 */
  setArea(width: number, height: number) {
    this.areaW = Math.max(1, width)
    this.areaH = Math.max(1, height)
    // 캔버스가 화면에 다 들어오는 크기보다 살짝 작게까지만 축소 가능
    this.min = this.fitScale() * 0.85
    this.scale = clamp(this.scale, this.min, this.max)
    this.constrain()
    this.onChange()
  }

  fitScale() {
    return Math.min(this.areaW / this.size, this.areaH / this.size) * this.fitPad
  }

  fit() {
    this.scale = clamp(this.fitScale(), this.min, this.max)
    this.x = (this.areaW - this.size * this.scale) / 2
    this.y = (this.areaH - this.size * this.scale) / 2
    this.constrain()
    this.onChange()
  }

  centerOn(px: number, py: number, scale: number) {
    this.scale = clamp(scale, this.min, this.max)
    this.x = this.areaW / 2 - (px + 0.5) * this.scale
    this.y = this.areaH / 2 - (py + 0.5) * this.scale
    this.constrain()
    this.onChange()
  }

  pan(dx: number, dy: number) {
    this.x += dx
    this.y += dy
    this.constrain()
    this.onChange()
  }

  zoomAt(factor: number, sx: number, sy: number) {
    this.zoomTo(this.scale * factor, sx, sy)
  }

  zoomTo(scale: number, sx = this.areaW / 2, sy = this.areaH / 2) {
    const next = clamp(scale, this.min, this.max)
    const k = next / this.scale
    this.x = sx - (sx - this.x) * k
    this.y = sy - (sy - this.y) * k
    this.scale = next
    this.constrain()
    this.onChange()
  }

  /** 0(최소)~1(최대) 로그 스케일 위치 — 확대 바용 */
  get level() {
    return Math.log(this.scale / this.min) / Math.log(this.max / this.min)
  }

  scaleForLevel(t: number) {
    return this.min * Math.pow(this.max / this.min, clamp(t, 0, 1))
  }

  /**
   * 캔버스가 화면 밖으로 사라지지 않게 위치를 제한한다.
   * - 캔버스가 화면보다 작으면: 그 축은 가운데 고정
   * - 크면: 화면 중앙은 항상 캔버스 위에 있어야 함
   */
  private constrain() {
    const size = this.size * this.scale
    this.x = constrainAxis(this.x, size, this.areaW)
    this.y = constrainAxis(this.y, size, this.areaH)
  }

  toCanvas(sx: number, sy: number): [number, number] {
    return [Math.floor((sx - this.x) / this.scale), Math.floor((sy - this.y) / this.scale)]
  }
}

function constrainAxis(pos: number, size: number, area: number) {
  if (size <= area) return (area - size) / 2
  return clamp(pos, area / 2 - size, area / 2)
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
