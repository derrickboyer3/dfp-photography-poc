import { useEffect, useState } from 'react'
import * as THREE from 'three'

/**
 * Loads images and downscales them before they become GPU textures.
 *
 * This matters more than it looks. WebGL uploads textures to VRAM
 * *uncompressed* — a 4000x3000 JPEG costs ~48MB of GPU memory no matter how
 * small the file is. Twenty of those will crash Safari on a phone. Capping
 * the long edge is the same technique the real site's upload pipeline will
 * use when it generates its `texture` variant.
 */

export type Loaded = {
  texture: THREE.Texture
  aspect: number
}

const MAX_EDGE = 1600

function downscale(img: HTMLImageElement): THREE.Texture {
  const { naturalWidth: w, naturalHeight: h } = img
  const longest = Math.max(w, h)

  if (longest <= MAX_EDGE) {
    const t = new THREE.Texture(img)
    t.needsUpdate = true
    return t
  }

  const k = MAX_EDGE / longest
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * k)
  canvas.height = Math.round(h * k)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

  const t = new THREE.CanvasTexture(canvas)
  t.needsUpdate = true
  return t
}

export function useTextures(urls: string[]) {
  const [loaded, setLoaded] = useState<(Loaded | null)[]>(() => urls.map(() => null))

  useEffect(() => {
    let cancelled = false
    const created: THREE.Texture[] = []

    setLoaded(urls.map(() => null))

    urls.forEach((url, i) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        if (cancelled) return
        const texture = downscale(img)
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = 8
        texture.minFilter = THREE.LinearMipmapLinearFilter
        texture.generateMipmaps = true
        created.push(texture)

        setLoaded((prev) => {
          const next = prev.slice()
          next[i] = { texture, aspect: img.naturalWidth / img.naturalHeight }
          return next
        })
      }
      img.onerror = () => {
        if (!cancelled) console.warn(`[poc] could not load ${url}`)
      }
      img.src = url
    })

    return () => {
      cancelled = true
      created.forEach((t) => t.dispose())
    }
  }, [urls.join('|')])

  return loaded
}
