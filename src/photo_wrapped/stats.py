"""Turn a list of photo records into the stats.json the cards render.

A record is a dict:
  time: naive local datetime of capture      body: camera model or None
  lens: lens name or None                    focal: focal length in mm or None
  rejected: bool (Lightroom X flag / rating -1)   picked: bool (P flag)
  rating: int 0-5                            lat/lon: float or None
"""
from __future__ import annotations

import calendar
from collections import Counter
from datetime import date, datetime, timedelta, timezone

from . import devices
from .sun import SF, is_golden_hour

SCHEMA = 1
MONTHS = [calendar.month_name[i] for i in range(1, 13)]

FOCAL_BUCKETS = [
    ("≤20", 0, 20, "ultra-wide"),
    ("21–35", 21, 35, "wide"),
    ("36–50", 36, 50, "standard"),
    ("51–85", 51, 85, "portrait"),
    ("86–135", 86, 135, "short tele"),
    ("136+", 136, 10_000, "telephoto"),
]


def _top(counter: Counter, total: int, n: int = 3):
    return [
        {"name": k, "count": v, "share": round(v / total, 4) if total else 0}
        for k, v in counter.most_common(n)
    ]


def _longest_streak(days: set[date]):
    best = (0, None, None)
    run_start = prev = None
    run = 0
    for d in sorted(days):
        if prev is not None and d == prev + timedelta(days=1):
            run += 1
        else:
            run, run_start = 1, d
        if run > best[0]:
            best = (run, run_start, d)
        prev = d
    if not best[0]:
        return None
    return {"days": best[0], "start": best[1].isoformat(), "end": best[2].isoformat()}


def year_summary(recs: list[dict], year: int) -> dict | None:
    rs = [r for r in recs if r["time"].year == year]
    if not rs:
        return None
    total = len(rs)
    kinds = Counter(devices.kind(r["body"]) for r in rs)
    cam = kinds["camera"]
    bodies = Counter((r["body"] or "Unknown") for r in rs)
    cam_bodies = Counter((r["body"] or "Unknown") for r in rs if devices.kind(r["body"]) == "camera")
    rejected = sum(1 for r in rs if r["rejected"])
    picked = sum(1 for r in rs if r["picked"])
    rated = sum(1 for r in rs if r["rating"] and r["rating"] > 0)
    culled = bool(rejected or picked or rated)
    months = [0] * 12
    for r in rs:
        months[r["time"].month - 1] += 1
    days = Counter(r["time"].date() for r in rs)
    return {
        "year": year,
        "total": total,
        "camera_total": cam,
        "phone_total": kinds["phone"],
        "glasses_total": kinds["glasses"],
        "phone_only": cam == 0,
        "top_body": _top(bodies, total, 1)[0],
        "top_camera_body": _top(cam_bodies, cam, 1)[0] if cam else None,
        "keep_rate": round((total - rejected) / total, 4) if culled else None,
        "active_days": len(days),
        "busiest_month": MONTHS[months.index(max(months))],
        "months": months,
    }


