#!/usr/bin/env python3
"""Generates local GPU SFX options using TangoFlux (`--tool tangoflux`) or ACE-Step 1.5
(`--tool acestep`, conditioned on real SG-1 reference audio with automated spectral tonality gate),
appending results directly into `public/audio/options/options_manifest.json`.
"""

from __future__ import annotations

import argparse
import glob
import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
from scipy import signal
import soundfile as sf


def find_ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        pass
    hits = glob.glob("/home/agente/tools/TangoFlux/.venv/lib/python*/site-packages/imageio_ffmpeg/binaries/ffmpeg-*")
    if hits:
        return hits[0]
    raise RuntimeError("ffmpeg binary not found")


FFMPEG = find_ffmpeg()

REPO_ROOT = Path("/home/agente/antigravity/stargate")
OPT_DIR = REPO_ROOT / "public" / "audio" / "options"
WORK_DIR = REPO_ROOT / "research" / "references" / "sfx_options_work"
REF_DIR = REPO_ROOT / "research" / "references" / "audio"
MANIFEST_PATH = OPT_DIR / "options_manifest.json"
SR = 44100
TARGET_PEAK = 10.0 ** (-1.0 / 20.0)


def normalize_clip(x: np.ndarray, sr: int = SR) -> np.ndarray:
    if x.ndim == 1:
        x = np.stack([x, x], axis=1)
    x = x - np.mean(x, axis=0, keepdims=True)
    sos = signal.butter(2, 26.0, btype="highpass", fs=sr, output="sos")
    x = signal.sosfiltfilt(sos, x, axis=0).astype(np.float32)
    peak = float(np.max(np.abs(x)))
    if peak > 1e-6:
        x = x * (TARGET_PEAK / peak)
    return np.clip(x, -0.99, 0.99).astype(np.float32)


def spectral_tonality_metrics(data: np.ndarray, sr: int = SR) -> Dict[str, float]:
    """Automated spectral flatness & tonal peak ratio gate (rejects unintended music/chord leaks)."""
    mono = np.mean(data, axis=1) if data.ndim == 2 else data
    freqs, psd = signal.welch(mono, fs=sr, nperseg=min(4096, max(256, len(mono))))
    band = (freqs >= 80.0) & (freqs <= 6000.0)
    p = np.maximum(psd[band], 1e-18)
    flatness = float(np.exp(np.mean(np.log(p))) / np.mean(p))
    peak_ratio = float(np.max(p) / (np.median(p) + 1e-18))
    return {"spectral_flatness": round(flatness, 4), "tonal_peak_ratio": round(peak_ratio, 2)}


