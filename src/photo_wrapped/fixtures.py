"""Deterministic synthetic fixtures: fixtures/sample.lrcat (Lightroom-like SQLite) and fixtures/sample.csv.

Everything here is made up. It exists to test ingest + cards end to end before the real catalog arrives.
Planted ground truth (2026): busiest day 2026-02-14 with 61 shots; longest streak 2026-05-02..2026-05-09 (8 days);
2025 is a phone-only year (Pixel + glasses, no camera, no cull flags).
"""
from __future__ import annotations

import csv
import random
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

CAM = "Canon EOS 6D Mark II"
LENSES = {
    "EF24-105mm f/4L IS USM": [24, 24, 28, 35, 35, 35, 50, 70, 85, 105],
    "EF50mm f/1.8 STM": [50],
    "EF70-200mm f/4L USM": [70, 100, 135, 200],
}
LENS_W = [0.55, 0.30, 0.15]
PLANTED = {
    "year": 2026,
    "busiest_day": "2026-02-14", "busiest_day_count": 61,
    "streak": {"days": 8, "start": "2026-05-02", "end": "2026-05-09"},
}


def _clock(rng, day):
    """Skew capture times toward golden hour half the time."""
    if rng.random() < 0.45:
        h = rng.choice([7, 7, 17, 17, 17, 18]) if day.month < 4 or day.month > 9 else rng.choice([6, 6, 19, 19, 20])
        return datetime(day.year, day.month, day.day, h, rng.randint(0, 59), rng.randint(0, 59))
    return datetime(day.year, day.month, day.day, rng.randint(9, 16), rng.randint(0, 59), rng.randint(0, 59))


def synth() -> list[dict]:
    rng = random.Random(2026)
    recs = []

    def add(t, body, lens=None, focal=None, rej=False, pick=False, rating=0, gps=False):
        recs.append(dict(time=t, body=body, lens=lens, focal=focal, rejected=rej, picked=pick, rating=rating,
                         lat=37.77 + rng.uniform(-.02, .02) if gps else None,
                         lon=-122.42 + rng.uniform(-.02, .02) if gps else None))

    # ---- 2026: dedicated camera, culled (X flags ~58%, some picks)
    shoot_days = {
        (2, 14): 61, (2, 15): 22, (2, 21): 18, (3, 7): 30, (3, 28): 25, (4, 11): 33, (4, 25): 20,
        (6, 6): 28, (6, 20): 17, (7, 4): 40, (8, 15): 24, (9, 5): 26, (9, 6): 19, (10, 3): 35, (10, 24): 21,
    }
    for d in range(2, 10):                      # planted 8-day streak, 12 shots/day
        shoot_days[(5, d)] = 12
    for (m, d), n in shoot_days.items():
        day = datetime(2026, m, d)
        for _ in range(n):
            lens = rng.choices(list(LENSES), LENS_W)[0]
            rej = rng.random() < 0.58
            add(_clock(rng, day), CAM, lens, rng.choice(LENSES[lens]), rej=rej,
                pick=(not rej) and rng.random() < 0.12, rating=0 if rej else rng.choice([0, 0, 0, 3, 4, 5]))
    # a few phone frames imported to LR
    for i in range(6):
        add(_clock(rng, datetime(2026, 3 + i, 9)), "Pixel 9 Pro XL", None, 6.9)
    # ---- 2025: phone-only year, no culling
    for m in range(1, 13):
        for _ in range(rng.randint(15, 45)):
            day = datetime(2025, m, rng.randint(1, 28))
            body = "Ray-Ban Meta Smart Glasses" if rng.random() < .25 else "Pixel 9 Pro XL"
            add(_clock(rng, day), body, None, 6.9 if body.startswith("Pixel") else 2.0)
    # ---- noise that ingest must drop (lrcat only): virtual copy + video
    return recs


def write_lrcat(path: Path, recs: list[dict]):
    path.unlink(missing_ok=True)
    con = sqlite3.connect(path)
    con.executescript("""
    create table Adobe_images (id_local integer primary key, id_global text, captureTime text, rating real,
        pick real default 0, copyName text, masterImage integer, fileFormat text);
    create table AgInternedExifCameraModel (id_local integer primary key, value text, searchIndex text);
    create table AgInternedExifLens (id_local integer primary key, value text, searchIndex text);
    create table AgHarvestedExifMetadata (id_local integer primary key, image integer, cameraModelRef integer,
        lensRef integer, focalLength real, aperture real, hasGPS integer, gpsLatitude real, gpsLongitude real);
    """)
    cams, lens = {}, {}

    def intern(tbl, d, v):
        if v is None:
            return None
        if v not in d:
            d[v] = len(d) + 1
            con.execute(f"insert into {tbl}(id_local,value,searchIndex) values (?,?,?)", (d[v], v, v.lower()))
        return d[v]

    for i, r in enumerate(recs, 1):
        pick = -1 if r["rejected"] else (1 if r["picked"] else 0)
        con.execute("insert into Adobe_images values (?,?,?,?,?,?,?,?)",
                    (i, f"G{i}", r["time"].strftime("%Y-%m-%dT%H:%M:%S"), r["rating"] or None, pick, None, None,
                     "RAW" if r["body"] == CAM else "JPG"))
        con.execute("insert into AgHarvestedExifMetadata values (?,?,?,?,?,?,?,?,?)",
                    (i, i, intern("AgInternedExifCameraModel", cams, r["body"]), intern("AgInternedExifLens", lens, r["lens"]),
                     r["focal"], None, int(r["lat"] is not None), r["lat"], r["lon"]))
    n = len(recs)
    # decoys: a virtual copy of image 1 and a video; ingest must ignore both
    con.execute("insert into Adobe_images values (?,?,?,?,?,?,?,?)",
                (n + 1, "Gvc", "2026-02-14T10:00:00", None, 0, "Copy 1", 1, "RAW"))
    con.execute("insert into Adobe_images values (?,?,?,?,?,?,?,?)",
                (n + 2, "Gvid", "2026-02-14T10:05:00", None, 0, None, None, "VIDEO"))
    con.commit()
    con.close()


def write_csv(path: Path, recs: list[dict]):
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["SourceFile", "DateTimeOriginal", "Model", "LensModel", "FocalLength", "Rating", "Pick", "GPSLatitude", "GPSLongitude"])
        for i, r in enumerate(recs, 1):
            w.writerow([f"/fixture/IMG_{i:05d}.jpg", r["time"].strftime("%Y:%m:%d %H:%M:%S"), r["body"] or "", r["lens"] or "",
                        f'{r["focal"]:.1f} mm' if r["focal"] else "",
                        -1 if r["rejected"] else (r["rating"] or ""), 1 if r["picked"] else "",
                        f'{r["lat"]:.6f}' if r["lat"] is not None else "", f'{r["lon"]:.6f}' if r["lon"] is not None else ""])


def build(dirpath: Path):
    dirpath.mkdir(parents=True, exist_ok=True)
    recs = synth()
    write_lrcat(dirpath / "sample.lrcat", recs)
    write_csv(dirpath / "sample.csv", recs)
    return recs
