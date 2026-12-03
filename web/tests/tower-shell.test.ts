import test from 'node:test'
import assert from 'node:assert/strict'
import { raceClock, raceView } from '../src/lib/pit-race'
import type { TowerBox } from '../src/lib/pit-lane'
import {
  BOOT_ART,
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
  buildStatusLines,
  buildSudoHelpLines,
  buildTreeLines,
  buildUptimeLines,
  formatColoredRaceTable,
  getAutocomplete,
  HIDDEN_VIRTUAL_FILES,
  isValidEmailInput,
  maskSecretInput,
  parseAuthMethodChoice,
  parseCommandLine,
  PUBLIC_VIRTUAL_FILES,
  resolveCdPath,
  routeToCwd,
  shellIdentity,
  VIRTUAL_DIRS,
} from '../src/lib/tower-shell'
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
  buildMaydayLines,
  buildSandwichLines,
  buildSecretsStatusLines,
  buildSlFrame,
  buildSquawkLines,
  buildXyzzyLines,
  EASTER_EGG_IDS,
  FLYBY_TOTAL_FRAMES,
  formatEggUnlockLine,
  gradeReactionTime,
  MATRIX_TOTAL_FRAMES,
  MAYDAY_TOTAL_FRAMES,
  SL_TOTAL_FRAMES,
} from '../src/lib/tower-eggs'

const samplePitLane: TowerBox[] = [
  { tla: 'AAA', name: 'Alpha Team', state: 'green', frequency: '118.425', tyre: 'S' },
  { tla: 'BBB', name: 'Beta Garage', state: 'inter', frequency: '121.850', tyre: 'I' },
  { tla: 'CCC', name: 'Charlie Racing', state: 'wet', frequency: '124.500', tyre: 'W' },
  { tla: 'DDD', name: 'Delta Retired', state: 'red', frequency: '127.100', tyre: 'H' },
]

test('BOOT_ART lines are pure printable ASCII and fit within 56 columns', () => {
  assert.ok(BOOT_ART.length >= 5)
  for (const line of BOOT_ART) {
    assert.match(line, /^[\x20-\x7E]+$/)
    assert.ok(line.length <= 56, `line too wide (${line.length}): ${line}`)
  }
})

test('shellIdentity and buildBootLines distinguish guest and engineer sessions', () => {
  assert.deepEqual(shellIdentity(false), {
    user: 'guest',
    host: 'paddock',
    label: 'guest@paddock',
    homeDir: '/home/guest',
    glyph: '❯',
  })
  assert.deepEqual(shellIdentity(true), {
    user: 'merak',
    host: 'paddock',
    label: 'merak@paddock',
    homeDir: '/home/merak',
    glyph: '#',
  })

  const now = Date.UTC(2026, 11, 2, 12, 0, 0)
  const expectedRace = `R${String(raceClock(now).raceId % 1000).padStart(3, '0')}`
  const guestLines = buildBootLines(now, false)
  assert.equal(guestLines.length, BOOT_ART.length + 3)

  const asciiLines = guestLines.slice(0, BOOT_ART.length)
  const bootLines = guestLines.slice(BOOT_ART.length)
  assert.ok(asciiLines.every(line => line.kind === 'ascii' && line.noTranslate))
  assert.ok(bootLines.every(line => line.kind === 'boot' && line.noTranslate))

  const joinedGuest = bootLines.map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(joinedGuest.includes(expectedRace))
  assert.ok(joinedGuest.includes('PADDOCK UPLINK'))
  assert.ok(joinedGuest.includes('guest@paddock'))
  assert.ok(!joinedGuest.includes('ENGINEER ACCESS'))

  const adminBoot = buildBootLines(now, true).slice(BOOT_ART.length)
  const joinedAdmin = adminBoot.map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(joinedAdmin.includes('ENGINEER ACCESS'))
  assert.ok(joinedAdmin.includes('merak@paddock'))
})

