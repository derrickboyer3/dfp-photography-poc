import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import type { Photo } from '../photos'
import { useTextures, type Loaded } from '../useTextures'

/* ------------------------------------------------------------------ *
 * Flipping through a record crate.
 *
 * Cards stack away from the camera, each leaning back and peeking a
 * little above the one in front, the way records sit in a rack. The card
 * at the front stands upright and readable; everything behind it recedes,
 * tilts and darkens.
 *
 * Flicking forward pushes the front card past you — it swings upright,
 * drops toward the viewer and dissolves, and the next one takes its
 * place. Released mid-flick, the stack settles onto a whole card rather
 * than resting between two.
 * ------------------------------------------------------------------ */

const CARD_H = 3.4
const FOV = 24
const CAM = new THREE.Vector3(0, 4.6, 13)
const LOOK = new THREE.Vector3(0, -0.35, -2)

const GAP_Z = 0.55 // how far back each successive card sits
const GAP_Y = 0.055 // how far it peeks up above the one in front
const LEAN = -0.32 // radians; negative tips the top away from us

const VISIBLE = 15 // cards deep before the stack fades out
const PASSED = 1 // a card is only mid-flip for one step, so at rest none are

const COPIES = 2
const FOCUS_DIST = 9

const wrapPositive = (v: number, size: number) => ((v % size) + size) % size

/* ------------------------------------------------------------------ */

type Slot = { index: number; photo: number; jitterX: number; jitterRoll: number }

function buildCrate(count: number): Slot[] {
  const total = count * COPIES
  return Array.from({ length: total }, (_, i) => ({
    index: i,
    photo: (i + Math.floor(i / count) * 9) % count,
    // Records never sit perfectly square in a crate.
    jitterX: ((((i * 0.6180339887) % 1) - 0.5) * 0.16),
    jitterRoll: ((((i * 0.7548776662) % 1) - 0.5) * 0.05),
  }))
}

type CrateState = {
  flip: number
  velocity: number
  dragging: boolean
  distance: number
  total: number
}

/* ------------------------------------------------------------------ *
 * One record
 * ------------------------------------------------------------------ */

function Record({
  loaded,
  slot,
  crate,
  index,
  focused,
  anyFocused,
  onPick,
}: {
  loaded: Loaded
  slot: Slot
  crate: React.RefObject<CrateState>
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

  const focus = useMemo(() => {
    const forward = LOOK.clone().sub(CAM).normalize()
    const position = CAM.clone().addScaledVector(forward, FOCUS_DIST)
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(
      // Eye first, then target: the matrix's +Z becomes (eye - target), so this
      // points the plane's front face back at the camera rather than away.
      new THREE.Matrix4().lookAt(CAM, position, new THREE.Vector3(0, 1, 0)),
    )
    const visibleH = 2 * FOCUS_DIST * Math.tan((FOV * Math.PI) / 360)
    return { position, quaternion, scale: (visibleH * 0.8) / CARD_H }
  }, [])

  useFrame((_, delta) => {
    const c = crate.current
    const m = mesh.current
    const mat = material.current
    appear.current = THREE.MathUtils.damp(appear.current, 1, 3, delta)

    if (focused) {
      m.position.lerp(focus.position, 1 - Math.exp(-8 * delta))
      m.quaternion.slerp(focus.quaternion, 1 - Math.exp(-8 * delta))
      m.scale.setScalar(THREE.MathUtils.damp(m.scale.x, focus.scale, 8, delta))
      m.renderOrder = 9999
      mat.depthTest = false
      mat.opacity = appear.current
      mat.color.setScalar(1)
      return
    }
    mat.depthTest = true

    // Depth in the stack. 0 is the front card; a small negative value means
    // it has just been flipped past and is on its way out.
    let k = wrapPositive(slot.index - c.flip, c.total)
    if (k > c.total - PASSED - 1) k -= c.total

    if (k < -PASSED) {
      m.visible = false
      return
    }
    m.visible = true

    // Past the front: swing upright, drop toward the viewer, dissolve.
    const passing = k < 0 ? -k / PASSED : 0

    m.position.set(
      slot.jitterX,
      k * GAP_Y - passing * 0.9,
      -k * GAP_Z + passing * 1.4,
    )

    // Front card stands up; the ones behind lean back into the crate.
    const lean = LEAN * THREE.MathUtils.clamp(k, 0, 1) * (1 - passing) - passing * 0.5
    m.rotation.set(lean, 0, slot.jitterRoll * (1 - passing))

    const scale = (1 - Math.max(k, 0) * 0.012) * (hovered.current && !anyFocused ? 1.03 : 1)
    m.scale.setScalar(THREE.MathUtils.damp(m.scale.x, scale, 9, delta))

    const deep = THREE.MathUtils.clamp((k - VISIBLE * 0.55) / (VISIBLE * 0.45), 0, 1)
    const fade = (1 - deep) * Math.pow(1 - passing, 1.8)
    mat.opacity = THREE.MathUtils.damp(
      mat.opacity,
      (anyFocused ? 0.1 : 1) * fade * appear.current,
      9,
      delta,
    )

    const bright = (1 - Math.max(k, 0) / VISIBLE) * 0.62 + 0.38
    mat.color.setScalar(bright * (hovered.current && !anyFocused ? 1.15 : 1))
    m.renderOrder = Math.round(1000 - k * 10)
  })

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (crate.current.distance > 6) return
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
        side={THREE.DoubleSide}
      />
    </mesh>
  )
}

