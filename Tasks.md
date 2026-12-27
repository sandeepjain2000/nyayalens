# NyayaLens: tasks

Last updated: 26 December 2026. Live site: https://sandeepjain2000.github.io/nyayalens/ · API: https://nyayalens-api.nyayalens.workers.dev

Legend: **Owner** = needs you (a login, an account or a decision). **Assistant** = can be done in a working session without you.

---

## Pending

### 0. Push the latest code to the GitHub repository (pending, owner chose to wait)

**State.** Everything up to the logo change is already on GitHub (`500e6af`) and deployed. The newest work exists **only on this computer**, uncommitted: the rewritten `README.md` and this `Tasks.md`.

**Steps**
- [ ] **Owner:** say when to go ahead.
- [ ] **Assistant:** `git add README.md Tasks.md`, commit, `git push origin main`; the Pages workflow then redeploys (the README and Tasks.md do not change the site itself).
- [ ] Check first that nothing private is staged: never add `keysai/`, `client.txt`, token files or `NyayaLens_Review_26_December_2026.txt` unless you want that review note public (they are ignored or left untracked on purpose).
- [ ] Until then, do not edit or push from another machine without pulling first, so nothing is overwritten.

### 1. PDF pipeline: Google Drive + Apps Script (pending)

**Why.** Many judgments exist only as PDFs (Supreme Court of India, Bombay High Court, supremecourt.gov, courts that block automated downloads). Today the site can read **web pages** (Indian Kanoon, Cornell LII) and **pasted text**, but it cannot read a PDF address. This pipeline would let an admin paste a PDF link and get: stored private copy in Drive → extracted text → AI analysis.

**State.** Code written and syntax-checked (`apps-script/*.gs`, Worker route `drive.request`, admin pages *Document storage* and *Add a case*). **Never run against a real Google account.** The "store → extract text → analyse" buttons in the AI window exist but are untested live.

**Steps**
- [ ] **Owner:** sign in to the Google account that should own the archive; create an Apps Script project; paste the files from `apps-script/` (docs/SETUP.md §7).
- [ ] **Owner:** in Script properties set `SHARED_SECRET` (the value is saved in `keysai\worker_secrets.json` as `APPS_SCRIPT_SHARED_SECRET`) and `SYNC_URL` = `https://nyayalens-api.nyayalens.workers.dev/sync`; run `setup()` and authorise; deploy as a Web app (Execute as: Me, Access: Anyone).
- [ ] **Assistant:** set the Worker secret `APPS_SCRIPT_URL` to the web-app address you send, and redeploy.
- [ ] **Owner:** on the site open *Document storage*: paste the root folder id, **Test connection**, **Create folder structure**.
- [ ] **Assistant + owner:** test with (a) a text-based PDF, (b) a scanned PDF, (c) the same URL twice (must report a duplicate, no second file), (d) a source that refuses (403) (must report it, never bypass it).
- [ ] **Assistant:** if text extraction is poor, improve (Drive OCR limit about 10 MB; larger files are reported as `needs-ocr`).
- [ ] **Assistant:** once it works, add the cases that were removed for lack of readable text (see 4).

**Known limits to keep in mind.** Drive's free storage is shared with Gmail and Photos; Apps Script has daily URL-fetch and run-time quotas; OCR quality varies on scans; only allow-listed court/government hosts are fetched.

### 2. Revoke the Turso platform token (not urgent)
- [ ] **Owner:** Turso → Settings → API Tokens → revoke. It can still create and delete databases in the `jain35` organisation. Not needed day to day (the Worker uses a database-only token). A copy sits in `keysai\turso_platform_token.txt`: delete that file too.

### 3. Lawyer review of the AI reports
- [ ] **Owner:** have a legal professional read the 11 generated reports (they are labelled *AI-generated · references machine-checked · not reviewed by a lawyer*). Record corrections; if a report is wrong, fix or unpublish it.
- [ ] Decide whether reviewed reports should get a distinct label (for example *Reviewed by …*).

