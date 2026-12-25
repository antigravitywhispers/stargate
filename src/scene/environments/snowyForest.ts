import * as THREE from 'three';
import type { ProceduralTextureSet } from '../textures';
import type {
  CameraPreset,
  EnvironmentCameraBounds,
  EnvironmentPlacement,
  SceneEnvironment,
} from './types';
import { disposeEnvironmentRoot, mulberry32 } from './utils';

/** Smooth deterministic terrain elevation function with a flat clearing around Gate & DHD */
export function sampleSnowTerrainHeight(x: number, z: number): number {
  const distGate = Math.hypot(x, z);
  const distDhd = Math.hypot(x, z - 7.65);
  const clearDist = Math.min(distGate, distDhd);

  // Flat clearing within r < 7.5m, smooth blend outward
  const flatMask = THREE.MathUtils.smoothstep(clearDist, 6.2, 16.5);

  const rolling =
    Math.sin(x * 0.085) * Math.cos(z * 0.075) * 1.45 +
    Math.sin(x * 0.19 + z * 0.14) * 0.45 +
    Math.cos(x * 0.04 - z * 0.05) * 1.9;

  // Distant valley rise around perimeter (r > 32m)
  const radialDist = Math.hypot(x, z);
  const bowlRise = THREE.MathUtils.smoothstep(radialDist, 26, 78) * 11.5;

  return (rolling + bowlRise) * flatMask;
}

/**
 * 3D Modeled Snowy Alpine Forest Environment (Off-World Planet).
 * Features rolling snow terrain, distant mountain ridge silhouettes, instanced multi-tier
 * snow-laden pine trees, frosted boulders, twilight aurora sky dome, and GPU falling snow.
 */
export class SnowyForestEnvironment implements SceneEnvironment {
  public readonly id = 'snowy-forest';
  public readonly name = 'Snowy Forest';
  public readonly description = 'Alpine winter forest clearing beneath a crisp twilight sky.';

  public readonly placement: EnvironmentPlacement = {
    gatePosition: [0, 0, 0],
    gateRotationY: 0,
    dhdPosition: [0.0, 0, 7.65],
    dhdRotationY: 0,
  };

  public readonly cameraBounds: EnvironmentCameraBounds = {
    maxRadius: 42,
    maxY: 26,
  };

  public sampleGroundHeight(x: number, z: number): number {
    return sampleSnowTerrainHeight(x, z);
  }

  public readonly cameraPresets: readonly CameraPreset[] = [
    {
      id: 'dhd',
      label: '1 · DHD',
      position: [0.0, 2.42, 11.15],
      target: [0.0, 1.82, 4.0],
    },
    {
      id: 'front',
      label: '2 · Front',
      position: [-3.8, 3.25, 13.2],
      target: [0.0, 2.85, 0.8],
    },
    {
      id: 'side',
      label: '3 · Vortex Side',
      position: [8.4, 3.1, 4.9],
      target: [0.0, 2.95, 1.4],
    },
    {
      id: 'chevron',
      label: '4 · Chevron 7',
      position: [0.0, 6.15, 3.85],
      target: [0.0, 5.95, 0.0],
    },
    {
      id: 'aerial',
      label: '5 · Forest',
      position: [-14.5, 11.2, 18.5],
      target: [0.0, 2.4, 2.6],
    },
  ];

  private readonly root = new THREE.Group();
  private snowUniforms: { uTime: { value: number } } | null = null;
  private skyUniforms: { uTime: { value: number }; uGateGlow: { value: number } } | null = null;
  private moonLight: THREE.DirectionalLight | null = null;
  private prevFog: THREE.Fog | THREE.FogExp2 | null = null;
  private prevBg: THREE.Color | THREE.Texture | null = null;

  public mount(scene: THREE.Scene, textures: ProceduralTextureSet): void {
    this.root.name = 'SnowyForestEnvironment';
    this.prevFog = scene.fog;
    this.prevBg = scene.background;

    scene.background = new THREE.Color(0x0b1628);
    scene.fog = new THREE.FogExp2(0x102036, 0.0155);

    this.buildLighting();
    this.buildSkyDome();
    this.buildTerrainAndMountains(textures);
    this.buildInstancedPineForest(textures);
    this.buildBouldersAndLogs(textures);
    this.buildFallingSnow(textures);

    scene.add(this.root);
  }

