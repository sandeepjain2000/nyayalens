# NyayaLens backend setup

The website works without any of this. Following this guide switches on sign-in, community discussions, the AI window and Drive storage.
Nothing in the repository is a secret. Public values go into GitHub repository **variables**; private values go into **Supabase secrets**.

Hosting stays on GitHub Pages. No AWS service is used.

## 0. Status of each part

| Part | Written | Tested here | Needs you |
| --- | --- | --- | --- |
| Database schema, RLS policies and RPCs (`supabase/migrations`) | Yes | Yes: 129 checks on an in-process PostgreSQL (PGlite) with a Supabase-style role shim (`npm run test:db`) | Run migrations on a real project |
| Edge Function logic (URL guard, source verification, paragraph checking, record normalisation) | Yes | Yes: 49 offline checks, plus 10 live checks against the real DeepSeek API (`npm run test:functions`) | Deploy to Supabase and run once |
| Edge Function entry points (`verify-turnstile`, `ai-chat`, `drive-request`, `drive-sync`) | Yes | **No.** Deno and the Supabase CLI were not available, so these files were never run on Deno | Deploy and smoke-test (section 7) |
| Front end (pages, auth, community, AI window, admin) | Yes | Yes against the built site with no backend (shows "not configured" states). **Not** tested against a live Supabase | Section 7 |
| Google sign-in | Yes | **No** (needs your Google OAuth client) | Section 3 |
| Cloudflare Turnstile | Yes | **No** (needs a Turnstile widget) | Section 4 |
| Apps Script and Drive | Yes (syntax-checked only) | **No** (needs your Google account) | Section 6 |

## 1. Create the Supabase project

1. Create a free project at supabase.com. Note the **project ref** (the part before `.supabase.co`), the **anon key** and the **service role key** (Project Settings > API).
2. Install the Supabase CLI and log in: `supabase login`.
3. In `supabase/config.toml` replace `REPLACE_WITH_YOUR_PROJECT_REF`, then `supabase link --project-ref <ref>`.
4. Apply the schema: `supabase db push` (applies both files in `supabase/migrations`). Or paste each file into the SQL editor in order.
5. Authentication > Providers: leave **only Google** enabled. Turn off email, phone and every other provider.

## 2. First administrator

Roles can only be changed by an administrator or from the SQL editor, which only you can open. After you have signed in once with Google:

```sql
update public.profiles set role = 'admin' where id = '<your user id from Authentication > Users>';
```

Moderators are then appointed from the admin tools (`admin_set_role`).

## 3. Google sign-in

1. Google Cloud Console > create a project > APIs & Services > OAuth consent screen (External). Scopes: `openid`, `email`, `profile` only.
2. Credentials > Create OAuth client ID > **Web application**.
   - Authorised redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`
   - (Authorised JavaScript origins can stay empty; the redirect goes through Supabase.)
3. Copy the client ID and client secret into Supabase > Authentication > Providers > Google. The secret stays in Supabase.
4. Supabase > Authentication > URL configuration:
   - Site URL: `https://<your-github-user>.github.io/nyayalens/`
   - Redirect URLs: the same URL, plus `http://localhost:5173/nyayalens/` for development.
5. While the consent screen is in "Testing", only listed test users can sign in. Publish the app to let everyone in.

This Google account for visitors is **separate** from the Drive storage account in section 6.

## 4. Cloudflare Turnstile

1. Cloudflare dashboard > Turnstile > add a widget for `<your-github-user>.github.io` (and `localhost` for development).
2. The **site key** is public (goes in `VITE_TURNSTILE_SITE_KEY`). The **secret key** goes only into Supabase secrets.
3. Cloudflare's documented test keys can be used for development (site key `1x00000000000000000000AA` always passes). Do not use them in production.

Posting is refused unless the `verify-turnstile` function has confirmed a token with Cloudflare. To disable the requirement for local development only: `update public.app_settings set value = 'false'::jsonb where key = 'captcha_required';`. Set it back to `true` before going live.

## 5. Supabase secrets and function deployment

