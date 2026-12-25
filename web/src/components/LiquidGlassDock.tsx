'use client'

import { createPortal } from 'react-dom'
import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useOptimistic,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react'
import { useLocale, useTranslator } from '@/components/Localized'
import { prefetchTab, siteLinks, useSiteTools } from '@/components/SiteNav'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { GlassButton } from '@/components/liquid-glass/glass-button'
import { GlassLayer } from '@/components/liquid-glass/glass-layer'
import { GlassTabBar, GlassTabBarPanel } from '@/components/liquid-glass/glass-tab-bar'
import { GlassSurfaceProvider } from '@/components/liquid-glass/glass-surface'
import FlightSymbol, { FlightSymbols } from './flight-bento/FlightSymbol'
import './flight-bento/dock-utilities.css'
import './flight-bento/dock.css'

const siteIcons = {
  '/': 'house.fill',
  '/flights': 'airplane',
  '/fursuitfriday': 'pawprint.fill',
  '/blog': 'book.fill',
  '/visitors': 'person.2.fill',
  '/pit-lane': 'flag.checkered',
  '/merak': 'person.crop.circle',
} as const
const shortLabels: Record<string, string> = {
  '/': 'Home',
  '/fursuitfriday': 'Fursuit',
  '/blog': 'Blog',
  '/pit-lane': 'Pit',
}

type Destination = (typeof siteLinks)[number][0]
const secondary = new Set<Destination>(['/blog', '/visitors', '/pit-lane'])

type DockProps = {
  active: Exclude<Destination, '/'>
  ref?: Ref<HTMLDivElement>
  compact?: boolean
  onReselect?: (keyboard: boolean) => void
  children?: ReactNode
}

