import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import type { Photo } from '../photos'
import { useTextures, type Loaded } from '../useTextures'

/* ------------------------------------------------------------------ *
 * A clustered ball of photographs.
 *
 * Positions fill a sphere; the planes themselves never turn with it —
 * they stay square-on to the camera, so you are always looking at a
 * photograph rather than at its edge. Dragging turns the whole cluster
 * in whatever direction you pull, and because it's a rotation there is
 * no seam: the photographs simply come back around.
 *
 * Everything is opaque and dimmed by colour rather than opacity, so the
 * depth buffer does the sorting on its own. Fading in from black reads
 * the same as fading in from nothing against this background.
 * ------------------------------------------------------------------ */

const RADIUS = 6.8
const CARD_H = 1.9
const FOV = 32
const CAM_Z = 28
const COPIES = 2
const FOCUS_DIST = 12

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/* ------------------------------------------------------------------ */

type Node = { base: THREE.Vector3; photo: number }

function buildCluster(count: number): Node[] {
  const total = count * COPIES

  return Array.from({ length: total }, (_, i) => {
    // Fibonacci sphere for the direction — even coverage, no clumping at
    // the poles the way naive lat/long sampling gives you.
    const t = (i + 0.5) / total
    const phi = Math.acos(1 - 2 * t)
    const theta = GOLDEN_ANGLE * i

    // Cube-rooted radius fills the volume evenly instead of crowding the
    // centre; the floor keeps a small hollow so it reads as a ball rather
    // than a blob.
    const u = ((i * 0.6180339887) % 1) * 0.72 + 0.28
    const r = RADIUS * Math.cbrt(u)

    return {
      base: new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * r,
        Math.sin(phi) * Math.sin(theta) * r,
        Math.cos(phi) * r,
      ),
      photo: (i + Math.floor(i / count) * 7) % count,
    }
  })
}

type SpinState = {
  quat: THREE.Quaternion
  vx: number
  vy: number
  dragging: boolean
  distance: number
}

/* ------------------------------------------------------------------ *
 * One photograph
 * ------------------------------------------------------------------ */

const tmp = new THREE.Vector3()

function Card({
  loaded,
  node,
  spin,
  index,
  focused,
  anyFocused,
  onPick,
}: {
  loaded: Loaded
  node: Node
  spin: React.RefObject<SpinState>
  index: number
  focused: boolean
  anyFocused: boolean
  onPick: (i: number) => void
}) {
  const mesh = useRef<THREE.Mesh>(null!)
  const material = useRef<THREE.MeshBasicMaterial>(null!)
  const hovered = useRef(false)
  const appear = useRef(0)
  const { camera, size } = useThree()

  const w = CARD_H * loaded.aspect

  const focus = useMemo(() => {
    const visibleH = 2 * FOCUS_DIST * Math.tan((FOV * Math.PI) / 360)
    const visibleW = visibleH * (size.width / size.height)
    return {
      z: CAM_Z - FOCUS_DIST,
      scale: Math.min((visibleH * 0.84) / CARD_H, (visibleW * 0.84) / w),
    }
  }, [w, size.width, size.height])

  useFrame((_, delta) => {
    const m = mesh.current
    const mat = material.current
    appear.current = THREE.MathUtils.damp(appear.current, 1, 2.5, delta)

    // Always square-on to the camera — the cluster turns, the pictures don't.
    m.quaternion.copy(camera.quaternion)

    if (focused) {
      m.position.lerp(tmp.set(0, 0, focus.z), 1 - Math.exp(-8 * delta))
      m.scale.setScalar(THREE.MathUtils.damp(m.scale.x, focus.scale, 8, delta))
      m.renderOrder = 10000
      mat.color.setScalar(appear.current)
      return
    }

    tmp.copy(node.base).applyQuaternion(spin.current.quat)
    m.position.lerp(tmp, 1 - Math.exp(-14 * delta))

    // Front of the ball reads bright, back of it falls away into the ground.
    const depth = (m.position.z + RADIUS) / (2 * RADIUS) // 0 back, 1 front
    const lit = 0.22 + THREE.MathUtils.clamp(depth, 0, 1) * 0.78
    const target = (anyFocused ? 0.12 : 1) * lit * (hovered.current ? 1.25 : 1)
    mat.color.setScalar(THREE.MathUtils.damp(mat.color.r, target * appear.current, 8, delta))

    const s = hovered.current && !anyFocused ? 1.12 : 1
    m.scale.setScalar(THREE.MathUtils.damp(m.scale.x, s, 8, delta))
    m.renderOrder = 0
  })

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (spin.current.distance > 6) return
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
      <meshBasicMaterial ref={material} map={loaded.texture} toneMapped={false} color="#000000" />
    </mesh>
  )
}

/* ------------------------------------------------------------------ *
 * Trackball
 * ------------------------------------------------------------------ */

