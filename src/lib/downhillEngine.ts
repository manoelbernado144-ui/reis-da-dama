import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { CorridaTelemetryPacket } from '../types';

export const TRAIL_HALF_WIDTH = 7.8;

export interface DownhillSample {
  t: number; // 0 = summit start, 1 = valley finish
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  nx: number; // horizontal right normal
  nz: number;
}

export interface DownhillMinimapPoint {
  x: number;
  y: number;
}

export interface DownhillMinimapData {
  svgPath: string;
  startPoint: DownhillMinimapPoint;
  finishPoint: DownhillMinimapPoint;
  project: (wx: number, wz: number) => DownhillMinimapPoint;
}

export interface DownhillControlsInput {
  accelerate: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  nitro: boolean;
}

export interface DownhillHudSnapshot {
  speedKmh: number;
  gear: number;
  nitro: number;
  nitroActive: boolean;
  progress: number; // 0..1
  opponentProgress: number; // 0..1
  position: 1 | 2;
  playerX: number;
  playerZ: number;
  opponentX: number;
  opponentZ: number;
  airborne: boolean;
  altitudeM: number;
  distanceMeters: number;
  totalDistanceMeters: number;
  elapsedMs: number;
}

export interface DownhillEngineCallbacks {
  onHudUpdate: (hud: DownhillHudSnapshot) => void;
  onTelemetrySend?: (packet: CorridaTelemetryPacket) => void;
  onFinish?: (finishTimeMs: number) => void;
}

export interface DownhillEngineOptions {
  container: HTMLElement;
  playerSlot: 1 | 2;
  soloAiOpponent?: boolean;
  callbacks: DownhillEngineCallbacks;
}

// ============================================================================
// ALPINE MOUNTAIN DOWNHILL TRAIL GEOMETRY (SUMMIT Y=148M -> VALLEY Y=0M)
// ============================================================================

const TRAIL_CONTROL_POINTS: Array<[number, number, number]> = [
  [0, 148, 0],
  [0, 140, -90],
  [36, 126, -195],
  [92, 112, -305],
  [60, 96, -420],
  [-28, 82, -530],
  [-86, 68, -645],
  [-42, 54, -765],
  [48, 40, -885],
  [95, 26, -1005],
  [34, 13, -1135],
  [0, 4, -1250],
  [0, 0, -1350],
];

const TRAIL_SAMPLES = 360;
const RAMP_T_POSITIONS = [0.14, 0.31, 0.49, 0.67, 0.84];

interface TrailData {
  samples: DownhillSample[];
  totalLength: number;
  minimap: DownhillMinimapData;
}

let cachedTrailData: TrailData | null = null;

function buildTrailData(): TrailData {
  if (cachedTrailData) return cachedTrailData;

  const pts = TRAIL_CONTROL_POINTS.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.48);
  const totalLength = curve.getLength();
  const spaced = curve.getSpacedPoints(TRAIL_SAMPLES);

  const samples: DownhillSample[] = [];
  for (let i = 0; i <= TRAIL_SAMPLES; i++) {
    const prev = spaced[Math.max(0, i - 1)];
    const curr = spaced[i];
    const next = spaced[Math.min(TRAIL_SAMPLES, i + 1)];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const len3 = Math.hypot(dx, dy, dz) || 1;
    const len2 = Math.hypot(dx, dz) || 1;
    const htx = dx / len2;
    const htz = dz / len2;

    // Right-hand horizontal normal relative to forward (htx, htz)
    const nx = -htz;
    const nz = htx;

    samples.push({
      t: i / TRAIL_SAMPLES,
      x: curr.x,
      y: curr.y,
      z: curr.z,
      tx: dx / len3,
      ty: dy / len3,
      tz: dz / len3,
      nx,
      nz,
    });
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of samples) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.z < minZ) minZ = s.z;
    if (s.z > maxZ) maxZ = s.z;
  }

  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const scale = 82 / Math.max(spanX, spanZ);
  const offsetX = (100 - spanX * scale) * 0.5;
  const offsetY = (100 - spanZ * scale) * 0.5;

  const project = (wx: number, wz: number): DownhillMinimapPoint => ({
    x: Number((offsetX + (wx - minX) * scale).toFixed(2)),
    y: Number((offsetY + (wz - minZ) * scale).toFixed(2)),
  });

  const pathPts: DownhillMinimapPoint[] = [];
  for (let i = 0; i <= TRAIL_SAMPLES; i += 4) {
    pathPts.push(project(samples[i].x, samples[i].z));
  }
  const svgPath = pathPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');

  cachedTrailData = {
    samples,
    totalLength,
    minimap: {
      svgPath,
      startPoint: project(samples[0].x, samples[0].z),
      finishPoint: project(samples[samples.length - 1].x, samples[samples.length - 1].z),
      project,
    },
  };
  return cachedTrailData;
}

export function getDownhillMinimapData(): DownhillMinimapData {
  return buildTrailData().minimap;
}

// ============================================================================
// PROCEDURAL SUNNY ALPINE & DIRT TEXTURES (ZERO FLAT COLORS)
// ============================================================================

function createSunnyAlpineSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#125ec4');
  grad.addColorStop(0.26, '#2d84e8');
  grad.addColorStop(0.46, '#7ec3fa');
  grad.addColorStop(0.55, '#d5ecff');
  grad.addColorStop(0.62, '#a3c9e0');
  grad.addColorStop(1.0, '#3a5837');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Bright midday sun glow
  const sunGrad = ctx.createRadialGradient(320, 145, 8, 320, 145, 130);
  sunGrad.addColorStop(0, 'rgba(255, 255, 240, 1)');
  sunGrad.addColorStop(0.22, 'rgba(255, 248, 210, 0.65)');
  sunGrad.addColorStop(1, 'rgba(255, 248, 220, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(160, 10, 320, 280);

  // Crisp fluffy daylight cumulus clouds
  for (let i = 0; i < 48; i++) {
    const cx = Math.random() * 1024;
    const cy = 80 + Math.random() * 155;
    const puffs = 3 + Math.floor(Math.random() * 4);
    for (let p = 0; p < puffs; p++) {
      const px = cx + (p - puffs / 2) * (16 + Math.random() * 14);
      const py = cy + (Math.random() - 0.5) * 10;
      const rx = 24 + Math.random() * 40;
      const ry = 10 + Math.random() * 14;
      ctx.fillStyle = `rgba(255, 255, 255, ${0.42 + Math.random() * 0.34})`;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDirtTrailTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Rich mountain packed earth gradient (dusty edges, deeper carved center)
  const bg = ctx.createLinearGradient(0, 0, 512, 0);
  bg.addColorStop(0.0, '#6a5337');
  bg.addColorStop(0.14, '#8b6540');
  bg.addColorStop(0.5, '#7c5837');
  bg.addColorStop(0.86, '#8b6540');
  bg.addColorStop(1.0, '#6a5337');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Carved knobby tire tracks
  ctx.fillStyle = 'rgba(54, 34, 18, 0.32)';
  ctx.fillRect(148, 0, 42, 512);
  ctx.fillRect(322, 0, 42, 512);

  // Dirt grain & pebbles
  for (let i = 0; i < 8500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = Math.random();
    if (r < 0.45) {
      ctx.fillStyle = 'rgba(52, 34, 19, 0.45)';
      ctx.fillRect(x, y, 2 + Math.random() * 2, 2 + Math.random() * 2);
    } else if (r < 0.85) {
      ctx.fillStyle = 'rgba(176, 136, 92, 0.4)';
      ctx.fillRect(x, y, 2, 2);
    } else {
      // Small trail pebbles
      ctx.fillStyle = 'rgba(148, 144, 136, 0.65)';
      ctx.beginPath();
      ctx.arc(x, y, 1.5 + Math.random() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle white/red mountain trail side tape guide lines
  ctx.fillStyle = 'rgba(248, 250, 252, 0.52)';
  ctx.fillRect(8, 0, 6, 512);
  ctx.fillRect(498, 0, 6, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createMountainSlopeTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3c6e34';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 7500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const rnd = Math.random();
    if (rnd < 0.5) {
      ctx.fillStyle = 'rgba(78, 128, 56, 0.48)';
    } else if (rnd < 0.82) {
      ctx.fillStyle = 'rgba(34, 68, 30, 0.46)';
    } else {
      // Rocky alpine soil patches
      ctx.fillStyle = 'rgba(116, 102, 84, 0.45)';
    }
    ctx.fillRect(x, y, 4, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createWoodRampTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#92623a';
  ctx.fillRect(0, 0, 256, 256);

  // Horizontal weathered planks
  for (let y = 0; y < 256; y += 22) {
    ctx.fillStyle = y % 44 === 0 ? '#8a5932' : '#9c6b42';
    ctx.fillRect(0, y, 256, 20);
    ctx.fillStyle = '#472a14';
    ctx.fillRect(0, y + 20, 256, 2);
  }

  // Bright yellow/black takeoff lip stripes at top edge
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = (x / 32) % 2 === 0 ? '#facc15' : '#111827';
    ctx.fillRect(x, 0, 32, 26);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCheckeredBannerTexture(maxAniso: number, title: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1024, 160);

  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#111827';
      ctx.fillRect(c * 32, r * 32, 32, 32);
      ctx.fillRect(1024 - (c + 1) * 32, r * 32, 32, 32);
    }
  }

  ctx.fillStyle = '#facc15';
  ctx.fillRect(128, 0, 768, 12);
  ctx.fillRect(128, 148, 768, 12);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 56px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 512, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// OPEN RIBBON BUILDER WITH CORRECT UPWARD (+Y) NORMALS
// ============================================================================

function buildDownhillRibbon(
  samples: DownhillSample[],
  offsetLeft: number,
  offsetRight: number,
  yOffsetLeft: number,
  yOffsetRight: number,
  vRepeat: number
): THREE.BufferGeometry {
  const count = samples.length;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const s = samples[i];
    const v = (i / (count - 1)) * vRepeat;

    const lx = s.x + s.nx * offsetLeft;
    const ly = s.y + yOffsetLeft;
    const lz = s.z + s.nz * offsetLeft;

    const rx = s.x + s.nx * offsetRight;
    const ry = s.y + yOffsetRight;
    const rz = s.z + s.nz * offsetRight;

    const bp = i * 6;
    positions[bp] = lx;
    positions[bp + 1] = ly;
    positions[bp + 2] = lz;
    positions[bp + 3] = rx;
    positions[bp + 4] = ry;
    positions[bp + 5] = rz;

    const bu = i * 4;
    uvs[bu] = 0;
    uvs[bu + 1] = v;
    uvs[bu + 2] = 1;
    uvs[bu + 3] = v;

    if (i < count - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Verified upward (+Y) triangle winding
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// COMPOSITE 3D DOWNHILL MOUNTAIN BIKE + ARTICULATED RIDER (16+ PARTS)
// ============================================================================

interface BikeRig {
  root: THREE.Group;
  leanGroup: THREE.Group;
  forkPivot: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  brakeLedMat: THREE.MeshStandardMaterial;
  boostGroup: THREE.Group;
  boostCones: THREE.Mesh[];
  contactShadow: THREE.Mesh;
}

function createBikeRig(
  frameColor: number,
  accentColor: number,
  shadowTex: THREE.Texture,
  enableShadows: boolean
): BikeRig {
  const root = new THREE.Group();
  const leanGroup = new THREE.Group();
  root.add(leanGroup);

  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, 3.0),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.04;
  root.add(contactShadow);

  const frameMat = new THREE.MeshPhysicalMaterial({
    color: frameColor,
    metalness: 0.65,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const goldForkMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    metalness: 0.85,
    roughness: 0.22,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x181c24,
    metalness: 0.62,
    roughness: 0.35,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14161a,
    roughness: 0.9,
    metalness: 0.05,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xdbe3ee,
    metalness: 0.88,
    roughness: 0.22,
  });

  const jerseyMat = new THREE.MeshStandardMaterial({
    color: frameColor,
    roughness: 0.68,
    metalness: 0.05,
  });

  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.82,
  });

  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    metalness: 0.35,
    roughness: 0.18,
    clearcoat: 0.95,
  });

  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x09101d,
    metalness: 0.92,
    roughness: 0.08,
    clearcoat: 1.0,
  });

  const brakeLedMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff1e1e,
    emissiveIntensity: 0.5,
    roughness: 0.2,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff8dc,
    emissiveIntensity: 2.6,
  });

  const setShadow = (o: THREE.Object3D) => {
    o.castShadow = enableShadows;
    o.receiveShadow = enableShadows;
  };

  // Helper to build a spoked MTB wheel (local +Z is forward)
  const buildWheel = (): THREE.Group => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.095, 12, 24), tireMat);
    tire.rotation.y = Math.PI / 2;
    setShadow(tire);
    wg.add(tire);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.032, 8, 20), rimMat);
    rim.rotation.y = Math.PI / 2;
    wg.add(rim);

    const spokeGeo = new THREE.BoxGeometry(0.025, 0.68, 0.025);
    for (let i = 0; i < 4; i++) {
      const sp = new THREE.Mesh(spokeGeo, rimMat);
      sp.rotation.x = (i * Math.PI) / 4;
      wg.add(sp);
    }

    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 12), rimMat);
    rotor.rotation.z = Math.PI / 2;
    wg.add(rotor);
    return wg;
  };

  // Rear Wheel
  const rearWheel = buildWheel();
  rearWheel.position.set(0, 0.45, -0.78);
  leanGroup.add(rearWheel);

  // Hydroformed Downhill Frame Tubes
  const downTube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 1.02, 10), frameMat);
  downTube.position.set(0, 0.72, 0.12);
  downTube.rotation.x = 0.85;
  setShadow(downTube);
  leanGroup.add(downTube);

  const topTube = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.05, 0.96, 10), frameMat);
  topTube.position.set(0, 0.96, 0.04);
  topTube.rotation.x = 1.38;
  setShadow(topTube);
  leanGroup.add(topTube);

  const seatTube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.048, 0.65, 10), frameMat);
  seatTube.position.set(0, 0.76, -0.25);
  seatTube.rotation.x = -0.34;
  leanGroup.add(seatTube);

  // Rear Swingarm & Suspension Shock
  for (const side of [-0.11, 0.11]) {
    const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.66, 8), frameMat);
    stay.position.set(side, 0.56, -0.5);
    stay.rotation.x = 1.25;
    leanGroup.add(stay);
  }
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.34), darkMetalMat);
  saddle.position.set(0, 1.09, -0.35);
  leanGroup.add(saddle);

  // Rear Brake LED under saddle
  const tailLed = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.06), brakeLedMat);
  tailLed.position.set(0, 1.04, -0.54);
  leanGroup.add(tailLed);

  // Front Dual-Crown Suspension Fork + Handlebar + Front Wheel
  const forkPivot = new THREE.Group();
  forkPivot.position.set(0, 1.04, 0.54);
  leanGroup.add(forkPivot);

  for (const side of [-0.11, 0.11]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.03, 0.96, 10), goldForkMat);
    leg.position.set(side, -0.24, 0.15);
    leg.rotation.x = -0.44;
    setShadow(leg);
    forkPivot.add(leg);
  }

  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.88, 10), darkMetalMat);
  handlebar.rotation.z = Math.PI / 2;
  handlebar.position.set(0, 0.16, -0.02);
  forkPivot.add(handlebar);

  const headlamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.1), headlightMat);
  headlamp.position.set(0, 0.14, 0.07);
  forkPivot.add(headlamp);

  const frontWheel = buildWheel();
  frontWheel.position.set(0, -0.59, 0.31);
  forkPivot.add(frontWheel);

  // Articulated Downhill Rider (Standing Attack Position)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), jerseyMat);
  torso.position.set(0, 1.44, -0.08);
  torso.rotation.x = 0.56;
  setShadow(torso);
  leanGroup.add(torso);

  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.14), darkMetalMat);
  backpack.position.set(0, 1.5, -0.24);
  backpack.rotation.x = 0.56;
  leanGroup.add(backpack);

  // Arms gripping wide MTB handlebar
  for (const side of [-0.26, 0.26]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.56, 8), jerseyMat);
    arm.position.set(side * 1.15, 1.38, 0.26);
    arm.rotation.x = 1.18;
    arm.rotation.z = side > 0 ? 0.24 : -0.24;
    leanGroup.add(arm);
  }

  // Full-Face Downhill Helmet + Reflective Goggles
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 14), helmetMat);
  helmet.position.set(0, 1.76, 0.16);
  setShadow(helmet);
  leanGroup.add(helmet);

  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.12), visorMat);
  goggles.position.set(0, 1.76, 0.33);
  leanGroup.add(goggles);

  const peak = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.18), darkMetalMat);
  peak.position.set(0, 1.9, 0.28);
  peak.rotation.x = -0.18;
  leanGroup.add(peak);

  // Animated Pedaling Legs
  const buildLeg = (side: number): THREE.Group => {
    const lg = new THREE.Group();
    lg.position.set(side, 1.18, -0.22);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.062, 0.44, 8), pantsMat);
    thigh.position.set(0, -0.2, 0.08);
    thigh.rotation.x = -0.35;
    lg.add(thigh);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.44, 8), pantsMat);
    shin.position.set(0, -0.54, 0.06);
    shin.rotation.x = 0.25;
    lg.add(shin);
    return lg;
  };

  const leftLeg = buildLeg(0.16);
  const rightLeg = buildLeg(-0.16);
  leanGroup.add(leftLeg, rightLeg);

  // Sprint / Nitro Aerodynamic Plasma Trails
  const boostGroup = new THREE.Group();
  boostGroup.visible = false;
  leanGroup.add(boostGroup);

  const boostMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const boostGeo = new THREE.ConeGeometry(0.16, 1.45, 8);
  boostGeo.rotateX(-Math.PI / 2);
  boostGeo.translate(0, 0, -0.72);

  const boostCones: THREE.Mesh[] = [];
  for (const side of [-0.22, 0.22]) {
    const c = new THREE.Mesh(boostGeo, boostMat);
    c.position.set(side, 0.72, -1.02);
    boostGroup.add(c);
    boostCones.push(c);
  }

  return {
    root,
    leanGroup,
    forkPivot,
    frontWheel,
    rearWheel,
    leftLeg,
    rightLeg,
    brakeLedMat,
    boostGroup,
    boostCones,
    contactShadow,
  };
}

