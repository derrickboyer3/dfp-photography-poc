import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import type { Photo } from '../photos'
import { useTextures, type Loaded } from '../useTextures'

/* ------------------------------------------------------------------ *
 * A record crate bent into a circle.
 *
 * Cards sit around a horizontal ring, each one turned to face along the
 * *tangent* rather than outward from the centre. That's the detail that
 * makes it read as a catalogue: at the front and back of the ring you see
 * the cards edge-on as thin slivers, and at the left and right extremes
 * they turn to face you and fan open like records in a rack.
 *
 * Camera sits ~20 degrees above the plane on a long lens, so the ring
 * reads as an ellipse without the near cards ballooning.
 * ------------------------------------------------------------------ */

const RADIUS = 9.5
const CARD_H = 3.0
const FOV = 28
const CAM = new THREE.Vector3(0, 14.5, 40)

/** How many times the set repeats around the ring. */
const COPIES = 3

const FOCUS_DIST = 12

/* ------------------------------------------------------------------ */

type Slot = { base: number; photo: number }

function buildRing(count: number): Slot[] {
  const total = count * COPIES
  return Array.from({ length: total }, (_, i) => ({
    base: (i / total) * Math.PI * 2,
    // Offset each lap so the same photo never lands opposite itself.
    photo: (i + Math.floor(i / count) * 7) % count,
  }))
}

type RingState = {
  angle: number
  velocity: number
  dragging: boolean
  distance: number
}

/* ------------------------------------------------------------------ *
 * One card
 * ------------------------------------------------------------------ */

function Card({
  loaded,
  slot,
  ring,
  index,
  focused,
  anyFocused,
  onPick,
}: {
  loaded: Loaded
  slot: Slot
  ring: React.RefObject<RingState>
  index: number
  focused: boolean
  anyFocused: boolean
  onPick: (i: number) => void
}) {
  const mesh = useRef<THREE.Mesh>(null!)
  const material = useRef<THREE.MeshBasicMaterial>(null!)
  const hovered = useRef(false)
  const appear = useRef(0)

  const w = CARD_H * loaded.aspect

  // Where a picked card flies to, and how it must be turned to face us.
  const focus = useMemo(() => {
    const forward = new THREE.Vector3(0, 0, 0).sub(CAM).normalize()
    const position = CAM.clone().addScaledVector(forward, FOCUS_DIST)
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(
      // Eye first, then target: the matrix's +Z becomes (eye - target), so this
      // points the plane's front face back at the camera rather than away.
      new THREE.Matrix4().lookAt(CAM, position, new THREE.Vector3(0, 1, 0)),
    )
    const visibleH = 2 * FOCUS_DIST * Math.tan((FOV * Math.PI) / 360)
    return { position, quaternion, scale: (visibleH * 0.78) / CARD_H }
  }, [])

  useFrame((_, delta) => {
    const m = mesh.current
    const mat = material.current
    appear.current = THREE.MathUtils.damp(appear.current, 1, 3, delta)

    if (focused) {
      m.position.lerp(focus.position, 1 - Math.exp(-8 * delta))
      m.quaternion.slerp(focus.quaternion, 1 - Math.exp(-8 * delta))
      m.scale.setScalar(THREE.MathUtils.damp(m.scale.x, focus.scale, 8, delta))
      m.renderOrder = 9999
      mat.opacity = appear.current
      mat.color.setScalar(1)
      mat.depthTest = false
      return
    }

    mat.depthTest = true
    const theta = slot.base + ring.current.angle

    const x = Math.sin(theta) * RADIUS
    const z = Math.cos(theta) * RADIUS
    const target = tmpVec.set(x, 0, z)

    // Snap while idle, ease only when coming back from a focused state.
    m.position.lerp(target, 1 - Math.exp(-12 * delta))

    // Face along the tangent: quarter-turn off the radial direction.
    tmpEuler.set(0, theta + Math.PI / 2, 0)
    tmpQuat.setFromEuler(tmpEuler)
    m.quaternion.slerp(tmpQuat, 1 - Math.exp(-12 * delta))

    const scale = hovered.current && !anyFocused ? 1.08 : 1
    m.scale.setScalar(THREE.MathUtils.damp(m.scale.x, scale, 8, delta))

    // Cards on the far half sit behind the near ones — pull them back a
    // little so the ring reads as a volume rather than a flat wreath.
    const depth = (Math.cos(theta) + 1) / 2 // 1 = nearest, 0 = furthest
    const shade = 0.62 + depth * 0.38
    const bright = shade * (hovered.current && !anyFocused ? 1.2 : 1)

    mat.opacity = THREE.MathUtils.damp(
      mat.opacity,
      (anyFocused ? 0.12 : 1) * appear.current,
      8,
      delta,
    )
    mat.color.setScalar(THREE.MathUtils.damp(mat.color.r, bright, 8, delta))
    m.renderOrder = 0
  })

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (ring.current.distance > 6) return
    onPick(index)
  }

  return (
    <mesh
      ref={mesh}
      onClick={handleClick}
      onPointerOver={(e) => {
        e.stopPropagation()
        hovered.current = true
      }}
      onPointerOut={() => {
        hovered.current = false
      }}
    >
      <planeGeometry args={[w, CARD_H]} />
      <meshBasicMaterial
        ref={material}
        map={loaded.texture}
        transparent
        opacity={0}
        toneMapped={false}
        // Both faces carry the image — half the ring is turned away from us,
        // and blank card backs would break the illusion.
        side={THREE.DoubleSide}
      />
    </mesh>
  )
}

