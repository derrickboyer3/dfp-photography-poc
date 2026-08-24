import { useEffect, useState } from 'react'
import { site } from '../config'

export type PageId = 'home' | 'gallery' | 'about' | 'contact'

const LINKS: { id: PageId; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'gallery', label: 'Gallery' },
  { id: 'about', label: 'The Man Behind the Work' },
  { id: 'contact', label: 'Contact' },
]

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  const time = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: site.timeZone,
  }).format(now)

  return (
    <span className="clock">
      {site.timeZoneLabel} <time>{time}</time>
    </span>
  )
}

/** Bio + local time, with the booking button when there's room for it. */
export function Meta({
  withCta,
  onNavigate,
}: {
  withCta?: boolean
  onNavigate: (p: PageId) => void
}) {
  return (
    <div className="meta">
      <p className="bio">{site.bio}</p>
      <Clock />
      {withCta && (
        <button type="button" className="cta" onClick={() => onNavigate('contact')}>
          Hire me
        </button>
      )}
    </div>
  )
}

/**
 * `overlay` floats over the 3D featured section and carries the booking
 * button itself; `stacked` sits at the top of a scrolling document and
 * leaves the button to the <Meta /> row below it.
 */
export default function SiteHeader({
  variant,
  page,
  onNavigate,
}: {
  variant: 'overlay' | 'stacked'
  page: PageId
  onNavigate: (p: PageId) => void
}) {
  return (
    <header className={`masthead masthead--${variant}`}>
      <a
        className="wordmark"
        href="#home"
        onClick={(e) => {
          e.preventDefault()
          onNavigate('home')
        }}
      >
        <img className="wordmark__badge" src="/img/dfp-logo.png" alt={site.name} />
        {site.available && <span className="wordmark__flag">Available</span>}
      </a>

      <div className="masthead__right">
        <nav className="pills" aria-label="Primary">
          {LINKS.map((l) => (
            <button
              key={l.id}
              type="button"
              className="pill"
              data-active={l.id === page}
              onClick={() => onNavigate(l.id)}
            >
              {l.label}
            </button>
          ))}
        </nav>
        {variant === 'overlay' && (
          <button type="button" className="cta" onClick={() => onNavigate('contact')}>
            Hire me
          </button>
        )}
      </div>
    </header>
  )
}
