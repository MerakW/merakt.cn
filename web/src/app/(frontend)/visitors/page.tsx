import LiquidGlassDock from '@/components/LiquidGlassDock'
import { translatedMetadata } from '@/lib/i18n/server'
import Localized from '@/components/Localized'
import TitleReveal from '@/components/TitleReveal'
import { getPayload } from 'payload'
import config from '@payload-config'
import { popularAirports } from '@/lib/flights/airport-search'
import CheckinDesk from '@/components/CheckinDesk'
export const dynamic = 'force-dynamic'
export async function generateMetadata() { return translatedMetadata({ title:"@i18n:nav.lounge@", description:"@i18n:ui.beforeTheNextJourneyLeaveYourNameAnd@", alternates: { canonical: '/visitors' } }) }
export default async function VisitorsPage({ searchParams }: { searchParams: Promise<{ base?: string }> }) {
  const payload=await getPayload({config})
  const [{docs}, params]=await Promise.all([
    payload.find({collection:'checkins',overrideAccess:false,depth:0,limit:30,sort:'-createdAt'}),
    searchParams,
  ])
  return <Localized><div className="waiting-room lounge-room"><LiquidGlassDock active="/visitors" /><header className="lounge-heading"><p className="kicker">MERAK / THE WAITING ROOM</p><div><h1><TitleReveal text="@i18n:ui.destination@" /><br /><TitleReveal text="@i18n:ui.hangzhou@" /></h1></div></header><CheckinDesk airports={popularAirports(params.base)} entries={docs.map(e=>({id:e.id,name:e.name,message:e.message,date:e.createdAt.slice(0,10)}))} /></div></Localized>
}
