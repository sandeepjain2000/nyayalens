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
  return saveBytes_(blob, bytes, req, url, cur, 'fetched');
}

/**
 * Stores a PDF the administrator downloaded by hand (for sources that refuse automated downloads). Nothing is fetched here:
 * the file arrives as base64 from the Worker, and req.sourceUrl (the public page or file it came from) is kept as provenance.
 */
function storeUpload_(req) {
  var sourceUrl = String(req.sourceUrl || '');
  if (!/^https:\/\/[^\s]+$/i.test(sourceUrl) || sourceUrl.length > 500) return { ok: false, error: 'source_url_required', retryable: false };
  var bytes;
  try { bytes = Utilities.base64Decode(String(req.fileBase64 || '')); } catch (e) { return { ok: false, error: 'bad_file_data', retryable: false }; }
  if (bytes.length < 200) return { ok: false, error: 'empty_or_tiny_file', retryable: false };
  if (bytes.length > NL.UPLOAD_MAX_BYTES) return { ok: false, error: 'file_too_large', retryable: false };
  // "%PDF-" signature: only PDFs are accepted by hand
  if (bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46 || bytes[4] !== 0x2d) return { ok: false, error: 'not_a_pdf', retryable: false };
  var blob = Utilities.newBlob(bytes, 'application/pdf', 'upload.pdf');
  return saveBytes_(blob, bytes, req, sourceUrl, sourceUrl, 'uploaded');
}

/** Saves bytes into the right court folder unless the same content is already stored (SHA-256 match). */
function saveBytes_(blob, bytes, req, sourceUrl, nameFallback, how) {
  var hash = sha256Hex_(bytes);
  var dup = findByHash_(hash);
  if (dup) return { ok: true, duplicate: true, file: { driveFileId: dup.id, driveFolderId: (dup.parents || [])[0] || null, mimeType: dup.mimeType, fileSize: Number(dup.size || bytes.length), contentHash: hash } };

  var folder = DriveApp.getFolderById(folderId_(destinationPath_(req.region, req.court, req.documentType)));
  var mime = blob.getContentType() || 'application/octet-stream';
  var name = safeName_([req.caseTitle, req.caseNumber, req.judgmentDate].filter(Boolean).join(' - ') || String(req.fileName || '').replace(/\.pdf$/i, '') || nameFallback) + extFor_(mime, nameFallback);
  var file = folder.createFile(blob.setName(name));
  // appProperties are private to this script's OAuth client and searchable; they hold the duplicate-detection hash and provenance.
  Drive.Files.update({ appProperties: { sha256: hash, sourceUrl: String(sourceUrl).slice(0, 120), retrievedAt: new Date().toISOString(), how: how } }, file.getId());
  return { ok: true, duplicate: false, file: { driveFileId: file.getId(), driveFolderId: folder.getId(), mimeType: mime, fileSize: bytes.length, contentHash: hash } };
}
