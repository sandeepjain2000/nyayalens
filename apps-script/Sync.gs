/**
 * Metadata synchronisation to the NyayaLens database. Apps Script never holds a database token: it calls the Worker's /sync endpoint with a shared secret,
 * and the Worker (which alone holds the Turso token) validates and applies the change. Operations are idempotent:
 * the database resolves duplicates by content hash, Drive file id or source URL, so a retry never creates a second row.
 */

function syncCall_(action, payload) {
  var res = UrlFetchApp.fetch(requireProp_('SYNC_URL'), {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-nyayalens-secret': requireProp_('SHARED_SECRET') },
    payload: JSON.stringify({ action: action, payload: payload })
  });
  var code = res.getResponseCode();
  var body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) { /* not JSON */ }
  if (code >= 200 && code < 300 && body.ok) return body;
  throw new Error('sync_' + action + '_failed_' + code + ': ' + String(body.message || body.error || res.getContentText()).slice(0, 160));
}

/** Retries transient failures with a short back-off. Throws on the final failure; the caller records the job as failed. */
function syncWithRetry_(action, payload) {
  var lastErr;
  for (var i = 0; i < 3; i++) {
    try { return syncCall_(action, payload); } catch (e) { lastErr = e; Utilities.sleep(800 * Math.pow(2, i)); }
  }
  throw lastErr;
}

function recordJob_(kind, status, extra) {
  extra = extra || {};
  try { return syncWithRetry_('record_job', { kind: kind, status: status, documentId: extra.documentId || null, error: extra.error || null, checkpoint: extra.checkpoint || null, jobId: extra.jobId || null }); }
  catch (e) { console.error('Could not record job: ' + e); return null; }
}

function setStatus_(status, collection) {
  try { syncWithRetry_('set_status', { status: status, collection: !!collection }); } catch (e) { console.error('Could not set status: ' + e); }
}

function upsertDocument_(fields) { return syncWithRetry_('upsert_document', fields); }
