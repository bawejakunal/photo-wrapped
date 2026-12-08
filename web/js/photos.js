/** Chunked, on-device phone-photo ingest. Optionally uses a module worker. */
import { parsePhotoFile } from "./exif.js";
import { CatalogError } from "./ingest.js";

export function isImageFile(file) {
  if (!file) return false;
  const t = (file.type || "").toLowerCase();
  const n = (file.name || "").toLowerCase();
  if (t.startsWith("image/")) return true;
  return /\.(jpe?g|heic|heif|hif|png|webp|avif|tiff?)$/i.test(n);
}

export function isCatalogFile(file) {
  if (!file) return false;
  return /\.(lrcat|csv|sqlite|db)$/i.test(file.name || "");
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

async function parseOnMain(files, onProgress) {
  const recs = [];
  let skipped = 0;
  let dateFallback = 0;
  const total = files.length;
  const CHUNK = 12;
  for (let i = 0; i < files.length; i++) {
    try {
      const r = await parsePhotoFile(files[i]);
      if (r) {
        r.fileIndex = i;
        recs.push(r);
        if (r.dateSource === "file") dateFallback += 1;
      } else skipped += 1;
    } catch {
      skipped += 1;
    }
    if (i % CHUNK === CHUNK - 1 || i === files.length - 1) {
      onProgress?.({ done: i + 1, total, label: readingLabel(i + 1, total) });
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return { recs, skipped, dateFallback, total };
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
        resolve({ recs: m.recs, skipped: m.skipped, dateFallback: m.dateFallback, total: m.total });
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
  const files = imageFilesOf(fileList);
  if (!files.length) {
    throw new CatalogError("No image files in that selection. Choose JPEG or HEIC photos.", "empty");
  }
  onProgress?.({ done: 0, total: files.length, label: readingLabel(0, files.length) });
  let result;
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
  if (!result.recs.length) {
    throw new CatalogError(
      "None of those files had a capture time we could read. The page only reads EXIF (DateTimeOriginal) or the file date — it never uploads.",
      "empty",
    );
  }
  return result;
}
