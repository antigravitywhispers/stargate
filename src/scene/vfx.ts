import * as THREE from 'three';
import { STARGATE_CENTER_Y, STARGATE_INNER_RADIUS } from './stargate';
import type { ProceduralTextureSet } from './textures';

/**
 * Parametric closed dome/tube mesh along +Z (u = 0 at aperture ring, u = 1 at vortex apex)
 * used for the dual-layer churning "kawoosh" unstable vortex.
 */
function createVortexDomeGeometry(radialSegs = 60, lengthSegs = 44): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= lengthSegs; iy++) {
    const v = iy / lengthSegs; // 0 = collar at gate, 1 = apex tip
    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2;
      // Store unit cylinder angles in position; vertex shader shapes exact bell/mushroom profile!
      positions.push(Math.cos(theta), Math.sin(theta), v);
      uvs.push(u, v);
    }
  }

  const row = radialSegs + 1;
  for (let iy = 0; iy < lengthSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = rot * p * 2.04 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return s;
}
`;

interface SprayParticle {
  angle: number;
  radialSpeed: number;
  zSpeed: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
}

/**
 * Real-time WebGL/GLSL Stargate SG-1 Visual Effects Suite:
 * 1. Unstable Vortex ("Kawoosh") — ignition flash + dual-layer churning bell/mushroom jet + spray particles
 * 2. Event Horizon ("Puddle") — liquid-mercury/cerulean rippling surface with center specular blowout,
 *    parallax caustics, Fresnel rim glow, kawoosh landing shockwave, and inward radial shutdown collapse
 * 3. Dynamic front/back/moving cyan PointLights casting aquatic energy reflections onto the gate & snowy forest
 */
export class StargateVfx {
  public readonly group = new THREE.Group();

  // Event Horizon
  private readonly horizonMesh: THREE.Mesh;
  private readonly horizonUniforms: {
    uTime: { value: number };
    uOpacity: { value: number };
    uShockwave: { value: number };
    uShutdown: { value: number };
  };

  // Kawoosh Ignition Flash
  private readonly flashMesh: THREE.Mesh;
  private readonly flashUniforms: {
    uTime: { value: number };
    uIntensity: { value: number };
  };

  // Kawoosh Dual-Layer Vortex Shell
  private readonly vortexInnerMesh: THREE.Mesh;
  private readonly vortexOuterMesh: THREE.Mesh;
  private readonly vortexUniforms: {
    uTime: { value: number };
    uExtend: { value: number };
    uFlowSign: { value: number };
    uOpacity: { value: number };
    uApertureR: { value: number };
  };

  // Kawoosh Spray Particles
  private readonly sprayCount = 240;
  private readonly sprayParticles: SprayParticle[] = [];
  private readonly sprayPositions: Float32Array;
  private readonly sprayGeo: THREE.BufferGeometry;
  private readonly sprayMat: THREE.PointsMaterial;
  private readonly sprayPoints: THREE.Points;

  // Dynamic Scene Lights
  private readonly frontLight: THREE.PointLight;
  private readonly backLight: THREE.PointLight;
  private readonly vortexTipLight: THREE.PointLight;

  private kawooshActive = false;
  private kawooshElapsed = 0;
  private shockwaveTimer = 10;
  private horizonTargetOpacity = 0;
  private currentGateEnergy = 0;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'StargateVfx';
    this.group.position.set(0, STARGATE_CENTER_Y, 0);

    // --- 1. EVENT HORIZON ("PUDDLE") ---
    this.horizonUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uShockwave: { value: 1.0 },
      uShutdown: { value: 0 },
    };

    const horizonGeo = new THREE.CircleGeometry(STARGATE_INNER_RADIUS + 0.03, 72, 0, Math.PI * 2);
    // Add concentric rings via Polar-subdivided disc so vertex Z-wave displacement works smoothly!
    const subdivHorizonGeo = this.createSubdividedDiskGeometry(STARGATE_INNER_RADIUS + 0.03, 64, 24);
    horizonGeo.dispose();

    const horizonMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: this.horizonUniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uShockwave;
        uniform float uShutdown;
        varying vec2 vUvPos;
        varying vec3 vWorldPos;
        varying float vWaveH;

        ${NOISE_GLSL}

        void main() {
          vec2 p = position.xy;
          float r = length(p) / ${STARGATE_INNER_RADIUS.toFixed(3)};
          vUvPos = p / ${STARGATE_INNER_RADIUS.toFixed(3)};

          float dirSign = mix(1.0, -2.4, smoothstep(0.0, 0.35, uShutdown));
          float radialWave = sin(r * 16.0 - uTime * 3.8 * dirSign) * 0.032 * (1.0 - r * 0.65);
          float nWave = (fbm(vUvPos * 2.8 + vec2(uTime * 0.32, -uTime * 0.24)) - 0.5) * 0.085;
          float shock = exp(-pow((r - uShockwave * 1.15) * 7.5, 2.0)) * (1.0 - uShockwave) * 0.14;

          float disp = (radialWave + nWave + shock) * (1.0 - smoothstep(0.84, 1.0, r));
          vWaveH = disp;

          vec3 displaced = vec3(position.x, position.y, position.z + disp);
          vec4 wp = modelMatrix * vec4(displaced, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform float uShockwave;
        uniform float uShutdown;
        varying vec2 vUvPos;
        varying vec3 vWorldPos;
        varying float vWaveH;

        ${NOISE_GLSL}

        float puddleHeight(vec2 uv, float t, float dirSign) {
          float r = length(uv);
          float w1 = sin(r * 15.0 - t * 3.6 * dirSign) * 0.22;
          float w2 = sin(r * 27.0 - t * 5.2 * dirSign + 1.4) * 0.09;

          // Domain-warped organic liquid interference ripples
          vec2 q = vec2(
            fbm(uv * 2.3 + vec2(t * 0.22, -t * 0.18)),
            fbm(uv * 2.3 + vec2(-t * 0.19, t * 0.26) + vec2(5.2, 1.3))
          );
          float org = fbm(uv * 3.8 + q * 1.75 + vec2(t * 0.15, t * 0.11));
          return w1 + w2 + (org - 0.5) * 0.85;
        }

        void main() {
          if (uOpacity <= 0.002) discard;

          float r = length(vUvPos);
          if (r > 1.0) discard;

          // Shutdown radial contraction mask (1.0 -> 0.02) + central star flash
          float collapseRadius = mix(1.02, 0.015, pow(clamp((uShutdown - 0.22) / 0.65, 0.0, 1.0), 2.1));
          if (uShutdown > 0.22 && r > collapseRadius) discard;

          float dirSign = mix(1.0, -2.8, smoothstep(0.0, 0.3, uShutdown));
          float t = uTime;

          // Finite-difference surface normals for crisp liquid-mercury specular highlights
          float eps = 0.018;
          float hC = puddleHeight(vUvPos, t, dirSign);
          float hX = puddleHeight(vUvPos + vec2(eps, 0.0), t, dirSign);
          float hY = puddleHeight(vUvPos + vec2(0.0, eps), t, dirSign);
          vec3 N = normalize(vec3((hC - hX) * 2.8, (hC - hY) * 2.8, 1.0));
          if (!gl_FrontFacing) N.z = -N.z;

          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = abs(dot(N, V));

          // Subsurface parallax caustics for watery interior depth
          vec2 parallaxUv = vUvPos + V.xy * 0.085;
          float c1 = fbm(parallaxUv * 5.2 + vec2(t * 0.25, -t * 0.31));
          float c2 = fbm(parallaxUv * 6.8 - vec2(t * 0.28, t * 0.21) + vec2(3.1, 7.4));
          float caustic = pow(clamp(1.0 - abs(c1 - c2) * 3.4, 0.0, 1.0), 2.4);

          // Mercury-water specular highlights from 3 virtual overhead/front lights
          vec3 L1 = normalize(vec3(0.35, 0.65, 0.72));
          vec3 L2 = normalize(vec3(-0.55, 0.40, 0.70));
          vec3 L3 = normalize(vec3(0.0, -0.35, 0.92));
          float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 75.0);
          float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 50.0);
          float spec3 = pow(max(dot(N, normalize(L3 + V)), 0.0), 120.0);
          float spec = spec1 * 1.25 + spec2 * 0.75 + spec3 * 1.1;

          // Classic SG-1 "center blow-out" trick so wave peaks near the middle shimmer white-hot
          float centerBoost = mix(0.45, 1.55, 1.0 - smoothstep(0.0, 0.80, r));

          // Base cerulean / cobalt / electric cyan water palette
          vec3 deepBlue = vec3(0.025, 0.14, 0.50);
          vec3 midBlue = vec3(0.08, 0.48, 0.92);
          vec3 brightCyan = vec3(0.38, 0.85, 1.0);
          vec3 whiteHot = vec3(0.95, 0.99, 1.0);

          float waveShade = clamp(hC * 0.65 + 0.55, 0.0, 1.0);
          vec3 col = mix(deepBlue, midBlue, waveShade);
          col = mix(col, brightCyan, clamp(caustic * 0.68 + waveShade * 0.22, 0.0, 1.0));

          // Add mercury specular & center highlight blowout
          col += mix(brightCyan, whiteHot, 0.78) * spec * centerBoost * 1.35;
          col += brightCyan * caustic * centerBoost * 0.38;

          // Kawoosh landing shockwave ring
          float shockRing = exp(-pow((r - uShockwave * 1.15) * 9.0, 2.0)) * (1.0 - uShockwave);
          col += whiteHot * shockRing * 1.6;

          // Fresnel grazing rim + aperture seating halo
          float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.4);
          float outerHalo = smoothstep(0.82, 0.99, r);
          col += brightCyan * (fresnel * 0.45 + outerHalo * 0.35);

          // Leading bright rim during radial shutdown collapse
          if (uShutdown > 0.22) {
            float rimDist = abs(r - collapseRadius);
            float collapseRim = exp(-rimDist * 28.0);
            col += whiteHot * collapseRim * 1.8;
          }

          // Central vanishing star flash at end of shutdown
          float endFlash = exp(-pow((uShutdown - 0.87) * 14.0, 2.0)) * exp(-r * 9.0);
          col += whiteHot * endFlash * 3.0;

          float alpha = uOpacity * (0.86 + clamp(spec * 0.25 + caustic * 0.12 + outerHalo * 0.14, 0.0, 0.14));
          alpha *= smoothstep(1.0, 0.96, r);
          if (uShutdown > 0.88) {
            alpha *= 1.0 - smoothstep(0.88, 1.0, uShutdown);
          }

          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.97));
        }
      `,
    });

    this.horizonMesh = new THREE.Mesh(subdivHorizonGeo, horizonMat);
    this.horizonMesh.visible = false;
    this.horizonMesh.renderOrder = 2;
    this.group.add(this.horizonMesh);

    // --- 2. IGNITION FLASH DISC (Phase 1 of Kawoosh) ---
    this.flashUniforms = {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
    };

    const flashMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: this.flashUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vPos = position.xy / ${STARGATE_INNER_RADIUS.toFixed(3)};
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vPos;

        ${NOISE_GLSL}

        void main() {
          float r = length(vPos);
          if (r > 1.15 || uIntensity <= 0.005) discard;
          float ang = atan(vPos.y, vPos.x);
          float streaks = fbm(vec2(ang * 4.0, r * 3.0 - uTime * 9.0));
          float core = exp(-r * 2.1);
          float rim = exp(-pow((r - 0.88) * 6.0, 2.0));
          float e = (core * 1.45 + rim * 0.85 + streaks * 0.55) * uIntensity;
          vec3 col = mix(vec3(0.20, 0.78, 1.0), vec3(1.0, 1.0, 1.0), clamp(core * 1.1, 0.0, 1.0));
          gl_FragColor = vec4(col * e, clamp(e, 0.0, 1.0));
        }
      `,
    });

    this.flashMesh = new THREE.Mesh(
      new THREE.CircleGeometry(STARGATE_INNER_RADIUS * 1.08, 48),
      flashMat,
    );
    this.flashMesh.position.z = 0.04;
    this.flashMesh.visible = false;
    this.flashMesh.renderOrder = 4;
    this.group.add(this.flashMesh);

    // --- 3. DUAL-LAYER KAWOOSH UNSTABLE VORTEX MESH ---
    this.vortexUniforms = {
      uTime: { value: 0 },
      uExtend: { value: 0 },
      uFlowSign: { value: 1.0 },
      uOpacity: { value: 0 },
      uApertureR: { value: STARGATE_INNER_RADIUS * 0.96 },
    };

    const vortexGeo = createVortexDomeGeometry(58, 42);

    const buildVortexMat = (isOuterFroth: boolean) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: isOuterFroth ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          ...this.vortexUniforms,
          uLayerScale: { value: isOuterFroth ? 1.10 : 0.96 },
          uIsFroth: { value: isOuterFroth ? 1.0 : 0.0 },
        },
        vertexShader: /* glsl */ `
          uniform float uTime;
          uniform float uExtend;
          uniform float uFlowSign;
          uniform float uApertureR;
          uniform float uLayerScale;
          uniform float uIsFroth;

          varying vec2 vUv;
          varying vec3 vNormalDir;
          varying vec3 vViewDir;
          varying float vTurb;

          ${NOISE_GLSL}

          void main() {
            vUv = uv;
            float u = uv.x;
            float v = uv.y; // 0 = gate aperture collar, 1 = forward apex cap

            vec2 dirXY = position.xy;
            // Bell / mushroom-cap radial profile matching GVFX 120fps water-cannon plume:
            // Starts seated in aperture, pinches slightly at collar, flares into billowing turbulent mushroom crest, closes smoothly at apex
            float collarPinch = mix(1.0, 0.56, smoothstep(0.0, 0.24, v));
            float bellFlare = 0.56 + 0.50 * sin(clamp((v - 0.14) / 0.72, 0.0, 1.0) * 3.14159);
            float baseProfile = mix(collarPinch, bellFlare, smoothstep(0.15, 0.42, v));
            // Smooth rounded front cap closure at v -> 1
            float capClose = sqrt(max(0.0, 1.0 - pow(clamp((v - 0.76) / 0.24, 0.0, 1.0), 2.0)));
            float r = uApertureR * baseProfile * capClose * uLayerScale;

            // Scrolling billowing water/plasma turbulence
            float flowCoord = v * 4.4 - uTime * 3.6 * uFlowSign;
            float n1 = fbm(vec2(u * 5.0 + sin(v * 6.0) * 0.2, flowCoord));
            float n2 = fbm(vec2(u * 9.0 - uTime * 1.1, flowCoord * 1.65 + 3.7));
            float turb = (n1 * 0.65 + n2 * 0.35);
            vTurb = turb;

            float env = sin(v * 3.14159);
            float radialDisplace = (turb - 0.46) * (0.68 + uIsFroth * 0.34) * env * clamp(uExtend, 0.2, 1.2);
            r = max(0.02, r + radialDisplace);

            float maxLen = 4.35 * uExtend;
            float z = pow(v, 0.88) * maxLen + (turb - 0.5) * 0.38 * env * uExtend;

            vec3 p = vec3(dirXY * r, z);
            vec4 wp = modelMatrix * vec4(p, 1.0);

            // Approximate outward normal for Fresnel shading
            vec3 approxN = normalize(vec3(dirXY * (1.0 - v * 0.55), v * 0.85 + 0.12));
            vNormalDir = normalize(mat3(modelMatrix) * approxN);
            vViewDir = normalize(cameraPosition - wp.xyz);

            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uFlowSign;
          uniform float uOpacity;
          uniform float uIsFroth;

          varying vec2 vUv;
          varying vec3 vNormalDir;
          varying vec3 vViewDir;
          varying float vTurb;

          ${NOISE_GLSL}

          void main() {
            if (uOpacity <= 0.004) discard;
            float v = vUv.y;

            float flow = v * 5.5 - uTime * 4.8 * uFlowSign;
            float vein1 = fbm(vec2(vUv.x * 8.0, flow));
            float vein2 = fbm(vec2(vUv.x * 14.0 + 2.3, flow * 1.45 - 1.9));
            float ridge = pow(clamp(1.0 - abs(vein1 - vein2) * 3.2, 0.0, 1.0), 2.0);

            float fresnel = pow(1.0 - abs(dot(normalize(vNormalDir), normalize(vViewDir))), 2.2);

            vec3 deepCobalt = vec3(0.03, 0.16, 0.62);
            vec3 electricCyan = vec3(0.24, 0.80, 1.0);
            vec3 whiteCore = vec3(0.96, 0.99, 1.0);

            vec3 col = mix(deepCobalt, electricCyan, clamp(vTurb * 0.85 + ridge * 0.55, 0.0, 1.0));
            col = mix(col, whiteCore, clamp(fresnel * 0.65 + ridge * 0.52 + smoothstep(0.62, 0.98, v) * 0.35, 0.0, 1.0));

            // Fade cleanly right at the gate collar so there is no hard geometric seam
            float collarFade = smoothstep(0.0, 0.08, v);

            if (uIsFroth > 0.5) {
              float frothMask = smoothstep(0.36, 0.86, vTurb * 0.7 + ridge * 0.5 + fresnel * 0.45);
              float a = frothMask * collarFade * uOpacity * 0.72;
              gl_FragColor = vec4(col * 1.35, a);
            } else {
              float a = (0.58 + fresnel * 0.32 + ridge * 0.22) * collarFade * uOpacity;
              gl_FragColor = vec4(col * 1.1, clamp(a, 0.0, 0.95));
            }
          }
        `,
      });

    this.vortexInnerMesh = new THREE.Mesh(vortexGeo, buildVortexMat(false));
    this.vortexOuterMesh = new THREE.Mesh(vortexGeo, buildVortexMat(true));
    this.vortexInnerMesh.visible = false;
    this.vortexOuterMesh.visible = false;
    this.vortexInnerMesh.renderOrder = 3;
    this.vortexOuterMesh.renderOrder = 4;
    this.group.add(this.vortexInnerMesh, this.vortexOuterMesh);

    // --- 4. KAWOOSH WATER/PLASMA SPRAY PARTICLES ---
    this.sprayPositions = new Float32Array(this.sprayCount * 3);
    this.sprayGeo = new THREE.BufferGeometry();
    this.sprayGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPositions, 3));
    this.sprayMat = new THREE.PointsMaterial({
      map: textures.softParticleMap,
      color: 0x9ae8ff,
      size: 0.26,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sprayPoints = new THREE.Points(this.sprayGeo, this.sprayMat);
    this.sprayPoints.visible = false;
    this.sprayPoints.renderOrder = 5;
    this.group.add(this.sprayPoints);

    for (let i = 0; i < this.sprayCount; i++) {
      this.sprayParticles.push({
        angle: (i / this.sprayCount) * Math.PI * 2 + Math.sin(i * 12.7) * 0.4,
        radialSpeed: 0.9 + ((i * 37) % 100) / 48,
        zSpeed: 2.2 + ((i * 53) % 100) / 28,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 1,
      });
    }

    // --- 5. DYNAMIC EVENT HORIZON & VORTEX SCENE LIGHTS ---
    this.frontLight = new THREE.PointLight(0x3dc4ff, 0, 26, 1.5);
    this.frontLight.position.set(0, 0, 1.25);
    this.group.add(this.frontLight);

    this.backLight = new THREE.PointLight(0x2ca4f5, 0, 18, 1.6);
    this.backLight.position.set(0, 0, -1.25);
    this.group.add(this.backLight);

    this.vortexTipLight = new THREE.PointLight(0x88e6ff, 0, 32, 1.35);
    this.vortexTipLight.position.set(0, 0, 2.0);
    this.group.add(this.vortexTipLight);
  }

  private createSubdividedDiskGeometry(radius: number, radialSegs: number, rings: number): THREE.BufferGeometry {
    const positions: number[] = [0, 0, 0];
    const indices: number[] = [];

    for (let r = 1; r <= rings; r++) {
      const dist = (r / rings) * radius;
      for (let s = 0; s < radialSegs; s++) {
        const a = (s / radialSegs) * Math.PI * 2;
        positions.push(Math.cos(a) * dist, Math.sin(a) * dist, 0);
      }
    }

    // Center fan
    for (let s = 0; s < radialSegs; s++) {
      const next = (s + 1) % radialSegs;
      indices.push(0, 1 + s, 1 + next);
    }

    // Concentric quads
    for (let r = 1; r < rings; r++) {
      const ringStart = 1 + (r - 1) * radialSegs;
      const nextStart = 1 + r * radialSegs;
      for (let s = 0; s < radialSegs; s++) {
        const sNext = (s + 1) % radialSegs;
        const a = ringStart + s;
        const b = ringStart + sNext;
        const c = nextStart + s;
        const d = nextStart + sNext;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    return geo;
  }

  public triggerKawoosh(): void {
    this.kawooshActive = true;
    this.kawooshElapsed = 0;
    this.horizonUniforms.uShutdown.value = 0;
    this.horizonTargetOpacity = 0;
    this.shockwaveTimer = 10;

    // Reset spray particles at the inner gate aperture
    for (let i = 0; i < this.sprayCount; i++) {
      const p = this.sprayParticles[i];
      const r0 = 0.25 + ((i * 29) % 100) / 100 * (STARGATE_INNER_RADIUS * 0.65);
      p.x = Math.cos(p.angle) * r0;
      p.y = Math.sin(p.angle) * r0;
      p.z = 0.08;
      p.vx = Math.cos(p.angle) * p.radialSpeed;
      p.vy = Math.sin(p.angle) * p.radialSpeed;
      p.vz = p.zSpeed;
      this.sprayPositions[i * 3] = p.x;
      this.sprayPositions[i * 3 + 1] = p.y;
      this.sprayPositions[i * 3 + 2] = p.z;
    }
    this.sprayGeo.attributes.position.needsUpdate = true;
  }

  public setEventHorizonActive(active: boolean): void {
    this.horizonTargetOpacity = active ? 1 : 0;
    if (active) {
      this.horizonUniforms.uShutdown.value = 0;
      this.horizonMesh.visible = true;
    }
  }

  public setShutdownProgress(progress01: number): void {
    const p = THREE.MathUtils.clamp(progress01, 0, 1);
    this.horizonUniforms.uShutdown.value = p;
    if (p >= 1.0) {
      this.horizonTargetOpacity = 0;
      this.horizonUniforms.uOpacity.value = 0;
      this.horizonMesh.visible = false;
    }
  }

  public resetImmediate(): void {
    this.kawooshActive = false;
    this.kawooshElapsed = 0;
    this.horizonTargetOpacity = 0;
    this.horizonUniforms.uOpacity.value = 0;
    this.horizonUniforms.uShutdown.value = 0;
    this.horizonMesh.visible = false;
    this.flashMesh.visible = false;
    this.vortexInnerMesh.visible = false;
    this.vortexOuterMesh.visible = false;
    this.sprayPoints.visible = false;
    this.frontLight.intensity = 0;
    this.backLight.intensity = 0;
    this.vortexTipLight.intensity = 0;
    this.currentGateEnergy = 0;
  }

  public getGateEnergy(): number {
    return this.currentGateEnergy;
  }

  public update(dt: number, elapsed: number): void {
    this.horizonUniforms.uTime.value = elapsed;
    this.flashUniforms.uTime.value = elapsed;
    this.vortexUniforms.uTime.value = elapsed;

    let vortexEnergy = 0;

    if (this.kawooshActive) {
      this.kawooshElapsed += dt;
      const t = this.kawooshElapsed;

      // Phase 1: Ignition Flash (0.00 - 0.55 s, peaks sharply at 0.32 s)
      if (t < 0.70) {
        const rampUp = THREE.MathUtils.smoothstep(t, 0.0, 0.30);
        const rampDown = 1.0 - THREE.MathUtils.smoothstep(t, 0.32, 0.70);
        this.flashUniforms.uIntensity.value = rampUp * rampDown * 2.2;
        this.flashMesh.visible = this.flashUniforms.uIntensity.value > 0.01;
      } else {
        this.flashMesh.visible = false;
      }

      // Phases 2-4: Vortex Eruption (0.28 - 1.25s), Apex Churn (1.25 - 1.75s), Suction (1.75 - 2.68s)
      if (t >= 0.25 && t < 2.72) {
        let extend = 0;
        let flowSign = 1.0;
        let opacity = 1.0;

        if (t < 1.25) {
          const u = (t - 0.25) / 1.0;
          // Explosive quartic ease-out jet
          extend = 1.0 - Math.pow(1.0 - u, 3.2);
          flowSign = 1.25;
          opacity = THREE.MathUtils.smoothstep(t, 0.25, 0.42);
        } else if (t < 1.75) {
          const u = (t - 1.25) / 0.5;
          extend = 1.0 + Math.sin(u * Math.PI) * 0.04;
          flowSign = 0.55 - u * 0.9;
          opacity = 1.0;
        } else {
          const u = (t - 1.75) / 0.95;
          // Rapid vacuum suction straight back into the ring plane
          extend = Math.max(0.0, 1.0 - Math.pow(u, 1.85));
          flowSign = -2.1;
          opacity = 1.0 - THREE.MathUtils.smoothstep(u, 0.72, 1.0);
        }

        this.vortexUniforms.uExtend.value = extend;
        this.vortexUniforms.uFlowSign.value = flowSign;
        this.vortexUniforms.uOpacity.value = opacity;
        this.vortexInnerMesh.visible = true;
        this.vortexOuterMesh.visible = true;

        vortexEnergy = extend * opacity;
        this.vortexTipLight.position.z = 0.7 + extend * 3.1;
        this.vortexTipLight.intensity = 16.0 * vortexEnergy + this.flashUniforms.uIntensity.value * 9.0;

        // Animate spray particles outward during eruption, then suck back into gate!
        this.sprayPoints.visible = true;
        const pullingBack = t >= 1.65;
        for (let i = 0; i < this.sprayCount; i++) {
          const p = this.sprayParticles[i];
          if (!pullingBack) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            p.vx *= 1 - dt * 1.4;
            p.vy *= 1 - dt * 1.4;
            p.vz *= 1 - dt * 0.9;
          } else {
            // Pull back straight into aperture center
            p.x = THREE.MathUtils.lerp(p.x, 0, Math.min(1, dt * 4.5));
            p.y = THREE.MathUtils.lerp(p.y, 0, Math.min(1, dt * 4.5));
            p.z = Math.max(0, p.z - dt * 6.8);
          }
          this.sprayPositions[i * 3] = p.x;
          this.sprayPositions[i * 3 + 1] = p.y;
          this.sprayPositions[i * 3 + 2] = p.z;
        }
        this.sprayGeo.attributes.position.needsUpdate = true;
        this.sprayMat.opacity = opacity * 0.85;
      } else if (t >= 2.72) {
        this.vortexInnerMesh.visible = false;
        this.vortexOuterMesh.visible = false;
        this.sprayPoints.visible = false;
        this.vortexTipLight.intensity = 0;
      }

      // Reveal Event Horizon seamlessly as the vortex lands back into z = 0
      if (t >= 2.25 && this.horizonTargetOpacity < 1) {
        this.horizonTargetOpacity = 1;
        this.horizonMesh.visible = true;
        this.shockwaveTimer = 0;
      }

      if (t >= 3.45) {
        this.kawooshActive = false;
        this.flashMesh.visible = false;
        this.vortexInnerMesh.visible = false;
        this.vortexOuterMesh.visible = false;
        this.sprayPoints.visible = false;
        this.vortexTipLight.intensity = 0;
      }
    }

    // Shockwave ring decay across the flat puddle right after Kawoosh lands
    if (this.shockwaveTimer < 1.0) {
      this.shockwaveTimer = Math.min(1.0, this.shockwaveTimer + dt * 1.05);
      this.horizonUniforms.uShockwave.value = this.shockwaveTimer;
    }

    // Smooth puddle opacity fade-in
    const curOp = this.horizonUniforms.uOpacity.value;
    const nextOp = THREE.MathUtils.lerp(curOp, this.horizonTargetOpacity, Math.min(1, dt * 6.5));
    this.horizonUniforms.uOpacity.value = nextOp;
    if (nextOp > 0.004 && this.horizonUniforms.uShutdown.value < 0.99) {
      this.horizonMesh.visible = true;
    }

    // Gently shimmering cyan-blue aquatic spill light on the gate ring & snow
    const shutdownFade = 1.0 - THREE.MathUtils.smoothstep(this.horizonUniforms.uShutdown.value, 0.25, 0.92);
    const shimmer = 1.0 + Math.sin(elapsed * 3.7) * 0.07 + Math.sin(elapsed * 6.3 + 1.1) * 0.04;
    const puddleEnergy = nextOp * shutdownFade;

    this.frontLight.intensity = (puddleEnergy * 8.5 + vortexEnergy * 10.0) * shimmer;
    this.backLight.intensity = (puddleEnergy * 5.2 + vortexEnergy * 4.0) * shimmer;
    this.currentGateEnergy = Math.max(puddleEnergy, vortexEnergy);
  }
}
