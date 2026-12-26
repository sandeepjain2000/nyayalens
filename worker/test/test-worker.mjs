// Exercises the real Worker code against the real schema on a local SQLite database (node:sqlite), with Google, Cloudflare, DeepSeek and Apps Script stubbed.
// Run: npm test  (inside worker/)   Not covered: real Turso, real Google/Turnstile/DeepSeek/Drive, Cloudflare's runtime itself.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { handleRequest } from '../src/index.ts'
import { tursoDb } from '../src/db.ts'

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => { if (cond) { pass++ } else { fail++; console.log('FAIL', name, extra) } }

// ---------------------------------------------------------------- local database adapter
class LocalDb {
  constructor() { this.d = new DatabaseSync(':memory:'); this.d.exec('PRAGMA foreign_keys = ON'); this.d.exec(readFileSync(new URL('../schema/0001_nl_schema.sql', import.meta.url), 'utf8')) }
  async all(sql, args = []) { return this.d.prepare(sql).all(...args).map((r) => ({ ...r })) }
  async one(sql, args = []) { const r = this.d.prepare(sql).get(...args); return r ? { ...r } : null }
  async run(sql, args = []) { const i = this.d.prepare(sql).run(...args); return { changes: Number(i.changes) } }
  async batch(stmts) { for (const s of stmts) this.d.prepare(s.sql).run(...(s.args ?? [])) }
}
// By default the suite runs on local SQLite. With TEST_TURSO_JSON=<file with {url, auth_token}> it runs against a real (throwaway!) Turso database through the production HTTP adapter.
let db
if (process.env.TEST_TURSO_JSON) { const j = JSON.parse(readFileSync(process.env.TEST_TURSO_JSON, 'utf8')); db = tursoDb(j.url, j.auth_token) } else db = new LocalDb()

if (process.env.TEST_TURSO_JSON) {
  // The throwaway database is emptied first so runs are repeatable. This refuses to touch anything not named like a test database.
  if (!/nyayalens-test/.test(JSON.parse(readFileSync(process.env.TEST_TURSO_JSON, 'utf8')).url)) { console.error('Refusing to reset a database that is not named nyayalens-test'); process.exit(2) }
  for (const t of ['nl_analyses', 'nl_case_links', 'nl_documents', 'nl_cases', 'nl_reactions', 'nl_notifications', 'nl_reports', 'nl_comments', 'nl_discussions', 'nl_moderation_log', 'nl_abuse_events', 'nl_rate_events', 'nl_captcha_passes', 'nl_admin_audit', 'nl_processing_jobs', 'nl_auth_codes', 'nl_sessions', 'nl_users']) await db.run(`DELETE FROM ${t}`)
  await db.run("DELETE FROM nl_categories WHERE slug = 'new-topic'")
  await db.run("UPDATE nl_settings SET value = 'true' WHERE key = 'captcha_required'")
  await db.run("UPDATE nl_storage_config SET root_folder_id = NULL, owner_label = NULL, apps_script_status = 'unconfigured', last_sync_at = NULL, last_collection_at = NULL WHERE id = 1")
}
const env = {
  DB_URL: 'x', DB_TOKEN: 'x', SESSION_SECRET: 'test-session-secret-0123456789abcdef', GOOGLE_CLIENT_ID: 'client-id-123', GOOGLE_CLIENT_SECRET: 'secret',
  TURNSTILE_SECRET_KEY: 'ts-secret', DEEPSEEK_API_KEY: 'dk', APP_URL: 'https://example.github.io/nyayalens/', WORKER_URL: 'https://api.example.workers.dev',
  ADMIN_EMAILS: 'boss@example.com', APPS_SCRIPT_SHARED_SECRET: 'shared-secret-0123456789-abcdef', ALLOWED_ORIGINS: 'http://localhost:5173',
}

// ---------------------------------------------------------------- stubs for outbound calls
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
let deepseekReply = '{}'
let appsScriptReply = { ok: true }
const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input)
  if (url.startsWith('https://oauth2.googleapis.com/token')) {
    const code = new URLSearchParams(init.body).get('code')
    if (!code.startsWith('gcode:')) return new Response('{}', { status: 400 })
    const [, sub, email, verified] = code.split(':')
    return Response.json({ id_token: `${b64({ alg: 'none' })}.${b64({ iss: 'https://accounts.google.com', aud: 'client-id-123', exp: Math.floor(Date.now() / 1000) + 600, sub, email, email_verified: verified !== 'false', picture: 'https://lh3.example/p.png' })}.sig` })
  }
  if (url.startsWith('https://challenges.cloudflare.com/')) return Response.json({ success: new URLSearchParams(init.body).get('response') === 'good-token-123456' })
  if (url.startsWith('https://api.deepseek.com')) return Response.json({ choices: [{ message: { content: deepseekReply } }] })
  if (url.startsWith('https://script.google.com/')) return Response.json(appsScriptReply)
  return realFetch(input, init)
}

