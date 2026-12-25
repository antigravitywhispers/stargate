import * as THREE from 'three';
import { MILKY_WAY_GLYPHS } from '../data/glyphs';
import {
  createRingGlyphAtlasTextures,
  RING_ATLAS_COLS,
  RING_ATLAS_ROWS,
  type ProceduralTextureSet,
} from './textures';

/**
 * Exact Milky Way Stargate SG-1 hero proportions (4:3 outer-to-inner ratio)
 */
export const STARGATE_OUTER_RADIUS = 3.35;
export const STARGATE_INNER_RADIUS = 2.515;
export const STARGATE_DEPTH = 0.54;
export const STARGATE_CENTER_Y = 3.05; // Seats bottom ~1.1m into the stone pedestal, concealing chevrons 8 & 9

/**
 * 9 Chevrons spaced every 40° clockwise from 12 o'clock (0°).
 * Mapping from SG-1 dialing chevron slot (1..7) to physical chevron index (0..8):
 * - index 0 (0° / 12:00)  -> Chevron 7 (Master locking chevron)
 * - index 1 (40°)         -> Chevron 1
 * - index 2 (80°)         -> Chevron 2
 * - index 3 (120°)        -> Chevron 3
 * - index 4 (160°)        -> Chevron 8 (buried in pedestal)
 * - index 5 (200°)        -> Chevron 9 (buried in pedestal)
 * - index 6 (240°)        -> Chevron 4
 * - index 7 (280°)        -> Chevron 5
 * - index 8 (320°)        -> Chevron 6
 */
export const DIAL_CHEVRON_TO_PHYSICAL_INDEX: Readonly<Record<number, number>> = {
  1: 1,
  2: 2,
  3: 3,
  4: 6,
  5: 7,
  6: 8,
  7: 0,
};

export interface ChevronAssembly {
  physicalIndex: number;
  angleRad: number;
  root: THREE.Group;
  lockingHead: THREE.Group;
  crystalMat: THREE.MeshStandardMaterial;
  haloSprite: THREE.Sprite;
  haloSpriteBack: THREE.Sprite;
  haloMat: THREE.SpriteMaterial;
  emissiveLevel: number;
  targetEmissive: number;
  clampOffset: number; // 0 = retracted, 1 = clamped inward
}

export class StargateModel {
  public readonly group = new THREE.Group();
  public readonly ringCenterGroup = new THREE.Group();
  public readonly innerGlyphRing = new THREE.Group();
  public readonly chevrons: ChevronAssembly[] = [];

  private readonly topChevronLight: THREE.PointLight;
  private readonly pedestalGroup = new THREE.Group();
  private readonly snowGroup = new THREE.Group();
  private innerRingAngleRad = 0;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'StargateSG1';
    this.ringCenterGroup.position.set(0, STARGATE_CENTER_Y, 0);
    this.group.add(this.ringCenterGroup);

    const naquadahMat = new THREE.MeshStandardMaterial({
      color: 0x9aa6b6,
      map: textures.naquadahMap,
      bumpMap: textures.naquadahBump,
      bumpScale: 0.038,
      metalness: 0.52,
      roughness: 0.44,
    });

    const naquadahDarkMat = new THREE.MeshStandardMaterial({
      color: 0x5c6674,
      map: textures.naquadahMap,
      bumpMap: textures.naquadahBump,
      bumpScale: 0.03,
      metalness: 0.48,
      roughness: 0.52,
    });

    const naquadahTrimMat = new THREE.MeshStandardMaterial({
      color: 0xb6c2d2,
      map: textures.naquadahMap,
      metalness: 0.65,
      roughness: 0.34,
    });

    this.buildOuterStationaryRing(naquadahMat, naquadahDarkMat, naquadahTrimMat);
    this.buildInnerGlyphRing(naquadahDarkMat, naquadahTrimMat);
    this.buildNineChevrons(naquadahMat, naquadahDarkMat, naquadahTrimMat, textures);
    this.buildStonePedestalAndSteps(textures);

