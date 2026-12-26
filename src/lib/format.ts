import type { CourtLevel, DatePrecision, Dimension, EventKind, ObservationKind, OutcomeType, Provision } from '../types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatDate(date: string, precision: DatePrecision = 'day'): string {
  if (precision === 'unknown' || !date) return 'Date not recorded in the sources checked'
  const [y, m, d] = date.split('-')
  if (precision === 'year' || !m) return y
  const mon = MONTHS[Number(m) - 1] ?? m
  if (precision === 'month' || !d) return `${mon} ${y}`
  return `${Number(d)} ${mon} ${y}`
}

/** Decision dates in case records are ISO strings of varying precision. */
export function formatLooseDate(date: string): string {
  const p: DatePrecision = /^\d{4}$/.test(date) ? 'year' : /^\d{4}-\d{2}$/.test(date) ? 'month' : 'day'
  return formatDate(date, p)
}

export const levelLabel: Record<CourtLevel, string> = {
  district: 'District / trial court',
  high: 'High Court',
  supreme: 'Supreme Court',
}

export const outcomeLabel: Record<OutcomeType, string> = {
  'slp-dismissed-no-reasons': 'SLP dismissed without a reasoned judgment',
  'slp-dismissed-with-reasons': 'SLP dismissed with reasons',
  'leave-granted-appeal-decided': 'Leave granted and appeal decided',
  'appeal-allowed': 'Appeal allowed',
  'appeal-dismissed': 'Appeal dismissed',
  'modified-or-remanded': 'Judgment modified or remanded',
  'cert-denied': 'Certiorari denied (not a ruling on the merits)',
  'cert-granted-decided': 'Certiorari granted and case decided',
  affirmed: 'Judgment affirmed',
  'reversed-or-vacated': 'Judgment reversed or vacated',
  other: 'Other order (interim, writ or legislative)',
}

export const outcomeHelp: Record<OutcomeType, string> = {
  'slp-dismissed-no-reasons': 'A non-speaking dismissal. It does not approve the legal findings of the High Court.',
  'slp-dismissed-with-reasons': 'A dismissal with stated reasons. Read the reasons to see what, if anything, was decided.',
  'leave-granted-appeal-decided': 'Leave to appeal was granted and the appeal was then decided on its merits.',
  'appeal-allowed': 'The decision below was set aside or reversed.',
  'appeal-dismissed': 'The decision below stands, for the reasons given.',
  'modified-or-remanded': 'Part of the decision was changed, or the matter was sent back for fresh consideration.',
  'cert-denied': 'The U.S. Supreme Court declined to hear the case. This says nothing about whether the lower court was right.',
  'cert-granted-decided': 'The Court agreed to hear the case and decided it on the merits.',
  affirmed: 'The decision below was upheld.',
  'reversed-or-vacated': 'The decision below was reversed, or vacated (for example for lack of jurisdiction).',
  other: 'An interim stay, a writ judgment or a legislative step that does not fit the appeal categories.',
}

export const kindLabel: Record<EventKind, string> = {
  incident: 'Incident', 'trial-judgment': 'Trial judgment', filing: 'Filing', hearing: 'Hearing',
  'interim-order': 'Interim order', 'final-judgment': 'Judgment', slp: 'SLP', legislative: 'Legislative step',
}

export const dimensionLabel: Record<Dimension, string> = {
  constitutional: 'Constitutional consistency',
  legislation: 'Interpretation of legislation',
  precedent: 'Precedent analysis',
  reasoning: 'Judicial reasoning',
  procedure: 'Procedural compliance',
  consistency: 'Consistency between decisions',
  'natural-justice': 'Natural justice',
  contradictions: 'Legal contradictions',
}

export const dimensionLetter: Record<Dimension, string> = {
  constitutional: 'A', legislation: 'B', precedent: 'C', reasoning: 'D',
  procedure: 'E', consistency: 'F', 'natural-justice': 'G', contradictions: 'H',
}

export const dimensionOrder: Dimension[] = [
  'constitutional', 'legislation', 'precedent', 'reasoning', 'procedure', 'consistency', 'natural-justice', 'contradictions',
]

export const kindOfObservation: Record<ObservationKind, { label: string; help: string }> = {
  'verified-fact': { label: 'Verified fact', help: 'Stated in the source and checked against it.' },
  'legal-interpretation': { label: 'Legal interpretation', help: 'A court\'s or a statute\'s stated reasoning, reported as given.' },
  'ai-observation': { label: 'AI observation', help: 'NyayaLens\'s own assessment. For independent examination, not a finding.' },
}

/** The version of a provision that applied on a given ISO date (YYYY-MM-DD or YYYY). Returns undefined if dates are unknown. */
export function versionOn(p: Provision, isoDate: string) {
  const d = /^\d{4}$/.test(isoDate) ? `${isoDate}-12-31` : /^\d{4}-\d{2}$/.test(isoDate) ? `${isoDate}-28` : isoDate
  const hits = p.versions.filter((v) => (!v.effectiveFrom || v.effectiveFrom <= d) && (!v.effectiveTo || v.effectiveTo >= d))
  return hits[hits.length - 1]
}

/** How much of a judgment NyayaLens has actually examined. Derived from the record, never assumed: "full judgment examined" is not claimed because no record marks that. */
export function examinationLevel(j: { verifiedParagraphs: unknown[]; originalUrl: string | null; textNote: string }): { label: string; tone: 'ok' | 'warn' | 'muted' } {
  if (j.verifiedParagraphs.length > 0) return { label: `Judgment partially examined (${j.verifiedParagraphs.length} paragraphs read)`, tone: 'ok' }
  if (/supreme court|reproduced|as described|as recorded|subsequent/i.test(j.textNote) || !j.originalUrl) return { label: 'Details taken from a subsequent judgment or secondary source', tone: 'warn' }
  return { label: 'Case listing only: judgment text not examined', tone: 'muted' }
}