// ============================================================================
// PROCEDURAL WEB AUDIO DOWNHILL WIND + FREEHUB CLICK SYNTH
// ============================================================================

class DownhillAudioSynth {
  private ctx: AudioContext | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;
  private muted = false;
  private started = false;

  public unlock() {
    if (this.started || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 0.8;

      const windGain = ctx.createGain();
      windGain.gain.value = 0;

      src.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(ctx.destination);

      const nitroOsc = ctx.createOscillator();
      nitroOsc.type = 'triangle';
      nitroOsc.frequency.value = 180;
      const nitroGain = ctx.createGain();
      nitroGain.gain.value = 0;
      nitroOsc.connect(nitroGain);
      nitroGain.connect(ctx.destination);

      src.start();
      nitroOsc.start();

      this.windFilter = windFilter;
      this.windGain = windGain;
      this.nitroGain = nitroGain;
      this.started = true;
    } catch {
      // Blocked until user interaction
    }
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (m && this.ctx && this.windGain && this.nitroGain) {
      this.windGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      this.nitroGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  public update(speedKmh: number, nitroActive: boolean, active: boolean) {
    if (!this.started || !this.ctx || !this.windFilter || !this.windGain || !this.nitroGain) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.windGain.gain.setTargetAtTime(0, now, 0.08);
      this.nitroGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }
    const norm = Math.min(1.2, speedKmh / 90);
    this.windFilter.frequency.setTargetAtTime(240 + norm * 920, now, 0.06);
    this.windGain.gain.setTargetAtTime(0.015 + norm * 0.055, now, 0.06);
    this.nitroGain.gain.setTargetAtTime(nitroActive ? 0.032 : 0, now, 0.05);
  }

  public playBeep(high: boolean) {
    if (this.muted || !this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = high ? 880 : 440;
      gain.gain.setValueAtTime(0.09, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + (high ? 0.3 : 0.18));
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + (high ? 0.32 : 0.2));
    } catch {
      // ignore
    }
  }