// ---------------------------------------------------------------- helpers
const ORIGIN = 'https://example.github.io'
async function call(method, body = {}, token = '', headers = {}) {
  const res = await handleRequest(new Request(`https://api.example.workers.dev/api/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body) }), env, db)
  const j = await res.json().catch(() => ({}))
  return { status: res.status, data: j.data, error: j.error, text: JSON.stringify(j) }
}
async function sha256Hex(s) { return Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('hex') }
async function login(sub, email, verified = true) {
  const verifier = 'v'.repeat(10) + sub + 'x'.repeat(20)
  const challenge = await sha256Hex(verifier)
  const start = await handleRequest(new Request(`https://api.example.workers.dev/auth/google/start?next=/community&challenge=${challenge}`), env, db)
  const state = new URL(start.headers.get('Location')).searchParams.get('state')
  const cb = await handleRequest(new Request(`https://api.example.workers.dev/auth/google/callback?code=gcode:${sub}:${email}:${verified}&state=${state}`), env, db)
  const loc = new URL(cb.headers.get('Location').replace('#/', '/#/').replace('//#', '/#'))
  const hash = new URLSearchParams(cb.headers.get('Location').split('?')[1])
  const code = hash.get('c')
  const ex = await call('auth.exchange', { code, verifier })
  return { token: ex.data?.token, profile: ex.data?.profile, code, verifier, loc, ex }
}
const setCaptchaRequired = (v) => db.run("UPDATE nl_settings SET value = ? WHERE key = 'captcha_required'", [v ? 'true' : 'false'])
const nowMinus = (ms) => new Date(Date.now() - ms).toISOString()

// ================================================================ 1. basics, CORS
{
  const h = await handleRequest(new Request('https://api.example.workers.dev/health', { headers: { Origin: ORIGIN } }), env, db)
  ok('health ok', h.status === 200)
  ok('CORS allows the site origin', h.headers.get('Access-Control-Allow-Origin') === ORIGIN)
  const evil = await handleRequest(new Request('https://api.example.workers.dev/health', { headers: { Origin: 'https://evil.example' } }), env, db)
  ok('CORS does not allow other origins', evil.headers.get('Access-Control-Allow-Origin') === null)
  const pre = await handleRequest(new Request('https://api.example.workers.dev/api/me.get', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } }), env, db)
  ok('preflight for the dev origin works', pre.status === 204 && pre.headers.get('Access-Control-Allow-Origin') === 'http://localhost:5173')
  ok('unknown method is 404', (await call('nope.nothing')).status === 404)
  const big = await handleRequest(new Request('https://api.example.workers.dev/api/me.get', { method: 'POST', body: 'x'.repeat(500_000) }), env, db)
  ok('oversized body rejected', big.status === 413)
  const badJson = await handleRequest(new Request('https://api.example.workers.dev/api/me.get', { method: 'POST', body: '{not json' }), env, db)
  ok('bad JSON rejected', badJson.status === 400)
}

// ================================================================ 2. Google sign-in
const alice = await login('sub-alice', 'alice@example.com')
{
  const noChallenge = await handleRequest(new Request('https://api.example.workers.dev/auth/google/start?challenge=short'), env, db)
  ok('start refuses a malformed challenge', noChallenge.status === 400)
  const start = await handleRequest(new Request(`https://api.example.workers.dev/auth/google/start?next=//evil.com&challenge=${'a'.repeat(64)}`), env, db)
  const loc = new URL(start.headers.get('Location'))
  ok('start redirects to Google with the right client and scopes', loc.origin === 'https://accounts.google.com' && loc.searchParams.get('client_id') === 'client-id-123' && loc.searchParams.get('scope') === 'openid email profile')
  ok('redirect uri points at the Worker callback', loc.searchParams.get('redirect_uri') === 'https://api.example.workers.dev/auth/google/callback')
  const badState = await handleRequest(new Request('https://api.example.workers.dev/auth/google/callback?code=gcode:a:b@c.d:true&state=garbage.sig'), env, db)
  ok('callback with a forged state redirects to an error', badState.headers.get('Location').includes('error=failed'))
  const denied = await handleRequest(new Request('https://api.example.workers.dev/auth/google/callback?error=access_denied'), env, db)
  ok('user cancelling Google sign-in is reported', denied.headers.get('Location').includes('error=access_denied'))
  const st = new URL(start.headers.get('Location')).searchParams.get('state')
  const badCode = await handleRequest(new Request(`https://api.example.workers.dev/auth/google/callback?code=bogus&state=${st}`), env, db)
  ok('a code Google rejects fails safely', badCode.headers.get('Location').includes('error=failed'))
  ok('login produced a session token and profile', !!alice.token && alice.profile?.role === 'user' && /^Member-/.test(alice.profile?.display_name ?? ''))
  ok('post-login redirect goes to the site hash route', alice.ex.status === 200 && String(alice.loc).startsWith('https://example.github.io/nyayalens/'))
  ok('profile does not expose email or google id', !JSON.stringify(alice.profile).includes('alice@example.com') && !('google_sub' in alice.profile))
  const replay = await call('auth.exchange', { code: alice.code, verifier: alice.verifier })
  ok('a one-time code cannot be used twice', replay.status === 401)
  // wrong verifier
  const v2 = 'w'.repeat(40), ch = await sha256Hex(v2)
  const s2 = await handleRequest(new Request(`https://api.example.workers.dev/auth/google/start?challenge=${ch}`), env, db)
  const cb2 = await handleRequest(new Request(`https://api.example.workers.dev/auth/google/callback?code=gcode:sub-z:z@example.com:true&state=${new URL(s2.headers.get('Location')).searchParams.get('state')}`), env, db)
  const code2 = new URLSearchParams(cb2.headers.get('Location').split('?')[1]).get('c')
  ok('exchange with the wrong verifier is refused', (await call('auth.exchange', { code: code2, verifier: 'x'.repeat(40) })).status === 401)
  ok('and that code is burned afterwards', (await call('auth.exchange', { code: code2, verifier: v2 })).status === 401)
  ok('the raw token is not stored in the database', (await db.all('SELECT token_hash FROM nl_sessions')).every((r) => r.token_hash !== alice.token && r.token_hash.length === 64))
  ok('me.get requires a session', (await call('me.get')).status === 401)
  ok('me.get works with the session', (await call('me.get', {}, alice.token)).data?.id === alice.profile.id)
  ok('garbage bearer token is rejected', (await call('me.get', {}, 'a'.repeat(50))).status === 401)
  await call('auth.logout', {}, alice.token)
  ok('logout invalidates the session', (await call('me.get', {}, alice.token)).status === 401)
}
const A = await login('sub-alice', 'alice@example.com')           // alice again (same Google account => same user)
ok('same Google account maps to the same user', A.profile.id === alice.profile.id)
const B = await login('sub-bob', 'bob@example.com')
const C = await login('sub-carol', 'carol@example.com')
const BOSS = await login('sub-boss', 'boss@example.com')
const FAKE = await login('sub-fake', 'boss@example.com', false)
ok('ADMIN_EMAILS promotes a verified email to admin', BOSS.profile.role === 'admin')
ok('an unverified email is not promoted', FAKE.profile.role === 'user')
ok('a normal user is not admin', A.profile.role === 'user')

