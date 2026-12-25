#!/usr/bin/env python3
"""
Captures synchronized side-by-side H.264 MP4 proof videos for:
  1) SGC Titanium Iris closing & opening over an active Event Horizon vs YouTube iCcoE5B4aZM@113s
  2) Off-world Dialing (DHD keys -> dome press -> Chevron lock -> Kawoosh) vs user dialing video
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
YT_REF_MP4 = Path(
    "/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/scratch/yt_ref_iris/source.mp4"
)
USER_DIAL_MP4 = Path(
    "/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/.user_uploaded/media_1798175080285_996f7cf5.mp4"
)
AUDIO_DIR = ROOT / "public/audio"
PROOF_DIR = Path(
    "/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/proof"
)
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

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
    draw.text((W - 315, 14), banner, fill=(180, 255, 190))
    canvas.paste(left_im, (0, HEADER_H))
    canvas.paste(right_im, (PANEL_W, HEADER_H))
    draw.line([(PANEL_W, HEADER_H), (PANEL_W, H)], fill=(60, 95, 130), width=2)
    return canvas


def capture_iris_proof(client: MarionetteClient, tmp_dir: Path) -> None:
    fps = 14
    dur = 2.1
    n_frames = int(round(fps * dur))  # 29 frames

    # Reference clip: 115.2s..117.3s in YouTube iCcoE5B4aZM (exact moment iris closes across active puddle!)
    ref_dir = tmp_dir / "iris_ref"
    ref_dir.mkdir(parents=True, exist_ok=True)
    vf = f"fps={fps},scale={PANEL_W}:{PANEL_H}:force_original_aspect_ratio=increase,crop={PANEL_W}:{PANEL_H}"
    subprocess.run(
        [FFMPEG, "-y", "-ss", "115.15", "-t", f"{dur:.2f}", "-i", str(YT_REF_MP4), "-vf", vf, str(ref_dir / "r_%03d.png")],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    ref_frames = sorted(ref_dir.glob("r_*.png"))

    # Setup our SGC Bunker with active Event Horizon
    client.execute_js("window.__stargateApp.setEnvironment('sgc-bunker');")
    client.execute_js("window.__stargateApp.setCameraPreset('front');")
    client.execute_js("window.__stargateApp.setIrisClosed(false);")
    client.execute_js("window.__stargateApp.setSpeedMultiplier(8.0);")
    client.execute_js("window.__stargateApp.forceKawoosh();")
    deadline = time.time() + 12.0
    while time.time() < deadline:
        if client.execute_js("return window.__stargateApp.getState().phase;") == "ACTIVE":
            break
        time.sleep(0.1)

    client.execute_js("window.__stargateApp.setSpeedMultiplier(0.35);")
    time.sleep(0.3)

    our_dir = tmp_dir / "iris_our"
    our_dir.mkdir(parents=True, exist_ok=True)
    step_wall = (dur / 0.35) / n_frames
    t0 = time.monotonic()
    triggered = False
    our_frames: list[Path] = []
    for i in range(n_frames):
        rem = (t0 + i * step_wall) - time.monotonic()
        if rem > 0:
            time.sleep(rem)
        if not triggered and i >= 2:
            client.execute_js("window.__stargateApp.setIrisClosed(true);")
            triggered = True
        fp = our_dir / f"o_{i:03d}.png"
        client.screenshot(fp)
        our_frames.append(fp)

    client.execute_js("window.__stargateApp.setSpeedMultiplier(1.0);")

    n = min(len(ref_frames), len(our_frames))
    comp_dir = tmp_dir / "iris_comp"
    comp_dir.mkdir(parents=True, exist_ok=True)
    strips: list[Image.Image] = []
    idx = 0
    for pass_num, banner in [(1, "AUDIO: OUR NEW IRIS CLOSE SFX"), (2, "AUDIO: YOUTUBE REFERENCE AUDIO")]:
        for i in range(n):
            comp = compose_frame(
                Image.open(ref_frames[i]).convert("RGB"),
                fit_panel(our_frames[i]),
                "REFERENCE (YouTube iCcoE5B4aZM @ 1:55)",
                "OUR APP - SGC Bunker 20-Blade Titanium Iris",
                banner,
            )
            comp.save(comp_dir / f"c_{idx:04d}.png")
            idx += 1
            if pass_num == 1 and i in (1, 8, 14, 19, 25):
                strips.append(comp)

    pass_dur = n / fps
    a1, a2, af = tmp_dir / "ia1.wav", tmp_dir / "ia2.wav", tmp_dir / "iaf.wav"
    subprocess.run(
        [FFMPEG, "-y", "-i", str(AUDIO_DIR / "iris_close.mp3"), "-af", f"adelay=140|140,apad=whole_dur={pass_dur:.3f},atrim=0:{pass_dur:.3f}", "-ar", "44100", "-ac", "2", str(a1)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [FFMPEG, "-y", "-ss", "115.15", "-t", f"{pass_dur:.3f}", "-i", str(YT_REF_MP4), "-vn", "-af", f"apad=whole_dur={pass_dur:.3f},atrim=0:{pass_dur:.3f}", "-ar", "44100", "-ac", "2", str(a2)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(a1), "-i", str(a2), "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[a]", "-map", "[a]", str(af)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    out_mp4 = PROOF_DIR / "iris_vs_reference_side_by_side.mp4"
    subprocess.run(
        [FFMPEG, "-y", "-framerate", str(fps), "-i", str(comp_dir / "c_%04d.png"), "-i", str(af), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-c:a", "aac", "-b:a", "192k", "-shortest", str(out_mp4)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    sw, sh = 480, int(480 * (PANEL_H + HEADER_H) / (PANEL_W * 2))
    sheet = Image.new("RGB", (sw * len(strips), sh), (10, 14, 22))
    for i, im in enumerate(strips):
        sheet.paste(im.resize((sw, sh), Image.Resampling.LANCZOS), (i * sw, 0))
    sheet.save(PROOF_DIR / "iris_vs_reference_strip.png")
    if len(strips) >= 5:
        strips[2].save(PROOF_DIR / "iris_vs_reference_mid.png")
        strips[4].save(PROOF_DIR / "iris_vs_reference_sealed.png")
    print(f"[SAVED] {out_mp4} ({out_mp4.stat().st_size // 1024} KB)")


def capture_dialing_proof(client: MarionetteClient, tmp_dir: Path) -> None:
    fps = 12
    dur = 3.8
    n_frames = int(round(fps * dur))  # 46 frames

    ref_dir = tmp_dir / "dial_ref"
    ref_dir.mkdir(parents=True, exist_ok=True)
    vf = (
        f"fps={fps},"
        "crop=iw:ih*0.50:0:ih*0.13,"
        f"scale={PANEL_W}:{PANEL_H}:force_original_aspect_ratio=increase,"
        f"crop={PANEL_W}:{PANEL_H}"
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(USER_DIAL_MP4), "-t", f"{dur:.2f}", "-vf", vf, str(ref_dir / "r_%03d.png")],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    ref_frames = sorted(ref_dir.glob("r_*.png"))

    # Setup off-world Snowy Forest in DHD view: wait for clean IDLE, lock 5 glyphs, then press 6th -> red dome -> kawoosh!
    client.execute_js("window.__stargateApp.setEnvironment('snowy-forest');")
    client.execute_js("window.__stargateApp.setSpeedMultiplier(10.0);")
    client.execute_js("window.__stargateApp.closeOrAbort();")
    deadline = time.time() + 8.0
    while time.time() < deadline:
        if client.execute_js("return window.__stargateApp.getState().phase;") == "IDLE":
            break
        time.sleep(0.08)
    client.execute_js("window.__stargateApp.setCameraPreset('dhd');")
    for g in [27, 7, 15, 32, 12]:
        client.execute_js("window.__stargateApp.pressGlyph(arguments[0]);", [g])
    deadline = time.time() + 12.0
    while time.time() < deadline:
        st = client.execute_js("return window.__stargateApp.getState();")
        if st["lockedCount"] == 5 and st["phase"] == "IDLE":
            break
        time.sleep(0.08)

    # Speed 1.0x sim time (Wait: 6th spin + lock + 7th spin + lock + kawoosh takes ~4.5s at 1.4x speed -> fits 3.8s video!)
    client.execute_js("window.__stargateApp.setSpeedMultiplier(1.35);")
    time.sleep(0.20)

    our_dir = tmp_dir / "dial_our"
    our_dir.mkdir(parents=True, exist_ok=True)
    step_wall = (dur / 1.0) / n_frames
    t0 = time.monotonic()
    pressed6 = False
    pressed_dome = False
    our_frames: list[Path] = []
    for i in range(n_frames):
        rem = (t0 + i * step_wall) - time.monotonic()
        if rem > 0:
            time.sleep(rem)
        if not pressed6 and i >= 2:
            client.execute_js("window.__stargateApp.pressGlyph(30);")
            pressed6 = True
        if not pressed_dome and i >= 7:
            client.execute_js("window.__stargateApp.pressDome();")
            pressed_dome = True
        fp = our_dir / f"o_{i:03d}.png"
        client.screenshot(fp)
        our_frames.append(fp)

    client.execute_js("window.__stargateApp.setSpeedMultiplier(1.0);")

    n = min(len(ref_frames), len(our_frames))
    comp_dir = tmp_dir / "dial_comp"
    comp_dir.mkdir(parents=True, exist_ok=True)
    strips: list[Image.Image] = []
    idx = 0
    for pass_num, banner in [(1, "AUDIO: OUR NEW DHD + CHEVRON + KAWOOSH SFX"), (2, "AUDIO: USER DIALING REFERENCE")]:
        for i in range(n):
            comp = compose_frame(
                Image.open(ref_frames[i]).convert("RGB"),
                fit_panel(our_frames[i]),
                "REFERENCE VIDEO (User Dialing Upload)",
                "OUR APP - DHD Keys, Chevron Lock & Kawoosh",
                banner,
            )
            comp.save(comp_dir / f"c_{idx:04d}.png")
            idx += 1
            if pass_num == 1 and i in (3, 10, 18, 28, 38):
                strips.append(comp)

    pass_dur = n / fps
    # Synthesize synced Pass 1 audio: DHD key chime (0.15s) -> dome press surge (0.65s) -> chevron 7 lock (1.25s) -> energy kawoosh (1.75s)
    a1, a2, af = tmp_dir / "da1.wav", tmp_dir / "da2.wav", tmp_dir / "daf.wav"
    subprocess.run(
        [
            FFMPEG, "-y",
            "-i", str(AUDIO_DIR / "dhd_press_2.mp3"),
            "-i", str(AUDIO_DIR / "dhd_dome.mp3"),
            "-i", str(AUDIO_DIR / "chevron_lock.mp3"),
            "-i", str(AUDIO_DIR / "kawoosh.mp3"),
            "-filter_complex",
            f"[0:a]adelay=150|150,volume=0.9[s0];"
            f"[1:a]adelay=650|650,volume=1.0[s1];"
            f"[2:a]adelay=1200|1200,volume=0.95[s2];"
            f"[3:a]adelay=1650|1650,volume=0.95[s3];"
            f"[s0][s1][s2][s3]amix=inputs=4:normalize=0,apad=whole_dur={pass_dur:.3f},atrim=0:{pass_dur:.3f}[a]",
            "-map", "[a]", "-ar", "44100", "-ac", "2", str(a1),
        ],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(USER_DIAL_MP4), "-vn", "-af", f"apad=whole_dur={pass_dur:.3f},atrim=0:{pass_dur:.3f}", "-ar", "44100", "-ac", "2", str(a2)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [FFMPEG, "-y", "-i", str(a1), "-i", str(a2), "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[a]", "-map", "[a]", str(af)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    out_mp4 = PROOF_DIR / "dialing_vs_reference_side_by_side.mp4"
    subprocess.run(
        [FFMPEG, "-y", "-framerate", str(fps), "-i", str(comp_dir / "c_%04d.png"), "-i", str(af), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-c:a", "aac", "-b:a", "192k", "-shortest", str(out_mp4)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    sw, sh = 480, int(480 * (PANEL_H + HEADER_H) / (PANEL_W * 2))
    sheet = Image.new("RGB", (sw * len(strips), sh), (10, 14, 22))
    for i, im in enumerate(strips):
        sheet.paste(im.resize((sw, sh), Image.Resampling.LANCZOS), (i * sw, 0))
    sheet.save(PROOF_DIR / "dialing_vs_reference_strip.png")
    print(f"[SAVED] {out_mp4} ({out_mp4.stat().st_size // 1024} KB)")


def main() -> int:
    PROOF_DIR.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix="iris_dial_sbs_"))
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

        capture_iris_proof(client, tmp_dir)
        capture_dialing_proof(client, tmp_dir)
    finally:
        if client is not None:
            client.close()
        ff_proc.terminate()
        try:
            ff_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            ff_proc.kill()
        server.shutdown()
        shutil.rmtree(tmp_dir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
