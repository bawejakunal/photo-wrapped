# AGENTS.md

Instructions and conventions for AI coding agents working in `photo-wrapped`.

## Project Overview

**Photo Wrapped** is a **100% static, web-only** app that generates screenshot-ready single-year photography wrapped cards (`1080×1350` Posts and `1080×1920` Stories) entirely in the browser.

- **Two upload sources only**:
  1. **Phone**: image files (`JPEG`/`HEIC` camera roll photos — EXIF headers only). Desktop folder picker and Google Takeout `.zip` files are extra ways into this same Phone source.
  2. **Lightroom**: Classic `.lrcat` SQLite catalog or exiftool `.csv`.
- **Single-year focus**: One wrapped year per deck (no multi-year comparison).
- **Deployment**: Static files in `web/`, auto-deployed to GitHub Pages at `/photo-wrapped/` via `.github/workflows/pages.yml` on every push to `main`.

## Core Invariants (Do Not Break)

1. **100% On-Device / Zero Uploads / Zero External Network Calls**
   - After static files load from the same origin, the browser app must make **zero** network requests to third-party domains (no CDNs, no Google Fonts, no analytics, no remote reverse-geocoding APIs).
   - All runtime dependencies, fonts, and the offline world-cities gazetteer (`web/js/cities-data.js`) are vendored locally in `web/`. Whenever you add or upgrade a vendored library, update `web/vendor/README.md` (package, version, license) and keep its license file alongside it.
   - Phone photo parsing reads EXIF headers only (chunked via `exifr-lite`); pixel decoding is strictly optional (color palette) and stays local to the browser.

2. **GitHub Pages Subpath Compatibility**
   - The site is hosted at `/photo-wrapped/` (project Pages).
   - Always use **relative paths** in `web/` (`vendor/sql-wasm.wasm`, `fonts/Inter.woff2`, `fixtures/sample.lrcat`). Never use root-absolute `/...` paths or `<base href>`.

3. **No Build Step / Vanilla Web Only**
   - `web/` runs directly as vanilla HTML, CSS, and native ES modules (no bundler, no TypeScript, no Python). Keep edits directly deployable from `web/`.
   - Root `package.json` sets `"type": "module"` for Node ESM test scripts; `web/vendor/package.json` intentionally sets `{ "type": "commonjs" }` so Node tests can `require()` `web/vendor/sql-wasm.js`. Do not remove it.

4. **Keep the Product Simple**
   - Two upload paths only: **Phone** (image files) and **Lightroom** (`.lrcat` or `.csv`).
   - Keep **Edit / Export** minimal (Year, Your name, Golden-hour city for Lightroom, Format, Download ZIP, Start over).
   - Single-year wrapped only (no previous-year comparison).

5. **Privacy & Git Hygiene**
   - **Never commit real catalogs, personal EXIF exports, or personal photos.** `.gitignore` blocks `*.lrcat`, `*.lrcat-data`, and `real-input/` (only synthetic `web/fixtures/sample.lrcat` is tracked).

6. **Honest Provenance & Graceful Degradation**
   - Never fabricate missing stats. Cards render `SAMPLE DATA` chips when `meta.label !== "real"` and omit chips when `meta.label === "real"`.
   - Missing optional fields (no lens metadata, no cull/reject flags, stripped GPS, phone-only year) must degrade cleanly rather than throwing or showing misleading numbers.

## Repository Layout