def trim_and_save_mp3(arr: np.ndarray, sr: int, max_dur_s: float, dst_mp3: Path) -> Dict[str, float]:
    if arr.ndim == 1:
        arr = np.stack([arr, arr], axis=1)
    mono = np.max(np.abs(arr), axis=1)
    peak = float(np.max(mono)) + 1e-8
    idx = int(np.argmax(mono > peak * 0.03))
    lead = max(0, idx - int(0.01 * sr))
    n_max = int(round(max_dur_s * sr))
    clip = arr[lead : lead + n_max].copy()
    fi = min(int(0.005 * sr), len(clip) // 8)
    fo = min(int(0.10 * sr), len(clip) // 3)
    if fi > 0:
        clip[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    if fo > 0:
        clip[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
    clean = normalize_clip(clip, sr=sr)
    tmp_wav = WORK_DIR / f"_gpu_{dst_mp3.stem}.wav"
    sf.write(str(tmp_wav), clean, sr)
    subprocess.run(
        [FFMPEG, "-y", "-loglevel", "error", "-i", str(tmp_wav), "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k", str(dst_mp3)],
        check=True,
    )
    m = spectral_tonality_metrics(clean, sr=sr)
    m["duration_s"] = round(len(clean) / sr, 2)
    return m


def append_manifest(entries: List[Dict[str, Any]]) -> None:
    existing: List[Dict[str, Any]] = []
    if MANIFEST_PATH.exists():
        existing = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    by_id = {e["id"]: e for e in existing}
    for e in entries:
        by_id[e["id"]] = e
    MANIFEST_PATH.write_text(json.dumps(list(by_id.values()), indent=2), encoding="utf-8")


def run_tangoflux() -> None:
    import torch
    sys.path.insert(0, "/home/agente/tools/TangoFlux")
    from tangoflux import TangoFluxInference

    print("=== Loading TangoFlux (44.1 kHz Flow Matching SFX, 6 GB VRAM fp16 split) ===")
    pipe = TangoFluxInference(name="declare-lab/TangoFlux", device="cpu")
    pipe.vae.to("cpu").eval()
    pipe.model.eval()
    pipe.model.text_encoder.to("cpu")
    pipe.model.transformer.to(device="cuda", dtype=torch.float16)
    pipe.model.fc.to(device="cuda", dtype=torch.float16)
    pipe.model.duration_emebdder.to(device="cuda", dtype=torch.float16)

    orig_encode_cf = pipe.model.encode_text_classifier_free

    def encode_cf_cpu_to_cuda(prompt, num_samples_per_prompt=1):
        embeds, mask = orig_encode_cf(prompt, num_samples_per_prompt=num_samples_per_prompt)
        return embeds.to(device="cuda", dtype=torch.float16), mask.to(device="cuda")

    pipe.model.encode_text_classifier_free = encode_cf_cpu_to_cuda

    specs = [
        (
            "chevron",
            "chevron_tangoflux_stone_cock",
            "TangoFlux (Local GPU)",
            "TangoFlux — Exaggerated Stone Pump-Action Cocking & Slam",
            "Exaggerated massive ancient stone shotgun cocking sound effect, heavy gritty stone block racking back with crisp ka-chak and slamming forward with thunderous stone lock thunk, dry foley",
            2.2,
            1.45,
            4101,
        ),
        (
            "kawoosh",
            "kawoosh_tangoflux_vortex",
            "TangoFlux (Local GPU)",
            "TangoFlux — Energy Flare -> Booming Vortex Eruption & Suction",
            "Sci-fi portal wormhole activation explosion, quick shimmering energy intake whoosh erupting into a massive cavernous booming vortex blast and rushing hollow vacuum pullback",
            4.5,
            3.9,
            4102,
        ),
        (
            "iris",
            "iris_tangoflux_sheet_metal",
            "TangoFlux (Local GPU)",
            "TangoFlux — Flat Sheet Metal Plates Sliding Against Sheet Metal",
            "Heavy flat overlapping sheet metal plates sliding rapidly against sheet metal in an industrial circular steel shutter closing with broad metallic friction scrape and dull flat steel thud",
            2.4,
            1.6,
            4103,
        ),
    ]
    added: List[Dict[str, Any]] = []
    for cat, cid, tool, label, prompt, gen_dur, trim_dur, seed in specs:
        print(f"  [TangoFlux] {cid}...", flush=True)
        with torch.inference_mode():
            with torch.amp.autocast("cuda", dtype=torch.float16):
                latents = pipe.model.inference_flow(
                    prompt,
                    duration=gen_dur,
                    num_inference_steps=35,
                    guidance_scale=4.5,
                    seed=seed,
                    disable_progress=True,
                )
            wave = pipe.vae.decode(latents.float().cpu().transpose(2, 1)).sample[0]
        end_idx = int(round(gen_dur * pipe.vae.config.sampling_rate))
        arr = wave[:, :end_idx].numpy().T.astype(np.float32)
        m = trim_and_save_mp3(arr, 44100, trim_dur, OPT_DIR / f"{cid}.mp3")
        print(f"       done -> {m}", flush=True)
        added.append({
            "category": cat,
            "id": cid,
            "tool": tool,
            "label": label,
            "file": f"options/{cid}.mp3",
            "metrics": m,
        })
    append_manifest(added)
    del pipe
    torch.cuda.empty_cache()


def run_acestep() -> None:
    import torch
    sys.path.insert(0, "/home/agente/tools/ACE-Step-1.5")
    from acestep.handler import AceStepHandler
    from acestep.inference import GenerationConfig, GenerationParams, generate_music

    print("=== Loading ACE-Step 1.5 (Cover-Conditioned Foley + Spectral Tonality Gate) ===")
    handler = AceStepHandler()
    status, ok = handler.initialize_service(
        project_root="/home/agente/tools/ACE-Step-1.5",
        config_path="acestep-v15-turbo",
        device="cuda" if torch.cuda.is_available() else "cpu",
        offload_to_cpu=True,
        offload_dit_to_cpu=True,
    )
    print(f"  ACE-Step init ok={ok}: {status}")
    if not ok:
        raise RuntimeError(f"ACE-Step init failed: {status}")

    specs = [
        (
            "chevron",
            "chevron_acestep_stone_cock",
            "ACE-Step 1.5 (Local GPU Cover)",
            "ACE-Step 1.5 — Cover-Conditioned Stone Bolt-Action Cocking",
            REF_DIR / "chevron" / "sg1_chevron.mp3",
            1.45,
            "raw dry mechanical foley sound effect, massive heavy ancient stone shotgun bolt cocking and racking shut with gritty stone ka-chak and heavy stone slam thunk, strictly atonal foley, no music, no melody, no drums, no vocals",
            5101,
        ),
        (
            "kawoosh",
            "kawoosh_acestep_vortex",
            "ACE-Step 1.5 (Local GPU Cover)",
            "ACE-Step 1.5 — Cover-Conditioned SG-1 Kawoosh Eruption",
            REF_DIR / "kawoosh" / "sg1_open.mp3",
            3.9,
            "raw cinematic sci-fi foley sound effect, massive cavernous plasma vortex explosion and roaring pressurized jet blast followed by smooth vacuum suction pullback, strictly atonal sound effect, no music, no synth chords, no beat, no vocals",
            5102,
        ),
        (
            "iris",
            "iris_acestep_sheet_metal",
            "ACE-Step 1.5 (Local GPU Cover)",
            "ACE-Step 1.5 — Sheet Metal Plates Sliding Against Sheet Metal",
            OPT_DIR / "iris_cc0_dsp.mp3",
            1.6,
            "raw industrial mechanical foley sound effect, heavy flat titanium sheet metal panels sliding and rubbing smoothly against sheet metal plates ending in a solid flat steel plate clunk, strictly atonal foley, no music, no rhythm, no vocals",
            5103,
        ),
    ]

    added: List[Dict[str, Any]] = []
    for cat, cid, tool, label, ref_path, trim_dur, caption, base_seed in specs:
        # Pad reference audio to 10.0s for ACE-Step cover conditioning
        ref_wav = WORK_DIR / f"_ace_ref_{cid}.wav"
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", str(ref_path), "-ar", "48000", "-ac", "2", str(ref_wav)],
            check=True,
        )
        data, sr_in = sf.read(str(ref_wav), dtype="float32")
        if data.ndim == 1:
            data = np.stack([data, data], axis=1)
        pad_n = max(len(data), int(10.0 * sr_in))
        padded = np.zeros((pad_n, 2), dtype=np.float32)
        padded[: len(data)] = data
        pad_path = WORK_DIR / f"_ace_pad_{cid}.wav"
        sf.write(str(pad_path), padded, sr_in)

        best_arr = None
        best_metrics: Dict[str, float] = {}
        best_score = float("-inf")
        # Spectral sanity gate: retry up to 2 seeds if tonal_peak_ratio flags musical leak (> 500 or narrow tonal peak)
        for attempt in range(2):
            seed = base_seed + attempt * 17
            print(f"  [ACE-Step] {cid} (attempt {attempt + 1}, seed={seed})...")
            params = GenerationParams(
                task_type="cover",
                src_audio=str(pad_path),
                audio_cover_strength=0.72,
                caption=caption,
                lyrics="[Instrumental]",
                instrumental=True,
                duration=10.0,
                inference_steps=8,
                guidance_scale=7.0,
                seed=seed,
            )
            cfg = GenerationConfig(batch_size=1, audio_format="wav", use_random_seed=False, seeds=[seed])
            res = generate_music(handler, None, params, cfg, save_dir=str(WORK_DIR))
            out_file = Path(res.audios[0]["path"])
            gen_arr, gen_sr = sf.read(str(out_file), dtype="float32")
            if gen_arr.ndim == 1:
                gen_arr = np.stack([gen_arr, gen_arr], axis=1)
            seg = gen_arr[: int(trim_dur * gen_sr)]
            metrics = spectral_tonality_metrics(seg, sr=gen_sr)
            musical_leak = (metrics["tonal_peak_ratio"] > 180.0 and metrics["spectral_flatness"] < 0.03) or (
                metrics["tonal_peak_ratio"] > 600.0
            )
            print(f"       metrics={metrics} musical_leak={musical_leak}")
            score = metrics["spectral_flatness"] * 100.0 - (metrics["tonal_peak_ratio"] * 0.02)
            if score > best_score or best_arr is None:
                best_score = score
                best_arr = (gen_arr, gen_sr)
                best_metrics = metrics
            if not musical_leak:
                break

        assert best_arr is not None
        m = trim_and_save_mp3(best_arr[0], best_arr[1], trim_dur, OPT_DIR / f"{cid}.mp3")
        m["spectral_gate_passed"] = not (
            (m["tonal_peak_ratio"] > 180.0 and m["spectral_flatness"] < 0.03) or m["tonal_peak_ratio"] > 600.0
        )
        print(f"       saved -> {m}")
        added.append({
            "category": cat,
            "id": cid,
            "tool": tool,
            "label": label,
            "file": f"options/{cid}.mp3",
            "metrics": m,
        })
    append_manifest(added)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--tool", choices=["tangoflux", "acestep"], required=True)
    args = ap.parse_args()
    OPT_DIR.mkdir(parents=True, exist_ok=True)
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    if args.tool == "tangoflux":
        run_tangoflux()
    else:
        run_acestep()
