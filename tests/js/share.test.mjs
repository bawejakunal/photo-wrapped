#!/usr/bin/env node
import { captionFor, linkedInIntentUrl, pngFileName, tweetIntentUrl } from "../../web/js/share.js";

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("ok  ", name);
  else { failed += 1; console.error("FAIL", name); }
}

const stats = {
  total: 521,
  empty: false,
  meta: { year: 2026 },
  busiest_month: { name: "February", index: 1, count: 101 },
};
ok("caption", captionFor(stats) === "521 frames in 2026. February was the peak.");
ok("empty caption", captionFor({ empty: true, meta: { year: 2019 } }) === "No photos in 2019.");
ok("null caption", captionFor(null) === "My year in photographs, wrapped.");

const tweet = tweetIntentUrl(captionFor(stats), "https://bawejakunal.github.io/photo-wrapped/");
ok("tweet host", tweet.startsWith("https://twitter.com/intent/tweet?"));
ok("tweet text", tweet.includes("521+frames+in+2026") || decodeURIComponent(tweet).includes("521 frames in 2026"));
ok("tweet url", tweet.includes("photo-wrapped"));

const li = linkedInIntentUrl("https://bawejakunal.github.io/photo-wrapped/");
ok("linkedin", li.startsWith("https://www.linkedin.com/sharing/share-offsite/?") && li.includes("photo-wrapped"));

ok("png name 4x5", pngFileName(stats, "title", "portrait") === "photo-wrapped-2026-title-4x5.png");
ok("png name stories", pngFileName(stats, "keep", "story") === "photo-wrapped-2026-keep-stories.png");

if (failed) {
  console.error(`\n${failed} failure(s)`);
  process.exit(1);
}
console.log("\nshare helpers ok");
