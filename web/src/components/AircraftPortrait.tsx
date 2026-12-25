'use client'

import Localized, { useTranslator } from '@/components/Localized'
import { imageURL } from '@/lib/assets'

import AircraftSurface from './flight-bento/AircraftSurface'
import AircraftLabel from './AircraftLabel'
import AircraftLights from './AircraftLights'
import AircraftSkeleton from './AircraftSkeleton'
import { useEffect, useRef, useState } from 'react'
import { aircraftModel, type FlightAircraft } from '@/lib/flights/aircraft'
import { aircraftLightLayout } from '@/lib/flights/aircraft-lights'

export default function AircraftPortrait({
  flight,
  detailed = false,
  animate = false,
}: {
  flight: FlightAircraft
  detailed?: boolean
  animate?: boolean
}) {
  const t = useTranslator()
  const model = aircraftModel(flight)
  const imageSource = model ? imageURL(model.file) : ''
  const lights = animate && model ? aircraftLightLayout(model) : undefined
  const root = useRef<HTMLSpanElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [active, setActive] = useState(false)
  const [plainFile, setPlainFile] = useState('')
  const smoothImage = plainFile !== imageSource
  const [failed, setFailed] = useState(false)
  const [loadedFile, setLoadedFile] = useState('')
  const onImageError = () => {
    if (smoothImage && imageSource.startsWith('https:')) setPlainFile(imageSource)
    else setFailed(true)
  }
  useEffect(() => {
    setFailed(false)
  }, [imageSource])
  useEffect(() => {
    // Cached success AND failure can finish before React attaches image handlers.
    // Check the image itself and never carry readiness across model URLs.
    const element = image.current
    if (model && element?.complete && element.getAttribute('src') === imageSource) {
      if (element.naturalWidth > 0) setLoadedFile(imageSource)
      else onImageError()
    }
  }, [imageSource, failed, smoothImage])
  useEffect(() => {
    if (!animate || !root.current || !model || failed) return
    let visible = false
    const update = () => setActive(visible && !document.hidden)
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting
        update()
      },
      { threshold: 0.25 },
    )
    observer.observe(root.current)
    document.addEventListener('visibilitychange', update)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', update)
    }
  }, [animate, failed, model?.file])
  if (!model || failed) return null
  return (
    <Localized>
      <span
        ref={root}
        className={`aircraft-portrait ${detailed ? 'aircraft-detail' : 'aircraft-preview'}`}
        data-animated={animate}
        data-active={animate && active}
        data-light-ready={loadedFile === imageSource}
      >
        {detailed && (
          <>
            <span className="aircraft-sky" aria-hidden="true">
              <span className="aircraft-stars" />
              <span className="aircraft-clouds" />
              <span className="aircraft-clouds aircraft-clouds-near" />
            </span>
            <span className="aircraft-heading">
              <span>
                <small>AIRCRAFT</small>
                <strong>
                  <AircraftLabel aircraft={flight.aircraft} light />
                </strong>
              </span>
              <span className="aircraft-registration">{flight.registration || ''}</span>
            </span>
          </>
        )}
        <span className="aircraft-window">
          <span className="aircraft-canvas">
            {loadedFile !== imageSource && <AircraftSkeleton />}
            {smoothImage && loadedFile === imageSource && (
              <AircraftSurface key={'surface:' + imageSource} image={image} />
            )}
            <img
              key={String(smoothImage)}
              ref={image}
              crossOrigin={smoothImage ? 'anonymous' : undefined}
              src={imageSource}
              width="1600"
              height="800"
              loading="lazy"
              decoding="async"
              style={{ opacity: loadedFile === imageSource ? 1 : 0 }}
              alt={detailed ? `${flight.aircraft} · ${t(model.livery)}` : ''}
              onLoad={() => setLoadedFile(imageSource)}
              onError={onImageError}
            />
            {lights && <AircraftLights key={model.file} layout={lights} />}
          </span>
        </span>
      </span>
    </Localized>
  )
}
