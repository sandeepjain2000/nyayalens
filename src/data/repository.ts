import type {
  CaseRecord, Court, Evaluation, JudgmentRecord, Precedent, Provision, ResearchItem, Resource, SearchHit, SearchQuery,
} from '../types'

/**
 * The only thing the UI knows about data. The static site uses `localRepository` (bundled JSON).
 * To connect a backend later (PostgreSQL behind an API, RAG, saved research), implement this
 * interface with `fetch` calls and change one line in `src/data/index.ts`. No component changes needed.
 */
export interface NyayaRepository {
  listCourts(): Promise<Court[]>
  listCases(): Promise<CaseRecord[]>
  getCase(id: string): Promise<CaseRecord | undefined>
  searchCases(query: SearchQuery): Promise<SearchHit[]>
  listJudgments(caseId?: string): Promise<JudgmentRecord[]>
  getJudgment(id: string): Promise<JudgmentRecord | undefined>
  listEvaluations(): Promise<Evaluation[]>
  getEvaluation(id: string): Promise<Evaluation | undefined>
  getEvaluationForCase(caseId: string): Promise<Evaluation | undefined>
  listProvisions(): Promise<Provision[]>
  getProvision(id: string): Promise<Provision | undefined>
  listPrecedents(): Promise<Precedent[]>
  listResearch(): Promise<ResearchItem[]>
  listResources(): Promise<Resource[]>
}
