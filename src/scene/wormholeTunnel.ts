import * as THREE from 'three';

/**
 * Self-contained real-time 3D Stargate SG-1 Wormhole Travel Tunnel scene.
 * Renders a swaying cylindrical plasma energy vortex lined with counter-rotating
 * electric-blue/violet filaments, streaking 3D warp star lines, twinkling cosmic
 * star particles, and a blinding cyan-white destination exit core ahead.
 */
export class WormholeTunnelScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(76, 16 / 9, 0.1, 220);

  private readonly outerUniforms: {
    uTime: { value: number };
    uProgress: { value: number };
  };
  private readonly innerUniforms: {
    uTime: { value: number };
    uProgress: { value: number };
  };
  private readonly streakUniforms: {
    uTime: { value: number };
    uProgress: { value: number };
  };
  private readonly coreUniforms: {
    uTime: { value: number };
    uProgress: { value: number };
  };

  private active = false;
  private elapsed = 0;
  private duration = 1.75;

  constructor() {
    this.scene.background = new THREE.Color(0x020612);
    this.camera.position.set(0, 0, 0);
    this.camera.lookAt(0, 0, -40);

    this.outerUniforms = {
      uTime: { value: 0 },
      uProgress: { value: 0 },
    };
    this.innerUniforms = {
      uTime: { value: 0 },
      uProgress: { value: 0 },
    };
    this.streakUniforms = {
      uTime: { value: 0 },
      uProgress: { value: 0 },
    };
    this.coreUniforms = {
      uTime: { value: 0 },
      uProgress: { value: 0 },
    };

    this.buildOuterEnergyCylinder();
    this.buildInnerPlasmaSheath();
    this.buildWarpStarStreaks();
    this.buildDistantExitCore();
  }

  private buildOuterEnergyCylinder(): void {
    // Open-ended cylinder along -Z (from z = +8 behind camera to z = -112 ahead)
    const length = 120;
    const geo = new THREE.CylinderGeometry(4.1, 4.1, length, 56, 84, true);
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0, -length * 0.5 + 8);

    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.outerUniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying float vDepth;
        varying vec2 vRadialDir;

        void main() {
          vUv = uv;
          vec3 p = position;
          // Distance ahead of the camera along -Z (0 at camera, 1 at far end)
          float d = clamp(-p.z / 112.0, 0.0, 1.0);
          vDepth = d;
          vRadialDir = normalize(p.xy);
          float vAngle = atan(vRadialDir.y, vRadialDir.x);

          // Iconic swaying S-curve wormhole bend rushing toward the camera (dd/dt < 0)
          float bend = d * d;
          p.x += sin(d * 6.4 + uTime * 2.3) * 3.8 * bend;
          p.y += cos(d * 5.2 + uTime * 1.85) * 2.9 * bend;

          // Subtle organic breathing pinch rushing forward past the camera
          float pulse = 1.0 + 0.075 * sin(d * 22.0 + uTime * 10.5 + vAngle * 2.0);
          p.xy *= pulse;

          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uProgress;
        varying vec2 vUv;
        varying float vDepth;
        varying vec2 vRadialDir;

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
          for (int i = 0; i < 4; i++) {
            s += a * vnoise(p);
            p = p * 2.04 + vec2(13.7, 29.1);
            a *= 0.5;
          }
          return s;
        }

        void main() {
          // Compute angle per-fragment from continuous (cos, sin) vector so there is ZERO ±PI seam!
          vec2 rd = normalize(vRadialDir);
          float ang = atan(rd.y, rd.x);
          // Positive +uTime with +vDepth gives phase velocity dd/dt < 0 (rushing forward toward the camera!)
          float scroll = vDepth * 14.0 + uTime * 7.4;

          // Swirling helical energy streams racing toward and past the camera
          float swirlA = ang * 3.0 + vDepth * 11.0 + uTime * 4.6;
          float swirlB = ang * 5.0 - vDepth * 8.5 - uTime * 3.8;

          vec2 nCoord1 = vec2(rd.x * 2.4 + rd.y * 1.4, scroll * 0.72);
          vec2 nCoord2 = vec2(sin(ang * 2.0) * 1.8 + uTime * 0.6, scroll * 1.35);
          float n1 = fbm(nCoord1);
          float n2 = fbm(nCoord2 + n1 * 1.4);

          // Luminous SG-1 cylindrical plasma ribs & longitudinal lightning streaks
          float ribbons = 0.5 + 0.5 * sin(swirlA + n1 * 5.2);
          float filaments = pow(clamp(0.5 + 0.5 * sin(swirlB + n2 * 6.0), 0.0, 1.0), 4.0);
          float ringPulse = pow(clamp(0.5 + 0.5 * sin(vDepth * 34.0 + uTime * 17.0 + n1 * 3.2), 0.0, 1.0), 3.0);

          vec3 deepSpace = vec3(0.015, 0.04, 0.14);
          vec3 cobalt = vec3(0.06, 0.28, 0.74);
          vec3 electricCyan = vec3(0.24, 0.78, 1.0);
          vec3 violetTint = vec3(0.38, 0.22, 0.88);
          vec3 whiteHot = vec3(0.90, 0.98, 1.0);

          vec3 col = mix(deepSpace, cobalt, smoothstep(0.18, 0.82, n1 * 0.75 + ribbons * 0.45));
          col = mix(col, violetTint, smoothstep(0.52, 0.90, n2) * 0.42);
          col += electricCyan * (filaments * 0.82 + ringPulse * 0.34);
          col += whiteHot * pow(filaments * n2, 2.2) * 1.35;

          // Bright convergence glow at the far tunnel exit ahead
          float farGlow = smoothstep(0.55, 1.0, vDepth);
          col = mix(col, vec3(0.74, 0.94, 1.0), farGlow * 0.85);
          col += whiteHot * pow(farGlow, 3.0) * (0.7 + 0.55 * smoothstep(0.72, 1.0, uProgress));

          // Soft near fade right behind the camera lens
          float nearFade = smoothstep(0.0, 0.04, vDepth);
          gl_FragColor = vec4(col * (0.45 + 0.55 * nearFade), 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private buildInnerPlasmaSheath(): void {
    // Slightly narrower counter-rotating translucent plasma ribbon layer for rich 3D parallax
    const length = 114;
    const geo = new THREE.CylinderGeometry(2.75, 2.75, length, 40, 56, true);
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0, -length * 0.5 + 4);

    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.innerUniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying float vDepth;
        varying vec2 vRadialDir;
        void main() {
          vec3 p = position;
          float d = clamp(-p.z / 110.0, 0.0, 1.0);
          vDepth = d;
          vRadialDir = normalize(p.xy);

          float bend = d * d;
          p.x += sin(d * 6.4 + uTime * 2.3) * 3.8 * bend;
          p.y += cos(d * 5.2 + uTime * 1.85) * 2.9 * bend;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying float vDepth;
        varying vec2 vRadialDir;

        void main() {
          vec2 rd = normalize(vRadialDir);
          float ang = atan(rd.y, rd.x);
          float helix1 = 0.5 + 0.5 * sin(ang * 4.0 - vDepth * 19.0 - uTime * 11.5);
          float helix2 = 0.5 + 0.5 * sin(ang * 7.0 + vDepth * 26.0 + uTime * 15.0);
          float wisps = pow(helix1 * helix2, 2.4);
          float ring = pow(0.5 + 0.5 * sin(vDepth * 44.0 + uTime * 22.0), 5.0);
          float intensity = (wisps * 0.95 + ring * 0.35) * smoothstep(0.02, 0.14, vDepth) * (1.0 - smoothstep(0.86, 1.0, vDepth));
          vec3 col = mix(vec3(0.22, 0.72, 1.0), vec3(0.82, 0.96, 1.0), clamp(wisps * 1.4, 0.0, 1.0));
          gl_FragColor = vec4(col * intensity, intensity * 0.72);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private buildWarpStarStreaks(): void {
    // 520 elongated hyperspace star streak segments flying straight past the camera
    const streakCount = 520;
    const positions = new Float32Array(streakCount * 2 * 3);
    const seeds = new Float32Array(streakCount * 2 * 3);
    const ends = new Float32Array(streakCount * 2);

    let seed = 133742;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < streakCount; i++) {
      const ang = rand() * Math.PI * 2;
      // Distributed inside the energy cylinder bore (r = 0.55..3.75)
      const r = 0.55 + Math.pow(rand(), 0.62) * 3.2;
      const x = Math.cos(ang) * r;
      const y = Math.sin(ang) * r;
      const z0 = rand() * 110.0; // wrapped modulo 110 in shader
      const speed = 42.0 + rand() * 38.0;
      const streakLen = 2.6 + rand() * 4.8;
      const hueMix = rand(); // 0=cyan-white, 0.7=pure white, 1=warm star gold

      for (let v = 0; v < 2; v++) {
        const idx = (i * 2 + v) * 3;
        positions[idx] = x;
        positions[idx + 1] = y;
        positions[idx + 2] = z0;
        seeds[idx] = speed;
        seeds[idx + 1] = streakLen;
        seeds[idx + 2] = hueMix;
        ends[i * 2 + v] = v; // 0 = head (closer), 1 = tail (further)
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.streakUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        attribute float aEnd;
        uniform float uTime;
        varying float vEnd;
        varying float vHue;
        varying float vAlpha;

        void main() {
          vEnd = aEnd;
          vHue = aSeed.z;
          // Wrap smoothly along [0, 110] rushing from far (-110) toward camera (+4)
          float span = 110.0;
          float zCycle = mod(position.z - uTime * aSeed.x, span);
          float zPos = -(zCycle + aEnd * aSeed.y) + 3.0;
          float d = clamp(-zPos / 112.0, 0.0, 1.0);

          vec3 p = vec3(position.x, position.y, zPos);
          // Match the swaying tunnel curvature rushing toward the camera
          float bend = d * d;
          p.x += sin(d * 6.4 + uTime * 2.3) * 3.8 * bend;
          p.y += cos(d * 5.2 + uTime * 1.85) * 2.9 * bend;

          vAlpha = smoothstep(0.0, 0.07, d) * (1.0 - smoothstep(0.86, 1.0, d));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vEnd;
        varying float vHue;
        varying float vAlpha;

        void main() {
          vec3 col = vHue < 0.55
            ? vec3(0.68, 0.92, 1.0)
            : (vHue < 0.85 ? vec3(0.96, 0.99, 1.0) : vec3(1.0, 0.91, 0.72));
          float headBright = mix(1.0, 0.14, vEnd);
          gl_FragColor = vec4(col * headBright, vAlpha * headBright * 0.95);
        }
      `,
    });

    const lines = new THREE.LineSegments(geo, mat);
    lines.frustumCulled = false;
    this.scene.add(lines);
  }

  private buildDistantExitCore(): void {
    // Glowing white-cyan wormhole exit aperture beacon at the far end of the tunnel
    const geo = new THREE.PlaneGeometry(24, 24);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.coreUniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          float d = 1.0;
          vec3 offset = vec3(
            sin(d * 6.4 + uTime * 2.3) * 3.8,
            cos(d * 5.2 + uTime * 1.85) * 2.9,
            -106.0
          );
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position + offset, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uProgress;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float core = exp(-r * r * 6.2);
          float halo = exp(-r * r * 1.8) * 0.55;
          float flare = 1.0 + 0.14 * sin(uTime * 18.0) + 0.9 * smoothstep(0.75, 1.0, uProgress);
          vec3 col = mix(vec3(0.28, 0.80, 1.0), vec3(0.95, 0.99, 1.0), clamp(core * 1.5, 0.0, 1.0));
          float alpha = clamp((core + halo) * flare, 0.0, 1.0);
          gl_FragColor = vec4(col * flare, alpha);
        }
      `,
    });

    const coreMesh = new THREE.Mesh(geo, mat);
    coreMesh.frustumCulled = false;
    this.scene.add(coreMesh);
  }

  public getShaderSources(): readonly string[] {
    const sources: string[] = [];
    this.scene.traverse((obj) => {
      if ('material' in obj && obj.material instanceof THREE.ShaderMaterial) {
        sources.push(obj.material.vertexShader, obj.material.fragmentShader);
      }
    });
    return sources;
  }

  public start(durationSec = 1.75): void {
    this.active = true;
    this.elapsed = 0;
    this.duration = Math.max(0.4, durationSec);
  }

  public stop(): void {
    this.active = false;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getProgress(): number {
    return this.duration > 0 ? Math.min(1, this.elapsed / this.duration) : 1;
  }

  /** Compiles all wormhole tunnel GPU programs at startup so first transit has zero frame stutter. */
  public prewarm(renderer: THREE.WebGLRenderer): void {
    renderer.compile(this.scene, this.camera);
  }

  /** Advances animation and renders the 3D wormhole tunnel directly to the active WebGL canvas. */
  public render(renderer: THREE.WebGLRenderer, aspect: number, dt: number): void {
    this.elapsed += dt;
    const progress = this.getProgress();

    this.outerUniforms.uTime.value = this.elapsed;
    this.outerUniforms.uProgress.value = progress;
    this.innerUniforms.uTime.value = this.elapsed;
    this.innerUniforms.uProgress.value = progress;
    this.streakUniforms.uTime.value = this.elapsed;
    this.streakUniforms.uProgress.value = progress;
    this.coreUniforms.uTime.value = this.elapsed;
    this.coreUniforms.uProgress.value = progress;

    // Subtle hyperspace FOV swell + gentle weightless banking roll
    const swell = Math.sin(progress * Math.PI);
    this.camera.fov = 74 + swell * 18;
    this.camera.aspect = Math.max(0.2, aspect);
    this.camera.rotation.z = Math.sin(this.elapsed * 2.5) * 0.14;
    this.camera.updateProjectionMatrix();

    renderer.render(this.scene, this.camera);
  }
}
