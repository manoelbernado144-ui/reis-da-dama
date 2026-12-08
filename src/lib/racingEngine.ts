import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { CorridaTelemetryPacket } from '../types';
import {
  RadialMotionBlurShader,
  TireSkidMarksSystem,
  TireSmokeSystem,
  UnderbodySparksSystem,
  attachSupabaseF1GltfModel,
  createCrowdAndFlashes,
  createFerrariF1CarRig,
  createJdmDriftCarRig,
  createNeonBillboardTexture,
  createNightBuildingTextures,
  createNightCityHdriEnvironment,
  createNightGroundTexture,
  createNightSkyDomeTexture,
  createStarterRefereeRig,
  createUndergroundGantryTexture,
  createWetAsphaltTextures,
  updateCrowdAndFlashes,
  updateStarterReferee,
  type CrowdFlashSystem,
  type JdmCarRig,
  type StarterRefereeRig,
} from './undergroundDriftAssets';

export type RaceGameMode = 'drift' | 'f1';
export type RaceCameraMode = 'chase' | 'tvpod' | 'topdown';

export const TRACK_HALF_WIDTH = 11.5;
export const TOTAL_LAPS = 3;

export interface TrackSample {
  t: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  curvature: number;
  /** Signed curvature (+ = right turn / +normal apex, - = left turn / -normal apex) */
  signedCurvature: number;
}

export interface ShortcutCorridor {
  id: 'viaduct' | 'ramp';
  label: string;
  entryIdx: number;
  exitIdx: number;
  entryT: number;
  exitT: number;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  dx: number;
  dz: number;
  nx: number;
  nz: number;
  length: number;
  halfWidth: number;
  coveredSectorsMask: number;
  rampStart: number;
  rampPeak: number;
  rampHeight: number;
  landStart: number;
  landEnd: number;
}

export interface MinimapPoint {
  x: number;
  y: number;
}

export interface CircuitMinimapData {
  points: MinimapPoint[];
  svgPath: string;
  shortcutPaths: string[];
  startPoint: MinimapPoint;
  project: (wx: number, wz: number) => MinimapPoint;
}

export interface RaceControlsInput {
  accelerate: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  nitro: boolean;
  /** Optional continuous analog steering from interactive steering wheel (-1 = right, +1 = left) */
  steerAnalog?: number | null;
}

export interface F1GridCarConfig {
  userId: string;
  username: string;
  gridIndex: number; // 0..7
  primaryColor: number;
  accentColor: number;
  underglowColor: number;
  hexColor: string;
  isLocal: boolean;
  /** True when this grid car is driven by local AI (Solo AI Training with 2..8 cars) */
  isAi?: boolean;
}

export interface F1CarMovePacket {
  user_id: string;
  /** World X coordinate */
  x: number;
  /** World Z coordinate (2D track plane Y) */
  y: number;
  /** Optional 3D elevation */
  elevation?: number;
  /** Car heading angle in radians */
  angle: number;
  vx?: number;
  vz?: number;
  speed?: number;
  steer?: number;
  nitro?: boolean;
  braking?: boolean;
  drs?: boolean;
  lap?: number;
  progress?: number;
  ts?: number;
}

export interface RaceRacerSnapshot {
  userId: string;
  username: string;
  hexColor: string;
  x: number;
  z: number;
  heading: number;
  lap: number;
  progress: number;
  isLocal: boolean;
}

export interface RaceHudSnapshot {
  speedKmh: number;
  gear: number;
  nitro: number;
  nitroActive: boolean;
  lap: number;
  totalLaps: number;
  totalProgress: number;
  opponentProgress: number;
  position: number;
  totalRacers?: number;
  racers?: RaceRacerSnapshot[];
  playerX: number;
  playerZ: number;
  opponentX: number;
  opponentZ: number;
  wrongWay: boolean;
  drifting: boolean;
  inShortcut: boolean;
  shortcutLabel: string | null;
  airborne: boolean;
  distanceMeters: number;
  totalDistanceMeters: number;
  elapsedMs: number;
  /** Normalized steering wheel angle in [-1, 1] (+1 = left, -1 = right) */
  steerAngle: number;
  /** Current drift slip angle in degrees */
  driftAngleDeg: number;
  /** Cumulative drift score during the race */
  driftScore: number;
  /** Normalized motion blur / speed-warp intensity [0..1] */
  motionBlur: number;
  /** Official F1 telemetry & rules fields */
  rpmRatio: number;
  currentLapMs: number;
  bestLapMs: number | null;
  penaltyMs: number;
  inDrsZone: boolean;
  drsOpen: boolean;
  inPitLane: boolean;
  trackLimitsCount: number;
  jumpStartPenalty: boolean;
  stewardAlert: string | null;
  f1LightsLit: number;
}

export interface RacingEngineCallbacks {
  onHudUpdate: (hud: RaceHudSnapshot) => void;
  onTelemetrySend?: (packet: CorridaTelemetryPacket) => void;
  onCarMoveSend?: (packet: F1CarMovePacket) => void;
  onFinish?: (finishTimeMs: number) => void;
}

export interface RacingEngineOptions {
  container: HTMLElement;
  playerSlot: 1 | 2;
  totalLaps?: number;
  soloAiOpponent?: boolean;
  /** Independent mode: 'drift' (Underground Drift Street) or 'f1' (Official Formula 1 Grand Prix) */
  gameMode?: RaceGameMode;
  /** Optional public Supabase .glb/.gltf URL for the mode's 3D car model */
  customModelUrl?: string | null;
  /** Optional 2-8 player Formula 1 multiplayer grid with custom team liveries */
  multiplayerGrid?: F1GridCarConfig[] | null;
  callbacks: RacingEngineCallbacks;
}

// ============================================================================
// CLOSED URBAN STREET CIRCUIT GEOMETRY, REAL SHORTCUTS & MINIMAP PROJECTION
// ============================================================================

const CIRCUIT_CONTROL_POINTS: Array<[number, number]> = [
  [0, 125],
  [0, 0], // Start / Finish urban avenue heading -Z
  [0, -140],
  [52, -215], // Turn 1 sweeping right
  [142, -218],
  [208, -155], // Turn 2 fast sweeper
  [192, -62], // S-Chicane entry
  [118, -16], // Chicane apex left
  [148, 68], // Chicane exit right
  [218, 134], // Hairpin entry
  [172, 222], // Hairpin apex
  [76, 224], // Back return
  [16, 188], // Final corner onto main avenue
];

const SAMPLE_COUNT = 420;

interface CircuitGeometryData {
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  shortcuts: ShortcutCorridor[];
  innerBarrierGaps: Array<[number, number]>;
  totalLength: number;
  startIndex: number;
  minimap: CircuitMinimapData;
}

let cachedCircuitData: CircuitGeometryData | null = null;

function createShortcutCorridor(
  samples: TrackSample[],
  id: 'viaduct' | 'ramp',
  label: string,
  entryIdx: number,
  exitIdx: number,
  halfWidth: number,
  coveredSectorsMask: number
): ShortcutCorridor {
  const sEntry = samples[entryIdx % samples.length];
  const sExit = samples[exitIdx % samples.length];

  // Anchor slightly inside the inner edge of the main avenue for seamless entry/exit
  const startX = sEntry.x + sEntry.nx * (TRACK_HALF_WIDTH - 1.2);
  const startZ = sEntry.z + sEntry.nz * (TRACK_HALF_WIDTH - 1.2);
  const endX = sExit.x + sExit.nx * (TRACK_HALF_WIDTH - 1.2);
  const endZ = sExit.z + sExit.nz * (TRACK_HALF_WIDTH - 1.2);

  const rawDx = endX - startX;
  const rawDz = endZ - startZ;
  const length = Math.hypot(rawDx, rawDz) || 1;
  const dx = rawDx / length;
  const dz = rawDz / length;
  const nx = -dz;
  const nz = dx;

  const isRamp = id === 'ramp';
  return {
    id,
    label,
    entryIdx,
    exitIdx,
    entryT: sEntry.t,
    exitT: sExit.t,
    startX,
    startZ,
    endX,
    endZ,
    dx,
    dz,
    nx,
    nz,
    length,
    halfWidth,
    coveredSectorsMask,
    rampStart: isRamp ? length * 0.28 : 0,
    rampPeak: isRamp ? length * 0.48 : 0,
    rampHeight: isRamp ? 3.9 : 0,
    landStart: isRamp ? length * 0.66 : 0,
    landEnd: isRamp ? length * 0.84 : 0,
  };
}

