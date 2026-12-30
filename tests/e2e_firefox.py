#!/usr/bin/env python3
"""
Stdlib-only Headless Firefox Marionette E2E & Visual Verification Suite for Stargate SG-1 3D.

Verifies the built `dist/` bundle across standard desktop (1280x800), ultrawide/short (1600x600),
and mobile (390x844) viewports: WebGL startup, zero runtime errors, real 3D DHD mouse clicking,
ring spin & chevron lock, kawoosh vortex, active event horizon, shutdown, and camera presets.
"""

from __future__ import annotations

import base64
import functools
import http.server
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"
SHOT_DIR = Path(
    os.environ.get(
        "STARGATE_SHOT_DIR",
        "/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/scratch/shots",
    )
)


def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


class MarionetteClient:
    """Minimal stdlib Firefox Marionette TCP client."""

    def __init__(self, port: int, timeout: float = 25.0) -> None:
        deadline = time.time() + timeout
        self.sock: socket.socket | None = None
        while time.time() < deadline:
            try:
                s = socket.create_connection(("127.0.0.1", port), timeout=5.0)
                self.sock = s
                break
            except OSError:
                time.sleep(0.2)
        if self.sock is None:
            raise RuntimeError(f"Could not connect to Firefox Marionette on port {port}")
        self.sock.settimeout(30.0)
        self.buf = b""
        self.msg_id = 0
        # Read initial handshake packet
        self._recv_packet()

    def _recv_exact(self, n: int) -> bytes:
        assert self.sock is not None
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise EOFError("Marionette socket closed unexpectedly")
            self.buf += chunk
        out = self.buf[:n]
        self.buf = self.buf[n:]
        return out

    def _recv_packet(self) -> object:
        assert self.sock is not None
        length_bytes = b""
        while True:
            ch = self._recv_exact(1)
            if ch == b":":
                break
            length_bytes += ch
        length = int(length_bytes.decode("ascii"))
        payload = self._recv_exact(length)
        return json.loads(payload.decode("utf-8"))

    def cmd(self, name: str, params: dict | None = None) -> object:
        assert self.sock is not None
        self.msg_id += 1
        req = [0, self.msg_id, name, params or {}]
        raw = json.dumps(req).encode("utf-8")
        packet = f"{len(raw)}:".encode("ascii") + raw
        self.sock.sendall(packet)
        while True:
            resp = self._recv_packet()
            if isinstance(resp, list) and len(resp) == 4 and resp[0] == 1 and resp[1] == self.msg_id:
                err, result = resp[2], resp[3]
                if err is not None:
                    raise RuntimeError(f"Marionette error in {name}: {err}")
                return result

    def execute_js(self, script: str, args: list | None = None) -> object:
        res = self.cmd(
            "WebDriver:ExecuteScript",
            {"script": script, "args": args or [], "newSandbox": False},
        )
        return res["value"] if isinstance(res, dict) and "value" in res else res

    def screenshot(self, path: Path) -> None:
        res = self.cmd("WebDriver:TakeScreenshot", {"full": False})
        b64 = res["value"] if isinstance(res, dict) else res
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(base64.b64decode(b64))

    def set_viewport(self, width: int, height: int) -> None:
        # Compensate for headless Firefox window chrome delta if any
        self.cmd("WebDriver:SetWindowRect", {"width": width, "height": height})
        time.sleep(0.25)
        inner = self.execute_js("return [window.innerWidth, window.innerHeight];")
        dx = width - int(inner[0])
        dy = height - int(inner[1])
        if dx != 0 or dy != 0:
            self.cmd("WebDriver:SetWindowRect", {"width": width + dx, "height": height + dy})
            time.sleep(0.25)

    def click_viewport(self, x: float, y: float) -> None:
        ix, iy = int(round(x)), int(round(y))
        self.cmd(
            "WebDriver:PerformActions",
            {
                "actions": [
                    {
                        "type": "pointer",
                        "id": "mouse1",
                        "parameters": {"pointerType": "mouse"},
                        "actions": [
                            {"type": "pointerMove", "duration": 20, "x": ix, "y": iy},
                            {"type": "pointerDown", "button": 0},
                            {"type": "pause", "duration": 40},
                            {"type": "pointerUp", "button": 0},
                        ],
                    }
                ]
            },
        )
        self.cmd("WebDriver:ReleaseActions", {})

    def close(self) -> None:
        try:
            self.cmd("WebDriver:DeleteSession", {})
        except Exception:
            pass
        if self.sock:
            self.sock.close()


def assert_non_blank_screenshot(path: Path) -> tuple[float, float]:
    """Ensures rendered screenshot has genuine color/luminance variance (not a black/blank WebGL canvas)."""
    img = Image.open(path).convert("RGB")
    small = img.resize((160, 100))
    pixels = list(small.getdata())
    lums = [0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in pixels]
    mean = sum(lums) / len(lums)
    var = sum((v - mean) ** 2 for v in lums) / len(lums)
    std = var ** 0.5
    assert mean > 8.0 and std > 10.0, f"{path.name} looks blank/dark (mean={mean:.1f}, std={std:.1f})"
    return mean, std


