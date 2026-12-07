"""End-to-end: fixture .lrcat and .csv → stats, checked against the ground truth planted in fixtures.py."""
import json
import sqlite3
from datetime import date, datetime
from pathlib import Path

import pytest

from photo_wrapped import demo, fixtures, ingest, stats
from photo_wrapped.sun import is_golden_hour, sun_times

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def recs(tmp_path_factory):
    d = tmp_path_factory.mktemp("fx")
    fixtures.build(d)
    return {"lrcat": ingest.read_lrcat(d / "sample.lrcat"), "csv": ingest.read_csv(d / "sample.csv")}


@pytest.mark.parametrize("src", ["lrcat", "csv"])
def test_planted_truth(recs, src):
    s = stats.compute(recs[src], 2026, 2025, label="fixture")
    assert s["busiest_day"]["date"] == fixtures.PLANTED["busiest_day"]
    assert s["busiest_day"]["count"] == fixtures.PLANTED["busiest_day_count"]
    assert s["busiest_month"]["name"] == "February"
    assert s["streak"] == fixtures.PLANTED["streak"]
    assert s["top_bodies"][0]["name"] == "Canon EOS 6D Mark II"
    assert s["top_lenses"][0]["name"] == "EF24-105mm f/4L IS USM"
    assert s["focal"]["favorite_mm"] == 50
    assert 0.3 < s["keep"]["rate"] < 0.5 and s["keep"]["picked"] > 0
    assert s["yoy"]["prev"]["phone_only"] and s["yoy"]["prev"]["keep_rate"] is None
    assert not s["phone_only"]


def test_lrcat_and_csv_agree(recs):
    a = stats.compute(recs["lrcat"], 2026, 2025)
    b = stats.compute(recs["csv"], 2026, 2025)
    for k in ("total", "months", "busiest_day", "streak", "keep", "top_bodies", "top_lenses", "focal", "golden_hour"):
        assert a[k] == b[k], k


def test_lrcat_drops_virtual_copies_and_videos(tmp_path):
    fixtures.build(tmp_path)
    n_rows = sqlite3.connect(tmp_path / "sample.lrcat").execute("select count(*) from Adobe_images").fetchone()[0]
    assert len(ingest.read_lrcat(tmp_path / "sample.lrcat")) == n_rows - 2


def test_phone_only_year_degrades(recs):
    s = stats.compute(recs["lrcat"], 2025, 2024)
    assert s["phone_only"] and s["top_lenses"] == [] and s["focal"] is None
    assert s["keep"]["rate"] is None and s["yoy"]["prev"] is None


def test_empty_year(recs):
    assert stats.compute(recs["lrcat"], 2019)["empty"]


def test_sun_times_sf():
    rise, sset = sun_times(date(2026, 6, 21), 37.7749, -122.4194)
    assert 5 <= rise.hour <= 6 and 20 <= sset.hour <= 21           # ~5:48 / ~20:34 PDT
    rise, sset = sun_times(date(2026, 12, 21), 37.7749, -122.4194)
    assert 7 <= rise.hour <= 7 and 16 <= sset.hour <= 17           # ~7:25 / ~16:55 PST
    assert is_golden_hour(datetime(2026, 12, 21, 16, 30)) is True
    assert is_golden_hour(datetime(2026, 12, 21, 12, 0)) is False


def test_demo_uses_real_aggregates_and_labels_sample():
    d = demo.build(ROOT)
    assert d["total"] == 993 and d["busiest_month"] == {"name": "February", "index": 1, "count": 402, "share": 0.4048}
    assert d["keep"]["rejected"] == 639 and d["yoy"]["prev"]["total"] == 1457 and d["yoy"]["prev"]["phone_only"]
    P = d["provenance"]
    assert all(P[k] == "real" for k in ("total", "months", "busiest_month", "keep", "top_bodies", "yoy"))
    assert all(P[k] == "sample" for k in ("top_lenses", "focal", "golden_hour", "busiest_day", "streak"))
