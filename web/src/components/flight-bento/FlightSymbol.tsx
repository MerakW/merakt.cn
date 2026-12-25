import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

// SF Pro Display's private-use characters. Only request a local face, never a font URL.
const glyphs = {
  ellipsis: '\u{100360}',
  'house.fill': '\u{10039f}',
  airplane: '\u{100453}',
  'pawprint.fill': '\u{100f9f}',
  magnifyingglass: '\u{1002ab}',
  'square.grid.2x2.fill': '\u{102f0d}',
  'book.closed.fill': '\u{10091f}',
  'star.fill': '\u{1002c3}',
  'book.fill': '\u{10025b}',
  'person.2.fill': '\u{10026c}',
  'flag.checkered': '\u{10164c}',
  'person.crop.circle': '\u{10026d}',
  'antenna.radiowaves.left.and.right': '\u{100580}',
} as const
const Symbols = createContext<ReadonlySet<string>>(new Set())
export function FlightSymbols({ children }: { children: ReactNode }) {
  const [available, setAvailable] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let active = true
    document.fonts.load('500 24px FlightSymbols').then(
      (faces) => {
        if (!active || !faces.length) return
        // Older SF Pro releases may lack a newer glyph. Never show a missing-character box.
        const ctx = document.createElement('canvas').getContext('2d')
        if (!ctx) return
        ctx.font = '500 32px FlightSymbols'
        const missing = ctx.measureText('\u{10fffd}')
        setAvailable(
          new Set(
            Object.values(glyphs).filter((char) => {
              const m = ctx.measureText(char)
              return (
                m.width !== missing.width || m.actualBoundingBoxAscent !== missing.actualBoundingBoxAscent
              )
            }),
          ),
        )
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [])
  return <Symbols.Provider value={available}>{children}</Symbols.Provider>
}

const shapes = {
  ellipsis: (
    <>
      {[4, 12, 20].map((cx) => (
        <circle key={cx} cx={cx} cy="12" r="2.25" />
      ))}
    </>
  ),
  'book.fill': (
    <path d="M1 5c3-1.8 7-1.8 10 .1v15c-2.7-1.8-6.3-2-10-.3zm22 0c-3-1.8-7-1.8-10 .1v15c2.7-1.8 6.3-2 10-.3z" />
  ),
  'person.2.fill': (
    <>
      <circle cx="9" cy="8" r="3.8" />
      <circle cx="17" cy="8.5" r="3" />
      <path d="M1 20c0-9 16-9 16 0zm14-6.5c4-1.8 8 1.4 8 5.5h-4c-.4-2.8-2-4.5-4-5.5Z" />
    </>
  ),
  'flag.checkered': (
    <path d="M3 3h2v18H3zm2 0h4v4H5zm8 0h4v4h-4zm-4 4h4v4H9zm8 0h4v4h-4zM5 11h4v4H5zm8 0h4v4h-4z" />
  ),
  'person.crop.circle': (
    <>
      <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="9" r="3.6" />
      <path d="M5 19c1-6.5 13-6.5 14 0q-7 6-14 0" />
    </>
  ),
  'antenna.radiowaves.left.and.right': (
    <>
      <circle cx="12" cy="10" r="2.5" />
      <path
        d="M12 12v10M7.8 5.8a6 6 0 0 0 0 8.4m8.4 0a6 6 0 0 0 0-8.4M5 3a10 10 0 0 0 0 14m14 0a10 10 0 0 0 0-14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </>
  ),

  'house.fill': (
    <path d="M1 10 11 2a1.5 1.5 0 0 1 2 0l4 3.2V3h2v3.8l4 3.2-1.3 1.6L12 3.9l-9.7 7.7ZM4 12l8-6.3 8 6.3v8q0 1-1 1h-5v-6h-4v6H5q-1 0-1-1Z" />
  ),
  airplane: (
    <path d="M2 7h1.6l2.9 3.4 4.2-.2L7.5 2H10l6 8.1h4.3c3.6 0 3.6 3.8 0 3.8H16L10 22H7.5l3.2-8.2-4.2-.2L3.6 17H2l1-5Z" />
  ),
  'pawprint.fill': (
    <>
      <ellipse cx="4" cy="9.5" rx="2.4" ry="3.4" />
      <ellipse cx="9" cy="5" rx="2.4" ry="3.4" />
      <ellipse cx="15" cy="5" rx="2.4" ry="3.4" />
      <ellipse cx="20" cy="9.5" rx="2.4" ry="3.4" />
      <path d="M4 18Q12 3 20 18Q21 24 12 21Q3 24 4 18" />
    </>
  ),
  magnifyingglass: (
    <path
      d="M17.8 10.3a7.5 7.5 0 1 0-15 0 7.5 7.5 0 0 0 15 0Zm-2 5.5 5.7 5.7"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
  ),
  'square.grid.2x2.fill': (
    <>
      {[2, 13].map((x) =>
        [2, 13].map((y) => <rect key={x + y * 24} x={x} y={y} width="9" height="9" rx="2" />),
      )}
    </>
  ),
  'book.closed.fill': (
    <path fillRule="evenodd" d="M4 5q0-3 3-3h13v20H7q-3 0-3-3zm4-1v12h1.5V4zm10 14H7a1 1 0 0 0 0 2h11Z" />
  ),
  'star.fill': <path d="m12 1 3.2 7.1 7.8.9-5.8 5.4 1.6 7.6-6.8-3.9L5.2 22l1.6-7.6L1 9l7.8-.9Z" />,
}

export default function FlightSymbol({ name }: { name: keyof typeof shapes }) {
  if (useContext(Symbols).has(glyphs[name]))
    return (
      <span className="sf-symbol" aria-hidden="true">
        {glyphs[name]}
      </span>
    )
  return (
    <svg aria-hidden="true" className="flight-symbol" viewBox="0 0 24 24" fill="currentColor">
      {shapes[name]}
    </svg>
  )
}
