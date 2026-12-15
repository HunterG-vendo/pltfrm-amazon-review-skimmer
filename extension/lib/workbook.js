// Builds the Review Skimmer Excel workbook from a finished run.
// Tabs: Summary, Reviews, Compare (2+ ASINs), Run Log.
(function (root) {
  const A = root.RS_ANALYZE || (typeof require !== "undefined" ? require("./analyze.js") : null);
  const X = root.RS_XLSX || (typeof require !== "undefined" ? require("./xlsx.js") : null);

  const reviewLink = (id) => `https://www.amazon.com/gp/customer-reviews/${id}`;
  const productLink = (asin) => `https://www.amazon.com/dp/${asin}`;
  const link = (url, text) => ({ f: `HYPERLINK("${url}","${text.replace(/"/g, "'")}")`, v: text, s: "link" });
  const num = (v, s) => (v == null || isNaN(v) ? "" : { v, s });
  const band = (cov) => (cov == null ? "pct" : cov >= 0.999 ? "band1" : cov >= 0.8 ? "band2" : cov >= 0.4 ? "band3" : "band4");
  const snippet = (t, n = 220) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "..." : t);

  function coverageNote(s) {
    if (!s.listedTotal) return "Amazon showed no written reviews for this ASIN.";
    if (s.complete) return "Every written review Amazon lists was pulled.";
    return `Amazon shows at most 100 reviews per view, so this is a sample: ${s.pulled.toLocaleString()} of ${s.listedTotal.toLocaleString()} written reviews, taken from the most recent and most helpful reviews in each star rating.`;
  }

  function summarySheet(sums, run) {
    const rows = [];
    rows.push([{ v: "PLTFRM Amazon Review Skimmer summary", s: "title" }]);
    rows.push([{ v: `Run ${run.finishedText}. Depth: ${run.depthLabel}. Averages and percentages are based on the reviews pulled, not Amazon's star average, which also counts ratings without text.`, s: "muted" }]);
    rows.push([]);
    for (const s of sums) {
      rows.push([{ v: `${s.asin}  ${s.title || ""}`.trim(), s: "section" }, { v: "", s: "section" }, { v: "", s: "section" }, { v: "", s: "section" }, { v: "", s: "section" }, { v: "", s: "section" }]);
      rows.push(["Product page", link(productLink(s.asin), "Open on Amazon")]);
      rows.push(["Written reviews on Amazon", num(s.listedTotal, "intBold")]);
      rows.push(["Reviews pulled", num(s.pulled, "intBold"), num(s.coverage, band(s.coverage)), { v: coverageNote(s), s: "muted" }]);
      rows.push(["Average rating (pulled)", num(s.avgRating, "ratingBold")]);
      rows.push(["1 and 2 star share", num(s.negPct, "pct")]);
      rows.push(["Last 90 days", num(s.recentCount, "int"), num(s.recentAvg, "rating"), { v: "Reviews and average rating in the last 90 days", s: "muted" }]);
      rows.push(["Verified purchase", num(s.verifiedPct, "pct")]);
      rows.push(["Vine reviews", num(s.vinePct, "pct")]);
      rows.push(["With photos or video", num(s.mediaPct, "pct")]);
      rows.push(["Date range", s.firstDate ? { d: s.firstDate } : "", s.lastDate ? { d: s.lastDate } : ""]);
      rows.push([]);

      rows.push([{ v: "Stars", s: "header" }, { v: "On Amazon", s: "header" }, { v: "Pulled", s: "header" }, { v: "Coverage", s: "header" }]);
      for (const st of s.stars) {
        const cov = st.listed ? st.pulled / st.listed : null;
        rows.push([`${st.star} star`, num(st.listed, "int"), num(st.pulled, "int"), num(cov, band(cov))]);
      }
      rows.push([]);

      rows.push([{ v: "Variant", s: "header" }, { v: "Reviews", s: "header" }, { v: "Avg rating", s: "header" }]);
      for (const v of s.variants.slice(0, 10)) rows.push([{ v: v.variant, s: "top" }, num(v.count, "int"), num(v.avgRating, "rating")]);
      rows.push([]);

      rows.push([{ v: "Year", s: "header" }, { v: "Reviews", s: "header" }, { v: "Avg rating", s: "header" }]);
      for (const y of s.years) rows.push([{ v: String(y.year), s: "top" }, num(y.count, "int"), num(y.avgRating, "rating")]);
      rows.push([]);

      rows.push([{ v: "Common phrases, 1 and 2 star", s: "header" }, { v: "Reviews", s: "header" }, { v: "", s: "header" },
        { v: "Common phrases, 4 and 5 star", s: "header" }, { v: "Reviews", s: "header" }]);
      const n = Math.max(s.negPhrases.length, s.posPhrases.length);
      if (!n) rows.push([{ v: "Not enough reviews to find repeated phrases.", s: "muted" }]);
      for (let i = 0; i < n; i++) {
        const a = s.negPhrases[i], b = s.posPhrases[i];
        rows.push([a ? a.phrase : "", a ? num(a.count, "int") : "", "", b ? b.phrase : "", b ? num(b.count, "int") : ""]);
      }
      rows.push([]);

      for (const [label, list] of [["Most helpful 1 and 2 star reviews", s.topNeg], ["Most helpful 4 and 5 star reviews", s.topPos]]) {
        rows.push([{ v: label, s: "header" }, { v: "Rating", s: "header" }, { v: "Helpful", s: "header" }, { v: "Review", s: "header" }, { v: "", s: "header" }, { v: "Link", s: "header" }]);
        if (!list.length) rows.push([{ v: "None pulled.", s: "muted" }]);
        for (const r of list) rows.push([{ v: r.title, s: "wrap" }, num(r.rating, "rating"), num(r.helpful, "int"), { v: snippet(r.body), s: "wrap" }, "", r.id ? link(reviewLink(r.id), "Open") : ""]);
        rows.push([]);
      }
      rows.push([]);
    }
    // Plain text labels align to the top like the rest of the row
    const fixed = rows.map((r) => r.map((c) => (typeof c === "string" && c ? { v: c, s: "top" } : c)));
    return { name: "Summary", widths: [44, 14, 12, 60, 10, 10], rows: fixed };
  }

  const REVIEW_HEADERS = ["ASIN", "Product", "Reviewer Name", "Rating", "Review Title", "Review Text", "Review Date", "Country",
    "What They Bought (Variant)", "Verified Purchase", "Vine", "People Found Helpful", "Photos or Video", "Review ID", "Link"];

  function reviewsSheet(results) {
    const rows = [REVIEW_HEADERS.map((h) => ({ v: h, s: "header" }))];
    for (const a of results) {
      const sorted = a.reviews.slice().sort((x, y) => (y.date || 0) - (x.date || 0));
      for (const r of sorted) {
        rows.push([
          { v: a.asin, s: "top" }, { v: a.title || "", s: "top" }, { v: r.name, s: "top" }, num(r.rating, "rating"),
          { v: r.title, s: "wrap" }, { v: r.body, s: "wrap" }, r.date ? { d: r.date } : { v: r.dateText, s: "top" },
          { v: r.country, s: "top" }, { v: r.variant, s: "top" }, { v: r.verified ? "Yes" : "No", s: "top" },
          { v: r.vine ? "Yes" : "No", s: "top" }, num(r.helpful, "int"), num(r.media, "int"), { v: r.id, s: "top" },
          r.id ? link(reviewLink(r.id), "Open") : ""
        ]);
      }
    }
    const last = X.colName(REVIEW_HEADERS.length - 1);
    return { name: "Reviews", widths: [13, 28, 18, 8, 30, 80, 12, 15, 22, 10, 7, 10, 9, 17, 8], rows, freeze: 1, filter: `A1:${last}${rows.length}`, rowHeights: { 0: 30 } };
  }

  function compareSheet(sums) {
    const head = [{ v: "Metric", s: "header" }, ...sums.map((s) => ({ v: s.asin, s: "header" }))];
    const row = (label, f) => [{ v: label, s: "bold" }, ...sums.map(f)];
    const rows = [head,
      row("Product", (s) => ({ v: s.title || "", s: "wrap" })),
      row("Written reviews on Amazon", (s) => num(s.listedTotal, "int")),
      row("Reviews pulled", (s) => num(s.pulled, "int")),
      row("Coverage", (s) => num(s.coverage, band(s.coverage))),
      row("Average rating (pulled)", (s) => num(s.avgRating, "rating")),
      ...[5, 4, 3, 2, 1].map((st) => row(`${st} star share`, (s) => num(s.pulled ? s.stars.find((x) => x.star === st).pulled / s.pulled : null, "pct"))),
      row("1 and 2 star share", (s) => num(s.negPct, "pct")),
      row("Reviews, last 90 days", (s) => num(s.recentCount, "int")),
      row("Avg rating, last 90 days", (s) => num(s.recentAvg, "rating")),
      row("Verified purchase", (s) => num(s.verifiedPct, "pct")),
      row("Vine reviews", (s) => num(s.vinePct, "pct")),
      row("With photos or video", (s) => num(s.mediaPct, "pct")),
      row("Newest review", (s) => (s.lastDate ? { d: s.lastDate } : "")),
      row("Top complaint phrases", (s) => ({ v: s.negPhrases.slice(0, 5).map((p) => `${p.phrase} (${p.count})`).join("\n"), s: "wrap" })),
      row("Top praise phrases", (s) => ({ v: s.posPhrases.slice(0, 5).map((p) => `${p.phrase} (${p.count})`).join("\n"), s: "wrap" }))
    ];
    return { name: "Compare", widths: [28, ...sums.map(() => 30)], rows, freeze: 1 };
  }

  function logSheet(run) {
    const H = ["ASIN", "Star filter", "Sort", "Reviewer filter", "On Amazon", "Loaded", "New unique", "Status", "Seconds", "Note"];
    const rows = [H.map((h) => ({ v: h, s: "header" }))];
    for (const l of run.log) rows.push([l.asin, l.star, l.sort, l.reviewer, num(l.expected, "int"), num(l.loaded, "int"), num(l.added, "int"), l.status, num(l.seconds, "rating"), { v: l.note || "", s: "wrap" }]);
    rows.push([]);
    rows.push([{ v: `PLTFRM Amazon Review Skimmer ${run.version}. Selectors ${run.selectorsVersion}. Started ${run.startedText}, finished ${run.finishedText}.`, s: "muted" }]);
    return { name: "Run Log", widths: [13, 12, 9, 16, 11, 9, 11, 12, 9, 60], rows, freeze: 1, filter: `A1:J${run.log.length + 1}` };
  }

  function buildWorkbook(run) {
    const results = run.results.filter((r) => r.reviews.length || Object.keys(r.starListed || {}).length);
    const sums = results.map((r) => A.summarize(r, run.finishedAt || new Date()));
    const sheets = [summarySheet(sums, run), reviewsSheet(results)];
    if (sums.length > 1) sheets.push(compareSheet(sums));
    sheets.push(logSheet(run));
    return { bytes: X.build(sheets), sums };
  }

  root.RS_WORKBOOK = { buildWorkbook, REVIEW_HEADERS };
  if (typeof module !== "undefined") module.exports = root.RS_WORKBOOK;
})(typeof globalThis !== "undefined" ? globalThis : this);
