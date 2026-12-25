#!/usr/bin/env python3
"""Regenerates all Stargate SG-1 sound effects locally using ACE-Step 1.5 (CUDA GTX 1060).

Uses `task_type="cover"` conditioned on the downloaded Stargate SG-1 reference clips under
`research/references/audio/` (padded cleanly to ACE-Step's 10.0s minimum duration, then trimmed
back to each sound's active envelope, peak-normalized to -1.0 dBFS, crossfaded for seamless
loops, and saved to `public/audio/`).
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
import soundfile as sf
from scipy import signal
import torch
import torchaudio

ACESTEP_ROOT = "/home/agente/tools/ACE-Step-1.5"
sys.path.insert(0, ACESTEP_ROOT)

from loguru import logger
from acestep.handler import AceStepHandler
from acestep.inference import GenerationConfig, GenerationParams, generate_music

REPO_ROOT = Path("/home/agente/antigravity/stargate")
REF_DIR = REPO_ROOT / "research" / "references" / "audio"
WORK_DIR = REPO_ROOT / "research" / "references" / "acestep_work"
OUT_DIR = REPO_ROOT / "public" / "audio"

TARGET_SR = 48000
MIN_ACESTEP_DUR = 10.0
TARGET_PEAK = 10.0 ** (-1.0 / 20.0)


SFX_SPECS: List[Dict[str, Any]] = [
    {
        "id": "dhd_press_1",
        "ref": "dhd_press_1.mp3",
        "cover_strength": 0.78,
        "target_dur": 0.65,
        "loop": False,
        "seed": 3101,
        "caption": (
            "isolated sci-fi control console button press sound effect, crisp tactile stone-glass "
            "click with short resonant futuristic harmonic tone, clean dry foley audio sample, "
            "single short impulse followed by silence, no music, no beat, no vocals"
        ),
    },
    {
        "id": "dhd_press_2",
        "ref": "dhd_press_2.mp3",
        "cover_strength": 0.78,
        "target_dur": 0.65,
        "loop": False,
        "seed": 3102,
        "caption": (
            "isolated sci-fi ancient console keypad press sound effect, crisp resonant crystal-stone "
            "button chime slightly pitched variation, clean dry foley audio sample, "
            "single short impulse followed by silence, no music, no beat, no vocals"
        ),
    },
    {
        "id": "dhd_press_3",
        "ref": "dhd_press_3.mp3",
        "cover_strength": 0.78,
        "target_dur": 0.65,
        "loop": False,
        "seed": 3103,
        "caption": (
            "isolated sci-fi ancient keypad button press sound effect, crisp warm resonant glass "
            "dome key click, clean dry foley audio sample, "
            "single short impulse followed by silence, no music, no beat, no vocals"
        ),
    },
    {
        "id": "dhd_dome",
        "ref": "dhd_dome_lock.mp3",
        "cover_strength": 0.75,
        "target_dur": 1.15,
        "loop": False,
        "seed": 3104,
        "caption": (
            "isolated sci-fi activation button engagement sound effect, deep heavy tactile crystal "
            "dome press with authoritative metallic mechanical latch and warm low energy resonance, "
            "clean studio foley sample, no music, no beat, no vocals"
        ),
    },
    {
        "id": "gate_spin",
        "ref": "gate_spin_roll.wav",
        "cover_strength": 0.72,
        "target_dur": 6.5,
        "loop": True,
        "seed": 3105,
        "caption": (
            "raw mechanical foley sound effect, massive heavy ancient stone and metal ring rotating "
            "on industrial bearings, deep grinding rumble with steady mechanical rolling and rhythmic "
            "heavy gear clacking, continuous steady texture, atonal, no music, no melody, no beat, no vocals"
        ),
    },
    {
        "id": "chevron_encode",
        "ref": "chevron_encode.mp3",
        "cover_strength": 0.78,
        "target_dur": 1.45,
        "loop": False,
        "seed": 3106,
        "caption": (
            "raw industrial mechanical foley sound effect, heavy hydraulic pneumatic vault latch "
            "opening with crisp air hiss and slamming shut with massive metallic steel clunk and "
            "resonant mechanical lock impact, atonal foley, no music, no beat, no vocals"
        ),
    },
    {
        "id": "chevron_lock",
        "ref": "chevron_lock.mp3",
        "cover_strength": 0.78,
        "target_dur": 1.95,
        "loop": False,
        "seed": 3107,
        "caption": (
            "raw heavy industrial mechanical foley sound effect, massive steel vault locking clamp "
            "slamming hard into final locked position with deep sub-bass metallic thud, crisp steel "
            "clank, and charged electrical hum swell, atonal foley, no music, no beat, no vocals"
        ),
    },
    {
        "id": "kawoosh",
        "ref": "kawoosh_open.mp3",
        "cover_strength": 0.76,
        "target_dur": 4.4,
        "loop": False,
        "seed": 3108,
        "caption": (
            "raw high-energy physical foley sound effect, sudden pressurized energy snap ignition "
            "erupting into a massive roaring underwater jet cannon explosion and violent rushing "
            "waterfall torrent vortex whoosh with deep sub-bass boom and foaming liquid splash recession, "
            "atonal field recording sound effect, no music, no melody, no beat, no vocals"
        ),
    },
    {
        "id": "event_horizon_loop",
        "ref": "event_horizon_loop.wav",
        "cover_strength": 0.74,
        "target_dur": 5.2,
        "loop": True,
        "seed": 3109,
        "caption": (
            "raw sci-fi ambient foley sound effect, continuous steady shimmering liquid energy portal "
            "hum, gentle undulating watery resonance with deep warm low-frequency gravitational throb "
            "and airy ethereal wash, seamless ambient texture, no music, no melody, no beat, no vocals"
        ),
    },
    {
        "id": "gate_close",
        "ref": "gate_close.mp3",
        "cover_strength": 0.76,
        "target_dur": 2.9,
        "loop": False,
        "seed": 3110,
        "caption": (
            "raw sci-fi mechanical and liquid foley sound effect, rushing watery vacuum suction "
            "collapse with descending energy power-down whir ending in a sharp heavy deep bass thump "
            "into silence, atonal foley, no music, no beat, no vocals"
        ),
    },
    {
        "id": "dial_fail",
        "ref": "dial_fail.mp3",
        "cover_strength": 0.76,
        "target_dur": 2.3,
        "loop": False,
        "seed": 3111,
        "caption": (
            "raw mechanical sci-fi power-down sound effect, heavy machine turbine winding down with "
            "deep descending metallic groan and hollow latch disengagement clunk fading to silence, "
            "atonal foley, no music, no beat, no vocals"
        ),
    },
]


def load_stereo_48k(path: Path) -> np.ndarray:
    """Loads any MP3/WAV via torchaudio and resamples cleanly to 48 kHz stereo float32."""
    wav, sr = torchaudio.load(str(path))
    if sr != TARGET_SR:
        wav = torchaudio.functional.resample(wav, sr, TARGET_SR)
    if wav.shape[0] == 1:
        wav = wav.repeat(2, 1)
    elif wav.shape[0] > 2:
        wav = wav[:2]
    arr = wav.numpy().T.astype(np.float32)  # (N, 2)
    return arr


def prepare_10s_source(ref_path: Path, dst_path: Path, is_loop: bool) -> float:
    """Prepares a clean 10.0s source WAV for ACE-Step cover conditioning, returning original ref duration."""
    arr = load_stereo_48k(ref_path)
    orig_dur = len(arr) / TARGET_SR
    target_samples = int(round(MIN_ACESTEP_DUR * TARGET_SR))

    if is_loop:
        # Tile smoothly with 250ms crossfade to fill 10s cleanly
        xf = min(int(0.25 * TARGET_SR), len(arr) // 4)
        out = arr.copy()
        while len(out) < target_samples + xf:
            if xf > 0:
                fade_out = np.linspace(1.0, 0.0, xf, dtype=np.float32)[:, None]
                fade_in = np.linspace(0.0, 1.0, xf, dtype=np.float32)[:, None]
                overlap = out[-xf:] * fade_out + arr[:xf] * fade_in
                out = np.concatenate([out[:-xf], overlap, arr[xf:]], axis=0)
            else:
                out = np.concatenate([out, arr], axis=0)
        padded = out[:target_samples]
    else:
        if len(arr) >= target_samples:
            padded = arr[:target_samples]
        else:
            pad = np.zeros((target_samples - len(arr), 2), dtype=np.float32)
            # Gentle fade-out at end of reference so there is no step click into silence
            tail_n = min(int(0.03 * TARGET_SR), len(arr) // 4)
            if tail_n > 0:
                arr[-tail_n:] *= np.linspace(1.0, 0.0, tail_n, dtype=np.float32)[:, None]
            padded = np.concatenate([arr, pad], axis=0)

    sf.write(str(dst_path), padded, TARGET_SR, subtype="PCM_16")
    return orig_dur


def postprocess_clip(
    data: np.ndarray,
    sr: int,
    target_dur: float,
    is_loop: bool,
) -> np.ndarray:
    """Resamples to 48kHz stereo, trims cleanly to target_dur, crossfades loops, and normalizes."""
    if data.ndim == 1:
        data = np.stack([data, data], axis=-1)
    if sr != TARGET_SR:
        g = np.gcd(sr, TARGET_SR)
        data = signal.resample_poly(data, TARGET_SR // g, sr // g, axis=0).astype(np.float32)

    # Remove DC offset
    data = data - np.mean(data, axis=0, keepdims=True)
    # Gentle high-pass at 26 Hz to clear sub-sonic rumble drift
    sos = signal.butter(2, 26.0, btype="highpass", fs=TARGET_SR, output="sos")
    data = signal.sosfiltfilt(sos, data, axis=0).astype(np.float32)

    n_target = int(round(target_dur * TARGET_SR))
    if is_loop:
        # Take interior segment [1.0s .. 1.0s + target_dur + xf] and crossfade head/tail seamlessly
        xf = int(0.45 * TARGET_SR)
        start = min(int(1.0 * TARGET_SR), max(0, len(data) - (n_target + xf)))
        seg = data[start : start + n_target + xf]
        if len(seg) < n_target + xf:
            seg = data[: min(len(data), n_target)]
            clip = seg
        else:
            head = seg[:xf]
            body = seg[xf:n_target]
            tail = seg[n_target : n_target + xf]
            t_lin = np.linspace(0.0, 1.0, xf, dtype=np.float32)[:, None]
            # Equal-power crossfade
            seam = tail * np.cos(t_lin * np.pi * 0.5) + head * np.sin(t_lin * np.pi * 0.5)
            clip = np.concatenate([seam, body], axis=0)
    else:
        clip = data[: min(len(data), n_target)].copy()
        # Trim any tiny leading silence (> -42 dB onset detection within first 180ms)
        mono = np.max(np.abs(clip), axis=1)
        peak = float(np.max(mono)) if len(mono) else 0.0
        if peak > 1e-4:
            thresh = peak * 0.02
            idx = np.argmax(mono > thresh)
            max_trim = int(0.18 * TARGET_SR)
            if 0 < idx < max_trim:
                lead = max(0, int(idx) - int(0.004 * TARGET_SR))
                clip = clip[lead:]

        # Clean micro fade-in (4ms) & smooth fade-out (65ms)
        fi = min(int(0.004 * TARGET_SR), len(clip) // 8)
        fo = min(int(0.065 * TARGET_SR), len(clip) // 4)
        if fi > 0:
            clip[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
        if fo > 0:
            clip[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]

    peak = float(np.max(np.abs(clip)))
    if peak > 1e-5:
        clip = clip * (TARGET_PEAK / peak)
    return np.clip(clip, -0.99, 0.99).astype(np.float32)


def main() -> None:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    logger.info(
        f"PyTorch {torch.__version__} | CUDA={torch.cuda.is_available()} | "
        f"GPU={torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU'}"
    )
    available = sf.available_formats()
    audio_ext = "mp3" if "MP3" in available else ("ogg" if "OGG" in available else "wav")
    logger.info(f"Selected web output format: .{audio_ext} (available: MP3={'MP3' in available}, OGG={'OGG' in available})")

    dit = AceStepHandler()
    t0 = time.time()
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
        logger.error(f"ACE-Step init failed: {msg}")
        sys.exit(1)
    logger.info(f"ACE-Step DiT ready in {time.time() - t0:.1f}s")

    manifest: Dict[str, Any] = {
        "model": "ACE-Step 1.5 (acestep-v15-turbo, cover mode conditioned on SG-1 references)",
        "format": audio_ext,
        "sampleRate": TARGET_SR,
        "clips": {},
    }

    for idx, spec in enumerate(SFX_SPECS, 1):
        clip_id = spec["id"]
        ref_path = REF_DIR / spec["ref"]
        src_10s = WORK_DIR / f"{clip_id}_src10s.wav"
        orig_dur = prepare_10s_source(ref_path, src_10s, spec["loop"])

        logger.info(
            f"[{idx}/{len(SFX_SPECS)}] Generating {clip_id} (ref={spec['ref']} {orig_dur:.2f}s, "
            f"cover_strength={spec['cover_strength']})..."
        )

        raw_data = None
        raw_sr = TARGET_SR
        used_seed = spec["seed"]
        for seed_try in [spec["seed"], spec["seed"] + 41, spec["seed"] + 109]:
            params = GenerationParams(
                task_type="cover",
                src_audio=str(src_10s),
                audio_cover_strength=spec["cover_strength"],
                thinking=False,
                caption=spec["caption"],
                lyrics="[Instrumental]",
                bpm=None,
                keyscale="",
                timesignature="",
                vocal_language="unknown",
                duration=MIN_ACESTEP_DUR,
                inference_steps=8,
                guidance_scale=1.0,
                seed=seed_try,
            )
            cfg = GenerationConfig(batch_size=1, audio_format="wav")
            tg = time.time()
            res = generate_music(dit, None, params=params, config=cfg, save_dir=str(WORK_DIR))
            elapsed = time.time() - tg
            if not res.success or not res.audios:
                logger.warning(f"{clip_id} seed={seed_try} failed ({res.status_message}); retrying...")
                continue
            out_wav = res.audios[0]["path"]
            data, sr = sf.read(out_wav, dtype="float32")
            if np.isnan(data).any() or float(np.max(np.abs(data))) < 1e-4:
                logger.warning(f"{clip_id} seed={seed_try} produced NaN/silence; retrying...")
                continue
            raw_data = data
            raw_sr = sr
            used_seed = seed_try
            logger.info(f"  -> raw generated in {elapsed:.1f}s (seed={seed_try})")
            break

        if raw_data is None:
            raise RuntimeError(f"Failed to generate {clip_id} with ACE-Step 1.5")

        final = postprocess_clip(raw_data, raw_sr, spec["target_dur"], spec["loop"])
        out_path = OUT_DIR / f"{clip_id}.{audio_ext}"
        if audio_ext == "mp3":
            sf.write(str(out_path), final, TARGET_SR, format="MP3")
        elif audio_ext == "ogg":
            sf.write(str(out_path), final, TARGET_SR, format="OGG", subtype="VORBIS")
        else:
            sf.write(str(out_path), final, TARGET_SR, subtype="PCM_16")

        dur_s = len(final) / TARGET_SR
        kb = out_path.stat().st_size / 1024.0
        manifest["clips"][clip_id] = {
            "file": out_path.name,
            "durationSec": round(dur_s, 3),
            "sizeKB": round(kb, 1),
            "seed": used_seed,
            "loop": spec["loop"],
            "reference": spec["ref"],
        }
        logger.info(f"  -> saved {out_path.name} ({dur_s:.2f}s, {kb:.1f} KB)")

    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    logger.info("ALL Stargate SG-1 ACE-Step 1.5 sound effects generated successfully!")


if __name__ == "__main__":
    main()
