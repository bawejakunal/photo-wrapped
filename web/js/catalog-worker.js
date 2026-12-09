/* Off-main-thread Lightroom Classic (.lrcat) parser using vendored sql.js WASM. */
/* global importScripts, initSqlJs */

let sqlPromise = null;

function ensureSql() {
  if (!sqlPromise) {
    importScripts("../vendor/sql-wasm.js");
    sqlPromise = initSqlJs({ locateFile: (f) => `../vendor/${f}` });
  }
  return sqlPromise;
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

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  if (msg.type !== "parse") return;
  let db = null;
  try {
    const SQL = await ensureSql();
    const bytes = new Uint8Array(msg.buffer);
    try {
      db = new SQL.Database(bytes);
    } catch {
      self.postMessage({
        type: "error",
        code: "not-lightroom",
        message: "Couldn't open this file as SQLite. Lightroom Classic catalogs (.lrcat) are SQLite databases.",
      });
      return;
    }
    const tables = tableNames(db);
    const need = ["Adobe_images", "AgHarvestedExifMetadata", "AgInternedExifCameraModel", "AgInternedExifLens"];
    const missing = need.filter((t) => !tables.has(t));
    if (missing.length) {
      self.postMessage({
        type: "error",
        code: "not-lightroom",
        message: `This doesn't look like a Lightroom Classic catalog; missing tables: ${missing.slice().sort().join(", ")}.`,
      });
      return;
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
    self.postMessage({ type: "done", rows });
  } catch (e) {
    const text = String((e && e.message) || e);
    const isMem = /memory|array buffer|allocation|out of memory/i.test(text);
    self.postMessage({
      type: "error",
      code: isMem ? "memory" : "not-lightroom",
      message: isMem
        ? "The browser ran out of memory parsing this catalog. Try a smaller copy, an exiftool CSV of one year, or the Python CLI locally."
        : "This doesn't look like a Lightroom Classic catalog (couldn't read it as SQLite). Export an exiftool CSV instead.",
    });
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
};
