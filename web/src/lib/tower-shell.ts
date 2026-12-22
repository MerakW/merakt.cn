import {
  DEFAULT_WEATHER_STATION,
  type AviationWeatherPayload,
  type FlightCategory,
} from './aviation-weather'
import { formatLap, padCells, type PitState, type TowerBox, type Tyre } from './pit-lane'
import { RACE_LAPS, raceClock, type RaceView, type Standing } from './pit-race'

export type TermTone =
  | 'default'
  | 'muted'
  | 'dim'
  | 'cyan'
  | 'blue'
  | 'green'
  | 'amber'
  | 'purple'
  | 'red'
  | 'tyre-S'
  | 'tyre-M'
  | 'tyre-H'
  | 'tyre-I'
  | 'tyre-W'

export type TermSpan = {
  text: string
  tone?: TermTone
  bold?: boolean
}

export type TermLine = {
  id: string
  spans: TermSpan[]
  kind?: 'ascii' | 'boot' | 'cmd' | 'table' | 'default' | 'swatch'
  noTranslate?: boolean
  href?: string
}

export const SHELL_HOST = 'paddock'

export type TowerAdminStats = {
  posts: number
  albums: number
  media: number
  flights: number
  pendingCheckins: number
}

export const SUDO_SUBCOMMANDS = [
  'admin',
  'maintenance',
  'import',
  'friday',
  'post',
  'security',
  'pit-wall',
  'stats',
  'logout',
  'help',
] as const

export type TerminalAuthFlow =
  | null
  | {
      step: 'method' | 'email' | 'password' | 'verifying'
      email?: string
      pendingSudo?: string
    }

const EMAIL_INPUT_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidEmailInput(raw: string): boolean {
  return EMAIL_INPUT_PATTERN.test(raw.trim())
}

export function maskSecretInput(value: string): string {
  return '•'.repeat(value.length)
}

export function parseAuthMethodChoice(
  raw: string,
): { kind: 'passkey' } | { kind: 'password' } | { kind: 'email'; email: string } | { kind: 'invalid' } {
  const trimmed = raw.trim()
  const lower = trimmed.toLowerCase()
  if (!lower || lower === '1' || lower === 'p' || lower === 'passkey' || lower === 'webauthn') {
    return { kind: 'passkey' }
  }
  if (lower === '2' || lower === 'w' || lower === 'password' || lower === 'email') {
    return { kind: 'password' }
  }
  if (trimmed.includes('@') && isValidEmailInput(trimmed)) {
    return { kind: 'email', email: trimmed }
  }
  return { kind: 'invalid' }
}

export function buildAuthBannerLines(passkeySupported: boolean, pendingSudo?: string): TermLine[] {
  const lines: TermLine[] = [
    makeLine(
      [
        { text: 'RACE CONTROL // ENGINEER CLEARANCE', tone: 'amber', bold: true },
        ...(pendingSudo ? [{ text: ` (pending: sudo ${pendingSudo})`, tone: 'cyan' as const }] : []),
      ],
      { noTranslate: true },
    ),
  ]

  if (passkeySupported) {
    lines.push(
      makeLine(
        [
          { text: '  [1] ', tone: 'green', bold: true },
          { text: 'Passkey (WebAuthn / Touch ID / Face ID) ', tone: 'default' },
          { text: '[default: Enter]', tone: 'cyan' },
        ],
        { noTranslate: true },
      ),
      makeLine(
        [
          { text: '  [2] ', tone: 'cyan', bold: true },
          { text: 'Email + Password ', tone: 'default' },
          { text: '(or type email directly)', tone: 'muted' },
        ],
        { noTranslate: true },
      ),
      makeLine(
        [{ text: '  Select 1/2 or press ^C / ESC to cancel.', tone: 'dim' }],
        { noTranslate: true },
      ),
    )
  } else {
    lines.push(
      makeLine(
        [
          { text: '[AUTH] ', tone: 'cyan', bold: true },
          { text: 'Passkey unavailable in this context. Enter administrator email (^C to cancel):', tone: 'default' },
        ],
        { noTranslate: true },
      ),
    )
  }

  return lines
}

export function shellIdentity(isAdmin: boolean) {
  return isAdmin
    ? {
        user: 'merak',
        host: SHELL_HOST,
        label: `merak@${SHELL_HOST}`,
        homeDir: '/home/merak',
        glyph: '#',
      }
    : {
        user: 'guest',
        host: SHELL_HOST,
        label: `guest@${SHELL_HOST}`,
        homeDir: '/home/guest',
        glyph: '❯',
      }
}

export type TowerSiteMeta = {
  flightCount?: number
  commit?: string
  latestRoute?: string
  latestFlightNumber?: string
  latestNote?: { text: string; date: string }
  environment?: 'production' | 'beta' | 'local'
  deployedAt?: string
  userName?: string
}

export type ParsedCommand = {
  cmd: string
  args: string[]
  rest: string
  raw: string
}

let lineSeq = 0
export function nextLineId(prefix = 'ln'): string {
  lineSeq += 1
  return `${prefix}-${lineSeq}`
}

export function makeLine(
  spans: TermSpan[],
  options: Omit<TermLine, 'id' | 'spans'> = {},
): TermLine {
  return { id: nextLineId(options.kind ?? 'ln'), spans, ...options }
}

export const BOOT_ART_ROWS: { spans: TermSpan[] }[] = [
  {
    spans: [
      { text: '       /\\       ', tone: 'amber', bold: true },
      { text: '   __  ___  ____  ___    ___     __ __', tone: 'cyan', bold: true },
    ],
  },
  {
    spans: [
      { text: '      /::\\      ', tone: 'amber', bold: true },
      { text: '  /  |/  / / __/ / _ \\  / _ |   / //_/', tone: 'cyan', bold: true },
    ],
  },
  {
    spans: [
      { text: ' __  ', tone: 'blue', bold: true },
      { text: '/::::\\', tone: 'amber', bold: true },
      { text: '  __ ', tone: 'blue', bold: true },
      { text: ' / /|_/ / / _/  / , _/ / __ |  / ,<   ', tone: 'default', bold: true },
    ],
  },
  {
    spans: [
      { text: ' \\:\\ ', tone: 'blue', bold: true },
      { text: '\\::::/', tone: 'amber', bold: true },
      { text: ' /:/ ', tone: 'blue', bold: true },
      { text: '/_/  /_/ /___/ /_/|_| /_/ |_| /_/|_|  ', tone: 'default', bold: true },
    ],
  },
  {
    spans: [
      { text: '  \\:\\ ', tone: 'blue' },
      { text: '\\::/', tone: 'amber' },
      { text: ' /:/  ', tone: 'blue' },
      { text: '--------------------------------------', tone: 'dim' },
    ],
  },
  {
    spans: [
      { text: '   \\_\\ ', tone: 'blue' },
      { text: '\\/', tone: 'amber' },
      { text: ' /_/   ', tone: 'blue' },
      { text: 'MERAKT.CN  //  DIGITAL PADDOCK  /  ', tone: 'muted' },
      { text: '#51', tone: 'amber', bold: true },
    ],
  },
]

export const BOOT_ART: string[] = BOOT_ART_ROWS.map(row =>
  row.spans.map(span => span.text).join(''),
)

