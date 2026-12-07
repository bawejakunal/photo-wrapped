#!/usr/bin/env node
/** Takeout sidecar mapping, zip/folder ingest, small-sample card gating. */
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { rec } from "../../web/js/ingest.js";
import { naive } from "../../web/js/sun.js";
import { compute, photoCardFlags } from "../../web/js/stats.js";
import {
  geoFromSidecar, indexSidecars, lookupSidecar, mergeSidecar, sidecarKeys, timeFromSidecar,
} from "../../web/js/takeout.js";
import { IMAGE_EXT, isAndroid, isImageName, isIosLike, pickerHint, supportsDirectoryPicker } from "../../web/js/folder.js";
import { ingestPhotoFiles, isImageFile } from "../../web/js/photos.js";
import { ingestZipFiles, isZipFile, ZIP_WARN_BYTES } from "../../web/js/zip-import.js";

const require = createRequire(import.meta.url);
const JSZip = require("../../web/vendor/jszip.min.js");

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");
const IMPORT = join(ROOT, "web/fixtures/import");
const man = JSON.parse(readFileSync(join(IMPORT, "manifest.json"), "utf8"));

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("ok  ", name);
  else {
    failed += 1;
    console.error("FAIL", name, extra);
  }
}

const t = (y, m, d, h = 12) => naive(y, m, d, h, 0, 0);

ok("sidecar keys include classic and supplemental", sidecarKeys("Album/IMG.jpg").some((k) => k.endsWith(".jpg.json"))
  && sidecarKeys("Album/IMG.jpg").some((k) => k.endsWith(".supplemental-metadata.json")));

const map = indexSidecars([
  ["Album/a.jpg.json", { photoTakenTime: { timestamp: String(man.sidecarTimestamp) }, geoData: { latitude: 35.6762, longitude: 139.6503 } }],
  ["Trip/b.jpg.supplemental-metadata.json", { geoData: { latitude: 40.71, longitude: -74.0 } }],
]);
ok("lookup classic json", lookupSidecar("Album/a.jpg", map)?.geoData?.latitude === 35.6762);
ok("lookup supplemental", lookupSidecar("Trip/b.jpg", map)?.geoData?.latitude === 40.71);
ok("zero GPS is missing", geoFromSidecar({ geoData: { latitude: 0, longitude: 0 } }).lat == null);
ok("sidecar time UTC", (() => {
  const tm = timeFromSidecar({ photoTakenTime: { timestamp: String(man.sidecarTimestamp) } });
  return tm && tm.getUTCFullYear() === 2026 && tm.getUTCMonth() === 3 && tm.getUTCDate() === 1
    && tm.getUTCHours() === 15;
})());

const exifRec = rec(t(2026, 3, 15, 7), "iPhone", "wide", 24, false, false, 0, 37.77, -122.4);
exifRec.dateSource = "exif";
const mergedKeepExif = mergeSidecar(exifRec, {
  photoTakenTime: { timestamp: "1000000000" },
  geoData: { latitude: 1, longitude: 2 },
});
ok("EXIF date wins over sidecar", mergedKeepExif.time.getUTCFullYear() === 2026 && mergedKeepExif.dateSource === "exif");
ok("EXIF GPS wins over sidecar", mergedKeepExif.lat === 37.77);

const fileRec = rec(t(2020, 1, 1, 0), "iPhone", "wide", 24);
fileRec.dateSource = "file";
const mergedSide = mergeSidecar(fileRec, {
  photoTakenTime: { timestamp: String(man.sidecarTimestamp) },
  geoData: { latitude: 35.6762, longitude: 139.6503 },
});
ok("sidecar overrides file date", mergedSide.dateSource === "sidecar" && mergedSide.time.getUTCFullYear() === 2026
  && mergedSide.time.getUTCMonth() === 3 && mergedSide.time.getUTCHours() === 15);
ok("sidecar fills missing GPS", mergedSide.gpsSource === "sidecar" && Math.abs(mergedSide.lat - 35.6762) < 1e-4);

const fromJsonOnly = mergeSidecar(null, {
  photoTakenTime: { timestamp: String(man.sidecarTimestamp) },
  geoData: { latitude: 0, longitude: 0 },
});
ok("sidecar-only record", fromJsonOnly && fromJsonOnly.dateSource === "sidecar" && fromJsonOnly.lat == null);

ok("image ext jpeg/heic/raw", isImageName("x.HEIC") && isImageName("a/b/c.dng") && isImageName("x.cr3") && IMAGE_EXT.test("x.arw"));
ok("not image", !isImageName("notes.txt") && !isImageName("meta.json"));
ok("zip detect", isZipFile({ name: "Takeout.zip", type: "" }) && isZipFile({ name: "a", type: "application/zip" }));
ok("2GB warn constant", ZIP_WARN_BYTES === 2 * 1024 * 1024 * 1024);

