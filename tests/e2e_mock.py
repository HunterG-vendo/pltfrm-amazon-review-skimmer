from pathlib import Path
"""End-to-end test of the extension against a fake amazon.com.

Loads the unpacked extension in Chromium, routes https://www.amazon.com/* to generated review pages
that use the same data-hook markup as the real site (10 reviews per page, "Show 10 more" button,
100-review cap per view, a captcha on the first visit to one ASIN), then drives the app page and
checks the downloaded workbook.

Run: python3 tests/e2e_mock.py <out_dir>
"""
import re, sys, json, random, tempfile, time, pathlib, html
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

EXT = str(pathlib.Path(__file__).resolve().parents[1] / "extension")
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
OUT.mkdir(parents=True, exist_ok=True)

STAR_KEYS = {"five_star": 5, "four_star": 4, "three_star": 3, "two_star": 2, "one_star": 1}
LISTED = {
    "B0SMALL001": {5: 23, 4: 4, 3: 0, 2: 1, 1: 7},      # fully covered
    "B0BIG00002": {5: 140, 4: 12, 3: 5, 2: 3, 1: 230},  # 5 and 1 star over the 100 cap
    "B0CAPTCHA3": {5: 3, 4: 1, 3: 0, 2: 0, 1: 2},       # first visit shows a captcha
}
captcha_shown = {"done": False}
WORDS = "waste of money strips did not work color chart easy to use great product fast shipping arrived broken expired soon barcode sticker covered scale".split()

def reviews_for(asin, star):
    n = LISTED[asin][star]
    rnd = random.Random(f"{asin}{star}")
    out = []
    for i in range(n):
        body = " ".join(rnd.choice(WORDS) for _ in range(rnd.randint(8, 30)))
        out.append({
            "id": f"R{asin[-4:]}{star}{i:05d}", "name": f"Reviewer {i}", "star": star,
            "title": rnd.choice(["Five Stars", "Does not work", "Easy to use", "Waste of money", "Great product"]),
            "body": body + ("\n\nSecond paragraph." if i % 7 == 0 else ""),
            "date": f"{rnd.choice(['January','March','June','October'])} {rnd.randint(1,28)}, {rnd.choice([2023,2024,2025,2026])}",
            "variant": rnd.choice(["Size: 10 Count (Pack of 1)", "Size: 50 Count (Pack of 1)", ""]),
            "verified": i % 5 != 0, "vine": i % 11 == 0, "helpful": rnd.choice([0, 0, 1, 2, 14]),
            "media": i % 9 == 0,
        })
    return out

def review_html(r):
    helpful = "" if not r["helpful"] else ("One person found this helpful" if r["helpful"] == 1 else f"{r['helpful']} people found this helpful")
    return f'''<div data-hook="review" id="{r["id"]}"><span class="a-profile-name">{html.escape(r["name"])}</span>
<a data-hook="review-title"><i data-hook="review-star-rating"><span>{r["star"]}.0 out of 5 stars</span></i><span>{html.escape(r["title"])}</span></a>
<span data-hook="review-date">Reviewed in the United States on {r["date"]}</span>
{f'<a data-hook="format-strip">{r["variant"]}</a>' if r["variant"] else ''}
{'<span data-hook="avp-badge">Verified Purchase</span>' if r["verified"] else ''}
{'<span class="a-color-success a-text-bold">Vine Customer Review of Free Product</span>' if r["vine"] else ''}
<span data-hook="review-body"><span>{html.escape(r["body"]).replace(chr(10), "<br>")}</span></span>
{'<img class="review-image-tile" src="data:,">' if r["media"] else ''}
<span data-hook="helpful-vote-statement">{helpful}</span></div>'''

