# NyayaLens

<p align="center"><img src="brand/logo-original.png" alt="NyayaLens" width="280"></p>

Independent legal research and AI-assisted judicial analysis. It tracks real judgments through the courts, shows what was verified and what was not, and evaluates each decision against the Constitution, the legislation and precedent, citing paragraphs and quotations where it can. A check confirms only that a cited paragraph number or quotation exists in the judgment text, not that it supports the AI's point.

- **Live site:** https://sandeepjain2000.github.io/nyayalens/
- **API:** https://nyayalens-api.nyayalens.workers.dev (`/health`)
- **Pending work:** see [Tasks.md](Tasks.md)
- **Setup and deployment:** see [docs/SETUP.md](docs/SETUP.md)

> NyayaLens is an independent legal research and AI-assisted judicial analysis platform. Its observations are generated for research and educational purposes and do not constitute legal advice or a judicial determination. AI-generated analysis may contain errors and should be independently verified against original judicial records and authoritative legal sources. NyayaLens does not represent any court or government institution.

## Scope

Two jurisdictions, switchable at the top of every page:

| Region | Courts | Cases |
| --- | --- | --- |
| **India: Maharashtra** | District and sessions courts, Bombay High Court (Principal Seat, Nagpur, Aurangabad), Supreme Court of India | 8 bundled + any an administrator adds |
| **USA: California** | Superior Courts, Courts of Appeal, California Supreme Court, federal courts in California, Ninth Circuit, U.S. Supreme Court | 5 bundled |

Every bundled case has an AI evaluation. Cases are real and linked to public sources; judgments are not republished.

## What is live

| Feature | State |
| --- | --- |
| Search (case number, title, parties, court, judge, Act, provision, date, keywords), filters, sorting | Live |
| Case pages with verification notes, sources and an *examination level* per judgment | Live |
| Case tracker with interactive timeline (unverified events drawn dashed) | Live |
| Provision pages (paraphrases with the version in force on a chosen date) | Live |
| **AI evaluations** (13-section reports; every observation labelled fact / interpretation / AI observation) | Live: 13 reports. 2 are hand-checked worked examples; 11 are AI-generated with references machine-checked. Not every observation cites a paragraph or quotation. |
| *Compare the courts' reasoning* page | Live (built from the verified records and evaluation) |
| **Google sign-in** (the only provider), accounts, display names | Built; hidden from the public site (coming soon) |
| **Community discussions** (8 categories, nested comments, support, reports, notifications), moderation | Built; hidden from the public site (coming soon) |
| Cloudflare Turnstile bot protection (verified on the server), per-user rate limits | Built; used only by the hidden community features |
| **Ask NyayaLens** (research assistant over the catalogue; DeepSeek) | Built; hidden from the public site (coming soon) |
| **Admin case ingestion**: identify → preview → confirm → analyse → publish | Built; reachable only by direct address, administrators only |
| Privacy policy, terms, community guidelines | Live |
| Private Google Drive archive and **PDF → text → analysis** pipeline (Apps Script) | **Pending**: code written, not yet run (see Tasks.md) |

The public site hides sign-in, Ask NyayaLens and Community Discussions and shows a *Coming soon* page at those addresses. To switch them on, set ACCOUNT_FEATURES_ENABLED to 	rue in src/lib/features.ts.

### How AI output is labelled and checked
- A field counts as *verified* only if it appears in the source text that was actually fetched or pasted.
- Of the 141 observations in the AI-generated reports, 71 carry a paragraph reference and 16 of those have no quotation; the rest are broader AI opinion. A paragraph reference is kept only if that numbered paragraph exists in the text the model saw, **and** (when the observation carries a quotation) the quoted passage sits inside that paragraph. A quotation is kept only if it appears verbatim. These are existence checks only: a second AI pass or a lawyer is still needed to judge whether the passage supports the point. Unsupported "verified fact" claims are downgraded.
- Reports say how they were produced: *Worked example* (hand-checked), *AI-generated · references machine-checked · not reviewed by a lawyer*, or *AI-generated, administrator-reviewed draft*. Each report lists what it could not check (for example, long judgments are read as opening + closing portions only, and says what share).
- The AI never declares a judgment invalid or illegal and never rates judges.

## Architecture

```
browser (GitHub Pages: React + TypeScript + Vite + Tailwind)
   │  HTTPS, Authorization: Bearer <session token>   (no cookies)
   ▼
Cloudflare Worker  (worker/)  ── Google OAuth · Turnstile · DeepSeek · Apps Script
   │  HTTPS (Hrana pipeline), database token held only here
   ▼
Turso (SQLite)  tables prefixed nl_   (worker/schema)

Apps Script (apps-script/) → private Google Drive → text extraction → /sync on the Worker
```

