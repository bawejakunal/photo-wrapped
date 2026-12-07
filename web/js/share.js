/** Captions and share-fallback URLs. No DOM. */

export function pageShareUrl() {
  if (typeof location === "undefined") return "https://bawejakunal.github.io/photo-wrapped/";
  const path = location.pathname.replace(/index\.html$/i, "");
  return `${location.origin}${path}`;
}

export function captionFor(stats) {
  if (!stats) return "My year in photographs, wrapped.";
  const y = stats.meta?.year;
  if (stats.empty) return `No photos in ${y || "that year"}.`;
  const n = Number(stats.total).toLocaleString("en-US");
  const month = stats.busiest_month?.name;
  const noun = stats.meta?.noun || "frames";
  if (n && y && month) return `${n} ${noun} in ${y}. ${month} was the peak.`;
  if (n && y) return `${n} ${noun} in ${y}.`;
  return "My year in photographs, wrapped.";
}

export function shareText(stats, pageUrl = pageShareUrl()) {
  return `${captionFor(stats)} ${pageUrl}`.trim();
}

export function tweetIntentUrl(caption, pageUrl) {
  const params = new URLSearchParams({ text: caption, url: pageUrl });
  return `https://twitter.com/intent/tweet?${params}`;
}

export function linkedInIntentUrl(pageUrl) {
  const params = new URLSearchParams({ url: pageUrl });
  return `https://www.linkedin.com/sharing/share-offsite/?${params}`;
}

export function pngFileName(stats, cardId, format) {
  const year = stats?.meta?.year || "year";
  const fmt = format === "story" ? "stories" : "4x5";
  return `photo-wrapped-${year}-${cardId}-${fmt}.png`;
}

export function canShareFiles(file) {
  try {
    return typeof navigator !== "undefined"
      && typeof navigator.canShare === "function"
      && typeof navigator.share === "function"
      && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}
