import SiteHeader, { type PageId } from '../components/SiteHeader'
import PixelField from '../components/PixelField'
import { site, aboutParagraphs } from '../config'

/**
 * No bio strip or clock here — the whole page is the bio, and repeating the
 * summary directly above the long version would just read as a stutter.
 */
export default function About({
  page,
  onNavigate,
}: {
  page: PageId
  onNavigate: (p: PageId) => void
}) {
  const [first, ...rest] = aboutParagraphs

  return (
    <div className="page page--doc page--field">
      <PixelField className="field" />

      <div className="page__over">
        <SiteHeader variant="stacked" page={page} onNavigate={onNavigate} />

        <main className="doc doc--center">
          <h1 className="display">{site.fullName}</h1>

          <div className="prose">
            <p>{first}</p>

            <figure className="portrait">
              <img src="/img/headshot.jpg" alt={site.fullName} />
              <figcaption>The man behind the work</figcaption>
            </figure>

            {rest.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </main>

        <footer className="doc__foot">
          <span>DFP · dfp.photography</span>
          <span>Concept mockup</span>
        </footer>
      </div>
    </div>
  )
}