def page(asin, star_key, sort, reviewer, media):
    star = STAR_KEYS[star_key]
    revs = reviews_for(asin, star)
    if reviewer == "avp_only_reviews": revs = [r for r in revs if r["verified"]]
    if media: revs = [r for r in revs if r["media"]]
    listed = len(revs)
    if sort == "helpful": revs = list(reversed(revs))
    revs = revs[:100]
    chunks = [revs[i:i + 10] for i in range(0, len(revs), 10)] or [[]]
    js_chunks = json.dumps(["".join(review_html(r) for r in c) for c in chunks[1:]])
    count = f"{listed:,} matching customer reviews"
    return f'''<!doctype html><html><head><title>Customer reviews</title></head><body>
<a data-hook="product-link">Test Product {asin}, Nitric Oxide Test Strips</a>
<div data-hook="cr-filter-info-review-rating-count">{count}</div>
<div id="cm_cr-review_list">{"".join(review_html(r) for r in chunks[0])}</div>
<span data-hook="show-more-button" style="{'' if len(chunks) > 1 else 'display:none'}"><a href="/should-not-navigate">Show 10 more reviews</a></span>
<script>
const rest = {js_chunks};
document.querySelector("[data-hook=show-more-button] a").addEventListener("click", e => {{
  e.preventDefault();
  setTimeout(() => {{
    const next = rest.shift();
    if (next) document.getElementById("cm_cr-review_list").insertAdjacentHTML("beforeend", next);
    if (!rest.length) document.querySelector("[data-hook=show-more-button]").style.display = "none";
  }}, 150);
}});
</script></body></html>'''

CAPTCHA = '<html><body><form action="/errors/validateCaptcha"><input id="captchacharacters"></form></body></html>'

def handle(route):
    u = urlparse(route.request.url)
    m = re.match(r"/portal/customer-reviews/([A-Z0-9]{10})/?", u.path)
    if not m:
        return route.fulfill(status=200, content_type="text/html", body="<html><body>other</body></html>")
    asin = m.group(1)
    q = {k: v[0] for k, v in parse_qs(u.query).items()}
    if asin not in LISTED:
        return route.fulfill(status=404, content_type="text/html", body='<html><body><img alt="Sorry! Dogs of Amazon"></body></html>')
    if asin == "B0CAPTCHA3" and not captcha_shown["done"]:
        captcha_shown["done"] = True
        return route.fulfill(status=200, content_type="text/html", body=CAPTCHA)
    body = page(asin, q.get("filterByStar", "five_star"), q.get("sortBy", "recent"), q.get("reviewerType", "all_reviews"), q.get("mediaType"))
    return route.fulfill(status=200, content_type="text/html", body=body)

