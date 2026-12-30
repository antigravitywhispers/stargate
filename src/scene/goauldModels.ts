import * as THREE from 'three';

/**
 * Articulated Goa'uld Symbiote rig modeled on SG-1 references (symbiote_rearing.jpg & symbiote_held.jpg):
 * - Glossy wet-skin mottled dark olive/charcoal segmented serpentine body
 * - Flared webbed plum-and-olive dorsal cobra neck fin with curved spines + lateral cheek fins
 * - Glowing ruby-red beady eyes & hinged split fang-tipped pincer mandibles
 */
export interface GoauldSymbioteRig {
  root: THREE.Group;
  segments: THREE.Group[];
  baseSegmentPitch: number[];
  upperJaw: THREE.Group;
  lowerJaw: THREE.Group;
  dorsalFin: THREE.Group;
  cheekFins: THREE.Object3D[];
  eyeMaterials: THREE.MeshStandardMaterial[];
}

export interface SerpentGuardRig {
  root: THREE.Group;
  legs: THREE.Object3D[];
  head: THREE.Object3D;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  eyeMaterials: THREE.MeshStandardMaterial[];
  staffGlowMat: THREE.MeshStandardMaterial;
}

/**
 * Computes lateral & rear formation offset for a flanking Serpent Guard Jaffa (-1 = left, +1 = right)
 * so both guards emerge cleanly inside the Stargate ring aperture & SGC ramp width before fanning
 * out into a classic SG-1 honor-guard V-formation beside Goa'uld Santa.
 */
export function computeSerpentGuardFormationOffset(
  u: number,
  side: -1 | 1,
  isBunker: boolean,
): { lateral: number; back: number } {
  const fan = THREE.MathUtils.smoothstep(u, 0.11, 0.23);
  const tightLat = 0.58;
  const wideLat = isBunker ? 0.94 : 1.16;
  const lateral = side * THREE.MathUtils.lerp(tightLat, wideLat, fan);
  const back = THREE.MathUtils.lerp(-0.46, -0.52, fan);
  return { lateral, back };
}

/**
 * Builds the articulated mature Goa'uld Symbiote that pops out of Goa'uld Santa's present box,
 * rears up with flared neck crest, wiggles sinuously, snaps its split mandibles, and retreats back in.
 */
