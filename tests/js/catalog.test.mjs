#!/usr/bin/env node
/** End-to-end JS tests for Lightroom catalog (.lrcat), exiftool CSV, sun times, devices, and places. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CatalogError, readLrcatBuffer, readCsvText } from "../../web/js/ingest.js";
import { compute } from "../../web/js/stats.js";
import { isGoldenHour, naive, parseOffsetMinutes, sunTimes } from "../../web/js/sun.js";
import { kind as deviceKind } from "../../web/js/devices.js";
import { lookupPlace } from "../../web/js/places.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");
const require = createRequire(import.meta.url);
const initSqlJs = require(join(ROOT, "web/vendor/sql-wasm.js"));
const loadSql = typeof initSqlJs === "function" ? initSqlJs : initSqlJs.default;

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("ok  ", name);
  else {
    failed += 1;
    console.error("FAIL", name, extra);
  }
}

function deepEqual(a, b, path = "") {
  const diffs = [];
  if (Object.is(a, b)) return diffs;
  if (typeof a !== typeof b) {
    diffs.push(`${path}: type ${typeof a} vs ${typeof b}`);
    return diffs;
  }
  if (a == null || b == null || typeof a !== "object") {
    diffs.push(`${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
    return diffs;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    diffs.push(`${path}: array mismatch`);
    return diffs;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) diffs.push(...deepEqual(a[k], b[k], path ? `${path}.${k}` : k));
  return diffs;
}

const SQL = await loadSql({ wasmBinary: readFileSync(join(ROOT, "web/vendor/sql-wasm.wasm")) });

const lrcatBytes = readFileSync(join(ROOT, "web/fixtures/sample.lrcat"));
const csvText = readFileSync(join(ROOT, "web/fixtures/sample.csv"), "utf8");
const lrcatRecs = readLrcatBuffer(SQL, lrcatBytes);
const csvRecs = readCsvText(csvText);

ok("lrcat drops virtual copies and videos (812 recs)", lrcatRecs.length === 812, String(lrcatRecs.length));
ok("csv matches lrcat record count", csvRecs.length === lrcatRecs.length, `${csvRecs.length} vs ${lrcatRecs.length}`);

// lrcat and csv stats match identically
const sLrcat = compute(lrcatRecs, 2026, { label: "fixture", generated: "fixed" });
const sCsv = compute(csvRecs, 2026, { label: "fixture", generated: "fixed" });
const diffs = deepEqual(sLrcat, sCsv);
ok("lrcat and csv stats agree", diffs.length === 0, diffs.slice(0, 5).join("; "));

// Planted fixture truths (2026)
ok("busiest day", sLrcat.busiest_day.date === "2026-02-14" && sLrcat.busiest_day.count === 61);
ok("busiest month", sLrcat.busiest_month.name === "February");
ok("streak", sLrcat.streak.days === 8 && sLrcat.streak.start === "2026-05-02" && sLrcat.streak.end === "2026-05-09");
ok("top body", sLrcat.top_bodies[0].name === "Canon EOS 6D Mark II");
ok("top camera body", sLrcat.top_camera_body?.name === "Canon EOS 6D Mark II");
ok("top lens", sLrcat.top_lenses[0].name === "EF24-105mm f/4L IS USM");
ok("focal", sLrcat.focal.favorite_mm === 50 && sLrcat.focal.style === "standard");
ok("keep rate", sLrcat.keep.rate > 0.3 && sLrcat.keep.rate < 0.5 && sLrcat.keep.picked > 0);
ok("not phone-only", sLrcat.phone_only === false);
ok("no yoy block (single-year wrapped)", sLrcat.yoy === undefined);

// Phone-only year graceful degradation (2025)
const sPhone = compute(lrcatRecs, 2025, { label: "fixture" });
ok("phone-only year", sPhone.phone_only && sPhone.top_lenses.length === 0 && sPhone.focal == null);
ok("phone-only keep rate null", sPhone.keep.rate == null && sPhone.top_camera_body == null);

// Empty year
ok("empty year", compute(lrcatRecs, 2019, { label: "fixture" }).empty === true);

// Non-Lightroom SQLite rejected
try {
  const dummy = new SQL.Database();
  dummy.run("create table foo(id int)");
  readLrcatBuffer(SQL, dummy.export());
  ok("non-Lightroom sqlite rejected", false);
} catch (e) {
  ok("non-Lightroom sqlite rejected", e instanceof CatalogError && e.code === "not-lightroom");
}

// Sun times & IANA / EXIF offset timezone accuracy
const [sfSumRise, sfSumSet] = sunTimes({ year: 2026, month: 6, day: 21 }, 37.7749, -122.4194);
ok("SF summer sun times", sfSumRise.getUTCHours() === 5 && sfSumSet.getUTCHours() === 20);
const [nycSumRise, nycSumSet] = sunTimes({ year: 2026, month: 6, day: 21 }, 40.7128, -74.006, "America/New_York");
ok("NYC summer EDT sun times", nycSumRise.getUTCHours() === 5 && nycSumSet.getUTCHours() === 20);
ok("NYC golden hour with IANA tz", isGoldenHour(naive(2026, 6, 21, 19, 55), 40.7128, -74.006, 60, "America/New_York") === true);
ok("NYC golden hour with EXIF offset", isGoldenHour(naive(2026, 6, 21, 19, 55), 40.7128, -74.006, 60, "-04:00") === true);
const [mumRise, mumSet] = sunTimes({ year: 2026, month: 6, day: 21 }, 19.076, 72.8777, "Asia/Kolkata");
ok("Mumbai +05:30 sun times", mumRise.getUTCHours() === 6 && mumSet.getUTCHours() === 19);
ok("parseOffsetMinutes", parseOffsetMinutes("+05:30") === 330 && parseOffsetMinutes("Z") === 0 && parseOffsetMinutes("bad") == null);

// Device classifier & focal guards
ok("Samsung NX1 is camera", deviceKind("Samsung NX1") === "camera");
ok("SM-S928U is phone", deviceKind("SM-S928U") === "phone");
ok("CPH2581 is phone", deviceKind("CPH2581") === "phone");
ok("Ray-Ban Meta is glasses", deviceKind("Ray-Ban Meta Smart Glasses") === "glasses");

const mixedRecs = [
  { time: naive(2026, 5, 1, 10, 0), body: "iPhone 16 Pro", lens: null, focal: 6.86, rejected: false, picked: false, rating: 0, lat: null, lon: null },
  { time: naive(2026, 5, 1, 10, 1), body: "iPhone 16 Pro", lens: null, focal: 6.86, rejected: false, picked: false, rating: 0, lat: null, lon: null },
  { time: naive(2026, 5, 1, 10, 2), body: "Sony ILCE-7M4", lens: "FE 24mm", focal: 24, rejected: false, picked: false, rating: 0, lat: null, lon: null },
  { time: naive(2026, 5, 1, 10, 3), body: "Sony ILCE-7M4", lens: "Bad", focal: 65535, rejected: false, picked: false, rating: 0, lat: null, lon: null },
];
const sMixed = compute(mixedRecs, 2026);
ok("top_camera_body picks camera over phone", sMixed.top_bodies[0].name === "iPhone 16 Pro" && sMixed.top_camera_body?.name === "Sony ILCE-7M4");
ok("24mm is wide and 65535 ignored", sMixed.focal?.favorite_mm === 24 && sMixed.focal?.style === "wide");

// Offline places lookup
ok("place lookup SF", lookupPlace(37.7749, -122.4194)?.full === "San Francisco, CA, USA");
ok("place lookup NYC", lookupPlace(40.7128, -74.006)?.full === "New York, NY, USA");
ok("place lookup Tokyo", lookupPlace(35.6762, 139.6503)?.full === "Tokyo, Japan");
ok("place lookup Paris", lookupPlace(48.8566, 2.3522)?.full === "Paris, France");
ok("place lookup Mumbai", lookupPlace(19.076, 72.8777)?.full === "Mumbai, Maharashtra, India");
ok("place lookup remote ocean returns null", lookupPlace(0, -160) == null);

if (failed) {
  console.error(`\n${failed} failure(s)`);
  process.exit(1);
}
console.log("\ncatalog, stats, sun, and places tests ok");
