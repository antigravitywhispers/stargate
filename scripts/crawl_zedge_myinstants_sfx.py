#!/usr/bin/env python3
"""Crawls Zedge (`notification-sounds` + `ringtones`) and MyInstants for Stargate SG-1 sound
effects matching chevron locking, gate activation / kawoosh, gate closing, incoming wormhole,
and SGC iris (up to 10 matches per category), downloads and deduplicates them cleanly into
`public/audio/options/crawled/`, and merges them into `public/audio/options/options_manifest.json`.
"""

from __future__ import annotations

import glob
import hashlib
import html as htmllib
import json
import re
import shutil
import subprocess
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

REPO_ROOT = Path("/home/agente/antigravity/stargate")
OPT_DIR = REPO_ROOT / "public" / "audio" / "options"
CRAWL_DIR = OPT_DIR / "crawled"
MANIFEST_PATH = OPT_DIR / "options_manifest.json"

UA = "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0"
MAX_PER_CATEGORY = 10


def find_ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    hits = glob.glob("/home/agente/tools/TangoFlux/.venv/lib/python*/site-packages/imageio_ffmpeg/binaries/ffmpeg-*")
    if hits:
        return hits[0]
    raise RuntimeError("ffmpeg binary not found")


FFMPEG = find_ffmpeg()


