import * as THREE from 'three';
import { STARGATE_CENTER_Y, STARGATE_INNER_RADIUS } from './stargate';
import type { ProceduralTextureSet } from './textures';

/**
 * Parametric closed dome/column mesh along +Z (v = 0 at aperture base, v = 1 at vortex apex).
 * Stores unit radial direction (cos(theta), sin(theta)) in xy and longitudinal coordinate v in z
 * so the vertex shader can evaluate 100% seamless 3D periodic noise with ZERO UV seam.
 */
function createVortexColumnGeometry(radialSegs = 72, lengthSegs = 56): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= lengthSegs; iy++) {
    const v = iy / lengthSegs;
    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2;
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

/**
 * Seamless 2D + true 3D value noise & Fractal Brownian Motion (FBM).
 * Using 3D noise on (cos(theta), sin(theta), z) eliminates any azimuthal wrap seam on the kawoosh.
 */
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

float fbm2(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = rot * p * 2.02 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return s;
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

float fbm3(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise3(p);
    p = p * 2.05 + vec3(13.7, 29.3, 41.1);
    a *= 0.5;
  }
  return s;
}
`;

interface SprayParticle {
  angle: number;
  radialOffset: number;
  radialSpeed: number;
  zSpeed: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/**
 * Real-time WebGL / GLSL Stargate SG-1 Visual Effects Suite
 * Modeled directly against screen-accurate SG-1 frames (`research/references/kawoosh/`):
 *
 * 1. Event Horizon ("Puddle"): 100% OPAQUE (`transparent: false`, `depthWrite: true`) rich
 *    cerulean-blue liquid-water mirror with concentric outward-propagating wave rings, crisp
 *    silver-white central specular highlights, inward-snapping perimeter seal during ignition,
 *    and radial contraction collapse on shutdown.
 * 2. Unstable Vortex ("Kawoosh"): Seamless 3D-noise opaque pressurized liquid-water column
 *    erupting ~4.8m out of the sealed event horizon (concave trumpet base -> churning foaming
 *    water shaft -> rounded boiling nose -> tapering vacuum funnel retraction) + misty outer
 *    foam jacket + water spray droplets + dynamic cyan illumination.
 */
export class StargateVfx {
  public readonly group = new THREE.Group();

  // 100% Opaque Event Horizon
  private readonly horizonMesh: THREE.Mesh;
  private readonly horizonUniforms: {
    uTime: { value: number };
    uSealProgress: { value: number }; // 0 = empty, 0..1 = perimeter ring snapping inward, 1 = fully sealed opaque puddle
    uShockwave: { value: number };
    uShutdown: { value: number };
  };

  // Kawoosh Ignition Ring & Core Optical Flare
  private readonly flashMesh: THREE.Mesh;
  private readonly flashUniforms: {
    uTime: { value: number };
    uIntensity: { value: number };
    uRingRadius: { value: number };
  };

  // Seamless 3D Churning Liquid-Water Kawoosh Column (Opaque Core + Subtle Frothy Outer Mantle)
  private readonly vortexCoreMesh: THREE.Mesh;
  private readonly vortexMistMesh: THREE.Mesh;
  private readonly vortexUniforms: {
    uTime: { value: number };
    uExtend: { value: number };
    uRetractTaper: { value: number };
    uFlowPhase: { value: number };
    uMistAlpha: { value: number };
    uApertureR: { value: number };
  };

  // Spray & Droplet Particles
  private readonly sprayCount = 260;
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
  private vortexFlowPhase = 0;
  private shockwaveTimer = 10;
  private horizonSealed = false;
  private currentGateEnergy = 0;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'StargateVfx';
    this.group.position.set(0, STARGATE_CENTER_Y, 0);

    // --- 1. 100% OPAQUE LIQUID-WATER EVENT HORIZON ("PUDDLE") ---
    this.horizonUniforms = {
      uTime: { value: 0 },
      uSealProgress: { value: 0 },
      uShockwave: { value: 1.0 },
      uShutdown: { value: 0 },
    };

    const subdivHorizonGeo = this.createSubdividedDiskGeometry(STARGATE_INNER_RADIUS + 0.035, 72, 28);

    const horizonMat = new THREE.ShaderMaterial({
      transparent: false,
      depthWrite: true,
      side: THREE.DoubleSide,
      uniforms: this.horizonUniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uShockwave;
        uniform float uShutdown;
        varying vec2 vUvPos;
        varying vec3 vWorldPos;

        ${NOISE_GLSL}

        void main() {
          vec2 p = position.xy;
          float r = length(p) / ${STARGATE_INNER_RADIUS.toFixed(3)};
          vUvPos = p / ${STARGATE_INNER_RADIUS.toFixed(3)};

          float dirSign = mix(1.0, -2.4, smoothstep(0.0, 0.35, uShutdown));
          float radialWave = sin(r * 18.0 - uTime * 3.4 * dirSign) * 0.028 * (1.0 - r * 0.55);
          float orgWave = (fbm2(vUvPos * 2.4 + vec2(uTime * 0.24, -uTime * 0.19)) - 0.5) * 0.065;
          float shock = exp(-pow((r - uShockwave * 1.12) * 8.0, 2.0)) * (1.0 - uShockwave) * 0.15;

          float disp = (radialWave + orgWave + shock) * (1.0 - smoothstep(0.86, 1.0, r));
          vec3 displaced = vec3(position.x, position.y, position.z + disp);
          vec4 wp = modelMatrix * vec4(displaced, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uSealProgress;
        uniform float uShockwave;
        uniform float uShutdown;
        varying vec2 vUvPos;
        varying vec3 vWorldPos;

        ${NOISE_GLSL}

        float puddleHeight(vec2 uv, float t, float dirSign) {
          float r = length(uv);
          // Subtle concentric ripples broken up cleanly by organic multi-directional water swells
          // (matching event_horizon.sheet.png without hard bullseye rings)
          float ring1 = sin(r * 17.0 - t * 3.1 * dirSign) * 0.11 * (1.0 - r * 0.45);
          float ring2 = sin(r * 29.0 - t * 4.6 * dirSign + 1.3) * 0.055 * (1.0 - r * 0.55);
          vec2 warp = vec2(
            fbm2(uv * 2.5 + vec2(t * 0.22, -t * 0.17)),
            fbm2(uv * 2.5 + vec2(-t * 0.19, t * 0.24) + vec2(4.7, 2.3))
          );
          float swell = fbm2(uv * 4.6 + warp * 1.45 + vec2(t * 0.14, -t * 0.11));
          float chop = fbm2(uv * 11.0 + warp * 0.65 - vec2(t * 0.36, t * 0.28));
          return ring1 + ring2 + (swell - 0.5) * 0.82 + (chop - 0.5) * 0.36;
        }

        void main() {
          float r = length(vUvPos);
          if (r > 1.005 || uSealProgress <= 0.005) discard;

          // Ignition inward-sweeping perimeter seal (Frame 1-2 of SG-1 kawoosh):
          // Everything OUTSIDE the inward-contracting opening hole is immediately 100% opaque water!
          float openHoleR = max(0.0, 1.0 - uSealProgress);
          if (uSealProgress < 0.999 && r < openHoleR) discard;

          // Shutdown radial contraction collapse (100% opaque shrinking water disk)
          float collapseRadius = mix(1.02, 0.012, pow(clamp((uShutdown - 0.20) / 0.68, 0.0, 1.0), 2.1));
          if (uShutdown > 0.20 && r > collapseRadius) discard;
          if (uShutdown >= 0.96) discard;

          float dirSign = mix(1.0, -3.0, smoothstep(0.0, 0.28, uShutdown));
          float t = uTime;

          // Compute crisp liquid surface normals via finite differences
          float eps = 0.015;
          float hC = puddleHeight(vUvPos, t, dirSign);
          float hX = puddleHeight(vUvPos + vec2(eps, 0.0), t, dirSign);
          float hY = puddleHeight(vUvPos + vec2(0.0, eps), t, dirSign);
          vec3 N = normalize(vec3((hC - hX) * 3.1, (hC - hY) * 3.1, 1.0));
          if (!gl_FrontFacing) N.z = -N.z;

          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = abs(dot(N, V));

          // Glossy liquid-water specular highlights (crisp glinting reflections matching SG-1 puddle)
          vec3 L1 = normalize(vec3(0.25, 0.55, 0.80));
          vec3 L2 = normalize(vec3(-0.42, 0.32, 0.84));
          vec3 L3 = normalize(vec3(0.05, -0.22, 0.97));
          float s1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 55.0);
          float s2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 42.0);
          float s3 = pow(max(dot(N, normalize(L3 + V)), 0.0), 95.0);
          float glint = smoothstep(0.24, 0.82, s1 * 1.05 + s2 * 0.80 + s3 * 1.10);

          // Subtle subsurface caustic ribbons for watery depth
          vec2 pUv = vUvPos + V.xy * 0.055;
          float c1 = fbm2(pUv * 5.0 + vec2(t * 0.22, -t * 0.26));
          float c2 = fbm2(pUv * 6.4 - vec2(t * 0.24, t * 0.19) + vec2(2.7, 6.1));
          float caustic = pow(clamp(1.0 - abs(c1 - c2) * 3.8, 0.0, 1.0), 2.2);

          // Authentic SG-1 steel-cerulean -> bright center blue water palette (100% opaque!)
          vec3 edgeDeep = vec3(0.06, 0.20, 0.44);
          vec3 midWater = vec3(0.14, 0.41, 0.74);
          vec3 centerGlow = vec3(0.32, 0.68, 0.94);
          vec3 silverWhite = vec3(0.95, 0.99, 1.0);

          float radialCore = 1.0 - smoothstep(0.0, 0.88, r);
          vec3 col = mix(edgeDeep, midWater, clamp(0.42 + hC * 0.55 + radialCore * 0.35, 0.0, 1.0));
          col = mix(col, centerGlow, radialCore * 0.52 + caustic * 0.24);

          // Signature concentrated white-silver specular water-crest glints near center
          float centerBoost = mix(0.38, 1.48, 1.0 - smoothstep(0.0, 0.82, r));
          col += mix(centerGlow, silverWhite, 0.85) * glint * centerBoost * 1.15;
          // Soft luminous core bloom in middle of the puddle
          col += vec3(0.45, 0.78, 1.0) * exp(-r * r * 5.2) * 0.34;

          // Bright leading rim while perimeter ring is sealing inward during kawoosh ignition
          if (uSealProgress < 0.999) {
            float sealEdge = exp(-abs(r - openHoleR) * 26.0);
            col += silverWhite * sealEdge * 2.4;
          }

          // Concentric shockwave ring after kawoosh snaps back into puddle
          float shockRing = exp(-pow((r - uShockwave * 1.12) * 9.5, 2.0)) * (1.0 - uShockwave);
          col += silverWhite * shockRing * 1.45;

          // Subtle dark seating vignette right where the liquid meets the inner metal collar
          float collarSeat = smoothstep(1.005, 0.93, r);
          float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.6);
          col = col * (0.72 + 0.28 * collarSeat) + vec3(0.28, 0.72, 0.98) * fresnel * 0.22;

          // Bright contracting rim + central flash during shutdown
          if (uShutdown > 0.20) {
            float collapseRim = exp(-abs(r - collapseRadius) * 30.0);
            col += silverWhite * collapseRim * 2.0;
          }
          float endFlash = exp(-pow((uShutdown - 0.88) * 14.0, 2.0)) * exp(-r * 8.0);
          col += silverWhite * endFlash * 2.8;

          // Strictly opaque (alpha = 1.0) — nothing behind the Stargate can ever bleed through!
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.horizonMesh = new THREE.Mesh(subdivHorizonGeo, horizonMat);
    this.horizonMesh.visible = false;
    this.horizonMesh.renderOrder = 1;
    this.group.add(this.horizonMesh);

    // --- 2. IGNITION PERIMETER RING & CORE FLARE ---
    this.flashUniforms = {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uRingRadius: { value: 1.0 },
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
        uniform float uRingRadius;
        varying vec2 vPos;

        void main() {
          float r = length(vPos);
          if (r > 1.15 || uIntensity <= 0.004) discard;
          float ringGlow = exp(-pow((r - uRingRadius) * 14.0, 2.0));
          float coreFlare = exp(-r * 3.4) * (1.0 - smoothstep(0.15, 0.85, uRingRadius));
          // Subtle horizontal anamorphic lens streak on peak ignition
          float streak = exp(-abs(vPos.y) * 26.0) * exp(-abs(vPos.x) * 1.4) * (1.0 - uRingRadius) * 0.55;
          float e = (ringGlow * 1.3 + coreFlare * 1.5 + streak) * uIntensity;
          vec3 col = mix(vec3(0.22, 0.72, 1.0), vec3(0.96, 0.99, 1.0), clamp(e * 0.6, 0.0, 1.0));
          gl_FragColor = vec4(col * e, clamp(e, 0.0, 0.95));
        }
      `,
    });

    this.flashMesh = new THREE.Mesh(
      new THREE.CircleGeometry(STARGATE_INNER_RADIUS * 1.08, 64),
      flashMat,
    );
    this.flashMesh.position.z = 0.06;
    this.flashMesh.visible = false;
    this.flashMesh.renderOrder = 4;
    this.group.add(this.flashMesh);

    // --- 3. SEAMLESS 3D CHURNING LIQUID-WATER KAWOOSH COLUMN ---
    this.vortexUniforms = {
      uTime: { value: 0 },
      uExtend: { value: 0 },
      uRetractTaper: { value: 0 },
      uFlowPhase: { value: 0 },
      uMistAlpha: { value: 0 },
      uApertureR: { value: STARGATE_INNER_RADIUS * 0.95 },
    };

    const vortexGeo = createVortexColumnGeometry(72, 56);

    const buildVortexMat = (isOuterMist: boolean) =>
      new THREE.ShaderMaterial({
        transparent: isOuterMist,
        depthWrite: !isOuterMist,
        side: THREE.DoubleSide,
        blending: isOuterMist ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          ...this.vortexUniforms,
          uLayerScale: { value: isOuterMist ? 1.07 : 1.0 },
          uIsMist: { value: isOuterMist ? 1.0 : 0.0 },
        },
        vertexShader: /* glsl */ `
          uniform float uTime;
          uniform float uExtend;
          uniform float uRetractTaper;
          uniform float uFlowPhase;
          uniform float uApertureR;
          uniform float uLayerScale;
          uniform float uIsMist;

          varying vec3 vWorldPos;
          varying vec3 vSamplePos;
          varying float vLong;
          varying float vTurb;
          varying float vCrest;

          ${NOISE_GLSL}

          void main() {
            vec2 dirXY = position.xy; // Unit circle (cos theta, sin theta)
            float v = position.z;     // 0.0 = anchored flush in puddle, 1.0 = leading tip
            vLong = v;

            // Screen-accurate SG-1 Kawoosh silhouette (matching unstable_vortex.jpg):
            // 1) Concave liquid base flaring smoothly out of the sealed puddle (r = 0.88 -> 0.64)
            // 2) Thick, powerful, ragged pressurized water column (r = 0.64 -> 0.58, NO narrow pinched ball!)
            // 3) Turbulent foaming rounded front blast head at v = 0.78..1.0
            // 4) Tapering suction funnel during vacuum pullback
            float baseFlare = mix(0.88, 0.64, smoothstep(0.0, 0.16, v));
            float columnTaper = mix(0.64, 0.56, smoothstep(0.14, 0.82, v));
            float profile = mix(baseFlare, columnTaper, smoothstep(0.08, 0.24, v));
            float capClose = sqrt(max(0.0, 1.0 - pow(clamp((v - 0.74) / 0.26, 0.0, 1.0), 2.0)));
            float suctionPinch = mix(1.0, 1.0 - 0.66 * smoothstep(0.12, 0.92, v), uRetractTaper);

            float rNorm = profile * capClose * suctionPinch * uLayerScale;
            float rBase = uApertureR * rNorm;

            // TRUE 3D cartesian position for noise: dirXY * rNorm collapses smoothly to (0,0) at the tip,
            // eliminating BOTH the azimuthal UV seam AND the front apex pole-pinch artifact!
            vec3 sampleBase = vec3(dirXY * rNorm * 2.8, v * 4.4);
            vSamplePos = sampleBase;

            // Multi-scale chunky churning water billows (violent high-pressure liquid splash relief)
            float n1 = fbm3(sampleBase + vec3(0.0, 0.0, -uFlowPhase));
            float n2 = fbm3(sampleBase * 2.15 + vec3(7.1, 11.3, -uFlowPhase * 1.55));
            float n3 = fbm3(sampleBase * 4.2 + vec3(-4.3, 5.9, -uFlowPhase * 2.1));
            float turb = n1 * 0.50 + n2 * 0.34 + n3 * 0.16;
            vTurb = turb;
            vCrest = smoothstep(0.45, 0.76, turb);

            // Heavy jagged churning billows along shaft & front blast head
            float env = smoothstep(0.0, 0.12, v);
            float dispAmp = (0.76 + uIsMist * 0.32) * env * clamp(uExtend, 0.15, 1.0);
            float radialDisplace = (turb - 0.44) * dispAmp * (0.45 + 0.55 * capClose);
            float r = max(0.015, rBase + radialDisplace);

            float maxLen = 5.15 * uExtend;
            float axialBillow = (turb - 0.46) * 0.62 * env * uExtend;
            float z = pow(v, 0.90) * maxLen + axialBillow;

            vec3 p = vec3(dirXY * r, z);
            vec4 wp = modelMatrix * vec4(p, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uFlowPhase;
          uniform float uMistAlpha;
          uniform float uIsMist;

          varying vec3 vWorldPos;
          varying vec3 vSamplePos;
          varying float vLong;
          varying float vTurb;
          varying float vCrest;

          ${NOISE_GLSL}

          void main() {
            // Crisp churning water facet normals from displaced world-space derivatives
            vec3 dPdx = dFdx(vWorldPos);
            vec3 dPdy = dFdy(vWorldPos);
            vec3 N = normalize(cross(dPdx, dPdy));
            if (!gl_FrontFacing) N = -N;
            vec3 V = normalize(cameraPosition - vWorldPos);

            // High-frequency foaming water turbulence in seamless 3D cartesian coordinates (ZERO pole pinch!)
            float micro = fbm3(vSamplePos * 3.1 + vec3(2.4, -3.1, -uFlowPhase * 2.0));
            float froth = fbm3(vSamplePos * 6.2 + vec3(-5.2, 4.7, -uFlowPhase * 2.6));
            float foam = smoothstep(0.42, 0.74, vTurb * 0.50 + micro * 0.36 + froth * 0.24);
            float fineSpray = smoothstep(0.54, 0.80, micro * 0.55 + froth * 0.45 + vCrest * 0.25);

            // Directional winter moonlight + internal glow
            vec3 Lmoon = normalize(vec3(-0.35, 0.78, 0.52));
            vec3 Lfront = normalize(vec3(0.28, 0.32, 0.90));
            float diff = max(dot(N, Lmoon), 0.0) * 0.70 + max(dot(N, Lfront), 0.0) * 0.45;
            float spec = pow(max(dot(N, normalize(Lmoon + V)), 0.0), 36.0) * 0.85
                       + pow(max(dot(N, normalize(Lfront + V)), 0.0), 58.0) * 0.75;
            float fresnel = pow(1.0 - abs(dot(N, V)), 2.0);

            // Screen-accurate dense pressurized churning water palette (matching unstable_vortex.jpg):
            vec3 deepHollow = vec3(0.07, 0.16, 0.32);
            vec3 waterMid = vec3(0.20, 0.44, 0.70);
            vec3 brightAqua = vec3(0.52, 0.80, 0.95);
            vec3 crispFoam = vec3(0.93, 0.98, 1.0);

            float noseEnergy = smoothstep(0.55, 0.98, vLong) * 0.28;
            float baseBlend = (1.0 - smoothstep(0.0, 0.16, vLong)) * 0.22;

            vec3 col = mix(deepHollow, waterMid, clamp(0.26 + diff * 0.78 + baseBlend, 0.0, 1.0));
            col = mix(col, brightAqua, clamp(foam * 0.76 + fresnel * 0.34 + noseEnergy, 0.0, 1.0));
            col = mix(col, crispFoam, clamp(fineSpray * 0.62 + spec * 0.62 + fresnel * foam * 0.45, 0.0, 1.0));

            if (uIsMist > 0.5) {
              // Ragged frothy outer spray wisps around turbulent edges
              float mistMask = smoothstep(0.46, 0.82, fineSpray * 0.72 + froth * 0.35 + fresnel * 0.55);
              float collarFade = smoothstep(0.04, 0.18, vLong);
              float a = mistMask * collarFade * uMistAlpha * 0.42;
              if (a < 0.015) discard;
              gl_FragColor = vec4(mix(brightAqua, crispFoam, 0.72), a);
            } else {
              // 100% OPAQUE churning pressurized liquid water core
              gl_FragColor = vec4(col, 1.0);
            }
          }
        `,
      });

    this.vortexCoreMesh = new THREE.Mesh(vortexGeo, buildVortexMat(false));
    this.vortexMistMesh = new THREE.Mesh(vortexGeo, buildVortexMat(true));
    this.vortexCoreMesh.visible = false;
    this.vortexMistMesh.visible = false;
    this.vortexCoreMesh.renderOrder = 2;
    this.vortexMistMesh.renderOrder = 3;
    this.group.add(this.vortexCoreMesh, this.vortexMistMesh);

    // --- 4. KAWOOSH WATER SPRAY DROPLETS ---
    this.sprayPositions = new Float32Array(this.sprayCount * 3);
    this.sprayGeo = new THREE.BufferGeometry();
    this.sprayGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPositions, 3));
    this.sprayMat = new THREE.PointsMaterial({
      map: textures.softParticleMap,
      color: 0xbceeff,
      size: 0.20,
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
        radialOffset: 0.45 + ((i * 29) % 100) / 100 * 1.1,
        radialSpeed: 0.65 + ((i * 37) % 100) / 70,
        zSpeed: 2.8 + ((i * 53) % 100) / 26,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
      });
    }

    // --- 5. DYNAMIC EVENT HORIZON & VORTEX LIGHTS ---
    this.frontLight = new THREE.PointLight(0x3ec0ff, 0, 26, 1.5);
    this.frontLight.position.set(0, 0, 1.25);
    this.group.add(this.frontLight);

    this.backLight = new THREE.PointLight(0x2ca4f5, 0, 18, 1.6);
    this.backLight.position.set(0, 0, -1.25);
    this.group.add(this.backLight);

    this.vortexTipLight = new THREE.PointLight(0x7adfff, 0, 32, 1.35);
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

    for (let s = 0; s < radialSegs; s++) {
      const next = (s + 1) % radialSegs;
      indices.push(0, 1 + s, 1 + next);
    }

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
    this.vortexFlowPhase = 0;
    this.horizonSealed = false;
    this.horizonUniforms.uShutdown.value = 0;
    this.horizonUniforms.uSealProgress.value = 0.01;
    this.horizonMesh.visible = true;
    this.shockwaveTimer = 10;

    for (let i = 0; i < this.sprayCount; i++) {
      const p = this.sprayParticles[i];
      p.x = Math.cos(p.angle) * p.radialOffset;
      p.y = Math.sin(p.angle) * p.radialOffset;
      p.z = 0.1;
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
    this.horizonSealed = active;
    if (active) {
      this.horizonUniforms.uShutdown.value = 0;
      this.horizonUniforms.uSealProgress.value = 1.0;
      this.horizonMesh.visible = true;
    } else {
      this.horizonUniforms.uSealProgress.value = 0;
      this.horizonMesh.visible = false;
    }
  }

  public setShutdownProgress(progress01: number): void {
    const p = THREE.MathUtils.clamp(progress01, 0, 1);
    this.horizonUniforms.uShutdown.value = p;
    if (p >= 0.97) {
      this.horizonSealed = false;
      this.horizonUniforms.uSealProgress.value = 0;
      this.horizonMesh.visible = false;
    }
  }

  public resetImmediate(): void {
    this.kawooshActive = false;
    this.kawooshElapsed = 0;
    this.horizonSealed = false;
    this.horizonUniforms.uSealProgress.value = 0;
    this.horizonUniforms.uShutdown.value = 0;
    this.horizonMesh.visible = false;
    this.flashMesh.visible = false;
    this.vortexCoreMesh.visible = false;
    this.vortexMistMesh.visible = false;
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

      // Phase 1 (0.00 - 0.42s): Perimeter ring ignites & snaps inward, sealing the 100% OPAQUE puddle!
      const seal = THREE.MathUtils.smoothstep(t, 0.02, 0.40);
      this.horizonUniforms.uSealProgress.value = seal;
      this.horizonMesh.visible = seal > 0.005;
      if (seal >= 0.999) {
        this.horizonSealed = true;
      }

      if (t < 0.85) {
        const ringR = Math.max(0.0, 1.0 - seal);
        this.flashUniforms.uRingRadius.value = ringR;
        const rampUp = THREE.MathUtils.smoothstep(t, 0.0, 0.25);
        const rampDown = 1.0 - THREE.MathUtils.smoothstep(t, 0.36, 0.85);
        this.flashUniforms.uIntensity.value = rampUp * rampDown * 1.9;
        this.flashMesh.visible = this.flashUniforms.uIntensity.value > 0.01;
      } else {
        this.flashMesh.visible = false;
      }

      // Phases 2-4 (0.34 - 2.68s): Opaque churning pressurized water column erupts & snaps back
      if (t >= 0.34 && t < 2.70) {
        let extend = 0;
        let retractTaper = 0;
        let flowVel = 3.6;
        let mistAlpha = 1.0;

        if (t < 1.32) {
          // Explosive pressurized water-cannon surge
          const u = (t - 0.34) / 0.98;
          extend = 1.0 - Math.pow(1.0 - u, 2.8);
          retractTaper = 0.0;
          flowVel = 4.4;
          mistAlpha = THREE.MathUtils.smoothstep(t, 0.34, 0.52);
        } else if (t < 1.82) {
          // Turbulent apex boil
          const u = (t - 1.32) / 0.50;
          extend = 1.0 + Math.sin(u * Math.PI) * 0.035;
          retractTaper = u * 0.18;
          flowVel = 2.0 - u * 3.8;
          mistAlpha = 1.0;
        } else {
          // Rapid vacuum suction narrowing into a tapering stream back into the puddle
          const u = (t - 1.82) / 0.86;
          extend = Math.max(0.0, 1.0 - Math.pow(u, 1.7));
          retractTaper = Math.min(1.0, 0.18 + u * 0.95);
          flowVel = -6.2;
          mistAlpha = 1.0 - THREE.MathUtils.smoothstep(u, 0.65, 1.0);
        }

        this.vortexFlowPhase += flowVel * dt;
        this.vortexUniforms.uExtend.value = extend;
        this.vortexUniforms.uRetractTaper.value = retractTaper;
        this.vortexUniforms.uFlowPhase.value = this.vortexFlowPhase;
        this.vortexUniforms.uMistAlpha.value = mistAlpha;

        const showVortex = extend > 0.02;
        this.vortexCoreMesh.visible = showVortex;
        this.vortexMistMesh.visible = showVortex;

        vortexEnergy = extend * mistAlpha;
        this.vortexTipLight.position.z = 0.8 + extend * 3.5;
        this.vortexTipLight.intensity = 14.0 * vortexEnergy + this.flashUniforms.uIntensity.value * 7.5;

        // Animate glistening water droplets bursting around the shaft & sucking back in
        this.sprayPoints.visible = showVortex;
        const pullingBack = t >= 1.72;
        for (let i = 0; i < this.sprayCount; i++) {
          const p = this.sprayParticles[i];
          if (!pullingBack) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            p.vx *= 1 - dt * 1.4;
            p.vy *= 1 - dt * 1.4;
            p.vz *= 1 - dt * 0.8;
          } else {
            p.x = THREE.MathUtils.lerp(p.x, 0, Math.min(1, dt * 4.8));
            p.y = THREE.MathUtils.lerp(p.y, 0, Math.min(1, dt * 4.8));
            p.z = Math.max(0, p.z - dt * 7.5);
          }
          this.sprayPositions[i * 3] = p.x;
          this.sprayPositions[i * 3 + 1] = p.y;
          this.sprayPositions[i * 3 + 2] = p.z;
        }
        this.sprayGeo.attributes.position.needsUpdate = true;
        this.sprayMat.opacity = mistAlpha * 0.72;
      } else if (t >= 2.70) {
        if (this.vortexCoreMesh.visible) {
          // Vortex just snapped completely back into the plane — trigger concentric puddle shockwave!
          this.shockwaveTimer = 0;
        }
        this.vortexCoreMesh.visible = false;
        this.vortexMistMesh.visible = false;
        this.sprayPoints.visible = false;
        this.vortexTipLight.intensity = 0;
      }

      if (t >= 3.45) {
        this.kawooshActive = false;
        this.flashMesh.visible = false;
        this.vortexCoreMesh.visible = false;
        this.vortexMistMesh.visible = false;
        this.sprayPoints.visible = false;
        this.vortexTipLight.intensity = 0;
      }
    }

    if (this.shockwaveTimer < 1.0) {
      this.shockwaveTimer = Math.min(1.0, this.shockwaveTimer + dt * 1.05);
      this.horizonUniforms.uShockwave.value = this.shockwaveTimer;
    }

    const shutdownFade = 1.0 - THREE.MathUtils.smoothstep(this.horizonUniforms.uShutdown.value, 0.20, 0.92);
    const shimmer = 1.0 + Math.sin(elapsed * 3.7) * 0.06 + Math.sin(elapsed * 6.3 + 1.1) * 0.035;
    const puddleEnergy = (this.horizonSealed ? 1.0 : this.horizonUniforms.uSealProgress.value) * shutdownFade;

    this.frontLight.intensity = (puddleEnergy * 8.0 + vortexEnergy * 8.5) * shimmer;
    this.backLight.intensity = (puddleEnergy * 4.8 + vortexEnergy * 3.5) * shimmer;
    this.currentGateEnergy = Math.max(puddleEnergy, vortexEnergy);
  }
}
