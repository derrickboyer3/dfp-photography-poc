/**
 * Canvas-generated stand-in images so the scene runs before any real photos
 * exist. Deliberately abstract — they read as "photo goes here" without
 * pretending to be photographs or steering the creative direction.
 *
 * Drop real files into src/photos/ and these disappear automatically.
 */

const ASPECTS = [1.5, 0.667, 1.0, 1.777, 1.25, 0.8]

// Muted, desaturated pairs. Nothing here should compete with real work.
const DUOTONES: [string, string][] = [
  ['#3a4d58', '#93a7b0'],
  ['#4a3f46', '#b09da2'],
  ['#3b4a41', '#9db0a2'],
  ['#4e463a', '#c0a983'],
  ['#383e4d', '#9aa4bd'],
  ['#4a3b3b', '#bf9d9d'],
]

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeOne(index: number): string {
  const rand = mulberry32(index * 9973 + 7)
  const aspect = ASPECTS[index % ASPECTS.length]
  const h = 760
  const w = Math.round(h * aspect)

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  const [dark, light] = DUOTONES[index % DUOTONES.length]

  // Soft directional gradient
  const angle = rand() * Math.PI * 2
  const grad = ctx.createLinearGradient(
    w / 2 + (Math.cos(angle) * w) / 2,
    h / 2 + (Math.sin(angle) * h) / 2,
    w / 2 - (Math.cos(angle) * w) / 2,
    h / 2 - (Math.sin(angle) * h) / 2,
  )
  grad.addColorStop(0, light)
  grad.addColorStop(1, dark)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  // A couple of blurred light pools, so it isn't a flat ramp
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 3; i++) {
    const cx = rand() * w
    const cy = rand() * h
    const r = (0.25 + rand() * 0.4) * Math.max(w, h)
    const pool = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
    pool.addColorStop(0, 'rgba(255,255,255,0.10)')
    pool.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = pool
    ctx.fillRect(0, 0, w, h)
  }
  ctx.globalCompositeOperation = 'source-over'

  // Vignette
  const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.75)
  vig.addColorStop(0, 'rgba(0,0,0,0)')
  vig.addColorStop(1, 'rgba(0,0,0,0.32)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, w, h)

  // Film grain
  const grain = ctx.getImageData(0, 0, w, h)
  const px = grain.data
  for (let i = 0; i < px.length; i += 4) {
    const n = (rand() - 0.5) * 20
    px[i] += n
    px[i + 1] += n
    px[i + 2] += n
  }
  ctx.putImageData(grain, 0, 0)

  // Index marker, so individual frames are tellable apart
  ctx.fillStyle = 'rgba(255,255,255,0.35)'
  ctx.font = '500 22px Archivo, system-ui, sans-serif'
  ctx.letterSpacing = '6px'
  ctx.fillText(String(index + 1).padStart(2, '0'), 34, h - 34)

  return canvas.toDataURL('image/jpeg', 0.82)
}

export function makePlaceholders(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    url: makeOne(i),
    title: `Untitled ${String(i + 1).padStart(2, '0')}`,
    placeholder: true as const,
  }))
}