    // Subtle warm point light near the master 12 o'clock chevron when locking/active
    this.topChevronLight = new THREE.PointLight(0xff7718, 0, 7.5, 1.8);
    this.topChevronLight.position.set(0, STARGATE_OUTER_RADIUS - 0.12, 0.72);
    this.ringCenterGroup.add(this.topChevronLight);
  }

  /**
   * Builds the outer double-beveled Naquadah structural ring, inner aperture lip,
   * recessed arch track, 54 perimeter buttons, and interlocking S-blocks.
   */
  private buildOuterStationaryRing(
    mainMat: THREE.MeshStandardMaterial,
    darkMat: THREE.MeshStandardMaterial,
    trimMat: THREE.MeshStandardMaterial,
  ): void {
    // 1. Main sculpted cross-section profile revolved via LatheGeometry (axis Y -> rotated to Z)
    const rOut = STARGATE_OUTER_RADIUS;
    const rIn = STARGATE_INNER_RADIUS;
    const hD = STARGATE_DEPTH * 0.5;

    // Cross-section points (x = radius, y = axial z)
    const profile: THREE.Vector2[] = [
      new THREE.Vector2(rIn, -hD * 0.68),
      new THREE.Vector2(rIn + 0.06, -hD * 0.78),
      new THREE.Vector2(rIn + 0.36, -hD * 0.72), // recessed glyph channel back
      new THREE.Vector2(rIn + 0.40, -hD * 0.96), // S-block outer step
      new THREE.Vector2(rOut - 0.16, -hD * 1.0), // main outer face
      new THREE.Vector2(rOut, -hD * 0.60),       // sloped outer bevel
      new THREE.Vector2(rOut + 0.04, -hD * 0.34), // outer spine lip
      new THREE.Vector2(rOut + 0.04, hD * 0.34),
      new THREE.Vector2(rOut, hD * 0.60),
      new THREE.Vector2(rOut - 0.16, hD * 1.0),
      new THREE.Vector2(rIn + 0.40, hD * 0.96),
      new THREE.Vector2(rIn + 0.36, hD * 0.72),
      new THREE.Vector2(rIn + 0.06, hD * 0.78),
      new THREE.Vector2(rIn, hD * 0.68),
      new THREE.Vector2(rIn, -hD * 0.68),
    ];

    const ringGeo = new THREE.LatheGeometry(profile, 90);
    ringGeo.rotateX(Math.PI / 2); // Align lathe Y-axis with gate Z-axis
    const ringMesh = new THREE.Mesh(ringGeo, mainMat);
    ringMesh.castShadow = true;
    ringMesh.receiveShadow = true;
    this.ringCenterGroup.add(ringMesh);

    // 2. Dark chamfered inner aperture collar (frames the event horizon cleanly)
    const innerCollarGeo = new THREE.TorusGeometry(rIn + 0.025, 0.055, 10, 72);
    const innerCollar = new THREE.Mesh(innerCollarGeo, darkMat);
    innerCollar.scale.set(1, 1, 2.8);
    this.ringCenterGroup.add(innerCollar);

    // 3. Architectural tracks on BOTH front (+Z) and back (-Z) faces
    const blockGeo = new THREE.BoxGeometry(0.18, 0.14, 0.055);
    const buttonGeo = new THREE.BoxGeometry(0.085, 0.065, 0.045);
    const archRibGeo = new THREE.BoxGeometry(0.05, 0.24, 0.05);

    const blocksPerRing = 72;
    const buttonsPerSegment = 6;

    const totalBlocks = blocksPerRing * 2;
    const blockInst = new THREE.InstancedMesh(blockGeo, trimMat, totalBlocks);
    const totalArches = 54 * 2;
    const archInst = new THREE.InstancedMesh(archRibGeo, darkMat, totalArches);
    const totalButtons = 9 * buttonsPerSegment * 2;
    const buttonInst = new THREE.InstancedMesh(buttonGeo, trimMat, totalButtons);

    const dummy = new THREE.Object3D();
    let bi = 0;
    let ai = 0;
    let bui = 0;

    for (const faceSign of [1, -1]) {
      const zFace = faceSign * (hD * 0.98);

      // Interlocking S-seam block track (r ≈ 2.94m)
      for (let i = 0; i < blocksPerRing; i++) {
        const ang = (i / blocksPerRing) * Math.PI * 2;
        const r = rIn + 0.44;
        dummy.position.set(Math.sin(ang) * r, Math.cos(ang) * r, zFace);
        dummy.rotation.set(0, 0, -ang);
        dummy.updateMatrix();
        blockInst.setMatrixAt(bi++, dummy.matrix);
      }

      // Recessed arch ribs (r ≈ 3.06m)
      for (let i = 0; i < 54; i++) {
        const ang = ((i + 0.5) / 54) * Math.PI * 2;
        const r = rIn + 0.56;
        dummy.position.set(Math.sin(ang) * r, Math.cos(ang) * r, zFace - faceSign * 0.01);
        dummy.rotation.set(0, 0, -ang);
        dummy.updateMatrix();
        archInst.setMatrixAt(ai++, dummy.matrix);
      }

      // 6 outer perimeter raised buttons per 40° segment (skipping chevron centers)
      for (let seg = 0; seg < 9; seg++) {
        const segStart = seg * ((Math.PI * 2) / 9);
        for (let k = 0; k < buttonsPerSegment; k++) {
          const frac = 0.18 + (k / (buttonsPerSegment - 1)) * 0.64;
          const ang = segStart + frac * ((Math.PI * 2) / 9);
          const r = rOut - 0.16;
          dummy.position.set(Math.sin(ang) * r, Math.cos(ang) * r, zFace + faceSign * 0.01);
          dummy.rotation.set(0, 0, -ang);
          dummy.updateMatrix();
          buttonInst.setMatrixAt(bui++, dummy.matrix);
        }
      }
    }

    blockInst.instanceMatrix.needsUpdate = true;
    archInst.instanceMatrix.needsUpdate = true;
    buttonInst.instanceMatrix.needsUpdate = true;
    this.ringCenterGroup.add(blockInst, archInst, buttonInst);
  }

  /**
   * Builds the independently rotating inner glyph ring with all 39 sculpted Milky Way glyphs
   * spaced at 360° / 39 = 9.2308° with raised radial divider ribs.
   */
  private buildInnerGlyphRing(
    darkMat: THREE.MeshStandardMaterial,
    trimMat: THREE.MeshStandardMaterial,
  ): void {
    this.innerGlyphRing.name = 'InnerGlyphRing';
    this.ringCenterGroup.add(this.innerGlyphRing);

    const rTrackInner = STARGATE_INNER_RADIUS + 0.055;
    const rTrackOuter = STARGATE_INNER_RADIUS + 0.375;
    const rTrackMid = (rTrackInner + rTrackOuter) * 0.5;
    const trackWidth = rTrackOuter - rTrackInner;
    const glyphCount = MILKY_WAY_GLYPHS.length; // 39
    const stepRad = (Math.PI * 2) / glyphCount;
    const zFront = STARGATE_DEPTH * 0.39;

    // Backing ring behind the glyph tiles
    const backingGeo = new THREE.RingGeometry(rTrackInner - 0.01, rTrackOuter + 0.01, 78, 1);
    const backingFront = new THREE.Mesh(backingGeo, darkMat);
    backingFront.position.z = zFront - 0.015;
    const backingBack = new THREE.Mesh(backingGeo, darkMat);
    backingBack.rotation.y = Math.PI;
    backingBack.position.z = -(zFront - 0.015);
    this.innerGlyphRing.add(backingFront, backingBack);

    // 39 Sculpted glyph tiles sharing ONE single GPU texture atlas & material (cuts 76 texture uploads!)
    const tileArcWidth = 2 * rTrackMid * Math.tan(stepRad * 0.455);
    const dividerGeo = new THREE.BoxGeometry(0.026, trackWidth * 0.96, 0.048);

    const atlas = createRingGlyphAtlasTextures();
    const sharedTileMat = new THREE.MeshStandardMaterial({
      map: atlas.map,
      bumpMap: atlas.bump,
      bumpScale: 0.026,
      metalness: 0.58,
      roughness: 0.44,
    });

    const divInst = new THREE.InstancedMesh(dividerGeo, trimMat, glyphCount * 2);
    const dummy = new THREE.Object3D();
    let di = 0;

    for (let i = 0; i < glyphCount; i++) {
      // Glyph 1 (Earth, index 0) sits at angle 0 (12 o'clock) when innerRingAngleRad == 0.
      const theta = i * stepRad;
      const col = i % RING_ATLAS_COLS;
      const row = Math.floor(i / RING_ATLAS_COLS);
      const u0 = col / RING_ATLAS_COLS;
      const u1 = (col + 1) / RING_ATLAS_COLS;
      // Canvas Y=0 is top; WebGL flipY=true maps V=1 to top
      const v1 = 1 - row / RING_ATLAS_ROWS;
      const v0 = 1 - (row + 1) / RING_ATLAS_ROWS;

      const tileGeo = new THREE.PlaneGeometry(tileArcWidth, trackWidth * 0.90);
      const uv = tileGeo.attributes.uv;
      uv.setXY(0, u0, v1);
      uv.setXY(1, u1, v1);
      uv.setXY(2, u0, v0);
      uv.setXY(3, u1, v0);
      uv.needsUpdate = true;

      // Front tile (slightly canted inward by 10°)
      const frontTile = new THREE.Mesh(tileGeo, sharedTileMat);
      frontTile.position.set(Math.sin(theta) * rTrackMid, Math.cos(theta) * rTrackMid, zFront);
      frontTile.rotation.set(0, 0, -theta);
      frontTile.rotateX(0.12);
      this.innerGlyphRing.add(frontTile);

      // Rear tile
      const backTile = new THREE.Mesh(tileGeo, sharedTileMat);
      backTile.position.set(Math.sin(theta) * rTrackMid, Math.cos(theta) * rTrackMid, -zFront);
      backTile.rotation.set(0, Math.PI, theta);
      backTile.rotateX(0.12);
      this.innerGlyphRing.add(backTile);

      // Divider ribs between tiles
      const divTheta = theta + stepRad * 0.5;
      for (const faceSign of [1, -1]) {
        dummy.position.set(
          Math.sin(divTheta) * rTrackMid,
          Math.cos(divTheta) * rTrackMid,
          faceSign * (zFront + 0.01),
        );
        dummy.rotation.set(0, 0, -divTheta);
        dummy.updateMatrix();
        divInst.setMatrixAt(di++, dummy.matrix);
      }
    }

    divInst.instanceMatrix.needsUpdate = true;
    this.innerGlyphRing.add(divInst);
  }

  /**
   * Builds all 9 detailed 3-part SG-1 chevrons at exact 40° intervals.
   */
  private buildNineChevrons(
    mainMat: THREE.MeshStandardMaterial,
    darkMat: THREE.MeshStandardMaterial,
    trimMat: THREE.MeshStandardMaterial,
    textures: ProceduralTextureSet,
  ): void {
    // Shared V-shaped arrowhead flank & glowing crystal geometries
    const outerFrameShape = new THREE.Shape();
    outerFrameShape.moveTo(-0.34, 0.24);
    outerFrameShape.lineTo(0.34, 0.24);
    outerFrameShape.lineTo(0.24, -0.06);
    outerFrameShape.lineTo(0.0, -0.34);
    outerFrameShape.lineTo(-0.24, -0.06);
    outerFrameShape.closePath();

    const outerFrameGeo = new THREE.ExtrudeGeometry(outerFrameShape, {
      depth: STARGATE_DEPTH + 0.14,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.022,
      bevelSegments: 2,
    });
    outerFrameGeo.translate(0, 0, -(STARGATE_DEPTH + 0.14) * 0.5);

    // Movable inner V-blade / locking tongue
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.21, 0.19);
    bladeShape.lineTo(0.21, 0.19);
    bladeShape.lineTo(0.14, -0.04);
    bladeShape.lineTo(0.0, -0.27);
    bladeShape.lineTo(-0.14, -0.04);
    bladeShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: STARGATE_DEPTH + 0.19,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.016,
      bevelSegments: 2,
    });
    bladeGeo.translate(0, 0, -(STARGATE_DEPTH + 0.19) * 0.5);

    // Glowing V-crystal window recessed inside the inner chevron blade
    const crystalShape = new THREE.Shape();
    crystalShape.moveTo(-0.155, 0.11);
    crystalShape.lineTo(-0.085, 0.11);
    crystalShape.lineTo(0.0, -0.08);
    crystalShape.lineTo(0.085, 0.11);
    crystalShape.lineTo(0.155, 0.11);
    crystalShape.lineTo(0.0, -0.215);
    crystalShape.closePath();

    const crystalGeo = new THREE.ExtrudeGeometry(crystalShape, {
      depth: STARGATE_DEPTH + 0.225,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 1,
    });
    crystalGeo.translate(0, 0, -(STARGATE_DEPTH + 0.225) * 0.5);

    // Outer quartz chevron block jewel (between the 4 rim wings)
    const jewelGeo = new THREE.BoxGeometry(0.13, 0.085, STARGATE_DEPTH + 0.21);
    const wingGeo = new THREE.BoxGeometry(0.14, 0.12, STARGATE_DEPTH + 0.12);
    const clampCapGeo = new THREE.BoxGeometry(0.32, 0.11, STARGATE_DEPTH + 0.18);

    const rMount = STARGATE_OUTER_RADIUS - 0.18;

    for (let i = 0; i < 9; i++) {
      const angleRad = (i * 40 * Math.PI) / 180;
      const root = new THREE.Group();
      root.position.set(Math.sin(angleRad) * rMount, Math.cos(angleRad) * rMount, 0);
      root.rotation.z = -angleRad;

      // Stationary outer arrowhead bracket + 4 flanking wings
      const outerFrame = new THREE.Mesh(outerFrameGeo, mainMat);
      outerFrame.castShadow = true;
      outerFrame.receiveShadow = true;
      root.add(outerFrame);

      for (const sx of [-1, 1]) {
        const wingUpper = new THREE.Mesh(wingGeo, trimMat);
        wingUpper.position.set(sx * 0.34, 0.19, 0);
        wingUpper.rotation.z = sx * -0.22;
        root.add(wingUpper);

        const wingLower = new THREE.Mesh(wingGeo, darkMat);
        wingLower.scale.set(0.82, 0.85, 0.96);
        wingLower.position.set(sx * 0.27, 0.02, 0);
        wingLower.rotation.z = sx * -0.45;
        root.add(wingLower);
      }

      // Movable locking head (slides inward along -Y in local chevron coordinates)
      const lockingHead = new THREE.Group();
      const blade = new THREE.Mesh(bladeGeo, darkMat);
      blade.castShadow = true;
      lockingHead.add(blade);

      const clampCap = new THREE.Mesh(clampCapGeo, trimMat);
      clampCap.position.set(0, 0.25, 0);
      lockingHead.add(clampCap);

      const crystalMat = new THREE.MeshStandardMaterial({
        color: 0x6c290c,
        emissive: new THREE.Color(0xff5e00),
        emissiveIntensity: 0.06,
        roughness: 0.24,
        metalness: 0.08,
      });

      const vCrystal = new THREE.Mesh(crystalGeo, crystalMat);
      lockingHead.add(vCrystal);

      const outerJewel = new THREE.Mesh(jewelGeo, crystalMat);
      outerJewel.position.set(0, 0.195, 0);
      lockingHead.add(outerJewel);

      // Additive warm glow sprites placed cleanly IN FRONT of and BEHIND the chevron V-crystal
      // (crystal front face sits at z = +(STARGATE_DEPTH + 0.225)/2 = +0.3825m, so +0.44m sits cleanly proud)
      const haloMat = new THREE.SpriteMaterial({
        map: textures.glowHaloMap,
        color: 0xff8220,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const haloSprite = new THREE.Sprite(haloMat);
      haloSprite.position.set(0, -0.02, STARGATE_DEPTH * 0.5 + 0.17);
      haloSprite.scale.set(0.84, 0.84, 1);
      lockingHead.add(haloSprite);

      const haloSpriteBack = new THREE.Sprite(haloMat);
      haloSpriteBack.position.set(0, -0.02, -(STARGATE_DEPTH * 0.5 + 0.17));
      haloSpriteBack.scale.set(0.84, 0.84, 1);
      lockingHead.add(haloSpriteBack);

      root.add(lockingHead);
      this.ringCenterGroup.add(root);

      this.chevrons.push({
        physicalIndex: i,
        angleRad,
        root,
        lockingHead,
        crystalMat,
        haloSprite,
        haloSpriteBack,
        haloMat,
        emissiveLevel: 0,
        targetEmissive: 0,
        clampOffset: 0,
      });
    }
  }

  /**
   * Builds the weathered off-world basalt stone pedestal cradle & 4 stepped stone stairs
   * rising to the inner aperture threshold (y ≈ STARGATE_CENTER_Y - STARGATE_INNER_RADIUS ≈ 0.54m),
   * naturally concealing Chevrons 8 & 9.
   */
  private buildStonePedestalAndSteps(textures: ProceduralTextureSet): void {
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4b2,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.045,
      roughness: 0.84,
      metalness: 0.08,
    });

    const snowCapMat = new THREE.MeshStandardMaterial({
      color: 0xdce8f6,
      bumpMap: textures.snowBump,
      bumpScale: 0.02,
      roughness: 0.78,
      metalness: 0.04,
    });

    const pedestalGroup = this.pedestalGroup;
    pedestalGroup.name = 'StonePedestal';
    this.snowGroup.name = 'PedestalSnow';
    pedestalGroup.add(this.snowGroup);

    // Broad circular megalithic dais
    const daisGeo = new THREE.CylinderGeometry(3.85, 4.35, 0.56, 24);
    const dais = new THREE.Mesh(daisGeo, stoneMat);
    dais.position.set(0, 0.26, 0);
    dais.receiveShadow = true;
    dais.castShadow = true;
    pedestalGroup.add(dais);

    // Monolithic cradle housing around the sunken lower arc of the Stargate
    const cradleGeo = new THREE.BoxGeometry(5.15, 0.72, 1.38);
    const cradle = new THREE.Mesh(cradleGeo, stoneMat);
    cradle.position.set(0, 0.48, 0);
    cradle.receiveShadow = true;
    cradle.castShadow = true;
    pedestalGroup.add(cradle);

    // Side beveled buttress blocks flanking the sunken ring
    const buttressGeo = new THREE.BoxGeometry(1.15, 1.05, 1.52);
    for (const sx of [-1, 1]) {
      const b = new THREE.Mesh(buttressGeo, stoneMat);
      b.position.set(sx * 2.75, 0.52, 0);
      b.rotation.z = sx * -0.18;
      b.castShadow = true;
      b.receiveShadow = true;
      pedestalGroup.add(b);

      // Snow drift cap on each buttress
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.09, 1.44), snowCapMat);
      cap.position.set(sx * 2.75, 1.06, 0);
      cap.rotation.z = sx * -0.18;
      cap.receiveShadow = true;
      this.snowGroup.add(cap);
    }

    // Threshold platform right at inner aperture bottom
    const thresholdGeo = new THREE.BoxGeometry(3.9, 0.14, 1.95);
    const threshold = new THREE.Mesh(thresholdGeo, stoneMat);
    threshold.position.set(0, 0.56, 0.1);
    threshold.receiveShadow = true;
    pedestalGroup.add(threshold);

    // 4 broad stone steps leading down both front (+Z) and rear (-Z)
    for (const dir of [1, -1]) {
      for (let s = 0; s < 4; s++) {
        const w = 3.7 + s * 0.42;
        const h = 0.145;
        const d = 0.58;
        const step = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stoneMat);
        step.position.set(0, 0.46 - s * 0.135, dir * (1.28 + s * 0.52));
        step.castShadow = true;
        step.receiveShadow = true;
        pedestalGroup.add(step);

        // Soft rounded snow drifts nestled along outer edges of the stone steps
        for (const sx of [-1, 1]) {
          const drift = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 6), snowCapMat);
          drift.scale.set(1.15, 0.18, 0.75);
          drift.position.set(
            sx * (w * 0.5 - 0.34),
            0.46 - s * 0.135 + h * 0.5 + 0.01,
            dir * (1.28 + s * 0.52),
          );
          drift.receiveShadow = true;
          this.snowGroup.add(drift);
        }
      }
    }

    this.group.add(pedestalGroup);
  }

  public setSnowVisible(visible: boolean): void {
    this.snowGroup.visible = visible;
  }

  public setPedestalVisible(visible: boolean): void {
    this.pedestalGroup.visible = visible;
  }

  /**
   * Computes the ring rotation angle (radians) that places `glyphId` (1..39)
   * directly underneath the 12 o'clock master chevron (Chevron 7).
   */
  public getRingAngleForGlyph(glyphId: number): number {
    const idx = Math.max(0, Math.min(MILKY_WAY_GLYPHS.length - 1, glyphId - 1));
    const stepRad = (Math.PI * 2) / MILKY_WAY_GLYPHS.length;
    // Tile i sits at clockwise angle +i*stepRad on the ring (sin(theta), cos(theta)).
    // Rotating innerGlyphRing around +Z by +theta moves (sin(theta), cos(theta)) back to (0, +1) = 12 o'clock!
    return idx * stepRad;
  }

  public setInnerRingAngle(angleRad: number): void {
    this.innerRingAngleRad = angleRad;
    this.innerGlyphRing.rotation.z = angleRad;
  }

  public getInnerRingAngle(): number {
    return this.innerRingAngleRad;
  }

  /**
   * Sets target emissive glow (0..1.5) for a dialing chevron (1..7).
   */
  public setDialChevronGlow(dialChevronNum: number, level: number): void {
    const physIdx = DIAL_CHEVRON_TO_PHYSICAL_INDEX[dialChevronNum];
    if (physIdx === undefined) return;
    this.chevrons[physIdx].targetEmissive = level;
  }

  /**
   * Sets mechanical inward clamp displacement (0 = retracted, 1 = clamped down) on Chevron 7 (12 o'clock).
   */
  public setTopChevronClamp(clamp01: number): void {
    const top = this.chevrons[0];
    top.clampOffset = THREE.MathUtils.clamp(clamp01, 0, 1);
    top.lockingHead.position.y = -top.clampOffset * 0.17;
  }

  /**
   * Sets immediate emissive pulse on the top master chevron (e.g., during encode flash for chevrons 1..6).
   */
  public setTopChevronFlash(level: number): void {
    this.chevrons[0].targetEmissive = level;
  }

  public extinguishAllChevrons(): void {
    for (const ch of this.chevrons) {
      ch.targetEmissive = 0;
    }
    this.setTopChevronClamp(0);
  }

  public update(dt: number, pulseMultiplier = 1.0): void {
    const lerpRate = Math.min(1, dt * 11);
    for (const ch of this.chevrons) {
      ch.emissiveLevel = THREE.MathUtils.lerp(ch.emissiveLevel, ch.targetEmissive, lerpRate);
      const effective = ch.emissiveLevel * pulseMultiplier;
      ch.crystalMat.emissiveIntensity = 0.06 + effective * 3.1;
      // Shift color hotter toward amber-gold at high intensity
      ch.crystalMat.emissive.setRGB(
        1.0,
        THREE.MathUtils.clamp(0.32 + effective * 0.24, 0.32, 0.72),
        THREE.MathUtils.clamp(effective * 0.08, 0.0, 0.16),
      );
      ch.haloMat.opacity = THREE.MathUtils.clamp(effective * 0.68, 0, 0.88);
      const s = 0.72 + effective * 0.30;
      ch.haloSprite.scale.set(s, s, 1);
      ch.haloSpriteBack.scale.set(s, s, 1);
    }

    // Drive warm light at top chevron
    const topLevel = this.chevrons[0].emissiveLevel * pulseMultiplier;
    this.topChevronLight.intensity = topLevel * 4.5;
  }
}
