import test from 'node:test'
import assert from 'node:assert/strict'
import { raceClock, raceView } from '../src/lib/pit-race'
import type { TowerBox } from '../src/lib/pit-lane'
import {
  BOOT_ART,
  buildAdminStatsLines,
  buildBootLines,
  buildCatLines,
  buildLsLines,
  buildMetarLines,
  buildNeofetchLines,
  buildRadarFrame,
  buildSudoHelpLines,
  formatColoredRaceTable,
  getAutocomplete,
  parseCommandLine,
  resolveCdPath,
  routeToCwd,
  shellIdentity,
} from '../src/lib/tower-shell'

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
  assert.equal(lsAll.length, lsPublic.length + 1)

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