const tmpVec = new THREE.Vector3()
const tmpEuler = new THREE.Euler()
const tmpQuat = new THREE.Quaternion()

/* ------------------------------------------------------------------ *
 * Spin control
 * ------------------------------------------------------------------ */

function Spinner({
  ring,
  enabled,
  onBackgroundClick,
}: {
  ring: React.RefObject<RingState>
  enabled: boolean
  onBackgroundClick: () => void
}) {
  const { gl, size } = useThree()

  useEffect(() => {
    const el = gl.domElement
    const r = ring.current
    let last = 0
    let pressed = false
    let moved = false
    const perPixel = (Math.PI * 1.4) / size.width

    const down = (e: PointerEvent) => {
      pressed = true
      r.distance = 0
      moved = false
      last = e.clientX
      if (!enabled) return
      r.dragging = true
      r.velocity = 0
      el.setPointerCapture(e.pointerId)
      el.style.cursor = 'grabbing'
    }

    const move = (e: PointerEvent) => {
      if (!pressed) return
      const dx = e.clientX - last
      last = e.clientX
      r.distance += Math.abs(dx)
      if (r.distance > 6) moved = true
      if (!r.dragging) return
      const d = dx * perPixel
      r.angle += d
      r.velocity = d
    }

    const up = (e: PointerEvent) => {
      if (!pressed) return
      pressed = false
      const was = r.dragging
      r.dragging = false
      el.style.cursor = enabled ? 'grab' : 'zoom-out'
      if (was && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
      if (!moved && !enabled) onBackgroundClick()
    }

    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (!enabled) return
      r.angle += e.deltaY * 0.0016
      r.velocity = e.deltaY * 0.0004
    }

    el.style.cursor = enabled ? 'grab' : 'zoom-out'
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
    }
  }, [gl, size.width, enabled, ring, onBackgroundClick])

  useFrame(() => {
    const r = ring.current
    if (r.dragging || !enabled) return
    if (Math.abs(r.velocity) < 1e-5) {
      // A slow idle drift, so the ring never looks frozen.
      r.angle += 0.0006
      return
    }
    r.angle += r.velocity
    r.velocity *= 0.95
  })

  return null
}

/* ------------------------------------------------------------------ */

function Scene({
  photos,
  slots,
  focused,
  setFocused,
  ring,
}: {
  photos: Photo[]
  slots: Slot[]
  focused: number | null
  setFocused: (i: number | null) => void
  ring: React.RefObject<RingState>
}) {
  const urls = useMemo(() => photos.map((p) => p.url), [photos])
  const loaded = useTextures(urls)
  const pick = useCallback(
    (i: number) => setFocused(focused === i ? null : i),
    [focused, setFocused],
  )

  return (
    <>
      <Spinner ring={ring} enabled={focused === null} onBackgroundClick={() => setFocused(null)} />
      {slots.map((slot, i) => {
        const l = loaded[slot.photo]
        if (!l) return null
        return (
          <Card
            key={i}
            index={i}
            loaded={l}
            slot={slot}
            ring={ring}
            focused={focused === i}
            anyFocused={focused !== null}
            onPick={pick}
          />
        )
      })}
    </>
  )
}

export default function RingCatalog({
  photos,
  onFocusChange,
}: {
  photos: Photo[]
  onFocusChange?: (p: Photo | null) => void
}) {
  const [focused, setFocused] = useState<number | null>(null)
  const [ready, setReady] = useState(false)
  const ring = useRef<RingState>({ angle: 0, velocity: 0, dragging: false, distance: 0 })

  const slots = useMemo(() => buildRing(photos.length), [photos.length])

  useEffect(() => {
    onFocusChange?.(focused === null ? null : photos[slots[focused].photo])
  }, [focused, photos, slots, onFocusChange])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFocused(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="stage" data-ready={ready}>
      <Canvas
        camera={{ position: [CAM.x, CAM.y, CAM.z], fov: FOV, near: 0.5, far: 200 }}
        dpr={[1, 2]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl, camera }) => {
          gl.setClearColor('#0a0a0b')
          camera.lookAt(0, 0, 0)
          setReady(true)
        }}
      >
        <Scene
          photos={photos}
          slots={slots}
          focused={focused}
          setFocused={setFocused}
          ring={ring}
        />
      </Canvas>
    </div>
  )
}
