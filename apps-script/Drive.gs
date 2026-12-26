/** Idempotent Drive folder tree. Folder IDs (not names) are what the rest of the system uses. */

var TREE = {
  'Maharashtra': {
    'Bombay-High-Court': { 'Mumbai': {}, 'Nagpur': {}, 'Aurangabad': {}, 'Other-Benches': {} },
    'District-Courts': {},
    'Supreme-Court': {}
  },
  'California': {
    'State-Courts': { 'Supreme-Court-of-California': {}, 'Courts-of-Appeal': {}, 'Superior-Courts': {} },
    'Federal-Courts': { 'US-Supreme-Court': {}, 'Ninth-Circuit': {}, 'District-Courts': {} }
  },
  'Legislation': { 'Constitution': {}, 'Central-Acts': {}, 'Maharashtra-Acts': {}, 'US-Federal': {}, 'California': {} },
  'Extracted-Text': {},
  'AI-Analysis': {},
  'Processing-Logs': {},
  'Temporary-Processing': {}
};

function folderMap_() { try { return JSON.parse(prop_('FOLDER_MAP') || '{}'); } catch (e) { return {}; } }

/** Finds a child folder by name under a parent, or creates it. If duplicates already exist the oldest is reused, never a new one. */
function getOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  var first = null;
  while (it.hasNext()) { var f = it.next(); if (!first || f.getDateCreated() < first.getDateCreated()) first = f; }
  return first || parent.createFolder(name);
}

/**
 * Creates the whole tree. Safe to run repeatedly. Uses ROOT_FOLDER_ID when set (so the owner can point at an existing folder);
 * otherwise finds or creates "NyayaLens" in My Drive.
 */
function setupFolders() {
  var rootId = prop_('ROOT_FOLDER_ID');
  var root = rootId ? DriveApp.getFolderById(rootId) : getOrCreateFolder_(DriveApp.getRootFolder(), NL.ROOT_NAME);
  setProp_('ROOT_FOLDER_ID', root.getId());
  var map = { '': root.getId() };
  (function walk(node, parent, path) {
    Object.keys(node).forEach(function (name) {
      var f = getOrCreateFolder_(parent, name);
      var p = path ? path + '/' + name : name;
      map[p] = f.getId();
      walk(node[name], f, p);
    });
  })(TREE, root, '');
  setProp_('FOLDER_MAP', JSON.stringify(map));
  return { rootFolderId: root.getId(), folders: Object.keys(map).length - 1 };
}

function folderId_(path) {
  var m = folderMap_();
  if (!m[path]) { setupFolders(); m = folderMap_(); }
  return m[path] || m[''];
}

/** Chooses the destination folder from the region, court text and document type. */
function destinationPath_(region, court, docType) {
  var c = String(court || '').toLowerCase();
  if (docType === 'legislation') return region === 'US-CA' ? 'Legislation/California' : 'Legislation/Central-Acts';
  if (region === 'US-CA') {
    if (/supreme court of california|california supreme/.test(c)) return 'California/State-Courts/Supreme-Court-of-California';
    if (/court of appeal/.test(c)) return 'California/State-Courts/Courts-of-Appeal';
    if (/superior/.test(c)) return 'California/State-Courts/Superior-Courts';
    if (/supreme court of the united states|u\.?s\.? supreme|united states supreme/.test(c)) return 'California/Federal-Courts/US-Supreme-Court';
    if (/ninth circuit|9th cir/.test(c)) return 'California/Federal-Courts/Ninth-Circuit';
    if (/district/.test(c)) return 'California/Federal-Courts/District-Courts';
    return 'California/State-Courts/Courts-of-Appeal';
  }
  if (/supreme court of india|^supreme court$/.test(c)) return 'Maharashtra/Supreme-Court';
  if (/bombay high court|high court/.test(c)) {
    if (/nagpur/.test(c)) return 'Maharashtra/Bombay-High-Court/Nagpur';
    if (/aurangabad|sambhajinagar/.test(c)) return 'Maharashtra/Bombay-High-Court/Aurangabad';
    if (/mumbai|principal/.test(c)) return 'Maharashtra/Bombay-High-Court/Mumbai';
    return 'Maharashtra/Bombay-High-Court/Other-Benches';
  }
  return 'Maharashtra/District-Courts';
}

/** Read/write check used by the admin "Test connection" button. */
function pingDrive_() {
  var root = DriveApp.getFolderById(requireProp_('ROOT_FOLDER_ID'));
  var t = root.createFile('.nyayalens-write-test', 'ok');
  t.setTrashed(true);
  return { rootFolderId: root.getId(), rootName: root.getName(), canWrite: true, storageUsedBytes: DriveApp.getStorageUsed(), storageLimitBytes: DriveApp.getStorageLimit() };
}
