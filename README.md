# Photo Wrapped

Spotify-Wrapped-style, screenshot-ready cards built from a year of Lightroom / EXIF data.
Python ingests a catalog → `stats.json`; a dependency-free static page renders 9 cards from it; headless Chrome
exports each card to PNG (1080×1350 and 1080×1920). **Local only** — nothing is deployed or pushed.

## Install (CLI on PATH via uv)

```bash
uv tool install -e . --force      # gives you `photo-wrapped` on PATH
```

## Run

```bash
photo-wrapped fixtures                      # (re)generate synthetic fixtures + demo/fixture stats files
photo-wrapped serve                         # → http://127.0.0.1:8765/   (loopback only)
photo-wrapped render                        # PNGs → cards-png/portrait-1080x1350/ and story-1080x1920/

# the real thing (2026 is the default year; 2025 the year-over-year comparison)
photo-wrapped ingest "/path/to/Lightroom Catalog.lrcat"            # → web/data/stats.json, label=real
photo-wrapped ingest photos.csv --year 2026 --prev-year 2025        # exiftool CSV works too
photo-wrapped render
```

`ingest` flags: `--year`, `--prev-year`, `--out`, `--label real|fixture`, `--lat/--lon/--location` (golden-hour
fallback location, default San Francisco).

Page query params: `?data=data/stats.fixture-2026.json`, `?export=1&format=story` (unscaled, no chrome).
The header dropdown switches between every `web/data/stats*.json`.

## Data

| file | what |
|---|---|
| `data/real/photo-timeline-aggregates.json` | **Real** monthly aggregates scraped from Kunal's public https://bawejakunal.github.io/photo-timeline/ (month × source × device × count × rejected). No lens/focal/day/time data. |
| `fixtures/sample.lrcat`, `fixtures/sample.csv` | **Synthetic** (seeded, made up) Lightroom-schema SQLite + exiftool-style CSV. Planted truths are asserted in `tests/`. |
| `web/data/stats.json` | **Demo** = real aggregates overlaid with sample values for what the aggregates lack. Every field has a `provenance` tag (`real`/`sample`/`fixture`); cards show a "SAMPLE DATA" chip for any non-real field, and the page shows a banner. Chips disappear when `meta.label == "real"`. |
| `web/data/stats.fixture-2026.json` | Full fixture ingest. |
| `web/data/stats.fixture-2025-phone-only.json` | Fixture ingest of the phone-only year, to exercise graceful degradation. |

## How stats are defined

- **Lightroom catalog**: `Adobe_images` ⨝ `AgHarvestedExifMetadata` ⨝ `AgInternedExifCameraModel` / `AgInternedExifLens`.
  Virtual copies (`copyName` set) and videos are dropped. `pick = -1` → rejected, `1` → picked. Opened read-only.
- **Keep rate** = not rejected ÷ total (same definition as the timeline site). `null` when nothing that year was culled.
- **Golden hour** = capture time within 60 min after sunrise or before sunset, NOAA sun equation. Uses per-photo GPS
  if present, else San Francisco. Camera clock is assumed local civil time. Approximate (±a few min).
- **Favorite focal length** = most common rounded focal length on cameras (phone/glasses focal lengths are excluded).
- **Streak** = longest run of consecutive calendar days with ≥1 photo inside the year.
- **Phone-only year** (no dedicated-camera frames): title becomes "pocket year", lens/focal/keep cards fall back to
  honest explanatory states, YoY says "back behind the camera" when the next year has a camera.

## Real input needed

Best: a copy of the Lightroom Classic catalog (`.lrcat`, SQLite) — it holds the reject/pick flags, lens and
GPS. Quit Lightroom, copy `Lightroom Catalog.lrcat` (default `~/Pictures/Lightroom/` on macOS), and
`photo-wrapped ingest` it. Alternative: an exiftool CSV (reject flags only present if Lightroom wrote XMP):

```bash
exiftool -csv -n -r -ext cr2 -ext cr3 -ext arw -ext nef -ext dng -ext jpg \
  -DateTimeOriginal -Model -LensModel -FocalLength -Rating -GPSLatitude -GPSLongitude /path/to/photos > photos.csv
```

Real inputs (`*.lrcat`, `real-input/`) are git-ignored; only the synthetic `fixtures/sample.lrcat` is tracked.

## Tests

```bash
uv run --with pytest --with-editable . pytest -q
```
