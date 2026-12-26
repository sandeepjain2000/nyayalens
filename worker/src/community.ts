// Community handlers. Each one enforces what the old database functions and policies enforced: signed-in active user, confirmed display name,
// CAPTCHA pass, rate limit, length limits and ownership. There is no other write path to these tables.
import { isUniqueViolation } from './db.ts'
import { cleanName, myProfile } from './auth.ts'
import {
  ApiError, cleanList, cleanText, consumeCaptcha, isModerator, likeEscape, needModerator, needPosting, needUser, nowIso, parseJsonArray, rateLimit, uuid,
  type Ctx, type Env,
} from './util.ts'

type Handler = (c: Ctx) => Promise<unknown>
const S = (v: unknown) => (typeof v === 'string' ? v : '')
const N = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)

// ---------------------------------------------------------------- shared SELECTs (masked: no email, no private columns)

const DISC_SQL = `SELECT d.id, d.title, d.body, d.category_id, c.name AS category_name, c.slug AS category_slug, d.region,
  d.judgment_ref, d.judgment_title, d.court_label, d.paragraph_ref, d.observation_ref, d.provisions, d.citations,
  d.author_id, u.display_name AS author_name, CASE WHEN u.show_avatar = 1 THEN u.avatar_url END AS author_avatar, d.status,
  (SELECT COUNT(*) FROM nl_comments x WHERE x.discussion_id = d.id AND x.status = 'published') AS comment_count,
  (SELECT COUNT(*) FROM nl_reactions r WHERE r.discussion_id = d.id AND r.kind = 'support') AS support_count,
  d.created_at, d.updated_at, d.last_activity_at
  FROM nl_discussions d JOIN nl_categories c ON c.id = d.category_id JOIN nl_users u ON u.id = d.author_id
  WHERE d.status IN ('published', 'locked')`

const mapDisc = (r: Record<string, any>) => ({ ...r, provisions: parseJsonArray(r.provisions), citations: parseJsonArray(r.citations) })

const COMMENT_SQL = `SELECT cm.id, cm.discussion_id, cm.parent_id, cm.depth, cm.author_id, u.display_name AS author_name,
  CASE WHEN u.show_avatar = 1 THEN u.avatar_url END AS author_avatar,
  CASE WHEN cm.status = 'published' THEN cm.body END AS body, cm.stance, cm.paragraph_ref, cm.status,
  (SELECT COUNT(*) FROM nl_reactions r WHERE r.comment_id = cm.id AND r.kind = 'support') AS support_count,
  cm.edited, cm.created_at, cm.updated_at
  FROM nl_comments cm JOIN nl_users u ON u.id = cm.author_id JOIN nl_discussions d ON d.id = cm.discussion_id
  WHERE d.status IN ('published', 'locked')`

// ---------------------------------------------------------------- public reads

const categoriesList: Handler = async (c) => {
  const rows = await c.db.all('SELECT id, slug, name, description, display_order, is_active FROM nl_categories ' + (isModerator(c) ? '' : 'WHERE is_active = 1 ') + 'ORDER BY display_order, id')
  return rows.map((r) => ({ ...r, is_active: !!r.is_active }))
}

const categoryCounts: Handler = async (c) => {
  const rows = await c.db.all("SELECT category_id, COUNT(*) AS n FROM nl_discussions WHERE status IN ('published', 'locked') GROUP BY category_id")
  return Object.fromEntries(rows.map((r) => [r.category_id, r.n]))
}

