import * as THREE from 'three';

export type EasterEggVisitorKind = 'cat' | 'santa';

interface VisitorRig {
  root: THREE.Group;
  legs: THREE.Object3D[];
  tail?: THREE.Object3D;
  head?: THREE.Object3D;
  arms?: THREE.Object3D;
  hatPom?: THREE.Object3D;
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
  sampleGroundHeight: (x: number, z: number) => number;
}

/**
 * Low-poly cartoon holiday Stargate Easter eggs:
 * Randomly activates an incoming wormhole when idle so either
 *  1) a black cat wearing a Christmas hat, or
 *  2) Santa Claus carrying a wrapped present
 * walks right through the shimmering Event Horizon, down the steps/ramp, and strolls away
 * while the Stargate shuts down behind them.
 */
export class HolidayEasterEggManager {
  public readonly group = new THREE.Group();
  private readonly hooks: EasterEggHooks;

  private idleTimer = 0;
  private nextTriggerSec = 52;
  private lastKind: EasterEggVisitorKind = 'santa';

  private state: 'IDLE' | 'WAIT_FOR_HORIZON' | 'WALKING' = 'IDLE';
  private activeKind: EasterEggVisitorKind | null = null;
  private activeRig: VisitorRig | null = null;
  private stateElapsed = 0;
  private gateCloseTriggered = false;
  private walkDuration = 9.5;
  private exitSide = -1;

  constructor(hooks: EasterEggHooks) {
    this.hooks = hooks;
    this.group.name = 'HolidayEasterEggs';
    this.scheduleNextRandomDelay();
  }

  private scheduleNextRandomDelay(): void {
    // Randomize between 50s and 95s of continuous idle time so it feels like a genuine surprise
    this.nextTriggerSec = 50 + Math.random() * 45;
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
    this.gateCloseTriggered = false;
  }

