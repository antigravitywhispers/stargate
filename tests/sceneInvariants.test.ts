import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STARGATE_DEPTH } from '../src/scene/stargate';

describe('3D material & geometry invariants', () => {
  // Verifies chevron glow sprites clear the front/back faces of the chevron crystal mesh along Z.
  it('places chevron glow sprites proud of the chevron crystal bounding depth', () => {
    const src = readFileSync(resolve(__dirname, '../src/scene/stargate.ts'), 'utf-8');
    // Crystal extrusion depth is STARGATE_DEPTH + 0.225 centered at z=0 -> half-depth is (STARGATE_DEPTH + 0.225) / 2
    const crystalHalfDepth = (STARGATE_DEPTH + 0.225) * 0.5;
    // Match haloSprite.position.set(0, -0.02, STARGATE_DEPTH * 0.5 + <offset>)
    const m = src.match(/haloSprite\.position\.set\([^,]+,\s*[^,]+,\s*STARGATE_DEPTH\s*\*\s*0\.5\s*\+\s*([0-9.]+)\)/);
    expect(m).not.toBeNull();
    const spriteZ = STARGATE_DEPTH * 0.5 + Number(m![1]);
    expect(spriteZ).toBeGreaterThan(crystalHalfDepth + 0.03);
  });

  // Verifies the event horizon shader is strictly opaque (transparent: false, depthWrite: true, alpha = 1.0).
  it('enforces strict opacity on the active event horizon material and fragment shader', () => {
    const src = readFileSync(resolve(__dirname, '../src/scene/vfx.ts'), 'utf-8');
    const matBlock = src.slice(
      src.indexOf('const horizonMat = new THREE.ShaderMaterial({'),
      src.indexOf('this.horizonMesh = new THREE.Mesh'),
    );
    expect(matBlock).toContain('transparent: false');
    expect(matBlock).toContain('depthWrite: true');
    expect(matBlock).toContain('gl_FragColor = vec4(col, 1.0);');
  });
});