export function buildBootLines(now = Date.now(), isAdmin = false): TermLine[] {
  const raceId = String(raceClock(now).raceId % 1000).padStart(3, '0')
  const identity = shellIdentity(isAdmin)
  const artLines: TermLine[] = BOOT_ART_ROWS.map(row =>
    makeLine(row.spans, {
      kind: 'ascii',
      noTranslate: true,
    }),
  )

  const checks: TermLine[] = [
    makeLine(
      [
        { text: '[0.04s] ', tone: 'dim' },
        { text: 'OK  ', tone: 'green', bold: true },
        { text: 'PADDOCK UPLINK ......... ', tone: 'muted' },
        { text: '118.200 MHz', tone: 'cyan' },
      ],
      { kind: 'boot', noTranslate: true },
    ),
    makeLine(
      [
        { text: '[0.12s] ', tone: 'dim' },
        { text: 'OK  ', tone: 'green', bold: true },
        { text: 'FRIENDS GP TIMING ...... ', tone: 'muted' },
        { text: `R${raceId} · LIVE`, tone: 'amber' },
      ],
      { kind: 'boot', noTranslate: true },
    ),
    isAdmin
      ? makeLine(
          [
            { text: '[0.21s] ', tone: 'dim' },
            { text: 'OK  ', tone: 'green', bold: true },
            { text: 'ENGINEER ACCESS ........ ', tone: 'amber', bold: true },
            { text: `${identity.label} · sudo ready`, tone: 'amber' },
          ],
          { kind: 'boot', noTranslate: true },
        )
      : makeLine(
          [
            { text: '[0.21s] ', tone: 'dim' },
            { text: 'OK  ', tone: 'green', bold: true },
            { text: 'SESSION READY .......... ', tone: 'muted' },
            { text: `${identity.label} · type 'help'`, tone: 'default' },
          ],
          { kind: 'boot', noTranslate: true },
        ),
  ]

  return [...artLines, ...checks]
}

export type VirtualDir = {
  name: string
  route: string
  note: string
}

export const VIRTUAL_DIRS: VirtualDir[] = [
  { name: 'flights', route: '/flights', note: 'logbook & route atlas' },
  { name: 'fursuitfriday', route: '/fursuitfriday', note: 'friday photo deck' },
  { name: 'blog', route: '/blog', note: 'paddock journal' },
  { name: 'visitors', route: '/visitors', note: 'boarding pass & guestbook' },
  { name: 'pit-lane', route: '/pit-lane', note: 'friends gp & garages' },
  { name: 'pit-wall', route: '/pit-wall', note: 'telemetry & lights out' },
  { name: 'merak', route: '/merak', note: 'pilot profile' },
]

export const PUBLIC_VIRTUAL_FILES = [
  'README.md',
  'flight-log.json',
  'merak.profile',
  'frequency.conf',
] as const

export const HIDDEN_VIRTUAL_FILES = ['.secret', '.pitwall-memo', '.env'] as const

export const VIRTUAL_FILES = [...PUBLIC_VIRTUAL_FILES, ...HIDDEN_VIRTUAL_FILES] as const

const ROUTE_TO_DIR = new Map(VIRTUAL_DIRS.map(dir => [dir.route, dir.name]))

export function routeToCwd(pathname: string): string {
  if (!pathname || pathname === '/') return '~'
  const clean = pathname.replace(/\/+$/, '') || '/'
  if (clean === '/') return '~'
  const known = ROUTE_TO_DIR.get(clean)
  if (known) return `~/${known}`
  return `~${clean}`
}

export function parseCommandLine(raw: string): ParsedCommand {
  const trimmed = raw.trim()
  if (!trimmed) return { cmd: '', args: [], rest: '', raw }
  const parts = trimmed.split(/\s+/)
  const cmd = parts[0].toLowerCase()
  const args = parts.slice(1)
  const rest = trimmed.slice(parts[0].length).trim()
  return { cmd, args, rest, raw }
}

export function resolveCdPath(target: string, currentPath: string): string | null {
  const cleaned = target.trim()
  if (!cleaned || cleaned === '~' || cleaned === '/' || cleaned === '~/') return '/'
  if (cleaned === '.' || cleaned === './') return currentPath || '/'
  if (cleaned === '..' || cleaned === '../') {
    const base = (currentPath || '/').replace(/\/+$/, '')
    if (!base || base === '/') return '/'
    const parent = base.slice(0, base.lastIndexOf('/'))
    return parent || '/'
  }

  let candidate = cleaned
  if (candidate.startsWith('~/')) candidate = candidate.slice(2)
  else if (candidate.startsWith('/')) candidate = candidate.slice(1)
  else if (candidate.startsWith('./')) candidate = candidate.slice(2)
  candidate = candidate.replace(/\/+$/, '').toLowerCase()

  const match = VIRTUAL_DIRS.find(dir => dir.name === candidate)
  return match ? match.route : null
}

function tyreTone(tyre: Tyre): TermTone {
  return `tyre-${tyre}` as TermTone
}

function statusMeta(row: Standing): { text: string; tone: TermTone; bold?: boolean } {
  if (row.retired) return { text: 'RED FLAG · DNF', tone: 'red', bold: true }
  if (row.inPit) return { text: `IN PIT -> ${row.pitTo}`, tone: 'amber', bold: true }
  if (row.finished) return { text: 'FINISHED', tone: 'green' }
  if (row.state === 'wet') return { text: 'WET · MAINT', tone: 'blue' }
  if (row.state === 'inter') return { text: 'INTER · UNSTABLE', tone: 'amber' }
  if (row.overtake) return { text: 'ON TRACK · OT', tone: 'cyan', bold: true }
  return { text: 'ON TRACK', tone: 'muted' }
}

function trackTone(track: RaceView['track']): TermTone {
  if (track === 'wet') return 'blue'
  if (track === 'damp') return 'amber'
  return 'green'
}

