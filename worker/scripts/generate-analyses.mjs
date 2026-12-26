// Generates AI evaluations for the bundled cases from the REAL judgment text, using the same pipeline as the admin AI window
// (DeepSeek, then validateObservations: paragraph numbers must exist in the text the model saw; quotations must appear verbatim).
// Output: src/data/json/evaluations.ai.json (and adds the analysed text's source link to the case record when it is not already listed).
// Run:  node --experimental-strip-types --no-warnings scripts/generate-analyses.mjs [--force] [caseId ...]
// The DeepSeek key is read from ../../keysai/deepseek_key.json and never printed or stored in the repo.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fetchPublicSource } from '../src/shared/urlguard.ts'
import { deepseekJson } from '../src/shared/deepseek.ts'
import { crossCheckParagraphs, validateObservations, norm } from '../src/shared/verify.ts'
import { ANALYZE_SYSTEM } from '../src/shared/ingest.ts'

const ROOT = new URL('../../src/data/json/', import.meta.url)
const rd = (f) => JSON.parse(readFileSync(new URL(f, ROOT), 'utf8'))
const OUT = new URL('evaluations.ai.json', ROOT)
const apiKey = JSON.parse(readFileSync(new URL('../../../keysai/deepseek_key.json', import.meta.url), 'utf8')).api_key

const LII = 'https://www.law.cornell.edu/'
// caseId -> the judgment analysed and where its full text is read from. Only sources that were actually readable are listed.
const PLAN = [
  { caseId: 'ajmal-kasab-v-state-of-maharashtra', judgmentId: 'sci-2012-08-29-kasab' },
  { caseId: 'gn-saibaba-uapa-gadchiroli', judgmentId: 'hc-nagpur-2024-03-05-saibaba' },
  { caseId: 'indian-hotel-and-restaurant-association-dance-bars', judgmentId: 'sci-2019-01-17-dance-bars' },
  { caseId: 'maratha-reservation-jaishri-patil', judgmentId: 'sci-2021-05-05-maratha-reservation' },
  { caseId: 'state-of-maharashtra-v-praful-desai', judgmentId: 'sci-2003-04-01-praful-desai' },
  { caseId: 'vodafone-international-holdings', judgmentId: 'sci-2012-01-20-vodafone' },
  { caseId: 'riley-v-california-cell-phone', judgmentId: 'scotus-2014-06-25-riley', url: LII + 'supremecourt/text/13-132', label: 'Opinion text (Cornell LII)' },
  { caseId: 'brown-v-entertainment-merchants-video-games', judgmentId: 'scotus-2011-06-27-brown-ema', url: LII + 'supct/html/08-1448.ZO.html', label: 'Opinion text (Cornell LII)' },
  { caseId: 'brown-v-plata-prison-population', judgmentId: 'scotus-2011-05-23-plata', url: LII + 'supct/html/09-1233.ZO.html', label: 'Opinion text (Cornell LII)' },
  { caseId: 'hollingsworth-v-perry-proposition-8', judgmentId: 'scotus-2013-06-26-perry', url: LII + 'supremecourt/text/12-144', label: 'Opinion text (Cornell LII)' },
  { caseId: 'google-v-oracle-java-api', judgmentId: 'scotus-2021-04-05-google-oracle', url: LII + 'supremecourt/text/18-956', label: 'Opinion text (Cornell LII)' },
]

const FULL_LIMIT = 90_000, HEAD = 40_000, TAIL = 50_000
const args = process.argv.slice(2)
const force = args.includes('--force')
const only = args.filter((a) => !a.startsWith('--'))

const judgments = [...rd('judgments.json'), ...rd('judgments.us-ca.json')]
const courts = Object.fromEntries([...rd('courts.json'), ...rd('courts.us-ca.json')].map((c) => [c.id, c]))
const caseFiles = new Map()
for (const f of (await import('node:fs')).readdirSync(new URL('cases/', ROOT))) { const c = JSON.parse(readFileSync(new URL('cases/' + f, ROOT), 'utf8')); caseFiles.set(c.id, { file: f, rec: c }) }
const results = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : []
const today = new Date().toISOString().slice(0, 10)

