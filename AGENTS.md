# AGENTS.md

Instructions and conventions for AI coding agents working in `photo-wrapped`.

## Project Overview

**Photo Wrapped** generates Spotify-Wrapped-style, screenshot-ready year-end cards (`1080×1350` 4:5 and `1080×1920` 9:16 Stories) for photographers from camera-roll photos (JPEG/HEIC EXIF), Lightroom Classic catalogs (`.lrcat` SQLite), or exiftool CSVs.

- **Public web app**: static files in `web/`, deployed automatically to GitHub Pages at `/photo-wrapped/` via `.github/workflows/pages.yml` on every push to `main`.
- **Python CLI**: `src/photo_wrapped/` (`photo-wrapped` entry point) for local ingest, fixture generation, loopback serving, and Playwright headless PNG rendering.

## Core Invariants (Do Not Break)

1. **100% On-Device / Zero Uploads / Zero External Network Calls**
   - After static files load from the same origin, the browser app must make **zero** network requests to third-party domains (no CDNs, no Google Fonts, no analytics, no remote reverse-geocoding APIs).
   - All runtime dependencies and fonts are vendored locally in `web/vendor/` and `web/fonts/`. Whenever you add or upgrade a vendored dependency, update `web/vendor/README.md` (package, version, license) and keep its license file alongside it.
   - Phone photo parsing reads EXIF headers only (chunked via `exifr-lite`); pixel decoding is strictly optional (e.g., color palette) and stays local to the browser.

2. **GitHub Pages Subpath Compatibility**
   - The site is hosted at `/photo-wrapped/` (project Pages).
   - Always use **relative paths** in `web/` (`vendor/sql-wasm.wasm`, `fonts/Inter.woff2`, `fixtures/sample.lrcat`). Never use root-absolute `/...` paths or `<base href>`.

3. **No Build Step in `web/`**
   - `web/` runs directly as vanilla HTML, CSS, and native ES modules (no bundler, no TypeScript transpilation). Keep edits directly deployable from `web/`.
   - Root `package.json` sets `"type": "module"` for Node ESM test scripts; `web/vendor/package.json` intentionally sets `{ "type": "commonjs" }` so Node tests can `require()` `web/vendor/sql-wasm.js`. Do not remove it.

4. **JS ↔ Python Stats Parity**
   - `web/js/{ingest,stats,sun,devices}.js` is the browser port of `src/photo_wrapped/{ingest,stats,sun,devices}.py`.
   - `tests/js/compare.mjs` enforces **exact deep equality** between JS and Python outputs on `fixtures/sample.lrcat` and `fixtures/sample.csv`.
   - Preserve naive local civil timestamps (stored in UTC fields of `Date` via `naive()` in `web/js/sun.js`) and Python half-to-even rounding (`pyRound()` in `web/js/round.js`).
   - Any change to catalog ingest, stats computation, sun equations, or device classification must be kept in sync across Python and JS (or intentionally scoped to browser-only features like `source.kind === "photos"` without breaking catalog parity).

5. **Privacy & Git Hygiene**
   - **Never commit real catalogs, personal EXIF exports, or personal photos.** `.gitignore` blocks `*.lrcat`, `*.lrcat-data`, `real-input/`, and `web/data/stats.real*.json` (only synthetic `fixtures/sample.lrcat` and `web/fixtures/sample.lrcat` are tracked).
   - Keep `fixtures/sample.{lrcat,csv}` and `web/fixtures/sample.{lrcat,csv}` identical (`tests/js/compare.mjs` verifies this; `photo-wrapped fixtures` automatically syncs both).

6. **Honest Provenance & Graceful Degradation**
   - Never fabricate missing stats. Cards render `SAMPLE DATA` chips when `meta.label !== "real"` and omit chips when `meta.label === "real"`.
   - Missing optional fields (no lens metadata, no cull/reject flags, stripped GPS, missing prior year, phone-only year) must degrade cleanly rather than throwing or showing misleading numbers.

## Repository Layout

