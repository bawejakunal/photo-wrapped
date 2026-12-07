/** Google Takeout supplemental-metadata JSON → date/GPS when EXIF is missing. */
import { rec } from "./ingest.js";
import { naive } from "./sun.js";

export function isSidecarName(path) {
  const n = String(path || "").replace(/\\/g, "/").toLowerCase();
  return n.endsWith(".json") && !n.endsWith("/metadata.json") && !n.includes("/print-subscriptions");
}

export function sidecarKeys(imagePath) {
  const p = String(imagePath || "").replace(/\\/g, "/");
  const lower = p.toLowerCase();
  const noExt = p.replace(/\.[^./]+$/, "");
  return [
    p + ".json",
    p + ".supplemental-metadata.json",
    noExt + ".json",
    lower + ".json",
    lower + ".supplemental-metadata.json",
  ];
}

export function lookupSidecar(imagePath, map) {
  if (!map) return null;
  for (const k of sidecarKeys(imagePath)) {
    if (map.has(k)) return map.get(k);
    const low = k.toLowerCase();
    if (map.has(low)) return map.get(low);
  }
  const base = imagePath.replace(/\\/g, "/").split("/").pop();
  if (base && map.has(base + ".json")) return map.get(base + ".json");
  return null;
}

export function geoFromSidecar(json) {
  const g = json?.geoData || json?.geoDataExif;
  if (!g) return { lat: null, lon: null };
  const lat = Number(g.latitude);
  const lon = Number(g.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { lat: null, lon: null };
  if (lat === 0 && lon === 0) return { lat: null, lon: null };
  return { lat, lon };
}

export function timeFromSidecar(json) {
  const ts = json?.photoTakenTime?.timestamp ?? json?.creationTime?.timestamp;
  if (ts == null || ts === "") return null;
  const sec = Number(ts);
  if (!Number.isFinite(sec) || sec <= 0) return null;
  const d = new Date(sec * 1000);
  if (Number.isNaN(+d)) return null;
  return naive(
    d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(),
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(),
  );
}

/** Fill missing capture time / GPS from a Takeout sidecar. Does not override EXIF date. */
export function mergeSidecar(record, json) {
  if (!json) return record;
  const sideTime = timeFromSidecar(json);
  const geo = geoFromSidecar(json);
  let r = record;
  if (!r) {
    if (!sideTime) return null;
    r = rec(sideTime, null, null, null, false, false, 0, geo.lat, geo.lon);
    r.dateSource = "sidecar";
    if (geo.lat != null) r.gpsSource = "sidecar";
    return r;
  }
  if (r.dateSource !== "exif" && sideTime) {
    r.time = sideTime;
    r.dateSource = "sidecar";
  }
  if (r.lat == null && geo.lat != null) {
    r.lat = geo.lat;
    r.lon = geo.lon;
    r.gpsSource = "sidecar";
  }
  return r;
}

export function indexSidecars(entries) {
  const map = new Map();
  for (const [path, json] of entries) {
    if (!json) continue;
    const p = String(path).replace(/\\/g, "/");
    map.set(p, json);
    map.set(p.toLowerCase(), json);
  }
  return map;
}

/** Read Takeout JSON files from a FileList (folder picker / drop). */
export async function sidecarMapFromFiles(files) {
  const pairs = [];
  for (const f of files || []) {
    const path = f.webkitRelativePath || f.name || "";
    if (!isSidecarName(path)) continue;
    try {
      const json = JSON.parse(await f.text());
      if (json) pairs.push([path, json]);
    } catch {
      /* skip broken json */
    }
  }
  return indexSidecars(pairs);
}
