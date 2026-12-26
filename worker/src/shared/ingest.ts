// Prompts and normalisation for the curated case-ingestion AI window. Pure logic (no Deno / Node APIs): testable in Node.
// The model drafts; this module forces the draft into the site's case shape and marks everything it cannot prove as unverified.

export type RegionId = 'IN-MH' | 'US-CA'

export const IDENTIFY_SYSTEM = `You help a legal research curator identify a court case for a small, curated catalogue.
You have NO internet access. Use ONLY the SOURCE TEXT and the curator's instruction.
Never invent case numbers, citations, dates, court names, judges or paragraph numbers. If a value is not stated in the SOURCE TEXT, return null for it.
Jurisdictions: "IN-MH" (Maharashtra, India: district and sessions courts, Bombay High Court incl. Nagpur and Aurangabad Benches, Supreme Court of India) and "US-CA" (California, USA: Superior Courts, Courts of Appeal, California Supreme Court, federal courts in California, Ninth Circuit, U.S. Supreme Court).
If the SOURCE TEXT is empty you may suggest candidate cases from general knowledge, but you MUST put "from-memory" in notes and set to null every field you are not certain of. Prefer asking a question over guessing.
Reply with JSON only:
{"candidates":[{"title":string,"shortTitle":string|null,"caseNumber":string|null,"court":string|null,"courtLevel":"district"|"high"|"supreme"|null,"decisionDate":"YYYY-MM-DD"|null,"citation":string|null,"petitioners":[string],"respondents":[string],"documentType":"final-judgment"|"interim-order"|"procedural-order"|"petition"|"other"|null,"region":"IN-MH"|"US-CA"|null,"relatedProceedings":[{"court":string,"caseNumber":string|null,"relation":string}],"notes":string}],"questions":[string]}
At most 3 candidates.`

export const DRAFT_SYSTEM = `You draft ONE case record for a legal research website from the SOURCE TEXT. Never invent facts: leave a field out, or use an empty list or null, when the SOURCE TEXT does not state it.
Dates are ISO (YYYY-MM-DD, or YYYY-MM or YYYY when only that precision is stated). Court ids MUST come from KNOWN_COURT_IDS. Provision ids MUST come from KNOWN_PROVISION_IDS (use [] if none apply).
Do not write timeline events for proceedings the SOURCE TEXT does not mention. A Supreme Court dismissal of a special leave petition or a denial of certiorari is NOT an approval of the lower court's reasoning: describe it neutrally.
Reply with JSON only:
{"title":string,"shortTitle":string,"caseNumber":string,"caseNumbers":[{"courtId":string,"number":string,"role":string}],"domain":"Civil"|"Criminal"|"Constitutional"|"Tax","category":string,"districts":[string],"originCourtId":string,"courtIds":[string],"petitioners":[string],"respondents":[string],"decisionDate":"YYYY-MM-DD","status":"Concluded"|"Pending (appeal / stay)"|"Interim order in force","statusDetail":string,"acts":[string],"provisionIds":[string],"keywords":[string],"judges":[string],"summary":string,"issues":[string],"timeline":[{"courtId":string,"date":string,"datePrecision":"day"|"month"|"year"|"unknown","kind":"incident"|"trial-judgment"|"filing"|"hearing"|"interim-order"|"final-judgment"|"slp"|"legislative","title":string,"detail":string,"caseNumber":string|null,"outcome":"slp-dismissed-no-reasons"|"slp-dismissed-with-reasons"|"leave-granted-appeal-decided"|"appeal-allowed"|"appeal-dismissed"|"modified-or-remanded"|"cert-denied"|"cert-granted-decided"|"affirmed"|"reversed-or-vacated"|"other"|null}]}`

export const ANALYZE_SYSTEM = `You evaluate a court judgment for a legal research website. You work ONLY from the JUDGMENT TEXT supplied. The text contains numbered paragraphs.
Rules:
- Whenever the JUDGMENT TEXT shows a numbered paragraph (for example "33." at the start of a paragraph) that contains the point, you MUST cite it in "paragraph" ("paras": "33", or a range such as "38-39"). Use the number printed at the start of the paragraph that holds the point.
- Every observation that cites a paragraph must use a paragraph number that really appears in the JUDGMENT TEXT. If the point is not in any numbered paragraph, or you are not sure, set paragraph to null. Never invent paragraph numbers, quotations, citations or case names.
- kind "verified-fact": a fact stated in the text (needs a paragraph). "legal-interpretation": a court's own stated reasoning, reported as given (needs a paragraph). "ai-observation": your own assessment for independent examination; hedge it, say what you could not check.
- Evaluate: constitutional consistency, interpretation of legislation (the version in force on the relevant date), precedent (binding vs persuasive), judicial reasoning, procedural compliance, consistency between decisions, natural justice, and apparent contradictions. Do not call a difference of interpretation a contradiction.
- Never declare a judgment invalid or illegal. Never rate or rank judges. Mention missing information in "limitation".
- 6 to 14 observations. Each "text" is 30 to 900 characters. "quote" is optional: a short exact phrase from the text (max 200 characters) or null.
Reply with JSON only:
{"observations":[{"section":"reasoning"|"analysis"|"inconsistency"|"overlooked"|"comparison","dimension":"constitutional"|"legislation"|"precedent"|"reasoning"|"procedure"|"consistency"|"natural-justice"|"contradictions","kind":"verified-fact"|"legal-interpretation"|"ai-observation","text":string,"paragraph":{"paras":"33"|"38-39"}|null,"quote":string|null,"confidence":"high"|"moderate"|"low","limitation":string|null}]}`

