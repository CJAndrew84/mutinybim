# SPDX-License-Identifier: Apache-2.0
"""Mobile regression for the locally built Mill Lane Civil test bed.

With Python Playwright and Chromium, run
python scripts/check-osm-civil-mobile.py /tmp/civil-mobile
Set CHROMIUM_PATH for a system browser or QA_GPU=software for the fallback.
Both studies use bundled terrain and buildings. Playwright intercepts all
external requests, serving a test tile and an Overpass response locally.
"""
from contextlib import contextmanager
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
import argparse
import os
import re
import struct
import zlib

from playwright.sync_api import expect, sync_playwright


STUDIES = {
    "chesterfield-staveley": ("Chesterfield–Staveley bypass", 53.253361, -1.416107),
    "hs2-birmingham-leeds": ("HS2 · Birmingham–Leeds", 52.4780, -1.8900),
}
OPTIONS = ("Balanced", "Environment-led", "Geometry-led")


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


@contextmanager
def local_site(root):
    handler = partial(StaticSite, directory=str(root))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


def tile_png():
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    header = struct.pack(">IIBBBBB", 256, 256, 8, 2, 0, 0, 0)
    rows = [b"\x00" + (b"\xe2\xe8\xee" if i % 32 else b"\x49\x5c\x64") * 256 for i in range(256)]
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b"")


def ways(lat, lon):
    result = []
    for index, tags in enumerate([{"height": "15"}, {"building:levels": "3"}, {}]):
        east = lon + (index - 1) * .001
        points = [(0, 0), (.0007, 0), (.0007, .0004), (0, .0004), (0, 0)]
        result.append({
            "type": "way", "id": index + 1, "tags": {"building": "yes", **tags},
            "geometry": [{"lon": east + x, "lat": lat + y} for x, y in points],
        })
    return {"elements": result}


def button(container, name):
    return container.get_by_role("button", name=name, exact=True)


def activate_civil(page):
    page.get_by_test_id("ribbon-trades").tap()
    page.get_by_role("menuitem", name="Civil", exact=True).tap()
    button(page, "Civil workspace").tap()
    civil = page.get_by_role("region", name="Civil design", exact=True)
    expect(civil).to_be_visible(timeout=60000)
    expect(civil.get_by_role("application", name="Alignment plan")).to_be_visible()
    expect(civil.get_by_role("region", name="Long section")).to_be_visible()
    expect(page.get_by_test_id("native-concept-3d")).to_have_count(0)
    print("PASS Mill Lane Civil workspace, plan and long section", flush=True)


def street_map(page, requests):
    button(page, "Street map (OSM)").tap()
    street = page.get_by_test_id("geographic-street-map")
    expect(street).to_be_visible()
    expect(street.get_by_text("© OpenStreetMap contributors")).to_be_visible()
    svg = street.get_by_role("img", name="OpenStreetMap street context and proposed routes")
    expect(svg).to_be_visible()
    for name in OPTIONS:
        assert name in svg.locator("title").all_text_contents(), name
    assert 0 < len(requests["tiles"]) <= 12, requests
    size = svg.bounding_box()
    assert size and size["width"] >= 100 and size["height"] >= 80, size
    assert not street.get_by_text("Street tiles unavailable", exact=False).count()
    print("PASS street map", size, len(requests["tiles"]), "mocked tiles", flush=True)
    button(page, "Return to 3D").tap()


def buildings(page, panel, requests, gpu, study_id, out):
    layer = panel.get_by_role("checkbox", name="3D buildings", exact=True)
    if not layer.is_checked():
        layer.tap()
    focus = button(panel, "Focus buildings")
    expect(focus).to_be_enabled(timeout=30000)
    focus.tap()
    drape = panel.get_by_role("checkbox", name="OSM terrain", exact=True)
    drape.check()
    expect(drape).to_be_checked()
    expect(panel).to_contain_text(re.compile(r"[1-9]\d* tiles"), timeout=30000)
    expected = 14907 if study_id == "chesterfield-staveley" else 2480
    expect(panel).to_contain_text(f"{expected} buildings")
    button(panel, "Minimise comparison controls").tap()
    compact = page.get_by_test_id("geographic-context-compact")
    expect(compact).to_be_visible()
    expect(compact).to_contain_text("OpenStreetMap")
    page.screenshot(path=out / f"{study_id}-{gpu}-sample.png")
    button(compact, "Show controls").tap()
    expect(panel).to_be_visible()
    print("PASS bundled OSM", expected, "buildings and draped mock tiles", flush=True)
    panel.get_by_text("Building sources", exact=True).tap()
    with page.expect_response(lambda response: "overpass" in response.url):
        button(panel, "Load nearby buildings").tap()
    assert requests["ways"] == 1
    expect(panel).to_contain_text(f"{expected+3} buildings")
    button(panel, "Load nearby buildings").tap()
    expect(panel).to_contain_text("0 added")
    expect(panel).to_contain_text(f"{expected+3} buildings")
    button(panel, "Load nearby buildings").tap()
    expect(panel).to_contain_text("HTTP 429")
    expect(panel).to_contain_text(f"{expected+3} buildings")
    panel.get_by_label("Building radius").select_option("500")
    button(panel, "View section").tap()
    expect(button(panel, "View section")).to_be_enabled(timeout=30000)
    expect(panel).not_to_contain_text("HTTP 429")
    expect(panel).to_contain_text("Chainage")
    if study_id.startswith("hs2"):
        expect(panel).to_contain_text("Regional OSM section")
    print("PASS 3D building focus and mocked Overpass", panel.inner_text()[-600:], flush=True)
    panel.get_by_text("Building sources", exact=True).tap()


