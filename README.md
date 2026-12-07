# Photo Wrapped

Spotify-Wrapped-style, screenshot-ready cards built from a year of Lightroom / EXIF data.

**In the browser (this is the public site):** **Choose photos** from your camera roll (JPEG/HEIC, including iOS Safari and Android Chrome pickers), **Choose a folder** on desktop, or **Choose zip** for a Google Takeout (Google Photos) export. You can also drop a Lightroom Classic catalog (`.lrcat`, SQLite). Photos are read for EXIF only (plus Takeout JSON sidecars when EXIF is missing); catalogs are parsed with sql.js (SQLite WASM). Stats stay on-device and cards render at 1080×1350 and 1080×1920. You can also drop an exiftool CSV. **Nothing is uploaded** — no backend, no analytics, no network calls after the page’s static files have loaded.

A Python CLI still exists for local ingest / a loopback server / headless PNG export.

## Use it in the browser

Open `web/index.html` via a local static server (or the GitHub Pages URL once enabled):

```bash
# from this repo
python3 -m http.server -d web 8765
# or, after `uv tool install -e .`:
photo-wrapped serve          # http://127.0.0.1:8765/  (loopback only)
```

Then:

1. **Choose photos** (camera roll JPEG/HEIC), **Choose a folder** (desktop; hidden on iOS), **Choose zip** (Google Takeout, one or more `.zip` files), *or* drop `Lightroom Catalog.lrcat` (quit Lightroom first and copy the file) or an exiftool CSV. Browsers have no select-all: on iOS tap then drag across rows; on Android long-press then drag. A few dozen to a few hundred photos is enough — streak / year-over-year / Places cards hide when the sample is too thin.
2. Pick the wrapped year (defaults to the latest year in the files) and a comparison year.
3. Optionally set the golden-hour fallback location (Lightroom only: used when a photo has no GPS) and the name on the cards. Phone photos use GPS sun times when present, otherwise clock time.
4. Download each card as PNG, or **Download all** as a ZIP, in 4:5 (1080×1350) and 9:16 (1080×1920).

**Try sample** loads the bundled synthetic `fixtures/sample.lrcat` so the page works with no catalog of your own. Cards show a **SAMPLE DATA** chip only for that sample, never for a file you dropped.

The page is **mobile-first**: one card at a time, swipe (or arrow keys), Share via the Web Share API where the browser can attach a PNG, otherwise copy-image / download plus X and LinkedIn caption links. Default format is **4:5**; **Stories** is 9:16. Year, name, golden-hour city and ZIP export live in **Edit / Export** (tap the year).

A catalog is loaded entirely into memory; very large `.lrcat` files may run out of memory on a phone — the page warns before trying.

### Privacy

Everything runs on-device. Vendor copies of sql.js, JSZip, html-to-image, exifr (lite), and the fonts live in this repo (`web/vendor/`, `web/fonts/`). Your photos and catalog never leave the tab. EXIF is read from header bytes only; image pixels are decoded only for an optional color-palette card, and only in this browser.

### exiftool CSV fallback

Same columns the Python CSV ingest accepts. Reject flags only exist if Lightroom wrote them to XMP:

```bash
exiftool -csv -n -r -ext cr2 -ext cr3 -ext arw -ext nef -ext dng -ext jpg \
  -DateTimeOriginal -Model -LensModel -FocalLength -Rating -Pick \
  -GPSLatitude -GPSLongitude /path/to/photos > photos.csv
```

## Python CLI

```bash
uv tool install -e . --force      # gives you `photo-wrapped` on PATH
```

```bash
photo-wrapped fixtures                      # (re)generate synthetic fixtures + demo/fixture stats files
photo-wrapped serve                         # → http://127.0.0.1:8765/   (loopback only)
photo-wrapped render                        # PNGs → cards-png/portrait-1080x1350/ and story-1080x1920/

photo-wrapped ingest "/path/to/Lightroom Catalog.lrcat"            # → web/data/stats.json, label=real
photo-wrapped ingest photos.csv --year 2026 --prev-year 2025
photo-wrapped render
```

