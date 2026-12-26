// DeepSeek client (OpenAI-compatible chat completions). Pure fetch: runs in Deno (Edge Functions) and in Node (tests).
// The API key is read by the caller from a Supabase secret (DEEPSEEK_API_KEY). It must never reach the browser.

export interface DeepSeekOptions {
  apiKey: string
  system: string
  user: string
  model?: string
  maxTokens?: number
  temperature?: number
  json?: boolean
  baseUrl?: string
  timeoutMs?: number
}

export class DeepSeekError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

export async function deepseek(o: DeepSeekOptions): Promise<string> {
  if (!o.apiKey) throw new DeepSeekError('DeepSeek is not configured (missing DEEPSEEK_API_KEY secret)', 503)
  const body: Record<string, unknown> = {
    model: o.model ?? 'deepseek-chat',
    temperature: o.temperature ?? 0.1,
    max_tokens: o.maxTokens ?? 3000,
    messages: [{ role: 'system', content: o.system }, { role: 'user', content: o.user }],
  }
  if (o.json) body.response_format = { type: 'json_object' }
  let lastErr: DeepSeekError | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 90000)
    try {
      const res = await fetch((o.baseUrl ?? 'https://api.deepseek.com').replace(/\/$/, '') + '/chat/completions', {
        method: 'POST', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${o.apiKey}` },
        body: JSON.stringify(body),
      })
      if (res.status === 429 || res.status >= 500) { lastErr = new DeepSeekError(`DeepSeek temporarily unavailable (${res.status})`, 502); continue }
      if (!res.ok) throw new DeepSeekError(`DeepSeek request failed (${res.status})`, 502)
      const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] }
      const text = data?.choices?.[0]?.message?.content
      if (typeof text !== 'string' || !text.trim()) throw new DeepSeekError('DeepSeek returned an empty answer', 502)
      return text
    } catch (e) {
      if (e instanceof DeepSeekError) { if (e.status !== 502 || attempt === 1) throw e; lastErr = e; continue }
      lastErr = new DeepSeekError(e instanceof Error && e.name === 'AbortError' ? 'DeepSeek timed out' : 'DeepSeek request error', 504)
    } finally { clearTimeout(timer) }
  }
  throw lastErr ?? new DeepSeekError('DeepSeek failed', 502)
}

/** Parse a JSON answer, tolerating a code fence or leading prose. Throws a DeepSeekError if there is no valid JSON. */
export function parseJsonAnswer(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try { return JSON.parse(cleaned) } catch { /* fall through */ }
  const a = cleaned.indexOf('{'), b = cleaned.lastIndexOf('}')
  if (a >= 0 && b > a) { try { return JSON.parse(cleaned.slice(a, b + 1)) } catch { /* fall through */ } }
  throw new DeepSeekError('The AI answer was not valid JSON', 502)
}

export async function deepseekJson(o: Omit<DeepSeekOptions, 'json'>): Promise<unknown> {
  return parseJsonAnswer(await deepseek({ ...o, json: true }))
}
