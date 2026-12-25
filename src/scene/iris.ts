import * as THREE from 'three';
import { STARGATE_CENTER_Y, STARGATE_INNER_RADIUS } from './stargate';
import type { ProceduralTextureSet } from './textures';

const BLADE_COUNT = 20;
const R_PIVOT = STARGATE_INNER_RADIUS + 0.145; // 2.66m (tucked cleanly inside Stargate inner ring)
const MAX_CLOSE_ANGLE = THREE.MathUtils.degToRad(56.5); // Seals 100% of aperture with zero center pinhole

/** Recessed axial Z placement inside the Stargate throat (well clear of both z=0 horizon and z=+0.194 inner ring bevel). */
export const IRIS_Z = 0.055;
export const IRIS_BLADE_HALF_THICKNESS = 0.012; // 0.016 extrusion + 2 * 0.004 bevel -> ±0.012m around pivot Z
export const IRIS_MAX_Z_OFFSET = 0.005 + (BLADE_COUNT - 1) * 0.00025; // ~0.00975m
export const IRIS_MIN_BACK_Z = IRIS_Z - IRIS_BLADE_HALF_THICKNESS; // 0.043m (clears flat Event Horizon ripples)
export const IRIS_MAX_FRONT_Z = IRIS_Z + IRIS_MAX_Z_OFFSET + IRIS_BLADE_HALF_THICKNESS; // 0.07675m (clears inner bevel & glyph tiles)

/**
 * 3D Modeled Stargate Command (SGC) Armored Titanium/Trinium Iris.
 *
 * Mounts 20 overlapping curved crescent blades deeply recessed inside the Stargate throat
 * (`z = +0.055m`), sitting just in front of the flat Event Horizon (`z = 0`) while staying well
 * behind the Stargate front inner bevel (`+0.194m`) and glyph ring (`+0.211m`) with zero clipping.
 * - Open (progress = 0): blades sit strictly inside the Stargate ring wall (r in [2.53, 3.18]),
 *   completely invisible outside the ring and obstructing 0% of the aperture.
 * - Closed (progress = 1): all 20 curved blades spiral synchronously inward to form a
 *   100% opaque, interlocking metallic blast shield across the entire aperture.
 */
export class StargateIris {
  public readonly group = new THREE.Group();
  private readonly bladePivots: THREE.Group[] = [];
  private readonly bladeMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly centerSealDisc: THREE.Mesh;

  private available = true;
  private targetClosed = false;
  private progress = 0; // 0 = fully open, 1 = fully closed
  private impactFlash = 0; // Brief kinetic shock shudder when Goa'uld impacts closed Iris
  private readonly animSpeed = 1 / 1.85; // ~1.85s matching authentic SG-1 Iris open/close audio glide

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'SgcTitaniumIris';
    this.group.position.set(0, STARGATE_CENTER_Y, IRIS_Z);
    this.group.visible = false;

    const bladeGeo = this.createCrescentBladeGeometry();

    // Brushed titanium/trinium metallic finish with alternating slight tonal contrast so
    // the 20 curved spiral seams catch SGC spotlights cleanly (just like the TV reference!)
    const matA = new THREE.MeshStandardMaterial({
      color: 0x566272,
      map: textures.naquadahMap,
      bumpMap: textures.naquadahBump,
      bumpScale: 0.025,
      metalness: 0.84,
      roughness: 0.34,
      side: THREE.DoubleSide,
    });
    const matB = new THREE.MeshStandardMaterial({
      color: 0x45505e,
      map: textures.naquadahMap,
      bumpMap: textures.naquadahBump,
      bumpScale: 0.025,
      metalness: 0.86,
      roughness: 0.38,
      side: THREE.DoubleSide,
    });
    const edgeMat = new THREE.MeshStandardMaterial({
      color: 0x262e38,
      metalness: 0.78,
      roughness: 0.48,
    });
    this.bladeMaterials.push(matA, matB, edgeMat);

    // Subtle dark brushed metallic inner edge outline for crisp spiral seam readability
    const edgesGeo = new THREE.EdgesGeometry(bladeGeo, 28);
    const seamLineMat = new THREE.LineBasicMaterial({
      color: 0x1b222c,
      transparent: true,
      opacity: 0.72,
    });

    for (let i = 0; i < BLADE_COUNT; i++) {
      const phi = (i / BLADE_COUNT) * Math.PI * 2;
      const pivot = new THREE.Group();
      // Tight z-interleaving prevents coplanar Z-fighting while keeping the whole 20-blade stack slim inside the throat
      const zOffset = (i % 2) * 0.005 + i * 0.00025;
      pivot.position.set(Math.cos(phi) * R_PIVOT, Math.sin(phi) * R_PIVOT, zOffset);
      pivot.rotation.z = phi;

      const bladeWrap = new THREE.Group();
      const bladeMesh = new THREE.Mesh(bladeGeo, i % 2 === 0 ? matA : matB);
      bladeMesh.castShadow = true;
      bladeMesh.receiveShadow = true;

      const seamLines = new THREE.LineSegments(edgesGeo, seamLineMat);
      bladeMesh.add(seamLines);

      bladeWrap.add(bladeMesh);
      pivot.add(bladeWrap);
      this.group.add(pivot);
      this.bladePivots.push(bladeWrap);
    }

