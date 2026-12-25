#!/usr/bin/env python3
"""
Captures our modified rounded, bubbly kawoosh in the SGC Bunker (Front & Side views)
via headless Firefox Marionette and composites a synchronized side-by-side H.264 MP4
proof video alongside the user's uploaded reference video (with synced A/B audio!).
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
USER_REF_MP4 = Path(
    "/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/.user_uploaded/media_1798174087738_a8111c54.mp4"
)
OUR_KAWOOSH_MP3 = ROOT / "public/audio/kawoosh.mp3"
PROOF_DIR = Path(
    "/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/proof"
)
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

FPS = 12
DURATION = 3.25
NUM_FRAMES = int(round(FPS * DURATION))  # 39 frames per pass
PANEL_W, PANEL_H = 640, 480
HEADER_H = 44


def capture_our_kawoosh(client: MarionetteClient, preset: str, out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    client.execute_js("window.__stargateApp.closeOrAbort();")
    time.sleep(0.3)
    client.execute_js("window.__stargateApp.setEnvironment('sgc-bunker');")
    client.execute_js("window.__stargateApp.setCameraPreset(arguments[0]);", [preset])
    # Slow time to 0.35x so Marionette screenshots capture silky 12fps motion cleanly
    client.execute_js("window.__stargateApp.setSpeedMultiplier(0.35);")
    time.sleep(0.35)

    client.execute_js("window.__stargateApp.forceKawoosh();")
    paths: list[Path] = []
    # 0.35x speed -> 3.25s sim time = ~9.28s wall time; 39 frames -> ~0.238s wall interval
    step_wall = (DURATION / 0.35) / NUM_FRAMES
    t_start = time.monotonic()
    for i in range(NUM_FRAMES):
        target = t_start + i * step_wall
        rem = target - time.monotonic()
        if rem > 0:
            time.sleep(rem)
        fp = out_dir / f"f_{i:03d}.png"
        client.screenshot(fp)
        paths.append(fp)

    client.execute_js("window.__stargateApp.setSpeedMultiplier(1.0);")
    return paths


def extract_ref_frames(out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    # Crop vertically to the monitor's Stargate + ramp area (y from 13% to 63% of portrait frame),
    # then fit cleanly to 640x480 matching our panel dimensions!
    vf = (
        f"fps={FPS},"
        "crop=iw:ih*0.50:0:ih*0.13,"
        f"scale={PANEL_W}:{PANEL_H}:force_original_aspect_ratio=increase,"
        f"crop={PANEL_W}:{PANEL_H}"
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(USER_REF_MP4), "-t", f"{DURATION:.2f}", "-vf", vf, str(out_dir / "ref_%03d.png")],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return sorted(out_dir.glob("ref_*.png"))


def fit_panel(img_path: Path) -> Image.Image:
    im = Image.open(img_path).convert("RGB")
    # Center-crop slightly to 4:3 (640x480) so gate fills frame similarly to reference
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
    draw.text((W - 320, 14), banner, fill=(180, 255, 190))
    canvas.paste(left_im, (0, HEADER_H))
    canvas.paste(right_im, (PANEL_W, HEADER_H))
    draw.line([(PANEL_W, HEADER_H), (PANEL_W, H)], fill=(60, 95, 130), width=2)
    return canvas


def main() -> int:
    PROOF_DIR.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix="kawoosh_sbs_"))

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
        env=ff_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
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

        print("Capturing SGC Bunker FRONT kawoosh...")
        our_front = capture_our_kawoosh(client, "front", tmp_dir / "our_front")
        print("Capturing SGC Bunker SIDE kawoosh (rounded bubbly tip profile)...")
        our_side = capture_our_kawoosh(client, "side", tmp_dir / "our_side")
    finally:
        if client is not None:
            client.close()
        ff_proc.terminate()
        try:
            ff_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            ff_proc.kill()
        server.shutdown()

    print("Extracting cropped reference video frames...")
    ref_frames = extract_ref_frames(tmp_dir / "ref")
    n = min(len(ref_frames), len(our_front), len(our_side))
    print(f"Compositing {n} frames x 2 passes (Front + Side Profile)...")

    comp_dir = tmp_dir / "comp"
    comp_dir.mkdir()
    frame_idx = 0

    # Pass 1: Reference (Left) vs Our Modified Kawoosh — Front View (Right), Audio = OUR NEW SFX
    front_strips: list[Image.Image] = []
    for i in range(n):
        l_im = Image.open(ref_frames[i]).convert("RGB")
        r_im = fit_panel(our_front[i])
        comp = compose_frame(
            l_im,
            r_im,
            "REFERENCE VIDEO (User Upload)",
            "OUR APP - SGC Bunker Front (Rounded & Bubbly)",
            "AUDIO: OUR NEW KAWOOSH SFX",
        )
        comp.save(comp_dir / f"c_{frame_idx:04d}.png")
        frame_idx += 1
        if i in (3, 9, 15, 22, 30):
            front_strips.append(comp)

    # Pass 2: Reference (Left) vs Our Modified Kawoosh — Side 3/4 Profile (Right), Audio = REFERENCE AUDIO
    side_strips: list[Image.Image] = []
    for i in range(n):
        l_im = Image.open(ref_frames[i]).convert("RGB")
        r_im = fit_panel(our_side[i])
        comp = compose_frame(
            l_im,
            r_im,
            "REFERENCE VIDEO (User Upload)",
            "OUR APP - Side Profile (Rounded Bulbous Tip)",
            "AUDIO: REFERENCE VIDEO AUDIO",
        )
        comp.save(comp_dir / f"c_{frame_idx:04d}.png")
        frame_idx += 1
        if i in (3, 9, 15, 22, 30):
            side_strips.append(comp)

    # Build combined audio track: Pass 1 = OUR_KAWOOSH_MP3 (exact pass duration), Pass 2 = USER_REF_MP4 audio
    pass_dur = n / FPS
    a1 = tmp_dir / "a1.wav"
    a2 = tmp_dir / "a2.wav"
    a_full = tmp_dir / "a_full.wav"
    subprocess.run(
        [FFMPEG, "-y", "-i", str(OUR_KAWOOSH_MP3), "-af", f"apad=whole_dur={pass_dur:.3f},atrim=0:{pass_dur:.3f}", "-ar", "44100", "-ac", "2", str(a1)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(USER_REF_MP4), "-vn", "-af", f"apad=whole_dur={pass_dur:.3f},atrim=0:{pass_dur:.3f}", "-ar", "44100", "-ac", "2", str(a2)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(a1), "-i", str(a2), "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[a]", "-map", "[a]", str(a_full)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    out_mp4 = PROOF_DIR / "kawoosh_vs_reference_side_by_side.mp4"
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
    print(f"[SAVED] {out_mp4} ({out_mp4.stat().st_size // 1024} KB, {frame_idx} frames @ {FPS}fps)")

    # Save visual keyframe inspection sheet (Front 5-stage + Side 5-stage stacked)
    sw, sh = 480, int(480 * (PANEL_H + HEADER_H) / (PANEL_W * 2))
    sheet = Image.new("RGB", (sw * 5, sh * 2 + 12), (10, 14, 22))
    for i, im in enumerate(front_strips[:5]):
        sheet.paste(im.resize((sw, sh), Image.Resampling.LANCZOS), (i * sw, 0))
    for i, im in enumerate(side_strips[:5]):
        sheet.paste(im.resize((sw, sh), Image.Resampling.LANCZOS), (i * sw, sh + 12))
    sheet_path = PROOF_DIR / "kawoosh_vs_reference_strip.png"
    sheet.save(sheet_path)

    # Also save peak full-res comparison frame (front & side)
    if len(front_strips) >= 3:
        front_strips[2].save(PROOF_DIR / "kawoosh_vs_reference_front_peak.png")
    if len(side_strips) >= 3:
        side_strips[2].save(PROOF_DIR / "kawoosh_vs_reference_side_peak.png")
    print(f"[SAVED] {sheet_path} + peak frames")

    shutil.rmtree(tmp_dir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
