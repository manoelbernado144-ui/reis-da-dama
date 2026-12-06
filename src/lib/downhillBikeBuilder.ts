import * as THREE from 'three';
import {
  createBrakeRotorTexture,
  createCarbonFiberPbrTextures,
  createRiderJerseyTexture,
  createTireTreadTextures,
} from './downhillPbrAssets';

export interface BikeThemeConfig {
  accentHex: number;
  accentCss: string;
  helmetPrimaryHex: number;
  jerseyPrimaryCss: string;
  riderNumber: string;
  goldStanchions: boolean;
}

export interface ProDownhillBikeRig {
  root: THREE.Group;
  leanGroup: THREE.Group;
  chassisGroup: THREE.Group;
  forkPivot: THREE.Group;
  forkLowersGroup: THREE.Group;
  frontWheel: THREE.Group;
  rearSwingarmGroup: THREE.Group;
  rearWheel: THREE.Group;
  rockerLink: THREE.Group;
  rearShockCoil: THREE.Mesh;
  rearShockShaft: THREE.Mesh;
  crankGroup: THREE.Group;
  leftPedal: THREE.Group;
  rightPedal: THREE.Group;
  chainUpper: THREE.Mesh;
  chainLower: THREE.Mesh;
  // Articulated Rider joints
  riderHipGroup: THREE.Group;
  riderTorsoGroup: THREE.Group;
  riderHeadGroup: THREE.Group;
  leftUpperArm: THREE.Group;
  leftForearm: THREE.Group;
  rightUpperArm: THREE.Group;
  rightForearm: THREE.Group;
  leftThigh: THREE.Group;
  leftShin: THREE.Group;
  rightThigh: THREE.Group;
  rightShin: THREE.Group;
  // FX & Shadows
  brakeLedMat: THREE.MeshStandardMaterial;
  boostGroup: THREE.Group;
  boostCones: THREE.Mesh[];
  contactShadow: THREE.Mesh;
}

export interface BikeRigUpdateInput {
  x: number;
  y: number;
  z: number;
  heading: number;
  lean: number;
  pitch: number;
  steerRad: number;
  wheelSpin: number;
  pedalPhase: number;
  pedalingBlend: number; // 0 = level attack stance, 1 = active pedaling
  frontComp: number; // -0.04..0.22 (negative = airborne extension, positive = compression)
  rearComp: number; // -0.04..0.22
  braking: boolean;
  nitroActive: boolean;
  heightAboveGround: number;
}

// Reusable scratch objects (zero per-frame GC allocations)
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _shoulder = new THREE.Vector3();
const _grip = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _foot = new THREE.Vector3();

/**
 * Creates a procedural helical coil spring curve for the rear DH shock absorber.
 */
class HelixCurve extends THREE.Curve<THREE.Vector3> {
  private radius: number;
  private height: number;
  private turns: number;

  constructor(radius: number, height: number, turns: number) {
    super();
    this.radius = radius;
    this.height = height;
    this.turns = turns;
  }

  public getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const angle = t * Math.PI * 2 * this.turns;
    return optionalTarget.set(
      Math.cos(angle) * this.radius,
      (t - 0.5) * this.height,
      Math.sin(angle) * this.radius
    );
  }
}

/**
 * Helper to place a tapered cylinder tube cleanly between two 3D points.
 */
function createTubeBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  rTop: number,
  rBottom: number,
  material: THREE.Material,
  radialSegments = 12
): THREE.Mesh {
  const diff = new THREE.Vector3().subVectors(b, a);
  const len = diff.length();
  const geo = new THREE.CylinderGeometry(rTop, rBottom, len, radialSegments);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).addScaledVector(diff, 0.5);
  mesh.quaternion.setFromUnitVectors(_up, diff.clone().normalize());
  return mesh;
}

/**
 * Builds an ultra-detailed 3D Downhill MTB Bike (matte carbon fiber + metallic gold hardware,
 * dual-crown Kashima fork, working rear coil shock & swingarm, vented brake discs + calipers,
 * wide riser bars with lock-on grips, crankset + chainring + cassette + visible chain,
 * knobby 3D tread tires) paired with a fully articulated 3D Downhill Cyclist Avatar
 * (full-face helmet, mirrored gold goggles visor, gloves, racing jersey, dynamic posture).
 */
