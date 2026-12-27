// NyayaLens API (Cloudflare Worker). The browser never sees the Turso token, the Google client secret, the Turnstile secret or the DeepSeek key.
//   GET  /health
//   GET  /auth/google/start, /auth/google/callback     Google sign-in (the only provider)
//   POST /api/<method>                                  JSON in, JSON out; Authorization: Bearer <session token>
//   POST /sync                                          Apps Script metadata sync, authenticated by a shared secret header
import { MAX_UPLOAD_BYTES, aiHandlers } from './ai.ts'
import { authExchange, authLogout, googleCallback, googleStart, sessionUser } from './auth.ts'
import { catalogueHandlers, serviceRecordJob, serviceSetStatus, serviceUpsertDocument } from './catalogue.ts'
import { communityHandlers } from './community.ts'
import { DbError, isCheckViolation, tursoDb, type Db } from './db.ts'
import { ApiError, safeEqual, type Ctx, type Env } from './util.ts'

const handlers: Record<string, (c: Ctx) => Promise<unknown>> = {
  ...communityHandlers, ...catalogueHandlers, ...aiHandlers,
  'auth.exchange': authExchange,
}
const MAX_BODY = 400_000
// drive.upload carries a PDF as base64 (4/3 of the file size) plus a little metadata; only administrators get this limit.
const MAX_UPLOAD_BODY = Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 20_000

function allowedOrigins(env: Env): string[] {
  const list = [...(env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)]
  try { list.push(new URL(env.APP_URL).origin) } catch { /* APP_URL not set */ }
  return list
}

function corsHeaders(env: Env, req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? ''
  const h: Record<string, string> = { Vary: 'Origin' }
  if (origin && allowedOrigins(env).includes(origin)) {
    h['Access-Control-Allow-Origin'] = origin
    h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
    h['Access-Control-Allow-Methods'] = 'POST, GET, OPTIONS'
    h['Access-Control-Max-Age'] = '600'
  }
  return h
}

const json = (status: number, data: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } })

async function readBody(req: Request, limit = MAX_BODY): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get('Content-Length') ?? 0)
  if (declared > limit) throw new ApiError(413, 'bad_request', 'Request too large')
  const text = await req.text()
  if (text.length > limit) throw new ApiError(413, 'bad_request', 'Request too large')
  if (!text) return {}
  try { const j = JSON.parse(text); if (typeof j === 'object' && j !== null && !Array.isArray(j)) return j as Record<string, unknown> } catch { /* fall through */ }
  throw new ApiError(400, 'bad_request', 'Invalid JSON')
}

export async function handleRequest(req: Request, env: Env, db: Db): Promise<Response> {
  const url = new URL(req.url)
  const cors = corsHeaders(env, req)
  try {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (url.pathname === '/health') return json(200, { ok: true, service: 'nyayalens-api' }, cors)
    if (req.method === 'GET' && url.pathname === '/auth/google/start') return await googleStart(env, url)
    if (req.method === 'GET' && url.pathname === '/auth/google/callback') return await googleCallback(db, env, url)

    if (req.method === 'POST' && url.pathname === '/sync') {
      const expected = env.APPS_SCRIPT_SHARED_SECRET
      if (!expected || expected.length < 24) throw new ApiError(503, 'not_configured', 'Drive sync is not configured')
      if (!safeEqual(req.headers.get('x-nyayalens-secret') ?? '', expected)) throw new ApiError(401, 'unauthorised', 'Unauthorised')
      const body = await readBody(req)
      const p = (body.payload ?? {}) as Record<string, unknown>
      if (body.action === 'upsert_document') return json(200, { ok: true, ...(await serviceUpsertDocument(db, p)) })
      if (body.action === 'record_job') return json(200, { ok: true, jobId: await serviceRecordJob(db, p) })
      if (body.action === 'set_status') { await serviceSetStatus(db, p); return json(200, { ok: true }) }
      throw new ApiError(400, 'bad_request', 'Unknown action')
    }

    const m = /^\/api\/([a-zA-Z.]+)$/.exec(url.pathname)
    if (req.method === 'POST' && m) {
      const method = m[1]
      const bearer = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1] ?? ''
      const user = await sessionUser(db, bearer)
      const isUpload = method === 'drive.upload'
      if (isUpload && !(user && user.account_status === 'active' && user.role === 'admin')) throw new ApiError(user ? 403 : 401, user ? 'not_allowed' : 'not_authenticated')
      const body = await readBody(req, isUpload ? MAX_UPLOAD_BODY : MAX_BODY)
      const ctx: Ctx = { db, env, user, ip: req.headers.get('CF-Connecting-IP') ?? '', body }
      if (method === 'auth.logout') return json(200, await authLogout(ctx, bearer), cors)
      const h = handlers[method]
      if (!h) throw new ApiError(404, 'not_found', 'Unknown method')
      const out = await h(ctx)
      return json(200, { data: out === undefined ? null : out }, cors)
    }
    return json(404, { error: 'not_found' }, cors)
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: e.code, message: e.message }, cors)
    if (e instanceof DbError || isCheckViolation(e)) { console.error('db error', e instanceof Error ? e.message : e); return json(400, { error: 'invalid_input', message: 'invalid_input' }, cors) }
    console.error('unhandled', e instanceof Error ? e.message : e)
    return json(500, { error: 'server_error', message: 'Something went wrong. Please try again.' }, cors)
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (!env.DB_URL || !env.DB_TOKEN) return json(503, { error: 'not_configured', message: 'The database is not configured' })
    return handleRequest(req, env, tursoDb(env.DB_URL, env.DB_TOKEN))
  },
}
