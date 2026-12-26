import type {
  CaseRecord, Court, Evaluation, JudgmentRecord, Precedent, Provision, RegionId, ResearchItem, Resource,
} from '../types'
import type { NyayaRepository } from './repository'
import { runSearch } from './search'
import coursIn from './json/courts.json'
import coursUs from './json/courts.us-ca.json'
import provIn from './json/provisions.json'
import provUs from './json/provisions.us-ca.json'
import precIn from './json/precedents.json'
import precUs from './json/precedents.us-ca.json'
import judgIn from './json/judgments.json'
import judgUs from './json/judgments.us-ca.json'
import evaluationsWorked from './json/evaluations.json'
import evaluationsAi from './json/evaluations.ai.json'
import resIn from './json/research.json'
import resUs from './json/research.us-ca.json'
import rsrcIn from './json/resources.json'
import rsrcUs from './json/resources.us-ca.json'

// One JSON file per case in ./json/cases/. Vite bundles them at build time (no server needed).
const caseModules = import.meta.glob('./json/cases/*.json', { eager: true, import: 'default' }) as Record<string, CaseRecord>

export const BUNDLED_CASES: CaseRecord[] = Object.values(caseModules).sort((a, b) => b.decisionDate.localeCompare(a.decisionDate))
export const COURTS = [...coursIn, ...coursUs] as Court[]
export const PROVISIONS = [...provIn, ...provUs] as Provision[]
const PRECEDENTS = [...precIn, ...precUs] as Precedent[]
const JUDGMENTS = [...judgIn, ...judgUs] as JudgmentRecord[]
const EVALUATIONS = [...evaluationsWorked, ...evaluationsAi] as Evaluation[]
const RESEARCH = ([...resIn, ...resUs] as ResearchItem[]).sort((a, b) => b.year - a.year)
const RESOURCES = [...rsrcIn, ...rsrcUs] as Resource[]

const done = <T,>(v: T) => Promise.resolve(v)
const inRegion = <T extends { region: RegionId }>(xs: T[], r?: RegionId) => (r ? xs.filter((x) => x.region === r) : xs)

export const localRepository: NyayaRepository = {
  listCourts: (r) => done(inRegion(COURTS, r)),
  listCases: (r) => done(inRegion(BUNDLED_CASES, r)),
  getCase: (id) => done(BUNDLED_CASES.find((c) => c.id === id)),
  searchCases: (query, r) => done(runSearch(inRegion(BUNDLED_CASES, r), query, COURTS, PROVISIONS)),
  listJudgments: (caseId) => done(caseId ? JUDGMENTS.filter((j) => j.caseId === caseId) : JUDGMENTS),
  getJudgment: (id) => done(JUDGMENTS.find((j) => j.id === id)),
  listEvaluations: (r) => done(r ? EVALUATIONS.filter((e) => BUNDLED_CASES.find((c) => c.id === e.caseId)?.region === r) : EVALUATIONS),
  getEvaluation: (id) => done(EVALUATIONS.find((e) => e.id === id)),
  getEvaluationForCase: (caseId) => done(EVALUATIONS.find((e) => e.caseId === caseId)),
  listProvisions: (r) => done(inRegion(PROVISIONS, r)),
  getProvision: (id) => done(PROVISIONS.find((p) => p.id === id)),
  listPrecedents: (r) => done(inRegion(PRECEDENTS, r)),
  listResearch: (r) => done(inRegion(RESEARCH, r)),
  listResources: (r) => done(inRegion(RESOURCES, r)),
}
