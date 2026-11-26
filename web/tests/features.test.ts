import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveFeature } from '../src/lib/features'

const flags = { flags: [
  { key: 'new-gallery', production: false, beta: true },
  { key: 'production-only', production: true, beta: false },
  { key: 'both', production: true, beta: true },
  { key: 'neither', production: false, beta: false },
] }

test('feature switches read the column for the current environment', () => {
  assert.equal(resolveFeature(flags, 'new-gallery', 'beta'), true)
  assert.equal(resolveFeature(flags, 'new-gallery', 'production'), false)
  assert.equal(resolveFeature(flags, 'production-only', 'production'), true)
  assert.equal(resolveFeature(flags, 'production-only', 'beta'), false)
  assert.equal(resolveFeature(flags, 'both', 'beta'), true)
  assert.equal(resolveFeature(flags, 'both', 'production'), true)
  assert.equal(resolveFeature(flags, 'neither', 'beta'), false)
})

test('unknown or missing flags fail closed', () => {
  assert.equal(resolveFeature(flags, 'not-configured', 'beta'), false)
  assert.equal(resolveFeature(null, 'new-gallery', 'beta'), false)
  assert.equal(resolveFeature({}, 'new-gallery', 'production'), false)
  assert.equal(resolveFeature({ flags: null }, 'new-gallery', 'beta'), false)
})
