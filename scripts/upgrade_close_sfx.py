#!/usr/bin/env python3
"""
Generate reference-matched gate closing sound effect candidates using ElevenLabs SFX v2
matching the user's reference video (airy bright flash swell -> soft hollow watery vacuum
dissipation exhale, zero metallic crashes or music).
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
WORK_DIR = ROOT / "research/references/elevenlabs_sfx_v2/close_ref"
WORK_DIR.mkdir(parents=True, exist_ok=True)
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def load_api_key() -> str:
    if os.environ.get("ELEVENLABS_API_KEY"):
        return os.environ["ELEVENLABS_API_KEY"].strip()
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if line.startswith("ELEVENLABS_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("ELEVENLABS_API_KEY not found in .env")


def call_elevenlabs(api_key: str, prompt: str, duration: float, out_mp3: Path, influence: float = 0.6) -> None:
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
    candidates = [
        (
            "close_cand_1",
            "Soft sci-fi energy portal shutdown sound effect: brief airy bright shimmer flash followed immediately by a smooth hollow watery vacuum exhale and dissipating vapor whoosh fading cleanly into silence. Gentle liquid air collapse, no explosions, no metallic crashes, no music.",
            1.7,
        ),
        (
            "close_cand_2",
            "Stargate wormhole closing foley: quick delicate electric water shimmer surge turning into a soft descending hollow suction whoosh and misty air dissipation puff, ending smoothly in quiet stillness. Subtle airy watery power-down, zero booms or metal impacts, no music.",
            1.7,
        ),
        (
            "close_cand_3",
            "Liquid energy field vanishing in a bright flash: crisp airy high-mid breathy flash dissolving instantly into a soft receding underwater vacuum sigh and fine evaporating water mist tail. Clean cinematic foley, no bass impact, no music.",
            1.7,
        ),
    ]
    for tag, prompt, dur in candidates:
        out = WORK_DIR / f"{tag}.mp3"
        print(f"Generating {tag}...")
        call_elevenlabs(api_key, prompt, dur, out, influence=0.62)
        sanity_check(out)


if __name__ == "__main__":
    main()
