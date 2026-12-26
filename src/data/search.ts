import type { CaseRecord, Court, Provision, SearchHit, SearchQuery } from '../types'

export const emptyQuery: SearchQuery = {
  q: '', field: 'any', courts: [], state: '', district: '', category: '', domain: '', from: '', to: '',
  judge: '', act: '', section: '', status: '', hasAnalysis: false, sort: 'relevance',
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
const tokens = (s: string) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1)

interface Ctx {
  courts: Map<string, Court>
  provisions: Map<string, Provision>
}

/** Pad partial ISO dates so that "2010-09" and "2015" compare sensibly against YYYY-MM-DD filters. */
function padDate(d: string, end: boolean): string {
  if (/^\d{4}$/.test(d)) return end ? `${d}-12-31` : `${d}-01-01`
  if (/^\d{4}-\d{2}$/.test(d)) return end ? `${d}-31` : `${d}-01`
  return d
}

function fieldText(c: CaseRecord, field: SearchQuery['field'], ctx: Ctx): { text: string; weight: number }[] {
  const courtNames = c.courtIds.map((id) => ctx.courts.get(id)?.name ?? '').join(' ')
  const provisionText = c.provisionIds.map((id) => {
    const p = ctx.provisions.get(id)
    return p ? `${p.instrument} ${p.section} ${p.subject}` : ''
  }).join(' ')
  const all: Record<string, { text: string; weight: number }> = {
    caseNumber: { text: [c.caseNumber, ...c.caseNumbers.map((n) => n.number)].join(' '), weight: 6 },
    title: { text: `${c.title} ${c.shortTitle}`, weight: 5 },
    petitioner: { text: c.petitioners.join(' '), weight: 4 },
    respondent: { text: c.respondents.join(' '), weight: 4 },
    court: { text: courtNames, weight: 3 },
    judge: { text: c.judges.join(' '), weight: 3 },
    act: { text: c.acts.join(' '), weight: 3 },
    provision: { text: provisionText, weight: 3 },
    date: { text: [c.decisionDate, ...c.timeline.map((e) => e.date)].join(' '), weight: 2 },
    keywords: { text: `${c.keywords.join(' ')} ${c.category}`, weight: 4 },
    summary: { text: `${c.summary} ${c.issues.join(' ')}`, weight: 1 },
  }
  if (field === 'any') return Object.values(all)
  return [all[field]]
}

export function runSearch(cases: CaseRecord[], query: SearchQuery, courts: Court[], provisions: Provision[]): SearchHit[] {
  const ctx: Ctx = { courts: new Map(courts.map((c) => [c.id, c])), provisions: new Map(provisions.map((p) => [p.id, p])) }
  const qTokens = tokens(query.q)
  const hits: SearchHit[] = []

  for (const c of cases) {
    // ---- filters (all must pass) ----
    if (query.courts.length && !query.courts.some((id) => c.courtIds.includes(id))) continue
    if (query.state && norm(c.state) !== norm(query.state)) continue
    if (query.district && !c.districts.some((d) => norm(d) === norm(query.district))) continue
    if (query.category && c.category !== query.category) continue
    if (query.domain && c.domain !== query.domain) continue
    if (query.status && c.status !== query.status) continue
    if (query.hasAnalysis && !c.hasAnalysis) continue
    if (query.judge && !norm(c.judges.join(' ')).includes(norm(query.judge))) continue
    if (query.act && !c.acts.some((a) => norm(a) === norm(query.act))) continue
    if (query.section) {
      const ok = c.provisionIds.some((id) => {
        const p = ctx.provisions.get(id)
        return p && norm(`${p.instrument} ${p.section}`).includes(norm(query.section))
      })
      if (!ok) continue
    }
    if (query.from || query.to) {
      const d = padDate(c.decisionDate, true)
      if (query.from && d < query.from) continue
      if (query.to && padDate(c.decisionDate, false) > query.to) continue
    }

    // ---- relevance ----
    let score = 0
    const matched = new Set<string>()
    if (qTokens.length) {
      const fields = fieldText(c, query.field, ctx)
      let allTokensFound = true
      for (const t of qTokens) {
        let found = false
        for (const f of fields) {
          const hay = norm(f.text)
          if (hay.includes(t)) { score += f.weight; found = true; matched.add(t) }
        }
        if (!found) allTokensFound = false
      }
      if (!allTokensFound) continue // every word typed must appear somewhere in the searched field(s)
      const phrase = norm(query.q.trim())
      if (phrase.length > 3 && fields.some((f) => norm(f.text).includes(phrase))) score += 8
    } else {
      score = 1
    }
    hits.push({ case: c, score, matched: [...matched] })
  }

  const byDate = (a: SearchHit, b: SearchHit) => padDate(a.case.decisionDate, true).localeCompare(padDate(b.case.decisionDate, true))
  if (query.sort === 'date-desc') hits.sort((a, b) => byDate(b, a))
  else if (query.sort === 'date-asc') hits.sort(byDate)
  else hits.sort((a, b) => b.score - a.score || byDate(b, a))
  return hits
}

// ---- URL <-> query helpers ----

export function queryFromParams(p: URLSearchParams): SearchQuery {
  const q = { ...emptyQuery }
  q.q = p.get('q') ?? ''
  q.field = (p.get('field') as SearchQuery['field']) || 'any'
  q.courts = p.getAll('court')
  q.state = p.get('state') ?? ''
  q.district = p.get('district') ?? ''
  q.category = p.get('category') ?? ''
  q.domain = (p.get('domain') as SearchQuery['domain']) ?? ''
  q.from = p.get('from') ?? ''
  q.to = p.get('to') ?? ''
  q.judge = p.get('judge') ?? ''
  q.act = p.get('act') ?? ''
  q.section = p.get('section') ?? ''
  q.status = p.get('status') ?? ''
  q.hasAnalysis = p.get('analysis') === '1'
  q.sort = (p.get('sort') as SearchQuery['sort']) || 'relevance'
  return q
}

export function paramsFromQuery(q: SearchQuery): URLSearchParams {
  const p = new URLSearchParams()
  if (q.q) p.set('q', q.q)
  if (q.field !== 'any') p.set('field', q.field)
  q.courts.forEach((c) => p.append('court', c))
  for (const k of ['state', 'district', 'category', 'domain', 'from', 'to', 'judge', 'act', 'section', 'status'] as const) {
    if (q[k]) p.set(k, q[k])
  }
  if (q.hasAnalysis) p.set('analysis', '1')
  if (q.sort !== 'relevance') p.set('sort', q.sort)
  return p
}
