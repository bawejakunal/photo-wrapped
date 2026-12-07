/** Optional “palette of your year” from tiny downscaled thumbs. Skip if decode fails. */

const SAMPLE = 200;
const SIZE = 24;
const K = 5;

function averageRgb(data) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 16) continue;
    r += data[i]; g += data[i + 1]; b += data[i + 2];
    n += 1;
  }
  if (!n) return null;
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

function hex([r, g, b]) {
  const h = (n) => n.toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function kmeans(points, k, rounds = 8) {
  if (!points.length) return [];
  const kk = Math.min(k, points.length);
  const centers = points.filter((_, i) => i % Math.max(1, Math.floor(points.length / kk)) === 0).slice(0, kk)
    .map((p) => p.slice());
  while (centers.length < kk) centers.push(points[centers.length % points.length].slice());
  const assign = new Array(points.length).fill(0);
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < points.length; i++) {
      let best = 0, bestD = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d0 = points[i][0] - centers[c][0];
        const d1 = points[i][1] - centers[c][1];
        const d2 = points[i][2] - centers[c][2];
        const d = d0 * d0 + d1 * d1 + d2 * d2;
        if (d < bestD) { bestD = d; best = c; }
      }
      assign[i] = best;
    }
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < points.length; i++) {
      const c = assign[i];
      sum[c][0] += points[i][0];
      sum[c][1] += points[i][1];
      sum[c][2] += points[i][2];
      sum[c][3] += 1;
    }
    for (let c = 0; c < centers.length; c++) {
      if (sum[c][3]) {
        centers[c] = [
          Math.round(sum[c][0] / sum[c][3]),
          Math.round(sum[c][1] / sum[c][3]),
          Math.round(sum[c][2] / sum[c][3]),
        ];
      }
    }
  }
  const counts = centers.map(() => 0);
  for (const a of assign) counts[a] += 1;
  return centers
    .map((rgb, i) => ({ hex: hex(rgb), rgb, count: counts[i] }))
    .filter((c) => c.count)
    .sort((a, b) => b.count - a.count);
}

function pickSample(files, cap) {
  if (files.length <= cap) return [...files];
  const out = [];
  const step = files.length / cap;
  for (let i = 0; i < cap; i++) out.push(files[Math.min(files.length - 1, Math.floor(i * step))]);
  return out;
}

function drawingContext(w, h) {
  if (typeof OffscreenCanvas === "function") {
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (ctx) return ctx;
  }
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c.getContext("2d", { willReadFrequently: true });
  }
  return null;
}

async function thumbMean(file) {
  const bmp = await createImageBitmap(file, {
    resizeWidth: SIZE,
    resizeHeight: SIZE,
    resizeQuality: "low",
  });
  try {
    const ctx = drawingContext(bmp.width, bmp.height);
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
    return averageRgb(img.data);
  } finally {
    bmp.close?.();
  }
}

/** Return [{hex, count}, ...] or null when decode isn't available. */
export async function paletteFromFiles(fileList, { sample = SAMPLE, onProgress } = {}) {
  if (typeof createImageBitmap !== "function") return null;
  const files = [...(fileList || [])].filter((f) => f && (
    (f.type || "").startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name || "")
  ));
  if (!files.length) return null;
  const picked = pickSample(files, sample);
  const points = [];
  for (let i = 0; i < picked.length; i++) {
    try {
      const rgb = await thumbMean(picked[i]);
      if (rgb) points.push(rgb);
    } catch {
      /* HEIC decode unsupported, corrupt file, etc. */
    }
    if (i % 8 === 7 || i === picked.length - 1) {
      onProgress?.({ done: i + 1, total: picked.length });
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  if (points.length < 4) return null;
  const colors = kmeans(points, K);
  if (!colors.length) return null;
  return { colors, sampled: points.length, of: files.length };
}