export function buildGoauldSymbioteRig(): GoauldSymbioteRig {
  const root = new THREE.Group();
  root.name = 'GoauldSymbiote';

  const bodySkinMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d44,
    roughness: 0.16,
    metalness: 0.18,
  });
  const ribRingMat = new THREE.MeshStandardMaterial({
    color: 0x26342e,
    roughness: 0.20,
    metalness: 0.16,
  });
  const bellyMat = new THREE.MeshStandardMaterial({
    color: 0x5c6858,
    roughness: 0.22,
    metalness: 0.12,
  });
  const finWebMat = new THREE.MeshStandardMaterial({
    color: 0x62425c,
    roughness: 0.24,
    metalness: 0.14,
    side: THREE.DoubleSide,
  });
  const finSpineMat = new THREE.MeshStandardMaterial({
    color: 0x3f5446,
    roughness: 0.22,
    metalness: 0.18,
  });
  const fangMat = new THREE.MeshStandardMaterial({
    color: 0xeee4cc,
    roughness: 0.24,
    metalness: 0.1,
  });

  // Build 6 chained serpentine segments rising vertically and arching menacingly forward (+Z)
  const segSpecs: Array<{ len: number; rBot: number; rTop: number; pitch: number }> = [
    { len: 0.085, rBot: 0.044, rTop: 0.042, pitch: -0.06 },
    { len: 0.085, rBot: 0.042, rTop: 0.040, pitch: -0.10 },
    { len: 0.085, rBot: 0.040, rTop: 0.038, pitch: 0.12 },
    { len: 0.082, rBot: 0.038, rTop: 0.035, pitch: 0.36 }, // arched cobra neck (carries webbed dorsal crest!)
    { len: 0.075, rBot: 0.035, rTop: 0.032, pitch: 0.44 }, // upper neck curving forward
    { len: 0.065, rBot: 0.032, rTop: 0.026, pitch: 0.32 }, // predatory head segment
  ];

  const segments: THREE.Group[] = [];
  const baseSegmentPitch: number[] = [];
  let parent: THREE.Object3D = root;

  for (let i = 0; i < segSpecs.length; i++) {
    const spec = segSpecs[i];
    const seg = new THREE.Group();
    if (i > 0) {
      seg.position.set(0, segSpecs[i - 1].len * 0.92, 0);
    }
    seg.rotation.x = spec.pitch;
    parent.add(seg);
    segments.push(seg);
    baseSegmentPitch.push(spec.pitch);

    // Core wet-skin body segment
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(spec.rTop, spec.rBot, spec.len, 14),
      bodySkinMat,
    );
    core.position.y = spec.len * 0.5;
    seg.add(core);

    // Subtle paler ventral strip down the front
    const ventral = new THREE.Mesh(
      new THREE.CylinderGeometry(spec.rTop * 0.72, spec.rBot * 0.72, spec.len * 0.96, 10),
      bellyMat,
    );
    ventral.position.set(0, spec.len * 0.5, spec.rBot * 0.34);
    seg.add(ventral);

    // 2 sculpted annulated rib rings per segment (iconic ribbed eel-parasite silhouette!)
    for (const frac of [0.28, 0.72]) {
      const rMid = THREE.MathUtils.lerp(spec.rBot, spec.rTop, frac);
      const rib = new THREE.Mesh(new THREE.TorusGeometry(rMid * 0.98, 0.0085, 8, 16), ribRingMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = spec.len * frac;
      seg.add(rib);
    }

    parent = seg;
  }

  // Dramatic webbed dorsal neck fin crest behind the arched neck (matches symbiote_rearing.jpg!)
  const dorsalFin = new THREE.Group();
  dorsalFin.position.set(0, 0.03, -0.028);
  segments[3].add(dorsalFin);

  const finShape = new THREE.Shape();
  finShape.moveTo(0, -0.045);
  finShape.quadraticCurveTo(-0.075, -0.02, -0.105, 0.045);
  finShape.lineTo(-0.125, 0.135);
  finShape.quadraticCurveTo(-0.06, 0.165, -0.015, 0.12);
  finShape.lineTo(0, 0.075);
  finShape.closePath();

  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  finGeo.translate(0, 0, -0.004);
  // Rotate so the fin plane extends backward along -Z and upward along +Y
  const dorsalBlade = new THREE.Mesh(finGeo, finWebMat);
  dorsalBlade.rotation.y = Math.PI / 2;
  dorsalFin.add(dorsalBlade);

  // 4 curved olive fin spines bracing the dorsal web
  for (let s = 0; s < 4; s++) {
    const a = -0.25 + s * 0.42;
    const spine = new THREE.Mesh(new THREE.ConeGeometry(0.007, 0.135, 8), finSpineMat);
    spine.position.set(0, 0.01 + s * 0.026, -0.055);
    spine.rotation.x = -Math.PI * 0.55 + a * 0.55;
    dorsalFin.add(spine);
  }

  // Paired lateral cobra-like cheek/neck fins flaring outward on segment 4
  const cheekFins: THREE.Object3D[] = [];
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(0, -0.025);
  cheekShape.quadraticCurveTo(0.055, -0.01, 0.088, 0.032);
  cheekShape.quadraticCurveTo(0.045, 0.055, 0, 0.038);
  cheekShape.closePath();
  const cheekGeo = new THREE.ShapeGeometry(cheekShape);
  for (const sx of [-1, 1]) {
    const cf = new THREE.Mesh(cheekGeo, finWebMat);
    cf.position.set(sx * 0.026, 0.038, -0.004);
    cf.scale.x = sx;
    cf.rotation.y = -sx * 0.42;
    segments[4].add(cf);
    cheekFins.push(cf);
  }

  // Predatory Head: glowing ruby-red eyes + hinged split snapping pincer mandibles!
  const headSeg = segments[5];
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 12), bodySkinMat);
  skull.scale.set(0.95, 1.12, 1.15);
  skull.position.set(0, 0.055, 0.012);
  headSeg.add(skull);

  const eyeMaterials: THREE.MeshStandardMaterial[] = [];
  for (const sx of [-1, 1]) {
    const eMat = new THREE.MeshStandardMaterial({
      color: 0xff2818,
      emissive: new THREE.Color(0xff2010),
      emissiveIntensity: 2.0,
      roughness: 0.1,
    });
    eyeMaterials.push(eMat);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 10, 8), eMat);
    eye.position.set(sx * 0.028, 0.068, 0.024);
    headSeg.add(eye);
  }

  // Hinged Upper & Lower Split Mandible Jaws (snap open wide like symbiote_rearing.jpg!)
  const upperJaw = new THREE.Group();
  upperJaw.position.set(0, 0.072, 0.032);
  headSeg.add(upperJaw);

  const upperBeak = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.095, 10), ribRingMat);
  upperBeak.scale.set(0.88, 1.0, 0.56);
  upperBeak.rotation.x = Math.PI / 2 - 0.18;
  upperBeak.position.set(0, 0.014, 0.044);
  upperJaw.add(upperBeak);

  for (const sx of [-1, 1]) {
    const fang = new THREE.Mesh(new THREE.ConeGeometry(0.0045, 0.024, 6), fangMat);
    fang.position.set(sx * 0.012, 0.004, 0.065);
    fang.rotation.x = Math.PI + 0.25;
    upperJaw.add(fang);
  }

  const lowerJaw = new THREE.Group();
  lowerJaw.position.set(0, 0.052, 0.030);
  headSeg.add(lowerJaw);

  const lowerBeak = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.090, 10), ribRingMat);
  lowerBeak.scale.set(0.84, 1.0, 0.54);
  lowerBeak.rotation.x = Math.PI / 2 + 0.20;
  lowerBeak.position.set(0, -0.012, 0.042);
  lowerJaw.add(lowerBeak);

  for (const sx of [-1, 1]) {
    const fang = new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.020, 6), fangMat);
    fang.position.set(sx * 0.011, -0.004, 0.060);
    fang.rotation.x = -0.25;
    lowerJaw.add(fang);
  }

  root.visible = false;

  return {
    root,
    segments,
    baseSegmentPitch,
    upperJaw,
    lowerJaw,
    dorsalFin,
    cheekFins,
    eyeMaterials,
  };
}