export function formatColoredRaceTable(
  view: RaceView,
  names: Record<string, string>,
): TermLine[] {
  const raceLabel = `FRIENDS GP R${String(view.raceId % 1000).padStart(3, '0')}`
  const headerSpans: TermSpan[] = [{ text: `${raceLabel} · `, tone: 'cyan', bold: true }]

  if (view.phase === 'formation') {
    headerSpans.push({ text: 'FORMATION LAP · SAFETY CAR', tone: 'amber', bold: true })
  } else if (view.phase === 'lights') {
    headerSpans.push({
      text: `LIGHTS ${'●'.repeat(view.lights)}${'○'.repeat(5 - view.lights)}`,
      tone: 'red',
      bold: true,
    })
  } else if (view.phase === 'chequered') {
    headerSpans.push({
      text: `CHEQUERED FLAG · WINNER ${view.winner ?? '--'}`,
      tone: 'green',
      bold: true,
    })
  } else {
    headerSpans.push({ text: `LAP ${view.lap}/${RACE_LAPS} · `, tone: 'default' })
    headerSpans.push({
      text: `TRACK ${view.track.toUpperCase()}`,
      tone: trackTone(view.track),
      bold: true,
    })
    if (view.safetyCar) {
      headerSpans.push({
        text: view.safetyCar === 'in' ? ' · SC IN THIS LAP' : ' · SAFETY CAR',
        tone: 'amber',
        bold: true,
      })
    }
  }

  if (view.fastest) {
    headerSpans.push({
      text: ` · FASTEST ${view.fastest.tla} ${formatLap(view.fastest.ms)}`,
      tone: 'purple',
      bold: true,
    })
  }

  const columnsLine = makeLine(
    [
      {
        text: `${'POS'.padStart(3)}  TLA  ${padCells('TEAM', 22)}  TYRE  ${'LAST LAP'.padEnd(10)}  ${'INTERVAL'.padEnd(9)}  STATUS`,
        tone: 'dim',
      },
    ],
    { kind: 'table', noTranslate: true },
  )

  const rows = view.standings.map(row => {
    const isFastest = Boolean(view.fastest && view.fastest.tla === row.tla)
    const isLeader = row.position === 1
    const st = statusMeta(row)
    const posStr = String(row.position ?? '--').padStart(3)
    const teamStr = padCells(names[row.tla] || row.tla, 22)
    const lapStr = formatLap(row.lastLap).padEnd(10)
    const gapStr = row.interval.padEnd(9)

    return makeLine(
      [
        { text: `${posStr}  `, tone: isLeader ? 'amber' : 'muted', bold: isLeader },
        { text: `${row.tla}  `, tone: row.retired ? 'dim' : 'cyan', bold: !row.retired },
        { text: `${teamStr}  `, tone: row.retired ? 'dim' : 'default' },
        { text: row.tyre, tone: tyreTone(row.tyre), bold: true },
        { text: '     ', tone: 'dim' },
        {
          text: `${lapStr}  `,
          tone: isFastest ? 'purple' : row.retired ? 'dim' : 'default',
          bold: isFastest,
        },
        { text: `${gapStr}  `, tone: isLeader ? 'green' : 'muted' },
        { text: st.text, tone: st.tone, bold: st.bold },
      ],
      { kind: 'table', noTranslate: true },
    )
  })

  return [makeLine(headerSpans, { kind: 'table', noTranslate: true }), columnsLine, ...rows]
}

export function buildNeofetchLines(ctx: {
  meta: TowerSiteMeta
  raceView: RaceView
  cwd: string
  themeLabel: string
  isAdmin?: boolean
}): TermLine[] {
  const isAdmin = Boolean(ctx.isAdmin)
  const identity = shellIdentity(isAdmin)
  const raceId = `R${String(ctx.raceView.raceId % 1000).padStart(3, '0')}`
  const flightSummary = ctx.meta.flightCount
    ? `${ctx.meta.flightCount} logged${ctx.meta.latestFlightNumber ? ` · ${ctx.meta.latestFlightNumber}` : ''}${ctx.meta.latestRoute ? ` (${ctx.meta.latestRoute})` : ''}`
    : ctx.meta.latestFlightNumber || 'logbook ready'

  const rightRows: TermSpan[][] = [
    [
      { text: identity.user, tone: isAdmin ? 'amber' : 'cyan', bold: true },
      { text: '@', tone: 'dim' },
      { text: `${SHELL_HOST}.merakt.cn`, tone: isAdmin ? 'cyan' : 'blue', bold: true },
    ],
    [{ text: '--------------------------------', tone: 'dim' }],
    [
      { text: 'Host     ', tone: 'cyan' },
      { text: `${SHELL_HOST}.merakt.cn (30N 120E)`, tone: 'default' },
    ],
    [
      { text: 'Access   ', tone: 'cyan' },
      isAdmin
        ? { text: 'ENGINEER (authenticated)', tone: 'amber', bold: true }
        : { text: 'OBSERVER (guest)', tone: 'muted' },
    ],
    [
      { text: 'Team     ', tone: 'cyan' },
      { text: 'Scuderia Ferrari #51', tone: 'red', bold: true },
    ],
    [
      { text: 'Flights  ', tone: 'cyan' },
      { text: flightSummary, tone: 'default' },
    ],
    [
      { text: 'GP Feed  ', tone: 'cyan' },
      {
        text: `${raceId} · ${ctx.raceView.track.toUpperCase()} · LAP ${ctx.raceView.lap}/${RACE_LAPS}`,
        tone: 'amber',
      },
    ],
    [
      { text: 'Shell    ', tone: 'cyan' },
      { text: `merak-sh 2.5 (${ctx.themeLabel})`, tone: 'green' },
    ],
    [
      { text: 'Build    ', tone: 'cyan' },
      {
        text: `${(ctx.meta.environment || 'production').toUpperCase()} · ${ctx.meta.commit || 'LOCAL'} · cwd ${ctx.cwd}`,
        tone: 'muted',
      },
    ],
  ]

  const leftRows: TermSpan[][] = [
    [{ text: '       /\\         ', tone: 'amber', bold: true }],
    [{ text: '      /::\\        ', tone: 'amber', bold: true }],
    [
      { text: ' __  ', tone: 'blue', bold: true },
      { text: '/::::\\', tone: 'amber', bold: true },
      { text: '  __   ', tone: 'blue', bold: true },
    ],
    [
      { text: ' \\:\\ ', tone: 'blue', bold: true },
      { text: '\\::::/', tone: 'amber', bold: true },
      { text: ' /:/   ', tone: 'blue', bold: true },
    ],
    [
      { text: '  \\:\\ ', tone: 'blue' },
      { text: '\\::/', tone: 'amber' },
      { text: ' /:/    ', tone: 'blue' },
    ],
    [
      { text: '   \\_\\ ', tone: 'blue' },
      { text: '\\/', tone: 'amber' },
      { text: ' /_/     ', tone: 'blue' },
    ],
    [{ text: '                  ', tone: 'dim' }],
    [{ text: '                  ', tone: 'dim' }],
    [{ text: '                  ', tone: 'dim' }],
  ]

  const lines = rightRows.map((right, index) =>
    makeLine([...leftRows[index], ...right], {
      kind: 'ascii',
      noTranslate: true,
    }),
  )

  lines.push(
    makeLine([{ text: '                  ', tone: 'dim' }, { text: 'PALETTE', tone: 'dim' }], {
      kind: 'swatch',
      noTranslate: true,
    }),
  )
  return lines
}

