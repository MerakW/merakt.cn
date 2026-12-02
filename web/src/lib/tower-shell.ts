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
  'help',
] as const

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

export const VIRTUAL_FILES = ['README.md', 'flight-log.json', '.secret'] as const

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
      { text: `merak-sh 2.0 (${ctx.themeLabel})`, tone: 'green' },
    ],
    [
      { text: 'Build    ', tone: 'cyan' },
      { text: `${ctx.meta.commit || 'LOCAL'} · cwd ${ctx.cwd}`, tone: 'muted' },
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
  lines.push(
    makeLine(
      [
        { text: '-rw-r--r--  ', tone: 'dim' },
        { text: 'README.md'.padEnd(17), tone: 'default' },
        { text: 'paddock overview', tone: 'muted' },
      ],
      { kind: 'table', noTranslate: true },
    ),
  )
  lines.push(
    makeLine(
      [
        { text: '-rw-r--r--  ', tone: 'dim' },
        { text: 'flight-log.json'.padEnd(17), tone: 'cyan' },
        { text: 'public logbook snapshot', tone: 'muted' },
      ],
      { kind: 'table', noTranslate: true },
    ),
  )
  if (showAll) {
    lines.push(
      makeLine(
        [
          { text: '-rw-------  ', tone: 'dim' },
          { text: '.secret'.padEnd(17), tone: 'purple' },
          { text: 'ferrari pitwall radio memo', tone: 'dim' },
        ],
        { kind: 'table', noTranslate: true },
      ),
    )
  }
  return lines
}

export function buildCatLines(file: string, meta: TowerSiteMeta): TermLine[] | null {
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
        [{ text: "Tip: use 'cd <dir>' to navigate or 'pit --watch' for live timing.", tone: 'muted' }],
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
  if (normalized === '.secret') {
    return [
      makeLine(
        [
          { text: '[TEAM RADIO // MARANELLO] ', tone: 'red', bold: true },
          { text: '"Copy, we are checking... Plan E, Merak, Plan E."', tone: 'amber' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  return null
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
    ['cd ', VIRTUAL_DIRS.map(d => d.name)],
    ['cat ', [...VIRTUAL_FILES]],
    ['theme ', ['dark', 'light']],
    ['cockpit ', ['on', 'off']],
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