/**
 * Animates the hinged present lid popping open, the Goa'uld symbiote rearing out & wiggling
 * sinuously while snapping its jaws for ~1.2s, and slithering back inside as the lid closes.
 */
export function animateGoauldSymbioteInPresent(
  sym: GoauldSymbioteRig,
  lidPivot: THREE.Group,
  symT: number,
  elapsed: number,
): void {
  if (symT <= 0.001 || symT >= 0.999) {
    lidPivot.rotation.set(0, 0, 0);
    sym.root.visible = false;
    return;
  }

  // Present lid swings cleanly wide open past vertical to the side so Goa'uld Santa's glowing eyes & symbiote are 100% clear!
  const lidOpen =
    THREE.MathUtils.smoothstep(symT, 0.0, 0.13) *
    (1.0 - THREE.MathUtils.smoothstep(symT, 0.87, 1.0));
  lidPivot.rotation.z = lidOpen * 2.12;

  // Symbiote rears straight up out of the open box, wiggles ~1.5s, then drops cleanly back inside
  const emerge =
    THREE.MathUtils.smoothstep(symT, 0.07, 0.21) *
    (1.0 - THREE.MathUtils.smoothstep(symT, 0.78, 0.91));

  sym.root.visible = emerge > 0.015;
  if (!sym.root.visible) return;

  sym.root.position.set(0, THREE.MathUtils.lerp(-0.14, 0.14, emerge), 0.01);
  sym.root.scale.setScalar(0.38 + emerge * 0.68);
  sym.root.rotation.y = Math.sin(elapsed * 5.8) * 0.28 * emerge;

  for (let i = 0; i < sym.segments.length; i++) {
    const seg = sym.segments[i];
    const phase = elapsed * 11.5 - i * 0.78;
    const amp = (0.12 + i * 0.036) * emerge;
    seg.rotation.z = Math.sin(phase) * amp;
    seg.rotation.x = sym.baseSegmentPitch[i] + Math.cos(elapsed * 7.8 - i * 0.55) * 0.08 * emerge;
    seg.rotation.y = Math.sin(elapsed * 6.4 - i * 0.45) * 0.14 * emerge;
  }

  // Flare webbed dorsal crest & lateral cheek fins while rearing
  const finFlare = 0.85 + 0.24 * Math.sin(elapsed * 14.0);
  sym.dorsalFin.scale.set(1.0, finFlare, finFlare);
  for (let i = 0; i < sym.cheekFins.length; i++) {
    const sx = i === 0 ? -1 : 1;
    sym.cheekFins[i].rotation.y = -sx * (0.28 + 0.32 * (0.5 + 0.5 * Math.sin(elapsed * 13.0)));
  }

  // Menacing split mandible snapping!
  const snap = 0.16 + 0.48 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * 15.5), 1.4);
  sym.upperJaw.rotation.x = -snap;
  sym.lowerJaw.rotation.x = snap;

  // Pulsing ruby-red Goa'uld symbiote eyes
  const eyeGlow = (1.6 + 1.4 * (0.5 + 0.5 * Math.sin(elapsed * 12.0))) * emerge;
  for (const em of sym.eyeMaterials) {
    em.emissiveIntensity = eyeGlow;
  }
}

