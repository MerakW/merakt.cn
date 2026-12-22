import { airportMap } from '@/lib/flights/airports'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

export interface ManualLocationOverride {
  mode: 'manual'
  city: string
  iata?: string
  latitude: number
  longitude: number
  timeZone: string
  note?: string
  updatedAt: string
}

export interface CurrentLocationInfo {
  mode: 'auto' | 'manual'
  iata: string
  city: string
  latitude: number
  longitude: number
  timeZone: string
  isHomeBase: boolean
  arrivedFrom?: string
  arrivedDate?: string
  note?: string
  updatedAt?: string
}

function locationFilePath(): string {
  return resolve(process.env.PROFILE_LOCATION_FILE || '.data/profile-location.json')
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export function normalizeManualLocation(input: unknown): ManualLocationOverride | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  const rawIata = typeof raw.iata === 'string' ? raw.iata.trim().toUpperCase().slice(0, 4) : ''
  const matchedAirport = rawIata ? airportMap.get(rawIata) : undefined

  const city = (typeof raw.city === 'string' ? raw.city.trim() : '') || matchedAirport?.city || ''
  if (!city || city.length > 40) return null

  const latNum =
    typeof raw.latitude === 'number'
      ? raw.latitude
      : typeof raw.latitude === 'string' && raw.latitude.trim() !== ''
        ? Number(raw.latitude)
        : matchedAirport?.latitude
  const lonNum =
    typeof raw.longitude === 'number'
      ? raw.longitude
      : typeof raw.longitude === 'string' && raw.longitude.trim() !== ''
        ? Number(raw.longitude)
        : matchedAirport?.longitude

  if (
    typeof latNum !== 'number' ||
    !Number.isFinite(latNum) ||
    latNum < -90 ||
    latNum > 90 ||
    typeof lonNum !== 'number' ||
    !Number.isFinite(lonNum) ||
    lonNum < -180 ||
    lonNum > 180
  ) {
    return null
  }

  const rawTz = (typeof raw.timeZone === 'string' ? raw.timeZone.trim() : '') || matchedAirport?.timeZone || 'Asia/Shanghai'
  const timeZone = isValidTimeZone(rawTz) ? rawTz : 'Asia/Shanghai'
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 60) : ''

  return {
    mode: 'manual',
    city,
    iata: rawIata || undefined,
    latitude: Math.round(latNum * 10000) / 10000,
    longitude: Math.round(lonNum * 10000) / 10000,
    timeZone,
    note: note || undefined,
    updatedAt: new Date().toISOString(),
  }
}

export async function getManualLocation(): Promise<ManualLocationOverride | null> {
  try {
    const raw = JSON.parse(await readFile(locationFilePath(), 'utf8'))
    if (!raw || raw.mode !== 'manual') return null
    const parsed = normalizeManualLocation(raw)
    if (!parsed) return null
    return {
      ...parsed,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : parsed.updatedAt,
    }
  } catch {
    return null
  }
}

export async function saveManualLocation(override: ManualLocationOverride): Promise<void> {
  const file = locationFilePath()
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, JSON.stringify(override, null, 2), { mode: 0o600 })
  await rename(temp, file)
}

export async function clearManualLocation(): Promise<void> {
  try {
    await unlink(locationFilePath())
  } catch {
    // Already cleared
  }
}
