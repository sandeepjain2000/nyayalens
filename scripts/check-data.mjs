// Data integrity check: every reference between the JSON datasets must resolve, and every claim of verification
// must point at a source. Run: npm run check:data
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'json')
const read = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'))
const readBoth = (base) => [...read(`${base}.json`), ...read(`${base}.us-ca.json`)]
const errors0 = []
const courts = readBoth('courts'), provisions = readBoth('provisions'), precedents = readBoth('precedents')
const judgments = readBoth('judgments'), evaluationsWorked = read('evaluations.json'), evaluationsAi = read('evaluations.ai.json'), research = readBoth('research'), resources = readBoth('resources')
const evaluations = [...evaluationsWorked, ...evaluationsAi]
const REGIONS = new Set(['IN-MH', 'US-CA'])
for (const [xs, l] of [[courts, 'court'], [provisions, 'provision'], [precedents, 'precedent'], [research, 'research'], [resources, 'resource']]) {
  for (const x of xs) if (!REGIONS.has(x.region)) errors0.push(`${l} ${x.id}: bad or missing region`)
}
const cases = readdirSync(join(root, 'cases')).filter((f) => f.endsWith('.json')).map((f) => ({ file: f, ...read(`cases/${f}`) }))

const errors = errors0
const err = (m) => errors.push(m)
const ids = (xs) => new Set(xs.map((x) => x.id))
const dup = (xs, label) => { const seen = new Set(); xs.forEach((x) => { if (seen.has(x.id)) err(`duplicate ${label} id: ${x.id}`); seen.add(x.id) }) }

for (const [xs, l] of [[courts, 'court'], [provisions, 'provision'], [precedents, 'precedent'], [judgments, 'judgment'], [evaluations, 'evaluation'], [cases, 'case']]) dup(xs, l)
const courtIds = ids(courts), provIds = ids(provisions), precIds = ids(precedents), judgIds = ids(judgments), caseIds = ids(cases)

if (cases.filter((c) => c.region === 'IN-MH').length < 10) err('need at least 10 Maharashtra cases')
if (cases.filter((c) => c.region === 'US-CA').length < 8) err('need at least 8 California cases')
const courtRegion = new Map(courts.map((c) => [c.id, c.region]))
const provRegion = new Map(provisions.map((p) => [p.id, p.region]))

