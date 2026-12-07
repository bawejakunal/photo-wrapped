/** Read image EXIF from one or more zips (Google Takeout), plus JSON sidecars. */
import { parsePhotoBytes } from "./exif.js";
import { CatalogError } from "./ingest.js";
import { isImageName } from "./folder.js";
import { indexSidecars, isSidecarName, lookupSidecar, mergeSidecar } from "./takeout.js";

export const HEADER_MAX = 512 * 1024;
export const ZIP_WARN_BYTES = 2 * 1024 * 1024 * 1024;

export function isZipFile(file) {
  if (!file) return false;
  const n = (file.name || "").toLowerCase();
  const t = (file.type || "").toLowerCase();
  return n.endsWith(".zip") || t === "application/zip" || t === "application/x-zip-compressed";
}

function getJSZip() {
  if (typeof JSZip === "function") return JSZip;
  throw new CatalogError("ZIP reader failed to load. Refresh and try again.", "parse");
}

async function parseJsonEntry(entry) {
  try {
    const text = await entry.async("string");
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function parseImageEntry(entry, sidecar) {
  const raw = await entry.async("uint8array");
  const header = raw.byteLength > HEADER_MAX ? raw.subarray(0, HEADER_MAX) : raw;
  const mtime = entry.date instanceof Date ? +entry.date : undefined;
  let record = await parsePhotoBytes(header, { lastModified: mtime });
  record = mergeSidecar(record, sidecar);
  return record;
}

export async function ingestZipFiles(fileList, { onProgress, JSZip: ZipLib } = {}) {
  const zips = [...(fileList || [])].filter(isZipFile);
  if (!zips.length) {
    throw new CatalogError("No .zip files in that selection.", "empty");
  }
  const Zip = ZipLib || getJSZip();
  const recs = [];
  let skipped = 0;
  let dateFallback = 0;
  let sidecarDates = 0;
  let sidecarGps = 0;
  let oversized = false;
  const totalBytes = zips.reduce((s, f) => s + (f.size || 0), 0);
  if (totalBytes >= ZIP_WARN_BYTES) oversized = true;

  for (let z = 0; z < zips.length; z++) {
    const file = zips[z];
    if ((file.size || 0) >= ZIP_WARN_BYTES) oversized = true;
    onProgress?.({
      done: 0,
      total: 1,
      label: `Opening ${file.name || "zip"} (${z + 1} of ${zips.length})…`,
      warn: oversized,
    });
    const buf = typeof file.arrayBuffer === "function" ? await file.arrayBuffer() : file;
    const zip = await Zip.loadAsync(buf);
    const names = Object.keys(zip.files);
    const sidecarPairs = [];
    for (const path of names) {
      const entry = zip.files[path];
      if (entry.dir || !isSidecarName(path)) continue;
      const json = await parseJsonEntry(entry);
      if (json) sidecarPairs.push([path, json]);
    }
    const sidecars = indexSidecars(sidecarPairs);
    const images = names.filter((p) => !zip.files[p].dir && isImageName(p));
    for (let i = 0; i < images.length; i++) {
      const path = images[i];
      const json = lookupSidecar(path, sidecars);
      try {
        const r = await parseImageEntry(zip.files[path], json);
        if (r) {
          recs.push(r);
          if (r.dateSource === "file") dateFallback += 1;
          if (r.dateSource === "sidecar") sidecarDates += 1;
          if (r.gpsSource === "sidecar") sidecarGps += 1;
        } else skipped += 1;
      } catch {
        skipped += 1;
      }
      if (i % 4 === 3 || i === images.length - 1) {
        onProgress?.({
          done: i + 1,
          total: images.length,
          label: `Reading zip ${z + 1} of ${zips.length} · ${(i + 1).toLocaleString("en-US")} of ${images.length.toLocaleString("en-US")}`,
          warn: oversized,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  }

  if (!recs.length) {
    throw new CatalogError(
      "No photos with a capture time were found in that zip. Google Takeout zips should include JPEGs and optional .json sidecars.",
      "empty",
    );
  }
  return { recs, skipped, dateFallback, sidecarDates, sidecarGps, oversized, zips: zips.length };
}
