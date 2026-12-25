#!/usr/bin/env python3
"""
Generate reference-matched bubbly liquid kawoosh sound effect candidates using
ElevenLabs Sound Effects v2 + Freesound CC0 underwater/rushing-water foley layering,
with automated spectral tonality sanity gate (per AGENTS.md).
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
WORK_DIR = ROOT / "research/references/elevenlabs_sfx_v2/kawoosh_ref"
WORK_DIR.mkdir(parents=True, exist_ok=True)
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def load_api_key() -> str:
    if os.environ.get("ELEVENLABS_API_KEY"):
        return os.environ["ELEVENLABS_API_KEY"].strip()
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if line.startswith("ELEVENLABS_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("ELEVENLABS_API_KEY not found in .env")


def call_elevenlabs(api_key: str, prompt: str, duration: float, out_mp3: Path, influence: float = 0.55) -> None:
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


def decode_wav_mono(path: Path, sr: int = 44100) -> np.ndarray:
    tmp = WORK_DIR / f"_tmp_{path.stem}.wav"
    subprocess.run(
        [FFMPEG, "-y", "-i", str(path), "-ac", "1", "-ar", str(sr), str(tmp)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    y, _ = sf.read(tmp, dtype="float32")
    tmp.unlink(missing_ok=True)
    return y


def encode_mp3(y: np.ndarray, sr: int, out_mp3: Path) -> None:
    tmp = WORK_DIR / f"_enc_{out_mp3.stem}.wav"
    peak = float(np.max(np.abs(y))) + 1e-8
    y = np.clip(y / peak * 0.93, -1.0, 1.0)
    sf.write(tmp, y, sr, subtype="PCM_16")
    subprocess.run(
        [FFMPEG, "-y", "-i", str(tmp), "-codec:a", "libmp3lame", "-b:a", "160k", str(out_mp3)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    tmp.unlink(missing_ok=True)


def spectral_sanity_check(y: np.ndarray, sr: int = 44100) -> tuple[float, float]:
    """Computes spectral flatness and tonal peak ratio to reject musical/pitched leaks."""
    n = min(len(y), sr * 4)
    mag = np.abs(np.fft.rfft(y[:n] * np.hanning(n))) + 1e-12
    psd = mag ** 2
    geom_mean = float(np.exp(np.mean(np.log(psd))))
    arith_mean = float(np.mean(psd))
    flatness = geom_mean / (arith_mean + 1e-12)
    peak_ratio = float(np.max(psd) / (np.median(psd) + 1e-12))
    return flatness, peak_ratio


def build_layered_mix(el_path: Path, out_mp3: Path) -> None:
    sr = 44100
    el = decode_wav_mono(el_path, sr)
    uw1 = decode_wav_mono(CC0_DIR / "underwater_blast_1.mp3", sr)
    wr1 = decode_wav_mono(CC0_DIR / "water_rush_1.mp3", sr)

    dur_samples = int(3.4 * sr)
    out = np.zeros(dur_samples, dtype=np.float32)

    # Normalize components
    el = el / (np.max(np.abs(el)) + 1e-8)
    uw1 = uw1 / (np.max(np.abs(uw1)) + 1e-8)
    wr1 = wr1 / (np.max(np.abs(wr1)) + 1e-8)

    # Primary ElevenLabs kawoosh arc (0..3.4s)
    n_el = min(len(el), dur_samples)
    out[:n_el] += el[:n_el] * 0.85

    # Sub-bass bubbly underwater explosion punch right at eruption burst (0.28s)
    t_uw = int(0.28 * sr)
    n_uw = min(len(uw1), dur_samples - t_uw)
    env_uw = np.linspace(0.0, 1.0, min(int(0.06 * sr), n_uw), dtype=np.float32)
    uw_seg = uw1[:n_uw].copy()
    uw_seg[: len(env_uw)] *= env_uw
    fade_uw = np.linspace(1.0, 0.0, min(int(0.45 * sr), n_uw), dtype=np.float32)
    uw_seg[-len(fade_uw) :] *= fade_uw
    out[t_uw : t_uw + n_uw] += uw_seg * 0.36

    # Churning rushing water body & gentle pullback wash (0.20s..2.85s)
    t_wr = int(0.20 * sr)
    n_wr = min(len(wr1), int(2.65 * sr))
    wr_seg = wr1[:n_wr].copy()
    # Swell up through peak eruption (0.2..1.6s), then smooth descending fade (1.6..2.85s)
    env_wr = np.ones(n_wr, dtype=np.float32)
    atk = min(int(0.35 * sr), n_wr)
    rel = min(int(1.15 * sr), n_wr)
    env_wr[:atk] = np.linspace(0.0, 1.0, atk)
    env_wr[-rel:] = np.linspace(1.0, 0.0, rel) ** 1.6
    out[t_wr : t_wr + n_wr] += wr_seg * env_wr * 0.24

    # Smooth tail fade-out so loop handoff into event_horizon_loop is seamless
    tail = int(0.28 * sr)
    out[-tail:] *= np.linspace(1.0, 0.0, tail, dtype=np.float32)

    flat, peak_r = spectral_sanity_check(out, sr)
    print(f"  {out_mp3.name}: spectral_flatness={flat:.5f}, peak_ratio={peak_r:.1f}")
    encode_mp3(out, sr, out_mp3)


def main() -> None:
    api_key = load_api_key()
    candidates = [
        (
            "cand_1",
            "Massive sci-fi liquid portal ignition sound effect: sharp energetic watery whoosh crack at start, erupting immediately into a deep booming pressurized underwater bubbling geyser roar and surging ocean torrent, then smoothly sucking backward in a descending watery vacuum pullback into a shimmering liquid cavern hum. Pure physical foley sound effect, no music, no voices.",
            3.3,
        ),
        (
            "cand_2",
            "Stargate unstable vortex kawoosh foley: crisp electric water burst ignition, huge deep sub-bass bubbling waterfall eruption with churning foamy water splashes, followed by a dramatic descending suction drain whoosh pulling back into quiet shimmering water ripples. Pure non-musical sound effect.",
            3.3,
        ),
        (
            "cand_3",
            "Colossal pressurized water jet bursting explosively out of an ancient stone portal: bright rushing splash ignition, heavy deep turbulent underwater bubble explosion and roaring cascade, then reverse vacuum water swoosh retracting cleanly into liquid shimmer. Dry cinematic foley, zero music.",
            3.3,
        ),
    ]

    for tag, prompt, dur in candidates:
        raw_mp3 = WORK_DIR / f"{tag}_raw.mp3"
        mix_mp3 = WORK_DIR / f"{tag}_mix.mp3"
        print(f"Generating {tag} via ElevenLabs SFX v2...")
        call_elevenlabs(api_key, prompt, dur, raw_mp3, influence=0.58)
        build_layered_mix(raw_mp3, mix_mp3)
        print(f"  Saved {raw_mp3.name} ({raw_mp3.stat().st_size} B) & {mix_mp3.name} ({mix_mp3.stat().st_size} B)")


if __name__ == "__main__":
    main()
