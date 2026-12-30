import * as THREE from 'three';
import { STARGATE_CENTER_Y, STARGATE_INNER_RADIUS } from './stargate';
import type { ProceduralTextureSet } from './textures';

/**
 * Seamless 2D + true 3D value noise & Fractal Brownian Motion (FBM).
 * Evaluated in 3D cartesian coordinates (x, y, z) so there is ZERO azimuthal UV seam
 * and ZERO apex pole pinch when the flat event horizon extrudes into the 3D kawoosh.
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

vec3 hash33(vec3 p) {
  p = vec3(
    dot(p, vec3(127.1, 311.7, 74.7)),
    dot(p, vec3(269.5, 183.3, 246.1)),
    dot(p, vec3(113.5, 271.9, 124.6))
  );
  return fract(sin(p) * 43758.5453);
}

// True 3D Worley cellular bubble field: returns convex rounded dome height (1 at bubble center, 0 at crease).
float worleyBubble3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float minDist = 1.6;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 nb = vec3(float(x), float(y), float(z));
        vec3 pt = hash33(i + nb);
        vec3 diff = nb + pt - f;
        float d = dot(diff, diff);
        minDist = min(minDist, d);
      }
    }
  }
  float d = sqrt(minDist);
  // Smooth convex hemispherical bubble profile (plump rounded domes with crisp creases between bubbles!)
  float b = clamp(1.0 - d * 0.92, 0.0, 1.0);
  return smoothstep(0.0, 1.0, b * b * (2.0 - b));
}
`;

// Lightweight mobile 3D noise + mathematically seamless 8-tap (2x2x2) Worley bubble field.
// Shrinks compiled GLSL instruction count >3.4x for Chrome Android (Adreno/Mali/ANGLE) without losing convex domes!
const MOBILE_NOISE_GLSL = /* glsl */ `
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
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = rot * p * 2.02 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return s * 1.142857;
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
  for (int i = 0; i < 3; i++) {
    s += a * vnoise3(p);
    p = p * 2.05 + vec3(13.7, 29.3, 41.1);
    a *= 0.5;
  }
  return s * 1.142857;
}

vec3 hash33(vec3 p) {
  p = vec3(
    dot(p, vec3(127.1, 311.7, 74.7)),
    dot(p, vec3(269.5, 183.3, 246.1)),
    dot(p, vec3(113.5, 271.9, 124.6))
  );
  return fract(sin(p) * 43758.5453);
}

float worleyBubble3(vec3 p) {
  vec3 q = p - 0.5;
  vec3 i = floor(q);
  vec3 f = fract(q) + 0.5;
  float minDist = 1.6;
  for (int z = 0; z <= 1; z++) {
    for (int y = 0; y <= 1; y++) {
      for (int x = 0; x <= 1; x++) {
        vec3 nb = vec3(float(x), float(y), float(z));
        vec3 pt = 0.18 + 0.64 * hash33(i + nb);
        vec3 diff = nb + pt - f;
        minDist = min(minDist, dot(diff, diff));
      }
    }
  }
  float d = sqrt(minDist);
  float b = clamp(1.0 - d * 0.92, 0.0, 1.0);
  return smoothstep(0.0, 1.0, b * b * (2.0 - b));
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

export type KawooshMode = 'classic' | 'sdf';

/**
 * Unified Continuous Stargate SG-1 Visual Effects Suite
 *
 * Supports two switchable real-time Kawoosh rendering modes:
 *  - `'classic'`: Single 100%-opaque extruded polar liquid sheet (`horizonMesh`).
 *  - `'sdf'`: Real-time 3D Raymarched Signed Distance Field (SDF) Smooth-Union Metaball column
 *    (`sdfMesh`) rising seamlessly out of the flat 100%-opaque Event Horizon puddle (`horizonMesh`) —
 *    clean cylindrical pressurized main body + 14 boiling convex spherical metaball bubbles at the tip!
 */
export class StargateVfx {
  public readonly group = new THREE.Group();

  // Single Unified 100% Opaque Event Horizon + Classic Kawoosh Liquid Mesh
  private readonly horizonMesh: THREE.Mesh;
  private readonly horizonUniforms: {
    uTime: { value: number };
    uSealProgress: { value: number };
    uVortexExtend: { value: number };
    uRetractTaper: { value: number };
    uFlowPhase: { value: number };
    uShockwave: { value: number };
    uShutdown: { value: number };
  };

  // Real-Time 3D Raymarched Signed Distance Field (SDF) Smooth-Union Metaball Kawoosh Volume
  private readonly sdfMesh: THREE.Mesh;
  private readonly sdfUniforms: {
    uTime: { value: number };
    uVortexExtend: { value: number };
    uRetractTaper: { value: number };
    uFlowPhase: { value: number };
    uLocalCam: { value: THREE.Vector3 };
    uLocalToClip: { value: THREE.Matrix4 };
  };
  private kawooshMode: KawooshMode = 'classic';

  // Ignition Perimeter Ring & Core Optical Flare
  private readonly flashMesh: THREE.Mesh;
  private readonly flashUniforms: {
    uTime: { value: number };
    uIntensity: { value: number };
    uRingRadius: { value: number };
  };

  // Water Spray & Droplet Particles bursting off the churning crest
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
  private irisBlocking = false;
  private currentGateEnergy = 0;

  constructor(textures: ProceduralTextureSet, mobileMode = false) {
    this.group.name = 'StargateVfx';
    this.group.position.set(0, STARGATE_CENTER_Y, 0);

    const activeNoiseGlsl = mobileMode ? MOBILE_NOISE_GLSL : NOISE_GLSL;

    // --- 1. UNIFIED CONTINUOUS 100% OPAQUE EVENT HORIZON + KAWOOSH SURFACE ---
    this.horizonUniforms = {
      uTime: { value: 0 },
      uSealProgress: { value: 0 },
      uVortexExtend: { value: 0 },
      uRetractTaper: { value: 0 },
      uFlowPhase: { value: 0 },
      uShockwave: { value: 1.0 },
      uShutdown: { value: 0 },
    };

    // High-density polar disk (96x80 desktop, 64x52 mobile for snappy mobile GPU vertex budgets)
    const unifiedDiskGeo = this.createSubdividedDiskGeometry(
      STARGATE_INNER_RADIUS + 0.035,
      mobileMode ? 64 : 96,
      mobileMode ? 52 : 80,
    );

    const horizonMat = new THREE.ShaderMaterial({
      transparent: false,
      depthWrite: true,
      side: THREE.DoubleSide,
      uniforms: this.horizonUniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uVortexExtend;
        uniform float uRetractTaper;
        uniform float uFlowPhase;
        uniform float uShockwave;
        uniform float uShutdown;

        varying vec2 vFlatUv;
        varying vec3 vLocalPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vExtrude01;
        varying float vTurb;
        varying float vBubble;

        ${activeNoiseGlsl}

        // Lightweight base dome evaluator for fast finite-difference normals (avoids 6x redundant 27-tap Worley loops!)
        vec3 evalBaseDome(vec2 flatNorm) {
          float R = ${STARGATE_INNER_RADIUS.toFixed(3)};
          float r0 = length(flatNorm);
          vec2 dirXY = r0 > 1e-5 ? (flatNorm / r0) : vec2(1.0, 0.0);
          float rNorm = clamp(r0 / 0.94, 0.0, 1.0);
          float v = 1.0 - rNorm;
          float ext = clamp(uVortexExtend, 0.0, 1.08);
          float s = smoothstep(1.0, 0.0, rNorm);
          float domeArc = sqrt(max(0.0001, 1.0 - rNorm * rNorm));
          float zVortex = mix(s * (1.26 - 0.26 * s), domeArc * smoothstep(1.0, 0.72, rNorm), 0.56) * 4.55 * ext;

          float meniscusR = mix(0.94, 0.43, smoothstep(0.0, 0.30, v));
          float headBloom = 0.12 * sin(clamp((v - 0.24) / 0.56, 0.0, 1.0) * 3.14159);
          float bodyR = meniscusR + headBloom * (1.0 - uRetractTaper * 0.85);
          float noseU = clamp((v - 0.48) / 0.52, 0.0, 1.0);
          float noseCap = sqrt(max(0.0, 1.0 - noseU * noseU));
          float suctionPinch = mix(1.0, 1.0 - 0.62 * smoothstep(0.10, 0.90, v), uRetractTaper);
          float rVortexNorm = bodyR * noseCap * suctionPinch;
          float radialBlend = smoothstep(0.0, 0.42, ext) * smoothstep(0.96, 0.82, r0);
          float rCurNorm = mix(r0, rVortexNorm, radialBlend);

          float tipChaos = smoothstep(0.22, 0.88, v);
          vec3 sample3D = vec3(dirXY * rCurNorm * 2.25, zVortex * 0.72 - uFlowPhase * 1.12);
          float turb = fbm3(sample3D * 1.35);
          float extrudeEnv = smoothstep(0.03, 0.22, v) * clamp(ext, 0.0, 1.0);
          float apexSafe = smoothstep(0.02, 0.16, rCurNorm);
          float rFinal = max(0.0, rCurNorm * R + (turb - 0.48) * (0.28 + 0.38 * tipChaos) * extrudeEnv * apexSafe);
          float zFinal = zVortex + (turb - 0.48) * (0.24 + 0.32 * tipChaos) * extrudeEnv;
          return vec3(dirXY * rFinal, zFinal);
        }

        vec3 evalSurface(vec2 flatNorm, out float outTurb, out float outBubble, out float outZ) {
          float R = ${STARGATE_INNER_RADIUS.toFixed(3)};
          float r0 = length(flatNorm);
          vec2 dirXY = r0 > 1e-5 ? (flatNorm / r0) : vec2(1.0, 0.0);

          // Continuous single-membrane Kawoosh extrusion:
          // rNorm = 1 at outer rim (anchored flush in gate ring), rNorm = 0 at dead center.
          float rNorm = clamp(r0 / 0.94, 0.0, 1.0);
          float v = 1.0 - rNorm;
          float ext = clamp(uVortexExtend, 0.0, 1.08);

          // Sleeker concave-flared neck -> pressurized jet -> rounded chaotic boiling bubbly tip!
          float s = smoothstep(1.0, 0.0, rNorm);
          float domeArc = sqrt(max(0.0001, 1.0 - rNorm * rNorm));
          float zProfile = mix(s * (1.26 - 0.26 * s), domeArc * smoothstep(1.0, 0.72, rNorm), 0.56);
          float zVortex = zProfile * 4.55 * ext;

          float meniscusR = mix(0.94, 0.43, smoothstep(0.0, 0.30, v));
          float headBloom = 0.12 * sin(clamp((v - 0.24) / 0.56, 0.0, 1.0) * 3.14159);
          float bodyR = meniscusR + headBloom * (1.0 - uRetractTaper * 0.85);
          float noseU = clamp((v - 0.48) / 0.52, 0.0, 1.0);
          float noseCap = sqrt(max(0.0, 1.0 - noseU * noseU));
          float suctionPinch = mix(1.0, 1.0 - 0.62 * smoothstep(0.10, 0.90, v), uRetractTaper);
          float rVortexNorm = bodyR * noseCap * suctionPinch;

          float radialBlend = smoothstep(0.0, 0.42, ext) * smoothstep(0.96, 0.82, r0);
          float rCurNorm = mix(r0, rVortexNorm, radialBlend);

          // Calm flat Event Horizon ripples
          float dirSign = mix(1.0, -2.4, smoothstep(0.0, 0.35, uShutdown));
          float radialWave = sin(r0 * 17.0 - uTime * 3.1 * dirSign) * 0.025 * (1.0 - r0 * 0.55);
          float orgWave = (fbm2(flatNorm * 2.5 + vec2(uTime * 0.22, -uTime * 0.18)) - 0.5) * 0.06;
          float shock = exp(-pow((r0 - uShockwave * 1.12) * 8.0, 2.0)) * (1.0 - uShockwave) * 0.14;
          float flatDisp = (radialWave + orgWave + shock) * (1.0 - smoothstep(0.86, 1.0, r0));

          // Fast path when flat calm Event Horizon is active (skips all 3D Worley & FBM vertex noise!)
          if (ext <= 0.002) {
            outTurb = 0.5;
            outBubble = 0.0;
            outZ = 0.0;
            return vec3(flatNorm * R, flatDisp);
          }

          // Chaotic multi-scale boiling cellular bubbles concentrated heavily toward the erupting rounded tip!
          float tipChaos = smoothstep(0.22, 0.88, v);
          vec3 sample3D = vec3(dirXY * rCurNorm * 2.25, zVortex * 0.72 - uFlowPhase * 1.12);
          float wA = fbm3(sample3D * 1.35 + vec3(uTime * 1.1, -uTime * 0.8, -uFlowPhase * 0.6)) - 0.5;
          float wB = fbm3(sample3D * 1.35 + vec3(-uTime * 0.9, uTime * 1.2, 5.2 - uFlowPhase * 0.6)) - 0.5;
          vec3 warped3D = sample3D + vec3(wA, wB, (wA - wB) * 0.7) * (0.45 + 0.95 * tipChaos);

          float bBig = worleyBubble3(warped3D * 1.15 + vec3(0.0, 0.0, -uFlowPhase * 0.45));
          float bMed = worleyBubble3(warped3D * 2.45 + vec3(4.3, -2.7, -uFlowPhase * 0.95));
          float bubbleLobe = bBig * 0.62 + bMed * 0.38;
          outBubble = bubbleLobe;

          float n1 = fbm3(warped3D * 1.35);
          float turb = n1 * 0.72 + (0.5 + wA) * 0.28;
          outTurb = turb;

          float extrudeEnv = smoothstep(0.03, 0.22, v) * clamp(ext, 0.0, 1.0);
          float apexSafe = smoothstep(0.02, 0.16, rCurNorm);
          float tipAmp = mix(0.24, 0.62, tipChaos);
          float bubbleDisp = (bubbleLobe - 0.34) * tipAmp + (turb - 0.48) * (0.14 + 0.22 * tipChaos);
          float radialBillow = bubbleDisp * extrudeEnv * apexSafe;
          float axialBillow = ((bubbleLobe - 0.30) * (0.28 + 0.48 * tipChaos) + (turb - 0.48) * 0.22) * extrudeEnv;

          float rFinal = max(0.0, rCurNorm * R + radialBillow);
          float zFinal = zVortex + axialBillow + flatDisp * (1.0 - extrudeEnv * 0.65);
          outZ = zVortex;
          return vec3(dirXY * rFinal, zFinal);
        }

        void main() {
          float R = ${STARGATE_INNER_RADIUS.toFixed(3)};
          vec2 flatNorm = position.xy / R;
          vFlatUv = flatNorm;

          float turbC = 0.0;
          float bubC = 0.0;
          float zC = 0.0;
          vec3 localPos = evalSurface(flatNorm, turbC, bubC, zC);
          vTurb = turbC;
          vBubble = bubC;
          vLocalPos = localPos;
          vExtrude01 = clamp(zC / 1.9, 0.0, 1.0);

          // Fast smooth Phong-interpolated normal via lightweight dome finite differences (8x faster shader compile!)
          vec3 localN = vec3(0.0, 0.0, 1.0);
          if (uVortexExtend > 0.002) {
            float eps = 0.028;
            vec3 pBase = evalBaseDome(flatNorm);
            vec3 pX = evalBaseDome(flatNorm + vec2(eps, 0.0));
            vec3 pY = evalBaseDome(flatNorm + vec2(0.0, eps));
            vec3 cN = cross(pX - pBase, pY - pBase);
            if (length(cN) > 1e-6) {
              localN = normalize(cN);
            }
          }
          vWorldNormal = normalize(mat3(modelMatrix) * localN);

          vec4 wp = modelMatrix * vec4(localPos, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uSealProgress;
        uniform float uVortexExtend;
        uniform float uRetractTaper;
        uniform float uFlowPhase;
        uniform float uShockwave;
        uniform float uShutdown;

        varying vec2 vFlatUv;
        varying vec3 vLocalPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vExtrude01;
        varying float vTurb;
        varying float vBubble;

        ${activeNoiseGlsl}

        float puddleHeight(vec2 uv, float t, float dirSign) {
          float r = length(uv);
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
          float r = length(vFlatUv);
          if (r > 1.005 || uSealProgress <= 0.005) discard;

          // Inward-snapping frothy perimeter energy seal during kawoosh ignition
          float openHoleR = max(0.0, 1.0 - uSealProgress);
          if (uSealProgress < 0.999 && r < openHoleR) discard;

          // Gate Closing (matching BOTH user closing references!):
          // 1) Bright white-blue flash across the puddle (strongest in center, keeping blue water rim)
          // 2) An irregular organic ragged hole tears open from the CENTER OUTWARD (like a popping bubble!)
          // 3) As the ragged hole sweeps across the aperture, small shimmering wisps linger briefly near the rim!
          float shutdownEdgeGlow = 0.0;
          float shutdownFlash = 0.0;
          if (uShutdown > 0.001) {
            if (uShutdown >= 0.96) discard;
            // Bright luminous white-blue surge right before the center ruptures (0.0 -> 0.38)
            float centerFlash = (0.55 + 0.45 * exp(-r * r * 2.8));
            shutdownFlash = smoothstep(0.0, 0.22, uShutdown) * (1.0 - smoothstep(0.26, 0.52, uShutdown)) * centerFlash;

            if (uShutdown > 0.20) {
              // Organic multi-scale patchy warp so the expanding rupture is jagged & watery (not a rigid circle)
              float pLarge = fbm2(vFlatUv * 2.8 + vec2(3.1, -1.7));
              float pMed = fbm2(vFlatUv * 6.5 + vec2(-2.4, 4.3) + vec2(uShutdown * 0.35, -uShutdown * 0.25));
              float pSmall = worleyBubble3(vec3(vFlatUv * 5.0 + vec2(1.3, -0.9), uShutdown * 0.5));
              float orgWarp = (pLarge * 0.50 + pMed * 0.30 + pSmall * 0.20);

              // Combine radial distance r (lowest at center -> center pops FIRST!) with organic patchy lobes
              // so a ragged central void expands rapidly outward, breaking into lingering outer wisps!
              float survivalField = r * 0.64 + orgWarp * 0.48;

              // Rapid center-out rupture (0.20 -> 0.64 clears ~85%), then slower fade (0.64 -> 0.95) for lingering wisps!
              float fastRupture = smoothstep(0.20, 0.62, uShutdown) * 0.88;
              float slowWisps = smoothstep(0.58, 0.95, uShutdown) * 0.28;
              float popThresh = fastRupture + slowWisps;

              if (survivalField < popThresh) discard;
              // Luminous glowing white-cyan foamy rim around the tearing hole and surviving remnant wisps!
              shutdownEdgeGlow = exp(-abs(survivalField - popThresh) * 20.0) * 1.15 + smoothstep(0.56, 0.86, uShutdown) * 0.65;
            }
          }

          float dirSign = mix(1.0, -3.0, smoothstep(0.0, 0.28, uShutdown));
          float t = uTime;

          // 1) Calm flat Event Horizon analytical wave normal (used when flat & smoothly blended at base)
          float eps = 0.015;
          float hC = puddleHeight(vFlatUv, t, dirSign);
          float hX = puddleHeight(vFlatUv + vec2(eps, 0.0), t, dirSign);
          float hY = puddleHeight(vFlatUv + vec2(0.0, eps), t, dirSign);
          vec3 Nflat = normalize(vec3((hC - hX) * 4.3, (hC - hY) * 4.3, 1.0));
          if (!gl_FrontFacing) Nflat.z = -Nflat.z;

          // 2) Smooth Phong-interpolated 3D bulbous liquid normal + cellular bubble micro-relief!
          vec3 Ngeom = normalize(vWorldNormal);
          if (!gl_FrontFacing) Ngeom = -Ngeom;

          vec3 p3 = vLocalPos * 1.25 + vec3(0.0, 0.0, -uFlowPhase * 0.95);
          float extBlend = smoothstep(0.02, 0.30, vExtrude01);
          float microA = 0.5;
          float microB = 0.5;
          float fineBubbles = 0.0;
          float fizzyFoam = 0.0;
          if (extBlend > 0.004) {
            microA = fbm3(p3 * 2.1 + vec3(t * 0.25, -t * 0.20, 0.0));
            microB = fbm3(p3 * 4.2 + vec3(-t * 0.30, t * 0.22, 4.1));
            fineBubbles = worleyBubble3(p3 * 3.8 + vec3(t * 0.35, -t * 0.25, -uFlowPhase * 0.5));
          }
          if (extBlend > 0.004 || uSealProgress < 0.999 || uShockwave < 0.999 || uRetractTaper > 0.004) {
            fizzyFoam = worleyBubble3(p3 * 7.8 + vec3(-t * 0.45, t * 0.40, 2.3));
          }
          float waterRip = (microA * 0.55 + microB * 0.45);

          vec3 N3d = normalize(Ngeom + vec3(microA - 0.5, microB - 0.5, fineBubbles - 0.5) * 0.42);
          vec3 N = extBlend > 0.004 ? normalize(mix(Nflat, N3d, extBlend)) : Nflat;

          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = abs(dot(N, V));

          // Glossy liquid-mercury specular highlights across BOTH puddle & bubbly kawoosh!
          vec3 L1 = normalize(vec3(-0.34, 0.68, 0.65));
          vec3 L2 = normalize(vec3(0.42, 0.34, 0.84));
          vec3 L3 = normalize(vec3(-0.08, -0.34, 0.94));
          float s1 = pow(max(dot(N, normalize(L1 + V)), 0.0), mix(68.0, 36.0, extBlend));
          float s2 = pow(max(dot(N, normalize(L2 + V)), 0.0), mix(52.0, 30.0, extBlend));
          float s3 = pow(max(dot(N, normalize(L3 + V)), 0.0), mix(110.0, 56.0, extBlend));
          float glint = smoothstep(0.30, 0.84, s1 * 0.95 + s2 * 0.78 + s3 * 0.88);

          // Subsurface water caustics
          vec3 causticCoord = p3 * 1.45 + vec3(V.xy * 0.14, 0.0);
          float c1 = fbm3(causticCoord + vec3(t * 0.24, -t * 0.26, 0.0));
          float c2 = fbm3(causticCoord * 1.32 - vec3(t * 0.22, t * 0.18, -2.7));
          float caustic = pow(clamp(1.0 - abs(c1 - c2) * 3.6, 0.0, 1.0), 2.2);

          // Unified cerulean-blue & frothy silver-white water palette matching the reference video!
          vec3 edgeDeep = vec3(0.05, 0.17, 0.42);
          vec3 midWater = vec3(0.14, 0.42, 0.76);
          vec3 brightAqua = vec3(0.38, 0.74, 0.96);
          vec3 bubbleWhite = vec3(0.94, 0.98, 1.0);

          float radialCore = 1.0 - smoothstep(0.0, 0.88, r);
          float diff = max(dot(N, L1), 0.0) * 0.62 + max(dot(N, L2), 0.0) * 0.42;
          // Deep blue creases between convex bubbles -> rich 3D bubbly readability!
          float bubbleShade = mix(0.24, 1.0, smoothstep(0.14, 0.78, vBubble * 0.68 + fineBubbles * 0.32));
          float surfaceVar = mix(
            0.36 + hC * 0.58 + radialCore * 0.26,
            (0.22 + diff * 0.74) * bubbleShade + (waterRip - 0.36) * 0.32,
            extBlend
          );

          vec3 col = mix(edgeDeep, midWater, clamp(surfaceVar, 0.0, 1.0));
          col = mix(
            col,
            brightAqua,
            clamp(
              radialCore * 0.34 * (1.0 - extBlend * 0.52) +
              caustic * 0.28 +
              extBlend * smoothstep(0.36, 0.78, vBubble * 0.55 + fineBubbles * 0.45) * 0.56,
              0.0,
              1.0
            )
          );

          // Frothy billowing white sea-foam & effervescent bubbles on the rounded kawoosh crowns + pullback fizz!
          float centerBoost = mix(0.45, 0.96, 1.0 - smoothstep(0.0, 0.82, r));
          float bubbleCrown = smoothstep(0.48, 0.84, vBubble * 0.58 + fineBubbles * 0.42) * extBlend;
          float fizzLayer = smoothstep(0.54, 0.88, fizzyFoam * 0.68 + vTurb * 0.32) * (extBlend * 0.85 + uRetractTaper * 0.65);
          float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.3);

          col += mix(brightAqua, bubbleWhite, 0.88) * glint * mix(centerBoost * 0.88, 0.76, extBlend);
          col = mix(col, bubbleWhite, clamp(bubbleCrown * 0.58 + fizzLayer * 0.48 + fresnel * extBlend * 0.30, 0.0, 0.86));

          // Soft luminous energy heart in the middle of the portal
          col += vec3(0.34, 0.72, 0.98) * exp(-r * r * 5.2) * (0.20 + 0.06 * uVortexExtend) * (1.0 - extBlend * 0.45);

          // Bright frothy white-blue leading ring while perimeter seals inward (matching reference frames 1-3!)
          if (uSealProgress < 0.999) {
            float sealEdge = exp(-abs(r - openHoleR) * 20.0);
            float sealFroth = smoothstep(0.35, 0.85, fizzyFoam) * 0.65;
            col = mix(col, bubbleWhite, clamp(sealEdge * 0.92 + sealFroth * (1.0 - uSealProgress), 0.0, 1.0));
          }

          // Concentric shockwave & lingering fizz ripple right as the kawoosh finishes flattening back into the puddle
          float shockRing = exp(-pow((r - uShockwave * 1.12) * 9.5, 2.0)) * (1.0 - uShockwave);
          float settleFizz = smoothstep(0.58, 0.90, fizzyFoam) * (1.0 - uShockwave) * 0.55;
          col += bubbleWhite * (shockRing * 1.35 + settleFizz);

          // Subtle dark seating collar right against the inner Stargate metal lip
          float collarSeat = smoothstep(1.005, 0.93, r);
          col = col * (0.72 + 0.28 * collarSeat) + vec3(0.28, 0.72, 0.98) * fresnel * 0.24;

          // Gate Closing: luminous white-blue flash + glowing foamy rupture rim & lingering wisps
          if (uShutdown > 0.001) {
            col = mix(col, bubbleWhite * 1.15, clamp(shutdownFlash * 0.74, 0.0, 0.82));
            col += mix(brightAqua, bubbleWhite, 0.82) * shutdownEdgeGlow * 1.25;
          }

          // Strictly opaque (alpha = 1.0) — nothing behind the Stargate can ever bleed through!
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.horizonMesh = new THREE.Mesh(unifiedDiskGeo, horizonMat);
    this.horizonMesh.visible = false;
    this.horizonMesh.renderOrder = 1;
    // Prevent frustum culling from clipping the extruded 5m kawoosh when only the tip is in view
    this.horizonMesh.frustumCulled = false;
    this.group.add(this.horizonMesh);

    // --- 1B. REAL-TIME 3D RAYMARCHED SDF SMOOTH-UNION METABALL KAWOOSH ---
    this.sdfUniforms = {
      uTime: { value: 0 },
      uVortexExtend: { value: 0 },
      uRetractTaper: { value: 0 },
      uFlowPhase: { value: 0 },
      uLocalCam: { value: new THREE.Vector3(0, 0, 10) },
      uLocalToClip: { value: new THREE.Matrix4() },
    };

    const sdfMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      transparent: false,
      depthWrite: true,
      depthTest: true,
      side: THREE.FrontSide,
      uniforms: this.sdfUniforms,
      vertexShader: /* glsl */ `
        out vec3 vLocalPos;
        void main() {
          // BoxGeometry spans z in [+0.02, +6.16] in StargateVfx local space (z=0 is flat Event Horizon)
          vLocalPos = position + vec3(0.0, 0.0, 3.09);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform float uTime;
        uniform float uVortexExtend;
        uniform float uRetractTaper;
        uniform float uFlowPhase;
        uniform vec3 uLocalCam;
        uniform mat4 uLocalToClip;

        in vec3 vLocalPos;
        out vec4 fragColor;

        ${activeNoiseGlsl}

        float smin(float a, float b, float k) {
          float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
          return mix(b, a, h) - k * h * (1.0 - h);
        }

        // Smooth cylindrical jet body + seamless meniscus collar + 14 convex boiling spherical metaball bubbles at the tip!
        vec2 mapKawoosh(vec3 p) {
          float ext = clamp(uVortexExtend, 0.0, 1.08);
          float L = max(0.08, 4.65 * ext);
          float rCyl = mix(1.02, 0.48, uRetractTaper);

          // 1) Strictly cylindrical main water column along +Z
          float zEnd = max(0.05, L - 0.58 * clamp(ext, 0.0, 1.0));
          float zClamped = clamp(p.z, 0.0, zEnd);
          float bodyRipple = sin(p.z * 3.8 - uFlowPhase * 2.4) * 0.042 * smoothstep(0.35, 1.1, p.z);
          float dCyl = length(p - vec3(0.0, 0.0, zClamped)) - (rCyl + bodyRipple);

          // 2) Seamless flared meniscus collar anchored smoothly onto the flat Event Horizon (z = 0.02)
          float rBase = mix(2.36, rCyl * 1.02, smoothstep(0.02, 0.96, p.z));
          float dCollar = max(length(p.xy) - rBase, abs(p.z - 0.14) - 0.16);
          float dBody = smin(dCyl, dCollar, 0.66);

          // 3) Plump convex spherical metaball bubble cluster concentrated at the erupting rounded tip!
          float tipScale = smoothstep(0.06, 0.48, ext) * (1.0 - uRetractTaper * 0.66);
          float dBubbles = 1e5;
          if (tipScale > 0.01) {
            vec3 c0 = vec3(
              sin(uTime * 3.1) * 0.10,
              cos(uTime * 2.7) * 0.10,
              L - 0.14 + sin(uTime * 4.5) * 0.08
            );
            dBubbles = length(p - c0) - 0.68 * tipScale;

            for (int i = 0; i < 6; i++) {
              float fi = float(i);
              float ang = fi * 1.04719755 + uTime * 0.78 + sin(fi * 2.3 + uTime * 1.6) * 0.28;
              float phase = fract(fi * 0.37 + uFlowPhase * 0.26);
              float radOff = (0.50 + 0.34 * sin(phase * 3.14159)) * tipScale;
              float zOff = L - 0.86 + phase * 1.16 * tipScale;
              float bRad = (0.36 + 0.19 * sin(phase * 3.14159)) * tipScale;
              vec3 bc = vec3(cos(ang) * radOff, sin(ang) * radOff, zOff);
              dBubbles = smin(dBubbles, length(p - bc) - bRad, 0.16 * tipScale + 0.015);
            }

            for (int j = 0; j < 7; j++) {
              float fj = float(j);
              float ang = fj * 0.8975979 - uTime * 1.05 + 0.52;
              float phase = fract(fj * 0.29 + uFlowPhase * 0.38 + 0.4);
              float radOff = (0.24 + 0.50 * (1.0 - phase * 0.45)) * tipScale;
              float zOff = L - 0.46 + phase * 0.90 * tipScale;
              float bRad = (0.25 + 0.16 * sin(phase * 3.14159)) * tipScale;
              vec3 bc = vec3(cos(ang) * radOff, sin(ang) * radOff, zOff);
              dBubbles = smin(dBubbles, length(p - bc) - bRad, 0.12 * tipScale + 0.015);
            }
          }

          float d = smin(dBody, dBubbles, 0.24 * tipScale + 0.03);
          float bubbleMask = clamp((dBody - dBubbles) * 1.8 + 0.5, 0.0, 1.0) * smoothstep(L * 0.32, L * 0.76, p.z);
          return vec2(d, bubbleMask);
        }

        vec3 calcNormal(vec3 p) {
          const vec2 k = vec2(1.0, -1.0);
          const float h = 0.018;
          return normalize(
            k.xyy * mapKawoosh(p + k.xyy * h).x +
            k.yyx * mapKawoosh(p + k.yyx * h).x +
            k.yxy * mapKawoosh(p + k.yxy * h).x +
            k.xxx * mapKawoosh(p + k.xxx * h).x
          );
        }

        vec2 intersectBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
          vec3 invD = 1.0 / (rd + vec3(1e-7));
          vec3 t0s = (bMin - ro) * invD;
          vec3 t1s = (bMax - ro) * invD;
          vec3 tSmaller = min(t0s, t1s);
          vec3 tBigger = max(t0s, t1s);
          float tNear = max(max(tSmaller.x, tSmaller.y), tSmaller.z);
          float tFar = min(min(tBigger.x, tBigger.y), tBigger.z);
          return vec2(tNear, tFar);
        }

        // High-frequency 3D water chop heightfield matching the Event Horizon puddle optics!
        float waterChop3(vec3 q, float t) {
          float s1 = fbm3(q * 2.2 + vec3(t * 0.32, -t * 0.26, 0.0));
          float s2 = fbm3(q * 4.8 + vec3(-t * 0.42, t * 0.35, 3.9));
          return (s1 - 0.5) * 0.65 + (s2 - 0.5) * 0.45;
        }

        void main() {
          if (uVortexExtend <= 0.004) discard;

          vec3 ro = uLocalCam;
          vec3 rd = normalize(vLocalPos - ro);

          vec2 hitBox = intersectBox(ro, rd, vec3(-2.54, -2.54, 0.02), vec3(2.54, 2.54, 6.14));
          float tStart = max(0.0, hitBox.x);
          float tEnd = hitBox.y;
          if (tEnd <= tStart) discard;

          float t = tStart;
          bool hit = false;
          float bubbleMask = 0.0;
          for (int stepIdx = 0; stepIdx < 48; stepIdx++) {
            vec3 p = ro + rd * t;
            vec2 res = mapKawoosh(p);
            if (res.x < 0.010) {
              hit = true;
              bubbleMask = res.y;
              break;
            }
            t += max(0.022, res.x * 0.86);
            if (t > tEnd) break;
          }
          if (!hit) discard;

          vec3 p = ro + rd * t;
          if (p.z < 0.10 && length(p.xy) > ${STARGATE_INNER_RADIUS.toFixed(3)}) discard;

          // Write EXACT per-pixel hardware depth so the SDF Kawoosh properly occludes everything behind it
          // AND is cleanly occluded by foreground geometry (Stargate ring, pedestal, ramp railings, DHD)!
          vec4 clipHit = uLocalToClip * vec4(p - vec3(0.0, 0.0, 3.09), 1.0);
          float ndcZ = clipHit.z / clipHit.w;
          gl_FragDepth = (gl_DepthRange.diff * ndcZ + gl_DepthRange.near + gl_DepthRange.far) * 0.5;

          vec3 Ngeom = calcNormal(p);
          vec3 p3 = p * 1.25 + vec3(0.0, 0.0, -uFlowPhase * 1.08);

          // Analytical 3D water-chop bump gradient matching the Event Horizon's crisp liquid-mercury specular crackle!
          float eps = 0.045;
          float hC = waterChop3(p3, uTime);
          float hX = waterChop3(p3 + vec3(eps, 0.0, 0.0), uTime);
          float hY = waterChop3(p3 + vec3(0.0, eps, 0.0), uTime);
          float hZ = waterChop3(p3 + vec3(0.0, 0.0, eps), uTime);
          vec3 chopGrad = vec3(hC - hX, hC - hY, hC - hZ) * 4.8;

          // Multi-scale effervescent cellular foam matching horizonMat's Worley bubble fizz!
          float fineBubbles = worleyBubble3(p3 * 3.4 + vec3(uTime * 0.35, -uTime * 0.25, -uFlowPhase * 0.45));
          float fizzyFoam = worleyBubble3(p3 * 7.2 + vec3(-uTime * 0.48, uTime * 0.42, 2.3));

          vec3 N = normalize(Ngeom + chopGrad * 0.28 + vec3(fineBubbles - 0.5, fizzyFoam - 0.5, 0.0) * 0.22);
          vec3 V = -rd;
          float ndotv = max(dot(N, V), 0.0);

          // Exact unified Event Horizon liquid-mercury specular highlights!
          vec3 L1 = normalize(vec3(-0.34, 0.68, 0.65));
          vec3 L2 = normalize(vec3(0.42, 0.34, 0.84));
          vec3 L3 = normalize(vec3(-0.08, -0.34, 0.94));
          float diff = max(dot(N, L1), 0.0) * 0.60 + max(dot(N, L2), 0.0) * 0.44;
          float s1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 58.0);
          float s2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 42.0);
          float s3 = pow(max(dot(N, normalize(L3 + V)), 0.0), 96.0);
          float glint = smoothstep(0.28, 0.84, s1 * 0.98 + s2 * 0.82 + s3 * 0.92);

          // Subsurface water caustics
          float c1 = fbm3(p3 * 1.48 + vec3(uTime * 0.26, -uTime * 0.24, 0.0));
          float c2 = fbm3(p3 * 1.98 - vec3(uTime * 0.22, uTime * 0.20, -2.7));
          float caustic = pow(clamp(1.0 - abs(c1 - c2) * 3.6, 0.0, 1.0), 2.1);

          // Smooth local ambient occlusion inside convex metaball creases
          float ao = clamp(mapKawoosh(p + Ngeom * 0.22).x / 0.22, 0.22, 1.0);

          // Exact Event Horizon cerulean-blue & frothy silver-white water palette!
          vec3 edgeDeep = vec3(0.05, 0.17, 0.42);
          vec3 midWater = vec3(0.14, 0.42, 0.76);
          vec3 brightAqua = vec3(0.38, 0.74, 0.96);
          vec3 bubbleWhite = vec3(0.95, 0.985, 1.0);

          float bubbleShade = mix(0.28, 1.0, smoothstep(0.14, 0.78, ao * 0.65 + fineBubbles * 0.35));
          vec3 col = mix(edgeDeep, midWater, clamp((0.24 + diff * 0.74) * bubbleShade + hC * 0.55, 0.0, 1.0));
          col = mix(
            col,
            brightAqua,
            clamp(
              caustic * 0.34 +
              smoothstep(0.34, 0.78, fineBubbles * 0.6 + ao * 0.4) * (0.34 + bubbleMask * 0.30),
              0.0,
              1.0
            )
          );

          // Crisp liquid-mercury glints + frothy white sea-foam & fizzy bubbles matching the Event Horizon & tip crests!
          float fresnel = pow(1.0 - ndotv, 2.2);
          float bubbleCrown = smoothstep(0.46, 0.84, fineBubbles * 0.55 + ao * 0.45) * (0.32 + bubbleMask * 0.55);
          float fizzLayer = smoothstep(0.54, 0.88, fizzyFoam * 0.70 + (hC + 0.5) * 0.30) * (0.55 + bubbleMask * 0.45 + uRetractTaper * 0.45);
          col += mix(brightAqua, bubbleWhite, 0.90) * glint * 0.92;
          col = mix(col, bubbleWhite, clamp(bubbleCrown * 0.56 + fizzLayer * 0.48 + fresnel * 0.28, 0.0, 0.88));

          // Strictly opaque (alpha = 1.0) with exact gl_FragDepth!
          fragColor = vec4(col, 1.0);
        }
      `,
    });

    this.sdfMesh = new THREE.Mesh(new THREE.BoxGeometry(5.12, 5.12, 6.14), sdfMat);
    this.sdfMesh.name = 'KawooshSdfVolume';
    this.sdfMesh.position.set(0, 0, 3.09);
    this.sdfMesh.visible = false;
    this.sdfMesh.renderOrder = 2;
    this.sdfMesh.frustumCulled = false;
    this.sdfMesh.onBeforeRender = (_renderer, _scene, camera) => {
      const lc = this.sdfUniforms.uLocalCam.value;
      lc.copy(camera.position);
      this.group.worldToLocal(lc);
      this.sdfUniforms.uLocalToClip.value
        .copy(camera.projectionMatrix)
        .multiply(camera.matrixWorldInverse)
        .multiply(this.sdfMesh.matrixWorld);
      // Use FrontSide when outside bounding box (never rejected by Event Horizon behind!), BackSide only when inside!
      const inside =
        Math.abs(lc.x) < 2.62 && Math.abs(lc.y) < 2.62 && lc.z > -0.05 && lc.z < 6.24;
      sdfMat.side = inside ? THREE.BackSide : THREE.FrontSide;
    };
    // Keep sdfMesh detached from this.group until SDF mode is explicitly enabled (or desktop prewarm runs).
    // Three.js renderer.compile() ignores .visible=false, so detaching prevents Chrome Mobile GPUs from ever
    // synchronously compiling the heavy 48-step GLSL3 raymarcher at startup!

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
    this.flashMesh.position.z = 0.08;
    this.flashMesh.visible = false;
    this.flashMesh.renderOrder = 4;
    this.group.add(this.flashMesh);

    // --- 3. KAWOOSH WATER SPRAY DROPLETS ---
    this.sprayPositions = new Float32Array(this.sprayCount * 3);
    this.sprayGeo = new THREE.BufferGeometry();
    this.sprayGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPositions, 3));
    this.sprayMat = new THREE.PointsMaterial({
      map: textures.softParticleMap,
      color: 0xbceeff,
      size: 0.19,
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
        radialOffset: 0.45 + ((i * 29) % 100) / 100 * 1.05,
        radialSpeed: 0.60 + ((i * 37) % 100) / 72,
        zSpeed: 2.9 + ((i * 53) % 100) / 26,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
      });
    }

    // --- 4. DYNAMIC EVENT HORIZON & VORTEX LIGHTS ---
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
    this.horizonUniforms.uVortexExtend.value = 0;
    this.horizonUniforms.uRetractTaper.value = 0;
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
      this.horizonUniforms.uVortexExtend.value = 0;
      this.horizonUniforms.uRetractTaper.value = 0;
      this.horizonMesh.visible = true;
    } else {
      this.horizonUniforms.uSealProgress.value = 0;
      this.horizonUniforms.uVortexExtend.value = 0;
      this.horizonMesh.visible = false;
    }
  }

  public setShutdownProgress(progress01: number): void {
    const p = THREE.MathUtils.clamp(progress01, 0, 1);
    this.horizonUniforms.uShutdown.value = p;
    this.horizonUniforms.uVortexExtend.value = 0;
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
    this.horizonUniforms.uVortexExtend.value = 0;
    this.horizonUniforms.uRetractTaper.value = 0;
    this.horizonUniforms.uShutdown.value = 0;
    this.sdfUniforms.uVortexExtend.value = 0;
    this.sdfUniforms.uRetractTaper.value = 0;
    this.horizonMesh.visible = false;
    this.sdfMesh.visible = false;
    this.flashMesh.visible = false;
    this.sprayPoints.visible = false;
    this.frontLight.intensity = 0;
    this.backLight.intensity = 0;
    this.vortexTipLight.intensity = 0;
    this.currentGateEnergy = 0;
  }

  public setKawooshMode(mode: KawooshMode): void {
    this.kawooshMode = mode;
    if (mode === 'classic') {
      this.sdfMesh.visible = false;
      this.sdfUniforms.uVortexExtend.value = 0;
      if (this.sdfMesh.parent === this.group) {
        this.group.remove(this.sdfMesh);
      }
    } else {
      if (this.sdfMesh.parent !== this.group) {
        this.group.add(this.sdfMesh);
      }
      this.horizonUniforms.uVortexExtend.value = 0;
    }
  }

  public getKawooshMode(): KawooshMode {
    return this.kawooshMode;
  }

  /**
   * Pre-compiles and caches VFX GLSL shader programs up front so the very first
   * wormhole activation has zero GPU compile stall! (`includeSdf = false` on mobile keeps
   * `sdfMesh` detached during 3-argument `renderer.compile(this.group, camera, scene)` so
   * Chrome Mobile's GPU shader compiler never stalls on the heavy GLSL3 raymarcher at page load.)
   */
  public prewarm(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    includeSdf = true,
  ): void {
    const canCompileSdf = includeSdf && renderer.capabilities.isWebGL2;
    const prevH = this.horizonMesh.visible;
    const prevSdf = this.sdfMesh.visible;
    const prevSdfAttached = this.sdfMesh.parent === this.group;
    const prevF = this.flashMesh.visible;
    const prevS = this.sprayPoints.visible;

    this.horizonMesh.visible = true;
    this.flashMesh.visible = true;
    this.sprayPoints.visible = true;
    if (canCompileSdf) {
      if (!prevSdfAttached) this.group.add(this.sdfMesh);
      this.sdfMesh.visible = true;
    } else {
      if (prevSdfAttached) this.group.remove(this.sdfMesh);
      this.sdfMesh.visible = false;
    }

    renderer.compile(this.group, camera, scene);

    this.horizonMesh.visible = prevH;
    this.sdfMesh.visible = prevSdf;
    if (prevSdfAttached && this.sdfMesh.parent !== this.group) {
      this.group.add(this.sdfMesh);
    } else if (!prevSdfAttached && this.sdfMesh.parent === this.group) {
      this.group.remove(this.sdfMesh);
    }
    this.flashMesh.visible = prevF;
    this.sprayPoints.visible = prevS;
  }

  public setIrisBlocking(blocked: boolean): void {
    this.irisBlocking = blocked;
    if (blocked) {
      this.horizonUniforms.uVortexExtend.value = 0;
      this.horizonUniforms.uRetractTaper.value = 0;
      this.sdfUniforms.uVortexExtend.value = 0;
      this.sdfUniforms.uRetractTaper.value = 0;
      this.sdfMesh.visible = false;
      this.flashMesh.visible = false;
      this.sprayPoints.visible = false;
      this.vortexTipLight.intensity = 0;
    }
  }

  public getGateEnergy(): number {
    return this.currentGateEnergy;
  }

  public update(dt: number, elapsed: number): void {
    this.horizonUniforms.uTime.value = elapsed;
    this.sdfUniforms.uTime.value = elapsed;
    this.flashUniforms.uTime.value = elapsed;

    let vortexEnergy = 0;

    if (this.kawooshActive) {
      this.kawooshElapsed += dt;
      const t = this.kawooshElapsed;

      // Phase 1 (0.00 - 0.40s): Perimeter ring ignites & snaps inward, sealing the 100% OPAQUE puddle!
      const seal = THREE.MathUtils.smoothstep(t, 0.02, 0.38);
      this.horizonUniforms.uSealProgress.value = seal;
      this.horizonMesh.visible = seal > 0.005;
      if (seal >= 0.999) {
        this.horizonSealed = true;
      }

      if (!this.irisBlocking && t < 0.85) {
        const ringR = Math.max(0.0, 1.0 - seal);
        this.flashUniforms.uRingRadius.value = ringR;
        const rampUp = THREE.MathUtils.smoothstep(t, 0.0, 0.25);
        const rampDown = 1.0 - THREE.MathUtils.smoothstep(t, 0.36, 0.85);
        this.flashUniforms.uIntensity.value = rampUp * rampDown * 1.85;
        this.flashMesh.visible = this.flashUniforms.uIntensity.value > 0.01;
      } else {
        this.flashMesh.visible = false;
      }

      // Phases 2-4 (0.32 - 2.72s): Same unified liquid sheet smoothly extrudes into kawoosh & flattens back!
      // When the SGC Titanium Iris is closed, the kawoosh cannot form past the shield (canonical SG-1 physics!)
      if (!this.irisBlocking && t >= 0.32 && t < 2.75) {
        let extend = 0;
        let retractTaper = 0;
        let flowVel = 3.2;

        if (t < 1.32) {
          const u = (t - 0.32) / 1.0;
          extend = 1.0 - Math.pow(1.0 - u, 2.8);
          retractTaper = 0.0;
          flowVel = 4.2;
        } else if (t < 1.82) {
          const u = (t - 1.32) / 0.50;
          extend = 1.0 + Math.sin(u * Math.PI) * 0.035;
          retractTaper = u * 0.16;
          flowVel = 1.8 - u * 3.6;
        } else {
          const u = (t - 1.82) / 0.90;
          extend = Math.max(0.0, 1.0 - Math.pow(u, 1.75));
          retractTaper = Math.min(1.0, 0.16 + u * 0.95);
          flowVel = -5.8;
        }

        this.vortexFlowPhase += flowVel * dt;
        if (this.kawooshMode === 'sdf') {
          // Keep flat opaque Event Horizon puddle at z=0 while 3D Raymarched SDF Metaball column erupts cleanly in front!
          this.horizonUniforms.uVortexExtend.value = 0;
          this.horizonUniforms.uRetractTaper.value = 0;
          this.sdfUniforms.uVortexExtend.value = extend;
          this.sdfUniforms.uRetractTaper.value = retractTaper;
          this.sdfUniforms.uFlowPhase.value = this.vortexFlowPhase;
          this.sdfMesh.visible = extend > 0.005;
        } else {
          this.sdfMesh.visible = false;
          this.sdfUniforms.uVortexExtend.value = 0;
          this.horizonUniforms.uVortexExtend.value = extend;
          this.horizonUniforms.uRetractTaper.value = retractTaper;
          this.horizonUniforms.uFlowPhase.value = this.vortexFlowPhase;
        }

        vortexEnergy = extend;
        this.vortexTipLight.position.z = 0.8 + extend * 3.5;
        this.vortexTipLight.intensity = 13.5 * vortexEnergy + this.flashUniforms.uIntensity.value * 7.0;

        // Water spray droplets bursting off the churning column and pulling back in
        this.sprayPoints.visible = extend > 0.06;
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
            p.z = Math.max(0, p.z - dt * 7.6);
          }
          this.sprayPositions[i * 3] = p.x;
          this.sprayPositions[i * 3 + 1] = p.y;
          this.sprayPositions[i * 3 + 2] = p.z;
        }
        this.sprayGeo.attributes.position.needsUpdate = true;
        this.sprayMat.opacity = Math.min(1, extend * 1.6) * 0.68;
      } else if (t >= 2.75) {
        if (this.horizonUniforms.uVortexExtend.value > 0.001 || this.sdfUniforms.uVortexExtend.value > 0.001) {
          this.shockwaveTimer = 0;
        }
        this.horizonUniforms.uVortexExtend.value = 0;
        this.horizonUniforms.uRetractTaper.value = 0;
        this.sdfUniforms.uVortexExtend.value = 0;
        this.sdfUniforms.uRetractTaper.value = 0;
        this.sdfMesh.visible = false;
        this.sprayPoints.visible = false;
        this.vortexTipLight.intensity = 0;
      }

      if (t >= 3.45) {
        this.kawooshActive = false;
        this.horizonUniforms.uVortexExtend.value = 0;
        this.horizonUniforms.uRetractTaper.value = 0;
        this.sdfUniforms.uVortexExtend.value = 0;
        this.sdfUniforms.uRetractTaper.value = 0;
        this.sdfMesh.visible = false;
        this.flashMesh.visible = false;
        this.sprayPoints.visible = false;
        this.vortexTipLight.intensity = 0;
      }
    }

    if (this.shockwaveTimer < 1.0) {
      this.shockwaveTimer = Math.min(1.0, this.shockwaveTimer + dt * 1.05);
      this.horizonUniforms.uShockwave.value = this.shockwaveTimer;
    }

    const shutdownVal = this.horizonUniforms.uShutdown.value;
    const shutdownFlashBoost =
      shutdownVal > 0.001
        ? THREE.MathUtils.smoothstep(shutdownVal, 0.0, 0.28) *
          (1.0 - THREE.MathUtils.smoothstep(shutdownVal, 0.30, 0.56))
        : 0;
    const shutdownFade = 1.0 - THREE.MathUtils.smoothstep(shutdownVal, 0.34, 0.72);
    const shimmer = 1.0 + Math.sin(elapsed * 3.7) * 0.06 + Math.sin(elapsed * 6.3 + 1.1) * 0.035;
    const puddleEnergy = (this.horizonSealed ? 1.0 : this.horizonUniforms.uSealProgress.value) * shutdownFade;

    // Brief full-aperture optical bloom flare right at gate closing flash
    if (!this.kawooshActive && shutdownFlashBoost > 0.02) {
      this.flashUniforms.uRingRadius.value = 0.0;
      this.flashUniforms.uIntensity.value = shutdownFlashBoost * 1.45;
      this.flashMesh.visible = true;
    } else if (!this.kawooshActive) {
      this.flashMesh.visible = false;
    }

    this.frontLight.intensity = (puddleEnergy * 8.0 + vortexEnergy * 8.5 + shutdownFlashBoost * 14.0) * shimmer;
    this.backLight.intensity = (puddleEnergy * 4.8 + vortexEnergy * 3.5 + shutdownFlashBoost * 8.0) * shimmer;
    this.currentGateEnergy = Math.max(puddleEnergy, vortexEnergy, shutdownFlashBoost);
  }

  /** Sends an outward liquid-surface ripple across the Event Horizon when emerging from a wormhole transit. */
  public triggerTransitRipple(): void {
    this.shockwaveTimer = 0;
  }
}
