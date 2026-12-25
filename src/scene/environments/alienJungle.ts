import * as THREE from 'three';
import type { ProceduralTextureSet } from '../textures';
import type {
  CameraPreset,
  EnvironmentCameraBounds,
  EnvironmentPlacement,
  SceneEnvironment,
} from './types';
import { disposeEnvironmentRoot, mulberry32 } from './utils';

/** Smooth undulating jungle floor with a mossy ancient clearing around the Stargate & DHD. */
export function sampleJungleTerrainHeight(x: number, z: number): number {
  const distGate = Math.hypot(x, z);
  const distDhd = Math.hypot(x, z - 7.65);
  const clearDist = Math.min(distGate, distDhd);
  const flatMask = THREE.MathUtils.smoothstep(clearDist, 6.2, 15.5);

  const mounds =
    Math.sin(x * 0.095) * Math.cos(z * 0.085) * 1.25 +
    Math.sin(x * 0.21 - z * 0.16) * 0.42 +
    Math.cos(x * 0.05 + z * 0.06) * 1.4;
  const valleyRise = THREE.MathUtils.smoothstep(Math.hypot(x, z), 24, 68) * 9.5;
  return (mounds + valleyRise) * flatMask;
}

/**
 * Alien Jungle Environment (Off-World Tropical Ruins & Bioluminescent Canopy).
 * Features towering instanced jungle canopy trees, lush tropical fern rings, mossy ancient
 * carved stone ruins, glowing bioluminescent flora, a ringed alien gas giant in an emerald
 * twilight sky, and drifting golden-teal fireflies.
 */
export class AlienJungleEnvironment implements SceneEnvironment {
  public readonly id = 'alien-jungle';
  public readonly name = 'Alien Jungle';
  public readonly description = 'Overgrown ancient stone clearing deep inside a lush bioluminescent jungle.';

  public readonly placement: EnvironmentPlacement = {
    gatePosition: [0, 0, 0],
    gateRotationY: 0,
    dhdPosition: [0.0, 0, 7.65],
    dhdRotationY: 0,
  };

