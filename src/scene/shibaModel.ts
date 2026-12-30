import * as THREE from 'three';

export interface ShibaInuRig {
  root: THREE.Group;
  legs: THREE.Object3D[];
  tail: THREE.Object3D;
  head: THREE.Object3D;
  lowerJaw: THREE.Group;
}

/**
 * Sculpted Red Shiba Inu visitor modeled on Wikimedia Commons Shiba Inu references
 * (`shiba_standing.jpg`, `shiba_portrait.jpg`, `shiba_side_profile.jpg`):
 * - Warm cinnamon-ginger dorsal coat + plush cream *urajiro* cheeks, chest ruff, belly, socks & tail curl
 * - Compact 10:11 spitz body, thick plush curled donut tail carried high over the back
 * - Plump smiling wedge face, erect forward-tilted triangular ears, slanted dark almond eyes,
 *   articulated barking jaw with pink tongue, and a classic bright red collar with gold tag
 */
export function buildShibaInuRig(): ShibaInuRig {
  const root = new THREE.Group();
  root.name = 'EasterEggShibaInu';

  const gingerFurMat = new THREE.MeshStandardMaterial({
    color: 0xd47d34,
    roughness: 0.72,
    metalness: 0.04,
  });
  const deepGingerMat = new THREE.MeshStandardMaterial({
    color: 0xbd6824,
    roughness: 0.74,
    metalness: 0.04,
  });
  const creamFurMat = new THREE.MeshStandardMaterial({
    color: 0xf6ede0,
    roughness: 0.78,
    metalness: 0.02,
  });
  const darkNoseMat = new THREE.MeshStandardMaterial({
    color: 0x161416,
    roughness: 0.22,
    metalness: 0.14,
  });
  const eyeBrownMat = new THREE.MeshStandardMaterial({
    color: 0x2a160c,
    roughness: 0.12,
    metalness: 0.1,
  });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const tonguePinkMat = new THREE.MeshStandardMaterial({
    color: 0xeb788c,
    roughness: 0.48,
  });
  const collarRedMat = new THREE.MeshStandardMaterial({
    color: 0xd21f28,
    roughness: 0.46,
    metalness: 0.12,
  });
  const goldTagMat = new THREE.MeshStandardMaterial({
    color: 0xf4c43c,
    roughness: 0.24,
    metalness: 0.88,
  });

  // --- 1. COMPACT STURDY SPITZ TORSO + PLUSH CREAM CHEST RUFF & BELLY URAJIRO ---
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.44, 12, 22), gingerFurMat);
  torso.rotation.x = Math.PI / 2;
  torso.scale.set(0.95, 1.0, 1.02);
  torso.position.set(0, 0.54, 0.0);
  torso.castShadow = true;
  root.add(torso);

  // Warm ginger shoulder/back saddle & sturdy rounded haunches
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.235, 20, 16), gingerFurMat);
  shoulders.scale.set(0.96, 1.04, 0.96);
  shoulders.position.set(0, 0.57, 0.24);
  shoulders.castShadow = true;
  root.add(shoulders);

  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.225, 20, 16), gingerFurMat);
  rump.scale.set(0.95, 1.0, 1.04);
  rump.position.set(0, 0.54, -0.25);
  rump.castShadow = true;
  root.add(rump);

  // Iconic fluffy cream *urajiro* chest bib / neck ruff & belly underside
  const chestRuff = new THREE.Mesh(new THREE.SphereGeometry(0.215, 20, 16), creamFurMat);
  chestRuff.scale.set(0.94, 1.08, 0.82);
  chestRuff.position.set(0, 0.56, 0.34);
  chestRuff.castShadow = true;
  root.add(chestRuff);

  const bellyCream = new THREE.Mesh(new THREE.CapsuleGeometry(0.165, 0.40, 10, 16), creamFurMat);
  bellyCream.rotation.x = Math.PI / 2;
  bellyCream.scale.set(0.96, 1.0, 0.72);
  bellyCream.position.set(0, 0.41, 0.01);
  root.add(bellyCream);

  // Strong arched muscular neck with fluffy collar ruff
  const neckBack = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.185, 0.26, 18), gingerFurMat);
  neckBack.position.set(0, 0.72, 0.32);
  neckBack.rotation.x = 0.28;
  neckBack.castShadow = true;
  root.add(neckBack);

  const throatCream = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.165, 0.25, 16), creamFurMat);
  throatCream.position.set(0, 0.70, 0.37);
  throatCream.rotation.x = 0.28;
  root.add(throatCream);

  // Bright red collar + tiny round gold name tag (matches shiba_portrait.jpg!)
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.162, 0.022, 10, 22), collarRedMat);
  collar.rotation.x = Math.PI / 2 + 0.28;
  collar.position.set(0, 0.67, 0.355);
  root.add(collar);

  const goldTag = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.010, 14), goldTagMat);
  goldTag.rotation.x = Math.PI / 2;
  goldTag.position.set(0, 0.615, 0.51);
  root.add(goldTag);

  // --- 2. FOX-LIKE WEDGE HEAD, PLUMP CREAM CHEEKS, ERECT EARS & SMILING/BARKING JAW ---
  const head = new THREE.Group();
  head.position.set(0, 0.86, 0.43);
  root.add(head);

  // Broad slightly flat spitz skull crown in rich ginger-red
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.215, 24, 20), gingerFurMat);
  cranium.scale.set(1.06, 0.92, 1.02);
  cranium.castShadow = true;
  head.add(cranium);

  // Plush rounded cream *urajiro* cheek puffs framing the classic wide Shiba smile!
  for (const sx of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.125, 18, 14), creamFurMat);
    cheek.scale.set(1.06, 0.88, 0.96);
    cheek.position.set(sx * 0.118, -0.045, 0.075);
    head.add(cheek);

    // Subtle cream eyebrow pip just above each eye (shiba_side_profile.jpg!)
    const browPip = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), creamFurMat);
    browPip.scale.set(1.15, 0.72, 0.55);
    browPip.position.set(sx * 0.072, 0.088, 0.175);
    head.add(browPip);
  }

  // Upper muzzle: warm ginger nasal bridge on top + cream sides!
  const muzzleTop = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.095, 0.21, 16), gingerFurMat);
  muzzleTop.rotation.x = Math.PI / 2 + 0.08;
  muzzleTop.scale.set(1.05, 1.0, 0.76);
  muzzleTop.position.set(0, -0.012, 0.22);
  muzzleTop.castShadow = true;
  head.add(muzzleTop);

  for (const sx of [-1, 1]) {
    const muzzleSide = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 12), creamFurMat);
    muzzleSide.scale.set(0.92, 0.76, 1.42);
    muzzleSide.position.set(sx * 0.055, -0.042, 0.215);
    head.add(muzzleSide);
  }

  // Glossy black Shiba nose button
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), darkNoseMat);
  nose.scale.set(1.18, 0.88, 0.88);
  nose.position.set(0, -0.016, 0.322);
  head.add(nose);

  // Articulated lower jaw (cream chin + black smile rim + happy peeking pink tongue!)
  const lowerJaw = new THREE.Group();
  lowerJaw.position.set(0, -0.062, 0.16);
  head.add(lowerJaw);

  const jawChin = new THREE.Mesh(new THREE.SphereGeometry(0.064, 14, 12), creamFurMat);
  jawChin.scale.set(1.05, 0.62, 1.52);
  jawChin.position.set(0, -0.018, 0.072);
  lowerJaw.add(jawChin);

  const lipRim = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.010, 8, 16, Math.PI), darkNoseMat);
  lipRim.rotation.x = Math.PI / 2;
  lipRim.position.set(0, 0.008, 0.075);
  lowerJaw.add(lipRim);

  const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.045, 6, 10), tonguePinkMat);
  tongue.rotation.x = Math.PI / 2 + 0.22;
  tongue.scale.set(1.05, 1.0, 0.42);
  tongue.position.set(0, 0.004, 0.105);
  lowerJaw.add(tongue);

  // Small, thick, firmly erect forward-tilted triangular Shiba ears & slanted dark almond eyes
  const outerEarGeo = new THREE.ConeGeometry(0.088, 0.21, 14);
  const innerEarGeo = new THREE.ConeGeometry(0.056, 0.145, 12);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(outerEarGeo, deepGingerMat);
    ear.position.set(sx * 0.135, 0.205, 0.01);
    ear.rotation.set(0.22, sx * 0.14, -sx * 0.24);
    ear.scale.set(1.02, 1.0, 0.62);
    ear.castShadow = true;
    head.add(ear);

    const earInner = new THREE.Mesh(innerEarGeo, creamFurMat);
    earInner.position.set(sx * 0.133, 0.195, 0.042);
    earInner.rotation.set(0.22, sx * 0.14, -sx * 0.24);
    earInner.scale.set(0.95, 1.0, 0.42);
    head.add(earInner);

    // Subtle dark eyeliner rim + warm dark chestnut almond eye + bright specular catchlight
    const eyeRim = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 12), darkNoseMat);
    eyeRim.scale.set(1.18, 0.86, 0.62);
    eyeRim.position.set(sx * 0.092, 0.042, 0.178);
    eyeRim.rotation.z = sx * 0.22;
    head.add(eyeRim);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.030, 14, 12), eyeBrownMat);
    eye.scale.set(1.12, 0.84, 0.72);
    eye.position.set(sx * 0.092, 0.042, 0.188);
    eye.rotation.z = sx * 0.22;
    head.add(eye);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 8), glintMat);
    glint.position.set(sx * 0.092 + 0.010, 0.052, 0.208);
    head.add(glint);
  }

  // --- 3. 4 STURDY SPITZ LEGS WITH CREAM URAJIRO INNER STOCKINGS & COMPACT PAWS ---
  const legs: THREE.Object3D[] = [];
  for (const [lx, lz, isRear] of [
    [-0.13, 0.25, false],
    [0.13, 0.25, false],
    [-0.135, -0.26, true],
    [0.135, -0.26, true],
  ] as Array<[number, number, boolean]>) {
    const legPivot = new THREE.Group();
    legPivot.position.set(lx, 0.46, lz);
    root.add(legPivot);

    const upper = new THREE.Mesh(
      new THREE.CapsuleGeometry(isRear ? 0.072 : 0.062, 0.17, 8, 14),
      gingerFurMat,
    );
    upper.position.set(0, -0.10, isRear ? -0.02 : 0);
    upper.rotation.x = isRear ? -0.16 : 0;
    upper.castShadow = true;
    legPivot.add(upper);

    // Cream rear thigh breeching / inner sock fade
    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.18, 8, 14), creamFurMat);
    lower.position.set(0, -0.29, isRear ? -0.01 : 0.01);
    lower.castShadow = true;
    legPivot.add(lower);

    // Compact arched cream Shiba paw
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 12), creamFurMat);
    paw.scale.set(0.96, 0.64, 1.32);
    paw.position.set(0, -0.425, 0.035);
    paw.castShadow = true;
    legPivot.add(paw);

    legs.push(legPivot);
  }

  // --- 4. ICONIC THICK PLUSH TWO-TONE CURLED DONUT TAIL OVER THE RUMP! ---
  const tail = new THREE.Group();
  tail.position.set(0, 0.63, -0.39);
  root.add(tail);

  // Tightly curled spitz tail loop rising straight up & curling forward over the lower back
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.0, 0.0),
    new THREE.Vector3(0.01, 0.16, -0.09),
    new THREE.Vector3(0.02, 0.30, 0.01),
    new THREE.Vector3(0.02, 0.27, 0.16),
    new THREE.Vector3(0.01, 0.14, 0.16),
    new THREE.Vector3(0.0, 0.11, 0.06),
  ]);
  const tailGinger = new THREE.Mesh(
    new THREE.TubeGeometry(tailCurve, 26, 0.064, 14, false),
    gingerFurMat,
  );
  tailGinger.castShadow = true;
  tail.add(tailGinger);

  // Fluffy pale cream *urajiro* brush crowning the outer curl of the donut tail (shiba_standing.jpg!)
  const creamCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.12, -0.10),
    new THREE.Vector3(0.02, 0.30, -0.02),
    new THREE.Vector3(0.02, 0.31, 0.14),
    new THREE.Vector3(0.01, 0.17, 0.18),
  ]);
  const tailCream = new THREE.Mesh(
    new THREE.TubeGeometry(creamCurve, 20, 0.068, 12, false),
    creamFurMat,
  );
  tailCream.position.set(0, 0.018, -0.015);
  tail.add(tailCream);

  return {
    root,
    legs,
    tail,
    head,
    lowerJaw,
  };
}
