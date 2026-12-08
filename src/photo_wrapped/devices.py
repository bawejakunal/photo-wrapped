"""Classify a camera model string as dedicated camera / phone / smart glasses."""
import re

_GLASSES = re.compile(r"ray-?ban|meta smart|oakley meta", re.I)
_PHONE = re.compile(
    r"pixel|iphone|ipad|galaxy|\bSM-[A-Z]\d|\bSCH-|\bSGH-|\bGT-[IN]|\bSHV-|\bSCG\d|\bSC-\d|"
    r"moto|oneplus|nexus|padfone|xperia|\bXQ-[A-Z]{2}\d{2}\b|huawei|redmi|xiaomi|poco|"
    r"oppo|\bCPH\d{4}\b|vivo|\bV2\d{3}[A-Z]?\b|realme|honor|zenfone|rog\s*phone|"
    r"^C\d{4}$|^X2-00$|nokia|lumia|\bLG-|phone",
    re.I,
)


def kind(model: str | None) -> str:
    if not model or model.strip().lower() in {"unknown", "none", ""}:
        return "unknown"
    if _GLASSES.search(model):
        return "glasses"
    if _PHONE.search(model):
        return "phone"
    return "camera"