  public readonly cameraBounds: EnvironmentCameraBounds = {
    maxRadius: 40,
    maxY: 25,
  };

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
      label: '5 · Canopy',
      position: [-14.2, 11.4, 17.8],
      target: [0.0, 2.5, 2.0],
    },
  ];

  private readonly root = new THREE.Group();
  private fireflyUniforms: { uTime: { value: number } } | null = null;
  private skyUniforms: { uTime: { value: number }; uGateGlow: { value: number } } | null = null;
  private canopyLight: THREE.DirectionalLight | null = null;
  private prevFog: THREE.Fog | THREE.FogExp2 | null = null;
  private prevBg: THREE.Color | THREE.Texture | null = null;

  public sampleGroundHeight(x: number, z: number): number {
    return sampleJungleTerrainHeight(x, z);
  }

  public mount(scene: THREE.Scene, textures: ProceduralTextureSet): void {
    this.root.name = 'AlienJungleEnvironment';
    this.prevFog = scene.fog;
    this.prevBg = scene.background;

    scene.background = new THREE.Color(0x0c1f1a);
    scene.fog = new THREE.FogExp2(0x132b23, 0.0165);

    this.buildLighting();
    this.buildSkyDome();
    this.buildJungleTerrain(textures);
    this.buildInstancedJungleTrees();
    this.buildFernsAndBioluminescentFlora(textures);
    this.buildOvergrownRuins(textures);
    this.buildFireflies(textures);

    scene.add(this.root);
  }

  private buildLighting(): void {
    // Humid emerald canopy bounce + soft turquoise-gold zenith light
    const hemi = new THREE.HemisphereLight(0x8be2b8, 0x264430, 1.32);
    this.root.add(hemi);

    // Warm golden tropical sunbeam filtering into the clearing
    const sun = new THREE.DirectionalLight(0xffe6a8, 2.25);
    sun.position.set(-15, 24, 15);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 75;
    const d = 19;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.canopyLight = sun;
    this.root.add(sun);

    // Subtle emerald-cyan rim bounce from behind the gate
    const rim = new THREE.DirectionalLight(0x4fd4a8, 0.72);
    rim.position.set(14, 10, -16);
    this.root.add(rim);

    // Front fill so DHD & Stargate carvings stay bright inside the lush canopy
    const frontFill = new THREE.DirectionalLight(0xaad9b5, 0.65);
    frontFill.position.set(9, 7, 16);
    this.root.add(frontFill);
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

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);

          // Humid emerald-gold horizon fading into deep tropical teal-indigo zenith
          vec3 horizonCol = vec3(0.16, 0.34, 0.28);
          vec3 midCol = vec3(0.08, 0.21, 0.22);
          vec3 zenithCol = vec3(0.03, 0.08, 0.14);
          vec3 col = mix(horizonCol, midCol, smoothstep(0.0, 0.28, h));
          col = mix(col, zenithCol, smoothstep(0.24, 0.85, h));

          // Warm golden sun haze through upper jungle mist
          vec3 sunDir = normalize(vec3(-0.52, 0.52, 0.55));
          float sunDot = max(dot(dir, sunDir), 0.0);
          col += vec3(0.95, 0.86, 0.52) * pow(sunDot, 10.0) * 0.32;

          // Giant alien gas-giant planet looming behind the jungle treeline!
          vec3 planetDir = normalize(vec3(0.28, 0.34, -0.90));
          float pAng = acos(clamp(dot(dir, planetDir), -1.0, 1.0));
          if (pAng < 0.14) {
            float edge = smoothstep(0.14, 0.132, pAng);
            vec3 pNorm = normalize(dir - planetDir * cos(pAng));
            float lit = smoothstep(-0.25, 0.65, dot(pNorm, sunDir));
            float stripe = 0.78 + 0.22 * sin(dir.y * 65.0 + dir.x * 16.0);
            vec3 pCol = mix(vec3(0.18, 0.54, 0.52), vec3(0.55, 0.88, 0.76), stripe) * (0.22 + 0.78 * lit);
            col = mix(col, pCol, edge * 0.86);
          }

          col += vec3(0.04, 0.18, 0.24) * (1.0 - h) * uGateGlow * 0.34;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const sky = new THREE.Mesh(new THREE.SphereGeometry(130, 32, 20), skyMat);
    this.root.add(sky);
  }

  private buildJungleTerrain(textures: ProceduralTextureSet): void {
    const geo = new THREE.PlaneGeometry(165, 165, 110, 110);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const colMoss = new THREE.Color(0x284d2c);
    const colSoil = new THREE.Color(0x3a3222);
    const colClearing = new THREE.Color(0x385734);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = sampleJungleTerrainHeight(x, z);
      pos.setY(i, y);

      const onPath = Math.abs(x) < 1.55 && z > 1.8 && z < 8.0;
      const noise = 0.5 + 0.5 * Math.sin(x * 0.32 + z * 0.27);
      tmp.copy(colSoil).lerp(colMoss, 0.45 + noise * 0.45);
      if (onPath) tmp.lerp(colClearing, 0.55);

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      bumpMap: textures.stoneBump,
      bumpScale: 0.045,
      roughness: 0.92,
      metalness: 0.02,
    });

    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    this.root.add(terrain);
  }

  private buildInstancedJungleTrees(): void {
    const rng = mulberry32(6182026);
    interface TreeSpot {
      x: number;
      y: number;
      z: number;
      scale: number;
      rotY: number;
      leanX: number;
      leanZ: number;
    }

    const spots: TreeSpot[] = [];
    let tries = 0;
    while (spots.length < 135 && tries < 1500) {
      tries++;
      const a = rng() * Math.PI * 2;
      const r = 9.4 + Math.pow(rng(), 0.72) * 40.0;
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r;

      if (Math.hypot(x, z) < 9.2) continue;
      if (Math.hypot(x, z - 7.65) < 5.5) continue;
      if (Math.abs(x) < 3.8 && z > -2 && z < 15.5) continue;
      if (x > 2.5 && x < 11.5 && z > 1.0 && z < 8.5) continue;

      let clash = false;
      for (const s of spots) {
        if (Math.hypot(s.x - x, s.z - z) < 2.6) {
          clash = true;
          break;
        }
      }
      if (clash) continue;

      spots.push({
        x,
        y: sampleJungleTerrainHeight(x, z),
        z,
        scale: 0.85 + rng() * 1.05,
        rotY: rng() * Math.PI * 2,
        leanX: (rng() - 0.5) * 0.14,
        leanZ: (rng() - 0.5) * 0.14,
      });
    }

    const count = spots.length;
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4a3525,
      roughness: 0.94,
      flatShading: true,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x1d5e34,
      roughness: 0.84,
      flatShading: true,
    });
    const crownHighlightMat = new THREE.MeshStandardMaterial({
      color: 0x307a3b,
      roughness: 0.82,
      flatShading: true,
    });
    const vineMat = new THREE.MeshStandardMaterial({
      color: 0x2a6938,
      roughness: 0.9,
    });

    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.36, 5.2, 7), trunkMat, count);
    const canopyLow = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(2.35, 1), canopyMat, count);
    const canopyHigh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.85, 1), crownHighlightMat, count);
    const vines = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.02, 2.8, 5), vineMat, count);

    for (const m of [trunks, canopyLow, canopyHigh, vines]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }

    const dummy = new THREE.Object3D();
    const cTemp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const t = spots[i];
      const shade = 0.78 + rng() * 0.44;
      cTemp.setRGB(0.10 * shade, 0.36 * shade, 0.18 * shade);
      canopyLow.setColorAt(i, cTemp);
      cTemp.setRGB(0.18 * shade, 0.48 * shade, 0.22 * shade);
      canopyHigh.setColorAt(i, cTemp);

      // Trunk
      dummy.position.set(t.x, t.y + 2.4 * t.scale, t.z);
      dummy.rotation.set(t.leanX, t.rotY, t.leanZ);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      // Broad flattened tropical umbrella canopy
      dummy.position.set(t.x + t.leanZ * 1.6, t.y + 5.1 * t.scale, t.z - t.leanX * 1.6);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.set(t.scale * 1.25, t.scale * 0.58, t.scale * 1.25);
      dummy.updateMatrix();
      canopyLow.setMatrixAt(i, dummy.matrix);

      // Upper crown tuft
      dummy.position.set(t.x + Math.sin(t.rotY) * 0.55 * t.scale, t.y + 6.2 * t.scale, t.z + Math.cos(t.rotY) * 0.55 * t.scale);
      dummy.scale.set(t.scale * 1.05, t.scale * 0.52, t.scale * 1.05);
      dummy.updateMatrix();
      canopyHigh.setMatrixAt(i, dummy.matrix);

      // Hanging vine off canopy edge
      dummy.position.set(
        t.x + Math.cos(t.rotY) * 1.35 * t.scale,
        t.y + 3.4 * t.scale,
        t.z + Math.sin(t.rotY) * 1.35 * t.scale,
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      vines.setMatrixAt(i, dummy.matrix);
    }

    for (const m of [trunks, canopyLow, canopyHigh, vines]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      this.root.add(m);
    }
  }

  private buildFernsAndBioluminescentFlora(textures: ProceduralTextureSet): void {
    const rng = mulberry32(449911);

    // Instanced giant tropical fern rosettes around the clearing perimeter
    const fernMat = new THREE.MeshStandardMaterial({
      color: 0x2f7d3a,
      roughness: 0.78,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    const frondGeo = new THREE.ConeGeometry(0.42, 1.85, 4);
    frondGeo.scale(1.0, 1.0, 0.16);
    frondGeo.translate(0, 0.92, 0);

    const fernClusters = 46;
    const frondsPerCluster = 6;
    const fernInst = new THREE.InstancedMesh(frondGeo, fernMat, fernClusters * frondsPerCluster);
    fernInst.castShadow = true;
    fernInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    let idx = 0;
    let tries = 0;
    let clustersPlaced = 0;

    while (clustersPlaced < fernClusters && tries < 600) {
      tries++;
      const a = rng() * Math.PI * 2;
      const dist = 6.2 + rng() * 17.5;
      const x = Math.sin(a) * dist;
      const z = Math.cos(a) * dist;
      if (Math.hypot(x, z - 7.65) < 3.0) continue;
      if (Math.abs(x) < 2.6 && z > 0 && z < 10.5) continue;

      const y = sampleJungleTerrainHeight(x, z);
      const s = 0.65 + rng() * 0.75;
      const baseRot = rng() * Math.PI * 2;

      for (let f = 0; f < frondsPerCluster; f++) {
        const fa = baseRot + (f / frondsPerCluster) * Math.PI * 2 + (rng() - 0.5) * 0.25;
        dummy.position.set(x, y + 0.05, z);
        dummy.rotation.set(0, fa, 0);
        dummy.rotateX(0.95 + rng() * 0.25);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        fernInst.setMatrixAt(idx++, dummy.matrix);
      }
      clustersPlaced++;
    }
    fernInst.count = idx;
    fernInst.instanceMatrix.needsUpdate = true;
    this.root.add(fernInst);

    // Mossy boulders with glowing cyan-emerald bioluminescent mushroom caps
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d3f,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.035,
      roughness: 0.9,
      flatShading: true,
    });
    const glowCapMat = new THREE.MeshStandardMaterial({
      color: 0x5fffe0,
      emissive: new THREE.Color(0x1bd6b5),
      emissiveIntensity: 1.5,
      roughness: 0.3,
    });

    const rockGeo = new THREE.DodecahedronGeometry(0.85, 1);
    const capGeo = new THREE.SphereGeometry(0.22, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);

    for (let i = 0; i < 16; i++) {
      const a = rng() * Math.PI * 2;
      const dist = 6.8 + rng() * 13.0;
      const x = Math.sin(a) * dist;
      const z = Math.cos(a) * dist;
      if (Math.hypot(x, z - 7.65) < 3.0) continue;
      if (Math.abs(x) < 2.6 && z > 0 && z < 10.5) continue;

      const y = sampleJungleTerrainHeight(x, z);
      const sx = 0.65 + rng() * 0.95;
      const sy = 0.4 + rng() * 0.65;
      const sz = 0.65 + rng() * 0.95;

      const boulder = new THREE.Mesh(rockGeo, rockMat);
      boulder.position.set(x, y + sy * 0.3, z);
      boulder.scale.set(sx, sy, sz);
      boulder.rotation.set(rng() * 0.4, rng() * Math.PI, rng() * 0.4);
      boulder.castShadow = true;
      boulder.receiveShadow = true;
      this.root.add(boulder);

      if (i % 2 === 0) {
        for (let m = 0; m < 3; m++) {
          const cap = new THREE.Mesh(capGeo, glowCapMat);
          cap.position.set(
            x + (rng() - 0.5) * sx * 0.7,
            y + sy * 0.78 + rng() * 0.14,
            z + (rng() - 0.5) * sz * 0.7,
          );
          cap.scale.setScalar(0.6 + rng() * 0.8);
          this.root.add(cap);
        }
      }
    }
  }

  private buildOvergrownRuins(textures: ProceduralTextureSet): void {
    const ruinMat = new THREE.MeshStandardMaterial({
      color: 0x768770,
      bumpMap: textures.stoneBump,
      bumpScale: 0.05,
      roughness: 0.9,
    });

    // Weathered ancient stone monoliths & broken jungle archway flanking the Stargate
    const pillars: Array<[number, number, number, number]> = [
      [-7.6, -4.4, 4.4, 0.06],
      [-5.1, -6.4, 3.9, -0.05],
      [7.8, -4.6, 4.2, -0.08],
      [10.2, -2.5, 2.7, 0.18],
    ];
    for (const [x, z, h, tilt] of pillars) {
      const y = sampleJungleTerrainHeight(x, z);
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.15, h, 1.15), ruinMat);
      p.position.set(x, y + h * 0.46, z);
      p.rotation.set(tilt * 0.5, 0.3, tilt);
      p.castShadow = true;
      p.receiveShadow = true;
      this.root.add(p);
    }

    // Broken carved stone lintel resting atop the left pair of ruins
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.72, 1.28), ruinMat);
    lintel.position.set(-6.35, 4.35, -5.4);
    lintel.rotation.set(0.05, 0.65, -0.06);
    lintel.castShadow = true;
    lintel.receiveShadow = true;
    this.root.add(lintel);
  }

  private buildFireflies(textures: ProceduralTextureSet): void {
    const count = 420;
    const rng = mulberry32(998877);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rng() - 0.5) * 34;
      positions[i * 3 + 1] = 0.6 + rng() * 8.5;
      positions[i * 3 + 2] = (rng() - 0.5) * 34;

      seeds[i * 3] = 0.6 + rng() * 1.4;       // blink speed
      seeds[i * 3 + 1] = rng() * Math.PI * 2; // phase
      seeds[i * 3 + 2] = 0.7 + rng() * 1.1;   // size
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.fireflyUniforms = { uTime: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: this.fireflyUniforms.uTime,
        uMap: { value: textures.softParticleMap },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        varying float vGlow;
        varying float vHue;
        void main() {
          vec3 p = position;
          float ph = aSeed.y;
          p.x += sin(uTime * 0.55 + ph) * 0.85;
          p.y += sin(uTime * 0.85 + ph * 1.7) * 0.45;
          p.z += cos(uTime * 0.48 + ph * 1.2) * 0.85;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((62.0 * aSeed.z) / max(1.5, -mv.z), 2.0, 11.0);
          vGlow = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * aSeed.x * 2.4 + ph * 3.0));
          vHue = fract(ph * 1.73);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vGlow;
        varying float vHue;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.04) discard;
          vec3 col = mix(vec3(0.45, 1.0, 0.72), vec3(1.0, 0.92, 0.42), vHue);
          gl_FragColor = vec4(col, tex.a * vGlow * 0.88);
        }
      `,
    });

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.root.add(pts);
  }

  public update(_dt: number, elapsed: number, gateEnergy: number): void {
    if (this.fireflyUniforms) {
      this.fireflyUniforms.uTime.value = elapsed;
    }
    if (this.skyUniforms) {
      this.skyUniforms.uTime.value = elapsed;
      this.skyUniforms.uGateGlow.value = gateEnergy;
    }
    if (this.canopyLight) {
      this.canopyLight.intensity = 2.25 - gateEnergy * 0.2;
    }
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
    disposeEnvironmentRoot(this.root);
    this.fireflyUniforms = null;
    this.skyUniforms = null;
    this.canopyLight = null;
    scene.fog = this.prevFog;
    scene.background = this.prevBg;
  }
}