for (const p of PLAN) {
  if (only.length && !only.includes(p.caseId)) continue
  if (!force && results.some((r) => r.caseId === p.caseId)) { console.log('skip (already generated):', p.caseId); continue }
  const { file, rec } = caseFiles.get(p.caseId)
  const j = judgments.find((x) => x.id === p.judgmentId)
  const url = p.url ?? j.originalUrl
  console.log(`\n== ${p.caseId}\n   ${url}`)
  const f = await fetchPublicSource(url, {})
  const text = f.text ?? ''
  if (text.length < 5000) { console.log('   too little text, skipped'); continue }
  const names = [...rec.petitioners, ...rec.respondents].flatMap((n) => n.split(/\W+/)).filter((w) => w.length >= 4 && !/^(state|union|india|maharashtra|others|another|california|people|united|states|corporation|company|limited|association|government|ltd)$/i.test(w))
  const nameHit = names.find((w) => norm(text).includes(norm(w)))
  console.log(`   ${text.length} chars | a party name appears in the text: ${nameHit ?? 'NO'}`)
  if (!nameHit) { console.log('   text does not seem to be this case, skipped'); continue }

  const excerpt = text.length <= FULL_LIMIT ? text : `${text.slice(0, HEAD)}\n\n[... the middle of the judgment is omitted here ...]\n\n${text.slice(-TAIL)}`
  const covered = text.length <= FULL_LIMIT ? text.length : HEAD + TAIL
  const label = `${j.title} (${courts[j.courtId]?.name ?? j.courtId}, ${j.date})`
  const raw = await deepseekJson({ apiKey, system: ANALYZE_SYSTEM, user: `JUDGMENT: ${label}\nREGION: ${rec.region}\nJUDGMENT TEXT:\n${excerpt}`, maxTokens: 4000, temperature: 0.1, timeoutMs: 240_000 })
  const v0 = validateObservations(raw, excerpt)
  const cc = crossCheckParagraphs(v0.observations, excerpt)
  const v = { ...v0, observations: cc.observations, demoted: cc.demoted }
  if (cc.demoted) console.log(`   ${cc.demoted} citation(s) removed: the quoted passage was not inside the cited paragraph`)
  console.log(`   observations kept ${v.observations.length}, dropped ${v.dropped}, downgraded ${v.downgraded}, quotes removed ${v.quotesRemoved}, with paragraph ${v.observations.filter((o) => o.paragraph).length}`)
  if (v.observations.length < 4) { console.log('   too few valid observations, skipped'); continue }

  // make sure the analysed text's address is among the case's sources, so every observation can cite it
  let src = rec.sources.find((s) => s.url === url)
  if (!src) {
    src = { id: 'src-text', label: p.label ?? 'Judgment text analysed', url, publisher: new URL(url).hostname.replace(/^www\./, ''), kind: 'repository' }
    rec.sources.push(src)
    writeFileSync(new URL('cases/' + file, ROOT), JSON.stringify(rec, null, 2) + '\n')
    console.log('   added source', src.id)
  }
  const others = judgments.filter((x) => x.caseId === p.caseId && x.id !== p.judgmentId)
  const insufficient = [
    'This evaluation was generated by a language model from the judgment text. It was checked only mechanically: cited paragraph numbers exist in the text the model was given, and quotations appear verbatim. No lawyer has reviewed it.',
    text.length <= FULL_LIMIT ? `The whole judgment text (${text.length.toLocaleString('en-GB')} characters) was analysed.`
      : `Only the opening ${HEAD.toLocaleString('en-GB')} and closing ${TAIL.toLocaleString('en-GB')} characters of the judgment text (${Math.round((covered / text.length) * 100)}% of ${text.length.toLocaleString('en-GB')} characters) were given to the model. The middle was not read, so points made only there may be missing.`,
    others.length ? `Only the ${courts[j.courtId]?.shortName ?? ''} judgment of ${j.date} was analysed. The other decisions in this matter (${others.map((o) => courts[o.courtId]?.shortName ?? o.courtId).join(', ')}) were not.` : 'Courts below, if any, and later proceedings were not analysed.',
    'Authorities and statutory provisions mentioned in the judgment were not looked up independently, and no cross-judgment comparison was run.',
    ...(v.observations.some((o) => o.paragraph) ? [] : ['This judgment text has no numbered paragraphs, so the observations cannot cite paragraph numbers.']),
    ...(v.dropped ? [`${v.dropped} candidate observation(s) were discarded because their paragraph references could not be confirmed in the text.`] : []),
  ]
  const ev = {
    id: `eval-ai-${p.caseId}`, caseId: p.caseId, judgmentIds: [p.judgmentId], title: `AI evaluation: ${rec.shortTitle}`, status: 'ai-generated',
    preparedBy: 'DeepSeek (deepseek-chat), generated from the judgment text. Paragraph references and quotations machine-checked. Not reviewed by a lawyer.',
    preparedOn: today,
    method: `The judgment text was read from ${new URL(url).hostname}${text.length <= FULL_LIMIT ? '' : ' (opening and closing portions)'} and evaluated by a language model against the eight NyayaLens dimensions. Observations were then filtered: a paragraph reference is kept only if that numbered paragraph exists in the text the model saw, and a quotation only if it appears verbatim.`,
    background: [rec.summary], issues: rec.issues, statuteIds: [], constitutionalIds: [], precedentIds: [],
    observations: v.observations.map((o, i) => ({
      id: `ai-${i + 1}`, section: o.section, dimension: o.dimension, kind: o.kind, text: o.text,
      paragraph: o.paragraph ? { judgmentId: p.judgmentId, paras: o.paragraph.paras } : null,
      ...(o.paragraph ? {} : { paragraphNote: o.paragraphNote ?? 'No paragraph was confirmed in the source text for this observation.' }),
      ...(o.quote ? { quote: o.quote } : {}), provisionIds: [], precedentIds: [], sourceIds: [src.id], confidence: o.confidence, ...(o.limitation ? { limitation: o.limitation } : {}),
    })),
    insufficient, sourceIds: [src.id],
  }
  const idx = results.findIndex((r) => r.caseId === p.caseId)
  if (idx >= 0) results[idx] = ev; else results.push(ev)
  writeFileSync(OUT, JSON.stringify(results, null, 2) + '\n')
  rec.hasAnalysis = true
  writeFileSync(new URL('cases/' + file, ROOT), JSON.stringify(rec, null, 2) + '\n')
  console.log('   saved')
}
console.log(`\nDone. ${results.length} AI evaluations in evaluations.ai.json`)
