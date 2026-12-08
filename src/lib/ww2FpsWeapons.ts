import * as THREE from 'three';
import type { WW2WeaponId } from './ww2FpsAudio';
import type { WW2MaterialPack } from './ww2FpsTextures';

export interface WeaponSpec {
  id: WW2WeaponId;
  name: string;
  subtitle: string;
  damage: number;
  headshotMult: number;
  fireRate: number; // shots per second
  magSize: number;
  reserveMax: number;
  reloadDuration: number;
  autoFire: boolean;
  hipSpread: number;
  adsSpread: number;
  recoilKickZ: number;
  recoilPitch: number;
  adsFov: number;
  hipPos: [number, number, number];
  adsPos: [number, number, number];
}

export const WW2_WEAPONS: Record<WW2WeaponId, WeaponSpec> = {
  garand: {
    id: 'garand',
    name: 'M1 Garand',
    subtitle: 'Rifle Semiautomático .30-06',
    damage: 44,
    headshotMult: 2.6,
    fireRate: 3.6,
    magSize: 8,
    reserveMax: 64,
    reloadDuration: 1.55,
    autoFire: false,
    hipSpread: 0.022,
    adsSpread: 0.0022,
    recoilKickZ: 0.095,
    recoilPitch: 0.036,
    adsFov: 48,
    hipPos: [0.22, -0.22, -0.44],
    adsPos: [0.0, -0.145, -0.34],
  },
  thompson: {
    id: 'thompson',
    name: 'Thompson M1A1',
    subtitle: 'Submetralhadora .45 ACP',
    damage: 24,
    headshotMult: 2.1,
    fireRate: 9.8,
    magSize: 30,
    reserveMax: 150,
    reloadDuration: 1.85,
    autoFire: true,
    hipSpread: 0.034,
    adsSpread: 0.009,
    recoilKickZ: 0.048,
    recoilPitch: 0.017,
    adsFov: 54,
    hipPos: [0.23, -0.23, -0.42],
    adsPos: [0.0, -0.155, -0.32],
  },
  kar98k: {
    id: 'kar98k',
    name: 'Karabiner 98k',
    subtitle: 'Rifle de Ferrolho 7.92mm',
    damage: 86,
    headshotMult: 2.8,
    fireRate: 1.15,
    magSize: 5,
    reserveMax: 40,
    reloadDuration: 1.95,
    autoFire: false,
    hipSpread: 0.032,
    adsSpread: 0.001,
    recoilKickZ: 0.13,
    recoilPitch: 0.052,
    adsFov: 40,
    hipPos: [0.22, -0.22, -0.45],
    adsPos: [0.0, -0.145, -0.33],
  },
};

export const WEAPON_ORDER: WW2WeaponId[] = ['garand', 'thompson', 'kar98k'];

export interface WeaponViewmodelRig {
  root: THREE.Group;
  weaponPivot: THREE.Group;
  leftHandGroup: THREE.Group;
  magazineMesh: THREE.Mesh;
  boltMesh: THREE.Mesh;
  muzzlePoint: THREE.Object3D;
  ejectionPoint: THREE.Object3D;
  muzzleFlash: THREE.Group;
  muzzleLight: THREE.PointLight;
  setWeaponVisual: (weaponId: WW2WeaponId) => void;
  dispose: () => void;
}

