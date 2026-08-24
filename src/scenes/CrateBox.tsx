import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import type { Photo } from '../photos'
import { useTextures, type Loaded } from '../useTextures'

/* ------------------------------------------------------------------ *
 * An actual record crate.
 *
 * A real box with sleeves standing upright inside it. Scrolling runs a
 * cursor along the stack; whichever sleeve the cursor lands on lifts up
 * out of the crate and tips toward you, the way you'd pull one halfway
 * out to look at the cover. Its neighbours part to leave the gap.
 *
 * Clicking a sleeve down in the crate raises it. Clicking the raised one
 * opens the photograph full-size.
 *
 * Every photo is matted inside a square sleeve rather than cropped, so
 * the crate stays uniform without throwing away anyone's composition.
 * ------------------------------------------------------------------ */

const SLEEVE = 3.0 // square sleeve, like a record
const MAT = 2.66 // photo is matted inside it
const THICK = 0.045
const GAP = 0.085

const COPIES = 2
const FOV = 30
const CAM = new THREE.Vector3(3.8, 6.6, 12.0)
const LOOK = new THREE.Vector3(0, 2.0, 0)

/** Where a raised sleeve is presented — above and in front of the crate. */
const RAISED = new THREE.Vector3(0, 3.85, 2.9)
const RAISED_TILT = 0.4
const RESTING_LEAN = -0.09

const FOCUS_DIST = 7 // nearer than any sleeve or crate wall, so depth sorting holds

/* ------------------------------------------------------------------ */

type Slot = { index: number; photo: number; z: number }

function buildStack(count: number) {
  const total = count * COPIES
  const depth = total * GAP
  const slots: Slot[] = Array.from({ length: total }, (_, i) => ({
    index: i,
    photo: (i + Math.floor(i / count) * 9) % count,
    z: -depth / 2 + i * GAP + GAP / 2,
  }))
  return { slots, depth }
}

type BoxState = {
  cursor: number
  target: number
  dragging: boolean
  distance: number
  total: number
}

/* ------------------------------------------------------------------ *
 * The crate itself
 * ------------------------------------------------------------------ */

function Crate({ depth }: { depth: number }) {
  const innerW = SLEEVE + 0.34
  const innerD = depth + 0.4
  const wall = 0.08
  const h = 2.1
  const frontH = 1.45 // lower, so the sleeves show above it

  const panel = '#31333a'
  const panelDark = '#232529'

  return (
    <group>
      {/* floor */}
      <mesh position={[0, -wall / 2, 0]}>
        <boxGeometry args={[innerW + wall * 2, wall, innerD + wall * 2]} />
        <meshStandardMaterial color={panelDark} roughness={0.85} />
      </mesh>
      {/* back */}
      <mesh position={[0, h / 2, -(innerD / 2 + wall / 2)]}>
        <boxGeometry args={[innerW + wall * 2, h, wall]} />
        <meshStandardMaterial color={panelDark} roughness={0.85} />
      </mesh>
      {/* front */}
      <mesh position={[0, frontH / 2, innerD / 2 + wall / 2]}>
        <boxGeometry args={[innerW + wall * 2, frontH, wall]} />
        <meshStandardMaterial color={panel} roughness={0.8} />
      </mesh>
      {/* sides */}
      <mesh position={[-(innerW / 2 + wall / 2), h / 2, 0]}>
        <boxGeometry args={[wall, h, innerD]} />
        <meshStandardMaterial color={panel} roughness={0.8} />
      </mesh>
      <mesh position={[innerW / 2 + wall / 2, h / 2, 0]}>
        <boxGeometry args={[wall, h, innerD]} />
        <meshStandardMaterial color={panel} roughness={0.8} />
      </mesh>
    </group>
  )
}

/* ------------------------------------------------------------------ *
 * One sleeve
 * ------------------------------------------------------------------ */

