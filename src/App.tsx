import { useEffect, useState } from 'react'
import Home, { TREATMENTS, type TreatmentId } from './pages/Home'
import Gallery from './pages/Gallery'
import About from './pages/About'
import Contact from './pages/Contact'
import type { PageId } from './components/SiteHeader'

function readParam<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const v = new URLSearchParams(location.search).get(key)
  return allowed.includes(v as T) ? (v as T) : fallback
}

const PAGES = ['home', 'gallery', 'about', 'contact'] as const

export default function App() {
  const [page, setPage] = useState<PageId>(() => readParam('page', PAGES, 'home'))

  /**
   * The entry sequence belongs to arriving at the site, not to the home page.
   * Coming back via the nav should drop you straight into the featured view.
   *
   * Tracked here rather than as a module-level "already played" flag, because
   * Home unmounts on navigation and StrictMode double-mounts it — a flag set
   * on mount would be true by the second pass and the intro would never run
   * in development.
   */
  const [navigated, setNavigated] = useState(false)
  const go = (next: PageId) => {
    setNavigated(true)
    setPage(next)
  }
  const [treatment, setTreatment] = useState<TreatmentId>(() =>
    readParam(
      'view',
      TREATMENTS.map((t) => t.id),
      'field',
    ),
  )

  // Keep the URL in step so any page or treatment can be linked or screenshotted.
  useEffect(() => {
    const url = new URL(location.href)
    url.searchParams.set('page', page)
    if (page === 'home') url.searchParams.set('view', treatment)
    else url.searchParams.delete('view')
    history.replaceState(null, '', url)
  }, [page, treatment])

  useEffect(() => {
    // A document page scrolls; the featured stage owns the whole viewport.
    document.body.classList.toggle('is-doc', page !== 'home')
    window.scrollTo(0, 0)
  }, [page])

  if (page === 'gallery') return <Gallery page={page} onNavigate={go} />
  if (page === 'about') return <About page={page} onNavigate={go} />
  if (page === 'contact') return <Contact page={page} onNavigate={go} />

  return (
    <Home
      page={page}
      onNavigate={go}
      treatment={treatment}
      onTreatment={setTreatment}
      skipIntro={navigated}
    />
  )
}
