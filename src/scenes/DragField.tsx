import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import type { Photo } from '../photos'
import { useTextures, type Loaded } from '../useTextures'

/* ------------------------------------------------------------------ *
 * An endless volume of frames.
 *
 *   drag   -> pans X/Y, wrapping at the grid seam
 *   scroll -> moves through depth layers, wrapping at the depth seam
 *
 * Both seams are hidden: X/Y frames teleport while off-screen, depth
 * frames fade to black before they reach either end of the tunnel. The
 * result reads as infinite in every direction.
 *
 * Camera sits at the origin looking down -Z. Frames live between NEAR
 * and NEAR + DEPTH.
 * ------------------------------------------------------------------ */

const CELL_W = 7.0
const CELL_H = 6.0
const FOV = 42

const LAYERS = 3
const LAYER_GAP = 8
const DEPTH = LAYERS * LAYER_GAP // total tunnel length
const NEAR = 5.5 // closest a frame gets before it dissolves

const FOCUS_Z = -6.4

const smoothstep = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Keeps a coordinate inside [-size/2, size/2) — used for the X/Y seam. */
const wrapCentred = (v: number, size: number) =>
  (((v + size / 2) % size) + size) % size - size / 2

/** Keeps a coordinate inside [0, size) — used for the depth seam. */
const wrapPositive = (v: number, size: number) => ((v % size) + size) % size

/* ------------------------------------------------------------------ *
 * Layout
 * ------------------------------------------------------------------ */

type Cell = { bx: number; by: number; layer: number; photo: number }

/**
 * Every layer carries the *whole* set, not a slice of it. Splitting the
 * photos across layers leaves each one too thin to read as a plane, and
 * without density at each depth you never get the occlusion that makes it
 * feel like a volume. Each layer is re-seeded and offset so the repeats
 * don't line up.
 */
function buildGrid(count: number) {
  const cols = Math.max(3, Math.ceil(Math.sqrt(count * 1.45)))
  const rows = Math.max(3, Math.ceil(count / cols))
  const gridW = cols * CELL_W
  const gridH = rows * CELL_H

  const cells: Cell[] = []

  for (let layer = 0; layer < LAYERS; layer++) {
    // Reorder the photos per layer so the same image never sits directly
    // behind itself. Coprime stride keeps it a permutation.
    const stride = [1, 7, 13][layer % 3]
    const seed = layer * 31.7

    for (let i = 0; i < count; i++) {
      const col = i % cols
      const row = Math.floor(i / cols)

      const jx = ((((i + seed) * 0.6180339887) % 1) - 0.5) * 1.35
      const jy = ((((i + seed) * 0.7548776662) % 1) - 0.5) * 1.15

      // Push each layer off the others' column lines so depths interleave.
      const lx = layer * CELL_W * 0.41
      const ly = layer * CELL_H * 0.33

      cells.push({
        bx: (col - (cols - 1) / 2) * CELL_W + jx + lx,
        by: (row - (rows - 1) / 2) * CELL_H + jy + ly,
        layer,
        photo: (i * stride + layer * 5) % count,
      })
    }
  }

  return { cells, gridW, gridH }
}

/* ------------------------------------------------------------------ *
 * Interaction state — mutated outside React, read every frame
 * ------------------------------------------------------------------ */

type FieldState = {
  offset: THREE.Vector2
  velocity: THREE.Vector2
  dragging: boolean
  distance: number
  /** Where the wheel wants us to be, in world units of depth. */
  depthTarget: number
  /** Smoothed value the frames actually use. */
  depth: number
}

/* ------------------------------------------------------------------ *
 * One frame
 * ------------------------------------------------------------------ */

