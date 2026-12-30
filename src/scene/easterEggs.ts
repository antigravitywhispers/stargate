import * as THREE from 'three';
import {
  animateGoauldSymbioteInPresent,
  buildGoauldSymbioteRig,
  buildSerpentGuardJaffaRig,
  computeSerpentGuardFormationOffset,
  type GoauldSymbioteRig,
  type SerpentGuardRig,
} from './goauldModels';
import { buildShibaInuRig } from './shibaModel';

export type EasterEggVisitorKind = 'cat' | 'goauld-cat' | 'shiba' | 'santa' | 'goauld-santa';

const ALL_VISITOR_KINDS: readonly EasterEggVisitorKind[] = [
  'cat',
  'goauld-cat',
  'shiba',
  'santa',
  'goauld-santa',
];

export interface EasterEggTriggerOptions {
  /** Optional deterministic override for Goa'uld Santa's random 2 Serpent Guard Jaffa escort. */
  forceSerpentGuards?: boolean;
}

interface VisitorRig {
  root: THREE.Group;
  legs: THREE.Object3D[];
  tail?: THREE.Object3D;
  head?: THREE.Object3D;
  lowerJaw?: THREE.Group;
  arms?: THREE.Object3D;
  hatPom?: THREE.Object3D;
  hatPomBaseY?: number;
  goauldEyeMaterials?: THREE.MeshStandardMaterial[];
  goauldGlowSprites?: THREE.Sprite[];
  defaultEyeHex?: number;
  giftLidPivot?: THREE.Group;
  symbiote?: GoauldSymbioteRig;
  walkSpeed: number;
  baseYOffset: number;
}

interface RingTransporterRig {
  root: THREE.Group;
  rings: THREE.Group[];
  innerGlowMaterials: THREE.MeshStandardMaterial[];
  beamCore: THREE.Mesh;
  beamCoreMat: THREE.MeshBasicMaterial;
  beamOuter: THREE.Mesh;
  beamOuterMat: THREE.MeshBasicMaterial;
  floorClipPlane: THREE.Plane;
}

export interface EasterEggHooks {
  isGateIdle: () => boolean;
  isGateActive: () => boolean;
  isSgcBunker: () => boolean;
  isIrisClosed: () => boolean;
  openIrisForVisitor: () => void;
  triggerIncomingWormhole: (originLabel: string) => void;
  closeWormhole: () => void;
  playCatMeow: () => void;
  playGoauldCatMeow: () => void;
  playShibaBark: () => void;
  playSantaHoHoHo: () => void;
  playGoauldJaffaKree: () => void;
  playRingTransporter: () => void;
  playCodeReceived: () => void;
  playIrisThud: () => void;
  triggerIrisImpact: () => void;
  setStatusMessage?: (msg: string) => void;
  getCameraPosition: () => THREE.Vector3;
  sampleGroundHeight: (x: number, z: number) => number;
}

/** Predetermined Ring Transporter spot (further out in the snow/clearing off-world; clear of walls inside SGC Bunker). */
export function getRingTransporterPadXZ(isBunker: boolean): { x: number; z: number } {
  return isBunker ? { x: -3.55, z: 5.1 } : { x: -6.2, z: 6.2 };
}

export function sampleVisitorSupportSurfaceHeight(
  x: number,
  z: number,
  isBunker: boolean,
  sampleGroundHeight: (x: number, z: number) => number,
): number {
  const groundY = sampleGroundHeight(x, z);
  let y = groundY;

  if (isBunker) {
    // SGC Bunker: steel threshold deck at y = 0.70 (z <= 0.95) sloping down steel ramp to floor (z = 5.65)
    if (Math.abs(x) < 1.35 && z >= -1.5 && z <= 5.75) {
      const rampH =
        z <= 0.95
          ? 0.70
          : THREE.MathUtils.lerp(0.70, 0.04, THREE.MathUtils.clamp((z - 0.95) / 4.7, 0, 1));
      y = Math.max(groundY, rampH);
    }
  } else {
    // Off-world stone pedestal: threshold at y = 0.63 (z <= 1.12), circular stone dais top at y = 0.545
    // out to r = 3.88m, stepping smoothly down the beveled dais rim (r in [3.88, 4.45])!
    const rGate = Math.hypot(x, z);
    if (Math.abs(x) < 1.95 && z >= -1.5 && z <= 1.12) {
      y = Math.max(groundY, 0.63);
    } else if (rGate <= 3.88) {
      y = Math.max(groundY, 0.545);
    } else if (rGate < 4.45) {
      const rimT = THREE.MathUtils.smoothstep(rGate, 3.88, 4.45);
      y = Math.max(groundY, THREE.MathUtils.lerp(0.545, groundY, rimT));
    }
  }
  return y;
}

/**
 * Pure walk-path trajectory evaluator for all incoming-wormhole Easter egg visitors.
 * Exported so automated unit invariant tests can sweep u in [0, 1] and guarantee
 * zero clipping into the off-world stone dais/threshold or SGC Bunker embarkation ramp.
 */
export function computeEasterEggWalkPosition(
  u: number,
  isBunker: boolean,
  exitSide: number,
  sampleGroundHeight: (x: number, z: number) => number,
  visitorKind: EasterEggVisitorKind = 'santa',
): { x: number; y: number; z: number } {
  let x = 0;
  let z = 0;

  if (visitorKind === 'cat' || visitorKind === 'goauld-cat') {
    const pad = getRingTransporterPadXZ(isBunker);
    if (u < 0.18) {
      // Walk full-size straight OUT OF the Event Horizon onto the Stargate pad
      const k = u / 0.18;
      x = 0;
      z = THREE.MathUtils.lerp(-1.05, 2.65, k);
    } else if (u < 0.32) {
      // Pause right on the Stargate pad to meow (or flare glowing Goa'uld eyes & deep-meow!)
      x = 0;
      z = 2.65;
    } else if (u < 0.43) {
      // Step cleanly forward off the circular stone dais / down the SGC ramp
      const k = (u - 0.32) / 0.11;
      x = 0;
      z = THREE.MathUtils.lerp(2.65, 5.15, k);
    } else if (u < 0.56) {
      // Walk straight to the predetermined Ring Transporter pad
      const k = THREE.MathUtils.smoothstep((u - 0.43) / 0.13, 0, 1);
      x = THREE.MathUtils.lerp(0, pad.x, k);
      z = THREE.MathUtils.lerp(5.15, pad.z, k);
    } else {
      // Sit centered on the Ring Transporter pad while the 5 Transport Rings activate & beam the cat away!
      x = pad.x;
      z = pad.z;
    }
  } else if (u < 0.24) {
    // Walk full-size straight OUT OF the Event Horizon (z = -1.05 behind clipping plane -> z = 2.65 on the Stargate pad!)
    const k = u / 0.24;
    x = 0;
    z = THREE.MathUtils.lerp(-1.05, 2.65, k);
  } else if (u < 0.43) {
    // Pause right on the Stargate pad to say "Ho ho ho!" / flash Goa'uld eyes, reveal symbiote & command "JAFFA, KREE!"
    x = 0;
    z = 2.65;
  } else if (u < 0.59) {
    // Walk cleanly forward off the circular stone dais / down the SGC ramp to z = 5.25
    const k = (u - 0.43) / 0.16;
    x = 0;
    z = THREE.MathUtils.lerp(2.65, 5.25, k);
  } else {
    // Curve smoothly around the DHD (at z=7.65, x=0) and stroll away
    const k = (u - 0.59) / 0.41;
    const side = exitSide;
    if (isBunker) {
      x = side * THREE.MathUtils.smoothstep(k, 0, 1) * 9.6;
      z = 5.25 + Math.sin(k * Math.PI * 0.65) * 1.25;
    } else {
      x = side * Math.pow(k, 1.15) * 15.5;
      z = 5.25 + k * 6.0;
    }
  }

  const y = sampleVisitorSupportSurfaceHeight(x, z, isBunker, sampleGroundHeight);
  return { x, y, z };
}

/**
 * Lofts a single seamless, smoothly tapering curved velvet cone along a CatmullRomCurve3
 * with verified outward-facing counter-clockwise triangle winding (never inside-out/culled!)
 * so Santa's and the Cat's drooping hats are 100% solid with zero cylinder-joint seams.
 */
