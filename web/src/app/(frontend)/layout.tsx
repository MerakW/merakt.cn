import { arrivalBootScript, arrivalBootCSS } from '@/lib/site-arrival'
import localFont from 'next/font/local'
import { translatedNote } from '@/lib/i18n/content'
import Localized, { LocaleProvider } from '@/components/Localized'
import LanguageControl from '@/components/LanguageControl'
import SiteArrival from '@/components/SiteArrival'
import { getLocale, getTranslator } from '@/lib/i18n/server'
import FlightDeck from '@/components/FlightDeck'
import TowerControlLoader from '@/components/TowerControlLoader'
import { getPitLane } from '@/lib/pit-lane-server'
import { getLayoutFlightSummary } from '@/lib/flights/page-data'
import TeamRadio from '@/components/TeamRadio'
import RaceControl from '@/components/RaceControl'
import PaddockStandbyLoader from '@/components/PaddockStandbyLoader'
import { getPayload } from 'payload'
import { headers } from 'next/headers'
import config from '@payload-config'
import ArrowIcon from '@/components/ArrowIcon'
import { IMAGE_CDN_ORIGIN, imageURL } from '@/lib/assets'
import ThemeControl from '@/components/ThemeControl'
import SiteNav, { SiteToolsProvider } from '@/components/SiteNav'
import BetaBanner from '@/components/BetaBanner'
import { isBeta, siteOrigin } from '@/lib/site-env'
import { readThroughCache } from '@/lib/server-cache'
import { personJsonLd, serializeJsonLd, websiteJsonLd } from '@/lib/structured-data'
import type { Metadata } from 'next'
import './site.css'
import './flights.css'
import './flight-archive.css'
import './home-gallery.css'
import './personal.css'
import './journal-motion.css'
import './checkin-terminal.css'
import './cover-lounge.css'
import './aircraft.css'
import './theme.css'
import './home-depth.css'
import './paddock.css'
import './cockpit.css'
import './fursuit-friday.css'
import './pit-lane.css'
import './site-nav-mobile.css'
import './beta.css'
import './standby.css'
import './tower-terminal.css'

const barlow = localFont({ src: [
  { path: '../../../node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-500-normal.woff2', weight: '500' },
  { path: '../../../node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2', weight: '600' },
], variable: '--font-barlow', display: 'swap', preload: true, adjustFontFallback: false })
const plex = localFont({ src: '../../../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2', weight: '400', variable: '--font-plex', display: 'swap', preload: true, adjustFontFallback: false })

const useFormula1Woff2 = process.env.NEXT_PUBLIC_FORMULA1_WOFF2 === '1'
const formula1FontFaces = [['Regular',400],['Bold',700],['Black',900]].map(([variant,weight]) =>
  useFormula1Woff2
    ? `@font-face{font-family:Formula1;src:url("${imageURL(`/fonts/Formula1-${variant}.woff2`)}") format("woff2"),url("${imageURL(`/fonts/Formula1-${variant}.ttf`)}") format("truetype"),url("/fonts/Formula1-${variant}.ttf") format("truetype");font-weight:${weight};font-style:normal;font-display:swap}`
    : `@font-face{font-family:Formula1;src:url("${imageURL(`/fonts/Formula1-${variant}.ttf`)}") format("truetype"),url("/fonts/Formula1-${variant}.ttf") format("truetype");font-weight:${weight};font-style:normal;font-display:swap}`
).join('\n')

export const dynamic = 'force-dynamic'

