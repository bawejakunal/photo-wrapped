"""Approximate sunrise/sunset (NOAA / Meeus 'sunrise equation'), good to ~1-2 minutes.

Used to decide whether a capture time falls in golden hour. No external deps.
"""
from __future__ import annotations

import math
import re
from datetime import date, datetime, timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo

SF = (37.7749, -122.4194, "America/Los_Angeles")
_J2000 = date(2000, 1, 1).toordinal()
_OFFSET_RE = re.compile(r"^([+-])(\d{2}):?(\d{2})$")


def _tz_for(lat: float, lon: float) -> tzinfo:
    """Best-effort timezone for a coordinate. Camera clocks are local civil time."""
    if 32.0 <= lat <= 49.5 and -125.0 <= lon <= -114.0:
        return ZoneInfo("America/Los_Angeles")
    return timezone(timedelta(hours=round(lon / 15.0)))


def parse_offset_minutes(raw: str | None) -> int | None:
    """Parse an EXIF UTC offset string ('-07:00', '+05:30', 'Z') into minutes."""
    if not raw:
        return None
    s = str(raw).strip().upper()
    if s in ("Z", "UTC"):
        return 0
    m = _OFFSET_RE.match(s)
    if not m:
        return None
    sign = -1 if m.group(1) == "-" else 1
    hh, mm = int(m.group(2)), int(m.group(3))
    if hh > 14 or mm >= 60:
        return None
    return sign * (hh * 60 + mm)


def _resolve_tz(tz: tzinfo | str | None, lat: float, lon: float) -> tzinfo:
    if tz is None or tz == "":
        return _tz_for(lat, lon)
    if isinstance(tz, tzinfo):
        return tz
    mins = parse_offset_minutes(tz)
    if mins is not None:
        return timezone(timedelta(minutes=mins))
    try:
        return ZoneInfo(str(tz))
    except Exception:
        return _tz_for(lat, lon)


def sun_times(d: date, lat: float, lon: float, tz: tzinfo | str | None = None):
    """Return (sunrise, sunset) as naive local datetimes, or None in polar day/night."""
    tz = _resolve_tz(tz, lat, lon)
    n = d.toordinal() - _J2000 + 0.0008
    jstar = n - lon / 360.0
    m = math.radians((357.5291 + 0.98560028 * jstar) % 360)
    c = 1.9148 * math.sin(m) + 0.02 * math.sin(2 * m) + 0.0003 * math.sin(3 * m)
    lam = math.radians((math.degrees(m) + c + 180 + 102.9372) % 360)
    jtransit = jstar + 0.0053 * math.sin(m) - 0.0069 * math.sin(2 * lam)
    decl = math.asin(math.sin(lam) * math.sin(math.radians(23.4397)))
    phi = math.radians(lat)
    cosw = (math.sin(math.radians(-0.833)) - math.sin(phi) * math.sin(decl)) / (math.cos(phi) * math.cos(decl))
    if cosw <= -1 or cosw >= 1:
        return None
    w0 = math.degrees(math.acos(cosw))
    epoch = datetime(2000, 1, 1, 12, tzinfo=timezone.utc)

    def conv(j):
        return (epoch + timedelta(days=j)).astimezone(tz).replace(tzinfo=None)

    return conv(jtransit - w0 / 360.0), conv(jtransit + w0 / 360.0)


def is_golden_hour(
    t: datetime,
    lat: float = SF[0],
    lon: float = SF[1],
    window_min: int = 60,
    tz: tzinfo | str | None = None,
) -> bool | None:
    """True if `t` (naive local) is within `window_min` after sunrise or before sunset.
    None when sun times are undefined (polar)."""
    st = sun_times(t.date(), lat, lon, tz=tz)
    if st is None:
        return None
    rise, sset = st
    w = timedelta(minutes=window_min)
    return rise <= t <= rise + w or sset - w <= t <= sset
