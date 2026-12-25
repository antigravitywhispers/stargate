import * as THREE from 'three';
import type { ProceduralTextureSet } from '../textures';
import type {
  CameraPreset,
  EnvironmentCameraBounds,
  EnvironmentPlacement,
  SceneEnvironment,
} from './types';
import { disposeEnvironmentRoot } from './utils';

/**
 * Stargate Command (SGC) Bunker Environment — Level 28, Cheyenne Mountain Complex.
 * Features the iconic reinforced brutalist concrete gateroom, steel embarkation ramp with
 * safety rails, rear blast doors with yellow-black hazard chevrons, overhead steel I-beam
 * trusses, elevated angled ballistic-glass Control Room observation booth with illuminated
 * dialing consoles, and pulsing amber/red wormhole-active warning beacons.
 */
export class SgcBunkerEnvironment implements SceneEnvironment {
  public readonly id = 'sgc-bunker';
  public readonly name = 'SGC Bunker';
  public readonly description = 'Cheyenne Mountain Level 28 Stargate Command Gateroom & Control Room.';

  public readonly placement: EnvironmentPlacement = {
    gatePosition: [0, 0, 0],
    gateRotationY: 0,
    dhdPosition: [0.0, 0, 7.65],
    dhdRotationY: 0,
  };

  // Keep camera strictly inside the concrete bunker walls & ceiling
  public readonly cameraBounds: EnvironmentCameraBounds = {
    maxRadius: 18,
    maxY: 10.6,
    minX: -10.8,
    maxX: 10.8,
    minZ: -4.2,
    maxZ: 13.4,
  };

  public readonly cameraPresets: readonly CameraPreset[] = [
    {
      id: 'dhd',
      label: '1 · DHD',
      position: [0.0, 2.42, 11.15],
      target: [0.0, 1.82, 4.0],
    },
    {
      id: 'front',
      label: '2 · Front',
      position: [-3.8, 3.25, 12.6],
      target: [0.0, 2.95, 0.8],
    },
    {
      id: 'side',
      label: '3 · Vortex Side',
      position: [8.4, 3.1, 4.9],
      target: [0.0, 2.95, 1.4],
    },
    {
      id: 'chevron',
      label: '4 · Chevron 7',
      position: [0.0, 6.15, 3.85],
      target: [0.0, 5.95, 0.0],
    },
    {
      id: 'aerial',
      label: '5 · Control Room',
      position: [5.4, 6.8, 11.9],
      target: [0.0, 3.0, 0.4],
    },
  ];

  private readonly root = new THREE.Group();
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly beaconLights: THREE.PointLight[] = [];
  private readonly beaconBulbs: THREE.MeshStandardMaterial[] = [];
  private prevFog: THREE.Fog | THREE.FogExp2 | null = null;
  private prevBg: THREE.Color | THREE.Texture | null = null;

  public sampleGroundHeight(_x: number, _z: number): number {
    return 0;
  }

  public mount(scene: THREE.Scene, textures: ProceduralTextureSet): void {
    this.root.name = 'SgcBunkerEnvironment';
    this.prevFog = scene.fog;
    this.prevBg = scene.background;

    scene.background = new THREE.Color(0x10151d);
    scene.fog = new THREE.FogExp2(0x131922, 0.011);

    this.buildLighting();
    this.buildConcreteChamber(textures);
    this.buildEmbarkationRamp(textures);
    this.buildControlRoomObservationDeck();
    this.buildCeilingTrussesAndFixtures();
    this.buildWarningBeacons();

    scene.add(this.root);
  }

