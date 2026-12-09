/** Turn a list of photo records into the stats object the cards render (single-year wrapped). */
import { kind } from "./devices.js";
import { SF, isGoldenHour, naive, naiveParts } from "./sun.js";
import { pyRound } from "./round.js";
import { lookupPlace } from "./places.js";

export const SCHEMA = 2;
export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
export const WEEKDAYS = [
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
];

export const FOCAL_BUCKETS = [
  ["≤20", 0, 20, "ultra-wide"],
  ["21–35", 21, 35, "wide"],
  ["36–50", 36, 50, "standard"],
  ["51–85", 51, 85, "portrait"],
  ["86–135", 86, 135, "short tele"],
  ["136+", 136, 10000, "telephoto"],
];

function isoDate(t) {
  const p = naiveParts(t);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

function pyWeekday(t) {
  return (t.getUTCDay() + 6) % 7;
}

function nextIso(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function top(counter, total, n = 3) {
  const items = [...counter.entries()].sort((a, b) => b[1] - a[1]);
  return items.slice(0, n).map(([name, count]) => ({
    name, count, share: total ? pyRound(count / total, 4) : 0,
  }));
}

function longestStreak(days) {
  const sorted = [...days].sort();
  let best = [0, null, null];
  let runStart = null;
  let prev = null;
  let run = 0;
  for (const d of sorted) {
    if (prev != null && d === nextIso(prev)) run += 1;
    else { run = 1; runStart = d; }
    if (run > best[0]) best = [run, runStart, d];
    prev = d;
  }
  if (!best[0]) return null;
  return { days: best[0], start: best[1], end: best[2] };
}

function bump(map, key, n = 1) {
  map.set(key, (map.get(key) || 0) + n);
}

/** Clock-time stand-in when a phone photo has no GPS (sunrise/sunset unknown). */
export function isClockGoldenHour(hour) {
  return (hour >= 6 && hour < 8) || (hour >= 17 && hour < 19);
}

export function isNightOwlHour(hour) {
  return hour >= 22 || hour < 5;
}

const PLACES_MIN_GPS = 3;
const PLACE_GRID = 0.1; // ~11 km pre-bucketing before city lookup

/** Hide weak phone-photo cards when the selection is a few dozen files, not a year. */
export const PHOTO_GATES = {
  streakMinDays: 3,
  streakMinActiveDays: 4,
  placesMinGps: 8,
  placesMinShare: 0.1,
};

export function photoCardFlags(stats) {
  const photos = stats?.meta?.source?.kind === "photos" || stats?.meta?.hide_keep === true;
  if (!photos) {
    return { streak: true, yoy: false, places: false, keep: true };
  }
  return {
    streak: !stats.meta?.hide_streak,
    yoy: false,
    places: Boolean(stats.places) && !stats.meta?.hide_places,
    keep: false,
  };
}

function placesFrom(rs) {
  const gps = rs.filter((r) => r.lat != null && r.lon != null);
  if (gps.length < PLACES_MIN_GPS) return null;

  // Group into coarse ~11 km cells first so thousands of photos only do a few city lookups.
  const cells = new Map();
  for (const r of gps) {
    const key = `${Math.round(r.lat / PLACE_GRID)},${Math.round(r.lon / PLACE_GRID)}`;
    let c = cells.get(key);
    if (!c) { c = { latSum: 0, lonSum: 0, count: 0 }; cells.set(key, c); }
    c.latSum += r.lat;
    c.lonSum += r.lon;
    c.count += 1;
  }

  // Resolve each cell centroid to a City, State, Country name and merge duplicates.
  const byPlace = new Map();
  for (const c of cells.values()) {
    const place = lookupPlace(c.latSum / c.count, c.lonSum / c.count);
    const full = place ? place.full : "Remote location";
    const city = place ? place.name : "Remote location";
    const region = place ? (place.state ? `${place.state}, ${place.country}` : place.country) : "";
    let entry = byPlace.get(full);
    if (!entry) {
      entry = { name: full, city, region, count: 0 };
      byPlace.set(full, entry);
    }
    entry.count += c.count;
  }

  const ranked = [...byPlace.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 4)
    .map((p) => ({ ...p, share: pyRound(p.count / gps.length, 4) }));

  return {
    gps_photos: gps.length,
    share: pyRound(gps.length / rs.length, 4),
    locations: byPlace.size,
    top: ranked,
  };
}

export function compute(recs, year, opts = {}) {
  const lat = opts.lat ?? SF[0];
  const lon = opts.lon ?? SF[1];
  const tz = opts.tz ?? null;
  const label = opts.label ?? "real";
  const source = opts.source ?? {};
  const photos = source.kind === "photos";
  const location = opts.location ?? "San Francisco";
  const owner = opts.owner ?? "";
  const rs = recs.filter((r) => r.time.getUTCFullYear() === year);
  const generated = opts.generated ?? new Date().toISOString().replace(/\.\d{3}Z$/, "+00:00");
  const out = {
    schema: SCHEMA,
    meta: {
      year,
      label,
      owner,
      location,
      generated,
      source,
      notes: [],
    },
    provenance: {},
  };
  if (!rs.length) {
    out.empty = true;
    out.meta.notes.push(`No photos found in ${year}.`);
    return out;
  }

  const total = rs.length;
  const months = Array(12).fill(0);
  for (const r of rs) months[r.time.getUTCMonth()] += 1;
  const bm = months.reduce((best, v, i) => (v > months[best] ? i : best), 0);

  const dayCounts = new Map();
  for (const r of rs) bump(dayCounts, isoDate(r.time));
  let bd = null, bdn = -1;
  for (const [d, n] of dayCounts) {
    if (n > bdn || (n === bdn && d < bd)) { bd = d; bdn = n; }
  }
  const bdDate = naive(+bd.slice(0, 4), +bd.slice(5, 7), +bd.slice(8, 10));

  const rejected = rs.filter((r) => r.rejected).length;
  const picked = rs.filter((r) => r.picked).length;
  const rated = rs.filter((r) => r.rating && r.rating > 0).length;
  const culled = Boolean(rejected || picked || rated);
  const keepRate = culled ? pyRound((total - rejected) / total, 4) : null;

  const lenses = new Map();
  for (const r of rs) if (r.lens) bump(lenses, r.lens);
  const lensN = [...lenses.values()].reduce((a, b) => a + b, 0);

  const focalRs = [];
  for (const r of rs) {
    const k = kind(r.body);
    let mm = null;
    if (photos) {
      if (r.focal35 != null) mm = r.focal35;
      else if (k === "camera" || k === "unknown") mm = r.focal;
    } else if (k === "camera" || k === "unknown") {
      mm = r.focal;
    }
    if (mm == null || mm < 1 || mm > 2000) continue;
    focalRs.push(pyRound(mm, 0));
  }
  let focal = null;
  if (focalRs.length) {
    const fc = new Map();
    for (const mm of focalRs) bump(fc, mm);
    const [fav, favn] = [...fc.entries()].sort((a, b) => b[1] - a[1])[0];
    const buckets = FOCAL_BUCKETS.map(([lbl, lo, hi, name]) => {
      let c = 0;
      for (const [k, v] of fc) if (k >= lo && k <= hi) c += v;
      return { label: lbl, name, count: c, share: pyRound(c / focalRs.length, 4) };
    });
    const topBucket = buckets.reduce((a, b) => (b.count > a.count ? b : a));
    const style = FOCAL_BUCKETS.find(([, lo, hi]) => fav >= lo && fav <= hi)?.[3] ?? "telephoto";
    focal = {
      favorite_mm: fav,
      favorite_count: favn,
      favorite_share: pyRound(favn / focalRs.length, 4),
      style,
      with_data: focalRs.length,
      buckets,
      top_bucket: topBucket.label,
    };
  }

  let gTotal = 0, gHit = 0, gpsUsed = 0, clockUsed = 0, night = 0;
  for (const r of rs) {
    const hour = r.time.getUTCHours();
    if (isNightOwlHour(hour)) night += 1;
    const hasGps = r.lat != null && r.lon != null;
    let g;
    if (hasGps) {
      gpsUsed += 1;
      g = isGoldenHour(r.time, r.lat, r.lon, 60, r.tzOffset || null);
    } else if (photos) {
      clockUsed += 1;
      g = isClockGoldenHour(hour);
    } else {
      g = isGoldenHour(r.time, lat, lon, 60, tz);
    }
    if (g == null) continue;
    gTotal += 1;
    gHit += g ? 1 : 0;
  }
  let goldenMethod;
  if (photos) {
    if (gpsUsed && clockUsed) {
      goldenMethod = "GPS sun times when present; else 6–8am / 5–7pm clock time.";
    } else if (gpsUsed) {
      goldenMethod = "Per-photo GPS sun times (60 min after sunrise / before sunset).";
    } else {
      goldenMethod = "Clock time (6–8am / 5–7pm) — no GPS in selection.";
    }
  } else {
    goldenMethod = (gpsUsed ? "Per-photo GPS where present, else " : "") +
      `${location} sun times`;
  }
  const golden = {
    share: gTotal ? pyRound(gHit / gTotal, 4) : null,
    count: gHit,
    of: gTotal,
    method: goldenMethod,
    gps_photos: gpsUsed,
    clock_photos: photos ? clockUsed : undefined,
  };

  const kinds = new Map();
  for (const r of rs) bump(kinds, kind(r.body));
  const kindsOut = {};
  for (const k of ["camera", "phone", "glasses", "unknown"]) {
    if (kinds.get(k)) kindsOut[k] = kinds.get(k);
  }
  const cam = kinds.get("camera") || 0;
  const bodies = new Map();
  const camBodies = new Map();
  for (const r of rs) {
    const b = r.body || "Unknown";
    bump(bodies, b);
    if (kind(r.body) === "camera") bump(camBodies, b);
  }

  Object.assign(out, {
    total,
    active_days: dayCounts.size,
    phone_only: cam === 0,
    kinds: kindsOut,
    months,
    busiest_month: { name: MONTHS[bm], index: bm, count: months[bm], share: pyRound(months[bm] / total, 4) },
    busiest_day: { date: bd, weekday: WEEKDAYS[pyWeekday(bdDate)], count: bdn },
    keep: {
      kept: total - rejected,
      rejected,
      picked,
      rate: keepRate,
    },
    top_bodies: top(bodies, total, 3),
    top_camera_body: cam ? top(camBodies, cam, 1)[0] : null,
    top_lenses: lensN ? top(lenses, lensN, 3) : [],
    lens_coverage: pyRound(lensN / total, 4),
    focal,
    golden_hour: golden,
    streak: longestStreak(new Set(dayCounts.keys())),
  });

  const places = placesFrom(rs);
  if (places) out.places = places;

  if (photos) {
    const fronts = rs.filter((r) => r.lensKind === "front" || r.lens === "front camera").length;
    out.selfies = { count: fronts, share: pyRound(fronts / total, 4), of: total };
    out.time_of_day = {
      golden_hour: golden,
      night_owl: { count: night, share: pyRound(night / total, 4), of: total },
    };
    out.meta.noun = "photos";
    out.meta.hide_keep = true;
    const G = PHOTO_GATES;
    out.meta.hide_streak = !out.streak || out.streak.days < G.streakMinDays || out.active_days < G.streakMinActiveDays;
    out.meta.hide_places = !places || places.gps_photos < G.placesMinGps || places.share < G.placesMinShare;
    const fileDates = rs.filter((r) => r.dateSource === "file").length;
    if (fileDates) {
      out.meta.notes.push(
        `Timestamps for ${fileDates.toLocaleString("en-US")} photo${fileDates === 1 ? "" : "s"} came from the file date.`,
      );
    }
    if (!gpsUsed) {
      out.meta.notes.push("No GPS in this selection — Locations is hidden. iOS and Android pickers often strip location.");
    }
    if (out.meta.hide_streak) {
      out.meta.notes.push("The streak card is hidden — this selection doesn’t cover enough days.");
    }
  }

  const P = out.provenance;
  for (const k of ["total", "months", "busiest_month", "busiest_day", "keep", "top_bodies", "top_lenses",
    "focal", "golden_hour", "streak"]) {
    P[k] = label;
  }
  if (out.places) P.places = label;
  if (keepRate == null && !photos) {
    out.meta.notes.push("No reject/pick/rating flags found for this year; keep rate unavailable.");
  }
  if (!lensN) {
    out.meta.notes.push("No lens metadata for this year.");
  }
  return out;
}
