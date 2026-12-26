// Tests the shared AI logic (worker/src/shared/*) in Node. Run:  npm test (inside worker/)
// Offline checks always run. The DeepSeek section runs only when DEEPSEEK_API_KEY is set in the environment; the key is never read from,
// or written to, the repository.
import { checkFetchUrl, fetchPublicSource, htmlToText, UrlRejected } from '../src/shared/urlguard.ts'
import { checkField, crossCheckParagraphs, dateVariants, paragraphExists, validateObservations, verifyCandidate } from '../src/shared/verify.ts'
import { ANALYZE_SYSTEM, DRAFT_SYSTEM, IDENTIFY_SYSTEM, localCaseProblems, normalizeCaseRecord, slugify } from '../src/shared/ingest.ts'
import { deepseek, deepseekJson, parseJsonAnswer } from '../src/shared/deepseek.ts'

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra) } }
const throws = (name, fn, re = /./) => { try { fn(); ok(name, false, '(no error)') } catch (e) { ok(name, re.test(e.message), `(got ${e.message})`) } }
const rejects = async (name, p, re = /./) => { try { await p; ok(name, false, '(no error)') } catch (e) { ok(name, re.test(e.message), `(got ${e.message})`) } }

// ---------------------------------------------------------------- URL guard (SSRF)
ok('allowlisted https URL accepted', checkFetchUrl('https://indiankanoon.org/doc/123392914/').hostname === 'indiankanoon.org')
ok('subdomain of an allowlisted host accepted', checkFetchUrl('https://api.sci.gov.in/jonew/judis/19114.pdf').hostname === 'api.sci.gov.in')
for (const [label, u] of [
  ['plain http', 'http://indiankanoon.org/doc/1/'], ['IPv4 literal', 'https://127.0.0.1/x'], ['metadata IP', 'https://169.254.169.254/latest/meta-data'],
  ['IPv6 literal', 'https://[::1]/x'], ['localhost', 'https://localhost/x'], ['credentials in URL', 'https://user:pw@indiankanoon.org/x'],
  ['non-default port', 'https://indiankanoon.org:8443/x'], ['lookalike suffix', 'https://indiankanoon.org.evil.example/x'], ['lookalike prefix', 'https://evilindiankanoon.org/x'],
  ['unlisted host', 'https://example.com/x'], ['internal TLD', 'https://db.internal/x'], ['not a URL', 'not a url'], ['file scheme', 'file:///etc/passwd'], ['javascript scheme', 'javascript:alert(1)'],
]) throws(`URL guard rejects ${label}`, () => checkFetchUrl(u), /./)

const resp = (status, headers, body) => new Response(body, { status, headers })
await rejects('redirect to a non-allowlisted host is blocked', fetchPublicSource('https://indiankanoon.org/a', { fetchImpl: async () => resp(302, { location: 'https://evil.example/steal' }) }), /allowlist/)
await rejects('redirect to an internal IP is blocked', fetchPublicSource('https://indiankanoon.org/a', { fetchImpl: async () => resp(301, { location: 'https://169.254.169.254/' }) }), /IP addresses/)
let hops = 0
const followed = await fetchPublicSource('https://indiankanoon.org/a', { fetchImpl: async (u) => (hops++ === 0 ? resp(302, { location: 'https://indiankanoon.org/b' }) : resp(200, { 'content-type': 'text/html' }, '<html><body><p>Hello &amp; welcome</p><script>x()</script></body></html>')) })
ok('allowlisted redirect followed; HTML converted to text', followed.kind === 'html' && /Hello & welcome/.test(followed.text) && !/x\(\)/.test(followed.text))
await rejects('403 from a source asks for manual upload', fetchPublicSource('https://indiankanoon.org/a', { fetchImpl: async () => resp(403, {}, 'no') }), /refused automated access/)
const pdf = await fetchPublicSource('https://api.sci.gov.in/x.pdf', { fetchImpl: async () => resp(200, { 'content-type': 'application/pdf' }, '%PDF-1.4') })
ok('PDFs are not read as text (they go to Drive for OCR)', pdf.kind === 'pdf' && pdf.text === null)
const big = await fetchPublicSource('https://indiankanoon.org/big', { maxBytes: 1000, fetchImpl: async () => resp(200, { 'content-type': 'text/plain' }, 'a'.repeat(5000)) })
ok('oversize responses are truncated, not buffered', big.truncated === true)
await rejects('too many redirects', fetchPublicSource('https://indiankanoon.org/a', { fetchImpl: async () => resp(302, { location: 'https://indiankanoon.org/a' }) }), /redirects/)
ok('htmlToText strips scripts and decodes entities', htmlToText('<p>A&nbsp;&amp;&nbsp;B</p><style>.x{}</style>') === 'A & B')

