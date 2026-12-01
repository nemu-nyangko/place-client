// ───────────────────────── 튜토리얼 말풍선 ─────────────────────────
// 해야 할 곳(버튼·칸)을 노란 고리로 가리키고 말풍선으로 알려 준다.
// 사용자가 그 행동을 하면(main 이 coachEvent 로 알려 줌) 다음 단계로 넘어간다.

export interface CoachStep {
  id: string
  /** 가리킬 화면 영역. null 이면 고리 없이 화면 가운데에 말풍선만 */
  target: () => DOMRect | null
  text: () => string
  /** 이 이벤트 중 하나가 오면 이 단계는 끝 (앞 단계에서 미리 해도 건너뛴다) */
  done: string[]
  /** [이벤트, 단계 id] — 이 단계 중에 그 이벤트가 오면 그 단계로 되돌아간다 */
  back?: [string, string]
  /** 마지막 안내: 행동 대신 "알겠어요" 로 닫는다 */
  final?: boolean
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
let steps: CoachStep[] = []
let index = -1

export const coachActive = () => index >= 0 && index < steps.length

export function startCoach(list: CoachStep[]) {
  steps = list
  index = 0
  show()
}

export function stopCoach() {
  index = -1
  $('coach').hidden = true
  $('coach-ring').hidden = true
}

export function coachEvent(name: string) {
  if (!coachActive()) return
  const cur = steps[index]
  if (cur.back && cur.back[0] === name) {
    const to = steps.findIndex((s) => s.id === cur.back![1])
    if (to >= 0) {
      index = to
      return show()
    }
  }
  for (let j = index; j < steps.length; j++) {
    if (steps[j].done.includes(name)) {
      index = j + 1
      if (index >= steps.length) return stopCoach()
      return show()
    }
  }
}

function show() {
  const step = steps[index]
  const counted = steps.filter((s) => !s.final).length
  $('coach-step').textContent = step.final ? '' : `튜토리얼 ${index + 1}/${counted}`
  $('coach-text').textContent = step.text()
  $('coach-ok').hidden = !step.final
  $('coach-skip').hidden = !!step.final
  $('coach').hidden = false
  coachLayout()
}

/** 화면이 움직이거나 크기가 바뀔 때마다 위치를 다시 잡는다 */
export function coachLayout() {
  if (!coachActive()) return
  const step = steps[index]
  const bubble = $('coach')
  const ring = $('coach-ring')
  // 글자(예: "3칸 찍기")가 상황에 따라 바뀌므로 다시 쓴다
  const text = step.text()
  if ($('coach-text').textContent !== text) $('coach-text').textContent = text
  const r = step.target()
  const vw = innerWidth
  const vh = innerHeight
  const bw = bubble.offsetWidth
  const bh = bubble.offsetHeight
  const visible = r && r.width > 0 && r.bottom > 0 && r.top < vh
  if (!visible) {
    ring.hidden = true
    bubble.className = 'center'
    bubble.style.transform = `translate(${Math.round((vw - bw) / 2)}px, ${Math.round((vh - bh) / 2)}px)`
    return
  }
  const pad = 5
  ring.hidden = false
  ring.style.transform = `translate(${Math.round(r.left - pad)}px, ${Math.round(r.top - pad)}px)`
  ring.style.width = `${Math.round(r.width + pad * 2)}px`
  ring.style.height = `${Math.round(r.height + pad * 2)}px`
  const gap = 14
  const above = r.top - pad - gap - bh > 8
  const top = above ? r.top - pad - gap - bh : Math.min(r.bottom + pad + gap, vh - bh - 8)
  const cx = r.left + r.width / 2
  const left = Math.min(Math.max(cx - bw / 2, 16), vw - bw - 16)
  bubble.className = above ? '' : 'below'
  bubble.style.setProperty('--ax', `${Math.round(Math.min(Math.max(cx - left, 18), bw - 18))}px`)
  bubble.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
}

export function initCoach(onSkip: () => void) {
  $('coach-skip').addEventListener('click', () => {
    stopCoach()
    onSkip()
  })
  $('coach-ok').addEventListener('click', stopCoach)
}
