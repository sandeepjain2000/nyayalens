// The AI window backend and the Drive bridge. DeepSeek and Apps Script are called here, never from the browser: their keys are Worker secrets.
//   ai.chat      signed-in users: research assistant over the catalogue context the page sends
//   ai.identify  ADMIN: identify candidate cases and check fields against the source text
//   ai.draft     ADMIN: draft a case record from a chosen candidate and source text; left unverified
//   ai.analyze   ADMIN: evaluate judgment text; paragraph references that do not exist in the text are dropped
//   drive.request ADMIN: ping / init_folders / store_from_url / extract_text through the Apps Script web app
//   drive.upload ADMIN: store a PDF the administrator downloaded by hand (with its public source URL)
import { deepseek, deepseekJson, DeepSeekError } from './shared/deepseek.ts'
import { DEFAULT_ALLOWLIST, UrlRejected, checkFetchUrl, fetchPublicSource } from './shared/urlguard.ts'
import { crossCheckParagraphs, validateObservations, verifyCandidate } from './shared/verify.ts'
import { ANALYZE_SYSTEM, CHAT_SYSTEM, DRAFT_SYSTEM, IDENTIFY_SYSTEM, localCaseProblems, normalizeCaseRecord, type RegionId } from './shared/ingest.ts'
import { serviceUpsertDocument } from './catalogue.ts'
import { ApiError, needAdmin, needUser, rateLimit, type Ctx } from './util.ts'

type Handler = (c: Ctx) => Promise<unknown>
const MAX_SOURCE_CHARS = 90_000
const region = (v: unknown): RegionId => (v === 'US-CA' ? 'US-CA' : 'IN-MH')
const strArr = (v: unknown, max = 200) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 120).slice(0, max) : [])
const allowlist = (c: Ctx) => c.env.FETCH_ALLOWLIST?.split(',').map((s) => s.trim()).filter(Boolean) ?? DEFAULT_ALLOWLIST

async function sourceFrom(c: Ctx) {
  const b = c.body
  const url = typeof b.url === 'string' ? b.url.trim() : ''
  const pasted = typeof b.pastedText === 'string' ? b.pastedText : ''
  if (pasted.trim().length > 200) return { url, text: pasted.slice(0, MAX_SOURCE_CHARS), kind: 'pasted' as const, note: 'Text pasted by the administrator', truncated: pasted.length > MAX_SOURCE_CHARS }
  if (!url) return { url: '', text: null as string | null, kind: 'none' as const, note: 'No source text', truncated: false }
  try {
    const f = await fetchPublicSource(url, { allowlist: allowlist(c) })
    if (f.text === null) return { url, text: null as string | null, kind: f.kind, note: f.kind === 'pdf' ? 'The source is a PDF. Store it in Drive for text extraction, or paste the text.' : 'The source is not a text page.', truncated: false }
    return { url, text: f.text.slice(0, MAX_SOURCE_CHARS) as string | null, kind: f.kind, note: f.truncated || f.text.length > MAX_SOURCE_CHARS ? 'Source text was truncated for analysis.' : 'Fetched from the source', truncated: f.truncated || f.text.length > MAX_SOURCE_CHARS }
  } catch (e) {
    if (e instanceof UrlRejected) throw new ApiError(422, 'source_unavailable', e.message)
    throw e
  }
}

const key = (c: Ctx) => c.env.DEEPSEEK_API_KEY ?? ''
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn() } catch (e) {
    if (e instanceof DeepSeekError) throw new ApiError(e.status === 503 ? 503 : 502, 'ai_unavailable', e.status === 503 ? e.message : 'The AI service did not answer. Try again.')
    throw e
  }
}

const chat: Handler = async (c) => {
  const u = needUser(c)
  await rateLimit(c.db, u.id, 'ai_chat', u.role === 'admin' ? 200 : 30, 3_600_000)
  const question = typeof c.body.question === 'string' ? c.body.question.trim().slice(0, 800) : ''
  if (question.length < 3) throw new ApiError(400, 'bad_request', 'Ask a question')
  const ctx = JSON.stringify(Array.isArray(c.body.context) ? c.body.context.slice(0, 40) : []).slice(0, 60_000)
  const answer = await guard(() => deepseek({ apiKey: key(c), system: CHAT_SYSTEM, user: `CATALOGUE CONTEXT:\n${ctx}\n\nQUESTION: ${question}`, maxTokens: 700, temperature: 0.2 }))
  return { answer, model: 'deepseek-chat' }
}

async function adminAi(c: Ctx) { const u = needAdmin(c); await rateLimit(c.db, u.id, 'ai_chat', 200, 3_600_000) }

