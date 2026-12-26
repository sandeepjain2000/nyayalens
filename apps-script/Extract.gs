/**
 * Text extraction. The original file is never modified.
 *  - Text and HTML files: read directly.
 *  - PDFs and images: Google Drive's built-in OCR (convert to a temporary Google Doc, read it, delete it). This also reads embedded
 *    PDF text. Limits: the source file must be <= 10 MB, and Google's OCR is free but best-effort (quality varies on scans, and only
 *    the first ~80 pages convert reliably). Larger or poor scans are marked "needs-ocr" for a different tool; nothing is guessed.
 * The extracted text is saved to Extracted-Text and its file id returned for the catalogue.
 */

function extractText_(driveFileId, returnText) {
  var file = DriveApp.getFileById(driveFileId);
  var mime = file.getMimeType();
  var text = '';

  if (/^text\/plain/.test(mime)) {
    text = file.getBlob().getDataAsString('UTF-8');
  } else if (/^text\/html/.test(mime)) {
    text = file.getBlob().getDataAsString('UTF-8').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>|<\/h\d>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n');
  } else if (/pdf|image\//.test(mime)) {
    if (file.getSize() > NL.OCR_MAX_BYTES) return { ok: false, status: 'needs-ocr', error: 'file_larger_than_ocr_limit', retryable: false };
    var tmp = Drive.Files.create({ name: 'nyayalens-ocr-' + driveFileId, mimeType: 'application/vnd.google-apps.document' }, file.getBlob(), { ocrLanguage: prop_('OCR_LANGUAGE') || 'en', fields: 'id' });
    try { text = DocumentApp.openById(tmp.id).getBody().getText(); } finally { DriveApp.getFileById(tmp.id).setTrashed(true); }
  } else {
    return { ok: false, status: 'failed', error: 'unsupported_type_' + mime, retryable: false };
  }

  text = String(text || '').trim();
  if (text.length < 200) return { ok: false, status: 'needs-ocr', error: 'too_little_text_extracted', retryable: false };

  var out = DriveApp.getFolderById(folderId_('Extracted-Text')).createFile(safeName_(file.getName()).replace(/\.[a-z0-9]+$/i, '') + '.txt', text, MimeType.PLAIN_TEXT);
  Drive.Files.update({ appProperties: { sourceFileId: driveFileId, kind: 'extracted-text' } }, out.getId());
  // returnText lets the site pass the extracted text straight to the AI analysis (capped; the AI function applies its own cap too).
  return { ok: true, status: 'done', extractedTextFileId: out.getId(), characters: text.length, text: returnText ? text.slice(0, 90000) : undefined, truncated: returnText ? text.length > 90000 : undefined };
}
