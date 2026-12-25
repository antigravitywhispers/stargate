# Stargate SG-1 Sound Effects (SFX) Research & Web Audio Implementation Guide

## 1. Detailed Acoustic Profiles & Synthesis Blueprints

### A. DHD Button Press (Glyph Keys 1-38)
- **Character:** Resonant metallic-crystalline chime paired with a soft tactile stone/ceramic bass thump.
- **Pitch Mapping:** Map 38 keys across a consonant Lydian / suspended pentatonic set (~440-880 Hz), outer ring slightly warmer/lower, inner ring brighter/higher.
- **Duration:** 0.50-0.75 s.
- **Layers:**
  1. Tactile thump: sine 140 Hz -> 55 Hz over 40 ms + bandpass noise click (~1.2 kHz, 12 ms).
  2. Fundamental `f0` + fifth (`1.5 * f0`) + octave (`2.0 * f0`).
  3. Struck-glass inharmonic partials at `2.76 * f0` and `4.12 * f0` (~220 ms decay) into cavern reverb.

### B. DHD Central Dome Press (Activation Crystal)
- **Character:** Heavy mechanical depression + deep resonant crystalline power chord + ascending energy surge.
- **Duration:** 0.90-1.40 s.
- **Layers:**
  1. Heavy dome thud: sine 115 Hz -> 38 Hz over 90 ms + low-passed noise punch (350 Hz).
  2. Resonant chord: D3 (146.8 Hz), A3 (220 Hz), D4 (293.7 Hz), A4 (440 Hz) with slight detune + glass overtones.
  3. Sub-power surge: low triangle/sawtooth swept 120 Hz -> 480 Hz over 0.6 s.

### C. Stargate Ring Spinning
- **Character:** Multi-ton stone-and-naquadah grinding rumble + low bearing hum + rhythmic glyph ratchet clacking.
- **Envelope:** 0.35-0.50 s spin-up -> continuous loop -> 0.40-0.55 s hydraulic brake.
- **Layers:**
  1. Grinding rumble: brown/pink noise bandpass at 65-130 Hz and 280-620 Hz, slow 0.8-1.5 Hz LFO.
  2. Mechanical hum: saturated sawtooth/triangle at 52 Hz & 104 Hz.
  3. Glyph ratchet: periodic 900-1800 Hz short impulses (15-25 ms) synced to glyph angular velocity + 160 Hz sub-knock.

### D. Chevron Lock (Chevrons 1-6 vs 7th)
- **Chevrons 1-6 (Encoded, ~0.85-1.05 s):**
  1. Pneumatic hiss (0-180 ms): high-passed noise 2.2-4.5 kHz.
  2. Heavy metallic slam (~220 ms): sine 160 Hz -> 42 Hz (80 ms) + inharmonic metallic clank at 420, 710, 1180, 2350 Hz.
  3. Energy lock chime: 220-330 Hz (~350 ms decay).
- **7th Chevron (Locked, ~1.25-1.60 s):**
  - Deeper sub-bass impact (35-60 Hz, +4 dB), richer chordal lock (110 + 220 + 330 Hz, 600-900 ms tail), rising 0.40 s charged energy thrum bridging into Kawoosh.

### E. Gate Activation / "Kawoosh" (3.6-4.5 s)
1. Pre-ignition intake (0.00-0.35 s): reverse-envelope bandpass 300 -> 1800 Hz + rising sub 40 -> 85 Hz.
2. Deep bass boom (0.35-1.10 s): sine 110 -> 32 Hz (450 ms) through soft tanh saturation + broadband compressed-air burst.
3. Rushing water/jet roar (0.45-2.80 s): stereo pink/white noise swept 220 -> 1400 -> 320 Hz (Q 1.8) + brown noise thunder (260 -> 120 Hz) + 4-9 Hz turbulent LFO modulation.
4. Crystalline shimmer wash & recession (1.60-4.00 s): 2.2-7.5 kHz shimmer + high partials fading into Event Horizon Hum.

### F. Event Horizon Ambient Hum (Seamless Loop)
1. Sub-bass gravity drone: detuned 54 Hz + 54.6 Hz + 108 Hz with 0.3 Hz amplitude LFO.
2. Liquid shimmer bed: stereo pink noise through out-of-phase sweeping bandpass filters (450-1100 Hz & 1200-2400 Hz).
3. Ethereal halo: low-passed 162 Hz + 243 Hz fifth pad.

### G. Gate Shutdown & Dial Abort
- **Shutdown (1.4-2.0 s):** Abrupt hum duck + watery vacuum sweep (2400 -> 180 Hz, Q 4) + descending whir (380 -> 58 Hz) + final sub-thud (130 -> 36 Hz).
- **Dial Abort (1.6-2.3 s):** Descending groan (210 -> 44 Hz, LPF 900 -> 110 Hz) + brief dissonant thrum (98 + 138 Hz) + hollow chevron release clunk.

## 2. Reference Audio & Video Clip URLs
- Internet Archive — *Stargate Worlds* SFX Collection: https://archive.org/details/stargate-worlds-sound-effects
- GitHub — Carter's Addon Pack Resources (`cap_resources`): https://github.com/RafaelDeJongh/cap_resources
- GitHub — Carter's Addon Pack Source (`cap`): https://github.com/RafaelDeJongh/cap
- Internet Archive — *Stargate SG-1* Audio Archive: https://archive.org/details/tvtunes_1094
- Voicy Network — *Stargate SG-1* Soundboard: https://www.voicy.network/soundboards/stargate-sg1
- Myinstants — Stargate Activation Clip: https://www.myinstants.com/instant/stargate-activates-85273/
- YouTube — Stargate Dialing & Activation SFX Reference: https://www.youtube.com/watch?v=hz57nZUp9XY
- GateWorld — Stargate Omnipedia: https://www.gateworld.net
- Freesound (CC0) — *Magic Portal Hum* by Qvantor: https://freesound.org/s/920245/
- Freesound (CC0) — *STEP 0.mp3* by lollosound: https://freesound.org/s/208573/

## 3. Licensing Strategy
Use pure procedural Web Audio API synthesis (with master `DynamicsCompressorNode`, synthesized 2.0 s cavern `ConvolverNode` reverb, reusable noise buffers, and soft `tanh` `WaveShaperNode` saturation) so the app is 100% standalone, offline-ready, copyright-clean, and dynamically synced to animation timing.
