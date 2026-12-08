"""photo-wrapped CLI: ingest | demo | fixtures | serve | render"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from pathlib import Path

from . import demo as demo_mod
from . import fixtures, ingest, stats
from .sun import SF


def project_root() -> Path:
    env = os.environ.get("PHOTO_WRAPPED_HOME")
    if env:
        return Path(env)
    here = Path(__file__).resolve().parents[2]  # editable install → repo root
    return here if (here / "web").is_dir() else Path.cwd()


def write_stats(root: Path, data: dict, out: Path) -> Path:
    out = out if out.is_absolute() else Path.cwd() / out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    wd = root / "web/data"
    if out.parent.resolve() == wd.resolve():
        files = sorted(p.name for p in wd.glob("stats*.json"))
        (wd / "manifest.json").write_text(json.dumps({"files": files}, indent=2) + "\n")
    return out


def cmd_ingest(a, root):
    recs = ingest.read_any(a.input)
    year = a.year
    data = stats.compute(recs, year, a.prev_year, a.lat, a.lon, label=a.label,
                         source={"type": Path(a.input).suffix.lstrip(".").lower(), "file": Path(a.input).name,
                                 "records": len(recs)}, location=a.location, owner=a.owner, tz=a.tz)
    out = write_stats(root, data, Path(a.out) if a.out else root / "web/data/stats.json")
    print(f"read {len(recs):,} photos from {a.input}")
    if data.get("empty"):
        print(f"no photos in {year}", file=sys.stderr)
    else:
        print(f"{year}: {data['total']:,} photos · busiest {data['busiest_month']['name']} · "
              f"keep {data['keep']['rate'] if data['keep']['rate'] is not None else 'n/a'} · streak {data['streak']['days']}d")
    print(f"wrote {out}")


def cmd_demo(a, root):
    data = demo_mod.build(root, a.year, a.prev_year)
    print("wrote", write_stats(root, data, Path(a.out) if a.out else root / "web/data/stats.json"))


def cmd_fixtures(a, root):
    recs = fixtures.build(root / "fixtures")
    web_fx = root / "web/fixtures"
    web_fx.mkdir(parents=True, exist_ok=True)
    for fn in ("sample.lrcat", "sample.csv"):
        shutil.copy2(root / "fixtures" / fn, web_fx / fn)
    print(f"wrote fixtures/sample.lrcat + sample.csv and synced to web/fixtures/ ({len(recs)} synthetic photos)")
    for lab, src in (("fixture", "sample.lrcat"),):
        d = stats.compute(ingest.read_any(root / "fixtures" / src), a.year, a.prev_year, label=lab,
                          source={"type": "lrcat", "file": src, "synthetic": True})
        print("wrote", write_stats(root, d, root / f"web/data/stats.fixture-{a.year}.json"))
    # phone-only year: exercises the graceful-degradation paths (no lens/focal/keep rate, no prior year)
    d = stats.compute(ingest.read_any(root / "fixtures/sample.lrcat"), a.year - 1, a.year - 2, label="fixture",
                      source={"type": "lrcat", "file": "sample.lrcat", "synthetic": True})
    print("wrote", write_stats(root, d, root / f"web/data/stats.fixture-{a.year - 1}-phone-only.json"))
    print("wrote", write_stats(root, demo_mod.build(root, a.year, a.prev_year), root / "web/data/stats.json"))


def cmd_serve(a, root):
    from .render import make_server
    srv = make_server(root / "web", a.port, "127.0.0.1")  # loopback only: never exposed
    print(f"Photo Wrapped → http://127.0.0.1:{srv.server_address[1]}/  (Ctrl-C to stop)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


def cmd_render(a, root):
    from .render import render
    fm = ("portrait", "story") if a.format == "both" else (a.format,)
    files = render(root / "web", Path(a.out) if a.out else root / "cards-png", a.data, fm)
    for f in files:
        print(f)


def main(argv=None):
    p = argparse.ArgumentParser(prog="photo-wrapped", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)

    def yrs(s):
        s.add_argument("--year", type=int, default=2026, help="Wrapped year (default 2026)")
        s.add_argument("--prev-year", type=int, default=2025, help="year for the year-over-year card (default 2025)")

    s = sub.add_parser("ingest", help="compute stats JSON from an .lrcat or exiftool CSV")
    s.add_argument("input", help="Lightroom Classic .lrcat or exiftool -csv file")
    yrs(s)
    s.add_argument("--out", help="default web/data/stats.json")
    s.add_argument("--label", choices=["real", "fixture"], default="real", help="mark data provenance on the cards")
    s.add_argument("--lat", type=float, default=SF[0])
    s.add_argument("--lon", type=float, default=SF[1])
    s.add_argument("--location", default="San Francisco")
    s.add_argument("--tz", default=None, help="IANA timezone (e.g. America/New_York) for fallback golden-hour city")
    s.add_argument("--owner", default="", help="name shown on the cards")
    s.set_defaults(fn=cmd_ingest)

    s = sub.add_parser("demo", help="real public aggregates + sample overlay → web/data/stats.json")
    yrs(s)
    s.add_argument("--out")
    s.set_defaults(fn=cmd_demo)

    s = sub.add_parser("fixtures", help="regenerate synthetic fixtures and the demo/fixture stats files")
    yrs(s)
    s.set_defaults(fn=cmd_fixtures)

    s = sub.add_parser("serve", help="serve the cards on 127.0.0.1 only")
    s.add_argument("--port", type=int, default=8765)
    s.set_defaults(fn=cmd_serve)

    s = sub.add_parser("render", help="screenshot each card to PNG (headless Chrome)")
    s.add_argument("--data", default="data/stats.json", help="path relative to web/")
    s.add_argument("--format", choices=["portrait", "story", "both"], default="both")
    s.add_argument("--out", help="default cards-png/")
    s.set_defaults(fn=cmd_render)

    a = p.parse_args(argv)
    a.fn(a, project_root())


if __name__ == "__main__":
    main()
