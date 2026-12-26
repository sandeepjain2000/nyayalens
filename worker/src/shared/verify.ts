// Verification of AI-extracted fields against the fetched source text, and validation of AI evaluation observations.
// "Verified" here means: the value appears in the retrieved document text. It does not mean the document is authoritative.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const STOP = new Set(['v', 'vs', 'versus', 'the', 'of', 'and', 'in', 'state', 'union', 'india', 'another', 'others', 'ors', 'anr', 'court', 'case', 'matter'])

export const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

export type FieldStatus = 'found' | 'not-found' | 'not-checked'

export function dateVariants(iso: string): string[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return []
  const [y, mo, d] = [m[1], Number(m[2]), Number(m[3])]
  const mon = MONTHS[mo - 1]
  if (!mon) return []
  const dd2 = String(d).padStart(2, '0'), mm2 = String(mo).padStart(2, '0')
  return [`${d} ${mon} ${y}`, `${dd2} ${mon} ${y}`, `${mon} ${d} ${y}`, `${d}th ${mon} ${y}`, `${d}st ${mon} ${y}`, `${d}nd ${mon} ${y}`, `${d}rd ${mon} ${y}`,
          `${dd2} ${mm2} ${y}`, `${d} ${mo} ${y}`, `${y} ${mm2} ${dd2}`, `${mon.slice(0, 3)} ${d} ${y}`, `${d} ${mon.slice(0, 3)} ${y}`].map(norm)
}

export function checkField(kind: 'date' | 'caseNumber' | 'title' | 'court' | 'citation', value: string | null | undefined, sourceText: string | null): FieldStatus {
  if (!value || !sourceText) return 'not-checked'
  const hay = ' ' + norm(sourceText) + ' '
  if (kind === 'date') return dateVariants(value).some((v) => hay.includes(' ' + v + ' ')) ? 'found' : 'not-found'
  if (kind === 'caseNumber' || kind === 'citation') {
    const whole = norm(value)
    if (whole && hay.includes(' ' + whole + ' ')) return 'found'
    const nums = whole.split(' ').filter((t) => /\d/.test(t))
    return nums.length > 0 && nums.every((n) => hay.includes(' ' + n + ' ')) ? 'found' : 'not-found'
  }
  const toks = norm(value).split(' ').filter((t) => t.length > 2 && !STOP.has(t))
  if (!toks.length) return 'not-checked'
  const hits = toks.filter((t) => hay.includes(' ' + t + ' ')).length
  return hits / toks.length >= 0.7 ? 'found' : 'not-found'
}

export interface Candidate {
  title?: string | null; caseNumber?: string | null; court?: string | null; decisionDate?: string | null; citation?: string | null
  [k: string]: unknown
}

export function verifyCandidate(c: Candidate, sourceText: string | null) {
  const status = {
    title: checkField('title', c.title, sourceText),
    caseNumber: checkField('caseNumber', c.caseNumber, sourceText),
    court: checkField('court', c.court, sourceText),
    decisionDate: checkField('date', c.decisionDate, sourceText),
    citation: checkField('citation', c.citation, sourceText),
  }
  const checked = Object.values(status).filter((s) => s !== 'not-checked')
  const verified = Object.entries(status).filter(([, s]) => s === 'found').map(([k]) => k)
  const unverified = Object.entries(status).filter(([k, s]) => s !== 'found' && (k !== 'citation' || c.citation)).map(([k]) => k)
  return { status, verified, unverified, anyChecked: checked.length > 0 }
}

// ---------------------------------------------------------------- evaluation observations

export interface RawObservation {
  id?: string; section?: string; dimension?: string; kind?: string; text?: string
  paragraph?: { paras?: string; via?: string } | null
  quote?: string | null
  provisionIds?: string[]; precedentIds?: string[]
  confidence?: string; limitation?: string
  [k: string]: unknown
}

const SECTIONS = new Set(['reasoning', 'analysis', 'inconsistency', 'overlooked', 'comparison'])
const DIMENSIONS = new Set(['constitutional', 'legislation', 'precedent', 'reasoning', 'procedure', 'consistency', 'natural-justice', 'contradictions'])
const KINDS = new Set(['verified-fact', 'legal-interpretation', 'ai-observation'])

/** Does the source text contain a paragraph marker for number n (for example "12.", "[12]", "¶ 12", "para 12")? */
export function paragraphExists(text: string, n: number): boolean {
  const re = new RegExp(`(^|\\n)\\s*(?:\\[\\s*${n}\\s*\\]|\\(\\s*${n}\\s*\\)|¶\\s*${n}\\b|para(?:graph)?\\.?\\s*${n}\\b|${n}\\s*[.)](?=\\s))`, 'i')
  return re.test(text)
}