export function createWeaponViewmodel(mats: WW2MaterialPack): WeaponViewmodelRig {
  const root = new THREE.Group();
  const weaponPivot = new THREE.Group();
  root.add(weaponPivot);

  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // --- Sculpted First-Person Soldier Hands & Cuffs (Medal of Honor Style) ---
  const rightHandGroup = new THREE.Group();
  weaponPivot.add(rightHandGroup);

  const rightSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.056, 0.34, 10)),
    mats.alliedUniform,
  );
  rightSleeve.position.set(0.085, -0.145, 0.25);
  rightSleeve.rotation.set(Math.PI / 2 - 0.34, -0.24, 0);
  rightHandGroup.add(rightSleeve);

  const rightCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.047, 0.046, 0.045, 10)),
    mats.sandbag,
  );
  rightCuff.position.set(0.045, -0.095, 0.145);
  rightCuff.rotation.set(Math.PI / 2 - 0.34, -0.24, 0);
  rightHandGroup.add(rightCuff);

  const rightPalm = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.068, 0.068, 0.082)),
    mats.skin,
  );
  rightPalm.position.set(0.016, -0.062, 0.082);
  rightHandGroup.add(rightPalm);

  // Right thumb resting naturally along stock neck
  const rightThumb = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.012, 0.036, 4, 6)),
    mats.skin,
  );
  rightThumb.position.set(-0.022, -0.026, 0.064);
  rightThumb.rotation.set(Math.PI / 2 - 0.35, 0, 0.45);
  rightHandGroup.add(rightThumb);

  // Articulated Left Support Hand (moves down to swap magazine/clip during reload!)
  const leftHandGroup = new THREE.Group();
  weaponPivot.add(leftHandGroup);

  const leftSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.043, 0.056, 0.38, 10)),
    mats.alliedUniform,
  );
  leftSleeve.position.set(-0.135, -0.165, -0.02);
  leftSleeve.rotation.set(Math.PI / 2 - 0.24, 0.44, 0);
  leftHandGroup.add(leftSleeve);

  const leftCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.047, 0.045, 0.048, 10)),
    mats.sandbag,
  );
  leftCuff.position.set(-0.068, -0.095, -0.128);
  leftCuff.rotation.set(Math.PI / 2 - 0.22, 0.42, 0);
  leftHandGroup.add(leftCuff);

  const leftWrist = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.031, 0.036, 0.065, 8)),
    mats.skin,
  );
  leftWrist.position.set(-0.048, -0.072, -0.155);
  leftWrist.rotation.set(Math.PI / 2 - 0.18, 0.38, 0);
  leftHandGroup.add(leftWrist);

  const leftPalm = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.062, 0.056, 0.088)),
    mats.skin,
  );
  leftPalm.position.set(-0.02, -0.048, -0.195);
  leftHandGroup.add(leftPalm);

  // Left thumb gripping up alongside the wooden forend (classic MoH silhouette!)
  const leftThumb = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.0125, 0.046, 4, 6)),
    mats.skin,
  );
  leftThumb.position.set(-0.038, -0.008, -0.225);
  leftThumb.rotation.set(Math.PI / 2 - 0.18, 0.12, -0.25);
  leftHandGroup.add(leftThumb);

  // Four curled fingers wrapping underneath the rifle handguard
  const fingerGeo = trackGeo(new THREE.CapsuleGeometry(0.0095, 0.034, 4, 6));
  for (let f = 0; f < 4; f++) {
    const finger = new THREE.Mesh(fingerGeo, mats.skin);
    finger.position.set(0.016, -0.044, -0.172 - f * 0.02);
    finger.rotation.z = Math.PI / 2 + 0.28;
    leftHandGroup.add(finger);
  }

  // --- Core Composite Rifle Parts (reconfigured cleanly per weapon!) ---
  const stockRear = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.054, 0.11, 0.32)),
    mats.walnutStock,
  );
  stockRear.position.set(0, -0.048, 0.18);
  stockRear.rotation.x = 0.09;
  weaponPivot.add(stockRear);

  const handguard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.056, 0.064, 0.44)),
    mats.walnutStock,
  );
  handguard.position.set(0, -0.012, -0.18);
  weaponPivot.add(handguard);

  const receiver = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.058, 0.072, 0.26)),
    mats.gunMetal,
  );
  receiver.position.set(0, 0.014, -0.01);
  weaponPivot.add(receiver);

  const barrel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.014, 0.017, 0.62, 12)),
    mats.gunMetal,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.022, -0.44);
  weaponPivot.add(barrel);

  const gasTube = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.01, 0.01, 0.38, 8)),
    mats.gunMetal,
  );
  gasTube.rotation.x = Math.PI / 2;
  gasTube.position.set(0, -0.003, -0.39);
  weaponPivot.add(gasTube);

  const barrelBand = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.062, 0.072, 0.032)),
    mats.gunMetal,
  );
  barrelBand.position.set(0, 0.002, -0.37);
  weaponPivot.add(barrelBand);

  // Animated steel bolt handle
  const boltMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.028, 0.022, 0.09)),
    mats.gunBolt,
  );
  boltMesh.position.set(0.036, 0.032, 0.01);
  weaponPivot.add(boltMesh);

  // Detachable stick magazine (visible on Thompson)
  const thompsonMag = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.03, 0.22, 0.044)),
    mats.gunMetal,
  );
  thompsonMag.position.set(0, -0.13, -0.1);
  thompsonMag.rotation.x = 0.08;
  weaponPivot.add(thompsonMag);

  // Pistol grip (visible on Thompson)
  const pistolGrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.042, 0.12, 0.056)),
    mats.walnutStock,
  );
  pistolGrip.position.set(0, -0.095, 0.06);
  pistolGrip.rotation.x = -0.32;
  weaponPivot.add(pistolGrip);

  // --- Precision Iron Sights (Aligned cleanly at X=0 for ADS!) ---
  const rearSightBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.05, 0.026, 0.035)),
    mats.gunMetal,
  );
  rearSightBase.position.set(0, 0.058, 0.065);
  weaponPivot.add(rearSightBase);

  const rearWingL = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.01, 0.036, 0.022)),
    mats.gunMetal,
  );
  rearWingL.position.set(-0.017, 0.074, 0.065);
  weaponPivot.add(rearWingL);

  const rearWingR = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.01, 0.036, 0.022)),
    mats.gunMetal,
  );
  rearWingR.position.set(0.017, 0.074, 0.065);
  weaponPivot.add(rearWingR);

  // Front iron sight post & protective ears (bright brass-tipped blade for crisp aiming!)
  const frontPost = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0055, 0.044, 0.008)),
    mats.brass,
  );
  frontPost.position.set(0, 0.058, -0.68);
  weaponPivot.add(frontPost);

  const frontHoodL = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.005, 0.036, 0.018)),
    mats.gunMetal,
  );
  frontHoodL.position.set(-0.016, 0.052, -0.68);
  weaponPivot.add(frontHoodL);

  const frontHoodR = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.005, 0.036, 0.018)),
    mats.gunMetal,
  );
  frontHoodR.position.set(0.016, 0.052, -0.68);
  weaponPivot.add(frontHoodR);

  // Muzzle & Shell Ejection Anchor Points
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.024, -0.77);
  weaponPivot.add(muzzlePoint);

  const ejectionPoint = new THREE.Object3D();
  ejectionPoint.position.set(0.045, 0.042, 0.0);
  weaponPivot.add(ejectionPoint);

  // Multi-plane 3D Muzzle Flash Star + PointLight
  const muzzleFlash = new THREE.Group();
  muzzleFlash.position.copy(muzzlePoint.position);
  muzzleFlash.visible = false;

  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const flashPlaneGeo = trackGeo(new THREE.PlaneGeometry(0.28, 0.28));
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(flashPlaneGeo, flashMat);
    p.rotation.z = (i * Math.PI) / 3;
    p.rotation.y = i === 2 ? Math.PI / 2 : 0;
    muzzleFlash.add(p);
  }
  const flashCore = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.055, 8, 8)),
    flashMat,
  );
  muzzleFlash.add(flashCore);
  weaponPivot.add(muzzleFlash);

  const muzzleLight = new THREE.PointLight(0xffb44d, 0, 9, 2);
  muzzleLight.position.set(0, 0.04, -0.82);
  weaponPivot.add(muzzleLight);

  const receiverRailL = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.01, 0.018, 0.23)),
    mats.gunBolt,
  );
  receiverRailL.position.set(-0.028, 0.044, -0.01);
  weaponPivot.add(receiverRailL);

  const receiverRailR = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.01, 0.018, 0.23)),
    mats.gunBolt,
  );
  receiverRailR.position.set(0.028, 0.044, -0.01);
  weaponPivot.add(receiverRailR);

  const setWeaponVisual = (weaponId: WW2WeaponId) => {
    if (weaponId === 'garand') {
      barrel.scale.set(1, 1, 1);
      barrel.position.set(0, 0.022, -0.44);
      handguard.scale.set(1, 1, 1);
      handguard.position.set(0, -0.012, -0.18);
      gasTube.visible = true;
      thompsonMag.visible = false;
      pistolGrip.visible = false;
      frontPost.position.set(0, 0.058, -0.68);
      frontHoodL.position.set(-0.016, 0.052, -0.68);
      frontHoodR.position.set(0.016, 0.052, -0.68);
      muzzlePoint.position.set(0, 0.024, -0.77);
    } else if (weaponId === 'thompson') {
      barrel.scale.set(1.25, 0.65, 1.25);
      barrel.position.set(0, 0.022, -0.32);
      handguard.scale.set(1.15, 1.15, 0.56);
      handguard.position.set(0, -0.022, -0.22);
      gasTube.visible = false;
      thompsonMag.visible = true;
      pistolGrip.visible = true;
      frontPost.position.set(0, 0.055, -0.5);
      frontHoodL.position.set(-0.018, 0.05, -0.5);
      frontHoodR.position.set(0.018, 0.05, -0.5);
      muzzlePoint.position.set(0, 0.024, -0.56);
    } else {
      // Kar98k long marksman barrel
      barrel.scale.set(0.95, 1.22, 0.95);
      barrel.position.set(0, 0.022, -0.51);
      handguard.scale.set(0.94, 0.95, 1.12);
      handguard.position.set(0, -0.012, -0.22);
      gasTube.visible = false;
      thompsonMag.visible = false;
      pistolGrip.visible = false;
      frontPost.position.set(0, 0.059, -0.8);
      frontHoodL.position.set(-0.013, 0.054, -0.8);
      frontHoodR.position.set(0.013, 0.054, -0.8);
      muzzlePoint.position.set(0, 0.024, -0.89);
    }
    muzzleFlash.position.copy(muzzlePoint.position);
  };

  setWeaponVisual('garand');

  return {
    root,
    weaponPivot,
    leftHandGroup,
    magazineMesh: thompsonMag,
    boltMesh,
    muzzlePoint,
    ejectionPoint,
    muzzleFlash,
    muzzleLight,
    setWeaponVisual,
    dispose: () => {
      for (const g of geometries) g.dispose();
      flashMat.dispose();
    },
  };
}