def main() -> int:
    if not (DIST_DIR / "index.html").exists():
        print("ERROR: dist/index.html missing. Run `npm run build` first.", file=sys.stderr)
        return 1

    SHOT_DIR.mkdir(parents=True, exist_ok=True)
    http_port = pick_free_port()
    marionette_port = pick_free_port()

    handler = functools.partial(QuietHandler, directory=str(DIST_DIR))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", http_port), handler)
    srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
    srv_thread.start()

    profile_dir = Path(tempfile.mkdtemp(prefix="ff_stargate_"))
    # Enable software WebGL cleanly in headless Linux environments + configure Marionette port
    (profile_dir / "user.js").write_text(
        "\n".join(
            [
                f'user_pref("marionette.port", {marionette_port});',
                'user_pref("webgl.force-enabled", true);',
                'user_pref("webgl.disabled", false);',
                'user_pref("gfx.webrender.software", true);',
                'user_pref("media.volume_scale", "0.0");',
                'user_pref("browser.shell.checkDefaultBrowser", false);',
                'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    ff_env = os.environ.copy()
    ff_env["MOZ_HEADLESS"] = "1"
    ff_env["LIBGL_ALWAYS_SOFTWARE"] = "1"

    ff_proc = subprocess.Popen(
        [
            "firefox",
            "--headless",
            "--marionette",
            "--no-remote",
            "--profile",
            str(profile_dir),
            "about:blank",
        ],
        env=ff_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    client: MarionetteClient | None = None
    try:
        client = MarionetteClient(marionette_port, timeout=30.0)
        client.cmd("WebDriver:NewSession", {"capabilities": {}})
        client.set_viewport(1280, 800)

        url = f"http://127.0.0.1:{http_port}/index.html"
        client.cmd("WebDriver:Navigate", {"url": url})

        # Inject error collector and wait for __stargateApp to initialize
        deadline = time.time() + 20.0
        ready = False
        while time.time() < deadline:
            ready = bool(client.execute_js("return Boolean(window.__stargateApp);"))
            if ready:
                break
            time.sleep(0.25)
        assert ready, "Timed out waiting for window.__stargateApp to initialize"

        # Hook page errors for rest of session
        client.execute_js(
            """
            window.__testErrors = [];
            window.addEventListener('error', (e) => window.__testErrors.push(e.message || String(e)));
            window.addEventListener('unhandledrejection', (e) => window.__testErrors.push(String(e.reason)));
            """
        )

        # Let initial WebGL frames settle
        time.sleep(1.2)

        # 1. Initial-state UI coherence check
        webgl_err_hidden = client.execute_js("return document.getElementById('webgl-error').hidden;")
        assert webgl_err_hidden is True, "WebGL fallback error banner was shown!"

        init_state = client.execute_js("return window.__stargateApp.getState();")
        assert init_state["phase"] == "IDLE", f"Expected IDLE initial phase, got {init_state}"
        dhd_btn_pressed = client.execute_js(
            "return document.querySelector('.cam-btn[data-preset=\"dhd\"]').getAttribute('aria-pressed');"
        )
        assert dhd_btn_pressed == "true", "Default DHD camera preset button should be aria-pressed=true"

        s1 = SHOT_DIR / "01_initial_dhd_desktop.png"
        client.screenshot(s1)
        m1, std1 = assert_non_blank_screenshot(s1)
        print(f"[PASS] 01_initial_dhd_desktop.png rendered (mean={m1:.1f}, std={std1:.1f})")

        # 1B. First-activation frame-time budget assertion (verifies vfx.prewarm eliminated lazy shader compile stall!)
        client.execute_js(
            """
            window.__rafDeltas = [];
            window.__rafCapturing = true;
            window.__rafPrev = performance.now();
            function __trackRaf(now) {
              if (!window.__rafCapturing) return;
              window.__rafDeltas.push(now - window.__rafPrev);
              window.__rafPrev = now;
              requestAnimationFrame(__trackRaf);
            }
            requestAnimationFrame(__trackRaf);
            window.__stargateApp.setSpeedMultiplier(10.0);
            document.getElementById('btn-kawoosh').click();
            """
        )
        # Verify rapid CHEVRON_CASCADE -> KAWOOSH transition while recording frame deltas!
        saw_cascade = False
        saw_first_kawoosh = False
        deadline = time.time() + 10.0
        while time.time() < deadline:
            ph = client.execute_js("return window.__stargateApp.getState().phase;")
            if ph == "CHEVRON_CASCADE":
                saw_cascade = True
            if ph == "KAWOOSH":
                saw_first_kawoosh = True
                time.sleep(0.35)
                break
            time.sleep(0.05)
        deltas = client.execute_js("window.__rafCapturing = false; return window.__rafDeltas;")
        assert saw_first_kawoosh, f"First #btn-kawoosh click never reached KAWOOSH (saw_cascade={saw_cascade})"
        max_delta = max(deltas) if deltas else 0.0
        # Software WebGL normal frame deltas are ~40-250ms; an un-prewarmed shader compile spikes >1500ms!
        assert max_delta < 950.0, (
            f"First wormhole activation stalled main thread (max rAF delta={max_delta:.1f}ms, samples={len(deltas)})"
        )
        print(
            f"[PASS] First activation max rAF delta={max_delta:.1f}ms across {len(deltas)} frames "
            f"(saw_cascade={saw_cascade}, zero shader-compile stall)"
        )
        client.execute_js("window.__stargateApp.setSpeedMultiplier(8.0); window.__stargateApp.closeOrAbort();")
        deadline = time.time() + 5.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.getState().phase;") == "IDLE":
                break
            time.sleep(0.05)
        client.execute_js("window.__stargateApp.setSpeedMultiplier(1.0);")
        time.sleep(0.15)

        # 2. Real mouse-click raycast test on 3D DHD keys + central ruby dome!
        # Speed up animation slightly during automated test so full 7-chevron dial finishes promptly
        client.execute_js("window.__stargateApp.setSpeedMultiplier(2.6);")

        abydos_glyphs = [27, 7, 15, 32, 12, 30]
        clicked_via_raycast = 0
        for g_id in abydos_glyphs:
            pt = client.execute_js("return window.__stargateApp.getDhdKeyScreenCoords(arguments[0]);", [g_id])
            assert pt is not None, f"DHD key {g_id} not visible on screen in default DHD preset!"
            client.click_viewport(pt["x"], pt["y"])
            time.sleep(0.18)
            st = client.execute_js("return window.__stargateApp.getState();")
            if g_id in st["dialedGlyphs"]:
                clicked_via_raycast += 1
            else:
                # If a tight neighbor bevel intersected on software rasterization, fall back via API so flow continues,
                # while still asserting the majority of real clicks hit cleanly!
                client.execute_js("window.__stargateApp.pressGlyph(arguments[0]);", [g_id])

        print(f"[INFO] Real 3D DHD raycast clicks matched {clicked_via_raycast}/6 target keys directly")
        assert clicked_via_raycast >= 4, f"Too few direct 3D DHD clicks hit their projected key ({clicked_via_raycast}/6)"

        # Wait for several chevrons to lock and capture mid-dialing shot
        time.sleep(2.2)
        s2 = SHOT_DIR / "02_dialing_chevron_lock.png"
        client.screenshot(s2)
        assert_non_blank_screenshot(s2)
        st_mid = client.execute_js("return window.__stargateApp.getState();")
        print(f"[PASS] 02_dialing_chevron_lock.png (phase={st_mid['phase']}, locked={st_mid['lockedCount']})")

        # Click the central ruby activation dome on the 3D DHD!
        dome_pt = client.execute_js("return window.__stargateApp.getDhdDomeScreenCoords();")
        assert dome_pt is not None, "DHD central dome not visible on screen!"
        client.click_viewport(dome_pt["x"], dome_pt["y"])
        time.sleep(0.25)
        st_after_dome = client.execute_js("return window.__stargateApp.getState();")
        assert len(st_after_dome["dialedGlyphs"]) == 7, f"Clicking DHD dome should queue 7th symbol, got {st_after_dome}"
        print("[PASS] Clicking 3D DHD central ruby dome committed Chevron 7 (Point of Origin)")

        # Switch to Side Vortex camera preset and wait for KAWOOSH peak!
        client.execute_js("window.__stargateApp.setCameraPreset('side');")
        client.execute_js("window.__stargateApp.setSpeedMultiplier(1.2);")

        saw_kawoosh = False
        kawoosh_shot_taken = False
        deadline = time.time() + 28.0
        while time.time() < deadline:
            st = client.execute_js("return window.__stargateApp.getState();")
            if st["phase"] == "KAWOOSH":
                saw_kawoosh = True
                if not kawoosh_shot_taken:
                    time.sleep(0.85)  # Capture near peak vortex plume extension (~1.0-1.4s into kawoosh)
                    s3 = SHOT_DIR / "03_kawoosh_side.png"
                    client.screenshot(s3)
                    assert_non_blank_screenshot(s3)
                    kawoosh_shot_taken = True
                    print("[PASS] 03_kawoosh_side.png captured during active unstable vortex eruption!")
            if st["phase"] == "ACTIVE":
                break
            time.sleep(0.12)

        assert saw_kawoosh, "Never observed KAWOOSH phase!"
        st_active = client.execute_js("return window.__stargateApp.getState();")
        assert st_active["phase"] == "ACTIVE", f"Expected ACTIVE wormhole, got {st_active}"
        assert st_active["activeDestination"] == "Abydos", f"Expected Abydos, got {st_active}"

        # 4. Capture Active Event Horizon from Front view + verify opacity (no dark green pine bleed-through!)
        client.execute_js("window.__stargateApp.setCameraPreset('front');")
        time.sleep(0.6)
        s4 = SHOT_DIR / "04_event_horizon_front.png"
        client.screenshot(s4)
        assert_non_blank_screenshot(s4)

        # Opacity invariant: sample interior of active event horizon in front view — must be solidly blue/cyan-white
        img4 = Image.open(s4).convert("RGB")
        cx, cy = img4.width // 2 - 40, img4.height // 2 - 20
        blues = []
        for dy in range(-50, 51, 10):
            for dx in range(-50, 51, 10):
                r, g, b = img4.getpixel((cx + dx, cy + dy))
                assert b > r + 15 or (r > 180 and g > 200 and b > 220), (
                    f"Non-wormhole pixel leaked through event horizon at ({cx+dx},{cy+dy}): rgb=({r},{g},{b})"
                )
                blues.append(b)
        print(f"[PASS] 04_event_horizon_front.png verified 100% opaque blue/silver puddle (avg B={sum(blues)/len(blues):.1f})")

        # Verify all audio clips in manifest.json + SFX audition options are served cleanly with HTTP 200
        import urllib.request
        m_data = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{http_port}/audio/manifest.json").read())
        assert len(m_data.get("clips", {})) >= 30, f"Expected >=30 audio clips, got {len(m_data.get('clips', {}))}"
        for cid, info in m_data["clips"].items():
            raw = urllib.request.urlopen(f"http://127.0.0.1:{http_port}/audio/{info['file']}").read()
            assert len(raw) > 2000, f"Audio clip {cid} too small ({len(raw)} bytes)"
        aud_html = urllib.request.urlopen(f"http://127.0.0.1:{http_port}/sfx-audition.html").read()
        assert b"Sound Effects Audition Board" in aud_html
        print(f"[PASS] Verified all {len(m_data['clips'])} MP3 clips & /sfx-audition.html served cleanly via HTTP 200")

        # 5. Ultrawide / short desktop viewport check (1600x600) — check HUD bounds for zero overlap
        client.set_viewport(1600, 600)
        client.execute_js("window.__stargateApp.setCameraPreset('dhd');")
        time.sleep(0.5)
        overlap_ultra = client.execute_js(
            """
            const r1 = document.querySelector('.hud-top-left').getBoundingClientRect();
            const r2 = document.querySelector('.hud-top-right').getBoundingClientRect();
            const r3 = document.querySelector('.camera-presets').getBoundingClientRect();
            const horizOverlap = !(r1.right < r2.left || r2.right < r1.left || r1.bottom < r2.top || r2.bottom < r1.top);
            const botOverlap = !(r1.bottom < r3.top || r3.bottom < r1.top || r1.right < r3.left || r3.right < r1.left);
            return { horizOverlap, botOverlap, w: window.innerWidth, h: window.innerHeight };
            """
        )
        assert not overlap_ultra["horizOverlap"], f"HUD top panels overlap at 1600x600: {overlap_ultra}"
        assert not overlap_ultra["botOverlap"], f"HUD top-left overlaps bottom bar at 1600x600: {overlap_ultra}"
        s5 = SHOT_DIR / "05_ultrawide_1600x600.png"
        client.screenshot(s5)
        assert_non_blank_screenshot(s5)
        print(f"[PASS] 05_ultrawide_1600x600.png verified with zero HUD overlap ({overlap_ultra})")

        # 6. Mobile viewport check (390x844)
        client.set_viewport(390, 844)
        client.execute_js("window.__stargateApp.setCameraPreset('dhd');")
        time.sleep(0.5)
        s6 = SHOT_DIR / "06_mobile_390x844.png"
        client.screenshot(s6)
        assert_non_blank_screenshot(s6)
        print("[PASS] 06_mobile_390x844.png verified")

        # 7. Test the Force Kawoosh button AND the 3D Raymarched SDF Metaball Kawoosh toggle!
        client.set_viewport(1280, 800)
        client.execute_js("window.__stargateApp.setCameraPreset('side');")
        client.execute_js("document.getElementById('btn-kawoosh-mode').click();")
        assert client.execute_js("return window.__stargateApp.getKawooshMode();") == "sdf"
        client.execute_js("window.__stargateApp.setSpeedMultiplier(10.0);")
        client.execute_js("document.getElementById('btn-kawoosh').click();")
        st_forced = client.execute_js("return window.__stargateApp.getState();")
        assert st_forced["phase"] in ("CHEVRON_CASCADE", "KAWOOSH"), (
            f"Expected CHEVRON_CASCADE or KAWOOSH after clicking Kawoosh button, got {st_forced}"
        )
        deadline = time.time() + 6.0
        while time.time() < deadline:
            st_forced = client.execute_js("return window.__stargateApp.getState();")
            if st_forced["phase"] == "KAWOOSH":
                break
            time.sleep(0.05)
        assert st_forced["phase"] == "KAWOOSH", f"Expected KAWOOSH after rapid chevron cascade, got {st_forced}"
        # Slow down right near SDF peak (~1.3s into kawoosh) to capture crystal-clear side profile!
        client.execute_js("window.__stargateApp.setSpeedMultiplier(1.2);")
        time.sleep(0.95)
        s_sdf = SHOT_DIR / "03b_kawoosh_sdf_side.png"
        client.screenshot(s_sdf)
        msdf, ssdf = assert_non_blank_screenshot(s_sdf)
        print(f"[PASS] 03b_kawoosh_sdf_side.png (3D Raymarched SDF Metaball Kawoosh) rendered (mean={msdf:.1f}, std={ssdf:.1f})")
        # Toggle back to classic cleanly
        client.execute_js("document.getElementById('btn-kawoosh-mode').click();")
        assert client.execute_js("return window.__stargateApp.getKawooshMode();") == "classic"

        # 8. Shutdown / abort wormhole and verify return to IDLE
        client.execute_js("window.__stargateApp.setSpeedMultiplier(2.0);")
        client.execute_js("window.__stargateApp.closeOrAbort();")
        time.sleep(0.5)
        st_closed = client.execute_js("return window.__stargateApp.getState();")
        assert st_closed["phase"] == "IDLE", f"Expected IDLE after shutdown, got {st_closed}"
        print("[PASS] Wormhole shutdown returned cleanly to IDLE")

        # 9. Verify live swappable environments (Abydos Desert + Pyramid, Alien Jungle, SGC Bunker) at desktop resolution
        client.set_viewport(1280, 800)
        env_ids = client.execute_js("return window.__stargateApp.getEnvironmentIds();")
        assert env_ids == ["snowy-forest", "abydos-desert", "alien-jungle", "sgc-bunker"], f"Unexpected envs: {env_ids}"

        for env_id, preset, shot_name in [
            ("abydos-desert", "front", "07_env_abydos_desert_front.png"),
            ("abydos-desert", "aerial", "08_env_abydos_desert_pyramid.png"),
            ("alien-jungle", "front", "09_env_alien_jungle_front.png"),
            ("sgc-bunker", "front", "10_env_sgc_bunker_front.png"),
            ("sgc-bunker", "aerial", "11_env_sgc_bunker_control_room.png"),
        ]:
            switched = client.execute_js("return window.__stargateApp.setEnvironment(arguments[0]);", [env_id])
            assert switched is True, f"Failed to switch to environment {env_id}"
            client.execute_js("window.__stargateApp.setCameraPreset(arguments[0]);", [preset])
            time.sleep(0.55)
            sp = SHOT_DIR / shot_name
            client.screenshot(sp)
            m_e, s_e = assert_non_blank_screenshot(sp)
            cur_id = client.execute_js("return window.__stargateApp.getEnvironmentId();")
            assert cur_id == env_id, f"Active environment mismatch: {cur_id} != {env_id}"
            print(f"[PASS] {shot_name} ({env_id} / {preset}) rendered cleanly (mean={m_e:.1f}, std={s_e:.1f})")

        # Verify SGC Titanium Iris toggle works in SGC Bunker (hidden in off-world scenes, closes cleanly in SGC!)
        iris_btn_visible = client.execute_js("return document.getElementById('btn-iris').hidden === false;")
        assert iris_btn_visible is True, "SGC Iris button should be visible inside SGC Bunker!"
        client.execute_js("window.__stargateApp.setCameraPreset('front');")
        client.execute_js("window.__stargateApp.setSpeedMultiplier(5.0);")
        client.execute_js("window.__stargateApp.forceKawoosh();")
        deadline = time.time() + 10.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.getState().phase;") == "ACTIVE":
                break
            time.sleep(0.1)
        assert client.execute_js("return window.__stargateApp.setIrisClosed(true);") is True
        deadline = time.time() + 8.0
        iris_p = 0.0
        while time.time() < deadline:
            iris_p = float(client.execute_js("return window.__stargateApp.getIrisProgress();"))
            if iris_p >= 0.99:
                break
            time.sleep(0.12)
        assert iris_p > 0.95, f"Expected SGC Iris fully closed (>0.95), got {iris_p}"
        s_iris = SHOT_DIR / "12_env_sgc_iris_closed.png"
        client.screenshot(s_iris)
        assert_non_blank_screenshot(s_iris)
        # Also capture Vortex Side angle to visually confirm recessed Iris never clips Stargate ring/glyphs!
        client.execute_js("window.__stargateApp.setCameraPreset('side');")
        time.sleep(0.35)
        s_iris_side = SHOT_DIR / "12b_env_sgc_iris_side.png"
        client.screenshot(s_iris_side)
        assert_non_blank_screenshot(s_iris_side)
        print(f"[PASS] 12_env_sgc_iris_closed.png & 12b_env_sgc_iris_side.png verified recessed Iris (progress={iris_p:.2f})")
        client.execute_js("window.__stargateApp.setIrisClosed(false);")
        client.execute_js("window.__stargateApp.closeOrAbort();")
        client.execute_js("window.__stargateApp.setSpeedMultiplier(1.0);")

        # Switch back to Snowy Forest and verify Iris is available in ALL scenes (never hidden off-world!)
        assert client.execute_js("return window.__stargateApp.setEnvironment('snowy-forest');") is True
        time.sleep(0.35)
        assert client.execute_js("return document.getElementById('btn-iris').hidden === false;") is True
        # Verify closed Iris suppresses kawoosh completely (goes straight to ACTIVE behind closed Iris!)
        assert client.execute_js("return window.__stargateApp.setIrisClosed(true);") is True
        client.execute_js("window.__stargateApp.setSpeedMultiplier(10.0);")
        client.execute_js("window.__stargateApp.forceKawoosh();")
        deadline = time.time() + 6.0
        saw_kawoosh_with_iris = False
        while time.time() < deadline:
            ph = client.execute_js("return window.__stargateApp.getState().phase;")
            if ph == "KAWOOSH":
                saw_kawoosh_with_iris = True
            if ph == "ACTIVE":
                break
            time.sleep(0.05)
        assert not saw_kawoosh_with_iris, "Kawoosh should NOT play when the Titanium Iris is closed!"
        client.execute_js("window.__stargateApp.closeOrAbort();")
        deadline = time.time() + 5.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.getState().phase;") == "IDLE":
                break
            time.sleep(0.05)

        # Verify Goa'uld Santa AND Goa'uld Cat do NOT open closed Iris (stay closed -> THUD impact!)
        for blocked_kind in ("goauld-santa", "goauld-cat"):
            client.execute_js("window.__stargateApp.setSpeedMultiplier(10.0);")
            client.execute_js("window.__stargateApp.triggerEasterEgg(arguments[0]);", [blocked_kind])
            deadline = time.time() + 8.0
            while time.time() < deadline:
                if client.execute_js("return window.__stargateApp.getState().phase;") == "ACTIVE":
                    break
                time.sleep(0.06)
            time.sleep(0.35)
            assert client.execute_js("return window.__stargateApp.getIrisProgress();") > 0.9, (
                f"Iris should stay CLOSED for {blocked_kind}!"
            )
            client.execute_js("window.__stargateApp.closeOrAbort();")
            deadline = time.time() + 5.0
            while time.time() < deadline:
                if client.execute_js("return window.__stargateApp.getState().phase;") == "IDLE":
                    break
                time.sleep(0.05)

        # Verify Good Santa DOES automatically open closed Iris ("Code received!")
        client.execute_js("window.__stargateApp.triggerEasterEgg('santa');")
        deadline = time.time() + 8.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.getState().phase;") == "ACTIVE":
                break
            time.sleep(0.06)
        deadline = time.time() + 6.0
        while time.time() < deadline:
            if float(client.execute_js("return window.__stargateApp.getIrisProgress();")) < 0.15:
                break
            time.sleep(0.08)
        assert float(client.execute_js("return window.__stargateApp.getIrisProgress();")) < 0.15, (
            "Good Santa should automatically open the closed Iris after 'Code received!'!"
        )
        client.execute_js("window.__stargateApp.closeOrAbort(); window.__stargateApp.setSpeedMultiplier(1.0);")
        deadline = time.time() + 5.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.getState().phase;") == "IDLE":
                break
            time.sleep(0.05)
        print("[PASS] Verified all-scenes Iris, kawoosh suppression when closed, Goa'uld THUD block, and Good Santa IDC auto-open!")

        # 10. Verify ALL 5 Sculpted Incoming-Wormhole Easter Eggs (Cat, Goa'uld Cat, Shiba Inu, Santa, Goa'uld Santa + Symbiote + 2 Serpent Guards!)
        client.execute_js("window.__stargateApp.setCameraPreset('front');")
        for kind, shot_name, trigger_opts, pause_wait in [
            ("cat", "13_easter_egg_cat.png", None, 1.18),
            ("goauld-cat", "15b_easter_egg_goauld_cat.png", None, 1.25),
            ("shiba", "15f_easter_egg_shiba.png", None, 1.22),
            ("santa", "14_easter_egg_santa.png", None, 1.18),
            ("goauld-santa", "15_easter_egg_goauld_santa.png", {"forceSerpentGuards": True}, 1.24),
        ]:
            client.execute_js("window.__stargateApp.setSpeedMultiplier(10.0);")
            if kind == "shiba":
                # Verify pressing 'I' directly triggers the Shiba Inu visitor!
                client.execute_js("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyI', bubbles: true }));")
            elif trigger_opts is not None:
                client.execute_js("window.__stargateApp.triggerEasterEgg(arguments[0], arguments[1]);", [kind, trigger_opts])
            else:
                client.execute_js("window.__stargateApp.triggerEasterEgg(arguments[0]);", [kind])
            deadline = time.time() + 14.0
            while time.time() < deadline:
                if client.execute_js("return window.__stargateApp.getState().phase;") == "ACTIVE":
                    break
                time.sleep(0.08)
            if kind == "goauld-santa":
                assert client.execute_js("return window.__stargateApp.hasActiveSerpentGuards();") is True, (
                    "Expected 2 Serpent Guard Jaffa escort active when forceSerpentGuards=True!"
                )
            # Let visitor walk straight out of the Event Horizon onto the Stargate pad & pause
            client.execute_js("window.__stargateApp.setSpeedMultiplier(3.0);")
            time.sleep(pause_wait)
            ep = SHOT_DIR / shot_name
            client.screenshot(ep)
            me, se = assert_non_blank_screenshot(ep)
            # Assert ZERO upper-left HUD text overflow inside .hud-top-left even during incoming wormholes!
            hud_overflow = client.execute_js(
                """
                const panel = document.querySelector('.hud-top-left').getBoundingClientRect();
                const kids = Array.from(document.querySelectorAll('.hud-top-left *'));
                const bad = [];
                for (const el of kids) {
                  const r = el.getBoundingClientRect();
                  if (r.width > 0 && (r.right > panel.right + 1.5 || r.left < panel.left - 1.5)) {
                    bad.push({ tag: el.tagName, cls: el.className, text: (el.textContent || '').slice(0, 32), right: r.right, panelRight: panel.right });
                  }
                }
                return bad;
                """
            )
            assert hud_overflow == [], f"HUD top-left text overflow detected during {kind}: {hud_overflow}"
            print(f"[PASS] {shot_name} ({kind} Easter egg paused on Stargate pad, zero HUD overflow) rendered (mean={me:.1f}, std={se:.1f})")
            if kind == "goauld-santa":
                # Capture tight close-up of Goa'uld Santa + open present wiggling symbiote + 2 Serpent Guard Jaffa!
                client.execute_js("window.__stargateApp.setSpeedMultiplier(0.25);")
                client.execute_js("window.__stargateApp.setCameraPose([0.0, 2.05, 6.25], [0.0, 1.55, 2.45]);")
                time.sleep(0.25)
                ep_close = SHOT_DIR / "15c_goauld_santa_symbiote_guards_closeup.png"
                client.screenshot(ep_close)
                mc, sc = assert_non_blank_screenshot(ep_close)
                print(f"[PASS] 15c_goauld_santa_symbiote_guards_closeup.png rendered (mean={mc:.1f}, std={sc:.1f})")
                # Tight close-up of the right Serpent Guard's fully armored cobra helmet & ruby jewel eyes
                client.execute_js("window.__stargateApp.setCameraPose([1.15, 2.38, 3.65], [1.15, 2.28, 2.15]);")
                time.sleep(0.18)
                ep_helm = SHOT_DIR / "15e_serpent_guard_helmet_closeup.png"
                client.screenshot(ep_helm)
                mh, sh = assert_non_blank_screenshot(ep_helm)
                print(f"[PASS] 15e_serpent_guard_helmet_closeup.png rendered (mean={mh:.1f}, std={sh:.1f})")
                client.execute_js("window.__stargateApp.setCameraPreset('front');")
            if kind == "shiba":
                # Capture tight close-up of the Shiba Inu on the Stargate dais!
                client.execute_js("window.__stargateApp.setSpeedMultiplier(0.25);")
                client.execute_js("window.__stargateApp.setCameraPose([-0.95, 1.52, 4.45], [0.0, 1.18, 2.65]);")
                time.sleep(0.22)
                ep_shiba = SHOT_DIR / "15g_shiba_closeup.png"
                client.screenshot(ep_shiba)
                msh, ssh = assert_non_blank_screenshot(ep_shiba)
                print(f"[PASS] 15g_shiba_closeup.png rendered (mean={msh:.1f}, std={ssh:.1f})")
                client.execute_js("window.__stargateApp.setCameraPreset('front');")
            if kind == "goauld-cat":
                # Capture close-up of Goa'uld Cat with glowing golden eyes & royal gold collar!
                client.execute_js("window.__stargateApp.setSpeedMultiplier(0.25);")
                client.execute_js("window.__stargateApp.setCameraPose([-0.35, 1.48, 4.35], [0.0, 1.18, 2.65]);")
                time.sleep(0.22)
                ep_gcat = SHOT_DIR / "15d_goauld_cat_closeup.png"
                client.screenshot(ep_gcat)
                mg, sg = assert_non_blank_screenshot(ep_gcat)
                print(f"[PASS] 15d_goauld_cat_closeup.png rendered (mean={mg:.1f}, std={sg:.1f})")
                client.execute_js("window.__stargateApp.setCameraPreset('front');")
            if kind == "cat":
                # Also advance cat out into the snow & capture the 5 stepped dark-gunmetal SG-1 Transport Rings!
                client.execute_js("window.__stargateApp.setSpeedMultiplier(6.0);")
                time.sleep(1.12)
                ep_rings = SHOT_DIR / "13b_easter_egg_cat_rings.png"
                client.screenshot(ep_rings)
                mr, sr = assert_non_blank_screenshot(ep_rings)
                print(f"[PASS] 13b_easter_egg_cat_rings.png (Cat inside active SG-1 Transport Rings) rendered (mean={mr:.1f}, std={sr:.1f})")
            client.execute_js("window.__stargateApp.setSpeedMultiplier(1.0);")
            client.execute_js("window.__stargateApp.closeOrAbort();")
            time.sleep(0.25)

        # 11. Verify Full 3D WASD Movement + 3D Wormhole Tunnel + Gentle Emergence + One-Way & Same-Place Guards!
        # 11A. Full 3D WASD + Space flight works smoothly even if a HUD <select> previously had focus!
        client.execute_js(
            """
            window.__stargateApp.setEnvironment('snowy-forest');
            window.__stargateApp.setCameraPreset('dhd');
            document.getElementById('preset-select').focus();
            """
        )
        time.sleep(0.12)
        pos_before_wasd = client.execute_js("return window.__stargateApp.getCameraPosition();")
        client.execute_js(
            """
            const down = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }));
            down('KeyW');
            down('KeyD');
            down('Space');
            """
        )
        time.sleep(0.55)
        client.execute_js(
            """
            const up = (code) => window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
            up('KeyW');
            up('KeyD');
            up('Space');
            """
        )
        pos_after_wasd = client.execute_js("return window.__stargateApp.getCameraPosition();")
        dx_wasd = abs(pos_after_wasd[0] - pos_before_wasd[0])
        dy_wasd = pos_after_wasd[1] - pos_before_wasd[1]
        dz_wasd = pos_before_wasd[2] - pos_after_wasd[2]
        assert dx_wasd > 0.35 and dy_wasd > 0.25 and dz_wasd > 0.35, (
            f"Full 3D WASD + Space should move camera along X/Y/Z cleanly: before={pos_before_wasd}, after={pos_after_wasd}"
        )
        print(
            f"[PASS] Full 3D WASD + Space flight verified (dx={dx_wasd:.2f}m, dy={dy_wasd:.2f}m, dz={dz_wasd:.2f}m)"
        )

        # 11B. Dialing Abydos from Snowy Forest -> 3D Wormhole Tunnel -> arrives in 'abydos-desert' with short emergence!
        client.execute_js(
            """
            window.__stargateApp.setIrisClosed(false);
            window.__stargateApp.setSpeedMultiplier(10.0);
            document.getElementById('preset-select').value = 'abydos';
            document.getElementById('btn-kawoosh').click();
            """
        )
        deadline = time.time() + 10.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.getState().phase;") == "ACTIVE":
                break
            time.sleep(0.06)
        st_out = client.execute_js("return window.__stargateApp.getState();")
        assert st_out["phase"] == "ACTIVE" and st_out["wormholeDirection"] == "outgoing", (
            f"Expected ACTIVE outgoing Abydos wormhole before transit, got {st_out}"
        )
        client.execute_js("window.__stargateApp.setSpeedMultiplier(1.0);")
        client.execute_js("window.__stargateApp.setCameraPose([0.0, 3.05, 1.4], [0.0, 2.9, -4.0]);")
        time.sleep(0.18)
        client.execute_js("window.__stargateApp.setCameraPose([0.0, 3.05, -0.5], [0.0, 2.9, -5.5]);")

        # Wait to enter the 3D cylindrical wormhole travel tunnel & capture mid-flight proof screenshot!
        saw_tunnel = False
        deadline = time.time() + 3.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.isInWormholeTunnel();"):
                saw_tunnel = True
                time.sleep(0.45)  # Past entry flash, right inside the glowing energy cylinder + warp stars
                s17a = SHOT_DIR / "17a_wormhole_tunnel.png"
                client.screenshot(s17a)
                m17a, std17a = assert_non_blank_screenshot(s17a)
                print(
                    f"[PASS] 17a_wormhole_tunnel.png (3D cylindrical energy tunnel + warp stars) rendered "
                    f"(mean={m17a:.1f}, std={std17a:.1f})"
                )
                break
            time.sleep(0.04)
        assert saw_tunnel, "Never entered the 3D wormhole travel tunnel scene!"

        deadline = time.time() + 6.0
        while time.time() < deadline:
            if (
                client.execute_js("return window.__stargateApp.getEnvironmentId();") == "abydos-desert"
                and not client.execute_js("return window.__stargateApp.isWormholeTransiting();")
            ):
                break
            time.sleep(0.08)
        assert client.execute_js("return window.__stargateApp.getEnvironmentId();") == "abydos-desert", (
            "Passing through Abydos Event Horizon should switch scene to abydos-desert!"
        )
        time.sleep(0.45)
        emerge_pos = client.execute_js("return window.__stargateApp.getCameraPosition();")
        emerge_target = client.execute_js("return window.__stargateApp.getCameraTarget();")
        # Gentle short step forward onto the gate platform (not pushed far across the clearing!)
        assert 0.85 < emerge_pos[2] < 2.25 and emerge_target[2] > emerge_pos[2] + 2.0, (
            f"Camera should emerge gently near gate threshold (0.85 < z < 2.25), got pos={emerge_pos}, target={emerge_target}"
        )
        st_arrived = client.execute_js("return window.__stargateApp.getState();")
        assert st_arrived["phase"] == "ACTIVE" and st_arrived["wormholeDirection"] == "incoming", (
            f"Destination gate should be an ACTIVE one-way incoming wormhole, got {st_arrived}"
        )
        s17b = SHOT_DIR / "17b_wormhole_transit_abydos.png"
        client.screenshot(s17b)
        m17b, std17b = assert_non_blank_screenshot(s17b)
        print(
            f"[PASS] 17b_wormhole_transit_abydos.png (gentle emergence pos={[round(v, 2) for v in emerge_pos]} "
            f"-> target={[round(v, 2) for v in emerge_target]}, direction=incoming) (mean={m17b:.1f}, std={std17b:.1f})"
        )

        # 11C. One-Way Enforcement: walking BACK through the incoming Event Horizon must NOT travel back!
        time.sleep(2.4)  # Clear any transit cooldown so only one-way physics prevents return
        client.execute_js("window.__stargateApp.setCameraPose([0.0, 2.8, 1.1], [0.0, 2.7, -4.0]);")
        time.sleep(0.16)
        client.execute_js("window.__stargateApp.setCameraPose([0.0, 2.8, -0.6], [0.0, 2.7, -5.5]);")
        time.sleep(0.35)
        assert client.execute_js("return window.__stargateApp.getEnvironmentId();") == "abydos-desert", (
            "One-way wormhole violated: walking back into incoming gate changed environment!"
        )
        assert client.execute_js("return window.__stargateApp.isWormholeTransiting();") is False, (
            "One-way wormhole violated: transit started on incoming gate!"
        )
        one_way_msg = str(client.execute_js("return document.getElementById('status-message').textContent;"))
        assert "one-way" in one_way_msg.lower(), f"Expected one-way status hint, got: {one_way_msg}"
        print(f"[PASS] One-way incoming wormhole blocked return transit ('{one_way_msg}')")

        # 11D. Same-Place Dialing Disallowed: cannot dial Abydos while already on Abydos Desert!
        client.execute_js("window.__stargateApp.closeOrAbort(); window.__stargateApp.setSpeedMultiplier(10.0);")
        deadline = time.time() + 5.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.getState().phase;") == "IDLE":
                break
            time.sleep(0.05)
        abydos_opt_disabled = client.execute_js(
            "return document.querySelector('#preset-select option[value=\"abydos\"]').disabled;"
        )
        assert abydos_opt_disabled is True, "Abydos preset option should be disabled while in Abydos Desert!"
        dial_same_ok = client.execute_js("return window.__stargateApp.dialPreset('abydos');")
        assert dial_same_ok is False, "dialPreset('abydos') must be rejected while already in Abydos Desert!"
        assert client.execute_js("return window.__stargateApp.getState().phase;") == "ABORTING", (
            "Same-place dial should immediately abort with dial-fail feedback!"
        )
        deadline = time.time() + 4.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.getState().phase;") == "IDLE":
                break
            time.sleep(0.05)
        print("[PASS] Same-place dialing (Abydos from Abydos Desert) cleanly disabled and rejected!")

        # 11E. Non-Abydos address (Chulak) from abydos-desert -> MUST randomly arrive in a different world!
        client.execute_js(
            """
            document.getElementById('preset-select').value = 'chulak';
            document.getElementById('btn-kawoosh').click();
            """
        )
        deadline = time.time() + 10.0
        while time.time() < deadline:
            if client.execute_js("return window.__stargateApp.getState().phase;") == "ACTIVE":
                break
            time.sleep(0.06)
        client.execute_js("window.__stargateApp.setSpeedMultiplier(1.0);")
        client.execute_js("window.__stargateApp.setCameraPose([0.0, 3.05, 1.4], [0.0, 2.9, -4.0]);")
        time.sleep(0.18)
        client.execute_js("window.__stargateApp.setCameraPose([0.0, 3.05, -0.5], [0.0, 2.9, -5.5]);")
        deadline = time.time() + 6.0
        arrived_env = "abydos-desert"
        while time.time() < deadline:
            arrived_env = client.execute_js("return window.__stargateApp.getEnvironmentId();")
            if arrived_env != "abydos-desert" and not client.execute_js("return window.__stargateApp.isWormholeTransiting();"):
                break
            time.sleep(0.08)
        assert arrived_env != "abydos-desert", (
            "Passing through non-Abydos Event Horizon should randomly switch to a different world!"
        )
        print(f"[PASS] Non-Abydos (Chulak) wormhole transit randomly arrived at '{arrived_env}' (never same world)!")
        client.execute_js("window.__stargateApp.closeOrAbort();")
        time.sleep(0.25)

        # Verify discreet mobile-only visitor menu button stays strictly hidden on desktop!
        desktop_visitor_display = client.execute_js(
            "return getComputedStyle(document.getElementById('btn-visitor-menu')).display;"
        )
        assert desktop_visitor_display == "none", (
            f"Mobile visitor menu button should be hidden on desktop, got display={desktop_visitor_display}"
        )
        print("[PASS] Discreet mobile-only visitor menu button is cleanly hidden on desktop")

        # 10. Assert zero runtime JS errors on desktop
        errs = client.execute_js("return window.__testErrors;")
        assert errs == [], f"Unexpected runtime page errors: {errs}"
        print("[PASS] Zero uncaught JS/WebGL errors across entire desktop E2E lifecycle!")

        # 11. Dedicated Mobile-Emulated Firefox Profile Smoke Test (exercises `isMobile` WebGL & touch codepath!)
        run_mobile_emulated_smoke(http_port)

        # 12. Secondary Headless Chromium Mobile (Android ANGLE) Smoke Check (catches Chromium/ANGLE regressions!)
        run_chromium_mobile_angle_smoke()
        return 0
    finally:
        if client is not None:
            client.close()
        ff_proc.terminate()
        try:
            ff_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            ff_proc.kill()
        server.shutdown()
        shutil.rmtree(profile_dir, ignore_errors=True)


def run_mobile_emulated_smoke(http_port: int) -> None:
    """Boots a separate headless Firefox profile with an iOS Safari mobile User-Agent at 390x844
    so the mobile `isMobile` WebGL initialization, staggered prewarm, deferred SDF shader compile,
    and responsive HUD layout are exercised end-to-end automatically."""
    mobile_port = pick_free_port()
    mobile_profile = Path(tempfile.mkdtemp(prefix="ff_stargate_mobile_"))
    mobile_ua = (
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) "
        "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
    )
    (mobile_profile / "user.js").write_text(
        "\n".join(
            [
                f'user_pref("marionette.port", {mobile_port});',
                f'user_pref("general.useragent.override", "{mobile_ua}");',
                'user_pref("webgl.force-enabled", true);',
                'user_pref("webgl.disabled", false);',
                'user_pref("gfx.webrender.software", true);',
                'user_pref("media.volume_scale", "0.0");',
                'user_pref("browser.shell.checkDefaultBrowser", false);',
                'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    ff_env = os.environ.copy()
    ff_env["MOZ_HEADLESS"] = "1"
    ff_env["LIBGL_ALWAYS_SOFTWARE"] = "1"

    m_proc = subprocess.Popen(
        [
            "firefox",
            "--headless",
            "--marionette",
            "--no-remote",
            "--profile",
            str(mobile_profile),
            "about:blank",
        ],
        env=ff_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    m_client: MarionetteClient | None = None
    try:
        m_client = MarionetteClient(mobile_port, timeout=30.0)
        m_client.cmd("WebDriver:NewSession", {"capabilities": {}})
        m_client.set_viewport(390, 844)
        m_client.cmd("WebDriver:Navigate", {"url": f"http://127.0.0.1:{http_port}/index.html"})

        deadline = time.time() + 20.0
        ready = False
        while time.time() < deadline:
            ready = bool(m_client.execute_js("return Boolean(window.__stargateApp);"))
            if ready:
                break
            time.sleep(0.2)
        assert ready, "Mobile-emulated profile timed out waiting for window.__stargateApp!"

        m_client.execute_js(
            """
            window.__mobileErrors = [];
            window.addEventListener('error', (e) => window.__mobileErrors.push(e.message || String(e)));
            window.addEventListener('unhandledrejection', (e) => window.__mobileErrors.push(String(e.reason)));
            """
        )
        # Let staggered mobile prewarm (160ms + 420ms) settle cleanly
        time.sleep(1.0)

        ua = str(m_client.execute_js("return navigator.userAgent;"))
        assert "iPhone" in ua and "Mobile" in ua, f"Expected mobile UA override, got {ua}"
        assert m_client.execute_js("return document.getElementById('webgl-error').hidden;") is True, (
            "Mobile-emulated profile displayed WebGL error banner!"
        )

        # Verify HUD top-left has zero child overflow on 390x844 mobile
        m_overflow = m_client.execute_js(
            """
            const panel = document.querySelector('.hud-top-left').getBoundingClientRect();
            const bad = [];
            for (const el of document.querySelectorAll('.hud-top-left *')) {
              const r = el.getBoundingClientRect();
              if (r.width > 0 && (r.right > panel.right + 1.5 || r.left < panel.left - 1.5)) {
                bad.push({ tag: el.tagName, cls: el.className, right: r.right, panelRight: panel.right });
              }
            }
            return bad;
            """
        )
        assert m_overflow == [], f"Mobile HUD top-left overflow detected: {m_overflow}"

        # Verify discreet mobile visitor menu is visible on mobile, opens cleanly inside 390x844, and triggers a visitor!
        assert m_client.execute_js("return document.body.classList.contains('is-mobile');") is True, (
            "Expected body.is-mobile class on mobile profile!"
        )
        mob_vbtn_display = m_client.execute_js(
            "return getComputedStyle(document.getElementById('btn-visitor-menu')).display;"
        )
        assert mob_vbtn_display != "none", f"Expected mobile visitor button visible, got display={mob_vbtn_display}"
        assert m_client.execute_js("return document.getElementById('visitor-menu').hidden;") is True

        m_client.execute_js("document.getElementById('btn-visitor-menu').click();")
        time.sleep(0.18)
        assert m_client.execute_js("return document.getElementById('visitor-menu').hidden;") is False, (
            "Expected visitor menu popover to open when tapping #btn-visitor-menu!"
        )
        menu_bounds = m_client.execute_js(
            """
            const r = document.getElementById('visitor-menu').getBoundingClientRect();
            const items = document.querySelectorAll('#visitor-menu .visitor-menu-item').length;
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: window.innerWidth, vh: window.innerHeight, items };
            """
        )
        assert menu_bounds["items"] == 6, f"Expected 6 visitor menu items, got {menu_bounds}"
        assert menu_bounds["left"] >= 0 and menu_bounds["right"] <= menu_bounds["vw"] + 1.5, (
            f"Mobile visitor menu overflows horizontally: {menu_bounds}"
        )
        assert menu_bounds["top"] >= 0 and menu_bounds["bottom"] <= menu_bounds["vh"] + 1.5, (
            f"Mobile visitor menu overflows vertically: {menu_bounds}"
        )
        s_mob_menu = SHOT_DIR / "16b_mobile_visitor_menu_open.png"
        m_client.screenshot(s_mob_menu)
        assert_non_blank_screenshot(s_mob_menu)

        # Tap Shiba Inu inside visitor menu -> closes menu and starts incoming visitor sequence!
        m_client.execute_js("window.__stargateApp.setSpeedMultiplier(10.0);")
        m_client.execute_js("document.querySelector('#visitor-menu [data-visitor=\"shiba\"]').click();")
        time.sleep(0.25)
        assert m_client.execute_js("return document.getElementById('visitor-menu').hidden;") is True, (
            "Visitor menu should close immediately after picking a visitor!"
        )
        st_mob_vis = m_client.execute_js("return window.__stargateApp.getState();")
        assert st_mob_vis["phase"] in ("CHEVRON_CASCADE", "KAWOOSH", "ACTIVE"), (
            f"Expected incoming visitor sequence after tapping Shiba Inu, got {st_mob_vis}"
        )
        m_client.execute_js("window.__stargateApp.closeOrAbort();")
        deadline = time.time() + 5.0
        while time.time() < deadline:
            if m_client.execute_js("return window.__stargateApp.getState().phase;") == "IDLE":
                break
            time.sleep(0.06)
        print("[PASS] 16b_mobile_visitor_menu_open.png verified discreet mobile visitor menu open + Shiba Inu trigger!")

        # Trigger classic kawoosh -> ACTIVE on mobile codepath
        m_client.execute_js("window.__stargateApp.setSpeedMultiplier(10.0);")
        m_client.execute_js("document.getElementById('btn-kawoosh').click();")
        deadline = time.time() + 10.0
        while time.time() < deadline:
            if m_client.execute_js("return window.__stargateApp.getState().phase;") == "ACTIVE":
                break
            time.sleep(0.08)
        assert m_client.execute_js("return window.__stargateApp.getState().phase;") == "ACTIVE", (
            "Mobile-emulated kawoosh never settled into ACTIVE!"
        )

        s_mob = SHOT_DIR / "16_mobile_emulated_ios_390x844.png"
        m_client.screenshot(s_mob)
        mm, sm = assert_non_blank_screenshot(s_mob)

        # Also test deferred on-demand SDF Metaball shader compilation on mobile!
        m_client.execute_js("document.getElementById('btn-kawoosh-mode').click();")
        m_client.execute_js("document.getElementById('btn-kawoosh').click();")
        deadline = time.time() + 10.0
        saw_sdf_kawoosh = False
        while time.time() < deadline:
            if m_client.execute_js("return window.__stargateApp.getState().phase;") == "KAWOOSH":
                saw_sdf_kawoosh = True
                time.sleep(0.2)
                break
            time.sleep(0.06)
        assert saw_sdf_kawoosh, "Mobile-emulated on-demand SDF kawoosh did not activate!"

        m_errs = m_client.execute_js("return window.__mobileErrors;")
        assert m_errs == [], f"Unexpected mobile-emulated JS/WebGL errors: {m_errs}"
        print(
            f"[PASS] 16_mobile_emulated_ios_390x844.png (iOS mobile UA path + classic & on-demand SDF kawoosh, "
            f"zero HUD overflow, zero errors) rendered (mean={mm:.1f}, std={sm:.1f})"
        )
    finally:
        if m_client is not None:
            m_client.close()
        m_proc.terminate()
        try:
            m_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            m_proc.kill()
        shutil.rmtree(mobile_profile, ignore_errors=True)


def run_chromium_mobile_angle_smoke() -> None:
    """Runs a secondary headless Chromium Mobile (Android Pixel 8 + ANGLE/SwiftShader) smoke check
    without remote debugging so Chromium/ANGLE shader compilation, WebGL context health, bounded
    mobile startup audio fetching, and mobile viewport rendering are verified alongside Firefox."""
    chrome_bin = (
        shutil.which("google-chrome")
        or shutil.which("chromium")
        or shutil.which("chromium-browser")
    )
    if not chrome_bin:
        print("[SKIP] Secondary Chromium Mobile ANGLE smoke check skipped (no chrome/chromium binary found)")
        return

    audio_requests: list[str] = []
    total_requests: list[str] = []

    class CountingHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args: object, **kwargs: object) -> None:
            super().__init__(*args, directory=str(DIST_DIR), **kwargs)  # type: ignore[arg-type]

        def log_message(self, format: str, *args: object) -> None:
            msg = format % args
            total_requests.append(msg)
            if "/audio/" in msg:
                audio_requests.append(msg)

    port = pick_free_port()
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), CountingHandler)
    srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
    srv_thread.start()

    mobile_chrome_ua = (
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Mobile Safari/537.36"
    )
    shot_path = SHOT_DIR / "16c_mobile_chrome_angle_390x844.png"
    shot_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        chrome_bin,
        "--headless=new",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--window-size=390,844",
        f"--user-agent={mobile_chrome_ua}",
        "--virtual-time-budget=4500",
        f"--screenshot={shot_path}",
        "--dump-dom",
        f"http://127.0.0.1:{port}/index.html",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60, check=False)
    finally:
        srv.shutdown()

    assert proc.returncode == 0, (
        f"Headless Chromium Mobile exited with code {proc.returncode}: {proc.stderr[-600:]}"
    )

    dom = proc.stdout
    bad_stderr: list[str] = []
    for line in proc.stderr.splitlines():
        low = line.lower()
        # Ignore benign Linux desktop portal DBus warnings unrelated to browser/WebGL runtime
        if "dbus/object_proxy.cc" in low or "org.freedesktop.portal" in low:
            continue
        if (
            "console" in low
            or "uncaught" in low
            or "webglcontextlost" in low
            or "shader" in low
            or "gl_error" in low
            or "invalid_operation" in low
        ):
            bad_stderr.append(line.strip())

    assert bad_stderr == [], f"Chromium Mobile ANGLE console/WebGL errors detected: {bad_stderr}"
    assert "is-mobile" in dom, "Chromium Mobile DOM missing body.is-mobile class!"
    assert 'id="webgl-error" class="webgl-error" hidden' in dom, (
        "Chromium Mobile displayed the WebGL fallback error banner!"
    )
    assert 'id="btn-visitor-menu"' in dom, "Chromium Mobile DOM missing discreet mobile visitor menu button!"
    assert len(audio_requests) <= 14, (
        f"Chromium Mobile startup audio burst exceeded mobile cap (<= 14): got {len(audio_requests)}"
    )

    mean_val, std_val = assert_non_blank_screenshot(shot_path)
    print(
        f"[PASS] 16c_mobile_chrome_angle_390x844.png (Chromium Mobile Android ANGLE smoke, "
        f"audio_reqs={len(audio_requests)}, zero console/WebGL errors) rendered "
        f"(mean={mean_val:.1f}, std={std_val:.1f})"
    )


if __name__ == "__main__":
    if "--chromium-only" in sys.argv:
        run_chromium_mobile_angle_smoke()
        sys.exit(0)
    sys.exit(main())
