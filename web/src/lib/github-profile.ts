import { telemetryIntervalMs } from './telemetry-intervals'

export const GITHUB_USERNAME = 'MerakW'
export const GITHUB_PROFILE_URL = 'https://github.com/MerakW'

const DEFAULT_TIMEOUT_MS = 5000

export interface GitHubRepoSummary {
  name: string
  url: string
  language: string | null
  stars: number
  pushedAt: string | null
}

export interface GitHubContributionDay {
  date: string
  level: 0 | 1 | 2 | 3 | 4
}

export interface GitHubProfilePayload {
  username: string
  profileUrl: string
  status: 'ok' | 'unavailable'
  publicRepos: number | null
  followers: number | null
  totalStars: number | null
  totalContributions: number | null
  contributions: GitHubContributionDay[]
  latestRepo: GitHubRepoSummary | null
  fetchedAt: string
  cached: boolean
}

interface CacheEntry {
  fetchedAtMs: number
  payload: GitHubProfilePayload
}

let cachedGithub: CacheEntry | null = null

export function clearGitHubProfileCache(): void {
  cachedGithub = null
}

export function parseGitHubContributionsHtml(html: string): {
  totalContributions: number | null
  contributions: GitHubContributionDay[]
} {
  if (!html) return { totalContributions: null, contributions: [] }

  const totalMatch = html.match(/([\d,]+)\s+contributions?\s+in\s+the\s+last\s+year/i)
  const totalContributions = totalMatch
    ? Number.parseInt(totalMatch[1].replaceAll(',', ''), 10)
    : null

  const dayMap = new Map<string, 0 | 1 | 2 | 3 | 4>()
  const regex = /data-date="(\d{4}-\d{2}-\d{2})"[^>]*data-level="([0-4])"/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(html)) !== null) {
    const level = Number.parseInt(match[2], 10)
    if (level >= 0 && level <= 4) {
      dayMap.set(match[1], level as 0 | 1 | 2 | 3 | 4)
    }
  }

  const sorted = [...dayMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, level]) => ({ date, level }))

  // Return the most recent 112 days (16 full weeks) for crisp Bento heatmap display
  return {
    totalContributions: Number.isFinite(totalContributions) ? totalContributions : null,
    contributions: sorted.slice(-112),
  }
}

