'use client'

import ArrowIcon from '@/components/ArrowIcon'
import LoadingImage from '@/components/LoadingImage'
import Localized, { useTranslator } from '@/components/Localized'
import type { HeroSlide } from '@/lib/home-hero'
import { useEffect, useRef, useState, type AnimationEvent, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'

export const HERO_AUTO_ADVANCE_MS = 4200

const pad = (value: number) => String(value).padStart(2, '0')

export default function CoverCarousel({ slides }: { slides: HeroSlide[] }) {
  const t = useTranslator()
  const [index, setIndex] = useState(0)
  const [cycle, setCycle] = useState(0)
  const [ready, setReady] = useState(false)
  const [arrivalActive, setArrivalActive] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null)
  const suppressClick = useRef(false)

  const count = slides.length
  const activeIndex = count ? ((index % count) + count) % count : 0
  const active = slides[activeIndex]
  const multiple = count > 1
  const paused = hovered || focused || hidden || dragging || arrivalActive

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const syncMotion = () => setReducedMotion(media.matches)
    const syncVisibility = () => setHidden(document.visibilityState === 'hidden')
    const syncArrival = () => {
      const state = document.documentElement.dataset.merakArrival
      setArrivalActive(state === 'pending' || state === 'playing')
    }
    syncMotion()
    syncVisibility()
    syncArrival()
    setReady(true)
    const arrivalObserver = new MutationObserver(syncArrival)
    arrivalObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-merak-arrival'],
    })
    media.addEventListener('change', syncMotion)
    document.addEventListener('visibilitychange', syncVisibility)
    return () => {
      arrivalObserver.disconnect()
      media.removeEventListener('change', syncMotion)
      document.removeEventListener('visibilitychange', syncVisibility)
    }
  }, [])

  if (!active) return null

  const onProgressEnd = (event: AnimationEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || event.animationName !== 'cover-slide-progress') return
    if (!multiple || reducedMotion) return
    setIndex(current => (current + 1) % count)
  }

  const goTo = (nextIndex: number) => {
    if (!multiple) return
    const normalized = ((nextIndex % count) + count) % count
    setIndex(normalized)
    setCycle(value => value + 1)
  }

  const step = (delta: number) => goTo(activeIndex + delta)

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!multiple) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      step(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      step(1)
    }
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    suppressClick.current = false
    if (!multiple || event.button > 0) return
    swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    setDragging(true)
  }

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = swipe.current
    swipe.current = null
    setDragging(false)
    if (!start || start.id !== event.pointerId || !multiple) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      suppressClick.current = true
      step(dx < 0 ? 1 : -1)
    }
  }

  const onPointerCancel = () => {
    swipe.current = null
    setDragging(false)
  }

  const prevIndex = (activeIndex - 1 + count) % count
  const nextIndex = (activeIndex + 1) % count

  return (
    <Localized>
      <figure
        className="cover-photo"
        data-orientation={active.orientation}
        data-carousel={multiple ? 'true' : 'false'}
        data-paused={paused ? 'true' : 'false'}
        data-ready={ready ? 'true' : 'false'}
        style={
          {
            '--cover-ratio': active.ratio,
            '--cover-slide-duration': `${HERO_AUTO_ADVANCE_MS}ms`,
          } as CSSProperties
        }
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocusCapture={event => {
          if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) {
            setFocused(true)
          }
        }}
        onBlurCapture={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
        }}
        onKeyDown={onKeyDown}
      >
        <div
          className="cover-photo-frame"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onClickCapture={event => {
            if (suppressClick.current) {
              event.preventDefault()
              suppressClick.current = false
            }
          }}
        >
          {slides.map((slide, slideIndex) => {
            const isActive = slideIndex === activeIndex
            const isNearActive = slideIndex === 0 || isActive || slideIndex === prevIndex || slideIndex === nextIndex
            const sizes =
              slide.orientation === 'landscape'
                ? '(max-width:580px) 74vw, (max-width:800px) 42vw, 46vw'
                : '(max-width:580px) 49vw, (max-width:800px) 36vw, 30vw'
            const objectPosition =
              slide.focalX !== undefined && slide.focalY !== undefined
                ? `${slide.focalX}% ${slide.focalY}%`
                : '50% 50%'

            return (
              <a
                key={slide.key}
                className="cover-slide"
                href={slide.href}
                data-active={isActive ? 'true' : 'false'}
                aria-label={isActive ? '@i18n:ui.viewFursuitFridayPhotos@' : undefined}
                aria-hidden={isActive ? undefined : 'true'}
                tabIndex={isActive ? undefined : -1}
                draggable={false}
              >
                <LoadingImage
                  data-i18n={slide.alt.startsWith('@i18n:') ? undefined : 'off'}
                  src={slide.src}
                  srcSet={slide.srcSet}
                  sizes={sizes}
                  width={slide.width}
                  height={slide.height}
                  alt={slide.alt}
                  fetchPriority={slideIndex === 0 ? 'high' : undefined}
                  loading={isNearActive ? undefined : 'lazy'}
                  draggable={false}
                  style={{ objectPosition }}
                />
              </a>
            )
          })}
        </div>
        <figcaption className="cover-photo-meta">
          <div className="cover-photo-caption">
            <span>{'@i18n:ui.anotherSideOfMeFursuitFriday@'}</span>
            {active.credit && (
              <span>
                {'@i18n:ui.photoBy@ '}
                <span data-i18n="off">{active.credit}</span>
              </span>
            )}
          </div>
          {multiple && (
            <div className="cover-carousel-bar">
              <div className="cover-carousel-track">
                {slides.map((slide, slideIndex) => {
                  const isActive = slideIndex === activeIndex
                  return (
                    <button
                      key={slide.key}
                      type="button"
                      className="cover-carousel-dot"
                      aria-current={isActive ? 'true' : undefined}
                      aria-label={t('ui.heroSlideNumber', [slideIndex + 1, count])}
                      onClick={() => goTo(slideIndex)}
                    >
                      {isActive && <i key={`${activeIndex}-${cycle}`} onAnimationEnd={onProgressEnd} />}
                    </button>
                  )
                })}
              </div>
              <span className="cover-carousel-count" aria-live="polite">
                {pad(activeIndex + 1)} / {pad(count)}
              </span>
              <div className="cover-carousel-nav">
                <button
                  type="button"
                  aria-label="@i18n:ui.previousHeroPhoto@"
                  onClick={() => step(-1)}
                >
                  <ArrowIcon direction="left" />
                </button>
                <button
                  type="button"
                  aria-label="@i18n:ui.nextHeroPhoto@"
                  onClick={() => step(1)}
                >
                  <ArrowIcon direction="right" />
                </button>
              </div>
            </div>
          )}
        </figcaption>
      </figure>
    </Localized>
  )
}