test('parseCommandLine, routeToCwd and resolveCdPath handle shell navigation cleanly', () => {
  assert.deepEqual(parseCommandLine('  cd   pit-lane  '), {
    cmd: 'cd',
    args: ['pit-lane'],
    rest: 'pit-lane',
    raw: '  cd   pit-lane  ',
  })
  assert.deepEqual(parseCommandLine(''), { cmd: '', args: [], rest: '', raw: '' })

  assert.equal(routeToCwd('/'), '~')
  assert.equal(routeToCwd('/flights'), '~/flights')
  assert.equal(routeToCwd('/pit-lane/'), '~/pit-lane')
  assert.equal(routeToCwd('/custom/sub'), '~/custom/sub')

  assert.equal(resolveCdPath('~', '/flights'), '/')
  assert.equal(resolveCdPath('/', '/pit-lane'), '/')
  assert.equal(resolveCdPath('..', '/flights'), '/')
  assert.equal(resolveCdPath('..', '/blog/hello'), '/blog')
  assert.equal(resolveCdPath('flights', '/'), '/flights')
  assert.equal(resolveCdPath('~/pit-lane/', '/'), '/pit-lane')
  assert.equal(resolveCdPath('unknown-dir', '/'), null)
})

test('getAutocomplete completes commands and sub-arguments', () => {
  const commandIds = ['help', 'neofetch', 'pit --status', 'pit --watch', 'metar', 'box']
  assert.deepEqual(getAutocomplete('neo', commandIds, samplePitLane), {
    ghost: 'fetch',
    bestMatch: 'neofetch',
  })
  assert.deepEqual(getAutocomplete('box aa', commandIds, samplePitLane), {
    ghost: 'A',
    bestMatch: 'box AAA',
  })
  assert.deepEqual(getAutocomplete('cd pit', commandIds, samplePitLane), {
    ghost: '-lane',
    bestMatch: 'cd pit-lane',
  })
  assert.deepEqual(getAutocomplete('cat .s', commandIds, samplePitLane), {
    ghost: 'ecret',
    bestMatch: 'cat .secret',
  })
  assert.deepEqual(getAutocomplete('sudo st', commandIds, samplePitLane, false), {
    ghost: '',
    bestMatch: null,
  })
  assert.deepEqual(getAutocomplete('sudo st', commandIds, samplePitLane, true), {
    ghost: 'ats',
    bestMatch: 'sudo stats',
  })
  assert.deepEqual(getAutocomplete('', commandIds, samplePitLane), {
    ghost: '',
    bestMatch: null,
  })
})

test('sudo help and admin stats format engineer outputs cleanly', () => {
  const sudoHelp = buildSudoHelpLines()
  assert.ok(sudoHelp.length >= 8)
  assert.ok(sudoHelp.some(line => line.spans.some(s => s.text.includes('sudo stats'))))

  const statsLines = buildAdminStatsLines({
    posts: 4,
    albums: 7,
    media: 92,
    flights: 18,
    pendingCheckins: 2,
  })
  const text = statsLines.map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(text.includes('pendingCheckins'))
  assert.ok(text.includes('92'))
  assert.ok(statsLines.some(l => l.spans.some(s => s.tone === 'amber' && s.text === '2')))

  const missingStats = buildAdminStatsLines(undefined)
  assert.ok(missingStats.some(l => l.spans.some(s => s.tone === 'red')))
})

test('neofetch, metar, ls, cat, colored race table and radar frame build valid TermLines', () => {
  const now = Date.UTC(2026, 11, 2, 12, 5, 0)
  const view = raceView(
    samplePitLane.map(({ tla, state, tyre }) => ({ tla, state, tyre })),
    now,
  )
  const names = Object.fromEntries(samplePitLane.map(item => [item.tla, item.name]))

  const table = formatColoredRaceTable(view, names)
  assert.ok(table.length >= 2 + samplePitLane.length)
  assert.ok(table.every(line => line.kind === 'table' && line.noTranslate))
  assert.ok(
    table.some(line => line.spans.some(span => span.tone?.startsWith('tyre-'))),
    'expected tyre tone spans in race table',
  )
  if (view.fastest) {
    assert.ok(
      table.some(line => line.spans.some(span => span.tone === 'purple')),
      'expected purple highlight when fastest lap exists',
    )
  }

  const neo = buildNeofetchLines({
    meta: { flightCount: 18, commit: 'ABC1234', latestFlightNumber: 'CA1701', latestRoute: 'HGH -> PEK' },
    raceView: view,
    cwd: '~',
    themeLabel: 'dark',
  })
  assert.ok(neo.length >= 8)
  assert.equal(neo[neo.length - 1].kind, 'swatch')

  const metar = buildMetarLines(view, now)
  assert.equal(metar.length, 2)
  assert.match(metar[0].spans.map(s => s.text).join(''), /^METAR ZSHC \d{6}Z /)

  const lsPublic = buildLsLines(false)
  const lsAll = buildLsLines(true)
  assert.equal(lsPublic.length, VIRTUAL_DIRS.length + PUBLIC_VIRTUAL_FILES.length)
  assert.equal(lsAll.length, lsPublic.length + HIDDEN_VIRTUAL_FILES.length)

  const secret = buildCatLines('.secret', {})
  assert.ok(secret && secret.length > 0)
  assert.equal(buildCatLines('missing.txt', {}), null)

  const radar = buildRadarFrame(3, samplePitLane)
  assert.equal(radar.length, 12)
  for (const row of radar.slice(1)) {
    const text = row.spans.map(s => s.text).join('')
    assert.match(text, /^[\x20-\x7E]+$/)
  }
})

