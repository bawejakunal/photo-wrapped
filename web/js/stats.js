/** Turn a list of photo records into the stats.json the cards render.
 * Port of src/photo_wrapped/stats.py
 */
import { kind } from "./devices.js";
import { SF, isGoldenHour, naive, naiveParts } from "./sun.js";
import { pyRound } from "./round.js";

export const SCHEMA = 1;
export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
export const WEEKDAYS = [
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
];

export const FOCAL_BUCKETS = [
  ["≤24", 0, 24, "ultra-wide"],
  ["25–35", 25, 35, "wide"],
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
  // JS getUTCDay: 0=Sun … Python weekday: 0=Mon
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

const PLACES_MIN_GPS = 8;
const PLACE_CELL = 0.15; // ~16 km

/** Hide weak phone-photo cards when the selection is a few dozen files, not a year. */
export const PHOTO_GATES = {
  streakMinDays: 3,
  streakMinActiveDays: 4,
  yoyMinPrev: 8,
  yoyMinCur: 15,
  placesMinGps: PLACES_MIN_GPS,
  placesMinShare: 0.1,
};

export function photoCardFlags(stats) {
  const photos = stats?.meta?.source?.kind === "photos" || stats?.meta?.hide_keep === true;
  if (!photos) {
    return { streak: true, yoy: true, places: false, keep: true };
  }
  return {
    streak: !stats.meta?.hide_streak,
    yoy: Boolean(stats.yoy?.prev) && !stats.meta?.hide_yoy,
    places: Boolean(stats.places) && !stats.meta?.hide_places,
    keep: false,
  };
}

function placesFrom(rs) {
  const gps = rs.filter((r) => r.lat != null && r.lon != null);
  if (gps.length < PLACES_MIN_GPS) return null;
  const cells = new Map();
  for (const r of gps) {
    const la = Math.round(r.lat / PLACE_CELL) * PLACE_CELL;
    const lo = Math.round(r.lon / PLACE_CELL) * PLACE_CELL;
    bump(cells, `${la.toFixed(2)},${lo.toFixed(2)}`);
  }
  const top = [...cells.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([cell, count]) => ({ cell, count, share: pyRound(count / gps.length, 4) }));
  return {
    gps_photos: gps.length,
    share: pyRound(gps.length / rs.length, 4),
    clusters: cells.size,
    top,
  };
}

export function yearSummary(recs, year) {
  const rs = recs.filter((r) => r.time.getUTCFullYear() === year);
  if (!rs.length) return null;
  const total = rs.length;
  const kinds = new Map();
  for (const r of rs) bump(kinds, kind(r.body));
  const cam = kinds.get("camera") || 0;
  const bodies = new Map();
  for (const r of rs) bump(bodies, r.body || "Unknown");
  const rejected = rs.filter((r) => r.rejected).length;
  const picked = rs.filter((r) => r.picked).length;
  const rated = rs.filter((r) => r.rating && r.rating > 0).length;
  const culled = Boolean(rejected || picked || rated);
  const months = Array(12).fill(0);
  for (const r of rs) months[r.time.getUTCMonth()] += 1;
  const days = new Set(rs.map((r) => isoDate(r.time)));
  const topBody = top(bodies, total, 1)[0];
  return {
    year,
    total,
    camera_total: cam,
    phone_total: kinds.get("phone") || 0,
    glasses_total: kinds.get("glasses") || 0,
    phone_only: cam === 0,
    top_body: topBody,
    keep_rate: culled ? pyRound((total - rejected) / total, 4) : null,
    active_days: days.size,
    busiest_month: MONTHS[months.indexOf(Math.max(...months))],
    months,
  };
}

export function compute(recs, year, prevYear = null, opts = {}) {
  const lat = opts.lat ?? SF[0];
  const lon = opts.lon ?? SF[1];
  const label = opts.label ?? "real";
  const source = opts.source ?? {};
  const photos = source.kind === "photos";
  const location = opts.location ?? "San Francisco";
  const owner = opts.owner ?? "";
  prevYear = prevYear != null ? prevYear : year - 1;
  const rs = recs.filter((r) => r.time.getUTCFullYear() === year);
  const cur = yearSummary(recs, year);
  const prev = yearSummary(recs, prevYear);
  const generated = opts.generated ?? new Date().toISOString().replace(/\.\d{3}Z$/, "+00:00");
  const out = {
    schema: SCHEMA,
    meta: {
      year,
      prev_year: prevYear,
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

  const total = cur.total;
  const months = cur.months;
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
  const lenses = new Map();
  for (const r of rs) if (r.lens) bump(lenses, r.lens);
  const lensN = [...lenses.values()].reduce((a, b) => a + b, 0);

  const focalRs = [];
  for (const r of rs) {
    const mm = r.focal35 ?? r.focal;
    if (!mm) continue;
    if (photos || ["camera", "unknown"].includes(kind(r.body))) {
      focalRs.push(pyRound(mm, 0));
    }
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
    const style = FOCAL_BUCKETS.find(([, lo, hi]) => fav >= lo && fav <= hi)[3];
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
      g = isGoldenHour(r.time, r.lat, r.lon);
    } else if (photos) {
      clockUsed += 1;
      g = isClockGoldenHour(hour);
    } else {
      g = isGoldenHour(r.time, lat, lon);
    }
    if (g == null) continue;
    gTotal += 1;
    gHit += g ? 1 : 0;
  }
  let goldenMethod;
  if (photos) {
    if (gpsUsed && clockUsed) {
      goldenMethod = "Sun position when GPS is present; otherwise 6–8am and 5–7pm by the camera clock (sunrise/sunset unknown).";
    } else if (gpsUsed) {
      goldenMethod = "Per-photo GPS sun times; golden hour = 60 min after sunrise / before sunset.";
    } else {
      goldenMethod = "Clock time (6–8am and 5–7pm); no GPS, so sunrise/sunset were not computed. Phone pickers often strip location.";
    }
  } else {
    goldenMethod = (gpsUsed ? "per-photo GPS where present, else " : "") +
      `${location} sun times; golden hour = 60 min after sunrise / before sunset`;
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
  const bodies = new Map();
  for (const r of rs) bump(bodies, r.body || "Unknown");

  Object.assign(out, {
    total,
    active_days: cur.active_days,
    phone_only: cur.phone_only,
    kinds: kindsOut,
    months,
    busiest_month: { name: MONTHS[bm], index: bm, count: months[bm], share: pyRound(months[bm] / total, 4) },
    busiest_day: { date: bd, weekday: WEEKDAYS[pyWeekday(bdDate)], count: bdn },
    keep: {
      kept: total - rejected,
      rejected,
      picked,
      rate: cur.keep_rate,
    },
    top_bodies: top(bodies, total, 3),
    top_lenses: lensN ? top(lenses, lensN, 3) : [],
    lens_coverage: pyRound(lensN / total, 4),
    focal,
    golden_hour: golden,
    streak: longestStreak(new Set(dayCounts.keys())),
    yoy: { cur, prev },
  });

  if (photos) {
    const fronts = rs.filter((r) => r.lensKind === "front" || r.lens === "front camera").length;
    out.selfies = { count: fronts, share: pyRound(fronts / total, 4), of: total };
    out.time_of_day = {
      golden_hour: golden,
      night_owl: { count: night, share: pyRound(night / total, 4), of: total },
    };
    const places = placesFrom(rs);
    if (places) out.places = places;
    out.meta.noun = "photos";
    out.meta.hide_keep = true;
    const G = PHOTO_GATES;
    out.meta.hide_streak = !out.streak || out.streak.days < G.streakMinDays || out.active_days < G.streakMinActiveDays;
    out.meta.hide_yoy = !prev || prev.total < G.yoyMinPrev || cur.total < G.yoyMinCur;
    out.meta.hide_places = !places || places.gps_photos < G.placesMinGps || places.share < G.placesMinShare;
    const fileDates = rs.filter((r) => r.dateSource === "file").length;
    if (fileDates) {
      out.meta.notes.push(
        `Timestamps for ${fileDates.toLocaleString("en-US")} photo${fileDates === 1 ? "" : "s"} came from the file date (less reliable than EXIF DateTimeOriginal).`,
      );
    }
    if (!gpsUsed) {
      out.meta.notes.push("No GPS in this selection — Places is hidden. iOS and Android pickers often strip location.");
    }
    if (out.meta.hide_yoy) {
      out.meta.notes.push(
        prev
          ? `Year-over-year is hidden — too few photos to compare (${prev.total.toLocaleString("en-US")} in ${prevYear}, ${cur.total.toLocaleString("en-US")} in ${year}).`
          : `Year-over-year is hidden unless the selection also includes ${prevYear}.`,
      );
    }
    if (out.meta.hide_streak) {
      out.meta.notes.push("The streak card is hidden — this selection doesn’t cover enough days.");
    }
  }

  const P = out.provenance;
  for (const k of ["total", "months", "busiest_month", "busiest_day", "keep", "top_bodies", "top_lenses",
    "focal", "golden_hour", "streak", "yoy"]) {
    P[k] = label;
  }
  if (cur.keep_rate == null && !photos) {
    out.meta.notes.push("No reject/pick/rating flags found for this year; keep rate unavailable.");
  }
  if (!lensN) {
    out.meta.notes.push("No lens metadata for this year.");
  }
  return out;
}
