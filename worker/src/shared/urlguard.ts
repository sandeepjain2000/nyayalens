// Server-side request forgery (SSRF) guard for the AI window's "fetch this judgment URL" step.
// Only https URLs on an allowlist of public court and legal-information hosts may be fetched. Redirects are followed manually
// and every hop is re-checked. Pure logic: no Deno or Node APIs besides fetch/URL.

export const DEFAULT_ALLOWLIST = [
  // India
  'indiankanoon.org', 'sci.gov.in', 'ecourts.gov.in', 'bombayhighcourt.nic.in', 'indiacode.nic.in', 'livelaw.in',
  // United States / California
  'supremecourt.gov', 'courts.ca.gov', 'leginfo.legislature.ca.gov', 'courtlistener.com', 'justia.com', 'law.cornell.edu',
  'govinfo.gov', 'uscourts.gov', 'congress.gov',
]

export class UrlRejected extends Error {}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/

export function checkFetchUrl(raw: string, allowlist: string[] = DEFAULT_ALLOWLIST): URL {
  let u: URL
  try { u = new URL(raw) } catch { throw new UrlRejected('Not a valid URL') }
  if (u.protocol !== 'https:') throw new UrlRejected('Only https URLs are allowed')
  if (u.username || u.password) throw new UrlRejected('URLs with credentials are not allowed')
  if (u.port && u.port !== '443') throw new UrlRejected('Only the default https port is allowed')
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  if (!host || host.includes(':') || IPV4.test(host) || /^\[/.test(host)) throw new UrlRejected('IP addresses are not allowed')
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost') || !host.includes('.')) {
    throw new UrlRejected('Internal hosts are not allowed')
  }
  const allowed = allowlist.some((a) => host === a || host.endsWith('.' + a))
  if (!allowed) throw new UrlRejected(`Host ${host} is not on the allowlist of public court and legal sources`)
  return u
}

export interface FetchedSource {
  url: string
  finalUrl: string
  kind: 'html' | 'text' | 'pdf' | 'other'
  text: string | null     // null for PDFs and other binary types: they go to Drive for OCR, not through the model
  bytes: number
  truncated: boolean
}

export async function fetchPublicSource(raw: string, opts: { allowlist?: string[]; maxBytes?: number; timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<FetchedSource> {
  const maxBytes = opts.maxBytes ?? 2_000_000
  const doFetch = opts.fetchImpl ?? fetch
  let url = checkFetchUrl(raw, opts.allowlist)
  for (let hop = 0; hop < 4; hop++) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 20000)
    let res: Response
    try {
      res = await doFetch(url.toString(), { redirect: 'manual', signal: ctl.signal, headers: { 'User-Agent': 'NyayaLens/0.1 (curated research; contact via site)', Accept: 'text/html,text/plain,application/pdf;q=0.8' } })
    } catch { throw new UrlRejected('The source could not be fetched') } finally { clearTimeout(timer) }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc) throw new UrlRejected('Redirect without a location')
      url = checkFetchUrl(new URL(loc, url).toString(), opts.allowlist)   // every hop must also be allowlisted
      continue
    }
    if (res.status === 401 || res.status === 403 || res.status === 429) throw new UrlRejected(`The source refused automated access (${res.status}). Upload the document manually instead.`)
    if (!res.ok) throw new UrlRejected(`The source returned ${res.status}`)
    const ctype = (res.headers.get('content-type') ?? '').toLowerCase()
    if (ctype.includes('pdf')) { await res.body?.cancel(); return { url: raw, finalUrl: url.toString(), kind: 'pdf', text: null, bytes: Number(res.headers.get('content-length') ?? 0), truncated: false } }
    if (!/(text\/|html|xml|json)/.test(ctype)) { await res.body?.cancel(); return { url: raw, finalUrl: url.toString(), kind: 'other', text: null, bytes: 0, truncated: false } }
    const reader = res.body?.getReader()
    const chunks: Uint8Array[] = []
    let total = 0, truncated = false
    while (reader) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) { truncated = true; await reader.cancel(); break }
      chunks.push(value)
    }
    const buf = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0))
    let off = 0
    for (const c of chunks) { buf.set(c, off); off += c.byteLength }
    const raw_text = new TextDecoder('utf-8', { fatal: false }).decode(buf)
    const isHtml = ctype.includes('html')
    return { url: raw, finalUrl: url.toString(), kind: isHtml ? 'html' : 'text', text: isHtml ? htmlToText(raw_text) : raw_text, bytes: total, truncated }
  }
  throw new UrlRejected('Too many redirects')
}

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|br|li|h[1-6]|tr|blockquote)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t\f\v]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}
