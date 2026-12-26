// Google sign-in. Google is the ONLY provider. Flow (authorization-code flow, performed by the Worker, so the client secret never reaches the browser):
//   1. Browser opens  <worker>/auth/google/start?next=<in-app path>&challenge=<sha256 hex of a random verifier kept in sessionStorage>
//   2. Worker redirects to Google with a signed, expiring `state` that carries `next` and `challenge`.
//   3. Google redirects to <worker>/auth/google/callback?code&state. The Worker exchanges the code with Google (server to server), reads the verified identity,
//      creates or updates the user, stores a ONE-TIME code (hashed) bound to `challenge`, and redirects to the site: <app>#/auth/callback?c=<code>.
//   4. The site calls auth.exchange {code, verifier}. The Worker checks sha256(verifier) = challenge, deletes the code, and returns a session token.
// Step 4 means a code leaked in a URL or history is useless without the verifier that only the originating browser holds.
// Sessions are opaque random tokens; only their SHA-256 is stored. Third-party cookies are NOT used (the site and the Worker are different sites).
import { ApiError, b64url, cleanText, nowIso, randomToken, safeEqual, sha256Hex, sign, uuid, type Ctx, type Env, type SessionUser } from './util.ts'
import type { Db } from './db.ts'

const SESSION_DAYS = 30
const enc = new TextEncoder()

export function safeNext(p: string | null | undefined): string {
  if (!p || p.length > 300) return '/'
  if (!p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /^\/[a-z][a-z0-9+.-]*:/i.test(p)) return '/'
  return /^\/[A-Za-z0-9\-._~/?=&%#:,@+]*$/.test(p) ? p : '/'
}

async function makeState(env: Env, next: string, challenge: string) {
  const payload = b64url(enc.encode(JSON.stringify({ n: next, c: challenge, e: Date.now() + 10 * 60_000, r: randomToken(8) })))
  return `${payload}.${await sign(env.SESSION_SECRET, payload)}`
}
async function readState(env: Env, state: string): Promise<{ n: string; c: string } | null> {
  const [payload, sig] = state.split('.')
  if (!payload || !sig || !safeEqual(sig, await sign(env.SESSION_SECRET, payload))) return null
  try {
    const o = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((payload.length + 3) % 4)))
    if (typeof o.e !== 'number' || o.e < Date.now() || typeof o.c !== 'string' || !/^[a-f0-9]{64}$/.test(o.c)) return null
    return { n: safeNext(o.n), c: o.c }
  } catch { return null }
}

const appRedirect = (env: Env, query: string) => new Response(null, { status: 302, headers: { Location: `${env.APP_URL.replace(/\/?$/, '/')}#/auth/callback?${query}` } })

export async function googleStart(env: Env, url: URL): Promise<Response> {
  const challenge = url.searchParams.get('challenge') ?? ''
  if (!/^[a-f0-9]{64}$/.test(challenge)) return new Response('Bad request', { status: 400 })
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return appRedirect(env, 'error=not_configured')
  const state = await makeState(env, safeNext(url.searchParams.get('next')), challenge)
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: `${env.WORKER_URL}/auth/google/callback`, response_type: 'code',
    scope: 'openid email profile', state, prompt: 'select_account', access_type: 'online',
  })
  return new Response(null, { status: 302, headers: { Location: `https://accounts.google.com/o/oauth2/v2/auth?${q}` } })
}

interface GoogleIdentity { sub: string; email: string; email_verified: boolean; name?: string; picture?: string }

async function exchangeGoogleCode(env: Env, code: string): Promise<GoogleIdentity> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: `${env.WORKER_URL}/auth/google/callback`, grant_type: 'authorization_code' }),
  })
  if (!res.ok) throw new ApiError(401, 'google_exchange_failed')
  const tok = (await res.json()) as { id_token?: string }
  if (!tok.id_token) throw new ApiError(401, 'google_exchange_failed')
  // The id_token was received directly from Google's token endpoint over TLS, so its signature need not be re-verified (OpenID Connect Core 3.1.3.7); claims are checked.
  const part = tok.id_token.split('.')[1] ?? ''
  const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((part.length + 3) % 4)), (c) => c.charCodeAt(0))))
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || claims.aud !== env.GOOGLE_CLIENT_ID || (claims.exp ?? 0) * 1000 < Date.now()) throw new ApiError(401, 'google_claims_invalid')
  if (!claims.sub || !claims.email) throw new ApiError(401, 'google_claims_invalid')
  return { sub: String(claims.sub), email: String(claims.email).toLowerCase(), email_verified: claims.email_verified === true || claims.email_verified === 'true', name: claims.name, picture: claims.picture }
}

