// Verifies a Cloudflare Turnstile token SERVER-SIDE and, only if Cloudflare confirms it, records a short-lived CAPTCHA pass for the
// signed-in user. create_discussion / create_comment refuse to run without such a pass (see the community_core migration).
// Required secret: TURNSTILE_SECRET_KEY. The site key is public and lives in the website's build configuration.
import { handle, json, readJson, requireUser, serviceClient, env, HttpError } from '../_shared/supa.ts'

declare const Deno: { serve(h: (req: Request) => Promise<Response>): void }

Deno.serve(handle(async (req) => {
  const { userId } = await requireUser(req)
  const body = await readJson(req, 5000)
  const token = typeof body.token === 'string' ? body.token : ''
  if (token.length < 10 || token.length > 4096) throw new HttpError(400, 'bad_request', 'Missing CAPTCHA token')
  const secret = env('TURNSTILE_SECRET_KEY')
  if (!secret) throw new HttpError(503, 'captcha_not_configured', 'CAPTCHA is not configured on the server')

  const form = new URLSearchParams({ secret, response: token })
  const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (ip) form.set('remoteip', ip)
  let result: { success?: boolean; 'error-codes'?: string[] } = {}
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
    result = await res.json()
  } catch { throw new HttpError(502, 'captcha_unavailable', 'The CAPTCHA service could not be reached. Try again.') }

  const svc = serviceClient()
  if (!result.success) {
    await svc.rpc('log_abuse_event', { p_user: userId, p_kind: 'captcha_failed', p_detail: (result['error-codes'] ?? []).join(',') })
    throw new HttpError(400, 'captcha_failed', 'The CAPTCHA check failed. Try again.')
  }
  const { error } = await svc.rpc('captcha_grant', { p_user: userId, p_ttl_seconds: 600, p_max_uses: 5 })
  if (error) throw new HttpError(500, 'server_error', 'Could not record the CAPTCHA result')
  return json(req, { ok: true, expiresInSeconds: 600 })
}))
