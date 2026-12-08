"""Demo stats: REAL monthly aggregates from Kunal's public photo-timeline site, overlaid on SAMPLE
fixture values for everything the aggregates don't contain (lens, focal length, golden hour, busiest day,
streak). Every field carries a provenance tag (real | sample) and the cards show a chip for non-real fields.
"""
from __future__ import annotations

import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from . import ingest, stats

AGG_URL = "https://bawejakunal.github.io/photo-timeline/"


def load_agg(root: Path) -> list[dict]:
    return json.loads((root / "data/real/photo-timeline-aggregates.json").read_text())["rows"]


def _summary(rows: list[dict], year: int) -> dict | None:
    rs = [r for r in rows if r["ym"].startswith(str(year))]
    if not rs:
        return None
    total = sum(r["t"] for r in rs)
    kinds = Counter()
    bodies = Counter()
    cam_bodies = Counter()
    months = [0] * 12
    rej = 0
    for r in rs:
        kinds[r["k"]] += r["t"]
        bodies[r["c"]] += r["t"]
        if r["k"] == "camera":
            cam_bodies[r["c"]] += r["t"]
        months[int(r["ym"][5:7]) - 1] += r["t"]
        rej += r["r"]
    has_lr = any(r["s"] == "lr" for r in rs)
    top = bodies.most_common(1)[0]
    top_cam = cam_bodies.most_common(1)[0] if cam_bodies else None
    return {
        "year": year, "total": total, "camera_total": kinds["camera"], "phone_total": kinds["phone"],
        "glasses_total": kinds["glasses"], "phone_only": kinds["camera"] == 0,
        "top_body": {"name": top[0], "count": top[1], "share": round(top[1] / total, 4)},
        "top_camera_body": (
            {"name": top_cam[0], "count": top_cam[1], "share": round(top_cam[1] / kinds["camera"], 4)}
            if top_cam else None
        ),
        # the site only has reject flags for Lightroom-sourced photos
        "keep_rate": round((total - rej) / total, 4) if has_lr and rej else None,
        "active_days": None,
        "busiest_month": stats.MONTHS[months.index(max(months))],
        "months": months,
        "_rejected": rej, "_bodies": bodies, "_sources": sorted({r["s"] for r in rs}),
    }


def build(root: Path, year: int = 2026, prev_year: int = 2025) -> dict:
    rows = load_agg(root)
    cur, prev = _summary(rows, year), _summary(rows, prev_year)
    fx = stats.compute(ingest.read_lrcat(root / "fixtures/sample.lrcat"), year, prev_year, label="sample")
    out = {k: fx[k] for k in ("schema", "meta", "provenance")}
    out["meta"] = {**fx["meta"], "label": "demo", "owner": "Kunal Baweja",
                   "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                   "source": {"type": "demo", "real": AGG_URL, "sample": "fixtures/sample.lrcat"},
                   "notes": [
                       f"{year}: real monthly counts, device mix and reject flags come from the public photo-timeline "
                       f"aggregates (Lightroom Classic, {cur['total']} photos). Lens, focal length, golden hour, "
                       "busiest day and streak are SAMPLE values (aggregates don't contain them).",
                       f"{prev_year}: Google Photos only (phone + glasses); no camera frames that year.",
                       f"{year} phone/glasses frames not yet in the aggregates (Google Photos Takeout ends Sep 13 2025), "
                       f"so {year}-vs-{prev_year} totals aren't like-for-like.",
                   ]}
    P = out["provenance"] = {}
    out.update({k: fx[k] for k in ("lens_coverage",)})
    out["total"] = cur["total"]
    out["months"] = cur["months"]
    bm = max(range(12), key=lambda i: cur["months"][i])
    out["busiest_month"] = {"name": stats.MONTHS[bm], "index": bm, "count": cur["months"][bm],
                            "share": round(cur["months"][bm] / cur["total"], 4)}
    out["kinds"] = {k: v for k, v in (("camera", cur["camera_total"]), ("phone", cur["phone_total"]),
                                      ("glasses", cur["glasses_total"])) if v}
    out["phone_only"] = cur["phone_only"]
    out["keep"] = {"kept": cur["total"] - cur["_rejected"], "rejected": cur["_rejected"], "picked": None,
                   "rate": cur["keep_rate"]}
    out["top_bodies"] = [{"name": k, "count": v, "share": round(v / cur["total"], 4)}
                         for k, v in cur["_bodies"].most_common(3)]
    for k in ("total", "months", "busiest_month", "keep", "top_bodies"):
        P[k] = "real"
    P["kinds"] = P["phone_only"] = "real"
    # sample overlay
    for k in ("top_lenses", "focal", "golden_hour", "busiest_day", "streak"):
        out[k] = fx[k]
        P[k] = "sample"
    out["active_days"] = fx["active_days"]
    P["active_days"] = "sample"
    out["golden_hour"] = {**fx["golden_hour"], "method": "SAMPLE: " + fx["golden_hour"]["method"]}
    for s in (cur, prev):
        for k in [k for k in s if k.startswith("_")]:
            del s[k]
    out["yoy"] = {"cur": cur, "prev": prev,
                  "note": f"{year} = Lightroom only; {prev_year} = Google Photos only (phone + glasses)."}
    P["yoy"] = "real"
    return out
