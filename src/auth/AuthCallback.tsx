import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Container, Loading } from '../components/ui'
import { useAuth } from './AuthContext'

// The API sends the browser back here after Google sign-in: #/auth/callback?c=<one-time code>&next=<path>, or ?error=...
// The one-time code can be used once, so this runs once per code even though React StrictMode runs effects twice in development.
const handled = new Set<string>()

export default function AuthCallback() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const { completeSignIn, reportSignInError } = useAuth()
  const code = sp.get('c') ?? ''
  const error = sp.get('error')
  const next = sp.get('next')

  useEffect(() => {
    if (code) { if (handled.has(code)) return; handled.add(code) }
    if (error || !code) { reportSignInError(error ?? 'failed'); nav('/', { replace: true }); return }
    void completeSignIn(code, next).then((dest) => nav(dest ?? '/', { replace: true }))
  }, [code, error, next, completeSignIn, reportSignInError, nav])

  return <Container className="py-16"><Loading label="Completing sign-in" /></Container>
}