/* ------------------------------------------------------------------ *
 * Flip control
 * ------------------------------------------------------------------ */

function Flipper({
  crate,
  enabled,
  onBackgroundClick,
}: {
  crate: React.RefObject<CrateState>
  enabled: boolean
  onBackgroundClick: () => void
}) {
  const { gl, size } = useThree()

  useEffect(() => {
    const el = gl.domElement
    const c = crate.current
    let last = 0
    let pressed = false
    let moved = false
    const perPixel = 9 / size.height

    const down = (e: PointerEvent) => {
      pressed = true
      c.distance = 0
      moved = false
      last = e.clientY
      if (!enabled) return
      c.dragging = true
      c.velocity = 0
      el.setPointerCapture(e.pointerId)
      el.style.cursor = 'grabbing'
    }

    const move = (e: PointerEvent) => {
      if (!pressed) return
      const dy = e.clientY - last
      last = e.clientY
      c.distance += Math.abs(dy)
      if (c.distance > 6) moved = true
      if (!c.dragging) return
      // Dragging up pulls the next record forward.
      const d = -dy * perPixel
      c.flip += d
      c.velocity = d
    }

    const up = (e: PointerEvent) => {
      if (!pressed) return
      pressed = false
      const was = c.dragging
      c.dragging = false
      el.style.cursor = enabled ? 'grab' : 'zoom-out'
      if (was && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
      if (!moved && !enabled) onBackgroundClick()
    }

    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (!enabled) return
      c.flip += e.deltaY * 0.0042
      c.velocity = e.deltaY * 0.0012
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
  }, [gl, size.height, enabled, crate, onBackgroundClick])

  useFrame((_, delta) => {
    const c = crate.current
    if (c.dragging || !enabled) return

    if (Math.abs(c.velocity) > 0.0012) {
      c.flip += c.velocity
      c.velocity *= 0.9
      return
    }
    // Settle onto a whole card — a crate doesn't rest between two records.
    c.velocity = 0
    c.flip = THREE.MathUtils.damp(c.flip, Math.round(c.flip), 7, delta)
  })

  return null
}

/* ------------------------------------------------------------------ */

function Scene({
  photos,
  slots,
  focused,
  setFocused,
  crate,
}: {
  photos: Photo[]
  slots: Slot[]
  focused: number | null
  setFocused: (i: number | null) => void
  crate: React.RefObject<CrateState>
}) {
  const urls = useMemo(() => photos.map((p) => p.url), [photos])
  const loaded = useTextures(urls)
  const pick = useCallback(
    (i: number) => setFocused(focused === i ? null : i),
    [focused, setFocused],
  )

  return (
    <>
      <Flipper
        crate={crate}
        enabled={focused === null}
        onBackgroundClick={() => setFocused(null)}
      />
      {slots.map((slot, i) => {
        const l = loaded[slot.photo]
        if (!l) return null
        return (
          <Record
            key={i}
            index={i}
            loaded={l}
            slot={slot}
            crate={crate}
            focused={focused === i}
            anyFocused={focused !== null}
            onPick={pick}
          />
        )
      })}
    </>
  )
}

export default function CrateFlip({
  photos,
  onFocusChange,
}: {
  photos: Photo[]
  onFocusChange?: (p: Photo | null) => void
}) {
  const [focused, setFocused] = useState<number | null>(null)
  const [ready, setReady] = useState(false)

  const slots = useMemo(() => buildCrate(photos.length), [photos.length])
  const crate = useRef<CrateState>({
    flip: 0,
    velocity: 0,
    dragging: false,
    distance: 0,
    total: slots.length,
  })
  crate.current.total = slots.length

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
          camera.lookAt(LOOK)
          setReady(true)
        }}
      >
        <Scene
          photos={photos}
          slots={slots}
          focused={focused}
          setFocused={setFocused}
          crate={crate}
        />
      </Canvas>
    </div>
  )
}
