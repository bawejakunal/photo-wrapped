/** Approximate sunrise/sunset (NOAA / Meeus 'sunrise equation'), good to ~1-2 minutes.
 * Port of src/photo_wrapped/sun.py — camera clocks are assumed local civil time.
 */
import { pyMod, pyRound } from "./round.js";

export const SF = [37.7749, -122.4194, "America/Los_Angeles"];
const J2000 = 730120; // date(2000, 1, 1).toordinal()

export function toOrdinal(y, m, d) {
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000) + 719163;
}

/** Naive civil datetime stored as a Date whose UTC fields are the civil components. */
export function naive(y, mo, d, h = 0, mi = 0, s = 0, ms = 0) {
  return new Date(Date.UTC(y, mo - 1, d, h, mi, s, ms));
}

export function naiveParts(t) {
  return {
    year: t.getUTCFullYear(),
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    hour: t.getUTCHours(),
    minute: t.getUTCMinutes(),
    second: t.getUTCSeconds(),
    ms: t.getUTCMilliseconds(),
  };
}

const ianaCache = new Map();
const OFFSET_RE = /^([+-])(\d{2}):?(\d{2})$/;

export function parseOffsetMinutes(raw) {
  if (!raw) return null;
  const s = String(raw).trim().toUpperCase();
  if (s === "Z" || s === "UTC") return 0;
  const m = s.match(OFFSET_RE);
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  const hh = Number(m[2]);
  const mm = Number(m[3]);
  if (hh > 14 || mm >= 60) return null;
  return sign * (hh * 60 + mm);
}

function getIanaFormatter(name) {
  if (ianaCache.has(name)) return ianaCache.get(name);
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: name,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    ianaCache.set(name, fmt);
    return fmt;
  } catch {
    ianaCache.set(name, null);
    return null;
  }
}

function tzFor(lat, lon) {
  if (lat >= 32.0 && lat <= 49.5 && lon >= -125.0 && lon <= -114.0) {
    return { kind: "iana", name: "America/Los_Angeles" };
  }
  return { kind: "fixed", hours: pyRound(lon / 15.0, 0) };
}

function resolveTz(tz, lat, lon) {
  if (tz == null || tz === "") return tzFor(lat, lon);
  if (typeof tz === "object" && tz.kind) return tz;
  const mins = parseOffsetMinutes(tz);
  if (mins != null) return { kind: "offset", minutes: mins };
  if (typeof tz === "string" && getIanaFormatter(tz)) return { kind: "iana", name: tz };
  return tzFor(lat, lon);
}

function utcToZonedNaive(utcMs, tz) {
  if (tz.kind === "fixed") {
    const localMs = utcMs + tz.hours * 3600000;
    return new Date(localMs); // interpret the shifted instant's UTC fields as civil time
  }
  if (tz.kind === "offset") {
    return new Date(utcMs + tz.minutes * 60000);
  }
  const d = new Date(utcMs);
  const fmt = getIanaFormatter(tz.name);
  const p = {};
  for (const part of fmt.formatToParts(d)) {
    if (part.type !== "literal") p[part.type] = part.value;
  }
  let hour = Number(p.hour);
  if (hour === 24) hour = 0;
  const ms = ((utcMs % 1000) + 1000) % 1000;
  return naive(+p.year, +p.month, +p.day, hour, +p.minute, +p.second, ms);
}

export function sunTimes(d, lat, lon, tz = null) {
  tz = resolveTz(tz, lat, lon);
  const n = toOrdinal(d.year, d.month, d.day) - J2000 + 0.0008;
  const jstar = n - lon / 360.0;
  const m = (pyMod(357.5291 + 0.98560028 * jstar, 360) * Math.PI) / 180;
  const c = 1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m);
  const lam = (pyMod((m * 180) / Math.PI + c + 180 + 102.9372, 360) * Math.PI) / 180;
  const jtransit = jstar + 0.0053 * Math.sin(m) - 0.0069 * Math.sin(2 * lam);
  const decl = Math.asin(Math.sin(lam) * Math.sin((23.4397 * Math.PI) / 180));
  const phi = (lat * Math.PI) / 180;
  const cosw = (Math.sin((-0.833 * Math.PI) / 180) - Math.sin(phi) * Math.sin(decl)) /
    (Math.cos(phi) * Math.cos(decl));
  if (cosw <= -1 || cosw >= 1) return null;
  const w0 = (Math.acos(cosw) * 180) / Math.PI;
  const epochMs = Date.UTC(2000, 0, 1, 12, 0, 0, 0);

  const conv = (j) => utcToZonedNaive(epochMs + j * 86400000, tz);
  return [conv(jtransit - w0 / 360.0), conv(jtransit + w0 / 360.0)];
}

export function isGoldenHour(t, lat = SF[0], lon = SF[1], windowMin = 60, tz = null) {
  const p = naiveParts(t);
  const st = sunTimes({ year: p.year, month: p.month, day: p.day }, lat, lon, tz);
  if (!st) return null;
  const [rise, sset] = st;
  const w = windowMin * 60 * 1000;
  const ms = t.getTime();
  return (rise.getTime() <= ms && ms <= rise.getTime() + w) ||
    (sset.getTime() - w <= ms && ms <= sset.getTime());
}
