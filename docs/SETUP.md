# NyayaLens backend setup (Cloudflare Worker + Turso)

The website works without any of this. Following this guide switches on sign-in, community discussions, the AI window and Drive storage.
Nothing in the repository is a secret. Public values go into GitHub repository **variables**; private values go into **Cloudflare Worker secrets**.

Hosting stays on GitHub Pages. No Supabase and no AWS service is used by the project itself (Turso runs its database in a region you choose; the current one is `aws-ap-south-1`).

```
browser (GitHub Pages)  ->  Cloudflare Worker (worker/)  ->  Turso database (tables nl_*)
                                 |-> Google (sign-in)  |-> Cloudflare Turnstile  |-> DeepSeek  |-> Apps Script -> Google Drive
```

The browser never holds the Turso token, the Google client secret, the Turnstile secret or the DeepSeek key. SQLite has no row-level security, so the Worker is the only gate: it checks the signed-in user, role, CAPTCHA pass, rate limit and input on every write.

## 0. Status of each part

| Part | Written | Tested | Still needs you |
| --- | --- | --- | --- |
| Database schema (`worker/schema`, all tables prefixed `nl_`) | Yes | Yes. Applied to the real Turso database `nyayalens` (21 tables, 8 categories) | Nothing |
| Worker logic (sign-in, community, moderation, catalogue, AI window, Drive bridge, sync) | Yes | Yes. 206 checks, run on local SQLite **and** on a throwaway real Turso database through the production HTTP adapter (`npm run test:worker`) | Deploy it |
| AI logic (URL guard, source verification, paragraph checks) | Yes | Yes. 49 checks, plus live DeepSeek checks earlier (`npm run test:logic`) | Nothing |
| Front end against the API | Yes | Built and browser-tested with no API configured (honest "not switched on" states). **Not** tested against a deployed Worker | Deploy, then smoke-test (section 8) |
| Google sign-in | Yes | Flow logic tested with Google stubbed. **Not** tested against real Google | Section 4 |
| Cloudflare Turnstile | Yes | Logic tested with Cloudflare stubbed. **Not** tested live | Section 3 |
| Apps Script and Drive | Yes (syntax-checked only) | **No** | Section 7 |

## 1. Turso database (done)

The database exists: `libsql://nyayalens-jain35.aws-ap-south-1.turso.io` (organization `jain35`). Its token is stored outside the repo in `keysai\turso_nyayalens.json`.
To rebuild the schema anywhere: `node --experimental-strip-types worker/scripts/apply-schema.mjs <credentials.json>` (safe to repeat). After setup, **revoke the platform token** (Turso > Settings > API Tokens).

## 2. Deploy the Worker

```bash
cd worker
npm install
npx wrangler login                 # opens a browser; click Allow
npx wrangler deploy                # first deploy: note the URL it prints, https://nyayalens-api.<subdomain>.workers.dev
```

1. Put that URL in `worker/wrangler.toml` as `WORKER_URL`, and your Google client id as `GOOGLE_CLIENT_ID` (section 4), then deploy again.
2. Set the secrets (each command asks for the value; nothing is written to disk or to git):

```bash
npx wrangler secret put DB_TOKEN                    # from keysai/turso_nyayalens.json
npx wrangler secret put SESSION_SECRET              # any long random string (32+ characters)
npx wrangler secret put GOOGLE_CLIENT_SECRET        # section 4
npx wrangler secret put TURNSTILE_SECRET_KEY        # section 3
npx wrangler secret put DEEPSEEK_API_KEY
npx wrangler secret put ADMIN_EMAILS                # your Google email; comma-separate several
npx wrangler secret put APPS_SCRIPT_SHARED_SECRET   # a long random string; also used in section 7
npx wrangler secret put APPS_SCRIPT_URL             # section 7 (can be added later)
# optional: FETCH_ALLOWLIST  (comma-separated hosts that replace the built-in list of court sites)
```

Check it: open `<worker url>/health` in a browser. It should answer `{"ok":true,...}`.

## 3. Cloudflare Turnstile

Add a widget for `sandeepjain2000.github.io` (and `localhost` for development). The **site key** is public and goes in the GitHub variable `VITE_TURNSTILE_SITE_KEY`. The **secret key** is the Worker secret `TURNSTILE_SECRET_KEY`.

Posting is refused unless the Worker has verified a token with Cloudflare. To switch the requirement off for local development only, run against the database: `UPDATE nl_settings SET value='false' WHERE key='captcha_required';` and set it back to `'true'` before going live. Cloudflare's test site key `1x00000000000000000000AA` always passes (development only).

## 4. Google sign-in

1. Google Cloud Console > project `NyayaLens` > Google Auth Platform. Branding: app name and support email. Data Access: `openid`, `email`, `profile`. Audience: External.
2. Clients > Create client > **Web application**.
   - Authorised redirect URI: `https://nyayalens-api.<subdomain>.workers.dev/auth/google/callback` (the Worker URL from section 2).