function Tile({
  loaded,
  cell,
  grid,
  field,
  index,
  focused,
  anyFocused,
  onPick,
}: {
  loaded: Loaded
  cell: Cell
  grid: { gridW: number; gridH: number }
  field: React.RefObject<FieldState>
  index: number
  focused: boolean
  anyFocused: boolean
  onPick: (i: number) => void
}) {
  const mesh = useRef<THREE.Mesh>(null!)
  const material = useRef<THREE.MeshBasicMaterial>(null!)
  const hovered = useRef(false)
  const wasFocused = useRef(false)
  const returning = useRef(0)

  const [w, h] = useMemo(() => {
    const maxW = CELL_W * 0.62
    const maxH = CELL_H * 0.58
    return loaded.aspect > maxW / maxH
      ? [maxW, maxW / loaded.aspect]
      : [maxH * loaded.aspect, maxH]
  }, [loaded.aspect])

  const focusScale = useMemo(() => {
    const visibleH = 2 * Math.abs(FOCUS_Z) * Math.tan((FOV * Math.PI) / 360)
    return (visibleH * 0.78) / h
  }, [h])

  useFrame((_, delta) => {
    const f = field.current
    const m = mesh.current
    const mat = material.current

    if (focused) {
      wasFocused.current = true
      m.position.x = THREE.MathUtils.damp(m.position.x, 0, 7, delta)
      m.position.y = THREE.MathUtils.damp(m.position.y, 0, 7, delta)
      m.position.z = THREE.MathUtils.damp(m.position.z, FOCUS_Z, 7, delta)
      m.scale.setScalar(THREE.MathUtils.damp(m.scale.x, focusScale, 7, delta))
      m.renderOrder = 9999
      mat.opacity = THREE.MathUtils.damp(mat.opacity, 1, 8, delta)
      mat.color.setScalar(1)
      return
    }

    if (wasFocused.current) {
      wasFocused.current = false
      returning.current = 0.55
    }

    /* ---- depth: wrap through the tunnel ---- */
    const dist = NEAR + wrapPositive(cell.layer * LAYER_GAP - f.depth, DEPTH)
    const t = (dist - NEAR) / DEPTH // 0 = closest, 1 = furthest

    /* ---- x/y: wrap across the grid seam ---- */
    const tx = wrapCentred(cell.bx + f.offset.x, grid.gridW)
    const ty = wrapCentred(cell.by + f.offset.y, grid.gridH)

    if (returning.current > 0) {
      returning.current -= delta
      m.position.x = THREE.MathUtils.damp(m.position.x, tx, 7, delta)
      m.position.y = THREE.MathUtils.damp(m.position.y, ty, 7, delta)
      m.position.z = THREE.MathUtils.damp(m.position.z, -dist, 7, delta)
    } else {
      m.position.set(tx, ty, -dist)
    }

    // Only a light nudge against perspective shrink — cancelling it flattens
    // the volume into a mosaic and the depth stops reading.
    const depthScale = 1 + t * 0.25
    const interact = anyFocused ? 1 : hovered.current ? 1.05 : 1
    m.scale.setScalar(THREE.MathUtils.damp(m.scale.x, depthScale * interact, 7, delta))

    // Dissolve at both ends of the tunnel so neither seam is ever visible.
    const tunnelFade = smoothstep(0, 0.09, t) * (1 - smoothstep(0.86, 1, t))
    const target = (anyFocused ? 0.08 : 1) * tunnelFade
    mat.opacity = THREE.MathUtils.damp(mat.opacity, target, 8, delta)

    // Distance darkens. This carries most of the depth cue — without it
    // every layer reads at the same plane no matter how it's scaled.
    const brightness = (0.34 + (1 - t) * 0.66) * (hovered.current ? 1.18 : 1)
    mat.color.setScalar(THREE.MathUtils.damp(mat.color.r, brightness, 7, delta))

    // Nearer frames paint last, so they sit in front of deeper ones.
    m.renderOrder = Math.round(-dist * 10)
    m.visible = mat.opacity > 0.01
  })

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (field.current.distance > 6) return // that was a drag
    onPick(index)
  }

  return (
    <mesh
      ref={mesh}
      position={[cell.bx, cell.by, -(NEAR + cell.layer * LAYER_GAP)]}
      onClick={handleClick}
      onPointerOver={(e) => {
        e.stopPropagation()
        hovered.current = true
      }}
      onPointerOut={() => {
        hovered.current = false
      }}
    >
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial
        ref={material}
        map={loaded.texture}
        transparent
        opacity={0}
        toneMapped={false}
        depthWrite={false}
        depthTest={false}
      />
    </mesh>
  )
}

/* ------------------------------------------------------------------ *
 * Controller — drag pans, wheel travels
 * ------------------------------------------------------------------ */