export interface SoldierModelRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Group;
  muzzlePoint: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  headHitbox: THREE.Mesh;
  bodyHitbox: THREE.Mesh;
  dispose: () => void;
}

export function createSoldierModel(
  faction: 'allied' | 'axis',
  entityId: string,
  mats: WW2MaterialPack,
  isSoftwareGl: boolean,
): SoldierModelRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const uniformMat = faction === 'allied' ? mats.alliedUniform : mats.axisUniform;
  const helmetMat = faction === 'allied' ? mats.alliedHelmet : mats.axisHelmet;

  // Boots & articulated legs (pivot at hip y = 0.85)
  const legGeo = trackGeo(new THREE.BoxGeometry(0.21, 0.84, 0.23));
  legGeo.translate(0, -0.42, 0);

  const leftLeg = new THREE.Mesh(legGeo, uniformMat);
  leftLeg.position.set(-0.15, 0.85, 0);
  leftLeg.castShadow = !isSoftwareGl;
  bodyPivot.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, uniformMat);
  rightLeg.position.set(0.15, 0.85, 0);
  rightLeg.castShadow = !isSoftwareGl;
  bodyPivot.add(rightLeg);

  // Leather combat boots
  const bootGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.2, 0.3));
  const leftBoot = new THREE.Mesh(bootGeo, mats.leather);
  leftBoot.position.set(0, -0.76, 0.04);
  leftLeg.add(leftBoot);

  const rightBoot = new THREE.Mesh(bootGeo, mats.leather);
  rightBoot.position.set(0, -0.76, 0.04);
  rightLeg.add(rightBoot);

  // Torso tunic + leather belt & ammo pouches + field pack
  const torso = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.68, 0.3)), uniformMat);
  torso.position.set(0, 1.18, 0);
  torso.castShadow = !isSoftwareGl;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  const belt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.1, 0.32)), mats.leather);
  belt.position.set(0, 0.9, 0);
  bodyPivot.add(belt);

  const backpack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.4, 0.48, 0.2)),
    mats.sandbag,
  );
  backpack.position.set(0, 1.2, -0.22);
  backpack.castShadow = !isSoftwareGl;
  bodyPivot.add(backpack);

  // Head + Steel Helmet (Allied M1 dome vs Axis Stahlhelm flared rim)
  const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.16, 10, 10)), mats.skin);
  head.position.set(0, 1.66, 0);
  head.castShadow = !isSoftwareGl;
  bodyPivot.add(head);

  const helmet = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.195, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62)),
    helmetMat,
  );
  helmet.position.set(0, 1.69, 0);
  helmet.castShadow = !isSoftwareGl;
  bodyPivot.add(helmet);

  const helmetRim = new THREE.Mesh(
    trackGeo(
      new THREE.CylinderGeometry(
        0.195,
        faction === 'axis' ? 0.235 : 0.215,
        faction === 'axis' ? 0.11 : 0.06,
        10,
      ),
    ),
    helmetMat,
  );
  helmetRim.position.set(0, 1.65, faction === 'axis' ? -0.02 : 0);
  bodyPivot.add(helmetRim);

  // Arms & Rifle aimed forward (+Z)
  const leftArm = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.15, 0.56, 0.16)),
    uniformMat,
  );
  leftArm.position.set(-0.32, 1.32, 0.18);
  leftArm.rotation.set(-Math.PI * 0.38, 0.25, 0);
  leftArm.castShadow = !isSoftwareGl;
  bodyPivot.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.28, 1.34, 0.08);
  bodyPivot.add(rightArm);

  const rArmMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.15, 0.52, 0.16)),
    uniformMat,
  );
  rArmMesh.position.set(0, -0.08, 0.16);
  rArmMesh.rotation.x = -Math.PI * 0.42;
  rArmMesh.castShadow = !isSoftwareGl;
  rightArm.add(rArmMesh);

  // Soldier's 3D Rifle
  const rifleStock = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.09, 0.55)),
    mats.walnutStock,
  );
  rifleStock.position.set(-0.08, -0.02, 0.32);
  rightArm.add(rifleStock);

  const rifleBarrel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.018, 0.022, 0.65, 8)),
    mats.gunMetal,
  );
  rifleBarrel.rotation.x = Math.PI / 2;
  rifleBarrel.position.set(-0.08, 0.02, 0.72);
  rightArm.add(rifleBarrel);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(-0.08, 0.02, 1.08);
  rightArm.add(muzzlePoint);

  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffc456,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const muzzleFlash = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.14, 7, 7)), flashMat);
  muzzleFlash.position.copy(muzzlePoint.position);
  muzzleFlash.visible = false;
  rightArm.add(muzzleFlash);

  // Invisible crisp raycast hitboxes (fast & generous for rewarding gunplay!)
  const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
  const headHitbox = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.26, 8, 8)), hitboxMat);
  headHitbox.position.set(0, 1.67, 0);
  headHitbox.userData = { entityId, hitZone: 'head', surface: 'flesh' };
  bodyPivot.add(headHitbox);

  const bodyHitbox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.72, 1.38, 0.48)), hitboxMat);
  bodyHitbox.position.set(0, 0.85, 0);
  bodyHitbox.userData = { entityId, hitZone: 'body', surface: 'flesh' };
  bodyPivot.add(bodyHitbox);

  return {
    root,
    bodyPivot,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    muzzlePoint,
    muzzleFlash,
    headHitbox,
    bodyHitbox,
    dispose: () => {
      for (const g of geometries) g.dispose();
      flashMat.dispose();
      hitboxMat.dispose();
    },
  };
}