// ================================================================ 3. community: posting rules
await setCaptchaRequired(false)
const cat = (await call('categories.list')).data
ok('8 seeded categories are public', cat.length === 8)
{
  ok('anonymous cannot post', (await call('discussions.create', { title: 'A title here', body: 'A long enough body', categoryId: cat[0].id })).status === 401)
  const r1 = await call('discussions.create', { title: 'A title here', body: 'A long enough body', categoryId: cat[0].id }, A.token)
  ok('posting needs a confirmed display name', r1.status === 403 && r1.error === 'display_name_required')
  ok('display name with markup is rejected', (await call('me.setName', { name: '<b>x</b>' }, A.token)).status === 400)
  ok('too-short display name is rejected', (await call('me.setName', { name: 'ab' }, A.token)).status === 400)
  ok('valid display name is accepted', (await call('me.setName', { name: 'Alice Advocate', showAvatar: true }, A.token)).status === 200)
  ok('display names are unique, case-insensitively', (await call('me.setName', { name: 'alice advocate' }, B.token)).error === 'display_name_taken')
  ok('Bob chooses another name', (await call('me.setName', { name: 'Bob Barrister' }, B.token)).status === 200)
  ok('Carol chooses a name', (await call('me.setName', { name: 'Carol Counsel' }, C.token)).status === 200)
  ok('profile reflects the confirmed name', (await call('me.get', {}, A.token)).data.display_name_confirmed === true)

  const bad = [{ title: 'abc', body: 'A long enough body' }, { title: 'A title here', body: 'short' }, { title: 'A title here', body: 'x'.repeat(10001) }]
  for (const b of bad) ok('invalid lengths are rejected', (await call('discussions.create', { ...b, categoryId: cat[0].id }, A.token)).status === 400)
  ok('unknown category is rejected', (await call('discussions.create', { title: 'A title here', body: 'A long enough body', categoryId: 9999 }, A.token)).error === 'invalid_category')
  ok('unknown region is rejected', (await call('discussions.create', { title: 'A title here', body: 'A long enough body', categoryId: cat[0].id, region: 'XX' }, A.token)).status === 400)
  ok('too many provisions are rejected', (await call('discussions.create', { title: 'A title here', body: 'A long enough body', categoryId: cat[0].id, provisions: Array(11).fill('s 1') }, A.token)).status === 400)
}
let D1
{
  const r = await call('discussions.create', { title: 'Section 138 and the Satish ruling', body: 'My view on how the court read the provision, with 100% confidence_level.', categoryId: cat[0].id, region: 'IN-MH', judgmentRef: 'attorney-general-v-satish', judgmentTitle: 'AG v Satish', courtLabel: 'Supreme Court of India', provisions: ['POCSO s 7'], citations: ['(2022) 5 SCC 545'] }, A.token)
  ok('discussion created', r.status === 200 && typeof r.data === 'string')
  D1 = r.data
  const g = (await call('discussions.get', { id: D1 })).data
  ok('discussion is publicly readable with author name only', g.author_name === 'Alice Advocate' && !g.text?.includes?.('alice@') && !('email' in g) && g.provisions[0] === 'POCSO s 7')
  ok('avatar shown only because the author opted in', g.author_avatar === 'https://lh3.example/p.png')
  ok('anonymous can read public lists', (await call('discussions.list', { order: 'created_at', limit: 5 })).data.length === 1)
  ok('comment_count starts at 0', g.comment_count === 0 && g.support_count === 0)
}

