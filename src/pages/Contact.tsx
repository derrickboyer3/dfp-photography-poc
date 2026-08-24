import { useState } from 'react'
import SiteHeader, { type PageId } from '../components/SiteHeader'
import PixelField from '../components/PixelField'
import { site } from '../config'

/**
 * Mockup only — nothing is sent anywhere. In the real build this posts to the
 * Worker, which writes the enquiry to D1 first and notifies by email second,
 * so a delivery failure can never lose a booking.
 */
export default function Contact({
  page,
  onNavigate,
}: {
  page: PageId
  onNavigate: (p: PageId) => void
}) {
  const [touched, setTouched] = useState(false)

  return (
    <div className="page page--doc page--field">
      <PixelField className="field" />

      <div className="page__over">
        <SiteHeader variant="stacked" page={page} onNavigate={onNavigate} />

        <main className="doc doc--center doc--wide">
          <h1 className="display">Contact</h1>

          <div className="contact">
            <p className="contact__lede">
              Bookings, prints and commissions. Tell me roughly what you have in mind and
              I&rsquo;ll come back to you.
            </p>

            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                setTouched(true)
              }}
            >
              <label className="field-row">
                <span>Name</span>
                <input type="text" name="name" autoComplete="name" placeholder="Your name" />
              </label>

              <label className="field-row">
                <span>Email</span>
                <input type="email" name="email" autoComplete="email" placeholder="you@example.com" />
              </label>

              <label className="field-row">
                <span>Subject</span>
                <input type="text" name="subject" placeholder="Portrait session, event, print…" />
              </label>

              <label className="field-row">
                <span>Message</span>
                <textarea name="message" rows={6} placeholder="Dates, location, what you're after." />
              </label>

              <div className="form__foot">
                <button type="submit" className="cta">
                  Send
                </button>
                <span className="form__note" data-visible={touched}>
                  {touched
                    ? 'Mockup only — nothing was sent.'
                    : 'Not wired up yet'}
                </span>
              </div>
            </form>

            <aside className="contact__aside">
              <p>
                <span className="contact__key">Email</span>
                hello@dfp.photography
              </p>
              <p>
                <span className="contact__key">Based in</span>
                {site.timeZoneLabel} · {site.timeZone.split('/')[1].replace('_', ' ')}
              </p>
              <p>
                <span className="contact__key">Instagram</span>@dfp
              </p>
            </aside>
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