  private buildLighting(): void {
    // Cool crisp alpine twilight hemisphere light + bright snow ground bounce
    const hemi = new THREE.HemisphereLight(0xa3cbf5, 0x5c7592, 1.38);
    this.root.add(hemi);

    // Low silvery-blue winter moonlight casting clean dramatic shadows across the snow & gate
    const moon = new THREE.DirectionalLight(0xd9ecff, 2.15);
    moon.position.set(-14, 22, 18);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    moon.shadow.camera.near = 2;
    moon.shadow.camera.far = 75;
    const d = 18;
    moon.shadow.camera.left = -d;
    moon.shadow.camera.right = d;
    moon.shadow.camera.top = d;
    moon.shadow.camera.bottom = -d;
    moon.shadow.bias = -0.0005;
    this.moonLight = moon;
    this.root.add(moon);

    // Subtle cool front-right snow-albedo bounce light so Stargate carvings & DHD console stay legible
    const frontBounce = new THREE.DirectionalLight(0x9bc4ec, 0.82);
    frontBounce.position.set(12, 8, 16);
    this.root.add(frontBounce);

    // Cool rim fill from behind the gate to separate silhouette against dark evergreens
    const rim = new THREE.DirectionalLight(0x6da2da, 0.65);
    rim.position.set(14, 11, -18);
    this.root.add(rim);
  }

  private buildSkyDome(): void {
    this.skyUniforms = {
      uTime: { value: 0 },
      uGateGlow: { value: 0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uGateGlow;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);

          // Crisp winter twilight gradient: frosty mist horizon -> deep indigo zenith
          vec3 horizonCol = vec3(0.11, 0.19, 0.31);
          vec3 midCol = vec3(0.05, 0.10, 0.21);
          vec3 zenithCol = vec3(0.02, 0.04, 0.10);
          vec3 col = mix(horizonCol, midCol, smoothstep(0.0, 0.28, h));
          col = mix(col, zenithCol, smoothstep(0.25, 0.85, h));

          // Subtle northern aurora ribbon high in the winter sky
          float az = atan(dir.x, dir.z);
          float wave = sin(az * 3.0 + uTime * 0.12) * 0.08 + sin(az * 7.0 - uTime * 0.07) * 0.03;
          float band = exp(-pow((h - (0.34 + wave)) * 10.0, 2.0));
          float shimmer = 0.55 + 0.45 * sin(az * 11.0 + uTime * 0.25);
          col += vec3(0.05, 0.26, 0.30) * band * shimmer * 0.36;

          // Subtle twilight moon glow in upper-left sky
          vec3 moonDir = normalize(vec3(-0.55, 0.62, 0.50));
          float moonDot = max(dot(dir, moonDir), 0.0);
          col += vec3(0.65, 0.80, 1.0) * pow(moonDot, 18.0) * 0.22;
          col += vec3(0.95, 0.98, 1.0) * smoothstep(0.9985, 0.9996, moonDot) * 1.1;

          // Crisp pinpoint high-altitude stars (radial distance within jittered grid cell)
          if (h > 0.10) {
            vec2 grid = vec2(az * 72.0, asin(h) * 144.0);
            vec2 cell = floor(grid);
            vec2 f = fract(grid);
            float s = hash(cell);
            if (s > 0.968) {
              vec2 center = vec2(0.25 + 0.5 * hash(cell + 11.7), 0.25 + 0.5 * hash(cell + 37.3));
              float d = length(f - center);
              float star = smoothstep(0.11, 0.015, d);
              float twinkle = 0.65 + 0.35 * sin(uTime * 2.2 + s * 600.0);
              col += vec3(0.86, 0.93, 1.0) * smoothstep(0.10, 0.32, h) * star * twinkle * 0.95;
            }
          }

          // Subtle sky bounce when wormhole activates
          col += vec3(0.04, 0.14, 0.24) * (1.0 - h) * uGateGlow * 0.35;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const sky = new THREE.Mesh(new THREE.SphereGeometry(125, 32, 20), skyMat);
    this.root.add(sky);
  }

  private buildTerrainAndMountains(textures: ProceduralTextureSet): void {
    const geo = new THREE.PlaneGeometry(165, 165, 110, 110);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const colSnow = new THREE.Color(0xdbe8f6);
    const colShadowSnow = new THREE.Color(0x9fb8d4);
    const colPath = new THREE.Color(0xb6c7da);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = sampleSnowTerrainHeight(x, z);
      pos.setY(i, y);

      // Subtle walked snow path between DHD and Gate steps
      const onPath = Math.abs(x) < 1.35 && z > 1.8 && z < 7.8;
      const shade = THREE.MathUtils.clamp((y + 1.0) / 8.0, 0, 1);
      tmp.copy(colShadowSnow).lerp(colSnow, 0.55 + shade * 0.45);
      if (onPath) tmp.lerp(colPath, 0.35);

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      bumpMap: textures.snowBump,
      bumpScale: 0.035,
      roughness: 0.82,
      metalness: 0.04,
    });

    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.receiveShadow = true;
    this.root.add(terrain);