async function upsertUser(db: Db, env: Env, g: GoogleIdentity): Promise<string> {
  const avatar = typeof g.picture === 'string' && g.picture.startsWith('https://') ? g.picture.slice(0, 500) : null
  const existing = await db.one('SELECT id FROM nl_users WHERE google_sub = ?', [g.sub])
  let id: string
  if (existing) {
    id = existing.id as string
    await db.run('UPDATE nl_users SET email = ?, avatar_url = ? WHERE id = ?', [g.email, avatar, id])
  } else {
    id = uuid()
    const name = 'Member-' + id.replace(/-/g, '').slice(0, 8)
    try {
      await db.run('INSERT INTO nl_users (id, google_sub, email, display_name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, g.sub, g.email, name, avatar, nowIso()])
    } catch {
      const again = await db.one('SELECT id FROM nl_users WHERE google_sub = ?', [g.sub])   // a replayed callback created it first: reuse that row
      if (!again) throw new ApiError(500, 'user_create_failed')
      id = again.id as string
    }
  }
  const admins = (env.ADMIN_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  if (g.email_verified && admins.includes(g.email)) await db.run("UPDATE nl_users SET role = 'admin' WHERE id = ? AND role <> 'admin'", [id])
  return id
}

export async function googleCallback(db: Db, env: Env, url: URL): Promise<Response> {
  const err = url.searchParams.get('error')
  if (err) return appRedirect(env, `error=${err === 'access_denied' ? 'access_denied' : 'failed'}`)
  const state = await readState(env, url.searchParams.get('state') ?? '')
  const code = url.searchParams.get('code') ?? ''
  if (!state || !code) return appRedirect(env, 'error=failed')
  try {
    const g = await exchangeGoogleCode(env, code)
    const userId = await upsertUser(db, env, g)
    const one = randomToken(24)
    await db.batch([
      { sql: 'DELETE FROM nl_auth_codes WHERE expires_at < ?', args: [nowIso()] },
      { sql: 'INSERT INTO nl_auth_codes (code_hash, user_id, challenge, expires_at) VALUES (?, ?, ?, ?)', args: [await sha256Hex(one), userId, state.c, new Date(Date.now() + 2 * 60_000).toISOString()] },
    ])
    return appRedirect(env, `c=${encodeURIComponent(one)}&next=${encodeURIComponent(state.n)}`)
  } catch { return appRedirect(env, 'error=failed') }
}

export async function authExchange(c: Ctx) {
  const code = typeof c.body.code === 'string' ? c.body.code : ''
  const verifier = typeof c.body.verifier === 'string' ? c.body.verifier : ''
  if (code.length < 10 || verifier.length < 20 || verifier.length > 200) throw new ApiError(400, 'bad_request')
  const hash = await sha256Hex(code)
  const row = await c.db.one('SELECT user_id, challenge, expires_at FROM nl_auth_codes WHERE code_hash = ?', [hash])
  await c.db.run('DELETE FROM nl_auth_codes WHERE code_hash = ?', [hash])      // one use only, whatever happens next
  if (!row || (row.expires_at as string) < nowIso() || !safeEqual(row.challenge as string, await sha256Hex(verifier))) throw new ApiError(401, 'not_authenticated')
  const token = randomToken(32)
  await c.db.batch([
    { sql: 'INSERT INTO nl_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', args: [await sha256Hex(token), row.user_id as string, nowIso(), new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString()] },
    { sql: 'DELETE FROM nl_sessions WHERE expires_at < ?', args: [nowIso()] },
  ])
  return { token, profile: await myProfile(c.db, row.user_id as string) }
}

export async function authLogout(c: Ctx, token: string) {
  if (token) await c.db.run('DELETE FROM nl_sessions WHERE token_hash = ?', [await sha256Hex(token)])
  return { ok: true }
}

export async function sessionUser(db: Db, token: string): Promise<SessionUser | null> {
  if (!token || token.length < 20 || token.length > 200) return null
  const r = await db.one(
    `SELECT u.id, u.role, u.account_status, u.display_name, u.display_name_confirmed
       FROM nl_sessions s JOIN nl_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`, [await sha256Hex(token), nowIso()])
  return r ? (r as unknown as SessionUser) : null
}

export async function myProfile(db: Db, id: string) {
  const r = await db.one('SELECT id, display_name, display_name_confirmed, avatar_url, show_avatar, role, account_status, created_at FROM nl_users WHERE id = ?', [id])
  if (!r) throw new ApiError(401, 'not_authenticated')
  return { ...r, display_name_confirmed: !!r.display_name_confirmed, show_avatar: !!r.show_avatar }
}

export function cleanName(v: unknown): string {
  const s = cleanText(v)
  if (s === null || s.length < 3 || s.length > 40 || /[<>@]/.test(s)) throw new ApiError(400, 'invalid_display_name')
  return s
}
