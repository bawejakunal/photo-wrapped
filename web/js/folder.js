/** Directory picker detection, image-extension filter, and folder drag-and-drop. */

export const IMAGE_EXT = /\.(jpe?g|heic|heif|hif|png|webp|avif|tiff?|dng|cr2|cr3|nef|arw)$/i;

export function isImageName(name) {
  return IMAGE_EXT.test(String(name || "").replace(/\\/g, "/"));
}

export function isIosLike(nav = typeof navigator !== "undefined" ? navigator : {}) {
  const ua = nav.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return nav.platform === "MacIntel" && (nav.maxTouchPoints || 0) > 1;
}

export function isAndroid(nav = typeof navigator !== "undefined" ? navigator : {}) {
  return /Android/i.test(nav.userAgent || "");
}

/** webkitdirectory exists on desktop Chromium/Firefox/Safari; hide on iOS. */
export function supportsDirectoryPicker(nav = typeof navigator !== "undefined" ? navigator : {}) {
  if (typeof document === "undefined") return false;
  if (isIosLike(nav)) return false;
  const el = document.createElement("input");
  return "webkitdirectory" in el;
}

export function pickerHint(nav = typeof navigator !== "undefined" ? navigator : {}) {
  if (isIosLike(nav)) {
    return "Tip: tap a photo, then drag across rows to select many. An album or even 100 favorites works.";
  }
  if (isAndroid(nav)) {
    return "Tip: long-press a photo, then drag across the grid to select many. An album or even 100 favorites works.";
  }
  return "Tip: pick an album or drag across the grid to select many; even 100 favorites works. A folder or Google Takeout zip is easier than the picker.";
}

async function readAllEntries(reader) {
  const out = [];
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    out.push(...batch);
  }
  return out;
}

async function walkEntry(entry, files) {
  if (!entry) return;
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    files.push(file);
    return;
  }
  if (entry.isDirectory) {
    const children = await readAllEntries(entry.createReader());
    for (const child of children) await walkEntry(child, files);
  }
}

/** Recurse DataTransferItem.webkitGetAsEntry (dropped folders on desktop). */
export async function filesFromDataTransfer(dt) {
  const files = [];
  const items = dt?.items;
  if (items && items.length && typeof items[0].webkitGetAsEntry === "function") {
    const entries = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry?.();
      if (entry) entries.push(entry);
    }
    if (entries.length) {
      for (const entry of entries) await walkEntry(entry, files);
      return files;
    }
  }
  return [...(dt?.files || [])];
}
