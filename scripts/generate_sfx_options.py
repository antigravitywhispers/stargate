#!/usr/bin/env python3
"""Generates auditionable Stargate SG-1 SFX options across ALL installed tools:
  1. ElevenLabs Sound Effects v2 API
  2. TangoFlux (local GPU 44.1 kHz flow-matching SFX)
  3. ACE-Step 1.5 (local GPU cover-conditioned foley with automated spectral tonality gate)
  4. Freesound CC0 Physical Foley + DSP envelope shaping

Also generates the Goa'uld Santa "JAFFA, KREE!" voice clip (raw + Goa'uld dual-voice DSP).
Saves all audition options under `public/audio/options/` plus a JSON manifest for `/sfx-audition.html`.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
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
    for cand in [
        "/home/agente/tools/TangoFlux/.venv/lib/python3.12/site-packages/imageio_ffmpeg/binaries/ffmpeg-linux-x86_64-v7.0.2",
        "/usr/bin/ffmpeg",
    ]:
        if Path(cand).exists():
            return cand
    raise RuntimeError("ffmpeg binary not found")


FFMPEG = find_ffmpeg()

REPO_ROOT = Path("/home/agente/antigravity/stargate")
ENV_PATH = REPO_ROOT / ".env"
CC0_DIR = REPO_ROOT / "research" / "references" / "cc0_foley"
REF_AUDIO_DIR = REPO_ROOT / "research" / "references" / "audio"
USER_KAWOOSH_MP4 = Path(
    "/home/agente/.gemini/antigravity/brain/0908f323-8fb9-4813-a6fa-5f8c8d8b5161/.user_uploaded/media_1798174087738_a8111c54.mp4"
)
OPT_DIR = REPO_ROOT / "public" / "audio" / "options"
WORK_DIR = REPO_ROOT / "research" / "references" / "sfx_options_work"

SR = 44100
TARGET_PEAK = 10.0 ** (-1.0 / 20.0)


def load_elevenlabs_key() -> str:
    if os.environ.get("ELEVENLABS_API_KEY"):
        return os.environ["ELEVENLABS_API_KEY"].strip()
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("ELEVENLABS_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("ELEVENLABS_API_KEY missing from .env")


def ffmpeg_to_wav(src: Path, dst: Path, sr: int = SR) -> None:
    subprocess.run(
        [FFMPEG, "-y", "-loglevel", "error", "-i", str(src), "-ac", "2", "-ar", str(sr), str(dst)],
        check=True,
    )


def wav_to_mp3(src_wav: Path, dst_mp3: Path, bitrate: str = "128k") -> None:
    dst_mp3.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [FFMPEG, "-y", "-loglevel", "error", "-i", str(src_wav), "-c:a", "libmp3lame", "-b:a", bitrate, str(dst_mp3)],
        check=True,
    )


def load_audio_stereo(path: Path, sr: int = SR) -> np.ndarray:
    tmp = WORK_DIR / f"_dec_{path.stem}.wav"
    ffmpeg_to_wav(path, tmp, sr=sr)
    data, _ = sf.read(str(tmp), dtype="float32")
    if data.ndim == 1:
        data = np.stack([data, data], axis=1)
    return data


def normalize_clip(x: np.ndarray, sr: int = SR) -> np.ndarray:
    x = x - np.mean(x, axis=0, keepdims=True)
    sos = signal.butter(2, 26.0, btype="highpass", fs=sr, output="sos")
    x = signal.sosfiltfilt(sos, x, axis=0).astype(np.float32)
    peak = float(np.max(np.abs(x)))
    if peak > 1e-6:
        x = x * (TARGET_PEAK / peak)
    return np.clip(x, -0.99, 0.99).astype(np.float32)


def spectral_tonality_metrics(data: np.ndarray, sr: int = SR) -> Dict[str, float]:
    """Atonal foley sanity gate: detects unwanted musical chords/beats/synth leaks."""
    mono = np.mean(data, axis=1) if data.ndim == 2 else data
    freqs, psd = signal.welch(mono, fs=sr, nperseg=min(4096, max(256, len(mono))))
    band = (freqs >= 80.0) & (freqs <= 6000.0)
    p = np.maximum(psd[band], 1e-18)
    flatness = float(np.exp(np.mean(np.log(p))) / np.mean(p))
    peak_ratio = float(np.max(p) / (np.median(p) + 1e-18))
    return {"spectral_flatness": round(flatness, 4), "tonal_peak_ratio": round(peak_ratio, 2)}


def save_stereo_mp3(data: np.ndarray, dst_mp3: Path, sr: int = SR) -> Dict[str, float]:
    clean = normalize_clip(data, sr=sr)
    tmp_wav = WORK_DIR / f"_out_{dst_mp3.stem}.wav"
    sf.write(str(tmp_wav), clean, sr)
    wav_to_mp3(tmp_wav, dst_mp3)
    metrics = spectral_tonality_metrics(clean, sr=sr)
    metrics["duration_s"] = round(len(clean) / sr, 2)
    return metrics


def call_elevenlabs(api_key: str, text: str, duration_s: float, influence: float, dst_mp3: Path) -> Dict[str, float]:
    if not (dst_mp3.exists() and dst_mp3.stat().st_size > 2000):
        endpoint = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128"
        payload = json.dumps({
            "text": text,
            "duration_seconds": duration_s,
            "prompt_influence": influence,
        }).encode("utf-8")
        req = urllib.request.Request(
            endpoint,
            data=payload,
            headers={
                "xi-api-key": api_key,
                "Content-Type": "application/json",
                "Accept": "audio/mpeg",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read()
        dst_mp3.parent.mkdir(parents=True, exist_ok=True)
        dst_mp3.write_bytes(raw)
    arr = load_audio_stereo(dst_mp3)
    m = spectral_tonality_metrics(arr)
    m["duration_s"] = round(len(arr) / SR, 2)
    return m


def make_goauld_voice_fx(src_mp3: Path, dst_mp3: Path) -> Dict[str, float]:
    """Applies classic SG-1 Goa'uld System Lord dual-voice treatment:
    deep sub-pitch parallel voice + subtle metallic comb resonance + authoritative presence."""
    tmp_in = WORK_DIR / f"_goauld_in_{src_mp3.stem}.wav"
    tmp_deep = WORK_DIR / f"_goauld_deep_{src_mp3.stem}.wav"
    tmp_mid = WORK_DIR / f"_goauld_mid_{src_mp3.stem}.wav"
    ffmpeg_to_wav(src_mp3, tmp_in, sr=SR)
    # Pitch down slightly (-18%) while keeping tempo via atempo+asetrate
    subprocess.run(
        [
            FFMPEG, "-y", "-loglevel", "error", "-i", str(tmp_in),
            "-af", "asetrate=44100*0.80,aresample=44100,atempo=1.25",
            str(tmp_mid),
        ],
        check=True,
    )
    # Sub-octave Goa'uld resonant voice (-34% pitch)
    subprocess.run(
        [
            FFMPEG, "-y", "-loglevel", "error", "-i", str(tmp_in),
            "-af", "asetrate=44100*0.66,aresample=44100,atempo=1.515,lowpass=f=900",
            str(tmp_deep),
        ],
        check=True,
    )
    a_mid, _ = sf.read(str(tmp_mid), dtype="float32")
    a_deep, _ = sf.read(str(tmp_deep), dtype="float32")
    if a_mid.ndim == 1:
        a_mid = np.stack([a_mid, a_mid], axis=1)
    if a_deep.ndim == 1:
        a_deep = np.stack([a_deep, a_deep], axis=1)
    n = max(len(a_mid), len(a_deep))
    out = np.zeros((n, 2), dtype=np.float32)
    out[: len(a_mid)] += a_mid * 0.78
    out[: len(a_deep)] += a_deep * 0.62

    # Classic Goa'uld metallic comb/flange slap (14ms + 23ms short resonant echoes)
    for delay_ms, gain in [(13.5, 0.24), (24.0, 0.14)]:
        d = int(SR * delay_ms / 1000.0)
        if d < n:
            out[d:] += out[:-d] * gain

    # Subtle vocal ring-mod shimmer (32 Hz AM modulation at 16% depth — classic System Lord growl!)
    t = np.arange(n, dtype=np.float32) / SR
    mod = 1.0 - 0.16 * (0.5 - 0.5 * np.cos(2.0 * np.pi * 34.0 * t))
    out *= mod[:, None]
    return save_stereo_mp3(out, dst_mp3)


def build_cc0_dsp_options() -> List[Dict[str, Any]]:
    """Builds physically grounded CC0 + DSP options for Chevron, Kawoosh, and Iris."""
    results: List[Dict[str, Any]] = []
    stone = load_audio_stereo(CC0_DIR / "stone_grind_1.mp3")
    metal1 = load_audio_stereo(CC0_DIR / "metal_slam_1.mp3")
    metal2 = load_audio_stereo(CC0_DIR / "metal_slam_2.mp3")
    hiss = load_audio_stereo(CC0_DIR / "pneumatic_hiss_1.mp3")
    ublast1 = load_audio_stereo(CC0_DIR / "underwater_blast_1.mp3")
    ublast2 = load_audio_stereo(CC0_DIR / "underwater_blast_2.mp3")
    wrush = load_audio_stereo(CC0_DIR / "water_rush_1.mp3")

    # 1. CC0+DSP Chevron: Exaggerated heavy stone gun-cocking (Stage 1: gritty ka-CHAK pull, Stage 2: massive stone THUNK lock)
    n_chev = int(1.25 * SR)
    chev = np.zeros((n_chev, 2), dtype=np.float32)
    # Stage 1 (0.00 - 0.26s): Crisp stone slide rack + metallic bolt click
    s1_len = int(0.24 * SR)
    s1 = stone[:s1_len].copy()
    sos_bp = signal.butter(3, [350, 3800], btype="bandpass", fs=SR, output="sos")
    s1 = signal.sosfiltfilt(sos_bp, s1, axis=0)
    s1_env = np.linspace(0.2, 1.0, int(0.03 * SR))
    s1_env = np.concatenate([s1_env, np.exp(-np.linspace(0, 4.5, s1_len - len(s1_env)))])
    chev[:s1_len] += s1 * s1_env[:, None] * 1.15
    # Sharp bolt transient click at 0.04s
    m2_peak = int(np.argmax(np.max(np.abs(metal2), axis=1)))
    click_a = metal2[max(0, m2_peak - 200) : min(len(metal2), m2_peak + int(0.18 * SR))]
    off_a = int(0.03 * SR)
    chev[off_a : off_a + len(click_a)] += click_a * np.exp(-np.linspace(0, 7.0, len(click_a)))[:, None] * 0.68

    # Stage 2 (0.28 - 1.15s): Heavy stone bolt slamming forward ("KA-THUNK!")
    m1_peak = int(np.argmax(np.max(np.abs(metal1), axis=1)))
    slam = metal1[max(0, m1_peak - 400) : min(len(metal1), m1_peak + int(0.75 * SR))]
    sos_lp = signal.butter(3, 1600, btype="lowpass", fs=SR, output="sos")
    slam_stone = signal.sosfiltfilt(sos_lp, slam, axis=0)
    off_b = int(0.28 * SR)
    chev[off_b : off_b + len(slam_stone)] += slam_stone * np.exp(-np.linspace(0, 4.2, len(slam_stone)))[:, None] * 1.35
    # Gritty stone scrape into the lock impact
    s2_len = int(0.22 * SR)
    s2 = signal.sosfiltfilt(sos_bp, stone[SR : SR + s2_len], axis=0)
    chev[off_b - int(0.06 * SR) : off_b - int(0.06 * SR) + s2_len] += s2 * np.hanning(s2_len)[:, None] * 0.75
    # Sub-bass granite impact punch at 0.29s
    t = np.arange(n_chev, dtype=np.float32) / SR
    u = np.clip((t - 0.285) / 0.22, 0.0, 1.0)
    mask = (t >= 0.285) & (t < 0.505)
    freq = 118.0 * ((42.0 / 118.0) ** u[mask])
    sub = np.tanh(np.sin(2.0 * np.pi * np.cumsum(freq) / SR) * 2.1) * np.exp(-5.0 * u[mask]) * 0.65
    chev[mask, 0] += sub
    chev[mask, 1] += sub
    chev[-int(0.08 * SR) :] *= np.linspace(1.0, 0.0, int(0.08 * SR))[:, None]
    m_chev = save_stereo_mp3(chev, OPT_DIR / "chevron_cc0_dsp.mp3")
    results.append({
        "category": "chevron",
        "id": "chevron_cc0_dsp",
        "tool": "Freesound CC0 + DSP",
        "label": "CC0 Physical Foley — Stone Slide & Granite Bolt Slam",
        "file": "options/chevron_cc0_dsp.mp3",
        "metrics": m_chev,
    })

    # 2. CC0+DSP Kawoosh: Reference-envelope-matched cosmic explosion + pressurized jet + hollow vacuum pullback
    ref_arr = load_audio_stereo(USER_KAWOOSH_MP4)
    n_kaw = int(3.6 * SR)
    ref_mono = np.mean(ref_arr[:n_kaw], axis=1)
    if len(ref_mono) < n_kaw:
        ref_mono = np.pad(ref_mono, (0, n_kaw - len(ref_mono)))
    # Smooth RMS envelope of user's uploaded episode kawoosh!
    win = int(0.045 * SR)
    ref_env = np.sqrt(np.convolve(ref_mono ** 2, np.ones(win) / win, mode="same") + 1e-8)
    ref_env = ref_env / (float(np.max(ref_env)) + 1e-8)

    kaw = np.zeros((n_kaw, 2), dtype=np.float32)
    t_k = np.arange(n_kaw, dtype=np.float32) / SR
    # 0.0 - 0.55s: Shimmering airy flare-in
    h_len = min(len(hiss), int(0.8 * SR))
    kaw[:h_len] += signal.sosfiltfilt(signal.butter(2, [900, 5500], btype="bandpass", fs=SR, output="sos"), hiss[:h_len], axis=0) * np.exp(-np.linspace(0, 4.0, h_len))[:, None] * 0.55
    # 0.25 - 2.3s: Deep cavernous underwater explosion + pressurized roar (filtered so it sounds cosmic/booming, NOT splashy!)
    b1_off = int(0.22 * SR)
    b1 = ublast2[: min(len(ublast2), n_kaw - b1_off)]
    b1 = signal.sosfiltfilt(signal.butter(2, 2400, btype="lowpass", fs=SR, output="sos"), b1, axis=0)
    kaw[b1_off : b1_off + len(b1)] += b1 * 1.15
    b2_off = int(0.45 * SR)
    b2 = ublast1[: min(len(ublast1), n_kaw - b2_off)]
    kaw[b2_off : b2_off + len(b2)] += b2 * 0.85
    # Sustained roaring jet body (band-sculpted rush, shaped by user's exact episode RMS curve!)
    rush_loop = np.tile(wrush, (int(np.ceil(n_kaw / len(wrush))), 1))[:n_kaw]
    rush_sculpt = signal.sosfiltfilt(signal.butter(3, [140, 2600], btype="bandpass", fs=SR, output="sos"), rush_loop, axis=0)
    kaw += rush_sculpt * (ref_env[:, None] ** 0.85) * 0.92
    # Deep sub-bass gravity boom at eruption peak (0.35 - 1.7s)
    m_sub = (t_k >= 0.30) & (t_k < 1.90)
    uk = (t_k[m_sub] - 0.30) / 1.60
    fk = 92.0 * ((34.0 / 92.0) ** uk)
    subk = np.tanh(np.sin(2.0 * np.pi * np.cumsum(fk) / SR) * 1.9) * np.sin(np.pi * uk) ** 0.7 * 0.72
    kaw[m_sub, 0] += subk
    kaw[m_sub, 1] += subk
    # Apply user's reference macro envelope + clean tail fade
    macro = 0.22 + 0.78 * ref_env
    kaw *= macro[:, None]
    kaw[-int(0.35 * SR) :] *= np.linspace(1.0, 0.0, int(0.35 * SR))[:, None]
    m_kaw = save_stereo_mp3(kaw, OPT_DIR / "kawoosh_cc0_dsp.mp3")
    results.append({
        "category": "kawoosh",
        "id": "kawoosh_cc0_dsp",
        "tool": "Freesound CC0 + DSP",
        "label": "CC0 Physical Foley — Episode-Envelope Booming Vortex & Pullback",
        "file": "options/kawoosh_cc0_dsp.mp3",
        "metrics": m_kaw,
    })

    # 3. CC0+DSP Iris: Broad sheet metal plates sliding smoothly against sheet metal + flat steel lock thud
    n_iris = int(1.45 * SR)
    iris = np.zeros((n_iris, 2), dtype=np.float32)
    # Use stone_grind + pneumatic_hiss filtered through warm metallic plate resonances (320, 680, 1380, 2400 Hz)
    base_slide = stone[:n_iris] * 0.65 + np.tile(hiss, (2, 1))[:n_iris] * 0.35
    sheet = np.zeros_like(iris)
    for fc, bw, g in [(340.0, 120.0, 0.48), (740.0, 220.0, 0.55), (1420.0, 420.0, 0.42), (2450.0, 600.0, 0.26)]:
        sos_p = signal.butter(2, [max(40, fc - bw / 2), fc + bw / 2], btype="bandpass", fs=SR, output="sos")
        sheet += signal.sosfiltfilt(sos_p, base_slide, axis=0) * g
    t_i = np.arange(n_iris, dtype=np.float32) / SR
    # Smooth accelerating sheet-metal glide envelope peaking around 0.9s then snapping shut at 1.15s
    glide_env = np.clip(t_i / 0.14, 0, 1) * np.exp(-((t_i - 0.72) / 0.52) ** 2) * (t_i < 1.24)
    iris += sheet * glide_env[:, None] * 1.15
    # Solid flat sheet-metal plate seating thud at 1.10s (NOT sharp scissors!)
    off_lock = int(1.08 * SR)
    seat = metal2[max(0, m2_peak - 300) : min(len(metal2), m2_peak + (n_iris - off_lock))][: n_iris - off_lock]
    seat = signal.sosfiltfilt(signal.butter(2, 1450, btype="lowpass", fs=SR, output="sos"), seat, axis=0)
    iris[off_lock : off_lock + len(seat)] += seat * np.exp(-np.linspace(0, 6.0, len(seat)))[:, None] * 0.92
    iris[-int(0.10 * SR) :] *= np.linspace(1.0, 0.0, int(0.10 * SR))[:, None]
    m_iris = save_stereo_mp3(iris, OPT_DIR / "iris_cc0_dsp.mp3")
    results.append({
        "category": "iris",
        "id": "iris_cc0_dsp",
        "tool": "Freesound CC0 + DSP",
        "label": "CC0 Physical Foley — Layered Sheet-Metal Plate Glide & Seat",
        "file": "options/iris_cc0_dsp.mp3",
        "metrics": m_iris,
    })
    return results


def main() -> None:
    OPT_DIR.mkdir(parents=True, exist_ok=True)
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    api_key = load_elevenlabs_key()
    manifest: List[Dict[str, Any]] = []

    # --- PART 1: ELEVENLABS SFX v2 ---
    el_specs = [
        # Chevron ("stone exaggerated gun cocking")
        (
            "chevron",
            "chevron_el_shotgun_stone",
            "ElevenLabs SFX v2",
            "ElevenLabs A — Heavy Stone Pump-Shotgun Rack & Granite Lock",
            "Exaggerated massive ancient stone pump-action shotgun cocking loudly: sharp gritty heavy stone slab racking back with crisp ka-CHAK followed immediately by a thunderous stone bolt slamming forward into a deep resonant THUNK lock, dry mechanical stone foley, no music",
            1.35,
            0.55,
        ),
        (
            "chevron",
            "chevron_el_rifle_stone",
            "ElevenLabs SFX v2",
            "ElevenLabs B — Oversized Stone & Iron Rifle Bolt Action",
            "Oversized colossal stone and cast-iron rifle bolt action being cocked: two-stage gritty stone-on-stone sliding ka-CLACK then heavy weighty stone bolt slamming locked with deep hollow stone thump, clean studio foley, no synth, no music",
            1.35,
            0.55,
        ),
        # Gate Activation / Kawoosh (Episode reference matched)
        (
            "kawoosh",
            "kawoosh_el_vortex_thunder",
            "ElevenLabs SFX v2",
            "ElevenLabs A — Shimmer Ignition -> Cavernous Energy-Vortex Thunder & Pullback",
            "Massive cinematic sci-fi portal wormhole activation: brief bright electric-air intake flare exploding into a huge deep cavernous thunderous plasma-vortex blast and roaring pressurized energy jet eruption, then rapidly rushing backward into a smooth hollow vacuum suction pullback, no splashing pool, no music",
            3.8,
            0.55,
        ),
        (
            "kawoosh",
            "kawoosh_el_plasma_geyser",
            "ElevenLabs SFX v2",
            "ElevenLabs B — Explosive Sub-Bass Energy Geyser & Vacuum Suck-Back",
            "Colossal ancient sci-fi gate activation kawoosh: crisp rising shimmer whoosh erupting into a booming sub-bass shockwave and sustained roaring fiery-watery plasma geyser column with swirling cosmic air resonance, then sucking swiftly back into calm silence, no music",
            3.8,
            0.55,
        ),
        # SGC Titanium Iris ("sheet metal sliding against sheet metal")
        (
            "iris",
            "iris_el_sheet_metal_a",
            "ElevenLabs SFX v2",
            "ElevenLabs A — Overlapping Titanium Sheet Metal Plates Sliding Shut",
            "Heavy overlapping flat brushed titanium sheet metal plates sliding rapidly against each other to seal a circular blast aperture, broad continuous sheet-metal-on-sheet-metal sliding friction scrape ending in a solid damped steel plate lock thud, NOT scissors, NOT blade snip, no music",
            1.5,
            0.60,
        ),
        (
            "iris",
            "iris_el_sheet_metal_b",
            "ElevenLabs SFX v2",
            "ElevenLabs B — Industrial Steel Blast Shutter Sheet Glide",
            "Large flat industrial steel sheet metal panels sliding smoothly across flat sheet metal in a circular iris mechanism, weighty resonant sheet-metal rubbing glide with low metallic rumble finishing in a firm flat metal latch clunk, no scissors sound, no music",
            1.5,
            0.60,
        ),
        # Matching Iris Open (sheet metal)
        (
            "iris_open_only",
            "iris_open_el_sheet_metal",
            "ElevenLabs SFX v2",
            "ElevenLabs — Sheet Metal Plates Sliding Open",
            "Firm flat metal latch release click followed immediately by heavy overlapping flat titanium sheet metal plates sliding smoothly open against sheet metal, broad resonant sheet-metal friction glide fading cleanly, NOT scissors, no music",
            1.4,
            0.60,
        ),
        # Goa'uld Santa Voice ("JAFFA, KREE!")
        (
            "goauld_voice",
            "santa_jaffa_kree_raw_a",
            "ElevenLabs SFX v2",
            "Goa'uld Santa Raw Take A",
            "Deep booming menacing male alien warlord voice commanding loudly and clearly: Jaffa, Kree! Authoritative theatrical booming bass voice with dramatic power, clean studio recording, no music, no background noise",
            2.2,
            0.60,
        ),
        (
            "goauld_voice",
            "santa_jaffa_kree_raw_b",
            "ElevenLabs SFX v2",
            "Goa'uld Santa Raw Take B",
            "Very deep resonant villainous booming male voice shouting commandingly: JAFFA! KREE! Deep gravelly baritone alien god voice with slight echo, clear pronunciation, no music",
            2.2,
            0.60,
        ),
    ]

    print("=== Generating ElevenLabs SFX v2 options ===")
    for cat, cid, tool, label, text, dur, inf in el_specs:
        dst = OPT_DIR / f"{cid}.mp3"
        print(f"  [EL] {cid} ({dur}s)...")
        m = call_elevenlabs(api_key, text, dur, inf, dst)
        print(f"       done -> {m}")
        if cat in ("chevron", "kawoosh", "iris"):
            manifest.append({
                "category": cat,
                "id": cid,
                "tool": tool,
                "label": label,
                "file": f"options/{cid}.mp3",
                "metrics": m,
            })
        time.sleep(0.35)

    # Apply Goa'uld dual-voice FX to both takes so we can audition raw vs processed
    for tag in ("a", "b"):
        m_fx = make_goauld_voice_fx(
            OPT_DIR / f"santa_jaffa_kree_raw_{tag}.mp3",
            OPT_DIR / f"santa_jaffa_kree_goauld_{tag}.mp3",
        )
        print(f"  [GOAULD-FX] santa_jaffa_kree_goauld_{tag}.mp3 -> {m_fx}")

    # --- PART 2: FREESOUND CC0 + DSP ---
    print("=== Building Freesound CC0 + DSP options ===")
    manifest.extend(build_cc0_dsp_options())

    # Save interim manifest (TangoFlux + ACE-Step will append to it in Part 3)
    (OPT_DIR / "options_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Saved {len(manifest)} interim options to {OPT_DIR / 'options_manifest.json'}")


if __name__ == "__main__":
    main()