    // Tiny interlocking center hub boss that snaps closed at the final 3% of travel to guarantee zero pinhole
    this.centerSealDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.02, 20),
      matB,
    );
    this.centerSealDisc.rotation.x = Math.PI / 2;
    this.centerSealDisc.position.z = 0.006;
    this.centerSealDisc.visible = false;
    this.group.add(this.centerSealDisc);
  }

  /**
   * Builds a single curved titanium crescent blade in local pivot coordinates
   * (+X radial outward, +Y counter-clockwise). Strictly fits inside the Stargate ring
   * wall when open (r in [2.53, 3.18]) and reaches dead center when rotated +56.5 deg.
   */
  private createCrescentBladeGeometry(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    const rOuter = 3.18;
    const rInner = 2.525;
    const steps = 16;

    // Outer convex arc from -4 deg to +70 deg around Stargate center (-R_PIVOT, 0)
    for (let k = 0; k <= steps; k++) {
      const a = THREE.MathUtils.degToRad(-4 + 74 * (k / steps));
      const lx = -R_PIVOT + rOuter * Math.cos(a);
      const ly = rOuter * Math.sin(a);
      if (k === 0) shape.moveTo(lx, ly);
      else shape.lineTo(lx, ly);
    }

    // Pointed armored tip reaching past center on closure
    const aTip = THREE.MathUtils.degToRad(72.5);
    shape.lineTo(-R_PIVOT + 2.66 * Math.cos(aTip), 2.66 * Math.sin(aTip));

    // Inner concave arc returning from +68 deg back to -4 deg
    for (let k = steps; k >= 0; k--) {
      const a = THREE.MathUtils.degToRad(-4 + 72 * (k / steps));
      const lx = -R_PIVOT + rInner * Math.cos(a);
      const ly = rInner * Math.sin(a);
      shape.lineTo(lx, ly);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
      curveSegments: 16,
    });
    geo.translate(0, 0, -0.008);
    geo.computeVertexNormals();
    return geo;
  }

  public setAvailable(available: boolean): void {
    this.available = available;
    if (!available) {
      this.targetClosed = false;
      this.progress = 0;
      this.applyBladeAngles();
      this.group.visible = false;
    } else {
      this.group.visible = this.progress > 0.002;
    }
  }

  public isAvailable(): boolean {
    return this.available;
  }

  public setClosed(closed: boolean): boolean {
    if (!this.available) return false;
    if (this.targetClosed === closed) return false;
    this.targetClosed = closed;
    return true;
  }

  public isTargetClosed(): boolean {
    return this.targetClosed;
  }

  public getProgress(): number {
    return this.progress;
  }

  public isBlockingKawoosh(): boolean {
    return this.available && (this.targetClosed || this.progress > 0.35);
  }

  public setProgressImmediate(p: number): void {
    this.progress = THREE.MathUtils.clamp(p, 0, 1);
    this.targetClosed = this.progress > 0.5;
    this.applyBladeAngles();
    this.group.visible = this.available && this.progress > 0.002;
  }

  private applyBladeAngles(): void {
    // Smooth mechanical ease-in-out with crisp final seating lock
    const eased =
      this.progress < 0.5
        ? 2 * this.progress * this.progress
        : 1 - Math.pow(-2 * this.progress + 2, 2) / 2;
    const angle = eased * MAX_CLOSE_ANGLE;
    for (const pivot of this.bladePivots) {
      pivot.rotation.z = angle;
    }
    this.centerSealDisc.visible = this.progress > 0.96;
  }

  public triggerImpactFlash(): void {
    this.impactFlash = 1.0;
  }

  public update(dt: number, gateEnergy: number): void {
    if (!this.available) return;

    const target = this.targetClosed ? 1 : 0;
    if (Math.abs(this.progress - target) > 0.0005) {
      const step = dt * this.animSpeed;
      if (this.progress < target) {
        this.progress = Math.min(1, this.progress + step);
      } else {
        this.progress = Math.max(0, this.progress - step);
      }
      this.applyBladeAngles();
    }

    if (this.impactFlash > 0.001) {
      this.impactFlash = Math.max(0, this.impactFlash - dt * 2.2);
      // Brief metallic recoil shudder along +Z on impact
      const shudder = Math.sin(this.impactFlash * Math.PI * 6) * this.impactFlash * 0.014;
      this.group.position.z = IRIS_Z + shudder;
    } else {
      this.group.position.z = IRIS_Z;
    }

    this.group.visible = this.progress > 0.002;

    // Subtle cool cerulean reflection sheen + brief warm metallic impact flare when something slams the closed Iris!
    const bounce = this.progress > 0.4 ? gateEnergy * 0.16 : 0;
    const hitGlow = this.impactFlash * 0.55;
    for (let i = 0; i < 2; i++) {
      this.bladeMaterials[i].emissive.setRGB(
        0.06 * bounce + 0.48 * hitGlow,
        0.24 * bounce + 0.56 * hitGlow,
        0.42 * bounce + 0.72 * hitGlow,
      );
      this.bladeMaterials[i].emissiveIntensity = bounce + hitGlow > 0.001 ? 1.0 : 0.0;
    }
  }
}