// ---------------------------------------------------------------- field verification against source text
const SAMPLE = `IN THE SUPREME COURT OF INDIA CRIMINAL APPELLATE JURISDICTION CRIMINAL APPEAL NO. 1410 OF 2021 (@ SPECIAL LEAVE PETITION (CRL) NO. 925 OF 2021)
ATTORNEY GENERAL FOR INDIA ... APPELLANT(S) VERSUS SATISH AND ANOTHER ... RESPONDENT(S)
JUDGMENT BELA M. TRIVEDI, J. 1. Leave granted in all appeals. 2. The four Appeals arise out of the Judgment and Order dated 19.01.2021 passed by the High Court of Judicature at Bombay, Nagpur Bench.
3. The Extra Joint Additional Sessions Judge, Nagpur convicted the accused on 5th February, 2020.
33. Restricting the interpretation of the words touch or physical contact to skin to skin contact would be a narrow and pedantic interpretation. The most important ingredient is sexual intent.
40. In the light of the afore-discussed legal position the High Court fell into error. Decided on 18th November, 2021.`
ok('date variants include the long form', dateVariants('2021-11-18').includes('18 november 2021'))
ok('date found in the source (ordinal + comma form)', checkField('date', '2021-11-18', SAMPLE) === 'found')
ok('wrong date is not found', checkField('date', '2021-11-19', SAMPLE) === 'not-found')
ok('case number found', checkField('caseNumber', 'Criminal Appeal No. 1410 of 2021', SAMPLE) === 'found')
ok('invented case number not found', checkField('caseNumber', 'Criminal Appeal No. 9999 of 2021', SAMPLE) === 'not-found')
ok('title found by significant words', checkField('title', 'Attorney General for India v. Satish', SAMPLE) === 'found')
ok('court found', checkField('court', 'Supreme Court of India', SAMPLE) === 'found')
ok('nothing is "checked" without source text', checkField('date', '2021-11-18', null) === 'not-checked')
const vc = verifyCandidate({ title: 'Attorney General for India v. Satish', caseNumber: 'Criminal Appeal No. 1410 of 2021', court: 'Supreme Court of India', decisionDate: '2021-11-18', citation: '2022 5 SCC 705' }, SAMPLE)
ok('candidate verification separates found from unverified fields', vc.verified.includes('caseNumber') && vc.unverified.includes('citation'))

// ---------------------------------------------------------------- paragraph validation of AI observations
ok('paragraph markers are recognised', paragraphExists(SAMPLE, 33) && paragraphExists(SAMPLE, 40) && !paragraphExists(SAMPLE, 77))
const obs = validateObservations({ observations: [
  { section: 'reasoning', dimension: 'legislation', kind: 'legal-interpretation', text: 'The Court held that skin to skin contact is not required for sexual assault under the Act.', paragraph: { paras: '33' }, quote: 'The most important ingredient is sexual intent', confidence: 'high' },
  { section: 'analysis', dimension: 'reasoning', kind: 'verified-fact', text: 'A confident claim that cites a paragraph the judgment does not contain at all.', paragraph: { paras: '77' } },
  { section: 'analysis', dimension: 'reasoning', kind: 'verified-fact', text: 'A fact claim without any paragraph reference gets downgraded to an AI observation.', paragraph: null },
  { section: 'analysis', dimension: 'precedent', kind: 'ai-observation', text: 'Quoted text that is not in the judgment is removed but the observation stays.', quote: 'a sentence the judgment never contains' },
  { text: 'too short' },
] }, SAMPLE)
ok('valid observation kept with its paragraph', obs.observations[0].paragraph?.paras === '33' && obs.observations[0].quote)
ok('a paragraph that does not exist is dropped, never published', !obs.observations.some((o) => o.text.includes('does not contain')) && obs.dropped >= 2)
ok('a verified-fact without a paragraph is downgraded', obs.observations.find((o) => o.text.includes('downgraded')).kind === 'ai-observation' && obs.downgraded === 1)
ok('a fabricated quote is removed', obs.observations.find((o) => o.text.includes('Quoted text')).quote === null && obs.quotesRemoved === 1)