```text
web/                        # Static GitHub Pages site (deployed verbatim)
├── index.html              # Single-page shell (landing, carousel, edit/share dialogs)
├── style.css               # Page chrome + 1080px-authored card styles & palettes
├── app.js                  # UI orchestration, file/photo ingest, PNG/ZIP export, share
├── cards.js                # Pure card HTML/SVG rendering & responsive --s scaling
├── js/
│   ├── ingest.js           # .lrcat (sql.js) & exiftool CSV parsing
│   ├── catalog-worker.js   # Off-main-thread classic worker for lazy sql.js .lrcat parsing
│   ├── stats.js            # Year stats aggregation (mirrors stats.py + phone extensions)
│   ├── sun.js              # NOAA/Meeus sunrise/sunset + naive civil date helpers
│   ├── devices.js          # Camera / phone / glasses model classifier
│   ├── round.js            # Python-compatible round-half-to-even & modulo
│   ├── exif.js             # Header-only EXIF reader using vendored exifr-lite
│   ├── phone-lens.js       # Phone lens string & 35mm-eq classifier
│   ├── photos.js           # Chunked phone-photo ingest (Web Worker + main-thread fallback)
│   ├── photos-worker.js    # Module Web Worker for non-blocking EXIF parsing
│   ├── palette.js          # Optional on-device dominant color palette via createImageBitmap
│   └── share.js            # Share captions, Web Share helpers, X/LinkedIn intent URLs
├── vendor/                 # Vendored third-party libs (sql-wasm, jszip, html-to-image, exifr-lite)
├── fonts/                  # Vendored subsetted BricolageGrotesque.woff2 & Inter.woff2
├── fixtures/               # Bundled synthetic .lrcat, .csv, and sample phone JPEGs
└── data/                   # CLI/demo stats JSON files + manifest.json

src/photo_wrapped/          # Python CLI package (requires Python >= 3.10, managed with uv)
├── cli.py                  # Subcommands: ingest | demo | fixtures | serve | render
├── ingest.py               # Read-only SQLite .lrcat & exiftool CSV reader
├── stats.py                # Stats computation
├── sun.py                  # Sunrise/sunset equation
├── devices.py              # Device classifier
├── demo.py                 # Mixes data/real/photo-timeline-aggregates.json + sample overlay
├── fixtures.py             # Seeded synthetic .lrcat + .csv generator
└── render.py               # Loopback HTTP server + Playwright headless PNG exporter

scripts/
└── gen_photo_fixtures.py   # Regenerates web/fixtures/photos/*.jpg + manifest.json (Pillow + piexif)

tests/
├── test_ingest.py          # Pytest suite for Python ingest, stats, sun, demo
└── js/
    ├── compare.mjs         # Cross-checks JS stats against Python on fixtures
    ├── share.test.mjs      # Unit tests for web/js/share.js
    └── photos.test.mjs     # End-to-end EXIF → stats tests on synthetic phone JPEGs
```

## Development & Testing Commands

Requires **Python 3.10+**, **`uv`**, and **Node.js 22+** (matches `.github/workflows/test.yml`).

```bash
# Run full test suite (Python + all JS tests)
npm test

# Individual test suites
npm run test:py                                     # uv run --with pytest --with-editable . pytest -q
npm run test:js                                     # compare.mjs + share.test.mjs + photos.test.mjs
node tests/js/compare.mjs
node tests/js/share.test.mjs
node tests/js/photos.test.mjs

# Run web app locally (use an HTTP server; ES modules & WASM fail over file://)
python3 -m http.server -d web 8765
# or via CLI (binds to 127.0.0.1 only):
uv run --with-editable . photo-wrapped serve

# Regenerate synthetic fixtures (also syncs web/fixtures/)
uv run --with-editable . photo-wrapped fixtures

# Regenerate synthetic phone photo fixtures
uv run --with pillow --with piexif python scripts/gen_photo_fixtures.py

# Render cards headlessly via Playwright (requires local Chrome/Chromium)
uv run --with-editable . photo-wrapped render
```

## Coding & UI Best Practices

- **Security / XSS**: EXIF fields (`Model`, `LensModel`, `Make`), CSV columns, filenames, and user inputs (`#owner`, `#locname`) are untrusted. Always escape strings with `esc()` (`cards.js`) or `escapeHtml()` (`app.js`) before inserting into `innerHTML`.
- **Card Authoring & PNG Export**:
  - Cards in `web/cards.js` / `web/style.css` are authored in native `1080×1350` (`4:5`) and `1080×1920` (`story`) pixels and scaled down visually using `--s`.
  - PNG export clones the card into `#capture-stage` at `transform: none` (`1080×H`) and captures via `html-to-image` (`SVG <foreignObject>`). Be cautious with CSS properties that behave poorly in `<foreignObject>` (especially in Safari/WebKit), and test both `4:5` and `Stories` PNG output after visual edits.
  - Remember headless export query mode (`?export=1&format=story&data=data/stats.json`) used by `photo-wrapped render`.
- **Mobile-First UX**:
  - Primary interaction is single-card horizontal scroll-snap on phones (`390×844` baseline), with sticky bottom actions (`Share`, `Download`, format toggle) and `<dialog>` sheets for Edit/Export and Share.
  - Keep touch targets comfortable (aim for ≥40–44 px height) and avoid horizontal page overflow.
  - Close modals cleanly when an action inside a modal loads new data or navigates state.
- **Large Files & Memory**:
  - Never block the main thread for thousands of files; keep EXIF parsing chunked / in `photos-worker.js`.
  - Release references to large `ArrayBuffer`s / `File` lists when no longer needed so mobile browsers don't OOM.

## Pre-Commit Verification Checklist

Before finishing a change:
1. Run `npm test` and confirm both Python (`pytest`) and JS (`compare.mjs`, `share.test.mjs`, `photos.test.mjs`) suites pass.
2. Add or update tests in `tests/` for any new ingest rule, stat, lens/device classifier, or share helper.
3. Smoke-test `web/` in a real browser (desktop and mobile ~`390×844` viewport):
   - Verify 0 console errors, 0 failed network requests, and 0 third-party requests.
   - Exercise both **Phone photos** sample and **Lightroom** sample, Edit/Export controls, Share/Download PNG, and format switching (`4:5` ↔ `Stories`).
4. Run `git status` to ensure no real catalog/EXIF/temp files were left behind.
