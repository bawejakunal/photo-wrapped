#!/usr/bin/env node
/** Compare in-browser stats (JS port) with Python ingest on fixtures/sample.lrcat and sample.csv. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import { CatalogError, readLrcatBuffer, readCsvText } from "../../web/js/ingest.js";
import { compute } from "../../web/js/stats.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "../..");
const require = createRequire(import.meta.url);
const initSqlJs = require(join(ROOT, "web/vendor/sql-wasm.js"));
const loadSql = typeof initSqlJs === "function" ? initSqlJs : initSqlJs.default;

function stripVolatile(d) {
  const copy = JSON.parse(JSON.stringify(d));
  if (copy.meta) delete copy.meta.generated;
  return copy;
}

function pythonStats(path, year, prevYear, extra = {}) {
  const py = `
import json, sys
from photo_wrapped import ingest, stats
recs = ingest.read_any(sys.argv[1])
extra = json.loads(sys.argv[4])
d = stats.compute(recs, int(sys.argv[2]), int(sys.argv[3]), label="fixture",
                  source={"type": sys.argv[1].rsplit(".",1)[-1], "file": sys.argv[1].split("/")[-1]},
                  **extra)
d["meta"].pop("generated", None)
print(json.dumps(d))
`;
  const r = spawnSync(
    "uv",
    ["run", "--with-editable", ".", "python", "-c", py, path, String(year), String(prevYear), JSON.stringify(extra)],
    { cwd: ROOT, encoding: "utf8", env: { ...process.env, PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}` } },
  );
  if (r.status !== 0) {
    throw new Error(`python stats failed:\n${r.stderr || r.stdout}`);
  }
  return JSON.parse(r.stdout);
}

function deepEqual(a, b, path = "") {
  const diffs = [];
  if (Object.is(a, b)) return diffs;
  if (typeof a !== typeof b) {
    diffs.push(`${path}: type ${typeof a} vs ${typeof b} (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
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

const lrcatBytes = readFileSync(join(ROOT, "fixtures/sample.lrcat"));
const csvText = readFileSync(join(ROOT, "fixtures/sample.csv"), "utf8");
const lrcatRecs = readLrcatBuffer(SQL, lrcatBytes);
const csvRecs = readCsvText(csvText);

if (lrcatRecs.length !== csvRecs.length) {
  throw new Error(`record count lrcat ${lrcatRecs.length} vs csv ${csvRecs.length}`);
}

const cases = [
  { src: "lrcat", recs: lrcatRecs, file: "fixtures/sample.lrcat", year: 2026, prev: 2025 },
  { src: "csv", recs: csvRecs, file: "fixtures/sample.csv", year: 2026, prev: 2025 },
  { src: "lrcat-nyc", recs: lrcatRecs, file: "fixtures/sample.lrcat", year: 2026, prev: 2025,
    extra: { lat: 40.7128, lon: -74.006, location: "New York", tz: "America/New_York" } },
  { src: "lrcat-mumbai", recs: lrcatRecs, file: "fixtures/sample.lrcat", year: 2026, prev: 2025,
    extra: { lat: 19.076, lon: 72.8777, location: "Mumbai", tz: "Asia/Kolkata" } },
  { src: "lrcat-phone", recs: lrcatRecs, file: "fixtures/sample.lrcat", year: 2025, prev: 2024 },
  { src: "csv-phone", recs: csvRecs, file: "fixtures/sample.csv", year: 2025, prev: 2024 },
  { src: "lrcat-empty", recs: lrcatRecs, file: "fixtures/sample.lrcat", year: 2019, prev: 2018 },
];

let failed = 0;
for (const c of cases) {
  const extra = c.extra || {};
  const js = stripVolatile(compute(c.recs, c.year, c.prev, {
    label: "fixture",
    location: extra.location ?? "San Francisco",
    lat: extra.lat,
    lon: extra.lon,
    tz: extra.tz,
    source: { type: c.file.split(".").pop(), file: c.file.split("/").pop() },
  }));
  const py = pythonStats(c.file, c.year, c.prev, extra);
  const diffs = deepEqual(js, py);
  if (diffs.length) {
    failed += 1;
    console.error(`FAIL ${c.src} ${c.year}:`);
    for (const d of diffs.slice(0, 40)) console.error("  " + d);
    if (diffs.length > 40) console.error(`  … ${diffs.length - 40} more`);
  } else {
    console.log(`ok   ${c.src} ${c.year} (${c.recs.length} recs)`);
  }
}

// planted truths (same as tests/test_ingest.py)
const s = compute(lrcatRecs, 2026, 2025, { label: "fixture" });
const checks = [
  ["busiest day", s.busiest_day.date === "2026-02-14" && s.busiest_day.count === 61],
  ["busiest month", s.busiest_month.name === "February"],
  ["streak", s.streak.days === 8 && s.streak.start === "2026-05-02" && s.streak.end === "2026-05-09"],
  ["top body", s.top_bodies[0].name === "Canon EOS 6D Mark II"],
  ["top lens", s.top_lenses[0].name === "EF24-105mm f/4L IS USM"],
  ["focal", s.focal.favorite_mm === 50],
  ["keep", s.keep.rate > 0.3 && s.keep.rate < 0.5 && s.keep.picked > 0],
  ["not phone-only", s.phone_only === false],
];
const phone = compute(lrcatRecs, 2025, 2024, { label: "fixture" });
checks.push(["phone-only", phone.phone_only && phone.top_lenses.length === 0 && phone.focal == null]);
checks.push(["phone keep none", phone.keep.rate == null && phone.yoy.prev == null]);

for (const [name, ok] of checks) {
  if (!ok) { failed += 1; console.error(`FAIL planted: ${name}`); }
  else console.log(`ok   planted ${name}`);
}

// virtual copies + videos dropped: sample.lrcat has 2 decoy Adobe_images rows
if (lrcatRecs.length !== 812) {
  failed += 1;
  console.error(`FAIL lrcat record count ${lrcatRecs.length} (expected 812)`);
} else console.log("ok   lrcat drops virtual copies and videos (812 recs)");

const webLrcat = readLrcatBuffer(SQL, readFileSync(join(ROOT, "web/fixtures/sample.lrcat")));
const webCsv = readCsvText(readFileSync(join(ROOT, "web/fixtures/sample.csv"), "utf8"));
const webJs = stripVolatile(compute(webLrcat, 2026, 2025, { label: "fixture" }));
const rootJs = stripVolatile(compute(lrcatRecs, 2026, 2025, { label: "fixture" }));
if (deepEqual(webJs, rootJs).length || webCsv.length !== csvRecs.length) {
  failed += 1;
  console.error("FAIL web/fixtures copy does not match fixtures/");
} else console.log("ok   web/fixtures matches fixtures/");

try {
  const dummy = new SQL.Database();
  dummy.run("create table foo(id int)");
  readLrcatBuffer(SQL, dummy.export());
  failed += 1;
  console.error("FAIL expected not-lightroom error");
} catch (e) {
  if (e instanceof CatalogError && e.code === "not-lightroom") console.log("ok   non-Lightroom sqlite rejected");
  else { failed += 1; console.error("FAIL not-lightroom", e); }
}

if (failed) {
  console.error(`\n${failed} failure(s)`);
  process.exit(1);
}
console.log("\nall JS stats match Python on fixtures");
