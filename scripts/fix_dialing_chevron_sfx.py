#!/usr/bin/env python3
"""Regenerates the dialing, ring spin, chevron lock, and event horizon Stargate SG-1 sound effects
using ElevenLabs SFX v2 prompts grounded directly in the audited Stargate SG-1 & Stargate Worlds
reference clips, layered with audited Freesound CC0 physical foley (`stone_grind_1.mp3` and
`metal_slam_1.mp3`), while preserving the already-approved `kawoosh.mp3` and `gate_close.mp3`.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import soundfile as sf
from scipy import signal
import torchaudio

REPO_ROOT = Path("/home/agente/antigravity/stargate")
ENV_PATH = REPO_ROOT / ".env"
CC0_DIR = REPO_ROOT / "research" / "references" / "cc0_foley"
WORK_DIR = REPO_ROOT / "research" / "references" / "elevenlabs_sfx_v2"
OUT_DIR = REPO_ROOT / "public" / "audio"

SR = 44100
TARGET_PEAK = 10.0 ** (-1.0 / 20.0)


def load_api_key() -> str:
    if os.environ.get("ELEVENLABS_API_KEY"):
        return os.environ["ELEVENLABS_API_KEY"].strip()
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("ELEVENLABS_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("ELEVENLABS_API_KEY not found")


def load_mp3_44k(path: Path) -> np.ndarray:
    wav, sr = torchaudio.load(str(path))
    if sr != SR:
        wav = torchaudio.functional.resample(wav, sr, SR)
    if wav.shape[0] == 1:
        wav = wav.repeat(2, 1)
    elif wav.shape[0] > 2:
        wav = wav[:2]
    arr = wav.numpy().T.astype(np.float32)
    arr = arr - np.mean(arr, axis=0, keepdims=True)
    peak = float(np.max(np.abs(arr))) + 1e-6
    return arr / peak


def normalize_clip(x: np.ndarray) -> np.ndarray:
    x = x - np.mean(x, axis=0, keepdims=True)
    sos = signal.butter(2, 26.0, btype="highpass", fs=SR, output="sos")
    x = signal.sosfiltfilt(sos, x, axis=0).astype(np.float32)
    peak = float(np.max(np.abs(x)))
    if peak > 1e-6:
        x = x * (TARGET_PEAK / peak)
    return np.clip(x, -0.99, 0.99).astype(np.float32)


def make_seamless_loop(seg: np.ndarray, xf_s: float = 0.60) -> np.ndarray:
    xf = min(int(xf_s * SR), len(seg) // 4)
    head = seg[:xf]
    body = seg[xf:-xf]
    tail = seg[-xf:]
    t = np.linspace(0.0, 1.0, xf, dtype=np.float32)[:, None]
    seam = tail * np.cos(t * np.pi * 0.5) + head * np.sin(t * np.pi * 0.5)
    return np.concatenate([seam, body], axis=0)


def fit_len(arr: np.ndarray, n: int) -> np.ndarray:
    if len(arr) >= n:
        return arr[:n].copy()
    out = np.zeros((n, 2), dtype=np.float32)
    out[: len(arr)] = arr
    return out


def fetch_elevenlabs(api_key: str, text: str, duration: float, loop: bool, out_path: Path) -> np.ndarray:
    endpoint = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128"
    payload = {
        "text": text,
        "duration_seconds": duration,
        "prompt_influence": 0.55,
        "model_id": "eleven_text_to_sound_v2",
        "loop": loop,
    }
    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "xi-api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read()
    out_path.write_bytes(data)
    return load_mp3_44k(out_path)


PROMPTS: List[Dict[str, Any]] = [
    {
        "id": "dhd_press_1",
        "duration": 0.65,
        "loop": False,
        "text": "Single short warm low-mid sci-fi keypad press sound, muted resonant ancient alien stone-panel button thump with brief deep electronic harmonic tone, low warm pitch, not a bell, not high pitched, clean dry sound effect",
    },
    {
        "id": "dhd_press_2",
        "duration": 0.65,
        "loop": False,
        "text": "Single short warm mid-low sci-fi control console key press, soft tactile stone button depression with smooth hollow synth harmonic pulse, slightly warmer pitch, no bell ringing, clean studio sound effect",
    },
    {
        "id": "dhd_press_3",
        "duration": 0.65,
        "loop": False,
        "text": "Single short ancient futuristic keypad button click, muted deep mechanical stone press paired with a brief mellow mid-range sci-fi tone, clean dry sound effect, no wind chime",
    },
    {
        "id": "dhd_dome",
        "duration": 1.15,
        "loop": False,
        "text": "Heavy ancient sci-fi console central activation dome pressed firmly, deep solid mechanical thud with brief resonant low energy lock swoosh committing power, dry studio sound effect",
    },
    {
        "id": "gate_spin_motor",
        "duration": 6.5,
        "loop": True,
        "text": "Continuous steady heavy ancient stone and concrete ring grinding smoothly against heavy industrial steel bearings, deep uninterrupted mechanical rolling rumble and rough stone scraping friction, constant steady texture, no knocking, no bangs, no drums",
    },
    {
        "id": "chevron_encode_raw",
        "duration": 1.25,
        "loop": False,
        "text": "Heavy dry mechanical steel and stone vault bolt sliding rapidly and slamming shut into a solid lock with two crisp heavy industrial metallic clunks, ker-chunk thunk, solid machinery impact, no steam hiss, no air spray, no chime",
    },
    {
        "id": "chevron_lock_raw",
        "duration": 1.75,
        "loop": False,
        "text": "Massive heavy industrial steel and granite mechanical vault lock engaging with a heavy sliding scrape followed by a loud deep booming metallic slam thud and brief low mechanical resonance, no steam hiss, no air hiss, heavy solid lock",
    },
    {
        "id": "event_horizon_loop",
        "duration": 6.0,
        "loop": True,
        "text": "Continuous steady shimmering liquid water energy portal ambient hum inside a cavern, gentle warbling undulating aquatic resonance with warm deep low frequency energy vibration, smooth seamless sci-fi puddle hum",
    },
]


def main() -> None:
    api_key = load_api_key()
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    raw: Dict[str, np.ndarray] = {}
    for idx, spec in enumerate(PROMPTS, 1):
        cid = spec["id"]
        t0 = time.time()
        p = WORK_DIR / f"{cid}.mp3"
        raw[cid] = fetch_elevenlabs(api_key, spec["text"], spec["duration"], spec["loop"], p)
        print(f"[{idx}/{len(PROMPTS)}] Fetched {cid} ({len(raw[cid])/SR:.2f}s) in {time.time() - t0:.1f}s")

    # Load audited Freesound CC0 physical foley layers
    cc0_stone = load_mp3_44k(CC0_DIR / "stone_grind_1.mp3")
    cc0_slam = load_mp3_44k(CC0_DIR / "metal_slam_1.mp3")

    updates: Dict[str, tuple[np.ndarray, bool, str]] = {}

    # 1-4. DHD keys & central dome (direct refined ElevenLabs SFX v2)
    for cid in ("dhd_press_1", "dhd_press_2", "dhd_press_3", "dhd_dome"):
        arr = raw[cid].copy()
        fo = min(int(0.06 * SR), len(arr) // 4)
        arr[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
        updates[cid] = (normalize_clip(arr), False, "ElevenLabs SFX v2 (reference-matched)")

    # 5. Stargate Ring Spin Loop: 65% real CC0 stone slab grinding + 48% ElevenLabs continuous industrial stone roller!
    n_spin = int(6.6 * SR)
    stone_seg = fit_len(cc0_stone[int(2.0 * SR) : int(2.0 * SR) + n_spin], n_spin)
    el_spin = fit_len(raw["gate_spin_motor"], n_spin)
    # Gentle low-pass at 3.2 kHz for massive multi-ton naquadah/stone weight
    lp = signal.butter(2, 3200.0, btype="lowpass", fs=SR, output="sos")
    spin_mix = signal.sosfiltfilt(lp, stone_seg * 0.68 + el_spin * 0.50, axis=0).astype(np.float32)
    updates["gate_spin"] = (
        normalize_clip(make_seamless_loop(spin_mix, xf_s=0.60)),
        True,
        "ElevenLabs SFX v2 + Freesound CC0 stone_grind_1",
    )

    # 6-7. Chevron Encode (1-6) & Chevron 7 Lock: dry heavy ElevenLabs hydraulic slam + crisp CC0 steel vault bolt!
    def build_chevron(el_arr: np.ndarray, is_seventh: bool) -> np.ndarray:
        n = len(el_arr)
        # Extract the crisp heavy metallic slam from cc0_slam (starts at 0.04s) and align with lock slam
        slam_hit = cc0_slam[int(0.03 * SR) : int(1.1 * SR)]
        slam_layer = np.zeros((n, 2), dtype=np.float32)
        off = int(0.18 * SR)
        take = min(len(slam_hit), max(0, n - off))
        if take > 0:
            slam_layer[off : off + take] = slam_hit[:take] * (0.45 if is_seventh else 0.36)
        mix = el_arr * 0.85 + slam_layer
        fo = min(int(0.09 * SR), n // 4)
        mix[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
        return normalize_clip(mix)

    updates["chevron_encode"] = (
        build_chevron(raw["chevron_encode_raw"], False),
        False,
        "ElevenLabs SFX v2 (no hiss) + Freesound CC0 metal_slam_1",
    )
    updates["chevron_lock"] = (
        build_chevron(raw["chevron_lock_raw"], True),
        False,
        "ElevenLabs SFX v2 (no hiss) + Freesound CC0 metal_slam_1",
    )

    # 8. Event Horizon Loop: refined watery cavern liquid shimmer
    eh_loop = make_seamless_loop(raw["event_horizon_loop"], xf_s=0.55)
    updates["event_horizon_loop"] = (
        normalize_clip(eh_loop),
        True,
        "ElevenLabs SFX v2 (watery cavern shimmer)",
    )

    manifest_path = OUT_DIR / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {"clips": {}}
    manifest["model"] = "ElevenLabs SFX v2 (reference-matched) + Freesound CC0 physical foley"

    for cid, (arr, is_loop, src_note) in updates.items():
        out_path = OUT_DIR / f"{cid}.mp3"
        sf.write(str(out_path), arr, SR, format="MP3")
        dur_s = len(arr) / SR
        kb = out_path.stat().st_size / 1024.0
        manifest["clips"][cid] = {
            "file": out_path.name,
            "durationSec": round(dur_s, 3),
            "sizeKB": round(kb, 1),
            "loop": is_loop,
            "source": src_note,
        }
        print(f"[SAVED] {out_path.name:22s} | {dur_s:4.2f}s | {kb:5.1f} KB | {src_note}")

    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print("[DONE] Updated dialing, spin, chevron, and event horizon SFX!")


if __name__ == "__main__":
    main()
