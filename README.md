# Photo Wrapped

Spotify-Wrapped-style, screenshot-ready year-end cards built from your phone camera roll or Lightroom Classic catalog — **100% on-device in the browser**.

**Nothing is uploaded.** No backend, no account, no analytics, and zero external network calls after the static page loads.

## Two ways to use it

Open `https://bawejakunal.github.io/photo-wrapped/` (or run locally from `web/`):

1. **Phone** — Choose JPEG or HEIC photos from your camera roll (iOS Safari, Android Chrome, or desktop). Only EXIF headers are read (date, camera, lens, GPS); pixels stay local for the optional color palette card.
2. **Lightroom** — Choose a Lightroom Classic catalog (`.lrcat`) or an exiftool `.csv`. Catalogs parse off-main-thread using vendored SQLite WebAssembly (`sql.js`).

Then:
- Swipe through your year’s cards (Total, Busiest month/day, Gear/Camera mix, Keep rate for Lightroom, Favorite focal length, Golden hour / Night owl, Longest streak, Top locations by City/State/Country, Color palette, Summary).
- Tap the year pill (`2026 ▾`) to change year, add your name, set your golden-hour city (Lightroom), switch between **Posts** (`1080×1350`) and **Stories** (`1080×1920`), or download all cards as a ZIP.
- Tap **Share** (native Web Share API on mobile, or copy/download PNG + X / LinkedIn captions on desktop).

### exiftool CSV fallback

```bash
exiftool -csv -n -r -ext cr2 -ext cr3 -ext arw -ext nef -ext dng -ext jpg \
  -DateTimeOriginal -Model -LensModel -FocalLength -Rating -Pick \
  -GPSLatitude -GPSLongitude /path/to/photos > photos.csv
```

## Run locally & test

Requires **Node.js 22+**.

```bash
# Run tests
npm test

# Serve web/ locally (ES modules & WASM require HTTP, not file://)
npx --yes serve web -l 8765
```

## Privacy & vendored assets

All dependencies live locally in `web/vendor/` (`sql-wasm`, `jszip`, `html-to-image`, `exifr-lite`), fonts in `web/fonts/` (`BricolageGrotesque.woff2`, `Inter.woff2`), and the offline city gazetteer in `web/js/cities-data.js` (GeoNames, CC BY 4.0).

Do not commit a real Lightroom catalog or personal EXIF dump. `*.lrcat` is gitignored except the synthetic `web/fixtures/sample.lrcat`.

## GitHub Pages

The static `web/` directory deploys automatically to `/photo-wrapped/` via `.github/workflows/pages.yml` on every push to `main`. All paths in `web/` are relative.