const identify: Handler = async (c) => {
  await adminAi(c)
  const query = typeof c.body.query === 'string' ? c.body.query.trim().slice(0, 800) : ''
  const src = await sourceFrom(c)
  if (!query && !src.text) throw new ApiError(400, 'bad_request', 'Give a case name, number, URL or pasted text')
  const out = (await guard(() => deepseekJson({ apiKey: key(c), system: IDENTIFY_SYSTEM, user: `REGION HINT: ${region(c.body.region)}\nCURATOR INSTRUCTION: ${query || '(none)'}\nSOURCE URL: ${src.url || '(none)'}\nSOURCE TEXT:\n${src.text ?? '(empty)'}`, maxTokens: 1800 }))) as { candidates?: Record<string, unknown>[]; questions?: string[] }
  const candidates = (out.candidates ?? []).slice(0, 3).map((x) => ({ ...x, verification: verifyCandidate(x, src.text) }))
  return {
    candidates, questions: (out.questions ?? []).slice(0, 4),
    source: { url: src.url, kind: src.kind, note: src.note, hasText: !!src.text, truncated: src.truncated },
    warning: src.text ? null : "No source text was available, so nothing could be checked against a document. Any details are from the model's memory and are UNVERIFIED. Supply an official URL or paste the text.",
  }
}

const draft: Handler = async (c) => {
  await adminAi(c)
  const candidate = (c.body.candidate ?? {}) as Record<string, unknown>
  const rg = region(c.body.region)
  const src = await sourceFrom(c)
  const ver = verifyCandidate(candidate, src.text)
  const known = strArr(c.body.knownCourtIds), knownProv = strArr(c.body.knownProvisionIds)
  const raw = await guard(() => deepseekJson({ apiKey: key(c), system: DRAFT_SYSTEM, user: `REGION: ${rg}\nKNOWN_COURT_IDS: ${JSON.stringify(known)}\nKNOWN_PROVISION_IDS: ${JSON.stringify(knownProv)}\nCANDIDATE: ${JSON.stringify(candidate).slice(0, 4000)}\nSOURCE TEXT:\n${src.text ?? '(empty)'}`, maxTokens: 3500 }))
  let host = ''
  try { host = new URL(src.url).hostname } catch { /* no source url */ }
  const { record, issues } = normalizeCaseRecord(raw, { region: rg, knownCourtIds: known, knownProvisionIds: knownProv, sourceUrl: /^https:\/\//.test(src.url) ? src.url : '', sourceLabel: `Source document: ${String(candidate.title ?? 'case').slice(0, 120)}`, sourcePublisher: host || 'Source', verifiedFields: ver.verified, unverifiedFields: ver.unverified, today: new Date().toISOString().slice(0, 10) })
  return { record, issues: [...issues, ...localCaseProblems(record as unknown as Record<string, unknown>)], verification: ver, source: { url: src.url, kind: src.kind, note: src.note } }
}

const analyze: Handler = async (c) => {
  await adminAi(c)
  let text = typeof c.body.text === 'string' ? c.body.text : ''
  if (!text.trim()) text = (await sourceFrom(c)).text ?? ''
  if (text.trim().length < 500) throw new ApiError(400, 'bad_request', 'Provide the judgment text (at least 500 characters). Analysis is never run without the document text.')
  const slice = text.slice(0, MAX_SOURCE_CHARS)
  const raw = await guard(() => deepseekJson({ apiKey: key(c), system: ANALYZE_SYSTEM, user: `JUDGMENT: ${String(c.body.label ?? 'unnamed').slice(0, 200)}\nREGION: ${region(c.body.region)}\nJUDGMENT TEXT:\n${slice}`, maxTokens: 4000, temperature: 0.1 }))
  const v = validateObservations(raw, slice)
  // second stage: a cited paragraph is kept only if the quoted passage really sits inside it
  const x = crossCheckParagraphs(v.observations as { kind?: string; paragraph?: { paras?: string } | null; paragraphNote?: string; quote?: string | null }[], slice)
  return { ...v, observations: x.observations, demoted: x.demoted, model: 'deepseek-chat', usedChars: slice.length, truncated: text.length > slice.length }
}

function appsScriptConfig(c: Ctx) {
  const appUrl = c.env.APPS_SCRIPT_URL, secret = c.env.APPS_SCRIPT_SHARED_SECRET
  if (!appUrl || !secret || !/^https:\/\/script\.google\.com\//.test(appUrl)) throw new ApiError(503, 'not_configured', 'Google Drive automation is not configured. Follow docs/SETUP.md, section "Google Drive and Apps Script".')
  return { appUrl, secret }
}

async function postToAppsScript(appUrl: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const res = await fetch(appUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), redirect: 'follow' })
    return (await res.json()) as Record<string, unknown>
  } catch { throw new ApiError(502, 'apps_script_unreachable', 'The Apps Script web app could not be reached or returned an unexpected answer. Check the deployment and its authorisation.') }
}

