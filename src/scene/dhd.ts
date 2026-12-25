import * as THREE from 'three';
import { GLYPH_BY_ID } from '../data/glyphs';
import { createDhdKeyTextures, type ProceduralTextureSet } from './textures';

export interface DhdKeyData {
  kind: 'glyph';
  glyphId: number;
  keyIndex: number;
  ring: 'inner' | 'outer';
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  baseY: number;
  pressed: boolean;
  hovered: boolean;
  pressAnim: number; // 0..1
  glowAnim: number;  // 0..1
}

export interface DhdDomeData {
  kind: 'dome';
  mesh: THREE.Mesh;
  material: THREE.MeshPhysicalMaterial;
  coreMesh: THREE.Mesh;
  coreMaterial: THREE.MeshStandardMaterial;
  baseY: number;
  hovered: boolean;
  pressAnim: number;
  active: boolean;
  readyPreGlow: number;
}

export type DhdInteractiveHit =
  | { kind: 'glyph'; glyphId: number; keyIndex: number; ring: 'inner' | 'outer'; name: string }
  | { kind: 'dome' };

const CONSOLE_TILT_RAD = (32 * Math.PI) / 180;
const CONSOLE_RADIUS = 0.46;

/**
 * Creates a curved annular-sector (trapezoidal ring-slice) 3D geometry with clean UVs
 * oriented radially so glyph textures sit upright facing outward from the dome.
 */
