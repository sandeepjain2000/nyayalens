// Applies worker/schema/*.sql to the Turso database. Re-runnable (every statement is IF NOT EXISTS / INSERT OR IGNORE).
// Credentials come from the environment (DB_URL, DB_TOKEN) or from a JSON file outside the repo: node scripts/apply-schema.mjs <path-to-json>
// The JSON file has { "url": "libsql://...", "auth_token": "..." }. The token is never printed.
import { readFileSync, readdirSync } from 'node:fs'
import { tursoDb } from '../src/db.ts'

let url = process.env.DB_URL, token = process.env.DB_TOKEN
if (process.argv[2]) { const j = JSON.parse(readFileSync(process.argv[2], 'utf8')); url = j.url; token = j.auth_token }
if (!url || !token) { console.error('Give DB_URL and DB_TOKEN, or a credentials JSON file path.'); process.exit(2) }
const db = tursoDb(url, token)

const dir = new URL('../schema/', import.meta.url)
for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  const sql = readFileSync(new URL(file, dir), 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
  const statements = sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)
  for (const s of statements) {
    try { await db.run(s) } catch (e) { console.error(`FAILED in ${file}:\n${s.slice(0, 160)}\n-> ${e.message}`); process.exit(1) }
  }
  console.log(`${file}: ${statements.length} statements applied`)
}
const tables = await db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' ORDER BY name")
console.log(`${tables.length} tables:`, tables.map((t) => t.name).join(', '))
console.log('categories:', (await db.one('SELECT COUNT(*) AS n FROM nl_categories')).n, '| captcha_required:', (await db.one("SELECT value FROM nl_settings WHERE key = 'captcha_required'")).value)
const unprefixed = tables.filter((t) => !t.name.startsWith('nl_'))
if (unprefixed.length) { console.error('Tables without the nl_ prefix:', unprefixed.map((t) => t.name).join(', ')); process.exit(1) }