export function createProDownhillBikeRig(
  theme: BikeThemeConfig,
  shadowTex: THREE.Texture,
  maxAniso: number,
  enableShadows: boolean
): ProDownhillBikeRig {
  const root = new THREE.Group();
  const leanGroup = new THREE.Group();
  root.add(leanGroup);

  const chassisGroup = new THREE.Group();
  leanGroup.add(chassisGroup);

  const setShadow = (o: THREE.Object3D, receive = true) => {
    o.castShadow = enableShadows;
    o.receiveShadow = enableShadows && receive;
  };

  // Grounded contact shadow beneath bike
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 3.1),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  // ========================================================================
  // PBR MATERIALS (MATTE CARBON FIBER, METALLIC GOLD, MIRRORED VISOR, ETC.)
  // ========================================================================
  const carbonTex = createCarbonFiberPbrTextures(maxAniso);
  const tireTex = createTireTreadTextures(maxAniso);
  const rotorTex = createBrakeRotorTexture(maxAniso);
  const jerseyTex = createRiderJerseyTexture(
    theme.jerseyPrimaryCss,
    theme.accentCss,
    theme.riderNumber,
    maxAniso
  );

  const carbonFrameMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a1c21,
    map: carbonTex.map,
    bumpMap: carbonTex.bumpMap,
    bumpScale: 0.008,
    roughnessMap: carbonTex.roughnessMap,
    roughness: 0.44,
    metalness: 0.18,
    clearcoat: 0.32,
    clearcoatRoughness: 0.36,
  });

  const metallicGoldMat = new THREE.MeshPhysicalMaterial({
    color: theme.accentHex,
    metalness: 0.94,
    roughness: 0.18,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });

  const kashimaGoldMat = new THREE.MeshPhysicalMaterial({
    color: theme.goldStanchions ? 0xdba028 : 0xd4a12a,
    metalness: 0.96,
    roughness: 0.12,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
  });

  const anodizedBlackMat = new THREE.MeshStandardMaterial({
    color: 0x13161b,
    metalness: 0.72,
    roughness: 0.32,
  });

  const brushedSteelMat = new THREE.MeshStandardMaterial({
    color: 0xd4dbe4,
    metalness: 0.92,
    roughness: 0.24,
  });

  const gripRubberMat = new THREE.MeshStandardMaterial({
    color: 0x121316,
    roughness: 0.94,
    metalness: 0.02,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tireTex.map,
    bumpMap: tireTex.bumpMap,
    bumpScale: 0.026,
    roughness: 0.88,
    metalness: 0.04,
  });

  const knobRubberMat = new THREE.MeshStandardMaterial({
    color: 0x15171b,
    roughness: 0.92,
    metalness: 0.02,
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    map: rotorTex,
    metalness: 0.88,
    roughness: 0.24,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
  });

  const helmetShellMat = new THREE.MeshPhysicalMaterial({
    color: theme.helmetPrimaryHex,
    map: carbonTex.map,
    bumpMap: carbonTex.bumpMap,
    bumpScale: 0.005,
    metalness: 0.35,
    roughness: 0.22,
    clearcoat: 0.95,
    clearcoatRoughness: 0.1,
  });

  // Mirrored metallic gold iridium goggles visor
  const goldMirrorVisorMat = new THREE.MeshPhysicalMaterial({
    color: 0xffca3a,
    metalness: 0.98,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.45,
    iridescenceIOR: 1.4,
  });

  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    roughness: 0.74,
    metalness: 0.05,
  });

  const sleeveMat = new THREE.MeshStandardMaterial({
    color: theme.jerseyPrimaryCss,
    roughness: 0.76,
    metalness: 0.04,
  });

  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    roughness: 0.84,
    metalness: 0.04,
  });

  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x1e222a,
    roughness: 0.48,
    metalness: 0.28,
  });

  const brakeLedMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff1e1e,
    emissiveIntensity: 0.6,
    roughness: 0.2,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff8dc,
    emissiveIntensity: 3.0,
  });

  // ========================================================================
  // 1. KNOBBY 29" MTB WHEEL BUILDER (3D LUGS, CARBON RIM, SPOKES, DISC ROTOR)
  // ========================================================================
  const sharedTireGeo = new THREE.TorusGeometry(0.365, 0.088, 14, 32);
  const sharedRimGeo = new THREE.TorusGeometry(0.305, 0.028, 10, 28);
  const sharedRimDecalGeo = new THREE.TorusGeometry(0.302, 0.031, 6, 8, Math.PI * 0.22);
  const sharedSpokeGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.59, 4);
  const sharedHubGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.145, 12);
  const sharedRotorGeo = new THREE.PlaneGeometry(0.34, 0.34);
  const sharedKnobCenterGeo = new THREE.BoxGeometry(0.052, 0.024, 0.034);
  const sharedKnobSideGeo = new THREE.BoxGeometry(0.026, 0.026, 0.032);

  const buildWheel = (withCassette: boolean): THREE.Group => {
    const wg = new THREE.Group();

    // Main knobby tire carcass
    const tire = new THREE.Mesh(sharedTireGeo, tireMat);
    tire.rotation.y = Math.PI / 2;
    setShadow(tire);
    wg.add(tire);

    // 3D Raised Center & Shoulder Knobby Tread Lugs around outer circumference
    const lugCount = 24;
    const lugR = 0.448;
    const lugGroup = new THREE.Group();
    for (let i = 0; i < lugCount; i++) {
      const a = (i / lugCount) * Math.PI * 2;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);

      // Center paddle knob
      const centerKnob = new THREE.Mesh(sharedKnobCenterGeo, knobRubberMat);
      centerKnob.position.set(0, cosA * lugR, sinA * lugR);
      centerKnob.rotation.x = a;
      lugGroup.add(centerKnob);

      // Alternating aggressive cornering shoulder lugs
      if (i % 2 === 0) {
        const sL = new THREE.Mesh(sharedKnobSideGeo, knobRubberMat);
        sL.position.set(0.062, cosA * (lugR - 0.016), sinA * (lugR - 0.016));
        sL.rotation.x = a;
        sL.rotation.z = -0.35;
        lugGroup.add(sL);

        const sR = new THREE.Mesh(sharedKnobSideGeo, knobRubberMat);
        sR.position.set(-0.062, cosA * (lugR - 0.016), sinA * (lugR - 0.016));
        sR.rotation.x = a;
        sR.rotation.z = 0.35;
        lugGroup.add(sR);
      }
    }
    wg.add(lugGroup);

    // Deep aero carbon rim
    const rim = new THREE.Mesh(sharedRimGeo, carbonFrameMat);
    rim.rotation.y = Math.PI / 2;
    wg.add(rim);

    // Metallic gold rim graphic arcs (3 evenly spaced so high-speed spin is clearly readable!)
    for (let i = 0; i < 3; i++) {
      const decal = new THREE.Mesh(sharedRimDecalGeo, metallicGoldMat);
      decal.rotation.y = Math.PI / 2;
      decal.rotation.x = (i * Math.PI * 2) / 3;
      wg.add(decal);
    }

    // Anodized gold CNC hub
    const hub = new THREE.Mesh(sharedHubGeo, metallicGoldMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(hub);

    // 16 laced stainless-steel spokes (8 pairs crossing left/right hub flanges)
    for (let i = 0; i < 8; i++) {
      const sp = new THREE.Mesh(sharedSpokeGeo, brushedSteelMat);
      sp.rotation.x = (i * Math.PI) / 8;
      sp.rotation.z = i % 2 === 0 ? 0.09 : -0.09;
      wg.add(sp);
    }

    // 203mm Vented Disc Brake Rotor on +X (left) side
    const rotor = new THREE.Mesh(sharedRotorGeo, rotorMat);
    rotor.rotation.y = Math.PI / 2;
    rotor.position.set(0.082, 0, 0);
    wg.add(rotor);

    // Multi-speed Rear Cassette on -X (right) side
    if (withCassette) {
      const cogRadii = [0.115, 0.098, 0.082, 0.068, 0.055];
      cogRadii.forEach((r, idx) => {
        const cog = new THREE.Mesh(
          new THREE.CylinderGeometry(r, r, 0.008, 16),
          idx === 0 ? metallicGoldMat : brushedSteelMat
        );
        cog.rotation.z = Math.PI / 2;
        cog.position.set(-0.072 - idx * 0.011, 0, 0);
        wg.add(cog);
      });
    }

    return wg;
  };

  // ========================================================================
  // 2. HYDROFORMED CARBON-FIBER DH MAIN FRAME + GOLD ACCENTS
  // ========================================================================
  const pBB = new THREE.Vector3(0, 0.47, -0.14); // Bottom bracket
  const pHeadTop = new THREE.Vector3(0, 1.12, 0.56);
  const pHeadBot = new THREE.Vector3(0, 0.94, 0.63);
  const pSeatTop = new THREE.Vector3(0, 0.99, -0.32);
  const pSeatMid = new THREE.Vector3(0, 0.77, -0.24);
  const pDownKnee = new THREE.Vector3(0, 0.56, 0.14);

  // Beefy Head Tube
  const headTube = createTubeBetween(pHeadBot, pHeadTop, 0.054, 0.056, carbonFrameMat, 14);
  setShadow(headTube);
  chassisGroup.add(headTube);

  // Gold Headset Cups (top & bottom of head tube)
  for (const pt of [pHeadTop, pHeadBot]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.022, 14), metallicGoldMat);
    cup.position.copy(pt);
    cup.rotation.x = -0.38;
    chassisGroup.add(cup);
  }

  // Bowed Hydroformed Down Tube (2-segment carbon silhouette) + skid guard
  const downUpper = createTubeBetween(pHeadBot, pDownKnee, 0.054, 0.062, carbonFrameMat, 12);
  const downLower = createTubeBetween(pDownKnee, pBB, 0.062, 0.066, carbonFrameMat, 12);
  setShadow(downUpper);
  setShadow(downLower);
  chassisGroup.add(downUpper, downLower);

  // Metallic Gold Racing Stripe Accent along Down Tube & Top Tube
  const downGoldTrim = createTubeBetween(
    new THREE.Vector3(0, 0.91, 0.56),
    new THREE.Vector3(0, 0.6, 0.18),
    0.016,
    0.018,
    metallicGoldMat,
    8
  );
  downGoldTrim.position.y += 0.042;
  chassisGroup.add(downGoldTrim);

  // Sloped Top Tube + Seatstay Gusset
  const topTube = createTubeBetween(pHeadTop, pSeatTop, 0.044, 0.048, carbonFrameMat, 12);
  setShadow(topTube);
  chassisGroup.add(topTube);

  const topGoldAccent = createTubeBetween(
    new THREE.Vector3(0, 1.11, 0.45),
    new THREE.Vector3(0, 1.03, -0.1),
    0.012,
    0.012,
    metallicGoldMat,
    8
  );
  topGoldAccent.position.y += 0.036;
  chassisGroup.add(topGoldAccent);

  // Seat Tube & Gold Clamp
  const seatTube = createTubeBetween(pBB, pSeatTop, 0.044, 0.048, carbonFrameMat, 12);
  setShadow(seatTube);
  chassisGroup.add(seatTube);

  const seatClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.036, 12), metallicGoldMat);
  seatClamp.position.copy(pSeatTop);
  seatClamp.rotation.x = -0.34;
  chassisGroup.add(seatClamp);

  // Dropper Seatpost + Sculpted DH Saddle + Rear Brake LED
  const seatPost = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 10), kashimaGoldMat);
  seatPost.position.set(0, 1.05, -0.35);
  seatPost.rotation.x = -0.32;
  chassisGroup.add(seatPost);

  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.32), anodizedBlackMat);
  saddle.position.set(0, 1.13, -0.38);
  saddle.rotation.x = -0.14;
  setShadow(saddle);
  chassisGroup.add(saddle);

  const saddleRail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.015, 0.24), metallicGoldMat);
  saddleRail.position.set(0, 1.095, -0.37);
  chassisGroup.add(saddleRail);

  const tailLed = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.045), brakeLedMat);
  tailLed.position.set(0, 1.08, -0.54);
  chassisGroup.add(tailLed);

  // Bottom Bracket Shell & Main Pivot Gold Hardware
  const bbShell = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.17, 14), anodizedBlackMat);
  bbShell.rotation.z = Math.PI / 2;
  bbShell.position.copy(pBB);
  chassisGroup.add(bbShell);

  for (const side of [-0.095, 0.095]) {
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.018, 10), metallicGoldMat);
    bolt.rotation.z = Math.PI / 2;
    bolt.position.set(side, pBB.y, pBB.z);
    chassisGroup.add(bolt);
  }

  // ========================================================================
  // 3. WORKING REAR SUSPENSION: PIVOTING SWINGARM + GOLD ROCKER + COIL SHOCK
  // ========================================================================
  const rearSwingarmGroup = new THREE.Group();
  rearSwingarmGroup.position.copy(pBB);
  chassisGroup.add(rearSwingarmGroup);

  const rearWheel = buildWheel(true);
  rearWheel.position.set(0, -0.02, -0.68);
  rearSwingarmGroup.add(rearWheel);

  // Carbon Chainstays & Seatstays
  for (const side of [-0.115, 0.115]) {
    const cs = createTubeBetween(
      new THREE.Vector3(side * 0.72, 0.01, -0.02),
      new THREE.Vector3(side, -0.02, -0.68),
      0.024,
      0.032,
      carbonFrameMat,
      8
    );
    setShadow(cs);
    rearSwingarmGroup.add(cs);

    const ss = createTubeBetween(
      new THREE.Vector3(side, -0.02, -0.68),
      new THREE.Vector3(side * 0.85, 0.36, -0.22),
      0.022,
      0.022,
      carbonFrameMat,
      8
    );
    setShadow(ss);
    rearSwingarmGroup.add(ss);
  }

  // Rear Hydraulic Disc Brake Caliper on +X chainstay
  const rearCaliper = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.085, 0.095), anodizedBlackMat);
  rearCaliper.position.set(0.092, 0.09, -0.58);
  rearSwingarmGroup.add(rearCaliper);
  const rearCaliperCap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 8), metallicGoldMat);
  rearCaliperCap.rotation.z = Math.PI / 2;
  rearCaliperCap.position.set(0.092, 0.09, -0.58);
  rearSwingarmGroup.add(rearCaliperCap);

  // Rear Derailleur Cage on -X (drivetrain) side
  const derailleur = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.14, 0.055), anodizedBlackMat);
  derailleur.position.set(-0.115, -0.14, -0.64);
  derailleur.rotation.x = 0.25;
  rearSwingarmGroup.add(derailleur);
  const jockeyWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.018, 10), metallicGoldMat);
  jockeyWheel.rotation.z = Math.PI / 2;
  jockeyWheel.position.set(-0.115, -0.19, -0.63);
  rearSwingarmGroup.add(jockeyWheel);

  // CNC Metallic Gold Rocker Link (pivots dynamically on seat tube)
  const rockerLink = new THREE.Group();
  rockerLink.position.copy(pSeatMid);
  chassisGroup.add(rockerLink);
  for (const side of [-0.085, 0.085]) {
    const linkArm = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.055, 0.28), metallicGoldMat);
    linkArm.position.set(side, 0.03, -0.05);
    linkArm.rotation.x = 0.25;
    rockerLink.add(linkArm);
  }

  // Rear Coil-Over Suspension Shock Absorber (with Piggyback Reservoir & Helical Gold Spring!)
  const shockGroup = new THREE.Group();
  shockGroup.position.set(0, 0.69, 0.04);
  shockGroup.rotation.x = 1.05;
  chassisGroup.add(shockGroup);

  const shockUpperBody = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.16, 12), anodizedBlackMat);
  shockUpperBody.position.set(0, 0.11, 0);
  shockGroup.add(shockUpperBody);

  // Piggyback nitrogen reservoir with gold dial
  const piggyback = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.13, 10), anodizedBlackMat);
  piggyback.position.set(0, 0.11, 0.052);
  shockGroup.add(piggyback);
  const piggyCap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.024, 10), metallicGoldMat);
  piggyCap.position.set(0, 0.175, 0.052);
  shockGroup.add(piggyCap);

  const rearShockShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.26, 10), kashimaGoldMat);
  rearShockShaft.position.set(0, -0.05, 0);
  shockGroup.add(rearShockShaft);

  // Helical Gold Coil Spring
  const helixGeo = new THREE.TubeGeometry(new HelixCurve(0.046, 0.22, 6.5), 64, 0.011, 6, false);
  const rearShockCoil = new THREE.Mesh(helixGeo, metallicGoldMat);
  rearShockCoil.position.set(0, -0.03, 0);
  shockGroup.add(rearShockCoil);

  // ========================================================================
  // 4. DRIVETRAIN: CRANKSET, GOLD CHAINRING, PEDALS & VISIBLE METALLIC CHAIN
  // ========================================================================
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(pBB);
  chassisGroup.add(crankGroup);

  // Anodized Gold Front Chainring (-X right side)
  const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.012, 20), metallicGoldMat);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.set(-0.092, 0, 0);
  crankGroup.add(chainring);

  const chainringInner = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.016, 12), anodizedBlackMat);
  chainringInner.rotation.z = Math.PI / 2;
  chainringInner.position.set(-0.092, 0, 0);
  crankGroup.add(chainringInner);

  // Left (+X) & Right (-X) Crank Arms + Self-Leveling Platform Pedals
  const buildCrankSide = (side: number, invert: boolean): THREE.Group => {
    const sign = invert ? -1 : 1;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.22, 0.038), anodizedBlackMat);
    arm.position.set(side * 0.125, sign * 0.095, 0);
    crankGroup.add(arm);

    const pedalPivot = new THREE.Group();
    pedalPivot.position.set(side * 0.195, sign * 0.19, 0);
    const pedalBody = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.12), anodizedBlackMat);
    const pedalPin = new THREE.Mesh(new THREE.BoxGeometry(0.116, 0.012, 0.03), metallicGoldMat);
    pedalPivot.add(pedalBody, pedalPin);
    crankGroup.add(pedalPivot);
    return pedalPivot;
  };

  const leftPedal = buildCrankSide(1, false);
  const rightPedal = buildCrankSide(-1, true);

  // Visible Metallic Chain (Upper drive run + lower tension run linking chainring to rear cassette)
  const chainGeo = new THREE.BoxGeometry(0.014, 0.016, 0.69);
  const chainUpper = new THREE.Mesh(chainGeo, brushedSteelMat);
  chainUpper.position.set(-0.095, 0.57, -0.48);
  chassisGroup.add(chainUpper);

  const chainLower = new THREE.Mesh(chainGeo, brushedSteelMat);
  chainLower.position.set(-0.095, 0.33, -0.48);
  chainLower.rotation.x = 0.08;
  chassisGroup.add(chainLower);

  // ========================================================================
  // 5. DUAL-CROWN FRONT SUSPENSION FORK (KASHIMA GOLD STANCHIONS + WORKING LOWERS)
  // ========================================================================
  const forkPivot = new THREE.Group();
  forkPivot.position.set(0, 1.04, 0.59);
  chassisGroup.add(forkPivot);

  // Fork Axis aligned to slack 65° DH head angle
  const forkAxis = new THREE.Group();
  forkAxis.rotation.x = -0.42;
  forkPivot.add(forkAxis);

  // Upper & Lower CNC Dual Crowns + Gold Pinch Bolts
  for (const cy of [0.1, -0.1]) {
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.036, 0.085), anodizedBlackMat);
    crown.position.set(0, cy, 0.02);
    forkAxis.add(crown);

    for (const bx of [-0.125, 0.125]) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.042, 8), metallicGoldMat);
      bolt.position.set(bx, cy, 0.055);
      forkAxis.add(bolt);
    }
  }

  // Kashima Metallic Gold Upper Fork Stanchions (sliding inside lowers!)
  for (const side of [-0.115, 0.115]) {
    const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.56, 12), kashimaGoldMat);
    stanchion.position.set(side, -0.16, 0.02);
    setShadow(stanchion);
    forkAxis.add(stanchion);

    // Anodized gold preload & compression top caps
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.022, 12), metallicGoldMat);
    topCap.position.set(side, 0.135, 0.02);
    forkAxis.add(topCap);
  }

  // Front DH Number Plate + LED Trail Headlamp mounted to crowns
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.22, 0.025), carbonFrameMat);
  frontPlate.position.set(0, 0.02, 0.085);
  forkAxis.add(frontPlate);

  const plateBorder = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.028, 0.03), metallicGoldMat);
  plateBorder.position.set(0, 0.115, 0.086);
  forkAxis.add(plateBorder);

  const headlamp = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.06), headlightMat);
  headlamp.position.set(0, 0.16, 0.09);
  forkAxis.add(headlamp);

  // Telescoping Fork Lowers Group (slides along forkAxis Y when compressing!)
  const forkLowersGroup = new THREE.Group();
  forkLowersGroup.position.set(0, -0.42, 0.02);
  forkAxis.add(forkLowersGroup);

  for (const side of [-0.115, 0.115]) {
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.44, 12), anodizedBlackMat);
    lower.position.set(side, -0.05, 0);
    setShadow(lower);
    forkLowersGroup.add(lower);

    // Dust wiper seal ring at top of lower leg
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.026, 12), gripRubberMat);
    seal.position.set(side, 0.17, 0);
    forkLowersGroup.add(seal);

    // Gold DH Fork Decal Stripe on lower leg
    const decal = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.18, 0.044), metallicGoldMat);
    decal.position.set(side + Math.sign(side) * 0.026, -0.02, 0);
    forkLowersGroup.add(decal);
  }

  // Fork Arch Brace connecting left & right lowers above front tire
  const forkArch = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.022, 8, 16, Math.PI), anodizedBlackMat);
  forkArch.position.set(0, 0.13, 0.025);
  forkLowersGroup.add(forkArch);

  // Front Hydraulic Disc Brake Caliper on +X fork lower
  const frontCaliper = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.088, 0.09), anodizedBlackMat);
  frontCaliper.position.set(0.105, -0.17, -0.085);
  forkLowersGroup.add(frontCaliper);

  // Front Knobby Wheel mounted at bottom axle of fork lowers
  const frontWheel = buildWheel(false);
  frontWheel.position.set(0, -0.23, 0.02);
  forkLowersGroup.add(frontWheel);

  // ========================================================================
  // 6. COCKPIT: CNC GOLD STEM, WIDE CARBON RISER HANDLEBAR, GRIPS & BRAKE LEVERS
  // ========================================================================
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.055, 0.09), metallicGoldMat);
  stem.position.set(0, 0.15, 0.02);
  forkAxis.add(stem);

  const barCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.3, 10), carbonFrameMat);
  barCenter.rotation.z = Math.PI / 2;
  barCenter.position.set(0, 0.17, 0.04);
  forkAxis.add(barCenter);

  // Left & Right Swept Riser Bar Sections + Textured Lock-On Grips + Gold Lock Rings + Brake Levers
  for (const side of [-1, 1]) {
    const barWing = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.34, 10), carbonFrameMat);
    barWing.rotation.z = Math.PI / 2 - side * 0.08;
    barWing.rotation.y = side * 0.12;
    barWing.position.set(side * 0.3, 0.185, 0.015);
    setShadow(barWing, false);
    forkAxis.add(barWing);

    // Knurled rubber grip
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 12), gripRubberMat);
    grip.rotation.z = Math.PI / 2 - side * 0.08;
    grip.rotation.y = side * 0.12;
    grip.position.set(side * 0.42, 0.194, -0.002);
    forkAxis.add(grip);

    // Metallic gold lock-on grip collars (inner & outer)
    for (const offset of [0.345, 0.495]) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 10), metallicGoldMat);
      collar.rotation.z = Math.PI / 2 - side * 0.08;
      collar.position.set(side * offset, 0.192, 0.0);
      forkAxis.add(collar);
    }

    // Hydraulic brake master cylinder & lever blade
    const masterCyl = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.035, 0.048), anodizedBlackMat);
    masterCyl.position.set(side * 0.31, 0.188, 0.036);
    forkAxis.add(masterCyl);

    const leverBlade = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.014, 0.018), metallicGoldMat);
    leverBlade.position.set(side * 0.37, 0.182, 0.052);
    leverBlade.rotation.y = side * 0.22;
    forkAxis.add(leverBlade);
  }

  // ========================================================================
  // 7. ARTICULATED 3D DOWNHILL CYCLIST AVATAR (FULL-FACE HELMET + MIRRORED GOLD VISOR)
  // ========================================================================
  const riderHipGroup = new THREE.Group();
  riderHipGroup.position.set(0, 1.24, -0.26);
  chassisGroup.add(riderHipGroup);

  // Pelvis / Riding Shorts Block
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.22), pantsMat);
  pelvis.position.set(0, 0, 0);
  setShadow(pelvis);
  riderHipGroup.add(pelvis);

  // Articulated Torso Group (pivots from pelvis for aggressive attack lean & jump crouch)
  const riderTorsoGroup = new THREE.Group();
  riderTorsoGroup.position.set(0, 0.08, 0.02);
  riderTorsoGroup.rotation.x = 0.58;
  riderHipGroup.add(riderTorsoGroup);

  // Sculpted Pro Cycling Jersey Torso (tapered chest + broad shoulders)
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.22), jerseyMat);
  chest.position.set(0, 0.27, 0);
  setShadow(chest);
  riderTorsoGroup.add(chest);

  const shoulderPadL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), sleeveMat);
  shoulderPadL.position.set(0.22, 0.46, 0.01);
  const shoulderPadR = shoulderPadL.clone();
  shoulderPadR.position.x = -0.22;
  riderTorsoGroup.add(shoulderPadL, shoulderPadR);

  // Armored Spine / Hydration Pack with Gold Trim
  const spinePack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.4, 0.11), armorMat);
  spinePack.position.set(0, 0.29, -0.14);
  setShadow(spinePack);
  riderTorsoGroup.add(spinePack);

  const packAccent = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.025), metallicGoldMat);
  packAccent.position.set(0, 0.42, -0.195);
  riderTorsoGroup.add(packAccent);

  // Neck Brace / Collar
  const neckBrace = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.032, 8, 16), armorMat);
  neckBrace.rotation.x = Math.PI / 2;
  neckBrace.position.set(0, 0.54, 0.02);
  riderTorsoGroup.add(neckBrace);

  // Head & Full-Face Downhill Helmet + Motocross Goggles + Mirrored Gold Visor
  const riderHeadGroup = new THREE.Group();
  riderHeadGroup.position.set(0, 0.68, 0.04);
  riderHeadGroup.rotation.x = -0.45; // looks forward down the trail!
  riderTorsoGroup.add(riderHeadGroup);

  // Main aerodynamic full-face helmet dome (carbon black with gold racing stripe)
  const helmetDome = new THREE.Mesh(new THREE.SphereGeometry(0.195, 18, 16), helmetShellMat);
  helmetDome.scale.set(0.94, 1.0, 1.12);
  setShadow(helmetDome);
  riderHeadGroup.add(helmetDome);

  // Metallic gold center racing fin/crest along helmet top
  const helmetCrest = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.04, 0.32), metallicGoldMat);
  helmetCrest.position.set(0, 0.185, -0.02);
  helmetCrest.rotation.x = -0.12;
  riderHeadGroup.add(helmetCrest);

  // Aggressive Full-Face Chin Bar + Mouth Vent Grille
  const chinBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.16), helmetShellMat);
  chinBar.position.set(0, -0.085, 0.16);
  chinBar.rotation.x = 0.18;
  setShadow(chinBar);
  riderHeadGroup.add(chinBar);

  const chinVent = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.04), metallicGoldMat);
  chinVent.position.set(0, -0.085, 0.235);
  riderHeadGroup.add(chinVent);

  // Adjustable Moto Peak / Sun Visor above goggles
  const helmetPeak = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.21), helmetShellMat);
  helmetPeak.position.set(0, 0.145, 0.185);
  helmetPeak.rotation.x = -0.22;
  setShadow(helmetPeak);
  riderHeadGroup.add(helmetPeak);

  const peakTrim = new THREE.Mesh(new THREE.BoxGeometry(0.244, 0.012, 0.03), metallicGoldMat);
  peakTrim.position.set(0, 0.168, 0.282);
  riderHeadGroup.add(peakTrim);

  // Motocross Goggles Frame + Elastic Strap + Mirrored Gold Visor Lens
  const goggleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.115, 0.085), anodizedBlackMat);
  goggleFrame.position.set(0, 0.03, 0.182);
  riderHeadGroup.add(goggleFrame);

  // Curved Mirrored Gold Iridium Lens
  const mirrorVisor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.135, 0.135, 0.092, 16, 1, true, -Math.PI * 0.36, Math.PI * 0.72),
    goldMirrorVisorMat
  );
  mirrorVisor.position.set(0, 0.03, 0.11);
  riderHeadGroup.add(mirrorVisor);

  // Goggle strap wrapping around back of helmet
  const goggleStrap = new THREE.Mesh(new THREE.TorusGeometry(0.196, 0.022, 6, 20), metallicGoldMat);
  goggleStrap.rotation.x = Math.PI / 2;
  goggleStrap.scale.set(0.95, 1.12, 1);
  goggleStrap.position.set(0, 0.025, 0);
  riderHeadGroup.add(goggleStrap);

  // ========================================================================
  // 8. ARTICULATED ARMS + ARMORED GLOVES (TRACKING HANDLEBAR GRIPS)
  // ========================================================================
  const buildArm = (side: number): { upper: THREE.Group; forearm: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.23, 0.45, 0.02);

    const upperMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.31, 10), sleeveMat);
    upperMesh.position.set(0, -0.155, 0);
    setShadow(upperMesh);
    upper.add(upperMesh);

    // Armored elbow pad
    const elbowPad = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), armorMat);
    elbowPad.position.set(0, -0.31, -0.01);
    upper.add(elbowPad);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.31, 0);
    upper.add(forearm);

    const foreMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.038, 0.29, 10), sleeveMat);
    foreMesh.position.set(0, -0.145, 0);
    setShadow(foreMesh);
    forearm.add(foreMesh);

    // Armored Cycling Glove with Gold Knuckle Guard
    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.095, 0.068), armorMat);
    glove.position.set(0, -0.31, 0);
    forearm.add(glove);

    const knuckleGuard = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.03, 0.028), metallicGoldMat);
    knuckleGuard.position.set(0, -0.31, 0.028);
    forearm.add(knuckleGuard);

    riderTorsoGroup.add(upper);
    return { upper, forearm };
  };

  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);

  // ========================================================================
  // 9. ARTICULATED LEGS + KNEE PADS + MTB SHOES (2-BONE IK TO CRANK PEDALS)
  // ========================================================================
  const buildLeg = (side: number): { thigh: THREE.Group; shin: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.145, -0.04, 0.01);

    const thighMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.064, 0.42, 10), pantsMat);
    thighMesh.position.set(0, -0.21, 0);
    setShadow(thighMesh);
    thigh.add(thighMesh);

    // Gold side racing stripe on riding pants
    const pantStripe = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.28, 0.04), metallicGoldMat);
    pantStripe.position.set(side * 0.068, -0.18, 0);
    thigh.add(pantStripe);

    // Molded DH Knee Pad
    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), armorMat);
    kneePad.position.set(0, -0.42, 0.03);
    thigh.add(kneePad);

    const shin = new THREE.Group();
    shin.position.set(0, -0.42, 0);
    thigh.add(shin);

    const shinMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.045, 0.4, 10), pantsMat);
    shinMesh.position.set(0, -0.2, 0);
    setShadow(shinMesh);
    shin.add(shinMesh);

    // Flat-pedal MTB Shoe with high-grip sole
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.085, 0.22), armorMat);
    shoe.position.set(0, -0.42, 0.055);
    setShadow(shoe);
    shin.add(shoe);

    const shoeAccent = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.14), metallicGoldMat);
    shoeAccent.position.set(0, -0.435, 0.04);
    shin.add(shoeAccent);

    riderHipGroup.add(thigh);
    return { thigh, shin };
  };

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  // ========================================================================
  // 10. NITRO AERODYNAMIC SLIPSTREAM CONES
  // ========================================================================
  const boostGroup = new THREE.Group();
  boostGroup.visible = false;
  chassisGroup.add(boostGroup);

  const boostMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const boostGeo = new THREE.ConeGeometry(0.14, 1.4, 8);
  boostGeo.rotateX(-Math.PI / 2);
  boostGeo.translate(0, 0, -0.7);

  const boostCones: THREE.Mesh[] = [];
  for (const side of [-0.22, 0.22]) {
    const c = new THREE.Mesh(boostGeo, boostMat);
    c.position.set(side, 0.72, -1.04);
    boostGroup.add(c);
    boostCones.push(c);
  }

  return {
    root,
    leanGroup,
    chassisGroup,
    forkPivot,
    forkLowersGroup,
    frontWheel,
    rearSwingarmGroup,
    rearWheel,
    rockerLink,
    rearShockCoil,
    rearShockShaft,
    crankGroup,
    leftPedal,
    rightPedal,
    chainUpper,
    chainLower,
    riderHipGroup,
    riderTorsoGroup,
    riderHeadGroup,
    leftUpperArm: leftArm.upper,
    leftForearm: leftArm.forearm,
    rightUpperArm: rightArm.upper,
    rightForearm: rightArm.forearm,
    leftThigh: leftLeg.thigh,
    leftShin: leftLeg.shin,
    rightThigh: rightLeg.thigh,
    rightShin: rightLeg.shin,
    brakeLedMat,
    boostGroup,
    boostCones,
    contactShadow,
  };
}

