import * as THREE from 'three';
import type { WW2MaterialPack } from './ww2FpsTextures';

export type SurfaceKind = 'stone' | 'metal' | 'dirt' | 'wood';

export interface WorldCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export interface CoverNode {
  x: number;
  z: number;
  coverNormalX: number;
  coverNormalZ: number;
  occupiedBy: string | null;
}

export interface SmokeEmitter {
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface WW2BattlefieldWorld {
  group: THREE.Group;
  shootableMeshes: THREE.Object3D[];
  colliders: WorldCollider[];
  coverNodes: CoverNode[];
  smokeEmitters: SmokeEmitter[];
  wreckLight: THREE.PointLight;
  playableRadius: number;
  groundHeightAt: (x: number, z: number) => number;
  isOnCobbleRoad: (x: number, z: number) => boolean;
  dispose: () => void;
}

export const PLAYABLE_HALF_EXTENT = 48;

export function roadCenterX(z: number): number {
  return Math.sin(z * 0.048) * 4.2;
}

export function groundHeightAt(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);
  // Gentle rolling Normandy terrain inside playable village
  let h =
    Math.sin(x * 0.055) * Math.cos(z * 0.052) * 0.85 +
    Math.sin(x * 0.11 + z * 0.08) * 0.28;

  // Flatten central cobblestone road gently
  const roadDist = Math.abs(x - roadCenterX(z));
  if (roadDist < 5.2) {
    const blend = Math.max(0, 1 - roadDist / 5.2);
    h *= 1 - blend * 0.82;
  }

  // Shallow tactical trench depressions near South (z ~ 26) and North (z ~ -26)
  const trenchSouth = Math.abs(z - 25) < 2.2 && Math.abs(x) < 20;
  const trenchNorth = Math.abs(z + 25) < 2.2 && Math.abs(x) < 20;
  if (trenchSouth || trenchNorth) {
    const dz = trenchSouth ? Math.abs(z - 25) : Math.abs(z + 25);
    const depth = Math.max(0, 1 - dz / 2.2) * 0.82;
    h -= depth;
  }

  // Shell craters
  const craters: Array<[number, number, number]> = [
    [-11, 8, 3.6],
    [13, -7, 4.1],
    [-16, -15, 3.8],
    [18, 16, 3.5],
    [2, 13, 2.8],
    [-4, -14, 3.0],
  ];
  for (let i = 0; i < craters.length; i++) {
    const [cx, cz, cr] = craters[i];
    const d = Math.hypot(x - cx, z - cz);
    if (d < cr) {
      const n = d / cr;
      h -= Math.cos(n * Math.PI * 0.5) * 0.65;
    } else if (d < cr * 1.35) {
      const rim = 1 - Math.abs(d - cr * 1.15) / (cr * 0.25);
      h += Math.max(0, rim) * 0.18;
    }
  }

  // Natural rising mountainous hills outside playable radius so there's never a void
  if (distFromCenter > 47) {
    const outer = (distFromCenter - 47) / 48;
    const ridgeNoise = 0.65 + 0.35 * Math.sin(x * 0.08) * Math.cos(z * 0.075);
    h += outer * outer * 20 * ridgeNoise;
  }

  return h;
}

function tagSurface(obj: THREE.Object3D, surface: SurfaceKind): void {
  obj.traverse((child) => {
    child.userData.surface = surface;
  });
}

