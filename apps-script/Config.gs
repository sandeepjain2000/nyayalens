/**
 * NyayaLens Apps Script: configuration.
 *
 * Nothing secret is written in this file. Secrets live in Project Settings > Script properties:
 *   SHARED_SECRET        random string (24+ chars). The same value is the Worker secret APPS_SCRIPT_SHARED_SECRET.
 *   SYNC_URL             https://nyayalens-api.<your-subdomain>.workers.dev/sync
 *   ROOT_FOLDER_ID       (set by setupFolders(); do not edit by hand unless migrating)
 *   FOLDER_MAP           (JSON, maintained by Drive.gs)
 *   OCR_LANGUAGE         optional, default "en"
 * The script runs as the Google account that deploys it. That account owns the Drive files.
 * Script properties can be read by anyone who can edit this Apps Script project, so keep the project private.
 */

var NL = {
  ROOT_NAME: 'NyayaLens',
  MAX_FILE_BYTES: 40 * 1024 * 1024,   // refuse anything larger (UrlFetch response limit is 50 MB)
  UPLOAD_MAX_BYTES: 15 * 1024 * 1024, // manual uploads; keep in step with MAX_UPLOAD_BYTES in the Worker (worker/src/ai.ts)
  OCR_MAX_BYTES: 10 * 1024 * 1024,    // Google Docs conversion limit for OCR
  BATCH_SECONDS: 270,                 // stop a batch before the 6 minute execution limit
  FETCH_PAUSE_MS: 1500,               // politeness delay between requests to a source
  USER_AGENT: 'NyayaLens-Archiver/1.0 (research; contact: see project README)'
};

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, v); }

function requireProp_(k) {
  var v = prop_(k);
  if (!v) throw new Error('Missing script property ' + k + '. See docs/SETUP.md.');
  return v;
}

/** Constant-time string comparison. */
function safeEqual_(a, b) {
  a = String(a || ''); b = String(b || '');
  var d = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

/** Only hosts of public courts and legal-information sites may be fetched. Keep in step with DEFAULT_ALLOWLIST / FETCH_ALLOWLIST in the Worker. */
var ALLOWED_HOSTS = [
  'indiankanoon.org', 'sci.gov.in', 'ecourts.gov.in', 'bombayhighcourt.nic.in', 'indiacode.nic.in', 'livelaw.in',
  'supremecourt.gov', 'courts.ca.gov', 'leginfo.legislature.ca.gov', 'courtlistener.com', 'justia.com', 'law.cornell.edu',
  'govinfo.gov', 'uscourts.gov', 'congress.gov'
];

function hostAllowed_(url) {
  var m = /^https:\/\/([^\/:?#@]+)(?:[\/?#]|$)/i.exec(String(url || ''));
  if (!m) return false;
  var h = m[1].toLowerCase();
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.indexOf('[') >= 0) return false;
  return ALLOWED_HOSTS.some(function (a) { return h === a || h.slice(-(a.length + 1)) === '.' + a; });
}
