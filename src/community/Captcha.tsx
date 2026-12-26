import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile'
import { turnstileSiteKey } from '../lib/backend'
import { verifyTurnstile } from './api'

export interface CaptchaHandle {
  /** Makes sure the server has recorded a verified CAPTCHA pass for this user. Throws 'captcha_required' if the widget has not produced a token yet. */
  ensure: () => Promise<void>
  /** Forget the local pass (call when the server says captcha_required). */
  invalidate: () => void
}

// A Turnstile token is only a claim. It becomes a CAPTCHA pass only after the verify-turnstile Edge Function has checked it with Cloudflare
// using the secret key, and the database refuses to create discussions or comments without that pass.
export const Captcha = forwardRef<CaptchaHandle>(function Captcha(_props, ref) {
  const widget = useRef<TurnstileInstance>(null)
  const token = useRef('')
  const passUntil = useRef(0)
  const [ready, setReady] = useState(false)

  useImperativeHandle(ref, () => ({
    async ensure() {
      if (Date.now() < passUntil.current) return
      if (!token.current) throw new Error('captcha_required')
      const t = token.current
      token.current = ''; setReady(false)
      try { await verifyTurnstile(t); passUntil.current = Date.now() + 9 * 60 * 1000 } finally { widget.current?.reset() }
    },
    invalidate() { passUntil.current = 0 },
  }), [])

  if (!turnstileSiteKey) {
    return <p role="note" className="rounded-sm border border-warn/40 bg-white p-2 text-xs text-warn">Bot protection is not configured on this deployment (no Turnstile site key), so posting will be refused unless the administrator has disabled the CAPTCHA requirement for development.</p>
  }
  return (
    <div className="min-h-[3.5rem]">
      <Turnstile ref={widget} siteKey={turnstileSiteKey} options={{ theme: 'light', size: 'flexible' }}
        onSuccess={(t) => { token.current = t; setReady(true) }} onExpire={() => { token.current = ''; setReady(false) }} onError={() => { token.current = ''; setReady(false) }} />
      <p className="mt-1 text-xs text-muted" aria-live="polite">{ready || Date.now() < passUntil.current ? 'Bot check complete.' : 'Completing the bot check…'}</p>
    </div>
  )
})