// ================================================================ 4. comments, notifications, reactions
let C1, C2, C3
{
  const mk = (body, extra = {}, tok = B.token) => call('comments.create', { discussionId: D1, body, ...extra }, tok)
  const c1 = await mk('First comment from Bob.'); C1 = c1.data
  ok('comment created', c1.status === 200)
  ok('duplicate comment within a minute is refused', (await mk('First comment from Bob.')).error === 'duplicate_submission')
  ok('empty comment refused', (await mk('   ')).status === 400)
  ok('stance refused on a discussion that is not about an AI observation', (await mk('Support it.', { stance: 'support' })).status === 400)
  const c2 = await mk('Alice replies to Bob.', { parentId: C1 }, A.token); C2 = c2.data
  ok('nested reply works and depth is recorded', (await call('comments.list', { discussionId: D1 })).data.find((x) => x.id === C2).depth === 1)
  ok('reply from the wrong discussion parent refused', (await call('comments.create', { discussionId: D1, body: 'x', parentId: 'nope' }, C.token)).error === 'invalid_parent')
  let parent = C2, depthOk = true
  for (let i = 2; i <= 5; i++) { const r = await mk(`Deep reply number ${i}`, { parentId: parent }, i % 2 ? A.token : B.token); if (r.status !== 200) depthOk = false; parent = r.data }
  ok('depth 5 is reachable', depthOk)
  ok('depth 6 is refused', (await mk('Too deep to follow', { parentId: parent })).error === 'max_depth')
  const g = (await call('discussions.get', { id: D1 })).data
  ok('comment_count is computed live', g.comment_count === 6, String(g.comment_count))
  const notifB = (await call('notifications.list', {}, B.token)).data
  ok('Bob is notified of Alice\'s reply', notifB.some((n) => n.type === 'reply' && /Alice Advocate replied/.test(n.message)))
  const notifA = (await call('notifications.list', {}, A.token)).data
  ok('Alice is notified of Bob\'s comment on her discussion', notifA.some((n) => n.type === 'comment'))
  ok('unread count is correct', (await call('notifications.unread', {}, B.token)).data >= 1)
  await call('notifications.markRead', {}, B.token)
  ok('mark all read works', (await call('notifications.unread', {}, B.token)).data === 0)
  ok('notifications are private to the recipient', (await call('notifications.list', {}, C.token)).data.length === 0)

  ok('only the author can edit a comment', (await call('comments.edit', { id: C1, body: 'hijack' }, A.token)).status === 403)
  ok('author can edit and it is flagged edited', (await call('comments.edit', { id: C1, body: 'Bob edited this.' }, B.token)).status === 200 && (await call('comments.list', { discussionId: D1 })).data.find((x) => x.id === C1).edited === true)
  ok('only the author can edit a discussion', (await call('discussions.edit', { id: D1, title: 'Hijacked title', body: 'Hijacked body text.' }, B.token)).status === 403)
  ok('author can edit a discussion', (await call('discussions.edit', { id: D1, title: 'Section 138 and the Satish ruling (edited)', body: 'Edited body text here with 100% confidence_level.' }, A.token)).status === 200)

  ok('support toggles on', (await call('reactions.toggle', { discussionId: D1, kind: 'support' }, B.token)).data === true)
  ok('support count reflects it', (await call('discussions.get', { id: D1 })).data.support_count === 1)
  ok('myReactions shows it', (await call('me.reactions', { discussionId: D1 }, B.token)).data.discussion === true)
  ok('support toggles off', (await call('reactions.toggle', { discussionId: D1, kind: 'support' }, B.token)).data === false)
  ok('a reaction needs exactly one target', (await call('reactions.toggle', { kind: 'support' }, B.token)).status === 400)
  ok('reaction on a missing target is 404', (await call('reactions.toggle', { discussionId: 'nope', kind: 'support' }, B.token)).status === 404)
  await call('reactions.toggle', { commentId: C1, kind: 'support' }, C.token)
  ok('comment support counted', (await call('comments.list', { discussionId: D1 })).data.find((x) => x.id === C1).support_count === 1)

  C3 = (await mk('Carol disagrees.', {}, C.token)).data
  const rep = await call('reports.create', { commentId: C3, reason: 'spam', description: 'looks like spam' }, B.token)
  ok('report created', rep.status === 200)
  ok('the same user cannot file a second open report on the same item', (await call('reports.create', { commentId: C3, reason: 'spam' }, B.token)).error === 'already_reported')
  ok('invalid report reason refused', (await call('reports.create', { commentId: C3, reason: 'rude' }, A.token)).status === 400)
  ok('a report needs exactly one target', (await call('reports.create', { reason: 'spam' }, A.token)).status === 400)
}

// ================================================================ 5. moderation permissions
{
  ok('a normal user cannot list reports', (await call('mod.reports', { status: 'open' }, A.token)).status === 403)
  ok('a normal user cannot hide content', (await call('mod.setDiscussion', { id: D1, status: 'hidden' }, A.token)).status === 403)
  ok('a normal user cannot make themselves admin', (await call('admin.setRole', { userId: A.profile.id, role: 'admin' }, A.token)).status === 403)
  ok('admin promotes Bob to moderator', (await call('admin.setRole', { userId: B.profile.id, role: 'moderator' }, BOSS.token)).status === 200)
  ok('admin cannot change their own role', (await call('admin.setRole', { userId: BOSS.profile.id, role: 'user' }, BOSS.token)).status === 400)
  const open = await call('mod.reports', { status: 'open' }, B.token)
  ok('moderator sees open reports', open.status === 200 && open.data.length === 1)
  ok('moderator can read the reported comment text', (await call('mod.getComments', { ids: [C3] }, B.token)).data[0].body === 'Carol disagrees.')
  ok('moderator removes the comment and resolves', (await call('mod.setComment', { id: C3, status: 'removed', note: 'spam' }, B.token)).status === 200 && (await call('mod.resolveReport', { id: open.data[0].id, status: 'resolved', note: 'removed' }, B.token)).status === 200)
  const pub = (await call('comments.list', { discussionId: D1 })).data.find((x) => x.id === C3)
  ok('removed comment keeps its place but hides its text publicly', pub.status === 'removed' && pub.body === null)
  ok('the action is logged', (await call('mod.log', {}, B.token)).data.length >= 2)
  ok('moderator cannot suspend an admin', (await call('mod.setAccount', { userId: BOSS.profile.id, status: 'suspended' }, B.token)).status === 403)
  ok('moderator cannot suspend themselves', (await call('mod.setAccount', { userId: B.profile.id, status: 'suspended' }, B.token)).status === 403)
  ok('lock a discussion', (await call('mod.setDiscussion', { id: D1, status: 'locked' }, B.token)).status === 200)
  ok('comments are refused on a locked discussion', (await call('comments.create', { discussionId: D1, body: 'Late comment here' }, C.token)).error === 'discussion_closed')
  ok('locked discussion remains publicly readable', (await call('discussions.get', { id: D1 })).data?.status === 'locked')
  await call('mod.setDiscussion', { id: D1, status: 'published' }, B.token)
  ok('hide a discussion removes it from public reads', (await call('mod.setDiscussion', { id: D1, status: 'hidden' }, B.token)).status === 200 && (await call('discussions.get', { id: D1 })).data === null)
  await call('mod.setDiscussion', { id: D1, status: 'published' }, B.token)
  ok('moderator suspends Carol, ending her sessions', (await call('mod.setAccount', { userId: C.profile.id, status: 'suspended', note: 'abuse' }, B.token)).status === 200 && (await call('me.get', {}, C.token)).status === 401)
  const C2login = await login('sub-carol', 'carol@example.com')
  ok('a suspended user can sign in but cannot post', (await call('comments.create', { discussionId: D1, body: 'I am back' }, C2login.token)).error === 'account_suspended')
  await call('mod.setAccount', { userId: C.profile.id, status: 'active' }, B.token)
  ok('restoring the account allows posting again', (await call('comments.create', { discussionId: D1, body: 'I am back again' }, C2login.token)).status === 200)
  ok('moderator can add a category', (await call('mod.upsertCategory', { slug: 'new-topic', name: 'New topic', description: 'x', order: 90, active: true }, B.token)).status === 200)
  ok('bad category slug refused', (await call('mod.upsertCategory', { slug: 'Bad Slug', name: 'New topic' }, B.token)).status === 400)
}

