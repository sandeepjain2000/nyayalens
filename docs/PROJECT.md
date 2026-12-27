# NyayaLens

*Project write-up, 27 December 2026*

NyayaLens is an independent legal research site. It follows real judgments through the courts and tests each decision against the Constitution, the applicable legislation and precedent, using AI. It is a personal, non-commercial project. Its output is research material, not legal advice, and not a judicial finding.

- **Live site:** https://sandeepjain2000.github.io/nyayalens/
- **Code:** https://github.com/sandeepjain2000/nyayalens

## What it covers

There are two jurisdictions. A switch at the top of every page moves between them.

| Region | Courts | Cases on the site |
| --- | --- | --- |
| India: Maharashtra | District and sessions courts, Bombay High Court (Principal Seat, Nagpur, Aurangabad), Supreme Court of India | 8 bundled, plus 1 added by the administrator |
| USA: California | Superior Courts, Courts of Appeal, California Supreme Court, federal courts in California, Ninth Circuit, U.S. Supreme Court | 5 bundled, plus 1 added by the administrator |

Every case is a real judgment with a link to its public source. The site does not republish the judgments.

## Main features (public)

### 1. Judgment search
- Search by case number, title, petitioner, respondent, court, judge, Act, provision, date or keyword.
- Filter by court, district, domain (criminal, civil, constitutional, tax), date range, status, and whether the case has an AI evaluation.
- Search runs in the browser over the site's own catalogue. It is not an index of all judgments.

### 2. Case pages
- Each page shows the parties, the bench, the courts, the latest decision and the appeal path.
- A **What was verified** panel lists what was checked against a source and on what date. A **Not verified** list names everything that was not checked.
- Court names, case numbers, dates and benches appear only where a source states them. Otherwise the page says "not captured".

### 3. Case tracker and timeline
- An interactive timeline shows each case moving up the courts: trial court, then High Court or Court of Appeal, then Supreme Court.
- Timeline entries can be filtered by court level and expanded.
- Unverified entries are drawn with dashed lines.

### 4. AI evaluation reports
- Each report examines a judgment along eight dimensions:
  - constitutional validity
  - legislation (including the version in force on the relevant date)
  - precedent
  - reasoning
  - procedure
  - consistency across courts
  - natural justice
  - contradictions
- Every observation carries one of three labels: **verified fact**, **legal interpretation** or **AI observation**.
- Each report lists what it could not check.
- Two reports are hand-checked *worked examples*. The rest are AI-generated, and no lawyer has reviewed them.

### 5. Compare the courts
For a case decided at several levels, this page sets out what changed between the courts and what authority each court relied on.

### 6. Provision pages
These give paraphrases of the statutory provisions the cases rely on, with the dates each version was in force. Mappings from the old criminal codes (CrPC, IPC) to the new ones (BNSS, BNS) are marked as indicative.

### 7. Legal resources, research and About
- **Legal resources** is a reading list of official sources.
- **Research and insights** holds notes on the cases.
- The **About** page includes a table of what works today and what does not.

## How the AI output is checked

The site is open about how much checking has been done.

- A cited paragraph is kept only if that numbered paragraph exists in the judgment text. If the observation also has a quotation, the quotation must appear word for word inside that paragraph. Observations that fail are removed. "Verified fact" labels that can't be supported are downgraded.
- **These are existence checks only.** They confirm that a paragraph or quotation is real. They do not confirm that it supports the AI's point. The site states this.
- Of the 141 observations in the AI-generated reports, 71 cite a paragraph, and 16 of those have no quotation. The rest are broader AI opinion.
- The AI never declares a judgment invalid or illegal, and never rates judges.
- **Known limit:** judgments longer than 90,000 characters are read only in part (the opening and closing portions). Each report states how much was read.

## Administrator features

These are not visible to the public. They are reached through the admin pages, behind a Google sign-in, and only for accounts named as administrators.

