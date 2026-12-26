/** Downloading a permitted public document into Drive, with hash-based duplicate detection. */

function sha256Hex_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

/** Finds an existing file with the same content hash (stored as an appProperty when the file was saved). */
function findByHash_(hash) {
  var res = Drive.Files.list({ q: "appProperties has { key='sha256' and value='" + hash + "' } and trashed=false", fields: 'files(id,name,parents,mimeType,size)', pageSize: 1 });
  return res.files && res.files.length ? res.files[0] : null;
}

function safeName_(s) {
  return String(s || 'document').replace(/[^A-Za-z0-9._ -]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 90) || 'document';
}

function extFor_(mime, url) {
  if (/pdf/i.test(mime)) return '.pdf';
  if (/html/i.test(mime)) return '.html';
  if (/plain/i.test(mime)) return '.txt';
  var m = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(url); return m ? '.' + m[1].toLowerCase() : '';
}

/**
 * Stores one document. Returns { ok, file: {...}, duplicate }.
 * Refuses non-allow-listed hosts, non-https URLs, redirects to other hosts and oversized files. It never tries to get past a login,
 * a CAPTCHA or an access restriction: a non-200 answer is reported as an error and the administrator can upload the file by hand.
 */
function storeFromUrl_(req) {
  var url = String(req.url || '');
  if (!hostAllowed_(url)) return { ok: false, error: 'host_not_allowed', retryable: false };
  Utilities.sleep(NL.FETCH_PAUSE_MS);

  var res, hops = 0, cur = url;
  while (true) {
    res = UrlFetchApp.fetch(cur, { muteHttpExceptions: true, followRedirects: false, headers: { 'User-Agent': NL.USER_AGENT } });
    var code = res.getResponseCode();
    if (code >= 300 && code < 400 && hops < 4) {
      var loc = res.getHeaders()['Location'] || res.getHeaders()['location'];
      if (!loc || !hostAllowed_(loc)) return { ok: false, error: 'redirect_not_allowed', retryable: false };
      cur = loc; hops++; continue;
    }
    break;
  }
  var status = res.getResponseCode();
  if (status === 401 || status === 403 || status === 429) return { ok: false, error: 'source_refused_' + status + ' (access restricted or rate limited; upload by hand or retry later)', retryable: status === 429 };
  if (status !== 200) return { ok: false, error: 'source_http_' + status, retryable: status >= 500 };

  var blob = res.getBlob();
  var bytes = blob.getBytes();
  if (bytes.length > NL.MAX_FILE_BYTES) return { ok: false, error: 'file_too_large', retryable: false };
  if (bytes.length < 200) return { ok: false, error: 'empty_or_tiny_response', retryable: true };

  var hash = sha256Hex_(bytes);
  var dup = findByHash_(hash);
  if (dup) return { ok: true, duplicate: true, file: { driveFileId: dup.id, driveFolderId: (dup.parents || [])[0] || null, mimeType: dup.mimeType, fileSize: Number(dup.size || bytes.length), contentHash: hash } };

  var folder = DriveApp.getFolderById(folderId_(destinationPath_(req.region, req.court, req.documentType)));
  var mime = blob.getContentType() || 'application/octet-stream';
  var name = safeName_([req.caseTitle, req.caseNumber, req.judgmentDate].filter(Boolean).join(' - ') || cur) + extFor_(mime, cur);
  var file = folder.createFile(blob.setName(name));
  // appProperties are private to this script's OAuth client and searchable; they hold the duplicate-detection hash and provenance.
  Drive.Files.update({ appProperties: { sha256: hash, sourceUrl: url.slice(0, 120), retrievedAt: new Date().toISOString() } }, file.getId());
  return { ok: true, duplicate: false, file: { driveFileId: file.getId(), driveFolderId: folder.getId(), mimeType: mime, fileSize: bytes.length, contentHash: hash } };
}
