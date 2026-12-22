'use client'
import Localized, { useLocale, useTranslator } from '@/components/Localized'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import {
  DEFAULT_WEATHER_STATION,
  normalizeIcao,
  type AviationWeatherPayload,
} from '@/lib/aviation-weather'
import { copyFrequency, setFlightDeck, setTheme, setTelemetry as toggleTelemetry } from '@/lib/cockpit'
import { localeCookie } from '@/lib/i18n/core'
import { loginWithPasskey, passkeyError } from '@/lib/passkey-client'
import { PIT_BOX_EVENT, type TowerBox } from '@/lib/pit-lane'
import { raceView } from '@/lib/pit-race'
import { STANDBY_OPEN_EVENT } from '@/lib/standby'
import {
  buildAnswer42Lines,
  buildCoffeeLines,
  buildDragonLines,
  buildEditorLines,
  buildFlybyFrame,
  buildFortuneLines,
  buildForzaLines,
  buildFoxLines,
  buildLightsOutFrame,
  buildMatrixFrame,
  buildMaydayFrame,
  buildSandwichLines,
  buildSecretsStatusLines,
  buildSlFrame,
  buildSquawkLines,
  buildXyzzyLines,
  EASTER_EGG_IDS,
  FLYBY_TOTAL_FRAMES,
  formatEggUnlockLine,
  MATRIX_TOTAL_FRAMES,
  MAYDAY_TOTAL_FRAMES,
  SL_TOTAL_FRAMES,
  type EasterEggId,
} from '@/lib/tower-eggs'
import {
  buildAdminStatsLines,
  buildAtisLines,
  buildAuthBannerLines,
  buildBootLines,
  buildCatLines,
  buildFlightSummaryLines,
  buildHistoryLines,
  buildLiveMetarLines,
  buildLsLines,
  buildManLines,
  buildMetarLines,
  buildNeofetchLines,
  buildRadarFrame,
  buildSearchResultLines,
  buildStatusLines,
  buildSudoHelpLines,
  buildTreeLines,
  buildUptimeLines,
  formatColoredRaceTable,
  getAutocomplete,
  isValidEmailInput,
  makeLine,
  maskSecretInput,
  parseAuthMethodChoice,
  parseCommandLine,
  resolveCdPath,
  routeToCwd,
  SHELL_HOST,
  shellIdentity,
  VIRTUAL_DIRS,
  type TermLine,
  type TermTone,
  type TerminalAuthFlow,
  type TowerAdminStats,
  type TowerSearchItem,
  type TowerSiteMeta,
} from '@/lib/tower-shell'

type TowerCommand = {
  id: string
  label: string
  hint: string
  run: () => TermLine[] | string | void
}

const BRAILLE_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const QUICK_CHIP_IDS = [
  'help',
  'neofetch',
  'pit --status',
  'pit --watch',
  'metar',
  'ls',
  'radar',
  'box',
  'cockpit.enter',
  'standby',
]
const ANSI_SWATCHES: TermTone[] = ['dim', 'red', 'green', 'amber', 'blue', 'purple', 'cyan', 'default']

function formatClockCST(now: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(now))
}

export interface TowerControlProps {
  latestFlight?: { id: number | string; number: string }
  pitLane?: TowerBox[]
  siteMeta?: TowerSiteMeta
  isAdmin?: boolean
  adminStats?: TowerAdminStats
  adminLocaleCookie?: string
  initialOpen?: boolean
  initialToast?: string
}

