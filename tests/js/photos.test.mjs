#!/usr/bin/env node
/** EXIF → record → stats mapping for the phone-photos source. */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { parsePhotoBytes, recFromExif } from "../../web/js/exif.js";
import { kind as deviceKind } from "../../web/js/devices.js";
import { lensKind } from "../../web/js/phone-lens.js";
import { compute, isClockGoldenHour, isNightOwlHour, photoCardFlags } from "../../web/js/stats.js";
import { isGoldenHour, naive, parseOffsetMinutes } from "../../web/js/sun.js";
import { readingLabel } from "../../web/js/photos.js";
import { captionFor } from "../../web/js/share.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");
const DIR = join(ROOT, "web/fixtures/photos");
const man = JSON.parse(readFileSync(join(DIR, "manifest.json"), "utf8"));

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("ok  ", name);
  else {
    failed += 1;
    console.error("FAIL", name, extra);
  }
}

ok("reading label commas", readingLabel(1240, 3000) === "Reading 1,240 of 3,000");
ok("clock golden morning", isClockGoldenHour(7) === true);
ok("clock golden evening", isClockGoldenHour(17) === true);
ok("clock golden noon", isClockGoldenHour(12) === false);
ok("night owl", isNightOwlHour(23) === true && isNightOwlHour(10) === false);

ok("iphone wide", lensKind({
  lens: "iPhone 15 Pro back triple camera 6.86mm f/1.78",
  focal: 6.86, focal35: 24, model: "iPhone 15 Pro",
}) === "wide");
ok("iphone ultra-wide", lensKind({
  lens: "iPhone 15 Pro back triple camera 2.22mm f/2.2",
  focal: 2.22, focal35: 13,
}) === "ultra-wide");
ok("iphone tele", lensKind({
  lens: "iPhone 15 Pro back triple camera 15.66mm f/2.8",
  focal: 15.66, focal35: 77,
}) === "telephoto");
ok("iphone front", lensKind({
  lens: "iPhone 15 Pro front camera 2.69mm f/1.9",
  focal: 2.69, focal35: 23,
}) === "front");
ok("pixel uw by mm", lensKind({
  lens: "Pixel 8 Pro back camera 2.2mm f/2.2",
  focal: 2.2, focal35: 14, model: "Pixel 8 Pro",
}) === "ultra-wide");
ok("pixel tele", lensKind({
  lens: "Pixel 8 Pro back camera 18.6mm f/2.8",
  focal: 18.6, focal35: 120,
}) === "telephoto");
ok("truedepth front lens", lensKind({ lens: "iPhone 16 Pro TrueDepth camera 2.69mm" }) === "front");

ok("few dozen fixtures", man.files.length >= 30 && man.files.length <= 80);
ok("jpegs on disk", readdirSync(DIR).filter((f) => f.endsWith(".jpg")).length === man.files.length);

const recs = [];
for (const row of man.files) {
  const buf = readFileSync(join(DIR, row.file));
  const extras = row.lastModified ? { lastModified: row.lastModified } : {};
  const r = await parsePhotoBytes(buf, extras);
  if (!r) {
    ok(`parse ${row.file}`, false, "no record");
    continue;
  }
  recs.push(r);
  if (row.expect) {
    ok(`${row.file} lens`, r.lensKind === row.expect.lensKind, `${r.lensKind} vs ${row.expect.lensKind}`);
    ok(`${row.file} dateSource`, r.dateSource === row.expect.dateSource, r.dateSource);
    ok(`${row.file} gps`, Boolean(r.lat != null && r.lon != null) === row.expect.hasGps,
      `lat=${r.lat} lon=${r.lon}`);
  }
  if (row.datetime) {
    const [date, time] = row.datetime.split(" ");
    const [y, m, d] = date.split(":").map(Number);
    const [h, mi] = time.split(":").map(Number);
    ok(`${row.file} time`, r.time.getUTCFullYear() === y && r.time.getUTCMonth() + 1 === m &&
      r.time.getUTCDate() === d && r.time.getUTCHours() === h && r.time.getUTCMinutes() === mi);
  }
  if (row.gps) {
    ok(`${row.file} lat`, Math.abs(r.lat - row.gps[0]) < 1e-4, String(r.lat));
    ok(`${row.file} lon`, Math.abs(r.lon - row.gps[1]) < 1e-4, String(r.lon));
  }
  if (row.model) ok(`${row.file} model`, r.body === row.model, r.body);
}

ok("all fixtures parsed", recs.length === man.files.length, `${recs.length} vs ${man.files.length}`);

