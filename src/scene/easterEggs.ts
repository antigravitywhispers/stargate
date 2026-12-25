import * as THREE from 'three';

export type EasterEggVisitorKind = 'cat' | 'cat-hd' | 'santa' | 'santa-hd';

const ALL_VISITOR_KINDS: readonly EasterEggVisitorKind[] = ['cat', 'cat-hd', 'santa', 'santa-hd'];

interface VisitorRig {
  root: THREE.Group;
  legs: THREE.Object3D[];
  tail?: THREE.Object3D;
  head?: THREE.Object3D;
  arms?: THREE.Object3D;
  hatPom?: THREE.Object3D;
  hatPomBaseY?: number;
  walkSpeed: number;
  baseYOffset: number;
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
  playSantaHoHoHo: () => void;
  sampleGroundHeight: (x: number, z: number) => number;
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

  private state: 'IDLE' | 'WAIT_FOR_HORIZON' | 'WALKING' = 'IDLE';
  private activeKind: EasterEggVisitorKind | null = null;
  private activeRig: VisitorRig | null = null;
  private stateElapsed = 0;
  private greetingPlayed = false;
  private gateCloseTriggered = false;
  private walkDuration = 10.6;
  private exitSide = -1;
  // Clips visitor geometry strictly behind z = +0.02 so they step full-size OUT OF the Event Horizon plane!
  private readonly portalClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.02);

  constructor(hooks: EasterEggHooks) {
    this.hooks = hooks;
    this.group.name = 'HolidayEasterEggs';
    this.scheduleNextRandomDelay();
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

  /** Cancels any active Easter egg immediately (e.g. if user manually aborts or switches world mid-walk). */
  public clearImmediate(): void {
    if (this.activeRig) {
      this.disposeRig(this.activeRig);
      this.activeRig = null;
    }
    this.state = 'IDLE';
    this.activeKind = null;
    this.stateElapsed = 0;
    this.greetingPlayed = false;
    this.gateCloseTriggered = false;
  }

  /**
   * Launches an incoming wormhole Easter egg right away (cycles through all 4 variants if omitted).
   */
  public trigger(kind?: EasterEggVisitorKind): EasterEggVisitorKind {
    this.clearImmediate();
    const chosen: EasterEggVisitorKind =
      kind ?? ALL_VISITOR_KINDS[this.cycleIndex++ % ALL_VISITOR_KINDS.length];
    this.activeKind = chosen;
    this.state = 'WAIT_FOR_HORIZON';
    this.stateElapsed = 0;
    this.greetingPlayed = false;
    this.gateCloseTriggered = false;
    this.exitSide = chosen === 'cat' || chosen === 'cat-hd' ? -1 : 1;

    // Canonical SG-1 IDC courtesy: open the SGC Titanium Iris so our festive visitors don't splat!
    if (this.hooks.isSgcBunker() && this.hooks.isIrisClosed()) {
      this.hooks.openIrisForVisitor();
    }

    const label =
      chosen === 'cat' || chosen === 'cat-hd'
        ? 'Incoming Wormhole (Holiday Cat!)'
        : 'Incoming Wormhole (North Pole!)';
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
      // Wait for kawoosh to settle into the active Event Horizon (~3.45s), then emerge!
      if (this.hooks.isGateActive() || this.stateElapsed >= 3.6) {
        this.spawnVisitor(this.activeKind ?? 'cat-hd');
        this.state = 'WALKING';
        this.stateElapsed = 0;
      }
      return;
    }

    if (this.state === 'WALKING' && this.activeRig) {
      const t = this.stateElapsed;
      const u = Math.min(1, t / this.walkDuration);

      const isCat = this.activeKind === 'cat' || this.activeKind === 'cat-hd';
      const isBunker = this.hooks.isSgcBunker();

      // Pause on the Stargate pad (u in [0.24, 0.39]) and play meow / "Ho ho ho!"
      if (!this.greetingPlayed && u >= 0.25) {
        this.greetingPlayed = true;
        if (isCat) this.hooks.playCatMeow();
        else this.hooks.playSantaHoHoHo();
      }

      // Trigger Stargate shutdown right as the visitor finishes their pad pause & starts walking away!
      if (!this.gateCloseTriggered && u >= 0.41) {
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
      } else {
        // On the pad pause, face slightly toward the front camera while meowing / laughing!
        rig.root.rotation.y = THREE.MathUtils.lerp(rig.root.rotation.y, -0.22, Math.min(1, dt * 5));
      }

      // Animate walking cycle, tail wag, and jolly greeting nod
      const cycle = elapsed * rig.walkSpeed * (moving ? 1.0 : 0.22);
      const stride = moving ? (isCat ? 0.52 : 0.48) : 0.02;
      for (let i = 0; i < rig.legs.length; i++) {
        const phase = rig.legs.length === 4 ? (i === 0 || i === 3 ? 0 : Math.PI) : i % 2 === 0 ? 0 : Math.PI;
        rig.legs[i].rotation.x = Math.sin(cycle + phase) * stride;
      }
      if (moving) {
        rig.root.position.y += Math.abs(Math.sin(cycle)) * (isCat ? 0.038 : 0.048);
      }
      if (rig.tail) {
        rig.tail.rotation.z = Math.sin(elapsed * 5.0) * 0.32;
        rig.tail.rotation.x = 0.28 + Math.sin(elapsed * 2.4) * 0.10;
      }
      if (rig.head) {
        rig.head.rotation.y = moving ? Math.sin(elapsed * 2.2) * 0.10 : Math.sin(elapsed * 3.8) * 0.22;
        // Cute upward chin tilt during meow / jovial laugh nod during "Ho ho ho!"
        rig.head.rotation.x = moving ? 0 : isCat ? -0.14 + Math.sin(elapsed * 5.5) * 0.08 : Math.sin(elapsed * 9.0) * 0.12;
      }
      if (rig.arms) {
        rig.arms.rotation.x = moving ? Math.sin(cycle) * 0.07 : Math.sin(elapsed * 8.0) * 0.06;
      }
      if (rig.hatPom) {
        const baseY = rig.hatPomBaseY ?? 0.34;
        rig.hatPom.position.y = baseY + Math.sin(cycle * 2) * 0.018;
      }

      // Full 1.0 scale from the very beginning so they WALK out of the Event Horizon (zero grow-in!),
      // fading cleanly only at the distant exit.
      const exitScale = 1.0 - THREE.MathUtils.smoothstep(u, 0.92, 1.0);
      rig.root.scale.setScalar(Math.max(0.001, exitScale));

      if (u >= 1) {
        this.clearImmediate();
        this.scheduleNextRandomDelay();
      }
    }
  }

  private evaluateWalkPosition(u: number, isBunker: boolean): { x: number; y: number; z: number } {
    let x = 0;
    let z = 0;

    if (u < 0.24) {
      // Walk full-size straight OUT OF the Event Horizon (z = -1.05 behind clipping plane -> z = 2.65 on the Stargate pad!)
      const k = u / 0.24;
      x = 0;
      z = THREE.MathUtils.lerp(-1.05, 2.65, k);
    } else if (u < 0.39) {
      // Pause right on the Stargate pad to meow or say "Ho ho ho!"
      x = 0;
      z = 2.65;
    } else if (u < 0.56) {
      // Walk cleanly forward off the circular stone dais / down the SGC ramp to z = 5.25
      const k = (u - 0.39) / 0.17;
      x = 0;
      z = THREE.MathUtils.lerp(2.65, 5.25, k);
    } else {
      // Curve smoothly around the DHD (at z=7.65, x=0) and stroll away
      const k = (u - 0.56) / 0.44;
      const side = this.exitSide;
      if (isBunker) {
        x = side * THREE.MathUtils.smoothstep(k, 0, 1) * 9.6;
        z = 5.25 + Math.sin(k * Math.PI * 0.65) * 1.25;
      } else {
        x = side * Math.pow(k, 1.15) * 15.5;
        z = 5.25 + k * 6.0;
      }
    }

    const groundY = this.hooks.sampleGroundHeight(x, z);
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
    return { x, y, z };
  }

  private spawnVisitor(kind: EasterEggVisitorKind): void {
    if (this.activeRig) this.disposeRig(this.activeRig);
    switch (kind) {
      case 'cat':
        this.activeRig = this.buildChristmasCat();
        this.walkDuration = 10.4;
        break;
      case 'cat-hd':
        this.activeRig = this.buildChristmasCatHiRes();
        this.walkDuration = 10.4;
        break;
      case 'santa':
        this.activeRig = this.buildSantaWithPresent();
        this.walkDuration = 11.4;
        break;
      case 'santa-hd':
        this.activeRig = this.buildSantaWithPresentHiRes();
        this.walkDuration = 11.4;
        break;
    }

    // Attach Event Horizon clipping plane to every visitor material so they step smoothly OUT OF the glowing portal
    this.activeRig.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          m.clippingPlanes = [this.portalClipPlane];
          m.clipShadows = true;
        }
      }
    });

    // Position immediately behind the portal so frame 0 never flashes at world origin
    const startPos = this.evaluateWalkPosition(0, this.hooks.isSgcBunker());
    this.activeRig.root.position.set(startPos.x, startPos.y + this.activeRig.baseYOffset, startPos.z);
    this.group.add(this.activeRig.root);
  }

  /**
   * 1) Classic Low-Poly Cartoon Black Cat wearing a Christmas Santa hat + small whitish chest patch!
   */
  private buildChristmasCat(): VisitorRig {
    const root = new THREE.Group();
    root.name = 'EasterEggChristmasCat';

    const furMat = new THREE.MeshStandardMaterial({
      color: 0x1a1c24,
      roughness: 0.72,
      metalness: 0.08,
      flatShading: true,
    });
    const chestPatchMat = new THREE.MeshStandardMaterial({
      color: 0xf0eee8,
      roughness: 0.84,
      flatShading: true,
    });
    const innerEarMat = new THREE.MeshStandardMaterial({ color: 0xe88ca5, roughness: 0.8 });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xc8ff3d,
      emissive: new THREE.Color(0x8be818),
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    const pupilMat = new THREE.MeshStandardMaterial({ color: 0x090a0d, roughness: 0.2 });
    const redHatMat = new THREE.MeshStandardMaterial({ color: 0xd92027, roughness: 0.65, flatShading: true });
    const whiteTrimMat = new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.85, flatShading: true });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.74), furMat);
    body.position.set(0, 0.44, 0);
    body.castShadow = true;
    root.add(body);

    const chest = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), furMat);
    chest.position.set(0, 0.46, 0.30);
    root.add(chest);

    // Small whitish locket patch on the cat's chest
    const chestPatch = new THREE.Mesh(new THREE.DodecahedronGeometry(0.115, 0), chestPatchMat);
    chestPatch.scale.set(0.85, 1.05, 0.48);
    chestPatch.position.set(0, 0.45, 0.485);
    root.add(chestPatch);

    const head = new THREE.Group();
    head.position.set(0, 0.66, 0.42);
    root.add(head);

    const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 1), furMat);
    skull.scale.set(1.05, 0.95, 1.0);
    skull.castShadow = true;
    head.add(skull);

    const earGeo = new THREE.ConeGeometry(0.085, 0.20, 4);
    const innerEarGeo = new THREE.ConeGeometry(0.048, 0.12, 4);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, furMat);
      ear.position.set(sx * 0.14, 0.22, -0.02);
      ear.rotation.z = -sx * 0.26;
      head.add(ear);

      const inner = new THREE.Mesh(innerEarGeo, innerEarMat);
      inner.position.set(sx * 0.14, 0.21, 0.03);
      inner.rotation.z = -sx * 0.26;
      head.add(inner);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 8), eyeMat);
      eye.position.set(sx * 0.095, 0.04, 0.205);
      head.add(eye);

      const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.055, 0.02), pupilMat);
      pupil.position.set(sx * 0.095, 0.04, 0.245);
      head.add(pupil);

      for (const ang of [-0.14, 0.12]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.012, 0.012), whiteTrimMat);
        w.position.set(sx * 0.17, -0.03 + ang * 0.12, 0.20);
        w.rotation.z = sx * ang;
        head.add(w);
      }
    }

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.035, 3), innerEarMat);
    nose.position.set(0, -0.02, 0.235);
    nose.rotation.x = Math.PI * 0.5;
    head.add(nose);

    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.20, -0.01);
    hatGroup.rotation.set(-0.14, 0, -0.18);
    head.add(hatGroup);

    const hatCuff = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.045, 7, 14), whiteTrimMat);
    hatCuff.rotation.x = Math.PI / 2;
    hatGroup.add(hatCuff);

    const hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 9), redHatMat);
    hatCone.position.set(0.02, 0.18, -0.02);
    hatCone.rotation.z = -0.22;
    hatCone.castShadow = true;
    hatGroup.add(hatCone);

    const hatPom = new THREE.Mesh(new THREE.DodecahedronGeometry(0.058, 0), whiteTrimMat);
    hatPom.position.set(0.09, 0.34, -0.03);
    hatGroup.add(hatPom);

    const legGeo = new THREE.CylinderGeometry(0.052, 0.042, 0.34, 7);
    legGeo.translate(0, -0.17, 0);
    const legs: THREE.Object3D[] = [];
    for (const [lx, lz] of [
      [-0.12, 0.24],
      [0.12, 0.24],
      [-0.12, -0.26],
      [0.12, -0.26],
    ] as Array<[number, number]>) {
      const leg = new THREE.Mesh(legGeo, furMat);
      leg.position.set(lx, 0.34, lz);
      leg.castShadow = true;
      root.add(leg);
      legs.push(leg);
    }

    const tail = new THREE.Group();
    tail.position.set(0, 0.54, -0.36);
    root.add(tail);
    const tailSeg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.42, 7), furMat);
    tailSeg1.position.set(0, 0.18, -0.08);
    tailSeg1.rotation.x = -0.35;
    tail.add(tailSeg1);
    const tailTip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.24, 7), furMat);
    tailTip.position.set(0, 0.42, -0.10);
    tailTip.rotation.x = 0.22;
    tail.add(tailTip);

    return {
      root,
      legs,
      tail,
      head,
      hatPom,
      hatPomBaseY: 0.34,
      walkSpeed: 10.5,
      baseYOffset: 0.0,
    };
  }

  /**
   * 2) Higher-Resolution Sculpted Black Cat wearing a curved velvet Christmas hat + whitish chest locket patch!
   */
  private buildChristmasCatHiRes(): VisitorRig {
    const root = new THREE.Group();
    root.name = 'EasterEggChristmasCatHD';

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
    const velvetRedMat = new THREE.MeshStandardMaterial({ color: 0xd41c24, roughness: 0.54 });
    const plushWhiteMat = new THREE.MeshStandardMaterial({ color: 0xfafbfd, roughness: 0.82 });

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

    // Small, soft whitish fur locket patch sculpted right on the front of the cat's chest!
    const chestPatch = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 14), chestPatchMat);
    chestPatch.scale.set(0.84, 1.15, 0.42);
    chestPatch.position.set(0, 0.44, 0.42);
    root.add(chestPatch);
    const chestTuft = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), chestPatchMat);
    chestTuft.scale.set(0.9, 1.1, 0.45);
    chestTuft.position.set(0, 0.35, 0.405);
    root.add(chestTuft);

    // Smooth curved neck bridging chest to head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.145, 0.22, 18), furMat);
    neck.position.set(0, 0.60, 0.33);
    neck.rotation.x = 0.26;
    root.add(neck);

    // Sculpted Feline Head (cranium + cheek puffs + snout + chin + glossy eyes + curved ears + velvet Santa hat)
    const head = new THREE.Group();
    head.position.set(0, 0.72, 0.41);
    root.add(head);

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

      // Glossy feline eye + slit pupil + specular white catchlight
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 14), eyeIrisMat);
      eye.scale.set(1.05, 1.08, 0.72);
      eye.position.set(sx * 0.088, 0.038, 0.175);
      head.add(eye);

      const pupil = new THREE.Mesh(new THREE.CapsuleGeometry(0.010, 0.036, 6, 10), pupilMat);
      pupil.position.set(sx * 0.088, 0.038, 0.206);
      head.add(pupil);

      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), glintMat);
      glint.position.set(sx * 0.088 + 0.014, 0.056, 0.210);
      head.add(glint);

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

    // Softly drooping curved red velvet hat crown built along a smooth spline
    const hatPts = [
      new THREE.Vector3(0.0, 0.01, 0.0),
      new THREE.Vector3(0.02, 0.13, -0.01),
      new THREE.Vector3(0.08, 0.25, -0.03),
      new THREE.Vector3(0.17, 0.30, -0.05),
      new THREE.Vector3(0.22, 0.26, -0.06),
    ];
    for (let i = 0; i < hatPts.length - 1; i++) {
      const p0 = hatPts[i];
      const p1 = hatPts[i + 1];
      const r0 = THREE.MathUtils.lerp(0.138, 0.028, i / (hatPts.length - 1));
      const r1 = THREE.MathUtils.lerp(0.138, 0.028, (i + 1) / (hatPts.length - 1));
      const segLen = p0.distanceTo(p1);
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, segLen + 0.02, 18), velvetRedMat);
      seg.position.copy(p0).lerp(p1, 0.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
      seg.castShadow = true;
      hatGroup.add(seg);
    }

    const hatPom = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 14), plushWhiteMat);
    hatPom.position.set(0.23, 0.24, -0.065);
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
      walkSpeed: 10.5,
      baseYOffset: 0.0,
    };
  }

  /**
   * 3) Classic Low-Poly Cartoon Santa Claus carrying a brightly wrapped Christmas present!
   */
  private buildSantaWithPresent(): VisitorRig {
    const root = new THREE.Group();
    root.name = 'EasterEggSanta';

    const redMat = new THREE.MeshStandardMaterial({ color: 0xd61f26, roughness: 0.68, flatShading: true });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.85, flatShading: true });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffcfb3, roughness: 0.72, flatShading: true });
    const cheekMat = new THREE.MeshStandardMaterial({ color: 0xf07a7a, roughness: 0.75 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x191c22, roughness: 0.55, flatShading: true });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf2c138, roughness: 0.28, metalness: 0.82 });
    const giftGreenMat = new THREE.MeshStandardMaterial({ color: 0x1fa34a, roughness: 0.55, flatShading: true });

    const legs: THREE.Object3D[] = [];
    for (const sx of [-1, 1]) {
      const legPivot = new THREE.Group();
      legPivot.position.set(sx * 0.17, 0.62, 0);
      root.add(legPivot);

      const pant = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.10, 0.42, 8), redMat);
      pant.position.y = -0.21;
      pant.castShadow = true;
      legPivot.add(pant);

      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.28), blackMat);
      boot.position.set(0, -0.50, 0.04);
      boot.castShadow = true;
      legPivot.add(boot);

      legs.push(legPivot);
    }

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.40, 0.76, 10), redMat);
    torso.position.set(0, 0.98, 0);
    torso.castShadow = true;
    root.add(torso);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), redMat);
    belly.position.set(0, 0.90, 0.08);
    belly.scale.set(1.0, 0.92, 0.95);
    belly.castShadow = true;
    root.add(belly);

    const furHem = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.055, 7, 16), whiteMat);
    furHem.rotation.x = Math.PI / 2;
    furHem.position.set(0, 0.62, 0);
    root.add(furHem);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.375, 0.385, 0.12, 14), blackMat);
    belt.position.set(0, 0.88, 0.02);
    root.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.06), goldMat);
    buckle.position.set(0, 0.88, 0.39);
    root.add(buckle);

    const head = new THREE.Group();
    head.position.set(0, 1.52, 0.02);
    root.add(head);

    const face = new THREE.Mesh(new THREE.DodecahedronGeometry(0.23, 1), skinMat);
    face.castShadow = true;
    head.add(face);

    const beard = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.36, 8), whiteMat);
    beard.position.set(0, -0.16, 0.12);
    beard.rotation.x = Math.PI + 0.18;
    head.add(beard);

    const mustache = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.09), whiteMat);
    mustache.position.set(0, -0.05, 0.21);
    head.add(mustache);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), cheekMat);
    nose.position.set(0, 0.01, 0.23);
    head.add(nose);

    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 6), blackMat);
      eye.position.set(sx * 0.08, 0.06, 0.205);
      head.add(eye);
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 6), cheekMat);
      cheek.position.set(sx * 0.12, -0.01, 0.19);
      head.add(cheek);
    }

    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.18, 0);
    head.add(hatGroup);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.055, 8, 16), whiteMat);
    cuff.rotation.x = Math.PI / 2;
    hatGroup.add(cuff);

    const hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.44, 9), redMat);
    hatCone.position.set(0.03, 0.22, -0.04);
    hatCone.rotation.set(-0.22, 0, -0.20);
    hatCone.castShadow = true;
    hatGroup.add(hatCone);

    const hatPom = new THREE.Mesh(new THREE.DodecahedronGeometry(0.07, 0), whiteMat);
    hatPom.position.set(0.11, 0.40, -0.12);
    hatGroup.add(hatPom);

    const arms = new THREE.Group();
    arms.position.set(0, 1.18, 0.06);
    root.add(arms);

    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.48, 8), redMat);
      arm.position.set(sx * 0.32, -0.10, 0.22);
      arm.rotation.set(Math.PI * 0.38, 0, sx * 0.26);
      arm.castShadow = true;
      arms.add(arm);

      const mitt = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), blackMat);
      mitt.position.set(sx * 0.24, -0.18, 0.44);
      arms.add(mitt);
    }

    const gift = new THREE.Group();
    gift.position.set(0, -0.12, 0.52);
    gift.rotation.y = 0.14;
    arms.add(gift);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.38, 0.40), giftGreenMat);
    box.castShadow = true;
    gift.add(box);

    const rib1 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.40, 0.08), goldMat);
    const rib2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.40, 0.42), goldMat);
    gift.add(rib1, rib2);

    for (const sx of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.024, 6, 12), goldMat);
      loop.position.set(sx * 0.065, 0.23, 0);
      loop.rotation.y = sx * 0.35;
      gift.add(loop);
    }

    return {
      root,
      legs,
      head,
      arms,
      hatPom,
      hatPomBaseY: 0.40,
      walkSpeed: 7.4,
      baseYOffset: 0.0,
    };
  }

  /**
   * 4) Higher-Resolution Sculpted Santa Claus (velvet suit, plush fur trim, gold spectacles,
   * layered curly beard & mustache, drooping velvet hat, cuffed boots, foil-wrapped gift & bow!)
   */
  private buildSantaWithPresentHiRes(): VisitorRig {
    const root = new THREE.Group();
    root.name = 'EasterEggSantaHD';

    const velvetRedMat = new THREE.MeshStandardMaterial({ color: 0xcf1b22, roughness: 0.56, metalness: 0.04 });
    const plushWhiteMat = new THREE.MeshStandardMaterial({ color: 0xfafbfd, roughness: 0.86 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffcfb0, roughness: 0.62 });
    const rosyMat = new THREE.MeshStandardMaterial({ color: 0xef7476, roughness: 0.65 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x181b21, roughness: 0.34, metalness: 0.24 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf4c438, roughness: 0.22, metalness: 0.88 });
    const eyeDarkMat = new THREE.MeshStandardMaterial({ color: 0x152232, roughness: 0.15 });
    const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const giftFoilMat = new THREE.MeshStandardMaterial({ color: 0x169c46, roughness: 0.30, metalness: 0.35 });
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

    for (const sx of [-1, 1]) {
      // Curved mustache wing
      const must = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.09, 8, 12), plushWhiteMat);
      must.rotation.z = sx * 1.28;
      must.position.set(sx * 0.075, -0.055, 0.225);
      head.add(must);

      // Bushy white eyebrow
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.06, 6, 10), plushWhiteMat);
      brow.rotation.z = Math.PI / 2 - sx * 0.18;
      brow.position.set(sx * 0.082, 0.105, 0.205);
      head.add(brow);

      // Twinkling eyes + specular glint
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), eyeDarkMat);
      eye.position.set(sx * 0.076, 0.055, 0.208);
      head.add(eye);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 8), glintMat);
      glint.position.set(sx * 0.076 + 0.009, 0.064, 0.230);
      head.add(glint);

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

    const hatPts = [
      new THREE.Vector3(0.0, 0.02, 0.0),
      new THREE.Vector3(0.02, 0.18, -0.02),
      new THREE.Vector3(0.09, 0.34, -0.07),
      new THREE.Vector3(0.21, 0.42, -0.14),
      new THREE.Vector3(0.29, 0.35, -0.19),
    ];
    for (let i = 0; i < hatPts.length - 1; i++) {
      const p0 = hatPts[i];
      const p1 = hatPts[i + 1];
      const r0 = THREE.MathUtils.lerp(0.21, 0.036, i / (hatPts.length - 1));
      const r1 = THREE.MathUtils.lerp(0.21, 0.036, (i + 1) / (hatPts.length - 1));
      const segLen = p0.distanceTo(p1);
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, segLen + 0.025, 22), velvetRedMat);
      seg.position.copy(p0).lerp(p1, 0.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
      seg.castShadow = true;
      hatGroup.add(seg);
    }

    const hatPom = new THREE.Mesh(new THREE.SphereGeometry(0.076, 16, 14), plushWhiteMat);
    hatPom.position.set(0.31, 0.32, -0.21);
    hatGroup.add(hatPom);

    // Articulated Arms + Plush White Cuffs + Sculpted Mittens holding a Detailed Wrapped Gift!
    const arms = new THREE.Group();
    arms.position.set(0, 1.24, 0.05);
    root.add(arms);

    for (const sx of [-1, 1]) {
      const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.22, 10, 16), velvetRedMat);
      upperArm.position.set(sx * 0.36, -0.10, 0.10);
      upperArm.rotation.set(0.55, 0, sx * 0.24);
      upperArm.castShadow = true;
      arms.add(upperArm);

      const foreArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.22, 10, 16), velvetRedMat);
      foreArm.position.set(sx * 0.30, -0.20, 0.30);
      foreArm.rotation.set(1.38, 0, -sx * 0.24);
      foreArm.castShadow = true;
      arms.add(foreArm);

      const wristCuff = new THREE.Mesh(new THREE.TorusGeometry(0.084, 0.030, 10, 16), plushWhiteMat);
      wristCuff.position.set(sx * 0.26, -0.22, 0.42);
      arms.add(wristCuff);

      const mitt = new THREE.Mesh(new THREE.SphereGeometry(0.082, 14, 12), leatherMat);
      mitt.scale.set(0.95, 0.85, 1.15);
      mitt.position.set(sx * 0.24, -0.22, 0.49);
      arms.add(mitt);
    }

    // Detailed Foil-Wrapped Christmas Present + Lid + Satin Ribbon + Multi-Loop Bow + Gift Tag!
    const gift = new THREE.Group();
    gift.position.set(0, -0.15, 0.56);
    gift.rotation.y = 0.12;
    arms.add(gift);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.34, 0.41), giftFoilMat);
    box.castShadow = true;
    gift.add(box);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.085, 0.44), giftFoilMat);
    lid.position.y = 0.18;
    lid.castShadow = true;
    gift.add(lid);

    const rib1 = new THREE.Mesh(new THREE.BoxGeometry(0.495, 0.435, 0.082), ribbonMat);
    rib1.position.y = 0.015;
    const rib2 = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.435, 0.455), ribbonMat);
    rib2.position.y = 0.015;
    gift.add(rib1, rib2);

    // Rich 4-loop satin bow + center knot + cream gift tag!
    const bowKnot = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), ribbonMat);
    bowKnot.position.set(0, 0.255, 0);
    gift.add(bowKnot);
    for (let b = 0; b < 4; b++) {
      const a = (b / 4) * Math.PI * 2 + 0.4;
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.022, 10, 18), ribbonMat);
      loop.position.set(Math.cos(a) * 0.068, 0.285, Math.sin(a) * 0.068);
      loop.rotation.set(0.35, -a + Math.PI / 2, 0);
      gift.add(loop);
    }
    const tag = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.008, 0.068), tagMat);
    tag.position.set(0.12, 0.23, 0.11);
    tag.rotation.y = 0.42;
    gift.add(tag);

    return {
      root,
      legs,
      head,
      arms,
      hatPom,
      hatPomBaseY: 0.32,
      walkSpeed: 7.4,
      baseYOffset: 0.0,
    };
  }

  private disposeRig(rig: VisitorRig): void {
    this.group.remove(rig.root);
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    rig.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry) geos.add(obj.geometry);
        if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
        else if (obj.material) mats.add(obj.material);
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  }
}
