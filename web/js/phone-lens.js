/** Map phone EXIF lens strings / 35mm-equivalent focal length to a coarse kind. */

export const LENS_LABELS = {
  front: "front camera",
  "ultra-wide": "ultra-wide",
  wide: "wide",
  telephoto: "telephoto",
};

/** Classify an iPhone / Pixel (or similar) lens. Front camera is detected from the
 *  lens string; otherwise 35mm-equivalent focal length, then native mm. */
export function lensKind({ lens = null, focal = null, focal35 = null, model = null } = {}) {
  const s = `${lens || ""} ${model || ""}`;
  if (/\b(front|selfie|facetime|inward|truedepth)\b/i.test(s)) return "front";
  if (/\bultra[-\s]?wide\b|\buw\b/i.test(s)) return "ultra-wide";
  if (/\b(tele(photo)?|periscope|telephoto)\b/i.test(s)) return "telephoto";
  if (/\bwide[- ]angle\b/i.test(s)) return "wide";
  if (/\bwide\b/i.test(s) && !/ultra/i.test(s)) return "wide";

  const eq = Number.isFinite(focal35) ? focal35 : null;
  if (eq != null) {
    if (eq <= 18) return "ultra-wide";
    if (eq <= 35) return "wide";
    return "telephoto";
  }
  const mm = Number.isFinite(focal) ? focal : null;
  if (mm != null) {
    // Typical phone native focals: ~2.2 UW, ~6.9 wide, ≥9 tele.
    if (mm <= 3.2) return "ultra-wide";
    if (mm <= 8.5) return "wide";
    return "telephoto";
  }
  return null;
}

export function lensLabel(kind) {
  return LENS_LABELS[kind] || kind || null;
}
