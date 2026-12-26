// Client for the NyayaLens API (a Cloudflare Worker in front of the Turso database).
// Only PUBLIC build-time values live here. NEVER put a Turso token, Google client secret, Turnstile secret or DeepSeek key in a VITE_ variable:
// it would be shipped to every visitor. Those are Worker secrets.
const base = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').trim().replace(/\/+$/, '')

export const apiBase = base
export const isBackendConfigured = /^https:\/\/[^/]+/.test(base) || /^http:\/\/localhost(:\d+)?/.test(base)
export const turnstileSiteKey = ((import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? '').trim()

const TOKEN_KEY = 'nyayalens.session'
export const getToken = (): string => { try { return window.localStorage.getItem(TOKEN_KEY) ?? '' } catch { return '' } }
export const setToken = (t: string) => { try { window.localStorage.setItem(TOKEN_KEY, t) } catch { /* storage unavailable */ } }
export const clearToken = () => { try { window.localStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ } }

export class ApiFail extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code }
}

/** Calls one API method. The session token (if any) goes in the Authorization header; there are no cookies. */
export async function call<T>(method: string, body: Record<string, unknown> = {}): Promise<T> {
  if (!isBackendConfigured) throw new ApiFail(0, 'backend_not_configured', 'backend_not_configured')
  const token = getToken()
  let res: Response
  try {
    res = await fetch(`${base}/api/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })
  } catch { throw new ApiFail(0, 'network', 'Failed to fetch') }
  const j = (await res.json().catch(() => ({}))) as { data?: T; error?: string; message?: string }
  if (!res.ok) {
    if (res.status === 401 && token && method !== 'auth.exchange') window.dispatchEvent(new CustomEvent('nyayalens:unauthorized'))
    const code = j.error ?? `http_${res.status}`
    throw new ApiFail(res.status, code, j.message && j.message !== code ? `${code}: ${j.message}` : code)
  }
  return j.data as T
}

const MESSAGES: Record<string, string> = {
  not_authenticated: 'Sign in with Google to do that.',
  account_suspended: 'This account is suspended. Contact the administrators if you think this is a mistake.',
  display_name_required: 'Choose a public display name first (Account page).',
  display_name_taken: 'That display name is already taken.',
  invalid_display_name: 'Use 3 to 40 characters. Do not use < > or @.',
  captcha_required: 'Please complete the CAPTCHA check and try again.',
  captcha_failed: 'The CAPTCHA check failed. Try again.',
  captcha_not_configured: 'Bot protection is not configured on the server yet.',
  rate_limited: 'You are doing that too often. Please wait a while and try again.',
  duplicate_submission: 'You just posted exactly this. It was not posted twice.',
  invalid_input: 'Some fields are missing, too short or too long.',
  invalid_category: 'Choose a valid category.',
  discussion_closed: 'This discussion is locked or hidden and cannot take new comments.',
  max_depth: 'Replies cannot be nested any deeper. Reply to a higher comment instead.',
  invalid_parent: 'The comment you are replying to is no longer available.',
  not_allowed: 'You are not allowed to do that.',
  not_found: 'That item no longer exists.',
  already_reported: 'You have already reported this item. The moderators will review it.',
  confirmation_mismatch: 'The confirmation text did not match.',
  backend_not_configured: 'This feature needs the backend, which is not configured on this deployment.',
  ai_unavailable: 'The AI service is not available right now. Try again later.',
}

export function friendlyError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/invalid_case_record/.test(m)) return m.replace(/^.*invalid_case_record:\s*/, 'The case record is not valid: ')
  for (const k of Object.keys(MESSAGES)) if (m.includes(k)) return MESSAGES[k]
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Could not reach the server. Check your connection and try again.'
  const stripped = m.replace(/^[a-z_]+: /, '')
  return stripped.length > 200 ? 'Something went wrong. Please try again.' : stripped
}
