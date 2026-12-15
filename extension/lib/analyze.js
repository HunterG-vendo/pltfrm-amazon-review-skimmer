// Turns raw scraped reviews into the numbers shown in the app and the Summary / Compare tabs.
// Pure functions, no browser APIs, so the same code runs in tests.
(function (root) {
  const STOP = new Set(("a an the and or but if then than so to of in on at by for with from as is are was were be been being it its it's " +
    "this that these those i me my we our you your he she they them their his her him us do does did done have has had " +
    "not no nor too very just only also can could would should will shall may might must am im i'm ive i've dont don't " +
    "didnt didn't doesnt doesn't wasnt wasn't isnt isn't arent aren't wont won't cant can't couldnt couldn't get got " +
    "one two all any some more most other into out up down over again about after before because while what which who whom " +
    "when where why how there here each few such own same both s t re ve ll d m o y ain").split(/\s+/));

  function parseDate(text) {
    if (!text) return null;
    const t = Date.parse(text);
    if (isNaN(t)) return null;
    const d = new Date(t);
    return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  }

  function words(text) {
    return (text || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).map((w) => w.replace(/^-+|-+$/g, "")).filter(Boolean);
  }

  // Titles Amazon fills in automatically on older reviews; they add no meaning
  const GENERIC_TITLE = /^(one|two|three|four|five) stars?$/i;
  const stem = (w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

  // Two and three word phrases that show up in at least `min` different reviews.
  // Phrases made only of words from the product title (like "test strips") are skipped.
  function topPhrases(reviews, limit = 12, min = 2, productTitle = "") {
    const titleWords = new Set(words(productTitle).map(stem));
    const counts = new Map(), forms = new Map();
    for (const r of reviews) {
      const seen = new Set();
      const parts = [GENERIC_TITLE.test((r.title || "").trim()) ? "" : r.title, r.body]
        .flatMap((t) => String(t || "").split(/[.!?;:,()\n]+/)); // phrases never cross a sentence or clause break
      for (const part of parts) {
        const w = words(part);
        for (const n of [2, 3]) {
          for (let i = 0; i + n <= w.length; i++) {
            const g = w.slice(i, i + n);
            if (STOP.has(g[0]) || STOP.has(g[n - 1])) continue;
            const content = g.filter((x) => !STOP.has(x));
            if (content.every((x) => /^\d+$/.test(x) || titleWords.has(stem(x)))) continue;
            const key = g.map(stem).join(" ");
            seen.add(key);
            const f = forms.get(key) || new Map();
            f.set(g.join(" "), (f.get(g.join(" ")) || 0) + 1);
            forms.set(key, f);
          }
        }
      }
      for (const p of seen) counts.set(p, (counts.get(p) || 0) + 1);
    }
    const list = [...counts.entries()].filter(([, c]) => c >= min);
    // Drop a 2-word phrase when a 3-word phrase containing it has the same count
    const keep = list.filter(([p, c]) => !list.some(([q, d]) => q !== p && d === c && q.split(" ").length > p.split(" ").length && q.includes(p)));
    const shown = (key) => [...forms.get(key).entries()].sort((a, b) => b[1] - a[1])[0][0];
    return keep.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([key, count]) => ({ phrase: shown(key), count }));
  }

  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const pct = (n, d) => (d ? n / d : null);

  function summarize(asinResult, today = new Date()) {
    const revs = asinResult.reviews;
    const ratings = revs.map((r) => r.rating).filter((x) => x != null);
    const listed = asinResult.starListed; // {5: n, 4: n, ...} from the page counts
    const listedTotal = Object.values(listed).reduce((s, x) => s + (x || 0), 0);
    const stars = [5, 4, 3, 2, 1].map((s) => ({ star: s, listed: listed[s] ?? null, pulled: revs.filter((r) => r.rating === s).length }));

    const cutoff = new Date(today.getTime() - 90 * 864e5);
    const recent = revs.filter((r) => r.date && r.date >= cutoff);

    const variantMap = new Map();
    for (const r of revs) { const v = r.variant || "Not shown"; variantMap.set(v, (variantMap.get(v) || 0) + 1); }
    const variants = [...variantMap.entries()].sort((a, b) => b[1] - a[1]).map(([variant, count]) => ({
      variant, count, avgRating: avg(revs.filter((r) => (r.variant || "Not shown") === variant && r.rating != null).map((r) => r.rating))
    }));

    const yearMap = new Map();
    for (const r of revs) { if (!r.date) continue; const y = r.date.getUTCFullYear(); yearMap.set(y, [...(yearMap.get(y) || []), r.rating]); }
    const years = [...yearMap.entries()].sort((a, b) => b[0] - a[0]).map(([year, rs]) => ({ year, count: rs.length, avgRating: avg(rs.filter((x) => x != null)) }));

    const neg = revs.filter((r) => r.rating != null && r.rating <= 2);
    const pos = revs.filter((r) => r.rating != null && r.rating >= 4);
    const byHelpful = (a, b) => b.helpful - a.helpful || (b.date || 0) - (a.date || 0);
    const dates = revs.map((r) => r.date).filter(Boolean).sort((a, b) => a - b);

    return {
      asin: asinResult.asin,
      title: asinResult.title,
      listedTotal,
      pulled: revs.length,
      coverage: pct(revs.length, listedTotal),
      complete: listedTotal > 0 && revs.length >= listedTotal,
      avgRating: avg(ratings),
      verifiedPct: pct(revs.filter((r) => r.verified).length, revs.length),
      vinePct: pct(revs.filter((r) => r.vine).length, revs.length),
      mediaPct: pct(revs.filter((r) => r.media > 0).length, revs.length),
      negPct: pct(neg.length, ratings.length),
      recentCount: recent.length,
      recentAvg: avg(recent.map((r) => r.rating).filter((x) => x != null)),
      firstDate: dates[0] || null,
      lastDate: dates[dates.length - 1] || null,
      stars, variants, years,
      negPhrases: topPhrases(neg, 12, 2, asinResult.title),
      posPhrases: topPhrases(pos, 12, 2, asinResult.title),
      topNeg: neg.slice().sort(byHelpful).slice(0, 5),
      topPos: pos.slice().sort(byHelpful).slice(0, 5)
    };
  }

  root.RS_ANALYZE = { parseDate, topPhrases, summarize, words };
  if (typeof module !== "undefined") module.exports = root.RS_ANALYZE;
})(typeof globalThis !== "undefined" ? globalThis : this);
