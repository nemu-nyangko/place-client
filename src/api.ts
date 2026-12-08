export const API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') ?? 'http://localhost:8080'
export const WS_URL = API_BASE.replace(/^http/, 'ws') + '/ws-canvas'

const TOKEN_KEY = 'gplace.token'

export interface Me {
  userId: string
  type: 'GUEST' | 'MEMBER'
  name: string | null
  grade: number | null
  classNum: number | null
  number: number | null
  /** 관리자: 픽셀 무제한 */
  admin?: boolean
  canAiRetouch: boolean
  /** 서버에 실제 AI 가 연결돼 있는지 (없으면 리터치 비활성) */
  aiAvailable?: boolean
  loginAvailable: boolean
  /** 회원 등급 값 (게스트에게 보여 주는 로그인 안내용) */
  memberMaxStock?: number
  memberRegenSeconds?: number
  stock: number
  maxStock: number
  regenSeconds: number
  secondsUntilNextCharge: number
  unlimited?: boolean
}

export interface StockInfo {
  stock: number
  maxStock: number
  regenSeconds: number
  secondsUntilNextCharge: number
  /** 관리자: 스톡을 쓰지 않음. stock 은 한 번에 찍을 수 있는 최대 칸 수 */
  unlimited?: boolean
}

export class ApiError extends Error {
  status: number
  body: Record<string, unknown>
  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.error ?? `HTTP ${status}`))
    this.status = status
    this.body = body
  }
}

function storage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

let memoryToken: string | null = null

export function getToken(): string | null {
  return storage()?.getItem(TOKEN_KEY) ?? memoryToken
}

export function setToken(token: string | null) {
  memoryToken = token
  try {
    if (token) storage()?.setItem(TOKEN_KEY, token)
    else storage()?.removeItem(TOKEN_KEY)
  } catch {
    /* private mode — memory only */
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body) headers.set('Content-Type', 'application/json')
  const res = await fetch(API_BASE + path, { ...init, headers })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, body)
  return body as T
}

export async function ensureSession(): Promise<Me> {
  if (getToken()) {
    try {
      return await request<Me>('/api/auth/me')
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e
      setToken(null)
    }
  }
  const guest = await request<{ token: string }>('/api/auth/guest', { method: 'POST' })
  setToken(guest.token)
  return request<Me>('/api/auth/me')
}

export const fetchMe = () => request<Me>('/api/auth/me')

/** 칸마다 R, G, B 3바이트 */
export async function fetchCanvas(): Promise<Uint8Array> {
  const res = await fetch(API_BASE + '/api/canvas/rgb', { cache: 'no-store' })
  if (!res.ok) throw new Error('canvas ' + res.status)
  return new Uint8Array(await res.arrayBuffer())
}

/** [rgb] = 0xRRGGBB */
export const placePixel = (x: number, y: number, rgb: number) =>
  request<StockInfo & { status: string }>('/api/canvas/pixel', {
    method: 'POST',
    body: JSON.stringify({ x, y, rgb }),
  })

/** 편집 모드: 같은 색으로 여러 칸을 한 번에. 스톡이 모자라면 앞에서부터 placed 칸만 찍힌다 */
export const placePixels = (cells: { x: number; y: number }[], rgb: number) =>
  request<StockInfo & { status: string; placed: number; requested: number }>('/api/canvas/pixels', {
    method: 'POST',
    body: JSON.stringify({ pixels: cells.map(({ x, y }) => ({ x, y })), rgb }),
  })

export const pixelInfo = (x: number, y: number) =>
  request<{ name: string | null; member: boolean | null; placedAt: number | null; rgb: number; hex: string }>(
    `/api/canvas/pixel?x=${x}&y=${y}`,
  )

export const aiRetouch = (x: number, y: number, width: number, height: number, prompt: string) =>
  request<{ status: string; cooldownSeconds: number; changed: number; message: string }>('/api/canvas/ai-retouch', {
    method: 'POST',
    body: JSON.stringify({ x, y, width, height, prompt }),
  })

export const aiCooldown = () =>
  request<{ available: boolean; remainingSeconds: number }>('/api/canvas/ai-retouch/cooldown')

export interface AdminAccount {
  accountId: string
  name: string | null
  grade: number | null
  classNum: number | null
  number: number | null
  lastSeen: number
  online: boolean
  admin: boolean
  /** 서버 설정(ADMIN_IDS)으로 지정된 관리자: 사이트에서 해제 불가 */
  fixedAdmin: boolean
}

export const adminAccounts = () => request<{ accounts: AdminAccount[]; now: number }>('/api/admin/accounts')
export const setAdmin = (accountId: string, admin: boolean) =>
  request<{ accountId: string; admin: boolean }>(`/api/admin/admins/${encodeURIComponent(accountId)}`, {
    method: admin ? 'PUT' : 'DELETE',
  })

export function loginUrl(): string {
  const returnTo = window.location.origin + window.location.pathname + window.location.search
  return `${API_BASE}/api/auth/datagsm/login?return_to=${encodeURIComponent(returnTo)}`
}

/** 소개 페이지 체험: 16×16 그림(행 우선 256칸, 기본색 0~15) */
export const tutorialStatus = () => request<{ aiAvailable: boolean; size: number }>('/api/tutorial')
export const tutorialRetouch = (pixels: number[], prompt: string) =>
  request<{ pixels: number[]; changed: number; message: string }>('/api/tutorial/retouch', {
    method: 'POST',
    body: JSON.stringify({ pixels, prompt }),
  })
export const tutorialStamp = (pixels: number[], name: string) =>
  request<{ x: number; y: number; size: number; placed: number }>('/api/tutorial/stamp', {
    method: 'POST',
    body: JSON.stringify({ pixels, name }),
  })