/**
 * Analytic 2-bone planar IK solver in the YZ plane (with slight outward knee/elbow flair)
 * so the rider's knees bend smoothly over the crank pedals and arms track the handlebars.
 */
function solveLimbPitch(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  l1: number,
  l2: number,
  bendForward: boolean
): { upperX: number; lowerX: number; yawZ: number } {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;

  const dist2d = Math.hypot(dy, dz);
  const clamped = Math.min(l1 + l2 - 0.01, Math.max(Math.abs(l1 - l2) + 0.02, dist2d));

  // Angle from straight down (-Y) toward +Z
  const baseAngle = Math.atan2(dz, -dy);

  const cosA = THREE.MathUtils.clamp(
    (l1 * l1 + clamped * clamped - l2 * l2) / (2 * l1 * clamped),
    -1,
    1
  );
  const cosB = THREE.MathUtils.clamp(
    (l1 * l1 + l2 * l2 - clamped * clamped) / (2 * l1 * l2),
    -1,
    1
  );
  const angleA = Math.acos(cosA);
  const angleB = Math.acos(cosB);

  // In our coordinate frame (+Z forward, -Y down), NEGATIVE rotation.x swings -Y toward +Z!
  // Let's verify: (0, -1, 0) rotated by `rx` around X -> y = -cos(rx), z = -sin(rx).
  // So to swing toward +Z (`dz > 0`), `rx` must be NEGATIVE (`-baseAngle`)!
  const upperX = bendForward ? -(baseAngle + angleA) : -(baseAngle - angleA);
  const lowerX = bendForward ? Math.PI - angleB : -(Math.PI - angleB);
  const yawZ = THREE.MathUtils.clamp(Math.atan2(dx, Math.max(0.2, clamped)) * 0.65, -0.45, 0.45);

  return { upperX, lowerX, yawZ };
}

