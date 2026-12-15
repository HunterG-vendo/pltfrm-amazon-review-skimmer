// Review Skimmer app page: reads ASINs, drives a separate Chrome window through each review view,
// collects reviews with collector.js, and saves the Excel workbook.
(() => {
  const VERSION = chrome.runtime.getManifest().version;
  const SEL = globalThis.RS_SELECTORS;
  const SEL_SERIAL = globalThis.RS_SELECTORS_SERIAL;
  const STAR_NUM = { five_star: 5, four_star: 4, three_star: 3, two_star: 2, one_star: 1 };
  const PER_VIEW_CAP = 100; // Amazon shows at most this many reviews per filtered view

  // Views run per star rating. Extra views only run when a star rating has more reviews than one view shows.
  const DEPTHS = {
    quick: { label: "Quick", help: "One view per star rating, up to 500 reviews per ASIN. Fastest.",
      views: [{ sort: "recent", reviewer: "all_reviews" }] },
    standard: { label: "Standard", help: "Adds a most-helpful view for star ratings with more than 100 reviews, up to about 1,000 per ASIN.",
      views: [{ sort: "recent", reviewer: "all_reviews" }, { sort: "helpful", reviewer: "all_reviews" }] },
    deep: { label: "Deep", help: "Also reads verified-only and photo/video views for big star ratings, up to about 2,500 per ASIN. Slowest.",
      views: [{ sort: "recent", reviewer: "all_reviews" }, { sort: "helpful", reviewer: "all_reviews" },
        { sort: "recent", reviewer: "avp_only_reviews" }, { sort: "helpful", reviewer: "avp_only_reviews" },
        { sort: "recent", reviewer: "all_reviews", media: "media_reviews_only" }] }
  };
  const PACES = {
    quick: { help: "Short pauses between clicks and pages. Faster, but Amazon is more likely to ask for a robot check.", minDelay: 600, maxDelay: 1500, pageMin: 1200, pageMax: 3000 },
    careful: { help: "Longer pauses between clicks and pages. Takes longer, but Amazon is much less likely to ask for checks, especially on big batches.", minDelay: 1500, maxDelay: 3000, pageMin: 4000, pageMax: 8000 }
  };

  // Test hook: app.html?fast=1 shortens every pause (used by the automated tests, not for real runs)
  if (new URLSearchParams(location.search).get("fast") === "1") for (const p of Object.values(PACES)) Object.assign(p, { minDelay: 50, maxDelay: 100, pageMin: 50, pageMax: 100 });

  const $ = (id) => document.getElementById(id);
  const state = { depth: "standard", pace: "careful", running: false, stopRequested: false, winId: null, tabId: null,
    resume: null, run: null, workbook: null, startedAt: null, timer: null };

  // ---------- icons ----------
  function paintIcons(root = document) {
    for (const el of root.querySelectorAll("[data-icon]")) {
      const svg = globalThis.RS_ICONS[el.dataset.icon];
      if (!svg || el.dataset.painted === el.dataset.icon) continue;
      const keepClass = el.className;
      el.innerHTML = svg.replace("<svg ", '<svg class="icon" aria-hidden="true" ');
      el.style.display = "inline-flex";
      el.dataset.painted = el.dataset.icon;
      el.className = keepClass;
    }
  }
  const setIcon = (el, name) => { el.dataset.icon = name; delete el.dataset.painted; paintIcons(el.parentElement); };

  // ---------- ASIN parsing ----------
  function parseAsins(text) {
    // ASINs inside Amazon links (/dp/, /gp/product/, /product-reviews/, /customer-reviews/) and bare ASINs, in the order pasted
    const hits = [];
    for (const m of text.matchAll(/\/(?:dp|gp\/product|product-reviews|customer-reviews)\/([A-Z0-9]{10})(?=[/?#\s]|$)/gi)) hits.push([m.index, m[1]]);
    for (const m of text.matchAll(/(?<![A-Z0-9])(B0[A-Z0-9]{8}|\d{9}[\dX])(?![A-Z0-9])/gi)) hits.push([m.index, m[1]]);
    const found = [];
    for (const [, a] of hits.sort((x, y) => x[0] - y[0])) { const u = a.toUpperCase(); if (!found.includes(u)) found.push(u); }
    return found;
  }
  function renderAsins() {
    const list = parseAsins($("asins").value);
    $("asinCount").textContent = list.length ? `${list.length} ASIN${list.length > 1 ? "s" : ""} found` : "No ASINs yet";
    $("asinChips").innerHTML = list.map((a) => `<span class="tag num">${a}</span>`).join("");
    if (!state.running) $("runBtn").disabled = !list.length;
    updateFileHelp();
    return list;
  }

  // ---------- settings ----------
  function setSeg(segId, value, key) {
    state[key] = value;
    for (const b of $(segId).querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === value));
    $("depthHelp").textContent = DEPTHS[state.depth].help;
    $("paceHelp").textContent = PACES[state.pace].help;
    saveSettings();
  }
  function saveSettings() {
    chrome.storage.local.set({ depth: state.depth, pace: state.pace, asins: $("asins").value, label: $("label").value });
  }
  async function loadSettings() {
    const s = await chrome.storage.local.get(["depth", "pace", "asins", "label"]);
    if (s.asins) $("asins").value = s.asins;
    if (s.label) $("label").value = s.label;
    setSeg("depthSeg", DEPTHS[s.depth] ? s.depth : "standard", "depth");
    // Older versions called the fast option "normal"
    const pace = s.pace === "normal" ? "quick" : s.pace;
    setSeg("paceSeg", PACES[pace] ? pace : "careful", "pace");
    renderAsins();
  }
  function fileName(asins) {
    const today = new Date();
    const d = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const label = $("label").value.trim().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, "_").slice(0, 60);
    const name = label || (asins.length === 1 ? asins[0] : `${asins.length}_ASINs`);
    return `Reviews_${name}_${d}.xlsx`;
  }
  function updateFileHelp() {
    const list = parseAsins($("asins").value);
    $("fileHelp").textContent = list.length ? `Saves as ${fileName(list)}` : "";
  }

  // ---------- small helpers ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const between = (a, b) => a + Math.random() * (b - a);
  const fmt = (n) => (n == null ? "" : Number(n).toLocaleString());
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const timeText = (d) => d.toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "2-digit" });
  function bandOf(cov) { return cov == null ? null : cov >= 0.999 ? 1 : cov >= 0.8 ? 2 : cov >= 0.4 ? 3 : 4; }
  function reviewUrl(asin, star, view) {
    let u = SEL.reviewUrl.replace("{asin}", asin).replace("{star}", star).replace("{sort}", view.sort);
    u = u.replace("reviewerType=all_reviews", `reviewerType=${view.reviewer}`);
    if (view.media) u += `&mediaType=${view.media}`;
    return u;
  }
  function viewLabel(view) {
    return [view.sort === "recent" ? "Most recent" : "Most helpful", view.reviewer === "avp_only_reviews" ? "verified only" : "", view.media ? "photo/video only" : ""].filter(Boolean).join(", ");
  }

  function showMessage(kind, title, text) {
    const n = $("msgNotice");
    n.className = `notice ${kind === "error" ? "err" : kind === "ok" ? "ok" : ""}`;
    setIcon($("msgIcon"), kind === "error" ? "x-circle" : kind === "ok" ? "check-circle" : "info");
    $("msgTitle").textContent = title;
    $("msgText").textContent = text || "";
  }
  const hideMessage = () => $("msgNotice").classList.add("hidden");

  // ---------- the Amazon worker window ----------
  async function ensureWindow() {
    if (state.tabId != null) {
      try { await chrome.tabs.get(state.tabId); return; } catch { state.tabId = null; state.winId = null; }
    }
    let win;
    try {
      const w = Math.min(1100, screen.availWidth - 80), h = Math.min(820, screen.availHeight - 80);
      win = await chrome.windows.create({ url: "about:blank", focused: false, width: w, height: h });
    } catch {
      win = await chrome.windows.create({ url: "about:blank", focused: false });
    }
    state.winId = win.id;
    state.tabId = win.tabs[0].id;
  }
  async function closeWindow() {
    if (state.winId != null) { try { await chrome.windows.remove(state.winId); } catch {} }
    state.winId = null; state.tabId = null;
  }
  function loadUrl(url, timeout = 45000) {
    return new Promise((resolve, reject) => {
      const tabId = state.tabId;
      let settled = false;
      const done = (fn, v) => { if (settled) return; settled = true; clearTimeout(t); chrome.tabs.onUpdated.removeListener(onUpd); chrome.tabs.onRemoved.removeListener(onRem); fn(v); };
      const onUpd = (id, info, tab) => { if (id === tabId && info.status === "complete" && tab.url && !tab.url.startsWith("about:")) done(resolve, tab); };
      const onRem = (id) => { if (id === tabId) done(reject, new Error("The Amazon window was closed.")); };
      const t = setTimeout(() => done(reject, new Error("The page took more than 45 seconds to load.")), timeout);
      chrome.tabs.onUpdated.addListener(onUpd);
      chrome.tabs.onRemoved.addListener(onRem);
      chrome.tabs.update(tabId, { url }).catch((e) => done(reject, e));
    });
  }
  // Amazon sometimes routes through /checkpoint/ before the real page. Give it time to move on.
  async function settleCheckpoint() {
    for (let i = 0; i < 30; i++) {
      const tab = await chrome.tabs.get(state.tabId);
      if (!/\/checkpoint\//.test(tab.url || "") && tab.status === "complete") return;
      await sleep(500);
    }
  }
  async function collect(maxClicks) {
    const pace = PACES[state.pace];
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: state.tabId },
      func: rsCollect,
      args: [{ sel: SEL_SERIAL, minDelay: pace.minDelay, maxDelay: pace.maxDelay, maxClicks }]
    });
    if (!res || !res.result) throw new Error("The review page did not return any data.");
    return res.result;
  }

  // Pause until the user clicks Resume (returns true) or Stop (returns false)
  function waitForUser(title, text) {
    $("pauseTitle").textContent = title;
    $("pauseText").textContent = text;
    $("pauseNotice").classList.remove("hidden");
    $("progTitle").textContent = "Paused";
    setIcon($("progIcon"), "warning-circle"); $("progIcon").classList.remove("spin");
    if (state.winId != null) chrome.windows.update(state.winId, { focused: true, state: "normal" }).catch(() => {});
    return new Promise((resolve) => { state.resume = resolve; });
  }
  function resumeFromPause(go) {
    $("pauseNotice").classList.add("hidden");
    $("progTitle").textContent = "Running";
    setIcon($("progIcon"), "circle-notch"); $("progIcon").classList.add("spin");
    if (state.resume) { const r = state.resume; state.resume = null; r(go); }
  }

  const NEEDS_USER = {
    signin: ["Sign in to Amazon", "Amazon is asking you to sign in. Sign in inside the Amazon window that Review Skimmer opened, then click Resume."],
    captcha: ["Complete Amazon's check", "Amazon wants to confirm you are not a robot. Complete the check in the Amazon window, then click Resume. If this keeps happening, run fewer ASINs at a time and keep Pace on Careful."],
    checkpoint: ["Amazon is holding the page", "Amazon showed an interstitial page. Click through it in the Amazon window, then click Resume."]
  };

  // Load one review view and collect it, pausing for sign-in or checks as needed. Retries once on errors.
  async function readView(url, maxClicks) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (state.stopRequested) throw new Error("STOP");
      try {
        await ensureWindow().catch((e) => { throw new Error("FATAL: Could not open the Amazon window. " + e.message); });
        const tm = { t0: performance.now() };
        await loadUrl(url);
        tm.load = performance.now();
        await settleCheckpoint();
        tm.settle = performance.now();
        const tab = await chrome.tabs.get(state.tabId);
        if (/\/checkpoint\//.test(tab.url || "")) {
          if (!(await waitForUser(...NEEDS_USER.checkpoint))) throw new Error("STOP");
          continue;
        }
        const r = await Promise.race([collect(maxClicks), sleep(150000).then(() => { throw new Error("Reading this page took more than 2.5 minutes."); })]);
        const sec = (a, b) => ((b - a) / 1000).toFixed(0);
        if (performance.now() - tm.t0 > 30000) {
          r.note = `${r.note ? r.note + " " : ""}Slow page: load ${sec(tm.t0, tm.load)}s, checkpoint wait ${sec(tm.load, tm.settle)}s, reading ${sec(tm.settle, performance.now())}s, ${r.clicks} clicks, ${tab.url.replace(/^https:\/\/www\.amazon\.com/, "").slice(0, 120)}`;
        }
        if (NEEDS_USER[r.status]) {
          if (!(await waitForUser(...NEEDS_USER[r.status]))) throw new Error("STOP");
          continue; // reload the same view after the user is done
        }
        return r;
      } catch (e) {
        if (e.message === "STOP") throw e;
        if (e.message.startsWith("FATAL: ")) throw new Error(e.message.slice(7));
        if (attempt === 2) return { status: "error", note: e.message, reviews: [], expected: null, productTitle: "" };
        await sleep(2000);
      }
    }
    return { status: "error", note: "Gave up after repeated sign-in or check prompts.", reviews: [], expected: null, productTitle: "" };
  }

  // ---------- run ----------
  async function run() {
    const asins = renderAsins();
    if (!asins.length || state.running) return;
    hideMessage();
    const depth = DEPTHS[state.depth], pace = PACES[state.pace];
    state.running = true; state.stopRequested = false; state.workbook = null;
    state.startedAt = new Date();
    const runData = { version: VERSION, selectorsVersion: SEL.version, depth: state.depth, depthLabel: depth.label,
      startedText: timeText(state.startedAt), results: [], log: [], fileName: fileName(asins) };
    state.run = runData;
    state.workbook = null;
    globalThis.RS_VIEWER.hide();
    $("clearRunBtn").classList.add("hidden");
    setRunningUi(true);
    const totalSteps = asins.length * SEL.starFilters.length;
    let step = 0, pages = 0, issues = 0;

    try {
      for (const asin of asins) {
        const result = { asin, title: "", reviews: [], starListed: {}, status: "ok", note: "" };
        runData.results.push(result);
        const byId = new Map();
        renderResults();
        for (const star of SEL.starFilters) {
          const starN = STAR_NUM[star];
          let starUnique = 0;
          for (let vi = 0; vi < depth.views.length; vi++) {
            const view = depth.views[vi];
            // Extra views only when the first view hit Amazon's 100 review cap and reviews are still missing
            if (vi > 0) {
              const listed = result.starListed[starN];
              if (listed == null || listed <= PER_VIEW_CAP || starUnique >= listed) break;
            }
            setProgress(step / totalSteps, `${asin}: ${starN} star, ${viewLabel(view).toLowerCase()}`);
            const t0 = performance.now();
            const r = await readView(reviewUrl(asin, star, view), 15);
            pages++;
            if (r.productTitle && !result.title) result.title = r.productTitle;
            if (vi === 0 && r.expected != null && view.reviewer === "all_reviews" && !view.media) result.starListed[starN] = r.expected;
            let added = 0;
            for (const rv of r.reviews) {
              if (!rv.id || byId.has(rv.id)) continue;
              // Keep reviews in their own star bucket even if the page mixes in others
              rv.date = globalThis.RS_ANALYZE.parseDate(rv.dateText);
              byId.set(rv.id, rv); added++;
              if (rv.rating === starN) starUnique++;
            }
            if (r.status === "notfound") { result.status = "error"; result.note = "Amazon could not find this ASIN."; }
            if (r.status !== "ok") issues++;
            runData.log.push({ asin, star: `${starN} star`, sort: view.sort, reviewer: view.reviewer === "avp_only_reviews" ? "verified only" : view.media ? "photo/video only" : "all",
              expected: r.expected, loaded: r.reviews.length, added, status: r.status, note: r.note || "", seconds: (performance.now() - t0) / 1000 });
            result.reviews = [...byId.values()];
            renderLog(); renderResults(); updateStats(asins, pages, issues);
            if (result.status === "error") break;
            await sleep(between(pace.pageMin, pace.pageMax));
          }
          step++;
          if (result.status === "error") { step += SEL.starFilters.length - SEL.starFilters.indexOf(star) - 1; break; }
        }
        if (result.status !== "error") {
          const listed = Object.values(result.starListed).reduce((s, x) => s + (x || 0), 0);
          if (!result.reviews.length && !listed) result.status = "none";
          else result.status = result.reviews.length >= listed ? "complete" : "sample";
          if (runData.log.some((l) => l.asin === asin && l.status === "error")) result.note = "Some pages failed to load. See the Run log tab.";
        }
        renderResults(); updateStats(asins, pages, issues);
      }
      finish(false);
    } catch (e) {
      finish(e.message === "STOP", e.message === "STOP" ? null : e);
    }
  }

  function finish(stopped, error) {
    const runData = state.run;
    for (const r of runData.results) if (r.status === "ok") { r.status = "stopped"; r.note = r.note || "Run stopped before this ASIN finished."; }
    runData.finishedAt = new Date();
    runData.finishedText = timeText(runData.finishedAt);
    state.running = false;
    closeWindow();
    setRunningUi(false);
    const haveData = runData.results.some((r) => r.reviews.length || Object.keys(r.starListed).length);
    if (haveData) {
      try {
        state.workbook = globalThis.RS_WORKBOOK.buildWorkbook(runData);
        renderResults();
        $("downloadBtn").disabled = false;
        $("clearRunBtn").classList.remove("hidden");
        globalThis.RS_VIEWER.render(runData, state.workbook.sums);
        saveLast(runData);
        download();
      } catch (e) {
        showMessage("error", "Could not build the Excel file", e.message);
        console.error(e);
        return;
      }
    }
    const total = runData.results.reduce((s, r) => s + r.reviews.length, 0);
    if (error) showMessage("error", "The run stopped with an error", `${error.message} Anything pulled before the error is in the file.`);
    else if (stopped) showMessage("info", "Run stopped", haveData ? `Saved what was pulled so far: ${fmt(total)} reviews.` : "Nothing was pulled before the stop.");
    else showMessage("ok", "Done", `${fmt(total)} reviews from ${runData.results.length} ASIN${runData.results.length > 1 ? "s" : ""} saved to your Downloads folder as ${runData.fileName}.`);
    setProgress(1, stopped ? "Stopped" : "Finished");
    $("progTitle").textContent = stopped ? "Stopped" : error ? "Stopped with an error" : "Finished";
    setIcon($("progIcon"), stopped || error ? "warning-circle" : "check-circle"); $("progIcon").classList.remove("spin");
  }

  // ---------- last run (kept so the results are still here when the tab is reopened) ----------
  function saveLast(runData) {
    try { chrome.storage.local.set({ lastRun: JSON.stringify(runData) }).catch(() => {}); } catch {}
  }
  function showLoadedRun(run, title, text) {
    state.run = run;
    state.workbook = globalThis.RS_WORKBOOK.buildWorkbook(run);
    $("emptyState").classList.add("hidden");
    $("progressPanel").classList.add("hidden");
    $("resultsPanel").classList.remove("hidden");
    $("logPanel").classList.remove("hidden");
    $("downloadBtn").disabled = false;
    $("clearRunBtn").classList.remove("hidden");
    renderResults(); renderLog();
    globalThis.RS_VIEWER.render(run, state.workbook.sums);
    showMessage("info", title, text);
  }
  async function restoreLast() {
    try {
      const { lastRun } = await chrome.storage.local.get("lastRun");
      if (!lastRun || state.running) return;
      const run = JSON.parse(lastRun);
      for (const r of run.results) for (const rv of r.reviews) rv.date = rv.date ? new Date(rv.date) : null;
      run.finishedAt = run.finishedAt ? new Date(run.finishedAt) : new Date();
      run.startedAt = run.startedAt ? new Date(run.startedAt) : run.finishedAt;
      showLoadedRun(run, "Showing your last run", `${run.finishedText}. Download Excel saves it again, or paste new ASINs and click Run.`);
    } catch (e) { console.warn("Could not restore the last run", e); }
  }
  // Analyze an Excel file saved earlier by this tool, without pulling again
  async function importFile(file) {
    if (state.running) { showMessage("error", "A run is in progress", "Wait for it to finish or click Stop, then open the file."); return; }
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) { showMessage("error", "That is not an Excel file", "Open an .xlsx file saved by PLTFRM Amazon Review Skimmer."); return; }
    try {
      const run = await globalThis.RS_IMPORT.importWorkbook(await file.arrayBuffer(), file.name, file.lastModified);
      run.version = VERSION; run.selectorsVersion = SEL.version;
      const total = run.results.reduce((n, r) => n + r.reviews.length, 0);
      showLoadedRun(run, "File opened", `${fmt(total)} reviews from ${run.results.length} ASIN${run.results.length > 1 ? "s" : ""} in ${file.name}. Nothing was pulled from Amazon.`);
      saveLast(run);
    } catch (e) {
      showMessage("error", "Could not open that file", e.message);
      console.error(e);
    }
  }
  function clearLast() {
    try { chrome.storage.local.remove("lastRun"); } catch {}
    state.run = null; state.workbook = null;
    globalThis.RS_VIEWER.hide();
    for (const id of ["resultsPanel", "logPanel", "progressPanel", "clearRunBtn"]) $(id).classList.add("hidden");
    $("emptyState").classList.remove("hidden");
    hideMessage();
  }

  function download() {
    if (!state.workbook) return;
    const blob = new Blob([state.workbook.bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = state.run.fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // ---------- check access ----------
  async function checkAccess() {
    if (state.running) return;
    const asin = parseAsins($("asins").value)[0] || "B09B8V1LZ3";
    hideMessage();
    $("checkBtn").disabled = true; $("runBtn").disabled = true;
    showMessage("info", "Checking Amazon access", `Opening the five star review page for ${asin}...`);
    try {
      await ensureWindow();
      await loadUrl(reviewUrl(asin, "five_star", DEPTHS.quick.views[0]));
      await settleCheckpoint();
      const r = await collect(0);
      if (r.status === "ok" && r.reviews.length) {
        const parsed = r.reviews.filter((x) => x.rating != null && x.dateText && x.body).length;
        if (parsed === r.reviews.length) showMessage("ok", "Ready", `Signed in and reading reviews correctly (${r.reviews.length} of ${r.reviews.length} reviews on the first page parsed for ${asin}).`);
        else showMessage("error", "Reviews found but some fields are missing", `${parsed} of ${r.reviews.length} reviews parsed fully. Amazon may have changed its page; the selectors file may need an update.`);
      } else if (r.status === "signin") showMessage("error", "Not signed in", "Sign into amazon.com in this Chrome profile, then check again.");
      else if (r.status === "captcha") showMessage("error", "Amazon is asking for a check", "Open amazon.com in a normal tab, complete the check, then try again.");
      else if (r.status === "notfound") showMessage("error", "ASIN not found", `Amazon could not find ${asin}.`);
      else showMessage("error", "Could not read the review page", r.note || `No reviews found for ${asin}. Try another ASIN; if it also fails, the selectors file may need an update.`);
    } catch (e) {
      showMessage("error", "Check failed", e.message);
    } finally {
      await closeWindow();
      $("checkBtn").disabled = false; renderAsins();
    }
  }

  // ---------- rendering ----------
  function setRunningUi(on) {
    $("emptyState").classList.add("hidden");
    $("progressPanel").classList.remove("hidden");
    $("resultsPanel").classList.remove("hidden");
    $("logPanel").classList.remove("hidden");
    $("runBtn").classList.toggle("hidden", on);
    $("stopBtn").classList.toggle("hidden", !on);
    $("checkBtn").disabled = on; $("openBtn").disabled = on;
    $("asins").disabled = on; $("label").disabled = on;
    for (const b of document.querySelectorAll(".seg button")) b.disabled = on;
    if (on) {
      $("downloadBtn").disabled = true;
      $("progTitle").textContent = "Running";
      setIcon($("progIcon"), "circle-notch"); $("progIcon").classList.add("spin");
      clearInterval(state.timer);
      state.timer = setInterval(tick, 1000); tick();
    } else {
      clearInterval(state.timer); tick();
      $("pauseNotice").classList.add("hidden");
      renderAsins();
    }
  }
  function tick() {
    if (!state.startedAt) return;
    const s = Math.round(((state.run?.finishedAt || new Date()) - state.startedAt) / 1000);
    $("progElapsed").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  function setProgress(frac, text) {
    $("progBar").style.width = `${Math.round(Math.min(1, frac) * 100)}%`;
    $("progText").textContent = text;
  }
  function updateStats(asins, pages, issues) {
    const run = state.run;
    $("statAsins").textContent = `${run.results.filter((r) => r.status !== "ok").length} / ${asins.length}`;
    $("statReviews").textContent = fmt(run.results.reduce((s, r) => s + r.reviews.length, 0));
    $("statPages").textContent = fmt(pages);
    $("statIssues").textContent = fmt(issues);
  }
  const STATUS_TEXT = { imported: ["Imported", ""], ok: ["Running", ""], complete: ["Complete", "txt-1"], sample: ["Sample", "txt-2"], none: ["No reviews", ""], error: ["Error", "txt-4"], stopped: ["Stopped", "txt-3"] };
  function renderResults() {
    const run = state.run; if (!run) return;
    const sums = state.workbook ? Object.fromEntries(state.workbook.sums.map((s) => [s.asin, s])) : {};
    $("resultsBody").innerHTML = run.results.map((r) => {
      const listed = Object.values(r.starListed).reduce((s, x) => s + (x || 0), 0);
      const cov = listed ? Math.min(1, r.reviews.length / listed) : null;
      const ratings = r.reviews.map((x) => x.rating).filter((x) => x != null);
      const avg = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
      const neg = ratings.length ? ratings.filter((x) => x <= 2).length / ratings.length : null;
      const b = r.status === "ok" ? null : bandOf(cov);
      const [st, cls] = STATUS_TEXT[r.status] || [r.status, ""];
      const title = sums[r.asin]?.title || r.title;
      return `<tr>
        <td class="l num"><a href="https://www.amazon.com/dp/${r.asin}" target="_blank" rel="noopener" style="color:inherit">${r.asin}</a></td>
        <td class="l wrap">${esc(title).slice(0, 90) || `<span class="help">${r.status === "ok" ? "Loading" : ""}</span>`}</td>
        <td class="num">${listed ? fmt(listed) : ""}</td>
        <td class="num">${fmt(r.reviews.length)}</td>
        <td>${cov == null ? "" : b ? `<span class="band band-${b}">${Math.round(cov * 100)}%</span>` : `<span class="num">${Math.round(cov * 100)}%</span>`}</td>
        <td class="num">${avg == null ? "" : avg.toFixed(1)}</td>
        <td class="num">${neg == null ? "" : Math.round(neg * 100) + "%"}</td>
        <td class="l"><span class="${cls}" style="font-weight:500">${st}</span>${r.note ? `<div class="help" style="white-space:normal;max-width:220px">${esc(r.note)}</div>` : ""}</td>
      </tr>`;
    }).join("");
  }
  function renderLog() {
    const log = state.run.log;
    $("logCount").textContent = String(log.length);
    $("logBody").innerHTML = log.slice().reverse().map((l) => `<tr>
      <td class="l num">${l.asin}</td><td class="l">${l.star}, ${l.sort}${l.reviewer !== "all" ? ", " + l.reviewer : ""}</td>
      <td class="num">${fmt(l.expected)}</td><td class="num">${fmt(l.loaded)}</td><td class="num">${fmt(l.added)}</td>
      <td class="l ${l.status === "ok" ? "" : "txt-4"}">${l.status}</td><td class="l help">${esc(l.note)}</td></tr>`).join("");
  }

  // ---------- wire up ----------
  $("version").textContent = `v${VERSION}`;
  $("selectorsInfo").textContent = `Page rules ${SEL.version}`;
  paintIcons();
  for (const b of $("depthSeg").querySelectorAll("button")) b.addEventListener("click", () => setSeg("depthSeg", b.dataset.v, "depth"));
  for (const b of $("paceSeg").querySelectorAll("button")) b.addEventListener("click", () => setSeg("paceSeg", b.dataset.v, "pace"));
  $("asins").addEventListener("input", () => { renderAsins(); saveSettings(); });
  $("label").addEventListener("input", () => { updateFileHelp(); saveSettings(); });
  $("clearBtn").addEventListener("click", () => { $("asins").value = ""; renderAsins(); saveSettings(); $("asins").focus(); });
  $("runBtn").addEventListener("click", run);
  $("stopBtn").addEventListener("click", () => { state.stopRequested = true; $("progText").textContent = "Stopping after the current page..."; if (state.resume) resumeFromPause(false); });
  $("resumeBtn").addEventListener("click", () => resumeFromPause(true));
  $("showWinBtn").addEventListener("click", () => state.winId != null && chrome.windows.update(state.winId, { focused: true, state: "normal" }));
  $("downloadBtn").addEventListener("click", download);
  $("clearRunBtn").addEventListener("click", clearLast);
  $("openBtn").addEventListener("click", () => $("fileInput").click());
  $("fileInput").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; importFile(f); });
  // Drag and drop an Excel file anywhere on the page
  let dragDepth = 0;
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  window.addEventListener("dragenter", (e) => { if (hasFiles(e)) { e.preventDefault(); dragDepth++; $("dropOverlay").classList.remove("hidden"); } });
  window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener("dragleave", (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; $("dropOverlay").classList.add("hidden"); } });
  window.addEventListener("drop", (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth = 0; $("dropOverlay").classList.add("hidden"); importFile(e.dataTransfer.files[0]); });
  globalThis.RS_VIEWER.init();
  $("checkBtn").addEventListener("click", checkAccess);
  window.addEventListener("beforeunload", (e) => { if (state.running) { e.preventDefault(); e.returnValue = ""; } });
  loadSettings().then(restoreLast);
})();
