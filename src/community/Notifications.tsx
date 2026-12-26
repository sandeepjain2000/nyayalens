import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Container, Empty, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import { friendlyError } from '../lib/backend'
import { useDocumentTitle } from '../lib/hooks'
import { listNotifications, markNotificationsRead, type NotificationRow } from './api'
import { NeedsBackend, SignInPrompt, ago } from './shared'

function Body() {
  const { state } = useAuth()
  const [rows, setRows] = useState<NotificationRow[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { if (state === 'signedIn') listNotifications().then(setRows).catch((e) => setErr(friendlyError(e))) }, [state])
  if (state === 'loading') return <Container className="py-10"><Loading /></Container>
  if (state !== 'signedIn') return <Container className="py-10"><SignInPrompt what="see your notifications" /></Container>
  const readAll = async () => { try { await markNotificationsRead(); setRows((r) => r?.map((x) => ({ ...x, read: true })) ?? null) } catch (e) { setErr(friendlyError(e)) } }
  const open = (n: NotificationRow) => { if (!n.read) void markNotificationsRead([n.id]).catch(() => undefined) }
  return (
    <Container className="py-10">
      {err && <p role="alert" className="mb-3 text-warn">{err}</p>}
      {!rows && !err && <Loading />}
      {rows?.length === 0 && <Empty title="No notifications">You will be told when someone replies to you or comments on your discussions.</Empty>}
      {rows && rows.length > 0 && (
        <>
          <button type="button" className="btn btn-ghost mb-4" onClick={() => void readAll()}>Mark all as read</button>
          <ul className="space-y-2">
            {rows.map((n) => (
              <li key={n.id} className={`card p-3 text-sm ${n.read ? '' : 'border-gold-500'}`}>
                {n.discussion_id ? <Link to={`/community/d/${n.discussion_id}`} onClick={() => open(n)} className="font-semibold text-navy-800">{n.message}</Link> : <span className="font-semibold">{n.message}</span>}
                <span className="ml-2 text-xs text-muted">{ago(n.created_at)}{n.read ? '' : ' · new'}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Container>
  )
}

export default function Notifications() {
  useDocumentTitle('Notifications')
  return (<><PageHeader eyebrow="Community" title="Notifications" /><NeedsBackend feature="Notifications"><Body /></NeedsBackend></>)
}
