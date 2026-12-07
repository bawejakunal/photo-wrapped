"""Build a nested folder + Google Takeout-style zip for import tests."""
from __future__ import annotations

import json
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PHOTOS = ROOT / "web" / "fixtures" / "photos"
OUT = ROOT / "web" / "fixtures" / "import"
FOLDER = OUT / "folder"
ZIP_PATH = OUT / "takeout.zip"
ZIP2_PATH = OUT / "takeout-extra.zip"

# 2026-04-01 15:00:00 UTC — distinctive sidecar time (no matching EXIF in sample)
SIDECAR_TS = int(datetime(2026, 4, 1, 15, 0, 0, tzinfo=timezone.utc).timestamp())
TOKYO = (35.6762, 139.6503)


def sidecar_json(title: str, timestamp: int | None, lat: float | None, lon: float | None) -> dict:
    geo = {
        "latitude": float(lat or 0.0),
        "longitude": float(lon or 0.0),
        "altitude": 0.0,
        "latitudeSpan": 0.0,
        "longitudeSpan": 0.0,
    }
    data: dict = {"title": title, "geoData": geo, "geoDataExif": geo}
    if timestamp is not None:
        data["photoTakenTime"] = {
            "timestamp": str(timestamp),
            "formatted": datetime.fromtimestamp(timestamp, tz=timezone.utc).strftime(
                "%b %d, %Y, %I:%M:%S %p UTC"
            ),
        }
    return data


def write_json(path: Path, **kwargs) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(sidecar_json(**kwargs), indent=2) + "\n")


def copy_jpeg(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dest)


def write_nodate_jpeg(path: Path, src: Path) -> None:
    """Reuse a fixture JPEG that has no DateTimeOriginal."""
    copy_jpeg(src, path)


def add_zip(zf: zipfile.ZipFile, arcname: str, data: bytes) -> None:
    info = zipfile.ZipInfo(arcname)
    info.date_time = (2020, 1, 1, 0, 0, 0)  # stale zip mtime so sidecar time is obvious
    info.compress_type = zipfile.ZIP_DEFLATED
    zf.writestr(info, data)


def main() -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    FOLDER.mkdir(parents=True)

    gps = PHOTOS / "2026-03-15-0712-iphone-wide-gps.jpg"
    nested = PHOTOS / "2026-03-12-0800-iphone-wide-gps.jpg"
    no_gps = PHOTOS / "2026-01-04-1000-iphone-wide.jpg"
    extra = PHOTOS / "2026-06-01-1200-iphone-wide-gps.jpg"
    nodate_src = PHOTOS / "2026-03-10-1200-iphone-wide-nodate.jpg"
    for p in (gps, nested, no_gps, extra, nodate_src):
        if not p.exists():
            raise SystemExit(f"missing photo fixture {p.name} — run scripts/gen_photo_fixtures.py first")

    # Nested folder: album/day structure + a sidecar next to a nodate JPEG + junk
    copy_jpeg(gps, FOLDER / "Vacation" / "Day1" / gps.name)
    copy_jpeg(nested, FOLDER / "Vacation" / "Day2" / nested.name)
    nodate_folder = FOLDER / "Vacation" / "Day2" / "sidecar-only.jpg"
    write_nodate_jpeg(nodate_folder, nodate_src)
    write_json(
        nodate_folder.with_name(nodate_folder.name + ".json"),
        title="sidecar-only.jpg",
        timestamp=SIDECAR_TS,
        lat=TOKYO[0],
        lon=TOKYO[1],
    )
    (FOLDER / "Vacation" / "skip" / "notes.txt").parent.mkdir(parents=True, exist_ok=True)
    (FOLDER / "Vacation" / "skip" / "notes.txt").write_text("not a photo\n")
    (FOLDER / "Vacation" / "skip" / "not-an-image.jpg").write_text("this is not jpeg data\n")

    # Takeout zip: images + classic .json and supplemental-metadata.json
    nodate_bytes = nodate_folder.read_bytes()
    with zipfile.ZipFile(ZIP_PATH, "w") as zf:
        add_zip(zf, f"Takeout/Google Photos/Album/{gps.name}", gps.read_bytes())
        add_zip(
            zf,
            f"Takeout/Google Photos/Album/{gps.name}.json",
            json.dumps(sidecar_json(gps.name, 1_000_000_000, 1.0, 2.0)).encode(),
        )
        add_zip(zf, "Takeout/Google Photos/Album/sidecar-only.jpg", nodate_bytes)
        add_zip(
            zf,
            "Takeout/Google Photos/Album/sidecar-only.jpg.json",
            json.dumps(sidecar_json("sidecar-only.jpg", SIDECAR_TS, TOKYO[0], TOKYO[1])).encode(),
        )
        add_zip(zf, f"Takeout/Google Photos/Album/{no_gps.name}", no_gps.read_bytes())
        add_zip(
            zf,
            f"Takeout/Google Photos/Album/{no_gps.name}.json",
            json.dumps(sidecar_json(no_gps.name, None, 0.0, 0.0)).encode(),
        )
        add_zip(zf, f"Takeout/Google Photos/Vacation/Day1/{nested.name}", nested.read_bytes())
        add_zip(
            zf,
            f"Takeout/Google Photos/Vacation/Day1/{nested.name}.supplemental-metadata.json",
            json.dumps(sidecar_json(nested.name, None, 40.7128, -74.0060)).encode(),
        )
        add_zip(zf, "Takeout/Google Photos/Album/garbage.dng", b"not a real raw file")
        add_zip(zf, "Takeout/Google Photos/Album/notes.txt", b"ignore me")

    with zipfile.ZipFile(ZIP2_PATH, "w") as zf:
        add_zip(zf, f"Takeout/Google Photos/Extra/{extra.name}", extra.read_bytes())
        add_zip(
            zf,
            f"Takeout/Google Photos/Extra/{extra.name}.json",
            json.dumps(sidecar_json(extra.name, None, 48.8566, 2.3522)).encode(),
        )

    (OUT / "manifest.json").write_text(
        json.dumps(
            {
                "sidecarTimestamp": SIDECAR_TS,
                "sidecarDate": "2026-04-01 15:00:00",
                "tokyo": list(TOKYO),
                "zip": "takeout.zip",
                "zipExtra": "takeout-extra.zip",
                "folder": "folder",
            },
            indent=2,
        )
        + "\n"
    )
    print(f"wrote {ZIP_PATH.relative_to(ROOT)} + {ZIP2_PATH.name} + nested folder")


if __name__ == "__main__":
    main()