- The browser never holds the database token, the Google client secret, the Turnstile secret or the DeepSeek key. They are Worker secrets.
- SQLite has no row-level security, so **the Worker is the only gate**. It checks the signed-in user, role (user / moderator / admin), CAPTCHA pass, rate limit and input on every write.
- Sign-in: the Worker does the OAuth code exchange; the browser receives a one-time code that only works with a verifier held in that browser tab; sessions are random tokens of which only a hash is stored.
- Bundled cases ship in the site; cases an administrator publishes are merged in from the database at run time (bundled wins on an id clash).

## Repository layout

```
src/                      the website
  data/json/              courts, provisions, precedents, judgments, research, resources
  data/json/cases/        one JSON file per case (timeline + verification block)
  data/json/evaluations.json       hand-checked worked examples
  data/json/evaluations.ai.json    AI-generated, machine-checked evaluations
  auth/ community/ ai/ admin/ pages/ components/ lib/
worker/                   the API (Cloudflare Worker)
  src/                    handlers: auth, community, catalogue, ai, shared AI logic
  schema/                 SQLite schema (re-runnable)
  scripts/                apply-schema, generate-analyses
  test/                   test-worker (206 checks), test-logic (57 checks)
apps-script/              Google Apps Script for the Drive archive (pending)
scripts/                  check-data, e2e_check (browser), make-logo-assets
brand/                    original logo
docs/SETUP.md             setup and deployment of the backend
Tasks.md                  pending and done work
```

## Develop

```bash
npm install
npm run dev                  # http://localhost:5173/nyayalens/
npm run check:data           # data integrity rules
npm run build                # type-check, then build to dist/
npm run preview              # serve the build at http://localhost:4173/nyayalens/
python scripts/e2e_check.py  # browser test of the built site (needs Playwright + Chrome; preview must be running)

npm run test:worker          # Worker: real code + real schema on local SQLite, outbound services stubbed
npm run test:logic           # shared AI logic (URL guard, verification, citation check)
```

Worker tests can also run against a **throwaway** Turso database (`TEST_TURSO_JSON=<file>`; the suite refuses any database not named `nyayalens-test`).

### Configuration
Public build values (GitHub repository **variables**; local copy `.env.example`): `VITE_API_URL`, `VITE_TURNSTILE_SITE_KEY`. Without `VITE_API_URL` the site builds as a fully static site.

Worker secrets (set with `wrangler secret put`, never committed): `DB_TOKEN`, `SESSION_SECRET`, `GOOGLE_CLIENT_SECRET`, `TURNSTILE_SECRET_KEY`, `DEEPSEEK_API_KEY`, `ADMIN_EMAILS`, `APPS_SCRIPT_SHARED_SECRET`, `APPS_SCRIPT_URL`. Public worker settings are in `worker/wrangler.toml`.

### Deploy
- **Site:** push to `main`; `.github/workflows/deploy.yml` runs `npm ci`, `check:data`, `build` and publishes to GitHub Pages (Settings → Pages → Source: GitHub Actions). Routing uses `HashRouter`, so deep links work on static hosting.
- **Worker:** `cd worker && npx wrangler deploy`.
- **Database schema:** `node --experimental-strip-types worker/scripts/apply-schema.mjs <credentials.json>` (safe to repeat).

## Adding content

- **Through the site (recommended):** sign in as administrator → *Ask NyayaLens → Add a case*. Give an official source URL or paste the judgment text; check the "found in source / NOT in source" chips; edit the draft; save; run the AI analysis; publish the case and the analysis from *Case library*.
- **Bundled cases:** add `src/data/json/cases/<id>.json` (id equals file name) and its judgments; mark a timeline event `verified: true` only if a listed source supports it; list everything unconfirmed under `verification.unverified`; run `npm run check:data`.
- **AI evaluations for bundled cases:** `node --experimental-strip-types worker/scripts/generate-analyses.mjs [caseId]` reads the real judgment text, runs the pipeline and writes `evaluations.ai.json`. It needs the DeepSeek key in `keysai/deepseek_key.json` (outside the repo).

## Data policy

- Only real judgments, linked to public sources. Nothing is invented; nothing is republished.
- Court names, case numbers, dates and benches appear only where a source states them; otherwise the record says "not captured". Citations are included only where verified.
- Statutory entries are paraphrases with a link to the official source.
- `npm run check:data` enforces: every reference resolves; verified events cite a source; every observation cites a source and a paragraph or explains why not; AI-generated evaluations state they were not reviewed by a lawyer.
- Personal data: see the in-site [privacy policy](https://sandeepjain2000.github.io/nyayalens/#/privacy). Email addresses are never shown to other users.

## Status and limits

Tested: Worker (206 checks, local SQLite and a real Turso database), shared AI logic (57), browser (342 across desktop, tablet and mobile), data integrity, sign-in, posting with Turnstile and AI ingestion before they were hidden. Not yet tested: the Drive/Apps Script pipeline. See [Tasks.md](Tasks.md) for everything pending.

Licence: not yet chosen.

