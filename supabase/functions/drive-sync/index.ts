// Receives metadata from the Google Apps Script automation and records it in the document catalogue.
// NOT called from the website. Authenticated with a shared secret (APPS_SCRIPT_SHARED_SECRET), not a user JWT:
// deploy with verify_jwt = false (see supabase/config.toml). The service-role key stays inside Supabase; Apps Script never holds it.
// Every operation is idempotent (the database resolves duplicates by content hash, Drive file ID or source URL).
import { handle, json, readJson, safeEqual, serviceClient, env, HttpError } from '../_shared/supa.ts'

declare const Deno: { serve(h: (req: Request) => Promise<Response>): void }

Deno.serve(handle(async (req) => {
  const expected = env('APPS_SCRIPT_SHARED_SECRET')
  if (!expected || expected.length < 24) throw new HttpError(503, 'not_configured', 'Drive sync is not configured')
  const given = req.headers.get('x-nyayalens-secret') ?? ''
  if (!safeEqual(given, expected)) throw new HttpError(401, 'unauthorised', 'Unauthorised')

  const body = await readJson(req, 100_000)
  const svc = serviceClient()
  const action = body.action
  const p = (body.payload ?? {}) as Record<string, unknown>

  if (action === 'upsert_document') {
    const { data, error } = await svc.rpc('service_upsert_document', { p })
    if (error) throw new HttpError(422, 'rejected', error.message.slice(0, 200))
    return json(req, { ok: true, ...(data as object) })
  }
  if (action === 'record_job') {
    const { data, error } = await svc.rpc('service_record_job', { p_kind: p.kind, p_status: p.status, p_document_id: p.documentId ?? null, p_error: p.error ?? null, p_checkpoint: p.checkpoint ?? null, p_job_id: p.jobId ?? null })
    if (error) throw new HttpError(422, 'rejected', error.message.slice(0, 200))
    return json(req, { ok: true, jobId: data })
  }
  if (action === 'set_status') {
    const { error } = await svc.rpc('service_set_storage_status', { p_apps_script_status: p.status, p_collection: p.collection === true })
    if (error) throw new HttpError(422, 'rejected', error.message.slice(0, 200))
    return json(req, { ok: true })
  }
  throw new HttpError(400, 'bad_request', 'Unknown action')
}))