function parasList(s: string): number[] {
  const out: number[] = []
  for (const part of s.split(/[,;]\s*/)) {
    const m = /^(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?$/.exec(part.trim())
    if (!m) return []
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a
    if (b < a || b - a > 40) return []
    for (let i = a; i <= b; i++) out.push(i)
  }
  return out
}

/**
 * Keeps only observations that are well-formed and whose cited paragraphs and quotes really occur in the source text.
 * A "verified-fact" without a confirmed paragraph is downgraded to an AI observation; unknown paragraphs are dropped.
 */
export function validateObservations(raw: unknown, sourceText: string) {
  const list = Array.isArray((raw as { observations?: unknown })?.observations) ? ((raw as { observations: RawObservation[] }).observations) : []
  const kept: Record<string, unknown>[] = []
  let dropped = 0, downgraded = 0, quotesRemoved = 0
  const hay = norm(sourceText)
  list.slice(0, 40).forEach((o, i) => {
    if (!o || typeof o.text !== 'string' || o.text.trim().length < 20 || o.text.length > 1500) { dropped++; return }
    const section = SECTIONS.has(o.section ?? '') ? o.section! : 'analysis'
    const dimension = DIMENSIONS.has(o.dimension ?? '') ? o.dimension! : 'reasoning'
    let kind = KINDS.has(o.kind ?? '') ? o.kind! : 'ai-observation'
    let paragraph: { paras: string; via?: string } | null = null
    let paragraphNote: string | undefined
    const claimed = o.paragraph?.paras
    if (claimed) {
      const nums = parasList(String(claimed))
      if (nums.length && nums.every((n) => paragraphExists(sourceText, n))) paragraph = { paras: nums.length > 1 && /-|–/.test(String(claimed)) ? String(claimed) : nums.join(', ') }
      else { dropped++; return }   // a paragraph reference that cannot be found is never published
    }
    if (!paragraph) {
      if (kind === 'verified-fact') { kind = 'ai-observation'; downgraded++ }
      paragraphNote = 'No paragraph was confirmed in the source text for this observation.'
    }
    let quote: string | null = null
    if (typeof o.quote === 'string' && o.quote.trim()) {
      if (hay.includes(norm(o.quote))) quote = o.quote.trim().slice(0, 300); else quotesRemoved++
    }
    kept.push({
      id: `ai-${i + 1}`, section, dimension, kind, text: o.text.trim(), paragraph, paragraphNote,
      quote, provisionIds: [], precedentIds: [], sourceIds: [], confidence: ['high', 'moderate', 'low'].includes(o.confidence ?? '') ? o.confidence : 'low',
      limitation: typeof o.limitation === 'string' ? o.limitation.slice(0, 300) : undefined,
    })
  })
  return { observations: kept, dropped, downgraded, quotesRemoved }
}

// ---------------------------------------------------------------- second-stage check: does the quoted passage really sit inside the cited paragraph?
// validateObservations only proves that a cited paragraph number exists. This stage reads the text itself: when an observation has BOTH a paragraph and a verbatim quotation,
// the quotation must lie between the start of the cited paragraph and the start of the next one. Paragraph markers are "N." or "N)" at the start of a sentence.
// Observations without a quotation cannot be checked this way and are left alone. When the check fails the paragraph is removed (the observation stays, honestly labelled).
const flat = (s: string) => s.replace(/\s+/g, ' ').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').toLowerCase()
export function crossCheckParagraphs<T extends { kind?: string; paragraph?: { paras?: string } | null; paragraphNote?: string; quote?: string | null }>(observations: T[], sourceText: string): { observations: T[]; demoted: number } {
  const text = flat(sourceText)
  let demoted = 0
  const out = observations.map((o) => {
    if (!o.paragraph || !o.paragraph.paras || !o.quote) return o
    const qi = text.indexOf(flat(o.quote).slice(0, 40))
    if (qi < 0) return o                       // the quotation cannot be located by this looser search: leave it (it was already confirmed verbatim)
    const nums = String(o.paragraph.paras).split(/[-\u2013,]\s*/).map(Number).filter((n) => Number.isFinite(n))
    if (!nums.length) return o
    const first = nums[0], last = nums[nums.length - 1]
    const startRe = new RegExp('(?:^|[\\s>])' + first + '[.)]\\s', 'g')
    let m: RegExpExecArray | null
    while ((m = startRe.exec(text))) {
      const nextRe = new RegExp('(?:^|[\\s>])' + (last + 1) + '[.)]\\s', 'g')
      nextRe.lastIndex = m.index + 1
      const next = nextRe.exec(text)
      const end = next ? next.index : m.index + 8000
      if (qi >= m.index && qi < end) return o
    }
    demoted++
    return { ...o, paragraph: null, kind: o.kind === 'verified-fact' ? 'ai-observation' : o.kind, paragraphNote: 'The cited paragraph number could not be confirmed to contain the quoted passage, so no paragraph is shown.' }
  })
  return { observations: out, demoted }
}
