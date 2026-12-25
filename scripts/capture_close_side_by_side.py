#!/usr/bin/env python3
"""
Captures our modified gate closing sequence (bright full-aperture flash -> abrupt patchy
dissolve -> brief lingering shimmering wisps) in the SGC Bunker via headless Firefox and
composites a synchronized side-by-side H.264 MP4 proof video alongside the user's uploaded
gate-closing reference video (Pass 1 = Our New gate_close.mp3, Pass 2 = Reference Audio).
"""

from __future__ import annotations

import functools
import http.server
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import imageio_ffmpeg
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests"))
from e2e_firefox import MarionetteClient, pick_free_port, QuietHandler  # type: ignore

DIST_DIR = ROOT / "dist"
USER_REF_CLOSE_MP4 = Path(
    "/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/.user_uploaded/media_1798174810398_00453ad0.mp4"
)
OUR_CLOSE_MP3 = ROOT / "public/audio/gate_close.mp3"
PROOF_DIR = Path(
    "/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/proof"
)
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

FPS = 15
DURATION = 1.85
NUM_FRAMES = int(round(FPS * DURATION))  # 28 frames per pass
PANEL_W, PANEL_H = 640, 480
HEADER_H = 44


def fit_panel(img_path: Path) -> Image.Image:
    im = Image.open(img_path).convert("RGB")
    w, h = im.size
    target_aspect = PANEL_W / PANEL_H
    cur_aspect = w / h
    if cur_aspect > target_aspect:
        new_w = int(h * target_aspect)
        left = (w - new_w) // 2
        im = im.crop((left, 0, left + new_w, h))
    else:
        new_h = int(w / target_aspect)
        top = (h - new_h) // 2
        im = im.crop((0, top, w, top + new_h))
    return im.resize((PANEL_W, PANEL_H), Image.Resampling.LANCZOS)


def compose_frame(left_im: Image.Image, right_im: Image.Image, left_lbl: str, right_lbl: str, banner: str) -> Image.Image:
    W = PANEL_W * 2
    H = PANEL_H + HEADER_H
    canvas = Image.new("RGB", (W, H), (12, 18, 28))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([(0, 0), (W, HEADER_H)], fill=(18, 26, 40))
    draw.text((16, 14), left_lbl, fill=(255, 190, 120))
    draw.text((PANEL_W + 16, 14), right_lbl, fill=(115, 228, 255))
    draw.text((W - 310, 14), banner, fill=(180, 255, 190))
    canvas.paste(left_im, (0, HEADER_H))
    canvas.paste(right_im, (PANEL_W, HEADER_H))
    draw.line([(PANEL_W, HEADER_H), (PANEL_W, H)], fill=(60, 95, 130), width=2)
    return canvas