const discussionsSearch: Handler = async (c) => {
  const b = c.body
  const where: string[] = []
  const a: (string | number | null)[] = []
  const q = cleanText(b.q)
  if (typeof b.category === 'number') { where.push('x.category_id = ?'); a.push(b.category) }
  if (b.region === 'IN-MH' || b.region === 'US-CA') { where.push('x.region = ?'); a.push(b.region) }
  const court = cleanText(b.court)
  if (court) { where.push("x.court_label LIKE ? ESCAPE '\\'"); a.push(`%${likeEscape(court)}%`) }
  if (typeof b.from === 'string' && b.from) { where.push('x.created_at >= ?'); a.push(b.from) }
  if (typeof b.to === 'string' && b.to) { where.push('x.created_at < ?'); a.push(b.to) }
  if (q) {
    const like = `%${likeEscape(q)}%`
    where.push(`(x.title LIKE ? ESCAPE '\\' OR x.body LIKE ? ESCAPE '\\' OR COALESCE(x.judgment_title,'') LIKE ? ESCAPE '\\' OR COALESCE(x.court_label,'') LIKE ? ESCAPE '\\'
      OR x.provisions LIKE ? ESCAPE '\\' OR x.citations LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM nl_comments m WHERE m.discussion_id = x.id AND m.status = 'published' AND m.body LIKE ? ESCAPE '\\'))`)
    a.push(like, like, like, like, like, like, like)
  }
  const order = b.sort === 'active' ? 'x.last_activity_at DESC' : b.sort === 'supported' ? 'x.support_count DESC, x.created_at DESC' : 'x.created_at DESC'
  const limit = Math.min(Math.max(N(b.limit, 20), 1), 50), offset = Math.max(N(b.offset, 0), 0)
  const rows = await c.db.all(`SELECT x.* FROM (${DISC_SQL}) x ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, a)
  return rows.map(mapDisc)
}

const discussionsList: Handler = async (c) => {
  const b = c.body
  const col = { created_at: 'x.created_at', comment_count: 'x.comment_count', support_count: 'x.support_count', last_activity_at: 'x.last_activity_at' }[S(b.order) as 'created_at'] ?? 'x.created_at'
  const where: string[] = []
  const a: (string | number | null)[] = []
  if (b.commented === true) where.push('x.comment_count > 0')
  if (typeof b.courtLike === 'string' && b.courtLike) { where.push("x.court_label LIKE ? ESCAPE '\\'"); a.push(`%${likeEscape(b.courtLike)}%`) }
  if (b.region === 'IN-MH' || b.region === 'US-CA') { where.push('x.region = ?'); a.push(b.region) }
  const limit = Math.min(Math.max(N(b.limit, 5), 1), 50)
  return (await c.db.all(`SELECT x.* FROM (${DISC_SQL}) x ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${col} DESC LIMIT ${limit}`, a)).map(mapDisc)
}

const discussionsGet: Handler = async (c) => {
  const r = await c.db.one(`SELECT x.* FROM (${DISC_SQL}) x WHERE x.id = ?`, [S(c.body.id)])
  return r ? mapDisc(r) : null
}
const discussionsForJudgment: Handler = async (c) =>
  (await c.db.all(`SELECT x.* FROM (${DISC_SQL}) x WHERE x.judgment_ref = ? ORDER BY x.last_activity_at DESC LIMIT 50`, [S(c.body.ref)])).map(mapDisc)
const obsCounts: Handler = async (c) => {
  const rows = await c.db.all("SELECT observation_ref, COUNT(*) AS n FROM nl_discussions WHERE judgment_ref = ? AND observation_ref IS NOT NULL AND status IN ('published','locked') GROUP BY observation_ref", [S(c.body.ref)])
  return Object.fromEntries(rows.map((r) => [r.observation_ref, r.n]))
}
const commentsList: Handler = async (c) =>
  (await c.db.all(`${COMMENT_SQL} AND cm.discussion_id = ? ORDER BY cm.created_at`, [S(c.body.discussionId)])).map((r) => ({ ...r, edited: !!r.edited }))

// ---------------------------------------------------------------- profile and notifications

const meGet: Handler = async (c) => myProfile(c.db, needUser(c).id)

const meSetName: Handler = async (c) => {
  const u = needUser(c)
  const name = cleanName(c.body.name)
  await rateLimit(c.db, u.id, 'set_display_name', 10, 86_400_000)
  try { await c.db.run('UPDATE nl_users SET display_name = ?, display_name_confirmed = 1, show_avatar = ? WHERE id = ?', [name, c.body.showAvatar ? 1 : 0, u.id]) }
  catch (e) { if (isUniqueViolation(e)) throw new ApiError(409, 'display_name_taken'); throw e }
  return { ok: true }
}

const meCounts: Handler = async (c) => {
  const u = needUser(c)
  const d = await c.db.one("SELECT COUNT(*) AS n FROM nl_discussions WHERE author_id = ? AND status IN ('published','locked')", [u.id])
  const m = await c.db.one("SELECT COUNT(*) AS n FROM nl_comments WHERE author_id = ? AND status = 'published'", [u.id])
  return { discussions: d?.n ?? 0, comments: m?.n ?? 0 }
}

const notificationsList: Handler = async (c) =>
  (await c.db.all('SELECT id, type, discussion_id, comment_id, message, read, created_at FROM nl_notifications WHERE recipient_id = ? ORDER BY created_at DESC LIMIT 60', [needUser(c).id])).map((r) => ({ ...r, read: !!r.read }))
const notificationsUnread: Handler = async (c) => ((await c.db.one('SELECT COUNT(*) AS n FROM nl_notifications WHERE recipient_id = ? AND read = 0', [needUser(c).id]))?.n ?? 0)
const notificationsMarkRead: Handler = async (c) => {
  const u = needUser(c)
  const ids = Array.isArray(c.body.ids) ? c.body.ids.filter((x): x is string => typeof x === 'string').slice(0, 100) : null
  if (ids && ids.length) await c.db.run(`UPDATE nl_notifications SET read = 1 WHERE recipient_id = ? AND read = 0 AND id IN (${ids.map(() => '?').join(',')})`, [u.id, ...ids])
  else if (!ids) await c.db.run('UPDATE nl_notifications SET read = 1 WHERE recipient_id = ? AND read = 0', [u.id])
  return { ok: true }
}

const myReactions: Handler = async (c) => {
  const u = needUser(c)
  const id = S(c.body.discussionId)
  const d = await c.db.one("SELECT 1 AS x FROM nl_reactions WHERE user_id = ? AND discussion_id = ? AND kind = 'support'", [u.id, id])
  const cs = await c.db.all("SELECT r.comment_id FROM nl_reactions r JOIN nl_comments m ON m.id = r.comment_id WHERE r.user_id = ? AND m.discussion_id = ? AND r.kind = 'support'", [u.id, id])
  return { discussion: !!d, comments: cs.map((r) => r.comment_id as string) }
}

// ---------------------------------------------------------------- writes

const discussionsCreate: Handler = async (c) => {
  const u = needPosting(c)
  const b = c.body
  const title = cleanText(b.title), body = cleanText(b.body)
  if (!title || title.length < 5 || title.length > 200 || !body || body.length < 10 || body.length > 10000) throw new ApiError(400, 'invalid_input')
  const region = S(b.region) || 'IN-MH'
  if (region !== 'IN-MH' && region !== 'US-CA') throw new ApiError(400, 'invalid_input')
  const cat = await c.db.one('SELECT id FROM nl_categories WHERE id = ? AND is_active = 1', [N(b.categoryId, -1)])
  if (!cat) throw new ApiError(400, 'invalid_category')
  const field = (v: unknown, max: number) => { const s = cleanText(v); if (s && s.length > max) throw new ApiError(400, 'invalid_input'); return s }
  const provisions = cleanList(b.provisions, 10, 200), citations = cleanList(b.citations, 10, 200)
  const refs = [field(b.judgmentRef, 120), field(b.judgmentTitle, 300), field(b.courtLabel, 120), field(b.paragraphRef, 60), field(b.observationRef, 120)]
  await consumeCaptcha(c, u.id)
  await rateLimit(c.db, u.id, 'create_discussion', 5, 3_600_000)
  const id = uuid(), t = nowIso()
  await c.db.run(
    `INSERT INTO nl_discussions (id, title, body, category_id, region, judgment_ref, judgment_title, court_label, paragraph_ref, observation_ref, provisions, citations, author_id, created_at, updated_at, last_activity_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, title, body, cat.id as number, region, ...refs, JSON.stringify(provisions), JSON.stringify(citations), u.id, t, t, t])
  return id
}