function Controller({
  field,
  enabled,
  onBackgroundClick,
}: {
  field: React.RefObject<FieldState>
  enabled: boolean
  onBackgroundClick: () => void
}) {
  const { gl, size } = useThree()

  const worldPerPixel = useMemo(() => {
    // Pan rate is set at the middle layer so dragging feels right on average.
    const midDist = NEAR + DEPTH / 2
    return (2 * midDist * Math.tan((FOV * Math.PI) / 360)) / size.height
  }, [size.height])

  useEffect(() => {
    const el = gl.domElement
    const f = field.current
    let last = { x: 0, y: 0 }
    let pressed = false
    let moved = false

    const down = (e: PointerEvent) => {
      pressed = true
      f.distance = 0
      moved = false
      last = { x: e.clientX, y: e.clientY }
      if (!enabled) return
      f.dragging = true
      f.velocity.set(0, 0)
      el.setPointerCapture(e.pointerId)
      el.style.cursor = 'grabbing'
    }

    const move = (e: PointerEvent) => {
      if (!pressed) return
      const dx = e.clientX - last.x
      const dy = e.clientY - last.y
      last = { x: e.clientX, y: e.clientY }
      f.distance += Math.hypot(dx, dy)
      if (f.distance > 6) moved = true
      if (!f.dragging) return

      const wx = dx * worldPerPixel
      const wy = -dy * worldPerPixel
      f.offset.x += wx
      f.offset.y += wy
      f.velocity.set(wx, wy)
    }

    const up = (e: PointerEvent) => {
      if (!pressed) return
      pressed = false
      const wasDragging = f.dragging
      f.dragging = false
      el.style.cursor = enabled ? 'grab' : 'zoom-out'
      if (wasDragging && el.hasPointerCapture(e.pointerId)) {
        el.releasePointerCapture(e.pointerId)
      }
      if (!moved && !enabled) onBackgroundClick()
    }

    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (!enabled) return
      f.depthTarget += e.deltaY * 0.012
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
  }, [gl, worldPerPixel, enabled, field, onBackgroundClick])

  useFrame((_, delta) => {
    const f = field.current
    // Depth always eases toward the wheel target, even while focused, so
    // closing a photo doesn't snap the field.
    f.depth = THREE.MathUtils.damp(f.depth, f.depthTarget, 4.5, delta)

    if (f.dragging || !enabled) return
    if (f.velocity.lengthSq() < 1e-7) return
    f.offset.add(f.velocity)
    f.velocity.multiplyScalar(0.94)
  })

  return null
}

/* ------------------------------------------------------------------ *
 * Scene
 * ------------------------------------------------------------------ */

function Field({
  photos,
  cells,
  grid,
  focused,
  setFocused,
  field,
}: {
  photos: Photo[]
  cells: Cell[]
  grid: { gridW: number; gridH: number }
  focused: number | null
  setFocused: (i: number | null) => void
  field: React.RefObject<FieldState>
}) {
  const urls = useMemo(() => photos.map((p) => p.url), [photos])
  const loaded = useTextures(urls)

  const pick = useCallback(
    (i: number) => setFocused(focused === i ? null : i),
    [focused, setFocused],
  )

  return (
    <>
      <Controller
        field={field}
        enabled={focused === null}
        onBackgroundClick={() => setFocused(null)}
      />
      {cells.map((cell, i) => {
        const l = loaded[cell.photo]
        if (!l) return null
        return (
          <Tile
            // Focus is per *cell*, not per photo — the same image appears in
            // every layer, and only the one clicked should come forward.
            key={`${cell.layer}-${i}`}
            index={i}
            loaded={l}
            cell={cell}
            grid={grid}
            field={field}
            focused={focused === i}
            anyFocused={focused !== null}
            onPick={pick}
          />
        )
      })}
    </>
  )
}

export default function DragField({
  photos,
  onFocusChange,
}: {
  photos: Photo[]
  onFocusChange?: (p: Photo | null) => void
}) {
  const [focused, setFocused] = useState<number | null>(null)
  const [ready, setReady] = useState(false)

  // ?depth=16 starts partway down the tunnel — handy for grabbing stills of a
  // particular moment without having to scroll there by hand.
  const start = Number(new URLSearchParams(location.search).get('depth')) || 0

  const field = useRef<FieldState>({
    offset: new THREE.Vector2(),
    velocity: new THREE.Vector2(),
    dragging: false,
    distance: 0,
    depthTarget: start,
    depth: start,
  })

  const { cells, gridW, gridH } = useMemo(() => buildGrid(photos.length), [photos.length])

  useEffect(() => {
    onFocusChange?.(focused === null ? null : photos[cells[focused].photo])
  }, [focused, photos, cells, onFocusChange])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocused(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="stage" data-ready={ready}>
      <Canvas
        camera={{ position: [0, 0, 0], fov: FOV, near: 0.1, far: NEAR + DEPTH + 20 }}
        dpr={[1, 2]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          gl.setClearColor('#0a0a0b')
          setReady(true)
        }}
      >
        <Field
          photos={photos}
          cells={cells}
          grid={{ gridW, gridH }}
          focused={focused}
          setFocused={setFocused}
          field={field}
        />
      </Canvas>
    </div>
  )
}
