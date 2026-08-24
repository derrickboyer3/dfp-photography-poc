import { Suspense, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useTexture } from '@react-three/drei'
import * as THREE from 'three'
import type { Photo } from '../photos'

/* ------------------------------------------------------------------ *
 * Layout
 *
 * Deliberately a pure function of the photo count. Don edits the
 * featured set from the admin panel, so nothing here may assume a
 * fixed number of images or a hand-placed composition.
 * ------------------------------------------------------------------ */

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

export type Slot = {
  position: [number, number, number]
  height: number
  tilt: number
}

export function layout(count: number, spread = 1): Slot[] {
  const Z_GAP = 5.4
  const MIN_R = 2.5 * spread
  const MAX_R = 6.2 * spread

  return Array.from({ length: count }, (_, i) => {
    const angle = i * GOLDEN_ANGLE
    // Low-discrepancy radius: keeps frames off the centre line so the
    // camera flies past them rather than into them, without clustering.
    const t = (i * 0.6180339887) % 1
    const r = MIN_R + t * (MAX_R - MIN_R)
    const jitter = ((i * 0.7548776662) % 1) - 0.5

    return {
      position: [
        Math.cos(angle) * r * 1.35,
        Math.sin(angle) * r * 0.72,
        -i * Z_GAP + jitter * 1.6,
      ],
      height: 2.5 + (((i * 0.3819660113) % 1) - 0.5) * 1.1,
      tilt: jitter * 0.06,
    }
  })
}

/* ------------------------------------------------------------------ *
 * A single frame
 * ------------------------------------------------------------------ */

function Frame({
  texture,
  slot,
  onHover,
  photo,
}: {
  texture: THREE.Texture
  slot: Slot
  photo: Photo
  onHover: (p: Photo | null) => void
}) {
  const mesh = useRef<THREE.Mesh>(null!)
  const material = useRef<THREE.MeshBasicMaterial>(null!)
  const hovered = useRef(false)
  const scale = useRef(1)

  const aspect = useMemo(() => {
    const img = texture.image as { width: number; height: number } | undefined
    return img && img.height ? img.width / img.height : 1.5
  }, [texture])

  const width = slot.height * aspect

  useFrame((state, delta) => {
    const camZ = state.camera.position.z
    const dz = camZ - slot.position[2] // + when the frame is ahead of us

    // Frames stay solid ahead of the camera — fog handles distance falloff.
    // Only the moment of passing behind gets an explicit fade.
    const opacity = dz < 0 ? Math.max(0, 1 + dz / 3.2) : 1

    const target = hovered.current ? 1.06 : 1
    scale.current = THREE.MathUtils.damp(scale.current, target, 6, delta)
    mesh.current.scale.setScalar(scale.current)

    const boost = hovered.current ? 1.08 : 0.94
    material.current.opacity = opacity
    material.current.color.setScalar(boost)
    mesh.current.visible = opacity > 0.01
  })

  const enter = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    hovered.current = true
    onHover(photo)
    document.body.style.cursor = 'pointer'
  }
  const leave = () => {
    hovered.current = false
    onHover(null)
    document.body.style.cursor = ''
  }

  return (
    <mesh
      ref={mesh}
      position={slot.position}
      rotation={[0, 0, slot.tilt]}
      onPointerOver={enter}
      onPointerOut={leave}
    >
      <planeGeometry args={[width, slot.height]} />
      <meshBasicMaterial
        ref={material}
        map={texture}
        transparent
        toneMapped={false}
        side={THREE.DoubleSide}
        depthWrite={false}
      />
    </mesh>
  )
}

/* ------------------------------------------------------------------ *
 * Camera rig — scroll drives depth, pointer adds parallax
 * ------------------------------------------------------------------ */

function Rig({ depth, scroll }: { depth: number; scroll: React.RefObject<number> }) {
  const { camera } = useThree()
  const pointer = useRef({ x: 0, y: 0 })
  const reduced = useRef(
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  )

  useFrame((state, delta) => {
    const t = scroll.current
    const targetZ = 5 - t * depth

    pointer.current.x = THREE.MathUtils.damp(pointer.current.x, state.pointer.x, 3, delta)
    pointer.current.y = THREE.MathUtils.damp(pointer.current.y, state.pointer.y, 3, delta)

    const drift = reduced.current ? 0 : Math.sin(state.clock.elapsedTime * 0.25) * 0.12

    camera.position.z = THREE.MathUtils.damp(camera.position.z, targetZ, 4, delta)
    camera.position.x = THREE.MathUtils.damp(camera.position.x, pointer.current.x * 1.1 + drift, 3, delta)
    camera.position.y = THREE.MathUtils.damp(camera.position.y, pointer.current.y * 0.7, 3, delta)
    camera.lookAt(0, 0, camera.position.z - 10)
  })

  return null
}

/* ------------------------------------------------------------------ *
 * Scene
 * ------------------------------------------------------------------ */

function Field({
  photos,
  onHover,
  scroll,
}: {
  photos: Photo[]
  onHover: (p: Photo | null) => void
  scroll: React.RefObject<number>
}) {
  const textures = useTexture(photos.map((p) => p.url))
  const slots = useMemo(() => layout(photos.length), [photos.length])

  useMemo(() => {
    for (const t of textures) {
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = 8
      t.needsUpdate = true
    }
  }, [textures])

  const depth = Math.abs(slots[slots.length - 1]?.position[2] ?? 0) + 12

  return (
    <>
      <fog attach="fog" args={['#0a0a0b', 22, 72]} />
      <Rig depth={depth} scroll={scroll} />
      {photos.map((photo, i) => (
        <Frame
          key={photo.url.slice(0, 48) + i}
          photo={photo}
          texture={textures[i]}
          slot={slots[i]}
          onHover={onHover}
        />
      ))}
    </>
  )
}

export default function DepthField({
  photos,
  onHover,
}: {
  photos: Photo[]
  onHover: (p: Photo | null) => void
}) {
  const scroll = useRef(0)
  const [ready, setReady] = useState(false)

  // Normalised 0..1 scroll progress, driven by wheel and touch.
  const onWheel = (e: React.WheelEvent) => {
    scroll.current = THREE.MathUtils.clamp(scroll.current + e.deltaY * 0.00042, 0, 1)
  }
  const touchY = useRef(0)
  const onTouchStart = (e: React.TouchEvent) => {
    touchY.current = e.touches[0].clientY
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const y = e.touches[0].clientY
    scroll.current = THREE.MathUtils.clamp(scroll.current + (touchY.current - y) * 0.0016, 0, 1)
    touchY.current = y
  }

  return (
    <div
      className="stage"
      onWheel={onWheel}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      data-ready={ready}
    >
      <Canvas
        camera={{ position: [0, 0, 5], fov: 42, near: 0.1, far: 120 }}
        dpr={[1, 2]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          gl.setClearColor('#0a0a0b')
          setReady(true)
        }}
      >
        <Suspense fallback={null}>
          <Field photos={photos} onHover={onHover} scroll={scroll} />
        </Suspense>
      </Canvas>
    </div>
  )
}