`ingest` flags: `--year`, `--prev-year`, `--out`, `--label real|fixture`, `--lat/--lon/--location` (golden-hour fallback location, default San Francisco).

Headless export still uses query params: `?data=data/stats.fixture-2026.json`, `?export=1&format=story` (unscaled, no chrome).

## GitHub Pages

The site is the `web/` folder, meant to be served at **`/photo-wrapped/`** (project Pages). Paths are relative; do not set a `<base href>`.

To enable (repo admin):

1. **Settings → Pages**
2. **Build and deployment → Source:** GitHub Actions
3. The workflow `.github/workflows/pages.yml` deploys `web/` on every push to `main` (and via *Run workflow*).
4. The site will be `https://<user>.github.io/photo-wrapped/`

Do not commit a real Lightroom catalog or EXIF dump. `*.lrcat` is gitignored except the synthetic `fixtures/sample.lrcat` / `web/fixtures/sample.lrcat`.

## Data

| file | what |
|---|---|
| `data/real/photo-timeline-aggregates.json` | **Real** monthly aggregates scraped from Kunal's public https://bawejakunal.github.io/photo-timeline/ (month × source × device × count × rejected). The public page does **not** load this. |
| `fixtures/sample.lrcat`, `fixtures/sample.csv` | **Synthetic** (seeded) Lightroom-schema SQLite + exiftool-style CSV. Copied into `web/fixtures/` for the in-browser sample button. |
| `web/fixtures/photos/*.jpg` | **Synthetic** 12×12 JPEGs with iPhone/Pixel EXIF (lens strings, 35mm equivalent, some GPS, some file-date fallbacks). Regenerated by `scripts/gen_photo_fixtures.py`. |
| `web/fixtures/import/` | Nested folder + Takeout-style zip (JPEGs + `.json` sidecars). Regenerated by `scripts/gen_import_fixtures.py`. |
| `web/data/stats.json` | **Demo** mix used only by the local CLI (`?data=`). |

## How stats are defined

- **Lightroom catalog**: `Adobe_images` ⨝ `AgHarvestedExifMetadata` ⨝ `AgInternedExifCameraModel` / `AgInternedExifLens`.
  Virtual copies (`copyName` set) and videos are dropped. `pick = -1` → rejected, `1` → picked.
- **Keep rate** = not rejected ÷ total. `null` when nothing that year was culled.
- **Golden hour** = capture time within 60 min after sunrise or before sunset, NOAA sun equation. Lightroom: per-photo GPS if present, else a user-adjustable default city. Phone photos: GPS sun times only when coordinates exist; otherwise 6–8am / 5–7pm by the camera clock, with a note. Camera clock is assumed local civil time.
- **Favorite focal length** = most common rounded focal length on cameras (phone/glasses focal lengths are excluded).
- **Streak** = longest run of consecutive calendar days with ≥1 photo inside the year. Phone photos hide the streak card when the run is under 3 days or there are fewer than 4 active days.
- **Places** (phone photos) = GPS clusters, hidden below 8 geotagged photos or when GPS share is under 10%.
- **Year-over-year** (phone photos) is hidden unless the previous year has ≥8 photos and the current year has ≥15.
- **Phone-only year** (no dedicated-camera frames): title becomes "pocket year"; lens/focal/keep cards fall back to honest explanatory states.

The TypeScript-free JS port (`web/js/ingest.js`, `stats.js`, `sun.js`, `devices.js`) is checked against the Python ingest on both fixtures.

## Tests

```bash
uv run --with pytest --with-editable . pytest -q
node tests/js/compare.mjs       # browser stats == Python stats on sample.lrcat and sample.csv
node tests/js/share.test.mjs
node tests/js/photos.test.mjs   # EXIF → stats on synthetic phone JPEGs
node tests/js/import.test.mjs   # Takeout sidecars, zip/folder ingest, small-sample card gating
```