test('terminal auth helpers parse choices, validate emails, mask secrets and build banners', () => {
  assert.deepEqual(parseAuthMethodChoice(''), { kind: 'passkey' })
  assert.deepEqual(parseAuthMethodChoice('1'), { kind: 'passkey' })
  assert.deepEqual(parseAuthMethodChoice('passkey'), { kind: 'passkey' })
  assert.deepEqual(parseAuthMethodChoice('2'), { kind: 'password' })
  assert.deepEqual(parseAuthMethodChoice('password'), { kind: 'password' })
  assert.deepEqual(parseAuthMethodChoice('merak@merakt.cn'), {
    kind: 'email',
    email: 'merak@merakt.cn',
  })
  assert.deepEqual(parseAuthMethodChoice('nonsense'), { kind: 'invalid' })

  assert.equal(isValidEmailInput('merak@merakt.cn'), true)
  assert.equal(isValidEmailInput('not-an-email'), false)
  assert.equal(maskSecretInput('secret'), '••••••')

  const bannerPasskey = buildAuthBannerLines(true, 'stats')
  assert.ok(bannerPasskey.some(l => l.spans.some(s => s.text.includes('sudo stats'))))
  assert.ok(bannerPasskey.some(l => l.spans.some(s => s.text.includes('Passkey'))))

  const bannerNoPasskey = buildAuthBannerLines(false)
  assert.ok(bannerNoPasskey.some(l => l.spans.some(s => s.text.includes('administrator email'))))
})

test('expanded virtual files, tree, status, uptime, history, man, flights and autocomplete work', () => {
  for (const file of ['merak.profile', 'frequency.conf', '.pitwall-memo', '.env', '/etc/passwd']) {
    const lines = buildCatLines(file, { commit: 'ABC1234' }, samplePitLane)
    assert.ok(lines && lines.length > 0, `expected cat output for ${file}`)
  }

  const treePublic = buildTreeLines(false)
  const treeAll = buildTreeLines(true)
  assert.equal(treePublic.length, 1 + VIRTUAL_DIRS.length + PUBLIC_VIRTUAL_FILES.length)
  assert.equal(treeAll.length, treePublic.length + HIDDEN_VIRTUAL_FILES.length)

  const now = Date.UTC(2026, 11, 2, 12, 5, 0)
  const view = raceView(samplePitLane.map(({ tla, state, tyre }) => ({ tla, state, tyre })), now)
  const statusLines = buildStatusLines({
    meta: { environment: 'beta', commit: 'ABC1234', deployedAt: '2026-12-02T04:00:00Z' },
    raceView: view,
    cwd: '~',
    themeLabel: 'dark',
    isAdmin: true,
    locale: 'zh-CN',
  })
  const statusText = statusLines.map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(statusText.includes('BETA'))
  assert.ok(statusText.includes('ABC1234'))
  assert.ok(statusText.includes('ENGINEER'))

  const uptimeLines = buildUptimeLines(now - 95_000, now, { deployedAt: '2026-12-01T12:05:00Z' }, view)
  assert.ok(uptimeLines[0].spans.some(s => s.text.includes('1m 35s')))

  assert.ok(buildHistoryLines([])[0].spans[0].text.includes('empty'))
  assert.equal(buildHistoryLines(['help', 'neofetch']).length, 2)

  assert.ok(buildManLines('login').some(l => l.spans.some(s => s.text.includes('WebAuthn'))))
  assert.ok(buildManLines('unknown').some(l => l.spans.some(s => s.text.includes('No manual entry'))))
  assert.ok(buildFlightSummaryLines({ flightCount: 12, latestFlightNumber: 'CA1701', latestRoute: 'HGH -> PEK' }).length >= 3)

  assert.deepEqual(getAutocomplete('login --pa', [], samplePitLane), {
    ghost: 'sskey',
    bestMatch: 'login --passkey',
  })
  assert.deepEqual(getAutocomplete('lang e', [], samplePitLane), {
    ghost: 'n',
    bestMatch: 'lang en',
  })
  assert.deepEqual(getAutocomplete('man lo', [], samplePitLane), {
    ghost: 'gin',
    bestMatch: 'man login',
  })
  assert.deepEqual(getAutocomplete('squawk 00', [], samplePitLane), {
    ghost: '51',
    bestMatch: 'squawk 0051',
  })
})

