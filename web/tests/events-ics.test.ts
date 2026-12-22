import test from 'node:test'
import assert from 'node:assert/strict'
import { buildEventsIcs } from '../src/lib/events-ics'

test('buildEventsIcs formats RFC 5545 VCALENDAR with escaping and cancelled status', () => {
  const ics = buildEventsIcs(
    [
      {
        id: 1,
        title: 'Hangzhou Meetup, #51; Pit Lane',
        slug: 'hgh-meetup',
        start: '2026-12-20T06:00:00.000Z',
        end: '2026-12-20T10:00:00.000Z',
        timeZone: 'Asia/Shanghai',
        location: 'West Lake, Hangzhou',
        description: 'Line A\nLine B',
        cancelled: false,
        url: 'https://merakt.cn/merak#events',
      },
      {
        id: 2,
        title: 'Cancelled Track Day',
        slug: 'track-cancelled',
        start: '2026-12-25T02:00:00.000Z',
        end: '2026-12-25T05:00:00.000Z',
        timeZone: 'Asia/Shanghai',
        cancelled: true,
      },
    ],
    'https://merakt.cn',
    new Date('2026-12-09T00:00:00Z'),
  )

  assert.match(ics, /^BEGIN:VCALENDAR\r\n/)
  assert.match(ics, /UID:event-hgh-meetup@merakt\.cn/)
  assert.match(ics, /SUMMARY:Hangzhou Meetup\\, #51\\; Pit Lane/)
  assert.match(ics, /DESCRIPTION:Line A\\nLine B/)
  assert.match(ics, /STATUS:CONFIRMED/)
  assert.match(ics, /STATUS:CANCELLED/)
  assert.match(ics, /END:VCALENDAR\r\n$/)
})