/** Records a file Apps Script stored (or found already stored) in the document register. */
async function recordStoredFile(c: Ctx, f: Record<string, unknown>, sourceUrl: unknown, provenance: 'official' | 'user-uploaded') {
  const b = c.body
  try {
    const doc = await serviceUpsertDocument(c.db, {
      case_id: b.caseId ?? null, court: b.court ?? null, case_number: b.caseNumber ?? null, case_title: b.caseTitle ?? null, judgment_date: b.judgmentDate || null, document_type: b.documentType ?? null,
      source_url: sourceUrl, drive_file_id: f.driveFileId, drive_folder_id: f.driveFolderId, mime_type: f.mimeType, file_size: f.fileSize, content_hash: f.contentHash, provenance,
    })
    return { ok: true, document: doc, driveFileId: f.driveFileId, duplicate: doc.created === false }
  } catch (e) { return { ok: false, error: `Stored in Drive but the catalogue update failed: ${e instanceof Error ? e.message.slice(0, 160) : 'error'}`, retryable: true } }
}

const failure = (result: Record<string, unknown>) => ({ ok: false, error: String(result.error ?? 'apps_script_error').slice(0, 300), retryable: result.retryable === true })

const driveRequest: Handler = async (c) => {
  needAdmin(c)
  const b = c.body
  const action = typeof b.action === 'string' ? b.action : ''
  const { appUrl, secret } = appsScriptConfig(c)
  if (!['ping', 'init_folders', 'store_from_url', 'extract_text'].includes(action)) throw new ApiError(400, 'bad_request', 'Unknown action')
  const payload: Record<string, unknown> = { secret, action }
  if (action === 'store_from_url') {
    const url = typeof b.url === 'string' ? b.url : ''
    try { checkFetchUrl(url, allowlist(c)) } catch (e) { throw new ApiError(422, 'source_rejected', e instanceof UrlRejected ? e.message : 'Rejected URL') }
    Object.assign(payload, { url, court: b.court, caseNumber: b.caseNumber, caseTitle: b.caseTitle, judgmentDate: b.judgmentDate, documentType: b.documentType, region: b.region })
  }
  if (action === 'extract_text') { payload.driveFileId = b.driveFileId; payload.returnText = b.returnText === true }

  const result = await postToAppsScript(appUrl, payload)
  if (result.ok !== true) return failure(result)
  if (action === 'store_from_url' && result.file) return recordStoredFile(c, result.file as Record<string, unknown>, b.url, 'official')
  return { ok: true, result: { ...result, secret: undefined } }
}

// ---------------------------------------------------------------- manual upload: for sources that refuse automated downloads (for example supremecourt.gov blocks Apps Script)
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
const PDF_B64_PREFIX = 'JVBERi0'   // base64 of "%PDF-"
const B64 = /^[A-Za-z0-9+/]+={0,2}$/

/** ADMIN: stores a PDF the administrator downloaded by hand. The original public source URL is required and recorded with the file. */
const driveUpload: Handler = async (c) => {
  needAdmin(c)
  const b = c.body
  const { appUrl, secret } = appsScriptConfig(c)
  const data = typeof b.fileBase64 === 'string' ? b.fileBase64 : ''
  if (!data || data.length % 4 !== 0 || !B64.test(data)) throw new ApiError(400, 'invalid_input', 'The file could not be read. Choose the PDF again.')
  const bytes = (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
  if (bytes > MAX_UPLOAD_BYTES) throw new ApiError(413, 'file_too_large', 'The file is larger than 15 MB.')
  if (bytes < 200 || !data.startsWith(PDF_B64_PREFIX)) throw new ApiError(400, 'not_a_pdf', 'Only PDF files can be uploaded.')

  const sourceUrl = typeof b.sourceUrl === 'string' ? b.sourceUrl.trim() : ''
  let parsed: URL | null = null
  try { parsed = new URL(sourceUrl) } catch { /* handled below */ }
  if (!parsed || parsed.protocol !== 'https:' || sourceUrl.length > 500) throw new ApiError(400, 'source_url_required', 'Give the https address of the public page or file the document came from.')

  const fileName = typeof b.fileName === 'string' ? b.fileName.slice(0, 120) : ''
  const result = await postToAppsScript(appUrl, {
    secret, action: 'store_upload', fileBase64: data, fileName, sourceUrl,
    court: b.court, caseNumber: b.caseNumber, caseTitle: b.caseTitle, judgmentDate: b.judgmentDate, documentType: b.documentType, region: region(b.region),
  })
  if (result.ok !== true) return failure(result)
  if (!result.file) return { ok: false, error: 'Apps Script did not return the stored file. Check that the latest WebApp.gs and Store.gs are deployed as a new version.', retryable: false }
  return recordStoredFile(c, result.file as Record<string, unknown>, sourceUrl, 'user-uploaded')
}

export const aiHandlers: Record<string, Handler> = { 'ai.chat': chat, 'ai.identify': identify, 'ai.draft': draft, 'ai.analyze': analyze, 'drive.request': driveRequest, 'drive.upload': driveUpload }
