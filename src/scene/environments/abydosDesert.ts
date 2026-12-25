import * as THREE from 'three';
import type { ProceduralTextureSet } from '../textures';
import type {
  CameraPreset,
  EnvironmentCameraBounds,
  EnvironmentPlacement,
  SceneEnvironment,
} from './types';
import { disposeEnvironmentRoot, mulberry32 } from './utils';

/** Deterministic rolling Saharan dune heightfield with a flat sanctuary around Gate & DHD. */
export function sampleDesertTerrainHeight(x: number, z: number): number {
  const distGate = Math.hypot(x, z);
  const distDhd = Math.hypot(x, z - 7.65);
  const clearDist = Math.min(distGate, distDhd);
  const flatMask = THREE.MathUtils.smoothstep(clearDist, 6.8, 17.5);

  // Also flatten gently beneath the Great Pyramid footprint at (-19, -42)
  const distPyr = Math.hypot(x + 19, z + 42);
  const pyrFlat = THREE.MathUtils.smoothstep(distPyr, 24.0, 36.0);

  // Wind-carved sweeping sand dune ridges
  const dune1 = Math.sin(x * 0.062 + z * 0.048) * 1.9;
  const dune2 = Math.cos(x * 0.115 - z * 0.085) * 0.85;
  const ripple = Math.sin(x * 0.24 + Math.sin(z * 0.09) * 2.2) * 0.28;
  const outerRise = THREE.MathUtils.smoothstep(Math.hypot(x, z), 38, 86) * 6.5;

  return (dune1 + dune2 + ripple + outerRise) * flatMask * pyrFlat;
}

/**
 * Abydos Desert Environment (Golden Twilight + Monumental Great Pyramid).
 * Features a towering sandstone Great Pyramid with a gleaming golden pyramidion capstone,
 * companion desert pyramids, twin Abydos moons, rolling sand dunes, weathered obelisks,
 * ceremonial sandstone approach, and GPU-animated blowing golden sand motes.
 */
export class AbydosDesertEnvironment implements SceneEnvironment {
  public readonly id = 'abydos-desert';
  public readonly name = 'Abydos Desert';
  public readonly description = 'Sun-baked golden dunes beneath twin moons and the Great Pyramid of Abydos.';

  public readonly placement: EnvironmentPlacement = {
    gatePosition: [0, 0, 0],
    gateRotationY: 0,
    dhdPosition: [0.0, 0, 7.65],
    dhdRotationY: 0,
  };