export function createTaperedCurvedHatGeometry(
  pts: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegs = 28,
  radialSegs = 20,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const center = curve.getPointAt(t);
    // Gentle organic droop taper (slightly fuller near base, smooth point into pom-pom)
    const radius = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.88));
    const N = frames.normals[i];
    const B = frames.binormals[i];
    for (let j = 0; j <= radialSegs; j++) {
      const a = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      positions.push(
        center.x + radius * (ca * N.x + sa * B.x),
        center.y + radius * (ca * N.y + sa * B.y),
        center.z + radius * (ca * N.z + sa * B.z),
      );
    }
  }

  // Ensure outward-facing CCW winding by testing the first quad normal against the radial outward vector
  const p0 = curve.getPointAt(0);
  const vA = new THREE.Vector3(positions[0], positions[1], positions[2]);
  const ringStride = radialSegs + 1;
  const vB = new THREE.Vector3(
    positions[ringStride * 3],
    positions[ringStride * 3 + 1],
    positions[ringStride * 3 + 2],
  );
  const vD = new THREE.Vector3(positions[3], positions[4], positions[5]);
  const triNormal = new THREE.Vector3().subVectors(vD, vA).cross(new THREE.Vector3().subVectors(vB, vA));
  const radialOut = new THREE.Vector3().subVectors(vA, p0);
  const flipWinding = triNormal.dot(radialOut) < 0;

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      if (flipWinding) {
        indices.push(a, b, d);
        indices.push(b, c, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createGoauldGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d')!;
  const c = size * 0.5;
  // Crisp SG-1 Goa'uld golden-white eye flare with iconic subtle horizontal lens streak!
  const g = ctx.createRadialGradient(c, c, 0, c, c, c * 0.82);
  g.addColorStop(0.0, 'rgba(255, 255, 240, 1.0)');
  g.addColorStop(0.22, 'rgba(255, 224, 72, 0.98)');
  g.addColorStop(0.48, 'rgba(255, 148, 0, 0.55)');
  g.addColorStop(1.0, 'rgba(255, 110, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Iconic horizontal Goa'uld eye-flash glint streak
  const h = ctx.createLinearGradient(0, c, size, c);
  h.addColorStop(0.0, 'rgba(255, 180, 30, 0.0)');
  h.addColorStop(0.32, 'rgba(255, 225, 95, 0.68)');
  h.addColorStop(0.5, 'rgba(255, 255, 245, 0.98)');
  h.addColorStop(0.68, 'rgba(255, 225, 95, 0.68)');
  h.addColorStop(1.0, 'rgba(255, 180, 30, 0.0)');
  ctx.fillStyle = h;
  ctx.fillRect(0, c - 7, size, 14);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Holiday Stargate Easter Eggs (Low-Poly & Higher-Resolution Variants):
 * Randomly activates an incoming wormhole when idle so either
 *  1) a black cat wearing a Christmas hat (low-poly `'cat'` or higher-res `'cat-hd'`, both with a small whitish chest patch), or
 *  2) Santa Claus carrying a wrapped present (low-poly `'santa'` or higher-res `'santa-hd'`)
 * walks right through the shimmering Event Horizon, down the steps/ramp, and strolls away
 * while the Stargate shuts down behind them.
 */
export class HolidayEasterEggManager {
  public readonly group = new THREE.Group();
  private readonly hooks: EasterEggHooks;

  private idleTimer = 0;
  private nextTriggerSec = 52;
  private cycleIndex = 0;

  private state: 'IDLE' | 'WAIT_FOR_HORIZON' | 'IDC_OPENING_IRIS' | 'IRIS_IMPACT_HOLD' | 'WALKING' = 'IDLE';
  private activeKind: EasterEggVisitorKind | null = null;
  private activeRig: VisitorRig | null = null;
  private cachedRigs: Partial<Record<EasterEggVisitorKind, VisitorRig>> = {};
  private serpentGuards: [SerpentGuardRig, SerpentGuardRig] | null = null;
  private activeSerpentGuards = false;
  private ringRig: RingTransporterRig | null = null;
  /** Single shared PointLight pre-attached at construction so NUM_POINT_LIGHTS never mutates after frame 0! */
  private readonly sharedAccentLight = new THREE.PointLight(0xffa818, 0, 16, 1.5);
  private stateElapsed = 0;
  private greetingPlayed = false;
  private gateCloseTriggered = false;
  private ringSoundPlayed = false;
  private impactPlayed = false;
  private walkDuration = 10.6;
  private exitSide = -1;
  // Clips visitor geometry strictly behind z = +0.02 so they step full-size OUT OF the Event Horizon plane!
  private readonly portalClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.02);

  constructor(hooks: EasterEggHooks) {
    this.hooks = hooks;
    this.group.name = 'HolidayEasterEggs';
    this.sharedAccentLight.name = 'EasterEggSharedAccentLight';
    this.sharedAccentLight.intensity = 0;
    this.group.add(this.sharedAccentLight);
    this.scheduleNextRandomDelay();
  }

  /**
   * Pre-builds and caches all visitor rigs + Serpent Guards + Transport Ring stack once on desktop,
   * compiling ONLY `this.group` against `scene` so NUM_POINT_LIGHTS stays constant and mobile GPUs
   * never stall at startup.
   */
  public prewarm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    this.ensureAllCachedAssets();
    const prevStates: Array<{ obj: THREE.Object3D; vis: boolean }> = [];
    for (const kind of ALL_VISITOR_KINDS) {
      const rig = this.cachedRigs[kind];
      if (rig) {
        prevStates.push({ obj: rig.root, vis: rig.root.visible });
        rig.root.visible = true;
        if (rig.symbiote) {
          prevStates.push({ obj: rig.symbiote.root, vis: rig.symbiote.root.visible });
          rig.symbiote.root.visible = true;
        }
        if (rig.goauldGlowSprites) {
          for (const sp of rig.goauldGlowSprites) {
            prevStates.push({ obj: sp, vis: sp.visible });
            sp.visible = true;
          }
        }
      }
    }
    if (this.serpentGuards) {
      for (const guard of this.serpentGuards) {
        prevStates.push({ obj: guard.root, vis: guard.root.visible });
        guard.root.visible = true;
      }
    }
    if (this.ringRig) {
      prevStates.push({ obj: this.ringRig.root, vis: this.ringRig.root.visible });
      this.ringRig.root.visible = true;
      for (const r of this.ringRig.rings) {
        prevStates.push({ obj: r, vis: r.visible });
        r.visible = true;
      }
      prevStates.push({ obj: this.ringRig.beamCore, vis: this.ringRig.beamCore.visible });
      prevStates.push({ obj: this.ringRig.beamOuter, vis: this.ringRig.beamOuter.visible });
      this.ringRig.beamCore.visible = true;
      this.ringRig.beamOuter.visible = true;
    }

    renderer.compile(this.group, camera, scene);

    for (const entry of prevStates) {
      entry.obj.visible = entry.vis;
    }
  }

  private ensureVisitorAsset(kind: EasterEggVisitorKind): VisitorRig {
    const existing = this.cachedRigs[kind];
    if (existing) return existing;

    let built: VisitorRig;
    if (kind === 'cat') {
      built = this.buildChristmasCatHiRes(false);
    } else if (kind === 'goauld-cat') {
      built = this.buildChristmasCatHiRes(true);
    } else if (kind === 'shiba') {
      const shibaParts = buildShibaInuRig();
      built = {
        root: shibaParts.root,
        legs: shibaParts.legs,
        tail: shibaParts.tail,
        head: shibaParts.head,
        lowerJaw: shibaParts.lowerJaw,
        walkSpeed: 11.2,
        baseYOffset: 0.0,
      };
    } else if (kind === 'goauld-santa') {
      built = this.buildSantaWithPresentHiRes(true);
    } else {
      built = this.buildSantaWithPresentHiRes(false);
    }

    this.attachPortalClipPlane(built.root);
    built.root.visible = false;
    this.group.add(built.root);
    this.cachedRigs[kind] = built;
    return built;
  }

  private ensureSerpentGuardsAsset(): [SerpentGuardRig, SerpentGuardRig] {
    if (!this.serpentGuards) {
      const leftGuard = buildSerpentGuardJaffaRig();
      const rightGuard = buildSerpentGuardJaffaRig();
      this.attachPortalClipPlane(leftGuard.root);
      this.attachPortalClipPlane(rightGuard.root);
      leftGuard.root.visible = false;
      rightGuard.root.visible = false;
      this.group.add(leftGuard.root, rightGuard.root);
      this.serpentGuards = [leftGuard, rightGuard];
    }
    return this.serpentGuards;
  }

  private ensureRingTransporterAsset(): RingTransporterRig {
    if (!this.ringRig) {
      const pad = getRingTransporterPadXZ(false);
      const padY = this.hooks.sampleGroundHeight(pad.x, pad.z);
      this.ringRig = this.buildRingTransporterRig(pad.x, padY, pad.z);
      this.ringRig.root.visible = false;
      this.group.add(this.ringRig.root);
    }
    return this.ringRig;
  }

  private ensureAllCachedAssets(): void {
    for (const kind of ALL_VISITOR_KINDS) {
      this.ensureVisitorAsset(kind);
    }
    this.ensureSerpentGuardsAsset();
    this.ensureRingTransporterAsset();
  }

  private attachPortalClipPlane(root: THREE.Group): void {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          m.clippingPlanes = [this.portalClipPlane];
          m.clipShadows = true;
        }
      }
    });
  }

  private resetRigVisuals(rig: VisitorRig): void {
    rig.root.visible = false;
    rig.root.scale.setScalar(1.0);
    rig.root.rotation.set(0, 0, 0);
    for (const leg of rig.legs) leg.rotation.set(0, 0, 0);
    if (rig.head) rig.head.rotation.set(0, 0, 0);
    if (rig.lowerJaw) rig.lowerJaw.rotation.set(0, 0, 0);
    if (rig.arms) rig.arms.rotation.set(0, 0, 0);
    if (rig.goauldEyeMaterials) {
      const baseHex = rig.defaultEyeHex ?? 0x152232;
      for (const em of rig.goauldEyeMaterials) {
        em.emissiveIntensity = baseHex === 0xb6f536 ? 0.55 : 0;
        em.color.setHex(baseHex);
      }
    }
    if (rig.goauldGlowSprites) {
      for (const sp of rig.goauldGlowSprites) {
        sp.visible = false;
        (sp.material as THREE.SpriteMaterial).opacity = 0;
      }
    }
    this.sharedAccentLight.intensity = 0;
    if (rig.giftLidPivot) rig.giftLidPivot.rotation.set(0, 0, 0);
    if (rig.symbiote) rig.symbiote.root.visible = false;
  }

  private resetSerpentGuardVisuals(guard: SerpentGuardRig): void {
    guard.root.visible = false;
    guard.root.scale.setScalar(1.0);
    guard.root.rotation.set(0, 0, 0);
    for (const leg of guard.legs) leg.rotation.set(0, 0, 0);
    guard.head.rotation.set(0, 0, 0);
    guard.rightArm.rotation.set(0, 0, 0);
    guard.leftArm.rotation.set(0, 0, 0);
    for (const em of guard.eyeMaterials) em.emissiveIntensity = 0.98;
    guard.staffGlowMat.emissiveIntensity = 0.9;
  }

  private resetRingRigVisuals(rr: RingTransporterRig): void {
    rr.root.visible = false;
    for (const r of rr.rings) {
      r.position.y = -0.30;
      r.visible = false;
    }
    for (const m of rr.innerGlowMaterials) m.emissiveIntensity = 0;
    rr.beamCore.visible = false;
    rr.beamOuter.visible = false;
    rr.beamCoreMat.opacity = 0;
    rr.beamOuterMat.opacity = 0;
    this.sharedAccentLight.intensity = 0;
  }

  private scheduleNextRandomDelay(): void {
    // Randomize between 30s and 60s of continuous idle time
    this.nextTriggerSec = 30 + Math.random() * 30;
    this.idleTimer = 0;
  }

  public isActive(): boolean {
    return this.state !== 'IDLE';
  }

  public getActiveVisitor(): EasterEggVisitorKind | null {
    return this.activeKind;
  }

  public hasActiveSerpentGuards(): boolean {
    return this.activeSerpentGuards && this.activeKind === 'goauld-santa';
  }

  /** Cancels any active Easter egg immediately (hides cached rigs with zero GC or shader recompile!). */
  public clearImmediate(): void {
    if (this.activeRig) {
      this.resetRigVisuals(this.activeRig);
      this.activeRig = null;
    }
    if (this.serpentGuards) {
      for (const guard of this.serpentGuards) {
        this.resetSerpentGuardVisuals(guard);
      }
    }
    if (this.ringRig) {
      this.resetRingRigVisuals(this.ringRig);
    }
    this.state = 'IDLE';
    this.activeKind = null;
    this.activeSerpentGuards = false;
    this.stateElapsed = 0;
    this.greetingPlayed = false;
    this.gateCloseTriggered = false;
    this.ringSoundPlayed = false;
    this.impactPlayed = false;
  }

  /**
   * Launches an incoming wormhole Easter egg right away (cycles through all 4 variants if omitted).
   */
  public trigger(
    kind?: EasterEggVisitorKind,
    options?: EasterEggTriggerOptions,
  ): EasterEggVisitorKind {
    this.clearImmediate();
    const chosen: EasterEggVisitorKind =
      kind ?? ALL_VISITOR_KINDS[this.cycleIndex++ % ALL_VISITOR_KINDS.length];
    this.activeKind = chosen;
    this.activeSerpentGuards =
      chosen === 'goauld-santa' ? (options?.forceSerpentGuards ?? Math.random() < 0.5) : false;
    this.state = 'WAIT_FOR_HORIZON';
    this.stateElapsed = 0;
    this.greetingPlayed = false;
    this.gateCloseTriggered = false;
    this.impactPlayed = false;
    this.exitSide =
      chosen === 'cat' || chosen === 'goauld-cat' || chosen === 'shiba' ? -1 : 1;

    // Keep the Iris state intact during incoming dialing — once the wormhole connects,
    // friendly Santa, Cat & Shiba Inu transmit a valid IDC ("Code received!"), while Goa'uld visitors hit the closed Iris!
    const label =
      chosen === 'cat'
        ? 'Holiday Cat'
        : chosen === 'goauld-cat'
          ? 'System Lord Bastet'
          : chosen === 'shiba'
            ? 'Shiba Inu'
            : chosen === 'goauld-santa'
              ? 'System Lord Claus'
              : 'North Pole';
    this.hooks.triggerIncomingWormhole(label);
    return chosen;
  }

  public update(dt: number, elapsed: number): void {
    if (this.state === 'IDLE') {
      if (this.hooks.isGateIdle()) {
        this.idleTimer += dt;
        if (this.idleTimer >= this.nextTriggerSec) {
          this.scheduleNextRandomDelay();
          this.trigger();
        }
      } else {
        // User is actively using the gate; keep timer calm so we never interrupt them
        this.idleTimer = 0;
      }
      return;
    }

    this.stateElapsed += dt;

    if (this.state === 'WAIT_FOR_HORIZON') {
      // Wait for full 7-chevron incoming cascade (~11.0s) + kawoosh (or immediate seal behind closed Iris!)
      if (this.hooks.isGateActive() || this.stateElapsed >= 20.0) {
        const kind = this.activeKind ?? 'cat';
        if (this.hooks.isIrisClosed()) {
          if (kind === 'goauld-santa' || kind === 'goauld-cat') {
            // No valid IDC! Keep the Iris closed — Goa'uld visitors impact the Titanium Iris with a heavy THUD!
            this.state = 'IRIS_IMPACT_HOLD';
            this.stateElapsed = 0;
            this.impactPlayed = false;
            this.hooks.setStatusMessage?.('No IDC signal received — holding Titanium Iris closed!');
          } else {
            // Valid IDC from Good Santa or Holiday Cat -> "Code received!" + open the Iris!
            this.hooks.playCodeReceived();
            this.hooks.openIrisForVisitor();
            this.hooks.setStatusMessage?.('IDC verified ("Code received!") — opening Titanium Iris…');
            this.state = 'IDC_OPENING_IRIS';
            this.stateElapsed = 0;
          }
        } else {
          this.spawnVisitor(kind);
          this.state = 'WALKING';
          this.stateElapsed = 0;
        }
      }
      return;
    }

    if (this.state === 'IDC_OPENING_IRIS') {
      // Wait for the 20 titanium blades to slide smoothly open (~1.95s) before Santa or Cat steps through
      if (this.stateElapsed >= 1.95) {
        this.spawnVisitor(this.activeKind ?? 'cat');
        this.state = 'WALKING';
        this.stateElapsed = 0;
      }
      return;
    }

    if (this.state === 'IRIS_IMPACT_HOLD') {
      // Brief pause after incoming wormhole connects behind closed Iris -> heavy metallic THUD!
      if (!this.impactPlayed && this.stateElapsed >= 0.95) {
        this.impactPlayed = true;
        this.hooks.playIrisThud();
        this.hooks.triggerIrisImpact();
        this.hooks.setStatusMessage?.('THUD! Impact on the closed Iris — unauthorized traveler blocked.');
      }
      if (this.stateElapsed >= 3.1) {
        if (this.hooks.isGateActive()) {
          this.hooks.closeWormhole();
        }
        this.clearImmediate();
        this.scheduleNextRandomDelay();
      }
      return;
    }

    if (this.state === 'WALKING' && this.activeRig) {
      const t = this.stateElapsed;
      const u = Math.min(1, t / this.walkDuration);

      const isCat = this.activeKind === 'cat' || this.activeKind === 'goauld-cat';
      const isGoauldCat = this.activeKind === 'goauld-cat';
      const isShiba = this.activeKind === 'shiba';
      const isGoauldSanta = this.activeKind === 'goauld-santa';
      const isGoauld = isGoauldCat || isGoauldSanta;
      const isBunker = this.hooks.isSgcBunker();

      // Pause on the Stargate pad and play meow / deep Goa'uld meow / Shiba bark / "Ho ho ho!" / "JAFFA, KREE!"
      const greetThreshold = isCat ? 0.19 : 0.25;
      if (!this.greetingPlayed && u >= greetThreshold) {
        this.greetingPlayed = true;
        if (isGoauldCat) this.hooks.playGoauldCatMeow();
        else if (isCat) this.hooks.playCatMeow();
        else if (isShiba) this.hooks.playShibaBark();
        else if (isGoauldSanta) this.hooks.playGoauldJaffaKree();
        else this.hooks.playSantaHoHoHo();
      }

      // Trigger Stargate shutdown right as the visitor finishes their pad pause & starts walking away!
      const closeThreshold = isCat ? 0.34 : 0.45;
      if (!this.gateCloseTriggered && u >= closeThreshold) {
        this.gateCloseTriggered = true;
        if (this.hooks.isGateActive()) {
          this.hooks.closeWormhole();
        }
      }

      const pos = this.evaluateWalkPosition(u, isBunker);
      const nextPos = this.evaluateWalkPosition(Math.min(1, u + 0.012), isBunker);

      const rig = this.activeRig;
      rig.root.position.set(pos.x, pos.y + rig.baseYOffset, pos.z);

      const dx = nextPos.x - pos.x;
      const dz = nextPos.z - pos.z;
      const moving = Math.hypot(dx, dz) > 0.002;
      if (moving) {
        rig.root.rotation.y = Math.atan2(dx, dz);
      } else if (isGoauld) {
        // Goa'uld Santa & Goa'uld Cat turn directly toward the live camera!
        const camPos = this.hooks.getCameraPosition();
        const toCamYaw = Math.atan2(camPos.x - pos.x, camPos.z - pos.z);
        let diff = toCamYaw - rig.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        rig.root.rotation.y += diff * Math.min(1, dt * 7.5);
      } else if (isCat && u >= 0.55) {
        // Seated on the Ring Transporter pad, face toward the viewer while the 5 Transport Rings rise around the cat!
        const camPos = this.hooks.getCameraPosition();
        const toCamYaw = Math.atan2(camPos.x - pos.x, camPos.z - pos.z);
        let diff = toCamYaw - rig.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        rig.root.rotation.y += diff * Math.min(1, dt * 6.0);
      } else {
        // On the pad pause, face slightly toward the front camera while meowing / laughing!
        rig.root.rotation.y = THREE.MathUtils.lerp(rig.root.rotation.y, -0.22, Math.min(1, dt * 5));
      }

      // Animate walking cycle, tail wag, jolly greeting nod, Shiba happy bark jaw, Goa'uld eye-glow flare, and present symbiote!
      const cycle = elapsed * rig.walkSpeed * (moving ? 1.0 : 0.22);
      const stride = moving ? (isCat || isShiba ? 0.54 : 0.48) : 0.02;
      for (let i = 0; i < rig.legs.length; i++) {
        const phase = rig.legs.length === 4 ? (i === 0 || i === 3 ? 0 : Math.PI) : i % 2 === 0 ? 0 : Math.PI;
        rig.legs[i].rotation.x = Math.sin(cycle + phase) * stride;
      }
      if (moving) {
        rig.root.position.y += Math.abs(Math.sin(cycle)) * (isCat || isShiba ? 0.042 : 0.048);
      }
      if (rig.tail) {
        if (isShiba) {
          // Energetic happy Shiba donut-tail wag (extra fast when greeting & barking!)
          const wagRate = moving ? 10.5 : 16.5;
          rig.tail.rotation.z = Math.sin(elapsed * wagRate) * (moving ? 0.26 : 0.40);
          rig.tail.rotation.x = Math.sin(elapsed * 5.0) * 0.06;
        } else {
          rig.tail.rotation.z = Math.sin(elapsed * 5.0) * 0.32;
          rig.tail.rotation.x = 0.28 + Math.sin(elapsed * 2.4) * 0.10;
        }
      }
      if (rig.lowerJaw && isShiba) {
        // Happy open-mouth Shiba smile while walking, lively barking jaw snaps during pad pause!
        const barking = !moving && u >= 0.24 && u <= 0.43;
        rig.lowerJaw.rotation.x = barking
          ? 0.14 + 0.34 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * 18.0), 1.6)
          : 0.12 + 0.04 * Math.sin(elapsed * 6.0);
      }
      if (rig.head) {
        if (!moving && isGoauld) {
          // Lock head gaze straight onto the live camera lens (pitch + fine yaw)
          const camPos = this.hooks.getCameraPosition();
          const headWorldY = pos.y + (isGoauldCat ? 0.72 : 1.56);
          const horizDist = Math.max(0.4, Math.hypot(camPos.x - pos.x, camPos.z - pos.z));
          const pitchToCam = THREE.MathUtils.clamp(-Math.atan2(camPos.y - headWorldY, horizDist), -0.52, 0.38);
          rig.head.rotation.y = THREE.MathUtils.lerp(rig.head.rotation.y, 0, Math.min(1, dt * 8));
          rig.head.rotation.x = THREE.MathUtils.lerp(rig.head.rotation.x, pitchToCam, Math.min(1, dt * 8));
        } else if (!moving && isShiba) {
          // Curious playful Shiba head tilt & cheerful bark-nod facing the viewer!
          rig.head.rotation.y = Math.sin(elapsed * 4.5) * 0.22;
          rig.head.rotation.z = Math.sin(elapsed * 3.2) * 0.16;
          rig.head.rotation.x = -0.14 + Math.sin(elapsed * 14.0) * 0.10;
        } else {
          rig.head.rotation.z = 0;
          rig.head.rotation.y = moving ? Math.sin(elapsed * 2.2) * 0.10 : Math.sin(elapsed * 3.8) * 0.22;
          // Cute upward chin tilt during meow / jovial laugh nod during "Ho ho ho!"
          rig.head.rotation.x = moving ? 0 : isCat ? -0.14 + Math.sin(elapsed * 5.5) * 0.08 : Math.sin(elapsed * 9.0) * 0.12;
        }
      }
      // Classic SG-1 Goa'uld golden-white eye flare during pad pause ("JAFFA, KREE!" / deep Goa'uld meow!)
      if (isGoauld && rig.goauldEyeMaterials && rig.goauldGlowSprites) {
        const startU = isGoauldCat ? 0.175 : 0.235;
        const peakInU = isGoauldCat ? 0.205 : 0.275;
        const fadeStartU = isGoauldCat ? 0.305 : 0.40;
        const endU = isGoauldCat ? 0.355 : 0.455;
        const flareIn = THREE.MathUtils.smoothstep(u, startU, peakInU);
        const flareOut = 1.0 - THREE.MathUtils.smoothstep(u, fadeStartU, endU);
        const surge = 0.85 + 0.25 * Math.sin((u - startU) * 58.0);
        const glow = THREE.MathUtils.clamp(flareIn * flareOut * surge, 0, 1.25);
        const baseColor = new THREE.Color(rig.defaultEyeHex ?? 0x152232);
        for (const em of rig.goauldEyeMaterials) {
          const restEmissive = isGoauldCat ? 0.55 : 0.0;
          em.emissiveIntensity = restEmissive + glow * 3.8;
          em.color.setRGB(
            THREE.MathUtils.lerp(baseColor.r, 1.0, Math.min(1, glow)),
            THREE.MathUtils.lerp(baseColor.g, 0.88, Math.min(1, glow)),
            THREE.MathUtils.lerp(baseColor.b, 0.25, Math.min(1, glow)),
          );
        }
        const baseSpriteScale = isGoauldCat ? 0.095 : 0.075;
        const extraSpriteScale = isGoauldCat ? 0.16 : 0.14;
        for (const sp of rig.goauldGlowSprites) {
          sp.visible = glow > 0.03;
          const sc = baseSpriteScale + glow * extraSpriteScale;
          sp.scale.set(sc * 1.38, sc * 0.96, 1);
          (sp.material as THREE.SpriteMaterial).opacity = Math.min(1, glow * 0.98);
        }
        if (!(isCat && u >= 0.56)) {
          this.sharedAccentLight.color.setHex(0xffa818);
          this.sharedAccentLight.distance = 2.4;
          this.sharedAccentLight.decay = 2.0;
          this.sharedAccentLight.position.set(
            pos.x + Math.sin(rig.root.rotation.y) * 0.45,
            pos.y + (isGoauldCat ? 0.76 : 1.62),
            pos.z + Math.cos(rig.root.rotation.y) * 0.45,
          );
          this.sharedAccentLight.intensity = glow * (isGoauldCat ? 0.48 : 0.55);
        }
      }

      // Goa'uld Symbiote emerging from Goa'uld Santa's present, wiggling & snapping jaws for ~1.3s, then going back in!
      if (isGoauldSanta && rig.symbiote && rig.giftLidPivot) {
        const symT = THREE.MathUtils.clamp((u - 0.24) / 0.19, 0, 1);
        animateGoauldSymbioteInPresent(rig.symbiote, rig.giftLidPivot, symT, elapsed);
      }

      // Optional random 2 Serpent Guard Jaffa flanking Goa'uld Santa in royal V-formation!
      if (isGoauldSanta && this.activeSerpentGuards && this.serpentGuards) {
        const pathYaw = moving ? Math.atan2(dx, dz) : 0;
        const fwdX = Math.sin(pathYaw);
        const fwdZ = Math.cos(pathYaw);
        const rightX = Math.cos(pathYaw);
        const rightZ = -Math.sin(pathYaw);
        const camPos = this.hooks.getCameraPosition();
        const exitScale = 1.0 - THREE.MathUtils.smoothstep(u, 0.92, 1.0);
        const salutePulse =
          THREE.MathUtils.smoothstep(u, 0.25, 0.29) * (1.0 - THREE.MathUtils.smoothstep(u, 0.39, 0.44));

        for (let idx = 0; idx < 2; idx++) {
          const guard = this.serpentGuards[idx];
          const side: -1 | 1 = idx === 0 ? -1 : 1;
          const off = computeSerpentGuardFormationOffset(u, side, isBunker);
          const gx = pos.x + rightX * off.lateral + fwdX * off.back;
          const gz = pos.z + rightZ * off.lateral + fwdZ * off.back;
          const gy = sampleVisitorSupportSurfaceHeight(gx, gz, isBunker, this.hooks.sampleGroundHeight);

          guard.root.visible = true;
          guard.root.scale.setScalar(Math.max(0.001, exitScale));
          guard.root.position.set(gx, gy, gz);
          if (moving) {
            guard.root.position.y += Math.abs(Math.sin(cycle + idx * 0.6)) * 0.042;
            guard.root.rotation.y = pathYaw;
          } else {
            const toCamYaw = Math.atan2(camPos.x - gx, camPos.z - gz);
            let diff = toCamYaw - guard.root.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            guard.root.rotation.y += diff * Math.min(1, dt * 6.5);
          }

          // Marching gait & crisp Jaffa Ma'Tok staff salute on "JAFFA, KREE!"
          const gStride = moving ? 0.44 : 0.015;
          guard.legs[0].rotation.x = Math.sin(cycle + idx * 0.6) * gStride;
          guard.legs[1].rotation.x = Math.sin(cycle + idx * 0.6 + Math.PI) * gStride;
          guard.leftArm.rotation.x = moving ? -Math.sin(cycle + idx * 0.6) * 0.28 : 0.04;
          guard.rightArm.rotation.x = moving
            ? Math.sin(cycle + idx * 0.6) * 0.10
            : -salutePulse * 0.36;
          guard.head.rotation.y = moving ? Math.sin(elapsed * 2.0 + idx) * 0.06 : 0;
          guard.staffGlowMat.emissiveIntensity = 0.85 + salutePulse * 2.4;
          for (const em of guard.eyeMaterials) {
            // Keep ruby-red jewel intensity strictly in deep crimson range under ACES Filmic tone mapping
            em.emissiveIntensity = 0.98 + salutePulse * 0.38;
          }
        }
      }
      if (rig.arms) {
        rig.arms.rotation.x = moving ? Math.sin(cycle) * 0.07 : Math.sin(elapsed * 8.0) * 0.06;
      }
      if (rig.hatPom) {
        const baseY = rig.hatPomBaseY ?? 0.34;
        rig.hatPom.position.y = baseY + Math.sin(cycle * 2) * 0.018;
      }

      // Cat Ring Transporter activation sequence (u in [0.56, 0.98] -> ~6.3s matching 5.94s SG-1 Ring Transporter SFX!)
      if (isCat && this.ringRig) {
        if (u >= 0.56) {
          if (!this.ringSoundPlayed) {
            this.ringSoundPlayed = true;
            this.hooks.playRingTransporter();
          }
          const ringT = THREE.MathUtils.clamp((u - 0.56) / 0.42, 0, 1);
          this.updateRingTransporter(this.ringRig, ringT, elapsed);
          // Cat teleports away cleanly at the blinding cool-white flash peak (ringT = 0.56)!
          rig.root.visible = ringT < 0.56;
          rig.root.scale.setScalar(1.0);
        } else {
          // Completely hidden beneath untouched snow/ground until the cat reaches the transport spot!
          rig.root.visible = true;
          rig.root.scale.setScalar(1.0);
        }
      } else {
        // Full 1.0 scale from the very beginning so Santa walks out of the Event Horizon (zero grow-in!),
        // fading cleanly only at the distant exit.
        const exitScale = 1.0 - THREE.MathUtils.smoothstep(u, 0.92, 1.0);
        rig.root.scale.setScalar(Math.max(0.001, exitScale));
      }

      if (u >= 1) {
        this.clearImmediate();
        this.scheduleNextRandomDelay();
      }
    }
  }

  private evaluateWalkPosition(u: number, isBunker: boolean): { x: number; y: number; z: number } {
    return computeEasterEggWalkPosition(
      u,
      isBunker,
      this.exitSide,
      this.hooks.sampleGroundHeight,
      this.activeKind ?? 'santa',
    );
  }

  private spawnVisitor(kind: EasterEggVisitorKind): void {
    if (this.activeRig) {
      this.resetRigVisuals(this.activeRig);
    }
    if (this.serpentGuards) {
      for (const guard of this.serpentGuards) {
        this.resetSerpentGuardVisuals(guard);
      }
    }
    if (this.ringRig) {
      this.resetRingRigVisuals(this.ringRig);
    }
    this.ringSoundPlayed = false;

    const isBunker = this.hooks.isSgcBunker();
    const rig = this.ensureVisitorAsset(kind);
    this.resetRigVisuals(rig);
    this.activeRig = rig;

    if (kind === 'cat' || kind === 'goauld-cat') {
      // 15.6s total: walk out, meow / Goa'uld eye-flare deep meow, walk to Ring Transporter & beam away!
      this.walkDuration = kind === 'goauld-cat' ? 15.8 : 15.2;
      const rr = this.ensureRingTransporterAsset();
      const pad = getRingTransporterPadXZ(isBunker);
      const padY = this.hooks.sampleGroundHeight(pad.x, pad.z);
      rr.root.position.set(pad.x, padY, pad.z);
      rr.floorClipPlane.constant = -(padY - 0.01);
      rr.root.visible = true;
    } else if (kind === 'goauld-santa') {
      // 13.0s gives a generous ~2.5s pause for eye flare + present lid opening + wiggling symbiote + "JAFFA, KREE!"
      this.walkDuration = 13.0;
    } else if (kind === 'shiba') {
      this.walkDuration = 11.8;
    } else {
      this.walkDuration = 11.4;
    }

    // Position immediately behind the portal so frame 0 never flashes at world origin
    const startPos = this.evaluateWalkPosition(0, isBunker);
    rig.root.position.set(startPos.x, startPos.y + rig.baseYOffset, startPos.z);
    rig.root.visible = true;

    if (kind === 'goauld-santa' && this.activeSerpentGuards) {
      const guards = this.ensureSerpentGuardsAsset();
      for (let idx = 0; idx < 2; idx++) {
        const guard = guards[idx];
        const side: -1 | 1 = idx === 0 ? -1 : 1;
        const off = computeSerpentGuardFormationOffset(0, side, isBunker);
        const gx = startPos.x + off.lateral;
        const gz = startPos.z + off.back;
        const gy = sampleVisitorSupportSurfaceHeight(gx, gz, isBunker, this.hooks.sampleGroundHeight);
        guard.root.position.set(gx, gy, gz);
        guard.root.visible = true;
      }
    }
  }

  /**
   * Builds a screen-accurate 5-ring Stargate SG-1 Transport Ring stack modeled on the user's
   * reference images: stepped gunmetal-slate beveled LatheGeometry rings with recessed horizontal
   * shadow channels, 24 raised radial trapezoidal ribs, 24 inner aperture teeth catching cool
   * silver-blue/ice-white transport light, and ZERO floor pad (rings emerge directly out of the snow/ground!).
   */
  private buildRingTransporterRig(padX: number, padY: number, padZ: number): RingTransporterRig {
    const root = new THREE.Group();
    root.name = 'RingTransporter';
    root.position.set(padX, padY, padZ);

    // Clip rising/retracting rings cleanly right at ground/snow level so they emerge directly out of the snow!
    const floorClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(padY - 0.01));

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x565d67,
      roughness: 0.40,
      metalness: 0.78,
      clippingPlanes: [floorClipPlane],
    });
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0x3b414a,
      roughness: 0.46,
      metalness: 0.74,
      clippingPlanes: [floorClipPlane],
    });
    const innerReflectMat = new THREE.MeshStandardMaterial({
      color: 0x8795a6,
      emissive: new THREE.Color(0xcceaff),
      emissiveIntensity: 0.0,
      roughness: 0.24,
      metalness: 0.88,
      clippingPlanes: [floorClipPlane],
    });

    // Stepped SG-1 Transport Ring cross-section profile (x = radius, y = height relative to ring center)
    const rIn = 1.00;
    const rOut = 1.38;
    const profile: THREE.Vector2[] = [
      new THREE.Vector2(rIn + 0.04, -0.075), // bottom inner edge
      new THREE.Vector2(rOut - 0.06, -0.075), // bottom outer step
      new THREE.Vector2(rOut - 0.02, -0.052), // lower outer bevel
      new THREE.Vector2(rOut - 0.02, -0.026), // lower band
      new THREE.Vector2(rOut - 0.055, -0.020), // recessed groove 1
      new THREE.Vector2(rOut - 0.055, -0.004),
      new THREE.Vector2(rOut, 0.002), // mid widest ridge
      new THREE.Vector2(rOut, 0.028),
      new THREE.Vector2(rOut - 0.045, 0.034), // recessed groove 2
      new THREE.Vector2(rOut - 0.045, 0.048),
      new THREE.Vector2(rOut - 0.015, 0.056), // upper rim shoulder
      new THREE.Vector2(rOut - 0.045, 0.078), // top outer chamfer
      new THREE.Vector2(rIn + 0.05, 0.078), // wide flat sculpted top deck
      new THREE.Vector2(rIn + 0.01, 0.052), // top inner chamfer
      new THREE.Vector2(rIn, 0.020), // inner vertical face
      new THREE.Vector2(rIn, -0.035),
      new THREE.Vector2(rIn + 0.04, -0.075),
    ];
    const ringLatheGeo = new THREE.LatheGeometry(profile, 64);

    // Reflective inner bevel liner that catches the cool ice-white / silver-blue interior transport glow
    const innerLinerGeo = new THREE.CylinderGeometry(rIn + 0.015, rIn + 0.042, 0.132, 48, 1, true);
    // 24 outer radial trapezoidal ribs + top deck segment dividers + 24 inner crenulated teeth
    const outerRibGeo = new THREE.BoxGeometry(0.052, 0.156, 0.35);
    const innerToothGeo = new THREE.BoxGeometry(0.088, 0.118, 0.068);
    const lowerLugGeo = new THREE.BoxGeometry(0.115, 0.038, 0.055);

    const rings: THREE.Group[] = [];
    const innerGlowMaterials: THREE.MeshStandardMaterial[] = [innerReflectMat];

    for (let i = 0; i < 5; i++) {
      const rGroup = new THREE.Group();

      const ringMesh = new THREE.Mesh(ringLatheGeo, bodyMat);
      ringMesh.castShadow = true;
      ringMesh.receiveShadow = true;
      rGroup.add(ringMesh);

      const linerMesh = new THREE.Mesh(innerLinerGeo, innerReflectMat);
      rGroup.add(linerMesh);

      const segCount = 24;
      const ribInst = new THREE.InstancedMesh(outerRibGeo, ribMat, segCount);
      const toothInst = new THREE.InstancedMesh(innerToothGeo, innerReflectMat, segCount);
      const lugInst = new THREE.InstancedMesh(lowerLugGeo, ribMat, segCount);
      const dummy = new THREE.Object3D();

      for (let k = 0; k < segCount; k++) {
        const a = (k / segCount) * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);

        // Raised radial divider rib spanning top deck & outer stepped bevel
        const rRib = (rIn + rOut) * 0.5 + 0.015;
        dummy.position.set(sa * rRib, 0.004, ca * rRib);
        dummy.rotation.set(0, a, 0);
        dummy.updateMatrix();
        ribInst.setMatrixAt(k, dummy.matrix);

        // Crenellated inner aperture block/tooth (distinctive alternating inner blocks in reference!)
        const rTooth = rIn + 0.025;
        dummy.position.set(sa * rTooth, -0.002, ca * rTooth);
        dummy.rotation.set(0, a, 0);
        dummy.updateMatrix();
        toothInst.setMatrixAt(k, dummy.matrix);

        // Bottom stepped notch lug around outer circumference
        const rLug = rOut - 0.03;
        dummy.position.set(sa * rLug, -0.068, ca * rLug);
        dummy.rotation.set(0, a, 0);
        dummy.updateMatrix();
        lugInst.setMatrixAt(k, dummy.matrix);
      }
      ribInst.instanceMatrix.needsUpdate = true;
      toothInst.instanceMatrix.needsUpdate = true;
      lugInst.instanceMatrix.needsUpdate = true;
      rGroup.add(ribInst, toothInst, lugInst);

      // Parked completely hidden below the snow/ground clip plane until activated
      rGroup.position.y = -0.30;
      rGroup.visible = false;
      root.add(rGroup);
      rings.push(rGroup);
    }

    // Cool brilliant ice-white / pale silver-blue matter-stream transport flash column (matching reference!)
    const beamCoreMat = new THREE.MeshBasicMaterial({
      color: 0xf4fbff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 2.25, 32, 1, true), beamCoreMat);
    beamCore.position.y = 1.15;
    beamCore.visible = false;
    root.add(beamCore);

    const beamOuterMat = new THREE.MeshBasicMaterial({
      color: 0x9cd8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamOuter = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.22, 2.55, 32, 1, true), beamOuterMat);
    beamOuter.position.y = 1.28;
    beamOuter.visible = false;
    root.add(beamOuter);

    return {
      root,
      rings,
      innerGlowMaterials,
      beamCore,
      beamCoreMat,
      beamOuter,
      beamOuterMat,
      floorClipPlane,
    };
  }

  private updateRingTransporter(rr: RingTransporterRig, ringT: number, elapsed: number): void {
    // 0.00 -> 0.25: 5 heavy stepped gunmetal rings rise sequentially straight out of the snow/ground!
    // 0.25 -> 0.65: Cool ice-white / silver-blue matter-stream energy surges to blinding flash peak at 0.56!
    // 0.65 -> 0.98: 5 rings drop swiftly back down cleanly beneath the snow/ground!
    const targetHeights = [0.22, 0.62, 1.02, 1.42, 1.82];
    const parkY = -0.28;

    for (let i = 0; i < rr.rings.length; i++) {
      const riseDelay = (4 - i) * 0.025;
      const riseProgress = THREE.MathUtils.smoothstep(ringT, riseDelay, 0.22 + riseDelay * 0.5);
      const dropDelay = i * 0.032;
      const dropProgress = THREE.MathUtils.smoothstep(ringT, 0.66 + dropDelay, 0.88 + dropDelay * 0.6);

      const deploy = riseProgress * (1.0 - dropProgress);
      const y = THREE.MathUtils.lerp(parkY, targetHeights[i], deploy);
      const hover = deploy > 0.9 ? Math.sin(elapsed * 16.0 + i * 1.4) * 0.010 : 0;
      rr.rings[i].position.y = y + hover;
      rr.rings[i].visible = deploy > 0.01;
    }

    // Cool ice-white transport flash centered at ringT = 0.56 (keeping rings crisp & readable during rise/drop!)
    const warmUp = THREE.MathUtils.smoothstep(ringT, 0.28, 0.53) * (1.0 - THREE.MathUtils.smoothstep(ringT, 0.60, 0.76));
    const flashSpike = Math.exp(-Math.pow((ringT - 0.56) / 0.065, 2));
    const energy = Math.min(1.2, warmUp * 0.55 + flashSpike * 1.12);

    for (const m of rr.innerGlowMaterials) {
      m.emissiveIntensity = 0.15 + energy * 1.9;
    }

    rr.beamCore.visible = energy > 0.04;
    rr.beamOuter.visible = energy > 0.04;
    rr.beamCoreMat.opacity = Math.min(0.95, energy * 0.84);
    rr.beamOuterMat.opacity = Math.min(0.55, energy * 0.42);
    const pulse = 1.0 + Math.sin(elapsed * 30.0) * 0.035;
    rr.beamCore.scale.set(pulse, 1.0, pulse);
    rr.beamOuter.scale.set(1.0 + energy * 0.12, 1.0, 1.0 + energy * 0.12);
    this.sharedAccentLight.color.setHex(0xd8f0ff);
    this.sharedAccentLight.distance = 16;
    this.sharedAccentLight.decay = 1.5;
    this.sharedAccentLight.position.set(rr.root.position.x, rr.root.position.y + 1.15, rr.root.position.z);
    this.sharedAccentLight.intensity = (0.8 + energy * 16.0) * (ringT < 0.92 ? 1.0 : 0.0);
  }

  /**
   * Sculpted Black Cat wearing a curved velvet Christmas hat + tiny subtle whitish chest spot!
   * When `isGoauld` is true, adds a royal gold Goa'uld collar & forehead crest plus twin
   * glowing golden Goa'uld eye flares for its deep booming meow.
   */
  private buildChristmasCatHiRes(isGoauld: boolean): VisitorRig {
    const root = new THREE.Group();
    root.name = isGoauld ? 'EasterEggGoauldCatHD' : 'EasterEggChristmasCatHD';

    const furMat = new THREE.MeshStandardMaterial({
      color: 0x171921,
      roughness: 0.58,
      metalness: 0.12,
    });
    const softFurMat = new THREE.MeshStandardMaterial({
      color: 0x20232e,
      roughness: 0.65,
      metalness: 0.08,
    });
    const chestPatchMat = new THREE.MeshStandardMaterial({
      color: 0xf4f2ec,
      roughness: 0.76,
    });
    const pinkMat = new THREE.MeshStandardMaterial({ color: 0xeb8da7, roughness: 0.6 });
    const eyeIrisMat = new THREE.MeshStandardMaterial({
      color: 0xb6f536,
      emissive: new THREE.Color(0x69c714),
      emissiveIntensity: 0.72,
      roughness: 0.12,
      metalness: 0.1,
    });
    const pupilMat = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.1 });
    const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const velvetRedMat = new THREE.MeshStandardMaterial({
      color: isGoauld ? 0x9b1018 : 0xd41c24,
      roughness: 0.54,
      metalness: isGoauld ? 0.12 : 0.04,
    });
    const plushWhiteMat = new THREE.MeshStandardMaterial({ color: 0xfafbfd, roughness: 0.82 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf4c438,
      roughness: 0.22,
      metalness: 0.88,
    });
    const rubyMat = new THREE.MeshStandardMaterial({
      color: 0xdc1824,
      emissive: new THREE.Color(0x8a0c14),
      emissiveIntensity: 0.6,
      roughness: 0.18,
      metalness: 0.2,
    });

    // Sculpted feline torso: smooth capsule spine + rounded chest + sculpted haunches
    const spine = new THREE.Mesh(new THREE.CapsuleGeometry(0.185, 0.44, 12, 22), furMat);
    spine.rotation.x = Math.PI / 2;
    spine.scale.set(0.96, 1.0, 1.04);
    spine.position.set(0, 0.45, 0.02);
    spine.castShadow = true;
    root.add(spine);

    const chestBulge = new THREE.Mesh(new THREE.SphereGeometry(0.205, 22, 18), softFurMat);
    chestBulge.scale.set(0.92, 1.02, 0.98);
    chestBulge.position.set(0, 0.47, 0.25);
    chestBulge.castShadow = true;
    root.add(chestBulge);

    const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.20, 20, 16), furMat);
    haunch.scale.set(0.96, 1.0, 1.05);
    haunch.position.set(0, 0.44, -0.22);
    haunch.castShadow = true;
    root.add(haunch);

    // Tiny, delicate whitish fur locket spot on the upper front of the cat's chest
    const chestPatch = new THREE.Mesh(new THREE.SphereGeometry(0.054, 16, 12), chestPatchMat);
    chestPatch.scale.set(0.76, 0.96, 0.34);
    chestPatch.position.set(0, 0.47, 0.435);
    root.add(chestPatch);

    // Smooth curved neck bridging chest to head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.145, 0.22, 18), furMat);
    neck.position.set(0, 0.60, 0.33);
    neck.rotation.x = 0.26;
    root.add(neck);

    if (isGoauld) {
      // Royal gold Egyptian Goa'uld collar & ruby medallion around the cat's neck!
      const goldCollar = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.024, 10, 22), goldMat);
      goldCollar.rotation.x = Math.PI / 2 + 0.26;
      goldCollar.position.set(0, 0.56, 0.35);
      root.add(goldCollar);

      const brooch = new THREE.Mesh(new THREE.OctahedronGeometry(0.030, 0), rubyMat);
      brooch.scale.set(0.95, 1.25, 0.55);
      brooch.position.set(0, 0.53, 0.485);
      root.add(brooch);
    }

    // Sculpted Feline Head (cranium + cheek puffs + snout + chin + glossy eyes + curved ears + velvet Santa hat)
    const head = new THREE.Group();
    head.position.set(0, 0.72, 0.41);
    root.add(head);

    const goauldEyeMaterials: THREE.MeshStandardMaterial[] = [];
    const goauldGlowSprites: THREE.Sprite[] = [];
    const goauldGlowTex = isGoauld ? createGoauldGlowTexture() : null;
    if (isGoauld) {
      const browCrest = new THREE.Mesh(new THREE.OctahedronGeometry(0.024, 0), goldMat);
      browCrest.scale.set(1.25, 0.72, 0.42);
      browCrest.position.set(0, 0.105, 0.198);
      head.add(browCrest);
    }

    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.205, 24, 20), furMat);
    cranium.scale.set(1.06, 0.94, 1.02);
    cranium.castShadow = true;
    head.add(cranium);

    // Sculpted feline snout / whisker pads & chin
    for (const sx of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 14), softFurMat);
      pad.position.set(sx * 0.056, -0.048, 0.175);
      pad.scale.set(1.1, 0.86, 0.9);
      head.add(pad);
    }
    const bridge = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 12), furMat);
    bridge.scale.set(0.95, 0.82, 1.15);
    bridge.position.set(0, -0.015, 0.165);
    head.add(bridge);

    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.048, 14, 10), softFurMat);
    chin.position.set(0, -0.095, 0.165);
    head.add(chin);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 10), pinkMat);
    nose.scale.set(1.18, 0.85, 0.85);
    nose.position.set(0, -0.025, 0.232);
    head.add(nose);

    // Sculpted pointed cat ears, glossy emerald-gold eyes with catchlights, and curved whiskers
    const earGeo = new THREE.ConeGeometry(0.082, 0.21, 16);
    const innerGeo = new THREE.ConeGeometry(0.048, 0.13, 14);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, furMat);
      ear.position.set(sx * 0.135, 0.205, -0.01);
      ear.rotation.set(0.08, 0, -sx * 0.28);
      ear.scale.set(1.0, 1.0, 0.65);
      ear.castShadow = true;
      head.add(ear);

      const inner = new THREE.Mesh(innerGeo, pinkMat);
      inner.position.set(sx * 0.132, 0.195, 0.025);
      inner.rotation.set(0.08, 0, -sx * 0.28);
      inner.scale.set(1.0, 1.0, 0.55);
      head.add(inner);

      // Glossy feline eye (or Goa'uld golden-flaring feline eye!) + slit pupil + specular white catchlight
      const catEyeMat = isGoauld
        ? new THREE.MeshStandardMaterial({
            color: 0xb6f536,
            emissive: new THREE.Color(0xffdc55),
            emissiveIntensity: 0.55,
            roughness: 0.12,
            metalness: 0.1,
          })
        : eyeIrisMat;
      if (isGoauld) goauldEyeMaterials.push(catEyeMat);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 14), catEyeMat);
      eye.scale.set(1.05, 1.08, 0.72);
      eye.position.set(sx * 0.088, 0.038, 0.175);
      head.add(eye);

      const pupil = new THREE.Mesh(new THREE.CapsuleGeometry(0.010, 0.036, 6, 10), pupilMat);
      pupil.position.set(sx * 0.088, 0.038, 0.206);
      head.add(pupil);

      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), glintMat);
      glint.position.set(sx * 0.088 + 0.014, 0.056, 0.210);
      head.add(glint);

      if (isGoauld && goauldGlowTex) {
        const spMat = new THREE.SpriteMaterial({
          map: goauldGlowTex,
          color: 0xfff0a0,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(spMat);
        // Clears the eye mesh & glint strictly along +Z (front face of feline skull)
        sp.position.set(sx * 0.088, 0.038, 0.245);
        sp.scale.set(0.16, 0.14, 1);
        sp.visible = false;
        head.add(sp);
        goauldGlowSprites.push(sp);
      }

      // 3 fine sweeping whiskers per cheek
      for (let w = 0; w < 3; w++) {
        const wy = -0.035 - w * 0.018;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(sx * 0.09, wy, 0.19),
          new THREE.Vector3(sx * 0.19, wy + (1 - w) * 0.018, 0.20),
          new THREE.Vector3(sx * 0.28, wy + (1 - w) * 0.01 - 0.018, 0.175),
        ]);
        const whisker = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.0045, 5, false), plushWhiteMat);
        head.add(whisker);
      }
    }

    // Curved Velvet Christmas Santa Hat with plush multi-puff fur brim & soft pom-pom!
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.175, -0.01);
    hatGroup.rotation.set(-0.08, 0, -0.15);
    head.add(hatGroup);

    // Plush puffy white fur cuff around the hat rim
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), plushWhiteMat);
      puff.position.set(Math.cos(a) * 0.135, 0.0, Math.sin(a) * 0.135);
      hatGroup.add(puff);
    }

    // Smoothly tapering single-mesh curved red velvet hat crown (zero notched cylinder joints!)
    const hatPts = [
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.02, 0.13, -0.01),
      new THREE.Vector3(0.08, 0.25, -0.03),
      new THREE.Vector3(0.17, 0.30, -0.05),
      new THREE.Vector3(0.22, 0.25, -0.06),
    ];
    const catHatMesh = new THREE.Mesh(
      createTaperedCurvedHatGeometry(hatPts, 0.14, 0.025, 24, 18),
      velvetRedMat,
    );
    catHatMesh.castShadow = true;
    hatGroup.add(catHatMesh);

    const hatPom = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 14), plushWhiteMat);
    hatPom.position.set(0.225, 0.24, -0.062);
    hatGroup.add(hatPom);

    // 4 Articulated Sculpted Legs with rounded feline paws
    const legs: THREE.Object3D[] = [];
    for (const [lx, lz] of [
      [-0.115, 0.24],
      [0.115, 0.24],
      [-0.115, -0.24],
      [0.115, -0.24],
    ] as Array<[number, number]>) {
      const legPivot = new THREE.Group();
      legPivot.position.set(lx, 0.38, lz);
      root.add(legPivot);

      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.14, 8, 14), furMat);
      upper.position.set(0, -0.09, 0);
      upper.castShadow = true;
      legPivot.add(upper);

      const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.14, 8, 14), furMat);
      lower.position.set(0, -0.25, 0.01);
      lower.castShadow = true;
      legPivot.add(lower);

      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.048, 14, 12), softFurMat);
      paw.scale.set(0.95, 0.62, 1.32);
      paw.position.set(0, -0.355, 0.035);
      legPivot.add(paw);

      legs.push(legPivot);
    }

    // Graceful S-curved smooth TubeGeometry feline tail!
    const tail = new THREE.Group();
    tail.position.set(0, 0.50, -0.37);
    root.add(tail);
    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.14, -0.12),
      new THREE.Vector3(0, 0.34, -0.14),
      new THREE.Vector3(0, 0.50, -0.06),
      new THREE.Vector3(0, 0.58, -0.14),
    ]);
    const tailMesh = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 22, 0.032, 12, false), furMat);
    tailMesh.castShadow = true;
    tail.add(tailMesh);
    const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), furMat);
    tailTip.position.set(0, 0.58, -0.14);
    tail.add(tailTip);

    return {
      root,
      legs,
      tail,
      head,
      hatPom,
      hatPomBaseY: 0.24,
      goauldEyeMaterials: isGoauld ? goauldEyeMaterials : undefined,
      goauldGlowSprites: isGoauld ? goauldGlowSprites : undefined,
      defaultEyeHex: isGoauld ? 0xb6f536 : undefined,
      walkSpeed: 10.5,
      baseYOffset: 0.0,
    };
  }

  /**
   * Sculpted Santa Claus (velvet suit, plush fur trim, gold spectacles,
   * layered curly beard & mustache, smooth drooping velvet hat, cuffed boots, foil-wrapped gift & bow!)
   * When `isGoauld` is true, equips Goa'uld System Lord glowing golden eyes, subtle gold trim,
   * and an obsidian-and-gold present so he can lock gaze on the camera and boom "JAFFA, KREE!"
   */
  private buildSantaWithPresentHiRes(isGoauld: boolean): VisitorRig {
    const root = new THREE.Group();
    root.name = isGoauld ? 'EasterEggGoauldSantaHD' : 'EasterEggSantaHD';

    const velvetRedMat = new THREE.MeshStandardMaterial({
      color: isGoauld ? 0x9b1018 : 0xcf1b22,
      roughness: 0.54,
      metalness: isGoauld ? 0.12 : 0.04,
    });
    const plushWhiteMat = new THREE.MeshStandardMaterial({ color: 0xfafbfd, roughness: 0.86 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffcfb0, roughness: 0.62 });
    const rosyMat = new THREE.MeshStandardMaterial({ color: 0xef7476, roughness: 0.65 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x181b21, roughness: 0.34, metalness: 0.24 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf4c438, roughness: 0.22, metalness: 0.88 });
    const eyeDarkMat = new THREE.MeshStandardMaterial({ color: 0x152232, roughness: 0.15 });
    const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const giftFoilMat = new THREE.MeshStandardMaterial({
      color: isGoauld ? 0x201a2a : 0x169c46,
      roughness: 0.26,
      metalness: isGoauld ? 0.62 : 0.35,
    });
    const ribbonMat = new THREE.MeshStandardMaterial({ color: 0xf5c842, roughness: 0.24, metalness: 0.72 });
    const tagMat = new THREE.MeshStandardMaterial({ color: 0xfff8e6, roughness: 0.8 });

    // 2 Articulated Legs with plush boot cuffs & sculpted rounded leather boots
    const legs: THREE.Object3D[] = [];
    for (const sx of [-1, 1]) {
      const legPivot = new THREE.Group();
      legPivot.position.set(sx * 0.175, 0.64, 0);
      root.add(legPivot);

      const pant = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.26, 10, 18), velvetRedMat);
      pant.position.y = -0.18;
      pant.castShadow = true;
      legPivot.add(pant);

      const bootCuff = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.032, 10, 18), plushWhiteMat);
      bootCuff.rotation.x = Math.PI / 2;
      bootCuff.position.y = -0.35;
      legPivot.add(bootCuff);

      const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.092, 0.22, 18), leatherMat);
      bootShaft.position.y = -0.47;
      bootShaft.castShadow = true;
      legPivot.add(bootShaft);

      const bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.096, 16, 14), leatherMat);
      bootToe.scale.set(1.0, 0.74, 1.48);
      bootToe.position.set(0, -0.56, 0.075);
      bootToe.castShadow = true;
      legPivot.add(bootToe);

      legs.push(legPivot);
    }

    // Smooth sculpted Santa velvet coat & jolly round belly
    const coatSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 0.78, 28), velvetRedMat);
    coatSkirt.position.set(0, 1.00, 0);
    coatSkirt.castShadow = true;
    root.add(coatSkirt);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 20), velvetRedMat);
    belly.scale.set(1.02, 0.94, 0.98);
    belly.position.set(0, 0.94, 0.08);
    belly.castShadow = true;
    root.add(belly);

    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.36, 10, 18), velvetRedMat);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.position.set(0, 1.29, 0);
    shoulders.castShadow = true;
    root.add(shoulders);

    // Plush multi-puff white fur coat hem, vertical front placket & collar
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), plushWhiteMat);
      puff.position.set(Math.cos(a) * 0.41, 0.62, Math.sin(a) * 0.41);
      root.add(puff);
    }
    const placket = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.56, 8, 12), plushWhiteMat);
    placket.position.set(0, 0.96, 0.41);
    root.add(placket);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.055, 12, 22), plushWhiteMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.38, 0.02);
    root.add(collar);

    // Glossy black leather belt + beveled gold buckle frame + brass pin
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.058, 12, 28), leatherMat);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.0, 1.04, 1.0);
    belt.position.set(0, 0.89, 0.03);
    root.add(belt);

    const buckleGroup = new THREE.Group();
    buckleGroup.position.set(0, 0.89, 0.445);
    root.add(buckleGroup);
    const bTop = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.028, 0.035), goldMat);
    bTop.position.y = 0.068;
    const bBot = bTop.clone();
    bBot.position.y = -0.068;
    const bL = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.16, 0.035), goldMat);
    bL.position.x = -0.076;
    const bR = bL.clone();
    bR.position.x = 0.076;
    const bPin = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.018, 0.032), goldMat);
    bPin.position.x = -0.02;
    buckleGroup.add(bTop, bBot, bL, bR, bPin);

    // Sculpted Jolly Head + Layered Curly Beard + Tiny Gold Spectacles + Curved Velvet Santa Hat
    const head = new THREE.Group();
    head.position.set(0, 1.56, 0.02);
    root.add(head);

    const face = new THREE.Mesh(new THREE.SphereGeometry(0.225, 24, 20), skinMat);
    face.scale.set(1.0, 1.04, 0.98);
    face.castShadow = true;
    head.add(face);

    // Layered puffy curly white beard clusters + sculpted twin mustache curls + bushy eyebrows
    const beardPuffs: Array<[number, number, number, number]> = [
      [0.0, -0.14, 0.16, 0.135],
      [-0.10, -0.12, 0.14, 0.11],
      [0.10, -0.12, 0.14, 0.11],
      [-0.15, -0.04, 0.11, 0.09],
      [0.15, -0.04, 0.11, 0.09],
      [-0.07, -0.24, 0.14, 0.105],
      [0.07, -0.24, 0.14, 0.105],
      [0.0, -0.31, 0.12, 0.105],
    ];
    for (const [bx, by, bz, br] of beardPuffs) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(br, 14, 12), plushWhiteMat);
      p.position.set(bx, by, bz);
      head.add(p);
    }

    const goauldEyeMaterials: THREE.MeshStandardMaterial[] = [];
    const goauldGlowSprites: THREE.Sprite[] = [];
    const goauldGlowTex = isGoauld ? createGoauldGlowTexture() : null;
    if (isGoauld) {
      // Subtle golden System Lord brow crest on forehead above spectacles
      const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), goldMat);
      crest.scale.set(1.2, 0.75, 0.45);
      crest.position.set(0, 0.125, 0.22);
      head.add(crest);
    }

    for (const sx of [-1, 1]) {
      // Curved mustache wing
      const must = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.09, 8, 12), plushWhiteMat);
      must.rotation.z = sx * 1.28;
      must.position.set(sx * 0.075, -0.055, 0.225);
      head.add(must);

      // Bushy white eyebrow
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.06, 6, 10), plushWhiteMat);
      brow.rotation.z = Math.PI / 2 - sx * (isGoauld ? 0.32 : 0.18);
      brow.position.set(sx * 0.082, 0.105, 0.205);
      head.add(brow);

      // Twinkling eyes (or Goa'uld golden-flaring eyes!) + specular glint
      const eyeMat = isGoauld
        ? new THREE.MeshStandardMaterial({
            color: 0x152232,
            emissive: new THREE.Color(0xffde68),
            emissiveIntensity: 0.0,
            roughness: 0.12,
          })
        : eyeDarkMat;
      if (isGoauld) goauldEyeMaterials.push(eyeMat);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(isGoauld ? 0.030 : 0.026, 14, 12), eyeMat);
      eye.position.set(sx * 0.076, 0.055, 0.208);
      head.add(eye);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 8), glintMat);
      glint.position.set(sx * 0.076 + 0.009, 0.064, 0.232);
      head.add(glint);

      if (isGoauld && goauldGlowTex) {
        const spMat = new THREE.SpriteMaterial({
          map: goauldGlowTex,
          color: 0xfff0a0,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(spMat);
        sp.position.set(sx * 0.076, 0.055, 0.258);
        sp.scale.set(0.14, 0.14, 1);
        sp.visible = false;
        head.add(sp);
        goauldGlowSprites.push(sp);
      }

      // Rosy cheeks
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), rosyMat);
      cheek.scale.set(1.15, 0.82, 0.65);
      cheek.position.set(sx * 0.115, -0.005, 0.192);
      head.add(cheek);

      // Iconic tiny gold half-moon Santa spectacles!
      const lensRim = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.006, 8, 18), goldMat);
      lensRim.position.set(sx * 0.076, 0.045, 0.232);
      head.add(lensRim);
    }
    const specBridge = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.009, 0.009), goldMat);
    specBridge.position.set(0, 0.048, 0.234);
    head.add(specBridge);

    // Plump rosy button nose
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.046, 14, 12), rosyMat);
    nose.position.set(0, 0.008, 0.238);
    head.add(nose);

    // Drooping Curved Red Velvet Santa Hat + plush multi-puff cuff & soft pom-pom
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.175, -0.01);
    head.add(hatGroup);

    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), plushWhiteMat);
      puff.position.set(Math.cos(a) * 0.21, 0.0, Math.sin(a) * 0.21);
      hatGroup.add(puff);
    }

    // Smoothly lofted single-mesh curved red velvet Santa hat (zero notched/cut seams!)
    const hatPts = [
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.02, 0.17, -0.02),
      new THREE.Vector3(0.09, 0.34, -0.06),
      new THREE.Vector3(0.21, 0.41, -0.13),
      new THREE.Vector3(0.30, 0.33, -0.19),
    ];
    const santaHatMesh = new THREE.Mesh(
      createTaperedCurvedHatGeometry(hatPts, 0.215, 0.032, 28, 22),
      velvetRedMat,
    );
    santaHatMesh.castShadow = true;
    hatGroup.add(santaHatMesh);

    const hatPom = new THREE.Mesh(new THREE.SphereGeometry(0.076, 16, 14), plushWhiteMat);
    hatPom.position.set(0.305, 0.315, -0.195);
    hatGroup.add(hatPom);

    // Articulated Arms + Plush White Cuffs + Sculpted Mittens holding a Detailed Wrapped Gift!
    // Built directly from Shoulder -> Elbow -> Wrist vectors via quaternion alignment (zero Euler sign flips!)
    const arms = new THREE.Group();
    arms.position.set(0, 1.24, 0.05);
    root.add(arms);

    const upAxis = new THREE.Vector3(0, 1, 0);
    const makeLimbCapsule = (
      start: THREE.Vector3,
      end: THREE.Vector3,
      radius: number,
      mat: THREE.Material,
    ): THREE.Mesh => {
      const vec = new THREE.Vector3().subVectors(end, start);
      const len = Math.max(0.02, vec.length() - radius * 1.15);
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, len, 10, 16), mat);
      mesh.position.addVectors(start, end).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(upAxis, vec.clone().normalize());
      mesh.castShadow = true;
      return mesh;
    };

    const giftCenterY = isGoauld ? -0.22 : -0.15;
    for (const sx of [-1, 1]) {
      const shoulderPt = new THREE.Vector3(sx * 0.34, 0.04, -0.02);
      const elbowPt = new THREE.Vector3(sx * 0.37, -0.16, 0.13);
      const wristPt = new THREE.Vector3(sx * 0.25, giftCenterY - 0.02, 0.42);

      const upperArm = makeLimbCapsule(shoulderPt, elbowPt, 0.084, velvetRedMat);
      upperArm.name = sx < 0 ? 'SantaUpperArmLeft' : 'SantaUpperArmRight';
      arms.add(upperArm);

      const foreArm = makeLimbCapsule(elbowPt, wristPt, 0.078, velvetRedMat);
      foreArm.name = sx < 0 ? 'SantaForeArmLeft' : 'SantaForeArmRight';
      arms.add(foreArm);

      const foreDir = new THREE.Vector3().subVectors(wristPt, elbowPt).normalize();
      const wristCuff = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.030, 10, 16), plushWhiteMat);
      wristCuff.position.copy(wristPt);
      wristCuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), foreDir);
      arms.add(wristCuff);

      const mitt = new THREE.Mesh(new THREE.SphereGeometry(0.082, 14, 12), leatherMat);
      mitt.scale.set(0.95, 0.85, 1.15);
      mitt.position.set(sx * 0.24, giftCenterY - 0.02, 0.49);
      arms.add(mitt);
    }

    // Detailed Foil-Wrapped Christmas Present + Side-Hinged Lid (keeps Goa'uld Santa's glowing eyes 100% clear!)
    const gift = new THREE.Group();
    gift.position.set(0, isGoauld ? -0.22 : -0.15, 0.56);
    gift.rotation.y = 0.12;
    arms.add(gift);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.34, 0.41), giftFoilMat);
    box.castShadow = true;
    gift.add(box);

    // Side ribbon bands wrapped around the lower present box
    const sideRib1 = new THREE.Mesh(new THREE.BoxGeometry(0.468, 0.345, 0.082), ribbonMat);
    const sideRib2 = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.345, 0.428), ribbonMat);
    gift.add(sideRib1, sideRib2);

    // Hinged lid pivot on the left top edge (x = -0.24) so the lid swings open sideways without blocking Santa's face!
    const giftLidPivot = new THREE.Group();
    giftLidPivot.position.set(-0.24, 0.18, 0);
    gift.add(giftLidPivot);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.085, 0.44), giftFoilMat);
    lid.position.set(0.24, 0, 0);
    lid.castShadow = true;
    giftLidPivot.add(lid);

    const lidRib1 = new THREE.Mesh(new THREE.BoxGeometry(0.495, 0.095, 0.082), ribbonMat);
    lidRib1.position.set(0.24, 0.004, 0);
    const lidRib2 = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.095, 0.455), ribbonMat);
    lidRib2.position.set(0.24, 0.004, 0);
    giftLidPivot.add(lidRib1, lidRib2);

    // Rich 4-loop satin bow + center knot + cream gift tag riding on top of the hinged lid!
    const bowKnot = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), ribbonMat);
    bowKnot.position.set(0.24, 0.075, 0);
    giftLidPivot.add(bowKnot);
    for (let b = 0; b < 4; b++) {
      const a = (b / 4) * Math.PI * 2 + 0.4;
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.022, 10, 18), ribbonMat);
      loop.position.set(0.24 + Math.cos(a) * 0.068, 0.105, Math.sin(a) * 0.068);
      loop.rotation.set(0.35, -a + Math.PI / 2, 0);
      giftLidPivot.add(loop);
    }
    const tag = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.008, 0.068), tagMat);
    tag.position.set(0.36, 0.05, 0.11);
    tag.rotation.y = 0.42;
    giftLidPivot.add(tag);

    let symbiote: GoauldSymbioteRig | undefined;
    if (isGoauld) {
      // Dark interior opening + coiled articulated Goa'uld symbiote poised inside Goa'uld Santa's gift!
      const recess = new THREE.Mesh(
        new THREE.BoxGeometry(0.39, 0.02, 0.35),
        new THREE.MeshStandardMaterial({ color: 0x0a070f, roughness: 0.96 }),
      );
      recess.position.set(0, 0.168, 0);
      gift.add(recess);

      symbiote = buildGoauldSymbioteRig();
      gift.add(symbiote.root);
    }

    return {
      root,
      legs,
      head,
      arms,
      hatPom,
      hatPomBaseY: 0.315,
      goauldEyeMaterials: isGoauld ? goauldEyeMaterials : undefined,
      goauldGlowSprites: isGoauld ? goauldGlowSprites : undefined,
      defaultEyeHex: isGoauld ? 0x152232 : undefined,
      giftLidPivot: isGoauld ? giftLidPivot : undefined,
      symbiote,
      walkSpeed: 7.4,
      baseYOffset: 0.0,
    };
  }

  public dispose(): void {
    for (const kind of ALL_VISITOR_KINDS) {
      const rig = this.cachedRigs[kind];
      if (rig) this.disposeGroup(rig.root);
    }
    this.cachedRigs = {};
    if (this.serpentGuards) {
      for (const guard of this.serpentGuards) {
        this.disposeGroup(guard.root);
      }
      this.serpentGuards = null;
    }
    if (this.ringRig) {
      this.disposeGroup(this.ringRig.root);
      this.ringRig = null;
    }
  }

  private disposeGroup(root: THREE.Group): void {
    this.group.remove(root);
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry) geos.add(obj.geometry);
        if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
        else if (obj.material) mats.add(obj.material);
      } else if (obj instanceof THREE.Sprite) {
        if (obj.material.map) texs.add(obj.material.map);
        mats.add(obj.material);
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    texs.forEach((t) => t.dispose());
  }
}