test('easter eggs produce valid ASCII art, safe outputs and track discoveries', () => {
  const secretText = (buildCatLines('.secret', {}) || []).map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(secretText.includes('MERAK #051'))
  assert.ok(!secretText.includes('MARANELLO'))

  assert.ok(buildForzaLines(0).some(l => l.spans.some(s => s.text.includes('SCUDERIA #51'))))
  assert.ok(buildSquawkLines('7700')[0].spans.some(s => s.text.includes('MAYDAY')))
  assert.ok(buildSquawkLines('7600')[0].spans.some(s => s.text.includes('NORDO')))
  assert.ok(buildSquawkLines('7500')[0].spans.some(s => s.text.includes('fox')))
  assert.ok(buildSquawkLines('0051')[0].spans.some(s => s.text.includes('CAR #51')))
  assert.ok(buildSquawkLines('1200')[0].spans.some(s => s.text.includes('1090 MHz')))
  assert.ok(buildSquawkLines('9999')[0].spans.some(s => s.tone === 'red'))
  assert.ok(buildSquawkLines('')[0].spans.some(s => s.text.includes('Usage:')))

  const maydayStart = buildMaydayFrame(0).map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(maydayStart.includes('5525回到那一天'))
  assert.ok(!maydayStart.includes('JAY SHIN'))

  const maydayMid = buildMaydayFrame(12).map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(maydayMid.includes('JAY SHIN'))
  assert.ok(!maydayMid.includes('請輸入密碼:*********'))

  const maydayText = buildMaydayLines().map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(maydayText.includes('5525回到那一天'))
  assert.ok(maydayText.includes('55255'))
  assert.ok(maydayText.includes('請輸入密碼:*********'))
  assert.ok(maydayText.includes('JAY SHIN'))
  assert.ok(maydayText.includes('1997.3.29'))
  assert.ok(maydayText.includes('5521~5525'))
  assert.equal(buildMaydayFrame(MAYDAY_TOTAL_FRAMES).length, 24)

  for (let frame = 0; frame <= FLYBY_TOTAL_FRAMES; frame += 1) {
    const lines = buildFlybyFrame(frame)
    for (const line of lines.slice(1, 4)) {
      const text = line.spans.map(s => s.text).join('')
      assert.match(text, /^[\x20-\x7E]+$/)
      assert.ok(text.length <= 56, `flyby frame ${frame} too wide (${text.length})`)
    }
  }

  const foxLines = buildFoxLines()
  for (const row of foxLines.slice(0, 5)) {
    const text = row.spans.map(s => s.text).join('')
    assert.match(text, /^[\x20-\x7E]+$/)
    assert.ok(text.length <= 56, `fox art too wide (${text.length})`)
  }
  assert.ok(foxLines.map(l => l.spans.map(s => s.text).join('')).join('\n').includes('MARBLE FOX'))

  const dragonLines = buildDragonLines()
  for (const row of dragonLines.slice(0, 5)) {
    const text = row.spans.map(s => s.text).join('')
    assert.match(text, /^[\x20-\x7E]+$/)
    assert.ok(text.length <= 56, `dragon art too wide (${text.length})`)
  }
  assert.ok(dragonLines.map(l => l.spans.map(s => s.text).join('')).join('\n').includes('ASTRONIX'))

  for (let frame = 0; frame <= SL_TOTAL_FRAMES; frame += 1) {
    const lines = buildSlFrame(frame)
    for (const line of lines.slice(0, 6)) {
      const text = line.spans.map(s => s.text).join('')
      assert.match(text, /^[\x20-\x7E]+$/)
      assert.ok(text.length <= 56, `sl frame ${frame} too wide (${text.length})`)
    }
  }

  const matrix = buildMatrixFrame(MATRIX_TOTAL_FRAMES - 1)
  assert.equal(matrix.length, 9)

  assert.equal(gradeReactionTime(180).tone, 'purple')
  assert.equal(gradeReactionTime(240).tone, 'green')
  assert.equal(gradeReactionTime(320).tone, 'cyan')
  assert.equal(gradeReactionTime(450).tone, 'amber')
  assert.ok(buildLightsOutFrame({ phase: 'arming', lit: 3 }).some(l => l.spans.some(s => s.text.includes('[ * ] '))))
  assert.ok(buildLightsOutFrame({ phase: 'result', lit: 0, ms: 195, bestMs: 195 }).some(l => l.spans.some(s => s.text.includes('195 ms'))))

  assert.ok(buildCoffeeLines()[0].spans.some(s => s.text.includes('418')))
  assert.ok(buildEditorLines('vim')[0].spans.some(s => s.text.includes('trapped in vim')))
  assert.ok(buildSandwichLines(false)[0].spans.some(s => s.text.includes('Make it yourself')))
  assert.ok(buildSandwichLines(true)[0].spans.some(s => s.text.includes('focaccia')))
  assert.ok(buildFortuneLines(1).length === 1)
  assert.ok(buildAnswer42Lines()[0].spans[0].text.startsWith('42'))
  assert.ok(buildXyzzyLines()[0].spans[0].text.includes('Nothing happens'))

  const discovered = new Set<string>(['fox', 'dragon'])
  const unlock = formatEggUnlockLine('fox', discovered.size)
  assert.ok(unlock.spans.some(s => s.text.includes(`2/${EASTER_EGG_IDS.length}`)))
  const status = buildSecretsStatusLines(discovered)
  assert.equal(status.length, 1 + EASTER_EGG_IDS.length)
})

