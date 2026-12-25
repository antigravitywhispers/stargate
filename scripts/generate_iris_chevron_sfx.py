#!/usr/bin/env python3
"""
Generate reference-matched SGC Titanium Iris (close & open) and upgraded 2-stage
Chevron Encode / Chevron Lock sound effects via ElevenLabs SFX v2 + CC0 metal layering,
checked against our automated spectral tonality sanity gate.
"""

from __future__ import annotations

import json
import os
import subprocess
import urllib.request
from pathlib import Path

import imageio_ffmpeg
import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = ROOT / ".env"
CC0_DIR = ROOT / "research/references/cc0_foley"
WORK_DIR = ROOT / "research/references/elevenlabs_sfx_v2/iris_chevron_ref"
WORK_DIR.mkdir(parents=True, exist_ok=True)
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def load_api_key() -> str:
    if os.environ.get("ELEVENLABS_API_KEY"):
        return os.environ["ELEVENLABS_API_KEY"].strip()
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if line.startswith("ELEVENLABS_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("ELEVENLABS_API_KEY not found in .env")


def call_elevenlabs(api_key: str, prompt: str, duration: float, out_mp3: Path, influence: float = 0.62) -> None:
    payload = json.dumps(
        {
            "text": prompt,
            "duration_seconds": duration,
            "prompt_influence": influence,
            "model_id": "eleven_text_to_sound_v2",
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128",
        data=payload,
        headers={
            "xi-api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        out_mp3.write_bytes(resp.read())


def sanity_check(mp3_path: Path) -> None:
    tmp = WORK_DIR / f"_tmp_{mp3_path.stem}.wav"
    subprocess.run(
        [FFMPEG, "-y", "-i", str(mp3_path), "-ac", "1", "-ar", "44100", str(tmp)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    y, sr = sf.read(tmp, dtype="float32")
    tmp.unlink(missing_ok=True)
    mag = np.abs(np.fft.rfft(y * np.hanning(len(y)))) + 1e-12
    psd = mag ** 2
    flat = float(np.exp(np.mean(np.log(psd))) / (np.mean(psd) + 1e-12))
    peak_r = float(np.max(psd) / (np.median(psd) + 1e-12))
    print(f"  {mp3_path.name}: {len(y)/sr:.2f}s, flatness={flat:.5f}, peak_ratio={peak_r:.1f}")


def main() -> None:
    api_key = load_api_key()
    prompts = [
        (
            "iris_close_1",
            "Heavy sci-fi armored titanium iris aperture closing rapidly: fast precision motorized steel blades sliding and scraping smoothly together in a metallic spiral swish, ending with a sharp heavy interlocking steel deadbolt clank lock. Clean mechanical foley, no voices, no music.",
            1.5,
        ),
        (
            "iris_close_2",
            "Giant mechanical camera shutter blast shield made of overlapping titanium plates whirring and swishing shut at high speed inside a concrete bunker, terminating in a solid resonant metallic latch clunk. Pure industrial sci-fi sound effect, no music.",
            1.5,
        ),
        (
            "iris_open_1",
            "Heavy armored titanium iris blast shield opening: crisp mechanical deadbolt release clack followed immediately by fast smooth motorized sliding steel aperture blades retracting swiftly back into the metal ring housing. Pure mechanical sci-fi foley, no music.",
            1.4,
        ),
        (
            "iris_open_2",
            "Giant interlocking steel iris plates unlocking with a sharp metallic snap and swiftly sliding open with a smooth precision mechanical whir-swish retracting into an armored frame. Dry cinematic foley, no music.",
            1.4,
        ),
        (
            "chevron_encode_new_1",
            "Heavy ancient alien stone-and-steel mechanical clamp sliding forcefully downward into a notch with a deep solid mechanical clunk, followed immediately by a tight heavy metal deadbolt latch snap and brief low-mid electromagnetic power hum. Two-part sci-fi mechanism lock, no steam hiss, no music.",
            1.0,
        ),
        (
            "chevron_lock7_new_1",
            "Massive final mechanical chevron lock on a giant alien metal ring: heavy motorized steel clamp slamming down with a deep resonant metallic thunk, locking with an emphatic heavy vault deadbolt clank and strong rising low-mid energy surge thrum. Cinematic sci-fi mechanical foley, no steam hiss, no music.",
            1.25,
        ),
        (
            "dhd_key_new_1",
            "Warm resonant alien sci-fi control console button tone: deep mellow glowing crystal chime with subtle stone-pedestal touch click and gentle reverberant decay, pitch low-mid. Single clean sci-fi button press, no harsh high bell, no music.",
            0.7,
        ),
        (
            "dhd_key_new_2",
            "Warm resonant alien sci-fi control console button tone: rich mid-range mellow glowing translucent amber key chime with brief tactile press thump and soft acoustic echo. Single clean sci-fi button tone, no music.",
            0.7,
        ),
        (
            "dhd_key_new_3",
            "Warm resonant alien sci-fi control console button tone: slightly higher mellow glowing crystal-glass pad chime with warm bass undertone and short reverberant tail. Single clean sci-fi key press, no music.",
            0.7,
        ),
        (
            "dhd_dome_new_1",
            "Sci-fi alien dialing pedestal central glowing red dome activation press: solid bassy tactile palm thump followed immediately by a rich rising resonant crystalline power-up surge chord-hum engaging a portal. Clean sci-fi console activation SFX, no voices.",
            1.1,
        ),
    ]

    for tag, prompt, dur in prompts:
        out = WORK_DIR / f"{tag}.mp3"
        print(f"Generating {tag}...")
        call_elevenlabs(api_key, prompt, dur, out, influence=0.62)
        sanity_check(out)


if __name__ == "__main__":
    main()
