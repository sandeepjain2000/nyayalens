/**
 * Web app entry point. Called ONLY by the API Worker (method drive.request) (which an administrator triggers from the site).
 * Apps Script web apps cannot read request headers, so the shared secret travels in the JSON body over HTTPS and is compared in
 * constant time. Without the secret every action is refused. Deploy: Deploy > New deployment > Web app,
 * Execute as: Me, Who has access: Anyone (the secret is the gate). Redeploy as a NEW VERSION after any code change.
 */

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet() { return json_({ ok: false, error: 'POST only' }); }

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { return json_({ ok: false, error: 'bad_json' }); }
  var secret = prop_('SHARED_SECRET');
  if (!secret || secret.length < 24 || !safeEqual_(req.secret, secret)) return json_({ ok: false, error: 'unauthorised' });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ ok: false, error: 'busy', retryable: true });
  try {
    switch (req.action) {
      case 'ping': {
        var p = pingDrive_();
        setStatus_('authorised', false);
        return json_({ ok: true, rootFolderId: p.rootFolderId, rootName: p.rootName, storageUsedBytes: p.storageUsedBytes, storageLimitBytes: p.storageLimitBytes });
      }
      case 'init_folders': {
        var r = setupFolders();
        setStatus_('authorised', false);
        return json_({ ok: true, rootFolderId: r.rootFolderId, folders: r.folders });
      }
      case 'store_from_url': {
        var job = recordJob_('store', 'running', { checkpoint: { url: String(req.url).slice(0, 200) } });
        var out;
        try { out = storeFromUrl_(req); } catch (err) { out = { ok: false, error: 'exception: ' + String(err).slice(0, 160), retryable: true }; }
        if (job && job.jobId) recordJob_('store', out.ok ? 'done' : 'failed', { jobId: job.jobId, error: out.ok ? null : out.error });
        if (out.ok) setStatus_('authorised', true);
        return json_(out);
      }
      case 'store_upload': {
        var ujob = recordJob_('store', 'running', { checkpoint: { url: String(req.sourceUrl).slice(0, 200), upload: true } });
        var uout;
        try { uout = storeUpload_(req); } catch (err) { uout = { ok: false, error: 'exception: ' + String(err).slice(0, 160), retryable: true }; }
        if (ujob && ujob.jobId) recordJob_('store', uout.ok ? 'done' : 'failed', { jobId: ujob.jobId, error: uout.ok ? null : uout.error });
        if (uout.ok) setStatus_('authorised', true);
        return json_(uout);
      }
      case 'extract_text': {
        var id = String(req.driveFileId || '');
        if (!/^[A-Za-z0-9_-]{10,120}$/.test(id)) return json_({ ok: false, error: 'bad_file_id' });
        var x = extractText_(id, req.returnText === true);
        upsertDocument_({ drive_file_id: id, text_extraction_status: x.status, extracted_text_file_id: x.extractedTextFileId || null });
        recordJob_('extract-text', x.ok ? 'done' : 'failed', { error: x.ok ? null : x.error });
        return json_(x);
      }
      default: return json_({ ok: false, error: 'unknown_action' });
    }
  } catch (err) {
    return json_({ ok: false, error: 'exception: ' + String(err).slice(0, 200), retryable: true });
  } finally { lock.releaseLock(); }
}