// ================================================================ 6. search
{
  const s = async (b) => (await call('discussions.search', b)).data
  ok('search by title word', (await s({ q: 'Satish' })).length === 1)
  ok('search inside comment text', (await s({ q: 'Bob edited' })).length === 1)
  ok('search by provision', (await s({ q: 'POCSO' })).length === 1)
  ok('search by citation', (await s({ q: '5 SCC 545' })).length === 1)
  ok('search by court filter', (await s({ court: 'Supreme' })).length === 1 && (await s({ court: 'Nagpur' })).length === 0)
  ok('search by region', (await s({ region: 'IN-MH' })).length === 1 && (await s({ region: 'US-CA' })).length === 0)
  ok('search by category', (await s({ category: cat[0].id })).length === 1 && (await s({ category: cat[1].id })).length === 0)
  ok('LIKE wildcards in the query are literal, not patterns', (await s({ q: '1%0' })).length === 0 && (await s({ q: 'conf_dence' })).length === 0 && (await s({ q: 'Satish' })).length === 1)
  ok('a literal percent and underscore are matchable', (await s({ q: '100%' })).length === 1 && (await s({ q: 'confidence_level' })).length === 1)
  ok('date range excludes old posts', (await s({ from: '2999-01-01' })).length === 0)
  ok('limit is capped', (await s({ limit: 9999 })).length <= 50)
  ok('sort options accepted', (await s({ sort: 'active' })).length === 1 && (await s({ sort: 'supported' })).length === 1)
  ok('SQL injection attempt is just text', (await s({ q: "'; DROP TABLE nl_users; --" })).length === 0 && (await db.all('SELECT COUNT(*) AS n FROM nl_users'))[0].n >= 4)
  ok('for-judgment lookup', (await call('discussions.forJudgment', { ref: 'attorney-general-v-satish' })).data.length === 1)
  ok('category counts', (await call('categories.counts')).data[cat[0].id] === 1)
}

// ================================================================ 7. rate limits and CAPTCHA
{
  await setCaptchaRequired(true)
  const blocked = await call('discussions.create', { title: 'Needs captcha', body: 'Body long enough', categoryId: cat[0].id }, A.token)
  ok('posting without a CAPTCHA pass is refused', blocked.error === 'captcha_required')
  ok('a bad Turnstile token is refused and logged', (await call('captcha.verify', { token: 'bad-token-1234567' }, A.token)).error === 'captcha_failed' && (await db.all("SELECT * FROM nl_abuse_events WHERE kind = 'captcha_failed'")).length === 1)
  ok('captcha.verify needs sign-in', (await call('captcha.verify', { token: 'good-token-123456' })).status === 401)
  ok('a good token grants a pass', (await call('captcha.verify', { token: 'good-token-123456' }, A.token)).status === 200)
  ok('with a pass, posting works', (await call('discussions.create', { title: 'Needs captcha', body: 'Body long enough', categoryId: cat[0].id }, A.token)).status === 200)
  ok('passes have a limited number of uses', (await db.all('SELECT uses FROM nl_captcha_passes'))[0].uses === 1)
  for (let i = 0; i < 4; i++) await call('discussions.create', { title: `Another post ${i}`, body: 'Body long enough', categoryId: cat[0].id }, A.token)
  ok('the pass is exhausted after its uses', (await call('discussions.create', { title: 'Sixth post', body: 'Body long enough', categoryId: cat[0].id }, A.token)).error === 'captcha_required')
  await setCaptchaRequired(false)
  const rl = await call('discussions.create', { title: 'Rate limited post', body: 'Body long enough', categoryId: cat[0].id }, A.token)
  ok('discussion creation is rate limited (5 per hour)', rl.status === 429 && rl.error === 'rate_limited')
  await db.run("DELETE FROM nl_rate_events WHERE action = 'create_discussion'")
  ok('limit resets once the window passes', (await call('discussions.create', { title: 'After the window', body: 'Body long enough', categoryId: cat[0].id }, A.token)).status === 200)
  // simulate window expiry rather than deleting
  await db.run("UPDATE nl_rate_events SET created_at = ? WHERE action = 'create_discussion'", [nowMinus(2 * 3_600_000)])
  ok('old rate events no longer count', (await call('discussions.create', { title: 'Window has passed', body: 'Body long enough', categoryId: cat[0].id }, A.token)).status === 200)
}

