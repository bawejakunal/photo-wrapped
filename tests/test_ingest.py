"""End-to-end: fixture .lrcat and .csv → stats, checked against the ground truth planted in fixtures.py."""
import json
import sqlite3
from datetime import date, datetime
from pathlib import Path

import pytest

from photo_wrapped import demo, devices, fixtures, ingest, stats
from photo_wrapped.sun import is_golden_hour, parse_offset_minutes, sun_times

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


def test_sun_times_iana_and_offset():
    # NYC summer (EDT = UTC-4): sunset is ~20:30 EDT, not ~19:30 EST
    rise, sset = sun_times(date(2026, 6, 21), 40.7128, -74.0060, tz="America/New_York")
    assert rise.hour == 5 and sset.hour == 20
    assert is_golden_hour(datetime(2026, 6, 21, 19, 55), 40.7128, -74.0060, tz="America/New_York") is True
    assert is_golden_hour(datetime(2026, 6, 21, 19, 55), 40.7128, -74.0060, tz="-04:00") is True
    assert parse_offset_minutes("+05:30") == 330
    assert parse_offset_minutes("Z") == 0
    assert parse_offset_minutes("invalid") is None
    # Mumbai (+05:30): summer sunrise ~06:00, sunset ~19:18
    rise_m, sset_m = sun_times(date(2026, 6, 21), 19.0760, 72.8777, tz="Asia/Kolkata")
    assert rise_m.hour == 6 and sset_m.hour == 19


def test_device_classification_and_edge_cases():
    assert devices.kind("Samsung NX1") == "camera"
    assert devices.kind("SM-S928U") == "phone"
    assert devices.kind("Galaxy S24 Ultra") == "phone"
    assert devices.kind("CPH2581") == "phone"
    assert devices.kind("Ray-Ban Meta Smart Glasses") == "glasses"


def test_focal_guards_and_top_camera_body():
    base = datetime(2026, 5, 1, 10, 0, 0)
    mixed = [
        {"time": base, "body": "iPhone 16 Pro", "lens": None, "focal": 6.86, "rejected": False, "picked": False, "rating": 0, "lat": None, "lon": None},
        {"time": base, "body": "iPhone 16 Pro", "lens": None, "focal": 6.86, "rejected": False, "picked": False, "rating": 0, "lat": None, "lon": None},
        {"time": base, "body": "iPhone 16 Pro", "lens": None, "focal": 6.86, "rejected": False, "picked": False, "rating": 0, "lat": None, "lon": None},
        {"time": base, "body": "Sony ILCE-7M4", "lens": "FE 24mm", "focal": 24.0, "rejected": False, "picked": False, "rating": 0, "lat": None, "lon": None},
        {"time": base, "body": "Sony ILCE-7M4", "lens": "Bad", "focal": 65535.0, "rejected": False, "picked": False, "rating": 0, "lat": None, "lon": None},
        {"time": base, "body": "Sony ILCE-7M4", "lens": "Neg", "focal": -1.0, "rejected": False, "picked": False, "rating": 0, "lat": None, "lon": None},
    ]
    s = stats.compute(mixed, 2026, 2025)
    assert s["top_bodies"][0]["name"] == "iPhone 16 Pro"
    assert s["yoy"]["cur"]["top_camera_body"]["name"] == "Sony ILCE-7M4"
    assert s["focal"]["favorite_mm"] == 24
    assert s["focal"]["style"] == "wide"


def test_lrcat_special_chars_in_path(tmp_path):
    weird = tmp_path / "Photos #2026 100%"
    fixtures.build(weird)
    recs = ingest.read_lrcat(weird / "sample.lrcat")
    assert len(recs) > 0
