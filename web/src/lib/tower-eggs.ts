import { makeLine, type TermLine, type TermSpan, type TermTone } from './tower-shell'

export const EASTER_EGG_IDS = [
  'secret',
  'forza',
  'squawk',
  'flyby',
  'dragon',
  'lights',
  'matrix',
  'teapot',
  'editor',
  'sandwich',
] as const

export type EasterEggId = (typeof EASTER_EGG_IDS)[number]

const EGG_CLUES: Record<EasterEggId, string> = {
  secret: 'Hidden dotfile inside ~ (try listing hidden entries)',
  forza: 'Tifosi callsign from Maranello (#51 red team)',
  squawk: '4-digit aviation transponder ident (7700 / 0051)',
  flyby: 'Request a low pass over Hangzhou tower',
  dragon: 'Boop the nosecone of the resident dragon',
  lights: 'Five red lights on the starting grid (reflex challenge)',
  matrix: 'Digital rain on the avionics bus',
  teapot: 'HTCPCP 418 hospitality protocol in Bay #51',
  editor: 'Try opening a classic Unix text editor here',
  sandwich: 'A classic xkcd root-privilege request',
}

export const FLYBY_TOTAL_FRAMES = 18
export const MATRIX_TOTAL_FRAMES = 16

export function formatEggUnlockLine(
  eggId: EasterEggId,
  unlockedCount: number,
  totalCount = EASTER_EGG_IDS.length,
): TermLine {
  return makeLine(
    [
      { text: `[EGG ${unlockedCount}/${totalCount} UNLOCKED] `, tone: 'purple', bold: true },
      { text: `Telemetry anomaly logged: ${eggId} `, tone: 'amber' },
      { text: "(type 'secrets')", tone: 'dim' },
    ],
    { noTranslate: true },
  )
}

export function buildSecretsStatusLines(discovered: ReadonlySet<string>): TermLine[] {
  const total = EASTER_EGG_IDS.length
  const unlocked = EASTER_EGG_IDS.filter(id => discovered.has(id)).length
  const filled = Math.round((unlocked / total) * 10)
  const bar = `${'#'.repeat(filled)}${'-'.repeat(10 - filled)}`

  const lines: TermLine[] = [
    makeLine(
      [
        { text: 'PADDOCK TELEMETRY // HIDDEN SIGNALS  ', tone: 'purple', bold: true },
        { text: `[${bar}] ${unlocked}/${total}`, tone: unlocked === total ? 'green' : 'amber', bold: true },
      ],
      { noTranslate: true },
    ),
  ]

  for (const id of EASTER_EGG_IDS) {
    const found = discovered.has(id)
    lines.push(
      makeLine(
        found
          ? [
              { text: '  [OK] ', tone: 'green', bold: true },
              { text: id.padEnd(11), tone: 'cyan', bold: true },
              { text: EGG_CLUES[id], tone: 'muted' },
            ]
          : [
              { text: '  [??] ', tone: 'dim' },
              { text: '????????   ', tone: 'dim' },
              { text: EGG_CLUES[id], tone: 'muted' },
            ],
        { kind: 'table', noTranslate: true },
      ),
    )
  }

  return lines
}

const MARANELLO_QUOTES = [
  'Copy, we are checking... Plan E, Merak, Plan E.',
  'Question? Would you like softs or inters? Confirm.',
  'Box now, box for hard... STAY OUT! STAY OUT!',
  'Forza Ferrari sempre — Car #51 cleared on track.',
] as const

export function buildForzaLines(seed = Date.now()): TermLine[] {
  const idx = Math.abs(Math.floor(seed)) % MARANELLO_QUOTES.length
  return [
    makeLine(
      [
        { text: '  ', tone: 'default' },
        { text: '||||||', tone: 'green', bold: true },
        { text: '||||||', tone: 'default', bold: true },
        { text: '||||||', tone: 'red', bold: true },
        { text: '  SCUDERIA #51 // MARANELLO LINK', tone: 'red', bold: true },
      ],
      { kind: 'ascii', noTranslate: true },
    ),
    makeLine(
      [
        { text: '[TEAM RADIO] ', tone: 'amber', bold: true },
        { text: `"${MARANELLO_QUOTES[idx]}"`, tone: 'default' },
      ],
      { noTranslate: true },
    ),
  ]
}

