"""Read photo records from a Lightroom Classic catalog (.lrcat) or an exiftool CSV."""
from __future__ import annotations

import csv
import re
import sqlite3
from datetime import datetime
from pathlib import Path
from urllib.parse import quote


def _rec(time, body=None, lens=None, focal=None, rejected=False, picked=False, rating=0, lat=None, lon=None):
    return {"time": time, "body": body or None, "lens": lens or None, "focal": focal,
            "rejected": bool(rejected), "picked": bool(picked), "rating": int(rating or 0),
            "lat": lat, "lon": lon}


_TS = re.compile(r"(\d{4})[-:](\d{2})[-:](\d{2})[T ](\d{2}):(\d{2}):(\d{2})")


def parse_time(s) -> datetime | None:
    """Lightroom: '2026-10-12T17:43:21' ; exiftool: '2026:10:12 17:43:21' (+ optional frac / tz suffix)."""
    if not s:
        return None
    m = _TS.search(str(s))
    if not m:
        return None
    try:
        return datetime(*map(int, m.groups()))
    except ValueError:
        return None


def _num(v):
    if v is None or v == "":
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", str(v))
    return float(m.group()) if m else None


# --------------------------------------------------------------------------- .lrcat
def read_lrcat(path: str | Path) -> list[dict]:
    """Read a Lightroom Classic catalog. Opened read-only; still, copy the catalog first and close
    Lightroom so the SQLite file isn't mid-write.

    Excludes virtual copies and videos. pick: -1 = rejected (X), 1 = picked (P), 0 = unflagged.
    """
    uri = f"file:{quote(str(Path(path).resolve()), safe='/:')}?mode=ro&immutable=1"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    try:
        tables = {r[0] for r in con.execute("select name from sqlite_master where type='table'")}
        need = {"Adobe_images", "AgHarvestedExifMetadata", "AgInternedExifCameraModel", "AgInternedExifLens"}
        if missing := need - tables:
            raise SystemExit(f"{path} doesn't look like a Lightroom Classic catalog; missing tables: {sorted(missing)}")
        cols = {r[1] for r in con.execute("pragma table_info(AgHarvestedExifMetadata)")}
        gps = ", e.gpsLatitude as lat, e.gpsLongitude as lon" if {"gpsLatitude", "gpsLongitude"} <= cols else ", null as lat, null as lon"
        icols = {r[1] for r in con.execute("pragma table_info(Adobe_images)")}
        where = ["i.captureTime is not null"]
        if "copyName" in icols:
            where.append("i.copyName is null")          # exclude virtual copies
        if "fileFormat" in icols:
            where.append("coalesce(i.fileFormat,'') != 'VIDEO'")
        q = f"""
          select i.captureTime as t, i.rating as rating, i.pick as pick,
                 m.value as body, l.value as lens, e.focalLength as focal {gps}
          from Adobe_images i
          left join AgHarvestedExifMetadata e on e.image = i.id_local
          left join AgInternedExifCameraModel m on m.id_local = e.cameraModelRef
          left join AgInternedExifLens l on l.id_local = e.lensRef
          where {' and '.join(where)}
        """
        out = []
        for r in con.execute(q):
            t = parse_time(r["t"])
            if t is None:
                continue
            pick = r["pick"] or 0
            out.append(_rec(t, r["body"], r["lens"], r["focal"], pick < 0, pick > 0, r["rating"] or 0, r["lat"], r["lon"]))
        return out
    finally:
        con.close()


# --------------------------------------------------------------------------- exiftool CSV
def _dms(v):
    """GPS as decimal (exiftool -n) or '37 deg 46' 29.64" N'."""
    if v in (None, ""):
        return None
    s = str(v)
    m = re.match(r"\s*(\d+)\s*deg\s*(\d+)'\s*([\d.]+)\"?\s*([NSEW])?", s)
    if m:
        d, mi, sec, h = m.groups()
        val = int(d) + int(mi) / 60 + float(sec) / 3600
        return -val if h in ("S", "W") else val
    return _num(s)


def _pick(row: dict, *names):
    for n in names:
        for k in row:
            if k.split(":")[-1].lower() == n.lower() and row[k] not in (None, ""):
                return row[k]
    return None


def read_csv(path: str | Path) -> list[dict]:
    """exiftool -csv export. Recognised columns (group prefixes ignored):
    DateTimeOriginal|CreateDate, Model, LensModel|LensID|Lens, FocalLength, Rating, Pick,
    GPSLatitude, GPSLongitude. Rejected = Rating -1 or Pick -1; picked = Pick 1."""
    out = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            t = parse_time(_pick(row, "DateTimeOriginal", "CreateDate", "SubSecDateTimeOriginal"))
            if t is None:
                continue
            rating = _num(_pick(row, "Rating")) or 0
            pick = _num(_pick(row, "Pick")) or 0
            lat, lon = _dms(_pick(row, "GPSLatitude")), _dms(_pick(row, "GPSLongitude"))
            ref = (_pick(row, "GPSLatitudeRef") or "")
            if lat is not None and str(ref).upper().startswith("S") and lat > 0:
                lat = -lat
            ref = (_pick(row, "GPSLongitudeRef") or "")
            if lon is not None and str(ref).upper().startswith("W") and lon > 0:
                lon = -lon
            out.append(_rec(t, _pick(row, "Model"), _pick(row, "LensModel", "LensID", "Lens"),
                            _num(_pick(row, "FocalLength")), rating < 0 or pick < 0, pick > 0 and rating >= 0,
                            max(rating, 0), lat, lon))
    return out


def read_any(path: str | Path) -> list[dict]:
    p = Path(path)
    if not p.exists():
        raise SystemExit(f"Input not found: {p}")
    if p.suffix.lower() in (".lrcat", ".sqlite", ".db"):
        return read_lrcat(p)
    if p.suffix.lower() == ".csv":
        return read_csv(p)
    raise SystemExit("Input must be a Lightroom Classic .lrcat or an exiftool .csv")
