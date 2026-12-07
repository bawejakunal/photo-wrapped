"""Generate tiny JPEGs with synthetic EXIF for the phone-photos sample + tests."""
from __future__ import annotations

import json
from pathlib import Path

from PIL import Image
import piexif

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "fixtures" / "photos"

IPHONE = {
    "make": "Apple",
    "model": "iPhone 15 Pro",
    "wide": ("iPhone 15 Pro back triple camera 6.86mm f/1.78", 6.86, 24),
    "uw": ("iPhone 15 Pro back triple camera 2.22mm f/2.2", 2.22, 13),
    "tele": ("iPhone 15 Pro back triple camera 15.66mm f/2.8", 15.66, 77),
    "front": ("iPhone 15 Pro front camera 2.69mm f/1.9", 2.69, 23),
}
PIXEL = {
    "make": "Google",
    "model": "Pixel 8 Pro",
    "wide": ("Pixel 8 Pro back camera 6.9mm f/1.68", 6.9, 25),
    "uw": ("Pixel 8 Pro back camera 2.2mm f/2.2", 2.2, 14),
    "tele": ("Pixel 8 Pro back camera 18.6mm f/2.8", 18.6, 120),
    "front": ("Pixel 8 Pro front camera 1.95mm f/2.2", 1.95, 21),
}

SF = (37.7749, -122.4194)
NYC = (40.7128, -74.0060)

COLORS = {
    "red": (220, 64, 48),
    "orange": (240, 140, 40),
    "yellow": (240, 200, 60),
    "green": (60, 170, 90),
    "blue": (50, 110, 210),
    "purple": (140, 80, 200),
    "pink": (230, 90, 150),
    "gray": (120, 124, 128),
}


def gps_ifd(lat: float, lon: float) -> dict:
    def dms(v: float):
        v = abs(v)
        d = int(v)
        m = int((v - d) * 60)
        s = int(round((v - d - m / 60) * 3600 * 10000))
        return ((d, 1), (m, 1), (s, 10000))

    return {
        piexif.GPSIFD.GPSLatitudeRef: b"N" if lat >= 0 else b"S",
        piexif.GPSIFD.GPSLatitude: dms(lat),
        piexif.GPSIFD.GPSLongitudeRef: b"E" if lon >= 0 else b"W",
        piexif.GPSIFD.GPSLongitude: dms(lon),
    }


def write_jpeg(path: Path, color: tuple[int, int, int], spec: dict) -> None:
    img = Image.new("RGB", (12, 12), color)
    zeroth = {
        piexif.ImageIFD.Make: spec["make"].encode("ascii"),
        piexif.ImageIFD.Model: spec["model"].encode("ascii"),
        piexif.ImageIFD.Software: b"photo-wrapped-fixtures",
    }
    exif = {}
    dt = spec.get("datetime")
    if dt:
        raw = dt.encode("ascii")
        zeroth[piexif.ImageIFD.DateTime] = raw
        exif[piexif.ExifIFD.DateTimeOriginal] = raw
        exif[piexif.ExifIFD.DateTimeDigitized] = raw
    lens, focal, focal35 = spec["lens"]
    exif[piexif.ExifIFD.LensModel] = lens.encode("ascii")
    exif[piexif.ExifIFD.FocalLength] = (int(round(focal * 100)), 100)
    exif[piexif.ExifIFD.FocalLengthIn35mmFilm] = int(focal35)
    dump = {"0th": zeroth, "Exif": exif}
    if spec.get("gps"):
        dump["GPS"] = gps_ifd(*spec["gps"])
    img.save(path, "JPEG", quality=85, exif=piexif.dump(dump))


def shot(i, year, month, day, hour, minute, cam, kind, gps=None, color="blue", datetime=True):
    brand = IPHONE if cam == "iphone" else PIXEL
    name = f"{year}-{month:02d}-{day:02d}-{hour:02d}{minute:02d}-{cam}-{kind}"
    if gps:
        name += "-gps"
    if not datetime:
        name += "-nodate"
    name += ".jpg"
    dt = f"{year}:{month:02d}:{day:02d} {hour:02d}:{minute:02d}:00" if datetime else None
    last_mod = None
    if not datetime:
        import datetime as dtmod
        last_mod = int(dtmod.datetime(year, month, day, hour, minute, tzinfo=dtmod.timezone.utc).timestamp() * 1000)
    return {
        "file": name,
        "datetime": dt,
        "lastModified": last_mod,
        "make": brand["make"],
        "model": brand["model"],
        "lens": brand[kind][0],
        "focal": brand[kind][1],
        "focal35": brand[kind][2],
        "gps": list(gps) if gps else None,
        "color": color,
        "expect": {
            "lensKind": "front" if kind == "front" else {"uw": "ultra-wide", "wide": "wide", "tele": "telephoto"}[kind],
            "dateSource": "exif" if datetime else "file",
            "hasGps": bool(gps),
        },
        "_cam": cam,
        "_kind": kind,
        "_y": year, "_m": month, "_d": day, "_h": hour, "_mi": minute,
    }


