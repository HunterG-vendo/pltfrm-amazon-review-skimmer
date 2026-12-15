# PLTFRM Amazon Review Skimmer

A Chrome extension for the PLTFRM team. Paste ASINs, click Run, and get one Excel file with every review Amazon shows for each ASIN, a summary per ASIN, and a side-by-side comparison. It runs in your own Chrome, uses your Amazon sign-in, and costs no Claude credits.

US marketplace (amazon.com) only for now.

- Setup guide: [docs/1 - Setup Guide.pdf](docs/1%20-%20Setup%20Guide.pdf)
- How to use: [docs/2 - How To Use.pdf](docs/2%20-%20How%20To%20Use.pdf)
- Walkthrough video: [video/Walkthrough Video.mp4](video/Walkthrough%20Video.mp4)

## Download

Click the green **Code** button on this page, then **Download ZIP**. It has the extension, both guides, and the walkthrough video.

PLTFRM team members can also get the ready-made zip, both guides, and the walkthrough video from the shared OneDrive folder: [PLTFRM Amazon Review Skimmer (OneDrive)](https://onepltfrm-my.sharepoint.com/:f:/p/hunter_garner/cgoN7_uzPsPGSpcaSW09iv9bEgUC6eWTnB1GKFZCWH1fUUPlgQ). The link works for anyone signed in with a PLTFRM account.

## Install (Mac and Windows, about two minutes)

1. Unzip the download somewhere you will keep it, for example your Documents folder. Do not delete the folder after installing; Chrome loads the extension from it.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the `extension` folder inside the unzipped folder.
5. Click the puzzle piece icon in the Chrome toolbar and pin **PLTFRM Amazon Review Skimmer**.
6. Make sure you are signed into amazon.com in this Chrome profile. A regular shopper account is best, not the account tied to Seller Central or Ads, because automated browsing is against Amazon's terms.

## Updating

Download the ZIP again, unzip it over the old folder (or into a new one), then click the refresh icon on the extension's card at `chrome://extensions`.

## Use

1. Click the PLTFRM Amazon Review Skimmer icon. The app opens in a tab.
2. Click **Check Amazon access** once to confirm you are signed in and reviews read correctly.
3. Paste ASINs or Amazon product links, one per line or separated by commas or spaces.
4. Pick a depth:
   - **Quick**: one view per star rating, up to 500 reviews per ASIN.
   - **Standard** (default): adds a most-helpful view for star ratings with more than 100 reviews, up to about 1,000 per ASIN.
   - **Deep**: also reads verified-only and photo/video views for big star ratings, up to about 2,500 per ASIN.
5. Pick a pace. **Careful** (recommended) uses longer pauses, so it takes longer but Amazon rarely asks for checks. **Quick** is faster but more likely to trigger a robot check.
6. Click **Run**. A separate Chrome window opens and loads the review pages. Leave it open; you can keep working in other windows.
7. If Amazon asks you to sign in or complete a check, the run pauses. Do it in that window, then click **Resume**.
8. When the run ends, the Excel file saves to your Downloads folder as `Reviews_<label>_<date>.xlsx`. **Download Excel** saves it again.

When the run ends, an **Insights** panel appears under the results with three views, so you can read everything without opening Excel:

- **Overview**: per ASIN stats, star breakdown, variants, reviews by year, complaint and praise phrases, and the most helpful negative and positive reviews.
- **Reviews**: every review with search, star filter, verified and photo/video filters, and sorting. Click a review's text to expand it.
- **Compare**: ASINs side by side (2 or more ASINs).

The last run is kept, so it is still there when you reopen the page. **Clear results** removes it.

**Already have a file?** Drag a downloaded Excel file from this tool anywhere onto the page, or click **Open Excel file**. It loads into the same Insights panel without pulling from Amazon again. Only files saved by this tool work. If the file still has its Run Log tab, coverage numbers come back too.

**Stop** ends the run after the current page and saves whatever was pulled.

## What is in the Excel file

| Tab | What it shows |
| --- | --- |
| Summary | Per ASIN: written reviews on Amazon vs pulled (coverage), average rating, 1 and 2 star share, last 90 days, verified, Vine, photo/video share, star breakdown, variant mix with average rating, reviews by year, common phrases in 1-2 star vs 4-5 star reviews, and the most helpful negative and positive reviews with links. |
| Reviews | One row per review: ASIN, product, reviewer, rating, title, full text, date, country, variant, verified, Vine, helpful votes, photos or video, review ID, link. Frozen header and filters. |
| Compare | Only when you run 2 or more ASINs. Key metrics side by side, including top complaint and praise phrases. |
| Run Log | Every page read: star filter, sort, how many reviews Amazon listed, how many loaded, how many were new, and any errors. |

How to read the numbers:

- **Coverage** is reviews pulled divided by written reviews Amazon lists. Green is 100%, yellow is 80% or more, orange is 40% or more, red is below 40%.
- Amazon shows at most 100 reviews per view. ASINs with more than 100 reviews in one star rating are sampled from the most recent and most helpful reviews; the Summary tab says when a pull is a sample.
- **Average rating** is the average of the reviews pulled. It can differ from Amazon's star average, which also counts ratings without text.
- **Common phrases** are two and three word phrases that appear in at least two reviews. Phrases made only of words in the product title are skipped.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "Not signed in" on Check Amazon access | Sign into amazon.com in a normal tab in this Chrome profile, then check again. |
| The run keeps pausing for checks | Make sure Pace is Careful and run fewer ASINs at a time. |
| "Reviews found but some fields are missing" or every ASIN shows 0 reviews | Amazon changed its review page. Someone needs to update `extension/lib/selectors.js` (see below). |
| An ASIN shows Error, "Amazon could not find this ASIN" | Check the ASIN. It may be wrong or the listing may be gone. |
| The Amazon window was closed during a run | The run stops and saves what it pulled. Run again for the rest. |

## Updating to a new version

Replace the old folder with the new one, then click the reload arrow on the PLTFRM Amazon Review Skimmer card in `chrome://extensions`. Settings and pasted ASINs carry over.

## For whoever maintains it

```
extension/
  manifest.json        Chrome Manifest V3. Permissions: scripting, storage, and amazon.com only.
  background.js        Opens the app tab when the toolbar icon is clicked.
  app.html / app.css   The page, styled to match Ads Hub.
  app.js               Runs the job: opens the Amazon window, walks star filters and views, pauses for sign-in or checks, builds the file.
  lib/selectors.js     EVERY Amazon page detail (URL, CSS selectors, text patterns). Fix breakages here first.
  lib/collector.js     Injected into each review page: clicks "Show more", reads every review. Must stay self-contained.
  lib/analyze.js       Summary math and phrase counting. No browser APIs.
  lib/workbook.js      Lays out the four tabs.
  lib/viewer.js        The in-app Insights panel (Overview, Reviews, Compare).
  lib/importer.js      Reads a saved Excel file back in (drag and drop), no outside libraries.
  lib/xlsx.js          Small .xlsx writer with styles, no outside libraries.
  lib/icons.js         Phosphor icons (MIT).
  assets/fonts         Geist and Geist Mono (OFL).
tests/
  test_workbook.js     Builds a workbook from 125 synthetic reviews and checks counts and phrases.
  e2e_mock.py          Loads the extension in Chromium against a fake amazon.com (paging, 100 cap, a captcha, a bad ASIN) and checks the download.
```

How a run works: for each ASIN, for each star rating, it loads `https://www.amazon.com/portal/customer-reviews/<ASIN>/?sortBy=recent&reviewerType=all_reviews&filterByStar=<star>`, reads the "N matching customer reviews" count, clicks "Show 10 more reviews" until it stops, and parses every `[data-hook="review"]`. If that star rating lists more than 100 reviews, Standard and Deep load extra views (most helpful, verified only, photo/video only) and merge them by review ID.

When Amazon changes its page:

1. Open a review page with the link above and use Chrome DevTools to find the new attribute or class.
2. Update `lib/selectors.js` and bump its `version` date. The app shows this date in the top bar so you can tell who has the fix.
3. Run the tests, then Check Amazon access and one real ASIN.

Run the tests:

```
node tests/test_workbook.js /tmp/out.xlsx
python3 tests/e2e_mock.py /tmp/review-skimmer-e2e   # needs: pip install playwright && playwright install chromium
```

Rules the code follows (same as Ads Hub): no em dashes in any text, color only for status, numbers in Geist Mono, every view has empty, loading and error states, and no account names or client data in the code.