  /**
   * Launches an incoming wormhole Easter egg right away (randomly alternating cat/santa if omitted).
   */
  public trigger(kind?: EasterEggVisitorKind): EasterEggVisitorKind {
    this.clearImmediate();
    const chosen: EasterEggVisitorKind = kind ?? (this.lastKind === 'cat' ? 'santa' : 'cat');
    this.lastKind = chosen;
    this.activeKind = chosen;
    this.state = 'WAIT_FOR_HORIZON';
    this.stateElapsed = 0;
    this.gateCloseTriggered = false;
    this.exitSide = chosen === 'cat' ? -1 : 1;

    // Canonical SG-1 IDC courtesy: open the SGC Titanium Iris so our festive visitors don't splat!
    if (this.hooks.isSgcBunker() && this.hooks.isIrisClosed()) {
      this.hooks.openIrisForVisitor();
    }

    const label = chosen === 'cat' ? 'Incoming Wormhole (Holiday Cat!)' : 'Incoming Wormhole (North Pole!)';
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
        this.spawnVisitor(this.activeKind ?? 'cat');
        this.state = 'WALKING';
        this.stateElapsed = 0;
      }
      return;
    }

    if (this.state === 'WALKING' && this.activeRig) {
      const t = this.stateElapsed;
      const u = Math.min(1, t / this.walkDuration);

      // Trigger Stargate shutdown shortly after the visitor clears the aperture & ramp (~2.3s)
      if (!this.gateCloseTriggered && t >= 2.35) {
        this.gateCloseTriggered = true;
        if (this.hooks.isGateActive()) {
          this.hooks.closeWormhole();
        }
      }

      // Compute smooth walk trajectory:
      // 1) Step straight through Event Horizon (z: -0.15 -> 4.9) down the ramp/stairs
      // 2) Brief playful pause / glance near z ~ 4.9 (u in [0.34, 0.42])
      // 3) Curve around the DHD and stroll off into the clearing / bunker side corridor
      const isBunker = this.hooks.isSgcBunker();
      const pos = this.evaluateWalkPosition(u, isBunker);
      const nextPos = this.evaluateWalkPosition(Math.min(1, u + 0.015), isBunker);

      const rig = this.activeRig;
      rig.root.position.set(pos.x, pos.y + rig.baseYOffset, pos.z);

      // Smooth yaw toward walk direction (or glance slightly at camera during brief pause)
      const dx = nextPos.x - pos.x;
      const dz = nextPos.z - pos.z;
      const moving = Math.hypot(dx, dz) > 0.002;
      if (moving) {
        const targetYaw = Math.atan2(dx, dz);
        rig.root.rotation.y = targetYaw;
      }

      // Animate walking cycle, tail wag, and jolly bobbing
      const cycle = elapsed * rig.walkSpeed * (moving ? 1.0 : 0.25);
      const stride = moving ? 0.55 : 0.04;
      for (let i = 0; i < rig.legs.length; i++) {
        const phase = i % 2 === 0 ? 0 : Math.PI;
        rig.legs[i].rotation.x = Math.sin(cycle + phase) * stride;
      }
      if (moving) {
        rig.root.position.y += Math.abs(Math.sin(cycle)) * (this.activeKind === 'cat' ? 0.045 : 0.055);
      }
      if (rig.tail) {
        rig.tail.rotation.z = Math.sin(elapsed * 5.2) * 0.34;
        rig.tail.rotation.x = 0.42 + Math.sin(elapsed * 2.6) * 0.12;
      }
      if (rig.head) {
        rig.head.rotation.y = moving ? Math.sin(elapsed * 2.2) * 0.12 : Math.sin(elapsed * 3.5) * 0.28;
      }
      if (rig.arms) {
        rig.arms.rotation.x = Math.sin(cycle) * (moving ? 0.08 : 0.03);
      }
      if (rig.hatPom) {
        rig.hatPom.position.y = 0.34 + Math.sin(cycle * 2) * 0.02;
      }

      // Smoothly emerge from inside the Event Horizon (scale up cleanly as stepping through) & fade away at exit
      const enterScale = THREE.MathUtils.smoothstep(u, 0.0, 0.06);
      const exitScale = 1.0 - THREE.MathUtils.smoothstep(u, 0.91, 1.0);
      rig.root.scale.setScalar(Math.max(0.001, enterScale * exitScale));

      if (u >= 1) {
        this.clearImmediate();
        this.scheduleNextRandomDelay();
      }
    }
  }

  private evaluateWalkPosition(u: number, isBunker: boolean): { x: number; y: number; z: number } {
    let x = 0;
    let z = 0;

    if (u < 0.34) {
      // Straight out through the Event Horizon & down stairs/ramp toward z = 4.9
      const k = u / 0.34;
      x = 0;
      z = THREE.MathUtils.lerp(-0.15, 4.9, k);
    } else if (u < 0.42) {
      // Cute brief pause / look around just in front of the gate
      x = 0;
      z = 4.9;
    } else {
      // Curve smoothly around the DHD (at z=7.65, x=0) and walk away
      const k = (u - 0.42) / 0.58;
      const side = this.exitSide;
      if (isBunker) {
        // Walk cleanly toward the SGC side gateroom exit corridor (never clip walls!)
        x = side * THREE.MathUtils.smoothstep(k, 0, 1) * 9.6;
        z = 4.9 + Math.sin(k * Math.PI * 0.65) * 1.4;
      } else {
        // Off-world clearing: curve wide around DHD and stroll off into the world
        x = side * Math.pow(k, 1.15) * 15.5;
        z = 4.9 + k * 6.5;
      }
    }

    // Follow threshold height (y ~ 0.62 at z <= 0.9) smoothly down the ramp/stairs to ground height at z >= 5.2
    const groundY = this.hooks.sampleGroundHeight(x, z);
    let y = groundY;
    if (Math.abs(x) < 1.9 && z >= -0.4 && z <= 5.4) {
      const rampH = z <= 0.95 ? 0.62 : THREE.MathUtils.lerp(0.62, 0.0, THREE.MathUtils.clamp((z - 0.95) / 4.45, 0, 1));
      y = Math.max(groundY, rampH);
    }
    return { x, y, z };
  }

  private spawnVisitor(kind: EasterEggVisitorKind): void {
    if (this.activeRig) this.disposeRig(this.activeRig);
    this.activeRig = kind === 'cat' ? this.buildChristmasCat() : this.buildSantaWithPresent();
    this.walkDuration = kind === 'cat' ? 8.8 : 10.2;
    this.group.add(this.activeRig.root);
  }

  /**
   * Low-poly cartoon black cat wearing a bright red Christmas Santa hat!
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

    // Torso (scaled slightly larger than life ~0.62m tall so it's delightfully visible from all camera presets!)
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.74), furMat);
    body.position.set(0, 0.44, 0);
    body.castShadow = true;
    root.add(body);

    // Chest fluff
    const chest = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), furMat);
    chest.position.set(0, 0.46, 0.30);
    root.add(chest);

    // Articulated Head + Ears + Glowing Eyes + Santa Hat!
    const head = new THREE.Group();
    head.position.set(0, 0.66, 0.42);
    root.add(head);

    const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 1), furMat);
    skull.scale.set(1.05, 0.95, 1.0);
    skull.castShadow = true;
    head.add(skull);

    // Pointed cat ears with cute pink inner triangles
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

      // Expressive glowing green-gold eyes + vertical pupils
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 8), eyeMat);
      eye.position.set(sx * 0.095, 0.04, 0.205);
      head.add(eye);

      const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.055, 0.02), pupilMat);
      pupil.position.set(sx * 0.095, 0.04, 0.245);
      head.add(pupil);

      // Crisp white cartoon whiskers
      for (const ang of [-0.14, 0.12]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.012, 0.012), whiteTrimMat);
        w.position.set(sx * 0.17, -0.03 + ang * 0.12, 0.20);
        w.rotation.z = sx * ang;
        head.add(w);
      }
    }

    // Tiny pink nose
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.035, 3), innerEarMat);
    nose.position.set(0, -0.02, 0.235);
    nose.rotation.x = Math.PI * 0.5;
    head.add(nose);

    // Jaunty Red Christmas Santa Hat perched right between the cat's ears!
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

    // 4 Articulated Walking Legs
    const legGeo = new THREE.CylinderGeometry(0.052, 0.042, 0.34, 7);
    legGeo.translate(0, -0.17, 0);
    const legs: THREE.Object3D[] = [];
    const legCoords: Array<[number, number]> = [
      [-0.12, 0.24],
      [0.12, 0.24],
      [-0.12, -0.26],
      [0.12, -0.26],
    ];
    for (const [lx, lz] of legCoords) {
      const leg = new THREE.Mesh(legGeo, furMat);
      leg.position.set(lx, 0.34, lz);
      leg.castShadow = true;
      root.add(leg);
      legs.push(leg);
    }

    // Swinging upright curved cat tail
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
      walkSpeed: 10.5,
      baseYOffset: 0.0,
    };
  }

  /**
   * Jolly low-poly cartoon Santa Claus carrying a brightly wrapped Christmas present!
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

    // 2 Articulated Legs with black Santa boots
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

    // Round jolly Santa torso & crimson coat skirt
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.40, 0.76, 10), redMat);
    torso.position.set(0, 0.98, 0);
    torso.castShadow = true;
    root.add(torso);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), redMat);
    belly.position.set(0, 0.90, 0.08);
    belly.scale.set(1.0, 0.92, 0.95);
    belly.castShadow = true;
    root.add(belly);

    // White fur coat hem & center stripe
    const furHem = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.055, 7, 16), whiteMat);
    furHem.rotation.x = Math.PI / 2;
    furHem.position.set(0, 0.62, 0);
    root.add(furHem);

    // Black leather belt + shiny gold buckle
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.375, 0.385, 0.12, 14), blackMat);
    belt.position.set(0, 0.88, 0.02);
    root.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.06), goldMat);
    buckle.position.set(0, 0.88, 0.39);
    root.add(buckle);

    // Head + Fluffy White Beard + Rosy Cheeks + Santa Hat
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

    // Santa Hat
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

    // Arms holding a Bright Green & Gold-Ribbon Wrapped Christmas Present!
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

    // Wrapped Christmas Present Box held out proudly in front of Santa!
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

    // Festive golden bow loops atop the present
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
