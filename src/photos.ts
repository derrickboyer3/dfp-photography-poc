import { makePlaceholders } from './placeholders'

export type Photo = {
  url: string
  title: string
  placeholder?: boolean
}

/* ------------------------------------------------------------------ *
 * Source 1 — src/photos/
 * Anything dropped here is picked up automatically and its filename
 * becomes the title:  hallway-to-darkness.jpg -> HALLWAY TO DARKNESS
 * ------------------------------------------------------------------ */
const modules = import.meta.glob('./photos/*.{jpg,jpeg,png,webp,avif}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

/* ------------------------------------------------------------------ *
 * Source 2 — public/img/img1.jpg … imgN.jpg
 * Files in public/ aren't bundled, so they can't be globbed. Change the
 * count if you add or remove images.
 * ------------------------------------------------------------------ */
const PUBLIC_IMAGE_COUNT: number = 20

function titleFromPath(path: string) {
  const base = path.split('/').pop()!.replace(/\.[^.]+$/, '')
  const cleaned = base
    .replace(/^\d+[-_.\s]*/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
  // img1, img2 … carry no meaning — don't fake a title from them.
  if (/^img\s*\d+$/i.test(cleaned) || cleaned === '') return null
  return cleaned.toUpperCase()
}

const fromSrc: Photo[] = Object.keys(modules)
  .sort()
  .map((path) => ({
    url: modules[path],
    title: titleFromPath(path) ?? 'UNTITLED',
  }))

const fromPublic: Photo[] = Array.from({ length: PUBLIC_IMAGE_COUNT }, (_, i) => ({
  url: `/img/img${i + 1}.jpg`,
  title: `UNTITLED ${String(i + 1).padStart(2, '0')}`,
}))

export const photos: Photo[] =
  fromSrc.length > 0 ? fromSrc : PUBLIC_IMAGE_COUNT > 0 ? fromPublic : makePlaceholders(20)

export const usingPlaceholders = fromSrc.length === 0 && PUBLIC_IMAGE_COUNT === 0