def fetch_text(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.read().decode("utf-8", "ignore")


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": "https://www.zedge.net/"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return resp.read()


def probe_duration_s(path: Path) -> Optional[float]:
    proc = subprocess.run(
        [FFMPEG, "-i", str(path)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", proc.stderr)
    if not m:
        return None
    h, mn, sec = int(m.group(1)), int(m.group(2)), float(m.group(3))
    return round(h * 3600 + mn * 60 + sec, 2)


def parse_zedge_items(html_text: str) -> List[Dict[str, Any]]:
    unesc = html_text.replace('\\"', '"')
    idx = unesc.find('"items":[{"id":')
    if idx == -1:
        return []
    start = unesc.find("[", idx)
    depth, in_str, esc, end = 0, False, False, start
    for i in range(start, len(unesc)):
        ch = unesc[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
        else:
            if ch == '"':
                in_str = True
            elif ch == "[":
                depth += 1
            elif ch == "]":
                depth -= 1
                if depth == 0:
                    end = i + 1
                    break
    return json.loads(unesc[start:end])


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return s[:42] or "clip"


def classify_item(title: str, query_hint: str, source: str) -> Optional[str]:
    """Classifies a Stargate audio clip into one of our target audition categories."""
    t = title.lower()
    # Filter out unrelated hits (e.g. non-Stargate shutdowns, character quotes, weapons, teleporters)
    noise_terms = [
        "windows", "nokia", "samsung", "ubuntu", "xp ", "blobic", "shaw", "master offline",
        "zat", "staff weapon", "plasma beam", "asgard", "teleport", "beam down", "beam up",
        "todd", "naturally", "oneill", "jack", "indeed", "hail anubis", "confident",
        "whatcha", "what do you think", "goauld comms", "dart sound", "shield", "ftl",
        "ubisoft", "tobuscus", "cagua", "ring transporter", "rings",
    ]
    if any(n in t for n in noise_terms):
        return None

    # Must clearly relate to Stargate gate operations (or come from a Stargate query with gate keywords)
    gate_terms = [
        "stargate", "chevron", "kawoosh", "kawooosh", "wormhole", "worm hole",
        "offworld", "off world", "gate", "iris", "dial", "sg1", "sg-1", "sgu", "sga",
    ]
    if not any(g in t for g in gate_terms):
        return None

    # 1. Iris
    if "iris" in t:
        return "iris"

    # 2. Gate Closing / Shutdown / Deactivation
    if any(k in t for k in ["close", "closing", "deactivat", "shutdown", "shut down", "cancel", "disengag"]):
        return "gate_close"

    # 3. Incoming Wormhole / Off-World Activation / Unscheduled Activation / Gate Alarm
    if any(k in t for k in ["incoming", "incom", "offworld", "off world", "unauthor", "alarm"]):
        return "incoming"

    # 4. Chevron Locking (and dialing)
    if any(k in t for k in ["chevron", "lock", "dial"]):
        return "chevron"

    # 5. Gate Activation / Kawoosh / Gate Opening
    if any(k in t for k in ["kawoosh", "kawooosh", "activat", "open", "whoosh", "vortex", "wormhole", "worm hole"]):
        return "kawoosh"

    # Generic "Stargate" / "Stargate Sg1 Sms" / "Gate 1" clips often are gate activation/chevron clips
    if t.strip() in ("stargate", "stargate sg1 sms", "gate 1", "stargate sg1"):
        return "kawoosh"

    return None


def main() -> None:
    CRAWL_DIR.mkdir(parents=True, exist_ok=True)
    candidates: List[Dict[str, Any]] = []
    seen_urls: set[str] = set()

    # --- 1. CRAWL ZEDGE (notification-sounds + ringtones) ---
    z_queries = [
        ("notification-sounds", "stargate"),
        ("notification-sounds", "stargate chevron"),
        ("notification-sounds", "stargate kawoosh"),
        ("notification-sounds", "stargate wormhole"),
        ("notification-sounds", "stargate close"),
        ("notification-sounds", "stargate closing"),
        ("notification-sounds", "stargate open"),
        ("notification-sounds", "stargate activation"),
        ("notification-sounds", "stargate incoming"),
        ("notification-sounds", "stargate iris"),
        ("notification-sounds", "stargate dial"),
        ("notification-sounds", "stargate sg1"),
        ("ringtones", "stargate chevron"),
        ("ringtones", "stargate kawoosh"),
        ("ringtones", "stargate close"),
        ("ringtones", "stargate incoming"),
        ("ringtones", "stargate activation"),
    ]
    print("=== Crawling Zedge ===")
    for section, q in z_queries:
        url = f"https://www.zedge.net/{section}?keyword={urllib.parse.quote(q)}"
        try:
            items = parse_zedge_items(fetch_text(url))
        except Exception as e:
            print(f"  [WARN] Zedge {section} {q!r}: {e}")
            continue
        for it in items:
            aurl = (it.get("meta") or {}).get("audioUrl")
            title = (it.get("title") or "").strip()
            uid = it.get("id", "")
            if not aurl or aurl in seen_urls:
                continue
            cat = classify_item(title, q, "Zedge")
            if not cat:
                continue
            seen_urls.add(aurl)
            candidates.append({
                "category": cat,
                "source": "Zedge",
                "uid": uid[:8],
                "title": title,
                "audioUrl": aurl,
                "pageUrl": f"https://www.zedge.net/{section}/{uid}",
            })

    # --- 2. CRAWL MYINSTANTS ---
    mi_queries = ["stargate", "kawoosh", "stargate+chevron", "stargate+close", "stargate+iris", "stargate+wormhole"]
    print("=== Crawling MyInstants ===")
    for q in mi_queries:
        url = f"https://www.myinstants.com/en/search/?name={q}"
        try:
            h = fetch_text(url)
        except Exception as e:
            print(f"  [WARN] MyInstants {q!r}: {e}")
            continue
        cards = re.findall(
            r"play\('(/media/sounds/[^']+\.mp3)'[^>]+>.*?<a[^>]+class=\"instant-link[^\"]*\"[^>]*>([^<]+)</a>",
            h,
            re.S,
        )
        for mp3, raw_title in cards:
            aurl = "https://www.myinstants.com" + mp3
            if aurl in seen_urls:
                continue
            title = htmllib.unescape(raw_title).strip()
            cat = classify_item(title, q, "MyInstants")
            if not cat:
                continue
            seen_urls.add(aurl)
            candidates.append({
                "category": cat,
                "source": "MyInstants",
                "uid": slugify(Path(mp3).stem)[:16],
                "title": title,
                "audioUrl": aurl,
                "pageUrl": url,
            })

    # Sort so MyInstants + Zedge are cleanly interleaved and capped at MAX_PER_CATEGORY per category
    by_cat: Dict[str, List[Dict[str, Any]]] = {}
    for c in candidates:
        by_cat.setdefault(c["category"], []).append(c)

    print("\n=== Downloading & Deduplicating Matched Clips ===")
    seen_hashes: set[str] = set()
    added: List[Dict[str, Any]] = []

    for cat in ("chevron", "kawoosh", "gate_close", "incoming", "iris"):
        pool = by_cat.get(cat, [])
        # Put MyInstants explicit matches first alongside top Zedge matches
        pool.sort(key=lambda x: (0 if x["source"] == "MyInstants" else 1, x["title"].lower()))
        kept = 0
        for item in pool:
            if kept >= MAX_PER_CATEGORY:
                break
            src_tag = "mi" if item["source"] == "MyInstants" else "zedge"
            cid = f"{cat}_{src_tag}_{slugify(item['title'])}_{item['uid'][:6]}"
            dst = CRAWL_DIR / f"{cid}.mp3"
            try:
                raw = fetch_bytes(item["audioUrl"])
            except Exception as e:
                print(f"  [SKIP] download failed {cid}: {e}")
                continue
            if len(raw) < 1500:
                print(f"  [SKIP] too small ({len(raw)} B): {cid}")
                continue
            digest = hashlib.sha256(raw).hexdigest()
            if digest in seen_hashes:
                print(f"  [SKIP] duplicate audio bytes: {item['title']} ({item['source']})")
                continue
            dst.write_bytes(raw)
            dur = probe_duration_s(dst)
            if dur is None or dur < 0.15 or dur > 45.0:
                print(f"  [SKIP] invalid/too-long duration ({dur}s): {cid}")
                dst.unlink(missing_ok=True)
                continue
            seen_hashes.add(digest)
            kept += 1
            print(f"  [OK] [{cat:10s}] {item['source']:10s} | {item['title']:34s} | {dur:5.2f}s | {len(raw)//1024} KB -> {dst.name}")
            added.append({
                "category": cat,
                "id": cid,
                "tool": item["source"],
                "label": f"{item['source']} — {item['title']}",
                "file": f"options/crawled/{dst.name}",
                "sourceUrl": item["pageUrl"],
                "metrics": {
                    "duration_s": dur,
                    "size_kb": round(len(raw) / 1024.0, 1),
                },
            })

    # Merge cleanly into options_manifest.json (preserving all generated ElevenLabs/TangoFlux/ACE-Step/CC0 clips!)
    existing: List[Dict[str, Any]] = []
    if MANIFEST_PATH.exists():
        existing = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    # Remove any older crawled entries before appending fresh crawl
    base = [e for e in existing if not str(e.get("file", "")).startswith("options/crawled/")]
    merged = base + added
    MANIFEST_PATH.write_text(json.dumps(merged, indent=2), encoding="utf-8")
    print(f"\nSaved {len(added)} crawled clips ({len(merged)} total options in {MANIFEST_PATH})")


if __name__ == "__main__":
    main()