ok("iOS hint mentions tap then drag", /tap/i.test(pickerHint({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" }))
  && /drag/i.test(pickerHint({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" })));
ok("Android hint mentions long-press", /long-press/i.test(pickerHint({ userAgent: "Mozilla/5.0 (Linux; Android 14)" })));
ok("desktop hint mentions folder or zip", /folder|zip|Takeout/i.test(pickerHint({ userAgent: "Mozilla/5.0 (Macintosh)" })));
ok("iOS-like", isIosLike({ userAgent: "iPad" }) && isAndroid({ userAgent: "Android 13" }));
ok("directory picker hidden on iOS even if API exists", (() => {
  if (typeof document === "undefined") return true;
  return supportsDirectoryPicker({ userAgent: "iPhone" }) === false;
})());

const thin = [];
for (let i = 0; i < 5; i++) {
  thin.push(rec(t(2026, 3, 1, 10 + i), "iPhone 15 Pro", "wide", 24, false, false, 0, i < 3 ? 37.7 : null, i < 3 ? -122.4 : null));
}
for (let i = 0; i < 5; i++) thin.push(rec(t(2026, 3, 2, 10 + i), "iPhone 15 Pro", "wide", 24));
thin.push(rec(t(2026, 6, 1), "iPhone 15 Pro", "wide", 24));
thin.push(rec(t(2026, 8, 1), "iPhone 15 Pro", "wide", 24));
const thinStats = compute(thin, 2026, 2025, { label: "fixture", source: { kind: "photos" } });
const thinFlags = photoCardFlags(thinStats);
ok("thin hides streak", thinStats.meta.hide_streak === true && thinFlags.streak === false, JSON.stringify(thinStats.streak));
ok("thin hides yoy", thinStats.meta.hide_yoy === true && thinFlags.yoy === false);
ok("thin hides places", thinFlags.places === false);
ok("thin still has total 12", thinStats.total === 12);

const many = [];
for (let i = 0; i < 80; i++) many.push(rec(t(2026, 1 + (i % 10), 2 + (i % 20)), "iPhone", "wide", 24));
for (let i = 0; i < 8; i++) many.push(rec(t(2026, 5, 1 + i), "iPhone", "wide", 24, false, false, 0, 37.7, -122.4));
const sparseGps = compute(many, 2026, 2025, { label: "fixture", source: { kind: "photos" } });
ok("sparse GPS hides places even at 8 pins", sparseGps.places && sparseGps.meta.hide_places === true
  && sparseGps.places.share < 0.1, JSON.stringify(sparseGps.places));

function walkFiles(dir, prefix = "") {
  const out = [];
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${name.name}` : name.name;
    const path = join(dir, name.name);
    if (name.isDirectory()) out.push(...walkFiles(path, rel));
    else out.push({ path, rel, name: name.name });
  }
  return out;
}

const folderRoot = join(IMPORT, "folder");
const folderEntries = walkFiles(folderRoot);
const folderFiles = folderEntries.map((e) => {
  const buf = readFileSync(e.path);
  const fake = e.rel.includes("not-an-image");
  const opts = {
    type: e.name.endsWith(".json") ? "application/json" : (e.name.endsWith(".jpg") && !fake) ? "image/jpeg" : "text/plain",
  };
  if (!fake && e.name.endsWith(".jpg")) opts.lastModified = 1_577_836_800_000; // 2020-01-01 — sidecar should win
  const f = new File([buf], e.name, opts);
  Object.defineProperty(f, "webkitRelativePath", { value: e.rel });
  return f;
});
ok("nested folder has Day1 and Day2", folderEntries.some((e) => e.rel.includes("Day1")) && folderEntries.some((e) => e.rel.includes("Day2")));
ok("folder FileList filters images", folderFiles.filter((f) => isImageFile(f)).length >= 3);

const folderResult = await ingestPhotoFiles(folderFiles);
ok("folder ingest reads nested jpegs", folderResult.recs.length >= 3, String(folderResult.recs.length));
ok("folder sidecar date applied", folderResult.recs.some((r) => r.dateSource === "sidecar"
  && r.time.getUTCFullYear() === 2026 && r.time.getUTCMonth() === 3 && r.time.getUTCDate() === 1));
ok("folder sidecar GPS applied", folderResult.recs.some((r) => r.gpsSource === "sidecar" && r.lat != null));
ok("folder skipped unreadable jpg", folderResult.skipped >= 1);

const zipFile = new File([readFileSync(join(IMPORT, man.zip))], man.zip, { type: "application/zip" });
const zipResult = await ingestZipFiles([zipFile], { JSZip });
ok("zip ingest got photos", zipResult.recs.length >= 3, String(zipResult.recs.length));
ok("zip skipped unreadable dng", zipResult.skipped >= 1);
ok("zip sidecar date", zipResult.sidecarDates >= 1 && zipResult.recs.some((r) => r.dateSource === "sidecar"
  && r.time.getUTCHours() === 15 && r.time.getUTCDate() === 1));
ok("zip sidecar GPS Tokyo", zipResult.recs.some((r) => r.gpsSource === "sidecar" && Math.abs(r.lat - 35.6762) < 1e-3));
ok("zip zero-GPS sidecar does not invent location", zipResult.recs.some((r) => r.body && r.lat == null && r.dateSource === "exif"));
ok("zip does not override EXIF date with sidecar", zipResult.recs.some((r) => r.dateSource === "exif"
  && r.time.getUTCMonth() === 2 && r.time.getUTCDate() === 15));

const zip2 = new File([readFileSync(join(IMPORT, man.zipExtra))], man.zipExtra, { type: "application/zip" });
const multi = await ingestZipFiles([zipFile, zip2], { JSZip });
ok("multiple zips merge", multi.recs.length === zipResult.recs.length + 1, `${multi.recs.length} vs ${zipResult.recs.length}`);
ok("multi zip count", multi.zips === 2);

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nimport tests ok");
