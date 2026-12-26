"""End-to-end check of the built site (vite preview). Usage: python scripts/e2e_check.py [base_url]
Checks: every nav link, console errors, search + filters, interactive timeline, report pages, mobile layout (no horizontal overflow).
Screenshots go to test-output/ (git-ignored)."""
import sys, re
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/nyayalens/").rstrip("/") + "/"
OUT = Path(__file__).resolve().parents[1] / "test-output"
OUT.mkdir(exist_ok=True)
problems, passed = [], []


def check(name, cond, extra=""):
    (passed if cond else problems).append(f"{name} {extra}".strip())
    print(("PASS " if cond else "FAIL ") + name, extra if not cond else "")


def run(browser, label, viewport):
    ctx = browser.new_context(viewport=viewport)
    pg = ctx.new_page()
    menu = viewport["width"] < 1024  # below the lg breakpoint the header uses the Menu button
    errors = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("requestfailed", lambda r: errors.append("request failed: " + r.url))

    def go(path):
        pg.goto(BASE + "#" + path, wait_until="networkidle")
        pg.wait_for_timeout(250)

    def overflow():
        return pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")

    routes = ["/", "/search", "/tracker", "/tracker/attorney-general-v-satish", "/analysis", "/analysis/eval-attorney-general-v-satish",
              "/analysis/eval-dashrath-rupsingh-rathod", "/analysis/eval-ai-vodafone-international-holdings", "/analysis/eval-ai-riley-v-california-cell-phone", "/resources", "/research", "/about", "/case/attorney-general-v-satish",
              "/case/vodafone-international-holdings", "/provision/pocso-7", "/provision/crpc-273",
              "/compare/attorney-general-v-satish", "/ask", "/community", "/community/new", "/community/guidelines", "/privacy", "/terms", "/account", "/notifications", "/moderation", "/admin/cases", "/admin/storage", "/community/d/00000000-0000-0000-0000-000000000000"]
    for r in routes:
        go(r)
        check(f"[{label}] route {r} renders heading", pg.locator("h1").count() >= 1)
        check(f"[{label}] route {r} no horizontal overflow", overflow() <= 1, f"(overflow {overflow()}px)")
        if r in ("/", "/search", "/tracker/attorney-general-v-satish", "/analysis/eval-attorney-general-v-satish", "/case/attorney-general-v-satish"):
            pg.screenshot(path=str(OUT / f"{label}{r.replace('/', '_') or '_home'}.png"), full_page=True)
    go("/no-such-page")
    check(f"[{label}] unknown route shows not-found page", "does not exist" in pg.inner_text("main"))

    # ---- navigation: each nav link reaches its page ----
    go("/")
    if menu:
        pg.get_by_role("button", name="Menu").click()
    labels = ["Search Judgments", "Case Tracker", "AI Analysis", "Ask NyayaLens", "Community Discussions", "Legal Resources", "Research & Insights", "About NyayaLens", "Home"]
    expect = {"Search Judgments": "#/search", "Case Tracker": "#/tracker", "AI Analysis": "#/analysis", "Ask NyayaLens": "#/ask", "Community Discussions": "#/community", "Legal Resources": "#/resources",
              "Research & Insights": "#/research", "About NyayaLens": "#/about", "Home": "#/"}
    for name in labels:
        if menu and not pg.locator("#mobile-nav").count():
            pg.get_by_role("button", name="Menu").click()
        nav = pg.locator("#mobile-nav") if menu else pg.get_by_role("navigation", name="Main")
        nav.get_by_role("link", name=name, exact=True).click()
        pg.wait_for_timeout(200)
        check(f"[{label}] nav '{name}' goes to {expect[name]}", pg.url.endswith(expect[name]), pg.url)

    # ---- home search panel -> results ----
    go("/")
    pg.get_by_label("Search by").first.select_option("caseNumber")
    pg.get_by_label("Search terms").first.fill("2287 of 2009")
    pg.get_by_role("button", name="Search judgments").click()
    pg.wait_for_selector("article")
    pg.wait_for_timeout(600)
    check(f"[{label}] home search by case number finds Dashrath", "Dashrath" in pg.inner_text("main") and pg.locator("article").count() == 1,
          f"(articles={pg.locator(chr(97)+chr(114)+chr(116)+chr(105)+chr(99)+chr(108)+chr(101)).count()})")

    # ---- search + filters ----
    go("/search")
    total = pg.locator("article").count()
    check(f"[{label}] search lists all 8 cases", total == 8, f"(got {total})")
    pg.locator("#s-q").fill("cheque")
    pg.get_by_role("button", name="Search", exact=True).click()
    pg.wait_for_timeout(300)
    check(f"[{label}] keyword 'cheque' narrows results", pg.locator("article").count() == 1)
    pg.locator("#s-q").fill("zzzz-nothing")
    pg.get_by_role("button", name="Search", exact=True).click()
    pg.wait_for_timeout(300)
    check(f"[{label}] no-match shows empty state", "No judgments match" in pg.inner_text("main"))
    go("/search?analysis=1")
    check(f"[{label}]  'has AI evaluation' filter returns 8", pg.locator("article").count() == 8, f"(got {pg.locator('article').count()})")
    go("/search?domain=Constitutional")
    check(f"[{label}] domain filter Constitutional returns 2", pg.locator("article").count() == 2)
    go("/search?court=bhc-nagpur")
    check(f"[{label}] Nagpur Bench filter returns 2", pg.locator("article").count() == 2, f"(got {pg.locator('article').count()})")
    go("/search?sort=date-asc")
    first = pg.locator("article h3").first.inner_text()
    check(f"[{label}] sort oldest first puts the 2012-or-earlier case first", "Vodafone" in first or "Praful" in first or "Indian Hotel" in first, first[:50])

    # ---- region switcher and California data ----
    go("/search")
    sw = pg.get_by_role("group", name="Jurisdiction")
    check(f"[{label}] region switcher present with two options", sw.get_by_role("button").count() == 2)
    sw.get_by_role("button", name="USA: California").click()
    pg.wait_for_timeout(300)
    n_ca = pg.locator("article").count()
    check(f"[{label}] California region lists 5 cases", n_ca == 5, f"(got {n_ca})")
    check(f"[{label}] California list excludes Maharashtra cases", "Satish" not in pg.inner_text("main"))
    go("/case/riley-v-california-cell-phone")
    check(f"[{label}] California case page renders with verification limits", "Not verified" in pg.inner_text("main") and pg.locator("h1").count() == 1)
    go("/search")
    sw.get_by_role("button", name="India: Maharashtra").click()
    pg.wait_for_timeout(200)
    go("/search")
    check(f"[{label}] switching back restores 8 Maharashtra cases", pg.locator("article").count() == 8)
    # ---- unconfigured backend: honest state, no fake data ----
    for r in ("/community", "/ask", "/account", "/moderation", "/admin/cases"):
        go(r)
        check(f"[{label}] {r} says it is not switched on", "not switched on" in pg.inner_text("main"))
    go("/case/attorney-general-v-satish")
    check(f"[{label}] case page has a Discussion section with a not-configured note", pg.locator("#discussion").count() == 1 and "not switched on" in pg.locator("#discussion").inner_text())
    go("/analysis/eval-attorney-general-v-satish")
    check(f"[{label}] report links each observation to a discussion", pg.locator("a:has-text('Discuss this observation')").count() >= 5)
    go("/auth/callback?error=access_denied")
    pg.wait_for_timeout(400)
    check(f"[{label}] a failed sign-in callback returns to the home page without errors", pg.url.endswith("#/"), pg.url)
    go("/compare/attorney-general-v-satish")
    check(f"[{label}] compare page shows two or more courts and the AI question", pg.locator("article").count() >= 2 and "What exactly changed" in pg.inner_text("main"))
    go("/case/attorney-general-v-satish")
    check(f"[{label}] judgment cards show an examination level", "examined" in pg.inner_text("main") or "subsequent judgment" in pg.inner_text("main"))
    go("/")
    check(f"[{label}] header shows sign-in not configured (no fake login button)", pg.get_by_role("button", name="Continue with Google").count() == 0)
    # ---- timeline interactivity ----
    go("/tracker/gn-saibaba-uapa-gadchiroli")
    pg.wait_for_selector("ol button[aria-expanded]", timeout=8000)
    exp = pg.locator("ol button[aria-expanded]")
    n = exp.count()
    check(f"[{label}] saibaba timeline has 7 events", n == 7, f"(got {n})")
    pg.get_by_role("button", name="Collapse all").click()
    check(f"[{label}] collapse all closes every event", pg.locator("ol button[aria-expanded='true']").count() == 0)
    exp.nth(2).click()
    check(f"[{label}] clicking an event opens its detail", pg.locator("ol button[aria-expanded='true']").count() == 1)
    pg.get_by_role("button", name="Supreme Court", exact=True).click()
    check(f"[{label}] filtering off Supreme Court hides its events", pg.locator("ol > li").count() == 5, f"(got {pg.locator('ol > li').count()})")

    # ---- report pages ----
    go("/analysis/eval-attorney-general-v-satish")
    check(f"[{label}] report has all 13 sections", all(pg.locator(f"#s{i}").count() == 1 for i in range(1, 14)))
    check(f"[{label}] report shows disclaimer", "does not represent any court" in pg.inner_text("main"))
    check(f"[{label}] report observations carry paragraph refs", pg.locator("text=¶ 33").count() >= 1 or pg.locator("text=¶ 32-33").count() >= 1)
    pg.get_by_role("button", name=re.compile(r"^B ")).click()
    shown = pg.locator("section:has(#s8) article").count()
    check(f"[{label}] dimension filter narrows analysis", 0 < shown < 8, f"(got {shown})")
    go("/analysis/eval-dashrath-rupsingh-rathod")
    check(f"[{label}] report with uncaptured paragraphs says so", "No paragraph cited" in pg.inner_text("main"))

    # ---- AI-generated (machine-checked) reports are labelled honestly ----
    go("/analysis/eval-ai-vodafone-international-holdings")
    body = pg.inner_text("main")
    check(f"[{label}] AI report says it is machine-checked and not lawyer-reviewed", "machine-checked" in body and "not reviewed by a lawyer" in body.lower() and "No lawyer has reviewed" in body)
    check(f"[{label}] AI report shows verbatim quotations and coverage limits", "confirmed verbatim" in body and "middle was not read" in body)
    go("/analysis/eval-ai-riley-v-california-cell-phone")
    check(f"[{label}] a report on an opinion without numbered paragraphs says no paragraph is cited", "No paragraph cited" in pg.inner_text("main"))    # ---- provision version selector ----
    go("/provision/crpc-273")
    pg.locator("#v-date").fill("2003-04-01")
    check(f"[{label}] provision picks CrPC version for 2003", "CrPC Section 273" in pg.inner_text("main") and pg.locator("text=On 1 Apr 2003").count() == 1)
    pg.locator("#v-date").fill("2025-01-01")
    check(f"[{label}] provision picks BNSS version for 2025", pg.locator("text=BNSS Section 308").count() >= 1 and "On 1 Jan 2025" in pg.inner_text("main"))

    # ---- external links open safely ----
    go("/resources")
    links = pg.locator("a[href^='https://']")
    bad = [l.get_attribute("href") for l in links.all() if l.get_attribute("rel") != "noopener noreferrer"]
    check(f"[{label}] external links use rel=noopener noreferrer", not bad, str(bad[:3]))
    urls = [l.get_attribute("href") for l in links.all()]
    for want in ["https://www.sci.gov.in/", "https://scr.sci.gov.in/scrsearch/", "https://judgments.ecourts.gov.in/", "https://hcservices.ecourts.gov.in/",
                 "https://www.indiacode.nic.in/", "https://njdg.ecourts.gov.in/"]:
        check(f"[{label}] resources link {want}", want in urls)

    check(f"[{label}] no console errors or failed requests", not errors, str(errors[:3]))
    ctx.close()


with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    run(b, "desktop", {"width": 1440, "height": 900})
    run(b, "tablet", {"width": 820, "height": 1100})
    run(b, "mobile", {"width": 390, "height": 844})
    b.close()
print(f"\n{len(passed)} passed, {len(problems)} failed")
for x in problems:
    print(" -", x)
sys.exit(1 if problems else 0)