const siteMetadata: Metadata = { title: { default: "@i18n:site.title@", template: '%s · Merak' }, description: "@i18n:site.description@", metadataBase: new URL(siteOrigin()), robots: isBeta ? { index: false, follow: false, nocache: true } : undefined, openGraph: { title: 'MERAK · DIGITAL PADDOCK', description: "@i18n:ui.flightsFursuitFridayAndEverydayStoriesHangzhou30@", url: siteOrigin(), siteName: 'Merak', locale: 'zh_CN', type: 'website', images: [{url: imageURL('/social/paddock-og.png'), width:1200, height:630, alt:"@i18n:ui.merakDigitalPaddockPass@"}] }, twitter: {card:'summary_large_image', images:[imageURL('/social/paddock-og.png')]}, icons: { icon: { url: imageURL('/images/card/merak-mark.svg'), type: 'image/svg+xml' }, apple: '/api/apple-touch-icon' } }

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator()
  const locale = await getLocale()
  const origin = siteOrigin()
  return { ...siteMetadata, title: { default: t("site.title"), template: '%s · Merak' }, description: t("site.description"), alternates: { types: { 'application/rss+xml': `${origin}/feed.xml` } }, openGraph: { ...siteMetadata.openGraph, locale: locale === 'en' ? 'en_US' : 'zh_CN', description: t("ui.flightsFursuitFridayAndEverydayStoriesHangzhou30"), images: [{url:imageURL('/social/paddock-og.png'),width:1200,height:630,alt:t("ui.merakDigitalPaddockPass")}] } }
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale()
  const payload = await getPayload({ config })
  const requestHeaders = await headers()
  const { user } = await payload.auth({ headers: requestHeaders }).catch(() => ({ user: null }))
  const [settings, notes, pitLane, flightSummary, adminCounts] = await Promise.all([
    readThroughCache(`site:settings:${isBeta ? 'beta' : 'prod'}`, 30_000, () =>
      payload.findGlobal({ slug: 'site-settings', overrideAccess: false, depth: 0 }),
    ),
    readThroughCache(`site:latest-note:${isBeta ? 'beta' : 'prod'}`, 30_000, () =>
      payload.find({ collection:'notes',limit:1,sort:'-date',depth:0,overrideAccess:false }),
    ),
    getPitLane(payload),
    getLayoutFlightSummary(),
    user
      ? Promise.all([
          payload.count({ collection: 'posts', overrideAccess: false, user }),
          payload.count({ collection: 'albums', overrideAccess: false, user }),
          payload.count({ collection: 'media', overrideAccess: false, user }),
          payload.count({ collection: 'flights', overrideAccess: false, user }),
          payload.count({ collection: 'checkins', where: { status: { equals: 'pending' } }, overrideAccess: false, user }),
        ])
      : Promise.resolve(null),
  ])
  const adminStats = adminCounts
    ? {
        posts: adminCounts[0].totalDocs,
        albums: adminCounts[1].totalDocs,
        media: adminCounts[2].totalDocs,
        flights: adminCounts[3].totalDocs,
        pendingCheckins: adminCounts[4].totalDocs,
      }
    : undefined
  const latestFlight = flightSummary.latest
  const latestNote = translatedNote(notes.docs[0], locale)
  const standbyFlight = latestFlight ? { number: latestFlight.flightNumber || '', from: latestFlight.from, to: latestFlight.to, date: latestFlight.date, aircraft: latestFlight.aircraftCode || latestFlight.aircraft || undefined } : undefined
  const standbyNote = latestNote ? { text: latestNote.text, date: latestNote.date } : undefined
  const commit = process.env.NEXT_PUBLIC_COMMIT_SHA || ''
  const towerSiteMeta = {
    flightCount: flightSummary.count,
    commit: commit ? commit.slice(0,7).toUpperCase() : 'LOCAL',
    latestRoute: latestFlight ? `${latestFlight.from} -> ${latestFlight.to}` : undefined,
    latestFlightNumber: latestFlight?.flightNumber || undefined,
    latestNote: standbyNote,
    environment: (isBeta ? 'beta' : process.env.NEXT_PUBLIC_LOCAL_MEDIA === '1' ? 'local' : 'production') as 'production' | 'beta' | 'local',
    deployedAt: process.env.DEPLOYED_AT || process.env.NEXT_PUBLIC_BUILD_AT || undefined,
    userName: user?.name || undefined,
  }
  const origin = siteOrigin()
  const structuredData = [websiteJsonLd(origin), personJsonLd(origin)]
  return <html className={`${barlow.variable} ${plex.variable}`} lang={locale} suppressHydrationWarning><head><style>{arrivalBootCSS}</style><script dangerouslySetInnerHTML={{__html:arrivalBootScript}}/>{IMAGE_CDN_ORIGIN && <link rel="preconnect" href={IMAGE_CDN_ORIGIN} crossOrigin="anonymous"/>}<link rel="preload" href={imageURL(useFormula1Woff2 ? '/fonts/Formula1-Black.woff2' : '/fonts/Formula1-Black.ttf')} as="font" type={useFormula1Woff2 ? 'font/woff2' : 'font/ttf'} crossOrigin="anonymous" fetchPriority="high"/><link rel="preload" href={imageURL(useFormula1Woff2 ? '/fonts/Formula1-Bold.woff2' : '/fonts/Formula1-Bold.ttf')} as="font" type={useFormula1Woff2 ? 'font/woff2' : 'font/ttf'} crossOrigin="anonymous"/><style dangerouslySetInnerHTML={{__html:formula1FontFaces}}/><script type="application/ld+json" dangerouslySetInnerHTML={{__html:serializeJsonLd(structuredData)}}/><script dangerouslySetInnerHTML={{__html:`try{var t=sessionStorage.getItem('merak-visit-theme');document.documentElement.dataset.theme=t==='dark'||t==='light'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.telemetry=String(sessionStorage.getItem('merak-telemetry')==='true');sessionStorage.removeItem('merak-cockpit');if(sessionStorage.getItem('merak-flight-deck')==='1'){document.documentElement.dataset.cockpit='flight';document.documentElement.dataset.theme='dark'}}catch(e){document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}`}} /></head><body><BetaBanner /><SiteArrival /><LocaleProvider locale={locale}><Localized>
    <a className="skip-link" href="#main">{"@i18n:site.skipToContent@"}</a>
    <SiteToolsProvider tools={<><RaceControl mode={settings.trackMode} forza={settings.forzaFerrari} /><ThemeControl /><LanguageControl adminLocaleCookie={`${payload.config.cookiePrefix}-lng`} /></>}>
    <header className="site-nav"><a className="brand" href="/" aria-label="@i18n:site.homeLabel@"><span className="brand-wings" aria-hidden="true">//</span><span className="brand-word">MERAK</span><span className="brand-caption">DIGITAL<br />PADDOCK</span></a><SiteNav /></header>
    <FlightDeck />
    <main className="site-main" id="main" tabIndex={-1}>{children}</main>
    </SiteToolsProvider>
    <TowerControlLoader latestFlight={latestFlight?.id?{id:latestFlight.id,number:latestFlight.flightNumber||""}:undefined} pitLane={pitLane.map(({tla,name,state,frequency,tyre})=>({tla,name,state,frequency,tyre}))} siteMeta={towerSiteMeta} isAdmin={Boolean(user)} adminStats={adminStats} adminLocaleCookie={`${payload.config.cookiePrefix}-lng`} />
    <TeamRadio note={latestNote} />
    <PaddockStandbyLoader latestFlight={standbyFlight} latestNote={standbyNote} />
    <footer className="site-footer">
      <div className="footer-identity"><strong>MERAK.</strong><span>{"@i18n:site.motto@"}</span><a className="footer-revision" href="https://github.com/MerakW/merakt.cn"><span className="footer-repo"><img src={imageURL('/images/card/github.svg')} width="13" height="13" alt="" />GitHub</span><span className="footer-build"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h6m8 0h6"/><circle cx="12" cy="12" r="4"/></svg>BUILD / {commit ? commit.slice(0,7).toUpperCase() : 'LOCAL'}</span></a></div>
      <div className="footer-links">

        <a href="/trips">TRIPS</a><a href="/feed.xml">RSS</a><a href="/pit-wall">PIT WALL</a><a href="/pit-lane">PIT LANE</a><a href="https://status.merakt.cn/status/main">{"@i18n:site.status@ "}<ArrowIcon direction="up-right" /></a><a href="https://beian.miit.gov.cn/">{"@i18n:ui.icp20230067291@"}</a>
      </div>
    </footer>
  </Localized></LocaleProvider></body></html>
}