export default function TowerControl({
  latestFlight,
  pitLane = [],
  siteMeta = {},
  isAdmin = false,
  adminStats,
  adminLocaleCookie = 'payload-lng',
  initialOpen = false,
  initialToast,
}: TowerControlProps) {
  const locale = useLocale()
  const t = useTranslator()
  const router = useRouter()
  const path = usePathname()

  const [sessionAdmin, setSessionAdmin] = useState(isAdmin)
  const [authFlow, setAuthFlow] = useState<TerminalAuthFlow>(null)
  const [passkeySupported, setPasskeySupported] = useState(false)
  const [discoveredEggs, setDiscoveredEggs] = useState<Set<string>>(() => new Set())
  const identity = shellIdentity(sessionAdmin)

  const [lines, setLines] = useState<TermLine[]>([])
  const [liveLines, setLiveLines] = useState<TermLine[] | null>(null)
  const [liveMode, setLiveMode] = useState<'shell' | 'watch' | 'metar' | 'radar' | 'flyby' | 'matrix' | 'lights' | 'sl' | 'mayday'>('shell')
  const [metarWatchStation, setMetarWatchStation] = useState(DEFAULT_WEATHER_STATION)
  const [spinner, setSpinner] = useState<{ frame: number; label: string } | null>(null)
  const [pit, setPit] = useState<{ elapsed: number; duration: number; closing?: boolean } | null>(null)
  const [open, setOpen] = useState(false)
  const [minimized, setMinimized] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(0)
  const [showAllCommands, setShowAllCommands] = useState(false)
  const [toast, setToast] = useState('')
  const [fps, setFps] = useState(0)
  const [telemetry, setTelemetry] = useState(false)
  const [clock, setClock] = useState(() => formatClockCST(Date.now()))
  const [exitCode, setExitCode] = useState(0)
  const [shaking, setShaking] = useState(false)
  const [inputFocused, setInputFocused] = useState(true)
  const [caretAtEnd, setCaretAtEnd] = useState(true)
  const [composing, setComposing] = useState(false)
  const [cmdHistory, setCmdHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)

  const transcript = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listboxRef = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const booted = useRef(false)
  const prevIsAdmin = useRef(isAdmin)
  const minimizedRef = useRef(false)
  const minimizingToDock = useRef(false)
  const savedDraft = useRef('')
  const sessionStartedAt = useRef(Date.now())
  const didInit = useRef(false)
  const discoveredEggsRef = useRef<Set<string>>(new Set())
  const pendingStatsAfterLogin = useRef(false)
  const lightsStateRef = useRef<{
    phase: 'arming' | 'holding' | 'go' | 'jump' | 'result'
    lit: number
    goAt: number
    bestMs: number | null
    ms?: number
  }>({ phase: 'arming', lit: 0, goAt: 0, bestMs: null })

  useEffect(() => {
    setSessionAdmin(isAdmin)
  }, [isAdmin])

  useEffect(() => {
    setPasskeySupported(window.isSecureContext && Boolean(window.PublicKeyCredential))
  }, [])

  useEffect(() => {
    if (prevIsAdmin.current !== sessionAdmin) {
      prevIsAdmin.current = sessionAdmin
      if (!open && !minimizedRef.current) booted.current = false
    }
  }, [sessionAdmin, open])

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pitTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restorePit = useRef<(() => void) | null>(null)
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null)
  const minimizing = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shakeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const streamTimers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
  const lightsTimers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
  const spinnerInterval = useRef<ReturnType<typeof setInterval> | null>(null)
  const watchInterval = useRef<ReturnType<typeof setInterval> | null>(null)
  const metarWatchInterval = useRef<ReturnType<typeof setInterval> | null>(null)
  const metarWatchConfigRef = useRef<{ station: string; includeTaf: boolean }>({
    station: DEFAULT_WEATHER_STATION,
    includeTaf: false,
  })
  const metarAbortRef = useRef<AbortController | null>(null)
  const searchAbortRef = useRef<AbortController | null>(null)
  const lastSearchResultsRef = useRef<TowerSearchItem[]>([])
  const radarInterval = useRef<ReturnType<typeof setInterval> | null>(null)
  const animInterval = useRef<ReturnType<typeof setInterval> | null>(null)

  const cwd = routeToCwd(path)

  const pitNames = useMemo(
    () => Object.fromEntries([['MRK', 'Merak · 数字围场'], ...pitLane.map(box => [box.tla, box.name])]),
    [pitLane],
  )
  const pitEntries = useMemo(
    () => pitLane.map(({ tla, state, tyre }) => ({ tla, state, tyre })),
    [pitLane],
  )

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const appendLines = useCallback((incoming: TermLine[]) => {
    setLines(prev => [...prev, ...incoming].slice(-120))
  }, [])

  const markEgg = useCallback(
    (eggId: EasterEggId) => {
      if (discoveredEggsRef.current.has(eggId)) return
      const next = new Set(discoveredEggsRef.current)
      next.add(eggId)
      discoveredEggsRef.current = next
      setDiscoveredEggs(next)
      appendLines([formatEggUnlockLine(eggId, next.size)])
    },
    [appendLines],
  )

  useEffect(() => {
    if (sessionAdmin && adminStats && pendingStatsAfterLogin.current) {
      pendingStatsAfterLogin.current = false
      appendLines(buildAdminStatsLines(adminStats))
    }
  }, [sessionAdmin, adminStats, appendLines])

  const clearAsyncShell = useCallback(() => {
    for (const timer of streamTimers.current) clearTimeout(timer)
    streamTimers.current.clear()
    for (const timer of lightsTimers.current) clearTimeout(timer)
    lightsTimers.current.clear()
    if (spinnerInterval.current) {
      clearInterval(spinnerInterval.current)
      spinnerInterval.current = null
    }
    if (watchInterval.current) {
      clearInterval(watchInterval.current)
      watchInterval.current = null
    }
    if (metarWatchInterval.current) {
      clearInterval(metarWatchInterval.current)
      metarWatchInterval.current = null
    }
    if (metarAbortRef.current) {
      metarAbortRef.current.abort()
      metarAbortRef.current = null
    }
    if (searchAbortRef.current) {
      searchAbortRef.current.abort()
      searchAbortRef.current = null
    }
    if (radarInterval.current) {
      clearInterval(radarInterval.current)
      radarInterval.current = null
    }
    if (animInterval.current) {
      clearInterval(animInterval.current)
      animInterval.current = null
    }
    setSpinner(null)
    setLiveLines(null)
    setLiveMode('shell')
  }, [])

  const close = useCallback(() => {
    clearAsyncShell()
    setAuthFlow(null)
    if (minimizing.current) {
      clearTimeout(minimizing.current)
      minimizing.current = null
    }
    minimizingToDock.current = false
    minimizedRef.current = false
    setMinimized(false)
    setMaximized(false)
    const el = dialog.current
    if (el) delete el.dataset.minimizing
    if (!el?.open) {
      setOpen(false)
      return
    }
    if (closing.current) return
    const finish = () => {
      el.close()
      delete el.dataset.closing
      setOpen(false)
      closing.current = null
      opener.current?.focus({ preventScroll: true })
    }
    if (prefersReducedMotion()) {
      finish()
      return
    }
    el.dataset.closing = 'true'
    closing.current = setTimeout(finish, 110)
  }, [clearAsyncShell])

  const minimize = useCallback(() => {
    const el = dialog.current
    if (closing.current || minimizing.current) return
    if (!el?.open) {
      minimizedRef.current = true
      setMinimized(true)
      setOpen(false)
      return
    }
    const finish = () => {
      minimizingToDock.current = true
      el.close()
      delete el.dataset.minimizing
      setOpen(false)
      minimizedRef.current = true
      setMinimized(true)
      minimizing.current = null
      opener.current?.focus({ preventScroll: true })
    }
    if (prefersReducedMotion()) {
      finish()
      return
    }
    el.dataset.minimizing = 'true'
    minimizing.current = setTimeout(finish, 120)
  }, [])

  const triggerShake = useCallback(() => {
    if (prefersReducedMotion()) return
    if (shakeTimer.current) clearTimeout(shakeTimer.current)
    setShaking(true)
    shakeTimer.current = setTimeout(() => {
      setShaking(false)
      shakeTimer.current = null
    }, 240)
  }, [])

  const show = useCallback(() => {
    opener.current = document.activeElement as HTMLElement
    setClock(formatClockCST(Date.now()))
    if (minimizedRef.current) {
      minimizedRef.current = false
      setMinimized(false)
      setOpen(true)
      return
    }
    setQuery('')
    setPicked(0)
    setShowAllCommands(false)
    setHistoryIndex(-1)
    if (!booted.current) {
      booted.current = true
      setLines(buildBootLines(Date.now(), sessionAdmin))
    }
    setOpen(true)
  }, [sessionAdmin])

  function pitStop() {
    restorePit.current?.()
    if (pitTimer.current) clearTimeout(pitTimer.current)
    const old = sessionStorage.getItem('merak-track-preview')
    const duration = 1.8 + Math.random() * 2.7
    sessionStorage.setItem('merak-track-preview', JSON.stringify({ mode: 'pit' }))
    window.dispatchEvent(new Event('merak-track-preview'))
    setPit({ elapsed: 0, duration })
    const restore = () => {
      if (pitTimer.current) clearTimeout(pitTimer.current)
      if (old) sessionStorage.setItem('merak-track-preview', old)
      else sessionStorage.removeItem('merak-track-preview')
      window.dispatchEvent(new Event('merak-track-preview'))
      restorePit.current = null
      setPit(value => (value ? { ...value, closing: true } : null))
      pitTimer.current = setTimeout(() => setPit(null), 260)
    }
    restorePit.current = restore
    pitTimer.current = setTimeout(restore, (duration + 5) * 1000)
  }

  useEffect(() => {
    if (!pit) return
    const started = performance.now()
    let raf = 0
    const tick = (now: number) => {
      setPit(value => (value ? { ...value, elapsed: (now - started) / 1000 } : null))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [pit?.duration])

  const getRaceViewNow = useCallback(
    (now = Date.now()) => raceView(pitEntries, now),
    [pitEntries],
  )

  const currentRaceStatus = useMemo(() => {
    if (!open) return null
    const view = getRaceViewNow(Date.now())
    if (view.safetyCar) return { text: 'SC', tone: 'amber' as TermTone }
    if (view.phase === 'lights') return { text: 'LIGHTS', tone: 'red' as TermTone }
    if (view.phase === 'chequered') return { text: 'FLAG', tone: 'green' as TermTone }
    return { text: `R${String(view.raceId % 1000).padStart(3, '0')}`, tone: 'green' as TermTone }
  }, [open, clock, getRaceViewNow])

  const startWatchMode = useCallback(() => {
    clearAsyncShell()
    setLiveMode('watch')
    const renderFrame = () => {
      const view = getRaceViewNow(Date.now())
      setLiveLines(formatColoredRaceTable(view, pitNames))
    }
    renderFrame()
    watchInterval.current = setInterval(renderFrame, 1000)
  }, [clearAsyncShell, getRaceViewNow, pitNames])

  const fetchWeatherData = useCallback(
    async (opts: { station: string; includeTaf?: boolean; includeAtis?: boolean; refresh?: boolean }) => {
      metarAbortRef.current?.abort()
      const controller = new AbortController()
      metarAbortRef.current = controller
      const params = new URLSearchParams({ station: opts.station })
      if (opts.includeTaf) params.set('taf', '1')
      if (opts.includeAtis) params.set('atis', '1')
      if (opts.refresh) params.set('refresh', '1')
      const res = await fetch(`/api/metar?${params.toString()}`, {
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error || `HTTP ${res.status}`)
      }
      return (await res.json()) as AviationWeatherPayload
    },
    [],
  )

  const pollMetarWatchFrame = useCallback(
    async (refresh = false) => {
      const { station, includeTaf } = metarWatchConfigRef.current
      try {
        const payload = await fetchWeatherData({ station, includeTaf, refresh })
        if (!payload.offline && payload.metarRaw) {
          setLiveLines(buildLiveMetarLines(payload, { watch: true, includeTaf, now: Date.now() }))
          return
        }
        setLiveLines([
          makeLine(
            [
              { text: `[METAR ${station}] `, tone: 'amber', bold: true },
              {
                text: `${payload.error ?? 'Live feed unavailable'} · showing Paddock telemetry fallback`,
                tone: 'muted',
              },
            ],
            { noTranslate: true },
          ),
          ...buildMetarLines(getRaceViewNow(Date.now()), Date.now(), station),
        ])
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setLiveLines([
          makeLine(
            [
              { text: `[METAR ${station}] `, tone: 'amber', bold: true },
              {
                text: `${err instanceof Error ? err.message : 'Weather request failed'} · Paddock fallback active`,
                tone: 'muted',
              },
            ],
            { noTranslate: true },
          ),
          ...buildMetarLines(getRaceViewNow(Date.now()), Date.now(), station),
        ])
      }
    },
    [fetchWeatherData, getRaceViewNow],
  )

  const startMetarWatch = useCallback(
    (station = DEFAULT_WEATHER_STATION, includeTaf = false) => {
      clearAsyncShell()
      metarWatchConfigRef.current = { station, includeTaf }
      setMetarWatchStation(station)
      setLiveMode('metar')
      setLiveLines([
        makeLine(
          [
            { text: 'METAR ', tone: 'cyan', bold: true },
            { text: `${station} `, tone: 'blue', bold: true },
            { text: '[CONNECTING NOAA FEED...]', tone: 'amber' },
          ],
          { noTranslate: true },
        ),
      ])
      void pollMetarWatchFrame(true)
      metarWatchInterval.current = setInterval(() => {
        void pollMetarWatchFrame(true)
      }, 5 * 60 * 1000)
    },
    [clearAsyncShell, pollMetarWatchFrame],
  )

  const parseWeatherArgs = useCallback((rawArgs: string[]) => {
    let watch = false
    let includeTaf = false
    let includeAtis = false
    let refresh = false
    let station = DEFAULT_WEATHER_STATION
    let invalidToken: string | null = null
    let seenStation = false

    for (const token of rawArgs) {
      const lower = token.toLowerCase()
      if (lower === '--watch' || lower === '-w' || lower === 'watch') {
        watch = true
      } else if (lower === '--taf' || lower === '-t' || lower === 'taf') {
        includeTaf = true
      } else if (lower === '--atis' || lower === '-a') {
        includeAtis = true
      } else if (lower === '--refresh' || lower === '-r' || lower === 'refresh') {
        refresh = true
      } else if (!lower.startsWith('-') && !seenStation) {
        seenStation = true
        const normalized = normalizeIcao(token)
        if (!normalized) invalidToken = token
        else station = normalized
      }
    }

    return { station, watch, includeTaf, includeAtis, refresh, invalidToken }
  }, [])

  const runAsyncWeatherLookup = useCallback(
    async (
      spinnerLabel: string,
      opts: { station: string; includeTaf?: boolean; includeAtis?: boolean; refresh?: boolean },
      renderSuccess: (payload: AviationWeatherPayload) => TermLine[],
    ) => {
      if (spinnerInterval.current) {
        clearInterval(spinnerInterval.current)
        spinnerInterval.current = null
      }
      if (!prefersReducedMotion()) {
        let frame = 0
        setSpinner({ frame: 0, label: spinnerLabel })
        spinnerInterval.current = setInterval(() => {
          frame = (frame + 1) % BRAILLE_FRAMES.length
          setSpinner({ frame, label: spinnerLabel })
        }, 60)
      }
      try {
        const payload = await fetchWeatherData(opts)
        if (spinnerInterval.current) {
          clearInterval(spinnerInterval.current)
          spinnerInterval.current = null
        }
        setSpinner(null)
        if (!payload.offline && (payload.metarRaw || payload.atis)) {
          setExitCode(0)
          appendLines(renderSuccess(payload))
          return
        }
        setExitCode(0)
        appendLines([
          makeLine(
            [
              { text: '[WEATHER] ', tone: 'amber', bold: true },
              {
                text: `${payload.error ?? 'Live aviation weather unavailable'} — fallback:`,
                tone: 'muted',
              },
            ],
            { noTranslate: true },
          ),
          ...buildMetarLines(getRaceViewNow(Date.now()), Date.now(), opts.station),
        ])
      } catch (err) {
        if (spinnerInterval.current) {
          clearInterval(spinnerInterval.current)
          spinnerInterval.current = null
        }
        setSpinner(null)
        if (err instanceof DOMException && err.name === 'AbortError') return
        setExitCode(0)
        appendLines([
          makeLine(
            [
              { text: '[WEATHER] ', tone: 'amber', bold: true },
              {
                text: `${err instanceof Error ? err.message : 'Live weather fetch failed'} — fallback:`,
                tone: 'muted',
              },
            ],
            { noTranslate: true },
          ),
          ...buildMetarLines(getRaceViewNow(Date.now()), Date.now(), opts.station),
        ])
      }
    },
    [appendLines, fetchWeatherData, getRaceViewNow],
  )

  const runSearchCommand = useCallback(
    async (rawQuery: string) => {
      const q = rawQuery.trim()
      if (!q) {
        setExitCode(2)
        appendLines([
          makeLine(
            [
              { text: 'search: ', tone: 'red', bold: true },
              { text: 'missing keyword. Usage: search <keyword>', tone: 'muted' },
            ],
            { noTranslate: true },
          ),
        ])
        return
      }
      searchAbortRef.current?.abort()
      const controller = new AbortController()
      searchAbortRef.current = controller
      if (spinnerInterval.current) {
        clearInterval(spinnerInterval.current)
        spinnerInterval.current = null
      }
      if (!prefersReducedMotion()) {
        let frame = 0
        setSpinner({ frame: 0, label: `Searching "${q}"...` })
        spinnerInterval.current = setInterval(() => {
          frame = (frame + 1) % BRAILLE_FRAMES.length
          setSpinner({ frame, label: `Searching "${q}"...` })
        }, 60)
      }
      try {
        const params = new URLSearchParams({ q, locale })
        const res = await fetch(`/api/search?${params.toString()}`, { signal: controller.signal })
        if (spinnerInterval.current) {
          clearInterval(spinnerInterval.current)
          spinnerInterval.current = null
        }
        setSpinner(null)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = (await res.json()) as { query: string; results?: TowerSearchItem[] }
        const results = data.results || []
        lastSearchResultsRef.current = results
        setExitCode(0)
        appendLines(buildSearchResultLines(data.query || q, results))
      } catch (err) {
        if (spinnerInterval.current) {
          clearInterval(spinnerInterval.current)
          spinnerInterval.current = null
        }
        setSpinner(null)
        if (err instanceof DOMException && err.name === 'AbortError') return
        setExitCode(1)
        appendLines([
          makeLine(
            [
              { text: '[SEARCH] ', tone: 'red', bold: true },
              { text: err instanceof Error ? err.message : 'Search failed', tone: 'muted' },
            ],
            { noTranslate: true },
          ),
        ])
      }
    },
    [appendLines, locale],
  )

  const runMetarCommand = useCallback(
    async (rawArgs: string[]) => {
      const parsed = parseWeatherArgs(rawArgs)
      if (parsed.invalidToken) {
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [
              { text: `metar: invalid ICAO code '${parsed.invalidToken}'. `, tone: 'red' },
              { text: 'Expected 4-letter station (e.g. ZSHC, KJFK).', tone: 'muted' },
            ],
            { noTranslate: true },
          ),
        ])
        return
      }
      if (parsed.watch) {
        startMetarWatch(parsed.station, parsed.includeTaf)
        return
      }
      await runAsyncWeatherLookup(
        `Polling ${parsed.station} METAR...`,
        {
          station: parsed.station,
          includeTaf: parsed.includeTaf,
          includeAtis: parsed.includeAtis,
          refresh: parsed.refresh,
        },
        payload => [
          ...buildLiveMetarLines(payload, { includeTaf: parsed.includeTaf }),
          ...(parsed.includeAtis ? buildAtisLines(payload) : []),
        ],
      )
    },
    [appendLines, parseWeatherArgs, runAsyncWeatherLookup, startMetarWatch, triggerShake],
  )

  const runAtisCommand = useCallback(
    async (rawArgs: string[]) => {
      const parsed = parseWeatherArgs(rawArgs)
      if (parsed.invalidToken) {
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [
              { text: `atis: invalid ICAO code '${parsed.invalidToken}'. `, tone: 'red' },
              { text: 'Expected 4-letter station (e.g. ZSHC, KJFK).', tone: 'muted' },
            ],
            { noTranslate: true },
          ),
        ])
        return
      }
      await runAsyncWeatherLookup(
        `Polling ${parsed.station} ATIS...`,
        { station: parsed.station, includeAtis: true, refresh: parsed.refresh },
        payload => buildAtisLines(payload),
      )
    },
    [appendLines, parseWeatherArgs, runAsyncWeatherLookup, triggerShake],
  )

  const startRadarMode = useCallback(() => {
    clearAsyncShell()
    setLiveMode('radar')
    let frame = 0
    setLiveLines(buildRadarFrame(frame, pitLane))
    if (prefersReducedMotion()) {
      const done = setTimeout(() => {
        setLiveLines(null)
        setLiveMode('shell')
        appendLines(buildRadarFrame(6, pitLane))
        streamTimers.current.delete(done)
      }, 600)
      streamTimers.current.add(done)
      return
    }
    radarInterval.current = setInterval(() => {
      frame += 1
      if (frame >= 24) {
        if (radarInterval.current) {
          clearInterval(radarInterval.current)
          radarInterval.current = null
        }
        setLiveLines(null)
        setLiveMode('shell')
        appendLines([
          ...buildRadarFrame(frame, pitLane),
          makeLine([{ text: '[OK] Radar sweep complete.', tone: 'green' }], { noTranslate: true }),
        ])
        return
      }
      setLiveLines(buildRadarFrame(frame, pitLane))
    }, 140)
  }, [appendLines, clearAsyncShell, pitLane])

  const runWithSpinner = useCallback(
    (label: string, produce: () => TermLine[]) => {
      if (prefersReducedMotion()) {
        appendLines(produce())
        return
      }
      if (spinnerInterval.current) clearInterval(spinnerInterval.current)
      let frame = 0
      setSpinner({ frame: 0, label })
      spinnerInterval.current = setInterval(() => {
        frame = (frame + 1) % BRAILLE_FRAMES.length
        setSpinner({ frame, label })
      }, 60)
      const finish = setTimeout(() => {
        if (spinnerInterval.current) {
          clearInterval(spinnerInterval.current)
          spinnerInterval.current = null
        }
        setSpinner(null)
        appendLines(produce())
        streamTimers.current.delete(finish)
      }, 210)
      streamTimers.current.add(finish)
    },
    [appendLines],
  )

  const runPingSequence = useCallback(() => {
    void copyFrequency()
    const packets = [
      '64 bytes from paddock-twr (118.200 MHz): icmp_seq=1 ttl=51 time=11.4 ms',
      '64 bytes from paddock-twr (118.200 MHz): icmp_seq=2 ttl=51 time=10.8 ms',
      '64 bytes from paddock-twr (118.200 MHz): icmp_seq=3 ttl=51 time=11.1 ms',
      '--- paddock.merakt.cn ping statistics: 3 transmitted, 3 received, 0% loss ---',
      '[OK] Frequency 1540180211 copied to clipboard.',
    ]
    if (prefersReducedMotion()) {
      appendLines(
        packets.map((text, idx) =>
          makeLine(
            [{ text, tone: idx === 4 ? 'green' : idx === 3 ? 'cyan' : 'default' }],
            { noTranslate: true },
          ),
        ),
      )
      return
    }
    appendLines([
      makeLine([{ text: 'PING paddock.merakt.cn (30.2294N, 120.4344E): 64 data bytes', tone: 'muted' }], {
        noTranslate: true,
      }),
    ])
    packets.forEach((text, index) => {
      const timer = setTimeout(() => {
        appendLines([
          makeLine(
            [{ text, tone: index === 4 ? 'green' : index === 3 ? 'cyan' : 'default' }],
            { noTranslate: true },
          ),
        ])
        streamTimers.current.delete(timer)
      }, (index + 1) * 160)
      streamTimers.current.add(timer)
    })
  }, [appendLines])

  const getThemeLabel = () => {
    if (typeof document === 'undefined') return 'dark'
    if (document.documentElement.dataset.cockpit === 'flight') return 'cockpit:flight'
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
  }

  const startLiveAnimation = useCallback(
    (
      mode: 'flyby' | 'matrix' | 'sl' | 'mayday',
      totalFrames: number,
      intervalMs: number,
      renderFrame: (frame: number) => TermLine[],
      doneText: string,
      eggId?: EasterEggId,
    ) => {
      clearAsyncShell()
      setLiveMode(mode)
      let frame = 0
      setLiveLines(renderFrame(frame))
      if (prefersReducedMotion()) {
        const done = setTimeout(() => {
          setLiveLines(null)
          setLiveMode('shell')
          appendLines(renderFrame(mode === 'mayday' ? totalFrames : Math.floor(totalFrames / 2)))
          if (eggId) markEgg(eggId)
          streamTimers.current.delete(done)
        }, 450)
        streamTimers.current.add(done)
        return
      }
      animInterval.current = setInterval(() => {
        frame += 1
        if (frame >= totalFrames) {
          if (animInterval.current) {
            clearInterval(animInterval.current)
            animInterval.current = null
          }
          setLiveLines(null)
          setLiveMode('shell')
          appendLines([
            ...renderFrame(totalFrames),
            makeLine([{ text: doneText, tone: 'green' }], { noTranslate: true }),
          ])
          if (eggId) markEgg(eggId)
          return
        }
        setLiveLines(renderFrame(frame))
      }, intervalMs)
    },
    [appendLines, clearAsyncShell, markEgg],
  )

  const startLightsOutGame = useCallback(() => {
    clearAsyncShell()
    setLiveMode('lights')
    const bestMs = lightsStateRef.current.bestMs
    lightsStateRef.current = { phase: 'arming', lit: 0, goAt: 0, bestMs }
    setLiveLines(buildLightsOutFrame({ phase: 'arming', lit: 0, bestMs }))

    for (let i = 1; i <= 5; i += 1) {
      const timer = setTimeout(() => {
        const phase = i === 5 ? 'holding' : 'arming'
        lightsStateRef.current = { ...lightsStateRef.current, phase, lit: i }
        setLiveLines(buildLightsOutFrame({ phase, lit: i, bestMs: lightsStateRef.current.bestMs }))
        lightsTimers.current.delete(timer)
      }, i * 520)
      lightsTimers.current.add(timer)
    }

    const extinguishDelay = 5 * 520 + 800 + Math.floor(Math.random() * 2000)
    const goTimer = setTimeout(() => {
      lightsStateRef.current = {
        ...lightsStateRef.current,
        phase: 'go',
        lit: 0,
        goAt: performance.now(),
      }
      setLiveLines(buildLightsOutFrame({ phase: 'go', lit: 0, bestMs: lightsStateRef.current.bestMs }))
      lightsTimers.current.delete(goTimer)
    }, extinguishDelay)
    lightsTimers.current.add(goTimer)
  }, [clearAsyncShell])

  const buildHelpLines = (): TermLine[] => {
    const entries: [string, string][] = [
      ['  neofetch       ', 'Site profile, stats & ANSI palette'],
      ['  status / uptime', 'Environment, build SHA, deploy age & GP status'],
      ['  pit --status   ', 'Colorized Friends GP timing tower'],
      ['  pit --watch    ', 'Live 1s refreshing timing feed (Q / ^C exit)'],
      ['  metar [ICAO]   ', 'Live NOAA METAR (--watch auto 5m, --taf forecast)'],
      ['  atis [ICAO]    ', 'Airport ATIS / FAA D-ATIS (defaults to ZSHC)'],
      ['  search <query> ', 'Search posts, flights, Fursuit Friday & trips'],
      ['  radar          ', 'ASCII paddock apron radar sweep'],
      ['  ls / tree / cd ', 'Browse site routes (ls -a, tree -a, cat .secret)'],
      ['  box [TLA]      ', 'Trigger Pit Stop timer or box a friend garage'],
      ['  radio / ping   ', 'Latest Team Radio note / copy QQ frequency'],
      ['  lang [zh|en]   ', 'Switch site language (zh-CN / en)'],
      ['  man <cmd>      ', 'Read command manual · history · reboot · clear'],
      sessionAdmin
        ? ['  sudo / logout  ', 'Engineer shortcuts (sudo help) or sign out']
        : ['  login / sudo   ', 'Engineer terminal sign-in (Passkey / password)'],
    ]
    return [
      makeLine([{ text: 'MERAK CONTROL SHELL // COMMAND INDEX', tone: 'cyan', bold: true }], {
        noTranslate: true,
      }),
      ...entries.map(([cmd, desc]) =>
        makeLine(
          [
            { text: cmd, tone: 'green', bold: true },
            { text: desc, tone: 'muted' },
          ],
          { kind: 'table', noTranslate: true },
        ),
      ),
    ]
  }

  const allCommands: TowerCommand[] = [
    {
      id: 'help',
      label: 'Shell Command Reference',
      hint: '@i18n:terminal.helpHint@',
      run: () => buildHelpLines(),
    },
    {
      id: 'neofetch',
      label: 'System & Paddock Profile',
      hint: '@i18n:terminal.neofetchHint@',
      run: () =>
        buildNeofetchLines({
          meta: siteMeta,
          raceView: getRaceViewNow(Date.now()),
          cwd,
          themeLabel: getThemeLabel(),
          isAdmin: sessionAdmin,
        }),
    },
    {
      id: 'status',
      label: 'Environment & Build Status',
      hint: '@i18n:terminal.statusCmdHint@',
      run: () =>
        buildStatusLines({
          meta: siteMeta,
          raceView: getRaceViewNow(Date.now()),
          cwd,
          themeLabel: getThemeLabel(),
          isAdmin: sessionAdmin,
          locale,
        }),
    },
    {
      id: 'tree',
      label: 'Directory Tree',
      hint: '@i18n:terminal.treeHint@',
      run: () => buildTreeLines(false),
    },
    {
      id: 'grid-start',
      label: 'F1 Five-Light Start Reflex',
      hint: '@i18n:terminal.gridStartHint@',
      run: () => {
        startLightsOutGame()
      },
    },
    {
      id: 'man',
      label: 'Command Manual',
      hint: '@i18n:terminal.manHint@',
      run: () => buildManLines(),
    },
    {
      id: 'pit --status',
      label: 'Pit Lane Timing Tower',
      hint: '@i18n:pitLane.tower.status@',
      run: () => {
        runWithSpinner('Syncing timing tower...', () =>
          formatColoredRaceTable(getRaceViewNow(Date.now()), pitNames),
        )
      },
    },
    {
      id: 'pit --watch',
      label: 'Live Pit Lane Timing Feed',
      hint: '@i18n:terminal.watchHint@',
      run: () => {
        startWatchMode()
      },
    },
    {
      id: 'metar',
      label: 'Live METAR Weather (ZSHC)',
      hint: '@i18n:terminal.metarHint@',
      run: () => {
        void runMetarCommand([])
      },
    },
    {
      id: 'metar --watch',
      label: 'Auto-Refresh METAR (5m)',
      hint: '@i18n:terminal.metarWatchHint@',
      run: () => {
        startMetarWatch(DEFAULT_WEATHER_STATION, false)
      },
    },
    {
      id: 'atis',
      label: 'Airport ATIS Broadcast (ZSHC)',
      hint: '@i18n:terminal.atisHint@',
      run: () => {
        void runAtisCommand([])
      },
    },
    {
      id: 'radar',
      label: 'Paddock Apron ASCII Radar',
      hint: '@i18n:terminal.radarHint@',
      run: () => {
        startRadarMode()
      },
    },
    {
      id: 'ls',
      label: 'List Virtual Site Directory',
      hint: '@i18n:terminal.lsHint@',
      run: () => buildLsLines(false),
    },
    {
      id: 'search',
      label: 'Search Site Content',
      hint: '@i18n:terminal.searchHint@',
      run: () => [
        makeLine(
          [
            { text: '[SEARCH] ', tone: 'cyan', bold: true },
            { text: 'Usage: search <keyword> (e.g. search HGH, search A350, find f1)', tone: 'muted' },
          ],
          { noTranslate: true },
        ),
      ],
    },
    {
      id: 'radio',
      label: 'Latest Team Radio Transmission',
      hint: '@i18n:terminal.radioHint@',
      run: () => {
        runWithSpinner('Tuning 118.200 MHz...', () => {
          const note = siteMeta.latestNote
          if (!note?.text) {
            return [
              makeLine(
                [{ text: '[RADIO // SILENT] No recent transmission logged.', tone: 'muted' }],
                { noTranslate: true },
              ),
            ]
          }
          return [
            makeLine(
              [
                { text: '[TEAM RADIO // ', tone: 'red', bold: true },
                { text: `${note.date.slice(0, 10)}`, tone: 'amber' },
                { text: ']', tone: 'red', bold: true },
              ],
              { noTranslate: true },
            ),
            makeLine([{ text: `  "${note.text}"`, tone: 'cyan' }], { noTranslate: true }),
            makeLine([{ text: '  ▁▂▅▃▇▄▂▆▃▁ 118.200 MHz', tone: 'dim' }], { noTranslate: true }),
          ]
        })
      },
    },
    {
      id: 'boarding-pass',
      label: 'Issue Boarding Pass',
      hint: '@i18n:ui.getABoardingPassPaddockPass@',
      run: () => {
        router.push('/visitors')
      },
    },
    {
      id: 'flight.latest',
      label: `View Latest Flight${latestFlight ? ' · ' + latestFlight.number : ''}`,
      hint: '@i18n:ui.latestFlight@',
      run: () => {
        router.push(latestFlight ? `/flights?flight=${latestFlight.id}` : '/flights')
      },
    },
    {
      id: 'theme.dark',
      label: 'Switch to Dark Mode',
      hint: '@i18n:ui.darkMode@',
      run: () => {
        setTheme('dark')
      },
    },
    {
      id: 'theme.light',
      label: 'Switch to Light Mode',
      hint: '@i18n:ui.lightMode@',
      run: () => {
        setTheme('light')
      },
    },
    {
      id: 'cockpit.enter',
      label: 'Enter Cockpit / Flight Deck',
      hint: '@i18n:ui.cockpitDedicatedNavigationAndInstruments@',
      run: () => {
        setFlightDeck(true)
      },
    },
    {
      id: 'cockpit.exit',
      label: 'Exit Cockpit / Normal Theme',
      hint: '@i18n:ui.leaveCockpitAndRestoreYourPreviousTheme@',
      run: () => {
        setFlightDeck(false)
      },
    },
    {
      id: 'telemetry',
      label: 'Toggle Telemetry',
      hint: '@i18n:ui.engineerViewT@',
      run: () => {
        toggleTelemetry(!telemetry)
      },
    },
    {
      id: 'box',
      label: 'Trigger Box Box / Pit Stop',
      hint: '@i18n:ui.pitStopFor8Seconds@',
      run: () => {
        pitStop()
      },
    },
    {
      id: 'standby',
      label: 'Paddock Standby',
      hint: '@i18n:standby.commandHint@',
      run: () => {
        setTimeout(() => window.dispatchEvent(new CustomEvent(STANDBY_OPEN_EVENT)), 200)
      },
    },
    {
      id: 'lights-out',
      label: 'Lights Out',
      hint: '@i18n:ui.fiveLightReactionChallenge@',
      run: () => {
        router.push('/pit-wall#lights-title')
      },
    },
    {
      id: 'contact',
      label: 'Ping Merak',
      hint: '@i18n:ui.copyQqContact@',
      run: () => {
        runPingSequence()
      },
    },
    {
      id: 'reboot',
      label: 'Replay Boot Art & Self-Check',
      hint: '@i18n:terminal.rebootHint@',
      run: () => {
        setLines(buildBootLines(Date.now(), sessionAdmin))
        return '__REBOOT__'
      },
    },
    ...(!sessionAdmin
      ? ([
          {
            id: 'login',
            label: 'Engineer Sign-In (Terminal)',
            hint: '@i18n:terminal.loginHint@',
            run: () => {
              startLoginFlow([])
            },
          },
          {
            id: 'login --passkey',
            label: 'Passkey Sign-In',
            hint: '@i18n:terminal.passkeyHint@',
            run: () => {
              startLoginFlow(['--passkey'])
            },
          },
        ] as TowerCommand[])
      : ([
          {
            id: 'logout',
            label: 'Sign Out Engineer Session',
            hint: '@i18n:terminal.logoutHint@',
            run: () => {
              void runLogout()
            },
          },
          {
            id: 'sudo stats',
            label: 'Engineer Paddock Stats',
            hint: '@i18n:terminal.sudoStatsHint@',
            run: () => buildAdminStatsLines(adminStats),
          },
          {
            id: 'sudo admin',
            label: 'Open Payload Admin',
            hint: '@i18n:terminal.sudoAdminHint@',
            run: () => {
              router.push('/admin')
            },
          },
          {
            id: 'sudo maintenance',
            label: 'IN PIT Maintenance Control',
            hint: '@i18n:terminal.sudoMaintHint@',
            run: () => {
              router.push('/manage/maintenance')
            },
          },
          {
            id: 'sudo import',
            label: 'Import Flighty Records',
            hint: '@i18n:terminal.sudoImportHint@',
            run: () => {
              router.push('/manage/import')
            },
          },
          {
            id: 'sudo friday',
            label: 'Publish Fursuit Friday',
            hint: '@i18n:terminal.sudoFridayHint@',
            run: () => {
              router.push('/manage/fursuitfriday')
            },
          },
          {
            id: 'sudo security',
            label: 'Manage Passkeys',
            hint: '@i18n:terminal.sudoSecurityHint@',
            run: () => {
              router.push('/manage/security')
            },
          },
        ] as TowerCommand[])),
    ...(query.trim()
      ? pitLane.map(friend => ({
          id: `box ${friend.tla}`,
          label: `Box Out -> ${friend.name}`,
          hint: '@i18n:pitLane.tower.box@',
          run: (): TermLine[] => {
            if (friend.state === 'red') {
              setExitCode(1)
              return [
                makeLine(
                  [
                    { text: '[RED FLAG] ', tone: 'red', bold: true },
                    { text: `${friend.tla} track closed. No radio contact.`, tone: 'default' },
                  ],
                  { noTranslate: true },
                ),
              ]
            }
            if (path === '/pit-lane') {
              close()
              setTimeout(
                () => window.dispatchEvent(new CustomEvent(PIT_BOX_EVENT, { detail: friend.tla })),
                200,
              )
            } else {
              router.push(`/pit-lane?box=${friend.tla}`)
            }
            return [
              makeLine(
                [
                  { text: '[OK] ', tone: 'green', bold: true },
                  {
                    text: `Cleared to exit pit lane. Switching frequency ${friend.frequency} MHz...`,
                    tone: 'cyan',
                  },
                ],
                { noTranslate: true },
              ),
            ]
          },
        }))
      : []),
  ]

  const filteredCommands = authFlow
    ? []
    : allCommands.filter(c =>
        `${c.id} ${c.label} ${c.hint} ${t(c.hint)}`.toLowerCase().includes(query.trim().toLowerCase()),
      )
  const commandIds = useMemo(
    () => allCommands.map(c => c.id),
    [pitLane, latestFlight, telemetry, sessionAdmin],
  )
  const autocomplete = useMemo(
    () =>
      authFlow
        ? { ghost: '', bestMatch: null }
        : getAutocomplete(query, commandIds, pitLane, sessionAdmin),
    [authFlow, query, commandIds, pitLane, sessionAdmin],
  )
  const showAllOverlay = !authFlow && showAllCommands
  const showInlineSuggestions =
    !authFlow && !showAllCommands && liveMode === 'shell' && Boolean(query.trim())
  const hasActiveSuggestions =
    !authFlow && (showAllOverlay || (showInlineSuggestions && filteredCommands.length > 0))

  function echoCommand(rawInput: string) {
    appendLines([
      makeLine(
        [
          { text: `${identity.label} `, tone: sessionAdmin ? 'amber' : 'cyan', bold: true },
          { text: `${cwd} `, tone: 'blue' },
          { text: `${identity.glyph} `, tone: 'green', bold: true },
          { text: rawInput, tone: 'default', bold: true },
        ],
        { kind: 'cmd', noTranslate: true },
      ),
    ])
  }

  function recordCmdHistory(rawInput: string) {
    const clean = rawInput.trim()
    if (!clean) return
    setCmdHistory(prev => (prev[prev.length - 1] === clean ? prev : [...prev, clean].slice(-40)))
    setHistoryIndex(-1)
  }

  function executeSudoSubcommand(subRaw: string, isCurrentAdmin: boolean) {
    const sub = subRaw.toLowerCase() || 'help'
    if (sub === 'help') {
      setExitCode(0)
      appendLines(buildSudoHelpLines())
      return
    }
    if (sub === 'logout' || sub === 'signout') {
      void runLogout()
      return
    }
    if (sub === 'stats' || sub === 'status') {
      setExitCode(0)
      if (isCurrentAdmin && adminStats) {
        appendLines(buildAdminStatsLines(adminStats))
      } else {
        pendingStatsAfterLogin.current = true
        appendLines([
          makeLine([{ text: '[INFO] Syncing live engineer telemetry...', tone: 'cyan' }], {
            noTranslate: true,
          }),
        ])
      }
      return
    }
    const sudoRoutes: Record<string, string> = {
      admin: '/admin',
      panel: '/admin',
      maintenance: '/manage/maintenance',
      pit: '/manage/maintenance',
      import: '/manage/import',
      friday: '/manage/fursuitfriday',
      photo: '/manage/fursuitfriday',
      post: '/admin/collections/posts',
      posts: '/admin/collections/posts',
      security: '/manage/security',
      passkey: '/manage/security',
      'pit-wall': '/pit-wall',
      pitwall: '/pit-wall',
    }
    if (sudoRoutes[sub]) {
      setExitCode(0)
      appendLines([
        makeLine(
          [
            { text: '[SUDO] ', tone: 'amber', bold: true },
            { text: `Routing to ${sudoRoutes[sub]}...`, tone: 'default' },
          ],
          { noTranslate: true },
        ),
      ])
      router.push(sudoRoutes[sub])
      return
    }
    setExitCode(1)
    triggerShake()
    appendLines([
      makeLine(
        [
          { text: `sudo: unknown command '${sub}'. `, tone: 'red' },
          { text: "Try 'sudo help'.", tone: 'muted' },
        ],
        { noTranslate: true },
      ),
      ...buildSudoHelpLines(),
    ])
  }

  function completeEngineerAuth(methodLabel: string, pendingSudo?: string) {
    setSessionAdmin(true)
    setAuthFlow(null)
    setExitCode(0)
    appendLines([
      makeLine(
        [
          { text: '[OK] ', tone: 'green', bold: true },
          {
            text: `Clearance granted via ${methodLabel}. Welcome back, Engineer Merak (#51).`,
            tone: 'amber',
            bold: true,
          },
        ],
        { noTranslate: true },
      ),
    ])
    router.refresh()
    if (pendingSudo) {
      executeSudoSubcommand(pendingSudo, true)
    }
  }

  async function runPasskeyAuth(pendingSudo?: string) {
    if (!passkeySupported) {
      appendLines([
        makeLine(
          [
            { text: '[AUTH] ', tone: 'amber', bold: true },
            {
              text: 'Passkey requires HTTPS / WebAuthn here. Enter administrator email (^C to cancel):',
              tone: 'default',
            },
          ],
          { noTranslate: true },
        ),
      ])
      setAuthFlow({ step: 'email', pendingSudo })
      return
    }

    setAuthFlow({ step: 'verifying', pendingSudo })
    let frame = 0
    setSpinner({ frame: 0, label: 'Awaiting Passkey / biometric verification...' })
    spinnerInterval.current = setInterval(() => {
      frame = (frame + 1) % BRAILLE_FRAMES.length
      setSpinner({ frame, label: 'Awaiting Passkey / biometric verification...' })
    }, 60)

    try {
      await loginWithPasskey()
      if (spinnerInterval.current) {
        clearInterval(spinnerInterval.current)
        spinnerInterval.current = null
      }
      setSpinner(null)
      completeEngineerAuth('Passkey', pendingSudo)
    } catch (error) {
      if (spinnerInterval.current) {
        clearInterval(spinnerInterval.current)
        spinnerInterval.current = null
      }
      setSpinner(null)
      setAuthFlow(null)
      setExitCode(1)
      triggerShake()
      appendLines([
        makeLine(
          [
            { text: '[AUTH DENIED] ', tone: 'red', bold: true },
            { text: passkeyError(error), tone: 'amber' },
          ],
          { noTranslate: true },
        ),
        makeLine(
          [{ text: "  Tip: run 'login --password' to authenticate with email & password.", tone: 'muted' }],
          { noTranslate: true },
        ),
      ])
    } finally {
      input.current?.focus()
    }
  }

  async function runPasswordAuth(email: string, password: string, pendingSudo?: string) {
    setAuthFlow({ step: 'verifying', email, pendingSudo })
    let frame = 0
    setSpinner({ frame: 0, label: `Authenticating ${email}...` })
    spinnerInterval.current = setInterval(() => {
      frame = (frame + 1) % BRAILLE_FRAMES.length
      setSpinner({ frame, label: `Authenticating ${email}...` })
    }, 60)

    try {
      const response = await fetch('/api/users/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      if (spinnerInterval.current) {
        clearInterval(spinnerInterval.current)
        spinnerInterval.current = null
      }
      setSpinner(null)
      if (!response.ok) {
        setAuthFlow(null)
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [
              { text: '[AUTH DENIED] ', tone: 'red', bold: true },
              {
                text:
                  response.status === 429
                    ? 'Too many login attempts — please wait before trying again.'
                    : 'Incorrect email or password, or account locked.',
                tone: 'amber',
              },
            ],
            { noTranslate: true },
          ),
        ])
        return
      }
      completeEngineerAuth('Credentials', pendingSudo)
    } catch {
      if (spinnerInterval.current) {
        clearInterval(spinnerInterval.current)
        spinnerInterval.current = null
      }
      setSpinner(null)
      setAuthFlow(null)
      setExitCode(1)
      triggerShake()
      appendLines([
        makeLine(
          [
            { text: '[AUTH ERR] ', tone: 'red', bold: true },
            { text: 'Connection failed while verifying credentials.', tone: 'amber' },
          ],
          { noTranslate: true },
        ),
      ])
    } finally {
      input.current?.focus()
    }
  }

  async function runLogout() {
    if (!sessionAdmin) {
      setExitCode(0)
      appendLines([
        makeLine([{ text: '[AUTH] Already in guest@paddock session.', tone: 'muted' }], {
          noTranslate: true,
        }),
      ])
      return
    }
    let frame = 0
    setSpinner({ frame: 0, label: 'Closing engineer session...' })
    spinnerInterval.current = setInterval(() => {
      frame = (frame + 1) % BRAILLE_FRAMES.length
      setSpinner({ frame, label: 'Closing engineer session...' })
    }, 60)
    try {
      await fetch('/api/users/logout', { method: 'POST', credentials: 'same-origin' })
      if (spinnerInterval.current) {
        clearInterval(spinnerInterval.current)
        spinnerInterval.current = null
      }
      setSpinner(null)
      setSessionAdmin(false)
      setAuthFlow(null)
      setExitCode(0)
      appendLines([
        makeLine(
          [
            { text: '[OK] ', tone: 'green', bold: true },
            { text: 'Engineer session terminated. Reverted to guest@paddock.', tone: 'cyan' },
          ],
          { noTranslate: true },
        ),
      ])
      router.refresh()
    } catch {
      if (spinnerInterval.current) {
        clearInterval(spinnerInterval.current)
        spinnerInterval.current = null
      }
      setSpinner(null)
      setExitCode(1)
      triggerShake()
      appendLines([
        makeLine(
          [{ text: '[ERR] Failed to reach logout endpoint.', tone: 'red' }],
          { noTranslate: true },
        ),
      ])
    }
  }

  function startLoginFlow(args: string[], pendingSudo?: string) {
    if (sessionAdmin) {
      setExitCode(0)
      appendLines([
        makeLine(
          [
            { text: '[AUTH] ', tone: 'amber', bold: true },
            {
              text: "Already authenticated as merak@paddock (ENGINEER). Run 'logout' to sign out.",
              tone: 'default',
            },
          ],
          { noTranslate: true },
        ),
      ])
      return
    }
    const first = (args[0] || '').trim()
    const lower = first.toLowerCase()
    if (lower === '--passkey' || lower === '-p' || lower === 'passkey') {
      void runPasskeyAuth(pendingSudo)
      return
    }
    if (lower === '--password' || lower === '-w' || lower === 'password') {
      setAuthFlow({ step: 'email', pendingSudo })
      appendLines([
        makeLine(
          [
            { text: '[AUTH] ', tone: 'cyan', bold: true },
            { text: 'Enter administrator email (^C to cancel):', tone: 'default' },
          ],
          { noTranslate: true },
        ),
      ])
      return
    }
    if (isValidEmailInput(first)) {
      setAuthFlow({ step: 'password', email: first, pendingSudo })
      appendLines([
        makeLine(
          [
            { text: '[AUTH] ', tone: 'cyan', bold: true },
            { text: `Email: ${first} — enter password (masked, ^C to cancel):`, tone: 'default' },
          ],
          { noTranslate: true },
        ),
      ])
      return
    }
    appendLines(buildAuthBannerLines(passkeySupported, pendingSudo))
    setAuthFlow({ step: passkeySupported ? 'method' : 'email', pendingSudo })
  }

  function handleAuthInput(raw: string) {
    if (!authFlow || authFlow.step === 'verifying') return
    const trimmed = raw.trim()
    setQuery('')
    setPicked(0)

    if (authFlow.step === 'method') {
      const choice = parseAuthMethodChoice(raw)
      if (choice.kind === 'passkey') {
        appendLines([
          makeLine([{ text: 'auth method > Passkey', tone: 'cyan' }], { noTranslate: true }),
        ])
        void runPasskeyAuth(authFlow.pendingSudo)
        return
      }
      if (choice.kind === 'password') {
        appendLines([
          makeLine([{ text: 'auth method > Email + Password', tone: 'cyan' }], { noTranslate: true }),
          makeLine([{ text: 'Enter administrator email (^C to cancel):', tone: 'muted' }], {
            noTranslate: true,
          }),
        ])
        setAuthFlow({ step: 'email', pendingSudo: authFlow.pendingSudo })
        return
      }
      if (choice.kind === 'email') {
        appendLines([
          makeLine([{ text: `email: ${choice.email}`, tone: 'cyan' }], { noTranslate: true }),
          makeLine([{ text: 'Enter password (masked, ^C to cancel):', tone: 'muted' }], {
            noTranslate: true,
          }),
        ])
        setAuthFlow({ step: 'password', email: choice.email, pendingSudo: authFlow.pendingSudo })
        return
      }
      setExitCode(1)
      triggerShake()
      appendLines([
        makeLine(
          [
            { text: '[AUTH] ', tone: 'amber', bold: true },
            { text: 'Choose 1 (Passkey), 2 (Password), enter an email, or press ^C to cancel.', tone: 'default' },
          ],
          { noTranslate: true },
        ),
      ])
      return
    }

    if (authFlow.step === 'email') {
      if (!isValidEmailInput(trimmed)) {
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [{ text: '[AUTH] Please enter a valid email address (^C to cancel).', tone: 'amber' }],
            { noTranslate: true },
          ),
        ])
        return
      }
      appendLines([
        makeLine([{ text: `email: ${trimmed}`, tone: 'cyan' }], { noTranslate: true }),
        makeLine([{ text: 'Enter password (masked, ^C to cancel):', tone: 'muted' }], {
          noTranslate: true,
        }),
      ])
      setAuthFlow({ step: 'password', email: trimmed, pendingSudo: authFlow.pendingSudo })
      return
    }

    if (authFlow.step === 'password') {
      if (!raw) {
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [{ text: '[AUTH] Password cannot be empty (^C to cancel).', tone: 'amber' }],
            { noTranslate: true },
          ),
        ])
        return
      }
      appendLines([
        makeLine([{ text: `password: ${maskSecretInput(raw)}`, tone: 'dim' }], { noTranslate: true }),
      ])
      void runPasswordAuth(authFlow.email || '', raw, authFlow.pendingSudo)
    }
  }

  function executeCommandItem(command: TowerCommand) {
    recordCmdHistory(command.id)
    setExitCode(0)
    if (command.id !== 'reboot') echoCommand(command.id)
    const result = command.run()
    if (result === '__REBOOT__') {
      setQuery('')
      setPicked(0)
      setShowAllCommands(false)
      return
    }
    if (Array.isArray(result) && result.length) {
      appendLines(result)
    } else if (
      !['pit --status', 'pit --watch', 'metar', 'metar --watch', 'atis', 'radar', 'radio', 'contact', 'login', 'login --passkey', 'logout', 'grid-start'].includes(command.id)
    ) {
      appendLines([
        makeLine(
          [
            { text: '[OK] ', tone: 'green', bold: true },
            { text: command.label, tone: 'default' },
          ],
          { noTranslate: true },
        ),
      ])
    }
    setQuery('')
    setPicked(0)
    setShowAllCommands(false)
    if (command.id === 'box' || command.id === 'standby') close()
  }

  function runRawInput(rawInput: string) {
    const trimmed = rawInput.trim()
    if (!trimmed) return
    recordCmdHistory(trimmed)

    const exact = allCommands.find(c => c.id.toLowerCase() === trimmed.toLowerCase())
    if (exact) {
      executeCommandItem(exact)
      return
    }

    const parsed = parseCommandLine(trimmed)
    const { cmd, args, rest } = parsed

    if (cmd === 'clear' || cmd === 'cls') {
      clearAsyncShell()
      setLines([])
      setExitCode(0)
      setQuery('')
      setShowAllCommands(false)
      return
    }

    if (cmd === 'exit' || cmd === 'quit' || cmd === ':q') {
      setQuery('')
      close()
      return
    }

    if (cmd === ':wq' || cmd === ':x') {
      echoCommand(trimmed)
      setQuery('')
      setPicked(0)
      setShowAllCommands(false)
      setExitCode(0)
      appendLines([
        makeLine([{ text: '[VIM] Escaped cleanly. Use /admin to edit content.', tone: 'green' }], {
          noTranslate: true,
        }),
      ])
      markEgg('editor')
      return
    }

    if (cmd === 'reboot' || cmd === 'boot') {
      setExitCode(0)
      setLines(buildBootLines(Date.now(), sessionAdmin))
      setQuery('')
      setShowAllCommands(false)
      return
    }

    echoCommand(trimmed)
    setQuery('')
    setPicked(0)
    setShowAllCommands(false)

    if (cmd === '?' || cmd === 'help') {
      setExitCode(0)
      appendLines(buildHelpLines())
      return
    }

    if (cmd === 'login' || cmd === 'passkey' || cmd === 'auth' || cmd === 'su') {
      setExitCode(0)
      const passArgs = cmd === 'passkey' ? ['--passkey'] : args
      startLoginFlow(passArgs)
      return
    }

    if (cmd === 'ssh') {
      setExitCode(0)
      const target = (args[0] || '').toLowerCase()
      if (!target || target.includes('merak') || target.includes('paddock')) {
        startLoginFlow(args.slice(1))
      } else {
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [{ text: `ssh: Could not resolve hostname ${args[0]}: Try merak@paddock`, tone: 'red' }],
            { noTranslate: true },
          ),
        ])
      }
      return
    }

    if (cmd === 'logout' || cmd === 'signout') {
      void runLogout()
      return
    }

    if (cmd === 'fastfetch' || cmd === 'merakfetch') {
      setExitCode(0)
      appendLines(
        buildNeofetchLines({
          meta: siteMeta,
          raceView: getRaceViewNow(Date.now()),
          cwd,
          themeLabel: getThemeLabel(),
          isAdmin: sessionAdmin,
        }),
      )
      return
    }

    if (cmd === 'watch' && args[0]?.toLowerCase() === 'pit') {
      setExitCode(0)
      startWatchMode()
      return
    }

    if (cmd === 'watch' && args[0]?.toLowerCase() === 'metar') {
      void runMetarCommand(['--watch', ...args.slice(1)])
      return
    }

    if (cmd === 'metar') {
      void runMetarCommand(args)
      return
    }

    if (cmd === 'taf') {
      void runMetarCommand(['--taf', ...args])
      return
    }

    if (cmd === 'atis') {
      void runAtisCommand(args)
      return
    }

    if (cmd === 'search' || cmd === 'find') {
      void runSearchCommand(rest)
      return
    }

    if (cmd === 'open') {
      const idx = Number.parseInt(args[0] || '', 10)
      const hit = Number.isInteger(idx) && idx >= 1 ? lastSearchResultsRef.current[idx - 1] : undefined
      if (hit) {
        setExitCode(0)
        router.push(hit.href)
        close()
      } else {
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [
              { text: 'open: ', tone: 'red', bold: true },
              {
                text: lastSearchResultsRef.current.length
                  ? `invalid index '${args[0] || ''}'. Choose 1–${lastSearchResultsRef.current.length}.`
                  : "no active search results. Run 'search <keyword>' first.",
                tone: 'muted',
              },
            ],
            { noTranslate: true },
          ),
        ])
      }
      return
    }

    if (cmd === 'ls' || cmd === 'll' || cmd === 'la') {
      const showAll = cmd === 'll' || cmd === 'la' || args.some(a => a.includes('a') || a === '--all')
      setExitCode(0)
      appendLines(buildLsLines(showAll))
      return
    }

    if (cmd === 'tree') {
      const showAll = args.some(a => a.includes('a') || a === '--all')
      setExitCode(0)
      appendLines(buildTreeLines(showAll))
      return
    }

    if (cmd === 'status' || cmd === 'version') {
      setExitCode(0)
      appendLines(
        buildStatusLines({
          meta: siteMeta,
          raceView: getRaceViewNow(Date.now()),
          cwd,
          themeLabel: getThemeLabel(),
          isAdmin: sessionAdmin,
          locale,
        }),
      )
      return
    }

    if (cmd === 'uptime') {
      setExitCode(0)
      appendLines(
        buildUptimeLines(sessionStartedAt.current, Date.now(), siteMeta, getRaceViewNow(Date.now())),
      )
      return
    }

    if (cmd === 'history') {
      setExitCode(0)
      appendLines(buildHistoryLines(cmdHistory))
      return
    }

    if (cmd === 'man') {
      setExitCode(0)
      appendLines(buildManLines(args[0]))
      return
    }

    if (cmd === 'flights' || cmd === 'flight') {
      setExitCode(0)
      appendLines(buildFlightSummaryLines(siteMeta))
      return
    }

    if (cmd === 'lang' || cmd === 'locale') {
      const arg = args[0]?.toLowerCase()
      const targetLocale =
        arg === 'zh' || arg === 'zh-cn' || arg === 'cn'
          ? 'zh-CN'
          : arg === 'en' || arg === 'en-us'
            ? 'en'
            : locale === 'en'
              ? 'zh-CN'
              : 'en'
      const secure = location.protocol === 'https:' ? '; Secure' : ''
      document.cookie = `${localeCookie}=${targetLocale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
      document.cookie = `${adminLocaleCookie}=${targetLocale === 'en' ? 'en' : 'zh'}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
      setExitCode(0)
      appendLines([
        makeLine(
          [
            { text: '[LOCALE] ', tone: 'green', bold: true },
            { text: `Switched interface language to ${targetLocale}.`, tone: 'cyan' },
          ],
          { noTranslate: true },
        ),
      ])
      router.refresh()
      return
    }

    if (cmd === 'pwd') {
      setExitCode(0)
      appendLines([
        makeLine([{ text: `${identity.homeDir}${path === '/' ? '' : path}`, tone: 'cyan' }], {
          noTranslate: true,
        }),
      ])
      return
    }

    if (cmd === 'hostname') {
      setExitCode(0)
      appendLines([makeLine([{ text: 'paddock.merakt.cn', tone: 'cyan' }], { noTranslate: true })])
      return
    }

    if (cmd === 'id') {
      setExitCode(0)
      appendLines([
        makeLine(
          [
            {
              text: sessionAdmin
                ? 'uid=0(merak) gid=0(engineer) groups=0(engineer),51(ferrari),118(tower)'
                : 'uid=51(guest) gid=51(observer) groups=51(observer),118(paddock)',
              tone: sessionAdmin ? 'amber' : 'cyan',
            },
          ],
          { noTranslate: true },
        ),
      ])
      return
    }

    if (cmd === 'env') {
      setExitCode(0)
      appendLines([
        makeLine(
          [
            {
              text: `SHELL=/bin/merak-sh  USER=${identity.user}  SITE_ENV=${siteMeta.environment || 'production'}  BASE=ZSHC  LOCALE=${locale}`,
              tone: 'muted',
            },
          ],
          { noTranslate: true },
        ),
      ])
      return
    }

    if (cmd === 'cd') {
      const target = resolveCdPath(args[0] || '~', path)
      if (!target) {
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [
              { text: `cd: no such directory: ${args[0]} `, tone: 'red' },
              {
                text: `(try: ${VIRTUAL_DIRS.map(d => d.name).join(', ')})`,
                tone: 'muted',
              },
            ],
            { noTranslate: true },
          ),
        ])
        return
      }
      setExitCode(0)
      appendLines([
        makeLine(
          [
            { text: '[NAV] ', tone: 'cyan', bold: true },
            { text: `Routing to ${target}...`, tone: 'default' },
          ],
          { noTranslate: true },
        ),
      ])
      router.push(target)
      return
    }

    if (cmd === 'cat') {
      const file = args[0] || ''
      const content = buildCatLines(file, siteMeta, pitLane)
      if (!content) {
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [
              {
                text: file ? `cat: ${file}: No such file in ~` : 'cat: missing file operand',
                tone: 'red',
              },
            ],
            { noTranslate: true },
          ),
        ])
        return
      }
      setExitCode(0)
      appendLines(content)
      return
    }

    if (cmd === 'ping') {
      setExitCode(0)
      runPingSequence()
      return
    }

    if (cmd === 'whoami') {
      setExitCode(0)
      appendLines([
        makeLine(
          sessionAdmin
            ? [
                { text: `${identity.label} `, tone: 'amber', bold: true },
                { text: '(engineer clearance · uid=0 · car #51)', tone: 'muted' },
              ]
            : [
                { text: `${identity.label} `, tone: 'cyan', bold: true },
                { text: '(observer clearance · car #51)', tone: 'muted' },
              ],
          { noTranslate: true },
        ),
      ])
      return
    }

    if (cmd === 'uname') {
      setExitCode(0)
      appendLines([
        makeLine(
          [
            {
              text: 'MerakOS 51.0 PADDOCK x86_64/arm64 Avionics-Kernel (30N 120E)',
              tone: 'default',
            },
          ],
          { noTranslate: true },
        ),
      ])
      return
    }

    if (cmd === 'date') {
      setExitCode(0)
      const now = Date.now()
      appendLines([
        makeLine(
          [
            { text: `CST ${formatClockCST(now)} `, tone: 'cyan' },
            { text: `| UTC ${new Date(now).toISOString()}`, tone: 'muted' },
          ],
          { noTranslate: true },
        ),
      ])
      return
    }

    if (cmd === 'echo') {
      setExitCode(0)
      appendLines([makeLine([{ text: rest, tone: 'default' }], { noTranslate: true })])
      return
    }

    if (cmd === 'theme') {
      const next = args[0]?.toLowerCase()
      if (next === 'dark' || next === 'light') {
        setExitCode(0)
        setTheme(next)
        appendLines([
          makeLine(
            [
              { text: '[OK] ', tone: 'green', bold: true },
              { text: `Theme set to ${next}.`, tone: 'default' },
            ],
            { noTranslate: true },
          ),
        ])
        return
      }
    }

    if (cmd === 'cockpit') {
      const next = args[0]?.toLowerCase()
      if (next === 'on' || next === 'enter' || next === 'off' || next === 'exit') {
        const enable = next === 'on' || next === 'enter'
        setExitCode(0)
        setFlightDeck(enable)
        appendLines([
          makeLine(
            [
              { text: '[OK] ', tone: 'green', bold: true },
              {
                text: enable ? 'Flight Deck instruments engaged.' : 'Flight Deck disengaged.',
                tone: 'cyan',
              },
            ],
            { noTranslate: true },
          ),
        ])
        return
      }
    }

    // Easter Eggs
    if (cmd === 'forza' || cmd === 'ferrari' || cmd === 'tifosi') {
      setExitCode(0)
      appendLines(buildForzaLines(Date.now()))
      markEgg('forza')
      return
    }

    if (cmd === 'squawk') {
      setExitCode(0)
      appendLines(buildSquawkLines(args[0]))
      if (args[0] && /^[0-7]{4}$/.test(args[0].trim())) {
        markEgg('squawk')
      }
      return
    }

    if (cmd === 'mayday') {
      setExitCode(0)
      startLiveAnimation(
        'mayday',
        MAYDAY_TOTAL_FRAMES,
        110,
        buildMaydayFrame,
        '[BBS] Welcome to #5525 LIVE TOUR — Since 1997.3.29.',
        'mayday',
      )
      return
    }

    if (cmd === 'flyby') {
      setExitCode(0)
      startLiveAnimation(
        'flyby',
        FLYBY_TOTAL_FRAMES,
        90,
        buildFlybyFrame,
        '[ATC] Low pass complete. Pull up and join left downwind.',
        'flyby',
      )
      return
    }

    if (cmd === 'fox' || cmd === 'merak' || cmd === 'boop') {
      setExitCode(0)
      appendLines(buildFoxLines())
      markEgg('fox')
      return
    }

    if (cmd === 'dragon' || cmd === 'astronix' || cmd === 'xuanji' || cmd === 'rawr') {
      setExitCode(0)
      appendLines(buildDragonLines())
      markEgg('dragon')
      return
    }

    if (cmd === 'grid-start' || cmd === 'reflex' || cmd === 'lights') {
      setExitCode(0)
      startLightsOutGame()
      return
    }

    if (cmd === 'matrix' || cmd === 'rain') {
      setExitCode(0)
      startLiveAnimation(
        'matrix',
        MATRIX_TOTAL_FRAMES,
        110,
        buildMatrixFrame,
        '[BUS] Telemetry stream synchronized.',
        'matrix',
      )
      return
    }

    if (cmd === 'coffee' || cmd === 'brew' || cmd === '418' || cmd === 'teapot') {
      setExitCode(0)
      appendLines(buildCoffeeLines())
      markEgg('teapot')
      return
    }

    if (cmd === 'vim' || cmd === 'vi' || cmd === 'nano' || cmd === 'emacs') {
      setExitCode(0)
      appendLines(buildEditorLines(cmd))
      markEgg('editor')
      return
    }

    if (cmd === 'fortune') {
      setExitCode(0)
      appendLines(buildFortuneLines(Date.now()))
      return
    }

    if (cmd === 'sl') {
      setExitCode(0)
      startLiveAnimation(
        'sl',
        SL_TOTAL_FRAMES,
        85,
        buildSlFrame,
        "[SL] Choo choo! Next time try 'ls'.",
      )
      return
    }

    if (cmd === '42') {
      setExitCode(0)
      appendLines(buildAnswer42Lines())
      return
    }

    if (cmd === 'xyzzy') {
      setExitCode(0)
      appendLines(buildXyzzyLines())
      return
    }

    if (cmd === 'secrets' || cmd === 'eggs') {
      setExitCode(0)
      appendLines(buildSecretsStatusLines(discoveredEggsRef.current))
      return
    }

    if (cmd === 'make' && rest.toLowerCase().includes('sandwich')) {
      setExitCode(1)
      appendLines(buildSandwichLines(false))
      return
    }

    if (cmd === 'sudo') {
      const sub = args[0]?.toLowerCase() || 'help'
      if (sub === 'rm' && rest.includes('-rf')) {
        setExitCode(1)
        triggerShake()
        appendLines([
          makeLine(
            [
              { text: '[SAFETY CAR] ', tone: 'amber', bold: true },
              {
                text: sessionAdmin
                  ? 'Even with engineer clearance, track surface deletion is locked.'
                  : `${identity.user} is not in the sudoers file. This incident has been noted by FIA Stewards.`,
                tone: 'default',
              },
            ],
            { noTranslate: true },
          ),
        ])
        return
      }
      if (rest.toLowerCase().includes('make me a sandwich')) {
        setExitCode(0)
        appendLines(buildSandwichLines(true))
        return
      }
      if (!sessionAdmin) {
        setExitCode(0)
        appendLines([
          makeLine(
            [
              { text: '[SUDO] ', tone: 'amber', bold: true },
              { text: 'Engineer clearance required. Initiating terminal authentication...', tone: 'default' },
            ],
            { noTranslate: true },
          ),
        ])
        startLoginFlow([], sub)
        return
      }
      executeSudoSubcommand(sub, sessionAdmin)
      return
    }

    if (cmd === 'rm' && rest.includes('-rf')) {
      setExitCode(1)
      triggerShake()
      appendLines([
        makeLine(
          [
            { text: '[RED FLAG] ', tone: 'red', bold: true },
            {
              text: 'Safety Car deployed! Destructive track surface changes are locked.',
              tone: 'amber',
            },
          ],
          { noTranslate: true },
        ),
      ])
      return
    }

    if (filteredCommands[picked]) {
      executeCommandItem(filteredCommands[picked])
      return
    }

    setExitCode(127)
    triggerShake()
    appendLines([
      makeLine(
        [
          { text: `zsh: command not found: ${cmd}. `, tone: 'red' },
          { text: "Type 'help' for available commands.", tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    ])
  }

  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight
  }, [lines, liveLines, spinner])

  useEffect(() => {
    if (!open || !hasActiveSuggestions) return
    const container = listboxRef.current
    const item = document.getElementById(`tower-option-${picked}`)
    if (!container || !item) return
    if (showAllOverlay) {
      const top = item.offsetTop
      const bottom = top + item.offsetHeight
      if (top < container.scrollTop) container.scrollTop = top
      else if (bottom > container.scrollTop + container.clientHeight) {
        container.scrollTop = bottom - container.clientHeight
      }
    } else {
      const left = item.offsetLeft
      const right = left + item.offsetWidth
      if (left < container.scrollLeft) container.scrollLeft = left
      else if (right > container.scrollLeft + container.clientWidth) {
        container.scrollLeft = right - container.clientWidth
      }
    }
  }, [picked, query, open, hasActiveSuggestions, showAllOverlay])

  useEffect(() => {
    if (!open) return
    dialog.current?.showModal()
    input.current?.focus()
    setClock(formatClockCST(Date.now()))
    const tick = setInterval(() => setClock(formatClockCST(Date.now())), 1000)
    return () => clearInterval(tick)
  }, [open])

  useEffect(() => {
    close()
  }, [path, close])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const editing = !!el.closest('input,textarea,select,[contenteditable=true]')
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (dialog.current?.open) close()
        else show()
      } else if (
        !editing &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 't' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        toggleTelemetry(document.documentElement.dataset.telemetry !== 'true')
      }
    }
    const mode = () => setTelemetry(document.documentElement.dataset.telemetry === 'true')
    const notify = (e: Event) => {
      setToast(String((e as CustomEvent).detail))
      if (toastTimer.current) clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setToast(''), 3500)
    }
    mode()
    window.addEventListener('merak-open-tower', show)
    window.addEventListener('keydown', key)
    window.addEventListener('merak-telemetry', mode)
    window.addEventListener('merak-toast', notify)
    return () => {
      window.removeEventListener('merak-open-tower', show)
      window.removeEventListener('keydown', key)
      window.removeEventListener('merak-telemetry', mode)
      window.removeEventListener('merak-toast', notify)
      if (toastTimer.current) clearTimeout(toastTimer.current)
      restorePit.current?.()
      if (pitTimer.current) clearTimeout(pitTimer.current)
      if (closing.current) clearTimeout(closing.current)
      if (minimizing.current) clearTimeout(minimizing.current)
      if (shakeTimer.current) clearTimeout(shakeTimer.current)
      clearAsyncShell()
    }
  }, [clearAsyncShell, close, show])

  useEffect(() => {
    if (didInit.current) return
    didInit.current = true
    if (initialOpen) show()
    if (initialToast) {
      setToast(initialToast)
      if (toastTimer.current) clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setToast(''), 3500)
    }
  }, [initialOpen, initialToast, show])

  useEffect(() => {
    if (!telemetry) return
    let raf = 0,
      last = 0,
      frames = 0,
      elapsed = 0
    const nodes = new Set<HTMLElement>()
    const measure = (node: HTMLElement) => {
      const rect = node.getBoundingClientRect()
      node.dataset.dimensions = `${Math.round(rect.width)} × ${Math.round(rect.height)} CSS px`
    }
    const observer = new ResizeObserver(entries =>
      entries.forEach(entry => measure(entry.target as HTMLElement)),
    )
    const sync = () => {
      for (const node of nodes) {
        if (!node.isConnected) {
          observer.unobserve(node)
          nodes.delete(node)
        }
      }
      document
        .querySelectorAll<HTMLElement>('.site-main section,.site-main article,.instrument-card')
        .forEach(node => {
          if (!nodes.has(node)) {
            nodes.add(node)
            observer.observe(node, { box: 'border-box' })
            measure(node)
          }
        })
    }
    sync()
    const mutations = new MutationObserver(sync)
    const siteMain = document.querySelector('.site-main')
    if (siteMain) mutations.observe(siteMain, { childList: true, subtree: true })
    const tick = (now: number) => {
      if (last) {
        elapsed += now - last
        frames++
      }
      last = now
      if (elapsed >= 1000) {
        setFps(Math.round((frames * 1000) / elapsed))
        elapsed = 0
        frames = 0
        nodes.forEach(measure)
      }
      raf = requestAnimationFrame(tick)
    }
    const visibility = () => {
      cancelAnimationFrame(raf)
      last = 0
      frames = 0
      elapsed = 0
      setFps(0)
      if (!document.hidden) raf = requestAnimationFrame(tick)
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      mutations.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      nodes.forEach(n => delete n.dataset.dimensions)
    }
  }, [telemetry, path])

  useEffect(() => {
    if (matchMedia('(pointer: coarse), (prefers-reduced-motion: reduce)').matches) return
    const move = (e: PointerEvent) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>(
        '.instrument-card,.telemetry-grid article,.home-gallery-card',
      )
      if (!card) return
      const rect = card.getBoundingClientRect()
      card.style.setProperty('--spot-x', `${e.clientX - rect.left}px`)
      card.style.setProperty('--spot-y', `${e.clientY - rect.top}px`)
    }
    document.addEventListener('pointermove', move, { passive: true })
    return () => document.removeEventListener('pointermove', move)
  }, [])

  const updateCaretPosition = (el: HTMLInputElement | null) => {
    if (!el) return
    const end = el.value.length
    setCaretAtEnd(el.selectionStart === end && el.selectionEnd === end)
  }

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (composing) return

    if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault()
      clearAsyncShell()
      setLines([])
      return
    }

    if (authFlow) {
      if (e.ctrlKey && e.key.toLowerCase() === 'c') {
        e.preventDefault()
        if (authFlow.step !== 'verifying') {
          setAuthFlow(null)
          setQuery('')
          setExitCode(130)
          appendLines([
            makeLine([{ text: '^C', tone: 'amber' }], { noTranslate: true }),
            makeLine([{ text: '[AUTH] Authentication cancelled.', tone: 'muted' }], {
              noTranslate: true,
            }),
          ])
        }
        return
      }
      if (e.key === 'Tab' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        handleAuthInput(query)
      }
      return
    }

    if (liveMode === 'lights') {
      if (e.ctrlKey && e.key.toLowerCase() === 'c') {
        e.preventDefault()
        clearAsyncShell()
        appendLines([makeLine([{ text: '^C', tone: 'amber' }], { noTranslate: true })])
        return
      }
      if ((e.key === ' ' || e.key === 'Enter') && !query) {
        e.preventDefault()
        const st = lightsStateRef.current
        if (st.phase === 'arming' || st.phase === 'holding') {
          for (const timer of lightsTimers.current) clearTimeout(timer)
          lightsTimers.current.clear()
          lightsStateRef.current = { ...st, phase: 'jump' }
          setExitCode(1)
          triggerShake()
          setLiveLines(buildLightsOutFrame({ phase: 'jump', lit: st.lit, bestMs: st.bestMs }))
          return
        }
        if (st.phase === 'go') {
          const ms = Math.max(1, Math.round(performance.now() - st.goAt))
          const bestMs = st.bestMs == null ? ms : Math.min(st.bestMs, ms)
          lightsStateRef.current = { phase: 'result', lit: 0, goAt: st.goAt, bestMs, ms }
          setExitCode(0)
          setLiveLines(buildLightsOutFrame({ phase: 'result', lit: 0, ms, bestMs }))
          appendLines(buildLightsOutFrame({ phase: 'result', lit: 0, ms, bestMs }))
          markEgg('lights')
          return
        }
        if (st.phase === 'result' || st.phase === 'jump') {
          clearAsyncShell()
          return
        }
      }
      if (e.key.toLowerCase() === 'r' && !query) {
        const st = lightsStateRef.current
        if (st.phase === 'result' || st.phase === 'jump') {
          e.preventDefault()
          startLightsOutGame()
          return
        }
      }
      if (e.key.toLowerCase() === 'q' && !query) {
        e.preventDefault()
        clearAsyncShell()
        appendLines([makeLine([{ text: '[STOP] Grid start test closed.', tone: 'muted' }], { noTranslate: true })])
        return
      }
    }

    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      e.preventDefault()
      if (liveMode !== 'shell') {
        clearAsyncShell()
        appendLines([makeLine([{ text: '^C', tone: 'amber' }], { noTranslate: true })])
        return
      }
      if (query) {
        echoCommand(`${query}^C`)
        setQuery('')
        setPicked(0)
      } else {
        appendLines([makeLine([{ text: '^C', tone: 'amber' }], { noTranslate: true })])
      }
      setExitCode(130)
      return
    }

    if (liveMode === 'metar' && e.key.toLowerCase() === 'r' && !query) {
      e.preventDefault()
      void pollMetarWatchFrame(true)
      return
    }

    if (liveMode !== 'shell' && e.key.toLowerCase() === 'q' && !query) {
      e.preventDefault()
      clearAsyncShell()
      appendLines([makeLine([{ text: '[STOP] Live feed closed.', tone: 'muted' }], { noTranslate: true })])
      return
    }

    if (e.key === 'Tab') {
      e.preventDefault()
      if (autocomplete.bestMatch) {
        setQuery(autocomplete.bestMatch)
        setPicked(0)
        setCaretAtEnd(true)
      } else if (filteredCommands[picked]) {
        setQuery(filteredCommands[picked].id)
        setPicked(0)
        setCaretAtEnd(true)
      }
      return
    }

    if (e.key === 'ArrowRight' && caretAtEnd && autocomplete.ghost && autocomplete.bestMatch) {
      e.preventDefault()
      setQuery(autocomplete.bestMatch)
      setPicked(0)
      return
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (hasActiveSuggestions && filteredCommands.length > 0) {
        e.preventDefault()
        setPicked(
          n =>
            (n + (e.key === 'ArrowDown' ? 1 : -1) + filteredCommands.length) %
            Math.max(1, filteredCommands.length),
        )
        return
      }
      if (cmdHistory.length > 0) {
        e.preventDefault()
        if (e.key === 'ArrowUp') {
          const nextIdx = historyIndex === -1 ? cmdHistory.length - 1 : Math.max(0, historyIndex - 1)
          if (historyIndex === -1) savedDraft.current = query
          setHistoryIndex(nextIdx)
          setQuery(cmdHistory[nextIdx])
          setCaretAtEnd(true)
        } else if (historyIndex !== -1) {
          const nextIdx = historyIndex + 1
          if (nextIdx >= cmdHistory.length) {
            setHistoryIndex(-1)
            setQuery(savedDraft.current)
          } else {
            setHistoryIndex(nextIdx)
            setQuery(cmdHistory[nextIdx])
          }
          setCaretAtEnd(true)
        }
      }
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      if (liveMode !== 'shell') {
        clearAsyncShell()
      }
      if (!query.trim()) {
        if (showAllCommands && filteredCommands[picked]) {
          executeCommandItem(filteredCommands[picked])
        } else {
          appendLines([
            makeLine(
              [
                { text: `${identity.label} `, tone: sessionAdmin ? 'amber' : 'cyan', bold: true },
                { text: `${cwd} `, tone: 'blue' },
                { text: identity.glyph, tone: exitCode === 0 ? 'green' : 'red', bold: true },
              ],
              { kind: 'cmd', noTranslate: true },
            ),
          ])
        }
        return
      }
      runRawInput(query)
    }
  }

  const renderTermLine = (line: TermLine, index: number) => {
    const cls = [
      'tower-log-line',
      line.kind === 'ascii' ? 'is-ascii' : '',
      line.kind === 'table' ? 'is-table' : '',
      line.kind === 'boot' ? 'is-boot' : '',
      line.kind === 'cmd' ? 'is-cmd' : '',
      line.kind === 'swatch' ? 'is-swatch' : '',
    ]
      .filter(Boolean)
      .join(' ')

    if (line.kind === 'swatch') {
      return (
        <div className={cls} data-i18n="off" key={line.id || index}>
          <span className="tower-swatch-pad">{line.spans[0]?.text ?? ''}</span>
          <span className="tower-swatches" aria-hidden="true">
            {ANSI_SWATCHES.map(tone => (
              <i key={tone} data-tone={tone} />
            ))}
          </span>
        </div>
      )
    }

    if (line.href) {
      return (
        <button
          type="button"
          className={`${cls} is-link`}
          data-i18n={line.noTranslate ? 'off' : undefined}
          key={line.id || index}
          onClick={() => {
            router.push(line.href!)
            close()
          }}
        >
          {line.spans.map((span, sIdx) => (
            <span
              key={sIdx}
              data-tone={span.tone || 'default'}
              data-bold={span.bold ? 'true' : undefined}
            >
              {span.text}
            </span>
          ))}
        </button>
      )
    }

    return (
      <div
        className={cls}
        data-i18n={line.noTranslate ? 'off' : undefined}
        key={line.id || index}
      >
        {line.spans.map((span, sIdx) => (
          <span
            key={sIdx}
            data-tone={span.tone || 'default'}
            data-bold={span.bold ? 'true' : undefined}
          >
            {span.text}
          </span>
        ))}
      </div>
    )
  }

  const showBlockCursor = caretAtEnd && !composing

  return (
    <Localized>
      <>
        <button className="tower-launch" onClick={show}>
          <i className="tower-launch-dot" aria-hidden="true" />
          TOWER CONTROL <kbd>⌘ / Ctrl K</kbd>
        </button>

        {minimized && !open && (
          <div className="tower-dock-pill" role="region" aria-label="Minimized terminal">
            <button
              type="button"
              className="tower-dock-restore"
              onClick={show}
              aria-label="@i18n:terminal.restore@"
            >
              <code data-i18n="off">&gt;_</code>
              <strong data-i18n="off" data-admin={sessionAdmin ? 'true' : undefined}>
                {identity.label}
              </strong>
              <span className="tower-dock-cwd" data-i18n="off">
                {cwd}
              </span>
              <span className="tower-dock-status">{"@i18n:terminal.minimizedLabel@"}</span>
            </button>
            <button
              type="button"
              className="tower-dock-close"
              onClick={() => {
                minimizedRef.current = false
                setMinimized(false)
                setMaximized(false)
                clearAsyncShell()
              }}
              aria-label="@i18n:ui.closeCommandPalette@"
              title="Close"
            >
              ×
            </button>
          </div>
        )}

        {pit && (
          <aside
            className="pit-stop-timing"
            data-closing={pit.closing}
            data-working={pit.elapsed >= 1.5 && pit.elapsed < 1.5 + pit.duration}
            aria-label="Pit stop timing"
          >
            <header>
              <b>51</b>
              <img src="/team-logos/ferrari-hq.svg" alt="Ferrari" width="22" height="26" />
              <strong>MERAK</strong>
              <button onClick={() => restorePit.current?.()} aria-label="@i18n:pit.closeTimer@">
                ×
              </button>
            </header>
            <div
              className="pit-readout"
              key={
                pit.elapsed < 1.5
                  ? 'entry'
                  : pit.elapsed < 1.5 + pit.duration
                    ? 'stop'
                    : 'exit'
              }
            >
              <span>
                {pit.elapsed < 1.5
                  ? 'IN PIT'
                  : pit.elapsed < 1.5 + pit.duration
                    ? 'STOP TIME'
                    : 'PIT EXIT'}
              </span>
              <b>
                {(pit.elapsed < 1.5
                  ? pit.elapsed
                  : Math.min(pit.duration, pit.elapsed - 1.5)
                ).toFixed(1)}
              </b>
            </div>
            <small>
              IN PIT <time>{pit.elapsed.toFixed(1)} s</time>
            </small>
          </aside>
        )}

        {toast && (
          <div className="cockpit-toast" role="status">
            {toast}
          </div>
        )}

        {telemetry && (
          <div className="fps-monitor">
            TELEMETRY{' '}
            <b title="@i18n:ui.browserRequestanimationframeRateNotActualGpuFrameRate@">
              {fps || '—'} Hz / rAF
            </b>
            <button onClick={() => toggleTelemetry(false)}>EXIT / T</button>
          </div>
        )}

        <dialog
          ref={dialog}
          className="tower-dialog"
          data-maximized={maximized ? 'true' : undefined}
          onCancel={e => {
            e.preventDefault()
            if (authFlow) {
              if (authFlow.step !== 'verifying') {
                setAuthFlow(null)
                setQuery('')
                setExitCode(130)
                appendLines([
                  makeLine([{ text: '[AUTH] Authentication cancelled.', tone: 'muted' }], {
                    noTranslate: true,
                  }),
                ])
              }
              return
            }
            if (showAllOverlay) {
              setShowAllCommands(false)
              return
            }
            close()
          }}
          onClose={() => {
            if (minimizingToDock.current) {
              minimizingToDock.current = false
              setOpen(false)
              return
            }
            clearAsyncShell()
            setOpen(false)
            minimizedRef.current = false
            setMinimized(false)
            setMaximized(false)
            if (closing.current) clearTimeout(closing.current)
            closing.current = null
            if (minimizing.current) clearTimeout(minimizing.current)
            minimizing.current = null
          }}
          onClick={e => {
            if (e.target === e.currentTarget) close()
          }}
        >
          <div className="tower-panel">
            <header
              className="tower-chrome"
              onDoubleClick={e => {
                if ((e.target as HTMLElement).closest('button')) return
                setMaximized(v => !v)
              }}
            >
              <div className="tower-leds">
                <button
                  type="button"
                  className="tower-led is-red"
                  onClick={close}
                  aria-label="@i18n:ui.closeCommandPalette@"
                  title={t('ui.closeCommandPalette')}
                >
                  <svg viewBox="0 0 8 8" aria-hidden="true">
                    <path
                      d="M2 2L6 6M6 2L2 6"
                      stroke="currentColor"
                      strokeWidth="1.25"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  className="tower-led is-amber"
                  onClick={minimize}
                  aria-label="@i18n:terminal.minimize@"
                  title={t('terminal.minimize')}
                >
                  <svg viewBox="0 0 8 8" aria-hidden="true">
                    <path
                      d="M1.75 4H6.25"
                      stroke="currentColor"
                      strokeWidth="1.25"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  className="tower-led is-green"
                  onClick={() => setMaximized(v => !v)}
                  aria-label={maximized ? '@i18n:terminal.restore@' : '@i18n:terminal.maximize@'}
                  title={maximized ? t('terminal.restore') : t('terminal.maximize')}
                >
                  <svg viewBox="0 0 8 8" aria-hidden="true">
                    {maximized ? (
                      <path
                        d="M1.5 4.2H4.2V1.5Z M6.5 3.8H3.8V6.5Z"
                        fill="currentColor"
                      />
                    ) : (
                      <path
                        d="M1.7 4.7V1.7H4.7Z M6.3 3.3V6.3H3.3Z"
                        fill="currentColor"
                      />
                    )}
                  </svg>
                </button>
              </div>

              <div className="tower-title" data-i18n="off">
                <span>TOWER CONTROL // {identity.label}</span>
                <small data-admin={sessionAdmin ? 'true' : undefined}>
                  {sessionAdmin ? 'ENGINEER' : 'PADDOCK · 51'}
                </small>
              </div>

              <div className="tower-chrome-right">
                <time className="tower-clock" data-i18n="off">
                  CST {clock}
                </time>
                <button type="button" onClick={close} aria-label="@i18n:ui.closeCommandPalette@">
                  ESC
                </button>
              </div>
            </header>

            <div className="tower-body">
              <div
                ref={transcript}
                className="tower-screen"
                role="log"
                aria-label={t('terminal.output')}
                onClick={() => {
                  if (!window.getSelection()?.toString()) input.current?.focus()
                }}
              >
                <div className="tower-history">
                  {lines.map((line, index) => renderTermLine(line, index))}

                  {spinner && (
                    <div className="tower-log-line tower-spinner" data-i18n="off">
                      <span data-tone="cyan" data-bold="true">
                        {BRAILLE_FRAMES[spinner.frame]}{' '}
                      </span>
                      <span data-tone="muted">{spinner.label}</span>
                    </div>
                  )}

                  {liveLines && (
                    <div className="tower-live-frame" data-i18n="off">
                      <div className="tower-live-bar">
                        <span data-tone="cyan" data-bold="true">
                          ●{' '}
                          {liveMode === 'watch'
                            ? 'LIVE TIMING FEED'
                            : liveMode === 'metar'
                              ? `METAR ${metarWatchStation} // AUTO 5M`
                              : liveMode === 'flyby'
                              ? 'HGH TOWER // FLYBY'
                              : liveMode === 'matrix'
                                ? 'AVIONICS BUS STREAM'
                                : liveMode === 'sl'
                                  ? 'STEAM LOCOMOTIVE // SL'
                                  : liveMode === 'mayday'
                                    ? '5525 BBS // MAYDAY LIVE TOUR'
                                    : liveMode === 'lights'
                                      ? 'FIVE-LIGHT START CHALLENGE'
                                      : 'PADDOCK RADAR SWEEP'}
                        </span>
                        <div className="tower-live-actions">
                          {liveMode === 'metar' && (
                            <button
                              type="button"
                              className="is-refresh"
                              onClick={e => {
                                e.stopPropagation()
                                void pollMetarWatchFrame(true)
                                input.current?.focus()
                              }}
                            >
                              REFRESH (R)
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation()
                              clearAsyncShell()
                              input.current?.focus()
                            }}
                          >
                            STOP (^C)
                          </button>
                        </div>
                      </div>
                      {liveLines.map((line, index) => renderTermLine(line, index))}
                    </div>
                  )}
                </div>

                <div
                  className="tower-prompt-row"
                  data-shake={shaking ? 'true' : undefined}
                  data-auth={authFlow ? 'true' : undefined}
                >
                  <label className="tower-prompt" htmlFor="tower-command" data-i18n="off">
                    {authFlow ? (
                      <>
                        <span data-tone="amber" data-bold="true">
                          auth@{SHELL_HOST}
                        </span>
                        <span data-tone="cyan">
                          {authFlow.step === 'method'
                            ? 'method[1/2]'
                            : authFlow.step === 'email'
                              ? 'email'
                              : authFlow.step === 'password'
                                ? `pw(${authFlow.email})`
                                : 'verifying'}
                        </span>
                        <span className="tower-prompt-arrow" data-tone="amber" data-bold="true">
                          :
                        </span>
                      </>
                    ) : (
                      <>
                        <span data-tone={sessionAdmin ? 'amber' : 'cyan'} data-bold="true">
                          {identity.label}
                        </span>
                        <span data-tone="blue">{cwd}</span>
                        {sessionAdmin && (
                          <span className="tower-prompt-pill" data-tone="amber">
                            ENGINEER
                          </span>
                        )}
                        {currentRaceStatus && (
                          <span className="tower-prompt-pill" data-tone={currentRaceStatus.tone}>
                            {currentRaceStatus.text}
                          </span>
                        )}
                        <span
                          className="tower-prompt-arrow"
                          data-tone={exitCode === 0 ? 'green' : 'red'}
                          data-bold="true"
                        >
                          {identity.glyph}
                        </span>
                      </>
                    )}
                  </label>

                  <div
                    className="tower-input-wrap"
                    data-empty={!query ? 'true' : undefined}
                    data-native-caret={!showBlockCursor ? 'true' : undefined}
                  >
                    <div className="tower-input-mirror" aria-hidden="true" data-i18n="off">
                      <span className="tower-typed">
                        {authFlow?.step === 'password' ? maskSecretInput(query) : query}
                      </span>
                      {showBlockCursor && (
                        <span className={`tower-block-cursor${inputFocused ? ' is-focused' : ''}`} />
                      )}
                      {autocomplete.ghost && <span className="tower-ghost">{autocomplete.ghost}</span>}
                    </div>
                    <input
                      id="tower-command"
                      type={authFlow?.step === 'password' ? 'password' : 'text'}
                      disabled={authFlow?.step === 'verifying'}
                      spellCheck={false}
                      autoComplete={
                        authFlow?.step === 'email'
                          ? 'username'
                          : authFlow?.step === 'password'
                            ? 'current-password'
                            : 'off'
                      }
                      autoCapitalize="off"
                      ref={input}
                      role="combobox"
                      aria-label="@i18n:ui.searchTowerCommands@"
                      aria-controls="tower-results"
                      aria-expanded={hasActiveSuggestions}
                      aria-activedescendant={
                        hasActiveSuggestions && filteredCommands[picked]
                          ? `tower-option-${picked}`
                          : undefined
                      }
                      value={query}
                      placeholder={
                        authFlow?.step === 'method'
                          ? t('terminal.authPlaceholderMethod')
                          : authFlow?.step === 'email'
                            ? t('terminal.authPlaceholderEmail')
                            : authFlow?.step === 'password'
                              ? t('terminal.authPlaceholderPassword')
                              : liveMode !== 'shell'
                                ? t('terminal.watchActive')
                                : t('terminal.placeholder')
                      }
                      onFocus={e => {
                        setInputFocused(true)
                        updateCaretPosition(e.currentTarget)
                      }}
                      onBlur={() => setInputFocused(false)}
                      onClick={e => updateCaretPosition(e.currentTarget)}
                      onKeyUp={e => updateCaretPosition(e.currentTarget)}
                      onSelect={e => updateCaretPosition(e.currentTarget)}
                      onCompositionStart={() => setComposing(true)}
                      onCompositionEnd={e => {
                        setComposing(false)
                        updateCaretPosition(e.currentTarget)
                      }}
                      onChange={e => {
                        const next = e.target.value
                        setQuery(next)
                        if (next.trim() && showAllCommands) setShowAllCommands(false)
                        setPicked(0)
                        setHistoryIndex(-1)
                        updateCaretPosition(e.currentTarget)
                      }}
                      onKeyDown={handleInputKeyDown}
                    />
                  </div>
                </div>
              </div>

              {showAllOverlay && (
                <div className="tower-all-drawer" data-i18n="off">
                  <div className="tower-all-header">
                    <span>COMMANDS ({filteredCommands.length}) · ↑↓ / CLICK TO RUN</span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllCommands(false)
                        input.current?.focus()
                      }}
                    >
                      HIDE (ESC)
                    </button>
                  </div>
                  <div
                    id="tower-results"
                    ref={listboxRef}
                    className="tower-all-list"
                    role="listbox"
                    aria-label="@i18n:ui.availableCommands@"
                  >
                    {filteredCommands.map((command, i) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={picked === i}
                        id={`tower-option-${i}`}
                        key={command.id}
                        onPointerMove={() => setPicked(i)}
                        onClick={() => executeCommandItem(command)}
                      >
                        <code>{command.id}</code>
                        <b>{command.label}</b>
                        <span>{command.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="tower-dock-bar" data-i18n="off">
              {authFlow ? (
                <>
                  {authFlow.step === 'method' && passkeySupported && (
                    <>
                      <button
                        type="button"
                        className="tower-chip"
                        onClick={() => {
                          handleAuthInput('1')
                          input.current?.focus()
                        }}
                      >
                        [1] Passkey
                      </button>
                      <button
                        type="button"
                        className="tower-chip"
                        onClick={() => {
                          handleAuthInput('2')
                          input.current?.focus()
                        }}
                      >
                        [2] Password
                      </button>
                    </>
                  )}
                  <span className="tower-dock-note">
                    {authFlow.step === 'verifying'
                      ? 'Verifying engineer credentials...'
                      : authFlow.step === 'password'
                        ? 'Password masked · excluded from shell history'
                        : authFlow.step === 'email'
                          ? 'Enter administrator email and press Enter'
                          : 'Choose auth method or type email directly'}
                  </span>
                  {authFlow.step !== 'verifying' && (
                    <button
                      type="button"
                      className="tower-dock-action"
                      onClick={() => {
                        setAuthFlow(null)
                        setQuery('')
                        setExitCode(130)
                        appendLines([
                          makeLine([{ text: '[AUTH] Authentication cancelled.', tone: 'muted' }], {
                            noTranslate: true,
                          }),
                        ])
                        input.current?.focus()
                      }}
                    >
                      CANCEL (^C)
                    </button>
                  )}
                </>
              ) : liveMode !== 'shell' ? (
                <>
                  <span className="tower-dock-note">
                    {liveMode === 'lights'
                      ? 'Wait for all 5 lights out, then press SPACE or ENTER'
                      : liveMode === 'metar'
                        ? `Live METAR ${metarWatchStation} (auto 5m) · press R to poll, Q or ^C to return`
                        : `Active feed: ${liveMode.toUpperCase()} · press Q or ^C to return`}
                  </span>
                  {liveMode === 'metar' && (
                    <button
                      type="button"
                      className="tower-dock-action"
                      onClick={() => {
                        void pollMetarWatchFrame(true)
                        input.current?.focus()
                      }}
                    >
                      REFRESH (R)
                    </button>
                  )}
                  <button
                    type="button"
                    className="tower-dock-action"
                    onClick={() => {
                      clearAsyncShell()
                      input.current?.focus()
                    }}
                  >
                    STOP (^C)
                  </button>
                </>
              ) : showInlineSuggestions ? (
                filteredCommands.length > 0 ? (
                  <div
                    id="tower-results"
                    ref={listboxRef}
                    className="tower-suggest-list"
                    role="listbox"
                    aria-label="@i18n:ui.availableCommands@"
                  >
                    {filteredCommands.map((command, i) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={picked === i}
                        id={`tower-option-${i}`}
                        key={command.id}
                        className="tower-suggest-chip"
                        onPointerMove={() => setPicked(i)}
                        onClick={() => executeCommandItem(command)}
                      >
                        <code>{command.id}</code>
                        <b>{command.label}</b>
                      </button>
                    ))}
                  </div>
                ) : autocomplete.bestMatch ? (
                  <>
                    <button
                      type="button"
                      className="tower-chip"
                      onClick={() => {
                        setQuery(autocomplete.bestMatch!)
                        setPicked(0)
                        setCaretAtEnd(true)
                        input.current?.focus()
                      }}
                    >
                      TAB → {autocomplete.bestMatch}
                    </button>
                    <span className="tower-dock-note">Press Tab / → to complete, Enter to run</span>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="tower-chip"
                      onClick={() => {
                        runRawInput(`search ${query.trim()}`)
                        input.current?.focus()
                      }}
                    >
                      SEARCH SITE → &quot;{query.trim()}&quot;
                    </button>
                    <span className="tower-dock-note">
                      Press Enter to execute · type &apos;help&apos; for command index
                    </span>
                  </>
                )
              ) : (
                <>
                  {[...QUICK_CHIP_IDS, sessionAdmin ? 'sudo stats' : 'login'].map(id => {
                    const cmd = allCommands.find(c => c.id === id)
                    if (!cmd) return null
                    return (
                      <button
                        type="button"
                        key={id}
                        className="tower-chip"
                        onClick={() => executeCommandItem(cmd)}
                      >
                        {id}
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    className="tower-chip is-all"
                    onClick={() => {
                      setShowAllCommands(v => !v)
                      setPicked(0)
                      input.current?.focus()
                    }}
                  >
                    {showAllOverlay ? 'HIDE' : `ALL (${allCommands.length})`}
                  </button>
                </>
              )}
            </div>

            <footer className="tower-statusbar">
              <div className="tower-status-pills" data-i18n="off">
                <span className="tower-mode-pill" data-mode={authFlow ? 'auth' : liveMode}>
                  {authFlow ? 'AUTH' : liveMode.toUpperCase()}
                </span>
                <span className="tower-cwd-pill">{cwd}</span>
                <span className="tower-exit-pill" data-err={exitCode !== 0 ? 'true' : undefined}>
                  EXIT {exitCode}
                </span>
                {discoveredEggs.size > 0 && (
                  <span className="tower-cwd-pill">
                    EGGS {discoveredEggs.size}/{EASTER_EGG_IDS.length}
                  </span>
                )}
              </div>
              <span className="tower-status-hint">
                {authFlow
                  ? '@i18n:terminal.statusHintAuth@'
                  : liveMode === 'lights'
                    ? '@i18n:terminal.statusHintLights@'
                    : liveMode !== 'shell'
                      ? '@i18n:terminal.watchActive@'
                      : '@i18n:terminal.statusHint@'}
              </span>
            </footer>
          </div>
        </dialog>
      </>
    </Localized>
  )
}
