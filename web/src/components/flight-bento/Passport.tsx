'use client'

import { useId, type ReactNode } from 'react'
import type { flightSouvenirs } from '@/lib/flights/souvenirs'

type AirportVisit = ReturnType<typeof flightSouvenirs>['airports'][number]

const cities: Record<string, { name: string; illustration: ReactNode }> = {
  PVG: {
    name: 'SHANGHAI PUDONG',
    illustration: (
      <>
        <path d="M-59 0h118M-53 0v-9h7V0m3 0v-15h6V0m31 0v-19h8V0m2 0v-25l6-5 6 5V0m-10-30 4-10 4 10m-4-10v-6M19 0v-39l12-4V0m-9-36h6l-3 9zM36 0q5-27-.5-52l10-3Q51-24 47 0M38-49l7-3M38 0q9-30 6-48M50 0v-12h5V0" />
        <path d="M-20-61v14m-2 8v15m4-15v15m-4 12-5 12m9-12 5 12m-7-12V0" />
        <circle cx="-20" cy="-43" r="4" />
        <circle cx="-20" cy="-18" r="7" />
        <path d="M-26-18h12m-9-25h6" />
      </>
    ),
  },
  HGH: {
    name: 'HANGZHOU XIAOSHAN',
    illustration: (
      <>
        <path d="M-58 0Q-37-17-17 0M-51 0q5-8 11 0m4 0q5-8 11 0M-18 0h76M-52-13l17-10 15 8 6-3M14-16l9-5 5 2 12-11 16 13M-1-56v-7" />
        {[0, 1, 2, 3, 4].map((i) => (
          <path
            key={i}
            transform={`translate(0 ${-44 + i * 10}) scale(${0.58 + i * 0.12} 1)`}
            d="M-13 9V0h26v9M-20-2Q-7-4 0-11 7-4 20-2L13 0h-26zM-6 3v4m6-4v4m6-4v4"
          />
        ))}
      </>
    ),
  },
}
const airportIllustration = (
  <>
    <path d="M-58 0h116M-46 0v-19h28V0m-21-19v-7h15v7M-9 0v-26h43V0M-3-26v-9h20v9M20-26v-18h8v18M14-44h20M-38-12h12m-12 6h12M-2-18h29M-2-10h29M42 0v-14h9V0" />
    <path d="m-29-45 17-5 18-16 6 1-11 13 20-3 5 4-26 7-10 10-5 1 6-11-15 3z" />
  </>
)

export default function Passport({
  airport,
  cityName,
  waves = true,
}: {
  airport: AirportVisit
  cityName?: string
  waves?: boolean
}) {
  const titleId = `stamp-title-${useId().replaceAll(':', '')}`
  const { code, firstDate } = airport
  const city = cities[code]
  return (
    <span aria-hidden="true" className="postmark">
      {waves && (
        <svg className="postmark-waves" viewBox="0 0 360 180" fill="none" preserveAspectRatio="none">
          {Array.from({ length: 24 }, (_, i) => (
            <path
              key={i}
              d={`M-5 ${57 + i * 3.7} C84 ${-15 + i * 6.2} 131 ${188 - i * 3.1} 224 ${91 + i * 1.6} S338 ${10 + i * 4} 380 ${42 + i * 3.5}`}
              stroke="currentColor"
              strokeWidth=".75"
            />
          ))}
        </svg>
      )}
      <svg className="postmark-seal" viewBox="-102 -102 204 204" fill="none" stroke="currentColor">
        <defs>
          <path id={titleId} d="M-77 0a77 77 0 0 1 154 0" />
        </defs>
        <circle r="96" strokeWidth="2.7" />
        <circle r="90" strokeWidth="1" />
        <circle r="69" strokeWidth="1.5" strokeDasharray="1.1 3.4" />
        <g fill="currentColor" stroke="none" textAnchor="middle">
          <text fontSize="14" fontWeight="650" letterSpacing="2.2">
            <textPath href={`#${titleId}`} startOffset="50%">
              {city?.name || cityName?.toUpperCase() || airport.code}
            </textPath>
          </text>
          <text y="41" className="stamp-iata">
            {code}
          </text>
          <text y="78" fontSize="13" fontWeight="600" letterSpacing="1.2">
            {firstDate.replaceAll('-', '.')}
          </text>
          {[-1, 1].map((i) => (
            <path
              key={i}
              transform={`translate(${i * 79} 1)`}
              d="M0-6 1.7-2 6-1.8 2.6 1.2 3.7 5.6 0 3.1 -3.7 5.6 -2.6 1.2 -6-1.8 -1.7-2Z"
            />
          ))}
        </g>
        <g strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" transform="translate(0 -5)">
          {city?.illustration ?? airportIllustration}
        </g>
        <path strokeWidth="1.5" d="M-41 50h82M-68 39l14 16m122-16L54 55" />
      </svg>
    </span>
  )
}
