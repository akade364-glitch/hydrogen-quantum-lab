"""
Automated Playwright QA suite for Hydrogen Quantum Lab 3D.
Tests both Android mobile (390x844 touch) and desktop (1280x800) viewports against
the production Vite preview build, validates physics readouts, WebGL2 rendering,
cross-section slicing, probability current toggle, Bohr comparison card, and saves
visual inspection screenshots to /tmp/.
"""

import io
import json
import os
import struct
import subprocess
import sys
import time
import urllib.request
import zlib
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_DIR = Path(__file__).resolve().parent.parent
PREVIEW_URL = os.environ.get("HQL_TEST_URL", "http://127.0.0.1:4173/")
USE_LOCAL_SERVER = "HQL_TEST_URL" not in os.environ

CHROME_ARGS = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--disable-dev-shm-usage",
]


def wait_for_server(url, timeout=15.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Preview server did not become ready at {url}")


def decode_png_rgb(png_bytes):
    """Minimal pure-stdlib PNG RGB/RGBA decoder for checking luminous WebGL pixels."""
    try:
        from PIL import Image  # type: ignore

        img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
        data = img.get_flattened_data() if hasattr(img, "get_flattened_data") else img.getdata()
        return img.size[0], img.size[1], list(data)
    except Exception:
        pass

    assert png_bytes[:8] == b"\x89PNG\r\n\x1a\n"
    pos = 8
    width = height = bit_depth = color_type = 0
    idat = bytearray()
    while pos < len(png_bytes):
        length = struct.unpack(">I", png_bytes[pos : pos + 4])[0]
        chunk_type = png_bytes[pos + 4 : pos + 8]
        data = png_bytes[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if chunk_type == b"IHDR":
            width, height, bit_depth, color_type = struct.unpack(">IIBB", data[:10])
        elif chunk_type == b"IDAT":
            idat.extend(data)
        elif chunk_type == b"IEND":
            break

    assert bit_depth == 8 and color_type in (2, 6), f"Unsupported PNG format: {bit_depth}, {color_type}"
    bpp = 4 if color_type == 6 else 3
    raw = zlib.decompress(bytes(idat))
    stride = width * bpp
    recon = bytearray(height * stride)
    for y in range(height):
        filt = raw[y * (stride + 1)]
        src = raw[y * (stride + 1) + 1 : (y + 1) * (stride + 1)]
        dst_off = y * stride
        for x in range(stride):
            left = recon[dst_off + x - bpp] if x >= bpp else 0
            up = recon[dst_off - stride + x] if y > 0 else 0
            up_left = recon[dst_off - stride + x - bpp] if (y > 0 and x >= bpp) else 0
            val = src[x]
            if filt == 1:
                val = (val + left) & 0xFF
            elif filt == 2:
                val = (val + up) & 0xFF
            elif filt == 3:
                val = (val + ((left + up) >> 1)) & 0xFF
            elif filt == 4:
                p = left + up - up_left
                pa, pb, pc = abs(p - left), abs(p - up), abs(p - up_left)
                pr = left if (pa <= pb and pa <= pc) else (up if pb <= pc else up_left)
                val = (val + pr) & 0xFF
            recon[dst_off + x] = val

    # Subsample stride for speed
    pixels = []
    step_y = max(1, height // 140)
    step_x = max(1, width // 140)
    for y in range(0, height, step_y):
        row_off = y * stride
        for x in range(0, width, step_x):
            off = row_off + x * bpp
            pixels.append((recon[off], recon[off + 1], recon[off + 2]))
    return width, height, pixels


def measure_canvas_luma(page):
    """Measures bright, cyan (+ψ), and amber (-ψ) pixels in the central viewport area."""
    canvas_bytes = page.locator("#quantum-canvas").screenshot()
    w, h, pixels = decode_png_rgb(canvas_bytes)
    bright = 0
    cyan = 0
    amber = 0
    for r, g, b in pixels:
        if r > 35 or g > 45 or b > 55:
            bright += 1
        if b > r + 28 and b > 70:
            cyan += 1
        if r > b + 28 and r > 70:
            amber += 1
    return {
        "width": w,
        "height": h,
        "sampledPixels": len(pixels),
        "bright": bright,
        "cyan": cyan,
        "amber": amber,
        "bytesLen": len(canvas_bytes),
        "raw": canvas_bytes,
    }


def wait_frames(page, count=6, extra_ms=300):
    page.evaluate(
        f"() => new Promise(res => {{ let n = {count}; const tick = () => (--n <= 0 ? res() : requestAnimationFrame(tick)); requestAnimationFrame(tick); }})"
    )
    if extra_ms:
        page.wait_for_timeout(extra_ms)


def set_range(page, selector, value):
    page.evaluate(
        """([sel, val]) => {
            const el = document.querySelector(sel);
            el.value = String(val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }""",
        [selector, value],
    )


def run_suite_for_viewport(browser, label, context_kwargs, is_mobile_vp):
    ctx = browser.new_context(**context_kwargs)
    page = ctx.new_page()

    page_errors = []
    console_errors = []

    page.on("pageerror", lambda err: page_errors.append(str(err)))
    page.on(
        "console",
        lambda msg: console_errors.append(f"{msg.text} [{msg.location.get('url', '')}]")
        if msg.type == "error" and "fonts.g" not in msg.location.get("url", "")
        else None,
    )

    # Fulfill external font fetches with empty CSS so headless offline runs do not trigger ERR_FAILED
    page.route(
        "**://fonts.googleapis.com/**",
        lambda route: route.fulfill(status=200, content_type="text/css", body=""),
    )
    page.route(
        "**://fonts.gstatic.com/**",
        lambda route: route.fulfill(status=200, body=b""),
    )

    resp = page.goto(PREVIEW_URL, wait_until="domcontentloaded", timeout=20000)
    assert resp is not None and resp.status == 200, f"{label}: HTTP status {resp.status if resp else None}"
    page.wait_for_function("() => window.__QUANTUM_LAB__ && window.__QUANTUM_LAB__.ready === true", timeout=15000)
    wait_frames(page, count=10, extra_ms=450)

    # 1. RTL / Arabic & layout overflow checks
    doc_info = page.evaluate(
        "() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth })"
    )
    assert doc_info["dir"] == "rtl", f"{label}: expected dir=rtl, got {doc_info['dir']}"
    assert doc_info["lang"] == "ar", f"{label}: expected lang=ar, got {doc_info['lang']}"
    assert doc_info["scrollW"] <= doc_info["innerW"] + 1, (
        f"{label}: horizontal overflow scrollW={doc_info['scrollW']} > innerW={doc_info['innerW']}"
    )

    # 2. Particle count & WebGL2 pixel proof on default 2p_z
    lab = page.evaluate(
        "() => ({ count: window.__QUANTUM_LAB__.particleCount, bloom: window.__QUANTUM_LAB__.usingBloom, state: window.__QUANTUM_LAB__.state, metrics: window.__QUANTUM_LAB__.metrics })"
    )
    assert lab["count"] >= 25000, f"{label}: expected >=25000 particles, got {lab['count']}"
    assert lab["state"]["n"] == 2 and lab["state"]["l"] == 1 and lab["state"]["m"] == 0

    stats_2p = measure_canvas_luma(page)
    assert stats_2p["bright"] > 120, f"{label}: canvas appears blank/dark on 2p_z: {stats_2p}"
    assert stats_2p["cyan"] > 20, f"{label}: missing cyan (+ψ) phase glow on 2p_z: {stats_2p}"
    assert stats_2p["amber"] > 20, f"{label}: missing amber (-ψ) phase glow on 2p_z: {stats_2p}"

    if is_mobile_vp:
        page.screenshot(path="/tmp/hql_mobile_3d_2p.png")

    # 3. Verify preset chip switching & exact NIST readouts
    # Switch to 2s -> check energy, nodes, r_max
    page.locator('.preset-chip[data-n="2"][data-l="0"][data-m="0"]').click()
    wait_frames(page, count=8, extra_ms=800)
    assert "-3.4014" in page.locator("#readout-energy").inner_text()
    assert "1 قطرية · 0 زاوية" in page.locator("#readout-nodes").inner_text()
    assert "2.7708" in page.locator("#readout-rmax").inner_text()

    # Cross-section slice at 50% and 92% on 2s
    before_slice = measure_canvas_luma(page)["raw"]
    set_range(page, "#slider-slice", 50)
    wait_frames(page, count=6, extra_ms=250)
    assert "نصف مقطع" in page.locator("#val-slice").inner_text()

    set_range(page, "#slider-slice", 92)
    wait_frames(page, count=6, extra_ms=300)
    assert "شريحة عُقَد" in page.locator("#val-slice").inner_text()
    after_slice = measure_canvas_luma(page)["raw"]
    assert before_slice != after_slice, f"{label}: cross-section slice did not visually alter 2s canvas"
    if is_mobile_vp:
        page.screenshot(path="/tmp/hql_mobile_slice_2s.png")

    # Reset slice, switch to 2p_x (m=1) and test probability current toggle
    set_range(page, "#slider-slice", 0)
    page.locator('.preset-chip[data-n="2"][data-l="1"][data-m="1"]').click()
    wait_frames(page, count=6, extra_ms=250)
    btn_curr = page.locator("#btn-current")
    assert btn_curr.is_enabled(), f"{label}: probability current button should be enabled for m=1"
    btn_curr.click()
    wait_frames(page, count=6, extra_ms=250)
    assert page.evaluate("() => window.__QUANTUM_LAB__.state.currentEnabled === true")
    assert page.locator("#current-note").is_visible(), f"{label}: current note should be visible when active"
    btn_curr.click()
    wait_frames(page, count=4, extra_ms=100)
    assert page.evaluate("() => window.__QUANTUM_LAB__.state.currentEnabled === false")

    # Switch to 3d_z2 -> verify energy, nodes, and slice
    page.locator('.preset-chip[data-n="3"][data-l="2"][data-m="0"]').click()
    wait_frames(page, count=8, extra_ms=800)
    assert "-1.5117" in page.locator("#readout-energy").inner_text()
    assert "0 قطرية · 2 زاوية" in page.locator("#readout-nodes").inner_text()
    assert page.locator("#btn-current").is_disabled(), f"{label}: probability current must be disabled at m=0"
    if not is_mobile_vp:
        set_range(page, "#slider-slice", 90)
        wait_frames(page, count=6, extra_ms=350)
        page.screenshot(path="/tmp/hql_desktop_3d_slice.png")
        set_range(page, "#slider-slice", 0)

    # Switch to 4f_xyz (4, 3, -2) -> verify energy & nodes
    page.locator('.preset-chip[data-n="4"][data-l="3"][data-m="-2"]').click()
    wait_frames(page, count=8, extra_ms=850)
    assert "-0.8504" in page.locator("#readout-energy").inner_text()
    assert "0 قطرية · 3 زاوية" in page.locator("#readout-nodes").inner_text()
    if not is_mobile_vp:
        page.screenshot(path="/tmp/hql_desktop_4f.png")

    # Verify auto-clamp when reducing n from 4 to 1
    set_range(page, "#slider-n", 1)
    wait_frames(page, count=6, extra_ms=700)
    st_1s = page.evaluate("() => window.__QUANTUM_LAB__.state")
    assert (st_1s["n"], st_1s["l"], st_1s["m"]) == (1, 0, 0), f"{label}: auto-clamp failed: {st_1s}"
    assert "-13.6057" in page.locator("#readout-energy").inner_text()

    # 4. Bohr comparison mode & scientific references modal
    page.locator('.preset-chip[data-n="2"][data-l="0"][data-m="0"]').click()
    wait_frames(page, count=6, extra_ms=300)
    page.locator('.mode-btn[data-mode="bohr"]').click()
    wait_frames(page, count=22, extra_ms=700)
    assert page.evaluate("() => window.__QUANTUM_LAB__.state.mode === 'bohr'")
    assert page.locator("#bohr-banner").is_visible(), f"{label}: Bohr banner must show in Bohr mode"
    if is_mobile_vp:
        page.screenshot(path="/tmp/hql_mobile_bohr.png")
    else:
        page.screenshot(path="/tmp/hql_desktop_bohr.png")

    page.locator("#btn-bohr-details").click()
    page.wait_for_timeout(150)
    modal_text = page.locator("#info-card").inner_text()
    for term in ("NIST CODATA 2022", "Griffiths", "OpenStax", "PhET", "هايزنبرغ"):
        assert term in modal_text, f"{label}: missing citation/term '{term}' in info card"
    page.locator("#btn-info-close").click()
    page.wait_for_timeout(120)
    assert not page.locator("#info-card").is_visible()

    # Return to quantum mode cleanly
    page.locator('.mode-btn[data-mode="quantum"]').click()
    wait_frames(page, count=6, extra_ms=400)
    assert page.evaluate("() => window.__QUANTUM_LAB__.state.mode === 'quantum'")

    ctx.close()

    assert not page_errors, f"{label}: page errors encountered: {page_errors}"
    assert not console_errors, f"{label}: console errors encountered: {console_errors}"

    return {
        "viewport": label,
        "status": "PASS",
        "particleCount": lab["count"],
        "usingBloom": lab["bloom"],
        "brightPixels_2p": stats_2p["bright"],
        "cyanPixels_2p": stats_2p["cyan"],
        "amberPixels_2p": stats_2p["amber"],
        "pageErrors": 0,
        "consoleErrors": 0,
    }


def main():
    server = None
    try:
        if USE_LOCAL_SERVER:
            server = subprocess.Popen(
                ["npm", "run", "preview"],
                cwd=str(PROJECT_DIR),
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            wait_for_server(PREVIEW_URL)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=CHROME_ARGS)
            try:
                mobile_res = run_suite_for_viewport(
                    browser,
                    "android_mobile_390x844",
                    {
                        "viewport": {"width": 390, "height": 844},
                        "device_scale_factor": 2,
                        "is_mobile": True,
                        "has_touch": True,
                    },
                    is_mobile_vp=True,
                )
                desktop_res = run_suite_for_viewport(
                    browser,
                    "desktop_1280x800",
                    {
                        "viewport": {"width": 1280, "height": 800},
                        "device_scale_factor": 1,
                    },
                    is_mobile_vp=False,
                )
            finally:
                browser.close()

        print(json.dumps({"url": PREVIEW_URL, "results": [mobile_res, desktop_res]}, indent=2))
    finally:
        if server is not None:
            server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()


if __name__ == "__main__":
    main()
