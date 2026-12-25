# How the Stargate SG-1 3D Website Works

A brief technical guide to the frameworks, rendering engine, procedural 3D models, shaders, audio pipeline, and hosting behind `stargate.thomasmanning.dev`.

---

## 1. Tech Stack & Frameworks

The site is deliberately **minimal and framework-free** on the User Interface (UI) side so the browser spends its budget on 60 Frames Per Second (FPS) 3D rendering rather than heavy frontend runtime overhead.

| Layer | Technology | Role |
|---|---|---|
| **3D Rendering Engine** | **Three.js** (`^0.172.0`) over **WebGL2** | Scene graph, Physically Based Rendering (PBR) materials, shadows, raycasting, custom shaders, and camera controls |
| **Language** | **TypeScript** (`^5.7.3`) | Strict static typing across scene geometry, state machine, and audio |
| **UI / Head-Up Display (HUD)** | Plain **HTML5 + CSS3** (zero React/Vue/Svelte) | Lightweight glassmorphic overlays (`index.html`, `src/styles.css`) wired directly via Document Object Model (DOM) listeners in `src/main.ts` |
| **Build & Bundler** | **Vite** (`^6.0.7`) | Fast TypeScript compilation and static bundle splitting (~166 KB gzipped total JavaScript + CSS) |
| **Audio Engine** | Browser-native **Web Audio API** | Low-latency sample decoding, polyphonic playback, pitch variation, and seamless looping (`src/audio/stargateAudio.ts`) |
| **Testing** | **Vitest** (`^2.1.8`) + **Firefox Marionette** (`tests/e2e_firefox.py`) | Automated state-machine unit tests, 3D geometry/shader invariants, and headless browser pixel & click verification |
| **Hosting** | **Cloudflare Pages** | Pure static asset hosting (no backend server required), auto-deployed from GitHub (`antigravitywhispers/stargate`) |

---

## 2. How 3D Models & Textures Are Stored (100% Procedural)

Unlike traditional 3D sites that download large `.glb` or `.gltf` binary model files and megabyte image textures, **every 3D model and surface texture in this app is generated procedurally in TypeScript at startup**:

- **Stargate Ring & Chevrons** (`src/scene/stargate.ts`): Built mathematically from Three.js primitives (`RingGeometry`, `CylinderGeometry`, `ExtrudeGeometry`, `BoxGeometry`) using canonical Milky Way proportions (`6.7 m` outer diameter, `5.03 m` inner aperture, 39 recessed glyph bays, 9 three-part articulated chevrons, and a weathered stone pedestal hiding Chevrons 8 and 9).
- **Dial Home Device (DHD)** (`src/scene/dhd.ts`): Constructed from a fluted pedestal, tilted 32-degree bronze-and-naquadah saucer, 38 individually raycast-clickable beveled glyph keys arranged in two staggered concentric rings, and a central translucent ruby dome.
- **Swappable Planetary Environments** (`src/scene/environments/`): Isolated behind a `SceneEnvironment` interface (`types.ts`) with a live switcher in the top-left HUD so users can jump between four procedural worlds on the fly without interrupting the gate or dialing state:
  - **Snowy Forest** (`snowyForest.ts`): Instanced multi-tier snow-capped pines, frosted boulders, twilight aurora sky dome, and GPU falling snow.
  - **Abydos Desert** (`abydosDesert.ts`): Rolling Saharan sand dunes beneath twin Abydos moons, weathered obelisks, blowing sand motes, and a monumental sandstone **Great Pyramid** with a gleaming golden pyramidion capstone and companion skyline pyramids.
  - **Alien Jungle** (`alienJungle.ts`): Lush instanced tropical canopy trees, giant fern rosettes, mossy ancient ruins, bioluminescent mushrooms, a looming alien gas giant, and drifting fireflies.
  - **Stargate Command (SGC) Bunker** (`sgcBunker.ts` & `src/scene/iris.ts`): Enclosed Cheyenne Mountain Level 28 concrete gateroom featuring rear steel blast doors with hazard striping, a steel gate-mounting clamp and grated embarkation ramp, overhead I-beam trusses, an elevated angled ballistic-glass Control Room with illuminated dialing screens, wormhole-active pulsing warning beacons, and an interactive **20-blade Titanium Iris** (`Close Iris` / `Open Iris`, shortcut `I`) that spirals shut millimeters in front of the Event Horizon and blocks the forward kawoosh plume when sealed.
- **Holiday Incoming-Wormhole Easter Eggs** (`src/scene/easterEggs.ts`): While the gate sits idle, random unscheduled off-world activations occasionally open a wormhole so either a low-poly black cat wearing a Christmas hat or Santa Claus carrying a wrapped present strolls through the Event Horizon and down the ramp/steps as the Stargate shuts down behind them (automatically opening a closed SGC Iris via Iris Deactivation Code).
- **Procedural Canvas Textures & Image-Based Lighting** (`src/scene/textures.ts` & `src/main.ts`): Brushed dark naquadah metal roughness/bump maps, carved stone flagstone tiles, all 39 crisp Milky Way constellation glyphs (drawn from vector coordinates in `src/data/glyphs.ts`), and soft glow sprites are painted onto off-screen `<canvas>` elements at load time. A `THREE.PMREMGenerator` + `RoomEnvironment` supplies prefiltered environment reflections so metallic PBR surfaces catch realistic highlights.

