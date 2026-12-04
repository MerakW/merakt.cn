'use client'
import Localized from '@/components/Localized'
import { teams, teamColors, teamLogos, teamLogoSize } from '@/lib/paddock'
import WestLakeCircuit from '@/components/WestLakeCircuit'
import { saveVisitorPass } from '@/lib/save-visitor-pass'
import ArrowIcon from '@/components/ArrowIcon'
import PlaneIcon from '@/components/PlaneIcon'

import { imageURL } from '@/lib/assets'
import { useState, useEffect, type CSSProperties } from 'react'
type Entry = { id:number; name:string; message:string; date:string }
type Airport = { iata:string; city:string; name:string }
function mergeAirports(prev: Airport[], incoming: Airport[]): Airport[] {
  if (!incoming.length) return prev
  const map = new Map(prev.map(a => [a.iata, a]))
  let changed = false
  for (const item of incoming) {
    if (!map.has(item.iata)) {
      map.set(item.iata, item)
      changed = true
    }
  }
  return changed ? [...map.values()] : prev
}
export default function CheckinDesk({ entries, airports }: { entries:Entry[]; airports:Airport[] }) {
  const [knownAirports,setKnownAirports]=useState<Airport[]>(airports)
  const [saving,setSaving]=useState(false), [download,setDownload]=useState('')
  useEffect(()=>()=>{if(download)URL.revokeObjectURL(download)},[download])
  const [view,setView]=useState<'pass'|'wall'>('pass')
  const [name,setName]=useState(''), [base,setBase]=useState(''), [message,setMessage]=useState('')
  const [issued,setIssued]=useState(false), [busy,setBusy]=useState(false), [sent,setSent]=useState(false), [error,setError]=useState('')
  const [mode,setMode]=useState<'flight'|'race'>('flight'), [team,setTeam]=useState<string>('Ferrari'), [passId,setPassId]=useState('')
  useEffect(()=>{
    const raw=new URLSearchParams(window.location.search).get('base')?.trim().toUpperCase()
    if(!raw||!/^[A-Z]{3}$/.test(raw))return
    if(airports.some(a=>a.iata===raw)){setBase(raw);return}
    const controller=new AbortController()
    void fetch(`/api/airports?code=${encodeURIComponent(raw)}`,{signal:controller.signal})
      .then(res=>res.ok?res.json():null)
      .then((data:{airport?:Airport}|null)=>{
        if(data?.airport){setKnownAirports(prev=>mergeAirports(prev,[data.airport!]));setBase(data.airport.iata)}
      })
      .catch(()=>{})
    return()=>controller.abort()
  },[airports])
  useEffect(()=>{
    const q=base.trim()
    if(!q)return
    const controller=new AbortController()
    const timer=setTimeout(()=>{
      void fetch(`/api/airports?q=${encodeURIComponent(q)}`,{signal:controller.signal})
        .then(res=>res.ok?res.json():null)
        .then((data:{airports?:Airport[]}|null)=>{
          if(data?.airports?.length)setKnownAirports(prev=>mergeAirports(prev,data.airports!))
        })
        .catch(()=>{})
    },150)
    return()=>{clearTimeout(timer);controller.abort()}
  },[base])
  const race = mode === 'race'
  const airport=knownAirports.find(a=>a.iata===base.toUpperCase().trim())
  const code=airport?.iata || '–––'
  const pass=<Localized><div className={`visitor-boarding-pass airways-pass ${issued?'pass-issued':''}`}>
    <div className="pass-band"><div className="airways-brand"><img src={imageURL('/images/card/merak-mark.svg')} width={32} height={29} alt="" /><span>MERAK AIRWAYS<small>THE PAW-LACE™ SUITE</small></span></div><span>{"@i18n:ui.boardingPass@"}<br />BOARDING PASS</span></div>
    <div className="airways-body"><div className="pass-main"><div className="pass-passenger"><span>{"@i18n:ui.passenger@"}</span><strong>{name.trim()?<span data-i18n="off">{name.trim()}</span>:"@i18n:ui.yourName@"}</strong></div>
    <div className="pass-route"><div><strong>{code}</strong><span>{airport?.city||"@i18n:ui.yourHomeAirport@"}</span></div><div className="pass-flight-line" aria-hidden="true"><PlaneIcon /></div><div><strong>HGH</strong><span>{"@i18n:ui.hangzhouXiaoshan@"}</span></div></div>
    <div className="pass-details"><div><span>{"@i18n:ui.flight@"}</span><b>MK 518</b></div><div><span>{"@i18n:ui.gate@"}</span><b>HELLO</b></div><div><span>{"@i18n:ui.seat@"}</span><b>1A</b></div></div>
    <div className="pass-lounge"><span>{"@i18n:ui.loungeAccess@"}</span><p data-i18n="off">{message.trim()||'—'}</p></div></div>
    <aside className="visitor-pass-stub" aria-label="@i18n:ui.boardingPassStub@"><span>{"@i18n:ui.passengerCopy@"}</span><strong>{name.trim()?<span data-i18n="off">{name.trim()}</span>:"@i18n:ui.yourName@"}</strong><div><small>FROM</small><b>{code}</b></div><div><small>TO</small><b>HGH</b></div><div><small>FLIGHT / SEAT</small><b>MK 518 / 1A</b></div><div className="pass-barcode" aria-hidden="true" /></aside></div>
    <div className="pass-tear"><span>{sent?"@i18n:ui.submittedPendingReview@":issued?"@i18n:ui.issued@":'VISITOR EDITION'}</span><small>MERAK / VISITOR PASS</small></div>
  </div></Localized>
  const paddockPass=<Localized><div className="paddock-credential" style={{'--team-color':teamColors[team]||teamColors.Ferrari} as CSSProperties}><div className="pass-lanyard" aria-hidden="true"><span>PADDOCK CLUB · MERAK · 51</span></div><div className="pass-hardware" aria-hidden="true"><i/><b/></div><div className={`paddock-pass ${issued?'pass-issued':''}`}><div className="paddock-slot" aria-hidden="true"/><div className="credential-lines" aria-hidden="true"/><header><b>PADDOCK<br/>CLUB</b><small>HANGZHOU GRAND PRIX</small></header><div className="credential-team"><div className="credential-logo-frame">{teamLogos[team]&&<img crossOrigin="anonymous" src={imageURL(`/team-logos/${teamLogos[team]}-full-dark.svg`)} style={{width:teamLogoSize(team).width,height:teamLogoSize(team).height}} width={teamLogoSize(team).width} height={teamLogoSize(team).height} alt={`${team} Logo`}/>}</div><span>TEAM</span><strong>{team.toUpperCase()}</strong></div><div className="credential-circuit"><WestLakeCircuit/><b>WEST LAKE CIRCUIT</b><small>HANGZHOU / CHINA</small><a className="circuit-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></div><div className="paddock-guest"><span>GUEST</span><strong>{name.trim()?<span data-i18n="off">{name.trim()}</span>:"@i18n:ui.yourName@"}</strong></div><div className="paddock-access"><span>PASS NO.</span><b>{passId||'— — — —'}</b>{message.trim()&&<p data-i18n="off">{message.trim()}</p>}</div><div className="credential-bottom"><span>★</span> PADDOCK ACCESS <b>51</b></div><footer><span>{sent?"@i18n:ui.submittedPendingReview@":issued?"@i18n:ui.issued@":'PREVIEW'}</span><small>MERAK / HANGZHOU</small></footer></div></div></Localized>

  return <Localized><><nav className="visitor-views" data-view={view} aria-label="@i18n:ui.loungeViews@"><button aria-pressed={view==='pass'} onClick={()=>setView('pass')}>{"@i18n:ui.getASouvenirPass@ "}<span>VISITOR PASS</span></button><button aria-pressed={view==='wall'} onClick={()=>setView('wall')}>{"@i18n:ui.guestbook@ "}<span>{entries.length} {" @i18n:ui.visits@"}</span></button></nav><div className="visitor-panel visitor-panel-pass" hidden={view!=='pass'}><div className="pass-mode" role="group" aria-label="@i18n:ui.chooseAPassType@">{(['flight','race'] as const).map(value=><button type="button" key={value} aria-pressed={mode===value} disabled={busy||saving} onClick={()=>{if(mode===value)return;setMode(value);setIssued(false);setSent(false);setError('');setPassId('');setDownload('')}}>{value==='flight'?"@i18n:ui.flightMode@":"@i18n:ui.raceMode@"}</button>)}</div><section className="boarding-desk" aria-labelledby="boarding-title"><div className="boarding-controls"><p className="kicker">{race?"@i18n:ui.paddockAccess@":"@i18n:ui.selfCheckIn@"}</p><h2 id="boarding-title">{race?"@i18n:ui.paddockPass@":"@i18n:ui.boardingPass@"}</h2>{!issued?<form onSubmit={async e=>{e.preventDefault();if(!name.trim()){setError("@i18n:ui.pleaseEnterANickname@");return}let resolved=airport;if(!race&&!resolved){const normalized=base.trim().toUpperCase();if(/^[A-Z]{3}$/.test(normalized)){setBusy(true);try{const res=await fetch(`/api/airports?code=${encodeURIComponent(normalized)}`);if(res.ok){const data=await res.json() as {airport?:Airport};if(data.airport){resolved=data.airport;setKnownAirports(prev=>mergeAirports(prev,[data.airport!]))}}}catch{}finally{setBusy(false)}}}if(!race&&!resolved){setError("@i18n:ui.chooseAnAirportFromTheListOrEnter@");return}setError('');setPassId('HGH-'+Array.from(crypto.getRandomValues(new Uint8Array(4)),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase());setIssued(true);setDownload('')}}>
    <label>{race?"@i18n:ui.guestNickname@":"@i18n:ui.passengerName@"}<input name="name" value={name} onChange={e=>setName(e.target.value)} maxLength={40} required autoComplete="nickname" placeholder="@i18n:ui.aNicknameIsFine@" /></label>
    {race?<><label>{"@i18n:ui.team@"}<select value={team} onChange={e=>setTeam(e.target.value)}>{teams.map(t=><option key={t}>{t}</option>)}</select></label><p className="tifosi-message" role="status">{team==='Ferrari'?"@i18n:ui.oneMoreLongSufferingTifosiForzaFerrari@":''}</p></>:<><label>{"@i18n:ui.homeAirport@"}<input list="base-airports" value={base} onChange={e=>setBase(e.target.value)} required maxLength={3} placeholder="@i18n:ui.iataCodeEGPvg@" autoComplete="off" /><datalist id="base-airports">{knownAirports.map(a=><option value={a.iata} key={a.iata}>{a.city} · {a.name}</option>)}</datalist></label><div className="base-shortcuts" role="group" aria-label="@i18n:ui.popularHomeAirports@">{['PEK','PKX','PVG','CAN','SZX','HGH'].map(a=><button type="button" key={a} aria-pressed={base===a} onClick={()=>setBase(a)}>{a}</button>)}</div></>}
    <button className="issue-pass" type="submit">{race?"@i18n:ui.getYourPaddockPass@":"@i18n:ui.getYourBoardingPass@"} <span aria-hidden="true"><ArrowIcon direction="up-right" /></span></button>
  </form>:<div className="boarding-confirm"><h3 role="status">{race?"@i18n:ui.yourPaddockPassIsReady@":"@i18n:ui.yourBoardingPassIsReady@"}</h3><div className="pass-save-actions"><button type="button" disabled={saving} onClick={async()=>{
      setSaving(true);setError('')
      try {
        const blob=await saveVisitorPass({mode,name:name.trim(),team,airport:code,city:airport?.city||'',id:passId})
        const url=URL.createObjectURL(blob);setDownload(url)
        const link=document.createElement('a');link.href=url;link.download=`MERAK-${mode}-${passId}.png`;document.body.append(link);link.click();link.remove()
      } catch(error) {setError(error instanceof Error?error.message:"@i18n:ui.couldNotSavePleaseTryAgain@")} finally {setSaving(false)}
    }}>{saving?"@i18n:ui.generating@":(race?"@i18n:ui.savePaddockPassPng@":"@i18n:ui.saveBoardingPassPng@")}</button>{download&&<a href={download} download={`MERAK-${mode}-${passId}.png`} target="_blank" rel="noreferrer">{"@i18n:ui.openImage@"}</a>}</div><p>{sent?"@i18n:ui.submittedYourMessageWillAppearAfterReview@":"@i18n:ui.leaveALittleMessageToMarkYourVisit@"}</p>{!sent&&<form onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');const form=new FormData(e.currentTarget);try{const res=await fetch('/api/checkins/submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,...(race?{mode:'race',team}:{baseAirport:code}),message,consent:form.get('consent')==='on',website:form.get('website')})});if(res.ok)setSent(true);else {const result=await res.json();setError(result.error||"@i18n:ui.submissionFailedPleaseTryAgainLater@")}}catch{setError("@i18n:ui.connectionFailedYourPassIsStillHere@")}finally{setBusy(false)}}}><label>{"@i18n:ui.leaveAMessage@ "}<span>{"@i18n:ui.optionalUpTo60Characters@"}</span><input name="message" value={message} onChange={e=>setMessage(e.target.value)} maxLength={60} placeholder="@i18n:ui.seeYouInHangzhou@" /></label><div className="checkin-trap" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off" aria-label="@i18n:ui.website@" /></div><label className="boarding-consent"><input type="checkbox" name="consent" required />{race?"@i18n:ui.iAgreeToPublishMyNicknameTeamAnd@":"@i18n:ui.iAgreeToPublishMyNicknameHomeAirport@"}</label><button className="issue-pass" disabled={busy||saving}>{busy?"@i18n:ui.submitting@":"@i18n:ui.postToGuestbook@"}</button></form>}<button className="pass-reset" type="button" disabled={busy||saving} onClick={()=>{setIssued(false);setSent(false);setError('');setDownload('')}}>{race?"@i18n:ui.editPaddockPass@":"@i18n:ui.editBoardingPass@"}</button><button className="pass-reset" type="button" onClick={()=>setView('wall')}>{"@i18n:ui.visitTheGuestbook@"}</button></div>}{error&&<p role="alert" className="letter-error">{error}</p>}</div><div className="boarding-preview">{race?paddockPass:pass}</div></section>
    </div><section hidden={view!=='wall'} className="arrival-board visitor-panel visitor-panel-wall" aria-labelledby="arrival-title"><header><div><p className="kicker">{"@i18n:ui.guestbook2@"}</p><h2 id="arrival-title">{"@i18n:ui.youWereHereSayHello@"}</h2></div><span>{"@i18n:ui.approved@"}</span></header>{entries.length?<div className="arrival-list">{entries.map(entry=>{const match=entry.message.match(/^BASE ([A-Z]{3}) → HGH(?:\n(.*))?$/s);const grid=entry.message.match(/^PADDOCK (.+) → HANGZHOU GP(?:\n(.*))?$/s);return <article key={entry.id}><span className="arrival-origin">{grid&&teamLogos[grid[1]]&&<img className="guest-team-logo" src={imageURL(`/team-logos/${teamLogos[grid[1]]}-full-dark.svg`)} width={Math.round(teamLogoSize(grid[1]).width*.45)} height={Math.round(teamLogoSize(grid[1]).height*.45)} alt={`${grid[1]} Logo`}/>}{grid?grid[1]:match?`${match[1]} → HGH`:"@i18n:ui.guest@"}</span><strong data-i18n="off">{entry.name}</strong><p data-i18n="off">{grid?grid[2]||'—':match?match[2]||'—':entry.message}</p><time>{entry.date}</time></article>})}</div>:<div className="arrivals-empty"><span aria-hidden="true">––– <ArrowIcon /> HGH</span><p>{"@i18n:ui.noPublicVisitsYet@"}</p></div>}</section></></Localized>
}
