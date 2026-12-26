// Database access. Production talks to Turso over HTTPS (the "Hrana over HTTP" pipeline API) with plain fetch, so no driver is needed in the Worker.
// Tests plug in a local SQLite implementation of the same interface. The Turso auth token lives only in the Worker's secrets.

export type Val = string | number | null
export type Row = Record<string, any>
export interface Stmt { sql: string; args?: Val[] }

export interface Db {
  all(sql: string, args?: Val[]): Promise<Row[]>
  one(sql: string, args?: Val[]): Promise<Row | null>
  run(sql: string, args?: Val[]): Promise<{ changes: number }>
  /** Statements run in order in one round trip. Not a transaction: callers design for idempotence. */
  batch(stmts: Stmt[]): Promise<void>
}

export class DbError extends Error {
  code: string
  constructor(message: string, code = '') { super(message); this.code = code }
}

function encode(v: Val | boolean | undefined): Record<string, unknown> {
  if (v === null || v === undefined) return { type: 'null' }
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' }
  if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v }
  return { type: 'text', value: v }
}

function decode(c: { type: string; value?: unknown }): unknown {
  if (c.type === 'null') return null
  if (c.type === 'integer') return Number(c.value)
  if (c.type === 'float') return Number(c.value)
  return c.value ?? null
}

export function tursoDb(databaseUrl: string, authToken: string): Db {
  const endpoint = databaseUrl.replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '') + '/v2/pipeline'
  async function pipeline(stmts: Stmt[]) {
    const requests = [...stmts.map((s) => ({ type: 'execute', stmt: { sql: s.sql, args: (s.args ?? []).map(encode) } })), { type: 'close' }]
    const res = await fetch(endpoint, { method: 'POST', headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ requests }) })
    if (!res.ok) throw new DbError(`database_http_${res.status}`)
    const data = (await res.json()) as { results: { type: string; response?: { result?: { cols: { name: string }[]; rows: { type: string; value?: unknown }[][]; affected_row_count: number } }; error?: { message: string; code?: string } }[] }
    return data.results.slice(0, stmts.length).map((r) => {
      if (r.type === 'error') throw new DbError(r.error?.message ?? 'database_error', r.error?.code ?? '')
      const out = r.response?.result
      return { rows: (out?.rows ?? []).map((row) => Object.fromEntries((out?.cols ?? []).map((col, i) => [col.name, decode(row[i])]))) as Row[], changes: out?.affected_row_count ?? 0 }
    })
  }
  return {
    async all(sql, args) { return (await pipeline([{ sql, args }]))[0].rows },
    async one(sql, args) { return (await pipeline([{ sql, args }]))[0].rows[0] ?? null },
    async run(sql, args) { return { changes: (await pipeline([{ sql, args }]))[0].changes } },
    async batch(stmts) { if (stmts.length) await pipeline(stmts) },
  }
}

export const isUniqueViolation = (e: unknown) => e instanceof Error && /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE|SQLITE_CONSTRAINT_PRIMARYKEY/i.test(e.message)
export const isCheckViolation = (e: unknown) => e instanceof Error && /CHECK constraint failed|SQLITE_CONSTRAINT_CHECK|FOREIGN KEY constraint failed|SQLITE_CONSTRAINT_FOREIGNKEY|NOT NULL constraint failed/i.test(e.message)
