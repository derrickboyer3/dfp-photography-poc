import { photos, type Photo } from './photos'

/**
 * Hard-coded stand-in for what the admin panel will eventually write.
 *
 * `site` maps to the future `site_config` row; `categories` maps to the
 * `collections` table plus its join. Keeping the shape close now means the
 * page components won't need rewriting when this comes from an API.
 */

export const site = {
  /** PLACEHOLDER — swap in Don's full name. Set to the initials for now. */
  name: 'DFP',
  /** PLACEHOLDER — the About page headline. Swap in his real name. */
  fullName: 'Name Placeholder',
  available: true,
  /** PLACEHOLDER bio — replace with his own words. */
  bio: 'Photographer and visual storyteller working across portrait, concert, sport and architectural work. Based in the Midwest, shooting wherever the work goes.',
  timeZone: 'America/Chicago',
  timeZoneLabel: 'CDT',
}

/**
 * PLACEHOLDER copy for the About page — all four paragraphs are lorem in
 * spirit, written to the right length so the layout can be judged. Replace
 * wholesale with Don's own words.
 */
export const aboutParagraphs = [
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.',
  'Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum. Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium doloremque laudantium, totam rem aperiam, eaque ipsa quae ab illo inventore veritatis et quasi architecto beatae vitae dicta sunt explicabo.',
  'Nemo enim ipsam voluptatem quia voluptas sit aspernatur aut odit aut fugit, sed quia consequuntur magni dolores eos qui ratione voluptatem sequi nesciunt. Neque porro quisquam est, qui dolorem ipsum quia dolor sit amet, consectetur, adipisci velit, sed quia non numquam eius modi tempora incidunt ut labore.',
  'Et dolore magnam aliquam quaerat voluptatem. Ut enim ad minima veniam, quis nostrum exercitationem ullam corporis suscipit laboriosam, nisi ut aliquid ex ea commodi consequatur. Quis autem vel eum iure reprehenderit qui in ea voluptate velit esse quam nihil molestiae consequatur.',
]

/** Copy for the panel you pass through on the way into the featured section. */
export const intro = {
  eyebrow: 'Featured work',
  heading: 'A rotating selection, chosen by hand.',
  body: 'This page holds whichever frames are working hardest right now — portrait, concert, sport, and whatever the light happened to do that week. The full archive lives in the gallery.',
}

export type Category = {
  id: string
  title: string
  photos: Photo[]
}

const PER_CATEGORY = 4

export const categories: Category[] = Array.from(
  { length: Math.ceil(photos.length / PER_CATEGORY) },
  (_, i) => ({
    id: `category-${i + 1}`,
    title: `Category ${i + 1}`,
    photos: photos.slice(i * PER_CATEGORY, i * PER_CATEGORY + PER_CATEGORY),
  }),
).filter((c) => c.photos.length > 0)

/**
 * The featured pick, standing in for what Don will flag in the admin panel.
 *
 * Spread deliberately across the whole set rather than taken off the front —
 * `photos.slice(0, 8)` is exactly Categories 1 and 2, so the featured row
 * rendered as a duplicate of the two sections directly beneath it.
 */
const FEATURED_INDEXES = [0, 3, 6, 9, 12, 15, 17, 19]

export const featured: Photo[] = FEATURED_INDEXES.map((i) => photos[i]).filter(Boolean)