export function parseGitHubPayloads(
  userJson: unknown,
  reposJson: unknown,
  contributionsHtml = '',
  now = Date.now(),
): GitHubProfilePayload | null {
  if (!userJson || typeof userJson !== 'object') return null
  const u = userJson as { login?: unknown; public_repos?: unknown; followers?: unknown; html_url?: unknown }
  if (typeof u.login !== 'string' || !u.login) return null

  const repos = Array.isArray(reposJson) ? reposJson : []
  const validRepos = repos
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map(r => ({
      name: String(r.name ?? '').trim(),
      url: typeof r.html_url === 'string' ? r.html_url : GITHUB_PROFILE_URL,
      language: typeof r.language === 'string' && r.language.trim() ? r.language.trim() : null,
      stars: typeof r.stargazers_count === 'number' && Number.isFinite(r.stargazers_count) ? r.stargazers_count : 0,
      pushedAt: typeof r.pushed_at === 'string' ? r.pushed_at : null,
      fork: Boolean(r.fork),
    }))
    .filter(r => r.name.length > 0)

  const totalStars = validRepos.reduce((acc, r) => acc + r.stars, 0)
  const latest = validRepos.find(r => !r.fork) ?? validRepos[0] ?? null
  const { totalContributions, contributions } = parseGitHubContributionsHtml(contributionsHtml)

  return {
    username: u.login,
    profileUrl: typeof u.html_url === 'string' ? u.html_url : GITHUB_PROFILE_URL,
    status: 'ok',
    publicRepos: typeof u.public_repos === 'number' && Number.isFinite(u.public_repos) ? u.public_repos : null,
    followers: typeof u.followers === 'number' && Number.isFinite(u.followers) ? u.followers : null,
    totalStars,
    totalContributions,
    contributions,
    latestRepo: latest
      ? {
          name: latest.name,
          url: latest.url,
          language: latest.language,
          stars: latest.stars,
          pushedAt: latest.pushedAt,
        }
      : null,
    fetchedAt: new Date(now).toISOString(),
    cached: false,
  }
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Merakt.cn-Paddock/1.0 (+https://merakt.cn/merak)',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

async function fetchText(url: string, timeoutMs: number): Promise<string> {
  const res = await fetch(url, {
    headers: {
      Accept: 'text/html',
      'User-Agent': 'Merakt.cn-Paddock/1.0 (+https://merakt.cn/merak)',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

export function parseJogruberContributionsJson(data: unknown): {
  totalContributions: number | null
  contributions: GitHubContributionDay[]
} {
  if (!data || typeof data !== 'object') return { totalContributions: null, contributions: [] }
  const raw = data as { total?: Record<string, unknown>; contributions?: unknown }
  const list = Array.isArray(raw.contributions) ? raw.contributions : []
  const days: GitHubContributionDay[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const d = item as { date?: unknown; level?: unknown }
    if (typeof d.date === 'string' && typeof d.level === 'number' && d.level >= 0 && d.level <= 4) {
      days.push({ date: d.date, level: Math.round(d.level) as 0 | 1 | 2 | 3 | 4 })
    }
  }
  const totalLast = raw.total && typeof raw.total.lastYear === 'number' ? raw.total.lastYear : null
  return {
    totalContributions: totalLast,
    contributions: days.slice(-112),
  }
}

export async function fetchGitHubProfile(options: {
  refresh?: boolean
  timeoutMs?: number
  fetcher?: (url: string, timeoutMs: number) => Promise<unknown>
  textFetcher?: (url: string, timeoutMs: number) => Promise<string>
} = {}): Promise<GitHubProfilePayload> {
  const now = Date.now()
  if (!options.refresh && cachedGithub && now - cachedGithub.fetchedAtMs < telemetryIntervalMs.github) {
    return { ...cachedGithub.payload, cached: true }
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const contribTimeoutMs = options.timeoutMs ?? Math.max(timeoutMs, 8500)
  const loader = options.fetcher ?? fetchJson
  const htmlLoader = options.textFetcher ?? fetchText

  try {
    const [userRes, reposRes, contribHtmlRes, contribJsonRes] = await Promise.allSettled([
      loader(`https://api.github.com/users/${GITHUB_USERNAME}`, timeoutMs),
      loader(`https://api.github.com/users/${GITHUB_USERNAME}/repos?sort=pushed&per_page=10`, timeoutMs),
      htmlLoader(`https://github.com/users/${GITHUB_USERNAME}/contributions`, contribTimeoutMs),
      loader(`https://github-contributions-api.jogruber.de/v4/${GITHUB_USERNAME}?y=last`, contribTimeoutMs),
    ])

    const userJson = userRes.status === 'fulfilled' ? userRes.value : null
    const reposJson = reposRes.status === 'fulfilled' ? reposRes.value : []
    const contribHtml = contribHtmlRes.status === 'fulfilled' ? contribHtmlRes.value : ''

    const parsed = parseGitHubPayloads(userJson, reposJson, contribHtml, now)
    if (!parsed) throw new Error('Invalid GitHub response')

    // Fallback to jogruber JSON API if github.com HTML timed out (common from mainland China servers)
    if (parsed.contributions.length === 0 && contribJsonRes.status === 'fulfilled') {
      const alt = parseJogruberContributionsJson(contribJsonRes.value)
      if (alt.contributions.length > 0) {
        parsed.contributions = alt.contributions
        if (parsed.totalContributions === null) parsed.totalContributions = alt.totalContributions
      }
    }
    // Preserve last known good heatmap if both contribution upstreams momentarily fail
    if (parsed.contributions.length === 0 && cachedGithub?.payload.contributions.length) {
      parsed.contributions = cachedGithub.payload.contributions
      if (parsed.totalContributions === null) {
        parsed.totalContributions = cachedGithub.payload.totalContributions
      }
    }

    cachedGithub = { fetchedAtMs: now, payload: parsed }
    return parsed
  } catch {
    if (cachedGithub) {
      return { ...cachedGithub.payload, cached: true }
    }
    return unavailableGitHubProfile(now)
  }
}

export function unavailableGitHubProfile(now = Date.now()): GitHubProfilePayload {
  return {
    username: GITHUB_USERNAME,
    profileUrl: GITHUB_PROFILE_URL,
    status: 'unavailable',
    publicRepos: null,
    followers: null,
    totalStars: null,
    totalContributions: null,
    contributions: [],
    latestRepo: null,
    fetchedAt: new Date(now).toISOString(),
    cached: false,
  }
}
