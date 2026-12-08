"""Serve web/ locally and screenshot every card to PNG with headless Chrome/Chromium (via Playwright)."""
from __future__ import annotations

import functools
import http.server
import os
import shutil
import threading
from pathlib import Path

FORMATS = {"portrait": (1080, 1350), "story": (1080, 1920)}


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def make_server(webdir: Path, port: int = 0, host: str = "127.0.0.1"):
    h = functools.partial(_Quiet, directory=str(webdir))
    return http.server.ThreadingHTTPServer((host, port), h)


def find_chrome() -> str | None:
    if os.environ.get("CHROME_PATH"):
        return os.environ["CHROME_PATH"]
    for n in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"):
        if p := shutil.which(n):
            return p
    for mac_path in (
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ):
        if Path(mac_path).exists():
            return mac_path
    return None


def render(webdir: Path, outdir: Path, data: str = "data/stats.json", formats=("portrait", "story")) -> list[Path]:
    from playwright.sync_api import sync_playwright

    srv = make_server(webdir)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    written: list[Path] = []
    try:
        with sync_playwright() as p:
            exe = find_chrome()
            br = p.chromium.launch(executable_path=exe, args=["--no-sandbox"]) if exe else p.chromium.launch()
            for fmt in formats:
                w, h = FORMATS[fmt]
                d = outdir / f"{fmt}-{w}x{h}"
                d.mkdir(parents=True, exist_ok=True)
                for old in d.glob("*.png"):
                    old.unlink()
                pg = br.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
                pg.goto(f"{base}/index.html?export=1&format={fmt}&data={data}")
                pg.wait_for_function("window.__ready === true", timeout=20000)
                pg.wait_for_timeout(300)
                cards = pg.locator("section.card")
                for i in range(cards.count()):
                    c = cards.nth(i)
                    cid = c.get_attribute("data-card")
                    f = d / f"{i + 1:02d}-{cid}.png"
                    c.screenshot(path=str(f))
                    written.append(f)
                pg.close()
            br.close()
    finally:
        srv.shutdown()
    return written