const nodate = man.files.find((f) => f.expect?.dateSource === "file");
const nodateBuf = readFileSync(join(DIR, nodate.file));
ok("nodate without lastModified is skipped", (await parsePhotoBytes(nodateBuf)) == null);
ok("nodate with lastModified works", (await parsePhotoBytes(nodateBuf, { lastModified: nodate.lastModified })) != null);

const stats = compute(recs, 2026, {
  label: "fixture",
  source: { kind: "photos", type: "photos", file: "fixtures" },
  owner: "",
});

ok("noun photos", stats.meta.noun === "photos");
ok("hide keep", stats.meta.hide_keep === true);
ok("keep rate null", stats.keep.rate == null);
ok("no yoy block", stats.yoy === undefined);
ok("places resolved to City, State, Country",
  stats.places &&
  stats.places.top[0].name === "San Francisco, CA, USA" &&
  stats.places.top[1].name === "New York, NY, USA",
  JSON.stringify(stats.places));
ok("places present", stats.places && stats.places.gps_photos >= 8, JSON.stringify(stats.places));
ok("sample keeps streak card", stats.meta.hide_streak !== true);
ok("sample keeps places card", stats.meta.hide_places !== true);
ok("sample card flags", (() => {
  const f = photoCardFlags(stats);
  return f.streak && !f.yoy && f.places && !f.keep;
})());
ok("busiest month March", stats.busiest_month.name === "March");
ok("busiest day March 15", stats.busiest_day.date === "2026-03-15" && stats.busiest_day.count === 6,
  JSON.stringify(stats.busiest_day));
ok("longest streak March 12–18", stats.streak && stats.streak.days === 7 && stats.streak.start === "2026-03-12" && stats.streak.end === "2026-03-18",
  JSON.stringify(stats.streak));
ok("lens mix has wide", (stats.top_lenses || []).some((l) => l.name === "wide"));
ok("selfies counted", stats.selfies && stats.selfies.count >= 1 && stats.selfies.share > 0);
ok("golden uses mixed method", /GPS|clock/i.test(stats.golden_hour.method), stats.golden_hour.method);
ok("time of day", stats.time_of_day && stats.time_of_day.night_owl.count >= 1);
ok("24mm is wide not ultra-wide", stats.focal && stats.focal.favorite_mm === 24 && stats.focal.style === "wide",
  JSON.stringify(stats.focal));
ok("caption says photos", captionFor(stats).includes("photos") && captionFor(stats).includes("March"));
ok("no keep-rate note", !(stats.meta.notes || []).some((n) => /keep rate/i.test(n)));

const noGps = recs.map((r) => ({ ...r, lat: null, lon: null }));
const stripped = compute(noGps, 2026, { label: "fixture", source: { kind: "photos" } });
ok("places hidden without GPS", stripped.places == null);
ok("places note", (stripped.meta.notes || []).some((n) => /No GPS/i.test(n)));
ok("clock-only golden", /Clock time/i.test(stripped.golden_hour.method), stripped.golden_hour.method);

const lightroomish = compute(recs, 2026, { label: "fixture", source: { type: "lrcat" } });
ok("lrcat source still says frames in caption", captionFor(lightroomish).includes("frames"));
ok("lrcat source does not hide keep via photos flag", lightroomish.meta.hide_keep !== true);

// Edge-case regressions
ok("samsung nx camera not phone", deviceKind("Samsung NX1") === "camera");
ok("samsung sm phone", deviceKind("SM-S928U") === "phone");
ok("oppo cph phone", deviceKind("CPH2581") === "phone");

const noFocal35 = recFromExif({
  DateTimeOriginal: "2026:06:21 19:55:00",
  OffsetTimeOriginal: "-04:00",
  Model: "Pixel 8 Pro",
  FocalLength: 6.9,
  GPSLatitude: 40.7128,
  GPSLongitude: -74.006,
});
ok("offset parsed from EXIF", noFocal35.tzOffset === "-04:00" && parseOffsetMinutes("-04:00") === -240);
ok("offset makes summer NYC golden hour exact",
  isGoldenHour(naive(2026, 6, 21, 19, 55), 40.7128, -74.006, 60, noFocal35.tzOffset) === true);
const noFocal35Stats = compute([noFocal35], 2026, { label: "real", source: { kind: "photos" } });
ok("phone without focal35 does not report 7mm", noFocal35Stats.focal == null, JSON.stringify(noFocal35Stats.focal));
ok("golden hour uses EXIF tzOffset", noFocal35Stats.golden_hour.count === 1);

const badFocalRec = recFromExif({
  DateTimeOriginal: "2026:06:21 12:00:00",
  Model: "Canon EOS R5",
  FocalLength: 65535,
});
const badFocalStats = compute([badFocalRec], 2026, { label: "real", source: { kind: "photos" } });
ok("out-of-range focal does not crash", badFocalStats.focal == null);

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nphone photos tests ok");
