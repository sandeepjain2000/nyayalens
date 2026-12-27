import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { DISCLAIMER, Logo } from './ui'
import { RegionSwitcher } from './RegionSwitcher'
import { AuthButton } from '../auth/AuthButton'
import { ACCOUNT_FEATURES_ENABLED } from '../lib/features'

const ALL_NAV = [
  { to: '/', label: 'Home', end: true },
  { to: '/search', label: 'Search Judgments' },
  { to: '/tracker', label: 'Case Tracker' },
  { to: '/analysis', label: 'AI Analysis' },
  { to: '/ask', label: 'Ask NyayaLens', account: true },
  { to: '/community', label: 'Community Discussions', account: true },
  { to: '/resources', label: 'Legal Resources' },
  { to: '/research', label: 'Research & Insights' },
  { to: '/about', label: 'About NyayaLens' },
] as { to: string; label: string; end?: boolean; account?: boolean }[]
const NAV = ALL_NAV.filter((n) => ACCOUNT_FEATURES_ENABLED || !n.account)

export function Layout() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setOpen(false); window.scrollTo({ top: 0 }) }, [pathname])

  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `rounded-sm px-2 py-1.5 text-[0.84rem] font-semibold transition-colors ${isActive ? 'bg-navy-900 text-white' : 'text-navy-800 hover:bg-paper-3'}`

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <div className="bg-navy-950 text-[0.78rem] text-gold-200">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-5 py-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold uppercase tracking-[0.12em] text-gold-300">Jurisdiction</span>
            <RegionSwitcher />
          </div>
          <p className="hidden md:block"><span className="font-semibold text-gold-300">Early release.</span> Cases are real and source-linked. Evaluations are AI-generated and labelled by how each was checked.{' '}
            <Link to="/about#status" className="underline decoration-gold-400 hover:text-white">What works today</Link></p>
        </div>
      </div>
      <header className="sticky top-0 z-40 border-b border-rule bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
          <Link to="/" aria-label="NyayaLens home"><Logo /></Link>
          <div className="flex items-center gap-3">
            {ACCOUNT_FEATURES_ENABLED && <AuthButton />}
            <button type="button" className="btn btn-ghost lg:hidden" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen((o) => !o)}>
              {open ? 'Close' : 'Menu'}
            </button>
          </div>
        </div>
        <nav aria-label="Main" className="hidden border-t border-rule/70 lg:block">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-0 px-5 py-1.5">
            {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={linkCls}>{n.label}</NavLink>)}
          </div>
        </nav>
        {open && (
          <nav id="mobile-nav" aria-label="Main (mobile)" className="border-t border-rule bg-paper lg:hidden">
            <div className="mx-auto flex max-w-6xl flex-col px-5 py-2">
              {NAV.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `border-b border-rule/70 py-3 text-[0.98rem] font-semibold ${isActive ? 'text-gold-600' : 'text-navy-900'}`}>{n.label}</NavLink>
              ))}
            </div>
          </nav>
        )}
      </header>
      <main id="main" className="flex-1"><Outlet /></main>
      <footer className="mt-20 bg-navy-950 text-gold-100/90">
        <div className="mx-auto max-w-6xl px-5 py-12">
          <div className="grid gap-10 md:grid-cols-[1.3fr_1fr_1fr]">
            <div>
              <Logo light />
              <p className="mt-4 max-w-md text-sm leading-relaxed text-gold-100/80">{DISCLAIMER}</p>
            </div>
            <div>
              <p className="eyebrow !text-gold-300">Explore</p>
              <ul className="mt-3 space-y-1.5 text-sm">
                {NAV.slice(1, NAV.length - 4).map((n) => <li key={n.to}><Link className="hover:text-white" to={n.to}>{n.label}</Link></li>)}
              </ul>
            </div>
            <div>
              <p className="eyebrow !text-gold-300">Platform</p>
              <ul className="mt-3 space-y-1.5 text-sm">
                {NAV.slice(NAV.length - 4).map((n) => <li key={n.to}><Link className="hover:text-white" to={n.to}>{n.label}</Link></li>)}
              </ul>
            </div>
          </div>
          <p className="mt-8 text-sm"><Link className="hover:text-white" to="/privacy">Privacy policy</Link><span className="mx-2 text-gold-100/40">·</span><Link className="hover:text-white" to="/terms">Terms of service</Link></p>
          <p className="mt-4 border-t border-gold-100/15 pt-5 text-xs text-gold-100/60">
            Not affiliated with, or endorsed by, any court or government body. Judgments are linked to their public sources; NyayaLens does not republish them.
          </p>
        </div>
      </footer>
    </div>
  )
}
