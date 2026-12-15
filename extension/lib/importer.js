// Reads a PLTFRM Amazon Review Skimmer Excel file back into a run, so it can be analyzed without pulling again.
// Handles files saved by this tool and files re-saved by Excel (stored or deflated zip, shared or inline strings).
(function (root) {
  const dec = new TextDecoder("utf-8");

  async function inflateRaw(bytes) {
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // ---- minimal zip reader ----
  async function readZip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("This does not look like an Excel (.xlsx) file.");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const entries = new Map();
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      entries.set(name, { method, csize, off });
      p += 46 + nlen + elen + clen;
    }
    const text = async (name) => {
      const e = entries.get(name);
      if (!e) return null;
      const nlen = dv.getUint16(e.off + 26, true), elen = dv.getUint16(e.off + 28, true);
      const start = e.off + 30 + nlen + elen;
      const data = u8.subarray(start, start + e.csize);
      if (e.method === 0) return dec.decode(data);
      if (e.method === 8) return dec.decode(await inflateRaw(data));
      throw new Error("This Excel file uses a compression type that is not supported.");
    };
    return { text, has: (n) => entries.has(n) };
  }

  const parseXml = (s) => new DOMParser().parseFromString(s, "application/xml");
  const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/[0-9]/g, "")) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

  async function readWorkbook(buf) {
    const zip = await readZip(buf);
    const wbXml = await zip.text("xl/workbook.xml");
    if (!wbXml) throw new Error("This does not look like an Excel (.xlsx) file.");
    const relsXml = (await zip.text("xl/_rels/workbook.xml.rels")) || "";
    const rels = {};
    for (const r of parseXml(relsXml).getElementsByTagName("Relationship")) rels[r.getAttribute("Id")] = r.getAttribute("Target");
    const sheets = {};
    for (const s of parseXml(wbXml).getElementsByTagName("sheet")) {
      const rid = s.getAttribute("r:id") || s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      let t = rels[rid] || "";
      t = t.replace(/^\//, "");
      sheets[s.getAttribute("name")] = t.startsWith("xl/") ? t : "xl/" + t;
    }
    const sst = [];
    const sstXml = await zip.text("xl/sharedStrings.xml");
    if (sstXml) for (const si of parseXml(sstXml).getElementsByTagName("si")) sst.push([...si.getElementsByTagName("t")].map((t) => t.textContent).join(""));

    // Returns rows as arrays of raw values: strings, numbers or null
    async function rows(name) {
      const path = sheets[name];
      if (!path) return null;
      const xml = await zip.text(path);
      if (!xml) return null;
      const out = [];
      for (const row of parseXml(xml).getElementsByTagName("row")) {
        const arr = [];
        for (const c of row.getElementsByTagName("c")) {
          const i = colIndex(c.getAttribute("r") || "A1"), t = c.getAttribute("t");
          let v = null;
          if (t === "inlineStr") v = [...c.getElementsByTagName("t")].map((x) => x.textContent).join("");
          else {
            const ve = c.getElementsByTagName("v")[0];
            if (ve) v = t === "s" ? sst[parseInt(ve.textContent, 10)] : t === "str" || t === "e" ? ve.textContent : t === "b" ? ve.textContent === "1" : parseFloat(ve.textContent);
          }
          arr[i] = v;
        }
        out.push(arr);
      }
      return out;
    }
    return { sheetNames: Object.keys(sheets), rows };
  }

  const ALIASES = {
    asin: ["asin"], product: ["product", "product title"],
    name: ["reviewer name", "name", "reviewer"], rating: ["rating", "star rating", "stars"],
    title: ["review title", "title"], body: ["review text", "review", "text", "body", "full review"],
    date: ["review date", "date"], country: ["country"],
    variant: ["what they bought (variant)", "what they bought", "variant"],
    verified: ["verified purchase", "verified"], vine: ["vine"],
    helpful: ["people found helpful", "helpful", "helpful votes"], media: ["photos or video", "media"],
    id: ["review id", "id"]
  };

  // Files from the first version ran "Color: White" and "Size: Large" together with no separator
  const PREFIX = /^(size|color|colour|flavor|flavour|style|pattern|item package quantity|number of items|scent):\s*/i;
  const cleanVariant = (v) => str(v).split(/\s*\|\s*|(?=(?:Size|Color|Colour|Flavor|Flavour|Style|Pattern|Scent|Number of Items|Item Package Quantity):)/)
    .map((x) => x.replace(PREFIX, "").trim()).filter(Boolean).join(" | ");
  const str = (v) => (v == null ? "" : String(v).trim());
  const yes = (v) => /^(yes|true|y|1)$/i.test(str(v));
  const serialDate = (n) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5);

  async function importWorkbook(buf, fileName, lastModified) {
    const A = root.RS_ANALYZE;
    const wb = await readWorkbook(buf);
    const data = await wb.rows("Reviews");
    if (!data || data.length < 2) throw new Error("This file has no Reviews tab. Open an Excel file saved by PLTFRM Amazon Review Skimmer.");
    const header = (data[0] || []).map((h) => str(h).toLowerCase());
    const col = {};
    for (const [k, names] of Object.entries(ALIASES)) { const i = header.findIndex((h) => names.includes(h)); if (i >= 0) col[k] = i; }
    if (col.rating == null || col.body == null) throw new Error("The Reviews tab is missing the Rating or Review Text column, so it cannot be analyzed.");

    const byAsin = new Map();
    for (let r = 1; r < data.length; r++) {
      const row = data[r]; if (!row) continue;
      const g = (k) => (col[k] == null ? null : row[col[k]]);
      const rating = typeof g("rating") === "number" ? g("rating") : parseFloat(g("rating"));
      const body = str(g("body")), title = str(g("title"));
      if (isNaN(rating) && !body && !title) continue;
      const asin = str(g("asin")).toUpperCase() || "IMPORTED";
      if (!byAsin.has(asin)) byAsin.set(asin, { asin, title: "", reviews: [], starListed: {}, status: "imported", note: "" });
      const res = byAsin.get(asin);
      if (!res.title && str(g("product"))) res.title = str(g("product"));
      const d = g("date");
      const dateText = typeof d === "number" ? "" : str(d);
      res.reviews.push({
        id: str(g("id")) || `${asin}-${r}`, name: str(g("name")), rating: isNaN(rating) ? null : rating, title, body,
        country: str(g("country")), dateText, date: typeof d === "number" ? serialDate(d) : A.parseDate(dateText),
        variant: cleanVariant(g("variant")), verified: yes(g("verified")), vine: yes(g("vine")),
        helpful: parseInt(g("helpful"), 10) || 0, media: parseInt(g("media"), 10) || 0
      });
    }
    if (!byAsin.size) throw new Error("No reviews were found in the Reviews tab.");

    // Amazon's review counts per star come from the Run Log tab when it is there
    const log = [];
    const logRows = await wb.rows("Run Log");
    if (logRows && logRows.length > 1) {
      const h = logRows[0].map((x) => str(x).toLowerCase());
      const ix = (n) => h.indexOf(n);
      for (const row of logRows.slice(1)) {
        const asin = str(row[ix("asin")]).toUpperCase();
        if (!/^[A-Z0-9]{10}$/.test(asin)) continue;
        const star = str(row[ix("star filter")]), reviewer = str(row[ix("reviewer filter")]);
        const expected = typeof row[ix("on amazon")] === "number" ? row[ix("on amazon")] : null;
        log.push({ asin, star, sort: str(row[ix("sort")]), reviewer, expected, loaded: row[ix("loaded")] ?? null, added: row[ix("new unique")] ?? null,
          status: str(row[ix("status")]), seconds: row[ix("seconds")] ?? null, note: str(row[ix("note")]) });
        const res = byAsin.get(asin), m = star.match(/^(\d) star/);
        if (res && m && reviewer === "all" && expected != null && res.starListed[m[1]] == null) res.starListed[m[1]] = expected;
      }
    }
    const when = new Date(lastModified || Date.now());
    const txt = when.toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "2-digit" });
    return {
      results: [...byAsin.values()], log, depthLabel: "Imported file", fileName, imported: true,
      startedAt: when, finishedAt: when, startedText: txt, finishedText: `imported from ${fileName} (file saved ${txt})`
    };
  }

  root.RS_IMPORT = { importWorkbook, readWorkbook };
})(globalThis);