function createAnnularKeyGeometry(
  innerR: number,
  outerR: number,
  arcAngle: number,
  height: number,
): THREE.BufferGeometry {
  const segs = 8;
  const half = arcAngle * 0.5;
  const shape = new THREE.Shape();

  // Outer arc from -half to +half
  for (let i = 0; i <= segs; i++) {
    const a = -half + (i / segs) * arcAngle;
    const x = Math.sin(a) * outerR;
    const y = Math.cos(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  // Inner arc from +half back to -half
  for (let i = segs; i >= 0; i--) {
    const a = -half + (i / segs) * arcAngle;
    const x = Math.sin(a) * innerR;
    const y = Math.cos(a) * innerR;
    shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 6,
  });

  // Extrude builds in XY with thickness along +Z.
  // Remap UVs cleanly onto [0,1]x[0,1] across the top key face using polar mapping!
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const r = Math.hypot(x, y);
    const a = Math.atan2(x, y); // -half..+half
    const u = THREE.MathUtils.clamp((a + half) / arcAngle, 0, 1);
    const v = THREE.MathUtils.clamp((r - innerR) / (outerR - innerR), 0, 1);
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;

  // Rotate so the key sits flat in XZ with +Y = up (normal to console) and +Z = -cos(a)
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export class DhdModel {
  public readonly group = new THREE.Group();
  public readonly consoleGroup = new THREE.Group();
  public readonly interactiveMeshes: THREE.Object3D[] = [];
  public readonly keys: DhdKeyData[] = [];
  public readonly keyByGlyphId = new Map<number, DhdKeyData>();
  public readonly dome: DhdDomeData;

  private readonly domeLight: THREE.PointLight;
  private snowRing!: THREE.Mesh;
  private hoveredTarget: DhdKeyData | DhdDomeData | null = null;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'MilkyWayDHD';

    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x828994,
      map: textures.naquadahMap,
      bumpMap: textures.naquadahBump,
      bumpScale: 0.022,
      metalness: 0.50,
      roughness: 0.48,
    });

    const darkRecessMat = new THREE.MeshStandardMaterial({
      color: 0x353b45,
      metalness: 0.45,
      roughness: 0.62,
    });

    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xa4aebc,
      metalness: 0.62,
      roughness: 0.38,
    });

    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xdce8f6,
      bumpMap: textures.snowBump,
      bumpScale: 0.015,
      roughness: 0.8,
      metalness: 0.03,
    });

    this.buildPedestal(housingMat, darkRecessMat, trimMat, snowMat);

    // Console sits atop pedestal tilted 32° facing +Z (toward the standing operator,
    // so the high edge faces -Z toward the Stargate and the low edge faces +Z toward the operator).
    this.consoleGroup.position.set(0, 0.94, 0);
    this.consoleGroup.rotation.x = CONSOLE_TILT_RAD;
    this.group.add(this.consoleGroup);

    this.buildConsoleDrum(housingMat, darkRecessMat, trimMat);
    this.buildGlyphKeys();
    this.dome = this.buildCentralDome(trimMat);

    this.domeLight = new THREE.PointLight(0xff4c12, 0.35, 3.2, 2.0);
    this.domeLight.position.set(0, 0.24, 0);
    this.consoleGroup.add(this.domeLight);
  }

  private buildPedestal(
    housingMat: THREE.MeshStandardMaterial,
    darkMat: THREE.MeshStandardMaterial,
    trimMat: THREE.MeshStandardMaterial,
    snowMat: THREE.MeshStandardMaterial,
  ): void {
    // 3-tier circular stone/metal base plinth
    const plinth1 = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.40, 0.06, 24), housingMat);
    plinth1.position.y = 0.03;
    plinth1.castShadow = true;
    plinth1.receiveShadow = true;
    this.group.add(plinth1);

    const plinth2 = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.07, 24), trimMat);
    plinth2.position.y = 0.095;
    plinth2.castShadow = true;
    plinth2.receiveShadow = true;
    this.group.add(plinth2);

    // Subtle snow collar tucked around base plinth (hidden in non-snow environments)
    this.snowRing = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.045, 8, 24), snowMat);
    this.snowRing.rotation.x = Math.PI / 2;
    this.snowRing.scale.set(1, 1, 0.55);
    this.snowRing.position.y = 0.02;
    this.snowRing.receiveShadow = true;
    this.group.add(this.snowRing);

    // Main tapered frustum column (stops cleanly below the tilted console underside at y = 0.80)
    const colGeo = new THREE.CylinderGeometry(0.195, 0.275, 0.70, 20);
    const column = new THREE.Mesh(colGeo, housingMat);
    column.position.y = 0.45;
    column.castShadow = true;
    column.receiveShadow = true;
    this.group.add(column);

    // 14 vertical structural ribs/flutes around the column
    const ribGeo = new THREE.BoxGeometry(0.036, 0.64, 0.042);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const rib = new THREE.Mesh(ribGeo, i % 2 === 0 ? trimMat : darkMat);
      const rMid = 0.236;
      rib.position.set(Math.sin(a) * rMid, 0.44, Math.cos(a) * rMid);
      rib.rotation.y = a;
      rib.rotation.x = -0.10; // Follow frustum taper
      rib.castShadow = true;
      this.group.add(rib);
    }

    // Recessed front control-crystal access panel seam (classic SG-1 detail)
    const panelFrame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.03), darkMat);
    panelFrame.position.set(0, 0.45, 0.245);
    panelFrame.rotation.x = -0.10;
    this.group.add(panelFrame);

    const panelDoor = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.31, 0.025), housingMat);
    panelDoor.position.set(0, 0.45, 0.255);
    panelDoor.rotation.x = -0.10;
    this.group.add(panelDoor);
  }

  public setSnowVisible(visible: boolean): void {
    this.snowRing.visible = visible;
  }

  private buildConsoleDrum(
    housingMat: THREE.MeshStandardMaterial,
    darkMat: THREE.MeshStandardMaterial,
    trimMat: THREE.MeshStandardMaterial,
  ): void {
    // Tapered saucer underside + outer rim bezel (deep neck mates seamlessly into pedestal column)
    const drumProfile: THREE.Vector2[] = [
      new THREE.Vector2(0.175, -0.22),
      new THREE.Vector2(0.21, -0.15),
      new THREE.Vector2(0.36, -0.09),
      new THREE.Vector2(CONSOLE_RADIUS + 0.01, -0.02),
      new THREE.Vector2(CONSOLE_RADIUS, 0.042),
      new THREE.Vector2(0.398, 0.052),
      new THREE.Vector2(0.392, 0.028),
      new THREE.Vector2(0.13, 0.038),
      new THREE.Vector2(0.13, 0.01),
    ];
    const drumGeo = new THREE.LatheGeometry(drumProfile, 48);
    const drum = new THREE.Mesh(drumGeo, housingMat);
    drum.castShadow = true;
    drum.receiveShadow = true;
    this.consoleGroup.add(drum);

    // Dark recessed key bed
    const keyBed = new THREE.Mesh(new THREE.CylinderGeometry(0.395, 0.395, 0.02, 48), darkMat);
    keyBed.position.y = 0.024;
    keyBed.receiveShadow = true;
    this.consoleGroup.add(keyBed);

    // Middle concentric metallic divider ring separating inner 19 & outer 19 keys
    const midDivider = new THREE.Mesh(
      new THREE.TorusGeometry(0.268, 0.011, 8, 48),
      trimMat,
    );
    midDivider.rotation.x = Math.PI / 2;
    midDivider.position.y = 0.044;
    this.consoleGroup.add(midDivider);

    // Outer raised rim collar
    const outerRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.412, 0.018, 10, 48),
      trimMat,
    );
    outerRim.rotation.x = Math.PI / 2;
    outerRim.position.y = 0.048;
    this.consoleGroup.add(outerRim);
  }

  /**
   * Builds all 38 clickable curved amber glyph keys (Glyphs 2..39):
   * - 19 inner keys (r = 0.148..0.256 m)
   * - 19 outer keys (r = 0.279..0.388 m), staggered by half a sector (9.47°)
   */
  private buildGlyphKeys(): void {
    const keysPerRing = 19;
    const pitch = (Math.PI * 2) / keysPerRing;
    const keyHeight = 0.016;

    const innerGeo = createAnnularKeyGeometry(0.150, 0.255, pitch * 0.87, keyHeight);
    const outerGeo = createAnnularKeyGeometry(0.280, 0.388, pitch * 0.90, keyHeight);

    let keyIndex = 0;

    // Inner ring: glyphs 2..20
    for (let i = 0; i < keysPerRing; i++) {
      const glyphId = 2 + i;
      const angle = i * pitch;
      this.createSingleKey(glyphId, keyIndex++, 'inner', angle, innerGeo, 0.036);
    }

    // Outer ring: glyphs 21..39, staggered by half a sector (pitch * 0.5)
    for (let i = 0; i < keysPerRing; i++) {
      const glyphId = 21 + i;
      const angle = (i + 0.5) * pitch;
      this.createSingleKey(glyphId, keyIndex++, 'outer', angle, outerGeo, 0.032);
    }
  }

  private createSingleKey(
    glyphId: number,
    keyIndex: number,
    ring: 'inner' | 'outer',
    angle: number,
    geometry: THREE.BufferGeometry,
    baseY: number,
  ): void {
    const { map, emissiveMap } = createDhdKeyTextures(glyphId);

    const material = new THREE.MeshStandardMaterial({
      map,
      emissive: new THREE.Color(0xff9c2a),
      emissiveMap,
      emissiveIntensity: 0.36, // Subtle warm readiness glow so all 38 glyph keys read crisply in twilight
      roughness: 0.22,
      metalness: 0.06,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = baseY;
    mesh.rotation.y = angle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const keyData: DhdKeyData = {
      kind: 'glyph',
      glyphId,
      keyIndex,
      ring,
      mesh,
      material,
      baseY,
      pressed: false,
      hovered: false,
      pressAnim: 0,
      glowAnim: 0,
    };

    mesh.userData = { dhdItem: keyData };
    this.consoleGroup.add(mesh);
    this.interactiveMeshes.push(mesh);
    this.keys.push(keyData);
    this.keyByGlyphId.set(glyphId, keyData);
  }

  private buildCentralDome(trimMat: THREE.MeshStandardMaterial): DhdDomeData {
    // Stepped metallic collar framing the central crystal hemisphere
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.138, 0.152, 0.034, 32),
      trimMat,
    );
    collar.position.y = 0.048;
    collar.castShadow = true;
    this.consoleGroup.add(collar);

    const baseY = 0.056;

    // Inner glowing crystal core
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xa61d0e,
      emissive: new THREE.Color(0xff4210),
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.0,
    });
    const coreMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.104, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
      coreMat,
    );
    coreMesh.scale.set(1, 0.72, 1);
    coreMesh.position.y = baseY;
    this.consoleGroup.add(coreMesh);

    // Outer glossy translucent ruby dome
    const domeMat = new THREE.MeshPhysicalMaterial({
      color: 0x8f140c,
      emissive: new THREE.Color(0xff2e0a),
      emissiveIntensity: 0.32,
      roughness: 0.12,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.84,
    });
    const domeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.124, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.52),
      domeMat,
    );
    domeMesh.scale.set(1, 0.74, 1);
    domeMesh.position.y = baseY;
    domeMesh.castShadow = true;

    const domeData: DhdDomeData = {
      kind: 'dome',
      mesh: domeMesh,
      material: domeMat,
      coreMesh,
      coreMaterial: coreMat,
      baseY,
      hovered: false,
      pressAnim: 0,
      active: false,
      readyPreGlow: 0,
    };

    domeMesh.userData = { dhdItem: domeData };
    this.consoleGroup.add(domeMesh);
    this.interactiveMeshes.push(domeMesh);
    return domeData;
  }

  public setHoveredObject(obj: THREE.Object3D | null): DhdInteractiveHit | null {
    if (this.hoveredTarget) {
      this.hoveredTarget.hovered = false;
      this.hoveredTarget = null;
    }

    if (!obj || !obj.userData?.dhdItem) return null;
    const item = obj.userData.dhdItem as DhdKeyData | DhdDomeData;
    item.hovered = true;
    this.hoveredTarget = item;

    if (item.kind === 'dome') {
      return { kind: 'dome' };
    }
    const glyph = GLYPH_BY_ID.get(item.glyphId);
    return {
      kind: 'glyph',
      glyphId: item.glyphId,
      keyIndex: item.keyIndex,
      ring: item.ring,
      name: glyph?.name ?? `Glyph ${item.glyphId}`,
    };
  }

  public setGlyphKeyPressed(glyphId: number, pressed: boolean): void {
    const key = this.keyByGlyphId.get(glyphId);
    if (!key) return;
    key.pressed = pressed;
  }

  public triggerDomePress(): void {
    this.dome.pressAnim = 1.0;
  }

  public setDomeState(active: boolean, readyPreGlow = 0): void {
    this.dome.active = active;
    this.dome.readyPreGlow = readyPreGlow;
  }

  public resetAllKeys(): void {
    for (const key of this.keys) {
      key.pressed = false;
    }
    this.dome.active = false;
    this.dome.readyPreGlow = 0;
  }

  public update(dt: number, elapsed: number): void {
    const rate = Math.min(1, dt * 14);
    let litKeysCount = 0;

    for (const key of this.keys) {
      if (key.pressed) litKeysCount++;
      const targetPress = key.pressed ? 1.0 : key.hovered ? 0.25 : 0.0;
      const targetGlow = key.pressed ? 1.0 : key.hovered ? 0.36 : 0.0;

      key.pressAnim = THREE.MathUtils.lerp(key.pressAnim, targetPress, rate);
      key.glowAnim = THREE.MathUtils.lerp(key.glowAnim, targetGlow, rate);

      key.mesh.position.y = key.baseY - key.pressAnim * 0.0055;
      key.material.emissiveIntensity = 0.36 + key.glowAnim * 2.25;
    }

    // Dome depression springs back smoothly
    this.dome.pressAnim = Math.max(0, this.dome.pressAnim - dt * 4.5);
    const domeDip = this.dome.pressAnim * 0.011 + (this.dome.hovered ? 0.002 : 0);
    this.dome.mesh.position.y = this.dome.baseY - domeDip;
    this.dome.coreMesh.position.y = this.dome.baseY - domeDip;

    const pulse = this.dome.active
      ? 1.0 + Math.sin(elapsed * 4.6) * 0.18
      : this.dome.readyPreGlow > 0
        ? 1.0 + Math.sin(elapsed * 3.0) * 0.12
        : 1.0;

    const domeEnergy = this.dome.active
      ? 2.6 * pulse
      : this.dome.readyPreGlow > 0
        ? (0.85 + this.dome.readyPreGlow * 0.75) * pulse
        : this.dome.hovered
          ? 0.95
          : 0.38;

    this.dome.material.emissiveIntensity = THREE.MathUtils.lerp(
      this.dome.material.emissiveIntensity,
      domeEnergy * 0.75,
      rate,
    );
    this.dome.coreMaterial.emissiveIntensity = THREE.MathUtils.lerp(
      this.dome.coreMaterial.emissiveIntensity,
      domeEnergy * 1.15,
      rate,
    );

    this.domeLight.intensity = 0.35 + litKeysCount * 0.2 + domeEnergy * 0.95;
  }
}