export const CHAT_SYSTEM = `You are the NyayaLens research assistant. Answer ONLY from the CATALOGUE CONTEXT (a JSON list of curated cases). Name the case title and id for every case you mention.
If the answer is not in the context, say so plainly and suggest searching the site. Do not invent cases, citations or holdings, and do not give legal advice.
Describe AI evaluations as examples for independent examination. A dismissal of a petition or a denial of certiorari is not approval of the lower court's reasoning. Keep answers under 200 words.`

const COURT_FALLBACK: Record<RegionId, { district: string; high: string; supreme: string }> = {
  'IN-MH': { district: 'trial-unspecified', high: 'bhc-unspecified', supreme: 'sci' },
  'US-CA': { district: 'ca-superior-unspecified', high: 'ca-coa-unspecified', supreme: 'scotus' },
}
const DOMAINS = new Set(['Civil', 'Criminal', 'Constitutional', 'Tax'])
const STATUSES = new Set(['Concluded', 'Pending (appeal / stay)', 'Interim order in force', 'Concluded at Supreme Court, legislative follow-up'])
const KINDS = new Set(['incident', 'trial-judgment', 'filing', 'hearing', 'interim-order', 'final-judgment', 'slp', 'legislative'])
const OUTCOMES = new Set(['slp-dismissed-no-reasons', 'slp-dismissed-with-reasons', 'leave-granted-appeal-decided', 'appeal-allowed', 'appeal-dismissed', 'modified-or-remanded', 'cert-denied', 'cert-granted-decided', 'affirmed', 'reversed-or-vacated', 'other'])

export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/g, '')

const str = (v: unknown, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const strList = (v: unknown, max = 12, len = 300) => (Array.isArray(v) ? v.map((x) => str(x, len)).filter(Boolean).slice(0, max) : [])

export interface DraftContext {
  region: RegionId
  knownCourtIds: string[]
  knownProvisionIds: string[]
  sourceUrl: string
  sourceLabel: string
  sourcePublisher: string
  verifiedFields: string[]
  unverifiedFields: string[]
  today: string
}

function validDate(d: string, p: string): boolean {
  if (p === 'unknown') return d === ''
  if (p === 'year') return /^\d{4}$/.test(d)
  if (p === 'month') return /^\d{4}-(0[1-9]|1[0-2])$/.test(d)
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d)
}

