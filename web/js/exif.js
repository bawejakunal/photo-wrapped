/** Parse JPEG/HEIC EXIF (header only) into the same record shape ingest.js uses. */
import { parse as parseExif } from "../vendor/exifr-lite.mjs";
import { rec, parseTime, num } from "./ingest.js";
import { naive, parseOffsetMinutes } from "./sun.js";
import { lensKind, lensLabel } from "./phone-lens.js";

export const EXIF_OPTS = {
  tiff: true,
  xmp: false,
  icc: false,
  iptc: false,
  jfif: false,
  ihdr: false,
  ifd0: true,
  ifd1: false,
  exif: true,
  gps: true,
  interop: false,
  makerNote: false,
  userComment: false,
  translateKeys: true,
  translateValues: false,
  reviveValues: false,
  mergeOutput: true,
  sanitize: true,
  silentErrors: true,
  chunked: true,
  firstChunkSize: 65536,
  chunkSize: 65536,
  chunkLimit: 16, // ≤ 1 MB — covers HEIC/ProRAW headers without decoding pixels
};

function asString(v) {
  if (v == null) return null;
  if (typeof v === "string") {
    const s = v.replace(/\0/g, "").trim();
    return s || null;
  }
  if (v instanceof Date && !Number.isNaN(+v)) {
    const p = (n) => String(n).padStart(2, "0");
    return `${v.getFullYear()}:${p(v.getMonth() + 1)}:${p(v.getDate())} ${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`;
  }
  return String(v);
}

function asNum(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (Array.isArray(v) && v.length) return asNum(v[0]);
  return num(v);
}

function dmsToDeg(v, ref) {
  if (v == null) return null;
  let deg;
  if (typeof v === "number" && Number.isFinite(v)) deg = v;
  else if (Array.isArray(v) && v.length >= 3) {
    deg = Number(v[0]) + Number(v[1]) / 60 + Number(v[2]) / 3600;
  } else {
    deg = asNum(v);
  }
  if (deg == null || Number.isNaN(deg)) return null;
  const r = String(ref || "").toUpperCase();
  if ((r.startsWith("S") || r.startsWith("W")) && deg > 0) deg = -deg;
  return deg;
}

function gpsFrom(exif) {
  if (!exif) return { lat: null, lon: null };
  if (typeof exif.latitude === "number" && typeof exif.longitude === "number" &&
      Number.isFinite(exif.latitude) && Number.isFinite(exif.longitude)) {
    return { lat: exif.latitude, lon: exif.longitude };
  }
  const lat = dmsToDeg(exif.GPSLatitude, exif.GPSLatitudeRef);
  const lon = dmsToDeg(exif.GPSLongitude, exif.GPSLongitudeRef);
  return { lat, lon };
}

function timeFromExif(exif) {
  const raw = asString(exif?.DateTimeOriginal) || asString(exif?.CreateDate) || asString(exif?.ModifyDate);
  return parseTime(raw);
}

function timeFromLastModified(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return null;
  const d = new Date(Number(ms));
  if (Number.isNaN(+d)) return null;
  return naive(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
}

function offsetFromExif(exif) {
  const raw = asString(exif?.OffsetTimeOriginal) || asString(exif?.OffsetTimeDigitized) || asString(exif?.OffsetTime);
  if (!raw) return null;
  return parseOffsetMinutes(raw) != null ? raw.trim() : null;
}

/** Map one exifr output object (+ optional File lastModified) to a stats record. */
export function recFromExif(exif, extras = {}) {
  const exifTime = timeFromExif(exif);
  const t = exifTime || timeFromLastModified(extras.lastModified);
  if (!t) return null;
  const dateSource = exifTime ? "exif" : "file";
  const make = asString(exif?.Make);
  const model = asString(exif?.Model) || asString(exif?.UniqueCameraModel);
  const lensModel = asString(exif?.LensModel) || asString(exif?.Lens) || asString(exif?.LensID);
  const focal = asNum(exif?.FocalLength);
  const focal35 = asNum(exif?.FocalLengthIn35mmFormat);
  const kind = lensKind({ lens: lensModel, focal, focal35, model });
  const { lat, lon } = gpsFrom(exif);
  const r = rec(t, model, lensLabel(kind) || lensModel, focal, false, false, 0, lat, lon);
  r.make = make;
  r.lensModel = lensModel;
  r.lensKind = kind;
  r.focal35 = focal35;
  r.dateSource = dateSource;
  r.tzOffset = offsetFromExif(exif);
  return r;
}

export async function parsePhotoBytes(input, extras = {}) {
  let exif;
  try {
    exif = await parseExif(input, EXIF_OPTS);
  } catch {
    exif = null;
  }
  return recFromExif(exif || {}, extras);
}

export async function parsePhotoFile(file) {
  return parsePhotoBytes(file, { lastModified: file.lastModified });
}
