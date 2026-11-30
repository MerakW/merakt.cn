import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  formatStandbyElapsed,
  nextStandbyScene,
  parseStandbyScene,
  pickRandomStandbyScene,
  shouldAutoStandby,
} from '../src/lib/standby'

test('standby parsers normalize scene names safely', () => {
  assert.equal(parseStandbyScene('blue-flag'), 'blue-flag')
  assert.equal(parseStandbyScene('red-flag'), 'blue-flag')
  assert.equal(parseStandbyScene('in-pit'), 'in-pit')
  assert.equal(parseStandbyScene('other'), 'in-pit')
  assert.equal(parseStandbyScene(null), 'in-pit')
})

test('nextStandbyScene and pickRandomStandbyScene select between in-pit and blue-flag', () => {
  assert.equal(nextStandbyScene('in-pit'), 'blue-flag')
  assert.equal(nextStandbyScene('blue-flag'), 'in-pit')
  assert.equal(pickRandomStandbyScene(() => 0.1), 'in-pit')
  assert.equal(pickRandomStandbyScene(() => 0.9), 'blue-flag')
})

test('formatStandbyElapsed formats MM:SS and clamps invalid inputs', () => {
  assert.equal(formatStandbyElapsed(0), '00:00')
  assert.equal(formatStandbyElapsed(9), '00:09')
  assert.equal(formatStandbyElapsed(75.9), '01:15')
  assert.equal(formatStandbyElapsed(-12), '00:00')
  assert.equal(formatStandbyElapsed(Number.NaN), '00:00')
})

test('shouldAutoStandby allows public pages and blocks excluded routes or active states', () => {
  const base = {
    pathname: '/',
    hidden: false,
    hasOpenDialog: false,
    isEditing: false,
    arrivalPlaying: false,
    reducedMotion: false,
    mediaPlaying: false,
  }

  for (const pathname of ['/', '/flights', '/pit-wall', '/blog/hello', '/pit-lane']) {
    assert.equal(shouldAutoStandby({ ...base, pathname }), true, pathname)
  }

  for (const pathname of [
    '/manage',
    '/manage/maintenance',
    '/admin',
    '/admin/collections/posts',
    '/status-preview',
    '/red-flag-preview',
    '/design/standby',
  ]) {
    assert.equal(shouldAutoStandby({ ...base, pathname }), false, pathname)
  }

  for (const flag of [
    'hidden',
    'hasOpenDialog',
    'isEditing',
    'arrivalPlaying',
    'reducedMotion',
    'mediaPlaying',
  ] as const) {
    assert.equal(shouldAutoStandby({ ...base, [flag]: true }), false, flag)
  }
})
