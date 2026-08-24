import { useCallback, useEffect, useRef, useState } from 'react'
import DragField from '../scenes/DragField'
import RingCatalog from '../scenes/RingCatalog'
import CrateFlip from '../scenes/CrateFlip'
import CrateBox from '../scenes/CrateBox'
import Cluster from '../scenes/Cluster'
import SiteHeader, { Meta, type PageId } from '../components/SiteHeader'
import { photos, type Photo } from '../photos'
import { intro } from '../config'

/** The five treatments under consideration for the featured section. */
export const TREATMENTS = [
  { id: 'field', label: 'Depth field', hint: 'Drag to explore · Scroll for depth' },
  { id: 'ring', label: 'Ring catalogue', hint: 'Drag to spin' },
  { id: 'flip', label: 'Flip through', hint: 'Drag up to flip' },
  { id: 'box', label: 'Record crate', hint: 'Scroll to browse · Click to raise' },
  { id: 'cluster', label: 'Cluster', hint: 'Drag any direction to turn' },
] as const

export type TreatmentId = (typeof TREATMENTS)[number]['id']

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export default function Home({
  page,
  onNavigate,
  treatment,
  onTreatment,
  skipIntro = false,
}: {
  page: PageId
  onNavigate: (p: PageId) => void
  treatment: TreatmentId
  onTreatment: (t: TreatmentId) => void
  /** True once the visitor has used the nav — the sequence is for arriving. */
  skipIntro?: boolean
}) {
  const [focused, setFocused] = useState<Photo | null>(null)
  const onFocusChange = useCallback((p: Photo | null) => setFocused(p), [])

  const logoRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const enterRef = useRef<HTMLDivElement>(null)
  const hintRef = useRef<HTMLDivElement>(null)

  // ?enter= is for capturing stills, so it outranks the skip.
  const forced = new URLSearchParams(location.search).has('enter')
  const skip = skipIntro && !forced

  // Seeded true when skipping, so the first paint is already the finished
  // state rather than a frame of logo before the effect catches up.
  const [entered, setEntered] = useState(skip)

  /**
   * Scroll drives depth, not position. Each layer passes the camera and the
   * next arrives from behind it, so the page reads as something you move
   * *into* rather than down.
   *
   * Nothing actually scrolls — the home page is a fixed viewport, so wheel and
   * touch are captured and integrated into a 0..1 position. Listeners run in
   * the capture phase and stop propagation, because the 3D scenes bind their
   * own wheel handlers and would otherwise start spinning underneath the intro.
   */
  useEffect(() => {
    const logo = logoRef.current
    const panel = panelRef.current
    const enter = enterRef.current
    const hint = hintRef.current
    if (!logo || !panel || !enter || !hint) return

    const apply = (p: number) => {
      // Logo: sits at rest, then rushes past the camera.
      const lp = smoothstep(0, 0.4, p)
      logo.style.opacity = String(1 - lp)
      logo.style.transform = `scale(${1 + lp * 2.4})`

      // Panel: arrives from depth, holds, then passes in turn.
      const inn = smoothstep(0.26, 0.5, p)
      const out = 1 - smoothstep(0.62, 0.84, p)
      panel.style.opacity = String(inn * out)
      panel.style.transform = `scale(${0.62 + smoothstep(0.2, 0.95, p) * 1.5})`

      // The scene settles into place rather than growing from nothing —
      // scaling a canvas up from small would show the page behind its edges.
      const sp = smoothstep(0.6, 1, p)
      enter.style.opacity = String(sp)
      enter.style.transform = `scale(${1.06 - sp * 0.06})`

      hint.style.opacity = String((1 - smoothstep(0, 0.16, p)) * 0.55)
    }

    // Arrived via the nav, or asked for less motion — go straight in.
    if (skip || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply(1)
      setEntered(true)
      return
    }

    // ?enter=0.4 starts partway through — handy for stills of a given moment.
    const start = clamp01(Number(new URLSearchParams(location.search).get('enter')) || 0)
    apply(start)

    let target = start
    let current = start
    let done = false
    let frame = 0

    const advance = (delta: number) => {
      target = clamp01(target + delta)
    }

    const onWheel = (e: WheelEvent) => {
      if (done) return
      e.preventDefault()
      e.stopPropagation()
      advance(e.deltaY * 0.0011)
    }

    let touchY = 0
    const onTouchStart = (e: TouchEvent) => {
      if (!done) touchY = e.touches[0].clientY
    }
    const onTouchMove = (e: TouchEvent) => {
      if (done) return
      e.preventDefault()
      e.stopPropagation()
      const y = e.touches[0].clientY
      advance((touchY - y) * 0.003)
      touchY = y
    }

    // A keyboard route in, so the intro is not a mouse-only door.
    const onKey = (e: KeyboardEvent) => {
      if (done) return
      if (e.key === 'PageDown' || e.key === 'ArrowDown' || e.key === ' ') {
        e.preventDefault()
        advance(0.34)
      } else if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault()
        target = 1
      }
    }

    const opts = { capture: true, passive: false } as const
    window.addEventListener('wheel', onWheel, opts)
    window.addEventListener('touchstart', onTouchStart, opts)
    window.addEventListener('touchmove', onTouchMove, opts)
    window.addEventListener('keydown', onKey, opts)

    const release = () => {
      window.removeEventListener('wheel', onWheel, opts)
      window.removeEventListener('touchstart', onTouchStart, opts)
      window.removeEventListener('touchmove', onTouchMove, opts)
      window.removeEventListener('keydown', onKey, opts)
    }

    const loop = () => {
      current += (target - current) * 0.085
      apply(current)

      if (!done && current > 0.994) {
        done = true
        current = 1
        apply(1)
        setEntered(true)
        // Hand the wheel to the scene underneath.
        release()
      }
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(frame)
      release()
    }
  }, [skip])

  const current = TREATMENTS.find((t) => t.id === treatment)!

  return (
    <div className="page page--stage">
      <div className="enter" ref={enterRef} data-entered={entered}>
        {treatment === 'field' && <DragField photos={photos} onFocusChange={onFocusChange} />}
        {treatment === 'ring' && <RingCatalog photos={photos} onFocusChange={onFocusChange} />}
        {treatment === 'flip' && <CrateFlip photos={photos} onFocusChange={onFocusChange} />}
        {treatment === 'box' && <CrateBox photos={photos} onFocusChange={onFocusChange} />}
        {treatment === 'cluster' && <Cluster photos={photos} onFocusChange={onFocusChange} />}

        <div className="scrim scrim--top" />
        <div className="scrim scrim--bottom" />

        <SiteHeader variant="overlay" page={page} onNavigate={onNavigate} />

        <div className="stage__foot">
          <Meta onNavigate={onNavigate} />

          <div className="switcher" role="group" aria-label="Featured treatment">
            {TREATMENTS.map((t) => (
              <button
                key={t.id}
                type="button"
                className="switcher__btn"
                data-active={t.id === treatment}
                onClick={() => onTreatment(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <span className="hint">
            {focused === null ? `${current.hint} · Click to enlarge` : 'Click anywhere to close'}
          </span>
        </div>
      </div>

      <div className="intro" data-done={entered} aria-hidden={entered}>
        <div className="intro__layer intro__logo" ref={logoRef}>
          <img src="/img/dfp-logo.png" alt="" />
        </div>

        <div className="intro__layer intro__panel" ref={panelRef}>
          <span className="intro__eyebrow">{intro.eyebrow}</span>
          <h2 className="intro__heading">{intro.heading}</h2>
          <p className="intro__body">{intro.body}</p>
        </div>

        <div className="intro__hint" ref={hintRef}>
          <span>Scroll to enter</span>
        </div>
      </div>
    </div>
  )
}