def run_case(browser, url, study_id, out, gpu, check_civil):
    label, lat, lon = STUDIES[study_id]
    context = browser.new_context(viewport={"width": 393, "height": 851}, device_scale_factor=1,
                                  is_mobile=True, has_touch=True, service_workers="block")
    page = context.new_page()
    page.set_default_timeout(60000)
    errors = []
    page.on("pageerror", lambda err: (errors.append(str(err)), print("page error", str(err), flush=True)))
    page.on("response", lambda response: print("HTTP", response.status, response.url[:180], flush=True) if response.status >= 400 else None)
    requests = {"tiles": set(), "ways": 0}
    tile = tile_png()

    def intercept(route):
        request = route.request
        host = urlsplit(request.url).hostname
        if request.url.startswith(url + "/"):
            return route.continue_()
        cors = {"Access-Control-Allow-Origin": "*"}
        if host == "tile.openstreetmap.org":
            requests["tiles"].add(request.url)
            return route.fulfill(body=tile, content_type="image/png", headers=cors)
        if host and "overpass" in host:
            requests["ways"] += 1
            if requests["ways"] == 3:
                return route.fulfill(status=429, body="Too many requests", headers=cors)
            return route.fulfill(json=ways(lat, lon), headers=cors)
        return route.abort()

    context.route(re.compile(r"^https?://(?!127\.0\.0\.1:)"), intercept)
    try:
        page.goto(url + ("/?view=3d" if check_civil else "/"), wait_until="domcontentloaded", timeout=120000)
        print("READY", study_id, page.url, flush=True)
        design = button(page, "Design options and scenarios")
        expect(design).to_be_visible(timeout=90000)
        print("OPEN", study_id, flush=True)
        if check_civil:
            activate_civil(page)
            page.screenshot(path=out / f"mill-lane-{gpu}.png")
        design.tap()
        button(page, label).tap()
        expect(page.get_by_label("Existing environment source")).to_have_value("osm")
        button(page, "Generate geographic options").tap()
        print("GENERATING", study_id, flush=True)
        transfer = button(page, "Open selected options in Civil workspace (3)")
        expect(transfer).to_be_enabled(timeout=320000)
        print("TRANSFER", study_id, flush=True)
        transfer.tap()
        panel = page.get_by_test_id("geographic-context-panel")
        expect(panel).to_contain_text("Live comparison · 3 alternatives", timeout=180000)
        expect(panel).to_contain_text(re.compile(r"[1-9]\d* native corridor mesh bodies"), timeout=60000)
        for name in OPTIONS:
            expect(panel).to_contain_text(name)
        text = panel.inner_text()
        assert ("Software 3D" in text) == (gpu == "software"), text
        print("PASS", study_id, "393 × 851", gpu, text[-165:], flush=True)
        assert not requests["tiles"] and not requests["ways"], "Unexpected initial OSM access"
        street_map(page, requests)
        expect(panel).to_be_visible()
        buildings(page, panel, requests, gpu, study_id, out)
        page.screenshot(path=out / f"{study_id}-{gpu}.png")
        assert not errors, errors
    except Exception:
        print("FAILED", study_id, errors, flush=True)
        try:
            print(page.locator("body").inner_text(timeout=3000)[:3200], flush=True)
            page.screenshot(path=out / f"{study_id}-{gpu}-failure.png", timeout=5000)
        except Exception as capture_error:
            print("Could not capture the failure", capture_error, flush=True)
        raise
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--site", type=Path, default=Path(__file__).resolve().parents[1] / "dist/civil-static")
    parser.add_argument("--study", choices=STUDIES, help="Run one study only, omitting the separate Mill Lane activation test.")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    gpu = os.environ.get("QA_GPU", "webgl")
    flags = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] if gpu == "webgl" else ["--disable-webgl"]
    print("Entry SHA256", sha256((args.site / "dist/app.js").read_bytes()).hexdigest(), flush=True)
    with local_site(args.site.resolve()) as url, sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), headless=True,
                                          args=["--disable-dev-shm-usage", *flags])
        try:
            for i, study_id in enumerate([args.study] if args.study else STUDIES):
                run_case(browser, url, study_id, args.output, gpu, i == 0 and not args.study)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