// ---------------------------------------------------------------- case record normalisation
const known = ['sci', 'bhc-nagpur', 'sessions-nagpur', 'bhc-unspecified', 'trial-unspecified']
const messy = { title: 'Attorney General for India v. Satish', shortTitle: 'AG v. Satish', caseNumber: 'Criminal Appeal No. 1410 of 2021', domain: 'WEIRD', courtIds: ['sci', 'made-up-court', 'bhc-nagpur'], originCourtId: 'made-up-court', decisionDate: '2021-11-18', summary: 'A summary.',
  timeline: [{ courtId: 'sci', date: '2021-11-18', datePrecision: 'day', kind: 'final-judgment', title: 'Appeals allowed', detail: 'x', outcome: 'appeal-allowed' }, { courtId: 'made-up-court', date: '2020-01-01', datePrecision: 'day', kind: 'trial-judgment', title: 'Ghost court event' }, { courtId: 'sci', date: '18/11/2021', datePrecision: 'day', kind: 'final-judgment', title: 'Bad date' }] }
const { record, issues } = normalizeCaseRecord(messy, { region: 'IN-MH', knownCourtIds: known, knownProvisionIds: ['pocso-7'], sourceUrl: 'https://indiankanoon.org/doc/123392914/', sourceLabel: 'Source', sourcePublisher: 'indiankanoon.org', verifiedFields: ['caseNumber'], unverifiedFields: ['citation'], today: '2026-12-08' })
ok('unknown courts are removed', JSON.stringify(record.courtIds) === JSON.stringify(['sci', 'bhc-nagpur']) && record.originCourtId === 'sci')
ok('timeline entries with unknown courts or bad dates are dropped', record.timeline.length === 1 && issues.some((i) => /dropped/.test(i)))
ok('every AI-drafted timeline entry is unverified', record.timeline.every((e) => e.verified === false))
ok('record is partly-verified and lists what was not verified', record.verification.level === 'partly-verified' && record.verification.unverified.some((u) => /citation/.test(u)))
ok('unknown domain falls back safely', record.domain === 'Civil')
ok('normalised record passes the local validator', localCaseProblems(record).length === 0, localCaseProblems(record).join('; '))
ok('slug is URL-safe', slugify('Dr. Jaishri L. Patil v. The Chief Minister (2021)') === 'dr-jaishri-l-patil-v-the-chief-minister-2021')
const noSrc = normalizeCaseRecord(messy, { region: 'IN-MH', knownCourtIds: known, knownProvisionIds: [], sourceUrl: '', sourceLabel: '', sourcePublisher: '', verifiedFields: [], unverifiedFields: [], today: '2026-12-08' })
ok('a draft without a source cannot pass validation', localCaseProblems(noSrc.record).some((p) => /source/.test(p)))
ok('JSON answer parser tolerates code fences', parseJsonAnswer('```json\n{"a":1}\n```').a === 1)
throws('JSON answer parser rejects prose', () => parseJsonAnswer('sorry, I cannot'), /not valid JSON/)
await rejects('DeepSeek call without a key fails clearly', deepseek({ apiKey: '', system: 's', user: 'u' }), /not configured/)