  private createHazardStripeTexture(): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 64;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#d9a422';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#181a1e';
    for (let x = -64; x < 320; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 64);
      ctx.lineTo(x + 24, 64);
      ctx.lineTo(x + 48, 0);
      ctx.lineTo(x + 24, 0);
      ctx.closePath();
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.ownedTextures.push(tex);
    return tex;
  }

  private createControlScreenTexture(): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;

    ctx.fillStyle = '#071520';
    ctx.fillRect(0, 0, 512, 256);

    // Schematic dialing ring display on left monitor
    ctx.strokeStyle = '#38d8ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(128, 128, 72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ff9830';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(128, 128, 52, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 - Math.PI / 2;
      ctx.fillStyle = '#ff8c24';
      ctx.fillRect(128 + Math.cos(a) * 76 - 5, 128 + Math.sin(a) * 76 - 5, 10, 10);
    }

    // Telemetry bars & chevron status readouts on right
    ctx.fillStyle = '#42e09b';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('SGC DIALING COMPUTER', 238, 48);
    ctx.fillStyle = '#7ad4ff';
    ctx.font = '15px monospace';
    ctx.fillText('IRIS: OPEN   POWER: NOMINAL', 238, 78);

    for (let row = 0; row < 6; row++) {
      const y = 104 + row * 22;
      ctx.fillStyle = 'rgba(56, 216, 255, 0.22)';
      ctx.fillRect(238, y, 236, 12);
      ctx.fillStyle = row === 5 ? '#ff9428' : '#35d6ff';
      ctx.fillRect(238, y, 80 + ((row * 47) % 148), 12);
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.ownedTextures.push(tex);
    return tex;
  }

  private buildLighting(): void {
    // Cool steel-grey industrial bunker ambient fill
    const hemi = new THREE.HemisphereLight(0xbcd2eb, 0x3b4450, 1.05);
    this.root.add(hemi);

    // Primary overhead gateroom halogen bank casting crisp shadows across gate & ramp
    const keyLight = new THREE.DirectionalLight(0xeef6ff, 2.25);
    keyLight.position.set(-4, 11.2, 8.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 36;
    const d = 14;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    this.root.add(keyLight);

    // Industrial side floodlights highlighting the Stargate metallic naquadah ring
    const spotLeft = new THREE.PointLight(0xd4e8ff, 14, 24, 1.5);
    spotLeft.position.set(-8.5, 8.4, 4.5);
    this.root.add(spotLeft);

    const spotRight = new THREE.PointLight(0xd4e8ff, 14, 24, 1.5);
    spotRight.position.set(8.5, 8.4, 4.5);
    this.root.add(spotRight);

    // Subtle warm-amber work light over the DHD / ramp foot
    const dhdSpot = new THREE.PointLight(0xffe1b8, 9, 16, 1.6);
    dhdSpot.position.set(0, 6.2, 8.2);
    this.root.add(dhdSpot);
  }

  private buildConcreteChamber(textures: ProceduralTextureSet): void {
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x5c646d,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.04,
      roughness: 0.88,
      metalness: 0.08,
    });

    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x2c343e,
      map: textures.naquadahMap,
      roughness: 0.52,
      metalness: 0.72,
    });

    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x474f59,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.025,
      roughness: 0.72,
      metalness: 0.22,
    });

    const hazardTex = this.createHazardStripeTexture();
    const hazardMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      roughness: 0.65,
      metalness: 0.15,
    });

    // Main bunker floor (24m wide x 22m deep)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(24, 0.4, 22), floorMat);
    floor.position.set(0, -0.2, 4.5);
    floor.receiveShadow = true;
    this.root.add(floor);

    // Ceiling slab
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(24, 0.5, 22), concreteMat);
    ceiling.position.set(0, 11.8, 4.5);
    this.root.add(ceiling);

    // Rear concrete blast wall (z = -5.6) + Front wall behind Control Room (z = +15.0)
    const rearWall = new THREE.Mesh(new THREE.BoxGeometry(24, 12.2, 0.8), concreteMat);
    rearWall.position.set(0, 5.9, -5.6);
    rearWall.receiveShadow = true;
    this.root.add(rearWall);

    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(24, 12.2, 0.8), concreteMat);
    frontWall.position.set(0, 5.9, 15.0);
    frontWall.receiveShadow = true;
    this.root.add(frontWall);

    // Left & Right concrete bunker walls (x = ±12.0)
    for (const side of [-1, 1]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.8, 12.2, 22), concreteMat);
      sideWall.position.set(side * 12.0, 5.9, 4.5);
      sideWall.receiveShadow = true;
      this.root.add(sideWall);

      // Heavy brutalist concrete structural pilasters along each side wall
      for (const z of [-3.2, 0.6, 4.6, 8.6, 12.4]) {
        const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.9, 11.8, 0.95), concreteMat);
        pilaster.position.set(side * 11.35, 5.9, z);
        pilaster.castShadow = true;
        pilaster.receiveShadow = true;
        this.root.add(pilaster);
      }

      // Steel wall wainscoting & conduit rail
      const wainscot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 20.6), darkSteelMat);
      wainscot.position.set(side * 11.55, 1.1, 4.5);
      this.root.add(wainscot);
    }

    // Iconic massive reinforced steel blast door frame directly behind the Stargate
    const blastFrame = new THREE.Mesh(new THREE.BoxGeometry(9.4, 8.8, 0.45), darkSteelMat);
    blastFrame.position.set(0, 4.4, -5.05);
    blastFrame.receiveShadow = true;
    this.root.add(blastFrame);

    // Recessed armored blast door panels with vertical seam & cross-ribs
    const doorPanelMat = new THREE.MeshStandardMaterial({
      color: 0x3b444f,
      roughness: 0.48,
      metalness: 0.78,
    });
    for (const side of [-1, 1]) {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(4.15, 7.8, 0.25), doorPanelMat);
      leaf.position.set(side * 2.15, 4.0, -4.82);
      leaf.receiveShadow = true;
      this.root.add(leaf);
    }
    for (const y of [1.8, 4.0, 6.2]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.28, 0.36), darkSteelMat);
      rib.position.set(0, y, -4.72);
      this.root.add(rib);
    }

    // Industrial yellow-and-black hazard striping along floor safety zone & rear blast threshold
    const rearHazard = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.03, 0.42), hazardMat);
    rearHazard.position.set(0, 0.015, -4.2);
    this.root.add(rearHazard);

    for (const side of [-1, 1]) {
      const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 11.5), hazardMat);
      sideStripe.position.set(side * 4.4, 0.014, 2.4);
      this.root.add(sideStripe);
    }
  }

  /**
   * Builds the authentic SGC steel gate-mounting clamp housing (replacing the off-world stone
   * pedestal) plus the iconic grated steel embarkation ramp running cleanly into the aperture.
   */
  private buildEmbarkationRamp(textures: ProceduralTextureSet): void {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x525d6b,
      map: textures.naquadahMap,
      roughness: 0.46,
      metalness: 0.76,
    });
    const darkClampMat = new THREE.MeshStandardMaterial({
      color: 0x2c343f,
      map: textures.naquadahMap,
      roughness: 0.52,
      metalness: 0.74,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x7b8899,
      roughness: 0.36,
      metalness: 0.84,
    });

    // Heavy SGC steel floor mounting cradle gripping the lower Stargate arc & concealing Chevrons 8-9
    const clampBase = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.74, 1.55), darkClampMat);
    clampBase.position.set(0, 0.37, 0);
    clampBase.castShadow = true;
    clampBase.receiveShadow = true;
    this.root.add(clampBase);

    for (const side of [-1, 1]) {
      const clampArm = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.12, 1.62), darkClampMat);
      clampArm.position.set(side * 2.78, 0.56, 0);
      clampArm.rotation.z = side * -0.18;
      clampArm.castShadow = true;
      clampArm.receiveShadow = true;
      this.root.add(clampArm);

      const clampBracket = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 1.72), railMat);
      clampBracket.position.set(side * 2.55, 0.96, 0);
      this.root.add(clampBracket);
    }

    // Steel landing threshold deck flush at the bottom inner lip of the Stargate
    const threshold = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.16, 1.75), steelMat);
    threshold.position.set(0, 0.62, 0.12);
    threshold.castShadow = true;
    threshold.receiveShadow = true;
    this.root.add(threshold);

    // Grated steel embarkation ramp sloping smoothly from floor (z = 5.65, y = 0.04) up to threshold (z = 0.95, y = 0.64)
    const rampLen = 4.78;
    const rampAngle = 0.126;
    const rampDeck = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.14, rampLen), steelMat);
    rampDeck.position.set(0, 0.34, 3.3);
    rampDeck.rotation.x = rampAngle;
    rampDeck.castShadow = true;
    rampDeck.receiveShadow = true;
    this.root.add(rampDeck);

    // Solid under-ramp support gussets so the ramp looks engineered to carry MALPs and SG teams
    for (const side of [-1, 1]) {
      const support = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 2.2), darkClampMat);
      support.position.set(side * 1.1, 0.21, 1.9);
      this.root.add(support);

      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, rampLen), railMat);
      curb.position.set(side * 1.32, 0.42, 3.3);
      curb.rotation.x = rampAngle;
      curb.castShadow = true;
      this.root.add(curb);

      // Handrail stanchions & top rail bar
      for (let i = 0; i < 4; i++) {
        const z = 1.25 + i * 1.32;
        const deckY = 0.62 - (z - 0.95) * Math.tan(rampAngle);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.9, 8), railMat);
        post.position.set(side * 1.32, deckY + 0.45, z);
        this.root.add(post);
      }
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, rampLen * 0.94), railMat);
      topRail.position.set(side * 1.32, 1.24, 3.3);
      topRail.rotation.x = rampAngle;
      this.root.add(topRail);
    }
  }

  /**
   * Builds the elevated angled SGC Control Room observation booth overlooking the gateroom
   * from the front wall (z = 13.6..14.6), complete with illuminated dialing screens behind glass!
   */
  private buildControlRoomObservationDeck(): void {
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x262d36,
      roughness: 0.5,
      metalness: 0.78,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x525a63,
      roughness: 0.88,
      metalness: 0.1,
    });

    // Elevated concrete bunker apron supporting the observation booth
    const apron = new THREE.Mesh(new THREE.BoxGeometry(15.0, 3.4, 1.8), concreteMat);
    apron.position.set(0, 1.7, 14.1);
    apron.receiveShadow = true;
    this.root.add(apron);

    // Upper header fascia above observation glass
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(15.0, 4.4, 1.8), concreteMat);
    fascia.position.set(0, 9.4, 14.1);
    this.root.add(fascia);

    // Steel window mullions & angled ballistic glass panes
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x7cb8d8,
      roughness: 0.08,
      metalness: 0.1,
      transmission: 0.45,
      transparent: true,
      opacity: 0.42,
    });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(12.2, 3.4, 0.12), glassMat);
    glass.position.set(0, 5.25, 13.45);
    glass.rotation.x = 0.16;
    this.root.add(glass);

    for (const x of [-6.1, -2.1, 2.1, 6.1]) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.6, 0.34), frameMat);
      mullion.position.set(x, 5.25, 13.48);
      mullion.rotation.x = 0.16;
      this.root.add(mullion);
    }

    // Glowing SGC Dialing Computer telemetry displays inside the Control Room
    const screenTex = this.createControlScreenTexture();
    const screenMat = new THREE.MeshStandardMaterial({
      map: screenTex,
      emissive: new THREE.Color(0x6ad6ff),
      emissiveMap: screenTex,
      emissiveIntensity: 1.35,
      roughness: 0.25,
    });

    for (const x of [-3.6, 0, 3.6]) {
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), screenMat);
      screen.position.set(x, 4.9, 14.42);
      screen.rotation.y = Math.PI;
      this.root.add(screen);
    }
  }

  private buildCeilingTrussesAndFixtures(): void {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x283039,
      roughness: 0.48,
      metalness: 0.8,
    });
    const lightStripMat = new THREE.MeshStandardMaterial({
      color: 0xf4fbff,
      emissive: new THREE.Color(0xd9eeff),
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });

    // Overhead steel ceiling I-beams spanning left-to-right
    for (const z of [-2.8, 0.8, 4.4, 8.0, 11.6]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(23.6, 0.55, 0.42), steelMat);
      beam.position.set(0, 11.2, z);
      this.root.add(beam);

      // Suspended halogen light banks flanking the center aisle
      for (const x of [-5.2, 5.2]) {
        const housing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.18, 0.52), steelMat);
        housing.position.set(x, 10.82, z);
        this.root.add(housing);

        const bulb = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.08, 0.34), lightStripMat);
        bulb.position.set(x, 10.72, z);
        this.root.add(bulb);
      }
    }

    // Side elevated industrial steel catwalks along left & right walls
    for (const side of [-1, 1]) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.16, 18.0), steelMat);
      deck.position.set(side * 10.2, 6.2, 4.2);
      this.root.add(deck);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 18.0), steelMat);
      rail.position.set(side * 9.35, 7.15, 4.2);
      this.root.add(rail);
    }
  }

  private buildWarningBeacons(): void {
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x20262d,
      roughness: 0.45,
      metalness: 0.8,
    });

    const spots: Array<[number, number, number]> = [
      [-10.85, 4.4, 0.6],
      [10.85, 4.4, 0.6],
      [-10.85, 4.4, 8.6],
      [10.85, 4.4, 8.6],
    ];

    for (const [x, y, z] of spots) {
      const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.24, 10), housingMat);
      mount.position.set(x, y, z);
      this.root.add(mount);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xff6e1a,
        emissive: new THREE.Color(0xff4e00),
        emissiveIntensity: 0.7,
        roughness: 0.25,
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), bulbMat);
      bulb.position.set(x, y + 0.18, z);
      this.root.add(bulb);
      this.beaconBulbs.push(bulbMat);

      const light = new THREE.PointLight(0xff5a14, 0.8, 12, 1.8);
      light.position.set(x - Math.sign(x) * 0.4, y + 0.2, z);
      this.root.add(light);
      this.beaconLights.push(light);
    }
  }

  public update(_dt: number, elapsed: number, gateEnergy: number): void {
    // Pulse the SGC chevron/wormhole alarm beacons dramatically when the Stargate activates!
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.2);
    const alarmBoost = gateEnergy * (1.8 + pulse * 2.4);
    for (let i = 0; i < this.beaconBulbs.length; i++) {
      this.beaconBulbs[i].emissiveIntensity = 0.6 + alarmBoost;
      this.beaconLights[i].intensity = 0.6 + alarmBoost * 1.4;
    }
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
    disposeEnvironmentRoot(this.root, this.ownedTextures);
    this.ownedTextures.length = 0;
    this.beaconLights.length = 0;
    this.beaconBulbs.length = 0;
    scene.fog = this.prevFog;
    scene.background = this.prevBg;
  }
}