```text
web/                        # Static GitHub Pages site (deployed verbatim)
├── index.html              # Single-page shell (landing, carousel, edit/share dialogs)
├── style.css               # Page chrome + 1080px-authored archival print & film-stock card palettes
├── app.js                  # UI orchestration, Phone & Lightroom ingest, PNG/ZIP export, share
├── cards.js                # Pure card HTML/SVG rendering & responsive --s scaling
├── og-card.png             # 1200×630 OpenGraph / Twitter social preview image
├── js/
│   ├── ingest.js           # .lrcat (sql.js) & exiftool CSV parsing
│   ├── catalog-worker.js   # Off-main-thread classic worker for lazy sql.js .lrcat parsing
│   ├── stats.js            # Single-year stats aggregation (Lightroom + phone)
│   ├── sun.js              # NOAA/Meeus sunrise/sunset + IANA/offset TZ + naive civil dates
│   ├── devices.js          # Camera / phone / glasses model classifier
│   ├── round.js            # Half-to-even rounding & modulo helpers
│   ├── places.js           # Offline GPS → City, State, Country resolver
│   ├── cities-data.js      # Bundled offline GeoNames world-cities gazetteer (CC BY 4.0)
│   ├── exif.js             # Header-only EXIF reader using vendored exifr-lite
│   ├── phone-lens.js       # Phone lens string & 35mm-eq classifier
│   ├── photos.js           # Chunked phone-photo ingest (Web Worker + main-thread fallback)
│   ├── photos-worker.js    # Module Web Worker for non-blocking EXIF parsing
│   ├── folder.js           # Directory picker, DataTransfer folder drop, platform picker hint
│   ├── takeout.js          # Google Takeout JSON sidecar date/GPS merge
│   ├── zip-import.js       # Sequential JSZip ingest of Takeout archives
│   ├── palette.js          # Optional on-device dominant color palette via createImageBitmap
│   └── share.js            # Share captions, iOS-safe Web Share payloads, X/LinkedIn URLs
├── vendor/                 # Vendored third-party libs (sql-wasm, jszip, html-to-image, exifr-lite)
├── fonts/                  # Vendored subsetted BricolageGrotesque.woff2 & Inter.woff2
└── fixtures/               # Bundled synthetic sample.lrcat, sample.csv, and sample phone JPEGs

tests/js/
├── catalog.test.mjs        # Lightroom .lrcat, CSV, stats, sun TZ, devices, and places tests
├── share.test.mjs          # Unit tests for web/js/share.js
├── photos.test.mjs         # End-to-end EXIF → stats tests on synthetic phone JPEGs
└── import.test.mjs         # Takeout sidecars, zip/folder ingest, small-sample card gating
```

## Development & Testing Commands

Requires **Node.js 22+** (matches `.github/workflows/test.yml`).

```bash
# Run full test suite
npm test

# Individual test suites
node tests/js/catalog.test.mjs
node tests/js/share.test.mjs
node tests/js/photos.test.mjs
node tests/js/import.test.mjs

# Run web app locally (use any static HTTP server; ES modules & WASM fail over file://)
npx --yes serve web -l 8765
# or:
python3 -m http.server -d web --bind 127.0.0.1 8765
```

## Coding & UI Best Practices

- **Security / XSS**: EXIF fields (`Model`, `LensModel`, `Make`), CSV columns, filenames, and user inputs (`#owner`, `#locname`) are untrusted. Always escape strings with `esc()` (`cards.js`) or `escapeHtml()` (`app.js`) before inserting into `innerHTML`.
- **Card Authoring & PNG Export**:
  - Cards in `web/cards.js` / `web/style.css` are authored in native `1080×1350` (`portrait` / Posts) and `1080×1920` (`story` / Stories) pixels and scaled down visually using `--s`.
  - Cards use semantic surface/ink/accent CSS custom properties (`--bg`, `--ink`, `--ink2`, `--ink3`, `--a`, `--rule`, `--surface`, `--bar-off`) across light archival paper and dark matte film-stock palettes — avoid hardcoded white fills inside SVGs.
  - PNG export clones the card into `#capture-stage` at `transform: none` (`1080×H`) and captures via `html-to-image` (`SVG <foreignObject>`). Always visually verify exported PNGs on both light and dark cards after visual edits.
- **Mobile-First UX**:
  - Single-card horizontal scroll-snap on phones (`390×844` baseline), sticky bottom actions (`Share`, `Download`, format toggle), and compact `<dialog>` sheets for Edit/Export and Share.
  - Keep touch targets comfortable (aim for ≥36–44 px height) and avoid horizontal page overflow.
  - Close modals cleanly when loading new data or starting over.

## Pre-Commit Verification Checklist

Before finishing a change:
1. Run `npm test` and confirm all JS test suites (`catalog.test.mjs`, `share.test.mjs`, `photos.test.mjs`, `import.test.mjs`) pass.
2. Add or update tests in `tests/js/` for any new ingest rule, stat, geocoding, device classifier, or share helper.
3. Smoke-test `web/` in a real browser (desktop and mobile ~`390×844` viewport):
   - Verify 0 console errors, 0 failed network requests, and 0 third-party requests.
   - Exercise both **Phone** sample and **Lightroom** sample, Edit/Export controls, Share/Download PNG, and format switching (`Posts` ↔ `Stories`).
4. Run `git status` to ensure no real catalog/EXIF/temp files were left behind.