def extract_ref_frames(out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    # Crop neatly onto the unobstructed Stargate in the left/center of the second reference video
    vf = (
        f"fps={FPS},"
        "crop=iw*0.72:ih*0.36:0:ih*0.18,"
        f"scale={PANEL_W}:{PANEL_H}:force_original_aspect_ratio=increase,"
        f"crop={PANEL_W}:{PANEL_H}"
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(USER_REF_CLOSE_MP4), "-t", f"{DURATION:.2f}", "-vf", vf, str(out_dir / "ref_%03d.png")],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    return sorted(out_dir.glob("ref_*.png"))


def capture_our_close(client: MarionetteClient, out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    client.execute_js("window.__stargateApp.setEnvironment('sgc-bunker');")
    client.execute_js("window.__stargateApp.setCameraPreset('front');")
    # Fast-forward kawoosh into steady ACTIVE event horizon first
    client.execute_js("window.__stargateApp.setSpeedMultiplier(8.0);")
    client.execute_js("window.__stargateApp.forceKawoosh();")
    deadline = time.time() + 12.0
    while time.time() < deadline:
        st = client.execute_js("return window.__stargateApp.getState();")
        if st["phase"] == "ACTIVE":
            break
        time.sleep(0.1)

    # Slow time to 0.30x so Marionette captures every millisecond of the flash + center-out pop + remnant wisps!
    # In Ref 2, active puddle lasts ~0.55s before center pop -> capture 7 frames active, then trigger close!
    client.execute_js("window.__stargateApp.setSpeedMultiplier(0.30);")
    time.sleep(0.3)

    paths: list[Path] = []
    step_wall = (DURATION / 0.30) / NUM_FRAMES
    t_start = time.monotonic()
    closed_triggered = False
    for i in range(NUM_FRAMES):
        target = t_start + i * step_wall
        rem = target - time.monotonic()
        if rem > 0:
            time.sleep(rem)
        if not closed_triggered and i >= 7:
            client.execute_js("window.__stargateApp.closeOrAbort();")
            closed_triggered = True
        fp = out_dir / f"f_{i:03d}.png"
        client.screenshot(fp)
        paths.append(fp)

    client.execute_js("window.__stargateApp.setSpeedMultiplier(1.0);")
    return paths


def main() -> int:
    PROOF_DIR.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix="close_sbs_"))

    http_port = pick_free_port()
    marionette_port = pick_free_port()
    handler = functools.partial(QuietHandler, directory=str(DIST_DIR))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", http_port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    profile_dir = tmp_dir / "ff_prof"
    profile_dir.mkdir()
    (profile_dir / "user.js").write_text(
        "\n".join(
            [
                f'user_pref("marionette.port", {marionette_port});',
                'user_pref("webgl.force-enabled", true);',
                'user_pref("webgl.disabled", false);',
                'user_pref("gfx.webrender.software", true);',
                'user_pref("media.volume_scale", "0.0");',
                'user_pref("browser.shell.checkDefaultBrowser", false);',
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
        env=ff_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    client: MarionetteClient | None = None
    try:
        client = MarionetteClient(marionette_port, timeout=30.0)
        client.cmd("WebDriver:NewSession", {"capabilities": {}})
        client.set_viewport(800, 600)
        client.cmd("WebDriver:Navigate", {"url": f"http://127.0.0.1:{http_port}/index.html"})
        deadline = time.time() + 20.0
        while time.time() < deadline:
            if client.execute_js("return Boolean(window.__stargateApp);"):
                break
            time.sleep(0.2)
        time.sleep(1.0)

        print("Capturing SGC Bunker gate closing sequence (flash -> patchy dissolve -> remnant bits)...")
        our_frames = capture_our_close(client, tmp_dir / "our_close")
    finally:
        if client is not None:
            client.close()
        ff_proc.terminate()
        try:
            ff_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            ff_proc.kill()
        server.shutdown()

    ref_frames = extract_ref_frames(tmp_dir / "ref_close")
    n = min(len(ref_frames), len(our_frames))
    print(f"Compositing {n} frames x 2 passes (Our SFX vs Reference Audio)...")

    comp_dir = tmp_dir / "comp"
    comp_dir.mkdir()
    strips: list[Image.Image] = []
    idx = 0

    for pass_num, banner in [(1, "AUDIO: OUR NEW GATE CLOSE SFX"), (2, "AUDIO: REFERENCE VIDEO AUDIO")]:
        for i in range(n):
            l_im = Image.open(ref_frames[i]).convert("RGB")
            r_im = fit_panel(our_frames[i])
            comp = compose_frame(
                l_im,
                r_im,
                "REFERENCE VIDEO (Gate Close)",
                "OUR APP - Flash + Patchy Dissolve + Remnant Bits",
                banner,
            )
            comp.save(comp_dir / f"c_{idx:04d}.png")
            idx += 1
            if pass_num == 1 and i in (5, 11, 14, 17, 22):
                strips.append(comp)

    pass_dur = n / FPS
    a1 = tmp_dir / "a1.wav"
    a2 = tmp_dir / "a2.wav"
    a_full = tmp_dir / "a_full.wav"
    # Delay our close SFX by 0.46s to align with frame 7 where close starts (same timing as Ref 2!)
    subprocess.run(
        [FFMPEG, "-y", "-i", str(OUR_CLOSE_MP3), "-af", f"adelay=460|460,apad=whole_dur={pass_dur:.3f},atrim=0:{pass_dur:.3f}", "-ar", "44100", "-ac", "2", str(a1)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(USER_REF_CLOSE_MP4), "-vn", "-af", f"apad=whole_dur={pass_dur:.3f},atrim=0:{pass_dur:.3f}", "-ar", "44100", "-ac", "2", str(a2)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(a1), "-i", str(a2), "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[a]", "-map", "[a]", str(a_full)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    out_mp4 = PROOF_DIR / "gate_close_vs_reference_side_by_side.mp4"
    subprocess.run(
        [
            FFMPEG, "-y",
            "-framerate", str(FPS),
            "-i", str(comp_dir / "c_%04d.png"),
            "-i", str(a_full),
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20",
            "-c:a", "aac", "-b:a", "192k",
            "-shortest",
            str(out_mp4),
        ],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    print(f"[SAVED] {out_mp4} ({out_mp4.stat().st_size // 1024} KB, {idx} frames @ {FPS}fps)")

    sw, sh = 480, int(480 * (PANEL_H + HEADER_H) / (PANEL_W * 2))
    sheet = Image.new("RGB", (sw * len(strips), sh), (10, 14, 22))
    for i, im in enumerate(strips):
        sheet.paste(im.resize((sw, sh), Image.Resampling.LANCZOS), (i * sw, 0))
    sheet_path = PROOF_DIR / "gate_close_vs_reference_strip.png"
    sheet.save(sheet_path)
    if len(strips) >= 3:
        strips[2].save(PROOF_DIR / "gate_close_vs_reference_dissolve_peak.png")
    print(f"[SAVED] {sheet_path} + dissolve frame")

    shutil.rmtree(tmp_dir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
