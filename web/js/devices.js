/** Classify a camera model string as dedicated camera / phone / smart glasses. */

const GLASSES = /ray-?ban|meta smart|oakley meta/i;
const PHONE = /pixel|iphone|ipad|galaxy|\bSM-[A-Z]\d|\bSCH-|\bSGH-|\bGT-[IN]|\bSHV-|\bSCG\d|\bSC-\d|moto|oneplus|nexus|padfone|xperia|\bXQ-[A-Z]{2}\d{2}\b|huawei|redmi|xiaomi|poco|oppo|\bCPH\d{4}\b|vivo|\bV2\d{3}[A-Z]?\b|realme|honor|zenfone|rog\s*phone|^C\d{4}$|^X2-00$|nokia|lumia|\bLG-|phone/i;

export function kind(model) {
  if (!model || String(model).trim().toLowerCase() === "unknown" ||
      String(model).trim().toLowerCase() === "none" || String(model).trim() === "") {
    return "unknown";
  }
  if (GLASSES.test(model)) return "glasses";
  if (PHONE.test(model)) return "phone";
  return "camera";
}
