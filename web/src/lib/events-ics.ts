export type PublicEventItem = {
  id: number
  title: string
  slug: string
  start: string
  end: string
  timeZone: string
  location?: string | null
  description?: string | null
  cancelled: boolean
  url?: string | null
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

function formatIcsUtc(value: string, fallback: Date): string {
  const parsed = Date.parse(value)
  const date = Number.isFinite(parsed) ? new Date(parsed) : fallback
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function foldIcsLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line
  const parts: string[] = []
  let current = ''
  let limit = 75
  for (const ch of line) {
    const next = current + ch
    if (Buffer.byteLength(next, 'utf8') > limit) {
      parts.push(current)
      current = ' ' + ch
      limit = 75
    } else {
      current = next
    }
  }
  if (current) parts.push(current)
  return parts.join('\r\n')
}

export function buildEventsIcs(
  events: PublicEventItem[],
  origin: string,
  now = new Date(),
): string {
  const host = (() => {
    try {
      return new URL(origin).hostname
    } catch {
      return 'merakt.cn'
    }
  })()
  const stamp = formatIcsUtc(now.toISOString(), now)

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Merak Digital Paddock//Events Calendar//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Merak · Paddock Events',
  ]

  for (const event of events) {
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:event-${event.slug}@${host}`)
    lines.push(`DTSTAMP:${stamp}`)
    lines.push(`DTSTART:${formatIcsUtc(event.start, now)}`)
    lines.push(`DTEND:${formatIcsUtc(event.end, now)}`)
    lines.push(`SUMMARY:${escapeIcsText(event.title)}`)
    if (event.location) lines.push(`LOCATION:${escapeIcsText(event.location)}`)
    if (event.description) lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`)
    const link = event.url?.trim() || `${origin.replace(/\/+$/, '')}/merak#events`
    lines.push(`URL:${escapeIcsText(link)}`)
    lines.push(`STATUS:${event.cancelled ? 'CANCELLED' : 'CONFIRMED'}`)
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return lines.map(foldIcsLine).join('\r\n') + '\r\n'
}
