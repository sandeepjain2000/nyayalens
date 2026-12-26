# NyayaLens

Independent legal research and AI-assisted judicial analysis, with two jurisdictions: Maharashtra, India (district and sessions courts, the Bombay High Court and its Benches, the Supreme Court of India) and California, USA (state and federal courts, up to the U.S. Supreme Court).

This repository is a **static website** (React + TypeScript + Vite + Tailwind CSS) built for GitHub Pages. The cases are real and source-linked and the bundled AI evaluations are worked examples. Community discussions, Google sign-in, the AI window (DeepSeek) and Drive storage are built but **stay off until you connect a backend**: see [docs/SETUP.md](docs/SETUP.md). Without it the site is fully static and those pages say they are not configured.

> NyayaLens is an independent legal research and AI-assisted judicial analysis platform. Its observations are generated for research and educational purposes and do not constitute legal advice or a judicial determination. AI-generated analysis may contain errors and should be independently verified against original judicial records and authoritative legal sources. NyayaLens does not represent any court or government institution.

## What works today, and what needs a backend

| Feature | Status |
| --- | --- |
| Navigation, responsive layout (desktop, tablet, mobile) | Works |
| Region switcher (Maharashtra / California) | Works |
| Judgment search by case number, title, parties, court, judge, Act, provision, date, keywords; filters; sorting | Works on the bundled dataset (18 real cases: 10 Maharashtra, 8 California) |
| Google sign-in, community discussions, moderation, notifications | Built, tested on a local SQLite copy of the schema; **needs the API Worker deployed, Google OAuth and Turnstile** (docs/SETUP.md) |
| Ask NyayaLens, admin case ingestion and analysis with DeepSeek | Built, logic tested live; **needs the API Worker deployed and a DeepSeek key** |
| Private Drive archive via Apps Script (pps-script/) | Written, syntax-checked only; **needs your Google account** |
| Case pages with verification notes and sources | Works on the bundled dataset |
| Case tracker with interactive timeline (court-level filter, expandable events, SLP outcome types) | Works on the bundled dataset |
| Provision pages with the version in force on a chosen date | Works on the bundled dataset (24 provisions; paraphrases, not statute text) |
| AI evaluation reports (13 sections, labelled observations, paragraph references) | Two worked examples. Not generated live |
| Live AI evaluation of a judgment | Admin-only through the AI window once the backend is connected. No keys exist in this site |
| Automated retrieval from eCourts / Supreme Court sources | **Needs a backend**, and only where access policies permit |
| Vector search, OCR, PostgreSQL, accounts, saved research | **Needs a backend** (data layer already separated) |
| PDF report | Print to PDF from a report page works; server-side PDF needs a backend |

## Data policy

- Only real judgments, linked to public sources. Nothing is quoted or republished.
- Each case record has a `verification` block: what was checked against a source, and what was **not**. Unchecked timeline entries are marked `verified: false` and drawn dashed in the UI.
- Court names, case numbers, dates and benches appear only where a source states them; otherwise the record says "not captured". Citations are included only where verified.
- Paragraph references in evaluation reports point only at paragraphs that were actually read (`verifiedParagraphs` on each judgment). Where a paragraph number was not captured, the observation says so.
- `npm run check:data` enforces these rules: every reference resolves, verified events cite a source, every observation cites a source and a paragraph (or explains why not), and cited paragraphs must be among those read.
- Statutory entries are paraphrases with a link to India Code. CrPC/IPC to BNSS/BNS mappings are marked indicative.
- NyayaLens does not rate judges and does not declare any judgment invalid or illegal.

## Develop

```bash
npm install
npm run dev            # http://localhost:5173/nyayalens/
npm run check:data     # data integrity
npm run build          # type-checks, then builds to dist/
npm run preview        # serve the production build at http://localhost:4173/nyayalens/
python scripts/e2e_check.py   # browser test of the built site (needs Playwright + Chrome)
```

## Architecture

```
src/
  types.ts                  data model (courts, cases, judgments, provisions, precedents, evaluations)
  data/
    repository.ts           NyayaRepository interface: the only thing the UI depends on
    localRepository.ts      bundled JSON implementation
    index.ts                one line chooses the repository
    search.ts               search, filters, relevance, URL <-> query
    json/                   courts, provisions, precedents, judgments, evaluations, research, resources
    json/cases/*.json       one file per case, including its timeline and verification block
  pages/ components/ lib/   UI
scripts/check-data.mjs      integrity rules
scripts/e2e_check.py        browser test
```

To connect a backend later, implement `NyayaRepository` with HTTP calls and change one line in `src/data/index.ts`. **Never put API keys in frontend code.** AI processing must live behind an external service.

## Hosting on GitHub Pages

- Project site at `https://<user>.github.io/nyayalens/`. The base path is set in `vite.config.ts` (`/nyayalens/`, overridable with `VITE_BASE`). If the repository is renamed, change it there and in `.github/workflows/deploy.yml`.
- Routing uses `HashRouter`, so deep links work without server rewrites.
- `.github/workflows/deploy.yml` builds and deploys on every push to `main`: `npm ci`, `check:data`, `build`, upload and deploy Pages artifact.
- One-time setting: repository **Settings, Pages, Source: GitHub Actions**.

Deployment status: the repository has **not** been created or pushed from this working copy. See the steps in the project hand-over notes.

## Adding a case

1. Create `src/data/json/cases/<id>.json` (copy an existing file). `id` must equal the file name.
2. Add judgments to `judgments.json`; add provisions and precedents if needed.
3. Mark each timeline event `verified: true` only if a listed source supports it; list everything unconfirmed under `verification.unverified`.
4. `npm run check:data`.

## Backend (optional)

- worker/: the API (Cloudflare Worker) in front of a Turso (SQLite) database. All tables use the prefix nl_ (worker/schema). The Worker is the only way to reach the database: it checks roles, CAPTCHA, rate limits and input. npm run test:worker runs the real code and schema on local SQLite.
- worker/src/shared: DeepSeek client, URL guard, source verification, record normalisation. npm run test:logic.
- apps-script: Drive folder tree, hash-based duplicate detection, OCR, sync to the API Worker.
- No secrets are committed. Public build values go in GitHub repository variables; see .env.example.
- Hosted on GitHub Pages: https://sandeepjain2000.github.io/nyayalens/ (deployed by the workflow in .github/workflows/deploy.yml).