/** Force a model draft into the site's case shape. Everything the model asserted is marked unverified for the administrator to review. */
export function normalizeCaseRecord(raw: unknown, ctx: DraftContext) {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const issues: string[] = []
  const title = str(r.title, 300)
  if (!title) issues.push('The draft has no title.')
  const fb = COURT_FALLBACK[ctx.region]
  const known = new Set(ctx.knownCourtIds)
  let courtIds = strList(r.courtIds, 10, 80).filter((id) => known.has(id))
  if (!courtIds.length) { courtIds = [fb.high].filter((id) => known.has(id)); issues.push('No known court could be matched; a placeholder court was used. Choose the correct court.') }
  const originCourtId = known.has(str(r.originCourtId, 80)) && courtIds.includes(str(r.originCourtId, 80)) ? str(r.originCourtId, 80) : courtIds[0]
  const events: Record<string, unknown>[] = []
  if (Array.isArray(r.timeline)) {
    for (const e of r.timeline.slice(0, 30)) {
      const ev = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>
      const courtId = str(ev.courtId, 80)
      const precision = ['day', 'month', 'year', 'unknown'].includes(str(ev.datePrecision, 10)) ? str(ev.datePrecision, 10) : 'unknown'
      const date = precision === 'unknown' ? '' : str(ev.date, 10)
      if (!courtIds.includes(courtId) || !KINDS.has(str(ev.kind, 30)) || !validDate(date, precision) || !str(ev.title, 200)) { issues.push(`A timeline entry was dropped because it was incomplete or used an unknown court: "${str(ev.title, 60)}".`); continue }
      const outcome = OUTCOMES.has(str(ev.outcome, 60)) ? str(ev.outcome, 60) : undefined
      events.push({
        id: `ev-${events.length + 1}`, courtId, date, datePrecision: precision, kind: str(ev.kind, 30), title: str(ev.title, 200), detail: str(ev.detail, 900),
        ...(str(ev.caseNumber, 120) ? { caseNumber: str(ev.caseNumber, 120) } : {}), ...(outcome ? { outcome } : {}),
        sourceIds: ctx.sourceUrl ? ['src-1'] : [], verified: false,    // the model asserted it; the curator confirms it
      })
    }
  }
  const decisionDate = /^\d{4}(-\d{2}(-\d{2})?)?$/.test(str(r.decisionDate, 10)) ? str(r.decisionDate, 10) : ''
  if (!decisionDate) issues.push('No decision date was found in the draft.')
  const slug = slugify(str(r.shortTitle, 120) || title)
  if (slug.length < 3) issues.push('A catalogue id could not be derived from the title.')
  const caseNumber = str(r.caseNumber, 200) || 'Number not captured'
  const domain = DOMAINS.has(str(r.domain, 20)) ? str(r.domain, 20) : 'Civil'
  const record = {
    id: slug, region: ctx.region, title, shortTitle: str(r.shortTitle, 120) || title.slice(0, 80), caseNumber,
    caseNumbers: Array.isArray(r.caseNumbers) ? (r.caseNumbers as Record<string, unknown>[]).filter((n) => n && courtIds.includes(str(n.courtId, 80)) && str(n.number, 200)).slice(0, 12).map((n) => ({ courtId: str(n.courtId, 80), number: str(n.number, 200), role: str(n.role, 200) || 'Proceeding' })) : [],
    domain, category: str(r.category, 120) || 'Uncategorised', state: ctx.region === 'IN-MH' ? 'Maharashtra' : 'California', districts: strList(r.districts, 6, 80),
    originCourtId, courtIds, petitioners: strList(r.petitioners), respondents: strList(r.respondents), filingDate: null, decisionDate,
    status: STATUSES.has(str(r.status, 80)) ? str(r.status, 80) : 'Concluded', statusDetail: str(r.statusDetail, 600) || 'Status as at the source document. Not independently confirmed.',
    acts: strList(r.acts, 10, 200), provisionIds: strList(r.provisionIds, 12, 80).filter((id) => ctx.knownProvisionIds.includes(id)), keywords: strList(r.keywords, 12, 60),
    judges: strList(r.judges, 12, 120), summary: str(r.summary, 1500), issues: strList(r.issues, 8, 400), hasAnalysis: false,
    sources: ctx.sourceUrl ? [{ id: 'src-1', label: ctx.sourceLabel, url: ctx.sourceUrl, publisher: ctx.sourcePublisher, kind: 'repository' }] : [],
    verification: {
      level: 'partly-verified', checkedOn: ctx.today,
      notes: [
        `Drafted by the NyayaLens AI window from the source text on ${ctx.today}. The administrator must review every field before publication.`,
        ctx.verifiedFields.length ? `Found in the source text: ${ctx.verifiedFields.join(', ')}.` : 'No field could be matched against fetched source text.',
      ],
      unverified: [...ctx.unverifiedFields.map((f) => `${f} (not found in the source text)`), 'Every timeline entry, until the administrator confirms it.', 'Judges, case numbers in other courts and later history, unless the source states them.'],
    },
    timeline: events,
  }
  if (!ctx.sourceUrl) issues.push('No source URL: a case cannot be saved without at least one https source.')
  if (!record.summary) issues.push('The draft has no summary.')
  return { record, issues }
}

export function localCaseProblems(rec: Record<string, unknown>): string[] {
  const p: string[] = []
  if (!/^[a-z0-9][a-z0-9-]{2,90}$/.test(String(rec.id ?? ''))) p.push('Bad id (lowercase letters, digits and hyphens; 3 to 91 characters).')
  if (!['IN-MH', 'US-CA'].includes(String(rec.region))) p.push('Bad region.')
  if (String(rec.title ?? '').length < 3) p.push('Missing title.')
  if (!Array.isArray(rec.courtIds) || !rec.courtIds.length) p.push('At least one court is required.')
  const src = Array.isArray(rec.sources) ? rec.sources as { url?: string }[] : []
  if (!src.length) p.push('At least one source is required.')
  if (src.some((s) => !/^https:\/\//.test(String(s.url ?? '')))) p.push('Every source URL must be https.')
  const v = rec.verification as { level?: string; unverified?: unknown } | undefined
  if (!v || !['verified', 'partly-verified'].includes(String(v.level)) || !Array.isArray(v.unverified)) p.push('The verification block is required.')
  if (!Array.isArray(rec.timeline)) p.push('Timeline must be a list.')
  return p
}
