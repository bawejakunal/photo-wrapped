/** Read photo records from a Lightroom Classic catalog (.lrcat) or an exiftool CSV.
 * Port of src/photo_wrapped/ingest.py
 */
import { naive } from "./sun.js";

export class CatalogError extends Error {
  constructor(message, code = "parse") {
    super(message);
    this.name = "CatalogError";
    this.code = code;
  }
}

export function rec(time, body = null, lens = null, focal = null, rejected = false, picked = false, rating = 0, lat = null, lon = null) {
  return {
    time, body: body || null, lens: lens || null, focal,
    rejected: Boolean(rejected), picked: Boolean(picked), rating: Number.parseInt(rating || 0, 10),
    lat, lon,
  };
}

const TS = /(\d{4})[-:](\d{2})[-:](\d{2})[T ](\d{2}):(\d{2}):(\d{2})/;

export function parseTime(s) {
  if (!s) return null;
  const m = String(s).match(TS);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
  const t = naive(y, mo, d, h, mi, se);
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d ||
      t.getUTCHours() !== h || t.getUTCMinutes() !== mi || t.getUTCSeconds() !== se) {
    return null;
  }
  return t;
}

export function num(v) {
  if (v == null || v === "") return null;
  const m = String(v).match(/-?\d+(?:\.\d+)?/);
  return m ? Number.parseFloat(m[0]) : null;
}

function tableNames(db) {
  const out = new Set();
  const stmt = db.prepare("select name from sqlite_master where type='table'");
  try {
    while (stmt.step()) out.add(stmt.get()[0]);
  } finally {
    stmt.free();
  }
  return out;
}

function columnNames(db, table) {
  const out = new Set();
  const stmt = db.prepare(`pragma table_info(${table})`);
  try {
    while (stmt.step()) out.add(stmt.get()[1]);
  } finally {
    stmt.free();
  }
  return out;
}

export function rowsToLrcatRecs(rows) {
  const out = [];
  for (const r of rows) {
    const t = parseTime(r.t);
    if (t == null) continue;
    const pick = r.pick || 0;
    out.push(rec(t, r.body, r.lens, r.focal, pick < 0, pick > 0, r.rating || 0, r.lat ?? null, r.lon ?? null));
  }
  return out;
}

/** Read a Lightroom Classic catalog from an already-opened sql.js Database. */
export function readLrcatDb(db) {
  const tables = tableNames(db);
  const need = ["Adobe_images", "AgHarvestedExifMetadata", "AgInternedExifCameraModel", "AgInternedExifLens"];
  const missing = need.filter((t) => !tables.has(t));
  if (missing.length) {
    throw new CatalogError(
      `This doesn't look like a Lightroom Classic catalog; missing tables: ${missing.slice().sort().join(", ")}.`,
      "not-lightroom",
    );
  }
  const cols = columnNames(db, "AgHarvestedExifMetadata");
  const gps = cols.has("gpsLatitude") && cols.has("gpsLongitude")
    ? ", e.gpsLatitude as lat, e.gpsLongitude as lon"
    : ", null as lat, null as lon";
  const icols = columnNames(db, "Adobe_images");
  const where = ["i.captureTime is not null"];
  if (icols.has("copyName")) where.push("i.copyName is null");
  if (icols.has("fileFormat")) where.push("coalesce(i.fileFormat,'') != 'VIDEO'");
  const q = `
    select i.captureTime as t, i.rating as rating, i.pick as pick,
           m.value as body, l.value as lens, e.focalLength as focal ${gps}
    from Adobe_images i
    left join AgHarvestedExifMetadata e on e.image = i.id_local
    left join AgInternedExifCameraModel m on m.id_local = e.cameraModelRef
    left join AgInternedExifLens l on l.id_local = e.lensRef
    where ${where.join(" and ")}
  `;
  const rows = [];
  const stmt = db.prepare(q);
  try {
    while (stmt.step()) rows.push(stmt.getAsObject());
  } finally {
    stmt.free();
  }
  return rowsToLrcatRecs(rows);
}

export function readLrcatBuffer(SQL, bytes) {
  let db;
  try {
    db = new SQL.Database(bytes);
  } catch (e) {
    throw new CatalogError(
      "Couldn't open this file as SQLite. Lightroom Classic catalogs (.lrcat) are SQLite databases.",
      "not-lightroom",
    );
  }
  try {
    return readLrcatDb(db);
  } finally {
    db.close();
  }
}

function dms(v) {
  if (v == null || v === "") return null;
  const s = String(v);
  const m = s.match(/^\s*(\d+)\s*deg\s*(\d+)'\s*([\d.]+)"?\s*([NSEW])?/);
  if (m) {
    let val = Number(m[1]) + Number(m[2]) / 60 + Number(m[3]) / 3600;
    if (m[4] === "S" || m[4] === "W") val = -val;
    return val;
  }
  return num(s);
}

function pick(row, ...names) {
  for (const n of names) {
    for (const k of Object.keys(row)) {
      const base = k.split(":").pop();
      if (base.toLowerCase() === n.toLowerCase() && row[k] != null && row[k] !== "") return row[k];
    }
  }
  return null;
}

/** Minimal RFC4180 CSV parser (handles quotes and UTF-8 BOM). */
export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = "";
  let i = 0;
  let inQuotes = false;
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i += 1; continue;
      }
      field += c; i += 1; continue;
    }
    if (c === '"') { inQuotes = true; i += 1; continue; }
    if (c === ",") { row.push(field); field = ""; i += 1; continue; }
    if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = []; i += 1; continue;
    }
    field += c; i += 1;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const header = rows[0];
  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const obj = {};
    for (let c = 0; c < header.length; c++) obj[header[c]] = rows[r][c] ?? "";
    out.push(obj);
  }
  return out;
}

export function readCsvText(text) {
  const out = [];
  for (const row of parseCsv(text)) {
    const t = parseTime(pick(row, "DateTimeOriginal", "CreateDate", "SubSecDateTimeOriginal"));
    if (t == null) continue;
    const rating = num(pick(row, "Rating")) || 0;
    const pk = num(pick(row, "Pick")) || 0;
    let lat = dms(pick(row, "GPSLatitude"));
    let lon = dms(pick(row, "GPSLongitude"));
    const latRef = pick(row, "GPSLatitudeRef") || "";
    if (lat != null && String(latRef).toUpperCase().startsWith("S") && lat > 0) lat = -lat;
    const lonRef = pick(row, "GPSLongitudeRef") || "";
    if (lon != null && String(lonRef).toUpperCase().startsWith("W") && lon > 0) lon = -lon;
    out.push(rec(
      t,
      pick(row, "Model"),
      pick(row, "LensModel", "LensID", "Lens"),
      num(pick(row, "FocalLength")),
      rating < 0 || pk < 0,
      pk > 0 && rating >= 0,
      Math.max(rating, 0),
      lat, lon,
    ));
  }
  return out;
}

export function yearsOf(recs) {
  const ys = new Set();
  for (const r of recs) ys.add(r.time.getUTCFullYear());
  return [...ys].sort((a, b) => a - b);
}