export function buildSquawkLines(codeRaw?: string): TermLine[] {
  const code = (codeRaw || '').trim()
  if (!code) {
    return [
      makeLine(
        [
          { text: '[XPDR] ', tone: 'cyan', bold: true },
          { text: 'Usage: squawk <0000-7777>  ', tone: 'default' },
          { text: '(try: 7700 / 7600 / 7500 / 0051)', tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  if (!/^[0-7]{4}$/.test(code)) {
    return [
      makeLine(
        [
          { text: '[XPDR ERR] ', tone: 'red', bold: true },
          { text: `Invalid octal squawk code '${code}'. Expected 4 digits (0-7).`, tone: 'amber' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  if (code === '7700') {
    return [
      makeLine(
        [
          { text: '[SQUAWK 7700 // MAYDAY] ', tone: 'red', bold: true },
          { text: 'HGH Approach: cleared direct RWY 06, crash trucks on Taxiway A.', tone: 'amber' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  if (code === '7600') {
    return [
      makeLine(
        [
          { text: '[SQUAWK 7600 // NORDO] ', tone: 'amber', bold: true },
          { text: 'Radio failure acknowledged. Look for steady GREEN light gun from Tower.', tone: 'green' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  if (code === '7500') {
    return [
      makeLine(
        [
          { text: '[SQUAWK 7500] ', tone: 'purple', bold: true },
          { text: 'Cozy digital paddock intercepted: suspect turned out to be a dragon wanting snacks.', tone: 'cyan' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  if (code === '0051' || code === '5100') {
    return [
      makeLine(
        [
          { text: `[XPDR ${code} // CAR #51] `, tone: 'green', bold: true },
          { text: 'Radar contact 10nm final ZSHC, cleared to land RWY 06. Welcome home, Merak.', tone: 'cyan' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  return [
    makeLine(
      [
        { text: `[XPDR ${code}] `, tone: 'cyan', bold: true },
        { text: 'Mode-S transponder IDENT transmitted on 1090 MHz.', tone: 'default' },
      ],
      { noTranslate: true },
    ),
  ]
}

export function buildMaydayLines(): TermLine[] {
  return [
    makeLine(
      [
        { text: '[HGH TOWER // PRIORITY] ', tone: 'red', bold: true },
        { text: 'Roger Mayday, all traffic holding. Wind 060/08kt, QNH 1016, cleared any runway.', tone: 'amber' },
      ],
      { noTranslate: true },
    ),
    makeLine(
      [
        { text: '  (Everything in the digital paddock is fine — take a breath and grab some water.)', tone: 'muted' },
      ],
      { noTranslate: true },
    ),
  ]
}

export function buildFlybyFrame(frame: number): TermLine[] {
  const clamped = Math.max(0, Math.min(FLYBY_TOTAL_FRAMES, frame))
  const width = 54
  const jetTop = '   __|__'
  const jetMid = '--o-(_)-o--'
  const pos = Math.min(width - jetMid.length, Math.round((clamped / FLYBY_TOTAL_FRAMES) * (width - jetMid.length)))
  const pad = ' '.repeat(Math.max(0, pos))
  const trail = '.'.repeat(Math.min(pos, 8))
  const lead = ' '.repeat(Math.max(0, pos - trail.length))

  return [
    makeLine(
      [
        { text: 'HGH TOWER // LOW PASS CLEARANCE ', tone: 'cyan', bold: true },
        { text: `T+${(clamped * 0.1).toFixed(1)}s`, tone: 'amber' },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine([{ text: `${pad}${jetTop}`, tone: 'cyan', bold: true }], { kind: 'ascii', noTranslate: true }),
    makeLine(
      [
        { text: lead, tone: 'dim' },
        { text: trail, tone: 'amber' },
        { text: jetMid, tone: 'default', bold: true },
      ],
      { kind: 'ascii', noTranslate: true },
    ),
    makeLine([{ text: '====================[HGH TWR]==================== RWY06', tone: 'dim' }], {
      kind: 'ascii',
      noTranslate: true,
    }),
    makeLine(
      [
        { text: '[ATC] ', tone: 'green', bold: true },
        { text: 'Negative Ghost Rider... actually, cleared low pass at 500ft!', tone: 'muted' },
      ],
      { noTranslate: true },
    ),
  ]
}

const DRAGON_ART: { text: string; tone: TermTone; bold?: boolean }[] = [
  { text: '           /\\____/\\       MERAK // COBALT WING', tone: 'cyan', bold: true },
  { text: '          /  o  o  \\      CALLSIGN : #51 DRAGON', tone: 'blue', bold: true },
  { text: '     ____( ==  ^  == )____ BASE     : HGH APRON', tone: 'cyan', bold: true },
  { text: '    /___/  \\__~~__/  \\___\\ STATUS   : FRIENDLY', tone: 'amber', bold: true },
  { text: '       /      ||      \\', tone: 'blue' },
]

export function buildDragonLines(): TermLine[] {
  return [
    ...DRAGON_ART.map(row =>
      makeLine([{ text: row.text, tone: row.tone, bold: row.bold }], {
        kind: 'ascii',
        noTranslate: true,
      }),
    ),
    makeLine(
      [
        { text: '*boops the nosecone of car #51* ', tone: 'purple', bold: true },
        { text: 'Mind the jet blast on Taxiway A!', tone: 'muted' },
      ],
      { noTranslate: true },
    ),
  ]
}

const MATRIX_GLYPHS = '0123456789ABCDEF*+:#'

export function buildMatrixFrame(frame: number): TermLine[] {
  const rows = 8
  const cols = 48
  const lines: TermLine[] = [
    makeLine(
      [
        { text: 'AVIONICS BUS STREAM // ', tone: 'green', bold: true },
        { text: `FRAME ${String(frame + 1).padStart(2, '0')}/${MATRIX_TOTAL_FRAMES}`, tone: 'cyan' },
      ],
      { kind: 'table', noTranslate: true },
    ),
  ]

  for (let r = 0; r < rows; r += 1) {
    const spans: TermSpan[] = []
    for (let c = 0; c < cols; c += 2) {
      const drop = (c * 7 + frame * 3) % (rows + 5)
      const dist = (drop - r + rows + 5) % (rows + 5)
      const ch = MATRIX_GLYPHS[(c * 13 + r * 5 + frame * 11) % MATRIX_GLYPHS.length]
      if (dist === 0) {
        spans.push({ text: `${ch} `, tone: 'cyan', bold: true })
      } else if (dist <= 2) {
        spans.push({ text: `${ch} `, tone: 'green', bold: dist === 1 })
      } else if (dist <= 4) {
        spans.push({ text: `${ch} `, tone: 'dim' })
      } else {
        spans.push({ text: '  ', tone: 'dim' })
      }
    }
    lines.push(makeLine(spans, { kind: 'ascii', noTranslate: true }))
  }
  return lines
}

export function gradeReactionTime(ms: number): { rank: string; tone: TermTone } {
  if (ms < 200) return { rank: 'POLE LAUNCH // F1 REFLEXES', tone: 'purple' }
  if (ms < 280) return { rank: 'CLEAN GETAWAY', tone: 'green' }
  if (ms < 380) return { rank: 'SOLID START', tone: 'cyan' }
  return { rank: 'WHEELSPIN OFF THE LINE', tone: 'amber' }
}

export function buildLightsOutFrame(state: {
  phase: 'arming' | 'holding' | 'go' | 'jump' | 'result'
  lit: number
  ms?: number
  bestMs?: number | null
}): TermLine[] {
  const clampedLit = Math.max(0, Math.min(5, state.lit))
  const lampSpans: TermSpan[] = []
  for (let i = 0; i < 5; i += 1) {
    const on = i < clampedLit
    lampSpans.push({
      text: on ? '[ * ] ' : '[ . ] ',
      tone: on ? 'red' : 'dim',
      bold: on,
    })
  }

  const bestLabel = state.bestMs != null ? ` · BEST ${state.bestMs} ms` : ''
  const lines: TermLine[] = [
    makeLine(
      [
        { text: 'RACE CONTROL // FIVE-LIGHT START TEST', tone: 'cyan', bold: true },
        { text: bestLabel, tone: 'purple' },
      ],
      { kind: 'table', noTranslate: true },
    ),
    makeLine(lampSpans, { kind: 'ascii', noTranslate: true }),
  ]

  if (state.phase === 'arming' || state.phase === 'holding') {
    lines.push(
      makeLine(
        [
          {
            text: state.phase === 'arming' ? 'Wait for all 5 red lights...' : 'HOLD! Wait for lights out, then press SPACE or ENTER!',
            tone: 'amber',
            bold: true,
          },
        ],
        { noTranslate: true },
      ),
    )
  } else if (state.phase === 'go') {
    lines.push(
      makeLine([{ text: 'LIGHTS OUT AND AWAY WE GO! PRESS SPACE / ENTER NOW!', tone: 'green', bold: true }], {
        noTranslate: true,
      }),
    )
  } else if (state.phase === 'jump') {
    lines.push(
      makeLine(
        [
          { text: '[PENALTY] JUMP START! ', tone: 'red', bold: true },
          { text: '5s time penalty by FIA Stewards. Press R to retry or Q/^C to exit.', tone: 'amber' },
        ],
        { noTranslate: true },
      ),
    )
  } else if (state.phase === 'result' && state.ms != null) {
    const grade = gradeReactionTime(state.ms)
    lines.push(
      makeLine(
        [
          { text: `REACTION ${state.ms} ms `, tone: 'default', bold: true },
          { text: `// ${grade.rank}`, tone: grade.tone, bold: true },
        ],
        { noTranslate: true },
      ),
    )
  }

  return lines
}

export function buildCoffeeLines(): TermLine[] {
  return [
    makeLine(
      [
        { text: 'HTTP/1.1 418 I\'m a Teapot ', tone: 'amber', bold: true },
        { text: '(RFC 2324 · Bay #51 Hospitality)', tone: 'muted' },
      ],
      { noTranslate: true },
    ),
    makeLine(
      [{ text: '  Pit wall espresso machine is on soft tyres; try decaf lap 51.', tone: 'cyan' }],
      { noTranslate: true },
    ),
  ]
}

export function buildEditorLines(editor: 'vim' | 'vi' | 'nano' | 'emacs'): TermLine[] {
  if (editor === 'emacs') {
    return [
      makeLine(
        [
          { text: '[EMACS] ', tone: 'purple', bold: true },
          { text: 'Great OS, lacking only a decent race engineer. Try M-x butterfly.', tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  if (editor === 'nano') {
    return [
      makeLine(
        [
          { text: '[NANO] ', tone: 'cyan', bold: true },
          { text: 'Read-only paddock filesystem. Even ^X cannot write to track asphalt.', tone: 'muted' },
        ],
        { noTranslate: true },
      ),
    ]
  }
  return [
    makeLine(
      [
        { text: `[${editor.toUpperCase()}] `, tone: 'green', bold: true },
        { text: 'You are now trapped in vim. Just kidding — type :wq or use /admin to edit.', tone: 'muted' },
      ],
      { noTranslate: true },
    ),
  ]
}

export function buildSandwichLines(isAdmin: boolean): TermLine[] {
  return [
    makeLine(
      isAdmin
        ? [
            { text: '[SUDO] ', tone: 'amber', bold: true },
            { text: 'Okay. *serves espresso & focaccia on Pit Wall #51*', tone: 'green' },
          ]
        : [
            { text: '[RACE CONTROL] ', tone: 'red', bold: true },
            { text: 'What? Make it yourself. (Try: sudo make me a sandwich)', tone: 'amber' },
          ],
      { noTranslate: true },
    ),
  ]
}

const PADDOCK_FORTUNES = [
  'Smooth operator: clear weather at ZSHC, zero crosswind on RWY 06.',
  'Tip: hidden files exist in ~ — try ls -a and inspect what Maranello wrote.',
  'Aviate, Navigate, Communicate. In that order.',
  'If everything seems under control, you are not going fast enough. — Mario Andretti',
  'Tip: try squawk 0051 or request a flyby over HGH Tower.',
  'A good landing is one from which you can walk away; a great landing lets you reuse the plane.',
] as const

export function buildFortuneLines(seed = Date.now()): TermLine[] {
  const idx = Math.abs(Math.floor(seed)) % PADDOCK_FORTUNES.length
  return [
    makeLine(
      [
        { text: '[FORTUNE // #51] ', tone: 'cyan', bold: true },
        { text: PADDOCK_FORTUNES[idx], tone: 'default' },
      ],
      { noTranslate: true },
    ),
  ]
}

export function buildSlLines(): TermLine[] {
  return [
    makeLine([{ text: '      ====        ________                ___________', tone: 'dim' }], {
      kind: 'ascii',
      noTranslate: true,
    }),
    makeLine([{ text: '  _D _|  |_______/        \\__I_I_____===__|_________|', tone: 'cyan', bold: true }], {
      kind: 'ascii',
      noTranslate: true,
    }),
    makeLine([{ text: '   |(_)---  |   H\\________/ |   |        =|___ ___|', tone: 'amber' }], {
      kind: 'ascii',
      noTranslate: true,
    }),
    makeLine([{ text: '   /     |  |   H  |  |     |   |         ||_| |_||', tone: 'muted' }], {
      kind: 'ascii',
      noTranslate: true,
    }),
    makeLine([{ text: "  (BAGGAGE TUG ON HGH APRON — you meant 'ls', right?)", tone: 'muted' }], {
      noTranslate: true,
    }),
  ]
}

export function buildAnswer42Lines(): TermLine[] {
  return [
    makeLine(
      [
        { text: '42 ', tone: 'purple', bold: true },
        { text: '— Answer to the Ultimate Question (still behind Car #51 by 9 laps).', tone: 'muted' },
      ],
      { noTranslate: true },
    ),
  ]
}

export function buildXyzzyLines(): TermLine[] {
  return [
    makeLine(
      [
        { text: 'Nothing happens. ', tone: 'muted' },
        { text: '(Though a distant Ferrari V6 echoes across the apron.)', tone: 'dim' },
      ],
      { noTranslate: true },
    ),
  ]
}
