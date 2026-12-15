// In-app results viewer: Overview, Reviews and Compare, built from a finished run.
// Needs the DOM ids in app.html (#insightPanel and friends). No network, no outside libraries.
(function (root) {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => (n == null || isNaN(n) ? "" : Number(n).toLocaleString("en-US"));
  const pct = (v) => (v == null || isNaN(v) ? "" : Math.round(v * 100) + "%");
  const r1 = (v) => (v == null || isNaN(v) ? "" : v.toFixed(1));
  const day = (d) => (d ? d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "");
  const band = (cov) => (cov == null ? 0 : cov >= 0.999 ? 1 : cov >= 0.8 ? 2 : cov >= 0.4 ? 3 : 4);
  const snippet = (t, n = 260) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "..." : t);
  const reviewLink = (id) => `https://www.amazon.com/gp/customer-reviews/${id}`;
  const PAGE = 50;

  const S = { run: null, sums: [], asin: null, tab: "overview", q: "", star: "all", verified: false, media: false, sort: "new", shown: PAGE };
  const $ = (id) => document.getElementById(id);

  function sumFor(asin) { return S.sums.find((s) => s.asin === asin); }
  function resultFor(asin) { return S.run.results.find((r) => r.asin === asin); }

  function coverageNote(s) {
    if (!s.listedTotal) return S.run && S.run.imported ? "Amazon's review counts were not in this file, so coverage is not shown." : "Amazon showed no written reviews for this ASIN.";
    if (s.complete) return "Every written review Amazon lists was pulled.";
    return `Sample: ${fmt(s.pulled)} of ${fmt(s.listedTotal)} written reviews, taken from the most recent and most helpful in each star rating.`;
  }

  // ---------- shell ----------
  function render(run, sums) {
    S.run = run; S.sums = sums;
    if (!sums.length) { $("insightPanel").classList.add("hidden"); return; }
    if (!sumFor(S.asin)) S.asin = sums[0].asin;
    if (S.tab === "compare" && sums.length < 2) S.tab = "overview";
    $("insightPanel").classList.remove("hidden");
    drawHead(); drawBody();
  }

  function drawHead() {
    const tabs = [["overview", "Overview"], ["reviews", "Reviews"]];
    if (S.sums.length > 1) tabs.push(["compare", "Compare"]);
    $("vTabs").innerHTML = tabs.map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${S.tab === k}">${l}</button>`).join("");
    const show = S.tab !== "compare" && S.sums.length > 1;
    $("vAsins").classList.toggle("hidden", !show);
    $("vAsins").innerHTML = S.sums.map((s) => `<button type="button" data-asin="${s.asin}" aria-pressed="${S.asin === s.asin}" class="num">${s.asin}</button>`).join("");
  }

  function drawBody() {
    const el = $("vBody");
    if (S.tab === "overview") el.innerHTML = overviewHtml(sumFor(S.asin));
    else if (S.tab === "reviews") { el.innerHTML = reviewsShell(); drawList(); }
    else el.innerHTML = compareHtml();
  }

  // ---------- overview ----------
  function tile(k, v, sub) {
    return `<div class="stat"><div class="v">${v || "-"}</div><div class="k">${k}${sub ? ` <span class="help">${sub}</span>` : ""}</div></div>`;
  }
  function overviewHtml(s) {
    if (!s) return "";
    const cov = s.coverage;
    const tiles = [
      tile("Written reviews on Amazon", fmt(s.listedTotal)),
      tile("Reviews pulled", fmt(s.pulled), cov == null ? "" : `<span class="band band-${band(cov)}">${pct(cov)}</span>`),
      tile("Average rating", r1(s.avgRating)),
      tile("1 and 2 star share", pct(s.negPct)),
      tile("Last 90 days", fmt(s.recentCount), s.recentAvg != null ? `avg ${r1(s.recentAvg)}` : ""),
      tile("Verified purchase", pct(s.verifiedPct)),
      tile("With photos or video", pct(s.mediaPct)),
      tile("Date range", s.firstDate ? `<span style="font-size:12px;font-family:var(--font-sans)">${day(s.firstDate)} to<br>${day(s.lastDate)}</span>` : "")
    ].join("");

    const maxStar = Math.max(1, ...s.stars.map((x) => x.pulled));
    const stars = s.stars.map((x) => `<div class="starrow">
      <span class="num">${x.star} star</span>
      <div class="bar"><div style="width:${Math.round((x.pulled / maxStar) * 100)}%"></div></div>
      <span class="num">${fmt(x.pulled)}${x.listed != null && x.listed !== x.pulled ? ` <span class="help">of ${fmt(x.listed)}</span>` : ""}</span>
      <span class="num help">${s.pulled ? pct(x.pulled / s.pulled) : ""}</span></div>`).join("");

    const variants = s.variants.slice(0, 8).map((v) => `<tr><td class="l wrap">${esc(v.variant)}</td><td class="num">${fmt(v.count)}</td><td class="num">${r1(v.avgRating)}</td></tr>`).join("");
    const years = s.years.map((y) => `<tr><td class="l num">${y.year}</td><td class="num">${fmt(y.count)}</td><td class="num">${r1(y.avgRating)}</td></tr>`).join("");
    const phr = (list) => list.length
      ? list.slice(0, 10).map((p) => `<div class="phr"><span>${esc(p.phrase)}</span><span class="tag num">${p.count}</span></div>`).join("")
      : `<div class="help">Not enough reviews to find repeated phrases.</div>`;
    const cards = (list) => list.length ? list.map((r) => `<div class="rv">
        <div class="row between"><span class="num" style="font-weight:600">${r.rating != null ? r.rating + " star" : ""}</span>
          <span class="help">${r.helpful ? fmt(r.helpful) + " found helpful" : ""}${r.id ? ` <a href="${reviewLink(r.id)}" target="_blank" rel="noopener">Open</a>` : ""}</span></div>
        <div style="font-weight:500;margin:2px 0">${esc(r.title)}</div>
        <div class="help" style="color:var(--color-ink-2);white-space:normal">${esc(snippet(r.body))}</div></div>`).join("")
      : `<div class="help">None pulled.</div>`;

    return `<div class="stack fade-in" style="gap:20px">
      <div class="help" style="white-space:normal">${esc(s.title || "")}</div>
      <div class="help" style="white-space:normal;margin-top:-12px">${esc(coverageNote(s))} <a href="https://www.amazon.com/dp/${s.asin}" target="_blank" rel="noopener">Open on Amazon</a></div>
      <div class="tiles">${tiles}</div>
      <div class="cols2">
        <div><div class="sub">Stars</div>${stars}</div>
        <div><div class="sub">Reviews by year</div><table class="dt flat"><thead><tr><th class="l">Year</th><th>Reviews</th><th>Avg</th></tr></thead><tbody>${years}</tbody></table></div>
      </div>
      <div class="cols2">
        <div><div class="sub">Variants</div><table class="dt flat"><thead><tr><th class="l">Variant</th><th>Reviews</th><th>Avg</th></tr></thead><tbody>${variants}</tbody></table></div>
        <div class="cols2" style="gap:14px">
          <div><div class="sub">Complaint phrases (1 and 2 star)</div>${phr(s.negPhrases)}</div>
          <div><div class="sub">Praise phrases (4 and 5 star)</div>${phr(s.posPhrases)}</div>
        </div>
      </div>
      <div class="cols2">
        <div><div class="sub">Most helpful 1 and 2 star reviews</div><div class="stack" style="gap:10px">${cards(s.topNeg)}</div></div>
        <div><div class="sub">Most helpful 4 and 5 star reviews</div><div class="stack" style="gap:10px">${cards(s.topPos)}</div></div>
      </div></div>`;
  }

  // ---------- reviews ----------
  function reviewsShell() {
    return `<div class="stack fade-in" style="gap:12px">
      <div class="row">
        <input class="ctl" id="vSearch" placeholder="Search text, title, reviewer or variant" style="max-width:320px" value="${esc(S.q)}">
        <select class="ctl" id="vStar" style="width:auto">${["all", 5, 4, 3, 2, 1].map((v) => `<option value="${v}"${String(S.star) === String(v) ? " selected" : ""}>${v === "all" ? "All stars" : v + " star"}</option>`).join("")}</select>
        <select class="ctl" id="vSort" style="width:auto">${[["new", "Newest"], ["old", "Oldest"], ["helpful", "Most helpful"], ["high", "Highest rating"], ["low", "Lowest rating"]].map(([v, l]) => `<option value="${v}"${S.sort === v ? " selected" : ""}>${l}</option>`).join("")}</select>
        <label class="chk"><input type="checkbox" id="vVer"${S.verified ? " checked" : ""}> Verified only</label>
        <label class="chk"><input type="checkbox" id="vMed"${S.media ? " checked" : ""}> Photos or video</label>
      </div>
      <div class="help" id="vCount"></div>
      <div class="table-wrap" style="max-height:640px"><table class="dt"><thead><tr>
        <th class="l">Date</th><th>Rating</th><th class="l">Review</th><th class="l">Reviewer</th><th class="l">Variant</th><th>Helpful</th><th class="l"></th></tr></thead>
        <tbody id="vRows"></tbody></table></div>
      <div class="row"><button class="btn" id="vMore">Show more</button></div></div>`;
  }

  function filtered() {
    const r = resultFor(S.asin); if (!r) return [];
    const q = S.q.trim().toLowerCase();
    let list = r.reviews.filter((x) =>
      (S.star === "all" || x.rating === Number(S.star)) && (!S.verified || x.verified) && (!S.media || x.media > 0) &&
      (!q || `${x.title} ${x.body} ${x.name} ${x.variant}`.toLowerCase().includes(q)));
    const t = (x) => (x.date ? x.date.getTime() : 0);
    const sorters = { new: (a, b) => t(b) - t(a), old: (a, b) => t(a) - t(b), helpful: (a, b) => b.helpful - a.helpful || t(b) - t(a),
      high: (a, b) => (b.rating || 0) - (a.rating || 0) || t(b) - t(a), low: (a, b) => (a.rating || 9) - (b.rating || 9) || t(b) - t(a) };
    return list.sort(sorters[S.sort]);
  }

  function drawList() {
    const list = filtered();
    const total = resultFor(S.asin)?.reviews.length || 0;
    const shown = list.slice(0, S.shown);
    $("vCount").textContent = list.length === total ? `${fmt(total)} reviews` : `${fmt(list.length)} of ${fmt(total)} reviews match`;
    $("vRows").innerHTML = shown.length ? shown.map((x) => `<tr>
      <td class="l num">${x.date ? day(x.date) : esc(x.dateText)}</td>
      <td class="num">${x.rating != null ? x.rating + " ★" : ""}</td>
      <td class="l wrap" style="min-width:300px"><div style="font-weight:500">${esc(x.title)}</div><div class="clamp" title="Click to expand">${esc(x.body)}</div></td>
      <td class="l">${esc(x.name)}<div class="help">${esc(x.country)}${x.verified ? " · Verified" : ""}${x.vine ? " · Vine" : ""}${x.media ? ` · ${x.media} photo/video` : ""}</div></td>
      <td class="l wrap" style="min-width:100px">${esc(x.variant)}</td>
      <td class="num">${x.helpful ? fmt(x.helpful) : ""}</td>
      <td class="l">${x.id ? `<a href="${reviewLink(x.id)}" target="_blank" rel="noopener">Open</a>` : ""}</td></tr>`).join("")
      : `<tr><td class="l help" colspan="7" style="padding:24px">No reviews match these filters.</td></tr>`;
    $("vMore").classList.toggle("hidden", list.length <= S.shown);
    $("vMore").textContent = `Show ${Math.min(PAGE, list.length - S.shown)} more`;
  }

  // ---------- compare ----------
  function compareHtml() {
    const rows = [
      ["Product", (s) => `<span style="white-space:normal">${esc((s.title || "").slice(0, 80))}</span>`],
      ["Written reviews on Amazon", (s) => fmt(s.listedTotal)],
      ["Reviews pulled", (s) => fmt(s.pulled)],
      ["Coverage", (s) => (s.coverage == null ? "" : `<span class="band band-${band(s.coverage)}">${pct(s.coverage)}</span>`)],
      ["Average rating", (s) => r1(s.avgRating)],
      ...[5, 4, 3, 2, 1].map((st) => [`${st} star share`, (s) => (s.pulled ? pct(s.stars.find((x) => x.star === st).pulled / s.pulled) : "")]),
      ["1 and 2 star share", (s) => pct(s.negPct)],
      ["Reviews, last 90 days", (s) => fmt(s.recentCount)],
      ["Avg rating, last 90 days", (s) => r1(s.recentAvg)],
      ["Verified purchase", (s) => pct(s.verifiedPct)],
      ["With photos or video", (s) => pct(s.mediaPct)],
      ["Top complaint phrases", (s) => s.negPhrases.slice(0, 5).map((p) => `${esc(p.phrase)} (${p.count})`).join("<br>")],
      ["Top praise phrases", (s) => s.posPhrases.slice(0, 5).map((p) => `${esc(p.phrase)} (${p.count})`).join("<br>")]
    ];
    return `<div class="table-wrap fade-in"><table class="dt"><thead><tr><th class="l">Metric</th>${S.sums.map((s) => `<th class="num">${s.asin}</th>`).join("")}</tr></thead><tbody>
      ${rows.map(([l, f]) => `<tr><td class="l" style="font-weight:500">${l}</td>${S.sums.map((s) => `<td class="wrap">${f(s)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  // ---------- events ----------
  function init() {
    const panel = $("insightPanel");
    panel.addEventListener("click", (e) => {
      const t = e.target.closest("[data-tab],[data-asin],#vMore,.clamp");
      if (!t) return;
      if (t.dataset.tab) { S.tab = t.dataset.tab; drawHead(); drawBody(); }
      else if (t.dataset.asin) { S.asin = t.dataset.asin; S.shown = PAGE; drawHead(); drawBody(); }
      else if (t.id === "vMore") { S.shown += PAGE; drawList(); }
      else if (t.classList.contains("clamp")) t.classList.toggle("open");
    });
    const reset = () => { S.shown = PAGE; drawList(); };
    panel.addEventListener("input", (e) => { if (e.target.id === "vSearch") { S.q = e.target.value; reset(); } });
    panel.addEventListener("change", (e) => {
      const id = e.target.id;
      if (id === "vStar") S.star = e.target.value;
      else if (id === "vSort") S.sort = e.target.value;
      else if (id === "vVer") S.verified = e.target.checked;
      else if (id === "vMed") S.media = e.target.checked;
      else return;
      reset();
    });
  }
  function hide() { $("insightPanel").classList.add("hidden"); }

  root.RS_VIEWER = { init, render, hide };
})(globalThis);