export function buildMetarLines(
  view: RaceView,
  now = Date.now(),
  station = 'ZSHC',
): TermLine[] {
  const dt = new Date(now)
  const day = String(dt.getUTCDate()).padStart(2, '0')
  const hour = String(dt.getUTCHours()).padStart(2, '0')
  const min = String(dt.getUTCMinutes()).padStart(2, '0')
  const windDir = String(((Math.round(view.weather.heading / 10) * 10) % 360) || 360).padStart(
    3,
    '0',
  )
  const windSpeed = view.track === 'wet' ? '14G22' : view.track === 'damp' ? '09' : '06'
  const wx =
    view.track === 'wet'
      ? '4500 +RA BKN012 OVC024'
      : view.track === 'damp'
        ? '8000 -RA FEW020 BKN035'
        : 'CAVOK'
  const temp = view.track === 'wet' ? '14/13' : view.track === 'damp' ? '17/14' : '21/11'
  const qnh = view.track === 'wet' ? 'Q1006' : view.track === 'damp' ? 'Q1011' : 'Q1016'

  return [
    makeLine(
      [
        { text: 'METAR ', tone: 'cyan', bold: true },
        { text: `${station} `, tone: 'blue', bold: true },
        { text: `${day}${hour}${min}Z `, tone: 'amber' },
        { text: `${windDir}${windSpeed}KT `, tone: 'default' },
        { text: `${wx} `, tone: trackTone(view.track), bold: true },
        { text: `${temp} `, tone: 'default' },
        { text: `${qnh} NOSIG`, tone: 'green' },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(
      [
        { text: 'ATIS  ', tone: 'muted' },
        {
          text: `Hangzhou Xiaoshan · RWY 06/24 · Track ${view.track.toUpperCase()} · Friends GP R${String(view.raceId % 1000).padStart(3, '0')}`,
          tone: 'muted',
        },
      ],
      { kind: 'default', noTranslate: true },
    ),
  ]
}

function categoryTone(category?: FlightCategory): TermTone {
  switch (category) {
    case 'VFR':
      return 'green'
    case 'MVFR':
      return 'blue'
    case 'IFR':
      return 'red'
    case 'LIFR':
      return 'purple'
    default:
      return 'muted'
  }
}

export function buildLiveMetarLines(
  payload: AviationWeatherPayload,
  options: { watch?: boolean; includeTaf?: boolean; now?: number } = {},
): TermLine[] {
  const station = payload.station || DEFAULT_WEATHER_STATION
  if (payload.offline || !payload.metarRaw) {
    return [
      makeLine(
        [
          { text: `METAR ${station} `, tone: 'cyan', bold: true },
          { text: payload.offline ? '[OFFLINE]' : '[UNAVAILABLE]', tone: 'amber', bold: true },
          { text: ` ${payload.error ?? 'No live METAR returned.'}`, tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    ]
  }

  const summary = payload.metarSummary
  const cat = summary?.flightCategory ?? 'UNKNOWN'
  const statusTag = options.watch ? 'AUTO 5M' : payload.cached ? 'CACHED' : 'LIVE'
  const statusTone: TermTone = options.watch ? 'amber' : payload.cached ? 'cyan' : 'green'

  const lines: TermLine[] = [
    makeLine(
      [
        { text: 'METAR ', tone: 'cyan', bold: true },
        { text: `${station} `, tone: 'blue', bold: true },
        ...(summary?.observedAt ? [{ text: `${summary.observedAt} `, tone: 'amber' as TermTone }] : []),
        { text: `[${cat}] `, tone: categoryTone(cat), bold: true },
        { text: `[${statusTag}]`, tone: statusTone },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(
      [
        { text: '  RAW    ', tone: 'muted' },
        { text: payload.metarRaw, tone: 'default', bold: true },
      ],
      { noTranslate: true },
    ),
  ]

  if (summary) {
    const decodeParts = [
      summary.wind ? `Wind ${summary.wind}` : null,
      summary.visibility ? `Vis ${summary.visibility}` : null,
      summary.weather ? `Wx ${summary.weather}` : null,
      summary.clouds ? `Cld ${summary.clouds}` : null,
      summary.tempC !== null && summary.tempC !== undefined && summary.dewpointC !== null && summary.dewpointC !== undefined
        ? `Temp ${summary.tempC}/${summary.dewpointC}°C`
        : null,
      summary.qnh ?? null,
    ].filter(Boolean)

    if (decodeParts.length > 0) {
      lines.push(
        makeLine(
          [
            { text: '  DECODE ', tone: 'muted' },
            { text: decodeParts.join(' · '), tone: 'cyan' },
          ],
          { noTranslate: true },
        ),
      )
    }
  }

  if (options.includeTaf) {
    if (payload.tafRaw) {
      const tafRows = payload.tafRaw
        .split(/\r?\n/)
        .map(r => r.trim())
        .filter(Boolean)
      tafRows.forEach((row, idx) => {
        lines.push(
          makeLine(
            [
              { text: idx === 0 ? '  TAF    ' : '         ', tone: 'amber', bold: idx === 0 },
              { text: row, tone: 'default' },
            ],
            { noTranslate: true },
          ),
        )
      })
    } else {
      lines.push(
        makeLine(
          [
            { text: '  TAF    ', tone: 'amber', bold: true },
            { text: 'No active TAF bulletin available for this station.', tone: 'muted' },
          ],
          { noTranslate: true },
        ),
      )
    }
  }

  const syncStamp = new Date(options.now ?? Date.parse(payload.fetchedAt)).toISOString().slice(11, 19)
  lines.push(
    makeLine(
      [
        { text: '  FEED   ', tone: 'muted' },
        {
          text: options.watch
            ? `Synced ${syncStamp}Z (${payload.source}) · Auto-refresh 5m · Press R to poll, Q/^C to stop`
            : `${payload.source} · synced ${syncStamp}Z · try: atis ${station} | metar ${station} --watch`,
          tone: 'dim',
        },
      ],
      { noTranslate: true },
    ),
  )

  return lines
}

export function buildAtisLines(payload: AviationWeatherPayload): TermLine[] {
  const station = payload.station || DEFAULT_WEATHER_STATION
  const atis = payload.atis
  if (payload.offline || !atis) {
    return [
      makeLine(
        [
          { text: `ATIS ${station} `, tone: 'cyan', bold: true },
          { text: payload.offline ? '[OFFLINE]' : '[UNAVAILABLE]', tone: 'amber', bold: true },
          { text: ` ${payload.error ?? 'No ATIS broadcast available.'}`, tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    ]
  }

  const lines: TermLine[] = [
    makeLine(
      [
        { text: 'ATIS  ', tone: 'cyan', bold: true },
        { text: `${station} `, tone: 'blue', bold: true },
        ...(atis.infoCode ? [{ text: `INFO ${atis.infoCode} `, tone: 'amber' as TermTone, bold: true }] : []),
        {
          text: `[${atis.label}]`,
          tone: atis.source === 'faa-datis' ? 'green' : 'cyan',
          bold: true,
        },
      ],
      { kind: 'table', noTranslate: true },
    ),
  ]

  if (atis.frequency || atis.runways) {
    const ctrlParts = [
      atis.frequency ? `Freq ${atis.frequency}` : null,
      atis.runways ? `Active RWY ${atis.runways}` : null,
    ].filter(Boolean)
    lines.push(
      makeLine(
        [
          { text: '  CTRL   ', tone: 'muted' },
          { text: ctrlParts.join(' · '), tone: 'green' },
        ],
        { noTranslate: true },
      ),
    )
  }

  if (atis.arr && atis.dep) {
    lines.push(
      makeLine(
        [
          { text: '  ARR    ', tone: 'muted' },
          { text: atis.arr, tone: 'default' },
        ],
        { noTranslate: true },
      ),
      makeLine(
        [
          { text: '  DEP    ', tone: 'muted' },
          { text: atis.dep, tone: 'default' },
        ],
        { noTranslate: true },
      ),
    )
  } else {
    lines.push(
      makeLine(
        [
          { text: '  VOICE  ', tone: 'muted' },
          { text: atis.text, tone: 'default' },
        ],
        { noTranslate: true },
      ),
    )
  }

  if (payload.metarRaw) {
    lines.push(
      makeLine(
        [
          { text: '  METAR  ', tone: 'dim' },
          { text: payload.metarRaw, tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    )
  }

  return lines
}

const PUBLIC_FILE_NOTES: Record<(typeof PUBLIC_VIRTUAL_FILES)[number], { tone: TermTone; note: string }> = {
  'README.md': { tone: 'default', note: 'paddock overview & quickstart' },
  'flight-log.json': { tone: 'cyan', note: 'public logbook snapshot' },
  'merak.profile': { tone: 'amber', note: 'pilot & driver personnel card' },
  'frequency.conf': { tone: 'green', note: 'tower & pit lane radio table' },
}

const HIDDEN_FILE_NOTES: Record<(typeof HIDDEN_VIRTUAL_FILES)[number], { tone: TermTone; note: string }> = {
  '.secret': { tone: 'purple', note: 'classified paddock memo' },
  '.pitwall-memo': { tone: 'amber', note: 'engineer telemetry checklist' },
  '.env': { tone: 'red', note: 'scrutineering environment seal' },
}

export function buildLsLines(showAll: boolean): TermLine[] {
  const lines: TermLine[] = []
  for (const dir of VIRTUAL_DIRS) {
    lines.push(
      makeLine(
        [
          { text: 'drwxr-xr-x  ', tone: 'dim' },
          { text: `${dir.name}/`.padEnd(17), tone: 'blue', bold: true },
          { text: dir.note, tone: 'muted' },
        ],
        { kind: 'table', noTranslate: true },
      ),
    )
  }
  for (const file of PUBLIC_VIRTUAL_FILES) {
    const meta = PUBLIC_FILE_NOTES[file]
    lines.push(
      makeLine(
        [
          { text: '-rw-r--r--  ', tone: 'dim' },
          { text: file.padEnd(17), tone: meta.tone },
          { text: meta.note, tone: 'muted' },
        ],
        { kind: 'table', noTranslate: true },
      ),
    )
  }
  if (showAll) {
    for (const file of HIDDEN_VIRTUAL_FILES) {
      const meta = HIDDEN_FILE_NOTES[file]
      lines.push(
        makeLine(
          [
            { text: '-rw-------  ', tone: 'dim' },
            { text: file.padEnd(17), tone: meta.tone },
            { text: meta.note, tone: 'dim' },
          ],
          { kind: 'table', noTranslate: true },
        ),
      )
    }
  }
  return lines
}

export function buildCatLines(
  file: string,
  meta: TowerSiteMeta,
  pitLane: TowerBox[] = [],
): TermLine[] | null {
  const normalized = file.trim().replace(/^\.\//, '')
  if (!normalized) return null
  if (normalized === 'README.md') {
    return [
      makeLine([{ text: '# MERAK // DIGITAL PADDOCK', tone: 'cyan', bold: true }], {
        noTranslate: true,
      }),
      makeLine(
        [{ text: 'Aviation logbook, Fursuit Friday archive, journal & Friends GP.', tone: 'default' }],
        { noTranslate: true },
      ),
      makeLine(
        [
          {
            text: "Tip: use 'cd <dir>', 'tree', 'man <cmd>', or 'login' for engineer clearance.",
            tone: 'muted',
          },
        ],
        { noTranslate: true },
      ),
    ]
  }
  if (normalized === 'flight-log.json') {
    const payload = JSON.stringify(
      {
        base: 'HGH',
        completedFlights: meta.flightCount ?? 0,
        latestFlight: meta.latestFlightNumber ?? null,
        latestRoute: meta.latestRoute ?? null,
        environment: meta.environment ?? 'production',
        build: meta.commit ?? 'LOCAL',
      },
      null,
      2,
    )
    return payload.split('\n').map(line =>
      makeLine([{ text: line, tone: line.includes(':') ? 'cyan' : 'dim' }], {
        kind: 'table',
        noTranslate: true,
      }),
    )
  }
  if (normalized === 'merak.profile') {
    return [
      makeLine([{ text: 'PERSONNEL FILE // MK-05 (#51)', tone: 'amber', bold: true }], {
        noTranslate: true,
      }),
      makeLine(
        [
          { text: '  Callsign   ', tone: 'cyan' },
          { text: 'Merak (米拉克) · Hangzhou / ZSHC (30N 120E)', tone: 'default' },
        ],
        { kind: 'table', noTranslate: true },
      ),
      makeLine(
        [
          { text: '  Interests  ', tone: 'cyan' },
          { text: 'Furry · Aviation (AvGeek) · Technology · Scuderia Ferrari #51', tone: 'default' },
        ],
        { kind: 'table', noTranslate: true },
      ),
      makeLine(
        [
          { text: '  Channels   ', tone: 'cyan' },
          { text: 'GitHub @MerakW · X @real_merakw · QQ 1540180211', tone: 'muted' },
        ],
        { kind: 'table', noTranslate: true },
      ),
    ]
  }
  if (normalized === 'frequency.conf') {
    const lines: TermLine[] = [
      makeLine([{ text: '# PADDOCK & TOWER RADIO FREQUENCIES', tone: 'cyan', bold: true }], {
        noTranslate: true,
      }),
      makeLine([{ text: 'HGH_TOWER   = 118.200 MHz', tone: 'green' }], { kind: 'table', noTranslate: true }),
      makeLine([{ text: 'ZSHC_ATIS   = 126.450 MHz', tone: 'blue' }], { kind: 'table', noTranslate: true }),
      makeLine([{ text: 'MERAK_GUARD = 121.500 MHz', tone: 'amber' }], { kind: 'table', noTranslate: true }),
    ]
    for (const box of pitLane.slice(0, 6)) {
      lines.push(
        makeLine(
          [
            { text: `BOX_${box.tla.padEnd(7)} = `, tone: 'muted' },
            { text: `${box.frequency} MHz`, tone: 'default' },
            { text: ` (${box.name})`, tone: 'dim' },
          ],
          { kind: 'table', noTranslate: true },
        ),
      )
    }
    return lines
  }
  if (normalized === '.secret') {
    return [
      makeLine(
        [
          { text: '[CLASSIFIED // MERAK #051] ', tone: 'purple', bold: true },
          { text: 'Blue-and-white marble fox on apron. Keep an eye on the night sky & hidden freqs.', tone: 'cyan' },
        ],
        { noTranslate: true },
      ),
      makeLine(
        [
          { text: '  Signals spotted: ', tone: 'muted' },
          { text: 'mayday · fox · astronix · squawk 0051 · grid-start', tone: 'amber' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  if (normalized === '.pitwall-memo') {
    return [
      makeLine([{ text: 'ENGINEER MEMO // PIT WALL #51', tone: 'amber', bold: true }], {
        noTranslate: true,
      }),
      makeLine(
        [{ text: '  1. Use `login` (or `sudo stats`) for Passkey / password clearance.', tone: 'default' }],
        { noTranslate: true },
      ),
      makeLine(
        [
          {
            text: '  2. Hidden frequencies active: try `mayday`, `fox`, `astronix`, `squawk 0051`, `flyby`, `grid-start`.',
            tone: 'muted',
          },
        ],
        { noTranslate: true },
      ),
      makeLine(
        [{ text: '  3. Run `secrets` anytime to inspect unlocked easter eggs.', tone: 'cyan' }],
        { noTranslate: true },
      ),
    ]
  }
  if (normalized === '.env') {
    return [
      makeLine(
        [
          { text: '[SCRUTINEERING] ', tone: 'red', bold: true },
          { text: 'PAYLOAD_SECRET=[REDACTED_BY_FIA_STEWARDS]', tone: 'amber' },
        ],
        { noTranslate: true },
      ),
      makeLine(
        [
          { text: 'TEAM_MOTTO="Forza Ferrari"', tone: 'cyan' },
          { text: '  HOME_BASE="ZSHC"', tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  if (normalized === '/etc/passwd') {
    return [
      makeLine([{ text: 'merak:x:0:0:Lead Race Engineer #51:/home/merak:/bin/merak-sh', tone: 'amber' }], {
        kind: 'table',
        noTranslate: true,
      }),
      makeLine([{ text: 'guest:x:51:51:Paddock Observer:/home/guest:/bin/merak-sh', tone: 'cyan' }], {
        kind: 'table',
        noTranslate: true,
      }),
      makeLine([{ text: 'stewards:x:99:99:FIA Race Control:/var/log/telemetry:/sbin/nologin', tone: 'dim' }], {
        kind: 'table',
        noTranslate: true,
      }),
    ]
  }
  return null
}

export function buildTreeLines(showAll = false): TermLine[] {
  const lines: TermLine[] = [
    makeLine([{ text: '~/merakt.cn', tone: 'cyan', bold: true }], { kind: 'table', noTranslate: true }),
  ]
  const files: string[] = showAll
    ? [...PUBLIC_VIRTUAL_FILES, ...HIDDEN_VIRTUAL_FILES]
    : [...PUBLIC_VIRTUAL_FILES]
  const totalItems = VIRTUAL_DIRS.length + files.length

  VIRTUAL_DIRS.forEach((dir, idx) => {
    const isLast = idx === totalItems - 1
    const branch = isLast ? '`-- ' : '|-- '
    lines.push(
      makeLine(
        [
          { text: branch, tone: 'dim' },
          { text: `${dir.name}/`.padEnd(16), tone: 'blue', bold: true },
          { text: dir.note, tone: 'muted' },
        ],
        { kind: 'table', noTranslate: true },
      ),
    )
  })

  files.forEach((file, idx) => {
    const isLast = VIRTUAL_DIRS.length + idx === totalItems - 1
    const branch = isLast ? '`-- ' : '|-- '
    const isHidden = file.startsWith('.')
    lines.push(
      makeLine(
        [
          { text: branch, tone: 'dim' },
          { text: file.padEnd(16), tone: isHidden ? 'purple' : 'default' },
          {
            text: isHidden
              ? HIDDEN_FILE_NOTES[file as (typeof HIDDEN_VIRTUAL_FILES)[number]].note
              : PUBLIC_FILE_NOTES[file as (typeof PUBLIC_VIRTUAL_FILES)[number]].note,
            tone: isHidden ? 'dim' : 'muted',
          },
        ],
        { kind: 'table', noTranslate: true },
      ),
    )
  })

  return lines
}

export function buildStatusLines(ctx: {
  meta: TowerSiteMeta
  raceView: RaceView
  cwd: string
  themeLabel: string
  isAdmin: boolean
  locale: string
}): TermLine[] {
  const env = (ctx.meta.environment || 'production').toUpperCase()
  const deployed = ctx.meta.deployedAt
    ? new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(ctx.meta.deployedAt)) + ' UTC+8'
    : 'unrecorded'
  const raceId = `R${String(ctx.raceView.raceId % 1000).padStart(3, '0')}`

  const rows: [string, string, TermTone][] = [
    ['Environment', env, env === 'BETA' ? 'blue' : env === 'LOCAL' ? 'amber' : 'green'],
    ['Build SHA', ctx.meta.commit || 'LOCAL', 'cyan'],
    ['Deployed At', deployed, 'muted'],
    [
      'Clearance',
      ctx.isAdmin ? `ENGINEER (${ctx.meta.userName || 'merak@paddock'})` : 'OBSERVER (guest@paddock)',
      ctx.isAdmin ? 'amber' : 'default',
    ],
    ['Shell / CWD', `merak-sh 2.5 · ${ctx.cwd}`, 'default'],
    ['Theme / Lang', `${ctx.themeLabel} · ${ctx.locale}`, 'default'],
    [
      'Friends GP',
      `${raceId} · LAP ${ctx.raceView.lap}/${RACE_LAPS} · TRACK ${ctx.raceView.track.toUpperCase()}`,
      trackTone(ctx.raceView.track),
    ],
  ]

  return [
    makeLine([{ text: 'TOWER STATUS // SYSTEM TELEMETRY', tone: 'cyan', bold: true }], {
      noTranslate: true,
    }),
    ...rows.map(([key, value, tone]) =>
      makeLine(
        [
          { text: `  ${key.padEnd(13)}`, tone: 'muted' },
          { text: value, tone, bold: tone === 'amber' || tone === 'green' },
        ],
        { kind: 'table', noTranslate: true },
      ),
    ),
  ]
}

export function buildUptimeLines(
  sessionStartedAt: number,
  now: number,
  meta: TowerSiteMeta,
  raceView: RaceView,
): TermLine[] {
  const sessionSec = Math.max(0, Math.floor((now - sessionStartedAt) / 1000))
  const min = Math.floor(sessionSec / 60)
  const sec = sessionSec % 60
  const cst = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(now))

  let deploySpan = 'build age unrecorded'
  if (meta.deployedAt) {
    const parsed = Date.parse(meta.deployedAt)
    if (Number.isFinite(parsed)) {
      const hours = Math.max(0, Math.floor((now - parsed) / 3600000))
      const days = Math.floor(hours / 24)
      deploySpan = days > 0 ? `up ${days}d ${hours % 24}h` : `up ${hours}h`
    }
  }

  return [
    makeLine(
      [
        { text: ` ${cst} CST `, tone: 'cyan', bold: true },
        { text: `${deploySpan}, `, tone: 'green' },
        { text: `shell ${min}m ${String(sec).padStart(2, '0')}s, `, tone: 'default' },
        {
          text: `GP R${String(raceView.raceId % 1000).padStart(3, '0')} lap ${raceView.lap}/${RACE_LAPS}`,
          tone: 'amber',
        },
      ],
      { noTranslate: true },
    ),
  ]
}

export function buildHistoryLines(history: string[]): TermLine[] {
  if (!history.length) {
    return [
      makeLine([{ text: '[INFO] Command history is empty.', tone: 'muted' }], {
        noTranslate: true,
      }),
    ]
  }
  return history.map((item, idx) =>
    makeLine(
      [
        { text: `${String(idx + 1).padStart(4)}  `, tone: 'dim' },
        { text: item, tone: 'default' },
      ],
      { kind: 'table', noTranslate: true },
    ),
  )
}

export function buildFlightSummaryLines(meta: TowerSiteMeta): TermLine[] {
  return [
    makeLine([{ text: 'LOGBOOK SNAPSHOT // ZSHC BASE', tone: 'cyan', bold: true }], {
      noTranslate: true,
    }),
    makeLine(
      [
        { text: '  Completed Flights  ', tone: 'muted' },
        { text: String(meta.flightCount ?? 0), tone: 'green', bold: true },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(
      [
        { text: '  Latest Sector      ', tone: 'muted' },
        {
          text: `${meta.latestFlightNumber || '--'}${meta.latestRoute ? ` (${meta.latestRoute})` : ''}`,
          tone: 'amber',
          bold: true,
        },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(
      [
        {
          text: "  Tip: run 'flight.latest' to open the card or 'cd flights' for the full atlas.",
          tone: 'dim',
        },
      ],
      { noTranslate: true },
    ),
  ]
}

const MAN_PAGES: Record<string, { synopsis: string; description: string; notes: string }> = {
  login: {
    synopsis: 'login [--passkey | --password | <email>]',
    description: 'Authenticate as Engineer inside Tower Control using WebAuthn Passkey or masked password.',
    notes: 'Press ^C or ESC anytime during login to abort. Passwords are never saved to history.',
  },
  logout: {
    synopsis: 'logout',
    description: 'End the active administrator session and return to guest@paddock.',
    notes: 'Alias: sudo logout.',
  },
  sudo: {
    synopsis: 'sudo <admin|maintenance|import|friday|post|security|pit-wall|stats|logout|help>',
    description: 'Run engineer actions or jump to management consoles. Automatically prompts login for guests.',
    notes: 'After authenticating as guest, the requested sudo action resumes automatically.',
  },
  pit: {
    synopsis: 'pit [--status | --watch]',
    description: 'Display Friends GP timing tower or stream live 1-second updates.',
    notes: 'Press Q or ^C to exit --watch mode.',
  },
  box: {
    synopsis: 'box [TLA]',
    description: 'Without arguments, triggers the 51 pit-stop timer. With a friend TLA, enters their pit box.',
    notes: 'Example: box AAA (use Tab for friend TLA completion).',
  },
  metar: {
    synopsis: 'metar [ICAO] [--watch] [--taf]',
    description:
      'Fetch live NOAA Aviation Weather METAR (and optional TAF) for any ICAO station (defaults to ZSHC).',
    notes:
      'Pass --watch (or watch metar [ICAO]) for 5-minute auto-refresh and press R to poll immediately.',
  },
  atis: {
    synopsis: 'atis [ICAO]',
    description:
      'Fetch live FAA D-ATIS (for K/PA/PH/TJ airports) or live METAR-derived ATIS (defaults to ZSHC).',
    notes: 'Includes active runway estimate and tower frequency when known (e.g. ZSHC 127.250 MHz).',
  },
  taf: {
    synopsis: 'taf [ICAO]',
    description:
      'Shortcut for metar [ICAO] --taf: fetch live METAR and terminal aerodrome forecast (defaults to ZSHC).',
    notes: 'Data sourced from NOAA aviationweather.gov.',
  },
  radar: {
    synopsis: 'radar',
    description: 'Run an animated ASCII paddock apron radar sweep over active pit garages.',
    notes: 'Press ^C or Q to stop early.',
  },
  cd: {
    synopsis: 'cd <dir | ~ | ..>',
    description: 'Navigate to a site section as if it were a shell directory.',
    notes: 'Directories: flights, fursuitfriday, blog, visitors, pit-lane, pit-wall, merak.',
  },
  cat: {
    synopsis: 'cat <file>',
    description: 'Print a virtual file inside ~ (try ls -a to reveal hidden dotfiles).',
    notes: 'Try: cat README.md, cat merak.profile, cat frequency.conf, cat .pitwall-memo.',
  },
  tree: {
    synopsis: 'tree [-a]',
    description: 'Print the virtual site hierarchy in tree format.',
    notes: 'Pass -a to include hidden dotfiles.',
  },
  lang: {
    synopsis: 'lang [zh | en]',
    description: 'Switch site interface language between Chinese (zh-CN) and English (en).',
    notes: 'Persists via cookie and refreshes server-rendered localized strings.',
  },
  'grid-start': {
    synopsis: 'grid-start',
    description: 'Launch an in-terminal F1 5-red-light reaction time challenge.',
    notes: 'Wait until all 5 lights extinguish, then press SPACE or ENTER immediately.',
  },
  squawk: {
    synopsis: 'squawk <0000-7777>',
    description: 'Set aviation transponder code on 1090 MHz (special codes: 7700, 7600, 7500, 0051).',
    notes: 'Part of the paddock Easter egg telemetry set.',
  },
  search: {
    synopsis: 'search <keyword>  (alias: find <keyword>)',
    description: 'Search public blog posts, flights, Fursuit Friday albums, and trip dossiers.',
    notes: 'Click any returned line or run `open <number>` to navigate directly.',
  },
}

export function buildManLines(topic?: string): TermLine[] {
  const key = (topic || '').trim().toLowerCase()
  const entry = key ? MAN_PAGES[key] : undefined
  if (!entry) {
    return [
      makeLine(
        [
          { text: key ? `No manual entry for '${key}'. ` : 'MERAK-SH(1) // MANUAL INDEX  ', tone: key ? 'amber' : 'cyan', bold: true },
          { text: `Topics: ${Object.keys(MAN_PAGES).join(', ')}`, tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  return [
    makeLine([{ text: `MERAK-SH(1) // ${key.toUpperCase()}`, tone: 'cyan', bold: true }], {
      noTranslate: true,
    }),
    makeLine(
      [
        { text: '  SYNOPSIS     ', tone: 'amber', bold: true },
        { text: entry.synopsis, tone: 'green' },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(
      [
        { text: '  DESCRIPTION  ', tone: 'amber', bold: true },
        { text: entry.description, tone: 'default' },
      ],
      { noTranslate: true },
    ),
    makeLine(
      [
        { text: '  NOTES        ', tone: 'amber', bold: true },
        { text: entry.notes, tone: 'muted' },
      ],
      { noTranslate: true },
    ),
  ]
}

const RADAR_RADIUS = 5
const RADAR_ASPECT = 2

export function buildRadarFrame(frame: number, pitLane: TowerBox[]): TermLine[] {
  const angle = (frame * 15 * Math.PI) / 180
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)

  const activeBoxes = pitLane.filter(b => b.state !== 'red').slice(0, 4)
  const targets =
    activeBoxes.length > 0
      ? activeBoxes.map((box, i) => {
          const theta = ((i * 95 + 32) * Math.PI) / 180
          const r = 2.4 + (i % 2) * 1.4
          return {
            tla: box.tla,
            state: box.state as PitState,
            gx: Math.round(r * Math.cos(theta) * RADAR_ASPECT),
            gy: Math.round(r * Math.sin(theta)),
          }
        })
      : [
          { tla: 'PDK', state: 'green' as PitState, gx: 4, gy: -2 },
          { tla: 'MRK', state: 'green' as PitState, gx: -5, gy: 2 },
        ]

  const lines: TermLine[] = [
    makeLine(
      [
        { text: 'PADDOCK RADAR // 118.200 MHz ', tone: 'cyan', bold: true },
        { text: `HDG ${String(Math.round((frame * 15) % 360)).padStart(3, '0')} DEG`, tone: 'amber' },
      ],
      { kind: 'table', noTranslate: true },
    ),
  ]

  for (let y = -RADAR_RADIUS; y <= RADAR_RADIUS; y += 1) {
    const spans: TermSpan[] = []
    for (let x = -RADAR_RADIUS * RADAR_ASPECT; x <= RADAR_RADIUS * RADAR_ASPECT; x += 1) {
      const nx = x / RADAR_ASPECT
      const dist = Math.hypot(nx, y)
      const hit = targets.find(t => t.gx === x && t.gy === y)
      if (hit) {
        spans.push({
          text: '*',
          tone: hit.state === 'wet' ? 'blue' : hit.state === 'inter' ? 'amber' : 'green',
          bold: true,
        })
        continue
      }
      if (x === 0 && y === 0) {
        spans.push({ text: '+', tone: 'cyan', bold: true })
        continue
      }
      if (Math.abs(dist - RADAR_RADIUS) < 0.48) {
        spans.push({ text: '.', tone: 'dim' })
        continue
      }
      if (dist < RADAR_RADIUS) {
        const proj = nx * dx + y * dy
        const perp = Math.abs(nx * dy - y * dx)
        if (proj > 0.3 && perp < 0.45) {
          spans.push({ text: '/', tone: 'cyan', bold: true })
          continue
        }
        if (x === 0) {
          spans.push({ text: '|', tone: 'dim' })
          continue
        }
        if (y === 0) {
          spans.push({ text: '-', tone: 'dim' })
          continue
        }
      }
      spans.push({ text: ' ', tone: 'dim' })
    }
    if (y === -2 && targets[0]) {
      spans.push({ text: `   ${targets[0].tla} [TRACK]`, tone: 'green' })
    } else if (y === 0 && targets[1]) {
      spans.push({ text: `   ${targets[1].tla} [HOLD]`, tone: 'cyan' })
    } else if (y === 2 && targets[2]) {
      spans.push({ text: `   ${targets[2].tla} [APRON]`, tone: 'amber' })
    }
    lines.push(makeLine(spans, { kind: 'table', noTranslate: true }))
  }

  return lines
}

export function buildSudoHelpLines(): TermLine[] {
  const rows: [string, string][] = [
    ['  sudo stats        ', 'Inspect content counts & pending checkins'],
    ['  sudo admin        ', 'Open Payload admin console (/admin)'],
    ['  sudo maintenance  ', 'Toggle IN PIT maintenance mode'],
    ['  sudo import       ', 'Import Flighty flight records'],
    ['  sudo friday       ', 'Publish Fursuit Friday album'],
    ['  sudo post         ', 'Open journal posts collection'],
    ['  sudo security     ', 'Manage admin passkeys'],
    ['  sudo pit-wall     ', 'Open Pit Wall telemetry console'],
    ['  sudo logout       ', 'End current engineer session'],
  ]
  return [
    makeLine([{ text: 'ENGINEER CLEARANCE // SUDO COMMANDS', tone: 'amber', bold: true }], {
      noTranslate: true,
    }),
    ...rows.map(([cmd, desc]) =>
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

export function buildAdminStatsLines(stats?: TowerAdminStats): TermLine[] {
  if (!stats) {
    return [
      makeLine(
        [{ text: '[ERR] Admin stats unavailable in current session.', tone: 'red' }],
        { noTranslate: true },
      ),
    ]
  }
  return [
    makeLine([{ text: 'PADDOCK TELEMETRY // ENGINEER SNAPSHOT', tone: 'amber', bold: true }], {
      noTranslate: true,
    }),
    makeLine(
      [
        { text: '  posts            ', tone: 'cyan' },
        { text: String(stats.posts), tone: 'default', bold: true },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(
      [
        { text: '  albums           ', tone: 'cyan' },
        { text: String(stats.albums), tone: 'default', bold: true },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(
      [
        { text: '  media            ', tone: 'cyan' },
        { text: String(stats.media), tone: 'default', bold: true },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(
      [
        { text: '  flights          ', tone: 'cyan' },
        { text: String(stats.flights), tone: 'default', bold: true },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(
      [
        { text: '  pendingCheckins  ', tone: 'cyan' },
        {
          text: String(stats.pendingCheckins),
          tone: stats.pendingCheckins > 0 ? 'amber' : 'green',
          bold: true,
        },
      ],
      { kind: 'table', noTranslate: true },
    ),
  ]
}

const COMMON_WEATHER_STATIONS = [
  'ZSHC',
  'ZSSS',
  'ZSPD',
  'ZBAA',
  'ZGGG',
  'VHHH',
  'RJTT',
  'WSSS',
  'KJFK',
  'KLAX',
  'EGLL',
] as const

export type TowerSearchItem = {
  kind: 'post' | 'flight' | 'album' | 'trip'
  title: string
  subtitle?: string
  meta?: string
  href: string
}

const SEARCH_BADGE: Record<TowerSearchItem['kind'], { label: string; tone: TermTone }> = {
  post: { label: '[BLOG]  ', tone: 'green' },
  flight: { label: '[FLIGHT]', tone: 'cyan' },
  album: { label: '[ALBUM] ', tone: 'purple' },
  trip: { label: '[TRIP]  ', tone: 'amber' },
}

export function buildSearchResultLines(query: string, results: TowerSearchItem[]): TermLine[] {
  if (!results.length) {
    return [
      makeLine(
        [
          { text: '[SEARCH] ', tone: 'amber', bold: true },
          { text: `No public matches for "${query}".`, tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    ]
  }

  const lines: TermLine[] = [
    makeLine(
      [
        { text: `SITE SEARCH // "${query}" `, tone: 'cyan', bold: true },
        { text: `(${results.length} ${results.length === 1 ? 'match' : 'matches'})`, tone: 'muted' },
      ],
      { noTranslate: true },
    ),
  ]

  results.forEach((item, index) => {
    const badge = SEARCH_BADGE[item.kind]
    const num = String(index + 1).padStart(2, ' ')
    const spans: TermSpan[] = [
      { text: `${num}. `, tone: 'dim' },
      { text: `${badge.label} `, tone: badge.tone, bold: true },
      { text: item.title, tone: 'default', bold: true },
    ]
    if (item.meta) spans.push({ text: `  (${item.meta})`, tone: 'muted' })
    lines.push({
      ...makeLine(spans, { kind: 'table', noTranslate: true }),
      href: item.href,
    })
  })

  lines.push(
    makeLine(
      [{ text: "Tip: click any match above or run 'open <n>' to jump.", tone: 'dim' }],
      { noTranslate: true },
    ),
  )

  return lines
}

export function getAutocomplete(
  query: string,
  commandIds: string[],
  pitLane: TowerBox[],
  isAdmin = false,
): { ghost: string; bestMatch: string | null } {
  if (!query) return { ghost: '', bestMatch: null }
  const lower = query.toLowerCase()

  const subPrefixes: [string, string[]][] = [
    ['box ', pitLane.map(b => b.tla)],
    ['metar ', [...COMMON_WEATHER_STATIONS, '--watch', '--taf']],
    ['atis ', [...COMMON_WEATHER_STATIONS]],
    ['taf ', [...COMMON_WEATHER_STATIONS]],
    ['cd ', VIRTUAL_DIRS.map(d => d.name)],
    ['cat ', [...VIRTUAL_FILES]],
    ['theme ', ['dark', 'light']],
    ['cockpit ', ['on', 'off']],
    ['login ', ['--passkey', '--password']],
    ['lang ', ['zh', 'en']],
    ['man ', Object.keys(MAN_PAGES)],
    ['squawk ', ['7700', '7600', '7500', '0051']],
    ...(isAdmin ? [['sudo ', [...SUDO_SUBCOMMANDS]] as [string, string[]]] : []),
  ]

  for (const [prefix, candidates] of subPrefixes) {
    if (lower.startsWith(prefix)) {
      const arg = query.slice(prefix.length)
      const argLower = arg.toLowerCase()
      const hit = candidates.find(c => c.toLowerCase().startsWith(argLower))
      if (hit && hit.length > arg.length) {
        const full = query.slice(0, prefix.length) + hit
        return { ghost: hit.slice(arg.length), bestMatch: full }
      }
      return { ghost: '', bestMatch: null }
    }
  }

  const trimmed = query.trimStart()
  if (trimmed.includes(' ')) return { ghost: '', bestMatch: null }
  const match = commandIds.find(id => id.toLowerCase().startsWith(trimmed.toLowerCase()))
  if (!match) return { ghost: '', bestMatch: null }
  return {
    ghost: match.slice(trimmed.length),
    bestMatch: match,
  }
}
