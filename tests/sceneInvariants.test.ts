import { describe, expect, it } from 'vitest';
import { STARGATE_DEPTH } from '../src/scene/stargate';
import { createEnvironments } from '../src/scene/environments';
import stargateSrc from '../src/scene/stargate.ts?raw';
import vfxSrc from '../src/scene/vfx.ts?raw';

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
});
