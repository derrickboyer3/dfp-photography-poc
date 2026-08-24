import { categories, featured } from '../config'
import type { Photo } from '../photos'
import SiteHeader, { Meta, type PageId } from '../components/SiteHeader'
import PixelField from '../components/PixelField'

function SectionHead({ title, note, action }: { title: string; note?: string; action?: string }) {
  return (
    <div className="sect__head">
      <h2 className="sect__title">{title}</h2>
      <span className="sect__note">{note ?? '©2026'}</span>
      <span className="sect__action">{action ?? 'See all'}</span>
    </div>
  )
}

function Grid({ photos, offset = 0 }: { photos: Photo[]; offset?: number }) {
  return (
    <div className="grid">
      {photos.map((p, i) => (
        <figure className="tile" key={p.url}>
          <figcaption className="tile__label">
            <span className="tile__name">{p.title}</span>
            <span className="tile__num">({offset + i + 1})</span>
          </figcaption>
          {/* Full-resolution files for the mock. The real build serves the
              1600px `display` variant here, not the original. */}
          <img className="tile__img" src={p.url} alt={p.title} loading="lazy" decoding="async" />
        </figure>
      ))}
    </div>
  )
}

export default function Gallery({
  page,
  onNavigate,
}: {
  page: PageId
  onNavigate: (p: PageId) => void
}) {
  return (
    <div className="page page--doc page--field">
      <PixelField className="field" />

      <div className="page__over">
        <SiteHeader variant="stacked" page={page} onNavigate={onNavigate} />
        <Meta withCta onNavigate={onNavigate} />

        <main className="doc">
          <section className="sect" id="featured">
            <SectionHead title="Featured" action="On the homepage" />
            <Grid photos={featured} />
          </section>

          {categories.map((c) => (
            <section className="sect" key={c.id} id={c.id}>
              <SectionHead title={c.title} action={`${c.photos.length} works`} />
              <Grid photos={c.photos} />
            </section>
          ))}
        </main>

        <footer className="doc__foot">
          <span>DFP · dfp.photography</span>
          <span>Concept mockup</span>
        </footer>
      </div>
    </div>
  )
}
