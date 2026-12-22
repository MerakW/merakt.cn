export type SearchResultKind = 'post' | 'flight' | 'album' | 'trip'

export type SearchResultItem = {
  kind: SearchResultKind
  id: string
  title: string
  subtitle?: string
  meta?: string
  href: string
  score: number
}

export type SearchCandidate = Omit<SearchResultItem, 'score'> & {
  keywords: string
}

const MAX_PER_KIND = 5
const MAX_TOTAL = 16

export function normalizeSearchQuery(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 60)
}

export function rankSearchResults(query: string, candidates: SearchCandidate[]): SearchResultItem[] {
  const clean = normalizeSearchQuery(query).toLowerCase()
  if (!clean) return []
  const tokens = clean.split(' ').filter(Boolean)
  if (!tokens.length) return []

  const scored: SearchResultItem[] = []
  for (const candidate of candidates) {
    const titleLower = candidate.title.toLowerCase()
    const subLower = (candidate.subtitle || '').toLowerCase()
    const hay = `${titleLower} ${subLower} ${candidate.keywords.toLowerCase()}`

    if (!tokens.every(token => hay.includes(token))) continue

    let score = 10
    if (titleLower === clean) score += 120
    else if (titleLower.startsWith(clean)) score += 75
    else if (titleLower.includes(clean)) score += 45

    if (subLower.includes(clean)) score += 20
    for (const token of tokens) {
      if (titleLower.includes(token)) score += 15
      if (subLower.includes(token)) score += 6
    }

    scored.push({
      kind: candidate.kind,
      id: candidate.id,
      title: candidate.title,
      ...(candidate.subtitle ? { subtitle: candidate.subtitle } : {}),
      ...(candidate.meta ? { meta: candidate.meta } : {}),
      href: candidate.href,
      score,
    })
  }

  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))

  const perKind = new Map<SearchResultKind, number>()
  const picked: SearchResultItem[] = []
  for (const item of scored) {
    const count = perKind.get(item.kind) || 0
    if (count >= MAX_PER_KIND) continue
    perKind.set(item.kind, count + 1)
    picked.push(item)
    if (picked.length >= MAX_TOTAL) break
  }

  return picked
}