// ================================================================ 8. catalogue (admin only)
const record = {
  id: 'test-case-one', region: 'IN-MH', title: 'Test case one', shortTitle: 'Test one', caseNumber: 'X 1 of 2020', courtIds: ['bhc-principal'], sources: [{ id: 's1', label: 'Source', url: 'https://example.org/judgment', publisher: 'Example', kind: 'official' }],
  timeline: [], verification: { level: 'partly-verified', checkedOn: '2026-12-26', notes: [], unverified: ['everything else'] },
}
{
  ok('a normal user cannot add a case', (await call('admin.upsertCase', { record }, A.token)).status === 403)
  ok('a moderator cannot add a case', (await call('admin.upsertCase', { record }, B.token)).status === 403)
  ok('anonymous cannot add a case', (await call('admin.upsertCase', { record })).status === 401)
  const bad = [{ ...record, id: 'X' }, { ...record, region: 'UK' }, { ...record, sources: [] }, { ...record, sources: [{ url: 'http://insecure.example/x' }] }, { ...record, verification: { level: 'maybe', unverified: [] } }, { ...record, courtIds: [] }, 'nope']
  for (const r of bad) ok('invalid case record refused', (await call('admin.upsertCase', { record: r }, BOSS.token)).status === 400)
  ok('admin saves a draft case', (await call('admin.upsertCase', { record, status: 'draft' }, BOSS.token)).data === 'test-case-one')
  ok('drafts are not public', (await call('catalogue.published')).data.cases.length === 0)
  ok('re-saving is idempotent (one row)', (await call('admin.upsertCase', { record, status: 'draft' }, BOSS.token)).status === 200 && (await db.all('SELECT * FROM nl_cases')).length === 1)
  ok('admin publishes', (await call('admin.setCaseStatus', { id: 'test-case-one', status: 'published' }, BOSS.token)).status === 200)
  const pub = (await call('catalogue.published')).data
  ok('published case is public, with its record', pub.cases.length === 1 && pub.cases[0].record.title === 'Test case one')
  const an = await call('admin.saveAnalysis', { caseId: 'test-case-one', model: 'deepseek-chat', content: { observations: [{ id: 'ai-1', text: 'x'.repeat(40) }] }, dropped: 2 }, BOSS.token)
  ok('analysis saved as a draft', an.status === 200)
  ok('draft analyses are not public', (await call('catalogue.published')).data.analyses.length === 0)
  ok('analysis for a missing case refused', (await call('admin.saveAnalysis', { caseId: 'missing-case', model: 'm', content: {} }, BOSS.token)).status === 404)
  await call('admin.setAnalysisStatus', { id: an.data, status: 'published' }, BOSS.token)
  ok('published analysis becomes public', (await call('catalogue.published')).data.analyses.length === 1)
  await call('admin.setCaseStatus', { id: 'test-case-one', status: 'draft' }, BOSS.token)
  ok('an analysis never shows without its published case', (await call('catalogue.published')).data.analyses.length === 0)
  await call('admin.setCaseStatus', { id: 'test-case-one', status: 'published' }, BOSS.token)
  ok('admin list shows observation counts', (await call('admin.analyses', {}, BOSS.token)).data[0].observations === 1)
  const rec2 = { ...record, id: 'test-case-two', title: 'Test case two' }
  await call('admin.upsertCase', { record: rec2, status: 'published' }, BOSS.token)
  ok('link two cases', (await call('admin.linkCases', { from: 'test-case-one', to: 'test-case-two', relation: 'appeal-from', status: 'suggested' }, BOSS.token)).status === 200)
  ok('a case cannot link to itself', (await call('admin.linkCases', { from: 'test-case-one', to: 'test-case-one', relation: 'related', status: 'verified' }, BOSS.token)).status === 400)
  ok('re-linking is idempotent', (await call('admin.linkCases', { from: 'test-case-one', to: 'test-case-two', relation: 'appeal-from', status: 'admin-confirmed' }, BOSS.token)).status === 200 && (await call('admin.links', {}, BOSS.token)).data.length === 1)
  // a document stays when its case is deleted
  await serviceDoc({ case_id: 'test-case-two', court: 'Bombay High Court', content_hash: 'a'.repeat(64), drive_file_id: 'driveFileId_000001', source_url: 'https://example.org/j2' })
  ok('delete needs the exact id as confirmation', (await call('admin.deleteCase', { id: 'test-case-two', confirm: 'nope' }, BOSS.token)).error === 'confirmation_mismatch')
  ok('admin deletes a case', (await call('admin.deleteCase', { id: 'test-case-two', confirm: 'test-case-two' }, BOSS.token)).status === 200)
  const doc = await db.one("SELECT case_id, drive_file_id FROM nl_documents WHERE content_hash = ?", ['a'.repeat(64)])
  ok('the stored document survives case deletion (case link cleared)', doc && doc.case_id === null && doc.drive_file_id === 'driveFileId_000001')
  ok('links to the deleted case are gone', (await call('admin.links', {}, BOSS.token)).data.length === 0)
  ok('the audit trail records admin actions', (await db.all('SELECT * FROM nl_admin_audit')).length >= 6)
  // storage config
  ok('normal user cannot read storage config', (await call('admin.storageGet', {}, A.token)).status === 403)
  ok('invalid Drive folder id refused', (await call('admin.storageSet', { rootFolderId: 'has spaces!', ownerLabel: 'x' }, BOSS.token)).status === 400)
  ok('valid folder id saved and marks configured', (await call('admin.storageSet', { rootFolderId: '1AbCdEfGhIjKlMnOpQ', ownerLabel: 'personal account A' }, BOSS.token)).status === 200 && (await call('admin.storageGet', {}, BOSS.token)).data.apps_script_status === 'configured')
}
async function serviceDoc(p) {
  const res = await handleRequest(new Request('https://api.example.workers.dev/sync', { method: 'POST', headers: { 'x-nyayalens-secret': env.APPS_SCRIPT_SHARED_SECRET }, body: JSON.stringify({ action: 'upsert_document', payload: p }) }), env, db)
  return res.json()
}