### 4. Re-add the cases removed for lack of an analysis
These were removed on 26 Dec 2026 because no readable judgment text was available. They are in git history (commit before `373e2da`).
- [ ] People v. Anderson (1972), Tarasoff v. Regents (1976), Dynamex v. Superior Court (2018): sources (Justia) refuse automated access. Needs the PDF pipeline (1) or pasted text.
- [ ] Param Bir Singh v. State of Maharashtra (Bombay HC, 2021): only source was a site not on the allow-list.
- [ ] 2006 Mumbai train blasts: no judgment text recorded; decide which judgment to analyse (HC 2015 / SC stay 2025).

### 5. Quality of the AI analysis
- [ ] **Long judgments:** judgments over 90,000 characters are read only as the opening 40,000 + closing 50,000 characters. Share of the judgment actually read: Maratha reservation 12%, Kasab 17%, Saibaba 24%, Vodafone 29%, Dance bars 50%, Google v. Oracle 76%, Brown v. Plata 87%; Praful Desai, Riley, Brown v. EMA and Hollingsworth v. Perry are read whole. Add a chunked, multi-pass analysis so the middle is read too.
- [ ] **Analyse the courts below** (Bombay High Court judgments of the Supreme Court matters) so *Compare the courts' reasoning* can compare what each court actually said, not only the records.
- [ ] **Chat context:** *Ask NyayaLens* answers from structured case records (summary, issues, outcomes, paragraphs read), not from full judgment text. Add retrieval of the relevant judgment passages before answering.
- [ ] **Observations with no paragraph:** California opinions have no numbered paragraphs; consider page or section references instead.

### 6. Google sign-in polish (optional)
- [ ] Branding verification (to show the app name on Google's consent screen and drop the "unverified app" screen) needs ownership of a domain. `github.io` cannot be verified. Options: buy a domain (for example a `.in`), host the site on it, then verify. Until then sign-in works for everyone with Google's "unverified app" notice (cap about 100 new users while unverified).

### 7. Smaller improvements from the 26 Dec review
- [ ] Case pages: make source-document availability more visible.
- [ ] Case tracker: show which stages are verified and which incomplete.
- [ ] Administration: show document extraction and AI processing status per document (the data exists in `nl_documents`; no page yet).
- [ ] Homepage: say clearly which reports are worked examples, which are generated, and which are lawyer-reviewed.
- [ ] Choose a licence for the repository (none chosen yet).
- [ ] Optional: unify the colour scheme with the logo blue (header uses the logo's blue for "Lens"; the rest of the site uses gold accents).

---

## Decisions already made
- Two regions stay: **India: Maharashtra** and **USA: California** (the review suggested Maharashtra only; owner decided to keep both).
- Hosting stays on GitHub Pages. No Supabase. Backend = Cloudflare Worker + Turso (SQLite), tables prefixed `nl_`.
- Google is the only sign-in provider. Turnstile verified server-side. AI keys never reach the browser.
- Cases and reports are real and source-linked only; nothing is invented. AI output is always labelled by how it was produced and checked.

---

## Done

| When | What |
| --- | --- |
| Dec 2026 | Static site: search, case tracker, provisions, resources, research, About; Maharashtra dataset; two hand-checked worked evaluations |
| Dec 2026 | California region and dataset; region switcher |
| 26 Dec | Backend on Cloudflare Worker + Turso (21 `nl_` tables): Google sign-in, community discussions, moderation, notifications, Turnstile, rate limits, catalogue, AI window (DeepSeek), Drive bridge, Apps Script sync |
| 26 Dec | Live sign-in tested with an admin account and a normal account; posting with Turnstile tested |
| 26 Dec | First admin-added case (Shalini Shyam Shetty v. Rajendra Shankar Patil, 2010) with a published 14-observation analysis |
| 26 Dec | 11 AI-generated, machine-checked evaluations of bundled cases from real judgment text; second-stage citation check (quote must sit inside the cited paragraph; 53 of 57 pairs passed, 2 citations removed) |
| 26 Dec | Cases without an analysis removed (5); counts now 8 Maharashtra + 5 California (+1 admin-added) |
| 26 Dec | Compare-the-courts page; examination-level labels; privacy policy and terms pages; logo, favicons and share image |
| Tests | Worker 206 checks (local SQLite and a throwaway real Turso database); shared AI logic 57; browser 342; data check |