```bash
supabase secrets set DEEPSEEK_API_KEY=...            # https://platform.deepseek.com
supabase secrets set TURNSTILE_SECRET_KEY=...
supabase secrets set APPS_SCRIPT_SHARED_SECRET=...   # a long random string you make up (24+ characters); also used in section 6
supabase secrets set APPS_SCRIPT_URL=...             # the deployed web app URL from section 6 (can be set later)
# optional
supabase secrets set ALLOWED_ORIGIN=https://<your-github-user>.github.io
supabase secrets set FETCH_ALLOWLIST=indiankanoon.org,sci.gov.in,...   # replaces the built-in list of court hosts

supabase functions deploy verify-turnstile
supabase functions deploy ai-chat
supabase functions deploy drive-request
supabase functions deploy drive-sync --no-verify-jwt
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions automatically. The service role key never leaves Supabase. DeepSeek is only ever called from `ai-chat`, never from the browser.

## 6. Google Drive and Apps Script

The storage account is whichever Google account deploys the script. Nothing is hardcoded.

1. Sign in to the Google account you want to own the archive (it can be different from your visitor-login account).
2. script.google.com > New project. Copy the files from `apps-script/` (`appsscript.json` via Project Settings > "Show appsscript.json", then each `.gs`).
3. Project Settings > Script properties, add:
   - `SHARED_SECRET` = the same value as `APPS_SCRIPT_SHARED_SECRET`
   - `SYNC_URL` = `https://<project-ref>.supabase.co/functions/v1/drive-sync`
4. Run `setup()` in the editor. Google asks you to authorise Drive, Docs and external requests for this account. This creates `NyayaLens/` and its sub-folders and logs the root folder ID. Running it again reuses existing folders and creates no duplicates. `whoAmI()` shows which account is in use.
5. Deploy > New deployment > Web app. Execute as **Me**, access **Anyone** (the shared secret is the gate; requests without it are refused). Copy the web app URL and set it as the Supabase secret `APPS_SCRIPT_URL`.
6. In the site, sign in as admin > account menu > **Document storage**: paste the root folder ID, give the account a label, press **Test connection**, then **Create folder structure**.
7. Drive stays private. Nothing is shared publicly, and the site only stores Drive file IDs, never links to private files.

**Switching the storage account.** Repeat steps 1 to 6 with the new account, test a sample document there, then update the Supabase secrets and the root folder ID in the admin page. Documents already stored are not moved or deleted; keep the old Drive until you have verified the new one. Re-deploying is also required after any code change (Deploy > Manage deployments > New version).

**Quotas and costs (check Google's current limits).** Consumer Google accounts have a Drive quota shared with Gmail and Photos (15 GB free at the time of writing). Apps Script has daily limits for URL Fetch calls and total trigger run time, and a 6-minute limit per execution; the collection queue works in time-boxed batches and resumes. Drive's built-in OCR is free, accepts files up to about 10 MB, and is best-effort; anything bigger or poor is marked `needs-ocr` rather than guessed. DeepSeek is pay-as-you-go: the app limits AI calls per user per hour (`check_ai_rate`) and the admin tools are admin-only. Watch usage in the Apps Script dashboard, Drive storage page and the DeepSeek console.

**Source sites.** Only allow-listed court and government hosts are fetched, with a delay between requests. A login, CAPTCHA or access refusal is reported as an error and never bypassed; upload the document by hand and record its URL instead. Check each source's terms before collecting in bulk.

## 7. Build with the backend and smoke-test

GitHub repository > Settings > Secrets and variables > Actions > **Variables** (not secrets): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`. The deploy workflow passes them to the build. For local work copy `.env.example` to `.env.local`.

Smoke test, in order:

1. Open the site: header shows **Continue with Google**. Sign in, choose a display name (Account page).
2. Community: start a discussion (CAPTCHA appears), comment, reply, support, report. Check the notification arrives for the other user.
3. As admin: Ask NyayaLens > **Add a case**. Paste an official URL, identify, draft, confirm. Read the "found in source / NOT in source" chips before publishing.
4. Run AI analysis on the saved case, save it as a draft, then publish it in the Case library.
5. Document storage: test connection, create folders, then store a source document. Store the same URL again: the second attempt must report a duplicate and create no new file.

If a step fails, the page shows a plain-language error. The Edge Function logs are in the Supabase dashboard.

## 8. What the AI may and may not claim

- A field is shown as verified only if it appears in the source text that was actually fetched or pasted.
- With no source text the model can only suggest candidates from memory; they are labelled unverified.
- Paragraph references that do not exist in the text are dropped; quotes not found in the text are removed; "verified fact" without a confirmed paragraph is downgraded.
- AI output is saved as a draft and published only by an administrator.
- Community discussion about an AI observation is stored separately from the observation.
