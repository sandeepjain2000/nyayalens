import type { CaseRecord, Evaluation, Observation, RegionId } from '../types'
import type { NyayaRepository } from './repository'
import { BUNDLED_CASES, COURTS, PROVISIONS, localRepository } from './localRepository'
import { runSearch } from './search'
import { isBackendConfigured, supabase } from '../lib/backend'

// Published cases and analyses curated by an administrator live in Supabase. Bundled cases always win on an id clash.
// If the backend is not configured, or a read fails, the site simply shows the bundled catalogue: nothing is invented.

interface DbAnalysis { id: string; case_id: string; model: string; created_at: string; content: { observations?: Observation[]; background?: string[]; issues?: string[] } | Observation[]; dropped_count: number; status: string }

let cache: Promise<{ cases: CaseRecord[]; analyses: Evaluation[] }> | null = null

async function loadRemote() {
  if (!isBackendConfigured || !supabase) return { cases: [] as CaseRecord[], analyses: [] as Evaluation[] }
  try {
    const [c, a] = await Promise.all([
      supabase.from('cases').select('id,record').eq('status', 'published').limit(500),
      supabase.from('analyses').select('id,case_id,model,created_at,content,dropped_count,status').eq('status', 'published').limit(500),
    ])
    const bundled = new Set(BUNDLED_CASES.map((x) => x.id))
    const cases = ((c.data ?? []) as { id: string; record: CaseRecord }[]).filter((r) => !bundled.has(r.id) && r.record?.id === r.id).map((r) => r.record)
    const ids = new Set(cases.map((x) => x.id))
    const analyses = ((a.data ?? []) as DbAnalysis[]).filter((x) => ids.has(x.case_id)).map(toEvaluation)
    return { cases, analyses }
  } catch { return { cases: [], analyses: [] } }
}

export const refreshRemote = () => { cache = null }
const remote = () => (cache ??= loadRemote())

function toEvaluation(a: DbAnalysis): Evaluation {
  const obs = (Array.isArray(a.content) ? a.content : a.content.observations ?? []).map((o) => ({
    ...o, paragraph: o.paragraph ? { judgmentId: '', paras: o.paragraph.paras, via: o.paragraph.via } : null,
    provisionIds: o.provisionIds ?? [], precedentIds: o.precedentIds ?? [], sourceIds: o.sourceIds ?? [],
  }))
  return {
    id: `ai-${a.id}`, caseId: a.case_id, judgmentIds: [], title: 'AI-assisted evaluation (administrator-reviewed draft)', status: 'ai-generated',
    preparedBy: `${a.model} (AI), published after administrator review`, preparedOn: a.created_at.slice(0, 10),
    method: 'Generated from the judgment text by a language model. Paragraph references were machine-checked against the text; ones that could not be found were removed.',
    background: [], issues: [], statuteIds: [], constitutionalIds: [], precedentIds: [], observations: obs,
    insufficient: a.dropped_count > 0 ? [`${a.dropped_count} candidate observation(s) were discarded because their paragraph references could not be confirmed in the source text.`] : [],
    sourceIds: [],
  }
}

const all = async (r?: RegionId) => {
  const { cases } = await remote()
  return [...BUNDLED_CASES, ...cases].filter((c) => !r || c.region === r).sort((a, b) => b.decisionDate.localeCompare(a.decisionDate))
}

export const mergedRepository: NyayaRepository = {
  ...localRepository,
  listCases: (r) => all(r),
  getCase: async (id) => (await all()).find((c) => c.id === id),
  searchCases: async (q, r) => runSearch(await all(r), q, COURTS, PROVISIONS),
  listEvaluations: async (r) => {
    const local = await localRepository.listEvaluations(r)
    const { cases, analyses } = await remote()
    const regionOf = new Map(cases.map((c) => [c.id, c.region]))
    return [...local, ...analyses.filter((e) => !r || regionOf.get(e.caseId) === r)]
  },
  getEvaluation: async (id) => (await localRepository.getEvaluation(id)) ?? (await remote()).analyses.find((e) => e.id === id),
  getEvaluationForCase: async (caseId) => (await localRepository.getEvaluationForCase(caseId)) ?? (await remote()).analyses.find((e) => e.caseId === caseId),
}
