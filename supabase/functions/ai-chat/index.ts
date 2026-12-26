// The NyayaLens AI window backend. DeepSeek is called here, never from the browser: the API key is a Supabase secret.
//   action "chat"      public research assistant over the curated catalogue context the page sends (signed-in users)
//   action "identify"  ADMIN: identify candidate cases from a name / number / URL / pasted text and check fields against the source text
//   action "draft"     ADMIN: draft a case record from a chosen candidate and source text; the draft is normalised and left unverified
//   action "analyze"   ADMIN: evaluate a judgment text; paragraph references that do not exist in the text are dropped
// Required secret: DEEPSEEK_API_KEY. Optional: FETCH_ALLOWLIST (comma-separated hosts), ALLOWED_ORIGIN.
import { handle, json, readJson, requireUser, requireAdmin, env, HttpError } from '../_shared/supa.ts'
import { deepseek, deepseekJson } from '../_shared/deepseek.ts'
import { DEFAULT_ALLOWLIST, UrlRejected, fetchPublicSource } from '../_shared/urlguard.ts'
import { verifyCandidate, validateObservations } from '../_shared/verify.ts'
import { ANALYZE_SYSTEM, CHAT_SYSTEM, DRAFT_SYSTEM, IDENTIFY_SYSTEM, localCaseProblems, normalizeCaseRecord, type RegionId } from '../_shared/ingest.ts'

declare const Deno: { serve(h: (req: Request) => Promise<Response>): void }

const MAX_SOURCE_CHARS = 90_000
const apiKey = () => env('DEEPSEEK_API_KEY') ?? ''
const allowlist = () => (env('FETCH_ALLOWLIST')?.split(',').map((s) => s.trim()).filter(Boolean)) ?? DEFAULT_ALLOWLIST
const region = (v: unknown): RegionId => (v === 'US-CA' ? 'US-CA' : 'IN-MH')
const strArr = (v: unknown, max = 200) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 120).slice(0, max) : [])

async function sourceFrom(body: Record<string, unknown>) {
  const url = typeof body.url === 'string' ? body.url.trim() : ''
  const pasted = typeof body.pastedText === 'string' ? body.pastedText : ''
  if (pasted.trim().length > 200) return { url, text: pasted.slice(0, MAX_SOURCE_CHARS), kind: 'pasted' as const, note: 'Text pasted by the administrator', truncated: pasted.length > MAX_SOURCE_CHARS }
  if (!url) return { url: '', text: null, kind: 'none' as const, note: 'No source text', truncated: false }
  try {
    const f = await fetchPublicSource(url, { allowlist: allowlist() })
    if (f.text === null) return { url, text: null, kind: f.kind, note: f.kind === 'pdf' ? 'The source is a PDF. Store it in Drive for text extraction, or paste the text.' : 'The source is not a text page.', truncated: false }
    return { url, text: f.text.slice(0, MAX_SOURCE_CHARS), kind: f.kind, note: f.truncated || f.text.length > MAX_SOURCE_CHARS ? 'Source text was truncated for analysis.' : 'Fetched from the source', truncated: f.truncated || f.text.length > MAX_SOURCE_CHARS }
  } catch (e) {
    if (e instanceof UrlRejected) throw new HttpError(422, 'source_unavailable', e.message)
    throw e
  }
}

