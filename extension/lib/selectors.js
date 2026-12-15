// Every Amazon page detail the extension depends on lives here.
// When Amazon changes its review page, fix it in this file only.
// Loaded by the app page and passed into collector.js on each review page.
(function (root) {
  const SELECTORS = {
    version: "2026-12-01",

    // Review page URL. Use /portal/customer-reviews/; the older /product-reviews/ page is now a stub that links here.
    // {asin}, {star} and {sort} are filled in by the app.
    reviewUrl: "https://www.amazon.com/portal/customer-reviews/{asin}/?sortBy={sort}&reviewerType=all_reviews&filterByStar={star}",
    starFilters: ["five_star", "four_star", "three_star", "two_star", "one_star"],
    sorts: ["recent", "helpful"], // second sort only runs when a star bucket has more reviews than one view shows

    // Page states
    signInPath: /\/ap\/signin/,
    signInForm: "form[name='signIn'], #ap_email, #ap_password",
    captchaForm: "form[action*='validateCaptcha'], #captchacharacters",
    dogPage: "img[alt*='Dogs of Amazon'], a[href*='/ref=cs_404_logo']", // Amazon's "page not found"

    // Review list
    review: "[data-hook='review']",
    filterCount: "[data-hook='cr-filter-info-review-rating-count']", // "66 matching customer reviews" or "125 customer reviews"
    productTitle: "[data-hook='product-link']",
    noReviews: "[data-hook='cr-filter-info-review-rating-count'], #cm_cr-review_list",
    showMore: "[data-hook='show-more-button']",
    showMoreText: /show \d+ more reviews?|show more reviews/i,

    // Inside one review
    name: ".a-profile-name",
    rating: "[data-hook='review-star-rating'], [data-hook='cmps-review-star-rating'], i[class*='a-star-']",
    title: "[data-hook='review-title']",
    date: "[data-hook='review-date']",
    variant: "[data-hook='format-strip']",
    verified: "[data-hook='avp-badge'], [data-hook='avp-badge-linkless']",
    body: "[data-hook='review-body']",
    helpful: "[data-hook='helpful-vote-statement']",
    vine: "[data-hook='review-vine-badge'], .a-color-success.a-text-bold",
    vineText: /vine customer review/i,
    image: "[data-hook='review-image-tile'], img.review-image-tile",
    video: "[data-hook='review-video'], .review-video-container",

    // Text patterns
    dateLine: /Reviewed in (.+?) on (.+)$/i,
    ratingText: /([\d.]+) out of 5/i,
    helpfulOne: /^one person/i,
    helpfulMany: /([\d,]+) people/i,
    variantPrefix: /^(size|color|colour|flavor|flavour|style|pattern|item package quantity|number of items|scent):\s*/i
  };

  // RegExps do not survive chrome.scripting args, so ship them as {source, flags} and rebuild in the page.
  function serialize(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[k] = v instanceof RegExp ? { __re: v.source, flags: v.flags } : v;
    return out;
  }

  root.RS_SELECTORS = SELECTORS;
  root.RS_SELECTORS_SERIAL = serialize(SELECTORS);
})(typeof globalThis !== "undefined" ? globalThis : this);