export function buildWW2BattlefieldWorld(
  mats: WW2MaterialPack,
  isSoftwareGl: boolean,
): WW2BattlefieldWorld {
  const group = new THREE.Group();
  const shootableMeshes: THREE.Object3D[] = [];
  const colliders: WorldCollider[] = [];
  const coverNodes: CoverNode[] = [];
  const smokeEmitters: SmokeEmitter[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const addBoxObstacle = (
    x: number,
    yBase: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    surface: SurfaceKind,
    parent: THREE.Object3D = group,
    addCollider = true,
    rotY = 0,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    mesh.position.set(x, yBase + h * 0.5, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = true;
    mesh.userData.surface = surface;
    parent.add(mesh);
    shootableMeshes.push(mesh);

    if (addCollider) {
      const cos = Math.abs(Math.cos(rotY));
      const sin = Math.abs(Math.sin(rotY));
      const halfW = (w * cos + d * sin) * 0.5;
      const halfD = (w * sin + d * cos) * 0.5;
      colliders.push({
        minX: x - halfW,
        maxX: x + halfW,
        minZ: z - halfD,
        maxZ: z + halfD,
        maxY: yBase + h,
      });
    }
    return mesh;
  };

  // =========================================================================
  // 1. DISPLACED NORMANDY TERRAIN + COBBLESTONE VILLAGE ROAD
  // =========================================================================
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(250, 250, 96, 96));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, groundHeightAt(vx, vz));
  }
  terrainGeo.computeVertexNormals();
  const terrainMesh = new THREE.Mesh(terrainGeo, mats.terrain);
  terrainMesh.receiveShadow = true;
  terrainMesh.userData.surface = 'dirt';
  group.add(terrainMesh);
  shootableMeshes.push(terrainMesh);

  // Winding cobblestone road hugging terrain
  const roadSegments = 48;
  const roadLength = 128;
  const roadGeo = trackGeo(new THREE.PlaneGeometry(6.4, roadLength, 6, roadSegments));
  roadGeo.rotateX(-Math.PI / 2);
  const rPos = roadGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const localX = rPos.getX(i);
    const vz = rPos.getZ(i);
    const wx = roadCenterX(vz) + localX;
    rPos.setX(i, wx);
    rPos.setY(i, groundHeightAt(wx, vz) + 0.04);
  }
  roadGeo.computeVertexNormals();
  const roadMesh = new THREE.Mesh(roadGeo, mats.cobble);
  roadMesh.receiveShadow = true;
  roadMesh.userData.surface = 'stone';
  group.add(roadMesh);
  shootableMeshes.push(roadMesh);

  // =========================================================================
  // 2. RUINED NORMANDY CHURCH & BELL TOWER (HERO LANDMARK, X: 22, Z: -14)
  // =========================================================================
  const buildRuinedChurch = (cx: number, cz: number) => {
    const church = new THREE.Group();
    const gy = groundHeightAt(cx, cz) - 0.15;

    // Bell Tower base (4 walls with open West arch entrance)
    addBoxObstacle(cx, gy, cz - 3.6, 7.6, 13.5, 0.9, mats.stoneWall, 'stone', church);
    addBoxObstacle(cx + 3.4, gy, cz, 0.9, 12.2, 7.6, mats.stoneWall, 'stone', church);
    addBoxObstacle(cx, gy, cz + 3.6, 7.6, 10.8, 0.9, mats.stoneWall, 'stone', church);
    // West wall split for doorway
    addBoxObstacle(cx - 3.4, gy, cz - 2.3, 0.9, 11.4, 2.8, mats.stoneWall, 'stone', church);
    addBoxObstacle(cx - 3.4, gy, cz + 2.3, 0.9, 9.8, 2.8, mats.stoneWall, 'stone', church);
    addBoxObstacle(cx - 3.4, gy + 3.2, cz, 0.9, 6.2, 2.4, mats.stoneWall, 'stone', church, false);

    // Jagged ruined spire crown & charred wooden belfry beams
    const spire = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(4.3, 5.2, 4)),
      mats.darkWood,
    );
    spire.position.set(cx + 0.4, gy + 15.2, cz - 0.3);
    spire.rotation.y = Math.PI / 4;
    spire.rotation.z = 0.09;
    spire.castShadow = !isSoftwareGl;
    spire.userData.surface = 'wood';
    church.add(spire);

    // Timber crossbeams jutting from ruins
    for (let i = 0; i < 4; i++) {
      const beam = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(7.2, 0.28, 0.28)),
        mats.darkWood,
      );
      beam.position.set(cx, gy + 5.8 + i * 1.4, cz - 2.2 + i * 1.3);
      beam.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.14;
      beam.castShadow = !isSoftwareGl;
      church.add(beam);
    }

    // Attached ruined nave wall extending South
    addBoxObstacle(cx + 2.6, gy, cz + 8.4, 0.8, 4.4, 9.2, mats.stoneWall, 'stone', church);
    addBoxObstacle(cx - 2.6, gy, cz + 10.2, 0.8, 2.6, 5.2, mats.stoneWall, 'stone', church);

    // Rubble mound next to nave
    const rubbleGeo = trackGeo(new THREE.DodecahedronGeometry(2.1, 1));
    const rubble = new THREE.Mesh(rubbleGeo, mats.stoneWall);
    rubble.scale.set(1.5, 0.55, 1.3);
    rubble.position.set(cx - 2.2, gy + 0.5, cz + 6.0);
    rubble.castShadow = !isSoftwareGl;
    rubble.receiveShadow = true;
    rubble.userData.surface = 'stone';
    church.add(rubble);
    shootableMeshes.push(rubble);

    group.add(church);
    smokeEmitters.push({ x: cx + 0.5, y: gy + 10.5, z: cz - 1.2, radius: 2.2 });

    coverNodes.push(
      { x: cx - 4.9, z: cz - 2.4, coverNormalX: -1, coverNormalZ: 0, occupiedBy: null },
      { x: cx - 4.9, z: cz + 2.6, coverNormalX: -1, coverNormalZ: 0, occupiedBy: null },
      { x: cx - 3.9, z: cz + 10.2, coverNormalX: -1, coverNormalZ: 0, occupiedBy: null },
    );
  };
  buildRuinedChurch(22, -14);

  // =========================================================================
  // 3. BOMBED EUROPEAN VILLAGE STONE HOUSES (4 COMPOSITE RUINS)
  // =========================================================================
  const buildRuinedHouse = (
    hx: number,
    hz: number,
    w: number,
    d: number,
    rotY: number,
    tallHeight: number,
  ) => {
    const gy = groundHeightAt(hx, hz) - 0.15;
    const hw = w * 0.5;
    const hd = d * 0.5;
    const t = 0.65;

    // Back wall (full height)
    addBoxObstacle(hx, gy, hz - hd, w, tallHeight, t, mats.ruinedPlaster, 'stone', group, true, rotY);
    // Left wall (partially bombed)
    addBoxObstacle(hx - hw, gy, hz, t, tallHeight * 0.72, d, mats.stoneWall, 'stone', group, true, rotY);
    // Right wall (broken half wall with window gap)
    addBoxObstacle(hx + hw, gy, hz - hd * 0.45, t, tallHeight * 0.85, d * 0.42, mats.stoneWall, 'stone', group, true, rotY);
    addBoxObstacle(hx + hw, gy, hz + hd * 0.55, t, 1.55, d * 0.42, mats.stoneWall, 'stone', group, true, rotY);
    // Front low cover wall with doorway opening
    addBoxObstacle(hx - hw * 0.52, gy, hz + hd, w * 0.42, 2.35, t, mats.ruinedPlaster, 'stone', group, true, rotY);
    addBoxObstacle(hx + hw * 0.52, gy, hz + hd, w * 0.36, 1.45, t, mats.ruinedPlaster, 'stone', group, true, rotY);

    // Interior floorboards & collapsed roof rafters (visual detail)
    const floor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w - 0.9, 0.16, d - 0.9)),
      mats.trenchWood,
    );
    floor.position.set(hx, gy + 0.12, hz);
    floor.receiveShadow = true;
    floor.userData.surface = 'wood';
    group.add(floor);

    for (let i = 0; i < 3; i++) {
      const rafter = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(w * 0.88, 0.22, 0.22)),
        mats.darkWood,
      );
      rafter.position.set(hx, gy + tallHeight * 0.66 - i * 0.35, hz - hd * 0.5 + i * 1.8);
      rafter.rotation.z = 0.18 * (i % 2 === 0 ? 1 : -1);
      rafter.castShadow = !isSoftwareGl;
      group.add(rafter);
    }

    // Cover nodes around house corners
    coverNodes.push(
      { x: hx, z: hz + hd + 1.55, coverNormalX: 0, coverNormalZ: 1, occupiedBy: null },
      { x: hx + hw + 1.55, z: hz + hd * 0.4, coverNormalX: 1, coverNormalZ: 0, occupiedBy: null },
      { x: hx - hw - 1.55, z: hz - hd * 0.2, coverNormalX: -1, coverNormalZ: 0, occupiedBy: null },
    );
  };

  buildRuinedHouse(-21, -13, 9.5, 8.2, 0, 6.4);
  buildRuinedHouse(-22, 13, 8.8, 7.6, 0, 5.8);
  buildRuinedHouse(21, 14, 9.2, 7.8, 0, 6.0);
  buildRuinedHouse(-4, -33, 10.5, 7.2, 0, 5.4);

  // =========================================================================
  // 4. DISABLED WWII TANK WRECK (CENTER-WEST CROSSROADS, X: -7.5, Z: 1.5)
  // =========================================================================
  const buildTankWreck = (tx: number, tz: number, yaw: number) => {
    const tank = new THREE.Group();
    const gy = groundHeightAt(tx, tz);
    tank.position.set(tx, gy, tz);
    tank.rotation.y = yaw;

    // Armored lower hull & sloped glacis
    const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 1.35, 6.1)), mats.tankArmor);
    hull.position.y = 1.05;
    hull.castShadow = !isSoftwareGl;
    hull.receiveShadow = true;
    tank.add(hull);

    const glacis = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.15, 0.9, 1.5)), mats.tankArmor);
    glacis.position.set(0, 1.12, 3.1);
    glacis.rotation.x = 0.55;
    glacis.castShadow = !isSoftwareGl;
    tank.add(glacis);

    // Left & right tracks + bogie wheels
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.68, 0.95, 6.2)),
        mats.rustedMetal,
      );
      track.position.set(side * 1.58, 0.55, 0);
      track.castShadow = !isSoftwareGl;
      track.receiveShadow = true;
      tank.add(track);
    }

    // Turret rotated slightly off-axis
    const turret = new THREE.Group();
    turret.position.set(0, 1.98, -0.2);
    turret.rotation.y = 0.42;

    const turretBody = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.18, 1.38, 0.96, 8)),
      mats.tankArmor,
    );
    turretBody.castShadow = !isSoftwareGl;
    turretBody.receiveShadow = true;
    turret.add(turretBody);

    const cupola = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.42, 0.46, 0.34, 8)),
      mats.rustedMetal,
    );
    cupola.position.set(-0.35, 0.58, -0.25);
    turret.add(cupola);

    // Main 75mm cannon barrel + muzzle brake
    const barrel = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 4.3, 10)),
      mats.gunMetal,
    );
    barrel.rotation.x = Math.PI / 2 - 0.08;
    barrel.position.set(0, 0.08, 2.7);
    barrel.castShadow = !isSoftwareGl;
    turret.add(barrel);

    const muzzleBrake = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.19, 0.19, 0.42, 8)),
      mats.rustedMetal,
    );
    muzzleBrake.rotation.x = Math.PI / 2 - 0.08;
    muzzleBrake.position.set(0, 0.24, 4.82);
    turret.add(muzzleBrake);

    tank.add(turret);
    tagSurface(tank, 'metal');
    group.add(tank);
    tank.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) shootableMeshes.push(c);
    });

    // World AABB collider for tank hull
    colliders.push({
      minX: tx - 2.6,
      maxX: tx + 2.6,
      minZ: tz - 3.3,
      maxZ: tz + 3.3,
      maxY: gy + 2.6,
    });

    smokeEmitters.push({ x: tx - 0.4, y: gy + 2.1, z: tz - 0.8, radius: 1.5 });
    coverNodes.push(
      { x: tx - 3.5, z: tz, coverNormalX: -1, coverNormalZ: 0, occupiedBy: null },
      { x: tx + 3.5, z: tz, coverNormalX: 1, coverNormalZ: 0, occupiedBy: null },
      { x: tx, z: tz + 4.2, coverNormalX: 0, coverNormalZ: 1, occupiedBy: null },
    );
  };
  buildTankWreck(-7.5, 1.8, 0.38);

  // Flickering warm ember light inside smoking tank engine deck
  const wreckLight = new THREE.PointLight(0xff6b24, 3.6, 18, 1.7);
  wreckLight.position.set(-7.8, groundHeightAt(-7.5, 1.8) + 2.4, 1.2);
  group.add(wreckLight);

  // Second Burning WWII Military Halftrack / Supply Truck Wreck (East flank, X: 14, Z: -4)
  const buildHalftrackWreck = (wx: number, wz: number, yaw: number) => {
    const truck = new THREE.Group();
    const gy = groundHeightAt(wx, wz);
    truck.position.set(wx, gy, wz);
    truck.rotation.y = yaw;

    const chassis = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.3, 0.9, 5.2)), mats.rustedMetal);
    chassis.position.y = 0.85;
    chassis.castShadow = !isSoftwareGl;
    chassis.receiveShadow = true;
    truck.add(chassis);

    const cab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.15, 1.2, 1.6)), mats.tankArmor);
    cab.position.set(0, 1.65, 1.15);
    cab.castShadow = !isSoftwareGl;
    truck.add(cab);

    const hood = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.7, 0.82, 1.25)), mats.tankArmor);
    hood.position.set(0, 1.32, 2.3);
    truck.add(hood);

    const bedSideL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.85, 3.0)), mats.darkWood);
    bedSideL.position.set(-1.08, 1.62, -1.1);
    truck.add(bedSideL);
    const bedSideR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.85, 3.0)), mats.darkWood);
    bedSideR.position.set(1.08, 1.62, -1.1);
    truck.add(bedSideR);

    const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.54, 0.54, 0.36, 10));
    wheelGeo.rotateZ(Math.PI / 2);
    for (const sx of [-1.15, 1.15]) {
      for (const sz of [-1.6, 1.85]) {
        const w = new THREE.Mesh(wheelGeo, mats.leather);
        w.position.set(sx, 0.54, sz);
        truck.add(w);
      }
    }

    tagSurface(truck, 'metal');
    group.add(truck);
    truck.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) shootableMeshes.push(c);
    });

    colliders.push({
      minX: wx - 2.1,
      maxX: wx + 2.1,
      minZ: wz - 2.8,
      maxZ: wz + 2.8,
      maxY: gy + 2.4,
    });
    smokeEmitters.push({ x: wx, y: gy + 1.85, z: wz + 1.6, radius: 1.4 });
    coverNodes.push(
      { x: wx - 2.9, z: wz, coverNormalX: -1, coverNormalZ: 0, occupiedBy: null },
      { x: wx + 2.9, z: wz, coverNormalX: 1, coverNormalZ: 0, occupiedBy: null },
    );
  };
  buildHalftrackWreck(14.5, -4.5, -0.52);

  // Volumetric-Feel Golden Sun God-Ray Shafts Piercing the Cloudy War Sky
  const rayMat = new THREE.MeshBasicMaterial({
    map: mats.godRayTexture,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const rayGeo = trackGeo(new THREE.PlaneGeometry(14, 58));
  const raySpots: Array<[number, number, number]> = [
    [-10, 0, 0.2],
    [16, -12, -0.35],
    [3, 14, 0.55],
    [-22, -16, -0.15],
  ];
  for (const [rx, rz, rotY] of raySpots) {
    const gy = groundHeightAt(rx, rz);
    const beamGroup = new THREE.Group();
    beamGroup.position.set(rx, gy + 20, rz);
    beamGroup.rotation.set(0.28, rotY, -0.38);
    const p1 = new THREE.Mesh(rayGeo, rayMat);
    const p2 = new THREE.Mesh(rayGeo, rayMat);
    p2.rotation.y = Math.PI / 2;
    beamGroup.add(p1, p2);
    group.add(beamGroup);
  }

  // =========================================================================
  // 5. SANDBAG BUNKERS, TRENCH REVETMENTS, STONE WALLS & SUPPLY CRATES
  // =========================================================================
  const buildSandbagWall = (
    sx: number,
    sz: number,
    length: number,
    rotY: number,
    rows = 3,
  ) => {
    const gy = groundHeightAt(sx, sz);
    const bagGroup = new THREE.Group();
    bagGroup.position.set(sx, gy, sz);
    bagGroup.rotation.y = rotY;

    const bagW = 0.88;
    const bagH = 0.34;
    const bagD = 0.56;
    const count = Math.max(2, Math.round(length / (bagW * 0.92)));
    const bagGeo = trackGeo(new THREE.BoxGeometry(bagW, bagH, bagD));

    for (let r = 0; r < rows; r++) {
      const rowOffset = (r % 2) * (bagW * 0.42);
      for (let i = 0; i < count; i++) {
        const bx = (i - (count - 1) * 0.5) * (bagW * 0.92) + rowOffset - (r % 2) * 0.2;
        const bag = new THREE.Mesh(bagGeo, mats.sandbag);
        bag.position.set(bx, r * (bagH * 0.92) + bagH * 0.46, (r % 2) * 0.04);
        bag.scale.set(1, 0.92 + ((i * 7 + r) % 3) * 0.06, 1);
        bag.castShadow = !isSoftwareGl;
        bag.receiveShadow = true;
        bag.userData.surface = 'dirt';
        bagGroup.add(bag);
        shootableMeshes.push(bag);
      }
    }
    group.add(bagGroup);

    const cos = Math.abs(Math.cos(rotY));
    const sin = Math.abs(Math.sin(rotY));
    const halfW = (length * cos + 0.8 * sin) * 0.5;
    const halfD = (length * sin + 0.8 * cos) * 0.5;
    colliders.push({
      minX: sx - halfW,
      maxX: sx + halfW,
      minZ: sz - halfD,
      maxZ: sz + halfD,
      maxY: gy + rows * bagH,
    });

    const nx = -Math.sin(rotY);
    const nz = Math.cos(rotY);
    coverNodes.push(
      { x: sx + nx * 1.4, z: sz + nz * 1.4, coverNormalX: nx, coverNormalZ: nz, occupiedBy: null },
      { x: sx - nx * 1.4, z: sz - nz * 1.4, coverNormalX: -nx, coverNormalZ: -nz, occupiedBy: null },
    );
  };

  // South & North trench sandbag parapets
  buildSandbagWall(-11, 22.4, 8.2, 0.04, 3);
  buildSandbagWall(10, 22.6, 8.2, -0.05, 3);
  buildSandbagWall(-10, -22.5, 8.4, -0.04, 3);
  buildSandbagWall(11, -22.2, 8.0, 0.06, 3);

  // Mid-field tactical sandbag positions & roadblock
  buildSandbagWall(8.5, 3.2, 6.4, -0.22, 3);
  buildSandbagWall(-1.8, -8.5, 5.6, 0.14, 3);
  buildSandbagWall(4.8, 12.8, 5.2, 0.35, 3);
  buildSandbagWall(-12.5, -2.5, 5.4, 1.38, 3);
  buildSandbagWall(14.5, -2.0, 5.2, -1.42, 3);

  // Timber trench duckboards & wooden revetment walls
  for (const tz of [-25, 25]) {
    for (let x = -18; x <= 18; x += 4.5) {
      if (Math.abs(x - roadCenterX(tz)) < 4.0) continue;
      const gy = groundHeightAt(x, tz);
      const duckboard = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(3.8, 0.12, 1.7)),
        mats.trenchWood,
      );
      duckboard.position.set(x, gy + 0.06, tz);
      duckboard.receiveShadow = true;
      duckboard.userData.surface = 'wood';
      group.add(duckboard);
    }
  }

  // Low Normandy stone village garden walls
  addBoxObstacle(10.5, groundHeightAt(10.5, -11) - 0.1, -11, 7.2, 1.35, 0.65, mats.stoneWall, 'stone');
  addBoxObstacle(-11.5, groundHeightAt(-11.5, 11) - 0.1, 11, 6.8, 1.35, 0.65, mats.stoneWall, 'stone');
  addBoxObstacle(12.2, groundHeightAt(12.2, 22) - 0.1, 22, 0.65, 1.45, 6.4, mats.stoneWall, 'stone');
  addBoxObstacle(-14.2, groundHeightAt(-14.2, -21) - 0.1, -21, 0.65, 1.45, 6.2, mats.stoneWall, 'stone');

  // Wooden military ammo crates clusters (classic WWII courtyard cover)
  const cratePositions: Array<[number, number, number]> = [
    [7.2, 4.6, 0.2],
    [-9.5, 19.8, -0.3],
    [13.4, -13.2, 0.5],
    [-15.2, 6.2, -0.2],
    [3.5, -18.5, 0.4],
    [1.8, 7.2, -0.18],
    [-3.6, 15.8, 0.25],
    [-8.4, -12.6, 0.12],
  ];
  for (const [cx, cz, rot] of cratePositions) {
    const gy = groundHeightAt(cx, cz);
    addBoxObstacle(cx, gy, cz, 1.45, 1.08, 1.05, mats.trenchWood, 'wood', group, true, rot);
    addBoxObstacle(cx + 0.22, gy + 1.08, cz - 0.08, 0.95, 0.74, 0.78, mats.darkWood, 'wood', group, false, rot + 0.28);
  }

  // =========================================================================
  // 6. INSTANCED TALL EUROPEAN PINE FOREST & BOULDERS (PERIMETER + GROVES)
  // =========================================================================
  const treeCoords: Array<{ x: number; z: number; scale: number; tint: number }> = [];
  let seed = 4401944;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Dense perimeter forest ring + distant ridge pines (130 trees in 4 instanced draws!)
  for (let i = 0; i < 130; i++) {
    const angle = (i / 130) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const dist = i < 48 ? 44 + rand() * 14 : 58 + rand() * 44;
    const tx = Math.cos(angle) * dist;
    const tz = Math.sin(angle) * dist;
    if (Math.abs(tx - roadCenterX(tz)) < 5.5 && Math.abs(tz) < 58) continue;
    treeCoords.push({
      x: tx,
      z: tz,
      scale: 0.82 + rand() * 0.65,
      tint: 0.8 + rand() * 0.35,
    });
  }

  // A few tall landmark pine trees inside the village outskirts
  const innerTrees: Array<[number, number, number]> = [
    [-31, -24, 1.18],
    [31, -26, 1.25],
    [-32, 24, 1.12],
    [32, 25, 1.2],
    [-34, 0, 1.15],
    [34, 2, 1.22],
    [16, -29, 1.05],
    [-16, 31, 1.08],
  ];
  for (const [tx, tz, sc] of innerTrees) {
    treeCoords.push({ x: tx, z: tz, scale: sc, tint: 0.92 });
    colliders.push({
      minX: tx - 0.65,
      maxX: tx + 0.65,
      minZ: tz - 0.65,
      maxZ: tz + 0.65,
      maxY: groundHeightAt(tx, tz) + 8,
    });
  }

  const treeCount = treeCoords.length;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.52, 6.2, 7));
  const tier1Geo = trackGeo(new THREE.ConeGeometry(2.8, 5.2, 7));
  const tier2Geo = trackGeo(new THREE.ConeGeometry(2.25, 4.8, 7));
  const tier3Geo = trackGeo(new THREE.ConeGeometry(1.55, 4.0, 7));

  const trunkInst = new THREE.InstancedMesh(trunkGeo, mats.bark, treeCount);
  const tier1Inst = new THREE.InstancedMesh(tier1Geo, mats.pineFoliage, treeCount);
  const tier2Inst = new THREE.InstancedMesh(tier2Geo, mats.pineFoliage, treeCount);
  const tier3Inst = new THREE.InstancedMesh(tier3Geo, mats.pineFoliage, treeCount);

  trunkInst.castShadow = !isSoftwareGl;
  tier1Inst.castShadow = !isSoftwareGl;
  tier2Inst.castShadow = !isSoftwareGl;
  trunkInst.receiveShadow = true;
  tier1Inst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  for (let i = 0; i < treeCount; i++) {
    const tr = treeCoords[i];
    const gy = groundHeightAt(tr.x, tr.z) - 0.35;
    const s = tr.scale;

    dummy.position.set(tr.x, gy + 3.1 * s, tr.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tr.x, gy + 5.6 * s, tr.z);
    dummy.updateMatrix();
    tier1Inst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tr.x, gy + 8.2 * s, tr.z);
    dummy.updateMatrix();
    tier2Inst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tr.x, gy + 10.6 * s, tr.z);
    dummy.updateMatrix();
    tier3Inst.setMatrixAt(i, dummy.matrix);

    color.setRGB(0.24 * tr.tint, 0.32 * tr.tint, 0.2 * tr.tint);
    tier1Inst.setColorAt(i, color);
    tier2Inst.setColorAt(i, color);
    tier3Inst.setColorAt(i, color);
  }

  for (const inst of [trunkInst, tier1Inst, tier2Inst, tier3Inst]) {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.userData.surface = 'wood';
    group.add(inst);
  }

  // Natural perimeter rocky outcrops & dragon's-teeth antitank blocks
  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.4, 0));
  const rockCount = 44;
  const rockInst = new THREE.InstancedMesh(rockGeo, mats.stoneWall, rockCount);
  rockInst.castShadow = !isSoftwareGl;
  rockInst.receiveShadow = true;
  for (let i = 0; i < rockCount; i++) {
    const a = (i / rockCount) * Math.PI * 2;
    const dist = 46 + rand() * 8;
    const rx = Math.cos(a) * dist;
    const rz = Math.sin(a) * dist;
    const gy = groundHeightAt(rx, rz);
    dummy.position.set(rx, gy + 0.55, rz);
    dummy.rotation.set(rand(), rand() * Math.PI, rand());
    dummy.scale.set(1 + rand() * 1.4, 0.65 + rand() * 0.9, 1 + rand() * 1.4);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
  }
  rockInst.instanceMatrix.needsUpdate = true;
  rockInst.computeBoundingSphere();
  rockInst.userData.surface = 'stone';
  group.add(rockInst);

  return {
    group,
    shootableMeshes,
    colliders,
    coverNodes,
    smokeEmitters,
    wreckLight,
    playableRadius: PLAYABLE_HALF_EXTENT,
    groundHeightAt,
    isOnCobbleRoad: (x: number, z: number) => Math.abs(x - roadCenterX(z)) < 3.6,
    dispose: () => {
      rayMat.dispose();
      for (const g of geometries) g.dispose();
    },
  };
}
