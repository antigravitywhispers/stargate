#!/usr/bin/env python3
"""Captures deterministic screenshots + smooth MP4 video of the Stargate Kawoosh -> Event Horizon
transition in headless Firefox for genuine before-and-after visual verification.

Usage:
  /home/agente/tools/TangoFlux/.venv/bin/python scripts/capture_kawoosh_proof.py before
  /home/agente/tools/TangoFlux/.venv/bin/python scripts/capture_kawoosh_proof.py after
"""

from __future__ import annotations

import base64
import functools
import http.server
import io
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

import imageio.v2 as imageio
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"
ARTIFACT_DIR = Path("/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/proof")


def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


class MarionetteClient:
    def __init__(self, port: int, timeout: float = 25.0) -> None:
        deadline = time.time() + timeout
        self.sock = None
        while time.time() < deadline:
            try:
                self.sock = socket.create_connection(("127.0.0.1", port), timeout=5.0)
                break
            except OSError:
                time.sleep(0.2)
        if self.sock is None:
            raise RuntimeError(f"Could not connect to Firefox Marionette on port {port}")
        self.sock.settimeout(30.0)
        self.buf = b""
        self.msg_id = 0
        self._recv_packet()

    def _recv_exact(self, n: int) -> bytes:
        assert self.sock is not None
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise EOFError("Marionette socket closed")
            self.buf += chunk
        out = self.buf[:n]
        self.buf = self.buf[n:]
        return out

    def _recv_packet(self) -> object:
        length_bytes = b""
        while True:
            ch = self._recv_exact(1)
            if ch == b":":
                break
            length_bytes += ch
        payload = self._recv_exact(int(length_bytes.decode("ascii")))
        return json.loads(payload.decode("utf-8"))

    def cmd(self, name: str, params: dict | None = None) -> object:
        assert self.sock is not None
        self.msg_id += 1
        raw = json.dumps([0, self.msg_id, name, params or {}]).encode("utf-8")
        self.sock.sendall(f"{len(raw)}:".encode("ascii") + raw)
        while True:
            resp = self._recv_packet()
            if isinstance(resp, list) and len(resp) == 4 and resp[0] == 1 and resp[1] == self.msg_id:
                if resp[2] is not None:
                    raise RuntimeError(f"Marionette error in {name}: {resp[2]}")
                return resp[3]

    def execute_js(self, script: str, args: list | None = None) -> object:
        res = self.cmd("WebDriver:ExecuteScript", {"script": script, "args": args or [], "newSandbox": False})
        return res["value"] if isinstance(res, dict) and "value" in res else res

    def screenshot_pil(self) -> Image.Image:
        res = self.cmd("WebDriver:TakeScreenshot", {"full": False})
        b64 = res["value"] if isinstance(res, dict) else res
        return Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")

    def set_viewport(self, w: int, h: int) -> None:
        self.cmd("WebDriver:SetWindowRect", {"width": w, "height": h})
        time.sleep(0.25)
        inner = self.execute_js("return [window.innerWidth, window.innerHeight];")
        dx, dy = w - int(inner[0]), h - int(inner[1])
        if dx or dy:
            self.cmd("WebDriver:SetWindowRect", {"width": w + dx, "height": h + dy})
            time.sleep(0.25)

    def close(self) -> None:
        try:
            self.cmd("WebDriver:DeleteSession", {})
        except Exception:
            pass
        if self.sock:
            self.sock.close()


def capture_angle(client: MarionetteClient, tag: str, angle_name: str, preset: str, total_frames: int = 44) -> None:
    """Triggers Force Kawoosh in slow motion (0.35x) so Marionette captures ~44 clean frames across the 3.6s sequence."""
    client.execute_js("window.__stargateApp.setCameraPreset(arguments[0]);", [preset])
    # Slow time to 0.32x during capture so software WebGL + screenshot IPC captures every millisecond smoothly
    client.execute_js("window.__stargateApp.setSpeedMultiplier(0.32);")
    client.execute_js("window.__stargateApp.forceKawoosh();")

    frames: list[np.ndarray] = []
    pil_frames: list[Image.Image] = []
    for i in range(total_frames):
        im = client.screenshot_pil()
        # Resize to even 960x600 for crisp H.264 MP4 encoding
        im_vid = im.resize((960, 600), Image.Resampling.LANCZOS)
        frames.append(np.asarray(im_vid))
        pil_frames.append(im)
        time.sleep(0.06)

    mp4_path = ARTIFACT_DIR / f"{tag}_kawoosh_{angle_name}.mp4"
    imageio.mimsave(str(mp4_path), frames, fps=12, codec="libx264", quality=8)
    print(f"[SAVED] {mp4_path} ({len(frames)} frames, {mp4_path.stat().st_size // 1024} KB)")

    # Save keyframe contact sheet (5 evenly spaced moments: ignition -> surge -> peak -> retract -> puddle)
    picks = [3, 10, 17, 26, len(pil_frames) - 2]
    w, h = 480, 300
    strip = Image.new("RGB", (w * len(picks), h))
    for idx, fi in enumerate(picks):
        strip.paste(pil_frames[min(fi, len(pil_frames) - 1)].resize((w, h), Image.Resampling.LANCZOS), (idx * w, 0))
    strip_path = ARTIFACT_DIR / f"{tag}_kawoosh_{angle_name}_strip.png"
    strip.save(strip_path)

    # Save high-res peak eruption frame
    peak_path = ARTIFACT_DIR / f"{tag}_kawoosh_{angle_name}_peak.png"
    pil_frames[16].save(peak_path)
    print(f"[SAVED] {peak_path} and {strip_path}")


def main() -> int:
    tag = sys.argv[1] if len(sys.argv) > 1 else "before"
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)

    http_port = pick_free_port()
    marionette_port = pick_free_port()
    handler = functools.partial(QuietHandler, directory=str(DIST_DIR))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", http_port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    profile_dir = Path(tempfile.mkdtemp(prefix=f"ff_proof_{tag}_"))
    (profile_dir / "user.js").write_text(
        "\n".join(
            [
                f'user_pref("marionette.port", {marionette_port});',
                'user_pref("webgl.force-enabled", true);',
                'user_pref("webgl.disabled", false);',
                'user_pref("gfx.webrender.software", true);',
                'user_pref("media.volume_scale", "0.0");',
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    ff_env = os.environ.copy()
    ff_env["MOZ_HEADLESS"] = "1"
    ff_env["LIBGL_ALWAYS_SOFTWARE"] = "1"

    ff_proc = subprocess.Popen(
        ["firefox", "--headless", "--marionette", "--no-remote", "--profile", str(profile_dir), "about:blank"],
        env=ff_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    client = None
    try:
        client = MarionetteClient(marionette_port, timeout=30.0)
        client.cmd("WebDriver:NewSession", {"capabilities": {}})
        client.set_viewport(1280, 800)
        client.cmd("WebDriver:Navigate", {"url": f"http://127.0.0.1:{http_port}/index.html"})

        for _ in range(80):
            if client.execute_js("return Boolean(window.__stargateApp);"):
                break
            time.sleep(0.25)
        time.sleep(0.8)

        capture_angle(client, tag, "side", "side", total_frames=44)
        capture_angle(client, tag, "front", "front", total_frames=44)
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


if __name__ == "__main__":
    sys.exit(main())
