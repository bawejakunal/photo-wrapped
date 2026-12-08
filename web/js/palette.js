/** Optional “palette of your year” from tiny downscaled thumbs. Skip if decode fails. */

const SAMPLE = 200;
const SIZE = 24;
const K = 5;
const PIXELS_PER_PHOTO = 6;

function sampleThumbPixels(data) {
  const vibrant = [];
  let rSum = 0, gSum = 0, bSum = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 16) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    rSum += r; gSum += g; bSum += b; n += 1;
    const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const lum = (mx + mn) / 2;
    const sat = mx ? (mx - mn) / mx : 0;
    if (sat >= 0.2 && lum >= 24 && lum <= 236) {
      vibrant.push([r, g, b]);
    }
  }
  if (!n) return [];
  const pool = vibrant.length >= 12 ? vibrant : null;
  if (!pool) return [[Math.round(rSum / n), Math.round(gSum / n), Math.round(bSum / n)]];
  const out = [];
  const take = Math.min(PIXELS_PER_PHOTO, pool.length);
  const step = pool.length / take;
  for (let i = 0; i < take; i++) {
    out.push(pool[Math.min(pool.length - 1, Math.floor(i * step))]);
  }
  return out;
}

function hex([r, g, b]) {
  const h = (n) => n.toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function distSq(a, b) {
  const d0 = a[0] - b[0], d1 = a[1] - b[1], d2 = a[2] - b[2];
  return d0 * d0 + d1 * d1 + d2 * d2;
}

function initCenters(points, k) {
  // Deterministic farthest-first traversal avoids duplicate/muddy starting centers.
  const centers = [points[0].slice()];
  while (centers.length < k) {
    let bestIdx = -1, bestDist = -1;
    for (let i = 0; i < points.length; i++) {
      let minD = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = distSq(points[i], centers[c]);
        if (d < minD) minD = d;
      }
      if (minD > bestDist) { bestDist = minD; bestIdx = i; }
    }
    if (bestIdx < 0 || bestDist === 0) break;
    centers.push(points[bestIdx].slice());
  }
  return centers;
}

function kmeans(points, k, rounds = 10) {
  if (!points.length) return [];
  const centers = initCenters(points, Math.min(k, points.length));
  const assign = new Array(points.length).fill(0);
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < points.length; i++) {
      let best = 0, bestD = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = distSq(points[i], centers[c]);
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

async function thumbPixels(file) {
  const bmp = await createImageBitmap(file, {
    resizeWidth: SIZE,
    resizeHeight: SIZE,
    resizeQuality: "low",
  });
  try {
    const ctx = drawingContext(bmp.width, bmp.height);
    if (!ctx) return [];
    ctx.drawImage(bmp, 0, 0);
    const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
    return sampleThumbPixels(img.data);
  } finally {
    bmp.close?.();
  }
}

/** Return { colors: [{hex, rgb, count}, ...], sampled, of } or null when decode isn't available. */
export async function paletteFromFiles(fileList, { sample = SAMPLE, onProgress } = {}) {
  if (typeof createImageBitmap !== "function") return null;
  const files = [...(fileList || [])].filter((f) => f && (
    (f.type || "").startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name || "")
  ));
  if (!files.length) return null;
  const picked = pickSample(files, sample);
  const points = [];
  let decodedPhotos = 0;
  for (let i = 0; i < picked.length; i++) {
    try {
      const px = await thumbPixels(picked[i]);
      if (px.length) {
        decodedPhotos += 1;
        for (const p of px) points.push(p);
      }
    } catch {
      /* HEIC decode unsupported, corrupt file, etc. */
    }
    if (i % 8 === 7 || i === picked.length - 1) {
      onProgress?.({ done: i + 1, total: picked.length });
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  if (decodedPhotos < 4 || points.length < 4) return null;
  const colors = kmeans(points, K);
  if (!colors.length) return null;
  return { colors, sampled: decodedPhotos, of: files.length };
}
