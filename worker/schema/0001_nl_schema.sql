-- NyayaLens schema for SQLite / Turso (libSQL). Every table uses the prefix nl_.
-- Dates are ISO-8601 text (UTC) so they sort correctly as strings. Booleans are 0/1. JSON is stored as text.
-- All writes go through the Cloudflare Worker, which enforces roles, CAPTCHA, rate limits and input rules.
-- The database token never leaves the Worker. SQLite has no row-level security, so the Worker is the only gate.
-- Re-runnable: every statement uses IF NOT EXISTS / INSERT OR IGNORE.

CREATE TABLE IF NOT EXISTS nl_users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,                       -- never returned by any public endpoint
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 3 AND 40 AND display_name NOT GLOB '*[<>@]*'),
  display_name_confirmed INTEGER NOT NULL DEFAULT 0,
  avatar_url TEXT CHECK (avatar_url IS NULL OR avatar_url LIKE 'https://%'),
  show_avatar INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'moderator', 'admin')),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS nl_users_display_name_ci ON nl_users (lower(display_name));

CREATE TABLE IF NOT EXISTS nl_sessions (
  token_hash TEXT PRIMARY KEY,               -- SHA-256 of the bearer token; the token itself is never stored
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nl_sessions_user ON nl_sessions (user_id);

CREATE TABLE IF NOT EXISTS nl_auth_codes (
  code_hash TEXT PRIMARY KEY,                -- one-time code handed to the browser after Google sign-in
  user_id TEXT NOT NULL,
  challenge TEXT NOT NULL,                   -- SHA-256 (hex) of a verifier only the originating browser knows
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nl_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE CHECK (length(slug) BETWEEN 3 AND 60),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 3 AND 80),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 400),
  display_order INTEGER NOT NULL DEFAULT 100,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS nl_discussions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 5 AND 200),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 10 AND 10000),
  category_id INTEGER NOT NULL REFERENCES nl_categories (id),
  region TEXT NOT NULL DEFAULT 'IN-MH' CHECK (region IN ('IN-MH', 'US-CA')),
  judgment_ref TEXT CHECK (length(judgment_ref) <= 120),
  judgment_title TEXT CHECK (length(judgment_title) <= 300),
  court_label TEXT CHECK (length(court_label) <= 120),
  paragraph_ref TEXT CHECK (length(paragraph_ref) <= 60),
  observation_ref TEXT CHECK (length(observation_ref) <= 120),
  provisions TEXT NOT NULL DEFAULT '[]',
  citations TEXT NOT NULL DEFAULT '[]',
  author_id TEXT NOT NULL REFERENCES nl_users (id),
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden', 'locked', 'deleted')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nl_discussions_status_activity ON nl_discussions (status, last_activity_at DESC);
CREATE INDEX IF NOT EXISTS nl_discussions_created ON nl_discussions (created_at DESC);
CREATE INDEX IF NOT EXISTS nl_discussions_category ON nl_discussions (category_id, created_at DESC);
CREATE INDEX IF NOT EXISTS nl_discussions_judgment ON nl_discussions (judgment_ref) WHERE judgment_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS nl_discussions_author ON nl_discussions (author_id);

