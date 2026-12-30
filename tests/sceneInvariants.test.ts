import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STARGATE_DEPTH } from '../src/scene/stargate';
import { IRIS_MAX_FRONT_Z, IRIS_MIN_BACK_Z, IRIS_Z } from '../src/scene/iris';
import {
  computeEasterEggWalkPosition,
  createTaperedCurvedHatGeometry,
  HolidayEasterEggManager,
} from '../src/scene/easterEggs';
import { StargateVfx } from '../src/scene/vfx';
import type { ProceduralTextureSet } from '../src/scene/textures';
import easterEggsSrc from '../src/scene/easterEggs.ts?raw';
import {
  animateGoauldSymbioteInPresent,
  buildGoauldSymbioteRig,
  buildSerpentGuardJaffaRig,
  computeSerpentGuardFormationOffset,
} from '../src/scene/goauldModels';
import { buildShibaInuRig } from '../src/scene/shibaModel';
import { createEnvironments } from '../src/scene/environments';
import stargateSrc from '../src/scene/stargate.ts?raw';
import vfxSrc from '../src/scene/vfx.ts?raw';
import mainSrc from '../src/main.ts?raw';

describe('3D material & geometry invariants', () => {
  // Verifies chevron glow sprites clear the front/back faces of the chevron crystal mesh along Z.
  it('places chevron glow sprites proud of the chevron crystal bounding depth', () => {
    // Crystal extrusion depth is STARGATE_DEPTH + 0.225 centered at z=0 -> half-depth is (STARGATE_DEPTH + 0.225) / 2
    const crystalHalfDepth = (STARGATE_DEPTH + 0.225) * 0.5;
    const m = stargateSrc.match(
      /haloSprite\.position\.set\([^,]+,\s*[^,]+,\s*STARGATE_DEPTH\s*\*\s*0\.5\s*\+\s*([0-9.]+)\)/,
    );
    expect(m).not.toBeNull();
    const spriteZ = STARGATE_DEPTH * 0.5 + Number(m![1]);
    expect(spriteZ).toBeGreaterThan(crystalHalfDepth + 0.03);
  });

  // Verifies the event horizon shader is strictly opaque (transparent: false, depthWrite: true, alpha = 1.0).
  it('enforces strict opacity on the active event horizon material and fragment shader', () => {
    const matBlock = vfxSrc.slice(
      vfxSrc.indexOf('const horizonMat = new THREE.ShaderMaterial({'),
      vfxSrc.indexOf('this.horizonMesh = new THREE.Mesh'),
    );
    expect(matBlock).toContain('transparent: false');
    expect(matBlock).toContain('depthWrite: true');
    expect(matBlock).toContain('gl_FragColor = vec4(col, 1.0);');
  });

  // Verifies hidden VFX meshes are pre-compiled safely via 3-arg renderer.compile(this.group, camera, scene),
  // keeping heavy GLSL3 SDF detached by default so Chrome Mobile GPUs never hit shader-compile watchdogs!
  it('pre-warms hidden VFX shaders safely and isolates heavy SDF + late lights from mobile startup', () => {
    const prewarmBlock = vfxSrc.slice(
      vfxSrc.indexOf('public prewarm('),
      vfxSrc.indexOf('public setIrisBlocking('),
    );
    expect(prewarmBlock).toContain('this.horizonMesh.visible = true');
    expect(prewarmBlock).toContain('this.flashMesh.visible = true');
    expect(prewarmBlock).toContain('this.sprayPoints.visible = true');
    expect(prewarmBlock).toContain('renderer.compile(this.group, camera, scene)');
    expect(prewarmBlock).not.toContain('renderer.compile(scene, camera)');

    // Instantiate StargateVfx with mock textures to verify sdfMesh starts detached and toggles cleanly
    const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1) as unknown as THREE.CanvasTexture;
    const mockTextures: ProceduralTextureSet = {
      naquadahMap: dummyTex,
      naquadahBump: dummyTex,
      stoneMap: dummyTex,
      stoneBump: dummyTex,
      snowBump: dummyTex,
      softParticleMap: dummyTex,
      glowHaloMap: dummyTex,
    };
    const vfx = new StargateVfx(mockTextures, true);
    expect(vfx.group.getObjectByName('KawooshSdfVolume')).toBeUndefined();
    vfx.setKawooshMode('sdf');
    expect(vfx.group.getObjectByName('KawooshSdfVolume')).toBeDefined();
    vfx.setKawooshMode('classic');
    expect(vfx.group.getObjectByName('KawooshSdfVolume')).toBeUndefined();

    // Verify HolidayEasterEggManager pre-attaches ONE shared PointLight at construction and never adds late PointLights
    const pointLightCtorCount = (easterEggsSrc.match(/new THREE\.PointLight\(/g) ?? []).length;
    expect(pointLightCtorCount).toBe(1);
    const noop = () => {};
    const easter = new HolidayEasterEggManager({
      isGateIdle: () => true,
      isGateActive: () => false,
      isSgcBunker: () => false,
      isIrisClosed: () => false,
      openIrisForVisitor: noop,
      triggerIncomingWormhole: noop,
      closeWormhole: noop,
      playCatMeow: noop,
      playGoauldCatMeow: noop,
      playShibaBark: noop,
      playSantaHoHoHo: noop,
      playGoauldJaffaKree: noop,
      playRingTransporter: noop,
      playCodeReceived: noop,
      playIrisThud: noop,
      triggerIrisImpact: noop,
      getCameraPosition: () => new THREE.Vector3(0, 2, 10),
      sampleGroundHeight: () => 0,
    });
    expect(easter.group.getObjectByName('EasterEggSharedAccentLight')).toBeInstanceOf(THREE.PointLight);
    expect(easterEggsSrc).toContain('renderer.compile(this.group, camera, scene)');

    expect(mainSrc).toContain('vfx.prewarm(renderer, scene, camera');
    expect(mainSrc).toContain('audio.preload(isMobile)');
    expect(mainSrc).toContain('if (!isMobile)');
    expect(mainSrc).toContain('easterEggs.prewarm(renderer, scene, camera)');
    // Ensure prewarm is NOT accidentally re-invoked every frame inside animate()
    const animateBody = mainSrc.slice(
      mainSrc.indexOf('const animate ='),
      mainSrc.lastIndexOf('renderer.render(scene, camera);'),
    );
    expect(animateBody).not.toContain('vfx.prewarm(');
  });

  // Verifies the SGC Titanium Iris sits deeply recessed inside the Stargate throat with zero clipping
  // against either the flat Event Horizon (z=0) or the inner glyph ring / front groove bevel.
  it('recesses the SGC Titanium Iris cleanly between the Event Horizon and inner glyph ring', () => {
    const innerGrooveFrontZ = (STARGATE_DEPTH * 0.5) * 0.72; // +0.1944m
    const innerGlyphFrontZ = STARGATE_DEPTH * 0.39; // +0.2106m
    expect(IRIS_Z).toBeGreaterThan(0.03);
    expect(IRIS_MIN_BACK_Z).toBeGreaterThan(0.03); // Clears calm Event Horizon ripples (<= 0.025m)
    expect(IRIS_MAX_FRONT_Z).toBeLessThan(innerGrooveFrontZ - 0.08);
    expect(IRIS_MAX_FRONT_Z).toBeLessThan(innerGlyphFrontZ - 0.10);
  });

  // Verifies character walk-path height evaluators stay >= every platform, dais, and ramp top surface across u in [0, 1].
  it('keeps Easter egg character walk trajectories strictly above platform, dais, and ramp surfaces', () => {
    const envs = createEnvironments();
    const snowEnv = envs.find((e) => e.id === 'snowy-forest')!;
    const bunkerEnv = envs.find((e) => e.id === 'sgc-bunker')!;

    for (const kind of ['cat', 'goauld-cat', 'shiba', 'santa', 'goauld-santa'] as const) {
      for (const exitSide of [-1, 1]) {
        for (let step = 0; step <= 100; step++) {
          const u = step / 100;

          // 1) Off-world circular stone dais (top y = 0.54 for r <= 3.88) & stone threshold (top y = 0.62 for |x|<1.95, z in [-0.85, 1.12])
          const pOff = computeEasterEggWalkPosition(
            u,
            false,
            exitSide,
            (x, z) => snowEnv.sampleGroundHeight(x, z),
            kind,
          );
          const gOff = snowEnv.sampleGroundHeight(pOff.x, pOff.z);
          expect(pOff.y).toBeGreaterThanOrEqual(gOff - 1e-4);
          const rOff = Math.hypot(pOff.x, pOff.z);
          if (Math.abs(pOff.x) < 1.95 && pOff.z >= -0.85 && pOff.z <= 1.12) {
            expect(pOff.y).toBeGreaterThanOrEqual(0.62);
          } else if (rOff <= 3.88) {
            expect(pOff.y).toBeGreaterThanOrEqual(0.54);
          }

          // 2) SGC Bunker threshold deck (top y = 0.70 for z <= 0.95) & sloping steel embarkation ramp (z in [0.95, 5.65])
          const pSgc = computeEasterEggWalkPosition(
            u,
            true,
            exitSide,
            (x, z) => bunkerEnv.sampleGroundHeight(x, z),
            kind,
          );
          const gSgc = bunkerEnv.sampleGroundHeight(pSgc.x, pSgc.z);
          expect(pSgc.y).toBeGreaterThanOrEqual(gSgc - 1e-4);
          if (Math.abs(pSgc.x) < 1.35 && pSgc.z >= -1.2 && pSgc.z <= 5.65) {
            const expectedRampTop =
              pSgc.z <= 0.95 ? 0.695 : 0.70 + (0.04 - 0.70) * Math.min(1, Math.max(0, (pSgc.z - 0.95) / 4.7));
            expect(pSgc.y).toBeGreaterThanOrEqual(expectedRampTop - 0.01);
          }
        }
      }
    }
  });

  // Verifies custom procedurally lofted meshes (e.g. tapered Santa/Cat hat tubes) have outward-facing
  // triangle winding so front faces are never backface-culled into appearing half-transparent!
  it('ensures custom lofted hat meshes have strictly outward-facing triangle winding', () => {
    const pts = [
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.02, 0.17, -0.02),
      new THREE.Vector3(0.09, 0.34, -0.06),
      new THREE.Vector3(0.21, 0.41, -0.13),
      new THREE.Vector3(0.30, 0.33, -0.19),
    ];
    const tubularSegs = 24;
    const radialSegs = 18;
    const geo = createTaperedCurvedHatGeometry(pts, 0.215, 0.032, tubularSegs, radialSegs);
    const curve = new THREE.CatmullRomCurve3(pts);
    const pos = geo.attributes.position;
    const idx = geo.index!;
    let outwardCount = 0;
    const triCount = idx.count / 3;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const centroid = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const normal = new THREE.Vector3();

    for (let t = 0; t < triCount; t++) {
      a.fromBufferAttribute(pos, idx.getX(t * 3));
      b.fromBufferAttribute(pos, idx.getX(t * 3 + 1));
      c.fromBufferAttribute(pos, idx.getX(t * 3 + 2));
      centroid.copy(a).add(b).add(c).multiplyScalar(1 / 3);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      normal.crossVectors(ab, ac).normalize();

      const ringIdx = Math.floor(t / (radialSegs * 2));
      const ringCenter = curve.getPointAt((ringIdx + 0.5) / tubularSegs);
      const outward = centroid.clone().sub(ringCenter).normalize();
      if (normal.dot(outward) > 0) outwardCount++;
    }
    expect(outwardCount).toBe(triCount);
    geo.dispose();
  });

  // Verifies all swappable planetary worlds expose 5 camera presets and keep the gate/DHD sanctuary flat.
  it('registers all four swappable environments with valid presets and flat gate clearings', () => {
    const envs = createEnvironments();
    expect(envs.map((e) => e.id)).toEqual([
      'snowy-forest',
      'abydos-desert',
      'alien-jungle',
      'sgc-bunker',
    ]);
    for (const env of envs) {
      expect(env.cameraPresets.map((p) => p.id)).toEqual(['dhd', 'front', 'side', 'chevron', 'aerial']);
      expect(Math.abs(env.sampleGroundHeight(0, 0))).toBeLessThan(0.05);
      expect(Math.abs(env.sampleGroundHeight(0, 7.65))).toBeLessThan(0.05);
      expect(env.cameraBounds.maxRadius).toBeGreaterThan(10);
    }
  });

  // Verifies Goa'uld Symbiote present emergence/wiggle/retraction and Serpent Guard Jaffa formation clearance.
  it('animates the Goa\'uld symbiote cleanly out of and back into the present and keeps Serpent Guards clear of gate/ramp edges', () => {
    const sym = buildGoauldSymbioteRig();
    const lidPivot = new THREE.Group();

    // Closed before emergence
    animateGoauldSymbioteInPresent(sym, lidPivot, 0, 0);
    expect(sym.root.visible).toBe(false);
    expect(lidPivot.rotation.x).toBe(0);

    // Mid-pause: lid swings cleanly open sideways, symbiote visible & raised, jaws opening, segments wiggling
    animateGoauldSymbioteInPresent(sym, lidPivot, 0.5, 1.25);
    expect(sym.root.visible).toBe(true);
    expect(lidPivot.rotation.z).toBeGreaterThan(1.1);
    expect(sym.root.position.y).toBeGreaterThan(0.05);
    expect(sym.upperJaw.rotation.x).toBeLessThan(-0.1);
    expect(sym.lowerJaw.rotation.x).toBeGreaterThan(0.1);

    // Closed again at end of pause
    animateGoauldSymbioteInPresent(sym, lidPivot, 1.0, 2.5);
    expect(sym.root.visible).toBe(false);
    expect(lidPivot.rotation.z).toBe(0);

    // Serpent Guard Jaffa rig has a fully enclosed armored head core + deep crimson ruby jewel eyes clearing the bezel
    const guard = buildSerpentGuardJaffaRig();
    expect(guard.legs.length).toBe(2);
    expect(guard.eyeMaterials.length).toBe(2);
    const helmetCore = guard.head.getObjectByName('SerpentGuardHelmetCore') as THREE.Mesh | undefined;
    expect(helmetCore).toBeDefined();
    helmetCore!.geometry.computeBoundingBox();
    const coreBox = helmetCore!.geometry.boundingBox!;
    expect(coreBox.max.y - coreBox.min.y).toBeGreaterThanOrEqual(0.35); // Continuously encloses throat through crown
    const leftEye = guard.head.getObjectByName('SerpentGuardEyeLeft');
    const rightEye = guard.head.getObjectByName('SerpentGuardEyeRight');
    expect(leftEye).toBeDefined();
    expect(rightEye).toBeDefined();
    expect(leftEye!.position.z).toBeGreaterThan(0.22);
    expect(rightEye!.position.z).toBeGreaterThan(0.22);
    for (const em of guard.eyeMaterials) {
      // Pure saturated ruby-red linear chromaticity + bounded emissive intensity so ACES Filmic never washes ruby out to orange
      expect(em.color.r).toBeGreaterThan(0.25);
      expect(em.color.g).toBeLessThan(0.02);
      expect(em.emissive.r).toBeGreaterThan(0.45);
      expect(em.emissive.g).toBeLessThan(0.02);
      expect(em.emissiveIntensity).toBeLessThanOrEqual(1.25);
    }

    for (const side of [-1, 1] as const) {
      const emergeOff = computeSerpentGuardFormationOffset(0.05, side, true);
      expect(Math.abs(emergeOff.lateral)).toBeLessThan(0.75); // Clears Stargate inner stone ring at foot height
      const bunkerOff = computeSerpentGuardFormationOffset(0.35, side, true);
      expect(Math.abs(bunkerOff.lateral)).toBeLessThan(1.25); // Stays cleanly on SGC embarkation ramp
    }

    // Shiba Inu rig builds cleanly with 4 legs, head, barking lower jaw, and curled spitz tail
    const shiba = buildShibaInuRig();
    expect(shiba.legs.length).toBe(4);
    expect(shiba.head).toBeDefined();
    expect(shiba.lowerJaw).toBeDefined();
    expect(shiba.tail).toBeDefined();
  });
});