def compute(recs: list[dict], year: int, prev_year: int | None = None, lat: float = SF[0], lon: float = SF[1],
            label: str = "real", source: dict | None = None, location: str = "San Francisco",
            owner: str = "", tz: str | None = None) -> dict:
    prev_year = prev_year if prev_year is not None else year - 1
    rs = [r for r in recs if r["time"].year == year]
    cur = year_summary(recs, year)
    prev = year_summary(recs, prev_year)
    out: dict = {
        "schema": SCHEMA,
        "meta": {
            "year": year,
            "prev_year": prev_year,
            "label": label,  # real | fixture | demo
            "owner": owner,
            "location": location,
            "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "source": source or {},
            "notes": [],
        },
        "provenance": {},
    }
    if not rs:
        out["empty"] = True
        out["meta"]["notes"].append(f"No photos found in {year}.")
        return out

    total = cur["total"]
    # busiest month / day
    months = cur["months"]
    bm = max(range(12), key=lambda i: months[i])
    days = Counter(r["time"].date() for r in rs)
    bd, bdn = max(days.items(), key=lambda kv: (kv[1], -kv[0].toordinal()))
    # keep rate
    rejected = sum(1 for r in rs if r["rejected"])
    picked = sum(1 for r in rs if r["picked"])
    # lens / focal
    lenses = Counter(r["lens"] for r in rs if r["lens"])
    lens_n = sum(lenses.values())
    # phone/glasses focal lengths (2-7 mm real, not 35mm-equivalent) would pollute the histogram
    focal_rs = [
        round(r["focal"])
        for r in rs
        if r["focal"] and 1 <= r["focal"] <= 2000 and devices.kind(r["body"]) in ("camera", "unknown")
    ]
    focal = None
    if focal_rs:
        fc = Counter(focal_rs)
        fav, favn = fc.most_common(1)[0]
        buckets = []
        for lbl, lo, hi, name in FOCAL_BUCKETS:
            c = sum(v for k, v in fc.items() if lo <= k <= hi)
            buckets.append({"label": lbl, "name": name, "count": c, "share": round(c / len(focal_rs), 4)})
        top_bucket = max(buckets, key=lambda b: b["count"])
        focal = {
            "favorite_mm": fav,
            "favorite_count": favn,
            "favorite_share": round(favn / len(focal_rs), 4),
            "style": next((n for _, lo, hi, n in FOCAL_BUCKETS if lo <= fav <= hi), "telephoto"),
            "with_data": len(focal_rs),
            "buckets": buckets,
            "top_bucket": top_bucket["label"],
        }
    # golden hour
    g_total = g_hit = 0
    gps_used = 0
    for r in rs:
        has_gps = r.get("lat") is not None and r.get("lon") is not None
        if has_gps:
            gps_used += 1
            g = is_golden_hour(r["time"], r["lat"], r["lon"], tz=r.get("tz_offset"))
        else:
            g = is_golden_hour(r["time"], lat, lon, tz=tz)
        if g is None:
            continue
        g_total += 1
        g_hit += bool(g)
    golden = {
        "share": round(g_hit / g_total, 4) if g_total else None,
        "count": g_hit,
        "of": g_total,
        "method": ("per-photo GPS where present, else " if gps_used else "") +
                  f"{location} sun times; golden hour = 60 min after sunrise / before sunset",
        "gps_photos": gps_used,
    }

    kinds = Counter(devices.kind(r["body"]) for r in rs)
    out.update({
        "total": total,
        "active_days": cur["active_days"],
        "phone_only": cur["phone_only"],
        "kinds": {k: kinds[k] for k in ("camera", "phone", "glasses", "unknown") if kinds[k]},
        "months": months,
        "busiest_month": {"name": MONTHS[bm], "index": bm, "count": months[bm], "share": round(months[bm] / total, 4)},
        "busiest_day": {"date": bd.isoformat(), "weekday": calendar.day_name[bd.weekday()], "count": bdn},
        "keep": {
            "kept": total - rejected,
            "rejected": rejected,
            "picked": picked,
            "rate": cur["keep_rate"],  # None when nothing in the year was culled
        },
        "top_bodies": _top(Counter((r["body"] or "Unknown") for r in rs), total, 3),
        "top_lenses": _top(lenses, lens_n, 3) if lens_n else [],
        "lens_coverage": round(lens_n / total, 4),
        "focal": focal,
        "golden_hour": golden,
        "streak": _longest_streak(set(days)),
        "yoy": {"cur": cur, "prev": prev},
    })
    P = out["provenance"]
    for k in ("total", "months", "busiest_month", "busiest_day", "keep", "top_bodies", "top_lenses",
              "focal", "golden_hour", "streak", "yoy"):
        P[k] = label
    if cur["keep_rate"] is None:
        out["meta"]["notes"].append("No reject/pick/rating flags found for this year; keep rate unavailable.")
    if not lens_n:
        out["meta"]["notes"].append("No lens metadata for this year.")
    return out