export default function LiquidGlassDock({ active, ref, compact = false, onReselect, children }: DockProps) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const router = useRouter()
  const [destination, selectDestination] = useOptimistic<Destination>(active)
  const pressedTab = useRef<Element | null>(null)
  const keyboard = useRef(false)
  const actions = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [phone, setPhone] = useState(false)
  const [more, setMore] = useState(false)
  const [overDarkPanel, setOverDarkPanel] = useState(false)
  const [theme, setTheme] = useState('initial')
  const en = useLocale() === 'en'
  const t = useTranslator()
  const tools = useSiteTools()

  useLayoutEffect(() => {
    const media = window.matchMedia('(max-width: 639px)')
    const update = () => {
      setPhone(media.matches)
      setMore(false)
    }
    update()
    setHost(document.querySelector<HTMLElement>('.site-nav'))
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useLayoutEffect(() => {
    const dock = actions.current?.closest<HTMLElement>('.site-dock')
    if (active !== '/fursuitfriday' || !dock) return
    const panels = document.querySelectorAll<HTMLElement>('.ff-page .print-room, .ff-page .ff-end')
    let observer: IntersectionObserver
    const measure = () => {
      observer?.disconnect()
      // Sample the resting centre even when the dock is sliding offscreen.
      const bottom = Math.round(parseFloat(getComputedStyle(dock).bottom) + dock.offsetHeight / 2)
      const top = document.documentElement.clientHeight - bottom - 1
      const visible = new Set<Element>()
      observer = new IntersectionObserver(
        entries => {
          for (const entry of entries) {
            if (entry.isIntersecting) visible.add(entry.target)
            else visible.delete(entry.target)
          }
          setOverDarkPanel(visible.size > 0)
        },
        { rootMargin: `-${top}px 0px -${bottom}px 0px` },
      )
      panels.forEach(panel => observer.observe(panel))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [active, host])

  useEffect(() => {
    // The floating renderer caches the backdrop. Re-sample when the page theme changes.
    const root = document.documentElement
    const initial = root.dataset.theme
    const observer = new MutationObserver(() =>
      setTheme(root.dataset.theme === initial ? 'initial' : 'alternate'),
    )
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const last = actions.current?.querySelector<HTMLButtonElement>('[role="tab"]:last-of-type')
    const trigger = phone ? last : actions.current?.querySelector<HTMLButtonElement>('.dock-utility button')
    if (phone) last?.setAttribute('aria-expanded', String(more))
    else last?.removeAttribute('aria-expanded')
    if (!more) return
    const closeOutside = (event: Event) => {
      if (!actions.current?.contains(event.target as Node)) setMore(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setMore(false)
      trigger?.focus({ preventScroll: true })
    }
    // The tab bar finishes focusing its selection on release.
    const frame = requestAnimationFrame(() => {
      if (keyboard.current)
        menu.current?.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true })
    })
    document.addEventListener('pointerdown', closeOutside, true)
    document.addEventListener('focusin', closeOutside, true)
    document.addEventListener('keydown', escape)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('pointerdown', closeOutside, true)
      document.removeEventListener('focusin', closeOutside, true)
      document.removeEventListener('keydown', escape)
    }
  }, [host, phone, more, theme])

  if (!host) return null
  const links = siteLinks.map(([href, label]) => ({
    value: href,
    label: (en && shortLabels[href]) || t(label),
    title: t(label),
    icon: <FlightSymbol name={siteIcons[href]} />,
  }))
  const moreLabel = en ? 'More' : '更多'
  const currentExtra = phone && secondary.has(destination)
  const extra = links.filter((item) => secondary.has(item.value))
  const overflow = extra.find((item) => item.value === destination)
  const items = phone
    ? [
        ...links.filter((item) => !secondary.has(item.value)),
        {
          value: 'more' as const,
          label: overflow?.label ?? moreLabel,
          icon: overflow?.icon ?? <FlightSymbol name="ellipsis" />,
        },
      ]
    : links
  const selected = (more && phone) || currentExtra ? 'more' : destination

  function warmTab(target: EventTarget) {
    const tab = (target as Element).closest('[role="tab"]')
    if (!tab || !actions.current) return
    const tabs = Array.from(actions.current.querySelectorAll('[role="tab"]'))
    const value = items[tabs.indexOf(tab)]?.value
    if (value && value !== 'more' && value !== destination) prefetchTab(router, value)
  }

  function navigate(href: Destination) {
    setMore(false)
    if (href === destination) return
    // Keep the lens on the requested tab while the server renders its page.
    startTransition(() => {
      selectDestination(href)
      router.push(href)
    })
  }

  return createPortal(
    <FlightSymbols>
      <div
        ref={ref}
        className={active === '/flights' ? 'site-dock flight-dock' : 'site-dock'}
        style={{ '--dock-count': items.length } as CSSProperties}
        data-more={more}
        data-theme={overDarkPanel ? 'dark' : undefined}
        data-compact={compact}
        data-glass-skip=""
        onAnimationEnd={(event) => {
          // A theme change remounts the glass surfaces, but the entrance belongs to the route.
          if (event.animationName === 'flight-attach') host.removeAttribute('data-flight-arrival')
        }}
      >
        <GlassSurfaceProvider surface="hybrid" key={theme}>
          {children}
          <div
            ref={actions}
            className="dock-actions"
            inert={compact}
            onPointerOverCapture={event => {
              if (event.pointerType === 'mouse' && !event.buttons) warmTab(event.target)
            }}
            onFocusCapture={event => {
              if (event.target.matches(':focus-visible')) warmTab(event.target)
            }}
            onPointerDownCapture={(event) => {
              keyboard.current = false
              // The lens dispatches its own click on release, before the browser click.
              pressedTab.current = (event.target as Element).closest('[role="tab"][aria-selected="true"]')
            }}
            onClickCapture={(event) => {
              const selected = (event.target as Element).closest('[role="tab"][aria-selected="true"]')
              if (!selected || (event.detail && selected !== pressedTab.current)) return
              if (more || currentExtra) setMore(!more)
              else onReselect?.(event.detail === 0)
            }}
            onKeyDownCapture={(event) => {
              // Arrow keys explore destinations. Only Enter or Space should leave the page.
              if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
              const buttons = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
              )
              const i = buttons.indexOf(event.target as HTMLButtonElement)
              if (i < 0) return
              keyboard.current = true
              const next = {
                ArrowLeft: (i + buttons.length - 1) % buttons.length,
                ArrowRight: (i + 1) % buttons.length,
                Home: 0,
                End: buttons.length - 1,
              }[event.key]
              if (next === undefined) return
              event.preventDefault()
              buttons[next].focus({ preventScroll: true })
            }}
          >
            <GlassTabBar<Destination | 'more'>
              items={items}
              aria-label={t('nav.label')}
              value={selected}
              lens="liquid"
              style={{ width: '100%' }}
              onValueChange={(href) => {
                if (href === 'more') {
                  setMore(true)
                  return
                }
                navigate(href)
              }}
            >
              {items.map((item) => (
                <GlassTabBarPanel key={item.value} value={item.value} className="sr-only">
                  {item.label}
                </GlassTabBarPanel>
              ))}
            </GlassTabBar>
            {!phone && (
              <div className="dock-utility">
                <GlassButton
                  size="lg"
                  className="w-12 px-0!"
                  aria-label={en ? 'Site controls' : '站点工具'}
                  aria-expanded={more}
                  aria-controls="dock-menu"
                  onClick={(event) => {
                    keyboard.current = event.detail === 0
                    setMore(!more)
                  }}
                >
                  <span className="utility-icon">
                    <FlightSymbol name="ellipsis" />
                  </span>
                </GlassButton>
              </div>
            )}
            <div
              role="navigation"
              id="dock-menu"
              hidden={!more}
              ref={menu}
              aria-label={moreLabel}
              className="dock-more"
              data-glass-host=""
              onKeyDown={(event) => {
                const links = Array.from(
                  event.currentTarget.querySelectorAll<HTMLElement>('a, button:not(:disabled)'),
                )
                const index = links.indexOf(event.target as HTMLElement)
                const next = {
                  ArrowDown: (index + 1) % links.length,
                  ArrowUp: (index + links.length - 1) % links.length,
                  Home: 0,
                  End: links.length - 1,
                }[event.key]
                if (next === undefined) return
                event.preventDefault()
                links[next].focus({ preventScroll: true })
              }}
            >
              {more && <GlassLayer surface="hybrid" floating swell={false} />}
              {phone &&
                extra.map(({ value, icon, title }) => (
                  <Link
                    key={value}
                    href={value}
                    aria-current={value === active ? 'page' : undefined}
                    onNavigate={(event) => {
                      event.preventDefault()
                      navigate(value)
                    }}
                  >
                    <span className="dock-more-icon">{icon}</span>
                    {title}
                    {value === active && (
                      <svg aria-hidden="true" viewBox="0 0 20 20">
                        <path d="m3 10 5 5 9-11" />
                      </svg>
                    )}
                  </Link>
                ))}
              <div className="nav-tools">
                {tools}
                {active === '/merak' ? (
                  <button
                    type="button"
                    className="dock-back"
                    aria-label={en ? 'Back' : '返回'}
                    onClick={() => (host.hasAttribute('data-site-back') ? router.back() : router.push('/'))}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m15 4-8 8 8 8" />
                    </svg>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="flight-radio"
                    aria-label={en ? 'Team Radio' : '车队电台'}
                    aria-controls="team-radio-panel"
                    onClick={() => {
                      setMore(false)
                      document.querySelector<HTMLButtonElement>('.radio-dock .radio-toggle')?.click()
                    }}
                  >
                    <FlightSymbol name="antenna.radiowaves.left.and.right" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </GlassSurfaceProvider>
      </div>
    </FlightSymbols>,
    host,
  )
}