const discussionsEdit: Handler = async (c) => {
  const u = needPosting(c)
  const title = cleanText(c.body.title), body = cleanText(c.body.body)
  if (!title || title.length < 5 || title.length > 200 || !body || body.length < 10 || body.length > 10000) throw new ApiError(400, 'invalid_input')
  await rateLimit(c.db, u.id, 'edit', 30, 3_600_000)
  const r = await c.db.run("UPDATE nl_discussions SET title = ?, body = ?, updated_at = ? WHERE id = ? AND author_id = ? AND status = 'published'", [title, body, nowIso(), S(c.body.id), u.id])
  if (r.changes === 0) throw new ApiError(403, 'not_allowed')
  return { ok: true }
}

const discussionsDelete: Handler = async (c) => {
  const u = needUser(c)
  const r = await c.db.run("UPDATE nl_discussions SET status = 'deleted', updated_at = ? WHERE id = ? AND author_id = ? AND status IN ('published','locked')", [nowIso(), S(c.body.id), u.id])
  if (r.changes === 0) throw new ApiError(403, 'not_allowed')
  return { ok: true }
}

async function notify(c: Ctx, recipient: string, actor: string, type: string, discussionId: string, commentId: string | null, message: string) {
  await c.db.run('INSERT INTO nl_notifications (id, recipient_id, actor_id, type, discussion_id, comment_id, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [uuid(), recipient, actor, type, discussionId, commentId, message, nowIso()])
}

const commentsCreate: Handler = async (c) => {
  const u = needPosting(c)
  const b = c.body
  const body = cleanText(b.body)
  if (!body || body.length > 5000) throw new ApiError(400, 'invalid_input')
  const disc = await c.db.one('SELECT id, title, author_id, status, observation_ref FROM nl_discussions WHERE id = ?', [S(b.discussionId)])
  if (!disc || disc.status !== 'published') throw new ApiError(409, 'discussion_closed')
  const stance = b.stance === null || b.stance === undefined ? null : S(b.stance)
  if (stance !== null && (!disc.observation_ref || !['support', 'challenge', 'supplement'].includes(stance))) throw new ApiError(400, 'invalid_input')
  const para = cleanText(b.paragraphRef)
  if (para && para.length > 60) throw new ApiError(400, 'invalid_input')
  let depth = 0
  let parent: Record<string, any> | null = null
  if (b.parentId) {
    parent = await c.db.one('SELECT id, discussion_id, depth, status, author_id FROM nl_comments WHERE id = ?', [S(b.parentId)])
    if (!parent || parent.discussion_id !== disc.id || parent.status !== 'published') throw new ApiError(400, 'invalid_parent')
    if ((parent.depth as number) >= 5) throw new ApiError(400, 'max_depth')
    depth = (parent.depth as number) + 1
  }
  const dup = await c.db.one('SELECT 1 AS x FROM nl_comments WHERE author_id = ? AND discussion_id = ? AND body = ? AND created_at > ?', [u.id, disc.id as string, body, new Date(Date.now() - 60_000).toISOString()])
  if (dup) throw new ApiError(409, 'duplicate_submission')
  await consumeCaptcha(c, u.id)
  await rateLimit(c.db, u.id, 'create_comment', 20, 3_600_000)
  const id = uuid(), t = nowIso()
  await c.db.batch([
    { sql: 'INSERT INTO nl_comments (id, discussion_id, parent_id, depth, author_id, body, stance, paragraph_ref, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', args: [id, disc.id as string, parent ? (parent.id as string) : null, depth, u.id, body, stance, para, t, t] },
    { sql: 'UPDATE nl_discussions SET last_activity_at = ? WHERE id = ?', args: [t, disc.id as string] },
  ])
  const title = String(disc.title).slice(0, 80)
  const parentAuthor = parent ? (parent.author_id as string) : null
  if (parentAuthor && parentAuthor !== u.id) await notify(c, parentAuthor, u.id, 'reply', disc.id as string, id, `${u.display_name} replied to your comment in "${title}"`)
  if (disc.author_id !== u.id && disc.author_id !== parentAuthor) await notify(c, disc.author_id as string, u.id, 'comment', disc.id as string, id, `${u.display_name} commented on your discussion "${title}"`)
  return id
}

const commentsEdit: Handler = async (c) => {
  const u = needPosting(c)
  const body = cleanText(c.body.body)
  if (!body || body.length > 5000) throw new ApiError(400, 'invalid_input')
  await rateLimit(c.db, u.id, 'edit', 30, 3_600_000)
  const r = await c.db.run("UPDATE nl_comments SET body = ?, edited = 1, updated_at = ? WHERE id = ? AND author_id = ? AND status = 'published'", [body, nowIso(), S(c.body.id), u.id])
  if (r.changes === 0) throw new ApiError(403, 'not_allowed')
  return { ok: true }
}
const commentsDelete: Handler = async (c) => {
  const u = needUser(c)
  const r = await c.db.run("UPDATE nl_comments SET status = 'deleted', updated_at = ? WHERE id = ? AND author_id = ? AND status = 'published'", [nowIso(), S(c.body.id), u.id])
  if (r.changes === 0) throw new ApiError(403, 'not_allowed')
  return { ok: true }
}

const reactionsToggle: Handler = async (c) => {
  const u = needPosting(c)
  const d = typeof c.body.discussionId === 'string' ? c.body.discussionId : null
  const m = typeof c.body.commentId === 'string' ? c.body.commentId : null
  const kind = S(c.body.kind)
  if ((d === null) === (m === null) || !['support', 'like'].includes(kind)) throw new ApiError(400, 'invalid_input')
  await rateLimit(c.db, u.id, 'reaction', 60, 3_600_000)
  let target: Record<string, any> | null
  if (d) target = await c.db.one("SELECT id, author_id, title FROM nl_discussions WHERE id = ? AND status IN ('published','locked')", [d])
  else target = await c.db.one("SELECT m.author_id, m.discussion_id, x.title FROM nl_comments m JOIN nl_discussions x ON x.id = m.discussion_id WHERE m.id = ? AND m.status = 'published' AND x.status IN ('published','locked')", [m!])
  if (!target) throw new ApiError(404, 'not_found')
  const ex = await c.db.one(`SELECT id FROM nl_reactions WHERE user_id = ? AND kind = ? AND ${d ? 'discussion_id' : 'comment_id'} = ?`, [u.id, kind, (d ?? m)!])
  if (ex) { await c.db.run('DELETE FROM nl_reactions WHERE id = ?', [ex.id as string]); return false }
  try { await c.db.run('INSERT INTO nl_reactions (id, user_id, discussion_id, comment_id, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)', [uuid(), u.id, d, m, kind, nowIso()]) }
  catch (e) { if (isUniqueViolation(e)) return true; throw e }
  if (target.author_id !== u.id) await notify(c, target.author_id as string, u.id, 'reaction', (d ?? target.discussion_id) as string, m, `${u.display_name} reacted to your contribution in "${String(target.title).slice(0, 80)}"`)
  return true
}

const reportsCreate: Handler = async (c) => {
  const u = needUser(c)
  const d = typeof c.body.discussionId === 'string' ? c.body.discussionId : null
  const m = typeof c.body.commentId === 'string' ? c.body.commentId : null
  if ((d === null) === (m === null)) throw new ApiError(400, 'invalid_input')
  await rateLimit(c.db, u.id, 'report', 10, 86_400_000)
  const exists = d ? await c.db.one('SELECT 1 AS x FROM nl_discussions WHERE id = ?', [d]) : await c.db.one('SELECT 1 AS x FROM nl_comments WHERE id = ?', [m!])
  if (!exists) throw new ApiError(404, 'not_found')
  const id = uuid()
  try {
    await c.db.run('INSERT INTO nl_reports (id, reporter_id, discussion_id, comment_id, reason, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, u.id, d, m, S(c.body.reason), (cleanText(c.body.description) ?? '').slice(0, 2000), nowIso()])
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'already_reported')
    throw new ApiError(400, 'invalid_input')   // reason outside the allowed list
  }
  return id
}

// ---------------------------------------------------------------- CAPTCHA (server-side verification with Cloudflare)

const captchaVerify: Handler = async (c) => {
  const u = needUser(c)
  const token = S(c.body.token)
  if (token.length < 10 || token.length > 4096) throw new ApiError(400, 'bad_request')
  if (!c.env.TURNSTILE_SECRET_KEY) throw new ApiError(503, 'captcha_not_configured', 'CAPTCHA is not configured on the server')
  await rateLimit(c.db, u.id, 'captcha_verify', 30, 3_600_000)
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ secret: c.env.TURNSTILE_SECRET_KEY, response: token, ...(c.ip ? { remoteip: c.ip } : {}) }),
  })
  const out = (await res.json().catch(() => ({}))) as { success?: boolean }
  if (!res.ok || out.success !== true) {
    await c.db.run('INSERT INTO nl_abuse_events (user_id, kind, detail, created_at) VALUES (?, ?, ?, ?)', [u.id, 'captcha_failed', 'turnstile rejected token', nowIso()])
    throw new ApiError(400, 'captcha_failed')
  }
  await c.db.run('INSERT INTO nl_captcha_passes (id, user_id, expires_at, max_uses, created_at) VALUES (?, ?, ?, 5, ?)', [uuid(), u.id, new Date(Date.now() + 10 * 60_000).toISOString(), nowIso()])
  return { ok: true }
}

