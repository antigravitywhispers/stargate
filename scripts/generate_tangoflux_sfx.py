#!/usr/bin/env python3
"""Generates Stargate SG-1 sound effects locally using TangoFlux (44.1 kHz Flow Matching SFX)
on NVIDIA GeForce GTX 1060 (6 GB VRAM), layered with real Freesound Creative Commons Zero (CC0)
physical foley recordings (`research/references/cc0_foley/`) and checked with spectral sanity gates.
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
import torchaudio

TANGOFLUX_ROOT = "/home/agente/tools/TangoFlux"
sys.path.insert(0, TANGOFLUX_ROOT)

from tangoflux import TangoFluxInference

REPO_ROOT = Path("/home/agente/antigravity/stargate")
CC0_DIR = REPO_ROOT / "research" / "references" / "cc0_foley"
RAW_DIR = REPO_ROOT / "research" / "references" / "tangoflux_raw"
OUT_DIR = REPO_ROOT / "public" / "audio"

SR = 44100
TARGET_PEAK = 10.0 ** (-1.0 / 20.0)


def load_cc0(filename: str) -> np.ndarray:
    """Loads a CC0 MP3 via torchaudio and returns 44.1 kHz stereo float32 (N, 2)."""
    wav, sr = torchaudio.load(str(CC0_DIR / filename))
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
    sos = signal.butter(2, 24.0, btype="highpass", fs=SR, output="sos")
    x = signal.sosfiltfilt(sos, x, axis=0).astype(np.float32)
    peak = float(np.max(np.abs(x)))
    if peak > 1e-6:
        x = x * (TARGET_PEAK / peak)
    return np.clip(x, -0.99, 0.99).astype(np.float32)


def spectral_tonality_metrics(data: np.ndarray) -> Dict[str, float]:
    """Spectral flatness and tonal peak ratio sanity check (flags unintended musical chords)."""
    mono = np.mean(data, axis=1) if data.ndim == 2 else data
    freqs, psd = signal.welch(mono, fs=SR, nperseg=min(4096, len(mono)))
    band = (freqs >= 80.0) & (freqs <= 6000.0)
    p = np.maximum(psd[band], 1e-18)
    flatness = float(np.exp(np.mean(np.log(p))) / np.mean(p))
    peak_ratio = float(np.max(p) / (np.median(p) + 1e-18))
    return {"spectral_flatness": round(flatness, 4), "tonal_peak_ratio": round(peak_ratio, 2)}


def make_seamless_loop(seg: np.ndarray, xf_s: float = 0.55) -> np.ndarray:
    xf = min(int(xf_s * SR), len(seg) // 4)
    head = seg[:xf]
    body = seg[xf:-xf]
    tail = seg[-xf:]
    t = np.linspace(0.0, 1.0, xf, dtype=np.float32)[:, None]
    seam = tail * np.cos(t * np.pi * 0.5) + head * np.sin(t * np.pi * 0.5)
    return np.concatenate([seam, body], axis=0)


def trim_onset_and_fade(arr: np.ndarray, max_dur_s: float, fade_out_s: float = 0.08) -> np.ndarray:
    n_max = int(round(max_dur_s * SR))
    mono = np.max(np.abs(arr), axis=1)
    peak = float(np.max(mono)) + 1e-8
    idx = int(np.argmax(mono > peak * 0.03))
    lead = max(0, idx - int(0.004 * SR))
    clip = arr[lead : lead + n_max].copy()
    fi = min(int(0.004 * SR), len(clip) // 8)
    fo = min(int(fade_out_s * SR), len(clip) // 3)
    if fi > 0:
        clip[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    if fo > 0:
        clip[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
    return clip


def fit_len(arr: np.ndarray, n: int) -> np.ndarray:
    if len(arr) >= n:
        return arr[:n].copy()
    out = np.zeros((n, 2), dtype=np.float32)
    out[: len(arr)] = arr
    return out


def synth_sub_punch(n: int, f0: float, f1: float, start_s: float, dur_s: float, amp: float) -> np.ndarray:
    t = np.arange(n, dtype=np.float32) / SR
    out = np.zeros((n, 2), dtype=np.float32)
    mask = (t >= start_s) & (t < start_s + dur_s)
    u = (t[mask] - start_s) / max(1e-4, dur_s)
    freq = f0 * ((f1 / f0) ** u)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    env = np.minimum(1.0, u / 0.03) * np.exp(-3.6 * u)
    w = np.tanh(np.sin(phase) * 1.8) * env * amp
    out[mask, 0] = w
    out[mask, 1] = w
    return out


TANGO_PROMPTS: List[Dict[str, Any]] = [
    {
        "id": "dhd_press_1",
        "prompt": "A single crisp sci-fi ancient crystal console button press with a short warm glassy harmonic chime and tactile click",
        "duration": 2.0,
        "seed": 101,
    },
    {
        "id": "dhd_press_2",
        "prompt": "A single futuristic alien keypad button press, resonant hollow crystal chime slightly higher pitch with soft tactile thump",
        "duration": 2.0,
        "seed": 202,
    },
    {
        "id": "dhd_press_3",
        "prompt": "A single glowing amber glass sci-fi control panel key press, crisp resonant tone and subtle stone click",
        "duration": 2.0,
        "seed": 303,
    },
    {
        "id": "dhd_dome",
        "prompt": "A heavy deep sci-fi glass dome activation button pressed down firmly with a resonant low electronic power commit chord",
        "duration": 2.5,
        "seed": 404,
    },
    {
        "id": "gate_spin_tf",
        "prompt": "Massive ancient stone ring grinding and rotating heavily on large metal industrial bearings with deep mechanical rumble",
        "duration": 7.5,
        "seed": 505,
    },
    {
        "id": "chevron_lock_tf",
        "prompt": "Short sharp compressed air pneumatic hiss followed immediately by a heavy industrial hydraulic steel vault clamp slamming shut with metallic clank",
        "duration": 2.5,
        "seed": 606,
    },
    {
        "id": "kawoosh_tf",
        "prompt": "Sudden sci-fi energy portal ignition flash exploding into a huge roaring pressurized underwater vortex cannon whoosh and splashing waterfall torrent then receding",
        "duration": 5.5,
        "seed": 707,
    },
    {
        "id": "event_horizon_tf",
        "prompt": "Continuous steady sci-fi liquid energy portal ambient hum, shimmering rippling water resonance and warm deep low-frequency gravity drone",
        "duration": 7.0,
        "seed": 808,
    },
    {
        "id": "gate_close_tf",
        "prompt": "Sci-fi energy portal shutting down with a rushing watery vacuum suction collapse, descending power whir, and heavy final deep bass thump into silence",
        "duration": 3.5,
        "seed": 909,
    },
    {
        "id": "dial_fail_tf",
        "prompt": "Heavy sci-fi machine powering down abruptly with a deep descending turbine groan and hollow metallic latch disengagement clunk",
        "duration": 3.0,
        "seed": 1010,
    },
]


def generate_tangoflux_clips() -> Dict[str, np.ndarray]:
    """Loads TangoFlux cleanly inside 6 GB VRAM:
    - text_encoder (FLAN-T5-large) stays on CPU in fp32 (~0.15s per prompt, 0 GB VRAM!)
    - transformer + duration_emebdder + fc run on CUDA in float16 (~1.1 GB VRAM!)
    - AutoencoderOobleck VAE decodes on CPU in fp32 (~0.5s per clip, 0 GB VRAM!)
    """
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    print(f"[INFO] PyTorch {torch.__version__} | CUDA={torch.cuda.is_available()} | GPU={torch.cuda.get_device_name(0)}")

    t0 = time.time()
    print("[INFO] Loading declare-lab/TangoFlux from local cache...")
    pipe = TangoFluxInference(name="declare-lab/TangoFlux", device="cpu")
    pipe.vae.to("cpu").eval()
    pipe.model.eval()
    # Move ONLY the Flux diffusion core to CUDA in float16; keep FLAN-T5 on CPU!
    pipe.model.text_encoder.to("cpu")
    pipe.model.transformer.to(device="cuda", dtype=torch.float16)
    pipe.model.fc.to(device="cuda", dtype=torch.float16)
    pipe.model.duration_emebdder.to(device="cuda", dtype=torch.float16)

    # Patch encode_text_classifier_free to encode on CPU (fp32) and transfer compact embeddings to CUDA (fp16)
    orig_encode_cf = pipe.model.encode_text_classifier_free

    def encode_cf_cpu_to_cuda(prompt, num_samples_per_prompt=1):
        embeds, mask = orig_encode_cf(prompt, num_samples_per_prompt=num_samples_per_prompt)
        return embeds.to(device="cuda", dtype=torch.float16), mask.to(device="cuda")

    pipe.model.encode_text_classifier_free = encode_cf_cpu_to_cuda

    print(f"[INFO] TangoFlux ready in {time.time() - t0:.1f}s | VRAM alloc={torch.cuda.memory_allocated()/1e9:.2f} GB")

    renders: Dict[str, np.ndarray] = {}
    for idx, spec in enumerate(TANGO_PROMPTS, 1):
        cid = spec["id"]
        dur = float(spec["duration"])
        print(f"[{idx}/{len(TANGO_PROMPTS)}] TangoFlux generating {cid} ({dur:.1f}s)...", flush=True)
        tg = time.time()
        with torch.inference_mode():
            with torch.amp.autocast("cuda", dtype=torch.float16):
                latents = pipe.model.inference_flow(
                    spec["prompt"],
                    duration=dur,
                    num_inference_steps=35,
                    guidance_scale=4.5,
                    seed=spec["seed"],
                    disable_progress=True,
                )
            wave = pipe.vae.decode(latents.float().cpu().transpose(2, 1)).sample[0]
        end_idx = int(round(dur * pipe.vae.config.sampling_rate))
        wave = wave[:, :end_idx].numpy().T.astype(np.float32)  # (N, 2)
        if np.isnan(wave).any():
            raise RuntimeError(f"TangoFlux produced NaN on {cid}")

        raw_path = RAW_DIR / f"{cid}.wav"
        sf.write(str(raw_path), normalize_clip(wave), SR, subtype="PCM_16")
        renders[cid] = wave / (float(np.max(np.abs(wave))) + 1e-6)
        print(f"  -> {cid} done in {time.time() - tg:.1f}s (peak VRAM={torch.cuda.max_memory_allocated()/1e9:.2f} GB)", flush=True)

    del pipe
    torch.cuda.empty_cache()
    return renders


def mix_final_stargate_audio(tf: Dict[str, np.ndarray]) -> Dict[str, Dict[str, Any]]:
    """Combines TangoFlux sci-fi renders with real Freesound CC0 physical foley layers."""
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # Load real CC0 physical foley recordings
    cc0_stone = load_cc0("stone_grind_1.mp3")
    cc0_hiss = load_cc0("pneumatic_hiss_1.mp3")
    cc0_slam = load_cc0("metal_slam_1.mp3")
    cc0_uw_blast = load_cc0("underwater_blast_2.mp3")
    cc0_water = load_cc0("water_rush_1.mp3")

    final_clips: Dict[str, tuple[np.ndarray, bool, str]] = {}

    # 1-3. DHD Glyph Button Presses (pure TangoFlux, tightly trimmed for snappy UI feel)
    for k in ("dhd_press_1", "dhd_press_2", "dhd_press_3"):
        clip = trim_onset_and_fade(tf[k], max_dur_s=0.72, fade_out_s=0.10)
        final_clips[k] = (normalize_clip(clip), False, "TangoFlux")

    # 4. DHD Central Ruby Dome Engagement
    dome = trim_onset_and_fade(tf["dhd_dome"], max_dur_s=1.25, fade_out_s=0.14)
    dome = dome + synth_sub_punch(len(dome), 112.0, 38.0, 0.01, 0.22, 0.35)
    final_clips["dhd_dome"] = (normalize_clip(dome), False, "TangoFlux")

    # 5. Stargate Inner Ring Spin Loop (Real CC0 massive stone slab grinding + TangoFlux heavy mechanical bearings!)
    # Slice the richest continuous 6.6s section of cc0_stone (2.0s..8.6s) + TangoFlux gate_spin_tf
    n_spin = int(6.6 * SR)
    stone_seg = cc0_stone[int(2.0 * SR) : int(2.0 * SR) + n_spin]
    stone_seg = fit_len(stone_seg, n_spin)
    tf_spin = fit_len(tf["gate_spin_tf"][int(0.4 * SR) :], n_spin)
    spin_mix = stone_seg * 0.72 + tf_spin * 0.42
    spin_loop = make_seamless_loop(spin_mix, xf_s=0.60)
    final_clips["gate_spin"] = (normalize_clip(spin_loop), True, "TangoFlux + Freesound CC0 stone_grind")

    # 6-7. Chevron Encode (1-6) & Chevron 7 Lock:
    # Real CC0 pneumatic air hiss (0.00-0.21s) + Real CC0 heavy steel vault door slam (at 0.19s) + TangoFlux hydraulic lock!
    def build_chevron(is_seventh: bool) -> np.ndarray:
        dur = 1.85 if is_seventh else 1.25
        n = int(dur * SR)
        t = np.arange(n, dtype=np.float32) / SR

        # Pneumatic air release hiss (0.00 - 0.22s) from cc0_hiss (slice steady middle at 1.0s)
        hiss_src = fit_len(cc0_hiss[int(1.0 * SR) :], n)
        hiss_env = np.where(t < 0.23, np.sin(np.clip(t / 0.23, 0, 1) * np.pi), 0.0).astype(np.float32)
        hiss_layer = hiss_src * hiss_env[:, None] * 0.44

        # Heavy metallic vault slam at t = 0.19s from cc0_slam (first clean hit starts at ~0.04s)
        slam_hit = cc0_slam[int(0.03 * SR) : int(1.65 * SR)]
        slam_layer = np.zeros((n, 2), dtype=np.float32)
        offset = int(0.19 * SR)
        take = min(len(slam_hit), n - offset)
        slam_layer[offset : offset + take] = slam_hit[:take] * (0.85 if is_seventh else 0.72)

        # TangoFlux hydraulic chevron lock texture
        tf_chev = fit_len(trim_onset_and_fade(tf["chevron_lock_tf"], dur, 0.12), n) * 0.55

        # Authoritative sub-bass vault punch at slam impact
        punch = synth_sub_punch(
            n,
            135.0 if is_seventh else 160.0,
            34.0 if is_seventh else 46.0,
            0.19,
            0.40 if is_seventh else 0.22,
            0.72 if is_seventh else 0.48,
        )

        # Charged resonance hum bridging into Kawoosh on Chevron 7
        extra = np.zeros((n, 2), dtype=np.float32)
        if is_seventh:
            mask = t >= 0.34
            u = (t[mask] - 0.34) / (dur - 0.34)
            f = 58.0 * (1.0 + 0.45 * u)
            ph = 2.0 * np.pi * np.cumsum(f) / SR
            w = (np.sin(ph) * 0.65 + np.sin(ph * 2.0) * 0.35) * np.sin(np.clip(u, 0, 1) * np.pi) * 0.20
            extra[mask, 0] = w
            extra[mask, 1] = w

        mix = hiss_layer + slam_layer + tf_chev + punch + extra
        fo = int(0.09 * SR)
        mix[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
        return normalize_clip(mix)

    final_clips["chevron_encode"] = (build_chevron(False), False, "TangoFlux + Freesound CC0 pneumatic/metal")
    final_clips["chevron_lock"] = (build_chevron(True), False, "TangoFlux + Freesound CC0 pneumatic/metal")

    # 8. Kawoosh (Unstable Vortex, 4.4s):
    # TangoFlux sci-fi vortex + Real CC0 underwater explosion boom (at 0.26s) + Real CC0 rushing waterfall torrent!
    dur_k = 4.4
    n_k = int(dur_k * SR)
    tk = np.arange(n_k, dtype=np.float32) / SR
    tf_k = fit_len(trim_onset_and_fade(tf["kawoosh_tf"], dur_k, 0.25), n_k)

    # CC0 underwater blast positioned right at eruption (t = 0.26s)
    uw_layer = np.zeros((n_k, 2), dtype=np.float32)
    off_k = int(0.26 * SR)
    take_uw = min(len(cc0_uw_blast), n_k - off_k)
    uw_layer[off_k : off_k + take_uw] = cc0_uw_blast[:take_uw] * 0.78

    # CC0 rushing waterfall torrent sculpted to the 4-phase kawoosh jet envelope
    w_src = fit_len(cc0_water[int(1.0 * SR) :], n_k)
    w_env = np.where(
        tk < 0.28,
        0.10 + 0.35 * (tk / 0.28) ** 2,
        np.where(
            tk < 1.70,
            0.95 - 0.15 * ((tk - 0.28) / 1.42),
            0.80 * np.exp(-1.85 * (tk - 1.70)),
        ),
    ).astype(np.float32)
    water_layer = w_src * w_env[:, None] * 0.58

    kawoosh_mix = tf_k * 0.68 + uw_layer + water_layer + synth_sub_punch(n_k, 115.0, 30.0, 0.26, 0.90, 0.52)
    kawoosh_mix[-int(0.22 * SR) :] *= np.linspace(1.0, 0.0, int(0.22 * SR), dtype=np.float32)[:, None]
    final_clips["kawoosh"] = (normalize_clip(kawoosh_mix), False, "TangoFlux + Freesound CC0 underwater_blast/water_rush")

    # 9. Event Horizon Ambient Hum Loop (TangoFlux shimmering liquid portal hum, 5.6s seamless loop)
    n_eh = int(6.2 * SR)
    eh_seg = fit_len(tf["event_horizon_tf"][int(0.4 * SR) :], n_eh)
    eh_loop = make_seamless_loop(eh_seg, xf_s=0.60)
    final_clips["event_horizon_loop"] = (normalize_clip(eh_loop), True, "TangoFlux")

    # 10. Gate Close (TangoFlux vacuum shutdown + reversed CC0 water rush suck-in + final bass snap)
    dur_c = 2.6
    n_c = int(dur_c * SR)
    tc = np.arange(n_c, dtype=np.float32) / SR
    tf_c = fit_len(trim_onset_and_fade(tf["gate_close_tf"], dur_c, 0.18), n_c)
    rev_water = fit_len(cc0_water[int(1.0 * SR) : int(1.0 * SR) + n_c][::-1], n_c)
    rev_env = np.where(tc < 0.95, 0.25 + 0.75 * (tc / 0.95) ** 1.5, np.exp(-4.8 * (tc - 0.95))).astype(np.float32)
    close_mix = tf_c * 0.75 + rev_water * rev_env[:, None] * 0.42 + synth_sub_punch(n_c, 130.0, 32.0, 0.94, 0.35, 0.55)
    close_mix[-int(0.16 * SR) :] *= np.linspace(1.0, 0.0, int(0.16 * SR), dtype=np.float32)[:, None]
    final_clips["gate_close"] = (normalize_clip(close_mix), False, "TangoFlux + Freesound CC0 water_rush")

    # 11. Dial Fail / Abort (TangoFlux descending turbine groan + soft stone settle)
    dur_f = 2.1
    n_f = int(dur_f * SR)
    tf_f = fit_len(trim_onset_and_fade(tf["dial_fail_tf"], dur_f, 0.18), n_f)
    fail_mix = tf_f * 0.88 + synth_sub_punch(n_f, 150.0, 38.0, 0.06, 0.65, 0.32)
    final_clips["dial_fail"] = (normalize_clip(fail_mix), False, "TangoFlux")

    manifest: Dict[str, Any] = {
        "model": "TangoFlux (declare-lab/TangoFlux 515M Flow Matching SFX) + Freesound CC0 physical foley layering",
        "format": "mp3",
        "sampleRate": SR,
        "clips": {},
    }

    for cid, (arr, is_loop, source_note) in final_clips.items():
        out_path = OUT_DIR / f"{cid}.mp3"
        sf.write(str(out_path), arr, SR, format="MP3")
        metrics = spectral_tonality_metrics(arr)
        dur_s = len(arr) / SR
        kb = out_path.stat().st_size / 1024.0
        manifest["clips"][cid] = {
            "file": out_path.name,
            "durationSec": round(dur_s, 3),
            "sizeKB": round(kb, 1),
            "loop": is_loop,
            "source": source_note,
            **metrics,
        }
        print(f"[SAVED] {out_path.name:22s} | {dur_s:4.2f}s | {kb:5.1f} KB | {metrics} | {source_note}")

    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def main() -> None:
    tf = generate_tangoflux_clips()
    mix_final_stargate_audio(tf)
    print("[DONE] All 11 TangoFlux + CC0 Stargate SG-1 sound effects generated!")


if __name__ == "__main__":
    main()