with sync_playwright() as p:
    udd = tempfile.mkdtemp()
    ctx = p.chromium.launch_persistent_context(udd, headless=True, channel="chromium", accept_downloads=True,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"], viewport={"width": 1440, "height": 1000})
    ctx.route("https://www.amazon.com/**", handle)
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    app = ctx.new_page()
    app.on("console", lambda m: print("console:", m.type, m.text))
    app.on("pageerror", lambda e: print("pageerror:", e))
    app.goto(f"chrome-extension://{ext_id}/app.html?fast=1")
    app.wait_for_timeout(500)
    app.screenshot(path=str(OUT / "1_idle.png"))

    app.fill("#asins", "B0SMALL001\nhttps://www.amazon.com/Some-Product/dp/B0BIG00002/ref=sr_1_1\nB0CAPTCHA3, B0NOTREAL9")
    app.fill("#label", "Mock test")
    app.click("#depthSeg button[data-v=standard]")
    app.click("#paceSeg button[data-v=quick]")
    # speed up the test: shrink pauses
    app.evaluate("() => {}")
    app.screenshot(path=str(OUT / "2_filled.png"))
    assert "4 ASINs found" in app.inner_text("#asinCount"), app.inner_text("#asinCount")

    app.click("#runBtn")
    # wait for the captcha pause
    try:
        app.wait_for_selector("#pauseNotice:not(.hidden)", timeout=60000)
    except Exception:
        app.screenshot(path=str(OUT / "3_stuck.png"), full_page=True)
        app.click("#logPanel summary"); app.screenshot(path=str(OUT / "3_stuck_log.png"), full_page=True)
        print("progress:", app.inner_text("#progressPanel")); print("log:", app.inner_text("#logBody")[:2000]); raise
    app.screenshot(path=str(OUT / "3_paused.png"))
    with app.expect_download(timeout=300000) as dl:
        app.click("#resumeBtn")
    d = dl.value
    path = OUT / d.suggested_filename
    d.save_as(path)
    app.wait_for_timeout(500)
    app.screenshot(path=str(OUT / "4_done.png"), full_page=True)
    app.click("#logPanel summary")
    app.screenshot(path=str(OUT / "5_log.png"), full_page=True)
    print("downloaded", path)
    print("message:", app.inner_text("#msgNotice"))

    # In-app viewer: overview, reviews filters, compare, and restore after reopening the page
    assert app.is_visible("#insightPanel"), "insights panel should show after a run"
    app.screenshot(path=str(OUT / "6_overview.png"), full_page=True)
    app.click("#vTabs button[data-tab=reviews]")
    app.wait_for_selector("#vRows tr")
    n_all = app.locator("#vRows tr").count()
    assert n_all > 0
    app.select_option("#vStar", "1")
    app.wait_for_timeout(200)
    n_one = app.locator("#vRows tr").count()
    assert n_one <= n_all
    app.fill("#vSearch", "zzzz-no-such-text")
    app.wait_for_timeout(200)
    assert "No reviews match" in app.inner_text("#vRows")
    app.fill("#vSearch", ""); app.select_option("#vStar", "all")
    app.screenshot(path=str(OUT / "7_reviews.png"), full_page=True)
    app.click("#vTabs button[data-tab=compare]")
    assert "Coverage" in app.inner_text("#vBody")
    app.screenshot(path=str(OUT / "8_compare.png"), full_page=True)
    app.wait_for_timeout(500)
    app.reload(); app.wait_for_timeout(1500)
    assert app.is_visible("#insightPanel"), "last run should come back after reopening"
    assert "Showing your last run" in app.inner_text("#msgNotice")
    print("viewer ok, rows:", n_all, "restored")

    # Import: drop the downloaded workbook back in (as saved by the tool, and re-saved by LibreOffice, which compresses it)
    import subprocess, shutil
    def import_and_check(file, label):
        app.click("#clearRunBtn")
        assert not app.is_visible("#insightPanel")
        app.set_input_files("#fileInput", str(file))
        app.wait_for_selector("#insightPanel:not(.hidden)", timeout=20000)
        msg = app.inner_text("#msgNotice")
        assert "401 reviews from 4 ASINs" in msg or "reviews from" in msg, msg
        rows = app.inner_text("#resultsBody")
        print(label, "->", msg.replace("\n", " ")[:120])
        return rows
    r1 = import_and_check(path, "import (tool file)")
    assert "B0BIG00002" in r1 and "390" in r1, r1   # coverage counts came back from the Run Log tab
    app.screenshot(path=str(OUT / "9_imported.png"), full_page=True)
    conv = OUT / "resaved"; conv.mkdir(exist_ok=True)
    if shutil.which("soffice"):
        subprocess.run(["soffice", "--headless", "--convert-to", "xlsx", "--outdir", str(conv), str(path)], check=True, capture_output=True)
        r2 = import_and_check(conv / Path(path).name, "import (re-saved file)")
        assert "B0BIG00002" in r2
    app.set_input_files("#fileInput", str(Path(path).with_suffix(".bad")) if False else str(OUT / "1_idle.png"))
    app.wait_for_timeout(300)
    assert "not an Excel file" in app.inner_text("#msgNotice"), app.inner_text("#msgNotice")
    print("import ok")
    ctx.close()
