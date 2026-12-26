import type {
  CaseRecord, Court, Evaluation, JudgmentRecord, Precedent, Provision, RegionId, ResearchItem, Resource, SearchHit, SearchQuery,
} from '../types'

/**
 * The only thing the UI knows about data. The static site uses `localRepository` (bundled JSON).
 * To connect a backend later (PostgreSQL behind an API, RAG, saved research), implement this
 * interface with `fetch` calls and change one line in `src/data/index.ts`. No component changes needed.
 */
export interface NyayaRepository {
  /** Region arguments filter to one region; omit for every region. */
  listCourts(region?: RegionId): Promise<Court[]>
  listCases(region?: RegionId): Promise<CaseRecord[]>
  getCase(id: string): Promise<CaseRecord | undefined>
  searchCases(query: SearchQuery, region?: RegionId): Promise<SearchHit[]>
  listJudgments(caseId?: string): Promise<JudgmentRecord[]>
  getJudgment(id: string): Promise<JudgmentRecord | undefined>
  listEvaluations(region?: RegionId): Promise<Evaluation[]>
  getEvaluation(id: string): Promise<Evaluation | undefined>
  getEvaluationForCase(caseId: string): Promise<Evaluation | undefined>
  listProvisions(region?: RegionId): Promise<Provision[]>
  getProvision(id: string): Promise<Provision | undefined>
  listPrecedents(region?: RegionId): Promise<Precedent[]>
  listResearch(region?: RegionId): Promise<ResearchItem[]>
  listResources(region?: RegionId): Promise<Resource[]>
}