Deno.serve(handle(async (req) => {
  const body = await readJson(req)
  const action = typeof body.action === 'string' ? body.action : ''

  // ---------------------------------------------------------------- public research chat
  if (action === 'chat') {
    const { userClient } = await requireUser(req)
    const { error } = await userClient.rpc('check_ai_rate')
    if (error) throw new HttpError(429, error.message.includes('rate_limited') ? 'rate_limited' : 'not_allowed', error.message.includes('rate_limited') ? 'You have reached the hourly AI limit. Try again later.' : 'Not allowed')
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 800) : ''
    if (question.length < 3) throw new HttpError(400, 'bad_request', 'Ask a question')
    const ctx = JSON.stringify(Array.isArray(body.context) ? body.context.slice(0, 40) : []).slice(0, 60_000)
    const answer = await deepseek({ apiKey: apiKey(), system: CHAT_SYSTEM, user: `CATALOGUE CONTEXT:\n${ctx}\n\nQUESTION: ${question}`, maxTokens: 700, temperature: 0.2 })
    return json(req, { answer, model: 'deepseek-chat' })
  }

  // ---------------------------------------------------------------- administrator tools
  const { userClient } = await requireAdmin(req)
  const rate = await userClient.rpc('check_ai_rate')
  if (rate.error) throw new HttpError(429, 'rate_limited', 'AI rate limit reached. Try again later.')

  if (action === 'identify') {
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 800) : ''
    const src = await sourceFrom(body)
    if (!query && !src.text) throw new HttpError(400, 'bad_request', 'Give a case name, number, URL or pasted text')
    const out = await deepseekJson({ apiKey: apiKey(), system: IDENTIFY_SYSTEM, user: `REGION HINT: ${region(body.region)}\nCURATOR INSTRUCTION: ${query || '(none)'}\nSOURCE URL: ${src.url || '(none)'}\nSOURCE TEXT:\n${src.text ?? '(empty)'}`, maxTokens: 1800 }) as { candidates?: Record<string, unknown>[]; questions?: string[] }
    const candidates = (out.candidates ?? []).slice(0, 3).map((c) => ({ ...c, verification: verifyCandidate(c, src.text) }))
    return json(req, {
      candidates, questions: (out.questions ?? []).slice(0, 4),
      source: { url: src.url, kind: src.kind, note: src.note, hasText: !!src.text, truncated: src.truncated },
      warning: src.text ? null : 'No source text was available, so nothing could be checked against a document. Any details are from the model\'s memory and are UNVERIFIED. Supply an official URL or paste the text.',
    })
  }

  if (action === 'draft') {
    const candidate = (body.candidate ?? {}) as Record<string, unknown>
    const rg = region(body.region)
    const src = await sourceFrom(body)
    const ver = verifyCandidate(candidate, src.text)
    const known = strArr(body.knownCourtIds), knownProv = strArr(body.knownProvisionIds)
    const raw = await deepseekJson({ apiKey: apiKey(), system: DRAFT_SYSTEM, user: `REGION: ${rg}\nKNOWN_COURT_IDS: ${JSON.stringify(known)}\nKNOWN_PROVISION_IDS: ${JSON.stringify(knownProv)}\nCANDIDATE: ${JSON.stringify(candidate).slice(0, 4000)}\nSOURCE TEXT:\n${src.text ?? '(empty)'}`, maxTokens: 3500 })
    let host = ''
    try { host = new URL(src.url).hostname } catch { /* no source url */ }
    const { record, issues } = normalizeCaseRecord(raw, { region: rg, knownCourtIds: known, knownProvisionIds: knownProv, sourceUrl: /^https:\/\//.test(src.url) ? src.url : '', sourceLabel: `Source document: ${String(candidate.title ?? 'case').slice(0, 120)}`, sourcePublisher: host || 'Source', verifiedFields: ver.verified, unverifiedFields: ver.unverified, today: new Date().toISOString().slice(0, 10) })
    return json(req, { record, issues: [...issues, ...localCaseProblems(record as unknown as Record<string, unknown>)], verification: ver, source: { url: src.url, kind: src.kind, note: src.note } })
  }

  if (action === 'analyze') {
    let text = typeof body.text === 'string' ? body.text : ''
    if (!text.trim()) text = (await sourceFrom(body)).text ?? ''
    if (text.trim().length < 500) throw new HttpError(400, 'bad_request', 'Provide the judgment text (at least 500 characters). Analysis is never run without the document text.')
    const slice = text.slice(0, MAX_SOURCE_CHARS)
    const raw = await deepseekJson({ apiKey: apiKey(), system: ANALYZE_SYSTEM, user: `JUDGMENT: ${String(body.label ?? 'unnamed').slice(0, 200)}\nREGION: ${region(body.region)}\nJUDGMENT TEXT:\n${slice}`, maxTokens: 4000, temperature: 0.1 })
    const v = validateObservations(raw, slice)
    return json(req, { ...v, model: 'deepseek-chat', usedChars: slice.length, truncated: text.length > slice.length })
  }

  throw new HttpError(400, 'bad_request', 'Unknown action')
}))