// ---------------------------------------------------------------- live DeepSeek (only when a key is present in the environment)
const key = process.env.DEEPSEEK_API_KEY
// ---- second-stage citation check: the quoted passage must sit inside the cited paragraph
{
  const text = 'Preface. 1. The facts are these and nothing else matters here. 2. The Court holds that the provision is arbitrary and void. 3. The appeal is dismissed with costs. 4) A final remark in a different numbering style.'
  const mk = (paras, quote, kind = 'legal-interpretation') => ({ kind, paragraph: { paras }, quote, text: 'x' })
  const r = crossCheckParagraphs([mk('2', 'The Court holds that the provision is arbitrary'), mk('1', 'The Court holds that the provision is arbitrary'), mk('3', 'The Court holds that the provision is arbitrary', 'verified-fact'), mk('2', 'zzz not in the text'), mk('4', 'A final remark in a different'), { kind: 'ai-observation', paragraph: { paras: '9' }, quote: null }], text)
  ok('citation check keeps a quote that sits inside its paragraph', r.observations[0].paragraph?.paras === '2')
  ok('citation check removes a citation whose paragraph does not hold the quote', r.observations[1].paragraph === null && /could not be confirmed/.test(r.observations[1].paragraphNote))
  ok('a verified-fact whose citation fails is downgraded to an AI observation', r.observations[2].paragraph === null && r.observations[2].kind === 'ai-observation')
  ok('a quote that cannot be located is left alone (already confirmed verbatim earlier)', r.observations[3].paragraph?.paras === '2')
  ok('the "N)" paragraph numbering style is understood', r.observations[4].paragraph?.paras === '4')
  ok('observations without a quote are not touched', r.observations[5].paragraph?.paras === '9')
  ok('the number of removed citations is reported', r.demoted === 2, String(r.demoted))
  const range = crossCheckParagraphs([mk('1-2', 'The Court holds that the provision is arbitrary')], text)
  ok('a paragraph range covers every paragraph in it', range.observations[0].paragraph?.paras === '1-2' && range.demoted === 0)
}
if (!key) { console.log('\n(DeepSeek live tests skipped: set DEEPSEEK_API_KEY in the environment to run them)') } else {
  console.log('\nLive DeepSeek tests (real judgment text fetched from a public source)...')
  const src = await fetchPublicSource('https://indiankanoon.org/doc/123392914/', { maxBytes: 2_000_000 })
  const text = (src.text ?? '').slice(0, 70000)
  ok('live: fetched the real judgment text', text.length > 20000 && /POCSO|Protection of Children/i.test(text), `(len ${text.length})`)

  const t0 = Date.now()
  const id = await deepseekJson({ apiKey: key, system: IDENTIFY_SYSTEM, user: `REGION HINT: IN-MH\nCURATOR INSTRUCTION: Add this Supreme Court judgment.\nSOURCE URL: https://indiankanoon.org/doc/123392914/\nSOURCE TEXT:\n${text.slice(0, 12000)}`, maxTokens: 1500 })
  const cand = id.candidates?.[0]
  ok('live identify: returns a candidate', !!cand, JSON.stringify(id).slice(0, 200))
  const v = verifyCandidate(cand ?? {}, text)
  console.log(`  identify (${((Date.now() - t0) / 1000).toFixed(1)}s): ${cand?.title} | ${cand?.caseNumber} | ${cand?.decisionDate} | verified=${v.verified.join(',')} unverified=${v.unverified.join(',')}`)
  ok('live identify: title and court are found in the source text', v.status.title === 'found' && v.status.court === 'found')
  ok('live identify: nothing invented is marked verified without being in the text', v.verified.every((f) => checkField({ decisionDate: 'date' }[f] ?? f, cand?.[f], text) === 'found'))

  const t1 = Date.now()
  const draftRaw = await deepseekJson({ apiKey: key, system: DRAFT_SYSTEM, user: `REGION: IN-MH\nKNOWN_COURT_IDS: ${JSON.stringify(known)}\nKNOWN_PROVISION_IDS: ["pocso-7","pocso-8"]\nCANDIDATE: ${JSON.stringify(cand)}\nSOURCE TEXT:\n${text.slice(0, 30000)}`, maxTokens: 3500 })
  const d = normalizeCaseRecord(draftRaw, { region: 'IN-MH', knownCourtIds: known, knownProvisionIds: ['pocso-7', 'pocso-8'], sourceUrl: 'https://indiankanoon.org/doc/123392914/', sourceLabel: 'Source document', sourcePublisher: 'indiankanoon.org', verifiedFields: v.verified, unverifiedFields: v.unverified, today: '2026-12-08' })
  console.log(`  draft (${((Date.now() - t1) / 1000).toFixed(1)}s): ${d.record.title} | courts ${d.record.courtIds.join(',')} | ${d.record.timeline.length} events | issues: ${d.issues.length}`)
  ok('live draft: normalised record is valid for saving', localCaseProblems(d.record).length === 0, localCaseProblems(d.record).join('; '))
  ok('live draft: all events are marked unverified for review', d.record.timeline.every((e) => e.verified === false))

  const t2 = Date.now()
  const an = await deepseekJson({ apiKey: key, system: ANALYZE_SYSTEM, user: `JUDGMENT: Attorney General for India v. Satish\nREGION: IN-MH\nJUDGMENT TEXT:\n${text}`, maxTokens: 4000 })
  const val = validateObservations(an, text)
  console.log(`  analyze (${((Date.now() - t2) / 1000).toFixed(1)}s): model returned ${an.observations?.length} observations; kept ${val.observations.length}, dropped ${val.dropped}, downgraded ${val.downgraded}, quotes removed ${val.quotesRemoved}`)
  ok('live analyze: produced observations', val.observations.length >= 3)
  const withPara = val.observations.filter((o) => o.paragraph).length
  console.log(`  ${withPara} of ${val.observations.length} kept observations cite a verified paragraph`)
  ok('live analyze: most observations now carry a verified paragraph', withPara >= Math.ceil(val.observations.length / 2), `(${withPara}/${val.observations.length})`)
  ok('live analyze: every kept paragraph reference exists in the text', val.observations.every((o) => !o.paragraph || String(o.paragraph.paras).split(/[,;-]\s*/).every((n) => paragraphExists(text, Number(n)))))
  ok('live analyze: no observation declares the judgment invalid', !val.observations.some((o) => /\b(invalid|illegal|unconstitutional judgment)\b/i.test(o.text)))
  for (const o of val.observations.slice(0, 3)) console.log(`   - [${o.kind}] ${o.paragraph ? '¶' + o.paragraph.paras : 'no ¶'}: ${o.text.slice(0, 110)}`)
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
