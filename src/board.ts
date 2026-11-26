export const SIZE = 512

export const PALETTE: { name: string; hex: string }[] = [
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

/** 512×512 색상 인덱스 버퍼 + 캔버스 렌더링(변경 시 다음 프레임에 1회만 그림) */
export class Board {
  readonly pixels = new Uint8Array(SIZE * SIZE)
  private readonly ctx: CanvasRenderingContext2D
  private readonly image: ImageData
  private readonly rgba: Uint32Array
  private dirty = false
  private readonly canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.image = this.ctx.createImageData(SIZE, SIZE)
    this.rgba = new Uint32Array(this.image.data.buffer)
    this.rgba.fill(RGBA32[0])
    this.markDirty()
  }

  load(snapshot: Uint8Array) {
    const n = Math.min(snapshot.length, this.pixels.length)
    for (let i = 0; i < n; i++) {
      const c = snapshot[i] & 15
      this.pixels[i] = c
      this.rgba[i] = RGBA32[c]
    }
    this.markDirty()
  }

  set(x: number, y: number, color: number) {
    const i = y * SIZE + x
    this.pixels[i] = color
    this.rgba[i] = RGBA32[color & 15]
    this.markDirty()
  }

  get(x: number, y: number): number {
    return this.pixels[y * SIZE + x]
  }

  /** 서버 바이너리 프레임: N × (x:u16, y:u16, color:u8) */
  applyPacked(view: DataView, offset: number) {
    for (let i = offset; i + 5 <= view.byteLength; i += 5) {
      const x = view.getUint16(i)
      const y = view.getUint16(i + 2)
      const c = view.getUint8(i + 4)
      if (x < SIZE && y < SIZE && c < 16) this.set(x, y, c)
    }
  }

  private markDirty() {
    if (this.dirty) return
    this.dirty = true
    requestAnimationFrame(() => {
      this.dirty = false
      this.ctx.putImageData(this.image, 0, 0)
    })
  }

  get element() {
    return this.canvas
  }
}

/** 화면 이동/확대 상태 */
export class View {
  x = 0
  y = 0
  scale = 1
  readonly min = 0.5
  readonly max = 48
  onChange: () => void = () => {}

  fit(width: number, height: number) {
    const s = Math.min(width / SIZE, height / SIZE) * 0.92
    this.scale = Math.max(this.min, s)
    this.x = (width - SIZE * this.scale) / 2
    this.y = (height - SIZE * this.scale) / 2
    this.onChange()
  }

  centerOn(px: number, py: number, scale: number, width: number, height: number) {
    this.scale = clamp(scale, this.min, this.max)
    this.x = width / 2 - (px + 0.5) * this.scale
    this.y = height / 2 - (py + 0.5) * this.scale
    this.onChange()
  }

  pan(dx: number, dy: number) {
    this.x += dx
    this.y += dy
    this.onChange()
  }

  zoomAt(factor: number, sx: number, sy: number) {
    const next = clamp(this.scale * factor, this.min, this.max)
    const k = next / this.scale
    this.x = sx - (sx - this.x) * k
    this.y = sy - (sy - this.y) * k
    this.scale = next
    this.onChange()
  }

  toCanvas(sx: number, sy: number): [number, number] {
    return [Math.floor((sx - this.x) / this.scale), Math.floor((sy - this.y) / this.scale)]
  }
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
