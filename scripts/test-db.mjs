// Runs the Supabase migrations against a real Postgres engine (PGlite, in-process) and tests RLS, RPC rules, CAPTCHA, rate
// limits, moderation and the admin catalogue as anon / user / moderator / admin / service_role.
//
// WHAT THIS IS: a test of the SQL and its access rules on stock Postgres, with Supabase's roles and default privileges
// reproduced (see the shim below). WHAT IT IS NOT: a test against a real Supabase project, Google sign-in or Turnstile.
//   npm run test:db
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const db = new PGlite()

// ---- Supabase shim: roles, auth schema, auth.uid(), broad default privileges (so our REVOKEs are really tested) ----
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`)

const dir = join(root, 'supabase', 'migrations')
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  try { await db.exec(readFileSync(join(dir, f), 'utf8')) } catch (e) { console.error(`MIGRATION FAILED: ${f}\n${e.message}`); process.exit(2) }
}

// ---- tiny test kit ----
let pass = 0, fail = 0
const failures = []
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; failures.push(`${name} ${extra}`); console.log('FAIL', name, extra) } }
async function as(role, uid = null) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? ''])
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}
const q = async (sql, params = []) => (await db.query(sql, params)).rows
const one = async (sql, params = []) => (await q(sql, params))[0]
async function err(name, sql, params, pattern) {
  try { await db.query(sql, params); ok(name, false, '(expected an error, got success)') }
  catch (e) { ok(name, pattern.test(e.message), `(got: ${e.message.split('\n')[0]})`) }
}
async function good(name, sql, params = []) {
  try { const r = await db.query(sql, params); ok(name, true); return r.rows }
  catch (e) { ok(name, false, `(error: ${e.message.split('\n')[0]})`); return [] }
}

// ---- users (created like Supabase does: a row in auth.users fires the profile trigger) ----
const ids = {}
for (const n of ['admin', 'mod', 'u1', 'u2', 'u3', 'unnamed']) {
  await as('postgres')
  ids[n] = (await one("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [`${n}@example.test`, JSON.stringify({ picture: 'https://lh3.example/a.png', name: n })])).id
}
await as('postgres')
ok('profile auto-created for every user', (await one('select count(*)::int c from public.profiles')).c === 6)
await db.query("update public.profiles set role='admin' where id=$1", [ids.admin])            // project owner, via the SQL editor
await db.query("update public.profiles set role='moderator' where id=$1", [ids.mod])
for (const n of ['admin', 'mod', 'u1', 'u2', 'u3']) { await as('authenticated', ids[n]); await db.query('select public.set_display_name($1)', [`Name ${n}`]) }

// ---- identity & profiles ----
await as('postgres')
await db.query('insert into public.profiles (id, display_name) values ($1, $2) on conflict (id) do nothing', [ids.u1, 'dup'])
ok('duplicate profile insert is a no-op (no duplicates)', (await one('select count(*)::int c from public.profiles where id=$1', [ids.u1])).c === 1)
await as('authenticated', ids.u1)
await good('ensure_profile is idempotent', 'select * from public.ensure_profile()')
ok('only one profile after ensure_profile', (await one('select count(*)::int c from public.profiles where id=$1', [ids.u1])).c === 1)
await err('display name rejects markup', 'select public.set_display_name($1)', ['<script>x'], /invalid_display_name/)
await err('display name rejects an email', 'select public.set_display_name($1)', ['me@mail.com'], /invalid_display_name/)
await err('display name must be unique (case-insensitive)', 'select public.set_display_name($1)', ['NAME U2'], /display_name_taken/)
await as('anon')
await err('anon cannot read the profiles table', 'select * from public.profiles', [], /permission denied/)
const cols = (await q("select column_name from information_schema.columns where table_schema='public' and table_name='public_profiles'")).map((r) => r.column_name)
ok('public_profiles exposes no email, role or status', !cols.some((c) => /email|role|status/.test(c)), cols.join(','))
await as('authenticated', ids.u2)
ok('a user sees only their own profile row', (await one('select count(*)::int c from public.profiles')).c === 1)

// ---- role escalation ----
await as('authenticated', ids.u1)
await err('user cannot UPDATE their own role', "update public.profiles set role='admin' where id=auth.uid()", [], /permission denied/)
await err('user cannot call admin_set_role', 'select public.admin_set_role($1, $2)', [ids.u1, 'admin'], /not_allowed/)
await as('authenticated', ids.mod)
await err('moderator cannot call admin_set_role', 'select public.admin_set_role($1, $2)', [ids.u1, 'moderator'], /not_allowed/)
await as('authenticated', ids.admin)
await err('admin cannot change their own role', 'select public.admin_set_role($1, $2)', [ids.admin, 'user'], /invalid_input/)

// ---- CAPTCHA enforcement ----
await as('authenticated', ids.unnamed)
await err('posting needs a confirmed display name', 'select public.create_discussion($1,$2,1::smallint)', ['A title here', 'Body body body body'], /display_name_required/)
await as('authenticated', ids.u1)
await err('create_discussion without a CAPTCHA pass is refused', 'select public.create_discussion($1,$2,1::smallint)', ['First discussion', 'Body of the first discussion.'], /captcha_required/)
await err('a user cannot mint a CAPTCHA pass', 'select public.captcha_grant($1, 600, 5)', [ids.u1], /permission denied/)
await err('a user cannot write captcha_passes directly', "insert into public.captcha_passes (user_id, expires_at) values (auth.uid(), now() + interval '1 hour')", [], /permission denied/)
await as('service_role')
await db.query('select public.captcha_grant($1, 600, 2)', [ids.u1])                     // what the verify-turnstile Edge Function does after Cloudflare confirms
await as('authenticated', ids.u1)
const d1 = (await good('create_discussion with a valid pass', 'select public.create_discussion($1,$2,1::smallint,$3,$4,$5,$6,$7,$8,$9,$10) id',
  ['Skin-to-skin reading of Section 7', 'Discussing the reasoning at paragraph 33 of the judgment.', 'IN-MH', 'attorney-general-v-satish', 'Attorney General for India v. Satish', 'Supreme Court', '33', null, ['POCSO s.7'], ['Case citation']]))[0]?.id
await good('second use of the same pass', 'select public.create_discussion($1,$2,2::smallint) id', ['Second discussion', 'Another body of text here.'])
await err('a pass is limited to its max uses', 'select public.create_discussion($1,$2,2::smallint)', ['Third discussion', 'Third body of text here.'], /captcha_required/)
await as('service_role')
await db.query('select public.captcha_grant($1, 600, 5)', [ids.u2])
await db.query("select public.log_abuse_event($1, 'captcha_failed', 'test')", [ids.u2])
await as('postgres')
await db.query("update public.app_settings set value = 'false'::jsonb where key = 'captcha_required'")   // dev mode for the rate-limit tests below

// ---- input validation & rate limits ----
await as('authenticated', ids.u3)
await err('title too short', 'select public.create_discussion($1,$2,1::smallint)', ['Hi', 'Body body body body'], /invalid_input/)
await err('inactive/unknown category', 'select public.create_discussion($1,$2,99::smallint)', ['A valid title', 'Body body body body'], /invalid_category/)
await err('unknown region', 'select public.create_discussion($1,$2,1::smallint,$3)', ['A valid title', 'Body body body body', 'XX'], /invalid_input/)
for (let i = 0; i < 5; i++) await db.query('select public.create_discussion($1,$2,1::smallint)', [`Rate test ${i} title`, `Rate test body number ${i}`])
await err('6th discussion in an hour is rate limited', 'select public.create_discussion($1,$2,1::smallint)', ['Rate test six title', 'Rate test body number 6'], /rate_limited/)

// ---- comments, replies, depth, duplicates, stance ----
await as('authenticated', ids.u2)
const c1 = (await good('create comment', 'select public.create_comment($1,$2) id', [d1, 'I read paragraph 33 differently.']))[0]?.id
await err('duplicate comment within a minute is refused', 'select public.create_comment($1,$2)', [d1, 'I read paragraph 33 differently.'], /duplicate_submission/)
await err('stance is only for observation discussions', 'select public.create_comment($1,$2,null,$3)', [d1, 'Stance on a normal thread', 'support'], /invalid_input/)
let parent = c1
for (let depth = 1; depth <= 5; depth++) parent = (await one('select public.create_comment($1,$2,$3) id', [d1, `Reply level ${depth} text`, parent])).id
await err('replies stop at depth 5', 'select public.create_comment($1,$2,$3)', [d1, 'Too deep reply text', parent], /max_depth/)
await as('authenticated', ids.u1)
const obs = (await one("select public.create_discussion($1,$2,7::smallint,'IN-MH','attorney-general-v-satish','Satish','SC','33','sat-o5') id", ['Is the AI observation on para 33 right?', 'Challenge or support below.'])).id
await as('authenticated', ids.u2)
await good('stance allowed on an AI observation thread', 'select public.create_comment($1,$2,null,$3) id', [obs, 'I support this observation.', 'support'])
await as('authenticated', ids.u1)
const reply = (await good('author replies to a comment', 'select public.create_comment($1,$2,$3) id', [d1, 'Thanks for the reading.', c1]))[0]?.id

// ---- notifications ----
await as('authenticated', ids.u1)
ok('discussion author notified of a comment', (await one("select count(*)::int c from public.notifications where type='comment'")).c >= 1)
await as('authenticated', ids.u2)
ok('comment author notified of a reply', (await one("select count(*)::int c from public.notifications where type='reply'")).c >= 1)
ok('a user sees only their own notifications', (await one('select count(*)::int c from public.notifications where recipient_id <> auth.uid()')).c === 0)
await good('mark notifications read', 'select public.mark_notifications_read()')
ok('notifications marked read', (await one('select count(*)::int c from public.notifications where not read')).c === 0)

// ---- reactions ----
await as('authenticated', ids.u2)
ok('support reaction added', (await one("select public.toggle_reaction($1, null, 'support') r", [d1])).r === true)
ok('same reaction again removes it (no duplicates)', (await one("select public.toggle_reaction($1, null, 'support') r", [d1])).r === false)
await db.query("select public.toggle_reaction($1, null, 'support')", [d1])
await err('a user cannot insert reactions directly', "insert into public.reactions (user_id, discussion_id, kind) values (auth.uid(), $1, 'like')", [d1], /permission denied/)
await as('postgres')
await err('database unique index blocks duplicate reactions', "insert into public.reactions (user_id, discussion_id, kind) values ($1, $2, 'support')", [ids.u2, d1], /duplicate key|unique/)
ok('support_count maintained by trigger', (await one('select support_count from public.discussions where id=$1', [d1])).support_count === 1)
await as('authenticated', ids.u1)
await db.query("select public.toggle_reaction(null, $1, 'like')", [c1])
await err('reaction needs exactly one target', "select public.toggle_reaction($1, $2, 'like')", [d1, c1], /invalid_input/)

// ---- edit / delete ownership ----
await as('authenticated', ids.u2)
await err("user cannot edit someone else's discussion", 'select public.edit_discussion($1,$2,$3)', [d1, 'Hijacked title here', 'Hijacked body text here.'], /not_allowed/)
await err("user cannot delete someone else's comment", 'select public.delete_comment($1)', [reply], /not_allowed/)
await as('authenticated', ids.u1)
await good('author edits own discussion', 'select public.edit_discussion($1,$2,$3)', [d1, 'Skin-to-skin reading of Section 7 (edited)', 'Edited body of the discussion text.'])
await as('authenticated', ids.u2)
await good('author edits own comment', 'select public.edit_comment($1,$2)', [c1, 'I read paragraph 33 differently (edited).'])

// ---- public reads and masking ----
await as('anon')
ok('anon can read published discussions through the view', (await one('select count(*)::int c from public.public_discussions')).c >= 3)
await err('anon cannot write: create_discussion', 'select public.create_discussion($1,$2,1::smallint)', ['Anon title here', 'Anon body body body'], /permission denied/)
await err('anon cannot toggle reactions', "select public.toggle_reaction($1, null, 'like')", [d1], /permission denied/)
await err('anon cannot read notifications', 'select * from public.notifications', [], /permission denied/)
await err('anon cannot read abuse_events', 'select * from public.abuse_events', [], /permission denied/)
await err('anon cannot read rate limit data', 'select * from public.rate_limit_events', [], /permission denied/)
await err('anon cannot read app_settings', 'select * from public.app_settings', [], /permission denied/)

// ---- moderation ----
await as('authenticated', ids.u1)
await err('user cannot hide a discussion', "select public.mod_set_discussion_status($1,'hidden')", [d1], /not_allowed/)
await as('authenticated', ids.mod)
await good('moderator hides a discussion', "select public.mod_set_discussion_status($1,'hidden','test hide')", [d1])
await as('anon')
ok('hidden discussion disappears from the public view', (await one('select count(*)::int c from public.public_discussions where id=$1', [d1])).c === 0)
ok('and from the public table (RLS)', (await one('select count(*)::int c from public.discussions where id=$1', [d1])).c === 0)
await as('authenticated', ids.u1)
ok('the author can still see their hidden discussion', (await one('select count(*)::int c from public.discussions where id=$1', [d1])).c === 1)
await as('authenticated', ids.mod)
await good('moderator restores', "select public.mod_set_discussion_status($1,'published')", [d1])
await good('moderator locks', "select public.mod_set_discussion_status($1,'locked')", [d1])
await as('authenticated', ids.u2)
await err('locked discussion refuses new comments', 'select public.create_comment($1,$2)', [d1, 'Comment on a locked thread'], /discussion_closed/)
await as('authenticated', ids.mod)
await db.query("select public.mod_set_discussion_status($1,'published')", [d1])
await good('moderator removes a comment', "select public.mod_set_comment_status($1,'removed','abusive')", [reply])
await as('anon')
const masked = await one('select body, status from public.public_comments where id=$1', [reply])
ok('removed comment keeps its place but shows no text', masked && masked.body === null && masked.status === 'removed')
await as('authenticated', ids.mod)
ok('moderation log recorded actions', (await one('select count(*)::int c from public.moderation_log')).c >= 4)
await as('authenticated', ids.u1)
ok('ordinary users cannot read the moderation log', (await one('select count(*)::int c from public.moderation_log')).c === 0)

// ---- reports ----
await as('authenticated', ids.u3)
const rep = (await good('user reports a discussion', "select public.report_content($1, null, 'spam', 'looks like advertising') id", [obs]))[0]?.id
await err('the same user cannot file a duplicate open report', "select public.report_content($1, null, 'spam')", [obs], /already_reported/)
await err('invalid report reason', "select public.report_content($1, null, 'dislike')", [obs], /invalid_input/)
await err('report on a missing target', "select public.report_content('00000000-0000-0000-0000-000000000099', null, 'spam')", [], /not_found/)
await as('authenticated', ids.u2)
ok("a user cannot see someone else's report", (await one('select count(*)::int c from public.reports')).c === 0)
await as('authenticated', ids.mod)
ok('moderator sees the report', (await one('select count(*)::int c from public.reports')).c === 1)
await good('moderator resolves the report', "select public.mod_resolve_report($1,'dismissed','Disagreement, not misconduct')", [rep])
await err('a resolved report cannot be resolved twice', "select public.mod_resolve_report($1,'resolved')", [rep], /not_found/)

// ---- suspension ----
await as('authenticated', ids.mod)
await good('moderator suspends an ordinary user', "select public.mod_set_account_status($1,'suspended','spam')", [ids.u2])
await as('authenticated', ids.u2)
await err('suspended user cannot comment', 'select public.create_comment($1,$2)', [d1, 'Trying while suspended'], /account_suspended/)
await as('authenticated', ids.mod)
await err('moderator cannot suspend an admin', "select public.mod_set_account_status($1,'suspended')", [ids.admin], /not_allowed/)
await err('moderator cannot suspend themselves', "select public.mod_set_account_status($1,'suspended')", [ids.mod], /not_allowed/)
await good('moderator restores the user', "select public.mod_set_account_status($1,'active')", [ids.u2])
await as('authenticated', ids.admin)
await good('admin can suspend a moderator', "select public.mod_set_account_status($1,'suspended')", [ids.mod])
await good('admin can restore the moderator', "select public.mod_set_account_status($1,'active')", [ids.mod])
await err('nobody can suspend an admin', "select public.mod_set_account_status($1,'suspended')", [ids.admin], /not_allowed/)

// ---- search ----
await as('anon')
ok('search finds by title', (await q("select * from public.search_discussions('Skin-to-skin')")).length === 1)
ok('search finds by comment text', (await q("select * from public.search_discussions('differently')")).length === 1)
ok('search finds by case name', (await q("select * from public.search_discussions('Attorney General')")).length >= 1)
ok('search finds by provision', (await q("select * from public.search_discussions('POCSO s.7')")).length === 1)
ok("search escapes '%' (does not match everything)", (await q("select * from public.search_discussions('%')")).length === 0)
ok('search filters by category', (await q("select * from public.search_discussions(null, 7::smallint)")).every((r) => r.category_id === 7))
ok('search sorts by activity', (await q("select * from public.search_discussions(null, null, null, null, null, null, 'active')")).length >= 3)
ok('search filters by court', (await q("select * from public.search_discussions(null, null, null, 'Supreme')")).length >= 1)

// ---- catalogue (admin only) ----
const record = (id, extra = {}) => ({ id, region: 'IN-MH', title: 'A curated case for testing', courtIds: ['sci'], sources: [{ id: 's1', label: 'Source', url: 'https://example.test/j', publisher: 'x', kind: 'repository' }], timeline: [], verification: { level: 'partly-verified', checkedOn: '2026-12-08', notes: [], unverified: ['everything else'] }, ...extra })
await as('authenticated', ids.u1)
await err('user cannot add a case', "select public.admin_upsert_case($1::jsonb,'published')", [JSON.stringify(record('case-by-user'))], /not_allowed/)
await as('authenticated', ids.mod)
await err('moderator cannot add a case', "select public.admin_upsert_case($1::jsonb,'published')", [JSON.stringify(record('case-by-mod'))], /not_allowed/)
await as('authenticated', ids.admin)
await err('case without sources is rejected', "select public.admin_upsert_case($1::jsonb,'draft')", [JSON.stringify(record('no-sources', { sources: [] }))], /source is required/)
await err('case with a non-https source is rejected', "select public.admin_upsert_case($1::jsonb,'draft')", [JSON.stringify(record('http-source', { sources: [{ id: 's', label: 'x', url: 'http://insecure.test', publisher: 'x', kind: 'news' }] }))], /https/)
await err('case with a bad id is rejected', "select public.admin_upsert_case($1::jsonb,'draft')", [JSON.stringify(record('Bad ID!'))], /bad id/)
await err('case without a verification block is rejected', "select public.admin_upsert_case($1::jsonb,'draft')", [JSON.stringify({ ...record('no-verif'), verification: undefined })], /verification block/)
await good('admin saves a draft case', "select public.admin_upsert_case($1::jsonb,'draft')", [JSON.stringify(record('curated-test-case'))])
await good('retrying the same save is idempotent', "select public.admin_upsert_case($1::jsonb,'draft')", [JSON.stringify(record('curated-test-case'))])
ok('still exactly one row after retry', (await one("select count(*)::int c from public.cases where id='curated-test-case'")).c === 1)
await as('anon')
ok('a draft case is not public', (await one("select count(*)::int c from public.cases where id='curated-test-case'")).c === 0)
await as('authenticated', ids.admin)
await db.query("select public.admin_set_case_status('curated-test-case','published')")
await as('anon')
ok('a published case is public', (await one("select count(*)::int c from public.cases where id='curated-test-case'")).c === 1)
await as('authenticated', ids.admin)
await db.query("select public.admin_upsert_case($1::jsonb,'published')", [JSON.stringify(record('second-test-case', { title: 'A second curated case' }))])
await good('admin links two cases', "select public.admin_link_cases('curated-test-case','second-test-case','appeal-from','admin-confirmed','test')")
await err('a case cannot link to itself', "select public.admin_link_cases('curated-test-case','curated-test-case','related','suggested')", [], /invalid_input/)
await as('anon')
ok('confirmed links are public', (await one('select count(*)::int c from public.case_links')).c === 1)
await as('authenticated', ids.admin)
await db.query("select public.admin_link_cases('second-test-case','curated-test-case','related','suggested')")
await as('anon')
ok('suggested (unconfirmed) links are not public', (await one('select count(*)::int c from public.case_links')).c === 1)

// ---- documents & Drive metadata ----
const doc = { case_id: 'curated-test-case', court: 'Supreme Court of India', case_title: 'Test v. Test', case_number: 'CA 1 of 2020', document_type: 'final-judgment', judgment_date: '2020-01-02', source_url: 'https://example.test/j.pdf', drive_file_id: 'DRIVEFILEID123456', drive_folder_id: 'DRIVEFOLDERID12345', mime_type: 'application/pdf', file_size: 1234, content_hash: 'a'.repeat(64) }
await as('authenticated', ids.admin)
await err('even an admin cannot call the service-role function', 'select public.service_upsert_document($1::jsonb)', [JSON.stringify(doc)], /permission denied/)
await as('authenticated', ids.u1)
await err('a user cannot call the service-role function', 'select public.service_upsert_document($1::jsonb)', [JSON.stringify(doc)], /permission denied/)
await as('service_role')
const first = (await one('select public.service_upsert_document($1::jsonb) r', [JSON.stringify(doc)])).r
ok('service upsert creates a document', first.created === true)
const again = (await one('select public.service_upsert_document($1::jsonb) r', [JSON.stringify(doc)])).r
ok('same content hash is detected as a duplicate (idempotent)', again.created === false && again.id === first.id)
const sameFile = (await one('select public.service_upsert_document($1::jsonb) r', [JSON.stringify({ ...doc, content_hash: null })])).r
ok('same Drive file ID resolves to the same row', sameFile.id === first.id)
const srcOnly = { case_id: 'curated-test-case', source_url: 'https://example.test/only-link', availability_status: 'source-only', court: 'X' }
const so1 = (await one('select public.service_upsert_document($1::jsonb) r', [JSON.stringify(srcOnly)])).r
const so2 = (await one('select public.service_upsert_document($1::jsonb) r', [JSON.stringify(srcOnly)])).r
ok('source-only documents are idempotent too', so1.id === so2.id && so2.created === false)
await db.query("select public.service_record_job('store','failed',$1,'quota exceeded',$2::jsonb) id", [first.id, JSON.stringify({ page: 3 })])
ok('failed jobs are recorded for retry', (await one("select attempts from public.processing_jobs where status='failed'")).attempts === 1)
await db.query("select public.service_set_storage_status('authorised', true)")
await as('anon')
await err('anon cannot read the documents table', 'select * from public.documents', [], /permission denied/)
ok('public_documents hides unverified documents', (await one('select count(*)::int c from public.public_documents')).c === 0)
await as('postgres')
await db.query("update public.documents set verification_status='verified' where id=$1", [first.id])
await as('anon')
ok('public_documents shows verified documents', (await one('select count(*)::int c from public.public_documents')).c === 1)
const dcols = (await q("select column_name from information_schema.columns where table_schema='public' and table_name='public_documents'")).map((r) => r.column_name)
ok('public_documents exposes no Drive IDs or hash', !dcols.some((c) => /drive|hash|extracted/.test(c)), dcols.join(','))
await as('authenticated', ids.u1)
ok('a signed-in user still cannot read document rows', (await one('select count(*)::int c from public.documents')).c === 0)
await as('authenticated', ids.admin)
ok('an admin can read document rows', (await one('select count(*)::int c from public.documents')).c === 2)

// ---- storage configuration & admin audit ----
await as('authenticated', ids.u1)
await err('user cannot read storage config', 'select * from public.admin_get_storage_config()', [], /not_allowed/)
ok('storage_config rows are invisible to users (RLS)', (await one('select count(*)::int c from public.storage_config')).c === 0)
await as('authenticated', ids.admin)
await err('a malformed Drive folder ID is rejected', "select public.admin_set_storage_config('bad id!!', 'personal account A')", [], /invalid_input/)
await good('admin sets the storage account label and folder', "select public.admin_set_storage_config('ROOTFOLDERID1234567', 'personal account A', 'initial setup')")
const cfg = await one('select * from public.admin_get_storage_config()')
ok('storage config saved with a label (no credentials stored)', cfg.owner_label === 'personal account A' && cfg.root_folder_id === 'ROOTFOLDERID1234567')
ok('admin audit trail written', (await one('select count(*)::int c from public.admin_audit')).c >= 5)
await as('authenticated', ids.mod)
ok('moderators cannot read the admin audit', (await one('select count(*)::int c from public.admin_audit')).c === 0)
await as('authenticated', ids.admin)
await err('delete needs the exact id as confirmation', "select public.admin_delete_case('curated-test-case','nope')", [], /confirmation_mismatch/)
await good('admin deletes a catalogue entry with confirmation', "select public.admin_delete_case('curated-test-case','curated-test-case')")
await as('postgres')
ok('deleting a case keeps its documents (case_id cleared)', (await one('select count(*)::int c from public.documents where drive_file_id is not null')).c === 1)

// ---- analyses ----
await as('authenticated', ids.admin)
const an = (await one("select public.admin_save_analysis('second-test-case', null, 'deepseek-chat', $1::jsonb, '[]'::jsonb, 2) id", [JSON.stringify({ observations: [] })])).id
await as('anon')
ok('draft analyses are not public', (await one('select count(*)::int c from public.analyses')).c === 0)
await as('authenticated', ids.admin)
await db.query("select public.admin_set_analysis_status($1,'published')", [an])
await as('anon')
ok('published analyses are public', (await one('select count(*)::int c from public.analyses')).c === 1)

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) { console.log(failures.map((f) => ` - ${f}`).join('\n')); process.exit(1) }
