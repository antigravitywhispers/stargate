#!/usr/bin/env python3
"""Refines the 6 physical/mechanical/water Stargate SG-1 sound effects using ACE-Step 1.5
in pure atonal `text2music` foley mode (proven zero musical leak on GTX 1060), then applies
clean physical acoustic sculpting (sub-bass impact weight, pneumatic hiss transient, watery
vacuum sweep, and seamless loop crossfading).

Keeps the 5 tonal/ambient clips already verified from the initial ACE-Step run:
- dhd_press_1.mp3, dhd_press_2.mp3, dhd_press_3.mp3, dhd_dome.mp3, event_horizon_loop.mp3
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import soundfile as sf
from scipy import signal
import torch

ACESTEP_ROOT = "/home/agente/tools/ACE-Step-1.5"
sys.path.insert(0, ACESTEP_ROOT)

from loguru import logger
from acestep.handler import AceStepHandler
from acestep.inference import GenerationConfig, GenerationParams, generate_music

REPO_ROOT = Path("/home/agente/antigravity/stargate")
WORK_DIR = REPO_ROOT / "research" / "references" / "acestep_work" / "foley_v2"
OUT_DIR = REPO_ROOT / "public" / "audio"

SR = 48000
TARGET_PEAK = 10.0 ** (-1.0 / 20.0)


def spectral_tonality_metrics(data: np.ndarray) -> Dict[str, float]:
    """Computes spectral flatness and tonal peak ratio to flag musical leaks in atonal foley."""
    mono = np.mean(data, axis=1) if data.ndim == 2 else data
    freqs, psd = signal.welch(mono, fs=SR, nperseg=4096)
    band = (freqs >= 80.0) & (freqs <= 6000.0)
    p = np.maximum(psd[band], 1e-18)
    flatness = float(np.exp(np.mean(np.log(p))) / np.mean(p))
    peak_ratio = float(np.max(p) / (np.median(p) + 1e-18))
    return {"spectral_flatness": round(flatness, 4), "tonal_peak_ratio": round(peak_ratio, 2)}


def resample_48k_stereo(data: np.ndarray, sr: int) -> np.ndarray:
    if data.ndim == 1:
        data = np.stack([data, data], axis=-1)
    if sr != SR:
        g = np.gcd(sr, SR)
        data = signal.resample_poly(data, SR // g, sr // g, axis=0).astype(np.float32)
    data = data - np.mean(data, axis=0, keepdims=True)
    sos = signal.butter(2, 24.0, btype="highpass", fs=SR, output="sos")
    return signal.sosfiltfilt(sos, data, axis=0).astype(np.float32)


def find_best_energy_window(data: np.ndarray, dur_s: float) -> np.ndarray:
    """Finds the cleanest, highest-energy contiguous window of length dur_s inside a 10s foley render."""
    n = int(round(dur_s * SR))
    if len(data) <= n:
        return data.copy()
    mono = np.mean(data, axis=1)
    step = int(0.1 * SR)
    best_score = -1.0
    best_i = 0
    # Avoid first/last 0.35s edge artifacts
    start_min = int(0.35 * SR)
    start_max = max(start_min + 1, len(data) - n - int(0.35 * SR))
    for i in range(start_min, start_max, step):
        seg = mono[i : i + n]
        rms = float(np.sqrt(np.mean(seg * seg) + 1e-12))
        if rms > best_score:
            best_score = rms
            best_i = i
    return data[best_i : best_i + n].copy()


def make_seamless_loop(seg: np.ndarray, xf_s: float = 0.55) -> np.ndarray:
    xf = min(int(xf_s * SR), len(seg) // 4)
    head = seg[:xf]
    body = seg[xf:-xf]
    tail = seg[-xf:]
    t = np.linspace(0.0, 1.0, xf, dtype=np.float32)[:, None]
    seam = tail * np.cos(t * np.pi * 0.5) + head * np.sin(t * np.pi * 0.5)
    return np.concatenate([seam, body], axis=0)


def normalize_clip(x: np.ndarray) -> np.ndarray:
    peak = float(np.max(np.abs(x)))
    if peak > 1e-6:
        x = x * (TARGET_PEAK / peak)
    return np.clip(x, -0.99, 0.99).astype(np.float32)


def synth_sub_sweep(n: int, f0: float, f1: float, start_s: float, dur_s: float, amp: float) -> np.ndarray:
    t = np.arange(n, dtype=np.float32) / SR
    out = np.zeros((n, 2), dtype=np.float32)
    mask = (t >= start_s) & (t < start_s + dur_s)
    u = (t[mask] - start_s) / max(1e-4, dur_s)
    # Exponential frequency glide
    freq = f0 * ((f1 / f0) ** u)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    env = np.minimum(1.0, u / 0.03) * np.exp(-3.8 * u)
    wave = np.tanh(np.sin(phase) * 1.9) * env * amp
    out[mask, 0] = wave
    out[mask, 1] = wave
    return out


def sculpt_kawoosh(water_raw: np.ndarray) -> np.ndarray:
    """Shapes ACE-Step pressurized waterfall surge into iconic 4.3s SG-1 Kawoosh."""
    dur = 4.3
    n = int(dur * SR)
    bed = find_best_energy_window(water_raw, dur)
    bed = bed / (float(np.max(np.abs(bed))) + 1e-6)

    t = np.arange(n, dtype=np.float32) / SR
    # 4-phase physical kawoosh amplitude contour:
    # 0.00-0.30s: sharp energy intake swell -> 0.30-1.55s: massive pressurized burst
    # -> 1.55-2.75s: churning vortex -> 2.75-4.30s: receding splash into puddle
    env = np.zeros(n, dtype=np.float32)
    for idx, ti in enumerate(t):
        if ti < 0.28:
            env[idx] = 0.14 + 0.36 * (ti / 0.28) ** 2
        elif ti < 0.42:
            env[idx] = 0.50 + 0.50 * ((ti - 0.28) / 0.14)
        elif ti < 1.65:
            env[idx] = 1.0 - 0.14 * ((ti - 0.42) / 1.23)
        elif ti < 2.75:
            env[idx] = 0.86 - 0.36 * ((ti - 1.65) / 1.10)
        else:
            env[idx] = 0.50 * np.exp(-2.4 * (ti - 2.75))

    # Sub-bass cannon detonation at t=0.28s + subtle intake pulse
    boom = synth_sub_sweep(n, 118.0, 30.0, 0.28, 0.95, 0.72)
    # Warm low-body rumble layer from low-passed ACE-Step water torrent
    lp = signal.butter(3, 240.0, btype="lowpass", fs=SR, output="sos")
    low_body = signal.sosfiltfilt(lp, bed, axis=0) * 0.55

    mix = (bed * 0.82 + low_body) * env[:, None] + boom
    # Micro fade-in/out
    mix[: int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR), dtype=np.float32)[:, None]
    mix[-int(0.18 * SR) :] *= np.linspace(1, 0, int(0.18 * SR), dtype=np.float32)[:, None]
    return normalize_clip(mix)


def sculpt_gate_spin(stone_raw: np.ndarray) -> np.ndarray:
    """Shapes ACE-Step grinding granite stone foley into a weighty 6.0s seamless Stargate ring spin loop."""
    seg = find_best_energy_window(stone_raw, 6.6)
    # Low-pass slightly above 2.6 kHz so heavy naquadah-on-stone rumble dominates without brittle hiss
    lp = signal.butter(3, 2600.0, btype="lowpass", fs=SR, output="sos")
    shaped = signal.sosfiltfilt(lp, seg, axis=0).astype(np.float32)
    looped = make_seamless_loop(shaped, xf_s=0.6)
    return normalize_clip(looped)


def sculpt_chevron(impact_raw: np.ndarray, is_seventh: bool) -> np.ndarray:
    """Shapes ACE-Step heavy rock/steel slam foley into hydraulic CLUNK-KA-CHUNK chevron lock."""
    dur = 1.85 if is_seventh else 1.28
    n = int(dur * SR)
    bed = find_best_energy_window(impact_raw, dur)
    bed = bed / (float(np.max(np.abs(bed))) + 1e-6)

    t = np.arange(n, dtype=np.float32) / SR
    # Two-stage hydraulic envelope:
    # Stage 1 (0.00-0.19s): pneumatic hiss / clamp release (high-passed foley)
    # Stage 2 (0.20s): massive slam impact + metallic decay
    hp = signal.butter(3, 1800.0, btype="highpass", fs=SR, output="sos")
    hiss_bed = signal.sosfiltfilt(hp, bed, axis=0).astype(np.float32)

    hiss_env = np.where(t < 0.21, np.sin(np.clip(t / 0.21, 0, 1) * np.pi) * 0.42, 0.0).astype(np.float32)
    slam_t = np.maximum(0.0, t - 0.19)
    slam_env = np.where(
        t < 0.19,
        0.0,
        np.minimum(1.0, slam_t / 0.012) * np.exp(-(2.1 if is_seventh else 3.2) * slam_t),
    ).astype(np.float32)

    # Heavy mechanical sub-punch at clamp slam
    punch = synth_sub_sweep(
        n,
        148.0 if is_seventh else 172.0,
        34.0 if is_seventh else 46.0,
        0.19,
        0.38 if is_seventh else 0.22,
        0.78 if is_seventh else 0.56,
    )

    # Subtle secondary mechanical latch click at +0.44s for Chevrons 1-6, or charged power swell for Chevron 7
    extra = np.zeros((n, 2), dtype=np.float32)
    if is_seventh:
        # Deep resonant charged lock hum leading into kawoosh
        mask = t >= 0.30
        u = (t[mask] - 0.30) / (dur - 0.30)
        f = 55.0 * (1.0 + 0.55 * u)
        ph = 2.0 * np.pi * np.cumsum(f) / SR
        w = (np.sin(ph) * 0.65 + np.sin(ph * 2.0) * 0.35) * np.sin(np.clip(u, 0, 1) * np.pi) * 0.24
        extra[mask, 0] = w
        extra[mask, 1] = w
    else:
        extra = synth_sub_sweep(n, 130.0, 58.0, 0.48, 0.14, 0.28)

    mix = hiss_bed * hiss_env[:, None] + bed * slam_env[:, None] * 0.92 + punch + extra
    mix[-int(0.08 * SR) :] *= np.linspace(1, 0, int(0.08 * SR), dtype=np.float32)[:, None]
    return normalize_clip(mix)


def sculpt_gate_close(water_raw: np.ndarray) -> np.ndarray:
    """Shapes ACE-Step rushing water/air foley into watery vacuum collapse + final bass snap."""
    dur = 2.5
    n = int(dur * SR)
    bed = find_best_energy_window(water_raw, dur)
    bed = bed / (float(np.max(np.abs(bed))) + 1e-6)

    # Reverse water surge slightly to create vacuum suck-in texture!
    rev = bed[::-1].copy()
    t = np.arange(n, dtype=np.float32) / SR
    # Swell up to t=0.95s collapse thump, then sharp decay into silence
    env = np.where(
        t < 0.95,
        0.35 + 0.65 * (t / 0.95) ** 1.4,
        np.exp(-4.5 * (t - 0.95)),
    ).astype(np.float32)

    # Descending resonant power-down sweep + final heavy collapse thud at t=0.95s
    whir = synth_sub_sweep(n, 320.0, 52.0, 0.05, 0.95, 0.32)
    thud = synth_sub_sweep(n, 138.0, 32.0, 0.94, 0.38, 0.80)

    mix = rev * env[:, None] * 0.78 + whir + thud
    mix[: int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR), dtype=np.float32)[:, None]
    mix[-int(0.15 * SR) :] *= np.linspace(1, 0, int(0.15 * SR), dtype=np.float32)[:, None]
    return normalize_clip(mix)


def sculpt_dial_fail(stone_raw: np.ndarray) -> np.ndarray:
    """Shapes ACE-Step heavy industrial/stone foley into descending power-down groan + hollow release."""
    dur = 2.0
    n = int(dur * SR)
    bed = find_best_energy_window(stone_raw, dur)
    bed = bed / (float(np.max(np.abs(bed))) + 1e-6)
    lp = signal.butter(3, 820.0, btype="lowpass", fs=SR, output="sos")
    bed = signal.sosfiltfilt(lp, bed, axis=0).astype(np.float32)

    t = np.arange(n, dtype=np.float32) / SR
    env = np.minimum(1.0, t / 0.04) * np.exp(-1.7 * t)
    groan = synth_sub_sweep(n, 195.0, 40.0, 0.02, 1.55, 0.48)
    clunk = synth_sub_sweep(n, 125.0, 48.0, 0.18, 0.22, 0.42)

    mix = bed * env[:, None] * 0.58 + groan + clunk
    mix[-int(0.14 * SR) :] *= np.linspace(1, 0, int(0.14 * SR), dtype=np.float32)[:, None]
    return normalize_clip(mix)


FOLEY_PROMPTS: List[Dict[str, Any]] = [
    {
        "key": "water_torrent",
        "seed": 3307,
        "caption": (
            "raw nature field recording sound effect, massive pressurized rushing waterfall jet burst "
            "and heavy crashing ocean wave surge with violent foaming liquid torrent spray, close-up "
            "natural water acoustics foley audio sample, purely environmental water sound, "
            "atonal, non-musical, no melody, no beat, no vocals"
        ),
    },
    {
        "key": "stone_grind",
        "seed": 4457,
        "caption": (
            "raw outdoor field recording sound effect, massive heavy coarse granite stone slabs "
            "grinding and rolling continuously on heavy bearings with deep low rumble and rough "
            "friction, close-up quarry physical foley audio sample, purely physical rock noise, "
            "atonal, non-musical, no melody, no beat, no vocals"
        ),
    },
    {
        "key": "steel_slam",
        "seed": 4409,
        "caption": (
            "raw field recording sound effect, massive heavy steel vault door and granite boulder "
            "slamming hard shut with crisp compressed air release hiss and loud solid metallic clunk, "
            "close-up industrial foley audio sample, purely physical impact sound, "
            "atonal, non-musical, no melody, no beat, no vocals"
        ),
    },
]


def main() -> None:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    dit = AceStepHandler()
    msg, ok = dit.initialize_service(
        project_root=ACESTEP_ROOT,
        config_path="acestep-v15-turbo",
        device="cuda",
        use_flash_attention=False,
        compile_model=False,
        offload_to_cpu=True,
        offload_dit_to_cpu=True,
    )
    if not ok:
        raise RuntimeError(f"ACE-Step init failed: {msg}")

    raw_beds: Dict[str, np.ndarray] = {}
    for item in FOLEY_PROMPTS:
        key = item["key"]
        logger.info(f"Generating pure atonal ACE-Step foley bed: {key}...")
        for seed_try in [item["seed"], item["seed"] + 53, item["seed"] + 127]:
            params = GenerationParams(
                task_type="text2music",
                thinking=False,
                caption=item["caption"],
                lyrics="[Instrumental]",
                bpm=None,
                keyscale="",
                timesignature="",
                vocal_language="unknown",
                duration=10.0,
                inference_steps=8,
                guidance_scale=1.0,
                seed=seed_try,
            )
            cfg = GenerationConfig(batch_size=1, audio_format="wav")
            t0 = time.time()
            res = generate_music(dit, None, params=params, config=cfg, save_dir=str(WORK_DIR))
            if not res.success or not res.audios:
                continue
            data, sr = sf.read(res.audios[0]["path"], dtype="float32")
            if np.isnan(data).any() or float(np.max(np.abs(data))) < 1e-4:
                continue
            bed = resample_48k_stereo(data, sr)
            metrics = spectral_tonality_metrics(bed)
            # Flag & retry if a music-pretrained model leaked sustained musical chords/tones
            if metrics["spectral_flatness"] < 0.015 and metrics["tonal_peak_ratio"] > 600.0:
                logger.warning(
                    f"  -> {key} seed={seed_try} flagged for possible musical leak ({metrics}); retrying..."
                )
                continue
            raw_beds[key] = bed
            logger.info(f"  -> {key} rendered in {time.time() - t0:.1f}s (seed={seed_try}, {metrics})")
            break
        if key not in raw_beds:
            raise RuntimeError(f"Failed generating {key}")

    outputs = {
        "kawoosh": (sculpt_kawoosh(raw_beds["water_torrent"]), False),
        "gate_spin": (sculpt_gate_spin(raw_beds["stone_grind"]), True),
        "chevron_encode": (sculpt_chevron(raw_beds["steel_slam"], is_seventh=False), False),
        "chevron_lock": (sculpt_chevron(raw_beds["steel_slam"], is_seventh=True), False),
        "gate_close": (sculpt_gate_close(raw_beds["water_torrent"]), False),
        "dial_fail": (sculpt_dial_fail(raw_beds["stone_grind"]), False),
    }

    manifest_path = OUT_DIR / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {"clips": {}}
    manifest["model"] = "ACE-Step 1.5 (acestep-v15-turbo: cover tonal/ambient + pure text2music physical foley)"

    for cid, (arr, is_loop) in outputs.items():
        out_path = OUT_DIR / f"{cid}.mp3"
        sf.write(str(out_path), arr, SR, format="MP3")
        dur_s = len(arr) / SR
        kb = out_path.stat().st_size / 1024.0
        manifest["clips"][cid] = {
            "file": out_path.name,
            "durationSec": round(dur_s, 3),
            "sizeKB": round(kb, 1),
            "loop": is_loop,
            "mode": "text2music-foley",
        }
        logger.info(f"Saved refined {out_path.name} ({dur_s:.2f}s, {kb:.1f} KB)")

    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    logger.info("Refined all 6 physical/mechanical/water Stargate SFX cleanly!")


if __name__ == "__main__":
    main()