function Sleeve({
  loaded,
  slot,
  box,
  index,
  focused,
  anyFocused,
  onRaise,
  onOpen,
}: {
  loaded: Loaded
  slot: Slot
  box: React.RefObject<BoxState>
  index: number
  focused: boolean
  anyFocused: boolean
  onRaise: (i: number) => void
  onOpen: (i: number) => void
}) {
  const group = useRef<THREE.Group>(null!)
  const sleeveMat = useRef<THREE.MeshStandardMaterial>(null!)
  const photoMat = useRef<THREE.MeshBasicMaterial>(null!)
  const photoMesh = useRef<THREE.Mesh>(null!)
  const popRef = useRef(0)
  const { size } = useThree()

  // Contain the photo inside the mat — no cropping.
  const [pw, ph] = useMemo(
    () => (loaded.aspect > 1 ? [MAT, MAT / loaded.aspect] : [MAT * loaded.aspect, MAT]),
    [loaded.aspect],
  )

  const focus = useMemo(() => {
    const forward = LOOK.clone().sub(CAM).normalize()
    const position = CAM.clone().addScaledVector(forward, FOCUS_DIST)
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(
      // Eye first, then target: the matrix's +Z becomes (eye - target), so this
      // points the plane's front face back at the camera rather than away.
      new THREE.Matrix4().lookAt(CAM, position, new THREE.Vector3(0, 1, 0)),
    )
    // Size to the *photograph*, not the sleeve. A square sleeve scaled to fit
    // the viewport leaves the photo at under half the frame, which is the
    // wrong trade on a portfolio — the sleeve fades out and the print fills.
    const visibleH = 2 * FOCUS_DIST * Math.tan((FOV * Math.PI) / 360)
    const visibleW = visibleH * (size.width / size.height)
    const scale = Math.min((visibleH * 0.84) / ph, (visibleW * 0.84) / pw)
    return { position, quaternion, scale }
  }, [pw, ph, size.width, size.height])

  useFrame((_, delta) => {
    const b = box.current
    const g = group.current

    if (focused) {
      g.position.lerp(focus.position, 1 - Math.exp(-8 * delta))
      g.quaternion.slerp(focus.quaternion, 1 - Math.exp(-8 * delta))
      g.scale.setScalar(THREE.MathUtils.damp(g.scale.x, focus.scale, 8, delta))
      // renderOrder on a Group isn't inherited, so it goes on the mesh. Depth
      // testing stays ON: the sleeves are transparent, and three draws every
      // transparent object after the opaque pass, so renderOrder alone can't
      // keep them off the opened photo. FOCUS_DIST is set nearer than anything
      // else in the scene, which lets the depth buffer do the work.
      photoMesh.current.renderOrder = 10000
      photoMat.current.color.setScalar(1)
      sleeveMat.current.opacity = THREE.MathUtils.damp(sleeveMat.current.opacity, 0, 7, delta)
      sleeveMat.current.visible = sleeveMat.current.opacity > 0.02
      return
    }
    photoMesh.current.renderOrder = 0
    sleeveMat.current.visible = true
    sleeveMat.current.opacity = THREE.MathUtils.damp(sleeveMat.current.opacity, 1, 7, delta)

    // 1 when the cursor is exactly on this sleeve, easing to 0 either side.
    // The overlap is what lets the raise hand off smoothly while scrolling.
    const d = slot.index - b.cursor
    const pop = Math.max(0, 1 - Math.abs(d))
    const eased = pop * pop * (3 - 2 * pop)
    popRef.current = eased

    // Neighbours lean away to leave a gap where the sleeve came from.
    const part = Math.sign(d) * 0.34 * Math.exp(-(d * d) / 4.5) * (1 - eased)

    const restY = SLEEVE / 2
    g.position.set(
      0,
      THREE.MathUtils.lerp(restY, RAISED.y, eased),
      THREE.MathUtils.lerp(slot.z + part, RAISED.z, eased),
    )
    g.rotation.set(THREE.MathUtils.lerp(RESTING_LEAN, RAISED_TILT, eased), 0, 0)
    g.scale.setScalar(1)

    // Raised sleeve reads at full strength; the rest sit back in shadow.
    const lit = 0.5 + eased * 0.5
    photoMat.current.color.setScalar(
      THREE.MathUtils.damp(photoMat.current.color.r, anyFocused ? 0.2 : lit, 9, delta),
    )
    sleeveMat.current.color.setHex(eased > 0.5 ? 0x4a4e57 : 0x33363d)
  })

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (box.current.distance > 6) return
    // Already up? Open it. Otherwise raise it first.
    if (popRef.current > 0.55) onOpen(index)
    else onRaise(index)
  }

  return (
    <group ref={group} onClick={handleClick}>
      <mesh>
        <boxGeometry args={[SLEEVE, SLEEVE, THICK]} />
        <meshStandardMaterial ref={sleeveMat} color="#33363d" roughness={0.7} transparent />
      </mesh>
      <mesh ref={photoMesh} position={[0, 0, THICK / 2 + 0.002]}>
        <planeGeometry args={[pw, ph]} />
        <meshBasicMaterial ref={photoMat} map={loaded.texture} toneMapped={false} />
      </mesh>
    </group>
  )
}

