// NyayaLens data model. These interfaces are the contract between the UI and any data source
// (local JSON today; a PostgreSQL-backed API later). Keep UI code dependent on these types only.

export type RegionId = 'IN-MH' | 'US-CA'

export type CourtLevel = 'district' | 'high' | 'supreme'

export interface Court {
  id: string
  region: RegionId
  tier: string // display name of the court tier, e.g. "Court of Appeal"
  name: string
  shortName: string
  level: CourtLevel
  location: string
  district: string | null
  state: string
  jurisdiction: string
}

export type Domain = 'Civil' | 'Criminal' | 'Constitutional' | 'Tax'

export type OutcomeType =
  | 'slp-dismissed-no-reasons'
  | 'slp-dismissed-with-reasons'
  | 'leave-granted-appeal-decided'
  | 'appeal-allowed'
  | 'appeal-dismissed'
  | 'modified-or-remanded'
  | 'cert-denied'
  | 'cert-granted-decided'
  | 'affirmed'
  | 'reversed-or-vacated'
  | 'other'

export type EventKind =
  | 'incident'
  | 'trial-judgment'
  | 'filing'
  | 'hearing'
  | 'interim-order'
  | 'final-judgment'
  | 'slp'
  | 'legislative'

export type DatePrecision = 'day' | 'month' | 'year' | 'unknown'

export interface TimelineEvent {
  id: string
  courtId: string
  date: string // ISO: YYYY-MM-DD, YYYY-MM or YYYY depending on datePrecision
  datePrecision: DatePrecision
  kind: EventKind
  title: string
  detail: string
  caseNumber?: string
  outcome?: OutcomeType
  outcomeNote?: string
  judgmentId?: string
  sourceIds: string[]
  verified: boolean // true only when the event was checked against a source listed in sourceIds
}

export interface Source {
  id: string
  label: string
  url: string
  publisher: string
  kind: 'official' | 'repository' | 'news' | 'reference'
}

export interface CaseNumberEntry {
  courtId: string
  number: string
  role: string
}

export interface Verification {
  level: 'verified' | 'partly-verified'
  checkedOn: string
  notes: string[]
  unverified: string[] // things stated in the record that were NOT confirmed against a source
}

export type CaseStatus =
  | 'Concluded'
  | 'Concluded at Supreme Court, legislative follow-up'
  | 'Pending (appeal / stay)'
  | 'Interim order in force'

export interface CaseRecord {
  id: string
  region: RegionId
  title: string
  shortTitle: string
  caseNumber: string
  caseNumbers: CaseNumberEntry[]
  domain: Domain
  category: string
  state: string
  districts: string[]
  originCourtId: string
  courtIds: string[]
  petitioners: string[]
  respondents: string[]
  filingDate: string | null
  decisionDate: string // latest verified decision in the dataset
  status: CaseStatus
  statusDetail: string
  acts: string[]
  provisionIds: string[]
  keywords: string[]
  judges: string[]
  summary: string
  issues: string[]
  hasAnalysis: boolean
  sources: Source[]
  verification: Verification
  timeline: TimelineEvent[]
}

export interface ParagraphRef {
  judgmentId: string
  paras: string // e.g. "33" or "38-39"
  via?: string // e.g. "as reproduced in SC judgment, para 5"
}

export interface JudgmentRecord {
  id: string
  caseId: string
  courtId: string
  date: string
  datePrecision: DatePrecision
  caseNumber: string
  title: string
  bench: string[] // names only where verified; otherwise an explanatory note
  benchVerified: boolean
  author: string | null
  citation: string | null // only when verified; otherwise null
  originalUrl: string | null
  originalUrlLabel: string | null
  outcome: string
  summary: string
  verifiedParagraphs: { para: string; note: string }[] // paragraphs actually read against the source
  textNote: string
}

export type Dimension =
  | 'constitutional'
  | 'legislation'
  | 'precedent'
  | 'reasoning'
  | 'procedure'
  | 'consistency'
  | 'natural-justice'
  | 'contradictions'

export type ObservationKind = 'verified-fact' | 'legal-interpretation' | 'ai-observation'
export type ReportSection = 'reasoning' | 'analysis' | 'inconsistency' | 'overlooked' | 'comparison'

export interface Observation {
  id: string
  section: ReportSection
  dimension: Dimension
  kind: ObservationKind
  text: string
  paragraph: ParagraphRef | null
  paragraphNote?: string // required when paragraph is null: says why no paragraph is cited
  provisionIds: string[]
  precedentIds: string[]
  sourceIds: string[]
  confidence?: 'high' | 'moderate' | 'low'
  limitation?: string
  quote?: string | null // a short phrase the checker confirmed appears verbatim in the judgment text
}

export interface Evaluation {
  id: string
  caseId: string
  judgmentIds: string[]
  title: string
  status: 'worked-example' | 'ai-generated'
  preparedBy: string
  preparedOn: string
  method: string
  background: string[]
  issues: string[]
  statuteIds: string[]
  constitutionalIds: string[]
  precedentIds: string[]
  observations: Observation[]
  insufficient: string[]
  sourceIds: string[]
}

export interface ProvisionVersion {
  label: string
  effectiveFrom: string | null
  effectiveTo: string | null
  note: string
}

export interface Provision {
  id: string
  region: RegionId
  instrument: string
  instrumentType: 'Constitution' | 'Central Act' | 'State Act' | 'Procedure code' | 'Federal Statute' | 'State Statute'
  section: string
  subject: string
  summary: string // NyayaLens paraphrase for orientation. Never presented as statutory text.
  versions: ProvisionVersion[]
  verifyUrl: string
  tags: string[]
}

export interface Precedent {
  id: string
  region: RegionId
  citationVerified?: boolean // false when the citation is a standard reporter citation not independently checked
  name: string
  citation: string | null
  court: string
  authority: 'binding-on-HC' | 'persuasive' | 'cited-in-judgment'
  principle: string
  treatment: string
  sourceNote: string
}

export interface ResearchItem {
  id: string
  region: RegionId
  title: string
  type: 'Insight' | 'Comparative note' | 'Observation'
  year: number
  subjects: string[]
  legislation: string[]
  courtIds: string[]
  caseIds: string[]
  summary: string
  body: string[]
  basis: string[]
}

export interface Resource {
  id: string
  region: RegionId
  name: string
  url: string
  publisher: string
  description: string
  relevance: string
  accessNote: string
}

// ---- Search ----

export type SearchField =
  | 'any'
  | 'caseNumber'
  | 'title'
  | 'petitioner'
  | 'respondent'
  | 'court'
  | 'judge'
  | 'act'
  | 'provision'
  | 'date'
  | 'keywords'

export type SortKey = 'relevance' | 'date-desc' | 'date-asc'

export interface SearchQuery {
  q: string
  field: SearchField
  courts: string[]
  state: string
  district: string
  category: string
  domain: '' | Domain
  from: string
  to: string
  judge: string
  act: string
  section: string
  status: string
  hasAnalysis: boolean
  sort: SortKey
}

export interface SearchHit {
  case: CaseRecord
  score: number
  matched: string[]
}

