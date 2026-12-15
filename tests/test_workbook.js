// Builds a workbook from 125 synthetic reviews and checks the numbers.
const fs = require("fs"), path = require("path");
const A = require("../extension/lib/analyze.js");
global.RS_ANALYZE = A; global.RS_XLSX = require("../extension/lib/xlsx.js");
const { buildWorkbook } = require("../extension/lib/workbook.js");
const assert = require("assert");

// 125 synthetic reviews with a 66/12/13/3/31 star split (5 to 1 star)
const split = { 5: 66, 4: 12, 3: 13, 2: 3, 1: 31 };
const NEG = ["Waste of money, the strips did not work", "Barcode sticker covered the color chart", "Strips did not change color at all"];
const POS = ["Easy to use and fast results", "Great product, easy to read", "Works great with beet juice"];
let k = 0;
const reviews = Object.entries(split).flatMap(([star, n]) => Array.from({ length: n }, (_, i) => {
  const rating = Number(star); k++;
  const body = (rating <= 2 ? NEG : POS)[i % 3] + ". Review number " + k + ".";
  const dateText = ["January 5, 2024", "June 12, 2025", "August 4, 2026", "March 3, 2019"][k % 4];
  return { id: "RTEST" + String(k).padStart(5, "0"), name: "Reviewer " + k, rating, country: "United States", dateText, date: A.parseDate(dateText),
    variant: ["10 Count (Pack of 1)", "50 Count (Pack of 1)", ""][k % 3], verified: k % 10 !== 0, vine: k % 25 === 0,
    title: i % 4 === 0 ? (rating === 5 ? "Five Stars" : "Title " + k) : (rating <= 2 ? "Does not work" : "Easy to use"), body, helpful: k % 6, media: k % 9 === 0 ? 1 : 0 };
}));
assert.strictEqual(reviews.length, 125);
const starListed = { 5: 66, 4: 12, 3: 13, 2: 3, 1: 31 };
// second fake ASIN with partial coverage to exercise Compare and bands
const half = reviews.slice(0, 40);
const run = {
  version: "1.0.0", selectorsVersion: "test", depthLabel: "Standard", startedText: "2026-12-01 9:00 AM", finishedText: "2026-12-01 9:04 AM",
  finishedAt: new Date("2026-12-01T00:00:00Z"),
  results: [
    { asin: "B0EXAMPLE1", title: "Example Nitric Oxide Test Strips, 10 Count", reviews, starListed },
    { asin: "B0TESTTEST", title: "Partial sample test", reviews: half, starListed: { 5: 300, 4: 50, 3: 20, 2: 10, 1: 120 } }
  ],
  log: [{ asin: "B0EXAMPLE1", star: "5 star", sort: "recent", reviewer: "all", expected: 66, loaded: 66, added: 66, status: "ok", seconds: 9.2 }]
};
const { bytes, sums } = buildWorkbook(run);
const s = sums[0];
assert.strictEqual(s.listedTotal, 125); assert.strictEqual(s.pulled, 125); assert.ok(s.complete);
assert.strictEqual(s.stars.find((x) => x.star === 5).pulled, 66);
assert.strictEqual(s.stars.find((x) => x.star === 1).pulled, 31);
console.log("avg", s.avgRating.toFixed(2), "neg", s.negPct.toFixed(3), "verified", s.verifiedPct.toFixed(3), "recent90", s.recentCount);
assert.ok(s.negPhrases.some((p) => p.phrase === "waste of money"), "expected waste of money phrase");
assert.ok(!s.posPhrases.some((p) => /five stars/.test(p.phrase)), "generic titles must be skipped");
assert.ok(!s.negPhrases.some((p) => p.phrase === "test strips"), "product title words must be skipped");
console.log("neg phrases", s.negPhrases.slice(0, 8).map((p) => p.phrase + "(" + p.count + ")").join(", "));
console.log("pos phrases", s.posPhrases.slice(0, 8).map((p) => p.phrase + "(" + p.count + ")").join(", "));
console.log("variants", s.variants.map((v) => v.variant + ":" + v.count).join(", "));
console.log("sample2 coverage", sums[1].coverage.toFixed(3), sums[1].complete);
fs.writeFileSync(process.argv[2], bytes);
console.log("wrote", process.argv[2], bytes.length, "bytes");
