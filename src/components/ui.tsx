import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { CaseRecord, CourtLevel, ObservationKind, OutcomeType, Source } from '../types'
import { kindOfObservation, outcomeLabel } from '../lib/format'

export const DISCLAIMER =
  'NyayaLens is an independent legal research and AI-assisted judicial analysis platform. Its observations are generated for research and educational purposes and do not constitute legal advice or a judicial determination. AI-generated analysis may contain errors and should be independently verified against original judicial records and authoritative legal sources. NyayaLens does not represent any court or government institution.'

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width="30" height="30" viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="10" fill={light ? '#f6f1e6' : '#0a1530'} />
        <circle cx="29" cy="29" r="13" fill="none" stroke="#c4a35a" strokeWidth="4" />
        <path d="M39 39l11 11" stroke="#c4a35a" strokeWidth="5" strokeLinecap="round" />
        <path d="M29 20v18M22 24h14" stroke={light ? '#0a1530' : '#f6f1e6'} strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <span className={`font-display text-[1.45rem] font-semibold tracking-tight ${light ? 'text-paper' : 'text-navy-900'}`}>
        Nyaya<span className="text-gold-500">Lens</span>
      </span>
    </span>
  )
}

export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="border-b border-rule bg-paper-2/60">
      <div className="mx-auto max-w-6xl px-5 py-10 sm:py-14">
        <p className="eyebrow rise">{eyebrow}</p>
        <h1 className="rise rise-2 mt-3 max-w-3xl text-[2rem] font-medium text-navy-900 sm:text-5xl">{title}</h1>
        {children && <div className="rise rise-3 mt-4 max-w-3xl text-lg leading-relaxed text-muted">{children}</div>}
      </div>
    </div>
  )
}

export function Container({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-6xl px-5 ${className}`}>{children}</div>
}

export function SectionTitle({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-7 max-w-2xl">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h2 className="mt-2 text-3xl font-medium text-navy-900 sm:text-[2.1rem]">{title}</h2>
      {children && <p className="mt-3 text-muted">{children}</p>}
    </div>
  )
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return <div role="status" className="py-16 text-center text-muted">{label}…</div>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card p-8 text-center">
      <p className="font-display text-xl text-navy-900">{title}</p>
      {children && <div className="mt-2 text-muted">{children}</div>}
    </div>
  )
}

const levelStyle: Record<CourtLevel, string> = {
  district: 'bg-paper-3 text-navy-800 border-rule',
  high: 'bg-navy-800 text-white border-navy-800',
  supreme: 'bg-gold-500 text-navy-950 border-gold-500',
}
export function LevelChip({ level, children }: { level: CourtLevel; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[0.72rem] font-semibold tracking-wide ${levelStyle[level]}`}>{children}</span>
}

export function OutcomeBadge({ outcome }: { outcome: OutcomeType }) {
  const tone =
    outcome === 'appeal-dismissed' || outcome === 'slp-dismissed-no-reasons' || outcome === 'slp-dismissed-with-reasons' || outcome === 'affirmed'
      ? 'border-navy-700 text-navy-800'
      : outcome === 'appeal-allowed' || outcome === 'leave-granted-appeal-decided' || outcome === 'cert-granted-decided'
        ? 'border-ok text-ok'
        : outcome === 'modified-or-remanded' || outcome === 'reversed-or-vacated'
          ? 'border-warn text-warn'
          : 'border-muted text-muted'
  return <span className={`inline-flex rounded-sm border bg-white px-2 py-0.5 text-[0.72rem] font-semibold ${tone}`}>{outcomeLabel[outcome]}</span>
}

export function ProvenanceChip({ kind }: { kind: ObservationKind }) {
  const cls =
    kind === 'verified-fact' ? 'border-navy-800 bg-navy-800 text-white'
      : kind === 'legal-interpretation' ? 'border-gold-500 bg-gold-100 text-gold-600'
        : 'border-dashed border-muted bg-white text-muted'
  return <span title={kindOfObservation[kind].help} className={`inline-flex rounded-sm border px-2 py-0.5 text-[0.68rem] font-semibold uppercase tracking-[0.1em] ${cls}`}>{kindOfObservation[kind].label}</span>
}

export function VerificationBadge({ level }: { level: CaseRecord['verification']['level'] }) {
  return level === 'verified'
    ? <span className="chip border-ok/50 bg-white text-ok">Source-verified record</span>
    : <span className="chip border-warn/50 bg-white text-warn">Partly verified: see limits</span>
}

export function SourceLink({ source }: { source: Source }) {
  return (
    <a href={source.url} target="_blank" rel="noopener noreferrer" className="group inline-flex items-baseline gap-1.5 text-navy-700 underline decoration-gold-400 hover:text-navy-950">
      <span>{source.label}</span>
      <span className="text-[0.7rem] text-muted no-underline group-hover:text-navy-700" aria-hidden="true">↗</span>
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}

export function Disclaimer({ compact = false }: { compact?: boolean }) {
  return (
    <aside role="note" aria-label="Disclaimer" className={`rounded-sm border border-gold-400/60 bg-gold-100 ${compact ? 'p-3 text-[0.8rem]' : 'p-4 text-sm'} leading-relaxed text-navy-900`}>
      <strong className="font-semibold">Disclaimer. </strong>{DISCLAIMER}
    </aside>
  )
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className="text-sm font-semibold text-navy-700 hover:text-navy-950">← {children}</Link>
}

export function DefList({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[11rem_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="label !mb-0 pt-0.5">{k}</dt>
          <dd className="text-[0.95rem]">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