**Why procedural?** Total JavaScript + CSS payload is only ~166 KB gzipped, startup is near-instant, and every proportion (chevron articulation, glyph spacing, DHD key glow) can be animated directly in code.

---

## 3. Custom Shaders: Unified Continuous Kawoosh & Event Horizon

The wormhole opening ("kawoosh") and shimmering Event Horizon ("puddle") live in `src/scene/vfx.ts` and are powered by custom OpenGL Shading Language (GLSL) vertex and fragment shaders:

- **One Single Continuous Mesh:** Instead of bolting a separate 3D vortex cone onto a flat Event Horizon disk, both effects are rendered by **one** high-density polar disk (`96` radial × `76` concentric rings) marked strictly opaque (`transparent: false`, `depthWrite: true`, `alpha = 1.0`) so background geometry can never bleed through.
- **Vertex Deformation & Smooth Normals:** When a wormhole establishes, a `uVortexExtend` uniform smoothly pulls the center of the puddle forward along `+Z` through a `C²`-continuous concave liquid meniscus into a `~5.0 m` churning water column, driven by 3D cartesian Fractal Brownian Motion (FBM) noise (avoiding azimuthal texture seams or pole pinching). Smooth Phong-interpolated normals are computed via cartesian finite differences so the rounded nose dome stays free of triangle facets.
- **Unified Liquid Optics:** Both the erupting column and the calm Event Horizon share the exact same cerulean-and-silver caustic water shader, glossy Blinn-Phong specular highlights, and dynamic `THREE.PointLight` illumination—so the vortex seamlessly flattens back into the settled puddle with an expanding shockwave ripple.

---

## 4. Interaction, State Machine & Camera Controls

- **3D Raycasting (`src/main.ts`):** Pointer moves and clicks cast a ray from the camera through the cursor onto the DHD's 38 key meshes and central ruby dome, highlighting hovered glyphs and queuing clicks cleanly into the dialer.
- **Dialing State Machine (`src/controller/dialController.ts`):** Pure TypeScript finite-state machine (`IDLE → DIALING_SPIN → CHEVRON_LOCK → KAWOOSH → ACTIVE → SHUTDOWN`) that handles alternating clockwise/counter-clockwise inner-ring rotation, Chevron 7 locking animation, preset address auto-dialing, a direct **Kawoosh** preview button (`K`), and wormhole shutdown.
- **Camera System (`src/camera/cameraController.ts`):** Wraps Three.js `OrbitControls` (drag to orbit, scroll to zoom, right-drag to pan, dynamically clamped to each world's terrain elevation and indoor/outdoor bounds) with smooth damped transitions between 5 curated camera presets (`1–5` keys).

---

## 5. Audio Pipeline

The site ships 11 compact Motion Picture Experts Group Layer-3 (MP3) sound clips (`~444 KB` total) in `public/audio/`, loaded into `AudioBuffer` memory by `src/audio/stargateAudio.ts`:

- **Generation & Layering:** Physical foley clips were synthesized with ElevenLabs Sound Effects (SFX) v2 against reference *Stargate SG-1* / *Stargate Worlds* clips (cataloged in `research/references.md`) and layered with Creative Commons Zero (CC0) real stone-grinding and heavy metallic vault-latch recordings (`scripts/fix_dialing_chevron_sfx.py`).
- **Runtime Playback:** The Web Audio API handles seamless looping for the stone ring grind and watery Event Horizon hum, slight playback-rate variation for DHD key presses, and clean gain fades on gate shutdown.

---

## 6. Deployment & Directory Map

Because the entire app compiles into static files (`dist/`), Cloudflare Pages serves it globally from the edge with zero server runtime:

```text
stargate/
├── index.html                  # Canvas mount, HUD markup, and help modal
├── public/audio/               # 11 pre-generated MP3 sound effects + manifest.json
├── src/
│   ├── main.ts                 # Bootstrap, WebGL2 renderer, raycasting, animation loop
│   ├── styles.css              # Glassmorphic HUD & responsive layout
│   ├── data/glyphs.ts          # 39 Milky Way constellation vectors + 7 canonical addresses
│   ├── controller/
│   │   └── dialController.ts   # Finite-state machine for dialing, locking, kawoosh, shutdown
│   ├── scene/
│   │   ├── stargate.ts         # Procedural 3D Stargate, inner glyph ring, 9 chevrons
│   │   ├── dhd.ts              # Procedural 3D DHD with 38 clickable keys + ruby dome
│   │   ├── vfx.ts              # Unified GLSL Event Horizon + Kawoosh liquid shader & spray
│   │   ├── textures.ts         # Off-screen canvas procedural PBR & glyph textures
│   │   └── environments/       # Swappable worlds (snowyForest, abydosDesert, alienJungle, sgcBunker)
│   ├── camera/cameraController.ts # OrbitControls, per-world bounds & 5 damped camera presets
│   └── audio/stargateAudio.ts  # Web Audio API sample engine
├── tests/                      # Vitest unit/invariant tests + headless Firefox E2E suite
├── research/references.md      # Curated visual & audio reference catalog
└── docs/architecture.md        # This document
```
