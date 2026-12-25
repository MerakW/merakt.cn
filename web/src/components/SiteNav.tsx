'use client'
import Localized, { useLocale } from '@/components/Localized'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
export const siteLinks = [['/', "@i18n:nav.home@"], ['/flights', "@i18n:nav.flights@"], ['/fursuitfriday', "@i18n:nav.fursuitFriday@"], ['/blog', "@i18n:nav.journal@"], ['/visitors', "@i18n:nav.lounge@"], ['/pit-lane', "@i18n:nav.pitLane@"], ['/merak', "@i18n:nav.about@"]] as const
const SiteTools = createContext<ReactNode>(null)
export function SiteToolsProvider({ tools, children }: { tools: ReactNode; children: ReactNode }) {
  return <SiteTools.Provider value={tools}>{children}</SiteTools.Provider>
}
export const useSiteTools = () => useContext(SiteTools)

function navigationStyle(path: string) {
  if (/^\/(?:design\/)?flights(?:\/|$)/.test(path)) return 'flight'
  if (process.env.NODE_ENV === 'development' && path === '/design/fursuitfriday') return 'glass'
  if (path !== '/' && siteLinks.some(([href]) => href === path)) return 'glass'
  return 'top'
}

function referringPath() {
  // Plain links on the home page load a new document. Reloads can keep the old referrer.
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (!document.referrer || navigation?.type !== 'navigate') return null
  const from = new URL(document.referrer)
  return from.origin === location.origin ? from.pathname : null
}

function canPrefetchTabs() {
  if (process.env.NODE_ENV !== 'production' || document.hidden) return false
  const net = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !net?.saveData && !net?.effectiveType?.includes('2g')
}

export function prefetchTab(router: ReturnType<typeof useRouter>, href: string) {
  // These dynamic routes need the page payload, not just the shared layout.
  if (canPrefetchTabs()) router.prefetch(href, { kind: PrefetchKind.FULL })
}

export default function SiteNav() {
  const locale = useLocale()
  const tools = useSiteTools()
  const pathname = usePathname()
  const router = useRouter()
  const ref = useRef<HTMLElement>(null)
  const docked = navigationStyle(pathname) !== 'top'
  useEffect(() => {
    if (!canPrefetchTabs()) return
    const warm = () => {
      for (const href of ['/flights', '/merak']) {
        if (href !== pathname) prefetchTab(router, href)
      }
    }
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(warm, { timeout: 1200 })
      return () => cancelIdleCallback(id)
    }
    const timer = setTimeout(warm, 350)
    return () => clearTimeout(timer)
  }, [pathname, router])
  const previousPath = useRef<string | null>(null)
  useLayoutEffect(() => {
    const header = ref.current?.closest<HTMLElement>('.site-nav')
    if (!header) return
    const root = document.documentElement
    let last = window.scrollY
    let height = 0
    let anchor = last
    let hidden = false
    const show = () => {
      anchor = last
      hidden = false
      header.removeAttribute('data-retracted')
    }
    const scroll = () => {
      const nextHeight = root.scrollHeight
      const y = Math.max(0, Math.min(window.scrollY, nextHeight - window.innerHeight))
      const delta = y - last
      const resize = height ? nextHeight - height : 0
      last = y
      height = nextHeight
      if (
        y <= 12 ||
        header.matches(':active, :has(:focus-visible, [data-more="true"])') ||
        document.activeElement?.matches('.log-search input')
      ) {
        show()
        return
      }
      // Scroll anchoring moves the viewport by the same amount as a resized preview above it.
      if (resize && Math.abs(delta - resize) <= 1) {
        anchor += delta
        return
      }
      // Accumulate small trackpad deltas from the last change in direction.
      anchor = hidden ? Math.max(anchor, y) : Math.min(anchor, y)
      if (hidden && anchor - y >= 12) show()
      else if (!hidden && y - anchor >= 48) {
        anchor = y
        hidden = true
        header.setAttribute('data-retracted', '')
      }
    }
    window.addEventListener('scroll', scroll, { passive: true })
    header.addEventListener('pointerdown', show, true)
    header.addEventListener('focusin', show)
    return () => {
      header.removeAttribute('data-retracted')
      header.removeEventListener('pointerdown', show, true)
      header.removeEventListener('focusin', show)
      window.removeEventListener('scroll', scroll)
    }
  }, [pathname])
  useLayoutEffect(() => {
    if (previousPath.current === pathname) return
    const from = previousPath.current ?? referringPath()
    previousPath.current = pathname
    const header = ref.current?.closest('.site-nav')
    header?.toggleAttribute('data-site-back', pathname === '/merak' && !!from && from !== pathname)
    header?.toggleAttribute(
      'data-flight-arrival',
      navigationStyle(pathname) === 'flight' && !!from && navigationStyle(from) === 'top' &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    )
  }, [pathname])
  useLayoutEffect(() => {
    const nav = ref.current
    if (!nav || docked) return
    const header = nav.closest<HTMLElement>('.site-nav')
    const update = () => {
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]')
      nav.style.setProperty('--marker-x', `${active?.offsetLeft || 0}px`)
      nav.style.setProperty('--marker-width', `${active?.offsetWidth || 0}px`)
      if (header) document.documentElement.style.setProperty('--site-nav-height', `${header.getBoundingClientRect().height}px`)
      fade()
    }
    // On phones the tab row scrolls; fade whichever edge hides more tabs.
    const fade = () => {
      const max = nav.scrollWidth - nav.clientWidth
      const edges = [nav.scrollLeft > 2 && 'start', nav.scrollLeft < max - 2 && 'end'].filter(Boolean).join(' ')
      if (edges) nav.dataset.fade = edges
      else delete nav.dataset.fade
    }
    update()
    const active = nav.querySelector<HTMLElement>('[aria-current="page"]')
    if (active && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2
    fade()
    nav.addEventListener('scroll', fade, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(nav)
    if (header) observer.observe(header)
    return () => { observer.disconnect(); nav.removeEventListener('scroll', fade); document.documentElement.style.removeProperty('--site-nav-height') }
  }, [pathname, locale, docked])
  return <Localized><nav ref={ref} className="main-tabs" data-docked={navigationStyle(pathname) !== 'top' || undefined} aria-label="@i18n:nav.label@">{siteLinks.map(([href,label]) => <Link key={href} href={href} aria-current={(href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/')) ? 'page' : undefined}>{label}</Link>)}<span className="tab-marker" aria-hidden="true" /></nav>
    {navigationStyle(pathname) === 'top' && <div className="nav-tools">{tools}</div>}
  </Localized>
}