### Adding a case (AI window)
1. **Identify.** Give an official source address, paste the judgment text, or type the case name. Each field the AI suggests is marked "found in source" or "NOT in source".
2. **Draft.** The AI drafts a case record. Fields it wrote are never marked as verified automatically.
3. **Preview and edit.** Correct the record, then save it as a draft.
4. **Store, extract, analyse.** Store the source document in Drive, extract its text, and run the AI evaluation.
5. **Publish.** In the **Case library**, publish, unpublish or archive cases and analyses. A case can also be deleted after its ID is typed in to confirm. An analysis is only public if its case is also published.

### Document archive (Google Drive)
- The original judgment PDFs are kept in a **private** Google Drive folder owned by the storage account. Folders are arranged by region and court. Separate folders hold extracted text, AI working files and processing logs.
- A Google Apps Script project does the Drive work:
  - creating folders
  - downloading from allow-listed court and government sites
  - finding duplicates by content fingerprint (SHA-256)
  - extracting text with Drive's OCR
  - recording each job
- **Manual upload** covers sites that block automated downloads, such as supremecourt.gov. The administrator downloads the PDF in a browser and uploads it, giving the public source address, which is recorded with the file.
- The storage account is a setting, not written into the code. It can be changed without redesigning the site.
- The **Document storage** page shows:
  - the connection status
  - the root folder
  - the stored documents
  - recent jobs, including failed ones

## Built but not public yet

Google sign-in, **Ask NyayaLens** (a research assistant over the catalogue) and **Community Discussions** are built. Discussions include categories, threaded comments, reports, notifications and moderation.

These features are hidden, and their addresses show a "Coming soon" page. One setting in the code (`ACCOUNT_FEATURES_ENABLED`) switches them on.

## How it is built

```
Browser: React + TypeScript + Vite + Tailwind, hosted on GitHub Pages
   │  HTTPS, bearer session token (no cookies)
   ▼
Cloudflare Worker API: Google sign-in, Turnstile bot check, DeepSeek AI, Drive bridge
   │
   ▼
Turso (SQLite) database: tables prefixed nl_

Google Apps Script → private Google Drive (documents, extracted text, logs)
```

- **Secrets stay on the server.** The browser never holds the database token, the Google client secret, the Turnstile secret or the AI key. They are stored as Worker secrets.
- **Every write is checked by the Worker.** Before each write it checks:
  - the signed-in user
  - their role (user, moderator or admin)
  - the bot-check pass
  - rate limits
  - the input
- **Apps Script and the Worker share a secret.** Each request between them must carry it.
- **Bundled cases ship with the site.** Cases an administrator publishes are merged in from the database when a page loads.
- **Cost:** everything runs on free tiers (GitHub Pages, Cloudflare Workers, Turso, Google Drive and Apps Script). The exception is DeepSeek, which is pay-as-you-go and limited to administrators.

## Testing

| Area | State |
| --- | --- |
| Worker API (on local SQLite and a throwaway Turso database) | 206 checks passing |
| Shared AI checking logic | 57 checks passing |
| Data integrity of the bundled cases (`npm run check:data`) | Passing |
| Drive, live on the real account | Passed: connection, folder creation without duplicates, storing from a URL, duplicate detection, text extraction, a refusing source reported rather than bypassed |
| Manual upload | Deployed. Checks with Apps Script simulated are passing. Not yet tried on the real Drive account |

## Known limits and next steps

- **No lawyer review yet.** The AI reports should be read by a legal professional.
- **Long judgments are read only in part.** A multi-pass analysis would read the middle too.
- **Documents without numbered paragraphs get no observations.** This affects many US opinions and orders. Page or section references are needed instead.
- **A second AI check is planned.** A second model would mark each observation as supported, partly supported or unsupported.
- **The newest published case is thin.** Perry v. Schwarzenegger has no summary, timeline or analysis yet, and it overlaps the existing Hollingsworth v. Perry page.
- **Smaller items:**
  - pre-rendered pages for search engines
  - splitting the large JavaScript bundle
  - choosing a licence
  - re-adding the cases that were removed for lack of readable text