test('live METAR and ATIS builders format reports and support autocomplete', () => {
  const metarLines = buildLiveMetarLines(
    {
      station: 'ZSHC',
      fetchedAt: '2026-12-03T13:00:00.000Z',
      cached: false,
      offline: false,
      source: 'aviationweather.gov',
      metarRaw: 'ZSHC 031300Z 06010KT CAVOK 20/12 Q1018 NOSIG',
      tafRaw: 'TAF ZSHC 031100Z 0312/0418 06008KT CAVOK',
      metarSummary: {
        station: 'ZSHC',
        observedAt: '031300Z',
        wind: '060° 10 kt',
        visibility: 'CAVOK (>=10 km)',
        clouds: 'CAVOK',
        tempC: 20,
        dewpointC: 12,
        qnh: 'Q1018 (30.06 inHg)',
        flightCategory: 'VFR',
      },
    },
    { watch: true, includeTaf: true, now: Date.UTC(2026, 11, 3, 13, 0, 5) },
  )
  const metarText = metarLines.map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(metarText.includes('METAR ZSHC 031300Z [VFR] [AUTO 5M]'))
  assert.ok(metarText.includes('Wind 060° 10 kt'))
  assert.ok(metarText.includes('TAF ZSHC'))

  const atisLines = buildAtisLines({
    station: 'ZSHC',
    fetchedAt: '2026-12-03T13:00:00.000Z',
    cached: false,
    offline: false,
    source: 'aviationweather.gov',
    metarRaw: 'ZSHC 031300Z 06010KT CAVOK 20/12 Q1018 NOSIG',
    metarSummary: null,
    atis: {
      station: 'ZSHC',
      source: 'derived-metar',
      label: 'DERIVED FROM LIVE METAR',
      infoCode: 'A',
      frequency: '127.250 MHz',
      runways: '06 / 07',
      text: 'ZSHC (HANGZHOU XIAOSHAN) ATIS INFO A 031300Z.',
    },
  })
  const atisText = atisLines.map(l => l.spans.map(s => s.text).join('')).join('\n')
  assert.ok(atisText.includes('ATIS  ZSHC INFO A [DERIVED FROM LIVE METAR]'))
  assert.ok(atisText.includes('127.250 MHz'))
  assert.ok(atisText.includes('06 / 07'))

  assert.ok(buildManLines('atis').some(l => l.spans.some(s => s.text.includes('atis [ICAO]'))))
  assert.equal(getAutocomplete('metar kj', ['metar', 'atis'], []).bestMatch, 'metar KJFK')
  assert.equal(getAutocomplete('atis zs', ['metar', 'atis'], []).bestMatch, 'atis ZSHC')
})