/* ------------------------------------------------------------------ *
 * Flip control
 * ------------------------------------------------------------------ */

function Browser({
  box,
  enabled,
  onBackgroundClick,
}: {
  box: React.RefObject<BoxState>
  enabled: boolean
  onBackgroundClick: () => void
}) {
  const { gl, size } = useThree()

  useEffect(() => {
    const el = gl.domElement
    const b = box.current
    let last = 0
    let pressed = false
    let moved = false
    const perPixel = 12 / size.height

    const clamp = (v: number) => THREE.MathUtils.clamp(v, 0, b.total - 1)

    const down = (e: PointerEvent) => {
      pressed = true
      b.distance = 0
      moved = false
      last = e.clientY
      if (!enabled) return
      b.dragging = true
      el.setPointerCapture(e.pointerId)
      el.style.cursor = 'grabbing'
    }

    const move = (e: PointerEvent) => {
      if (!pressed) return
      const dy = e.clientY - last
      last = e.clientY
      b.distance += Math.abs(dy)
      if (b.distance > 6) moved = true
      if (!b.dragging) return
      b.target = clamp(b.target - dy * perPixel)
    }

    const up = (e: PointerEvent) => {
      if (!pressed) return
      pressed = false
      const was = b.dragging
      b.dragging = false
      el.style.cursor = enabled ? 'grab' : 'zoom-out'
      if (was && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
      // Settle on a whole sleeve — you don't leave a crate half-flipped.
      b.target = clamp(Math.round(b.target))
      if (!moved && !enabled) onBackgroundClick()
    }

    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (!enabled) return
      b.target = clamp(b.target + Math.sign(e.deltaY))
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
  }, [gl, size.height, enabled, box, onBackgroundClick])

  useFrame((_, delta) => {
    const b = box.current
    b.cursor = THREE.MathUtils.damp(b.cursor, b.target, 9, delta)
  })

  return null
}

/* ------------------------------------------------------------------ */

function Scene({
  photos,
  slots,
  depth,
  focused,
  setFocused,
  box,
}: {
  photos: Photo[]
  slots: Slot[]
  depth: number
  focused: number | null
  setFocused: (i: number | null) => void
  box: React.RefObject<BoxState>
}) {
  const urls = useMemo(() => photos.map((p) => p.url), [photos])
  const loaded = useTextures(urls)

  const raise = useCallback((i: number) => {
    box.current.target = i
  }, [box])
  const open = useCallback((i: number) => setFocused(i), [setFocused])

  return (
    <>
      <ambientLight intensity={1.05} />
      <directionalLight position={[4, 9, 7]} intensity={1.9} />
      <directionalLight position={[-6, 3, 2]} intensity={0.4} />

      <Browser box={box} enabled={focused === null} onBackgroundClick={() => setFocused(null)} />
      <Crate depth={depth} />

      {slots.map((slot, i) => {
        const l = loaded[slot.photo]
        if (!l) return null
        return (
          <Sleeve
            key={i}
            index={i}
            loaded={l}
            slot={slot}
            box={box}
            focused={focused === i}
            anyFocused={focused !== null}
            onRaise={raise}
            onOpen={open}
          />
        )
      })}
    </>
  )
}

export default function CrateBox({
  photos,
  onFocusChange,
}: {
  photos: Photo[]
  onFocusChange?: (p: Photo | null) => void
}) {
  // ?focus=4 opens straight into a photo — useful for grabbing stills of the
  // opened state without having to click there by hand.
  const [focused, setFocused] = useState<number | null>(() => {
    const raw = new URLSearchParams(location.search).get('focus')
    return raw === null ? null : Number(raw)
  })
  const [ready, setReady] = useState(false)

  const { slots, depth } = useMemo(() => buildStack(photos.length), [photos.length])
  const box = useRef<BoxState>({
    cursor: 0,
    target: 0,
    dragging: false,
    distance: 0,
    total: slots.length,
  })
  box.current.total = slots.length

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
          depth={depth}
          focused={focused}
          setFocused={setFocused}
          box={box}
        />
      </Canvas>
    </div>
  )
}