  public readonly cameraBounds: EnvironmentCameraBounds = {
    maxRadius: 46,
    maxY: 28,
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
      position: [3.6, 3.25, 13.4],
      target: [-1.2, 3.1, -1.0],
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
      label: '5 · Pyramid',
      position: [15.8, 10.6, 19.5],
      target: [-4.5, 4.2, -9.0],
    },
  ];

  private readonly root = new THREE.Group();
  private readonly ownedTextures: THREE.Texture[] = [];
  private dustUniforms: { uTime: { value: number } } | null = null;
  private skyUniforms: { uTime: { value: number }; uGateGlow: { value: number } } | null = null;
  private sunLight: THREE.DirectionalLight | null = null;
  private prevFog: THREE.Fog | THREE.FogExp2 | null = null;
  private prevBg: THREE.Color | THREE.Texture | null = null;

  public sampleGroundHeight(x: number, z: number): number {
    return sampleDesertTerrainHeight(x, z);
  }

  public mount(scene: THREE.Scene, textures: ProceduralTextureSet): void {
    this.root.name = 'AbydosDesertEnvironment';
    this.prevFog = scene.fog;
    this.prevBg = scene.background;

    scene.background = new THREE.Color(0x2d1e2b);
    scene.fog = new THREE.FogExp2(0x7e5540, 0.0082);

    this.buildLighting();
    this.buildSkyDome();
    this.buildDuneTerrain(textures);
    this.buildPyramids(textures);
    this.buildObelisksAndRuins(textures);
    this.buildDesertRocksAndScrub(textures);
    this.buildBlowingSand(textures);

    scene.add(this.root);
  }

  private buildLighting(): void {
    // Warm golden desert sky + terracotta sand bounce
    const hemi = new THREE.HemisphereLight(0xffcb90, 0x875436, 1.25);
    this.root.add(hemi);

    // Low dramatic golden-hour sun raking across the Great Pyramid and dunes
    const sun = new THREE.DirectionalLight(0xffcf8a, 2.55);
    sun.position.set(24, 17, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 95;
    const d = 22;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.sunLight = sun;
    this.root.add(sun);

    // Cool indigo-violet twilight fill from opposite sky so shadows stay dimensional
    const twilightFill = new THREE.DirectionalLight(0x7c86c4, 0.62);
    twilightFill.position.set(-18, 12, -16);
    this.root.add(twilightFill);

    // Warm sand-albedo front bounce for DHD & Stargate ring carvings
    const frontBounce = new THREE.DirectionalLight(0xf0b57c, 0.55);
    frontBounce.position.set(-10, 6, 18);
    this.root.add(frontBounce);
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

          // Golden-amber horizon fading through dusty rose into deep desert indigo zenith
          vec3 horizonCol = vec3(0.76, 0.48, 0.29);
          vec3 midCol = vec3(0.32, 0.21, 0.30);
          vec3 zenithCol = vec3(0.07, 0.09, 0.19);
          vec3 col = mix(horizonCol, midCol, smoothstep(0.0, 0.30, h));
          col = mix(col, zenithCol, smoothstep(0.24, 0.85, h));

          // Low blazing desert sun glow
          vec3 sunDir = normalize(vec3(0.68, 0.26, 0.45));
          float sunDot = max(dot(dir, sunDir), 0.0);
          col += vec3(1.0, 0.72, 0.38) * pow(sunDot, 10.0) * 0.42;
          col += vec3(1.0, 0.94, 0.80) * smoothstep(0.996, 0.9992, sunDot) * 1.1;

          // Iconic Twin Moons of Abydos hanging above the Great Pyramid!
          vec3 moon1Dir = normalize(vec3(-0.32, 0.40, -0.86));
          float m1Ang = acos(clamp(dot(dir, moon1Dir), -1.0, 1.0));
          if (m1Ang < 0.095) {
            float edge = smoothstep(0.095, 0.090, m1Ang);
            vec3 mNormal = normalize(dir - moon1Dir * cos(m1Ang));
            float lit = smoothstep(-0.22, 0.55, dot(mNormal, sunDir));
            float bands = 0.84 + 0.16 * sin(dir.y * 95.0 + dir.x * 24.0);
            vec3 moonCol = vec3(0.94, 0.82, 0.66) * bands * (0.20 + 0.80 * lit);
            col = mix(col, moonCol, edge * 0.94);
          }

          vec3 moon2Dir = normalize(vec3(-0.14, 0.50, -0.85));
          float m2Ang = acos(clamp(dot(dir, moon2Dir), -1.0, 1.0));
          if (m2Ang < 0.036) {
            float edge2 = smoothstep(0.036, 0.032, m2Ang);
            vec3 m2Col = vec3(0.86, 0.78, 0.70);
            col = mix(col, m2Col, edge2 * 0.88);
          }

          // Faint high twilight stars near zenith
          if (h > 0.24) {
            float az = atan(dir.x, dir.z);
            vec2 grid = vec2(az * 68.0, asin(h) * 136.0);
            vec2 cell = floor(grid);
            vec2 f = fract(grid);
            float s = hash(cell);
            if (s > 0.974) {
              vec2 center = vec2(0.25 + 0.5 * hash(cell + 13.7), 0.25 + 0.5 * hash(cell + 41.3));
              float star = smoothstep(0.10, 0.015, length(f - center));
              float twinkle = 0.70 + 0.30 * sin(uTime * 2.0 + s * 500.0);
              col += vec3(1.0, 0.94, 0.86) * smoothstep(0.24, 0.55, h) * star * twinkle * 0.75;
            }
          }

          // Subtle cerulean wormhole sky bounce when gate activates
          col += vec3(0.05, 0.16, 0.28) * (1.0 - h) * uGateGlow * 0.34;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const sky = new THREE.Mesh(new THREE.SphereGeometry(145, 36, 24), skyMat);
    this.root.add(sky);
  }

  private createSandstoneBrickTexture(): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;

    ctx.fillStyle = '#c89b62';
    ctx.fillRect(0, 0, 512, 512);

    const rng = mulberry32(42077);
    const rows = 16;
    const rowH = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const cols = 8;
      const colW = 512 / cols;
      const offset = (r % 2) * (colW * 0.5);

      for (let c = -1; c <= cols; c++) {
        const x = c * colW + offset;
        const v = 0.86 + rng() * 0.24;
        const rr = Math.min(255, Math.round(198 * v));
        const gg = Math.min(255, Math.round(150 * v));
        const bb = Math.min(255, Math.round(92 * v));
        ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
        ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
      }

      // Horizontal masonry seam shadow
      ctx.fillStyle = 'rgba(72, 46, 24, 0.36)';
      ctx.fillRect(0, y, 512, 2);
    }

    // Subtle wind-blown desert grain
    for (let i = 0; i < 3200; i++) {
      const gx = rng() * 512;
      const gy = rng() * 512;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,230,185,0.09)' : 'rgba(68,42,20,0.09)';
      ctx.fillRect(gx, gy, 3, 2);
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(5, 5);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.ownedTextures.push(tex);
    return tex;
  }

  private buildDuneTerrain(textures: ProceduralTextureSet): void {
    const geo = new THREE.PlaneGeometry(185, 185, 116, 116);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const colCrest = new THREE.Color(0xdca86e);
    const colTrough = new THREE.Color(0xa66d42);
    const colPath = new THREE.Color(0xc29362);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = sampleDesertTerrainHeight(x, z);
      pos.setY(i, y);

      const onCauseway = Math.abs(x) < 1.8 && z > 1.5 && z < 8.5;
      const shade = THREE.MathUtils.clamp((y + 1.8) / 5.5, 0, 1);
      tmp.copy(colTrough).lerp(colCrest, 0.38 + shade * 0.62);
      if (onCauseway) tmp.lerp(colPath, 0.45);

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      bumpMap: textures.snowBump,
      bumpScale: 0.045,
      roughness: 0.9,
      metalness: 0.03,
    });

    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.receiveShadow = true;
    this.root.add(terrain);

    // Ceremonial weathered sandstone flagstones between Stargate and DHD
    const slabMat = new THREE.MeshStandardMaterial({
      color: 0xd8ac74,
      bumpMap: textures.stoneBump,
      bumpScale: 0.035,
      roughness: 0.88,
    });
    for (let i = 0; i < 5; i++) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 0.88), slabMat);
      slab.position.set(0, 0.03, 2.35 + i * 1.12);
      slab.receiveShadow = true;
      this.root.add(slab);
    }
  }

  /**
   * Builds the monumental Great Pyramid of Abydos (with golden pyramidion capstone
   * and temple entrance pylons) plus two smaller companion pyramids on the skyline.
   */
  private buildPyramids(textures: ProceduralTextureSet): void {
    const brickTex = this.createSandstoneBrickTexture();

    const sandstoneMat = new THREE.MeshStandardMaterial({
      color: 0xd8a86e,
      map: brickTex,
      bumpMap: textures.stoneBump,
      bumpScale: 0.08,
      roughness: 0.86,
      metalness: 0.05,
    });

    const trimStoneMat = new THREE.MeshStandardMaterial({
      color: 0xc9965c,
      map: brickTex,
      bumpMap: textures.stoneBump,
      bumpScale: 0.05,
      roughness: 0.84,
      metalness: 0.06,
    });

    const goldCapMat = new THREE.MeshStandardMaterial({
      color: 0xf4c452,
      roughness: 0.24,
      metalness: 0.88,
      emissive: new THREE.Color(0x5c3606),
      emissiveIntensity: 0.35,
    });

    const buildMonumentalPyramid = (
      x: number,
      z: number,
      baseRadius: number,
      height: number,
      rotY: number,
      withTemplePortico: boolean,
    ) => {
      const grp = new THREE.Group();
      const groundY = sampleDesertTerrainHeight(x, z);
      grp.position.set(x, groundY - 0.5, z);
      grp.rotation.y = rotY;

      // Stepped sandstone plinth foundation
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(baseRadius * 1.03, baseRadius * 1.08, 2.2, 4),
        trimStoneMat,
      );
      plinth.position.y = 1.1;
      plinth.rotation.y = Math.PI / 4;
      plinth.receiveShadow = true;
      grp.add(plinth);

      // Main 4-sided pyramid body (rotated 45 deg so faces align cleanly along X/Z)
      const mainH = height * 0.86;
      const topR = baseRadius * 0.14;
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(topR, baseRadius, mainH, 4, 1),
        sandstoneMat,
      );
      body.position.y = 2.0 + mainH * 0.5;
      body.rotation.y = Math.PI / 4;
      body.castShadow = true;
      body.receiveShadow = true;
      grp.add(body);

      // Gleaming burnished gold pyramidion capstone at the apex
      const capH = height * 0.16;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(topR * 1.03, capH, 4), goldCapMat);
      cap.position.y = 2.0 + mainH + capH * 0.5 - 0.05;
      cap.rotation.y = Math.PI / 4;
      grp.add(cap);

      // Architectural stepped band ribs halfway up for monumental scale
      const bandY = 2.0 + mainH * 0.35;
      const bandR = THREE.MathUtils.lerp(baseRadius, topR, 0.35) * 1.02;
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(bandR * 0.985, bandR, 0.9, 4),
        trimStoneMat,
      );
      band.position.y = bandY;
      band.rotation.y = Math.PI / 4;
      grp.add(band);

      if (withTemplePortico) {
        // Monumental front temple gateway & flanked pylons facing the Stargate
        const faceOffset = baseRadius * Math.SQRT1_2;
        const pylonGeo = new THREE.BoxGeometry(3.4, 7.6, 2.4);
        for (const side of [-1, 1]) {
          const pylon = new THREE.Mesh(pylonGeo, trimStoneMat);
          pylon.position.set(side * 4.2, 4.0, faceOffset + 0.6);
          pylon.castShadow = true;
          pylon.receiveShadow = true;
          grp.add(pylon);
        }
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(12.2, 1.8, 2.8), trimStoneMat);
        lintel.position.set(0, 8.2, faceOffset + 0.6);
        grp.add(lintel);

        // Dark recessed sanctuary entrance
        const doorway = new THREE.Mesh(
          new THREE.BoxGeometry(4.8, 6.4, 1.4),
          new THREE.MeshStandardMaterial({ color: 0x160f0c, roughness: 0.98 }),
        );
        doorway.position.set(0, 3.4, faceOffset + 0.1);
        grp.add(doorway);

        // Warm torch glow inside the pyramid temple entrance
        const templeGlow = new THREE.PointLight(0xff9438, 12, 20, 1.6);
        templeGlow.position.set(0, 3.8, faceOffset + 2.4);
        grp.add(templeGlow);
      }

      this.root.add(grp);
    };

    // Hero Great Pyramid of Abydos towering dramatically behind-left of the Stargate!
    buildMonumentalPyramid(-19, -42, 26, 31, 0.24, true);

    // Secondary companion pyramids completing the Abydos desert complex skyline
    buildMonumentalPyramid(28, -54, 18.5, 22, -0.18, false);
    buildMonumentalPyramid(-52, -56, 15.5, 18.5, 0.35, false);
  }

  private buildObelisksAndRuins(textures: ProceduralTextureSet): void {
    const obeliskMat = new THREE.MeshStandardMaterial({
      color: 0xd9a96f,
      bumpMap: textures.stoneBump,
      bumpScale: 0.045,
      roughness: 0.84,
      metalness: 0.06,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xe8b948,
      roughness: 0.28,
      metalness: 0.85,
    });

    const obeliskSpots: Array<[number, number, number, number]> = [
      [-8.5, -5.5, 6.6, 0.12],
      [8.5, -5.5, 6.6, -0.10],
      [-9.8, 7.2, 5.4, 0.08],
      [9.8, 7.2, 5.4, -0.15],
    ];

    for (const [x, z, h, rotY] of obeliskSpots) {
      const grp = new THREE.Group();
      const y = sampleDesertTerrainHeight(x, z);
      grp.position.set(x, y, z);
      grp.rotation.y = rotY;

      const base = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.9, 1.55), obeliskMat);
      base.position.y = 0.45;
      base.castShadow = true;
      base.receiveShadow = true;
      grp.add(base);

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.56, h, 4), obeliskMat);
      shaft.position.y = 0.9 + h * 0.5;
      shaft.rotation.y = Math.PI / 4;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      grp.add(shaft);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.72, 4), goldMat);
      tip.position.y = 0.9 + h + 0.36;
      tip.rotation.y = Math.PI / 4;
      grp.add(tip);

      this.root.add(grp);
    }

    // Half-buried weathered temple ruin pillars scattered along the outer clearing
    const pillarSpots: Array<[number, number, number, number]> = [
      [-13.5, 1.8, 3.6, 0.08],
      [13.8, -1.2, 4.2, -0.12],
      [-14.5, -14.0, 2.8, 0.32],
      [15.2, -16.5, 3.3, -0.25],
    ];
    for (const [x, z, h, tilt] of pillarSpots) {
      const y = sampleDesertTerrainHeight(x, z);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.58, h, 10), obeliskMat);
      col.position.set(x, y + h * 0.44, z);
      col.rotation.z = tilt;
      col.castShadow = true;
      col.receiveShadow = true;
      this.root.add(col);
    }
  }

  private buildDesertRocksAndScrub(textures: ProceduralTextureSet): void {
    const rng = mulberry32(909101);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xb68252,
      bumpMap: textures.stoneBump,
      bumpScale: 0.04,
      roughness: 0.92,
      flatShading: true,
    });
    const scrubMat = new THREE.MeshStandardMaterial({
      color: 0x6b6f3c,
      roughness: 0.92,
      flatShading: true,
    });

    const rockGeo = new THREE.DodecahedronGeometry(0.9, 1);
    const rockCount = 42;
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    let placed = 0;
    let tries = 0;
    while (placed < rockCount && tries < 600) {
      tries++;
      const a = rng() * Math.PI * 2;
      const dist = 8.2 + rng() * 28.0;
      const x = Math.sin(a) * dist;
      const z = Math.cos(a) * dist;
      if (Math.hypot(x, z - 7.65) < 4.5) continue;
      if (Math.abs(x) < 3.6 && z > -2 && z < 14.5) continue;
      if (x > 2.5 && x < 11.5 && z > 1.0 && z < 8.5) continue;

      const y = sampleDesertTerrainHeight(x, z);
      const sx = 0.6 + rng() * 1.4;
      const sy = 0.35 + rng() * 0.7;
      const sz = 0.6 + rng() * 1.4;
      dummy.position.set(x, y + sy * 0.28, z);
      dummy.rotation.set(rng() * 0.4, rng() * Math.PI, rng() * 0.4);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rockInst.setMatrixAt(placed++, dummy.matrix);
    }
    rockInst.count = placed;
    rockInst.instanceMatrix.needsUpdate = true;
    this.root.add(rockInst);

    // Sparse desert scrub tufts
    const scrubGeo = new THREE.IcosahedronGeometry(0.45, 0);
    const scrubCount = 36;
    const scrubInst = new THREE.InstancedMesh(scrubGeo, scrubMat, scrubCount);
    let sPlaced = 0;
    tries = 0;
    while (sPlaced < scrubCount && tries < 500) {
      tries++;
      const a = rng() * Math.PI * 2;
      const dist = 9.0 + rng() * 24.0;
      const x = Math.sin(a) * dist;
      const z = Math.cos(a) * dist;
      if (Math.hypot(x, z - 7.65) < 4.2) continue;
      if (Math.abs(x) < 3.2 && z > -2 && z < 13.0) continue;

      const y = sampleDesertTerrainHeight(x, z);
      const s = 0.55 + rng() * 0.85;
      dummy.position.set(x, y + s * 0.25, z);
      dummy.rotation.set(0, rng() * Math.PI, 0);
      dummy.scale.set(s * 1.25, s * 0.65, s * 1.25);
      dummy.updateMatrix();
      scrubInst.setMatrixAt(sPlaced++, dummy.matrix);
    }
    scrubInst.count = sPlaced;
    scrubInst.instanceMatrix.needsUpdate = true;
    this.root.add(scrubInst);
  }

  private buildBlowingSand(textures: ProceduralTextureSet): void {
    const count = 850;
    const rng = mulberry32(771122);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rng() - 0.5) * 48;
      positions[i * 3 + 1] = 0.25 + rng() * 9.5;
      positions[i * 3 + 2] = (rng() - 0.5) * 48;

      seeds[i * 3] = 1.4 + rng() * 2.2;       // wind drift speed
      seeds[i * 3 + 1] = rng() * Math.PI * 2; // vertical wave phase
      seeds[i * 3 + 2] = 0.65 + rng() * 0.95; // grain size
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.dustUniforms = { uTime: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: this.dustUniforms.uTime,
        uMap: { value: textures.softParticleMap },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          p.x = mod(p.x + uTime * aSeed.x + 24.0, 48.0) - 24.0;
          p.y += sin(uTime * 1.2 + aSeed.y) * 0.35;
          p.z += cos(uTime * 0.6 + aSeed.y) * 0.45;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((46.0 * aSeed.z) / max(1.5, -mv.z), 1.4, 7.5);
          vAlpha = smoothstep(0.1, 1.2, p.y) * smoothstep(9.5, 6.5, p.y) * 0.48;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.04) discard;
          gl_FragColor = vec4(0.95, 0.78, 0.54, tex.a * vAlpha);
        }
      `,
    });

    const dust = new THREE.Points(geo, mat);
    dust.frustumCulled = false;
    this.root.add(dust);
  }

  public update(_dt: number, elapsed: number, gateEnergy: number): void {
    if (this.dustUniforms) {
      this.dustUniforms.uTime.value = elapsed;
    }
    if (this.skyUniforms) {
      this.skyUniforms.uTime.value = elapsed;
      this.skyUniforms.uGateGlow.value = gateEnergy;
    }
    if (this.sunLight) {
      this.sunLight.intensity = 2.55 - gateEnergy * 0.2;
    }
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
    disposeEnvironmentRoot(this.root, this.ownedTextures);
    this.ownedTextures.length = 0;
    this.dustUniforms = null;
    this.skyUniforms = null;
    this.sunLight = null;
    scene.fog = this.prevFog;
    scene.background = this.prevBg;
  }
}
