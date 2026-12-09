/** Chunked, on-device phone-photo ingest. Optionally uses a module worker. */
import { parsePhotoFile } from "./exif.js";
import { CatalogError } from "./ingest.js";
import { isImageName } from "./folder.js";
import { lookupSidecar, mergeSidecar, sidecarMapFromFiles } from "./takeout.js";

export function isImageFile(file) {
  if (!file) return false;
  const t = (file.type || "").toLowerCase();
  const n = file.webkitRelativePath || file.name || "";
  if (t.startsWith("image/")) return true;
  return isImageName(n);
}

export function isCatalogFile(file) {
  if (!file) return false;
  return /\.(lrcat|csv)$/i.test(file.name || "");
}

export function imageFilesOf(list) {
  return [...(list || [])].filter(isImageFile);
}

function fmtCount(n) {
  return Number(n).toLocaleString("en-US");
}

export function readingLabel(done, total) {
  return `Reading ${fmtCount(done)} of ${fmtCount(total)}`;
}

function tally(recs, skipped, extras = {}) {
  let dateFallback = 0;
  let sidecarDates = 0;
  let sidecarGps = 0;
  for (const r of recs) {
    if (r.dateSource === "file") dateFallback += 1;
    if (r.dateSource === "sidecar") sidecarDates += 1;
    if (r.gpsSource === "sidecar") sidecarGps += 1;
  }
  return { recs, skipped, dateFallback, sidecarDates, sidecarGps, total: recs.length + skipped, ...extras };
}

async function parseOnMain(files, onProgress, sidecars) {
  const recs = [];
  let skipped = 0;
  const total = files.length;
  const CHUNK = 12;
  for (let i = 0; i < files.length; i++) {
    try {
      const f = files[i];
      let r = await parsePhotoFile(f);
      if (sidecars) {
        const path = f.webkitRelativePath || f.name || "";
        r = mergeSidecar(r, lookupSidecar(path, sidecars));
      }
      if (r) {
        r.fileIndex = i;
        recs.push(r);
      } else skipped += 1;
    } catch {
      skipped += 1;
    }
    if (i % CHUNK === CHUNK - 1 || i === files.length - 1) {
      onProgress?.({ done: i + 1, total, label: readingLabel(i + 1, total) });
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return tally(recs, skipped);
}

function workerUrl() {
  try {
    return new URL("./photos-worker.js", import.meta.url);
  } catch {
    return null;
  }
}

function parseWithWorker(files, onProgress) {
  const url = workerUrl();
  if (!url || typeof Worker === "undefined") return null;
  let worker;
  try {
    worker = new Worker(url, { type: "module" });
  } catch {
    return null;
  }
  return new Promise((resolve, reject) => {
    const stop = () => { try { worker.terminate(); } catch { /* ignore */ } };
    worker.onmessage = (ev) => {
      const m = ev.data || {};
      if (m.type === "progress") {
        onProgress?.({ done: m.done, total: m.total, label: readingLabel(m.done, m.total) });
      } else if (m.type === "done") {
        stop();
        resolve(tally(m.recs, m.skipped));
      } else if (m.type === "error") {
        stop();
        reject(new Error(m.message || "worker failed"));
      }
    };
    worker.onerror = (e) => {
      stop();
      reject(e?.message ? new Error(e.message) : new Error("worker failed"));
    };
    try {
      worker.postMessage({ type: "parse", files });
    } catch (e) {
      stop();
      reject(e);
    }
  });
}

/** Parse a FileList/Array of images into stats records. Never uploads. */
export async function ingestPhotoFiles(fileList, { onProgress } = {}) {
  const all = [...(fileList || [])];
  const files = imageFilesOf(all);
  if (!files.length) {
    throw new CatalogError("No image files in that selection. Choose JPEG or HEIC photos, a folder of them, or a Google Takeout zip.", "empty");
  }
  onProgress?.({ done: 0, total: files.length, label: readingLabel(0, files.length) });
  const sidecars = await sidecarMapFromFiles(all);
  let result;
  if (sidecars.size) {
    result = await parseOnMain(files, onProgress, sidecars);
  } else {
    const viaWorker = parseWithWorker(files, onProgress);
    if (viaWorker) {
      try {
        result = await viaWorker;
      } catch {
        result = await parseOnMain(files, onProgress);
      }
    } else {
      result = await parseOnMain(files, onProgress);
    }
  }
  if (!result.recs.length) {
    throw new CatalogError(
      "None of those files had a capture time we could read. The page only reads EXIF, Takeout JSON sidecars, or the file date — it never uploads.",
      "empty",
    );
  }
  return result;
}
