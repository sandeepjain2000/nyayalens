import type { Db, Val } from './db.ts'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message?: string) { super(message ?? code); this.status = status; this.code = code }
}

export interface Env {
  DB_URL: string
  DB_TOKEN: string
  SESSION_SECRET: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  TURNSTILE_SECRET_KEY: string
  DEEPSEEK_API_KEY: string
  APPS_SCRIPT_URL?: string
  APPS_SCRIPT_SHARED_SECRET?: string
  ADMIN_EMAILS?: string
  FETCH_ALLOWLIST?: string
  APP_URL: string            // where the site lives, e.g. https://sandeepjain2000.github.io/nyayalens/
  WORKER_URL: string         // this Worker's public URL, used as the Google redirect base
  ALLOWED_ORIGINS?: string   // comma-separated extra origins (local development)
}

export const nowIso = () => new Date().toISOString()
export const uuid = () => crypto.randomUUID()

const enc = new TextEncoder()
export const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
export const sha256Hex = async (s: string) => toHex(await crypto.subtle.digest('SHA-256', enc.encode(s)))
export const b64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)))

async function hmacKey(secret: string) { return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']) }
export async function sign(secret: string, data: string) { return b64url(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(data))) }
export function safeEqual(a: string, b: string) {
  let d = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return d === 0
}

/** Removes control characters, trims, and returns null for empty text. */
export function cleanText(p: unknown): string | null {
  if (typeof p !== 'string') return null
  const s = p.replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim()
  return s === '' ? null : s
}
export function cleanList(p: unknown, max: number, len: number): string[] {
  if (p === undefined || p === null) return []
  if (!Array.isArray(p)) throw new ApiError(400, 'invalid_input')
  const out: string[] = []
  for (const x of p) {
    const s = cleanText(x)
    if (s !== null) { if (s.length > len) throw new ApiError(400, 'invalid_input'); out.push(s) }
  }
  if (out.length > max) throw new ApiError(400, 'invalid_input')
  return out
}
export const likeEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
export const str = (v: unknown, max = 400): string | null => { const s = cleanText(v); return s === null ? null : s.slice(0, max) }
export const bool01 = (v: unknown) => (v ? 1 : 0)
export const parseJsonArray = (v: unknown): string[] => { try { const a = JSON.parse(String(v ?? '[]')); return Array.isArray(a) ? a : [] } catch { return [] } }

export interface Ctx {
  db: Db
  env: Env
  user: SessionUser | null
  ip: string
  body: Record<string, unknown>
}
export interface SessionUser { id: string; role: 'user' | 'moderator' | 'admin'; account_status: 'active' | 'suspended'; display_name: string; display_name_confirmed: number }

export const needUser = (c: Ctx): SessionUser => {
  if (!c.user) throw new ApiError(401, 'not_authenticated')
  if (c.user.account_status !== 'active') throw new ApiError(403, 'account_suspended')
  return c.user
}
export const needPosting = (c: Ctx): SessionUser => {
  const u = needUser(c)
  if (!u.display_name_confirmed) throw new ApiError(403, 'display_name_required')
  return u
}
export const isModerator = (c: Ctx) => !!c.user && c.user.account_status === 'active' && (c.user.role === 'moderator' || c.user.role === 'admin')
export const isAdmin = (c: Ctx) => !!c.user && c.user.account_status === 'active' && c.user.role === 'admin'
export const needModerator = (c: Ctx) => { if (!c.user) throw new ApiError(401, 'not_authenticated'); if (!isModerator(c)) throw new ApiError(403, 'not_allowed'); return c.user }
export const needAdmin = (c: Ctx) => { if (!c.user) throw new ApiError(401, 'not_authenticated'); if (!isAdmin(c)) throw new ApiError(403, 'not_allowed'); return c.user }

/** Per-user rate limit. Counts recent events, refuses at the cap, records the event, and trims old rows. */
export async function rateLimit(db: Db, userId: string, action: string, max: number, windowMs: number) {
  const since = new Date(Date.now() - windowMs).toISOString()
  const r = await db.one('SELECT COUNT(*) AS n FROM nl_rate_events WHERE user_id = ? AND action = ? AND created_at > ?', [userId, action, since])
  if ((r?.n ?? 0) >= max) throw new ApiError(429, 'rate_limited')
  await db.batch([
    { sql: 'INSERT INTO nl_rate_events (user_id, action, created_at) VALUES (?, ?, ?)', args: [userId, action, nowIso()] },
    { sql: 'DELETE FROM nl_rate_events WHERE user_id = ? AND created_at < ?', args: [userId, new Date(Date.now() - 2 * 86_400_000).toISOString()] },
  ])
}

export async function settingBool(db: Db, key: string, dflt: boolean) {
  const r = await db.one('SELECT value FROM nl_settings WHERE key = ?', [key])
  return r ? String(r.value) === 'true' : dflt
}

/** Uses up one CAPTCHA pass. Passes are created only after the Worker has verified a Turnstile token with Cloudflare. */
export async function consumeCaptcha(c: Ctx, userId: string) {
  if (!(await settingBool(c.db, 'captcha_required', true))) return
  const p = await c.db.one('SELECT id FROM nl_captcha_passes WHERE user_id = ? AND expires_at > ? AND uses < max_uses ORDER BY expires_at DESC LIMIT 1', [userId, nowIso()])
  if (!p) throw new ApiError(400, 'captcha_required')
  const r = await c.db.run('UPDATE nl_captcha_passes SET uses = uses + 1 WHERE id = ? AND uses < max_uses', [p.id as string])
  if (r.changes === 0) throw new ApiError(400, 'captcha_required')
}

export const args = (...a: Val[]) => a
