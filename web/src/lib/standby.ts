export type StandbyScene = 'in-pit' | 'blue-flag'

export const STANDBY_SCENES: readonly StandbyScene[] = ['in-pit', 'blue-flag']

export const DEFAULT_IDLE_MS = 150_000
export const STANDBY_OPEN_EVENT = 'merak-open-standby'

export interface StandbyFlightSummary {
  number: string
  from: string
  to: string
  date: string
  aircraft?: string
}

export interface StandbyNoteSummary {
  text: string
  date: string
}

export function parseStandbyScene(value?: string | null): StandbyScene {
  if (value === 'blue-flag' || value === 'red-flag') return 'blue-flag'
  return 'in-pit'
}

export function nextStandbyScene(current: StandbyScene): StandbyScene {
  return current === 'in-pit' ? 'blue-flag' : 'in-pit'
}

export function pickRandomStandbyScene(random: () => number = Math.random): StandbyScene {
  return random() < 0.5 ? 'in-pit' : 'blue-flag'
}

const EXCLUDED_PREFIXES = [
  '/manage',
  '/admin',
  '/status-preview',
  '/red-flag-preview',
  '/design/standby',
] as const

export function shouldAutoStandby(ctx: {
  pathname: string
  hidden: boolean
  hasOpenDialog: boolean
  isEditing: boolean
  arrivalPlaying: boolean
  reducedMotion: boolean
  mediaPlaying: boolean
}): boolean {
  if (
    ctx.hidden ||
    ctx.hasOpenDialog ||
    ctx.isEditing ||
    ctx.arrivalPlaying ||
    ctx.reducedMotion ||
    ctx.mediaPlaying
  ) {
    return false
  }
  const path = ctx.pathname || '/'
  if (EXCLUDED_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/'))) {
    return false
  }
  return true
}

export function formatStandbyElapsed(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function isMediaCurrentlyPlaying(): boolean {
  const media = document.querySelectorAll<HTMLMediaElement>('audio,video')
  for (const el of media) {
    if (!el.paused && !el.ended) return true
  }
  return false
}

export function isEditingFocused(): boolean {
  const active = document.activeElement as HTMLElement | null
  if (!active) return false
  return Boolean(active.closest('input,textarea,select,[contenteditable="true"]'))
}
