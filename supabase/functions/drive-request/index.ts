// ADMIN-only bridge from the website to the Google Apps Script web app that owns the Drive repository.
//   ping            check that Apps Script is reachable and authorised
//   init_folders    create the NyayaLens folder tree (idempotent: existing folders are reused)
//   store_from_url  download a permitted public document into Drive, de-duplicate by hash, record it in the catalogue
//   extract_text    ask Apps Script to OCR/extract text for a stored document
// Required secrets: APPS_SCRIPT_URL (the deployed web app URL) and APPS_SCRIPT_SHARED_SECRET. Neither reaches the browser.
import { handle, json, readJson, requireAdmin, serviceClient, env, HttpError } from '../_shared/supa.ts'
import { DEFAULT_ALLOWLIST, UrlRejected, checkFetchUrl } from '../_shared/urlguard.ts'

declare const Deno: { serve(h: (req: Request) => Promise<Response>): void }

Deno.serve(handle(async (req) => {
  await requireAdmin(req)
  const body = await readJson(req, 20_000)
  const action = typeof body.action === 'string' ? body.action : ''
  const appUrl = env('APPS_SCRIPT_URL'), secret = env('APPS_SCRIPT_SHARED_SECRET')
  if (!appUrl || !secret || !/^https:\/\/script\.google\.com\//.test(appUrl)) throw new HttpError(503, 'not_configured', 'Google Drive automation is not configured. Follow docs/SETUP.md, section "Google Drive and Apps Script".')
  if (!['ping', 'init_folders', 'store_from_url', 'extract_text'].includes(action)) throw new HttpError(400, 'bad_request', 'Unknown action')

  const payload: Record<string, unknown> = { secret, action }
  if (action === 'store_from_url') {
    const url = typeof body.url === 'string' ? body.url : ''
    try { checkFetchUrl(url, env('FETCH_ALLOWLIST')?.split(',').map((s) => s.trim()) ?? DEFAULT_ALLOWLIST) } catch (e) { throw new HttpError(422, 'source_rejected', e instanceof UrlRejected ? e.message : 'Rejected URL') }
    Object.assign(payload, { url, court: body.court, caseNumber: body.caseNumber, caseTitle: body.caseTitle, judgmentDate: body.judgmentDate, documentType: body.documentType, region: body.region })
  }
  if (action === 'extract_text') { payload.driveFileId = body.driveFileId; payload.returnText = body.returnText === true }

  let result: Record<string, unknown>
  try {
    const res = await fetch(appUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), redirect: 'follow' })
    result = await res.json()
  } catch { throw new HttpError(502, 'apps_script_unreachable', 'The Apps Script web app could not be reached or returned an unexpected answer. Check the deployment and its authorisation.') }

  if (result.ok !== true) return json(req, { ok: false, error: String(result.error ?? 'apps_script_error').slice(0, 300), retryable: result.retryable === true }, 200)

  // Record stored documents in the catalogue (idempotent), so a retry never creates a second row.
  if (action === 'store_from_url' && result.file) {
    const f = result.file as Record<string, unknown>
    const meta = { case_id: body.caseId ?? null, court: body.court ?? null, case_number: body.caseNumber ?? null, case_title: body.caseTitle ?? null, judgment_date: body.judgmentDate || null,
      document_type: body.documentType ?? null, source_url: body.url, drive_file_id: f.driveFileId, drive_folder_id: f.driveFolderId, mime_type: f.mimeType, file_size: f.fileSize, content_hash: f.contentHash, provenance: 'official' }
    const { data, error } = await serviceClient().rpc('service_upsert_document', { p: meta })
    if (error) return json(req, { ok: false, error: `Stored in Drive but the catalogue update failed: ${error.message.slice(0, 160)}`, retryable: true })
    return json(req, { ok: true, document: data, driveFileId: f.driveFileId, duplicate: (data as { created?: boolean }).created === false })
  }
  return json(req, { ok: true, result: { ...result, secret: undefined } })
}))
