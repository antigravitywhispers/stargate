#!/usr/bin/env python3
"""Generates all 11 Stargate SG-1 sound effects via the ElevenLabs Sound Effects v2 API
(`POST https://api.elevenlabs.io/v1/sound-generation`), reading `ELEVENLABS_API_KEY` from `.env`.

Saves clean MP3 clips into `research/references/elevenlabs_sfx/` for direct auditioning and
comparison against TangoFlux + Freesound CC0 renders.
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

REPO_ROOT = Path("/home/agente/antigravity/stargate")
ENV_PATH = REPO_ROOT / ".env"
OUT_DIR = REPO_ROOT / "research" / "references" / "elevenlabs_sfx"


def load_api_key() -> str:
    if os.environ.get("ELEVENLABS_API_KEY"):
        return os.environ["ELEVENLABS_API_KEY"].strip()
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("ELEVENLABS_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("ELEVENLABS_API_KEY not found in environment or .env")


SFX_SPECS: List[Dict[str, Any]] = [
    {
        "id": "dhd_press_1",
        "text": "Single short futuristic ancient alien stone-glass console button press, crisp warm crystalline resonant chime with soft tactile click, clean dry studio sound effect",
        "duration_seconds": 0.8,
        "prompt_influence": 0.45,
        "loop": False,
    },
    {
        "id": "dhd_press_2",
        "text": "Single short futuristic ancient alien keypad button press, warm hollow crystal harmonic chime slightly higher pitch with crisp button click, clean studio sound effect",
        "duration_seconds": 0.8,
        "prompt_influence": 0.45,
        "loop": False,
    },
    {
        "id": "dhd_press_3",
        "text": "Single short glowing amber crystal sci-fi dial panel key press, crisp resonant alien bell-glass tone slightly lower pitch with tactile thump, clean studio sound effect",
        "duration_seconds": 0.8,
        "prompt_influence": 0.45,
        "loop": False,
    },
    {
        "id": "dhd_dome",
        "text": "Heavy glowing red crystal dome activation button pressed down firmly on an ancient alien console, deep tactile thud with authoritative warm resonant sci-fi power engage chord",
        "duration_seconds": 1.3,
        "prompt_influence": 0.45,
        "loop": False,
    },
    {
        "id": "gate_spin",
        "text": "Massive multi-ton ancient stone and heavy metal ring grinding and rotating steadily on industrial bearings, deep heavy stone-on-metal rumble with subtle rhythmic mechanical track clacking, continuous steady texture",
        "duration_seconds": 6.5,
        "prompt_influence": 0.45,
        "loop": True,
    },
    {
        "id": "chevron_encode",
        "text": "Brief sharp pneumatic compressed air hiss followed immediately by a heavy industrial hydraulic steel vault latch slamming shut with metallic clunk-ka-chunk and brief warm sci-fi lock chime",
        "duration_seconds": 1.4,
        "prompt_influence": 0.5,
        "loop": False,
    },
    {
        "id": "chevron_lock",
        "text": "Brief pneumatic air release hiss followed by a massive heavy industrial steel vault clamp slamming hard into final lock with deep sub-bass metallic thud, resonant steel clank, and brief rising sci-fi power charge hum",
        "duration_seconds": 1.9,
        "prompt_influence": 0.5,
        "loop": False,
    },
    {
        "id": "kawoosh",
        "text": "Iconic sci-fi portal wormhole activation: brief sharp energy intake zap exploding into a massive deep sub-bass boom and huge roaring pressurized underwater jet cannon waterfall vortex whoosh, then rapidly sucking back with foaming liquid splash",
        "duration_seconds": 4.4,
        "prompt_influence": 0.5,
        "loop": False,
    },
    {
        "id": "event_horizon_loop",
        "text": "Continuous steady sci-fi liquid mercury energy wormhole portal ambient hum, gentle shimmering watery resonance with warm deep low-frequency gravity throb and subtle ethereal shimmer",
        "duration_seconds": 6.0,
        "prompt_influence": 0.45,
        "loop": True,
    },
    {
        "id": "gate_close",
        "text": "Sci-fi liquid energy wormhole portal shutting down, rushing watery vacuum suction collapse with descending energy power whir ending abruptly in a heavy resonant deep bass thump into silence",
        "duration_seconds": 2.4,
        "prompt_influence": 0.5,
        "loop": False,
    },
    {
        "id": "dial_fail",
        "text": "Heavy ancient sci-fi gate machine aborting and powering down, deep descending turbine power-down groan with hollow metallic latch disengagement clunk fading to silence",
        "duration_seconds": 2.1,
        "prompt_influence": 0.45,
        "loop": False,
    },
]


def main() -> None:
    api_key = load_api_key()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    endpoint = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128"

    manifest: Dict[str, Any] = {
        "model": "ElevenLabs Sound Effects v2 (eleven_text_to_sound_v2)",
        "format": "mp3",
        "clips": {},
    }

    for idx, spec in enumerate(SFX_SPECS, 1):
        cid = spec["id"]
        payload = {
            "text": spec["text"],
            "duration_seconds": spec["duration_seconds"],
            "prompt_influence": spec["prompt_influence"],
            "model_id": "eleven_text_to_sound_v2",
            "loop": spec["loop"],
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
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                audio_bytes = resp.read()
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", "ignore")
            print(f"[ERR] {cid}: HTTP {e.code} -> {err_body}", file=sys.stderr)
            raise

        out_path = OUT_DIR / f"{cid}.mp3"
        out_path.write_bytes(audio_bytes)
        kb = len(audio_bytes) / 1024.0
        manifest["clips"][cid] = {
            "file": out_path.name,
            "durationSec": spec["duration_seconds"],
            "sizeKB": round(kb, 1),
            "loop": spec["loop"],
            "source": "ElevenLabs SFX v2",
        }
        print(f"[{idx}/{len(SFX_SPECS)}] Saved {out_path.name:22s} ({kb:5.1f} KB) in {time.time() - t0:.1f}s")

    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print("[DONE] All 11 ElevenLabs SFX v2 clips generated!")


if __name__ == "__main__":
    main()
