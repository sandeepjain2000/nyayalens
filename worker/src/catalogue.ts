// Curated catalogue (cases, analyses, links), document register and storage configuration. Admin role is checked here on every call.
import { isCheckViolation, isUniqueViolation, type Db } from './db.ts'
import { ApiError, cleanText, needAdmin, nowIso, uuid, type Ctx } from './util.ts'

type Handler = (c: Ctx) => Promise<unknown>
const S = (v: unknown) => (typeof v === 'string' ? v : '')
const DRIVE_ID = /^[A-Za-z0-9_-]{10,120}$/
const HASH = /^[a-f0-9]{32,128}$/
const CASE_ID = /^[a-z0-9][a-z0-9-]{2,90}$/

async function audit(c: Ctx, action: string, target: string, detail: string | null) {
  await c.db.run('INSERT INTO nl_admin_audit (actor_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?)', [c.user?.id ?? null, action, target, detail?.slice(0, 1000) ?? null, nowIso()])
}

/** A case record must carry its sources and an honest verification block; the website relies on this shape. */
export function validateCaseRecord(p: unknown): asserts p is Record<string, any> {
  const bad = (m: string): never => { throw new ApiError(400, 'invalid_case_record', `invalid_case_record: ${m}`) }
  if (typeof p !== 'object' || p === null || Array.isArray(p)) bad('not an object')
  const r = p as Record<string, any>
  if (JSON.stringify(r).length > 300_000) bad('too large')
  if (!CASE_ID.test(S(r.id))) bad('bad id')
  if (r.region !== 'IN-MH' && r.region !== 'US-CA') bad('bad region')
  if (S(r.title).length < 3) bad('missing title')
  if (!Array.isArray(r.courtIds) || r.courtIds.length === 0) bad('courtIds')
  if (!Array.isArray(r.sources) || r.sources.length === 0) bad('at least one source is required')
  if (!Array.isArray(r.timeline)) bad('timeline')
  const v = r.verification
  if (typeof v !== 'object' || v === null || !['verified', 'partly-verified'].includes(v.level) || !Array.isArray(v.unverified)) bad('verification block')
  if (r.sources.some((s: any) => !/^https:\/\//.test(S(s?.url)))) bad('source urls must be https')
}

const adminCases: Handler = async (c) => { needAdmin(c); return c.db.all('SELECT id, region, title, status, updated_at FROM nl_cases ORDER BY updated_at DESC LIMIT 300') }
const adminAnalyses: Handler = async (c) => {
  needAdmin(c)
  const rows = await c.db.all('SELECT id, case_id, model, status, dropped_count, created_at, content FROM nl_analyses ORDER BY created_at DESC LIMIT 300')
  return rows.map((r) => { let obs = 0; try { const j = JSON.parse(r.content); obs = Array.isArray(j) ? j.length : Array.isArray(j.observations) ? j.observations.length : 0 } catch { /* ignore */ } return { id: r.id, case_id: r.case_id, model: r.model, status: r.status, dropped_count: r.dropped_count, created_at: r.created_at, observations: obs } })
}
const adminLinks: Handler = async (c) => { needAdmin(c); return c.db.all('SELECT id, from_case, to_case, relation, status, note FROM nl_case_links LIMIT 300') }

/** What the public site merges with its bundled data: published cases, and published analyses of published cases only. */
const published: Handler = async (c) => {
  const cases = await c.db.all("SELECT id, record FROM nl_cases WHERE status = 'published' LIMIT 500")
  const analyses = await c.db.all("SELECT a.id, a.case_id, a.model, a.created_at, a.content, a.dropped_count, a.status FROM nl_analyses a JOIN nl_cases k ON k.id = a.case_id WHERE a.status = 'published' AND k.status = 'published' LIMIT 500")
  const parse = (s: string) => { try { return JSON.parse(s) } catch { return null } }
  return { cases: cases.map((r) => ({ id: r.id, record: parse(r.record) })).filter((r) => r.record), analyses: analyses.map((r) => ({ ...r, content: parse(r.content) })).filter((r) => r.content) }
}

const upsertCase: Handler = async (c) => {
  const admin = needAdmin(c)
  const status = S(c.body.status) || 'draft'
  if (!['draft', 'published', 'archived'].includes(status)) throw new ApiError(400, 'invalid_input')
  const rec = c.body.record
  validateCaseRecord(rec)
  const t = nowIso()
  await c.db.run(
    `INSERT INTO nl_cases (id, region, title, record, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET region = excluded.region, title = excluded.title, record = excluded.record, status = excluded.status, updated_at = excluded.updated_at`,
    [rec.id, rec.region, String(rec.title).slice(0, 400), JSON.stringify(rec), status, admin.id, t, t])   // idempotent: retrying never creates a second row
  await audit(c, `case:upsert:${status}`, rec.id, rec.title)
  return rec.id
}
const setCaseStatus: Handler = async (c) => {
  needAdmin(c)
  const status = S(c.body.status)
  if (!['draft', 'published', 'archived'].includes(status)) throw new ApiError(400, 'invalid_input')
  const r = await c.db.run('UPDATE nl_cases SET status = ?, updated_at = ? WHERE id = ?', [status, nowIso(), S(c.body.id)])
  if (r.changes === 0) throw new ApiError(404, 'not_found')
  await audit(c, `case:status:${status}`, S(c.body.id), null)
  return { ok: true }
}
/** Removing a catalogue entry never deletes the Drive document: its register row stays, with no case. */
const deleteCase: Handler = async (c) => {
  needAdmin(c)
  const id = S(c.body.id)
  if (c.body.confirm !== id) throw new ApiError(400, 'confirmation_mismatch')
  const exists = await c.db.one('SELECT 1 AS x FROM nl_cases WHERE id = ?', [id])
  if (!exists) throw new ApiError(404, 'not_found')
  await c.db.batch([
    { sql: 'DELETE FROM nl_analyses WHERE case_id = ?', args: [id] },
    { sql: 'DELETE FROM nl_case_links WHERE from_case = ? OR to_case = ?', args: [id, id] },
    { sql: 'UPDATE nl_documents SET case_id = NULL WHERE case_id = ?', args: [id] },
    { sql: 'DELETE FROM nl_cases WHERE id = ?', args: [id] },
  ])
  await audit(c, 'case:delete', id, 'catalogue entry removed; documents retained')
  return { ok: true }
}
const linkCases: Handler = async (c) => {
  const admin = needAdmin(c)
  const { from, to, relation, status } = { from: S(c.body.from), to: S(c.body.to), relation: S(c.body.relation), status: S(c.body.status) }
  try {
    await c.db.run(
      `INSERT INTO nl_case_links (id, from_case, to_case, relation, status, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (from_case, to_case, relation) DO UPDATE SET status = excluded.status, note = excluded.note`,
      [uuid(), from, to, relation, status, cleanText(c.body.note)?.slice(0, 500) ?? null, admin.id, nowIso()])
  } catch (e) { if (isCheckViolation(e) || isUniqueViolation(e)) throw new ApiError(400, 'invalid_input'); throw e }
  await audit(c, `case:link:${status}`, `${from} -> ${to}`, relation)
  return { ok: true }
}
const saveAnalysis: Handler = async (c) => {
  const admin = needAdmin(c)
  const content = c.body.content
  const json = JSON.stringify(content)
  if (typeof content !== 'object' || content === null || json.length > 400_000) throw new ApiError(400, 'invalid_input')
  const id = uuid()
  try {
    await c.db.run('INSERT INTO nl_analyses (id, case_id, document_id, model, content, refs, dropped_count, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, S(c.body.caseId), typeof c.body.documentId === 'string' ? c.body.documentId : null, S(c.body.model).slice(0, 80), json, JSON.stringify(c.body.refs ?? []), Math.max(0, Number(c.body.dropped) || 0), admin.id, nowIso()])
  } catch (e) { if (isCheckViolation(e)) throw new ApiError(404, 'not_found'); throw e }
  await audit(c, 'analysis:save', S(c.body.caseId), S(c.body.model).slice(0, 80))
  return id
}
const setAnalysisStatus: Handler = async (c) => {
  needAdmin(c)
  const status = S(c.body.status)
  if (!['draft', 'published'].includes(status)) throw new ApiError(400, 'invalid_input')
  const r = await c.db.run('UPDATE nl_analyses SET status = ? WHERE id = ?', [status, S(c.body.id)])
  if (r.changes === 0) throw new ApiError(404, 'not_found')
  await audit(c, `analysis:${status}`, S(c.body.id), null)
  return { ok: true }
}

const storageGet: Handler = async (c) => { needAdmin(c); return c.db.one('SELECT root_folder_id, owner_label, apps_script_status, last_collection_at, last_sync_at, notes FROM nl_storage_config WHERE id = 1') }
const storageSet: Handler = async (c) => {
  needAdmin(c)
  const root = cleanText(c.body.rootFolderId)
  if (root && !DRIVE_ID.test(root)) throw new ApiError(400, 'invalid_input')
  await c.db.run("UPDATE nl_storage_config SET root_folder_id = ?, owner_label = ?, notes = ?, apps_script_status = ?, updated_at = ? WHERE id = 1",
    [root, (cleanText(c.body.ownerLabel) ?? '').slice(0, 120) || null, (cleanText(c.body.notes) ?? '').slice(0, 1000) || null, root ? 'configured' : 'unconfigured', nowIso()])
  await audit(c, 'storage:config', 'storage_config', cleanText(c.body.ownerLabel))
  return { ok: true }
}
const documentsList: Handler = async (c) => { needAdmin(c); return c.db.all('SELECT id, case_title, court, document_type, drive_file_id, created_at FROM nl_documents ORDER BY created_at DESC LIMIT 20') }
const jobsList: Handler = async (c) => { needAdmin(c); return c.db.all('SELECT id, kind, status, attempts, last_error, created_at FROM nl_processing_jobs ORDER BY created_at DESC LIMIT 20') }

export const catalogueHandlers: Record<string, Handler> = {
  'catalogue.published': published,
  'admin.cases': adminCases, 'admin.analyses': adminAnalyses, 'admin.links': adminLinks,
  'admin.upsertCase': upsertCase, 'admin.setCaseStatus': setCaseStatus, 'admin.deleteCase': deleteCase, 'admin.linkCases': linkCases,
  'admin.saveAnalysis': saveAnalysis, 'admin.setAnalysisStatus': setAnalysisStatus,
  'admin.storageGet': storageGet, 'admin.storageSet': storageSet, 'admin.documents': documentsList, 'admin.jobs': jobsList,
}

// ---------------------------------------------------------------- service operations (Apps Script via the shared-secret endpoint, and the Drive bridge)

/** Idempotent: the same content hash, Drive file id, or source-only URL always resolves to the same row. */
export async function serviceUpsertDocument(db: Db, p: Record<string, unknown>) {
  const s = (k: string) => { const v = p[k]; return typeof v === 'string' && v !== '' ? v : null }
  const driveId = s('drive_file_id'), hash = s('content_hash'), url = s('source_url'), folder = s('drive_folder_id'), textId = s('extracted_text_file_id')
  if ((driveId && !DRIVE_ID.test(driveId)) || (folder && !DRIVE_ID.test(folder)) || (textId && !DRIVE_ID.test(textId)) || (hash && !HASH.test(hash)) || (url && !/^https:\/\//.test(url))) throw new ApiError(422, 'rejected', 'invalid identifiers')
  let existing: Record<string, any> | null = null
  if (hash) existing = await db.one('SELECT id FROM nl_documents WHERE content_hash = ?', [hash])
  if (!existing && driveId) existing = await db.one('SELECT id FROM nl_documents WHERE drive_file_id = ?', [driveId])
  if (!existing && url && !driveId) existing = await db.one('SELECT id FROM nl_documents WHERE source_url = ? AND drive_file_id IS NULL', [url])
  const t = nowIso()
  let id: string, created = false
  try {
    if (existing) {
      id = existing.id as string
      await db.run(
        `UPDATE nl_documents SET case_id = COALESCE(?, case_id), drive_file_id = COALESCE(?, drive_file_id), drive_folder_id = COALESCE(?, drive_folder_id),
           text_extraction_status = COALESCE(?, text_extraction_status), extracted_text_file_id = COALESCE(?, extracted_text_file_id),
           ai_processing_status = COALESCE(?, ai_processing_status), availability_status = COALESCE(?, availability_status), updated_at = ? WHERE id = ?`,
        [s('case_id'), driveId, folder, s('text_extraction_status'), textId, s('ai_processing_status'), s('availability_status'), t, id])
    } else {
      id = uuid(); created = true
      await db.run(
        `INSERT INTO nl_documents (id, case_id, court, jurisdiction, bench_district, case_title, case_number, parties, document_type, judgment_date, source_url, drive_file_id, drive_folder_id,
           mime_type, file_size, content_hash, retrieval_date, provenance, text_extraction_status, availability_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, s('case_id'), s('court'), s('jurisdiction'), s('bench_district'), s('case_title'), s('case_number'), s('parties'), s('document_type'), s('judgment_date'), url, driveId, folder,
          s('mime_type'), typeof p.file_size === 'number' ? p.file_size : null, hash, s('retrieval_date') ?? t, s('provenance') ?? 'official', s('text_extraction_status') ?? 'pending', s('availability_status') ?? 'stored', t, t])
    }
  } catch (e) { if (isCheckViolation(e) || isUniqueViolation(e)) throw new ApiError(422, 'rejected', 'document rejected'); throw e }
  await db.run('UPDATE nl_storage_config SET last_sync_at = ? WHERE id = 1', [t])
  return { id, created, duplicate_of: created ? null : id }
}

export async function serviceRecordJob(db: Db, p: Record<string, unknown>) {
  const kind = S(p.kind), status = S(p.status), err = typeof p.error === 'string' ? p.error.slice(0, 1000) : null
  const t = nowIso()
  if (typeof p.jobId === 'string') {
    const r = await db.run('UPDATE nl_processing_jobs SET status = ?, last_error = ?, checkpoint = COALESCE(?, checkpoint), attempts = attempts + ?, updated_at = ? WHERE id = ?',
      [status, err, p.checkpoint ? JSON.stringify(p.checkpoint) : null, status === 'failed' ? 1 : 0, t, p.jobId])
    if (r.changes > 0) return p.jobId
  }
  const id = uuid()
  try {
    await db.run('INSERT INTO nl_processing_jobs (id, kind, status, document_id, last_error, checkpoint, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, kind, status, typeof p.documentId === 'string' ? p.documentId : null, err, p.checkpoint ? JSON.stringify(p.checkpoint) : null, status === 'failed' ? 1 : 0, t, t])
  } catch (e) { if (isCheckViolation(e)) throw new ApiError(422, 'rejected', 'job rejected'); throw e }
  return id
}

export async function serviceSetStatus(db: Db, p: Record<string, unknown>) {
  const status = S(p.status)
  if (!['unconfigured', 'configured', 'authorised', 'error'].includes(status)) throw new ApiError(422, 'rejected', 'bad status')
  const t = nowIso()
  await db.run('UPDATE nl_storage_config SET apps_script_status = ?, last_collection_at = CASE WHEN ? = 1 THEN ? ELSE last_collection_at END, updated_at = ? WHERE id = 1', [status, p.collection === true ? 1 : 0, t, t])
}