/**
 * Updates bike suspension travel, drivetrain rotation, wheels, brake LED, nitro FX,
 * and full articulated rider kinematics (corner leaning, jump/landing crouch, pedaling).
 */
export function updateProDownhillBikeRig(rig: ProDownhillBikeRig, state: BikeRigUpdateInput): void {
  rig.root.position.set(state.x, state.y, state.z);
  rig.root.rotation.y = state.heading;
  rig.leanGroup.rotation.z = state.lean;
  rig.leanGroup.rotation.x = state.pitch;

  // 1. Working Front & Rear Suspension Kinematics
  const fComp = THREE.MathUtils.clamp(state.frontComp, -0.05, 0.2);
  const rComp = THREE.MathUtils.clamp(state.rearComp, -0.05, 0.2);
  const avgComp = (fComp + rComp) * 0.5;

  // Drop chassis into suspension travel while keeping tires grounded
  rig.chassisGroup.position.y = -avgComp * 0.85;
  // Subtle dive/squat pitch from differential front/rear compression
  rig.chassisGroup.rotation.x = (fComp - rComp) * 0.35;

  // Front fork stanchions plunge into telescoping lowers along fork axis
  rig.forkPivot.rotation.y = state.steerRad;
  rig.forkLowersGroup.position.y = -0.42 + fComp * 0.92;

  // Rear swingarm pivots upward, CNC gold rocker rotates, coil spring compresses!
  rig.rearSwingarmGroup.rotation.x = rComp * 1.15;
  rig.rockerLink.rotation.x = -rComp * 1.55;
  const springScale = Math.max(0.55, 1.0 - rComp * 1.85);
  rig.rearShockCoil.scale.set(1, springScale, 1);
  rig.rearShockCoil.position.y = -0.03 + rComp * 0.22;
  rig.rearShockShaft.position.y = -0.05 + rComp * 0.28;

  // 2. Knobby Wheels & Drivetrain Spin
  rig.frontWheel.rotation.x = state.wheelSpin;
  rig.rearWheel.rotation.x = state.wheelSpin;

  // Blend crank angle smoothly between active pedaling spin & level downhill attack stance
  const effectiveCrankAngle = THREE.MathUtils.lerp(Math.PI * 0.5, state.pedalPhase, state.pedalingBlend);
  rig.crankGroup.rotation.x = effectiveCrankAngle;
  rig.leftPedal.rotation.x = -effectiveCrankAngle;
  rig.rightPedal.rotation.x = -effectiveCrankAngle;

  // Subtle dynamic chain tension tracking rear swingarm articulation
  rig.chainUpper.rotation.x = rComp * 0.32;
  rig.chainLower.rotation.x = 0.08 + rComp * 0.28;

  // 3. Articulated Rider Posture: Corner Leaning, Landing Crouch, & Pedaling IK
  const crouchDrop = avgComp * 0.72 + (state.braking ? 0.06 : 0) + (state.heightAboveGround > 0.3 ? 0.05 : 0);
  const weightShiftZ = state.braking ? -0.1 : state.nitroActive ? 0.08 : -avgComp * 0.28;

  // Rider hips drop & shift laterally into corners
  const riderCornerShiftX = state.steerRad * 0.14;
  rig.riderHipGroup.position.set(riderCornerShiftX, 1.24 - crouchDrop, -0.26 + weightShiftZ);
  rig.riderHipGroup.rotation.z = -state.steerRad * 0.18;

  // Torso tucks lower during high-speed nitro / landing absorption and counter-leans slightly
  const torsoTuck = 0.58 + crouchDrop * 0.85 + (state.nitroActive ? 0.16 : 0);
  rig.riderTorsoGroup.rotation.x = torsoTuck;
  rig.riderTorsoGroup.rotation.z = -state.steerRad * 0.16;

  // Helmeted head tracks turn apex & stabilizes horizon
  rig.riderHeadGroup.rotation.y = state.steerRad * 0.55;
  rig.riderHeadGroup.rotation.x = -torsoTuck * 0.78 + (state.heightAboveGround > 0.4 ? 0.1 : 0);
  rig.riderHeadGroup.rotation.z = -state.lean * 0.42;

  // 4. Leg 2-Bone IK from Rider Hips to Rotating Crank Pedals (in chassisGroup space)
  const crankR = 0.19;
  const bbY = 0.47;
  const bbZ = -0.14;
  const cosC = Math.cos(effectiveCrankAngle);
  const sinC = Math.sin(effectiveCrankAngle);

  // Left pedal (+X): local offset (0.195, +crankR, 0) rotated by effectiveCrankAngle around X
  // y' = +crankR * cosC, z' = +crankR * sinC
  _hip.set(riderCornerShiftX + 0.145, rig.riderHipGroup.position.y - 0.04, rig.riderHipGroup.position.z + 0.01);
  _foot.set(0.195, bbY + crankR * cosC + 0.04, bbZ + crankR * sinC);
  const leftIk = solveLimbPitch(_hip, _foot, 0.42, 0.41, true);
  rig.leftThigh.rotation.set(leftIk.upperX, 0, leftIk.yawZ);
  rig.leftShin.rotation.set(leftIk.lowerX, 0, 0);

  // Right pedal (-X): opposite crank arm (0, -crankR, 0) rotated by effectiveCrankAngle
  _hip.set(riderCornerShiftX - 0.145, rig.riderHipGroup.position.y - 0.04, rig.riderHipGroup.position.z + 0.01);
  _foot.set(-0.195, bbY - crankR * cosC + 0.04, bbZ - crankR * sinC);
  const rightIk = solveLimbPitch(_hip, _foot, 0.42, 0.41, true);
  rig.rightThigh.rotation.set(rightIk.upperX, 0, rightIk.yawZ);
  rig.rightShin.rotation.set(rightIk.lowerX, 0, 0);

  // 5. Articulated Arms Reaching Handlebar Grips (adjusting dynamically with steering & crouch)
  const barSteerSin = Math.sin(state.steerRad);
  const barSteerCos = Math.cos(state.steerRad);
  // Approximate grip positions in chassis space
  const gripBaseY = 1.21;
  const gripBaseZ = 0.51;
  const gripHalfW = 0.41;

  // Shoulder approximation in chassis space (accounting for torso pitch)
  const shoulderY = rig.riderHipGroup.position.y + 0.08 + Math.cos(torsoTuck) * 0.45;
  const shoulderZ = rig.riderHipGroup.position.z + 0.02 + Math.sin(torsoTuck) * 0.45;

  // Left arm (+X)
  _shoulder.set(riderCornerShiftX + 0.23, shoulderY, shoulderZ);
  _grip.set(gripHalfW * barSteerCos, gripBaseY, gripBaseZ - gripHalfW * barSteerSin);
  const leftArmIk = solveLimbPitch(_shoulder, _grip, 0.31, 0.3, false);
  rig.leftUpperArm.rotation.set(leftArmIk.upperX - torsoTuck, 0, leftArmIk.yawZ + 0.14);
  rig.leftForearm.rotation.set(leftArmIk.lowerX, 0, -0.08);

  // Right arm (-X)
  _shoulder.set(riderCornerShiftX - 0.23, shoulderY, shoulderZ);
  _grip.set(-gripHalfW * barSteerCos, gripBaseY, gripBaseZ + gripHalfW * barSteerSin);
  const rightArmIk = solveLimbPitch(_shoulder, _grip, 0.31, 0.3, false);
  rig.rightUpperArm.rotation.set(rightArmIk.upperX - torsoTuck, 0, rightArmIk.yawZ - 0.14);
  rig.rightForearm.rotation.set(rightArmIk.lowerX, 0, 0.08);

  // Unused scratch refs kept clean for future extensions
  _dir.set(0, 0, 0);
  _mid.set(0, 0, 0);
  _quat.identity();

  // 6. Brake LED, Nitro Slipstream FX & Grounded Contact Shadow
  rig.brakeLedMat.emissiveIntensity = state.braking ? 4.8 : 0.6;
  rig.boostGroup.visible = state.nitroActive;
  if (state.nitroActive) {
    const f = 0.85 + Math.random() * 0.5;
    for (const c of rig.boostCones) c.scale.set(1, 1, f);
  }

  const shadowScale = Math.max(0.32, 1 - state.heightAboveGround * 0.14);
  rig.contactShadow.position.y = Math.max(-state.heightAboveGround + 0.03, -6);
  rig.contactShadow.scale.set(shadowScale, shadowScale, 1);
}
