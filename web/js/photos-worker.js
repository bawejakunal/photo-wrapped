/** Parse image files for EXIF only. Never decodes pixels, never uploads. */
import { parsePhotoFile } from "./exif.js";

const BATCH = 16;

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  if (msg.type !== "parse") return;
  const files = msg.files || [];
  const total = files.length;
  const recs = [];
  let skipped = 0;
  let dateFallback = 0;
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
    if (i % BATCH === BATCH - 1 || i === files.length - 1) {
      self.postMessage({ type: "progress", done: i + 1, total });
    }
  }
  self.postMessage({ type: "done", recs, skipped, dateFallback, total });
};