function buildCircuitData(): CircuitGeometryData {
  if (cachedCircuitData) return cachedCircuitData;

  const vectors = CIRCUIT_CONTROL_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(vectors, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();

  const rawPoints = curve.getSpacedPoints(SAMPLE_COUNT);
  const samples: TrackSample[] = [];

  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = rawPoints[(i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const curr = rawPoints[i];
    const next = rawPoints[(i + 1) % SAMPLE_COUNT];

    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    // Right-hand perpendicular vector on XZ plane relative to tangent (tx, tz) -> always points INSIDE clockwise loop
    const nx = -tz;
    const nz = tx;

    const dx1 = curr.x - prev.x;
    const dz1 = curr.z - prev.z;
    const dx2 = next.x - curr.x;
    const dz2 = next.z - curr.z;
    const l1 = Math.hypot(dx1, dz1) || 1;
    const l2 = Math.hypot(dx2, dz2) || 1;
    const cross = (dx1 * dz2 - dz1 * dx2) / (l1 * l2);

    samples.push({
      t: i / SAMPLE_COUNT,
      x: curr.x,
      z: curr.z,
      tx,
      tz,
      nx,
      nz,
      curvature: Math.abs(cross),
      signedCurvature: cross,
    });
  }

  // Locate sample closest to (0, 0) on the main straight to anchor t = 0 cleanly
  let startIndex = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const s = samples[i];
    const d2 = s.x * s.x + s.z * s.z;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      startIndex = i;
    }
  }

  // Rotate samples so index 0 is exact Start/Finish line (0, 0) heading -Z
  const orderedSamples: TrackSample[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const src = samples[(startIndex + i) % SAMPLE_COUNT];
    orderedSamples.push({
      ...src,
      t: i / SAMPLE_COUNT,
    });
  }

  // Build 2 genuine risk/reward urban shortcuts cutting across major corners:
  // 1) Illuminated Concrete Parking Garage / Viaduct Underpass cutting Turn 1 & Turn 2
  // 2) Illuminated Urban Jump Ramp Plaza cutting the South Hairpin
  const shortcuts: ShortcutCorridor[] = [
    createShortcutCorridor(
      orderedSamples,
      'viaduct',
      'ATALHO BECO NEON',
      35,
      146,
      5.6,
      1 | 2
    ),
    createShortcutCorridor(
      orderedSamples,
      'ramp',
      'ATALHO RAMPA NOTURNA',
      242,
      336,
      6.4,
      4 | 8
    ),
  ];

  // Physical openings along the inner (+1) street barrier at all 4 shortcut mouths
  const innerBarrierGaps: Array<[number, number]> = [
    [29, 43],
    [139, 153],
    [235, 249],
    [329, 343],
  ];

  // Build normalized SVG minimap projection (0..100 with 8px padding)
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of orderedSamples) {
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

  const project = (wx: number, wz: number): MinimapPoint => ({
    x: Number((offsetX + (wx - minX) * scale).toFixed(2)),
    y: Number((offsetY + (wz - minZ) * scale).toFixed(2)),
  });

  const minimapPoints: MinimapPoint[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i += 4) {
    minimapPoints.push(project(orderedSamples[i].x, orderedSamples[i].z));
  }
  const svgPath =
    minimapPoints.map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x},${pt.y}`).join(' ') + ' Z';

  const shortcutPaths = shortcuts.map((sc) => {
    const p1 = project(sc.startX, sc.startZ);
    const p2 = project(sc.endX, sc.endZ);
    return `M${p1.x},${p1.y} L${p2.x},${p2.y}`;
  });

  cachedCircuitData = {
    curve,
    samples: orderedSamples,
    shortcuts,
    innerBarrierGaps,
    totalLength,
    startIndex: 0,
    minimap: {
      points: minimapPoints,
      svgPath,
      shortcutPaths,
      startPoint: project(orderedSamples[0].x, orderedSamples[0].z),
      project,
    },
  };

  return cachedCircuitData;
}

export function getCircuitMinimapData(): CircuitMinimapData {
  return buildCircuitData().minimap;
}

// ============================================================================
// PROCEDURAL CANVAS TEXTURES (ZERO EXTERNAL NETWORK ASSETS — NFS URBAN STYLE)
// ============================================================================

function createAsphaltTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Deep urban street asphalt
  ctx.fillStyle = '#242830';
  ctx.fillRect(0, 0, 512, 512);

  // Realistic darker tire-wear tracks
  const grooveLeft = ctx.createLinearGradient(96, 0, 208, 0);
  grooveLeft.addColorStop(0, 'rgba(12,14,18,0)');
  grooveLeft.addColorStop(0.5, 'rgba(10,12,16,0.38)');
  grooveLeft.addColorStop(1, 'rgba(12,14,18,0)');
  ctx.fillStyle = grooveLeft;
  ctx.fillRect(96, 0, 112, 512);

  const grooveRight = ctx.createLinearGradient(304, 0, 416, 0);
  grooveRight.addColorStop(0, 'rgba(12,14,18,0)');
  grooveRight.addColorStop(0.5, 'rgba(10,12,16,0.38)');
  grooveRight.addColorStop(1, 'rgba(12,14,18,0)');
  ctx.fillStyle = grooveRight;
  ctx.fillRect(304, 0, 112, 512);

  // Asphalt micro-aggregate grain & subtle city pavement texture
  for (let i = 0; i < 7200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 26 + Math.floor(Math.random() * 38);
    ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 5},0.46)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Outer white urban avenue boundary lines
  ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
  ctx.fillRect(14, 0, 9, 512);
  ctx.fillRect(489, 0, 9, 512);

  // Iconic downtown double-yellow dashed urban center lines
  ctx.fillStyle = 'rgba(250, 204, 21, 0.78)';
  for (let y = 12; y < 512; y += 64) {
    ctx.fillRect(247, y, 6, 36);
    ctx.fillRect(259, y, 6, 36);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCurbTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const stripeH = 64;
  for (let y = 0; y < 256; y += stripeH) {
    const isRed = (y / stripeH) % 2 === 0;
    ctx.fillStyle = isRed ? '#c81e1e' : '#f1f5f9';
    ctx.fillRect(0, y, 128, stripeH);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
    ctx.fillRect(0, y, 128, 5);
    ctx.fillRect(0, y + stripeH - 5, 128, 5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCheckeredTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const cols = 16;
  const rows = 4;
  const cw = canvas.width / cols;
  const ch = canvas.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#0f172a';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createUrbanGroundTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Sunlit urban concrete plaza & sidewalk blocks
  ctx.fillStyle = '#6b7280';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concrete paving grid
  ctx.strokeStyle = 'rgba(42, 48, 58, 0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // City concrete speckle & weathering
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const s = 88 + Math.floor(Math.random() * 44);
    ctx.fillStyle = `rgba(${s},${s + 2},${s + 4},0.34)`;
    ctx.fillRect(x, y, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(44, 44);
  tex.anisotropy = maxAniso;
  return tex;
}

function createBuildingFacadeTexture(
  variant: 'glass' | 'steel' | 'concrete',
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  if (variant === 'glass') {
    ctx.fillStyle = '#334e68';
    ctx.fillRect(0, 0, 256, 512);
  } else if (variant === 'steel') {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 256, 512);
  } else {
    ctx.fillStyle = '#9ca3af';
    ctx.fillRect(0, 0, 256, 512);
  }

  const cols = variant === 'glass' ? 8 : 6;
  const rows = 16;
  const padX = 6;
  const padY = 6;
  const w = (256 - padX * (cols + 1)) / cols;
  const h = (512 - padY * (rows + 1)) / rows;

  for (let r = 0; r < rows; r++) {
    // Structural floor slab accent
    ctx.fillStyle = variant === 'concrete' ? '#6b7280' : '#1e293b';
    ctx.fillRect(0, r * (h + padY), 256, 4);

    for (let c = 0; c < cols; c++) {
      const x = padX + c * (w + padX);
      const y = padY + r * (h + padY);
      const lit = Math.random();
      if (variant === 'glass') {
        ctx.fillStyle =
          lit > 0.72 ? '#bae6fd' : lit > 0.35 ? '#60a5fa' : '#1e3a5f';
      } else if (variant === 'steel') {
        ctx.fillStyle =
          lit > 0.78 ? '#e2e8f0' : lit > 0.4 ? '#64748b' : '#1e293b';
      } else {
        ctx.fillStyle =
          lit > 0.75 ? '#dbeafe' : lit > 0.35 ? '#475569' : '#1f2937';
      }
      ctx.fillRect(x, y, w, h);

      // Subtle daytime sky reflection streak across glass
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(x, y, w, h * 0.3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createShortcutArrowTexture(
  accentHex: string,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 512);

  // Subtle dark runway glow strip
  ctx.fillStyle = 'rgba(6, 18, 32, 0.52)';
  ctx.fillRect(20, 0, 216, 512);

  // Side neon guide borders
  ctx.fillStyle = accentHex;
  ctx.fillRect(20, 0, 10, 512);
  ctx.fillRect(226, 0, 10, 512);

  // 3 stacked bold glowing chevrons pointing forward (+V direction)
  for (let i = 0; i < 3; i++) {
    const cy = 96 + i * 160;
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 26;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(52, cy + 44);
    ctx.lineTo(128, cy - 34);
    ctx.lineTo(204, cy + 44);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(64, cy + 38);
    ctx.lineTo(128, cy - 26);
    ctx.lineTo(192, cy + 38);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createShortcutSignTexture(
  title: string,
  accentHex: string,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#09111f';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 118);

  ctx.fillStyle = accentHex;
  ctx.font = '900 44px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createSkyDomeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Crisp sunlit Need for Speed metropolitan blue sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#105cc2');
  grad.addColorStop(0.28, '#2b86ea');
  grad.addColorStop(0.47, '#87c9fb');
  grad.addColorStop(0.55, '#e2f1ff');
  grad.addColorStop(0.62, '#b9d4ea');
  grad.addColorStop(1.0, '#5a6573');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Bright midday sun glow
  const sunGrad = ctx.createRadialGradient(710, 145, 8, 710, 145, 140);
  sunGrad.addColorStop(0, 'rgba(255, 255, 240, 1)');
  sunGrad.addColorStop(0.22, 'rgba(255, 248, 212, 0.68)');
  sunGrad.addColorStop(1, 'rgba(255, 248, 220, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(550, 10, 320, 280);

  // Crisp daylight cumulus clouds
  for (let i = 0; i < 52; i++) {
    const cx = Math.random() * 1024;
    const cy = 78 + Math.random() * 155;
    const puffs = 3 + Math.floor(Math.random() * 4);
    for (let p = 0; p < puffs; p++) {
      const px = cx + (p - puffs / 2) * (16 + Math.random() * 14);
      const py = cy + (Math.random() - 0.5) * 10;
      const rx = 24 + Math.random() * 40;
      const ry = 10 + Math.random() * 14;
      ctx.fillStyle = `rgba(255, 255, 255, ${0.44 + Math.random() * 0.34})`;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 24, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.74)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.44)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGantryBannerTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#090e1a';
  ctx.fillRect(0, 0, 1024, 160);

  // Checkered accents on both ends
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#111827';
      ctx.fillRect(c * 32, r * 32, 32, 32);
      ctx.fillRect(1024 - (c + 1) * 32, r * 32, 32, 32);
    }
  }

  ctx.fillStyle = '#ff4f17';
  ctx.fillRect(128, 0, 768, 12);
  ctx.fillRect(128, 148, 768, 12);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 54px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CORRIDA 3D · STREET CITY GP', 512, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

// ============================================================================
// TRACK RIBBON & GAP-AWARE URBAN BARRIER GEOMETRY BUILDERS
// ============================================================================

function buildTrackRibbon(
  samples: TrackSample[],
  offsetLeft: number,
  offsetRight: number,
  yLeft: number,
  yRight: number,
  vRepeat: number
): THREE.BufferGeometry {
  const count = samples.length;
  const positions = new Float32Array((count + 1) * 2 * 3);
  const normals = new Float32Array((count + 1) * 2 * 3);
  const uvs = new Float32Array((count + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const s = samples[i % count];
    const v = (i / count) * vRepeat;

    const lx = s.x + s.nx * offsetLeft;
    const lz = s.z + s.nz * offsetLeft;
    const rx = s.x + s.nx * offsetRight;
    const rz = s.z + s.nz * offsetRight;

    const basePos = i * 6;
    positions[basePos] = lx;
    positions[basePos + 1] = yLeft;
    positions[basePos + 2] = lz;
    positions[basePos + 3] = rx;
    positions[basePos + 4] = yRight;
    positions[basePos + 5] = rz;

    normals[basePos] = 0;
    normals[basePos + 1] = 1;
    normals[basePos + 2] = 0;
    normals[basePos + 3] = 0;
    normals[basePos + 4] = 1;
    normals[basePos + 5] = 0;

    const baseUv = i * 4;
    uvs[baseUv] = 0;
    uvs[baseUv + 1] = v;
    uvs[baseUv + 2] = 1;
    uvs[baseUv + 3] = v;

    if (i < count) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Upward (+Y) triangle winding so asphalt, curbs, and sidewalks render crisply from above
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function isSampleInGaps(idx: number, gaps?: Array<[number, number]>): boolean {
  if (!gaps || gaps.length === 0) return false;
  for (const [gStart, gEnd] of gaps) {
    if (idx >= gStart && idx <= gEnd) return true;
  }
  return false;
}

function buildGuardRailRibbon(
  samples: TrackSample[],
  lateralOffset: number,
  yBottom: number,
  yTop: number,
  gapRanges?: Array<[number, number]>
): THREE.BufferGeometry {
  const count = samples.length;
  const positions = new Float32Array((count + 1) * 2 * 3);
  const uvs = new Float32Array((count + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const s = samples[i % count];
    const wx = s.x + s.nx * lateralOffset;
    const wz = s.z + s.nz * lateralOffset;

    const basePos = i * 6;
    positions[basePos] = wx;
    positions[basePos + 1] = yBottom;
    positions[basePos + 2] = wz;
    positions[basePos + 3] = wx;
    positions[basePos + 4] = yTop;
    positions[basePos + 5] = wz;

    const baseUv = i * 4;
    uvs[baseUv] = (i / count) * 140;
    uvs[baseUv + 1] = 0;
    uvs[baseUv + 2] = (i / count) * 140;
    uvs[baseUv + 3] = 1;

    if (i < count && !isSampleInGaps(i, gapRanges)) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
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
// COMPOSITE 3D RACE CAR BUILDER (14+ ARTICULATED PARTS)
// ============================================================================

interface RaceCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontWheelPivots: THREE.Group[];
  wheelMeshes: THREE.Group[];
  brakeLightMat: THREE.MeshStandardMaterial;
  nitroFlames: THREE.Group;
  nitroOuterMeshes: THREE.Mesh[];
  nitroInnerMeshes: THREE.Mesh[];
  backfireFlames: THREE.Group;
  backfireMeshes: THREE.Mesh[];
}

function createRaceCarRig(
  primaryColor: number,
  accentColor: number,
  shadowTex: THREE.Texture,
  enableShadows: boolean
): RaceCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Grounded contact shadow plane right beneath car
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 6.2),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.085;
  root.add(contactShadow);

  // Metallic clearcoat body paint (SF90 XX Silver-White or Sporty Rival Rosso Corsa)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    metalness: 0.58,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });

  // Vibrant racing aero accents (Orange SF90 XX hood vents, intake, wing tips & rim pinstripe)
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    metalness: 0.22,
    roughness: 0.2,
    clearcoat: 0.95,
    clearcoatRoughness: 0.06,
  });

  // Matte forged carbon fiber (splitter, skirts, diffuser, roof pillars, wing blade, louver recesses)
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x11151d,
    metalness: 0.36,
    roughness: 0.46,
  });

  // Deep smoked reflective windshield & wraparound greenhouse
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x060b14,
    metalness: 0.95,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });

  // Brushed titanium/chrome quad exhaust tips
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.96,
    roughness: 0.12,
  });

  const exhaustInnerMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f17,
    roughness: 0.85,
    metalness: 0.2,
  });

  // Sharp horizontal LED headlights & DRL bars
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xf8fbff,
    emissiveIntensity: 3.4,
    roughness: 0.1,
  });

  // Full-width SF90 XX crimson LED tail bar (blazes intensely when braking)
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff1a1a,
    emissiveIntensity: 0.8,
    roughness: 0.16,
  });

  const yellowBadgeMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xca8a04,
    emissiveIntensity: 0.25,
    metalness: 0.45,
    roughness: 0.28,
  });

  const setShadow = (m: THREE.Object3D) => {
    m.castShadow = enableShadows;
    m.receiveShadow = enableShadows;
  };

  // 1. Main low wide supercar monocoque tub (Nose points toward +Z)
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.46, 4.52), paintMat);
  chassis.position.set(0, 0.54, 0.02);
  setShadow(chassis);
  bodyGroup.add(chassis);

  // 2. Sculpted sloped SF90 XX wedge hood & aggressive nose
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.3, 1.48), paintMat);
  nose.position.set(0, 0.64, 1.5);
  nose.rotation.x = 0.15;
  setShadow(nose);
  bodyGroup.add(nose);

  const frontBumperLip = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.22, 0.52), paintMat);
  frontBumperLip.position.set(0, 0.42, 2.16);
  setShadow(frontBumperLip);
  bodyGroup.add(frontBumperLip);

  // Front black mesh grille + signature center orange SF90 XX intake bezel
  const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.22, 0.14), carbonMat);
  frontGrille.position.set(0, 0.37, 2.38);
  bodyGroup.add(frontGrille);

  const centerIntakeAccent = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.16), accentMat);
  centerIntakeAccent.position.set(0, 0.37, 2.41);
  bodyGroup.add(centerIntakeAccent);

  const noseBadge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.14), yellowBadgeMat);
  noseBadge.position.set(0, 0.72, 2.12);
  noseBadge.rotation.x = 0.18;
  bodyGroup.add(noseBadge);

  // Dual sculpted orange S-duct hood air extractors (SF90 XX hallmark!)
  const hoodVentGeo = new THREE.BoxGeometry(0.32, 0.06, 0.54);
  const hoodVentL = new THREE.Mesh(hoodVentGeo, accentMat);
  hoodVentL.position.set(0.24, 0.81, 1.38);
  hoodVentL.rotation.x = 0.15;
  bodyGroup.add(hoodVentL);

  const hoodVentR = hoodVentL.clone();
  hoodVentR.position.x = -0.24;
  bodyGroup.add(hoodVentR);

  // 3. Carbon front splitter, dive canards & sculpted side skirts
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.08, 0.64), carbonMat);
  splitter.position.set(0, 0.23, 2.24);
  setShadow(splitter);
  bodyGroup.add(splitter);

  const skirtLeft = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 2.75), carbonMat);
  skirtLeft.position.set(1.07, 0.26, -0.02);
  bodyGroup.add(skirtLeft);

  const skirtRight = skirtLeft.clone();
  skirtRight.position.x = -1.07;
  bodyGroup.add(skirtRight);

  // 4. Muscular sculpted front fenders + rear haunches + SF90 XX triple fender louvers
  const frontFenderGeo = new THREE.BoxGeometry(0.44, 0.34, 1.38);
  const rearHaunchGeo = new THREE.BoxGeometry(0.46, 0.44, 2.02);
  const sideIntakeGeo = new THREE.BoxGeometry(0.16, 0.28, 0.64);
  const louverGeo = new THREE.BoxGeometry(0.22, 0.04, 0.1);

  for (const side of [-1, 1]) {
    const fFender = new THREE.Mesh(frontFenderGeo, paintMat);
    fFender.position.set(side * 0.9, 0.72, 1.36);
    setShadow(fFender);
    bodyGroup.add(fFender);

    const rHaunch = new THREE.Mesh(rearHaunchGeo, paintMat);
    rHaunch.position.set(side * 0.92, 0.7, -0.96);
    setShadow(rHaunch);
    bodyGroup.add(rHaunch);

    // Deep carbon side air intake scoops ahead of rear wheels
    const intake = new THREE.Mesh(sideIntakeGeo, carbonMat);
    intake.position.set(side * 1.11, 0.68, -0.52);
    bodyGroup.add(intake);

    // 3 dark aerodynamic fender louver slots on front & rear arches
    for (let l = 0; l < 3; l++) {
      const fLouver = new THREE.Mesh(louverGeo, carbonMat);
      fLouver.position.set(side * 0.92, 0.9, 1.15 + l * 0.19);
      bodyGroup.add(fLouver);

      const rLouver = new THREE.Mesh(louverGeo, carbonMat);
      rLouver.position.set(side * 0.94, 0.93, -1.25 - l * 0.19);
      bodyGroup.add(rLouver);
    }

    // Sleek wing mirrors on dark stalks
    const mirrorStalk = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.08), carbonMat);
    mirrorStalk.position.set(side * 1.08, 0.92, 0.42);
    bodyGroup.add(mirrorStalk);

    const mirrorCap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.18), paintMat);
    mirrorCap.position.set(side * 1.18, 0.97, 0.38);
    bodyGroup.add(mirrorCap);
  }

  // 5. Matte black SF90 XX teardrop cabin & wraparound smoked reflective glass
  const cabinGlass = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.44, 1.92), glassMat);
  cabinGlass.position.set(0, 0.97, -0.14);
  setShadow(cabinGlass);
  bodyGroup.add(cabinGlass);

  const windshieldSlope = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.24, 0.76), glassMat);
  windshieldSlope.position.set(0, 0.9, 0.72);
  windshieldSlope.rotation.x = 0.56;
  bodyGroup.add(windshieldSlope);

  // Gloss/matte carbon black roof panel (signature contrast on SF90 XX!)
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.11, 1.24), carbonMat);
  roofCap.position.set(0, 1.21, -0.24);
  setShadow(roofCap);
  bodyGroup.add(roofCap);

  // Slatted rear engine deck revealing red/orange twin-turbo V8 manifold cover
  const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.18, 1.28), carbonMat);
  rearDeck.position.set(0, 0.87, -1.48);
  rearDeck.rotation.x = -0.11;
  bodyGroup.add(rearDeck);

  const v8PlenumL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.82), accentMat);
  v8PlenumL.position.set(0.24, 0.96, -1.45);
  v8PlenumL.rotation.x = -0.11;
  bodyGroup.add(v8PlenumL);

  const v8PlenumR = v8PlenumL.clone();
  v8PlenumR.position.x = -0.24;
  bodyGroup.add(v8PlenumR);

  // 6. Fixed SF90 XX Rear GT Wing (carbon blade + twin struts + vibrant orange endplates)
  const strutGeo = new THREE.BoxGeometry(0.08, 0.48, 0.36);
  const strutL = new THREE.Mesh(strutGeo, carbonMat);
  strutL.position.set(0.62, 1.12, -2.04);
  bodyGroup.add(strutL);

  const strutR = strutL.clone();
  strutR.position.x = -0.62;
  bodyGroup.add(strutR);

  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.08, 0.42), carbonMat);
  wingBlade.position.set(0, 1.37, -2.14);
  wingBlade.rotation.x = 0.11;
  setShadow(wingBlade);
  bodyGroup.add(wingBlade);

  const endplateGeo = new THREE.BoxGeometry(0.07, 0.28, 0.52);
  const endL = new THREE.Mesh(endplateGeo, accentMat);
  endL.position.set(1.1, 1.35, -2.14);
  bodyGroup.add(endL);

  const endR = endL.clone();
  endR.position.x = -1.1;
  bodyGroup.add(endR);

  // 7. Aggressive Rear Carbon Diffuser with Aero Fins + 4 QUAD EXHAUST PIPES
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.28, 0.34), carbonMat);
  diffuser.position.set(0, 0.34, -2.26);
  bodyGroup.add(diffuser);

  const finGeo = new THREE.BoxGeometry(0.04, 0.24, 0.38);
  for (const fx of [-0.78, -0.06, 0.06, 0.78]) {
    const fin = new THREE.Mesh(finGeo, carbonMat);
    fin.position.set(fx, 0.28, -2.28);
    bodyGroup.add(fin);
  }

  const quadExhaustX = [-0.56, -0.24, 0.24, 0.56];
  const exhaustOuterGeo = new THREE.CylinderGeometry(0.082, 0.09, 0.34, 14);
  exhaustOuterGeo.rotateX(Math.PI / 2);
  const exhaustBoreGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.08, 12);
  exhaustBoreGeo.rotateX(Math.PI / 2);

  for (const ex of quadExhaustX) {
    const pipe = new THREE.Mesh(exhaustOuterGeo, chromeMat);
    pipe.position.set(ex, 0.41, -2.36);
    bodyGroup.add(pipe);

    const bore = new THREE.Mesh(exhaustBoreGeo, exhaustInnerMat);
    bore.position.set(ex, 0.41, -2.51);
    bodyGroup.add(bore);
  }

  // 8. Sharp Horizontal SF90 XX LED Headlights + Triple DRL Slash Accents
  const headGeo = new THREE.BoxGeometry(0.5, 0.09, 0.14);
  const headL = new THREE.Mesh(headGeo, headlightMat);
  headL.position.set(0.68, 0.63, 2.24);
  headL.rotation.y = -0.2;
  bodyGroup.add(headL);

  const headR = new THREE.Mesh(headGeo, headlightMat);
  headR.position.set(-0.68, 0.63, 2.24);
  headR.rotation.y = 0.2;
  bodyGroup.add(headR);

  // 9. Dynamic Full-Width SF90 XX LED Tail Light Bar
  const brakeBar = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.11, 0.1), brakeLightMat);
  brakeBar.position.set(0, 0.72, -2.27);
  bodyGroup.add(brakeBar);

  // 10. 4 Animated Blue Nitro Plasma Cones (firing from ALL 4 QUAD EXHAUSTS!)
  const nitroFlames = new THREE.Group();
  nitroFlames.visible = false;
  bodyGroup.add(nitroFlames);

  const outerFlameMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const innerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const outerGeo = new THREE.ConeGeometry(0.145, 1.75, 10);
  outerGeo.rotateX(-Math.PI / 2);
  outerGeo.translate(0, 0, -0.88);

  const innerGeo = new THREE.ConeGeometry(0.075, 1.05, 8);
  innerGeo.rotateX(-Math.PI / 2);
  innerGeo.translate(0, 0, -0.52);

  const nitroOuterMeshes: THREE.Mesh[] = [];
  const nitroInnerMeshes: THREE.Mesh[] = [];

  for (const xPos of quadExhaustX) {
    const outer = new THREE.Mesh(outerGeo, outerFlameMat);
    outer.position.set(xPos, 0.41, -2.48);
    nitroFlames.add(outer);
    nitroOuterMeshes.push(outer);

    const inner = new THREE.Mesh(innerGeo, innerFlameMat);
    inner.position.set(xPos, 0.41, -2.48);
    nitroFlames.add(inner);
    nitroInnerMeshes.push(inner);
  }

  // 11. 4 Synchronized Exhaust Backfire Pop Flashes (fiery orange-gold snap bursts)
  const backfireFlames = new THREE.Group();
  backfireFlames.visible = false;
  bodyGroup.add(backfireFlames);

  const backfireMat = new THREE.MeshBasicMaterial({
    color: 0xff6a00,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const backfireCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const bfOuterGeo = new THREE.ConeGeometry(0.14, 0.85, 8);
  bfOuterGeo.rotateX(-Math.PI / 2);
  bfOuterGeo.translate(0, 0, -0.42);

  const bfCoreGeo = new THREE.ConeGeometry(0.075, 0.48, 8);
  bfCoreGeo.rotateX(-Math.PI / 2);
  bfCoreGeo.translate(0, 0, -0.24);

  const backfireMeshes: THREE.Mesh[] = [];
  for (const xPos of quadExhaustX) {
    const bfOuter = new THREE.Mesh(bfOuterGeo, backfireMat);
    bfOuter.position.set(xPos, 0.41, -2.48);
    backfireFlames.add(bfOuter);
    backfireMeshes.push(bfOuter);

    const bfCore = new THREE.Mesh(bfCoreGeo, backfireCoreMat);
    bfCore.position.set(xPos, 0.41, -2.48);
    backfireFlames.add(bfCore);
    backfireMeshes.push(bfCore);
  }

  // 12. 4 Articulated Forged Black Wheels with Orange Rim Pinstripe & Yellow Center Cap
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x13151a,
    roughness: 0.88,
    metalness: 0.06,
  });
  const forgedBlackRimMat = new THREE.MeshStandardMaterial({
    color: 0x181c24,
    roughness: 0.28,
    metalness: 0.85,
  });

  const wheelPositions: Array<{ x: number; z: number; isFront: boolean; side: number }> = [
    { x: 1.07, z: 1.42, isFront: true, side: 1 },
    { x: -1.07, z: 1.42, isFront: true, side: -1 },
    { x: 1.09, z: -1.36, isFront: false, side: 1 },
    { x: -1.09, z: -1.36, isFront: false, side: -1 },
  ];

  const frontWheelPivots: THREE.Group[] = [];
  const wheelMeshes: THREE.Group[] = [];

  const tireGeo = new THREE.CylinderGeometry(0.41, 0.41, 0.36, 20);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.38, 16);
  rimGeo.rotateZ(Math.PI / 2);
  const rimStripeGeo = new THREE.TorusGeometry(0.295, 0.018, 8, 24);
  rimStripeGeo.rotateY(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.39, 0.52, 0.065);
  const hubGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.41, 12);
  hubGeo.rotateZ(Math.PI / 2);

  for (const wp of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, 0.41, wp.z);
    root.add(pivot);

    const wheelSpinGroup = new THREE.Group();
    pivot.add(wheelSpinGroup);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    setShadow(tire);
    wheelSpinGroup.add(tire);

    const rim = new THREE.Mesh(rimGeo, forgedBlackRimMat);
    wheelSpinGroup.add(rim);

    // Signature SF90 XX orange rim lip pinstripe on outer wheel face
    const rimStripe = new THREE.Mesh(rimStripeGeo, accentMat);
    rimStripe.position.x = wp.side * 0.185;
    wheelSpinGroup.add(rimStripe);

    // 5-spoke forged star geometry
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, forgedBlackRimMat);
      spoke.rotation.x = (s / 5) * Math.PI;
      wheelSpinGroup.add(spoke);
    }

    // Yellow Scuderia-style center lock hub
    const hub = new THREE.Mesh(hubGeo, yellowBadgeMat);
    wheelSpinGroup.add(hub);

    wheelMeshes.push(wheelSpinGroup);
    if (wp.isFront) frontWheelPivots.push(pivot);
  }

  return {
    root,
    bodyGroup,
    frontWheelPivots,
    wheelMeshes,
    brakeLightMat,
    nitroFlames,
    nitroOuterMeshes,
    nitroInnerMeshes,
    backfireFlames,
    backfireMeshes,
  };
}

// ============================================================================
// PROCEDURAL WEB AUDIO V8 BITURBO, BACKFIRE, TURBO NITRO, SCREECH & BEEPS
// ============================================================================

class RaceAudioSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // V8 Biturbo engine oscillators
  private oscSub: OscillatorNode | null = null;
  private oscBankA: OscillatorNode | null = null;
  private oscBankB: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // High-RPM Ferrari V12 harmonic shriek layer (swells above 145 KM/H & under Nitro)
  private oscV12A: OscillatorNode | null = null;
  private oscV12B: OscillatorNode | null = null;
  private v12Filter: BiquadFilterNode | null = null;
  private v12Gain: GainNode | null = null;

  // High-pitched Nitro turbo whine + pressurized exhaust jet
  private turboOscMain: OscillatorNode | null = null;
  private turboOscSub: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private nitroJetFilter: BiquadFilterNode | null = null;
  private nitroJetGain: GainNode | null = null;

  // Sharp-corner tire screech bus
  private screechOscA: OscillatorNode | null = null;
  private screechOscB: OscillatorNode | null = null;
  private screechNoiseFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;

  private muted = false;
  private started = false;
  private turboSpool = 0;

  private createSaturationCurve(amount = 24): Float32Array<ArrayBuffer> {
    const samples = 256;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  public unlock() {
    if (typeof window === 'undefined') return;
    if (this.started && this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : 0.92;
      masterGain.connect(ctx.destination);
      this.masterGain = masterGain;

      // Shared 2-second white noise buffer for nitro jet, tire screech & backfire pops
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noiseBuf;

      // 1. V8 BITURBO ENGINE BUS (Sub rumble + dual detuned cross-plane banks + harmonic snarl)
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.createSaturationCurve(22);
      shaper.oversample = '2x';

      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 340;
      engineFilter.Q.value = 2.8;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0;

      const oscSub = ctx.createOscillator();
      oscSub.type = 'triangle';
      oscSub.frequency.value = 34;

      const oscBankA = ctx.createOscillator();
      oscBankA.type = 'sawtooth';
      oscBankA.frequency.value = 68;

      const oscBankB = ctx.createOscillator();
      oscBankB.type = 'sawtooth';
      oscBankB.frequency.value = 69.1;

      const oscHarmonic = ctx.createOscillator();
      oscHarmonic.type = 'triangle';
      oscHarmonic.frequency.value = 102;

      const subGain = ctx.createGain();
      subGain.gain.value = 0.72;
      const bankGain = ctx.createGain();
      bankGain.gain.value = 0.45;
      const harmGain = ctx.createGain();
      harmGain.gain.value = 0.28;

      oscSub.connect(subGain);
      oscBankA.connect(bankGain);
      oscBankB.connect(bankGain);
      oscHarmonic.connect(harmGain);

      subGain.connect(shaper);
      bankGain.connect(shaper);
      harmGain.connect(shaper);
      shaper.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(masterGain);

      // 1B. FERRARI V12 HIGH-RPM SHRIEK LAYER (2x + 3x metallic overtones through resonant bandpass)
      const oscV12A = ctx.createOscillator();
      oscV12A.type = 'sawtooth';
      oscV12A.frequency.value = 180;

      const oscV12B = ctx.createOscillator();
      oscV12B.type = 'triangle';
      oscV12B.frequency.value = 270;

      const v12MixB = ctx.createGain();
      v12MixB.gain.value = 0.65;

      const v12Filter = ctx.createBiquadFilter();
      v12Filter.type = 'bandpass';
      v12Filter.frequency.value = 1450;
      v12Filter.Q.value = 2.1;

      const v12Gain = ctx.createGain();
      v12Gain.gain.value = 0;

      oscV12A.connect(v12Filter);
      oscV12B.connect(v12MixB);
      v12MixB.connect(v12Filter);
      v12Filter.connect(v12Gain);
      v12Gain.connect(masterGain);

      // 2. NITRO TURBOCHARGER WHINE + PRESSURIZED JET BUS
      const turboOscMain = ctx.createOscillator();
      turboOscMain.type = 'sine';
      turboOscMain.frequency.value = 1650;

      const turboOscSub = ctx.createOscillator();
      turboOscSub.type = 'triangle';
      turboOscSub.frequency.value = 825;

      const turboFilter = ctx.createBiquadFilter();
      turboFilter.type = 'bandpass';
      turboFilter.frequency.value = 2600;
      turboFilter.Q.value = 3.2;

      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;

      const turboSubMix = ctx.createGain();
      turboSubMix.gain.value = 0.35;

      turboOscMain.connect(turboFilter);
      turboOscSub.connect(turboSubMix);
      turboSubMix.connect(turboFilter);
      turboFilter.connect(turboGain);
      turboGain.connect(masterGain);

      const nitroNoise = ctx.createBufferSource();
      nitroNoise.buffer = noiseBuf;
      nitroNoise.loop = true;

      const nitroJetFilter = ctx.createBiquadFilter();
      nitroJetFilter.type = 'bandpass';
      nitroJetFilter.frequency.value = 1350;
      nitroJetFilter.Q.value = 1.6;

      const nitroJetGain = ctx.createGain();
      nitroJetGain.gain.value = 0;

      nitroNoise.connect(nitroJetFilter);
      nitroJetFilter.connect(nitroJetGain);
      nitroJetGain.connect(masterGain);

      // 3. CORNER TIRE SCREECH BUS
      const screechNoise = ctx.createBufferSource();
      screechNoise.buffer = noiseBuf;
      screechNoise.loop = true;

      const screechNoiseFilter = ctx.createBiquadFilter();
      screechNoiseFilter.type = 'bandpass';
      screechNoiseFilter.frequency.value = 2100;
      screechNoiseFilter.Q.value = 5.5;

      const screechOscA = ctx.createOscillator();
      screechOscA.type = 'triangle';
      screechOscA.frequency.value = 1240;

      const screechOscB = ctx.createOscillator();
      screechOscB.type = 'sine';
      screechOscB.frequency.value = 1635;

      const screechOscMix = ctx.createGain();
      screechOscMix.gain.value = 0.22;

      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;

      screechNoise.connect(screechNoiseFilter);
      screechNoiseFilter.connect(screechGain);
      screechOscA.connect(screechOscMix);
      screechOscB.connect(screechOscMix);
      screechOscMix.connect(screechGain);
      screechGain.connect(masterGain);

      oscSub.start();
      oscBankA.start();
      oscBankB.start();
      oscHarmonic.start();
      oscV12A.start();
      oscV12B.start();
      turboOscMain.start();
      turboOscSub.start();
      nitroNoise.start();
      screechNoise.start();
      screechOscA.start();
      screechOscB.start();

      this.oscSub = oscSub;
      this.oscBankA = oscBankA;
      this.oscBankB = oscBankB;
      this.oscHarmonic = oscHarmonic;
      this.engineFilter = engineFilter;
      this.engineGain = engineGain;
      this.oscV12A = oscV12A;
      this.oscV12B = oscV12B;
      this.v12Filter = v12Filter;
      this.v12Gain = v12Gain;
      this.turboOscMain = turboOscMain;
      this.turboOscSub = turboOscSub;
      this.turboGain = turboGain;
      this.nitroJetFilter = nitroJetFilter;
      this.nitroJetGain = nitroJetGain;
      this.screechOscA = screechOscA;
      this.screechOscB = screechOscB;
      this.screechNoiseFilter = screechNoiseFilter;
      this.screechGain = screechGain;
      this.started = true;

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    } catch {
      // Browser policy blocked audio until user gesture
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.92, this.ctx.currentTime, 0.04);
    }
  }

  public update(
    speedKmh: number,
    gear: number,
    accelerating: boolean,
    nitroActive: boolean,
    tireSlip: number,
    raceActive: boolean
  ) {
    if (
      !this.started ||
      !this.ctx ||
      !this.oscSub ||
      !this.oscBankA ||
      !this.oscBankB ||
      !this.oscHarmonic ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.oscV12A ||
      !this.oscV12B ||
      !this.v12Filter ||
      !this.v12Gain ||
      !this.turboOscMain ||
      !this.turboOscSub ||
      !this.turboGain ||
      !this.nitroJetFilter ||
      !this.nitroJetGain ||
      !this.screechGain ||
      !this.screechOscA ||
      !this.screechOscB ||
      !this.screechNoiseFilter
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    if (this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.06);
      this.v12Gain.gain.setTargetAtTime(0, now, 0.05);
      this.turboGain.gain.setTargetAtTime(0, now, 0.05);
      this.nitroJetGain.gain.setTargetAtTime(0, now, 0.05);
      this.screechGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    if (!raceActive) {
      // Gentle V8 idle burble on starting grid while waiting for green light
      const idlePulse = Math.sin(now * 17) * 1.4;
      const idleFreq = 46 + idlePulse;
      this.oscSub.frequency.setTargetAtTime(idleFreq * 0.5, now, 0.08);
      this.oscBankA.frequency.setTargetAtTime(idleFreq, now, 0.08);
      this.oscBankB.frequency.setTargetAtTime(idleFreq * 1.018, now, 0.08);
      this.oscHarmonic.frequency.setTargetAtTime(idleFreq * 1.5, now, 0.08);
      this.engineFilter.frequency.setTargetAtTime(220, now, 0.1);
      this.engineGain.gain.setTargetAtTime(0.042, now, 0.1);
      this.v12Gain.gain.setTargetAtTime(0, now, 0.06);
      this.turboGain.gain.setTargetAtTime(0, now, 0.06);
      this.nitroJetGain.gain.setTargetAtTime(0, now, 0.06);
      this.screechGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    // Realistic 6-speed gear RPM band curve
    const gearMin = [0, 0, 58, 108, 158, 212, 266][gear] ?? 0;
    const gearMax = [65, 68, 118, 168, 224, 278, 345][gear] ?? 345;
    const rpmFrac = Math.min(1.18, Math.max(0.08, (speedKmh - gearMin * 0.72) / Math.max(40, gearMax - gearMin * 0.72)));
    const speedNorm = Math.min(1.25, speedKmh / 290);

    // Deep V8 Biturbo fundamental frequency (46 Hz idle -> ~210 Hz redline)
    const baseFreq = 46 + rpmFrac * 112 + speedNorm * 26 + (nitroActive ? 32 : 0);

    this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);
    this.oscBankA.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.oscBankB.frequency.setTargetAtTime(baseFreq * 1.015, now, 0.04);
    this.oscHarmonic.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.04);

    // Exhaust filter opens dramatically under throttle & Nitro
    const throttleOpen = accelerating ? 480 : 120;
    const cutoff = 270 + rpmFrac * 1020 + throttleOpen + (nitroActive ? 620 : 0);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
    this.engineGain.gain.setTargetAtTime(
      0.065 + rpmFrac * 0.046 + (accelerating ? 0.032 : 0) + (nitroActive ? 0.025 : 0),
      now,
      0.05
    );

    // High-RPM Ferrari V12 scream swells seamlessly above 140 KM/H, high revs, or Nitro!
    const v12Drive = Math.min(
      1,
      Math.max(0, (speedKmh - 135) / 140) * 0.7 +
        Math.max(0, rpmFrac - 0.58) * 0.85 +
        (nitroActive ? 0.65 : 0)
    );
    const v12Base = baseFreq * (nitroActive ? 2.25 : 2.0);
    this.oscV12A.frequency.setTargetAtTime(v12Base, now, 0.04);
    this.oscV12B.frequency.setTargetAtTime(v12Base * 1.5, now, 0.04);
    this.v12Filter.frequency.setTargetAtTime(1180 + v12Drive * 1950 + (nitroActive ? 450 : 0), now, 0.05);
    this.v12Gain.gain.setTargetAtTime(
      accelerating || nitroActive ? v12Drive * (nitroActive ? 0.072 : 0.048) : v12Drive * 0.015,
      now,
      0.05
    );

    // High-pitched Turbocharger / Pressure Whine during Nitro (plus subtle boost whine under full throttle)
    const targetSpool = nitroActive ? 1.0 : accelerating && rpmFrac > 0.55 ? 0.26 : 0;
    this.turboSpool += (targetSpool - this.turboSpool) * 0.14;

    const turboFreq = 1640 + this.turboSpool * 1920 + rpmFrac * 360;
    this.turboOscMain.frequency.setTargetAtTime(turboFreq, now, 0.05);
    this.turboOscSub.frequency.setTargetAtTime(turboFreq * 0.5, now, 0.05);
    this.turboGain.gain.setTargetAtTime(
      nitroActive ? 0.095 : this.turboSpool * 0.024,
      now,
      0.05
    );

    this.nitroJetFilter.frequency.setTargetAtTime(1200 + this.turboSpool * 1150, now, 0.05);
    this.nitroJetGain.gain.setTargetAtTime(nitroActive ? 0.11 : 0, now, 0.05);

    // Tire Screech on sharp turns / drift slip
    const clampedSlip = Math.min(1, Math.max(0, tireSlip));
    if (clampedSlip > 0.08) {
      const pitchShift = 1 + clampedSlip * 0.14 + Math.sin(now * 26) * 0.02;
      this.screechOscA.frequency.setTargetAtTime(1210 * pitchShift, now, 0.04);
      this.screechOscB.frequency.setTargetAtTime(1620 * pitchShift, now, 0.04);
      this.screechNoiseFilter.frequency.setTargetAtTime(1950 + clampedSlip * 550, now, 0.04);
      this.screechGain.gain.setTargetAtTime(clampedSlip * 0.085, now, 0.05);
    } else {
      this.screechGain.gain.setTargetAtTime(0, now, 0.06);
    }
  }

  public triggerBackfire(burstCount = 2) {
    if (this.muted || !this.started || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state === 'suspended') return;

    const now = this.ctx.currentTime;
    const count = Math.min(3, Math.max(1, burstCount));

    for (let i = 0; i < count; i++) {
      const startOffset = i * (0.065 + Math.random() * 0.05);
      const t0 = now + startOffset;

      try {
        // Sharp exhaust crackle pop (bandpass noise burst)
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1250 + Math.random() * 700, t0);
        bp.Q.value = 2.2;

        const popGain = this.ctx.createGain();
        popGain.gain.setValueAtTime(0.0001, t0);
        popGain.gain.linearRampToValueAtTime(0.24 - i * 0.04, t0 + 0.008);
        popGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075);

        src.connect(bp);
        bp.connect(popGain);
        popGain.connect(this.masterGain);

        src.start(t0, Math.random() * 1.2, 0.09);
        src.stop(t0 + 0.09);

        // Low-frequency exhaust bang thump
        const thump = this.ctx.createOscillator();
        const thumpGain = this.ctx.createGain();
        thump.type = 'triangle';
        thump.frequency.setValueAtTime(115 + Math.random() * 25, t0);
        thump.frequency.exponentialRampToValueAtTime(34, t0 + 0.065);

        thumpGain.gain.setValueAtTime(0.0001, t0);
        thumpGain.gain.linearRampToValueAtTime(0.22 - i * 0.04, t0 + 0.006);
        thumpGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.072);

        thump.connect(thumpGain);
        thumpGain.connect(this.masterGain);
        thump.start(t0);
        thump.stop(t0 + 0.08);
      } catch {
        // Ignore transient Web Audio scheduling errors
      }
    }
  }

  public triggerTurboFlutter() {
    if (this.muted || !this.started || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2800, now);
      hp.frequency.exponentialRampToValueAtTime(1200, now + 0.22);
      hp.Q.value = 3.6;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      src.connect(hp);
      hp.connect(gain);
      gain.connect(this.masterGain);
      src.start(now, Math.random() * 1.1, 0.26);
      src.stop(now + 0.26);
    } catch {
      // Ignore audio errors
    }
  }

  public playBeep(high: boolean) {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    try {
      const now = this.ctx.currentTime;
      const dur = high ? 0.38 : 0.19;
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = high ? 'triangle' : 'sine';
      osc2.type = 'sine';
      osc.frequency.value = high ? 988 : 523.25;
      osc2.frequency.value = high ? 1480 : 1046.5;

      const g2 = this.ctx.createGain();
      g2.gain.value = high ? 0.45 : 0.22;

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(high ? 0.16 : 0.12, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(gain);
      osc2.connect(g2);
      g2.connect(gain);
      gain.connect(this.masterGain);

      osc.start(now);
      osc2.start(now);
      osc.stop(now + dur + 0.02);
      osc2.stop(now + dur + 0.02);
    } catch {
      // Ignore audio errors
    }
  }

  public dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.noiseBuffer = null;
    this.started = false;
  }
}

// ============================================================================
// MAIN THREE.JS RACING ENGINE
// ============================================================================

interface RemoteMultiCar {
  config: F1GridCarConfig;
  rig: JdmCarRig;
  x: number;
  y: number;
  z: number;
  heading: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetHeading: number;
  vx: number;
  vz: number;
  speed: number;
  steer: number;
  wheelSpin: number;
  nitro: boolean;
  braking: boolean;
  drs: boolean;
  lap: number;
  progress: number;
  lastTs: number;
  /** Solo AI simulation fields (used when config.isAi is true) */
  isAi: boolean;
  sampleIdx: number;
  aiT: number;
  aiPrevT: number;
  aiCrossedStart: boolean;
  aiLat: number;
  aiBaseLat: number;
  aiOvertakeOffset: number;
  aiPaceFactor: number;
  aiPhaseOffset: number;
}

function createPilotNameplateSprite(username: string, hexColor: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(9, 11, 18, 0.86)';
    ctx.beginPath();
    ctx.roundRect(10, 10, 236, 44, 12);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = hexColor;
    ctx.stroke();

    ctx.fillStyle = hexColor;
    ctx.fillRect(18, 18, 8, 28);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const label = username.trim().slice(0, 14) || 'Piloto';
    ctx.fillText(label, 34, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.8, 1);
  sprite.position.set(0, 2.35, 0);
  sprite.renderOrder = 10;
  return sprite;
}

export class RacingEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private motionBlurPass: ShaderPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget;
  private sunLight: THREE.DirectionalLight;
  private isSoftwareGl: boolean;
  private circuit: CircuitGeometryData;
  private playerSlot: 1 | 2;
  private totalLaps: number;
  private soloAiOpponent: boolean;
  private gameMode: RaceGameMode;
  private callbacks: RacingEngineCallbacks;
  private multiplayerGrid: F1GridCarConfig[] | null = null;
  private localGridConfig: F1GridCarConfig | null = null;
  private gridSlotCount = 2;
  private cameraMode: RaceCameraMode = 'chase';
  private remoteCars = new Map<string, RemoteMultiCar>();

  private playerRig: JdmCarRig;
  private opponentRig: JdmCarRig;
  private starterReferee: StarterRefereeRig | null = null;
  private crowdFlashes: CrowdFlashSystem | null = null;
  private tireSmoke: TireSmokeSystem;
  private skidMarks: TireSkidMarksSystem;
  private underbodySparks: UnderbodySparksSystem;
  private countdownStage: 'waiting' | '3' | '2' | '1' | 'go' = 'waiting';
  private f1LightsLit = 0;
  private f1RedLightsActive = false;
  private gantryLightMats: THREE.MeshStandardMaterial[] = [];

  private controls: RaceControlsInput = {
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    nitro: false,
    steerAnalog: null,
  };

  // Player physics state
  private px = 0;
  private py = 0.06;
  private pz = 0;
  private pHeading = Math.PI; // Facing -Z along main straight
  private pVx = 0;
  private pVy = 0;
  private pVz = 0;
  private pSpeed = 0;
  private pSteerAngle = 0;
  private pWheelSpin = 0;
  private pNitro = 100;
  private pNitroActive = false;
  private pBraking = false;
  private pRoll = 0;
  private pPitch = 0;
  private pSampleIdx = 0;
  private pLap = 1;
  private pCheckpointMask = 0;
  private pHasCrossedStart = false;
  private pPrevT = 0.988;
  private pTotalProgress = 0;
  private pFinished = false;
  private shakeIntensity = 0;
  private pPrevGear = 1;
  private pWasAccelerating = false;
  private pWasNitro = false;
  private pBackfireFlashTimer = 0;
  private pBackfireCooldown = 0;
  private pLateralSlip = 0;
  private pDriftAngleDeg = 0;
  private pDriftScore = 0;
  private pMotionBlur = 0;
  private pActiveShortcut: ShortcutCorridor | null = null;
  private pAirborne = false;
  private pJumpBonusGiven = false;
  private pRampPeakCrossed = false;

  // Official Formula 1 rules & race-steward state
  private pLapStartMs = 0;
  private pBestLapMs: number | null = null;
  private pPenaltyMs = 0;
  private pJumpStartTriggered = false;
  private pTrackLimitsCount = 0;
  private pTrackLimitsCooldown = 0;
  private pInDrsZone = false;
  private pDrsOpen = false;
  private pInPitLane = false;
  private pRpmRatio = 0.25;
  private pStewardAlert: string | null = null;
  private pStewardAlertTimer = 0;

  // Opponent interpolated state
  private oppX = 0;
  private oppY = 0.06;
  private oppZ = 0;
  private oppHeading = Math.PI;
  private oppTargetX = 0;
  private oppTargetY = 0.06;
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
  private oppAiT = 0.988;
  private oppAiLap = 1;
  private oppAiCrossedStart = false;

  // Animated shortcut chevron textures
  private arrowTextures: THREE.CanvasTexture[] = [];
  private elapsedTime = 0;

  // Lifecycle & timing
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
  private audio = new RaceAudioSynth();

  // Pre-allocated math helpers (zero per-frame allocations)
  private readonly _camDesired = new THREE.Vector3();
  private readonly _camLookTarget = new THREE.Vector3();
  private readonly _camCurrentLook = new THREE.Vector3();

  constructor(options: RacingEngineOptions) {
    this.container = options.container;
    this.playerSlot = options.playerSlot;
    this.totalLaps = options.totalLaps ?? TOTAL_LAPS;
    this.soloAiOpponent = options.soloAiOpponent ?? false;
    this.gameMode = options.gameMode ?? 'drift';
    this.callbacks = options.callbacks;
    this.circuit = buildCircuitData();

    // Detect software WebGL renderers (SwiftShader / llvmpipe) to adapt rendering cost cleanly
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
    this.renderer.toneMappingExposure = 1.0;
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
    this.scene.background = new THREE.Color(0x5ea3e8);
    this.scene.fog = null;

    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.3, 3000);

    // Balanced Sunny Daylight HDRI Environment Map for realistic PBR car reflections without white blowout
    const daylightHdri = createNightCityHdriEnvironment(this.renderer);
    this.pmremGenerator = daylightHdri.pmrem;
    this.envRenderTarget = daylightHdri.envRT;
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.72;

    // Natural Sunny Daylight Rig: Soft Sky/Ground HemisphereLight + Balanced Warm Sun with Dynamic Shadows
    const hemi = new THREE.HemisphereLight(0x87ceeb, 0x4b5563, 0.65);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 1.9);
    this.sunLight.position.set(110, 175, 90);
    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 420;
      const d = 85;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0004;
      this.sunLight.shadow.normalBias = 0.025;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Clean Post-Processing Pipeline (UnrealBloomPass removed completely for zero blown-out glare)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.motionBlurPass = new ShaderPass(RadialMotionBlurShader);
      this.composer.addPass(this.motionBlurPass);
      this.composer.addPass(new OutputPass());
    }

    const multiGrid =
      options.multiplayerGrid && options.multiplayerGrid.length > 0
        ? options.multiplayerGrid.slice(0, 8)
        : null;
    this.multiplayerGrid = multiGrid;
    this.localGridConfig = multiGrid ? multiGrid.find((c) => c.isLocal) ?? multiGrid[0] : null;
    this.gridSlotCount =
      this.gameMode === 'f1'
        ? Math.max(2, Math.min(8, multiGrid ? multiGrid.length : 2))
        : 2;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.buildWorld(maxAniso);

    const shadowTex = createContactShadowTexture();

    // Mode-exclusive 3D vehicles: Mode 1 = Tuned JDM Drift Coupes | Mode 2 = Formula 1 Cars (2..8 cars)
    if (this.gameMode === 'drift') {
      this.playerRig = createJdmDriftCarRig(
        0x0f52ba,
        0x22d3ee,
        0x06b6d4,
        shadowTex,
        !this.isSoftwareGl,
        true
      );
      this.opponentRig = createJdmDriftCarRig(
        0xb91c1c,
        0xfacc15,
        0xf59e0b,
        shadowTex,
        !this.isSoftwareGl,
        false
      );
    } else if (multiGrid && this.localGridConfig) {
      this.playerRig = createFerrariF1CarRig(
        this.localGridConfig.primaryColor,
        this.localGridConfig.accentColor,
        this.localGridConfig.underglowColor,
        shadowTex,
        !this.isSoftwareGl,
        true
      );
      // Dummy off-scene rig for legacy field safety; actual opponents live in this.remoteCars
      this.opponentRig = createFerrariF1CarRig(
        0x1d4ed8,
        0x22d3ee,
        0x06b6d4,
        shadowTex,
        false,
        false
      );
      this.opponentRig.root.visible = false;

      let aiOrder = 0;
      const aiCount = multiGrid.filter((c) => !c.isLocal && c.isAi).length;
      for (const cfg of multiGrid) {
        if (cfg.isLocal) continue;
        const rig = createFerrariF1CarRig(
          cfg.primaryColor,
          cfg.accentColor,
          cfg.underglowColor,
          shadowTex,
          !this.isSoftwareGl,
          false
        );
        const tag = createPilotNameplateSprite(cfg.username, cfg.hexColor);
        rig.root.add(tag);
        this.scene.add(rig.root);
        const isAi = Boolean(cfg.isAi);
        // Spread AI pace naturally across the pack so cars race cleanly and never clump
        const paceStep = aiCount > 1 ? aiOrder / (aiCount - 1) : 0.5;
        const aiPaceFactor = 0.89 + paceStep * 0.14;
        const aiPhaseOffset = aiOrder * 1.17;
        const isRightCol = cfg.gridIndex % 2 === 1;
        const aiBaseLat = (isRightCol ? 1 : -1) * (2.6 + (aiOrder % 3) * 0.85);
        if (isAi) aiOrder += 1;
        this.remoteCars.set(cfg.userId, {
          config: cfg,
          rig,
          x: 0,
          y: 0.06,
          z: 0,
          heading: Math.PI,
          targetX: 0,
          targetY: 0.06,
          targetZ: 0,
          targetHeading: Math.PI,
          vx: 0,
          vz: 0,
          speed: 0,
          steer: 0,
          wheelSpin: 0,
          nitro: false,
          braking: false,
          drs: false,
          lap: 1,
          progress: 0,
          lastTs: 0,
          isAi,
          sampleIdx: 0,
          aiT: 0.988,
          aiPrevT: 0.988,
          aiCrossedStart: false,
          aiLat: aiBaseLat,
          aiBaseLat,
          aiOvertakeOffset: 0,
          aiPaceFactor,
          aiPhaseOffset,
        });
      }
    } else {
      this.playerRig = createFerrariF1CarRig(
        0xdc0000,
        0xfacc15,
        0xef4444,
        shadowTex,
        !this.isSoftwareGl,
        true
      );
      this.opponentRig = createFerrariF1CarRig(
        0x1d4ed8,
        0x22d3ee,
        0x06b6d4,
        shadowTex,
        !this.isSoftwareGl,
        false
      );
    }

    // Attempt to load optional external Supabase .glb/.gltf model + Box3 normalization (4.6m Drift / 5.0m F1, y=0)
    if (options.customModelUrl) {
      attachSupabaseF1GltfModel(
        this.playerRig,
        options.customModelUrl,
        !this.isSoftwareGl,
        this.gameMode === 'drift' ? 4.65 : 5.0
      );
    }

    this.scene.add(this.playerRig.root);
    if (!multiGrid) {
      this.scene.add(this.opponentRig.root);
    }

    // Pooled Tire Smoke Particles, Golden Titanium Underbody Sparks & Live Rubber Drift Skid Marks
    this.tireSmoke = new TireSmokeSystem(this.scene, 140);
    this.skidMarks = new TireSkidMarksSystem(this.scene, 240);
    this.underbodySparks = new UnderbodySparksSystem(this.scene, 120);

    this.resetGridPositions();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  private buildWorld(maxAniso: number) {
    const samples = this.circuit.samples;
    const shortcuts = this.circuit.shortcuts;
    this.arrowTextures = [];

    // Helper: 2D point-to-segment distance for safe building/pillar placement
    const distToSeg = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
      const abx = bx - ax;
      const abz = bz - az;
      const lenSq = abx * abx + abz * abz || 1;
      const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
      const cx = ax + abx * t;
      const cz = az + abz * t;
      return Math.hypot(px - cx, pz - cz);
    };

    const isClearOfRoads = (wx: number, wz: number, trackMargin: number, shortcutMargin: number) => {
      for (let j = 0; j < samples.length; j += 2) {
        const dx = wx - samples[j].x;
        const dz = wz - samples[j].z;
        if (dx * dx + dz * dz < (TRACK_HALF_WIDTH + trackMargin) * (TRACK_HALF_WIDTH + trackMargin)) {
          return false;
        }
      }
      for (const sc of shortcuts) {
        if (distToSeg(wx, wz, sc.startX, sc.startZ, sc.endX, sc.endZ) < sc.halfWidth + shortcutMargin) {
          return false;
        }
      }
      return true;
    };

    // 1. Realistic Sunny Blue Sky Dome (radius 2400 stays safely inside camera.far = 3000)
    const skyTex = createNightSkyDomeTexture();
    const skyMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2400, 32, 20),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false })
    );
    this.scene.add(skyMesh);

    // 2. Realistic Urban Ground Plane extending smoothly to the horizon
    const urbanGroundTex = createNightGroundTexture(maxAniso);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(3800, 3800),
      new THREE.MeshStandardMaterial({ map: urbanGroundTex, roughness: 0.88, metalness: 0.04 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(100, 0, 0);
    ground.receiveShadow = !this.isSoftwareGl;
    this.scene.add(ground);

    // 3. Realistic Medium Concrete Urban Sidewalks
    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0x8d97a6,
      roughness: 0.86,
      metalness: 0.04,
    });
    const runoffL = new THREE.Mesh(
      buildTrackRibbon(samples, -(TRACK_HALF_WIDTH + 6.5), -TRACK_HALF_WIDTH, 0.04, 0.04, 120),
      sidewalkMat
    );
    const runoffR = new THREE.Mesh(
      buildTrackRibbon(samples, TRACK_HALF_WIDTH, TRACK_HALF_WIDTH + 6.5, 0.04, 0.04, 120),
      sidewalkMat
    );
    runoffL.receiveShadow = !this.isSoftwareGl;
    runoffR.receiveShadow = !this.isSoftwareGl;
    this.scene.add(runoffL, runoffR);

    // 4. Realistic Dark Granular Asphalt Surface with Light Natural Specular Reflections
    const wetAsphalt = createWetAsphaltTextures(maxAniso);
    const roadMat = new THREE.MeshStandardMaterial({
      map: wetAsphalt.map,
      roughnessMap: wetAsphalt.roughnessMap,
      bumpMap: wetAsphalt.bumpMap,
      bumpScale: 0.045,
      roughness: 0.78,
      metalness: 0.14,
      envMapIntensity: 0.85,
    });
    const roadMesh = new THREE.Mesh(
      buildTrackRibbon(samples, -TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0.06, 0.06, 125),
      roadMat
    );
    roadMesh.receiveShadow = !this.isSoftwareGl;
    this.scene.add(roadMesh);

    // 5. High-Contrast Red & White Racing Curbs (Zebras)
    const curbTex = createCurbTexture(maxAniso);
    const curbMat = new THREE.MeshStandardMaterial({
      map: curbTex,
      roughness: 0.62,
      metalness: 0.05,
    });
    const curbLeft = new THREE.Mesh(
      buildTrackRibbon(samples, -(TRACK_HALF_WIDTH + 1.55), -TRACK_HALF_WIDTH + 0.12, 0.075, 0.12, 180),
      curbMat
    );
    const curbRight = new THREE.Mesh(
      buildTrackRibbon(samples, TRACK_HALF_WIDTH - 0.12, TRACK_HALF_WIDTH + 1.55, 0.12, 0.075, 180),
      curbMat
    );
    curbLeft.receiveShadow = !this.isSoftwareGl;
    curbRight.receiveShadow = !this.isSoftwareGl;
    this.scene.add(curbLeft, curbRight);

    // 6. Solid Continuous Concrete / FIA TecPro Barriers with Dynamic Shadows
    const barrierMat = new THREE.MeshStandardMaterial({
      color: this.gameMode === 'f1' ? 0xdbe4ee : 0xb8c2ce,
      metalness: 0.08,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const topBandMat = new THREE.MeshStandardMaterial({
      color: this.gameMode === 'f1' ? 0xdc2626 : 0x334155,
      metalness: 0.3,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    const railOffset = TRACK_HALF_WIDTH + 2.45;
    // In F1 mode, BOTH inner and outer guard rails are 100% continuous solid walls (no street-shortcut gaps)
    const innerGaps = this.gameMode === 'f1' ? undefined : this.circuit.innerBarrierGaps;
    const railL = new THREE.Mesh(buildGuardRailRibbon(samples, -railOffset, 0.05, 1.15), barrierMat);
    const railLTop = new THREE.Mesh(buildGuardRailRibbon(samples, -railOffset, 1.15, 1.38), topBandMat);
    const railR = new THREE.Mesh(
      buildGuardRailRibbon(samples, railOffset, 0.05, 1.15, innerGaps),
      barrierMat
    );
    const railRTop = new THREE.Mesh(
      buildGuardRailRibbon(samples, railOffset, 1.15, 1.38, innerGaps),
      topBandMat
    );
    if (!this.isSoftwareGl) {
      railL.castShadow = true;
      railL.receiveShadow = true;
      railR.castShadow = true;
      railR.receiveShadow = true;
    }
    this.scene.add(railL, railLTop, railR, railRTop);

    // Instanced Urban Streetlights lining the avenues (skipping inner shortcut gaps)
    const lampStep = 10;
    const lampPositions: Array<{ x: number; z: number; yaw: number; side: number }> = [];
    for (let i = 0; i < samples.length; i += lampStep) {
      const s = samples[i];
      const yaw = Math.atan2(s.tx, s.tz);
      lampPositions.push({
        x: s.x - s.nx * (railOffset + 1.3),
        z: s.z - s.nz * (railOffset + 1.3),
        yaw,
        side: -1,
      });
      if (!isSampleInGaps(i, this.circuit.innerBarrierGaps)) {
        lampPositions.push({
          x: s.x + s.nx * (railOffset + 1.3),
          z: s.z + s.nz * (railOffset + 1.3),
          yaw,
          side: 1,
        });
      }
    }

    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 8.2, 7);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.38 });
    const armGeo = new THREE.BoxGeometry(2.4, 0.14, 0.14);
    const lampHeadGeo = new THREE.BoxGeometry(0.9, 0.16, 0.34);
    const lampGlowMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0xfff8e1,
      emissiveIntensity: 0.12,
      roughness: 0.4,
    });

    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
    const armInst = new THREE.InstancedMesh(armGeo, poleMat, lampPositions.length);
    const headInst = new THREE.InstancedMesh(lampHeadGeo, lampGlowMat, lampPositions.length);
    const dummy = new THREE.Object3D();

    lampPositions.forEach((lp, idx) => {
      dummy.position.set(lp.x, 4.1, lp.z);
      dummy.rotation.set(0, lp.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(idx, dummy.matrix);

      // Arm extends inward toward street
      const inX = Math.cos(lp.yaw) * -lp.side;
      const inZ = -Math.sin(lp.yaw) * -lp.side;
      dummy.position.set(lp.x + inX * 1.15, 8.12, lp.z + inZ * 1.15);
      dummy.rotation.set(0, lp.yaw, 0);
      dummy.updateMatrix();
      armInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(lp.x + inX * 2.1, 8.0, lp.z + inZ * 2.1);
      dummy.updateMatrix();
      headInst.setMatrixAt(idx, dummy.matrix);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    armInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    this.scene.add(poleInst, armInst, headInst);

    // 7. Checkered Start / Finish Line & Painted FIA Starting Grid Boxes
    const startSample = samples[0];
    const startAngle = Math.atan2(startSample.tx, startSample.tz);

    const checkTex = createCheckeredTexture(maxAniso);
    const startLine = new THREE.Mesh(
      new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2 - 0.6, 3.8),
      new THREE.MeshStandardMaterial({ map: checkTex, roughness: 0.72 })
    );
    startLine.rotation.x = -Math.PI / 2;
    startLine.rotation.z = -startAngle;
    startLine.position.set(startSample.x, 0.095, startSample.z);
    startLine.receiveShadow = !this.isSoftwareGl;
    this.scene.add(startLine);

    const gridPaintMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 });
    const gridSlotsCount = this.gameMode === 'f1' ? this.gridSlotCount : 2;
    for (let slotIdx = 0; slotIdx < gridSlotsCount; slotIdx++) {
      const slotPose = this.getGridSlotPose(slotIdx);

      const boxGroup = new THREE.Group();
      boxGroup.position.set(slotPose.x, 0.092, slotPose.z);
      boxGroup.rotation.y = slotPose.heading;

      const frontLine = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.28), gridPaintMat);
      frontLine.rotation.x = -Math.PI / 2;
      frontLine.position.set(0, 0, 2.8);
      boxGroup.add(frontLine);

      const leftLine = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 2.2), gridPaintMat);
      leftLine.rotation.x = -Math.PI / 2;
      leftLine.position.set(1.4, 0, 1.8);
      boxGroup.add(leftLine);

      const rightLine = leftLine.clone();
      rightLine.position.x = -1.4;
      boxGroup.add(rightLine);

      this.scene.add(boxGroup);
    }

    // 8. Overhead Starting Gantry with 5 Countdown Light Pods
    const gantry = new THREE.Group();
    gantry.position.set(startSample.x, 0, startSample.z);
    gantry.rotation.y = startAngle;

    const towerMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.35 });
    const span = TRACK_HALF_WIDTH + 3.2;

    const towerL = new THREE.Mesh(new THREE.BoxGeometry(1.1, 10.5, 1.4), towerMat);
    towerL.position.set(-span, 5.25, 0);
    towerL.castShadow = !this.isSoftwareGl;
    towerL.receiveShadow = !this.isSoftwareGl;
    gantry.add(towerL);

    const towerR = towerL.clone();
    towerR.position.x = span;
    gantry.add(towerR);

    const bannerTex = createUndergroundGantryTexture(maxAniso);
    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(span * 2 + 1.2, 2.35, 1.3),
      new THREE.MeshStandardMaterial({
        map: bannerTex,
        roughness: 0.45,
        metalness: 0.22,
      })
    );
    bridge.position.set(0, 9.5, 0);
    bridge.castShadow = !this.isSoftwareGl;
    bridge.receiveShadow = !this.isSoftwareGl;
    gantry.add(bridge);

    this.gantryLightMats = [];
    const housingGeo = new THREE.BoxGeometry(0.95, 0.95, 0.5);
    const bulbGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.16, 14);
    bulbGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < 5; i++) {
      const lx = (i - 2) * 2.2;
      const housing = new THREE.Mesh(housingGeo, towerMat);
      housing.position.set(lx, 7.85, -0.35);
      gantry.add(housing);

      const lightMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x111827,
        emissiveIntensity: 0.2,
        roughness: 0.2,
      });
      this.gantryLightMats.push(lightMat);

      const bulb = new THREE.Mesh(bulbGeo, lightMat);
      bulb.position.set(lx, 7.85, -0.62);
      gantry.add(bulb);
    }
    this.scene.add(gantry);

    // 8B. Animated Start-Line Referee with Flags
    const refX = startSample.x + startSample.nx * 0.4;
    const refZ = startSample.z + startSample.nz * 0.4 - startSample.tz * 4.2;
    this.starterReferee = createStarterRefereeRig(refX, refZ, startAngle + Math.PI, checkTex);
    this.scene.add(this.starterReferee.root);

    // 8C. Spectator Crowd Behind Protective Barriers + Real-Time Camera Flashes
    this.crowdFlashes = createCrowdAndFlashes(this.scene, samples, railOffset, this.isSoftwareGl);

    // 8E. Mode-exclusive Daylight Street Billboards (natural matte/satin finish, zero night blowout)
    const billboardConfigs: Array<{ x: number; y: number; z: number; yaw: number; title: string; sub: string; hex: string }> =
      this.gameMode === 'drift'
        ? [
            { x: -17.5, y: 8.5, z: -26, yaw: Math.PI * 0.5, title: 'DRIFT KING', sub: 'UNDERGROUND CLUB', hex: '#06b6d4' },
            { x: 17.5, y: 8.5, z: -58, yaw: -Math.PI * 0.5, title: 'NITRO NOS', sub: 'STREET CIRCUIT', hex: '#ec4899' },
            { x: -17.5, y: 9.0, z: -102, yaw: Math.PI * 0.5, title: 'TURBO GP', sub: 'PRO DRIFT SERIES', hex: '#f59e0b' },
            { x: 17.5, y: 8.5, z: 32, yaw: -Math.PI * 0.5, title: 'JDM TUNERS', sub: 'DAYLIGHT GP', hex: '#a855f7' },
          ]
        : [
            { x: -17.5, y: 8.5, z: -26, yaw: Math.PI * 0.5, title: 'SCUDERIA F1', sub: 'STREET GRAND PRIX', hex: '#ef4444' },
            { x: 17.5, y: 8.5, z: -58, yaw: -Math.PI * 0.5, title: 'DRS ZONE', sub: 'ERS OVERTAKE +3X', hex: '#10b981' },
            { x: -17.5, y: 9.0, z: -102, yaw: Math.PI * 0.5, title: 'PIRELLI P-ZERO', sub: 'MONACO · STREET GP', hex: '#facc15' },
            { x: 17.5, y: 8.5, z: 32, yaw: -Math.PI * 0.5, title: 'PIT LANE 80', sub: 'OFFICIAL FIA CIRCUIT', hex: '#06b6d4' },
          ];
    const boardGeo = new THREE.BoxGeometry(11.5, 4.3, 0.45);
    for (const bc of billboardConfigs) {
      const bTex = createNeonBillboardTexture(bc.title, bc.sub, bc.hex, maxAniso);
      const bMat = new THREE.MeshStandardMaterial({
        map: bTex,
        roughness: 0.48,
        metalness: 0.12,
      });
      const board = new THREE.Mesh(boardGeo, bMat);
      board.position.set(bc.x, bc.y, bc.z);
      board.rotation.y = bc.yaw;
      board.castShadow = !this.isSoftwareGl;
      this.scene.add(board);
    }

    // 8F. F1-EXCLUSIVE SCENERY: Metallic FIA Catch-Fencing, Parallel Pit Lane (80 km/h) & Glowing DRS Zones
    if (this.gameMode === 'f1') {
      const fencePostGeo = new THREE.CylinderGeometry(0.08, 0.09, 3.6, 6);
      const fencePostMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.3 });
      const fenceGroup = new THREE.Group();
      for (let i = 0; i < samples.length; i += 6) {
        const s = samples[i];
        const yaw = Math.atan2(s.tx, s.tz);
        const pL = new THREE.Mesh(fencePostGeo, fencePostMat);
        pL.position.set(s.x - s.nx * (railOffset + 0.15), 2.9, s.z - s.nz * (railOffset + 0.15));
        fenceGroup.add(pL);
        if (!isSampleInGaps(i, this.circuit.innerBarrierGaps)) {
          const pR = new THREE.Mesh(fencePostGeo, fencePostMat);
          pR.position.set(s.x + s.nx * (railOffset + 0.15), 2.9, s.z + s.nz * (railOffset + 0.15));
          pR.rotation.y = yaw;
          fenceGroup.add(pR);
        }
      }
      const catchRailL = new THREE.Mesh(
        buildGuardRailRibbon(samples, -railOffset, 1.45, 3.8),
        new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.14, wireframe: true })
      );
      fenceGroup.add(catchRailL);
      this.scene.add(fenceGroup);

      // Parallel F1 Pit Lane along the outer edge of the Main Straight
      const pitGroup = new THREE.Group();
      const pitRoad = new THREE.Mesh(
        new THREE.PlaneGeometry(7.2, 136),
        new THREE.MeshStandardMaterial({
          color: 0x303640,
          roughness: 0.78,
          metalness: 0.12,
        })
      );
      pitRoad.rotation.x = -Math.PI / 2;
      pitRoad.position.set(-18.2, 0.068, -18);
      pitRoad.receiveShadow = !this.isSoftwareGl;
      pitGroup.add(pitRoad);

      const garageMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.62, metalness: 0.22 });
      const pitRedAccent = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.15 });
      const pitCyanAccent = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.42, metalness: 0.15 });
      for (let pz = 34; pz >= -72; pz -= 16) {
        const bay = new THREE.Mesh(new THREE.BoxGeometry(5.5, 4.6, 13.5), garageMat);
        bay.position.set(-24.4, 2.3, pz);
        bay.castShadow = !this.isSoftwareGl;
        bay.receiveShadow = !this.isSoftwareGl;
        pitGroup.add(bay);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 12.6), pz > -18 ? pitRedAccent : pitCyanAccent);
        strip.position.set(-21.6, 4.2, pz);
        pitGroup.add(strip);
      }

      // Crisp DRS Zone floor strips on Main Straight & Back Return
      const drsGlowMat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      });
      const drsIdxRanges: Array<[number, number]> = [
        [8, 58],
        [268, 326],
      ];
      for (const [sA, sB] of drsIdxRanges) {
        for (let k = sA; k <= sB; k += 4) {
          const s = samples[k % samples.length];
          const yaw = Math.atan2(s.tx, s.tz);
          const strip = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 1.82, 0.48), drsGlowMat);
          strip.rotation.x = -Math.PI / 2;
          strip.rotation.z = -yaw;
          strip.position.set(s.x, 0.09, s.z);
          pitGroup.add(strip);
        }
      }
      this.scene.add(pitGroup);
    }

    // 9. TWO REALISTIC HIGH-SPEED URBAN SHORTCUTS (PARKING GARAGE VIADUCT + JUMP RAMP)
    const shortcutConcreteMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4b2,
      roughness: 0.8,
      metalness: 0.06,
    });
    const shortcutDarkConcreteMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.84,
      metalness: 0.08,
    });
    const shortcutAsphaltMat = new THREE.MeshStandardMaterial({
      color: 0x2d333d,
      roughness: 0.8,
      metalness: 0.1,
    });
    const conePositions: Array<[number, number]> = [];

    for (const sc of shortcuts) {
      const isViaduct = sc.id === 'viaduct';
      const accentHex = isViaduct ? '#06b6d4' : '#f59e0b';
      const accentNum = isViaduct ? 0x06b6d4 : 0xf59e0b;

      const scGroup = new THREE.Group();
      scGroup.position.set(sc.startX, 0, sc.startZ);
      scGroup.rotation.y = Math.atan2(sc.dx, sc.dz);
      this.scene.add(scGroup);

      const neonMat = new THREE.MeshStandardMaterial({
        color: accentNum,
        emissive: accentNum,
        emissiveIntensity: 2.6,
        roughness: 0.2,
      });
      const whiteLedMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0xbae6fd,
        emissiveIntensity: 2.4,
        roughness: 0.15,
      });

      // Entry & Exit glowing portal frames with readable shortcut banners
      const signTex = createShortcutSignTexture(`${sc.label} >>>`, accentHex, maxAniso);
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissiveMap: signTex,
        emissive: 0xffffff,
        emissiveIntensity: 1.15,
        roughness: 0.3,
      });

      const buildPortal = (zPos: number, showSign: boolean) => {
        const pSpan = sc.halfWidth + 0.65;
        const pH = isViaduct ? 7.2 : 6.4;
        const postGeoP = new THREE.BoxGeometry(0.85, pH, 0.9);
        const pL = new THREE.Mesh(postGeoP, towerMat);
        pL.position.set(-pSpan, pH / 2, zPos);
        scGroup.add(pL);
        const pR = pL.clone();
        pR.position.x = pSpan;
        scGroup.add(pR);

        // Glowing vertical neon strips on both portal columns
        const stripGeo = new THREE.BoxGeometry(0.16, pH - 0.6, 0.18);
        const sL = new THREE.Mesh(stripGeo, neonMat);
        sL.position.set(-(pSpan - 0.46), pH / 2, zPos - 0.42);
        scGroup.add(sL);
        const sR = sL.clone();
        sR.position.x = pSpan - 0.46;
        scGroup.add(sR);

        if (showSign) {
          const header = new THREE.Mesh(
            new THREE.BoxGeometry(pSpan * 2 + 1.0, 1.55, 0.65),
            signMat
          );
          header.position.set(0, pH + 0.35, zPos);
          scGroup.add(header);
        }
      };

      buildPortal(1.5, true);
      buildPortal(sc.length - 1.5, false);

      // Helper to add bright orange cones framing the shortcut mouth on the main avenue
      for (const side of [-1, 1]) {
        for (const zOff of [-6, -2.5, 1]) {
          const wx = sc.startX + sc.dx * zOff + sc.nx * (sc.halfWidth + 0.5) * side;
          const wz = sc.startZ + sc.dz * zOff + sc.nz * (sc.halfWidth + 0.5) * side;
          conePositions.push([wx, wz]);
        }
      }

      if (isViaduct) {
        // ---- SHORTCUT 1: ILLUMINATED CONCRETE PARKING GARAGE / VIADUCT PASS-THROUGH ----
        const deckLen = sc.length + 18;
        const deck = new THREE.Mesh(
          new THREE.BoxGeometry(sc.halfWidth * 2 + 0.4, 0.16, deckLen),
          shortcutAsphaltMat
        );
        deck.position.set(0, 0.0, sc.length / 2);
        deck.receiveShadow = !this.isSoftwareGl;
        scGroup.add(deck);

        // Animated glowing cyan chevron floor strip starting slightly onto the main avenue!
        const arrowTex = createShortcutArrowTexture(accentHex, maxAniso);
        arrowTex.repeat.set(1, Math.max(4, Math.round(deckLen / 11)));
        this.arrowTextures.push(arrowTex);

        const arrowGeo = new THREE.PlaneGeometry(5.2, deckLen - 2);
        arrowGeo.rotateX(-Math.PI / 2);
        arrowGeo.rotateY(Math.PI);
        const arrowStrip = new THREE.Mesh(
          arrowGeo,
          new THREE.MeshBasicMaterial({
            map: arrowTex,
            transparent: true,
            opacity: 0.94,
            depthWrite: false,
          })
        );
        arrowStrip.position.set(0, 0.105, sc.length / 2);
        scGroup.add(arrowStrip);

        // Parking Garage Concrete Side Walls + Neon Curb Guide Rails
        const wallH = 6.9;
        const wallLen = sc.length - 4;
        const wallGeo = new THREE.BoxGeometry(0.95, wallH, wallLen);
        const wallL = new THREE.Mesh(wallGeo, shortcutConcreteMat);
        wallL.position.set(-(sc.halfWidth + 0.5), wallH / 2, sc.length / 2);
        scGroup.add(wallL);
        const wallR = wallL.clone();
        wallR.position.x = sc.halfWidth + 0.5;
        scGroup.add(wallR);

        // Low glowing cyan guide strips along bottom of garage walls
        const curbNeonGeo = new THREE.BoxGeometry(0.14, 0.24, wallLen);
        const cnL = new THREE.Mesh(curbNeonGeo, neonMat);
        cnL.position.set(-(sc.halfWidth - 0.02), 0.45, sc.length / 2);
        scGroup.add(cnL);
        const cnR = cnL.clone();
        cnR.position.x = sc.halfWidth - 0.02;
        scGroup.add(cnR);

        // Concrete Viaduct Roof Deck (makes driving inside feel like a real NFS parking garage!)
        const roofDeck = new THREE.Mesh(
          new THREE.BoxGeometry(sc.halfWidth * 2 + 2.4, 0.75, wallLen + 1.5),
          shortcutDarkConcreteMat
        );
        roofDeck.position.set(0, wallH + 0.25, sc.length / 2);
        scGroup.add(roofDeck);

        // Upper Parking Level Parapet Walls on top of roof for architectural authenticity
        const parapetGeo = new THREE.BoxGeometry(0.55, 1.35, wallLen + 1.2);
        const parL = new THREE.Mesh(parapetGeo, shortcutConcreteMat);
        parL.position.set(-(sc.halfWidth + 0.9), wallH + 1.25, sc.length / 2);
        scGroup.add(parL);
        const parR = parL.clone();
        parR.position.x = sc.halfWidth + 0.9;
        scGroup.add(parR);

        // Structural Interior Columns & Overhead Fluorescent Tube Lights every 15m
        const colGeo = new THREE.BoxGeometry(0.85, wallH, 0.85);
        const ledTubeGeo = new THREE.BoxGeometry(sc.halfWidth * 1.35, 0.16, 0.42);
        const numBays = Math.floor((sc.length - 12) / 15);
        for (let b = 0; b <= numBays; b++) {
          const bz = 8 + b * 15;
          const colL = new THREE.Mesh(colGeo, shortcutDarkConcreteMat);
          colL.position.set(-(sc.halfWidth + 0.08), wallH / 2, bz);
          scGroup.add(colL);
          const colR = colL.clone();
          colR.position.x = sc.halfWidth + 0.08;
          scGroup.add(colR);

          const led = new THREE.Mesh(ledTubeGeo, b % 2 === 0 ? whiteLedMat : neonMat);
          led.position.set(0, wallH - 0.22, bz);
          scGroup.add(led);
        }
      } else {
        // ---- SHORTCUT 2: ILLUMINATED URBAN JUMP RAMP PLAZA ----
        const deckLen = sc.length + 18;
        const baseFloor = new THREE.Mesh(
          new THREE.BoxGeometry(sc.halfWidth * 2 + 0.4, 0.16, deckLen),
          shortcutAsphaltMat
        );
        baseFloor.position.set(0, 0.0, sc.length / 2);
        baseFloor.receiveShadow = !this.isSoftwareGl;
        scGroup.add(baseFloor);

        // Approach scrolling amber arrows leading into the launch ramp
        const approachLen = sc.rampStart + 10;
        const arrowTexApproach = createShortcutArrowTexture(accentHex, maxAniso);
        arrowTexApproach.repeat.set(1, Math.max(2, Math.round(approachLen / 10)));
        this.arrowTextures.push(arrowTexApproach);

        const appArrowGeo = new THREE.PlaneGeometry(5.4, approachLen);
        appArrowGeo.rotateX(-Math.PI / 2);
        appArrowGeo.rotateY(Math.PI);
        const appArrow = new THREE.Mesh(
          appArrowGeo,
          new THREE.MeshBasicMaterial({
            map: arrowTexApproach,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
          })
        );
        appArrow.position.set(0, 0.105, -9 + approachLen / 2);
        scGroup.add(appArrow);

        // Sloped Steel & Concrete Launch Ramp (rises from 0.08 to sc.rampHeight = 3.9m)
        const rampRun = sc.rampPeak - sc.rampStart;
        const rampSlopeLen = Math.hypot(rampRun, sc.rampHeight);
        const rampPitch = Math.atan2(sc.rampHeight, rampRun);
        const rampMidZ = (sc.rampStart + sc.rampPeak) * 0.5;
        const rampMidY = 0.08 + sc.rampHeight * 0.5;

        const rampDeck = new THREE.Mesh(
          new THREE.BoxGeometry(sc.halfWidth * 1.92, 0.36, rampSlopeLen),
          shortcutDarkConcreteMat
        );
        rampDeck.position.set(0, rampMidY - 0.14, rampMidZ);
        rampDeck.rotation.x = -rampPitch; // +Z tilts UP (+Y)
        rampDeck.receiveShadow = !this.isSoftwareGl;
        scGroup.add(rampDeck);

        // Glowing scrolling amber launch chevrons right on the sloped ramp deck
        const rampArrowTex = createShortcutArrowTexture(accentHex, maxAniso);
        rampArrowTex.repeat.set(1, 3);
        this.arrowTextures.push(rampArrowTex);

        const rampArrowGeo = new THREE.PlaneGeometry(5.6, rampSlopeLen - 0.6);
        rampArrowGeo.rotateX(-Math.PI / 2);
        rampArrowGeo.rotateY(Math.PI);
        const rampArrowMesh = new THREE.Mesh(
          rampArrowGeo,
          new THREE.MeshBasicMaterial({
            map: rampArrowTex,
            transparent: true,
            opacity: 0.96,
            depthWrite: false,
          })
        );
        rampArrowMesh.position.set(0, rampMidY + 0.09, rampMidZ);
        rampArrowMesh.rotation.x = -rampPitch;
        scGroup.add(rampArrowMesh);

        // Glowing amber neon side rails flanking the launch ramp
        const railNeonGeo = new THREE.BoxGeometry(0.24, 0.32, rampSlopeLen);
        const rnL = new THREE.Mesh(railNeonGeo, neonMat);
        rnL.position.set(-(sc.halfWidth - 0.25), rampMidY + 0.25, rampMidZ);
        rnL.rotation.x = -rampPitch;
        scGroup.add(rnL);
        const rnR = rnL.clone();
        rnR.position.x = sc.halfWidth - 0.25;
        scGroup.add(rnR);

        // Solid concrete wedge support under ramp peak
        const rampSupport = new THREE.Mesh(
          new THREE.BoxGeometry(sc.halfWidth * 1.88, sc.rampHeight - 0.15, 2.2),
          shortcutConcreteMat
        );
        rampSupport.position.set(0, (sc.rampHeight - 0.15) * 0.5, sc.rampPeak - 1.1);
        scGroup.add(rampSupport);

        // Urban Cargo Containers nestled cleanly inside the jump gap underneath!
        const gapMidZ = (sc.rampPeak + sc.landStart) * 0.5;
        const containerMatBlue = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.62, metalness: 0.28 });
        const containerMatOrange = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.62, metalness: 0.28 });
        const container1 = new THREE.Mesh(new THREE.BoxGeometry(sc.halfWidth * 1.55, 2.1, 3.2), containerMatBlue);
        container1.position.set(-0.6, 1.05, gapMidZ - 2.2);
        scGroup.add(container1);
        const container2 = new THREE.Mesh(new THREE.BoxGeometry(sc.halfWidth * 1.55, 2.1, 3.2), containerMatOrange);
        container2.position.set(0.6, 1.05, gapMidZ + 2.2);
        scGroup.add(container2);

        // Sloped Concrete Landing Ramp descending from 2.65m down to 0.08m
        const landStartH = sc.rampHeight * 0.68;
        const landRun = sc.landEnd - sc.landStart;
        const landSlopeLen = Math.hypot(landRun, landStartH);
        const landPitch = Math.atan2(landStartH, landRun);
        const landMidZ = (sc.landStart + sc.landEnd) * 0.5;
        const landMidY = 0.08 + landStartH * 0.5;

        const landDeck = new THREE.Mesh(
          new THREE.BoxGeometry(sc.halfWidth * 1.94, 0.36, landSlopeLen),
          shortcutDarkConcreteMat
        );
        landDeck.position.set(0, landMidY - 0.14, landMidZ);
        landDeck.rotation.x = landPitch; // +Z tilts DOWN (-Y)
        landDeck.receiveShadow = !this.isSoftwareGl;
        scGroup.add(landDeck);

        const landSupport = new THREE.Mesh(
          new THREE.BoxGeometry(sc.halfWidth * 1.88, landStartH - 0.15, 2.0),
          shortcutConcreteMat
        );
        landSupport.position.set(0, (landStartH - 0.15) * 0.5, sc.landStart + 1.0);
        scGroup.add(landSupport);

        // Low concrete side containment walls along the entire Jump Ramp shortcut
        const lowWallLen = sc.length - 4;
        const lowWallGeo = new THREE.BoxGeometry(0.75, 1.55, lowWallLen);
        const lwL = new THREE.Mesh(lowWallGeo, shortcutConcreteMat);
        lwL.position.set(-(sc.halfWidth + 0.45), 0.78, sc.length / 2);
        scGroup.add(lwL);
        const lwR = lwL.clone();
        lwR.position.x = sc.halfWidth + 0.45;
        scGroup.add(lwR);

        const lowNeonGeo = new THREE.BoxGeometry(0.14, 0.22, lowWallLen);
        const lnL = new THREE.Mesh(lowNeonGeo, neonMat);
        lnL.position.set(-(sc.halfWidth + 0.05), 1.48, sc.length / 2);
        scGroup.add(lnL);
        const lnR = lnL.clone();
        lnR.position.x = sc.halfWidth + 0.05;
        scGroup.add(lnR);
      }
    }

    // Instanced Bright Orange Traffic Cones framing all shortcut mouths
    if (conePositions.length > 0) {
      const coneGeo = new THREE.ConeGeometry(0.32, 0.85, 8);
      const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
      const coneInst = new THREE.InstancedMesh(coneGeo, coneMat, conePositions.length);
      conePositions.forEach(([cx, cz], idx) => {
        dummy.position.set(cx, 0.43, cz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        coneInst.setMatrixAt(idx, dummy.matrix);
      });
      coneInst.instanceMatrix.needsUpdate = true;
      this.scene.add(coneInst);
    }

    // 10. THREE ELEVATED CURVED CONCRETE HIGHWAY VIADUCTS / OVERPASSES (NFS UNBOUND SIGNATURE!)
    const overpassConfigs: Array<{ pts: Array<[number, number, number]>; width: number }> = [
      // Overpass 1: Sweeps high above the Main Start Avenue (visible right from the starting grid!)
      {
        pts: [
          [-88, 12.2, -52],
          [-38, 13.8, -62],
          [8, 14.2, -62],
          [56, 13.4, -50],
          [104, 12.0, -28],
        ],
        width: 11.5,
      },
      // Overpass 2: Arches over Turn 2 East Sweeper
      {
        pts: [
          [145, 12.5, -245],
          [190, 14.0, -195],
          [224, 14.2, -142],
          [258, 12.8, -90],
        ],
        width: 11.0,
      },
      // Overpass 3: Sweeps over South Back Return
      {
        pts: [
          [-68, 12.4, 152],
          [4, 14.2, 185],
          [78, 14.0, 238],
          [148, 12.4, 272],
        ],
        width: 11.0,
      },
    ];

    const overpassDeckMat = new THREE.MeshStandardMaterial({
      color: 0xa1a8b3,
      roughness: 0.82,
      metalness: 0.08,
    });
    const overpassUnderMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.88,
      metalness: 0.1,
    });
    const pierGeo = new THREE.CylinderGeometry(1.35, 1.55, 14.2, 12);

    for (const op of overpassConfigs) {
      const curve3 = new THREE.CatmullRomCurve3(
        op.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))
      );
      const segs = 28;
      for (let i = 0; i < segs; i++) {
        const p0 = curve3.getPointAt(i / segs);
        const p1 = curve3.getPointAt((i + 1) / segs);
        const mid = p0.clone().add(p1).multiplyScalar(0.5);
        const segLen = p0.distanceTo(p1) + 0.55;
        const yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);

        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(op.width, 1.35, segLen),
          overpassDeckMat
        );
        slab.position.copy(mid);
        slab.rotation.y = yaw;
        this.scene.add(slab);

        // Highway side concrete parapet walls
        const sideWall = new THREE.Mesh(
          new THREE.BoxGeometry(0.55, 1.15, segLen),
          overpassUnderMat
        );
        const leftX = Math.cos(yaw) * (op.width * 0.5 - 0.28);
        const leftZ = -Math.sin(yaw) * (op.width * 0.5 - 0.28);
        sideWall.position.set(mid.x + leftX, mid.y + 1.15, mid.z + leftZ);
        sideWall.rotation.y = yaw;
        this.scene.add(sideWall);

        const sideWallR = sideWall.clone();
        sideWallR.position.set(mid.x - leftX, mid.y + 1.15, mid.z - leftZ);
        this.scene.add(sideWallR);

        // Place support piers every 5th segment if completely clear of all streets & shortcuts
        if (i % 5 === 2 && isClearOfRoads(mid.x, mid.z, 5.5, 4.5)) {
          const pier = new THREE.Mesh(pierGeo, overpassUnderMat);
          pier.position.set(mid.x, mid.y * 0.5, mid.z);
          this.scene.add(pier);
        }
      }
    }

    // 11. ILLUMINATED NIGHTTIME DOWNTOWN SKYSCRAPERS & CITY BLOCKS (Lit Windows + Neon Crowns)
    const nightGlass = createNightBuildingTextures('glass', maxAniso);
    const nightSteel = createNightBuildingTextures('steel', maxAniso);
    const nightConcrete = createNightBuildingTextures('concrete', maxAniso);

    const buildingMats = [
      new THREE.MeshStandardMaterial({
        map: nightGlass.map,
        roughness: 0.3,
        metalness: 0.35,
      }),
      new THREE.MeshStandardMaterial({
        map: nightSteel.map,
        roughness: 0.42,
        metalness: 0.25,
      }),
      new THREE.MeshStandardMaterial({
        map: nightConcrete.map,
        roughness: 0.65,
        metalness: 0.1,
      }),
    ];
    const roofCapMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.65, metalness: 0.15 });

    // Generate dense urban city blocks around and inside the street circuit with strict clearance
    const buildingSpecs: Array<{ x: number; z: number; w: number; d: number; h: number; matIdx: number; yaw: number }> = [];

    // Signature downtown towers lining the Start/Finish straightaway for dramatic NFS sightlines
    const heroTowers: Array<[number, number, number, number, number, number]> = [
      [-36, -15, 22, 24, 72, 0],
      [-38, -95, 24, 22, 88, 1],
      [-42, 48, 22, 24, 62, 2],
      [40, -18, 20, 22, 68, 0],
      [44, 52, 22, 24, 56, 1],
      [-35, -165, 24, 24, 82, 0],
      [96, -262, 28, 24, 92, 0],
      [252, -165, 26, 26, 78, 1],
      [260, 128, 24, 26, 74, 0],
      [115, 272, 28, 24, 84, 1],
    ];
    for (const [bx, bz, bw, bd, bh, mIdx] of heroTowers) {
      if (isClearOfRoads(bx, bz, Math.max(bw, bd) * 0.55 + 4, Math.max(bw, bd) * 0.55 + 4)) {
        buildingSpecs.push({ x: bx, z: bz, w: bw, d: bd, h: bh, matIdx: mIdx, yaw: 0 });
      }
    }

    // Procedural city grid fill across the metropolitan district
    for (let gx = -180; gx <= 360; gx += 34) {
      for (let gz = -330; gz <= 340; gz += 34) {
        const hash = Math.abs(Math.sin(gx * 12.9898 + gz * 78.233) * 43758.5453);
        const frac = hash - Math.floor(hash);
        const jitterX = (frac - 0.5) * 10;
        const jitterZ = (Math.sin(hash) * 0.5) * 10;
        const bx = gx + jitterX;
        const bz = gz + jitterZ;

        // Keep city center compact and dramatic
        const distCenter = Math.hypot(bx - 95, bz);
        if (distCenter > 375) continue;

        const bw = 15 + ((Math.floor(hash * 100) % 13));
        const bd = 15 + ((Math.floor(hash * 37) % 13));
        const clearance = Math.max(bw, bd) * 0.58 + 5.5;

        if (!isClearOfRoads(bx, bz, clearance, clearance)) continue;

        // Avoid overlapping hero towers
        let overlaps = false;
        for (const existing of buildingSpecs) {
          if (Math.hypot(bx - existing.x, bz - existing.z) < (Math.max(bw, bd) + Math.max(existing.w, existing.d)) * 0.52) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;

        const tallBias = distCenter < 220 ? 1.15 : 0.85;
        const bh = (22 + (Math.floor(hash * 997) % 68)) * tallBias;
        const matIdx = Math.floor(hash * 17) % 3;
        buildingSpecs.push({ x: bx, z: bz, w: bw, d: bd, h: bh, matIdx, yaw: 0 });
      }
    }

    // Build city buildings using 3 InstancedMeshes (one per facade material) + 1 rooftop cap InstancedMesh
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const byMat: Array<typeof buildingSpecs> = [[], [], []];
    for (const b of buildingSpecs) {
      byMat[b.matIdx].push(b);
    }

    byMat.forEach((group, mIdx) => {
      if (group.length === 0) return;
      const inst = new THREE.InstancedMesh(unitBox, buildingMats[mIdx], group.length);
      inst.castShadow = !this.isSoftwareGl;
      inst.receiveShadow = !this.isSoftwareGl;
      group.forEach((b, idx) => {
        dummy.position.set(b.x, b.h * 0.5, b.z);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.scene.add(inst);
    });

    if (buildingSpecs.length > 0) {
      const capInst = new THREE.InstancedMesh(unitBox, roofCapMat, buildingSpecs.length);
      capInst.castShadow = !this.isSoftwareGl;
      capInst.receiveShadow = !this.isSoftwareGl;
      buildingSpecs.forEach((b, idx) => {
        dummy.position.set(b.x, b.h + 0.6, b.z);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(b.w * 0.82, 1.2, b.d * 0.82);
        dummy.updateMatrix();
        capInst.setMatrixAt(idx, dummy.matrix);
      });
      capInst.instanceMatrix.needsUpdate = true;
      this.scene.add(capInst);
    }

    // 12. Distant Sunlit Metropolis Skyline Ring (Crisp Horizon Towers, Zero Night Glow)
    const skylineCount = 38;
    const skylineMat = new THREE.MeshStandardMaterial({
      map: nightGlass.map,
      color: 0x7c8ea3,
      roughness: 0.58,
      metalness: 0.24,
    });
    const skylineInst = new THREE.InstancedMesh(unitBox, skylineMat, skylineCount);
    for (let i = 0; i < skylineCount; i++) {
      const a = (i / skylineCount) * Math.PI * 2;
      const dist = 460 + (i % 4) * 32;
      const h = 72 + ((i * 29) % 92);
      const w = 28 + (i % 3) * 10;
      const d = 26 + ((i + 1) % 3) * 9;
      dummy.position.set(105 + Math.cos(a) * dist, h * 0.5, Math.sin(a) * dist);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      skylineInst.setMatrixAt(i, dummy.matrix);
    }
    skylineInst.instanceMatrix.needsUpdate = true;
    this.scene.add(skylineInst);
  }

  private getGridSlotPose(slotIndex: number) {
    const samples = this.circuit.samples;
    const totalSlots = this.gameMode === 'f1' ? Math.max(2, Math.min(8, this.gridSlotCount)) : 2;
    const clamped = Math.max(0, Math.min(totalSlots - 1, slotIndex));
    const row = Math.floor(clamped / 2);
    const isRight = clamped % 2 === 1;
    // Dynamic FIA 2-by-2 staggered grid spacing tailored to active car count (2..8) so cars never overlap
    const rowStep = totalSlots <= 4 ? 5 : 4;
    const stagger = 2;
    const sampleOffset = this.gameMode === 'f1' ? 5 + row * rowStep + (isRight ? stagger : 0) : 5;
    const idx = (samples.length - sampleOffset + samples.length) % samples.length;
    const sample = samples[idx];
    const latMagnitude = this.gameMode === 'f1' ? (totalSlots <= 4 ? 3.9 : 3.6) : 3.6;
    const lat = isRight ? latMagnitude : -latMagnitude;
    return {
      idx,
      sample,
      lat,
      x: sample.x + sample.nx * lat,
      z: sample.z + sample.nz * lat,
      heading: Math.atan2(sample.tx, sample.tz),
    };
  }

  public resetGridPositions() {
    const samples = this.circuit.samples;
    // Place grid squarely inside painted asphalt boxes just behind the checkered start/finish line
    const myGridIndex = this.localGridConfig
      ? this.localGridConfig.gridIndex
      : this.playerSlot === 1
        ? 0
        : 1;
    const myPose = this.getGridSlotPose(myGridIndex);
    const oppPose = this.getGridSlotPose(this.playerSlot === 1 ? 1 : 0);

    this.px = myPose.x;
    this.py = 0.06;
    this.pz = myPose.z;
    this.pHeading = myPose.heading;
    this.pVx = 0;
    this.pVy = 0;
    this.pVz = 0;
    this.pSpeed = 0;
    this.pSteerAngle = 0;
    this.pNitro = 100;
    this.pNitroActive = false;
    this.pBraking = false;
    this.pRoll = 0;
    this.pPitch = 0;
    this.pSampleIdx = myPose.idx;
    this.pLap = 1;
    this.pCheckpointMask = 0;
    this.pHasCrossedStart = false;
    this.pPrevT = myPose.sample.t;
    this.pTotalProgress = 0;
    this.pFinished = false;
    this.pActiveShortcut = null;
    this.pAirborne = false;
    this.pJumpBonusGiven = false;
    this.pRampPeakCrossed = false;
    this.pLapStartMs = 0;
    this.pBestLapMs = null;
    this.pPenaltyMs = 0;
    this.pJumpStartTriggered = false;
    this.pTrackLimitsCount = 0;
    this.pTrackLimitsCooldown = 0;
    this.pInDrsZone = false;
    this.pDrsOpen = false;
    this.pInPitLane = false;
    this.pStewardAlert = null;
    this.pStewardAlertTimer = 0;
    this.f1LightsLit = 0;
    this.f1RedLightsActive = false;

    this.oppX = oppPose.x;
    this.oppY = 0.06;
    this.oppZ = oppPose.z;
    this.oppHeading = oppPose.heading;
    this.oppTargetX = this.oppX;
    this.oppTargetY = 0.06;
    this.oppTargetZ = this.oppZ;
    this.oppTargetHeading = oppPose.heading;
    this.oppVx = 0;
    this.oppVz = 0;
    this.oppSpeed = 0;
    this.oppSteer = 0;
    this.oppNitro = false;
    this.oppBraking = false;
    this.oppProgress = 0;
    this.oppAiT = samples[samples.length - 5].t;
    this.oppAiLap = 1;
    this.oppAiCrossedStart = false;

    this.syncCarRig(this.playerRig, this.px, this.py, this.pz, this.pHeading, 0, 0, false, false, 0, 0);
    if (!this.multiplayerGrid) {
      this.syncCarRig(this.opponentRig, this.oppX, this.oppY, this.oppZ, this.oppHeading, 0, 0, false, false, 0, 0);
    } else {
      for (const remote of this.remoteCars.values()) {
        const pose = this.getGridSlotPose(remote.config.gridIndex);
        remote.x = pose.x;
        remote.y = 0.06;
        remote.z = pose.z;
        remote.heading = pose.heading;
        remote.targetX = pose.x;
        remote.targetY = 0.06;
        remote.targetZ = pose.z;
        remote.targetHeading = pose.heading;
        remote.vx = 0;
        remote.vz = 0;
        remote.speed = 0;
        remote.steer = 0;
        remote.wheelSpin = 0;
        remote.nitro = false;
        remote.braking = false;
        remote.drs = false;
        remote.lap = 1;
        remote.progress = 0;
        remote.lastTs = 0;
        remote.sampleIdx = pose.idx;
        remote.aiT = pose.sample.t;
        remote.aiPrevT = pose.sample.t;
        remote.aiCrossedStart = false;
        remote.aiLat = pose.lat;
        remote.aiOvertakeOffset = 0;
        this.syncCarRig(remote.rig, remote.x, remote.y, remote.z, remote.heading, 0, 0, false, false, 0, 0);
      }
    }

    // Position tighter NFS-style chase camera cleanly behind player's car
    const fx = Math.sin(this.pHeading);
    const fz = Math.cos(this.pHeading);
    this.camera.position.set(this.px - fx * 6.9, 2.65, this.pz - fz * 6.9);
    this._camCurrentLook.set(this.px + fx * 12, 1.2, this.pz + fz * 12);
    this.camera.lookAt(this._camCurrentLook);
  }

  public unlockAudio() {
    this.audio.unlock();
  }

  public setControls(partial: Partial<RaceControlsInput>) {
    this.audio.unlock();
    this.controls = { ...this.controls, ...partial };
  }

  public setMuted(muted: boolean) {
    this.audio.setMuted(muted);
  }

  public setCameraMode(mode: RaceCameraMode) {
    this.cameraMode = mode;
  }

  public getCameraMode(): RaceCameraMode {
    return this.cameraMode;
  }

  /** Official Formula 1 5-Red-Lights Start Procedure (lights 1..5 on sequentially, then ALL OUT for Lights Out!) */
  public setF1LightsSequence(redLightsLit: number, lightsOut = false) {
    const clamped = Math.max(0, Math.min(5, Math.round(redLightsLit)));
    if (clamped > this.f1LightsLit && !lightsOut) {
      this.audio.playBeep(false);
    }
    if (lightsOut && this.f1RedLightsActive) {
      this.audio.playBeep(true);
    }

    this.f1LightsLit = lightsOut ? 0 : clamped;
    this.f1RedLightsActive = !lightsOut && clamped > 0;
    this.countdownStage = lightsOut
      ? 'go'
      : clamped === 0
        ? 'waiting'
        : clamped <= 2
          ? '3'
          : clamped <= 4
            ? '2'
            : '1';

    this.gantryLightMats.forEach((mat, idx) => {
      if (!lightsOut && idx < clamped) {
        mat.color.setHex(0xff1122);
        mat.emissive.setHex(0xff0019);
        mat.emissiveIntensity = 4.6;
      } else {
        // In official F1 rules, LIGHTS OUT means all 5 red pods extinguish simultaneously!
        mat.color.setHex(0x1e293b);
        mat.emissive.setHex(0x090d16);
        mat.emissiveIntensity = 0.15;
      }
    });
  }

  public setCountdownStage(stage: 'waiting' | '3' | '2' | '1' | 'go') {
    if (stage === 'waiting') {
      this.setF1LightsSequence(0, false);
    } else if (stage === '3') {
      this.setF1LightsSequence(2, false);
    } else if (stage === '2') {
      this.setF1LightsSequence(4, false);
    } else if (stage === '1') {
      this.setF1LightsSequence(5, false);
    } else {
      this.setF1LightsSequence(0, true);
    }
  }

  public startRace() {
    this.audio.unlock();
    this.f1RedLightsActive = false;
    this.f1LightsLit = 0;
    if (!this.raceStarted) {
      this.raceStarted = true;
      this.raceStartLocalMs = performance.now();
      this.pLapStartMs = this.raceStartLocalMs;
    }
  }

  public stopRace() {
    this.raceStarted = false;
    this.pNitroActive = false;
  }

  public setOpponentTelemetry(packet: CorridaTelemetryPacket) {
    if (this.soloAiOpponent) return;
    this.oppTargetX = packet.x;
    this.oppTargetY = typeof packet.y === 'number' ? packet.y : 0.06;
    this.oppTargetZ = packet.z;
    this.oppTargetHeading = packet.heading;
    this.oppVx = packet.vx ?? Math.sin(packet.heading) * packet.speed;
    this.oppVz = packet.vz ?? Math.cos(packet.heading) * packet.speed;
    this.oppSpeed = packet.speed;
    this.oppSteer = packet.steer;
    this.oppNitro = packet.nitro;
    this.oppBraking = packet.braking;
    this.oppProgress = packet.progress;
  }

  public setRemoteCarMove(packet: F1CarMovePacket) {
    if (!this.multiplayerGrid) return;
    const remote = this.remoteCars.get(packet.user_id);
    if (!remote) return;
    const ts = typeof packet.ts === 'number' ? packet.ts : Date.now();
    if (remote.lastTs > 0 && ts < remote.lastTs) return;
    remote.lastTs = ts;
    remote.targetX = packet.x;
    remote.targetY = typeof packet.elevation === 'number' ? packet.elevation : 0.06;
    remote.targetZ = packet.y;
    remote.targetHeading = packet.angle;
    const spd = typeof packet.speed === 'number' ? packet.speed : remote.speed;
    remote.vx = typeof packet.vx === 'number' ? packet.vx : Math.sin(packet.angle) * spd;
    remote.vz = typeof packet.vz === 'number' ? packet.vz : Math.cos(packet.angle) * spd;
    remote.speed = spd;
    remote.steer = typeof packet.steer === 'number' ? packet.steer : 0;
    remote.nitro = Boolean(packet.nitro);
    remote.braking = Boolean(packet.braking);
    remote.drs = Boolean(packet.drs);
    if (typeof packet.lap === 'number') remote.lap = packet.lap;
    if (typeof packet.progress === 'number') remote.progress = packet.progress;
  }

  private projectOnShortcut(sc: ShortcutCorridor, x: number, z: number): { s: number; lat: number } {
    const rx = x - sc.startX;
    const rz = z - sc.startZ;
    return {
      s: rx * sc.dx + rz * sc.dz,
      lat: rx * sc.nx + rz * sc.nz,
    };
  }

  private getShortcutGroundY(sc: ShortcutCorridor, s: number): number {
    if (sc.id !== 'ramp' || sc.rampHeight <= 0) return 0.08;
    if (s >= sc.rampStart && s <= sc.rampPeak) {
      const frac = (s - sc.rampStart) / Math.max(0.1, sc.rampPeak - sc.rampStart);
      return 0.08 + frac * sc.rampHeight;
    }
    if (s >= sc.landStart && s <= sc.landEnd) {
      const frac = (s - sc.landStart) / Math.max(0.1, sc.landEnd - sc.landStart);
      return 0.08 + (1 - frac) * (sc.rampHeight * 0.68);
    }
    return 0.08;
  }

  private handleResize() {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth);
    const height = Math.max(240, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.composer?.setSize(width, height);
  }

  private findNearestSample(x: number, z: number, hintIdx: number): number {
    const samples = this.circuit.samples;
    const n = samples.length;
    let bestIdx = hintIdx;
    let bestD2 = Infinity;

    // Fast local window search (±22 samples around last index)
    for (let offset = -22; offset <= 22; offset++) {
      const idx = (hintIdx + offset + n) % n;
      const s = samples[idx];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = idx;
      }
    }

    // Fallback full scan if car jumped far
    if (bestD2 > 1400) {
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        const dx = x - s.x;
        const dz = z - s.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
    }
    return bestIdx;
  }

  /**
   * Computes continuous interpolated track projection & lateral offset for any (x, z)
   * so wall collision and racing-line AI have zero discrete sample-step jitter.
   */
  private computeContinuousTrackProjection(x: number, z: number, sampleIdx: number) {
    const samples = this.circuit.samples;
    const n = samples.length;
    const curr = samples[sampleIdx];
    const nextIdx = (sampleIdx + 1) % n;
    const prevIdx = (sampleIdx - 1 + n) % n;
    const next = samples[nextIdx];
    const prev = samples[prevIdx];

    // Determine whether (x, z) lies forward or backward along the segment around curr
    const segFx = next.x - curr.x;
    const segFz = next.z - curr.z;
    const segFLenSq = segFx * segFx + segFz * segFz || 1;
    const relX = x - curr.x;
    const relZ = z - curr.z;
    const forwardProj = (relX * segFx + relZ * segFz) / segFLenSq;

    let ax: number;
    let az: number;
    let bx: number;
    let bz: number;
    let sA: TrackSample;
    let sB: TrackSample;
    let u: number;

    if (forwardProj >= 0) {
      sA = curr;
      sB = next;
      ax = curr.x;
      az = curr.z;
      bx = next.x;
      bz = next.z;
      u = THREE.MathUtils.clamp(forwardProj, 0, 1);
    } else {
      const segBx = curr.x - prev.x;
      const segBz = curr.z - prev.z;
      const segBLenSq = segBx * segBx + segBz * segBz || 1;
      const backProj = ((x - prev.x) * segBx + (z - prev.z) * segBz) / segBLenSq;
      sA = prev;
      sB = curr;
      ax = prev.x;
      az = prev.z;
      bx = curr.x;
      bz = curr.z;
      u = THREE.MathUtils.clamp(backProj, 0, 1);
    }

    const cx = ax + (bx - ax) * u;
    const cz = az + (bz - az) * u;
    let tx = sA.tx + (sB.tx - sA.tx) * u;
    let tz = sA.tz + (sB.tz - sA.tz) * u;
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;
    const nx = -tz;
    const nz = tx;
    const lat = (x - cx) * nx + (z - cz) * nz;
    let t = sA.t + (sB.t - sA.t) * u;
    if (Math.abs(sB.t - sA.t) > 0.5) {
      t = (sA.t + ((sB.t + 1 - sA.t) % 1) * u) % 1;
    }

    return { cx, cz, tx, tz, nx, nz, lat, t };
  }

  /**
   * Solid inner & outer guard-rail collision solver using each car's oriented half-extent
   * so neither tires nor front/rear wings can ever penetrate or cross track walls.
   */
  private resolveSolidTrackWallCollision(
    x: number,
    z: number,
    vx: number,
    vz: number,
    heading: number,
    sampleIdx: number,
    allowDriftGaps: boolean
  ): { x: number; z: number; vx: number; vz: number; heading: number; hit: boolean; impactSpeed: number } {
    const proj = this.computeContinuousTrackProjection(x, z, sampleIdx);
    const openInnerMouth =
      allowDriftGaps &&
      this.gameMode !== 'f1' &&
      proj.lat > 0 &&
      isSampleInGaps(sampleIdx, this.circuit.innerBarrierGaps);

    if (openInnerMouth) {
      return { x, z, vx, vz, heading, hit: false, impactSpeed: 0 };
    }

    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const lx = Math.cos(heading);
    const lz = -Math.sin(heading);

    // Oriented bounding footprint projected onto the barrier normal (car width ~2.12m, length ~5.0m)
    const halfWidth = this.gameMode === 'f1' ? 1.12 : 1.08;
    const halfLength = this.gameMode === 'f1' ? 2.48 : 2.3;
    const projHalfExtent = THREE.MathUtils.clamp(
      halfWidth * Math.abs(lx * proj.nx + lz * proj.nz) +
        halfLength * Math.abs(fx * proj.nx + fz * proj.nz),
      halfWidth,
      2.35
    );

    const railOffset = TRACK_HALF_WIDTH + 2.45;
    const wallLimit = railOffset - projHalfExtent;

    if (Math.abs(proj.lat) <= wallLimit) {
      return { x, z, vx, vz, heading, hit: false, impactSpeed: 0 };
    }

    const sign = Math.sign(proj.lat) || 1;
    const excess = Math.abs(proj.lat) - wallLimit;
    const clampedX = x - proj.nx * sign * excess;
    const clampedZ = z - proj.nz * sign * excess;

    let newVx = vx;
    let newVz = vz;
    let newHeading = heading;
    const vOut = vx * proj.nx * sign + vz * proj.nz * sign;
    let impactSpeed = 0;

    if (vOut > 0) {
      impactSpeed = vOut;
      const vTan = vx * proj.tx + vz * proj.tz;
      // Realistic wall impact: light elastic push-back onto asphalt + speed scrub along barrier
      const restitution = 0.26;
      const impactRatio = THREE.MathUtils.clamp(vOut / 48, 0, 1);
      const tangentScrub = THREE.MathUtils.clamp(0.92 - impactRatio * 0.34, 0.56, 0.92);
      const nextVTan = vTan * tangentScrub;
      const nextVNormal = -Math.max(1.4, vOut * restitution) * sign;

      newVx = proj.tx * nextVTan + proj.nx * nextVNormal;
      newVz = proj.tz * nextVTan + proj.nz * nextVNormal;

      // Gently guide car nose back toward barrier tangent on glancing blows so it slides cleanly without jamming
      const tangentHeading =
        nextVTan >= -2 ? Math.atan2(proj.tx, proj.tz) : Math.atan2(-proj.tx, -proj.tz);
      let hDiff = tangentHeading - heading;
      while (hDiff > Math.PI) hDiff -= Math.PI * 2;
      while (hDiff < -Math.PI) hDiff += Math.PI * 2;
      if (Math.abs(hDiff) < 1.15) {
        newHeading = heading + hDiff * THREE.MathUtils.clamp(0.18 + impactRatio * 0.24, 0.18, 0.42);
      }
    }

    return {
      x: clampedX,
      z: clampedZ,
      vx: newVx,
      vz: newVz,
      heading: newHeading,
      hit: true,
      impactSpeed,
    };
  }

  private stepPlayerPhysics(dt: number) {
    // Decay FIA steward alert & track-limit cooldown
    if (this.pStewardAlertTimer > 0) {
      this.pStewardAlertTimer = Math.max(0, this.pStewardAlertTimer - dt);
      if (this.pStewardAlertTimer === 0) this.pStewardAlert = null;
    }
    if (this.pTrackLimitsCooldown > 0) {
      this.pTrackLimitsCooldown = Math.max(0, this.pTrackLimitsCooldown - dt);
    }

    // OFFICIAL F1 RULE (Mode 2 only): Jump Start (Queima de Largada) detection while red lights are illuminated!
    if (
      this.gameMode === 'f1' &&
      this.f1RedLightsActive &&
      !this.raceStarted &&
      this.controls.accelerate &&
      !this.pJumpStartTriggered
    ) {
      this.pJumpStartTriggered = true;
      this.pPenaltyMs += 5000;
      this.pStewardAlert = 'QUEIMA DE LARGADA! PENALIDADE +5.0s';
      this.pStewardAlertTimer = 4.2;
      this.audio.playBeep(false);
    }

    const canDrive = this.raceStarted && !this.pFinished;
    const accelIn = canDrive && this.controls.accelerate ? 1 : 0;
    const brakeIn = canDrive && this.controls.brake ? 1 : 0;
    // Support BOTH continuous analog steering wheel (-1..+1) AND digital keys (A/D / Arrows)
    const digitalSteer = (this.controls.left ? 1 : 0) - (this.controls.right ? 1 : 0);
    const rawSteerIn =
      typeof this.controls.steerAnalog === 'number' && Math.abs(this.controls.steerAnalog) > 0.02
        ? THREE.MathUtils.clamp(this.controls.steerAnalog, -1, 1)
        : digitalSteer;
    const steerIn = canDrive ? rawSteerIn : 0;

    // Track / Shortcut / DRS / Pit Lane surface query
    const sampleIdx = this.findNearestSample(this.px, this.pz, this.pSampleIdx);
    this.pSampleIdx = sampleIdx;
    const sample = this.circuit.samples[sampleIdx];
    const projTrack = this.computeContinuousTrackProjection(this.px, this.pz, sampleIdx);
    const latOffset = projTrack.lat;

    // F1-only DRS Zones (Pit Lane stays visually outside solid barrier, never breaks wall collision)
    this.pInDrsZone =
      this.gameMode === 'f1' &&
      !this.pActiveShortcut &&
      ((sample.t >= 0.02 && sample.t <= 0.145) || (sample.t >= 0.635 && sample.t <= 0.78));
    this.pInPitLane = false;

    // ERS Battery / Turbo Overtake management (recharges 3x faster inside DRS zones & under braking!)
    const wantsNitro =
      canDrive &&
      this.controls.nitro &&
      this.pNitro > 4 &&
      (accelIn > 0 || this.pSpeed > 8);
    if (wantsNitro) {
      this.pNitroActive = true;
      this.pNitro = Math.max(0, this.pNitro - 23 * dt);
    } else {
      this.pNitroActive = false;
      const drsBonus = this.pInDrsZone ? 26 : 0;
      const driftHarvest = this.pLateralSlip > 0.2 ? 12 * this.pLateralSlip : 0;
      const brakeHarvest = brakeIn > 0 && this.pSpeed > 15 ? 18 : 0;
      this.pNitro = Math.min(
        100,
        this.pNitro + ((this.raceStarted ? 7.5 : 20) + drsBonus + driftHarvest + brakeHarvest) * dt
      );
    }
    this.pDrsOpen = canDrive && !this.pBraking && (this.pInDrsZone || this.pNitroActive) && this.pSpeed > 32;

    const fx = Math.sin(this.pHeading);
    const fz = Math.cos(this.pHeading);
    // Left vector perpendicular to forward in XZ plane: (cos, -sin)
    const lx = Math.cos(this.pHeading);
    const lz = -Math.sin(this.pHeading);

    let forwardSpeed = this.pVx * fx + this.pVz * fz;
    let lateralSpeed = this.pVx * lx + this.pVz * lz;

    // Speed-sensitive steering response (planted high-speed F1 precision, crisp low-speed hairpins)
    const speedNorm = Math.min(1, Math.abs(forwardSpeed) / 92);
    const maxSteer = this.gameMode === 'f1' ? 1.0 - speedNorm * 0.36 : 1.0 - speedNorm * 0.26;
    this.pSteerAngle = THREE.MathUtils.damp(this.pSteerAngle, steerIn * maxSteer, 13.5, dt);

    // Street shortcuts are exclusive to Drift mode; F1 stays strictly on the official closed FIA circuit
    if (this.gameMode === 'drift') {
      if (this.pActiveShortcut) {
        const proj = this.projectOnShortcut(this.pActiveShortcut, this.px, this.pz);
        if (proj.s < -7.5 || proj.s > this.pActiveShortcut.length + 7.5 || Math.abs(proj.lat) > this.pActiveShortcut.halfWidth + 4.5) {
          this.pActiveShortcut = null;
          this.pRampPeakCrossed = false;
          this.pJumpBonusGiven = false;
        }
      } else {
        for (const sc of this.circuit.shortcuts) {
          const proj = this.projectOnShortcut(sc, this.px, this.pz);
          if (proj.s >= -5.5 && proj.s <= sc.length + 5.5 && Math.abs(proj.lat) <= sc.halfWidth + 0.8) {
            this.pActiveShortcut = sc;
            this.pRampPeakCrossed = false;
            this.pJumpBonusGiven = false;
            break;
          }
        }
      }
    } else {
      this.pActiveShortcut = null;
    }

    const inShortcut = this.pActiveShortcut !== null;
    const onCurbOrGrass = !inShortcut && Math.abs(latOffset) > TRACK_HALF_WIDTH + 0.15;

    // OFFICIAL F1 RULE (Mode 2 only): Track Limits (4 wheels outside white boundary line -> +5s penalty on 3rd strike!)
    const overWhiteLine =
      this.gameMode === 'f1' && !inShortcut && Math.abs(latOffset) > TRACK_HALF_WIDTH - 0.35;
    if (canDrive && overWhiteLine && this.pSpeed > 18 && this.pTrackLimitsCooldown <= 0) {
      this.pTrackLimitsCount += 1;
      this.pTrackLimitsCooldown = 2.8;
      if (this.pTrackLimitsCount % 3 === 0) {
        this.pPenaltyMs += 5000;
        this.pStewardAlert = `TRACK LIMITS (${this.pTrackLimitsCount})! PENALIDADE +5.0s`;
      } else {
        this.pStewardAlert = `ALERTA TRACK LIMITS (${this.pTrackLimitsCount % 3}/3)`;
      }
      this.pStewardAlertTimer = 3.2;
    }

    // Mode-specific speed profiles: Mode 1 Drift Street vs Mode 2 Official Formula 1 Grand Prix
    const baseTopMs = this.gameMode === 'f1' ? 89 : 78;
    const maxForward = this.pNitroActive
      ? this.gameMode === 'f1'
        ? 105
        : 102
      : this.pInDrsZone
        ? 96
        : onCurbOrGrass
          ? 64
          : baseTopMs;
    const maxReverse = -18;
    this.pBraking = brakeIn > 0 && forwardSpeed > 1.5;

    if (accelIn > 0 && !this.pAirborne) {
      const accelBase = this.gameMode === 'f1' ? 40 : 36.5;
      const accelForce = this.pNitroActive
        ? 62
        : accelBase * (1 - Math.max(0, forwardSpeed / (maxForward * 1.15)) * 0.52);
      forwardSpeed += accelForce * dt;
    } else if (this.pNitroActive && !this.pAirborne) {
      forwardSpeed += 50 * dt;
    }

    if (brakeIn > 0 && !this.pAirborne) {
      if (forwardSpeed > 1.2) {
        const brakeDecel =
          this.gameMode === 'f1'
            ? 58 // High-downforce carbon-ceramic F1 brakes
            : Math.abs(steerIn) > 0.35 && forwardSpeed > 22
              ? 26
              : 48;
        forwardSpeed = Math.max(0, forwardSpeed - brakeDecel * dt);
      } else {
        forwardSpeed = Math.max(maxReverse, forwardSpeed - 18 * dt);
      }
    }

    // Natural rolling, cornering scrub & aerodynamic drag
    const cornerScrub = this.gameMode === 'f1' ? Math.abs(this.pSteerAngle) * 0.14 : 0;
    const drag = this.pAirborne
      ? 0.06
      : onCurbOrGrass
        ? 1.2
        : (accelIn > 0 || this.pNitroActive ? 0.14 : 0.48) + cornerScrub;
    forwardSpeed *= Math.exp(-drag * dt);
    if (forwardSpeed > maxForward && !this.pAirborne) {
      forwardSpeed = THREE.MathUtils.damp(forwardSpeed, maxForward, 2.8, dt);
    }

    // True Vehicle Steering & Lateral Tire Friction
    // Mode 2 (F1): High-downforce slick tires — razor-sharp turn-in, subtle realistic slip at the limit, NEVER slides sideways!
    // Mode 1 (Drift): Controlled tail-kick drift physics preserved
    const isF1 = this.gameMode === 'f1';
    const initiatingDrift =
      !isF1 &&
      !this.pAirborne &&
      Math.abs(this.pSteerAngle) > 0.36 &&
      Math.abs(forwardSpeed) > 22 &&
      (brakeIn > 0 || Math.abs(this.pSteerAngle) > 0.56 || Math.abs(lateralSpeed) > 3.6);

    // Strictly zero yaw rate when stationary — car NEVER rotates in place!
    if (Math.abs(forwardSpeed) > 0.35) {
      const steerFactor = Math.min(1, Math.abs(forwardSpeed) / (isF1 ? 9.5 : 13));
      const turnDir = forwardSpeed >= 0 ? 1 : -1;
      const airTurnScale = this.pAirborne ? 0.25 : 1.0;
      const baseTurnRate = isF1 ? 2.08 : 1.82;
      const driftYawBoost = initiatingDrift ? 1.24 : 1.0;
      const yawRate = this.pSteerAngle * baseTurnRate * steerFactor * turnDir * airTurnScale * driftYawBoost;
      this.pHeading += yawRate * dt;

      if (initiatingDrift) {
        const kickDir = -Math.sign(this.pSteerAngle);
        const kickStrength = (brakeIn > 0 ? 14.5 : 8.5) * Math.min(1, Math.abs(forwardSpeed) / 55);
        lateralSpeed += kickDir * kickStrength * dt;
      } else if (isF1 && Math.abs(this.pSteerAngle) > 0.25 && forwardSpeed > 32) {
        // Subtle realistic lateral tire load transfer under hard F1 cornering (keeps slip within ~3-10 deg)
        const loadTransfer = -Math.sign(this.pSteerAngle) * Math.abs(this.pSteerAngle) * 2.2 * Math.min(1, forwardSpeed / 70);
        lateralSpeed += loadTransfer * dt;
      }
    }

    // Dynamic lateral tire grip: high aero downforce in F1 prevents sideways crabbing
    const grip = this.pAirborne
      ? 1.1
      : isF1
        ? onCurbOrGrass
          ? 6.4
          : this.pBraking && Math.abs(this.pSteerAngle) > 0.35
            ? 9.6
            : 13.8
        : onCurbOrGrass
          ? 4.0
          : initiatingDrift
            ? 2.85
            : Math.abs(lateralSpeed) > 4.2
              ? 4.6
              : 9.2;
    const maxLat = isF1 ? 10.5 : 24;
    lateralSpeed = THREE.MathUtils.clamp(lateralSpeed * Math.exp(-grip * dt), -maxLat, maxLat);

    // Recompose world velocity strictly along updated heading + lateral tire slip
    const nfx = Math.sin(this.pHeading);
    const nfz = Math.cos(this.pHeading);
    const nlx = Math.cos(this.pHeading);
    const nlz = -Math.sin(this.pHeading);

    this.pVx = nfx * forwardSpeed + nlx * lateralSpeed;
    this.pVz = nfz * forwardSpeed + nlz * lateralSpeed;

    this.px += this.pVx * dt;
    this.pz += this.pVz * dt;

    // Boundary Collisions & Vertical Jump Ramp Physics
    let targetGroundY = 0.06;
    let rampSlopePitch = 0;
    let wallImpactSpeed = 0;

    if (this.pActiveShortcut) {
      const sc = this.pActiveShortcut;
      const proj = this.projectOnShortcut(sc, this.px, this.pz);
      const scWallLimit = sc.halfWidth - 1.15;

      if (proj.s > 0.5 && proj.s < sc.length - 0.5 && Math.abs(proj.lat) > scWallLimit) {
        const sign = Math.sign(proj.lat);
        const excess = Math.abs(proj.lat) - scWallLimit;
        this.px -= sc.nx * sign * excess;
        this.pz -= sc.nz * sign * excess;

        const vOut = this.pVx * sc.nx * sign + this.pVz * sc.nz * sign;
        if (vOut > 0) {
          wallImpactSpeed = vOut;
          this.pVx -= sc.nx * sign * vOut * 1.28;
          this.pVz -= sc.nz * sign * vOut * 1.28;
          this.pVx *= 0.8;
          this.pVz *= 0.8;
          this.shakeIntensity = Math.min(0.48, Math.max(this.shakeIntensity, vOut * 0.03));
        }
      }

      if (proj.s > sc.length * 0.45) {
        this.pCheckpointMask |= sc.coveredSectorsMask;
      }

      targetGroundY = this.getShortcutGroundY(sc, proj.s);

      if (sc.id === 'ramp' && sc.rampHeight > 0) {
        const speedAlongSc = this.pVx * sc.dx + this.pVz * sc.dz;
        if (proj.s >= sc.rampStart && proj.s <= sc.rampPeak && !this.pAirborne) {
          const slope = sc.rampHeight / Math.max(1, sc.rampPeak - sc.rampStart);
          rampSlopePitch = -Math.atan(slope);
          if (proj.s >= sc.rampPeak - 2.2 && speedAlongSc > 18 && !this.pRampPeakCrossed) {
            this.pRampPeakCrossed = true;
            this.pAirborne = true;
            this.pVy = THREE.MathUtils.clamp(speedAlongSc * slope * 1.05, 8.5, 16.5);
            this.shakeIntensity = Math.max(this.shakeIntensity, 0.16);
          }
        } else if (proj.s >= sc.landStart && proj.s <= sc.landEnd && !this.pAirborne) {
          const descSlope = (sc.rampHeight * 0.68) / Math.max(1, sc.landEnd - sc.landStart);
          rampSlopePitch = Math.atan(descSlope);
        }
      }
    } else {
      // Solid inner & outer guard-rail collision (100% closed walls in F1 mode — NEVER pass through!)
      const postIdx = this.findNearestSample(this.px, this.pz, this.pSampleIdx);
      this.pSampleIdx = postIdx;
      const wallRes = this.resolveSolidTrackWallCollision(
        this.px,
        this.pz,
        this.pVx,
        this.pVz,
        this.pHeading,
        postIdx,
        this.gameMode === 'drift'
      );
      if (wallRes.hit) {
        this.px = wallRes.x;
        this.pz = wallRes.z;
        this.pVx = wallRes.vx;
        this.pVz = wallRes.vz;
        this.pHeading = wallRes.heading;
        wallImpactSpeed = wallRes.impactSpeed;
        if (wallImpactSpeed > 1.2) {
          this.shakeIntensity = Math.min(0.46, Math.max(this.shakeIntensity, wallImpactSpeed * 0.024));
        }
      }
    }

    // Vertical gravity & landing suspension
    if (this.pAirborne || this.py > targetGroundY + 0.06) {
      this.pVy -= 24.5 * dt;
      this.py += this.pVy * dt;
      if (this.py <= targetGroundY) {
        this.py = targetGroundY;
        const impactVy = Math.abs(this.pVy);
        this.pVy = 0;
        if (this.pAirborne) {
          this.pAirborne = false;
          this.shakeIntensity = Math.min(0.42, Math.max(this.shakeIntensity, impactVy * 0.024));
          if (!this.pJumpBonusGiven && impactVy > 4) {
            this.pJumpBonusGiven = true;
            this.pNitro = Math.min(100, this.pNitro + 20);
            this.audio.triggerBackfire(2);
            this.pBackfireFlashTimer = 0.18;
          }
        }
      } else {
        this.pAirborne = true;
      }
    } else {
      this.py = THREE.MathUtils.damp(this.py, targetGroundY, 24, dt);
      this.pVy = 0;
      this.pAirborne = false;
    }

    // Solid Car-to-Car Collision (all visible cars in multi-car F1 grid OR legacy 1v1 opponent)
    if (this.raceStarted) {
      if (this.multiplayerGrid) {
        const minSep = 2.55;
        for (const remote of this.remoteCars.values()) {
          const dxR = this.px - remote.x;
          const dzR = this.pz - remote.z;
          const distR = Math.hypot(dxR, dzR);
          if (distR > 0.01 && distR < minSep && Math.abs(this.py - remote.y) < 1.8) {
            const ux = dxR / distR;
            const uz = dzR / distR;
            const overlap = minSep - distR;
            const pushPlayer = remote.isAi ? overlap * 0.52 : overlap * 0.85;
            this.px += ux * pushPlayer;
            this.pz += uz * pushPlayer;
            if (remote.isAi) {
              remote.x -= ux * overlap * 0.48;
              remote.z -= uz * overlap * 0.48;
            }
            const relVn = (this.pVx - remote.vx) * ux + (this.pVz - remote.vz) * uz;
            if (relVn < 0) {
              const impulse = Math.min(14, -relVn * 0.65 + 2.2);
              this.pVx += ux * impulse;
              this.pVz += uz * impulse;
              if (remote.isAi) {
                remote.vx -= ux * impulse * 0.7;
                remote.vz -= uz * impulse * 0.7;
              }
              wallImpactSpeed = Math.max(wallImpactSpeed, Math.abs(relVn));
              this.shakeIntensity = Math.min(0.36, Math.max(this.shakeIntensity, 0.16));
            }
            // Re-enforce solid track wall after car bump so player can never be pushed through a wall!
            const clampPost = this.resolveSolidTrackWallCollision(
              this.px,
              this.pz,
              this.pVx,
              this.pVz,
              this.pHeading,
              this.pSampleIdx,
              false
            );
            this.px = clampPost.x;
            this.pz = clampPost.z;
            this.pVx = clampPost.vx;
            this.pVz = clampPost.vz;
          }
        }
      } else {
        const dxOpp = this.px - this.oppX;
        const dzOpp = this.pz - this.oppZ;
        const distOpp = Math.hypot(dxOpp, dzOpp);
        const minSep = 2.7;
        if (distOpp > 0.01 && distOpp < minSep && Math.abs(this.py - this.oppY) < 1.8) {
          const push = (minSep - distOpp) * 0.6;
          const ux = dxOpp / distOpp;
          const uz = dzOpp / distOpp;
          this.px += ux * push;
          this.pz += uz * push;
          this.pVx += ux * 5.5;
          this.pVz += uz * 5.5;
          this.shakeIntensity = Math.min(0.35, Math.max(this.shakeIntensity, 0.18));
        }
      }
    }

    this.pSpeed = Math.hypot(this.pVx, this.pVz);
    this.pWheelSpin += (forwardSpeed / 0.41) * dt;

    // Visual body suspension roll & pitch
    const targetRoll = -this.pSteerAngle * Math.min(1, this.pSpeed / 45) * (isF1 ? 0.045 : 0.075);
    const airPitch = this.pAirborne ? THREE.MathUtils.clamp(-this.pVy * 0.022, -0.26, 0.22) : rampSlopePitch;
    const accelPitch = this.pBraking ? 0.042 : this.pNitroActive ? -0.046 : accelIn > 0 ? -0.02 : 0;
    this.pRoll = THREE.MathUtils.damp(this.pRoll, targetRoll, 9, dt);
    this.pPitch = THREE.MathUtils.damp(this.pPitch, airPitch + accelPitch, 10, dt);

    // 4-Sector Anti-Shortcut Checkpoint & Lap Tracking
    const postTrackIdx = this.findNearestSample(this.px, this.pz, this.pSampleIdx);
    this.pSampleIdx = postTrackIdx;
    const postProj = this.computeContinuousTrackProjection(this.px, this.pz, postTrackIdx);

    let currT = postProj.t;
    if (this.pActiveShortcut) {
      const sc = this.pActiveShortcut;
      const proj = this.projectOnShortcut(sc, this.px, this.pz);
      const frac = THREE.MathUtils.clamp(proj.s / Math.max(1, sc.length), 0, 1);
      currT = sc.entryT + (sc.exitT - sc.entryT) * frac;
    } else {
      if (currT >= 0.06 && currT < 0.28) this.pCheckpointMask |= 1;
      if (currT >= 0.28 && currT < 0.52) this.pCheckpointMask |= 2;
      if (currT >= 0.52 && currT < 0.76) this.pCheckpointMask |= 4;
      if (currT >= 0.76 && currT < 0.96) this.pCheckpointMask |= 8;
    }

    // Detect crossing start/finish line forward (from >0.85 to <0.15)
    if (this.pPrevT > 0.85 && currT < 0.15) {
      if (!this.pHasCrossedStart) {
        this.pHasCrossedStart = true;
      } else {
        const sectorsHit =
          (this.pCheckpointMask & 1 ? 1 : 0) +
          (this.pCheckpointMask & 2 ? 1 : 0) +
          (this.pCheckpointMask & 4 ? 1 : 0) +
          (this.pCheckpointMask & 8 ? 1 : 0);
        if (sectorsHit >= 3) {
          this.pCheckpointMask = 0;
          const nowMs = performance.now();
          if (this.pLapStartMs > 0) {
            const lapTime = Math.max(1000, Math.round(nowMs - this.pLapStartMs));
            if (this.pBestLapMs === null || lapTime < this.pBestLapMs) {
              this.pBestLapMs = lapTime;
            }
          }
          this.pLapStartMs = nowMs;

          if (this.pLap >= this.totalLaps) {
            this.pTotalProgress = this.totalLaps;
            if (!this.pFinished) {
              this.pFinished = true;
              const elapsed = Math.max(1000, Math.round(nowMs - this.raceStartLocalMs)) + this.pPenaltyMs;
              this.pFinishTimeMs = elapsed;
              this.callbacks.onFinish?.(elapsed);
            }
          } else {
            this.pLap += 1;
          }
        }
      }
    }
    this.pPrevT = currT;

    if (!this.pFinished) {
      const lapFrac = !this.pHasCrossedStart && currT > 0.8 ? currT - 1 : currT;
      this.pTotalProgress = Math.max(0, this.pLap - 1 + lapFrac);
    }

    // Track tire slip, hard braking lockup & emit crisp rubber skid marks + titanium/wall sparks!
    const slipAngleRad =
      this.pSpeed > 8 ? Math.atan2(Math.abs(lateralSpeed), Math.max(6, Math.abs(forwardSpeed))) : 0;
    const slipDeg = THREE.MathUtils.radToDeg(slipAngleRad);
    this.pDriftAngleDeg = THREE.MathUtils.damp(this.pDriftAngleDeg, this.pAirborne ? 0 : slipDeg, 10, dt);

    const rawSlip = this.pAirborne
      ? 0
      : Math.abs(lateralSpeed) > 2.2 && this.pSpeed > 15
        ? Math.min(1, (Math.abs(lateralSpeed) - 2.2) / 10)
        : Math.abs(this.pSteerAngle) > 0.45 && this.pSpeed > 26
          ? Math.min(0.85, (Math.abs(this.pSteerAngle) - 0.4) * (this.pSpeed / 48))
          : 0;
    this.pLateralSlip = THREE.MathUtils.damp(this.pLateralSlip, rawSlip, 11, dt);

    const hardBrakingMarks = this.pBraking && this.pSpeed > 24;
    const isActivelyDrifting =
      !this.pAirborne && (this.pLateralSlip > 0.22 || this.pDriftAngleDeg > 9) && this.pSpeed > 16;
    if (isActivelyDrifting && canDrive) {
      this.pDriftScore += Math.round((this.pDriftAngleDeg * 2.2 + this.pSpeed * 0.9) * dt * 10);
    }

    this.skidMarks.layDriftMarks(
      this.px,
      this.py,
      this.pz,
      this.pHeading,
      isActivelyDrifting || hardBrakingMarks || wallImpactSpeed > 3
    );

    // Emit Golden Titanium Underbody Sparks (high speed, curbs, hard braking, OR wall/car scrapes!)
    const speedKmhNow = Math.round(this.pSpeed * 3.6);
    if (
      this.gameMode === 'f1' &&
      !this.pAirborne &&
      (speedKmhNow > 195 || (onCurbOrGrass && speedKmhNow > 115) || wallImpactSpeed > 2.5)
    ) {
      const sparkIntensity = Math.min(
        1,
        Math.max(0, (speedKmhNow - 190) / 140) +
          (this.pNitroActive ? 0.45 : 0) +
          (onCurbOrGrass ? 0.35 : 0) +
          (wallImpactSpeed > 2.5 ? Math.min(0.95, wallImpactSpeed / 16) : 0)
      );
      this.underbodySparks.emit(this.px, this.py, this.pz, this.pHeading, Math.max(25, this.pSpeed), sparkIntensity, dt);
    }

    // Exhaust backfire pops on throttle lift-off, hard braking, gear shifts, or Turbo release
    this.pBackfireCooldown = Math.max(0, this.pBackfireCooldown - dt);
    this.pBackfireFlashTimer = Math.max(0, this.pBackfireFlashTimer - dt);

    // Mode-specific Transmission: 8-Speed F1 Seamless Gearbox vs 6-Speed JDM Street Drift Gearbox
    const gearThresholds =
      this.gameMode === 'f1'
        ? [0, 62, 108, 152, 198, 242, 286, 326, 395]
        : [0, 65, 118, 170, 224, 280, 385];
    const maxGear = this.gameMode === 'f1' ? 8 : 6;
    let currGear = 1;
    for (let g = 1; g <= maxGear; g++) {
      if (speedKmhNow >= gearThresholds[g - 1]) currGear = g;
    }
    const gMin = gearThresholds[currGear - 1];
    const gMax = gearThresholds[currGear];
    const rawRpm =
      speedKmhNow < 5
        ? accelIn > 0
          ? 0.72
          : 0.24
        : THREE.MathUtils.clamp((speedKmhNow - gMin) / Math.max(18, gMax - gMin), 0.22, 1.0);
    this.pRpmRatio = THREE.MathUtils.damp(this.pRpmRatio, rawRpm, 14, dt);

    if (canDrive) {
      const liftedThrottle = this.pWasAccelerating && accelIn === 0 && speedKmhNow > 85;
      const shiftedGear = currGear !== this.pPrevGear && speedKmhNow > 62;
      const slammedBrake = this.pBraking && speedKmhNow > 120 && Math.random() < dt * 2.5;
      const releasedNitro = this.pWasNitro && !this.pNitroActive && speedKmhNow > 100;

      if (releasedNitro) {
        this.audio.triggerTurboFlutter();
      }

      if (this.pBackfireCooldown <= 0 && (liftedThrottle || shiftedGear || slammedBrake || releasedNitro)) {
        const pops = liftedThrottle || releasedNitro ? 3 : shiftedGear ? 1 : 2;
        this.audio.triggerBackfire(pops);
        this.pBackfireFlashTimer = pops === 3 ? 0.22 : pops === 2 ? 0.16 : 0.1;
        this.pBackfireCooldown = liftedThrottle ? 0.42 : 0.24;
      }
    }

    this.pPrevGear = currGear;
    this.pWasAccelerating = accelIn > 0;
    this.pWasNitro = this.pNitroActive;

    this.syncCarRig(
      this.playerRig,
      this.px,
      this.py,
      this.pz,
      this.pHeading,
      this.pSteerAngle * 0.48,
      this.pWheelSpin,
      this.pBraking,
      this.pNitroActive,
      this.pRoll,
      this.pPitch,
      this.pBackfireFlashTimer > 0 && !this.pNitroActive,
      this.pDrsOpen
    );
  }

  private stepOpponent(dt: number) {
    if (this.multiplayerGrid) {
      const samples = this.circuit.samples;
      const sampleLen = samples.length;
      const safeRacingLatMax = TRACK_HALF_WIDTH - 2.3;

      for (const remote of this.remoteCars.values()) {
        if (remote.isAi) {
          if (this.raceStarted && remote.lap <= this.totalLaps) {
            // 1. Continuous nearest track sample for this AI car
            const sIdx = this.findNearestSample(remote.x, remote.z, remote.sampleIdx);
            remote.sampleIdx = sIdx;
            const proj = this.computeContinuousTrackProjection(remote.x, remote.z, sIdx);

            // 2. Predictive corner scanning (near, mid, far lookahead) for authentic F1 braking & racing line!
            const nearS = samples[(sIdx + 5) % sampleLen];
            const midS = samples[(sIdx + 12) % sampleLen];
            const farS = samples[(sIdx + 22) % sampleLen];
            const peakCurv = Math.max(
              samples[sIdx].curvature,
              nearS.curvature,
              midS.curvature * 0.95,
              farS.curvature * 0.82
            );

            // Racing-line lateral target: hug the inside apex of upcoming corners (+nx for right turns, -nx for left turns)
            const cornerDir =
              Math.abs(midS.signedCurvature) > 0.012
                ? Math.sign(midS.signedCurvature)
                : Math.abs(nearS.signedCurvature) > 0.01
                  ? Math.sign(nearS.signedCurvature)
                  : 0;
            const apexWeight = THREE.MathUtils.clamp(
              Math.max(nearS.curvature, midS.curvature) * 16,
              0,
              1
            );
            const racingLineLat =
              cornerDir !== 0
                ? cornerDir * (TRACK_HALF_WIDTH - 3.0) * apexWeight +
                  remote.aiBaseLat * 0.25 * (1 - apexWeight)
                : remote.aiBaseLat * 0.55;

            // 3. Smart overtaking: detect slower cars directly ahead and shift smoothly to an open passing lane
            let overtakeDesire = 0;
            const checkBlock = (ox: number, oz: number, oSpeed: number) => {
              const rx = ox - remote.x;
              const rz = oz - remote.z;
              const along = rx * proj.tx + rz * proj.tz;
              if (along > 2.2 && along < 28) {
                const across = rx * proj.nx + rz * proj.nz;
                if (Math.abs(across) < 3.1 && oSpeed < remote.speed + 6) {
                  // Pass on whichever side has more open asphalt space
                  const otherLat = proj.lat + across;
                  const passDir =
                    otherLat > 2.5 ? -1 : otherLat < -2.5 ? 1 : across >= 0 ? -1 : 1;
                  overtakeDesire += passDir * 3.6 * (1 - along / 28);
                }
              }
            };
            checkBlock(this.px, this.pz, this.pSpeed);
            for (const other of this.remoteCars.values()) {
              if (other === remote) continue;
              checkBlock(other.x, other.z, other.speed);
            }
            remote.aiOvertakeOffset = THREE.MathUtils.damp(
              remote.aiOvertakeOffset,
              THREE.MathUtils.clamp(overtakeDesire, -4.6, 4.6),
              4.2,
              dt
            );

            const targetLat = THREE.MathUtils.clamp(
              racingLineLat + remote.aiOvertakeOffset,
              -safeRacingLatMax,
              safeRacingLatMax
            );

            // 4. Pure-Pursuit Lookahead Waypoint along the racing line (scaled smoothly by speed)
            const lookAheadSamples = Math.max(
              4,
              Math.min(11, Math.round(4 + (remote.speed / 85) * 6))
            );
            const wpSample = samples[(sIdx + lookAheadSamples) % sampleLen];
            const wpX = wpSample.x + wpSample.nx * targetLat;
            const wpZ = wpSample.z + wpSample.nz * targetLat;

            // 5. Real F1 Vehicle Dynamics (heading = nose direction +Z, bicycle steering, lateral tire grip!)
            const fx = Math.sin(remote.heading);
            const fz = Math.cos(remote.heading);
            const lx = Math.cos(remote.heading);
            const lz = -Math.sin(remote.heading);

            let forwardSpeed = remote.vx * fx + remote.vz * fz;
            let lateralSpeed = remote.vx * lx + remote.vz * lz;

            // Compute desired heading strictly toward lookahead waypoint (nose points along travel!)
            const desiredHeading = Math.atan2(wpX - remote.x, wpZ - remote.z);
            let angleErr = desiredHeading - remote.heading;
            while (angleErr > Math.PI) angleErr -= Math.PI * 2;
            while (angleErr < -Math.PI) angleErr += Math.PI * 2;

            const desiredSteer = THREE.MathUtils.clamp(angleErr * 2.1, -1, 1);
            remote.steer = THREE.MathUtils.damp(remote.steer, desiredSteer, 11, dt);

            // Physics cornering speed limit: brake genuinely BEFORE sharp corners, fly down straights!
            const paceWave = 1 + Math.sin(this.elapsedTime * 0.42 + remote.aiPhaseOffset) * 0.03;
            const straightCap = 87 * remote.aiPaceFactor * paceWave;
            const curvSpeed =
              peakCurv > 0.008 ? Math.sqrt(128 / (peakCurv * 0.92)) * remote.aiPaceFactor : straightCap;
            const targetSpeed = THREE.MathUtils.clamp(curvSpeed, 34, straightCap);

            if (forwardSpeed < targetSpeed) {
              const accel = 37 * remote.aiPaceFactor * (1 - Math.max(0, forwardSpeed / 108) * 0.46);
              forwardSpeed = Math.min(targetSpeed, forwardSpeed + accel * dt);
              remote.braking = false;
            } else {
              const brakeRate = forwardSpeed - targetSpeed > 8 ? 50 : 24;
              forwardSpeed = Math.max(targetSpeed, forwardSpeed - brakeRate * dt);
              remote.braking = forwardSpeed - targetSpeed > 4.5;
            }

            // Bicycle steering yaw rate (strictly 0 when stopped — NEVER spins in place!)
            if (Math.abs(forwardSpeed) > 0.35) {
              const steerGate = Math.min(1, Math.abs(forwardSpeed) / 9.0);
              const yawRate = remote.steer * 2.35 * steerGate;
              remote.heading += yawRate * dt;
            }

            // High-downforce F1 lateral tire friction (keeps car planted & nose-first, zero sideways crabbing!)
            lateralSpeed = THREE.MathUtils.clamp(lateralSpeed * Math.exp(-13.5 * dt), -9, 9);

            const nfx = Math.sin(remote.heading);
            const nfz = Math.cos(remote.heading);
            const nlx = Math.cos(remote.heading);
            const nlz = -Math.sin(remote.heading);
            remote.vx = nfx * forwardSpeed + nlx * lateralSpeed;
            remote.vz = nfz * forwardSpeed + nlz * lateralSpeed;
            remote.x += remote.vx * dt;
            remote.y = 0.06;
            remote.z += remote.vz * dt;

            // 6. Solid Guard-Rail Wall Collision for every AI car (NEVER leaves the track!)
            const postIdx = this.findNearestSample(remote.x, remote.z, remote.sampleIdx);
            remote.sampleIdx = postIdx;
            const aiWall = this.resolveSolidTrackWallCollision(
              remote.x,
              remote.z,
              remote.vx,
              remote.vz,
              remote.heading,
              postIdx,
              false
            );
            if (aiWall.hit) {
              remote.x = aiWall.x;
              remote.z = aiWall.z;
              remote.vx = aiWall.vx;
              remote.vz = aiWall.vz;
              remote.heading = aiWall.heading;
              if (aiWall.impactSpeed > 4) {
                this.underbodySparks.emit(
                  remote.x,
                  remote.y,
                  remote.z,
                  remote.heading,
                  Math.max(22, remote.speed),
                  Math.min(0.85, aiWall.impactSpeed / 18),
                  dt
                );
              }
            }

            remote.speed = Math.hypot(remote.vx, remote.vz);
            remote.drs = !remote.braking && peakCurv < 0.014 && remote.speed > 64;
            remote.nitro = remote.drs && paceWave > 1.008;

            // Continuous lap & progress tracking for AI
            const postProj = this.computeContinuousTrackProjection(remote.x, remote.z, postIdx);
            const currT = postProj.t;
            if (remote.aiPrevT > 0.85 && currT < 0.15) {
              if (!remote.aiCrossedStart) {
                remote.aiCrossedStart = true;
              } else {
                remote.lap += 1;
              }
            }
            remote.aiPrevT = currT;
            remote.aiT = currT;
            remote.aiLat = postProj.lat;
            const lapFrac = !remote.aiCrossedStart && currT > 0.8 ? currT - 1 : currT;
            remote.progress = Math.min(this.totalLaps, Math.max(0, remote.lap - 1 + lapFrac));
          } else if (this.raceStarted && remote.lap > this.totalLaps) {
            // Smooth cool-down stop after checkered flag
            remote.vx *= Math.exp(-2.4 * dt);
            remote.vz *= Math.exp(-2.4 * dt);
            remote.x += remote.vx * dt;
            remote.z += remote.vz * dt;
            remote.speed = Math.hypot(remote.vx, remote.vz);
            remote.braking = remote.speed > 3;
            remote.nitro = false;
            remote.drs = false;
          }
        } else if (remote.lastTs > 0) {
          remote.targetX += remote.vx * dt * 0.45;
          remote.targetZ += remote.vz * dt * 0.45;
          remote.x = THREE.MathUtils.damp(remote.x, remote.targetX, 13, dt);
          remote.y = THREE.MathUtils.damp(remote.y, remote.targetY, 15, dt);
          remote.z = THREE.MathUtils.damp(remote.z, remote.targetZ, 13, dt);

          let diff = remote.targetHeading - remote.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          remote.heading += diff * Math.min(1, dt * 13);
        }
      }

      // Pairwise solid AI-to-AI separation so AI cars NEVER overlap or stack
      if (this.raceStarted) {
        const aiList = Array.from(this.remoteCars.values()).filter((r) => r.isAi);
        const minAiSep = 2.55;
        for (let i = 0; i < aiList.length; i++) {
          for (let j = i + 1; j < aiList.length; j++) {
            const a = aiList[i];
            const b = aiList[j];
            const dx = a.x - b.x;
            const dz = a.z - b.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0.01 && dist < minAiSep) {
              const ux = dx / dist;
              const uz = dz / dist;
              const push = (minAiSep - dist) * 0.5;
              a.x += ux * push;
              a.z += uz * push;
              b.x -= ux * push;
              b.z -= uz * push;
              const relVn = (a.vx - b.vx) * ux + (a.vz - b.vz) * uz;
              if (relVn < 0) {
                const imp = Math.min(8, -relVn * 0.5 + 1.2);
                a.vx += ux * imp;
                a.vz += uz * imp;
                b.vx -= ux * imp;
                b.vz -= uz * imp;
              }
            }
          }
        }
      }

      // Sync all remote/AI 3D rigs after physics + collision resolution
      for (const remote of this.remoteCars.values()) {
        remote.wheelSpin += (remote.speed / 0.41) * dt;
        this.syncCarRig(
          remote.rig,
          remote.x,
          remote.y,
          remote.z,
          remote.heading,
          remote.steer * 0.46,
          remote.wheelSpin,
          remote.braking,
          remote.nitro,
          -remote.steer * Math.min(1, remote.speed / 50) * 0.04,
          remote.braking ? 0.03 : -0.015,
          false,
          remote.drs
        );
      }
      return;
    }

    if (this.soloAiOpponent) {
      if (this.raceStarted && this.oppAiLap <= this.totalLaps) {
        const samples = this.circuit.samples;
        const idx = Math.floor(this.oppAiT * samples.length) % samples.length;
        const curr = samples[idx];
        const targetSpeed = curr.curvature > 0.045 ? 46 : 67;
        this.oppSpeed = THREE.MathUtils.damp(this.oppSpeed, targetSpeed, 2.2, dt);
        const dtFrac = (this.oppSpeed * dt) / this.circuit.totalLength;
        const prevT = this.oppAiT;
        this.oppAiT = (this.oppAiT + dtFrac) % 1;

        if (prevT > 0.85 && this.oppAiT < 0.15) {
          if (!this.oppAiCrossedStart) {
            this.oppAiCrossedStart = true;
          } else {
            this.oppAiLap += 1;
          }
        }

        const nextIdx = Math.floor(this.oppAiT * samples.length) % samples.length;
        const s = samples[nextIdx];
        const aiLat = 3.2 * Math.sin(this.oppAiT * Math.PI * 6);
        this.oppX = s.x + s.nx * aiLat;
        this.oppY = 0.06;
        this.oppZ = s.z + s.nz * aiLat;
        this.oppHeading = Math.atan2(s.tx, s.tz);
        this.oppSteer = THREE.MathUtils.clamp(curr.curvature * 5, -0.35, 0.35);
        this.oppBraking = curr.curvature > 0.055;
        this.oppNitro = curr.curvature < 0.01 && this.oppSpeed > 62;
        const lapFrac = !this.oppAiCrossedStart && this.oppAiT > 0.8 ? this.oppAiT - 1 : this.oppAiT;
        this.oppProgress = Math.min(this.totalLaps, Math.max(0, this.oppAiLap - 1 + lapFrac));
      }
    } else {
      // Smooth dead-reckoning extrapolation + exponential damping for low-latency multiplayer feel
      this.oppTargetX += this.oppVx * dt * 0.55;
      this.oppTargetZ += this.oppVz * dt * 0.55;
      this.oppX = THREE.MathUtils.damp(this.oppX, this.oppTargetX, 13, dt);
      this.oppY = THREE.MathUtils.damp(this.oppY, this.oppTargetY, 15, dt);
      this.oppZ = THREE.MathUtils.damp(this.oppZ, this.oppTargetZ, 13, dt);

      // Shortest-angle heading interpolation
      let diff = this.oppTargetHeading - this.oppHeading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.oppHeading += diff * Math.min(1, dt * 13);
    }

    this.oppWheelSpin += (this.oppSpeed / 0.41) * dt;
    this.syncCarRig(
      this.opponentRig,
      this.oppX,
      this.oppY,
      this.oppZ,
      this.oppHeading,
      this.oppSteer * 0.42,
      this.oppWheelSpin,
      this.oppBraking,
      this.oppNitro,
      0,
      0
    );
  }

  private syncCarRig(
    rig: JdmCarRig,
    x: number,
    y: number,
    z: number,
    heading: number,
    wheelSteerRad: number,
    wheelSpinRad: number,
    braking: boolean,
    nitroActive: boolean,
    roll: number,
    pitch: number,
    backfireActive = false,
    drsOpen = false
  ) {
    rig.root.position.set(x, y - 0.06, z);
    rig.root.rotation.y = heading;
    rig.bodyGroup.rotation.z = roll;
    rig.bodyGroup.rotation.x = pitch;

    for (const pivot of rig.frontWheelPivots) {
      pivot.rotation.y = wheelSteerRad;
    }
    for (const wheel of rig.wheelMeshes) {
      wheel.rotation.x = wheelSpinRad;
    }

    // Articulated F1 DRS Rear Wing Flap (Mode 2 F1 only)
    if (rig.drsFlap) {
      rig.drsFlap.rotation.x = THREE.MathUtils.lerp(rig.drsFlap.rotation.x, drsOpen ? 0.06 : 0.48, 0.22);
    }

    // Blinking Red FIA Rain / ERS Battery Harvesting Rear Light (Mode 2 F1 only)
    if (rig.rainLightMat) {
      const blinkOn = Math.floor(this.elapsedTime * 8) % 2 === 0;
      rig.rainLightMat.emissiveIntensity = blinkOn ? (braking ? 6.5 : 4.2) : 0.45;
    }

    rig.brakeLightMat.emissiveIntensity = braking ? 6.4 : 1.55;
    rig.nitroFlames.visible = nitroActive;
    if (nitroActive) {
      for (const m of rig.nitroOuterMeshes) {
        m.scale.set(0.9 + Math.random() * 0.22, 0.9 + Math.random() * 0.22, 0.95 + Math.random() * 0.65);
      }
      for (const m of rig.nitroInnerMeshes) {
        m.scale.set(1, 1, 0.85 + Math.random() * 0.45);
      }
      if (rig.nitroLight) {
        rig.nitroLight.intensity = 22 + Math.random() * 14;
      }
      rig.underglowMat.opacity = 0.46;
    } else {
      if (rig.nitroLight) {
        rig.nitroLight.intensity = 0;
      }
      rig.underglowMat.opacity = 0.2;
    }

    rig.backfireFlames.visible = backfireActive;
    if (backfireActive) {
      for (const m of rig.backfireMeshes) {
        const burst = Math.random() > 0.25 ? 0.65 + Math.random() * 0.85 : 0.12;
        m.scale.set(0.95 + Math.random() * 0.2, 0.95 + Math.random() * 0.2, burst);
      }
    }
  }

  private updateCamera(dt: number) {
    const fx = Math.sin(this.pHeading);
    const fz = Math.cos(this.pHeading);

    const speedRatio = Math.min(1.25, this.pSpeed / 82);

    if (this.cameraMode === 'topdown') {
      // Crisp overhead top-down F1 camera showing full aerodynamic silhouettes, steering tires & racing lines
      const lookAhead = 6 + speedRatio * 9;
      const height = 30 + speedRatio * 8;
      this._camDesired.set(this.px - fx * 6.5, height, this.pz - fz * 6.5);
      this._camLookTarget.set(this.px + fx * lookAhead, 0.35, this.pz + fz * lookAhead);
    } else if (this.cameraMode === 'tvpod') {
      // Official F1 broadcast T-Cam mounted above the roll hoop looking over halo & tapered nose
      this._camDesired.set(this.px - fx * 0.42, 1.62 + this.py, this.pz - fz * 0.42);
      this._camLookTarget.set(this.px + fx * 22, 0.95 + this.py, this.pz + fz * 22);
    } else {
      // Low, responsive F1 chase cam with dynamic pull-back and ERS warp
      const camDist = 6.75 + speedRatio * 1.15 - (this.pNitroActive ? 0.5 : 0);
      const camHeight = 2.55 + speedRatio * 0.28 + this.py * 0.88;
      this._camDesired.set(this.px - fx * camDist, camHeight, this.pz - fz * camDist);
      this._camLookTarget.set(this.px + fx * 13, 1.15 + this.py * 0.75, this.pz + fz * 13);
    }

    // High-speed & ERS turbo chassis vibration
    const vibScale = this.cameraMode === 'topdown' ? 0.25 : 1;
    const highSpeedVib =
      (this.pNitroActive
        ? 0.068
        : speedRatio > 0.78
          ? (speedRatio - 0.78) * 0.085
          : 0) * vibScale;
    if (highSpeedVib > 0.002) {
      this._camDesired.x += Math.sin(this.elapsedTime * 56) * highSpeedVib;
      this._camDesired.y += Math.cos(this.elapsedTime * 72) * highSpeedVib * 0.75;
    }

    if (this.shakeIntensity > 0.004) {
      this._camDesired.x += (Math.random() - 0.5) * this.shakeIntensity;
      this._camDesired.y += (Math.random() - 0.5) * this.shakeIntensity * 0.6;
      this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 8, dt);
    }

    const posDamp = this.cameraMode === 'tvpod' ? 28 : this.cameraMode === 'topdown' ? 7.5 : 9.5;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this._camDesired.x, posDamp, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this._camDesired.y, posDamp, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this._camDesired.z, posDamp, dt);

    const targetFov =
      this.cameraMode === 'topdown'
        ? 54 + Math.min(1, speedRatio) * 5
        : this.pNitroActive
          ? 86
          : 62 + Math.min(1, speedRatio) * 11;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7.2, dt);
      this.camera.updateProjectionMatrix();
    }

    const targetBlur =
      this.cameraMode === 'topdown'
        ? 0
        : this.pNitroActive
          ? 0.78
          : speedRatio > 0.74
            ? (speedRatio - 0.74) * 0.5
            : 0;
    this.pMotionBlur = THREE.MathUtils.damp(this.pMotionBlur, targetBlur, 6.5, dt);
    if (this.motionBlurPass) {
      this.motionBlurPass.uniforms['uStrength'].value = this.pMotionBlur;
    }

    const lookDamp = this.cameraMode === 'tvpod' ? 28 : 13;
    this._camCurrentLook.x = THREE.MathUtils.damp(this._camCurrentLook.x, this._camLookTarget.x, lookDamp, dt);
    this._camCurrentLook.y = THREE.MathUtils.damp(this._camCurrentLook.y, this._camLookTarget.y, lookDamp, dt);
    this._camCurrentLook.z = THREE.MathUtils.damp(this._camCurrentLook.z, this._camLookTarget.z, lookDamp, dt);
    this.camera.lookAt(this._camCurrentLook);

    if (!this.isSoftwareGl) {
      this.sunLight.position.set(this.px + 75, 110, this.pz + 60);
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
          const status = gl.clientWaitSync(sync, 0, 0);
          if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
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
    this.elapsedTime += dt;

    // Scroll glowing shortcut floor chevrons forward toward the exit
    for (const tex of this.arrowTextures) {
      tex.offset.y = (tex.offset.y - dt * 1.45) % 1;
    }

    // Fixed-max physics sub-stepping guarantees bulletproof high-speed wall & car-to-car collisions
    const subSteps = dt > 0.022 ? 2 : 1;
    const subDt = dt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      this.stepPlayerPhysics(subDt);
      this.stepOpponent(subDt);
    }
    this.tireSmoke.update(dt);
    this.underbodySparks.update(dt);
    if (this.starterReferee) {
      updateStarterReferee(this.starterReferee, this.countdownStage, this.elapsedTime, dt);
    }
    if (this.crowdFlashes) {
      const excited = !this.raceStarted || this.pNitroActive || this.pLateralSlip > 0.35;
      updateCrowdAndFlashes(this.crowdFlashes, this.elapsedTime, dt, this.px, this.pz, excited);
    }
    this.updateCamera(dt);

    const speedKmh = Math.round(this.pSpeed * 3.6);
    this.audio.update(
      speedKmh,
      this.pPrevGear,
      this.controls.accelerate && this.raceStarted && !this.pFinished,
      this.pNitroActive,
      this.pLateralSlip,
      this.raceStarted && !this.pFinished
    );

    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Broadcast telemetry ~25 Hz (every 40ms) during active race
    if (now - this.lastTelemetryMs >= 40) {
      this.lastTelemetryMs = now;
      const nowEpoch = Date.now();
      this.callbacks.onTelemetrySend?.({
        slot: this.playerSlot,
        x: Number(this.px.toFixed(2)),
        y: Number(this.py.toFixed(2)),
        z: Number(this.pz.toFixed(2)),
        heading: Number(this.pHeading.toFixed(3)),
        vx: Number(this.pVx.toFixed(2)),
        vz: Number(this.pVz.toFixed(2)),
        speed: Number(this.pSpeed.toFixed(2)),
        steer: Number(this.pSteerAngle.toFixed(2)),
        nitro: this.pNitroActive,
        braking: this.pBraking,
        lap: this.pLap,
        progress: Number(this.pTotalProgress.toFixed(4)),
        ts: nowEpoch,
      });

      if (!this.soloAiOpponent && this.callbacks.onCarMoveSend && this.localGridConfig) {
        this.callbacks.onCarMoveSend({
          user_id: this.localGridConfig.userId,
          x: Number(this.px.toFixed(2)),
          y: Number(this.pz.toFixed(2)),
          elevation: Number(this.py.toFixed(2)),
          angle: Number(this.pHeading.toFixed(3)),
          vx: Number(this.pVx.toFixed(2)),
          vz: Number(this.pVz.toFixed(2)),
          speed: Number(this.pSpeed.toFixed(2)),
          steer: Number(this.pSteerAngle.toFixed(2)),
          nitro: this.pNitroActive,
          braking: this.pBraking,
          drs: this.pDrsOpen,
          lap: this.pLap,
          progress: Number(this.pTotalProgress.toFixed(4)),
          ts: nowEpoch,
        });
      }
    }

    // Update React HUD ~20 Hz (every 50ms) to keep React ultra-smooth
    if (now - this.lastHudMs >= 50) {
      this.lastHudMs = now;
      const sample = this.circuit.samples[this.pSampleIdx];
      const dotTrack = this.pActiveShortcut
        ? Math.sin(this.pHeading) * this.pActiveShortcut.dx + Math.cos(this.pHeading) * this.pActiveShortcut.dz
        : Math.sin(this.pHeading) * sample.tx + Math.cos(this.pHeading) * sample.tz;
      const wrongWay = this.pSpeed > 6 && dotTrack < -0.35;
      const gear = this.pPrevGear;
      const nowPerf = performance.now();
      const elapsedMs = this.pFinished
        ? this.pFinishTimeMs
        : this.raceStarted
          ? Math.max(0, Math.round(nowPerf - this.raceStartLocalMs)) + this.pPenaltyMs
          : 0;
      const currentLapMs =
        this.raceStarted && !this.pFinished && this.pLapStartMs > 0
          ? Math.max(0, Math.round(nowPerf - this.pLapStartMs))
          : 0;
      const totalDistanceMeters = Math.max(1, Math.round(this.totalLaps * this.circuit.totalLength));
      const distanceMeters = Math.min(
        totalDistanceMeters,
        Math.max(0, Math.round(this.pTotalProgress * this.circuit.totalLength))
      );

      let livePosition = this.pTotalProgress >= this.oppProgress ? 1 : 2;
      let totalRacers = 2;
      let racersSnapshot: RaceRacerSnapshot[] | undefined;
      let leaderOppProgress = this.oppProgress;

      if (this.multiplayerGrid && this.localGridConfig) {
        const list: RaceRacerSnapshot[] = [
          {
            userId: this.localGridConfig.userId,
            username: this.localGridConfig.username,
            hexColor: this.localGridConfig.hexColor,
            x: this.px,
            z: this.pz,
            heading: this.pHeading,
            lap: Math.min(this.totalLaps, this.pLap),
            progress: this.pTotalProgress,
            isLocal: true,
          },
        ];
        leaderOppProgress = 0;
        for (const r of this.remoteCars.values()) {
          if (r.progress > leaderOppProgress) leaderOppProgress = r.progress;
          list.push({
            userId: r.config.userId,
            username: r.config.username,
            hexColor: r.config.hexColor,
            x: r.x,
            z: r.z,
            heading: r.heading,
            lap: Math.min(this.totalLaps, r.lap),
            progress: r.progress,
            isLocal: false,
          });
        }
        list.sort((a, b) => b.progress - a.progress);
        totalRacers = list.length;
        const myRankIdx = list.findIndex((item) => item.isLocal);
        livePosition = myRankIdx >= 0 ? myRankIdx + 1 : 1;
        racersSnapshot = list;
      }

      this.callbacks.onHudUpdate({
        speedKmh,
        gear,
        nitro: Math.round(this.pNitro),
        nitroActive: this.pNitroActive,
        lap: Math.min(this.totalLaps, this.pLap),
        totalLaps: this.totalLaps,
        totalProgress: this.pTotalProgress,
        opponentProgress: leaderOppProgress,
        position: livePosition,
        totalRacers,
        racers: racersSnapshot,
        playerX: this.px,
        playerZ: this.pz,
        opponentX: this.oppX,
        opponentZ: this.oppZ,
        wrongWay,
        drifting: !this.pAirborne && (this.pLateralSlip > 0.24 || this.pDriftAngleDeg > 11) && speedKmh > 55,
        inShortcut: this.pActiveShortcut !== null,
        shortcutLabel: this.pActiveShortcut ? this.pActiveShortcut.label : null,
        airborne: this.pAirborne,
        distanceMeters,
        totalDistanceMeters,
        elapsedMs,
        steerAngle: Number(THREE.MathUtils.clamp(this.pSteerAngle, -1, 1).toFixed(3)),
        driftAngleDeg: Math.round(this.pDriftAngleDeg),
        driftScore: Math.round(this.pDriftScore),
        motionBlur: Number(this.pMotionBlur.toFixed(3)),
        rpmRatio: Number(this.pRpmRatio.toFixed(3)),
        currentLapMs,
        bestLapMs: this.pBestLapMs,
        penaltyMs: this.pPenaltyMs,
        inDrsZone: this.pInDrsZone,
        drsOpen: this.pDrsOpen,
        inPitLane: this.pInPitLane,
        trackLimitsCount: this.pTrackLimitsCount,
        jumpStartPenalty: this.pJumpStartTriggered,
        stewardAlert: this.pStewardAlert,
        f1LightsLit: this.f1LightsLit,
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
    this.tireSmoke.dispose();
    this.underbodySparks.dispose();
    this.composer?.dispose();

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!m) continue;
          const std = m as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.emissiveMap?.dispose();
          std.roughnessMap?.dispose();
          std.bumpMap?.dispose();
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