for (const c of cases) {
  const where = `case ${c.id}`
  if (!REGIONS.has(c.region)) err(`${where}: bad or missing region`)
  for (const id of c.courtIds) if (courtRegion.get(id) !== c.region) err(`${where}: court ${id} is not in region ${c.region}`)
  for (const id of c.provisionIds) if (provRegion.get(id) !== c.region) err(`${where}: provision ${id} is not in region ${c.region}`)
  if (c.file !== `${c.id}.json`) err(`${where}: file name ${c.file} does not match id`)
  for (const id of c.courtIds) if (!courtIds.has(id)) err(`${where}: unknown court ${id}`)
  if (!courtIds.has(c.originCourtId)) err(`${where}: unknown originCourtId`)
  for (const n of c.caseNumbers) if (!courtIds.has(n.courtId)) err(`${where}: caseNumbers court ${n.courtId}`)
  for (const id of c.provisionIds) if (!provIds.has(id)) err(`${where}: unknown provision ${id}`)
  const srcIds = new Set(c.sources.map((s) => s.id))
  if (c.sources.length === 0) err(`${where}: no sources`)
  for (const s of c.sources) if (!/^https:\/\//.test(s.url)) err(`${where}: source ${s.id} url is not https`)
  const evIds = new Set()
  for (const e of c.timeline) {
    if (evIds.has(e.id)) err(`${where}: duplicate event ${e.id}`); evIds.add(e.id)
    if (!courtIds.has(e.courtId)) err(`${where}/${e.id}: unknown court ${e.courtId}`)
    if (!c.courtIds.includes(e.courtId)) err(`${where}/${e.id}: court ${e.courtId} missing from case.courtIds`)
    for (const s of e.sourceIds) if (!srcIds.has(s)) err(`${where}/${e.id}: unknown source ${s}`)
    if (e.verified && e.sourceIds.length === 0) err(`${where}/${e.id}: marked verified but cites no source`)
    if (e.judgmentId && !judgIds.has(e.judgmentId)) err(`${where}/${e.id}: unknown judgment ${e.judgmentId}`)
    if (e.datePrecision === 'unknown' ? e.date !== '' : !e.date) err(`${where}/${e.id}: date/precision mismatch`)
    if (e.datePrecision === 'day' && !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) err(`${where}/${e.id}: bad day date ${e.date}`)
    if (e.datePrecision === 'month' && !/^\d{4}-\d{2}$/.test(e.date)) err(`${where}/${e.id}: bad month date ${e.date}`)
    if (e.datePrecision === 'year' && !/^\d{4}$/.test(e.date)) err(`${where}/${e.id}: bad year date ${e.date}`)
  }
  if (!c.verification.unverified.length && c.verification.level !== 'verified') err(`${where}: partly-verified but lists nothing unverified`)
  if (c.hasAnalysis !== evaluations.some((v) => v.caseId === c.id)) err(`${where}: hasAnalysis does not match evaluations`)
}

for (const j of judgments) {
  if (!caseIds.has(j.caseId)) err(`judgment ${j.id}: unknown case`)
  if (!courtIds.has(j.courtId)) err(`judgment ${j.id}: unknown court`)
  if (j.citation && j.citation.includes('?')) err(`judgment ${j.id}: suspicious citation`)
  const c = cases.find((k) => k.id === j.caseId)
  if (c && !c.courtIds.includes(j.courtId)) err(`judgment ${j.id}: court not in case.courtIds`)
}

const paraOk = (p, label) => {
  if (!p) return
  const j = judgments.find((x) => x.id === p.judgmentId)
  if (!j) return err(`${label}: unknown judgment ${p.judgmentId}`)
  // Every cited paragraph must be among the paragraphs actually read (verifiedParagraphs), or the entry must say it is via another judgment.
  const cited = p.paras.split(/[,;]\s*/).map((s) => s.trim())
  const read = j.verifiedParagraphs.map((v) => v.para)
  const covers = (needle) => {
    const [a, b] = needle.split('-').map(Number)
    return read.some((r) => { const [x, y] = r.split('-').map(Number); return a >= x && (b ?? a) <= (y ?? x) })
  }
  for (const n of cited) if (!covers(n)) err(`${label}: paragraph ${n} of ${p.judgmentId} is not in its verifiedParagraphs`)
}

for (const e of evaluations) {
  const where = `evaluation ${e.id}`
  if (!caseIds.has(e.caseId)) err(`${where}: unknown case`)
  const isAi = e.status === 'ai-generated'
  if (e.id !== (isAi ? `eval-ai-${e.caseId}` : `eval-${e.caseId}`)) err(`${where}: id must be ${isAi ? 'eval-ai-' : 'eval-'}<caseId> (links depend on it)`)
  if (isAi && !/machine-checked/i.test(e.preparedBy)) err(`${where}: an AI-generated evaluation must say its references were machine-checked`)
  if (isAi && !/not reviewed by a lawyer/i.test(e.preparedBy)) err(`${where}: an AI-generated evaluation must say it was not reviewed by a lawyer`)
  if (isAi && !e.insufficient.some((x) => /No lawyer has reviewed/.test(x))) err(`${where}: must state in its limits that no lawyer has reviewed it`)
  const c = cases.find((k) => k.id === e.caseId)
  const srcIds = new Set((c?.sources ?? []).map((s) => s.id))
  for (const id of [...e.statuteIds, ...e.constitutionalIds]) if (!provIds.has(id)) err(`${where}: unknown provision ${id}`)
  for (const id of e.precedentIds) if (!precIds.has(id)) err(`${where}: unknown precedent ${id}`)
  for (const id of e.judgmentIds) if (!judgIds.has(id)) err(`${where}: unknown judgment ${id}`)
  for (const s of e.sourceIds) if (!srcIds.has(s)) err(`${where}: unknown source ${s}`)
  const oids = new Set()
  for (const o of e.observations) {
    const w = `${where}/${o.id}`
    if (oids.has(o.id)) err(`${w}: duplicate observation id`); oids.add(o.id)
    for (const id of o.provisionIds) if (!provIds.has(id)) err(`${w}: unknown provision ${id}`)
    for (const id of o.precedentIds) if (!precIds.has(id)) err(`${w}: unknown precedent ${id}`)
    for (const s of o.sourceIds) if (!srcIds.has(s)) err(`${w}: unknown source ${s}`)
    if (o.sourceIds.length === 0) err(`${w}: every observation needs a source`)
    if (!o.paragraph && !o.paragraphNote) err(`${w}: no paragraph and no paragraphNote explaining why`)
    if (isAi) { if (o.paragraph && !e.judgmentIds.includes(o.paragraph.judgmentId)) err(`${w}: paragraph cites a judgment this evaluation did not analyse`) } else paraOk(o.paragraph, w)
  }
  if (!e.insufficient.length) err(`${where}: must list areas of insufficient information`)
}

for (const r of research) {
  for (const id of r.caseIds) if (!caseIds.has(id)) err(`research ${r.id}: unknown case ${id}`)
  for (const id of r.courtIds) if (!courtIds.has(id)) err(`research ${r.id}: unknown court ${id}`)
}
for (const r of resources) if (!/^https:\/\//.test(r.url)) err(`resource ${r.id}: bad url`)
for (const p of provisions) if (!p.versions.length) err(`provision ${p.id}: no versions`)

if (errors.length) { console.error(`DATA CHECK FAILED (${errors.length})\n- ${errors.join('\n- ')}`); process.exit(1) }
console.log(`Data OK: ${cases.length} cases, ${judgments.length} judgments, ${evaluations.length} evaluations, ${provisions.length} provisions, ${precedents.length} precedents, ${research.length} research items, ${resources.length} resources.`)