// ================================================================ 9. Apps Script sync endpoint
{
  const post = (action, payload, secret = env.APPS_SCRIPT_SHARED_SECRET) => handleRequest(new Request('https://api.example.workers.dev/sync', { method: 'POST', headers: { 'x-nyayalens-secret': secret }, body: JSON.stringify({ action, payload }) }), env, db).then(async (r) => ({ status: r.status, j: await r.json() }))
  ok('sync refuses a missing or wrong secret', (await post('set_status', { status: 'authorised' }, 'wrong')).status === 401)
  const hash = 'b'.repeat(64)
  const first = await post('upsert_document', { court: 'Supreme Court', case_title: 'T', content_hash: hash, drive_file_id: 'driveFileId_000002', source_url: 'https://example.org/j3', mime_type: 'application/pdf', file_size: 1234 })
  ok('first upsert creates a document', first.j.created === true)
  const second = await post('upsert_document', { content_hash: hash, drive_file_id: 'driveFileId_000002', source_url: 'https://example.org/j3' })
  ok('the same hash resolves to the same row (duplicate detection)', second.j.created === false && second.j.id === first.j.id)
  ok('only one row exists for it', (await db.all('SELECT * FROM nl_documents WHERE content_hash = ?', [hash])).length === 1)
  const upd = await post('upsert_document', { drive_file_id: 'driveFileId_000002', text_extraction_status: 'done', extracted_text_file_id: 'extractedFile_0003' })
  ok('a later update records extraction status', upd.j.created === false && (await db.one('SELECT text_extraction_status FROM nl_documents WHERE id = ?', [first.j.id])).text_extraction_status === 'done')
  ok('malformed identifiers are rejected', (await post('upsert_document', { drive_file_id: '../../etc/passwd' })).status === 422)
  ok('non-https source is rejected', (await post('upsert_document', { source_url: 'http://x.example/a' })).status === 422)
  ok('invalid document type is rejected', (await post('upsert_document', { document_type: 'weird' })).status === 422)
  const job = await post('record_job', { kind: 'store', status: 'running' })
  ok('job recorded', typeof job.j.jobId === 'string')
  ok('job updated on retry/failure', (await post('record_job', { kind: 'store', status: 'failed', error: 'boom', jobId: job.j.jobId })).j.jobId === job.j.jobId && (await db.one('SELECT attempts, last_error FROM nl_processing_jobs WHERE id = ?', [job.j.jobId])).attempts === 1)
  ok('invalid job kind rejected', (await post('record_job', { kind: 'launch', status: 'running' })).status === 422)
  ok('storage status updated', (await post('set_status', { status: 'authorised', collection: true })).status === 200 && (await db.one('SELECT apps_script_status, last_collection_at FROM nl_storage_config')).apps_script_status === 'authorised')
  ok('bad status rejected', (await post('set_status', { status: 'hacked' })).status === 422)
  ok('unknown action rejected', (await post('drop_everything', {})).status === 400)
  ok('documents are visible to admin only', (await call('admin.documents', {}, A.token)).status === 403 && (await call('admin.documents', {}, BOSS.token)).data.length >= 2)
  ok('jobs visible to admin only', (await call('admin.jobs', {}, A.token)).status === 403 && (await call('admin.jobs', {}, BOSS.token)).data.length >= 1)
}

