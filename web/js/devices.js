/** Classify a camera model string as dedicated camera / phone / smart glasses. */

const GLASSES = /ray-?ban|meta smart|oakley meta/i;
const PHONE = /pixel|iphone|ipad|galaxy|\bSM-[A-Z]\d|moto|oneplus|nexus|padfone|xperia|huawei|redmi|xiaomi|^C\d{4}$|^X2-00$|nokia|lumia|\bLG-|samsung|phone/i;

export function kind(model) {
  if (!model || String(model).trim().toLowerCase() === "unknown" ||
      String(model).trim().toLowerCase() === "none" || String(model).trim() === "") {
    return "unknown";
  }
  if (GLASSES.test(model)) return "glasses";
  if (PHONE.test(model)) return "phone";
  return "camera";
}
