# Stargate SG-1 Project Guidelines

## 3D Material & Geometry Invariant Checks

- **Opaque surface leak assertions:** For every surface that must be optically opaque (such as the active event horizon and opaque kawoosh water column), keep automated headless Firefox pixel assertions in [tests/e2e_firefox.py](tests/e2e_firefox.py) verifying that contrasting background pixels cannot bleed through the rendered surface.
- **Foreground effect sprite & light clearance invariants:** Keep automated unit invariant checks in [tests/sceneInvariants.test.ts](tests/sceneInvariants.test.ts) asserting that foreground glow sprites and accent lights clear their parent mesh bounding faces along the camera-facing axis rather than sitting buried behind or inside opaque geometry.
- **Verification cadence:** Run `npm test`, `npm run build`, and `python3 tests/e2e_firefox.py` after any 3D geometry, shader, or material change.
- **Secondary Chromium Mobile ANGLE smoke gate:** Keep the headless Chromium Mobile (Android + Almost Native Graphics Layer Engine (ANGLE) / SwiftShader, no remote debugging) smoke check in [tests/e2e_firefox.py](tests/e2e_firefox.py) verifying zero console/WebGL errors, hidden fallback error banner, bounded startup mobile audio fetches, and a non-blank 390×844 mobile render alongside the primary Firefox Marionette suite.

## Atonal Foley Spectral Sanity Gates

- **Musical-leak detection for generated sound effects (SFX):** Whenever using music-pretrained diffusion models (such as ACE-Step) to generate non-musical physical sound effects (stone grinding, mechanical slams, rushing water, vacuum collapse), pair direct multimodal auditioning with an automated spectral tonality/harmonicity check (e.g., spectral flatness / tonal peak ratio) in the generation script so musical leaks (chords, beats, synth melodies) are flagged and rejected automatically during generation.