3. Copy the client id into `GOOGLE_CLIENT_ID` in `wrangler.toml` (it is public) and the client secret into the Worker secret `GOOGLE_CLIENT_SECRET`.
4. While the app is in "Testing", only the test users you list can sign in. Publish it (Audience > Publish) for everyone.

Your own email in `ADMIN_EMAILS` makes your account an administrator when you sign in with that verified Google address. Moderators are appointed by an administrator later.

How the sign-in is protected: the Worker does the OAuth code exchange (the client secret never leaves it); the browser gets a one-time code that only works with a secret verifier held in that browser tab; sessions are random tokens of which only a hash is stored; there are no cookies.

## 5. Switch the website on

GitHub repository > Settings > Secrets and variables > Actions > **Variables**: `VITE_API_URL` (the Worker URL) and `VITE_TURNSTILE_SITE_KEY`. Then re-run the "Deploy NyayaLens to GitHub Pages" workflow. For local work copy `.env.example` to `.env.local`.

## 6. Cloudflare/Worker costs and limits

The free Workers plan allows a generous number of requests per day and a short CPU time per request; the AI calls wait on DeepSeek, which does not count as CPU. Turso's free plan includes a monthly storage and read/write allowance. Check both dashboards for current limits. DeepSeek is pay-as-you-go: the Worker limits AI calls per user per hour and only administrators can run ingestion.

## 7. Google Drive and Apps Script (optional archive of source documents)

1. Sign in to the Google account that should own the archive (it can differ from your visitor-login account).
2. script.google.com > New project. Copy the files from `apps-script/` (`appsscript.json` via Project Settings > "Show appsscript.json", then each `.gs`).
3. Project Settings > Script properties: `SHARED_SECRET` (same value as the Worker secret `APPS_SCRIPT_SHARED_SECRET`) and `SYNC_URL` = `https://nyayalens-api.<subdomain>.workers.dev/sync`.
4. Run `setup()` and authorise. It creates `NyayaLens/` with its sub-folders (re-running creates no duplicates) and logs the root folder id. `whoAmI()` shows which account is in use.
5. Deploy > New deployment > Web app. Execute as **Me**, access **Anyone** (the shared secret is the gate). Set the web app URL as the Worker secret `APPS_SCRIPT_URL`.
6. On the site (admin) open **Document storage**: paste the root folder id, press **Test connection**, then **Create folder structure**.
7. Drive stays private. The site stores Drive file ids, never links to private files.

**Switching the storage account:** repeat 1 to 6 with the new account, test a sample document there, update the secrets and the folder id. Nothing already stored is moved or deleted. Redeploy the web app as a new version after any code change.

**PDF to AI pipeline:** in the AI window, after saving a case: Store source document in Drive, then Extract text from the stored document (Drive's OCR, files up to about 10 MB; larger or poor scans are reported as needing other OCR), then Run AI analysis on the extracted text. Paragraph references that do not exist in the text are dropped.

**Source sites:** only allow-listed court and government hosts are fetched, with a delay between requests. A login, CAPTCHA or refusal is reported and never bypassed.

**Manual upload (when a source refuses automated downloads):** some court sites block Google Apps Script (supremecourt.gov answers 403). Download the PDF in your own browser, then use **Upload a document by hand** on *Document storage*, or **Upload the PDF by hand** after saving a case in the AI window. PDF only, up to 15 MB. The public source address is required and is recorded with the file; the register marks it `user-uploaded`. The same content uploaded twice is detected by its SHA-256 hash and not stored again. After changing `Config.gs`, `Store.gs` or `WebApp.gs`, redeploy: Deploy > Manage deployments > edit (pencil) > Version: **New version** > Deploy. The web app URL stays the same.

## 8. Smoke test, in order

1. Open the site: the header shows **Continue with Google**. Sign in; choose a display name (Account page).
2. Community: start a discussion (a CAPTCHA appears), comment, reply, support, report. Check the other user gets a notification.
3. As admin: Ask NyayaLens > **Add a case**. Paste an official URL, identify, draft, confirm. Read the "found in source / NOT in source" chips before publishing.
4. Save, store in Drive, extract text, run the AI analysis, save it as a draft, publish it in the Case library.
5. Store the same URL again: it must report a duplicate and create no new file.

If a step fails the page shows a plain-language error. Worker logs: Cloudflare dashboard > Workers > nyayalens-api > Logs.

## 9. What the AI may and may not claim

- A field is shown as verified only if it appears in the source text that was actually fetched or pasted.
- With no source text the model can only suggest candidates from memory; they are labelled unverified.
- Paragraph references that do not exist in the text are dropped; quotes not found in the text are removed; "verified fact" without a confirmed paragraph is downgraded.
- AI output is saved as a draft and published only by an administrator.
- Community discussion about an AI observation is stored separately from the observation.