    // Distant jagged alpine mountain silhouettes around the perimeter
    const rng = mulberry32(884422);
    const peakMat = new THREE.MeshStandardMaterial({
      color: 0x3b4f69,
      roughness: 0.92,
      metalness: 0.05,
      flatShading: true,
    });

    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2 + (rng() - 0.5) * 0.14;
      const dist = 64 + rng() * 20;
      const radius = 14 + rng() * 14;
      const height = 18 + rng() * 22;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 6), peakMat);
      peak.position.set(Math.sin(angle) * dist, height * 0.38, Math.cos(angle) * dist);
      peak.rotation.y = rng() * Math.PI;
      this.root.add(peak);
    }
  }

  /**
   * Instanced multi-tier snow-laden pine/spruce forest surrounding the clearing
   * in just 6 draw calls for crisp 60fps performance.
   */
  private buildInstancedPineForest(textures: ProceduralTextureSet): void {
    const rng = mulberry32(551234);

    interface TreePlacement {
      x: number;
      y: number;
      z: number;
      scale: number;
      rotY: number;
      leanX: number;
      leanZ: number;
    }

    const trees: TreePlacement[] = [];
    const targetCount = 155;
    let attempts = 0;

    while (trees.length < targetCount && attempts < 1400) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      const r = 9.2 + Math.pow(rng(), 0.72) * 44.0;
      const x = Math.sin(angle) * r;
      const z = Math.cos(angle) * r;

      // Keep clearings open around the Stargate, the DHD, and the main camera corridors
      if (Math.hypot(x, z) < 9.0) continue;
      if (Math.hypot(x, z - 7.65) < 5.4) continue;
      if (Math.abs(x) < 3.6 && z > -2 && z < 15.5) continue; // Keep front approach sightline open
      if (x > 2.5 && x < 11.5 && z > 1.0 && z < 8.5) continue; // Keep Side Vortex preset sightline clear

      // Avoid overlapping trunks
      let tooClose = false;
      for (const t of trees) {
        if (Math.hypot(t.x - x, t.z - z) < 2.2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const y = sampleSnowTerrainHeight(x, z);
      const scale = 0.78 + rng() * 0.92;
      trees.push({
        x,
        y,
        z,
        scale,
        rotY: rng() * Math.PI * 2,
        leanX: (rng() - 0.5) * 0.06,
        leanZ: (rng() - 0.5) * 0.06,
      });
    }

    const count = trees.length;
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x3b2a1e,
      roughness: 0.94,
      metalness: 0.02,
    });
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x2a5448,
      roughness: 0.86,
      metalness: 0.02,
      flatShading: true,
    });
    const snowCapMat = new THREE.MeshStandardMaterial({
      color: 0xe3eef9,
      bumpMap: textures.snowBump,
      bumpScale: 0.015,
      roughness: 0.78,
      metalness: 0.03,
      flatShading: true,
    });

    const trunkMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.25, 2.2, 7), trunkMat, count);
    const tier1 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.75, 2.7, 7), foliageMat, count);
    const tier2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.38, 2.5, 7), foliageMat, count);
    const tier3 = new THREE.InstancedMesh(new THREE.ConeGeometry(0.95, 2.2, 7), foliageMat, count);
    const cap1 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.56, 1.35, 7), snowCapMat, count);
    const cap2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.16, 1.25, 7), snowCapMat, count);
    const cap3 = new THREE.InstancedMesh(new THREE.ConeGeometry(0.76, 1.15, 7), snowCapMat, count);

    for (const m of [trunkMesh, tier1, tier2, tier3, cap1, cap2, cap3]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }

    const dummy = new THREE.Object3D();
    const cTemp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const t = trees[i];

      // Subtle per-tree evergreen tint variation
      const shade = 0.78 + rng() * 0.42;
      cTemp.setRGB(0.11 * shade, 0.25 * shade, 0.21 * shade);
      tier1.setColorAt(i, cTemp);
      tier2.setColorAt(i, cTemp);
      tier3.setColorAt(i, cTemp);

      const placeLayer = (mesh: THREE.InstancedMesh, localY: number, rotOffset: number) => {
        dummy.position.set(t.x, t.y + localY * t.scale, t.z);
        dummy.rotation.set(t.leanX, t.rotY + rotOffset, t.leanZ);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      };

      placeLayer(trunkMesh, 1.0, 0);
      placeLayer(tier1, 2.55, 0);
      placeLayer(tier2, 4.15, 0.45);
      placeLayer(tier3, 5.55, 0.9);
      placeLayer(cap1, 3.25, 0.08);
      placeLayer(cap2, 4.78, 0.52);
      placeLayer(cap3, 6.10, 0.96);
    }

    for (const m of [trunkMesh, tier1, tier2, tier3, cap1, cap2, cap3]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      this.root.add(m);
    }
  }

  private buildBouldersAndLogs(textures: ProceduralTextureSet): void {
    const rng = mulberry32(314159);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x56606d,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.03,
      roughness: 0.9,
      flatShading: true,
    });
    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xdfebf7,
      roughness: 0.8,
      flatShading: true,
    });

    const boulderGeo = new THREE.DodecahedronGeometry(0.85, 1);

    for (let i = 0; i < 22; i++) {
      const a = rng() * Math.PI * 2;
      const dist = 6.6 + rng() * 14.5;
      const x = Math.sin(a) * dist;
      const z = Math.cos(a) * dist;
      if (Math.hypot(x, z - 7.65) < 2.8) continue;
      if (Math.abs(x) < 2.4 && z > 0 && z < 10.5) continue;

      const y = sampleSnowTerrainHeight(x, z);
      const sx = 0.55 + rng() * 1.1;
      const sy = 0.35 + rng() * 0.65;
      const sz = 0.55 + rng() * 1.1;

      const rock = new THREE.Mesh(boulderGeo, rockMat);
      rock.position.set(x, y + sy * 0.32, z);
      rock.scale.set(sx, sy, sz);
      rock.rotation.set(rng() * 0.4, rng() * Math.PI, rng() * 0.4);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.root.add(rock);

      // Snow blanket atop boulder
      const cap = new THREE.Mesh(boulderGeo, snowMat);
      cap.position.set(x, y + sy * 0.54, z);
      cap.scale.set(sx * 0.86, sy * 0.45, sz * 0.86);
      cap.rotation.copy(rock.rotation);
      cap.receiveShadow = true;
      this.root.add(cap);
    }
  }

  /**
   * GPU-animated falling snow particles drifting smoothly through the clearing.
   */
  private buildFallingSnow(textures: ProceduralTextureSet): void {
    const count = 1100;
    const rng = mulberry32(20261224);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rng() - 0.5) * 46;
      positions[i * 3 + 1] = rng() * 18;
      positions[i * 3 + 2] = (rng() - 0.5) * 46;

      seeds[i * 3] = 0.5 + rng() * 0.9;      // fall speed
      seeds[i * 3 + 1] = rng() * Math.PI * 2; // sway phase
      seeds[i * 3 + 2] = 0.7 + rng() * 1.1;   // flake size
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.snowUniforms = { uTime: { value: 0 } };

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: this.snowUniforms.uTime,
        uMap: { value: textures.softParticleMap },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        varying float vAlpha;

        void main() {
          vec3 p = position;
          float speed = aSeed.x;
          float phase = aSeed.y;
          p.y = mod(p.y - uTime * speed, 18.0);
          p.x += sin(uTime * 0.75 + phase) * 0.55;
          p.z += cos(uTime * 0.60 + phase * 1.3) * 0.45;

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((58.0 * aSeed.z) / max(1.5, -mv.z), 1.5, 9.0);
          vAlpha = smoothstep(0.0, 1.5, p.y) * smoothstep(18.0, 15.5, p.y) * 0.72;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vAlpha;

        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.04) discard;
          gl_FragColor = vec4(0.88, 0.95, 1.0, tex.a * vAlpha);
        }
      `,
    });

    const snow = new THREE.Points(geo, mat);
    snow.frustumCulled = false;
    this.root.add(snow);
  }

  public update(_dt: number, elapsed: number, gateEnergy: number): void {
    if (this.snowUniforms) {
      this.snowUniforms.uTime.value = elapsed;
    }
    if (this.skyUniforms) {
      this.skyUniforms.uTime.value = elapsed;
      this.skyUniforms.uGateGlow.value = gateEnergy;
    }
    if (this.moonLight) {
      this.moonLight.intensity = 2.15 - gateEnergy * 0.18;
    }
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
    disposeEnvironmentRoot(this.root);
    this.snowUniforms = null;
    this.skyUniforms = null;
    this.moonLight = null;
    scene.fog = this.prevFog;
    scene.background = this.prevBg;
  }
}
