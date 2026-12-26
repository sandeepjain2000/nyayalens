// Deno-only helpers shared by the Edge Functions. Secrets come from Supabase secrets (Deno.env), never from the repository.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

declare const Deno: { env: { get(k: string): string | undefined } }
export const env = (k: string) => Deno.env.get(k)

export function corsHeaders(req: Request): Record<string, string> {
  const allowed = env('ALLOWED_ORIGIN')            // set to the site origin, e.g. https://<user>.github.io
  const origin = req.headers.get('origin') ?? ''
  return {
    'Access-Control-Allow-Origin': allowed ? (origin === allowed ? origin : allowed) : '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } })
}

export class HttpError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code }
}

export function serviceClient(): SupabaseClient {
  const url = env('SUPABASE_URL'), key = env('SUPABASE_SERVICE_ROLE_KEY')   // both are provided to Edge Functions by Supabase
  if (!url || !key) throw new HttpError(500, 'not_configured', 'Backend is not configured')
  return createClient(url, key, { auth: { persistSession: false } })
}

/** Validates the caller's JWT. Returns an authenticated client acting AS the user (RLS applies) and the user id. */
export async function requireUser(req: Request) {
  const auth = req.headers.get('authorization') ?? ''
  if (!/^Bearer\s+\S+/.test(auth)) throw new HttpError(401, 'not_authenticated', 'Sign in to continue')
  const url = env('SUPABASE_URL'), anon = env('SUPABASE_ANON_KEY')
  if (!url || !anon) throw new HttpError(500, 'not_configured', 'Backend is not configured')
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
  const { data, error } = await userClient.auth.getUser()
  if (error || !data.user) throw new HttpError(401, 'not_authenticated', 'Your session has expired. Sign in again.')
  return { userId: data.user.id, userClient }
}

export async function requireAdmin(req: Request) {
  const u = await requireUser(req)
  const { data } = await serviceClient().from('profiles').select('role, account_status').eq('id', u.userId).maybeSingle()
  if (!data || data.role !== 'admin' || data.account_status !== 'active') throw new HttpError(403, 'not_allowed', 'Administrator access is required')
  return u
}

export async function readJson(req: Request, maxBytes = 400_000): Promise<Record<string, unknown>> {
  const text = await req.text()
  if (text.length > maxBytes) throw new HttpError(413, 'too_large', 'Request too large')
  try { const v = JSON.parse(text); if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown> } catch { /* fall through */ }
  throw new HttpError(400, 'bad_request', 'Invalid JSON body')
}

export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
    if (req.method !== 'POST') return json(req, { error: 'method_not_allowed' }, 405)
    try { return await fn(req) } catch (e) {
      if (e instanceof HttpError) return json(req, { error: e.code, message: e.message }, e.status)
      const status = (e as { status?: number }).status
      const msg = e instanceof Error ? e.message : 'Unexpected error'
      console.error('function error:', msg)
      return json(req, { error: 'server_error', message: status && status < 500 ? msg : 'Something went wrong. Try again.' }, status && status >= 400 ? status : 500)
    }
  }
}

/** Constant-time string comparison for shared secrets. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}