// ================================================================ 10. AI window and Drive bridge (stubbed model)
{
  ok('chat needs sign-in', (await call('ai.chat', { question: 'What is this?' })).status === 401)
  deepseekReply = 'The catalogue says X.'
  const chat = await call('ai.chat', { question: 'Which case concerns cheques?', context: [{ id: 'dashrath', summary: 'cheque dishonour' }] }, A.token)
  ok('signed-in user gets an answer', chat.status === 200 && chat.data.answer === 'The catalogue says X.')
  ok('short question refused', (await call('ai.chat', { question: 'hi' }, A.token)).status === 400)
  await db.run("DELETE FROM nl_rate_events WHERE action = 'ai_chat'")
  for (let i = 0; i < 30; i++) await call('ai.chat', { question: 'Another question here' }, A.token)
  ok('AI use is rate limited for ordinary users', (await call('ai.chat', { question: 'One too many' }, A.token)).status === 429)
  ok('non-admin cannot identify cases', (await call('ai.identify', { query: 'x' }, A.token)).status === 403)
  ok('non-admin cannot draft', (await call('ai.draft', { candidate: {} }, B.token)).status === 403)
  ok('non-admin cannot analyse', (await call('ai.analyze', { text: 'x'.repeat(900) }, A.token)).status === 403)
  ok('non-admin cannot use the Drive bridge', (await call('drive.request', { action: 'ping' }, A.token)).status === 403)

  ok('analysis without text is refused', (await call('ai.analyze', { text: 'too short' }, BOSS.token)).status === 400)
  ok('a source URL outside the allow-list is refused', (await call('ai.analyze', { url: 'https://evil.example/j' }, BOSS.token)).status === 422)
  ok('a private-address URL is refused', (await call('ai.analyze', { url: 'https://127.0.0.1/j' }, BOSS.token)).status === 422)
  const text = 'Judgment of the Court.\n' + Array.from({ length: 40 }, (_, i) => `${i + 1}. This is numbered paragraph ${i + 1} of the judgment and it discusses the provision at length so that it passes the minimum size.`).join('\n')
  deepseekReply = JSON.stringify({ observations: [
    { section: 'analysis', dimension: 'reasoning', kind: 'legal-interpretation', text: 'The court read the provision narrowly at paragraph 12 of its reasons.', paragraph: { paras: '12' }, quote: 'numbered paragraph 12 of the judgment', confidence: 'high' },
    { section: 'analysis', dimension: 'precedent', kind: 'verified-fact', text: 'This cites paragraph 999, which does not exist in the text at all.', paragraph: { paras: '999' } },
    { section: 'analysis', dimension: 'procedure', kind: 'verified-fact', text: 'A verified fact with no paragraph is downgraded to an AI observation.', paragraph: null },
    { section: 'analysis', dimension: 'reasoning', kind: 'ai-observation', text: 'An observation with an invented quotation that must be removed.', paragraph: { paras: '3' }, quote: 'words that never appear anywhere' },
  ] })
  const an = await call('ai.analyze', { text, label: 'Test', region: 'IN-MH' }, BOSS.token)
  ok('analysis runs on supplied text', an.status === 200 && an.data.observations.length === 3, an.text.slice(0, 200))
  ok('a paragraph that does not exist is dropped', an.data.dropped === 1 && !an.data.observations.some((o) => o.paragraph?.paras === '999'))
  ok('verified-fact without a paragraph is downgraded', an.data.downgraded === 1 && an.data.observations.find((o) => /no paragraph/.test(o.text)).kind === 'ai-observation')
  ok('invented quotes are removed', an.data.quotesRemoved === 1 && an.data.observations.find((o) => o.paragraph?.paras === '3').quote === null)
  ok('a real quote is kept', an.data.observations.find((o) => o.paragraph?.paras === '12').quote?.includes('numbered paragraph 12'))

  deepseekReply = JSON.stringify({ candidates: [{ title: 'Some Case v State', caseNumber: 'Appeal 1 of 2020', court: 'Supreme Court', decisionDate: '2020-01-01', region: 'IN-MH', petitioners: [], respondents: [], notes: '' }], questions: [] })
  const idn = await call('ai.identify', { query: 'Some Case', pastedText: 'Some Case v State. ' + 'Appeal 1 of 2020 before the Supreme Court. '.repeat(10) }, BOSS.token)
  ok('identify checks candidate fields against the pasted source', idn.status === 200 && idn.data.candidates[0].verification.status.caseNumber === 'found' && idn.data.candidates[0].verification.status.decisionDate !== 'found')
  const idn2 = await call('ai.identify', { query: 'Some Case' }, BOSS.token)
  ok('with no source text the answer is labelled unverified', idn2.status === 200 && !!idn2.data.warning && idn2.data.candidates[0].verification.anyChecked === false)
  deepseekReply = 'not json at all'
  ok('a non-JSON model answer fails safely', (await call('ai.identify', { query: 'Some Case' }, BOSS.token)).status >= 400)

  // Drive bridge
  ok('Drive bridge reports "not configured" honestly', (await handleRequest(new Request('https://api.example.workers.dev/api/drive.request', { method: 'POST', headers: { Authorization: `Bearer ${BOSS.token}` }, body: JSON.stringify({ action: 'ping' }) }), { ...env, APPS_SCRIPT_URL: undefined }, db)).status === 503)
  const envDrive = { ...env, APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfy/exec' }
  const drive = async (body) => { const r = await handleRequest(new Request('https://api.example.workers.dev/api/drive.request', { method: 'POST', headers: { Authorization: `Bearer ${BOSS.token}` }, body: JSON.stringify(body) }), envDrive, db); return { status: r.status, ...(await r.json()) } }
  appsScriptReply = { ok: true, rootFolderId: 'root' }
  ok('ping passes through', (await drive({ action: 'ping' })).data.ok === true)
  ok('unknown drive action refused', (await drive({ action: 'format_drive' })).status === 400)
  ok('store refuses a host outside the allow-list', (await drive({ action: 'store_from_url', url: 'https://evil.example/a.pdf' })).status === 422)
  ok('store refuses http', (await drive({ action: 'store_from_url', url: 'http://indiankanoon.org/doc/1/' })).status === 422)
  appsScriptReply = { ok: true, file: { driveFileId: 'driveFileId_000009', driveFolderId: 'folderId_0000009', mimeType: 'application/pdf', fileSize: 999, contentHash: 'c'.repeat(64) } }
  const st1 = await drive({ action: 'store_from_url', url: 'https://indiankanoon.org/doc/1/', caseId: 'test-case-one', caseTitle: 'T', court: 'Supreme Court' })
  ok('store records the document and returns the Drive file id', st1.data.ok === true && st1.data.driveFileId === 'driveFileId_000009' && st1.data.duplicate === false)
  const st2 = await drive({ action: 'store_from_url', url: 'https://indiankanoon.org/doc/1/', caseId: 'test-case-one', caseTitle: 'T', court: 'Supreme Court' })
  ok('storing the same document again is a duplicate, not a second row', st2.data.duplicate === true && (await db.all("SELECT * FROM nl_documents WHERE content_hash = ?", ['c'.repeat(64)])).length === 1)
  appsScriptReply = { ok: true, status: 'done', extractedTextFileId: 'extractedFile_0004', characters: 5000, text: text }
  const ex = await drive({ action: 'extract_text', driveFileId: 'driveFileId_000009', returnText: true })
  ok('extract_text returns the text for analysis', ex.data.ok === true && ex.data.result.text === text && ex.data.result.secret === undefined)
  appsScriptReply = { ok: false, error: 'source_refused_403', retryable: false }
  ok('a refused source is reported, not bypassed', (await drive({ action: 'store_from_url', url: 'https://indiankanoon.org/doc/2/' })).data.ok === false)
}

// ================================================================ 11. data hygiene
{
  const everything = JSON.stringify([
    (await call('discussions.search', {})).data, (await call('comments.list', { discussionId: D1 })).data, (await call('categories.list')).data, (await call('catalogue.published')).data, (await call('me.get', {}, A.token)).data,
  ])
  ok('no email address appears in any public or self response', !/@example\.com/.test(everything))
  ok('no google id appears in responses', !/sub-alice|sub-bob/.test(everything))
  ok('errors do not leak SQL', !/SQLITE|constraint failed/i.test((await call('discussions.create', { title: 'x', body: 'y' }, A.token)).text))
  ok('every table has the nl_ prefix', (await db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).every((t) => t.name.startsWith('nl_')))
  ok('indexes have the nl_ prefix too', (await db.all("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'")).every((t) => t.name.startsWith('nl_')))
  ok('the schema file can be applied twice (re-runnable)', !db.d || (() => { try { db.d.exec(readFileSync(new URL('../schema/0001_nl_schema.sql', import.meta.url), 'utf8')); return true } catch (e) { console.log(e.message); return false } })())
}

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
