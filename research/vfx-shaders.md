# Stargate SG-1 Visual Effects (VFX) Technical Research for Real-Time WebGL / GLSL

## 1. Ring Spin & Chevron Lock Animation

### Geometry & Layout
- Outer diameter: `6.7 m`, inner aperture diameter: `~4.6-4.8 m`, ring thickness: `~0.95 m`.
- Inner rotating glyph ring: **39 glyphs** evenly spaced at `360 / 39 = 9.2308 deg`.
- Outer ring: **9 chevrons** evenly spaced at `40 deg`, with master mechanical locking chevron (**Chevron 7**) centered at **12 o'clock (`0 deg`)**.
- Standard 7-symbol encoding order:
  - Chevrons 1, 2, 3: right side (`+40 deg`, `+80 deg`, `+120 deg`)
  - Bottom two chevrons (`+160 deg`, `-160 deg`): skipped in 7-symbol dials (buried/pedestal)
  - Chevrons 4, 5, 6: left side (`-120 deg`, `-80 deg`, `-40 deg`)
  - Chevron 7 (Point of Origin): `0 deg` (12 o'clock)

### Rotation Physics & Timing
- Alternating clockwise / counterclockwise rotation between consecutive symbols.
- Interactive speed: `40-55 deg/s`, minimum travel `~60-140 deg` per glyph (`~1.8-3.2 s`).
- Acceleration: `0.35-0.50 s` ease-in; Brake: `0.40-0.55 s` ease-out with subtle damped settle.

### Top-Chevron Mechanical Locking Sequence
Only the 12 o'clock chevron performs the physical inward clamp slide; encoded destination chevrons (`1..6`) illuminate persistently.
- **Chevrons 1-6 (`~1.05-1.35 s`):**
  1. `0.00-0.18 s`: Ring stationary; pneumatic hiss.
  2. `0.18-0.38 s`: Top locking head slides radially inward (`~0.14-0.18 m`) with hard stop slam.
  3. `0.38-0.68 s`: Top chevron crystal & rails surge orange-amber (`#ff6a00` -> `#ffb84d`); target chevron `1..6` latches ON.
  4. `0.68-0.98 s`: Top locking head retracts; top light fades to `0.0`.
  5. `0.98-1.15 s`: Beat before next spin.
- **Chevron 7 (`~1.35-1.60 s`):**
  1. `0.18-0.42 s`: Heavier slam into locked position.
  2. `0.42-1.00 s`: Top chevron ignites brighter (`#ff7b00` -> `#ffd27d`) and stays clamped down for the entire wormhole duration.
  3. `1.00-1.45 s`: All 7 chevrons pulse `+20-30%` emissive before Kawoosh ignition flash.

## 2. The "Kawoosh" (Unstable Vortex) Animation (`~3.3-3.8 s`)

- **Phase 1 — Ignition & Implosion Flash (`0.00-0.35 s`):** Converging cyan sparks + intense radial white-cyan flash across aperture.
- **Phase 2 — Violent Eruptive Jet (`0.35-1.25 s`):** Plume rockets along `+Z` to `~3.8-4.5 m` into a turbulent bell/mushroom-like front cap with rolling frothy folds and radial spray droplets. Dynamic cyan-blue `PointLight` floods gate and snowy forest.
- **Phase 3 — Apex Churn & Brief Hold (`1.25-1.75 s`):** Forward velocity stalls; mushroom crest curls slightly backward and boils with high-frequency turbulence.
- **Phase 4 — Rapid Suction / Retraction (`1.75-2.65 s`):** Entire 3D volume snaps rapidly back along `-Z` into the gate plane; spray particles pull back into aperture.
- **Phase 5 — Horizon Impact & Settlement (`2.65-3.50 s`):** Shockwave concentric ripple sweeps across newly formed flat event horizon disk and damps smoothly into idle puddle.
- **Palette:** White-hot core `#ffffff` / `#d8f8ff`, electric cyan `#66d9ff` / `#24b6ff`, cobalt `#0a4cff` / `#0d38b8`, deep trough `#041559`.
- **Implementation:** Dual-layer parametric closed dome mesh (inner dense cobalt-cyan shell + inflated frothy additive outer shell with 3D FBM displacement + Fresnel + cellular plasma veins) + `150-300` spray particles + dynamic moving `PointLight`.

## 3. Active Event Horizon ("Puddle")
- Multi-layered heightfield: concentric radial waves + 2-3 domain-warped organic noise layers + subtle Z vertex displacement (`+/-0.04-0.08 m`).
- Mercury reflectivity + center blowout trick (`centerBoost = mix(0.45, 1.45, 1.0 - smoothstep(0.0, 0.78, r))`) with crisp specular highlights (`pow(dot(N, H), 80..180)`).
- Fake subsurface parallax caustics offset by `viewDir.xy * 0.08`.
- Fresnel rim glow + double-sided rendering + gently shimmering cyan `PointLight` spilling onto gate ring and snow.

## 4. Shutdown & Failed Dial
- **Normal Shutdown (`~1.4-1.8 s`):** `0.00-0.45 s` inward ripple reversal -> `0.45-1.05 s` radial contraction `1.0 -> 0.04` with bright cyan leading rim -> `1.05-1.25 s` central white-cyan star flash -> `1.20-1.75 s` cyan light fades, 7 chevrons dim, 7th chevron retracts.
- **Aborted / Failed Dial (`~1.5-2.2 s`):** Ring brakes, top chevron retracts, all lit chevrons smoothly fade out with no vortex.

## 5. Reference Media URLs
- Event Horizon GIF: https://stargate.fandom.com/wiki/File:Event_horizon.gif
- Event Horizon Still: https://stargate.fandom.com/wiki/File:Event_horizon_3.jpg
- Chevron Lock GIF: https://stargate.fandom.com/wiki/File:Chevron.gif
- Chevron 7 Close-Up: https://stargate.fandom.com/wiki/File:Chevron7.1.jpg
- Unstable Vortex / Kawoosh Gallery: https://stargate.fandom.com/wiki/Unstable_vortex
- Stargate Diagrams: https://commons.wikimedia.org/wiki/File:Stargate-Legende.png , https://commons.wikimedia.org/wiki/File:Stargate.svg
- GVFX 120 FPS Water Tank Breakdown: https://www.thecompanion.app/john-gajdecki-stargate-vfx/
- 1994 Film VFX Breakdown: https://beforesandafters.com/2019/11/01/stargate-stories/
- David Gian-Cursio SG-1 Technical Timing Reference: https://www.gian-cursio.net/stargate/ , https://www.gian-cursio.net/2021/03/tech-the-tech-how-to-dial-a-stargate/
- Dialing & Activation Video Reference: https://www.youtube.com/watch?v=hz57nZUp9XY
