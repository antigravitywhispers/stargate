# Stargate SG-1 — Interactive 3D Milky Way Gate & DHD

A standalone, GPU-accelerated 3D Web Graphics Library (WebGL) web application modeling the Milky Way Stargate and Dial Home Device (DHD) from *Stargate SG-1* inside a swappable 3D planetary environment (starting with a snowy alpine forest).

## Features
- **3D Milky Way Stargate (SG-1):** Exact 4:3 outer-to-inner proportions (`6.7 m` outer diameter), double-beveled weathered Naquadah structural ring, 39 sculpted constellation glyph tiles on an independently rotating inner ring, 9 animated three-part chevrons (with mechanical inward clamping on Chevron 7 at 12 o'clock), and a monolithic basalt stone pedestal concealing Chevrons 8 and 9.
- **Clickable 3D Dial Home Device (DHD):** Tilted circular console on a fluted pedestal with 38 individually clickable backlit amber glyph keys (19 inner + 19 staggered outer) and a central glowing ruby activation dome.
- **Real-Time OpenGL Shading Language (GLSL) Effects:**
  - Alternating inner-ring spin and top-chevron mechanical locking animation.
  - Multi-phase unstable vortex ("kawoosh") with ignition flash, billowing dual-layer plasma-water jet, radial spray particles, and dynamic cyan-blue scene lighting.
  - Shimmering liquid-mercury event horizon ("puddle") with radial + organic interference ripples, center specular highlights, parallax caustics, and radial inward shutdown collapse.
- **Procedural Web Audio API Sound Engine:** Synthesizes all sound effects standalone with zero external audio assets (pitched crystalline DHD chimes, central dome chord, stone-and-metal ring grind + glyph ratchets, hydraulic chevron lock, thunderous watery kawoosh, event horizon ambient hum, shutdown, and dial abort).
- **Movable Camera:** Seamless Orbit/Pan/Zoom (mouse/touch), free `W`/`A`/`S`/`D` + `Q`/`E` movement, and 5 quick camera viewpoints (`1`–`5`).
- **Swappable Environment Architecture:** Environments implement the `SceneEnvironment` interface in [src/scene/environments/types.ts](src/scene/environments/types.ts), starting with [SnowyForestEnvironment](src/scene/environments/snowyForest.ts).

## Development & Verification

```bash
npm install
npm run dev        # Local Vite dev server
npm test           # Run Vitest unit & invariant tests (17 tests)
npm run build      # Strict TypeScript check + production Vite bundle (dist/)
python3 tests/e2e_firefox.py  # Headless Firefox Marionette E2E & multi-viewport visual tests
```

## Research Notes
Reference specifications, timings, glyph catalogs, and media URLs gathered before implementation are archived under `research/`:
- `research/stargate-geometry.md`
- `research/dhd-design.md`
- `research/vfx-shaders.md`
- `research/audio-sfx.md`
