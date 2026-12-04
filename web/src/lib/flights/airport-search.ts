import { airportMap, airports } from './airports'

export const POPULAR_AIRPORT_CODES = ['PEK', 'PKX', 'PVG', 'CAN', 'SZX', 'HGH'] as const

export type AirportOption = {
  iata: string
  city: string
  name: string
}

function toOption(iata: string): AirportOption | null {
  const airport = airportMap.get(iata)
  return airport ? { iata: airport.iata, city: airport.city, name: airport.name } : null
}

/** Look up a single airport by 3-letter IATA code. */
export function findAirportByCode(code: string): AirportOption | null {
  const normalized = code.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(normalized)) return null
  return toOption(normalized)
}

/** Popular origin airports for /visitors initial render, optionally including a requested ?base= code. */
export function popularAirports(extraCode?: string | null): AirportOption[] {
  const list: AirportOption[] = []
  const seen = new Set<string>()
  for (const code of POPULAR_AIRPORT_CODES) {
    const option = toOption(code)
    if (option) {
      seen.add(option.iata)
      list.push(option)
    }
  }
  if (extraCode) {
    const extra = findAirportByCode(extraCode)
    if (extra && !seen.has(extra.iata)) {
      list.push(extra)
    }
  }
  return list
}

/** Search airports by IATA prefix, city, or airport name with exact/prefix matches ranked first. */
export function searchAirports(query: string, limit = 25): AirportOption[] {
  const max = Math.max(1, Math.min(50, Number.isFinite(limit) ? Math.floor(limit) : 25))
  const q = query.trim().toLowerCase()
  if (!q) return popularAirports().slice(0, max)

  const exactIata: AirportOption[] = []
  const prefixIata: AirportOption[] = []
  const prefixCity: AirportOption[] = []
  const substringMatch: AirportOption[] = []

  for (const airport of airports) {
    const iata = airport.iata.toLowerCase()
    const city = airport.city.toLowerCase()
    const name = airport.name.toLowerCase()

    if (iata === q) {
      exactIata.push({ iata: airport.iata, city: airport.city, name: airport.name })
    } else if (iata.startsWith(q)) {
      prefixIata.push({ iata: airport.iata, city: airport.city, name: airport.name })
    } else if (city.startsWith(q)) {
      prefixCity.push({ iata: airport.iata, city: airport.city, name: airport.name })
    } else if (city.includes(q) || name.includes(q)) {
      substringMatch.push({ iata: airport.iata, city: airport.city, name: airport.name })
    }
  }

  return [...exactIata, ...prefixIata, ...prefixCity, ...substringMatch].slice(0, max)
}
