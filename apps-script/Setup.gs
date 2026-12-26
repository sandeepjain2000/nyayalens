/**
 * One-time and maintenance functions. Run these from the Apps Script editor (they are not exposed on the web).
 *
 *   setup()               creates/confirms the folder tree and prints what still needs configuring
 *   enqueue(urls)         adds permitted source URLs to the collection queue (administrator-chosen, never crawled)
 *   collectBatch()        processes the queue in a time-boxed batch with checkpoints; resumes where it stopped
 *   installTrigger()      runs collectBatch every 6 hours (only needed if you use the queue)
 *   removeTriggers()      removes the triggers
 *   writeSummary()        writes a processing summary text file into Processing-Logs
 *   whoAmI()              shows which Google account this script currently runs as (the storage owner)
 */

function whoAmI() {
  var email = Session.getEffectiveUser().getEmail();
  console.log('This script runs as: ' + (email || '(hidden by account settings)') + '. Files are stored in THAT account\'s Drive.');
  return email;
}

function setup() {
  var missing = ['SHARED_SECRET', 'SYNC_URL'].filter(function (k) { return !prop_(k); });
  var r = setupFolders();
  console.log('Root folder id: ' + r.rootFolderId + ' (' + r.folders + ' folders confirmed). Put this id in the admin page "Document storage".');
  if (missing.length) console.warn('Still missing script properties: ' + missing.join(', ') + '. See docs/SETUP.md.');
  whoAmI();
  return r;
}

function queue_() { try { return JSON.parse(prop_('QUEUE') || '[]'); } catch (e) { return []; } }
function saveQueue_(q) { setProp_('QUEUE', JSON.stringify(q)); }

/** urls: array of {url, court, caseNumber, caseTitle, judgmentDate, documentType, region}. Duplicates (same url) are ignored. */
function enqueue(items) {
  var q = queue_(), seen = {};
  q.forEach(function (i) { seen[i.url] = true; });
  var added = 0;
  (items || []).forEach(function (i) { if (i && i.url && hostAllowed_(i.url) && !seen[i.url]) { q.push(i); seen[i.url] = true; added++; } });
  if (q.length > 200) throw new Error('Queue is capped at 200 items; run collectBatch() first.');
  saveQueue_(q); return { added: added, queued: q.length };
}

function collectBatch() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  var started = Date.now();
  try {
    var q = queue_(), keep = [], done = 0, failed = 0;
    for (var i = 0; i < q.length; i++) {
      if (Date.now() - started > NL.BATCH_SECONDS * 1000) { keep = keep.concat(q.slice(i)); break; }   // checkpoint: resume next run
      var item = q[i], out;
      try { out = storeFromUrl_(item); } catch (e) { out = { ok: false, error: String(e).slice(0, 160), retryable: true }; }
      if (out.ok) {
        done++;
        try {
          upsertDocument_({ case_id: item.caseId || null, court: item.court, case_number: item.caseNumber, case_title: item.caseTitle, judgment_date: item.judgmentDate || null, document_type: item.documentType || null,
            source_url: item.url, drive_file_id: out.file.driveFileId, drive_folder_id: out.file.driveFolderId, mime_type: out.file.mimeType, file_size: out.file.fileSize, content_hash: out.file.contentHash, provenance: 'official' });
        } catch (e) { item.attempts = (item.attempts || 0) + 1; keep.push(item); failed++; recordJob_('sync', 'failed', { error: String(e).slice(0, 160) }); }
      } else {
        item.attempts = (item.attempts || 0) + 1; item.lastError = out.error;
        failed++;
        if (out.retryable && item.attempts < 4) keep.push(item);           // retry in a later batch
        else recordJob_('store', 'failed', { error: item.url.slice(0, 100) + ': ' + out.error });   // give up, visible in the admin page
      }
    }
    saveQueue_(keep);
    setStatus_('authorised', done > 0);
    console.log('Batch finished: ' + done + ' stored, ' + failed + ' failed or deferred, ' + keep.length + ' left in the queue.');
  } finally { lock.releaseLock(); }
}

function installTrigger() { removeTriggers(); ScriptApp.newTrigger('collectBatch').timeBased().everyHours(6).create(); }
function removeTriggers() { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'collectBatch') ScriptApp.deleteTrigger(t); }); }

function writeSummary() {
  var q = queue_();
  var text = ['NyayaLens processing summary', 'Generated: ' + new Date().toISOString(), 'Running as: ' + Session.getEffectiveUser().getEmail(),
    'Queued items: ' + q.length, 'Storage used: ' + DriveApp.getStorageUsed() + ' of ' + DriveApp.getStorageLimit() + ' bytes'].concat(q.slice(0, 50).map(function (i) { return ' - ' + i.url + (i.lastError ? ' (' + i.lastError + ')' : ''); })).join('\n');
  return DriveApp.getFolderById(folderId_('Processing-Logs')).createFile('summary-' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd-HHmm') + '.txt', text, MimeType.PLAIN_TEXT).getId();
}
