import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Public build-time configuration. The anon key and the Turnstile SITE key are designed to be public.
// NEVER put a service-role key, a Google client secret, a Turnstile secret or a DeepSeek key in any VITE_ variable: they would be shipped to every visitor.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim()
const anon = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim()

export const isBackendConfigured = Boolean(url && anon && /^https:\/\//.test(url))
export const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || ''

// PKCE puts the one-time code in the query string, which works with the hash router used for GitHub Pages
// (the implicit flow would put tokens in the hash and collide with it).
export const supabase: SupabaseClient | null = isBackendConfigured
  ? createClient(url!, anon!, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } })
  : null

export function requireClient(): SupabaseClient {
  if (!supabase) throw new Error('backend_not_configured')
  return supabase
}

/** Calls an Edge Function with the signed-in user's token. */
export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const sb = requireClient()
  const { data, error } = await sb.functions.invoke(name, { body })
  if (error) {
    let detail = ''
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') { try { const j = await ctx.json(); detail = j?.message || j?.error || '' } catch { /* ignore */ } }
    throw new Error(detail || error.message)
  }
  return data as T
}

const MESSAGES: Record<string, string> = {
  not_authenticated: 'Sign in with Google to do that.',
  profile_missing: 'Your profile is still being created. Reload the page and try again.',
  account_suspended: 'This account is suspended. Contact the administrators if you think this is a mistake.',
  display_name_required: 'Choose a public display name first (Account page).',
  display_name_taken: 'That display name is already taken.',
  invalid_display_name: 'Use 3 to 40 characters. Do not use < > or @.',
  captcha_required: 'Please complete the CAPTCHA check and try again.',
  captcha_failed: 'The CAPTCHA check failed. Try again.',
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
}

export function friendlyError(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  for (const k of Object.keys(MESSAGES)) if (m.includes(k)) return MESSAGES[k]
  if (/invalid_case_record/.test(m)) return m.replace(/^.*invalid_case_record:\s*/, 'The case record is not valid: ')
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Could not reach the server. Check your connection and try again.'
  return m.length > 200 ? 'Something went wrong. Please try again.' : m
}
