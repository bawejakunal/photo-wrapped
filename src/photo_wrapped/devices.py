"""Classify a camera model string as dedicated camera / phone / smart glasses."""
import re

_GLASSES = re.compile(r"ray-?ban|meta smart|oakley meta", re.I)
_PHONE = re.compile(
    r"pixel|iphone|ipad|galaxy|\bSM-[A-Z]\d|moto|oneplus|nexus|padfone|xperia|huawei|redmi|xiaomi|"
    r"^C\d{4}$|^X2-00$|nokia|lumia|\bLG-|samsung|phone",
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