  public dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.started = false;
  }
}

// ============================================================================
// MAIN THREE.JS DOWNHILL ENGINE
// ============================================================================

export class DownhillEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget;
  private sunLight: THREE.DirectionalLight;
  private isSoftwareGl: boolean;
  private trail: TrailData;
  private playerSlot: 1 | 2;
  private soloAiOpponent: boolean;
  private callbacks: DownhillEngineCallbacks;

  private playerRig: BikeRig;
  private opponentRig: BikeRig;
  private startLightMats: THREE.MeshStandardMaterial[] = [];

  private controls: DownhillControlsInput = {
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    nitro: false,
  };

  // Player state
  private px = 0;
  private py = 148;
  private pz = 0;
  private pVy = 0;
  private pHeading = Math.PI;
  private pVx = 0;
  private pVz = 0;
  private pSpeed = 0;
  private pSteer = 0;
  private pWheelSpin = 0;
  private pPedalPhase = 0;
  private pLean = 0;
  private pPitch = 0;
  private pNitro = 100;
  private pNitroActive = false;
  private pBraking = false;
  private pAirborne = false;
  private pSampleIdx = 0;
  private pProgress = 0;
  private pFinished = false;
  private lastRampTriggered = -1;
  private shakeIntensity = 0;

  // Opponent state
  private oppX = 0;
  private oppY = 148;
  private oppZ = 0;
  private oppHeading = Math.PI;
  private oppTargetX = 0;
  private oppTargetY = 148;
  private oppTargetZ = 0;
  private oppTargetHeading = Math.PI;
  private oppVx = 0;
  private oppVz = 0;
  private oppSpeed = 0;
  private oppSteer = 0;
  private oppWheelSpin = 0;
  private oppNitro = false;
  private oppBraking = false;
  private oppProgress = 0;
  private oppAiT = 0.008;

  private raceStarted = false;
  private raceStartLocalMs = 0;
  private pFinishTimeMs = 0;
  private disposed = false;
  private rafId: number | null = null;
  private fallbackTimerId: number | null = null;
  private lastFrameMs = 0;
  private lastHudMs = 0;
  private lastTelemetryMs = 0;
  private resizeObserver: ResizeObserver;
  private audio = new DownhillAudioSynth();

  private readonly _camDesired = new THREE.Vector3();
  private readonly _camLookTarget = new THREE.Vector3();
  private readonly _camCurrentLook = new THREE.Vector3();

  constructor(options: DownhillEngineOptions) {
    this.container = options.container;
    this.playerSlot = options.playerSlot;
    this.soloAiOpponent = options.soloAiOpponent ?? false;
    this.callbacks = options.callbacks;
    this.trail = buildTrailData();

    const probe = document.createElement('canvas');
    const probeGl = probe.getContext('webgl2') || probe.getContext('webgl');
    const dbg = probeGl?.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg && probeGl ? String(probeGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);

    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    if (!this.isSoftwareGl) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x95ccf8);
    this.scene.fog = new THREE.FogExp2(0xb9dcf9, 0.00125);

    this.camera = new THREE.PerspectiveCamera(64, width / height, 0.25, 1600);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.85;

    const hemi = new THREE.HemisphereLight(0xbbe0ff, 0x4f6d3c, 0.95);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff8e7, 2.6);
    this.sunLight.position.set(80, 260, -100);
    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 340;
      const d = 60;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0005;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.buildAlpineWorld(maxAniso);

    const shadowTex = createContactShadowTexture();
    this.playerRig = createBikeRig(
      this.playerSlot === 1 ? 0xdc2626 : 0x2563eb,
      this.playerSlot === 1 ? 0xf8fafc : 0xfacc15,
      shadowTex,
      !this.isSoftwareGl
    );
    this.opponentRig = createBikeRig(
      this.playerSlot === 1 ? 0x2563eb : 0xdc2626,
      this.playerSlot === 1 ? 0xfacc15 : 0xf8fafc,
      shadowTex,
      !this.isSoftwareGl
    );
    this.scene.add(this.playerRig.root, this.opponentRig.root);

    this.resetStartPositions();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  private buildAlpineWorld(maxAniso: number) {
    const samples = this.trail.samples;

    // 1. Sunny Blue Sky Dome with Fluffy Clouds
    const skyTex = createSunnyAlpineSkyTexture();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(1250, 32, 20),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false })
    );
    sky.position.set(0, 80, -650);
    this.scene.add(sky);

    // 2. Dirt Downhill Trail Ribbon (upward normals, zero backface culling)
    const dirtTex = createDirtTrailTexture(maxAniso);
    const dirtMesh = new THREE.Mesh(
      buildDownhillRibbon(samples, -TRAIL_HALF_WIDTH, TRAIL_HALF_WIDTH, 0.08, 0.08, 95),
      new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 0.92, metalness: 0.02 })
    );
    dirtMesh.receiveShadow = !this.isSoftwareGl;
    this.scene.add(dirtMesh);

    // 3. Banked Mountain Slopes Flanking Both Sides of the Trail
    const slopeTex = createMountainSlopeTexture(maxAniso);
    const slopeMat = new THREE.MeshStandardMaterial({ map: slopeTex, roughness: 0.94, metalness: 0.0 });
    const leftBankInner = new THREE.Mesh(
      buildDownhillRibbon(samples, -(TRAIL_HALF_WIDTH + 22), -TRAIL_HALF_WIDTH + 0.3, 6.2, -0.05, 80),
      slopeMat
    );
    const rightBankInner = new THREE.Mesh(
      buildDownhillRibbon(samples, TRAIL_HALF_WIDTH - 0.3, TRAIL_HALF_WIDTH + 22, -0.05, 6.2, 80),
      slopeMat
    );
    const leftBankOuter = new THREE.Mesh(
      buildDownhillRibbon(samples, -(TRAIL_HALF_WIDTH + 90), -(TRAIL_HALF_WIDTH + 21.5), 34, 6.0, 50),
      slopeMat
    );
    const rightBankOuter = new THREE.Mesh(
      buildDownhillRibbon(samples, TRAIL_HALF_WIDTH + 21.5, TRAIL_HALF_WIDTH + 90, 6.0, 34, 50),
      slopeMat
    );
    leftBankInner.receiveShadow = !this.isSoftwareGl;
    rightBankInner.receiveShadow = !this.isSoftwareGl;
    this.scene.add(leftBankInner, rightBankInner, leftBankOuter, rightBankOuter);

    // Valley meadow floor beneath finish area
    const valleyFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(1800, 2200),
      slopeMat
    );
    valleyFloor.rotation.x = -Math.PI / 2;
    valleyFloor.position.set(0, -18, -700);
    this.scene.add(valleyFloor);

    // 4. Wooden Jump Ramps along the Trail
    const rampTex = createWoodRampTexture(maxAniso);
    const rampMat = new THREE.MeshStandardMaterial({ map: rampTex, roughness: 0.78 });
    const rampSupportMat = new THREE.MeshStandardMaterial({ color: 0x5c3c22, roughness: 0.9 });

    for (const rt of RAMP_T_POSITIONS) {
      const idx = Math.floor(rt * (samples.length - 1));
      const s = samples[idx];
      const rampGroup = new THREE.Group();
      rampGroup.position.set(s.x, s.y + 0.06, s.z);
      rampGroup.rotation.y = Math.atan2(s.tx, s.tz);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.28, 7.6), rampMat);
      deck.position.set(0, 0.78, 0);
      deck.rotation.x = -0.22; // tilts upward along +Z forward travel
      deck.receiveShadow = !this.isSoftwareGl;
      deck.castShadow = !this.isSoftwareGl;
      rampGroup.add(deck);

      const base = new THREE.Mesh(new THREE.BoxGeometry(6.6, 1.4, 2.2), rampSupportMat);
      base.position.set(0, 0.6, 2.5);
      rampGroup.add(base);

      this.scene.add(rampGroup);
    }

    // 5. Start Gate (Summit) & Finish Arch (Valley)
    const buildArch = (sample: DownhillSample, title: string, withLights: boolean) => {
      const arch = new THREE.Group();
      arch.position.set(sample.x, sample.y, sample.z);
      arch.rotation.y = Math.atan2(sample.tx, sample.tz);

      const woodPostMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 });
      const span = TRAIL_HALF_WIDTH + 1.6;
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7.8, 0.8), woodPostMat);
      pL.position.set(-span, 3.9, 0);
      const pR = pL.clone();
      pR.position.x = span;
      arch.add(pL, pR);

      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(span * 2 + 1.0, 1.9, 0.85),
        new THREE.MeshStandardMaterial({
          map: createCheckeredBannerTexture(maxAniso, title),
          roughness: 0.42,
          metalness: 0.2,
        })
      );
      banner.position.set(0, 7.2, 0);
      arch.add(banner);

      if (withLights) {
        this.startLightMats = [];
        const bulbGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 12);
        bulbGeo.rotateX(Math.PI / 2);
        for (let i = 0; i < 5; i++) {
          const mat = new THREE.MeshStandardMaterial({
            color: 0x334155,
            emissive: 0x111827,
            emissiveIntensity: 0.2,
          });
          this.startLightMats.push(mat);
          const bulb = new THREE.Mesh(bulbGeo, mat);
          bulb.position.set((i - 2) * 1.6, 5.8, -0.45);
          arch.add(bulb);
        }
      }
      this.scene.add(arch);
    };

    buildArch(samples[6], 'DOWNHILL 3D START', true);
    buildArch(samples[samples.length - 8], 'CHEGADA DOWNHILL 3D', false);

    // 6. Instanced Trailside Faceted Rocks & Boulders
    const rockCount = 260;
    const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x7b7f82,
      roughness: 0.92,
      metalness: 0.05,
      flatShading: true,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < rockCount; i++) {
      const s = samples[Math.min(samples.length - 1, Math.floor((i / rockCount) * samples.length))];
      const side = i % 2 === 0 ? -1 : 1;
      const dist = TRAIL_HALF_WIDTH + 1.5 + ((i * 29) % 100) / 14;
      const sc = 0.65 + ((i * 17) % 140) / 100;
      dummy.position.set(
        s.x + s.nx * side * dist,
        s.y + (dist - TRAIL_HALF_WIDTH) * 0.22 + sc * 0.35,
        s.z + s.nz * side * dist
      );
      dummy.rotation.set(i * 0.7, i * 1.3, i * 0.5);
      dummy.scale.set(sc * 1.15, sc * 0.85, sc);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.08, 0.08, 0.42 + ((i * 11) % 16) / 100);
      rocks.setColorAt(i, color);
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.scene.add(rocks);

    // 7. Instanced Alpine Pine Forest Lining the Mountain Slopes
    const treeCount = 240;
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.8, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x573b26, roughness: 0.94 });
    const crownGeo = new THREE.ConeGeometry(2.8, 9.4, 7);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x245e31, roughness: 0.86 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
    for (let i = 0; i < treeCount; i++) {
      const s = samples[Math.min(samples.length - 1, Math.floor((i / treeCount) * samples.length))];
      const side = i % 2 === 0 ? -1 : 1;
      const dist = TRAIL_HALF_WIDTH + 6.5 + ((i * 43) % 100) / 3.8;
      const sc = 0.85 + ((i * 23) % 55) / 100;
      const baseY = s.y + Math.max(0, (dist - TRAIL_HALF_WIDTH) * 0.28);

      dummy.position.set(s.x + s.nx * side * dist, baseY + 1.9 * sc, s.z + s.nz * side * dist);
      dummy.rotation.set(0, i * 0.9, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.y = baseY + 6.5 * sc;
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);

      color.setHSL(0.35 + (((i * 7) % 10) - 5) * 0.008, 0.45, 0.24 + ((i * 13) % 12) / 100);
      crowns.setColorAt(i, color);
    }
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    this.scene.add(trunks, crowns);

    // 8. Distant Snow-Capped Alpine Peaks
    const peakGeo = new THREE.ConeGeometry(140, 190, 6);
    const peakMat = new THREE.MeshStandardMaterial({ color: 0x647a91, roughness: 0.92, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const pk = new THREE.Mesh(peakGeo, peakMat);
      pk.position.set(Math.cos(a) * 680, 65, -650 + Math.sin(a) * 760);
      pk.scale.set(1.2 + (i % 3) * 0.4, 0.9 + (i % 4) * 0.3, 1.1);
      this.scene.add(pk);
    }
  }

  public resetStartPositions() {
    const s = this.trail.samples[2];
    const startHeading = Math.atan2(s.tx, s.tz);
    const myLat = this.playerSlot === 1 ? -2.4 : 2.4;
    const oppLat = this.playerSlot === 1 ? 2.4 : -2.4;

    this.px = s.x + s.nx * myLat;
    this.py = s.y + 0.08;
    this.pz = s.z + s.nz * myLat;
    this.pVy = 0;
    this.pHeading = startHeading;
    this.pVx = 0;
    this.pVz = 0;
    this.pSpeed = 0;
    this.pSteer = 0;
    this.pLean = 0;
    this.pPitch = 0;
    this.pNitro = 100;
    this.pNitroActive = false;
    this.pBraking = false;
    this.pAirborne = false;
    this.pSampleIdx = 2;
    this.pProgress = 0;
    this.pFinished = false;
    this.lastRampTriggered = -1;

    this.oppX = s.x + s.nx * oppLat;
    this.oppY = s.y + 0.08;
    this.oppZ = s.z + s.nz * oppLat;
    this.oppHeading = startHeading;
    this.oppTargetX = this.oppX;
    this.oppTargetY = this.oppY;
    this.oppTargetZ = this.oppZ;
    this.oppTargetHeading = startHeading;
    this.oppVx = 0;
    this.oppVz = 0;
    this.oppSpeed = 0;
    this.oppSteer = 0;
    this.oppNitro = false;
    this.oppBraking = false;
    this.oppProgress = 0;
    this.oppAiT = 0.008;

    this.syncBikeRig(this.playerRig, this.px, this.py, this.pz, this.pHeading, 0, 0, 0, 0, 0, false, false, 0);
    this.syncBikeRig(this.opponentRig, this.oppX, this.oppY, this.oppZ, this.oppHeading, 0, 0, 0, 0, 0, false, false, 0);

    const fx = Math.sin(this.pHeading);
    const fz = Math.cos(this.pHeading);
    this.camera.position.set(this.px - fx * 6.4, this.py + 3.1, this.pz - fz * 6.4);
    this._camCurrentLook.set(this.px + fx * 10, this.py + 0.9, this.pz + fz * 10);
    this.camera.lookAt(this._camCurrentLook);
  }

  public setControls(partial: Partial<DownhillControlsInput>) {
    this.audio.unlock();
    this.controls = { ...this.controls, ...partial };
  }

  public setMuted(muted: boolean) {
    this.audio.setMuted(muted);
  }

  public setCountdownStage(stage: 'waiting' | '3' | '2' | '1' | 'go') {
    if (stage === '3' || stage === '2' || stage === '1') this.audio.playBeep(false);
    if (stage === 'go') this.audio.playBeep(true);

    const redCount = stage === '3' ? 2 : stage === '2' ? 4 : stage === '1' ? 5 : 0;
    const isGo = stage === 'go';

    this.startLightMats.forEach((mat, idx) => {
      if (isGo) {
        mat.color.setHex(0x22c55e);
        mat.emissive.setHex(0x22c55e);
        mat.emissiveIntensity = 3.2;
      } else if (idx < redCount) {
        mat.color.setHex(0xef4444);
        mat.emissive.setHex(0xef4444);
        mat.emissiveIntensity = 3.0;
      } else {
        mat.color.setHex(0x334155);
        mat.emissive.setHex(0x111827);
        mat.emissiveIntensity = 0.2;
      }
    });
  }

  public startRace() {
    this.audio.unlock();
    if (!this.raceStarted) {
      this.raceStarted = true;
      this.raceStartLocalMs = performance.now();
    }
  }

  public stopRace() {
    this.raceStarted = false;
    this.pNitroActive = false;
  }

  public setOpponentTelemetry(packet: CorridaTelemetryPacket) {
    if (this.soloAiOpponent) return;
    this.oppTargetX = packet.x;
    this.oppTargetZ = packet.z;
    if (typeof packet.y === 'number') {
      this.oppTargetY = packet.y;
    } else {
      const idx = this.findNearestSample(packet.x, packet.z, Math.floor(packet.progress * (this.trail.samples.length - 1)));
      this.oppTargetY = this.trail.samples[idx].y + 0.08;
    }
    this.oppTargetHeading = packet.heading;
    this.oppVx = packet.vx ?? Math.sin(packet.heading) * packet.speed;
    this.oppVz = packet.vz ?? Math.cos(packet.heading) * packet.speed;
    this.oppSpeed = packet.speed;
    this.oppSteer = packet.steer;
    this.oppNitro = packet.nitro;
    this.oppBraking = packet.braking;
    this.oppProgress = packet.progress;
  }

  private handleResize() {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth);
    const height = Math.max(240, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private findNearestSample(x: number, z: number, hintIdx: number): number {
    const samples = this.trail.samples;
    const n = samples.length;
    const minI = Math.max(0, hintIdx - 18);
    const maxI = Math.min(n - 1, hintIdx + 24);
    let bestIdx = Math.max(0, Math.min(n - 1, hintIdx));
    let bestD2 = Infinity;

    for (let i = minI; i <= maxI; i++) {
      const s = samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private stepPlayerPhysics(dt: number) {
    const canRide = this.raceStarted && !this.pFinished;
    const accelIn = canRide && this.controls.accelerate ? 1 : 0;
    const brakeIn = canRide && this.controls.brake ? 1 : 0;
    const steerIn = canRide ? (this.controls.left ? 1 : 0) - (this.controls.right ? 1 : 0) : 0;

    const wantsNitro = canRide && this.controls.nitro && this.pNitro > 4;
    if (wantsNitro) {
      this.pNitroActive = true;
      this.pNitro = Math.max(0, this.pNitro - 26 * dt);
    } else {
      this.pNitroActive = false;
      this.pNitro = Math.min(100, this.pNitro + (this.raceStarted ? 11 : 20) * dt);
    }

    const fx = Math.sin(this.pHeading);
    const fz = Math.cos(this.pHeading);
    const lx = Math.cos(this.pHeading);
    const lz = -Math.sin(this.pHeading);

    let forwardSpeed = this.pVx * fx + this.pVz * fz;
    let lateralSpeed = this.pVx * lx + this.pVz * lz;

    const maxSteer = this.pAirborne ? 0.35 : 1.0 - Math.min(0.32, Math.abs(forwardSpeed) / 95);
    this.pSteer = THREE.MathUtils.damp(this.pSteer, steerIn * maxSteer, 11, dt);

    // Downhill gravity boost + pedaling + nitro sprint
    const maxForward = this.pNitroActive ? 38 : 29.5; // ~106 KM/H normal downhill, ~136 KM/H Nitro!
    this.pBraking = brakeIn > 0 && forwardSpeed > 1.2;

    if (canRide) {
      // Natural downhill slope acceleration
      forwardSpeed += 6.2 * dt;
      if (accelIn > 0) {
        forwardSpeed += (this.pNitroActive ? 22 : 13.5) * dt;
      }
      if (brakeIn > 0) {
        forwardSpeed = Math.max(2, forwardSpeed - 24 * dt);
      }
    } else {
      forwardSpeed *= Math.exp(-3.5 * dt);
    }

    forwardSpeed *= Math.exp(-0.22 * dt);
    if (forwardSpeed > maxForward) {
      forwardSpeed = THREE.MathUtils.damp(forwardSpeed, maxForward, 3.0, dt);
    }

    if (Math.abs(forwardSpeed) > 0.3) {
      const steerFactor = Math.min(1, Math.abs(forwardSpeed) / 9);
      this.pHeading += this.pSteer * 1.9 * steerFactor * dt;
    }

    lateralSpeed *= Math.exp(-(this.pAirborne ? 2.5 : 8.2) * dt);

    const nfx = Math.sin(this.pHeading);
    const nfz = Math.cos(this.pHeading);
    const nlx = Math.cos(this.pHeading);
    const nlz = -Math.sin(this.pHeading);

    this.pVx = nfx * forwardSpeed + nlx * lateralSpeed;
    this.pVz = nfz * forwardSpeed + nlz * lateralSpeed;
    this.px += this.pVx * dt;
    this.pz += this.pVz * dt;

    // Sample mountain elevation & keep bike inside trail walls
    const sIdx = this.findNearestSample(this.px, this.pz, this.pSampleIdx);
    this.pSampleIdx = sIdx;
    const s = this.trail.samples[sIdx];

    const rX = this.px - s.x;
    const rZ = this.pz - s.z;
    const latOffset = rX * s.nx + rZ * s.nz;
    const maxLat = TRAIL_HALF_WIDTH - 0.65;
    if (Math.abs(latOffset) > maxLat) {
      const sign = Math.sign(latOffset);
      const excess = Math.abs(latOffset) - maxLat;
      this.px -= s.nx * sign * excess;
      this.pz -= s.nz * sign * excess;
      this.pVx *= 0.86;
      this.pVz *= 0.86;
      this.shakeIntensity = Math.min(0.32, Math.max(this.shakeIntensity, 0.14));
    }

    // Wooden Ramp Jump Trigger!
    let groundY = s.y + 0.08;
    for (let r = 0; r < RAMP_T_POSITIONS.length; r++) {
      const rt = RAMP_T_POSITIONS[r];
      if (Math.abs(s.t - rt) < 0.008 && Math.abs(latOffset) < 3.6 && this.lastRampTriggered !== r && forwardSpeed > 12) {
        this.lastRampTriggered = r;
        this.pVy = 7.4 + forwardSpeed * 0.14;
        this.pAirborne = true;
        this.pNitro = Math.min(100, this.pNitro + 18); // Jump bonus Nitro!
      }
    }

    // Vertical gravity & landing
    if (this.pAirborne || this.py > groundY + 0.05) {
      this.pVy -= 21 * dt;
      this.py += this.pVy * dt;
      if (this.py <= groundY) {
        this.py = groundY;
        this.pVy = 0;
        this.pAirborne = false;
        this.shakeIntensity = Math.min(0.3, Math.max(this.shakeIntensity, 0.15));
      }
    } else {
      this.py = THREE.MathUtils.damp(this.py, groundY, 22, dt);
    }

    this.pSpeed = Math.hypot(this.pVx, this.pVz);
    this.pWheelSpin += (forwardSpeed / 0.42) * dt;
    if (accelIn > 0 && !this.pAirborne) {
      this.pPedalPhase += Math.max(4, forwardSpeed * 0.65) * dt;
    }

    const targetLean = -this.pSteer * Math.min(1, this.pSpeed / 22) * 0.42;
    const slopePitch = Math.atan2(-s.ty, Math.hypot(s.tx, s.tz));
    const targetPitch = this.pAirborne ? -0.18 : slopePitch;
    this.pLean = THREE.MathUtils.damp(this.pLean, targetLean, 9, dt);
    this.pPitch = THREE.MathUtils.damp(this.pPitch, targetPitch, 8, dt);

    this.pProgress = Math.min(1, Math.max(0, s.t / 0.975));
    if (this.raceStarted && !this.pFinished && s.t >= 0.975) {
      this.pFinished = true;
      this.pProgress = 1;
      const elapsed = Math.max(1000, Math.round(performance.now() - this.raceStartLocalMs));
      this.pFinishTimeMs = elapsed;
      this.callbacks.onFinish?.(elapsed);
    }

    this.syncBikeRig(
      this.playerRig,
      this.px,
      this.py,
      this.pz,
      this.pHeading,
      this.pLean,
      this.pPitch,
      this.pSteer * 0.46,
      this.pWheelSpin,
      this.pPedalPhase,
      this.pBraking,
      this.pNitroActive,
      Math.max(0, this.py - groundY)
    );
  }

  private stepOpponent(dt: number) {
    if (this.soloAiOpponent) {
      if (this.raceStarted && this.oppAiT < 0.985) {
        this.oppSpeed = THREE.MathUtils.damp(this.oppSpeed, 26.8, 1.8, dt);
        this.oppAiT = Math.min(0.985, this.oppAiT + (this.oppSpeed * dt) / this.trail.totalLength);
        const idx = Math.min(this.trail.samples.length - 1, Math.floor(this.oppAiT * (this.trail.samples.length - 1)));
        const s = this.trail.samples[idx];
        const lat = 2.2 * Math.sin(this.oppAiT * Math.PI * 10);
        this.oppX = s.x + s.nx * lat;
        this.oppY = s.y + 0.08;
        this.oppZ = s.z + s.nz * lat;
        this.oppHeading = Math.atan2(s.tx, s.tz);
        this.oppSteer = Math.cos(this.oppAiT * Math.PI * 10) * 0.25;
        this.oppNitro = this.oppSpeed > 25;
        this.oppProgress = Math.min(1, this.oppAiT / 0.975);
      }
    } else {
      this.oppTargetX += this.oppVx * dt * 0.5;
      this.oppTargetZ += this.oppVz * dt * 0.5;
      this.oppX = THREE.MathUtils.damp(this.oppX, this.oppTargetX, 13, dt);
      this.oppY = THREE.MathUtils.damp(this.oppY, this.oppTargetY, 13, dt);
      this.oppZ = THREE.MathUtils.damp(this.oppZ, this.oppTargetZ, 13, dt);

      let diff = this.oppTargetHeading - this.oppHeading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.oppHeading += diff * Math.min(1, dt * 13);
    }

    this.oppWheelSpin += (this.oppSpeed / 0.42) * dt;
    this.syncBikeRig(
      this.opponentRig,
      this.oppX,
      this.oppY,
      this.oppZ,
      this.oppHeading,
      -this.oppSteer * 0.3,
      0.08,
      this.oppSteer * 0.4,
      this.oppWheelSpin,
      this.oppWheelSpin * 0.4,
      this.oppBraking,
      this.oppNitro,
      0
    );
  }

  private syncBikeRig(
    rig: BikeRig,
    x: number,
    y: number,
    z: number,
    heading: number,
    lean: number,
    pitch: number,
    steerRad: number,
    wheelSpin: number,
    pedalPhase: number,
    braking: boolean,
    nitroActive: boolean,
    heightAboveGround: number
  ) {
    rig.root.position.set(x, y, z);
    rig.root.rotation.y = heading;
    rig.leanGroup.rotation.z = lean;
    rig.leanGroup.rotation.x = pitch;
    rig.forkPivot.rotation.y = steerRad;
    rig.frontWheel.rotation.x = wheelSpin;
    rig.rearWheel.rotation.x = wheelSpin;
    rig.leftLeg.rotation.x = Math.sin(pedalPhase) * 0.34;
    rig.rightLeg.rotation.x = -Math.sin(pedalPhase) * 0.34;
    rig.brakeLedMat.emissiveIntensity = braking ? 4.2 : 0.5;
    rig.boostGroup.visible = nitroActive;
    if (nitroActive) {
      const f = 0.8 + Math.random() * 0.5;
      for (const c of rig.boostCones) c.scale.set(1, 1, f);
    }

    // Grounded contact shadow shrinks slightly while jumping
    const shadowScale = Math.max(0.35, 1 - heightAboveGround * 0.14);
    rig.contactShadow.position.y = Math.max(-heightAboveGround + 0.04, -6);
    rig.contactShadow.scale.set(shadowScale, shadowScale, 1);
  }

  private updateCamera(dt: number) {
    const fx = Math.sin(this.pHeading);
    const fz = Math.cos(this.pHeading);
    const speedRatio = Math.min(1, this.pSpeed / 36);
    const dist = 6.2 + speedRatio * 1.4 + (this.pNitroActive ? 0.65 : 0);
    const height = 2.95 + speedRatio * 0.35;

    this._camDesired.set(this.px - fx * dist, this.py + height, this.pz - fz * dist);
    if (this.shakeIntensity > 0.004) {
      this._camDesired.x += (Math.random() - 0.5) * this.shakeIntensity;
      this._camDesired.y += (Math.random() - 0.5) * this.shakeIntensity * 0.5;
      this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 8, dt);
    }

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this._camDesired.x, 9, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this._camDesired.y, 9, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this._camDesired.z, 9, dt);

    const targetFov = this.pNitroActive ? 75 : 64 + speedRatio * 6;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
    }

    this._camLookTarget.set(this.px + fx * 11, this.py + 0.85, this.pz + fz * 11);
    this._camCurrentLook.x = THREE.MathUtils.damp(this._camCurrentLook.x, this._camLookTarget.x, 12, dt);
    this._camCurrentLook.y = THREE.MathUtils.damp(this._camCurrentLook.y, this._camLookTarget.y, 12, dt);
    this._camCurrentLook.z = THREE.MathUtils.damp(this._camCurrentLook.z, this._camLookTarget.z, 12, dt);
    this.camera.lookAt(this._camCurrentLook);

    if (!this.isSoftwareGl) {
      this.sunLight.position.set(this.px + 55, this.py + 90, this.pz + 45);
      this.sunLight.target.position.set(this.px, this.py, this.pz);
      this.sunLight.target.updateMatrixWorld();
    }
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = typeof gl.fenceSync === 'function' ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (sync) {
        gl.flush();
        const poll = () => {
          if (this.disposed) {
            gl.deleteSync(sync);
            return;
          }
          const st = gl.clientWaitSync(sync, 0, 0);
          if (st === gl.ALREADY_SIGNALED || st === gl.CONDITION_SATISFIED) {
            gl.deleteSync(sync);
            this.fallbackTimerId = window.setTimeout(() => this.tick(), 60);
          } else {
            this.fallbackTimerId = window.setTimeout(poll, 16);
          }
        };
        this.fallbackTimerId = window.setTimeout(poll, 16);
      } else {
        this.fallbackTimerId = window.setTimeout(() => this.tick(), 80);
      }
    } else {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick() {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min((now - this.lastFrameMs) / 1000, 0.05);
    this.lastFrameMs = now;

    this.stepPlayerPhysics(dt);
    this.stepOpponent(dt);
    this.updateCamera(dt);

    const speedKmh = Math.round(this.pSpeed * 3.6);
    this.audio.update(speedKmh, this.pNitroActive, this.raceStarted && !this.pFinished);

    this.renderer.render(this.scene, this.camera);

    if (now - this.lastTelemetryMs >= 40) {
      this.lastTelemetryMs = now;
      this.callbacks.onTelemetrySend?.({
        slot: this.playerSlot,
        x: Number(this.px.toFixed(2)),
        y: Number(this.py.toFixed(2)),
        z: Number(this.pz.toFixed(2)),
        heading: Number(this.pHeading.toFixed(3)),
        vx: Number(this.pVx.toFixed(2)),
        vz: Number(this.pVz.toFixed(2)),
        speed: Number(this.pSpeed.toFixed(2)),
        steer: Number(this.pSteer.toFixed(2)),
        nitro: this.pNitroActive,
        braking: this.pBraking,
        lap: 1,
        progress: Number(this.pProgress.toFixed(4)),
        ts: Date.now(),
      });
    }

    if (now - this.lastHudMs >= 50) {
      this.lastHudMs = now;
      const gear = speedKmh < 20 ? 1 : speedKmh < 40 ? 2 : speedKmh < 60 ? 3 : speedKmh < 82 ? 4 : speedKmh < 105 ? 5 : 6;
      const elapsedMs = this.pFinished
        ? this.pFinishTimeMs
        : this.raceStarted
          ? Math.max(0, Math.round(performance.now() - this.raceStartLocalMs))
          : 0;
      const totalDistanceMeters = Math.max(1, Math.round(this.trail.totalLength));
      const distanceMeters = Math.min(
        totalDistanceMeters,
        Math.max(0, Math.round(this.pProgress * this.trail.totalLength))
      );

      this.callbacks.onHudUpdate({
        speedKmh,
        gear,
        nitro: Math.round(this.pNitro),
        nitroActive: this.pNitroActive,
        progress: this.pProgress,
        opponentProgress: this.oppProgress,
        position: this.pProgress >= this.oppProgress ? 1 : 2,
        playerX: this.px,
        playerZ: this.pz,
        opponentX: this.oppX,
        opponentZ: this.oppZ,
        airborne: this.pAirborne,
        altitudeM: Math.max(0, Math.round(this.py)),
        distanceMeters,
        totalDistanceMeters,
        elapsedMs,
      });
    }

    this.scheduleNextFrame();
  }

  public dispose() {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.fallbackTimerId !== null) clearTimeout(this.fallbackTimerId);
    this.resizeObserver.disconnect();
    this.audio.dispose();

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!m) continue;
          const std = m as THREE.MeshStandardMaterial;
          std.map?.dispose();
          m.dispose();
        }
      }
    });

    this.envRenderTarget.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