// ---------------------------------------------------------------- moderation

async function logAction(c: Ctx, action: string, type: string, target: string, note: unknown) {
  await c.db.run('INSERT INTO nl_moderation_log (actor_id, action, target_type, target_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [c.user!.id, action, type, target, cleanText(note)?.slice(0, 1000) ?? null, nowIso()])
}

const inList = (ids: unknown) => (Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string').slice(0, 100) : [])

const modReports: Handler = async (c) => {
  needModerator(c)
  const st = S(c.body.status)
  if (!['open', 'resolved', 'dismissed'].includes(st)) throw new ApiError(400, 'invalid_input')
  return c.db.all('SELECT * FROM nl_reports WHERE status = ? ORDER BY created_at DESC LIMIT 100', [st])
}
const modGetDiscussions: Handler = async (c) => {
  needModerator(c); const ids = inList(c.body.ids); if (!ids.length) return []
  return c.db.all(`SELECT id, title, body, status, author_id, created_at FROM nl_discussions WHERE id IN (${ids.map(() => '?').join(',')})`, ids)
}
const modGetComments: Handler = async (c) => {
  needModerator(c); const ids = inList(c.body.ids); if (!ids.length) return []
  return c.db.all(`SELECT id, body, status, author_id, discussion_id, created_at FROM nl_comments WHERE id IN (${ids.map(() => '?').join(',')})`, ids)
}
const modRecent: Handler = async (c) => {
  needModerator(c)
  return c.db.all('SELECT d.id, d.title, d.status, d.author_id, d.created_at, (SELECT COUNT(*) FROM nl_comments x WHERE x.discussion_id = d.id AND x.status = \'published\') AS comment_count FROM nl_discussions d ORDER BY d.created_at DESC LIMIT 60')
}
const modSetDiscussion: Handler = async (c) => {
  needModerator(c)
  const st = S(c.body.status)
  if (!['published', 'hidden', 'locked'].includes(st)) throw new ApiError(400, 'invalid_input')
  const r = await c.db.run('UPDATE nl_discussions SET status = ?, updated_at = ? WHERE id = ?', [st, nowIso(), S(c.body.id)])
  if (r.changes === 0) throw new ApiError(404, 'not_found')
  await logAction(c, `discussion:${st}`, 'discussion', S(c.body.id), c.body.note)
  return { ok: true }
}
const modSetComment: Handler = async (c) => {
  needModerator(c)
  const st = S(c.body.status)
  if (!['published', 'hidden', 'removed'].includes(st)) throw new ApiError(400, 'invalid_input')
  const r = await c.db.run('UPDATE nl_comments SET status = ?, updated_at = ? WHERE id = ?', [st, nowIso(), S(c.body.id)])
  if (r.changes === 0) throw new ApiError(404, 'not_found')
  await logAction(c, `comment:${st}`, 'comment', S(c.body.id), c.body.note)
  return { ok: true }
}
const modResolve: Handler = async (c) => {
  const m = needModerator(c)
  const st = S(c.body.status)
  if (!['resolved', 'dismissed'].includes(st)) throw new ApiError(400, 'invalid_input')
  const r = await c.db.run("UPDATE nl_reports SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND status = 'open'", [st, cleanText(c.body.note)?.slice(0, 1000) ?? null, m.id, nowIso(), S(c.body.id)])
  if (r.changes === 0) throw new ApiError(404, 'not_found')
  await logAction(c, `report:${st}`, 'report', S(c.body.id), c.body.note)
  return { ok: true }
}
const modSetAccount: Handler = async (c) => {
  const m = needModerator(c)
  const st = S(c.body.status), target = S(c.body.userId)
  if (!['active', 'suspended'].includes(st)) throw new ApiError(400, 'invalid_input')
  if (target === m.id) throw new ApiError(403, 'not_allowed')
  const t = await c.db.one('SELECT role FROM nl_users WHERE id = ?', [target])
  if (!t) throw new ApiError(404, 'not_found')
  if (t.role === 'admin' || (t.role !== 'user' && m.role !== 'admin')) throw new ApiError(403, 'not_allowed')   // moderators act on ordinary users only
  await c.db.run('UPDATE nl_users SET account_status = ? WHERE id = ?', [st, target])
  if (st === 'suspended') await c.db.run('DELETE FROM nl_sessions WHERE user_id = ?', [target])
  await logAction(c, `account:${st}`, 'user', target, c.body.note)
  return { ok: true }
}
const modUpsertCategory: Handler = async (c) => {
  needModerator(c)
  const b = c.body
  const slug = S(b.slug), name = cleanText(b.name)
  if (!/^[a-z0-9-]{3,60}$/.test(slug) || !name || name.length < 3 || name.length > 80) throw new ApiError(400, 'invalid_input')
  const desc = (cleanText(b.description) ?? '').slice(0, 400)
  let id: number
  try {
    if (typeof b.id === 'number') {
      const r = await c.db.run('UPDATE nl_categories SET slug = ?, name = ?, description = ?, display_order = ?, is_active = ? WHERE id = ?', [slug, name, desc, N(b.order, 100), b.active === false ? 0 : 1, b.id])
      if (r.changes === 0) throw new ApiError(404, 'not_found')
      id = b.id
    } else {
      await c.db.run('INSERT INTO nl_categories (slug, name, description, display_order, is_active) VALUES (?, ?, ?, ?, ?)', [slug, name, desc, N(b.order, 100), b.active === false ? 0 : 1])
      id = (await c.db.one('SELECT id FROM nl_categories WHERE slug = ?', [slug]))!.id as number
    }
  } catch (e) { if (e instanceof ApiError) throw e; if (isUniqueViolation(e)) throw new ApiError(409, 'invalid_input'); throw e }
  await logAction(c, 'category:upsert', 'category', String(id), name)
  return id
}
const modLogList: Handler = async (c) => { needModerator(c); return c.db.all('SELECT * FROM nl_moderation_log ORDER BY created_at DESC LIMIT 100') }
const adminSetRole: Handler = async (c) => {
  const a = needModerator(c)
  if (a.role !== 'admin') throw new ApiError(403, 'not_allowed')
  const role = S(c.body.role), target = S(c.body.userId)
  if (!['user', 'moderator', 'admin'].includes(role) || target === a.id) throw new ApiError(400, 'invalid_input')
  const r = await c.db.run('UPDATE nl_users SET role = ? WHERE id = ?', [role, target])
  if (r.changes === 0) throw new ApiError(404, 'not_found')
  await logAction(c, `role:${role}`, 'user', target, null)
  return { ok: true }
}

export const communityHandlers: Record<string, Handler> = {
  'categories.list': categoriesList, 'categories.counts': categoryCounts,
  'discussions.search': discussionsSearch, 'discussions.list': discussionsList, 'discussions.get': discussionsGet,
  'discussions.forJudgment': discussionsForJudgment, 'discussions.obsCounts': obsCounts, 'comments.list': commentsList,
  'me.get': meGet, 'me.setName': meSetName, 'me.counts': meCounts, 'me.reactions': myReactions,
  'notifications.list': notificationsList, 'notifications.unread': notificationsUnread, 'notifications.markRead': notificationsMarkRead,
  'discussions.create': discussionsCreate, 'discussions.edit': discussionsEdit, 'discussions.delete': discussionsDelete,
  'comments.create': commentsCreate, 'comments.edit': commentsEdit, 'comments.delete': commentsDelete,
  'reactions.toggle': reactionsToggle, 'reports.create': reportsCreate, 'captcha.verify': captchaVerify,
  'mod.reports': modReports, 'mod.getDiscussions': modGetDiscussions, 'mod.getComments': modGetComments, 'mod.recentDiscussions': modRecent,
  'mod.setDiscussion': modSetDiscussion, 'mod.setComment': modSetComment, 'mod.resolveReport': modResolve, 'mod.setAccount': modSetAccount,
  'mod.upsertCategory': modUpsertCategory, 'mod.log': modLogList, 'admin.setRole': adminSetRole,
}
export type { Env }
