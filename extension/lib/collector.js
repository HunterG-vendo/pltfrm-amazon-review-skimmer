// Runs inside an Amazon review page (injected with chrome.scripting.executeScript).
// It must stay self-contained: no references to anything outside this function.
// Input: cfg = { sel: serialized selectors, minDelay, maxDelay, maxClicks }
// Output: { status, url, expected, productTitle, clicks, reviews: [...] }
async function rsCollect(cfg) {
  const S = {};
  for (const [k, v] of Object.entries(cfg.sel)) S[k] = v && v.__re !== undefined ? new RegExp(v.__re, v.flags) : v;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jitter = () => cfg.minDelay + Math.random() * (cfg.maxDelay - cfg.minDelay);
  const q = (sel, el) => (el || document).querySelector(sel);
  const txt = (el) => (el ? (el.innerText || el.textContent || "").trim() : "");
  const out = { status: "ok", url: location.href, expected: null, productTitle: "", clicks: 0, reviews: [], note: "" };

  // Page state checks
  if (S.signInPath.test(location.pathname) || q(S.signInForm)) { out.status = "signin"; return out; }
  if (q(S.captchaForm)) { out.status = "captcha"; return out; }
  if (q(S.dogPage)) { out.status = "notfound"; return out; }

  // Wait for the review list (or the count line on an empty filter) to render
  for (let i = 0; i < 40; i++) {
    if (document.querySelectorAll(S.review).length || q(S.filterCount)) break;
    await sleep(250);
  }
  if (q(S.captchaForm)) { out.status = "captcha"; return out; }

  const countText = txt(q(S.filterCount));
  const m = countText.replace(/,/g, "").match(/(\d+)/);
  out.expected = m ? parseInt(m[1], 10) : null;
  out.productTitle = txt(q(S.productTitle));
  if (!document.querySelectorAll(S.review).length && out.expected === null) {
    out.status = "unknown";
    out.note = "No reviews or review count found on the page. Amazon may have changed the layout.";
    return out;
  }

  // Keep clicking "Show more" until it is gone, the list stops growing, or we hit the cap
  const findMore = () => {
    const direct = [...document.querySelectorAll(S.showMore)].find((b) => b.offsetParent !== null);
    if (direct) return direct.querySelector("a, button, input") || direct;
    return [...document.querySelectorAll("a, button, span[role='button'], input[type='submit']")]
      .find((b) => b.offsetParent !== null && S.showMoreText.test(b.innerText || b.value || ""));
  };
  let stalls = 0;
  while (out.clicks < cfg.maxClicks) {
    const btn = findMore();
    if (!btn) break;
    const before = document.querySelectorAll(S.review).length;
    btn.click();
    out.clicks++;
    let grew = false;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      if (q(S.captchaForm)) { out.status = "captcha"; return out; }
      if (document.querySelectorAll(S.review).length > before) { grew = true; break; }
    }
    if (!grew && ++stalls >= 2) break;
    if (grew) stalls = 0;
    await sleep(jitter());
  }

  // Parse every review on the page
  const helpfulNum = (t) => {
    if (!t) return 0;
    if (S.helpfulOne.test(t)) return 1;
    const h = t.match(S.helpfulMany);
    return h ? parseInt(h[1].replace(/,/g, ""), 10) : 0;
  };
  for (const el of document.querySelectorAll(S.review)) {
    const ratingEl = q(S.rating, el);
    const ratingRaw = txt(ratingEl) || (ratingEl && ratingEl.className) || "";
    const rm = ratingRaw.match(S.ratingText) || ratingRaw.match(/a-star-(\d)/);
    let title = txt(q(S.title, el)).replace(/^[\d.]+ out of 5 stars\s*/i, "").trim();
    const dateLine = txt(q(S.date, el));
    const dm = dateLine.match(S.dateLine);
    const vineEl = q(S.vine, el);
    out.reviews.push({
      id: el.id || "",
      name: txt(q(S.name, el)),
      rating: rm ? parseFloat(rm[1]) : null,
      title,
      country: dm ? dm[1].trim().replace(/^the /i, "") : "",
      dateText: dm ? dm[2].trim() : dateLine,
      variant: txt(q(S.variant, el)).split(/\s*\|\s*|\s*\n+\s*/).map((p) => p.replace(S.variantPrefix, "").trim()).filter(Boolean).join(" | "),
      verified: !!q(S.verified, el),
      vine: !!(vineEl && S.vineText.test(txt(vineEl))),
      body: txt(q(S.body, el)).replace(/\s*Read more\s*$/i, "").replace(/\n{3,}/g, "\n\n"),
      helpful: helpfulNum(txt(q(S.helpful, el))),
      media: el.querySelectorAll(S.image).length + el.querySelectorAll(S.video).length
    });
  }
  return out;
}

if (typeof module !== "undefined") module.exports = { rsCollect };
