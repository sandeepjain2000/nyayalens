import type {
  CaseRecord, Court, Evaluation, JudgmentRecord, Precedent, Provision, ResearchItem, Resource,
} from '../types'
import type { NyayaRepository } from './repository'
import { runSearch } from './search'
import courts from './json/courts.json'
import provisions from './json/provisions.json'
import precedents from './json/precedents.json'
import judgments from './json/judgments.json'
import evaluations from './json/evaluations.json'
import research from './json/research.json'
import resources from './json/resources.json'

// One JSON file per case in ./json/cases/. Vite bundles them at build time (no server needed).
const caseModules = import.meta.glob('./json/cases/*.json', { eager: true, import: 'default' }) as Record<string, CaseRecord>

const CASES: CaseRecord[] = Object.values(caseModules).sort((a, b) => b.decisionDate.localeCompare(a.decisionDate))
const COURTS = courts as Court[]
const PROVISIONS = provisions as Provision[]
const PRECEDENTS = precedents as Precedent[]
const JUDGMENTS = judgments as JudgmentRecord[]
const EVALUATIONS = evaluations as Evaluation[]
const RESEARCH = (research as ResearchItem[]).slice().sort((a, b) => b.year - a.year)
const RESOURCES = resources as Resource[]

const done = <T,>(v: T) => Promise.resolve(v)

export const localRepository: NyayaRepository = {
  listCourts: () => done(COURTS),
  listCases: () => done(CASES),
  getCase: (id) => done(CASES.find((c) => c.id === id)),
  searchCases: (query) => done(runSearch(CASES, query, COURTS, PROVISIONS)),
  listJudgments: (caseId) => done(caseId ? JUDGMENTS.filter((j) => j.caseId === caseId) : JUDGMENTS),
  getJudgment: (id) => done(JUDGMENTS.find((j) => j.id === id)),
  listEvaluations: () => done(EVALUATIONS),
  getEvaluation: (id) => done(EVALUATIONS.find((e) => e.id === id)),
  getEvaluationForCase: (caseId) => done(EVALUATIONS.find((e) => e.caseId === caseId)),
  listProvisions: () => done(PROVISIONS),
  getProvision: (id) => done(PROVISIONS.find((p) => p.id === id)),
  listPrecedents: () => done(PRECEDENTS),
  listResearch: () => done(RESEARCH),
  listResources: () => done(RESOURCES),
}