CREATE TABLE IF NOT EXISTS nl_comments (
  id TEXT PRIMARY KEY,
  discussion_id TEXT NOT NULL REFERENCES nl_discussions (id),
  parent_id TEXT REFERENCES nl_comments (id),
  depth INTEGER NOT NULL DEFAULT 0 CHECK (depth BETWEEN 0 AND 5),
  author_id TEXT NOT NULL REFERENCES nl_users (id),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
  stance TEXT CHECK (stance IN ('support', 'challenge', 'supplement')),
  paragraph_ref TEXT CHECK (length(paragraph_ref) <= 60),
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden', 'removed', 'deleted')),
  edited INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nl_comments_discussion ON nl_comments (discussion_id, created_at);
CREATE INDEX IF NOT EXISTS nl_comments_parent ON nl_comments (parent_id);

CREATE TABLE IF NOT EXISTS nl_reactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES nl_users (id),
  discussion_id TEXT REFERENCES nl_discussions (id),
  comment_id TEXT REFERENCES nl_comments (id),
  kind TEXT NOT NULL CHECK (kind IN ('support', 'like')),
  created_at TEXT NOT NULL,
  CHECK ((discussion_id IS NULL) <> (comment_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS nl_reactions_unique_discussion ON nl_reactions (user_id, discussion_id, kind) WHERE discussion_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS nl_reactions_unique_comment ON nl_reactions (user_id, comment_id, kind) WHERE comment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS nl_notifications (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL REFERENCES nl_users (id),
  actor_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('reply', 'comment', 'reaction')),
  discussion_id TEXT,
  comment_id TEXT,
  message TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nl_notifications_recipient ON nl_notifications (recipient_id, read, created_at DESC);

CREATE TABLE IF NOT EXISTS nl_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES nl_users (id),
  discussion_id TEXT REFERENCES nl_discussions (id),
  comment_id TEXT REFERENCES nl_comments (id),
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'personal-attack', 'misleading-legal-information', 'inappropriate-content', 'other')),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolution_note TEXT CHECK (length(resolution_note) <= 1000),
  resolved_by TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  CHECK ((discussion_id IS NULL) <> (comment_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS nl_reports_one_open_per_target ON nl_reports (reporter_id, coalesce(discussion_id, comment_id)) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS nl_reports_status ON nl_reports (status, created_at DESC);

CREATE TABLE IF NOT EXISTS nl_moderation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  note TEXT CHECK (length(note) <= 1000),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nl_abuse_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  kind TEXT NOT NULL,
  detail TEXT CHECK (length(detail) <= 300),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nl_rate_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nl_rate_lookup ON nl_rate_events (user_id, action, created_at DESC);

CREATE TABLE IF NOT EXISTS nl_captcha_passes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER NOT NULL DEFAULT 5,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nl_captcha_lookup ON nl_captcha_passes (user_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS nl_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- captcha_required: 'true' means create-discussion / create-comment need a server-verified Turnstile pass.
INSERT OR IGNORE INTO nl_settings (key, value) VALUES ('captcha_required', 'true');

-- ---------------------------------------------------------------- curated catalogue

CREATE TABLE IF NOT EXISTS nl_cases (
  id TEXT PRIMARY KEY,
  region TEXT NOT NULL CHECK (region IN ('IN-MH', 'US-CA')),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 3 AND 400),
  record TEXT NOT NULL,                      -- JSON, same shape as the bundled case files
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nl_cases_status_region ON nl_cases (status, region);

CREATE TABLE IF NOT EXISTS nl_case_links (
  id TEXT PRIMARY KEY,
  from_case TEXT NOT NULL REFERENCES nl_cases (id),
  to_case TEXT NOT NULL REFERENCES nl_cases (id),
  relation TEXT NOT NULL CHECK (relation IN ('appeal-from', 'same-matter', 'related')),
  status TEXT NOT NULL CHECK (status IN ('verified', 'suggested', 'admin-confirmed')),
  note TEXT CHECK (length(note) <= 500),
  created_by TEXT,
  created_at TEXT NOT NULL,
  CHECK (from_case <> to_case),
  UNIQUE (from_case, to_case, relation)
);

CREATE TABLE IF NOT EXISTS nl_documents (
  id TEXT PRIMARY KEY,
  case_id TEXT REFERENCES nl_cases (id),
  court TEXT, jurisdiction TEXT, bench_district TEXT, case_title TEXT, case_number TEXT, parties TEXT,
  document_type TEXT CHECK (document_type IN ('final-judgment', 'interim-order', 'procedural-order', 'petition', 'legislation', 'other')),
  judgment_date TEXT,
  source_url TEXT CHECK (source_url IS NULL OR source_url LIKE 'https://%'),
  drive_file_id TEXT,
  drive_folder_id TEXT,
  mime_type TEXT, file_size INTEGER CHECK (file_size IS NULL OR file_size >= 0),
  content_hash TEXT,
  retrieval_date TEXT,
  provenance TEXT NOT NULL DEFAULT 'official' CHECK (provenance IN ('official', 'user-uploaded', 'extracted-text', 'ai-generated')),
  text_extraction_status TEXT NOT NULL DEFAULT 'pending' CHECK (text_extraction_status IN ('pending', 'done', 'failed', 'needs-ocr')),
  extracted_text_file_id TEXT,
  ai_processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (ai_processing_status IN ('pending', 'running', 'done', 'failed')),
  availability_status TEXT NOT NULL DEFAULT 'stored' CHECK (availability_status IN ('stored', 'source-only', 'unavailable')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'verified')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS nl_documents_hash_unique ON nl_documents (content_hash) WHERE content_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS nl_documents_drive_unique ON nl_documents (drive_file_id) WHERE drive_file_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS nl_documents_source_only_unique ON nl_documents (source_url) WHERE source_url IS NOT NULL AND drive_file_id IS NULL;
CREATE INDEX IF NOT EXISTS nl_documents_court ON nl_documents (court);
CREATE INDEX IF NOT EXISTS nl_documents_case_number ON nl_documents (case_number);
CREATE INDEX IF NOT EXISTS nl_documents_date ON nl_documents (judgment_date);
CREATE INDEX IF NOT EXISTS nl_documents_case ON nl_documents (case_id);

CREATE TABLE IF NOT EXISTS nl_analyses (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES nl_cases (id),
  document_id TEXT REFERENCES nl_documents (id),
  model TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  content TEXT NOT NULL,                     -- JSON observations; stored separately from the judgment
  refs TEXT NOT NULL DEFAULT '[]',
  dropped_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nl_analyses_case ON nl_analyses (case_id, created_at DESC);

CREATE TABLE IF NOT EXISTS nl_storage_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  root_folder_id TEXT,
  owner_label TEXT CHECK (length(owner_label) <= 120),   -- a human label, never a credential
  apps_script_status TEXT NOT NULL DEFAULT 'unconfigured' CHECK (apps_script_status IN ('unconfigured', 'configured', 'authorised', 'error')),
  last_collection_at TEXT,
  last_sync_at TEXT,
  notes TEXT CHECK (length(notes) <= 1000),
  updated_at TEXT NOT NULL
);
INSERT OR IGNORE INTO nl_storage_config (id, updated_at) VALUES (1, '1970-01-01T00:00:00.000Z');

CREATE TABLE IF NOT EXISTS nl_processing_jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('collect', 'store', 'extract-text', 'ai-analysis', 'sync')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT CHECK (length(last_error) <= 1000),
  document_id TEXT,
  checkpoint TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nl_jobs_status ON nl_processing_jobs (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS nl_admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  detail TEXT CHECK (length(detail) <= 1000),
  created_at TEXT NOT NULL
);

-- ---------------------------------------------------------------- seed categories

INSERT OR IGNORE INTO nl_categories (slug, name, description, display_order) VALUES
  ('constitutional-interpretation', 'Constitutional Interpretation', 'How constitutional provisions are read and applied.', 10),
  ('supreme-court-judgments', 'Supreme Court Judgments', 'Discussion of Supreme Court decisions.', 20),
  ('bombay-high-court-judgments', 'Bombay High Court Judgments', 'Discussion of decisions of the Bombay High Court and its Benches.', 30),
  ('statutory-interpretation', 'Statutory Interpretation', 'How courts read and apply legislation.', 40),
  ('judicial-precedents', 'Judicial Precedents', 'Which precedents bind, which persuade, and how they were treated.', 50),
  ('contradictory-judgments', 'Contradictory Judgments', 'Apparent conflicts between decisions, argued with reasons.', 60),
  ('ai-analysis-review', 'AI Analysis Review', 'Support, challenge or supplement an AI observation.', 70),
  ('general-legal-discussion', 'General Legal Discussion', 'Other reasoned legal discussion.', 80);