const X_AXIS = new THREE.Vector3(1, 0, 0)
const Y_AXIS = new THREE.Vector3(0, 1, 0)
const qx = new THREE.Quaternion()
const qy = new THREE.Quaternion()

function applySpin(spin: SpinState, dx: number, dy: number) {
  qy.setFromAxisAngle(Y_AXIS, dx)
  qx.setFromAxisAngle(X_AXIS, dy)
  // Pre-multiply so the turn happens about world axes — that's what makes a
  // drag push the cluster the way your hand moved, whatever it did before.
  spin.quat.premultiply(qy).premultiply(qx)
}

function Trackball({
  spin,
  enabled,
  onBackgroundClick,
}: {
  spin: React.RefObject<SpinState>
  enabled: boolean
  onBackgroundClick: () => void
}) {
  const { gl, size } = useThree()

  useEffect(() => {
    const el = gl.domElement
    const s = spin.current
    let last = { x: 0, y: 0 }
    let pressed = false
    let moved = false
    const perPixel = (Math.PI * 1.1) / size.height

    const down = (e: PointerEvent) => {
      pressed = true
      s.distance = 0
      moved = false
      last = { x: e.clientX, y: e.clientY }
      if (!enabled) return
      s.dragging = true
      s.vx = 0
      s.vy = 0
      el.setPointerCapture(e.pointerId)
      el.style.cursor = 'grabbing'
    }

    const move = (e: PointerEvent) => {
      if (!pressed) return
      const dx = e.clientX - last.x
      const dy = e.clientY - last.y
      last = { x: e.clientX, y: e.clientY }
      s.distance += Math.hypot(dx, dy)
      if (s.distance > 6) moved = true
      if (!s.dragging) return

      const ax = dx * perPixel
      const ay = dy * perPixel
      applySpin(s, ax, ay)
      s.vx = ax
      s.vy = ay
    }

    const up = (e: PointerEvent) => {
      if (!pressed) return
      pressed = false
      const was = s.dragging
      s.dragging = false
      el.style.cursor = enabled ? 'grab' : 'zoom-out'
      if (was && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
      if (!moved && !enabled) onBackgroundClick()
    }

    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (!enabled) return
      const a = e.deltaY * 0.0016
      applySpin(s, 0, a)
      s.vy = a * 0.35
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
  }, [gl, size.height, enabled, spin, onBackgroundClick])

  useFrame(() => {
    const s = spin.current
    if (s.dragging || !enabled) return

    if (Math.abs(s.vx) < 1e-5 && Math.abs(s.vy) < 1e-5) {
      applySpin(s, 0.0007, 0) // a slow idle turn, so it never looks stalled
      return
    }
    applySpin(s, s.vx, s.vy)
    s.vx *= 0.955
    s.vy *= 0.955
  })

  return null
}

/* ------------------------------------------------------------------ */

function Scene({
  photos,
  nodes,
  focused,
  setFocused,
  spin,
}: {
  photos: Photo[]
  nodes: Node[]
  focused: number | null
  setFocused: (i: number | null) => void
  spin: React.RefObject<SpinState>
}) {
  const urls = useMemo(() => photos.map((p) => p.url), [photos])
  const loaded = useTextures(urls)
  const pick = useCallback(
    (i: number) => setFocused(focused === i ? null : i),
    [focused, setFocused],
  )

  return (
    <>
      <Trackball spin={spin} enabled={focused === null} onBackgroundClick={() => setFocused(null)} />
      {nodes.map((node, i) => {
        const l = loaded[node.photo]
        if (!l) return null
        return (
          <Card
            key={i}
            index={i}
            loaded={l}
            node={node}
            spin={spin}
            focused={focused === i}
            anyFocused={focused !== null}
            onPick={pick}
          />
        )
      })}
    </>
  )
}

export default function Cluster({
  photos,
  onFocusChange,
}: {
  photos: Photo[]
  onFocusChange?: (p: Photo | null) => void
}) {
  const [focused, setFocused] = useState<number | null>(null)
  const [ready, setReady] = useState(false)

  const nodes = useMemo(() => buildCluster(photos.length), [photos.length])
  const spin = useRef<SpinState>({
    quat: new THREE.Quaternion(),
    vx: 0,
    vy: 0,
    dragging: false,
    distance: 0,
  })

  useEffect(() => {
    onFocusChange?.(focused === null ? null : photos[nodes[focused].photo])
  }, [focused, photos, nodes, onFocusChange])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFocused(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="stage" data-ready={ready}>
      <Canvas
        camera={{ position: [0, 0, CAM_Z], fov: FOV, near: 0.5, far: 200 }}
        dpr={[1, 2]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          gl.setClearColor('#0a0a0b')
          setReady(true)
        }}
      >
        <Scene photos={photos} nodes={nodes} focused={focused} setFocused={setFocused} spin={spin} />
      </Canvas>
    </div>
  )
}