/**
 * Builds an Apophis Serpent Guard Jaffa warrior modeled on SG-1 references:
 * - Iconic weathered gunmetal/pewter hooded cobra helmet with 6 stepped overlapping side hood plates,
 *   antique gold trim lines, forward-projecting serpent snout, 3-tier armored throat plate, and glowing ruby-red eyes
 * - Fan-shaped armored chest gorget, layered shoulder pauldrons, segmented scale breastplate, chainmail sleeves & front tabard
 * - Full-length (~2.15m) bronze/gunmetal Ma'Tok Staff Weapon with split almond emitter head & violet-inlaid club pommel
 */
export function buildSerpentGuardJaffaRig(): SerpentGuardRig {
  const root = new THREE.Group();
  root.name = 'SerpentGuardJaffa';

  const pewterMat = new THREE.MeshStandardMaterial({
    color: 0x484e58,
    roughness: 0.35,
    metalness: 0.80,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x2c3038,
    roughness: 0.42,
    metalness: 0.74,
  });
  const chainmailMat = new THREE.MeshStandardMaterial({
    color: 0x454a52,
    roughness: 0.56,
    metalness: 0.64,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c22,
    roughness: 0.74,
    metalness: 0.16,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xdcb24a,
    roughness: 0.25,
    metalness: 0.88,
  });
  const gloveSkinMat = new THREE.MeshStandardMaterial({
    color: 0x2a2420,
    roughness: 0.66,
    metalness: 0.12,
  });
  const staffShaftMat = new THREE.MeshStandardMaterial({
    color: 0x624d3b,
    roughness: 0.38,
    metalness: 0.70,
  });
  const staffHeadMat = new THREE.MeshStandardMaterial({
    color: 0x4b423a,
    roughness: 0.34,
    metalness: 0.76,
  });
  const staffGemMat = new THREE.MeshStandardMaterial({
    color: 0x5c46c4,
    emissive: new THREE.Color(0x3a2896),
    emissiveIntensity: 0.65,
    roughness: 0.18,
    metalness: 0.25,
  });
  const staffGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffb848,
    emissive: new THREE.Color(0xff8c18),
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  // --- 1. ARTICULATED LEGS WITH ARMORED SHIN GREAVES & BOOTS ---
  const legs: THREE.Object3D[] = [];
  for (const sx of [-1, 1]) {
    const legPivot = new THREE.Group();
    legPivot.position.set(sx * 0.145, 0.78, 0);
    root.add(legPivot);

    // Chainmail thigh
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.26, 8, 14), chainmailMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    legPivot.add(thigh);

    // Sculpted metallic knee guard
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.086, 12, 10), darkSteelMat);
    knee.scale.set(0.95, 1.15, 0.85);
    knee.position.set(0, -0.35, 0.042);
    legPivot.add(knee);

    // Armored shin greave
    const greave = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.068, 0.34, 14), darkSteelMat);
    greave.position.set(0, -0.53, 0.008);
    greave.castShadow = true;
    legPivot.add(greave);

    const greaveTrim = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.26, 0.02), goldTrimMat);
    greaveTrim.position.set(0, -0.52, 0.075);
    legPivot.add(greaveTrim);

    // Armored combat boot
    const boot = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), leatherMat);
    boot.scale.set(0.95, 0.68, 1.52);
    boot.position.set(0, -0.72, 0.055);
    boot.castShadow = true;
    legPivot.add(boot);

    legs.push(legPivot);
  }

  // --- 2. KILT / TASSETS, ORNATE V-BELT & CHAINMAIL FRONT TABARD ---
  const hipSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.30, 18), leatherMat);
  hipSkirt.position.set(0, 0.78, 0);
  hipSkirt.castShadow = true;
  root.add(hipSkirt);

  // Hanging woven pewter chainmail front tabard (distinctive in serpent_guard_fullbody.jpg!)
  const tabard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.44, 0.032), chainmailMat);
  tabard.position.set(0, 0.65, 0.235);
  tabard.rotation.x = -0.04;
  tabard.castShadow = true;
  root.add(tabard);

  // Ornate armored belt + silver/gold V-chevron center buckle
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.262, 0.11, 20), pewterMat);
  belt.position.set(0, 0.92, 0);
  root.add(belt);
  const beltChev = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.12, 4), goldTrimMat);
  beltChev.rotation.set(Math.PI, Math.PI / 4, 0);
  beltChev.scale.set(1.15, 0.85, 0.35);
  beltChev.position.set(0, 0.91, 0.252);
  root.add(beltChev);

  // --- 3. ARMORED SCALE BREASTPLATE, FAN GORGET & SHOULDER PAULDRONS ---
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.23, 0.56, 20), darkSteelMat);
  torso.position.set(0, 1.22, 0);
  torso.castShadow = true;
  root.add(torso);

  // 6 overlapping reptilian belly-scale armor ribs down the front chest
  for (let r = 0; r < 6; r++) {
    const rib = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18 - r * 0.008, 0.19 - r * 0.008, 0.055, 12, 1, false, -0.95, 1.9),
      pewterMat,
    );
    rib.position.set(0, 1.38 - r * 0.072, 0.08);
    root.add(rib);
  }

  // Broad iconic fan-shaped Jaffa chest gorget/collar with radial gold ribs!
  const gorget = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.345, 0.165, 22), pewterMat);
  gorget.position.set(0, 1.49, 0.01);
  gorget.castShadow = true;
  root.add(gorget);

  for (let k = -4; k <= 4; k++) {
    const a = k * 0.24;
    const gRib = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.17, 0.015), goldTrimMat);
    gRib.position.set(Math.sin(a) * 0.265, 1.485, Math.cos(a) * 0.265);
    gRib.rotation.y = a;
    gRib.rotation.x = -0.72;
    root.add(gRib);
  }

  // Layered curved shoulder pauldrons
  for (const sx of [-1, 1]) {
    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.145, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      pewterMat,
    );
    pauldron.scale.set(1.25, 0.72, 1.05);
    pauldron.position.set(sx * 0.31, 1.50, 0.0);
    pauldron.rotation.z = -sx * 0.26;
    pauldron.castShadow = true;
    root.add(pauldron);

    const pRim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.012, 8, 16), goldTrimMat);
    pRim.rotation.x = Math.PI / 2;
    pRim.position.set(sx * 0.31, 1.47, 0.0);
    root.add(pRim);
  }

  // --- 4. ICONIC SERPENT GUARD HOODED COBRA HELMET (serpent_guard_helmet.jpg!) ---
  const head = new THREE.Group();
  head.position.set(0, 1.66, 0.02);
  root.add(head);

  // 3-tier curved segmented metallic throat/chin plate beneath the overhanging cobra snout
  for (let t = 0; t < 3; t++) {
    const throatPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.135 - t * 0.008, 0.145 - t * 0.008, 0.072, 16),
      darkSteelMat,
    );
    throatPlate.position.set(0, 0.02 - t * 0.068, 0.02);
    head.add(throatPlate);

    const throatGold = new THREE.Mesh(
      new THREE.TorusGeometry(0.140 - t * 0.008, 0.006, 6, 16, Math.PI * 0.9),
      goldTrimMat,
    );
    throatGold.rotation.x = Math.PI / 2;
    throatGold.rotation.z = -Math.PI * 0.45;
    throatGold.position.set(0, -0.012 - t * 0.068, 0.02);
    head.add(throatGold);
  }

  // Broad sculpted cobra dome & overhanging flared hood brow (tighter in Z so ruby eyes & snout sit proudly proud!)
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.19, 22, 16), pewterMat);
  crown.scale.set(1.42, 0.56, 1.02);
  crown.position.set(0, 0.255, -0.02);
  crown.castShadow = true;
  head.add(crown);

  // Flared upper cobra brow cowl ridge with golden-brass trim sweeping over both ruby eyes!
  const browRidge = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.042, 0.18), pewterMat);
  browRidge.position.set(0, 0.245, 0.115);
  browRidge.rotation.x = 0.22;
  head.add(browRidge);
  const browTrim = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.012, 0.022), goldTrimMat);
  browTrim.position.set(0, 0.232, 0.205);
  head.add(browTrim);

  // Sculpted golden forehead medallion & crest
  const browMedallion = new THREE.Mesh(new THREE.TorusGeometry(0.030, 0.009, 8, 16), goldTrimMat);
  browMedallion.position.set(0, 0.268, 0.195);
  browMedallion.rotation.x = -0.35;
  head.add(browMedallion);

  // 6 overlapping stepped metallic side hood plates flanking left & right (signature wide cobra hood!)
  const hoodPlateRadii = [0.34, 0.36, 0.34, 0.30, 0.25, 0.20];
  for (let p = 0; p < hoodPlateRadii.length; p++) {
    const w = hoodPlateRadii[p];
    const py = 0.215 - p * 0.062;
    const pz = -0.01 - p * 0.005;
    for (const sx of [-1, 1]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(w * 0.58, 0.056, 0.20 - p * 0.01), pewterMat);
      plate.position.set(sx * (w * 0.72), py, pz);
      plate.rotation.set(0.06, -sx * 0.22, -sx * (0.20 - p * 0.035));
      plate.castShadow = true;
      head.add(plate);

      // Antique-gold etched edge accent along each stepped hood segment
      const trim = new THREE.Mesh(new THREE.BoxGeometry(w * 0.60, 0.010, 0.016), goldTrimMat);
      trim.position.set(sx * (w * 0.73), py - 0.024, pz + (0.098 - p * 0.005));
      trim.rotation.set(0.06, -sx * 0.22, -sx * (0.20 - p * 0.035));
      head.add(trim);
    }
  }

  // Rear curved cobra hood cowl closing the back of the helmet cleanly
  const backHood = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.20, 0.42, 18, 1, false, Math.PI * 0.55, Math.PI * 0.9), pewterMat);
  backHood.position.set(0, 0.06, -0.05);
  head.add(backHood);

  // Forward-projecting angular cobra snout/beak sloping downward between the ruby eyes!
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.115, 0.24, 4), pewterMat);
  snout.rotation.set(Math.PI / 2 + 0.36, Math.PI / 4, 0);
  snout.scale.set(0.95, 1.0, 0.72);
  snout.position.set(0, 0.165, 0.195);
  snout.castShadow = true;
  head.add(snout);

  const snoutTip = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.044, 0.065), darkSteelMat);
  snoutTip.position.set(0, 0.118, 0.292);
  head.add(snoutTip);

  const snoutGold = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.012, 0.072), goldTrimMat);
  snoutGold.position.set(0, 0.096, 0.295);
  head.add(snoutGold);

  // Recessed glowing RUBY-RED slanted Serpent Guard eyes positioned strictly proud of the helmet face!
  const eyeMaterials: THREE.MeshStandardMaterial[] = [];
  for (const sx of [-1, 1]) {
    const eMat = new THREE.MeshStandardMaterial({
      color: 0xff181c,
      emissive: new THREE.Color(0xff1810),
      emissiveIntensity: 2.6,
      roughness: 0.10,
    });
    eyeMaterials.push(eMat);

    // Dark recessed cheek/eye frame flanking the tapered snout
    const socket = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.042, 0.04), leatherMat);
    socket.position.set(sx * 0.105, 0.188, 0.212);
    socket.rotation.set(0.08, sx * 0.28, -sx * 0.30);
    head.add(socket);

    // Bright slanted ruby-red eye lens (clearly proud at z = +0.236 so it glares out unmistakably!)
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), eMat);
    eye.name = sx < 0 ? 'SerpentGuardEyeLeft' : 'SerpentGuardEyeRight';
    eye.scale.set(1.38, 0.56, 0.62);
    eye.position.set(sx * 0.108, 0.188, 0.236);
    eye.rotation.set(0.06, sx * 0.28, -sx * 0.30);
    head.add(eye);

    // Gold circular cheek medallion (prominent in serpent_guard_helmet.jpg!)
    const cheekDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 12), goldTrimMat);
    cheekDisc.rotation.z = Math.PI / 2;
    cheekDisc.position.set(sx * 0.175, 0.125, 0.165);
    head.add(cheekDisc);
  }

  // --- 5. LEFT ARM (READY) & RIGHT ARM WIELDING FULL-LENGTH MA'TOK STAFF WEAPON ---
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.34, 1.44, 0.0);
  root.add(leftArm);

  const lUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.22, 8, 12), chainmailMat);
  lUpper.position.set(-0.02, -0.14, 0.02);
  lUpper.rotation.z = -0.10;
  leftArm.add(lUpper);

  const lBracer = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.056, 0.24, 12), darkSteelMat);
  lBracer.position.set(-0.03, -0.37, 0.08);
  lBracer.rotation.x = -0.35;
  leftArm.add(lBracer);

  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), gloveSkinMat);
  lHand.position.set(-0.03, -0.50, 0.13);
  leftArm.add(lHand);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.34, 1.44, 0.02);
  root.add(rightArm);

  const rUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.22, 8, 12), chainmailMat);
  rUpper.position.set(0.02, -0.13, 0.06);
  rUpper.rotation.set(-0.35, 0, 0.12);
  rightArm.add(rUpper);

  const rBracer = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.056, 0.24, 12), darkSteelMat);
  rBracer.position.set(0.04, -0.26, 0.22);
  rBracer.rotation.x = -1.08;
  rightArm.add(rBracer);

  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), gloveSkinMat);
  rHand.position.set(0.05, -0.32, 0.34);
  rightArm.add(rHand);

  // Full-Length ~2.18m Ma'Tok Staff Weapon gripped upright in right hand!
  const staff = new THREE.Group();
  staff.position.set(0.05, -0.32, 0.35);
  staff.rotation.set(0.06, 0, -0.05);
  rightArm.add(staff);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 1.72, 12), staffShaftMat);
  shaft.position.y = 0.06;
  shaft.castShadow = true;
  staff.add(shaft);

  // Sculpted mid-shaft grip collar & upper emitter collar
  for (const ny of [-0.14, 0.62]) {
    const node = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.14, 12), staffHeadMat);
    node.position.y = ny;
    staff.add(node);
  }

  // Iconic elongated split 4-petal almond plasma emitter head at top of Ma'Tok staff!
  const emitterGroup = new THREE.Group();
  emitterGroup.position.y = 0.94;
  staff.add(emitterGroup);

  for (let p = 0; p < 4; p++) {
    const a = (p / 4) * Math.PI * 2 + Math.PI / 4;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 10), staffHeadMat);
    petal.scale.set(0.62, 3.2, 0.55);
    petal.position.set(Math.cos(a) * 0.026, 0.12, Math.sin(a) * 0.026);
    petal.castShadow = true;
    emitterGroup.add(petal);
  }
  // Subtle warm amber plasma core visible inside the split emitter petals
  const emitterCore = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.16, 6, 10), staffGlowMat);
  emitterCore.position.y = 0.12;
  emitterGroup.add(emitterCore);

  // Distinctive flared teardrop weighted club pommel with violet-indigo oval gem at bottom!
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), staffHeadMat);
  pommel.scale.set(1.05, 1.75, 0.52);
  pommel.position.y = -0.84;
  staff.add(pommel);

  const pommelGem = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), staffGemMat);
  pommelGem.scale.set(0.82, 1.55, 0.72);
  pommelGem.position.set(0, -0.85, 0.022);
  staff.add(pommelGem);

  return {
    root,
    legs,
    head,
    rightArm,
    leftArm,
    eyeMaterials,
    staffGlowMat,
  };
}