def build() -> list[dict]:
    rows = []
    # 2026 — March is busiest; March 15 is busiest day (6); June 1–5 streak
    rows += [
        shot(0, 2026, 3, 15, 7, 12, "iphone", "wide", SF, "orange"),
        shot(1, 2026, 3, 15, 7, 40, "iphone", "uw", SF, "red"),
        shot(2, 2026, 3, 15, 12, 5, "iphone", "wide", SF, "yellow"),
        shot(3, 2026, 3, 15, 18, 10, "pixel", "wide", NYC, "blue"),
        shot(4, 2026, 3, 15, 18, 22, "iphone", "tele", SF, "purple"),
        shot(5, 2026, 3, 15, 23, 30, "iphone", "front", None, "pink"),
        shot(6, 2026, 3, 12, 8, 0, "iphone", "wide", SF, "orange"),
        shot(7, 2026, 3, 13, 9, 15, "iphone", "uw", None, "red"),
        shot(8, 2026, 3, 14, 13, 0, "pixel", "wide", NYC, "blue"),
        shot(9, 2026, 3, 16, 17, 30, "iphone", "wide", SF, "yellow"),
        shot(10, 2026, 3, 17, 11, 0, "iphone", "tele", None, "green"),
        shot(11, 2026, 3, 18, 19, 45, "pixel", "front", None, "pink"),
        shot(12, 2026, 1, 4, 10, 0, "iphone", "wide", None, "gray"),
        shot(13, 2026, 2, 14, 16, 20, "iphone", "uw", SF, "red"),
        shot(14, 2026, 4, 2, 7, 5, "pixel", "wide", NYC, "blue"),
        shot(15, 2026, 5, 20, 22, 10, "iphone", "front", None, "pink"),
        shot(16, 2026, 6, 1, 12, 0, "iphone", "wide", SF, "orange"),
        shot(17, 2026, 6, 2, 12, 5, "iphone", "wide", None, "yellow"),
        shot(18, 2026, 6, 3, 9, 0, "pixel", "uw", None, "green"),
        shot(19, 2026, 6, 4, 18, 0, "iphone", "tele", SF, "purple"),
        shot(20, 2026, 6, 5, 8, 30, "iphone", "wide", None, "orange"),
        shot(21, 2026, 7, 4, 13, 0, "pixel", "tele", NYC, "blue"),
        shot(22, 2026, 8, 12, 15, 0, "iphone", "uw", None, "red"),
        shot(23, 2026, 9, 1, 11, 11, "iphone", "wide", SF, "yellow"),
        shot(24, 2026, 10, 31, 21, 0, "iphone", "front", None, "pink"),
        shot(25, 2026, 11, 8, 10, 0, "pixel", "wide", None, "gray"),
        shot(26, 2026, 12, 25, 9, 0, "iphone", "wide", SF, "orange"),
        shot(27, 2026, 12, 25, 9, 20, "iphone", "tele", None, "purple"),
        shot(28, 2026, 4, 18, 6, 40, "iphone", "uw", None, "green"),
        shot(29, 2026, 5, 1, 17, 10, "pixel", "front", NYC, "pink"),
        # no DateTimeOriginal — lastModified fallback
        shot(30, 2026, 3, 10, 12, 0, "iphone", "wide", None, "gray", datetime=False),
        shot(31, 2026, 7, 22, 12, 0, "pixel", "uw", None, "blue", datetime=False),
    ]
    # 2025 for YoY
    rows += [
        shot(32, 2025, 2, 2, 11, 0, "iphone", "wide", SF, "orange"),
        shot(33, 2025, 3, 3, 8, 0, "iphone", "uw", None, "red"),
        shot(34, 2025, 5, 5, 18, 0, "pixel", "wide", NYC, "blue"),
        shot(35, 2025, 6, 6, 12, 0, "iphone", "tele", None, "purple"),
        shot(36, 2025, 7, 7, 23, 0, "iphone", "front", None, "pink"),
        shot(37, 2025, 8, 8, 10, 0, "pixel", "wide", None, "green"),
        shot(38, 2025, 9, 9, 7, 30, "iphone", "wide", SF, "yellow"),
        shot(39, 2025, 11, 11, 16, 0, "iphone", "uw", None, "gray"),
    ]
    return rows


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.jpg"):
        old.unlink()
    rows = build()
    manifest = []
    for row in rows:
        path = OUT / row["file"]
        spec = {
            "make": row["make"],
            "model": row["model"],
            "lens": (row["lens"], row["focal"], row["focal35"]),
            "datetime": row["datetime"],
            "gps": tuple(row["gps"]) if row["gps"] else None,
        }
        write_jpeg(path, COLORS[row["color"]], spec)
        public = {k: v for k, v in row.items() if not k.startswith("_")}
        manifest.append(public)
    (OUT / "manifest.json").write_text(json.dumps({"files": manifest}, indent=2) + "\n")
    print(f"wrote {len(manifest)} JPEGs → {OUT}")


if __name__ == "__main__":
    main()
