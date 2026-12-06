import * as THREE from 'three';
import type { CorridaTelemetryPacket } from '../types';
import {
  createProDownhillBikeRig,
  updateProDownhillBikeRig,
  type ProDownhillBikeRig,
} from './downhillBikeBuilder';
import {
  createAlpineHdrEnvironment,
  createBarkPbrTextures,
  createCheckeredBannerTexture,
  createContactShadowTexture,
  createDirtTrailPbrTextures,
  createDustPuffTexture,
  createGraniteRockPbrTextures,
  createMountainSlopePbrTextures,
  createSunnyAlpineSkyTexture,
  createWeatheredWoodPbrTextures,
} from './downhillPbrAssets';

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
// PRE-ALLOCATED TIRE DUST PLUME + FLYING GRAVEL PARTICLE SYSTEM (ZERO GC)
// ============================================================================

interface DustParticle {
  active: boolean;
  age: number;
  maxAge: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  growth: number;
}

interface GravelParticle {
  active: boolean;
  age: number;
  maxAge: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
}

class TrailParticleSystem {
  private readonly dustCount = 96;
  private readonly gravelCount = 110;
  private dustPool: DustParticle[] = [];
  private gravelPool: GravelParticle[] = [];
  private dustCursor = 0;
  private gravelCursor = 0;
  private emitAccum = 0;

  private dustSprites: THREE.Sprite[] = [];
  private dustMatBase: THREE.SpriteMaterial;
  private gravelMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene, dustTex: THREE.Texture) {
    this.dustMatBase = new THREE.SpriteMaterial({
      map: dustTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      color: 0xd9b890,
    });

    for (let i = 0; i < this.dustCount; i++) {
      this.dustPool.push({
        active: false,
        age: 0,
        maxAge: 0.7,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 0.4,
        growth: 2.0,
      });
      const mat = this.dustMatBase.clone();
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      scene.add(sprite);
      this.dustSprites.push(sprite);
    }

    const gravelGeo = new THREE.DodecahedronGeometry(0.055, 0);
    const gravelMat = new THREE.MeshStandardMaterial({
      color: 0x5c4632,
      roughness: 0.94,
      metalness: 0.04,
      flatShading: true,
    });
    this.gravelMesh = new THREE.InstancedMesh(gravelGeo, gravelMat, this.gravelCount);
    this.gravelMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.gravelMesh.frustumCulled = false;

    const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.gravelCount; i++) {
      this.gravelPool.push({
        active: false,
        age: 0,
        maxAge: 0.65,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        scale: 1,
      });
      this.gravelMesh.setMatrixAt(i, zeroMatrix);
    }
    this.gravelMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.gravelMesh);
  }

  public spawnBurst(x: number, y: number, z: number, heading: number, intensity: number) {
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);

    const dustNum = Math.min(10, Math.round(4 + intensity * 6));
    for (let i = 0; i < dustNum; i++) {
      const p = this.dustPool[this.dustCursor];
      this.dustCursor = (this.dustCursor + 1) % this.dustCount;
      const spread = (Math.random() - 0.5) * 1.6;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.55 + Math.random() * 0.45;
      p.x = x + rx * spread * 0.45;
      p.y = y + 0.14 + Math.random() * 0.12;
      p.z = z + rz * spread * 0.45;
      p.vx = -fx * (1.5 + Math.random() * 2.5) + rx * spread * 2.2;
      p.vy = 0.8 + Math.random() * 1.4;
      p.vz = -fz * (1.5 + Math.random() * 2.5) + rz * spread * 2.2;
      p.size = 0.42 + Math.random() * 0.35;
      p.growth = 2.6 + Math.random() * 1.4;
    }

    const gravelNum = Math.min(14, Math.round(5 + intensity * 8));
    for (let i = 0; i < gravelNum; i++) {
      const g = this.gravelPool[this.gravelCursor];
      this.gravelCursor = (this.gravelCursor + 1) % this.gravelCount;
      const lat = (Math.random() - 0.5) * 3.8;
      g.active = true;
      g.age = 0;
      g.maxAge = 0.45 + Math.random() * 0.4;
      g.x = x + rx * (Math.random() - 0.5) * 0.35;
      g.y = y + 0.08;
      g.z = z + rz * (Math.random() - 0.5) * 0.35;
      g.vx = -fx * (2.5 + Math.random() * 5.0) + rx * lat;
      g.vy = 2.2 + Math.random() * 3.4;
      g.vz = -fz * (2.5 + Math.random() * 5.0) + rz * lat;
      g.rx = Math.random() * 6;
      g.ry = Math.random() * 6;
      g.rz = Math.random() * 6;
      g.scale = 0.6 + Math.random() * 1.1;
    }
  }

  public emitWheelTrail(
    dt: number,
    x: number,
    y: number,
    z: number,
    heading: number,
    speed: number,
    steer: number,
    airborne: boolean,
    braking: boolean
  ) {
    if (airborne || speed < 4.5) return;

    const driftBoost = Math.abs(steer) * 1.8 + (braking ? 1.5 : 0);
    const rate = Math.min(58, (speed * 0.95) * (1 + driftBoost * 0.45));
    this.emitAccum += rate * dt;

    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);

    // Rear knobby tire contact patch ~0.82m behind bike root
    const rearX = x - fx * 0.82;
    const rearZ = z - fz * 0.82;

    while (this.emitAccum >= 1) {
      this.emitAccum -= 1;

      const p = this.dustPool[this.dustCursor];
      this.dustCursor = (this.dustCursor + 1) % this.dustCount;
      const latJitter = (Math.random() - 0.5) * 0.36;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.48 + Math.random() * 0.42;
      p.x = rearX + rx * latJitter;
      p.y = y + 0.14;
      p.z = rearZ + rz * latJitter;
      p.vx = -fx * (speed * 0.14 + Math.random() * 1.2) + rx * (-steer * 2.2 + latJitter * 2.5);
      p.vy = 0.65 + Math.random() * 0.9 + driftBoost * 0.28;
      p.vz = -fz * (speed * 0.14 + Math.random() * 1.2) + rz * (-steer * 2.2 + latJitter * 2.5);
      p.size = 0.32 + Math.min(0.35, speed * 0.008) + driftBoost * 0.08;
      p.growth = 2.2 + Math.random() * 1.1;

      // Kick up gravel chips proportional to speed & cornering bite
      if (Math.random() < 0.72) {
        const g = this.gravelPool[this.gravelCursor];
        this.gravelCursor = (this.gravelCursor + 1) % this.gravelCount;
        const spread = (Math.random() - 0.5) * 2.4 - steer * 1.8;
        g.active = true;
        g.age = 0;
        g.maxAge = 0.42 + Math.random() * 0.36;
        g.x = rearX + rx * (Math.random() - 0.5) * 0.18;
        g.y = y + 0.08;
        g.z = rearZ + rz * (Math.random() - 0.5) * 0.18;
        g.vx = -fx * (speed * 0.25 + 1.8 + Math.random() * 3.2) + rx * spread;
        g.vy = 1.6 + Math.random() * 2.6 + Math.min(1.6, speed * 0.05);
        g.vz = -fz * (speed * 0.25 + 1.8 + Math.random() * 3.2) + rz * spread;
        g.rx = Math.random() * 6;
        g.ry = Math.random() * 6;
        g.rz = Math.random() * 6;
        g.scale = 0.55 + Math.random() * 0.95;
      }
    }
  }

  public update(dt: number) {
    for (let i = 0; i < this.dustCount; i++) {
      const p = this.dustPool[i];
      const sprite = this.dustSprites[i];
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        sprite.visible = false;
        continue;
      }

      const life = p.age / p.maxAge;
      const drag = Math.exp(-2.4 * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy *= Math.exp(-1.2 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const s = p.size + p.growth * life * p.maxAge;
      sprite.visible = true;
      sprite.position.set(p.x, p.y, p.z);
      sprite.scale.set(s, s, 1);
      const fadeIn = Math.min(1, life * 6);
      const fadeOut = 1 - life;
      (sprite.material as THREE.SpriteMaterial).opacity = fadeIn * fadeOut * fadeOut * 0.52;
    }

    let gravelDirty = false;
    for (let i = 0; i < this.gravelCount; i++) {
      const g = this.gravelPool[i];
      if (!g.active) continue;
      gravelDirty = true;

      g.age += dt;
      if (g.age >= g.maxAge) {
        g.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.gravelMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      g.vy -= 14.5 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.z += g.vz * dt;
      g.rx += 9 * dt;
      g.ry += 11 * dt;

      const fadeScale = g.scale * (1 - (g.age / g.maxAge) * 0.5);
      this.dummy.position.set(g.x, g.y, g.z);
      this.dummy.rotation.set(g.rx, g.ry, g.rz);
      this.dummy.scale.set(fadeScale, fadeScale, fadeScale);
      this.dummy.updateMatrix();
      this.gravelMesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (gravelDirty) {
      this.gravelMesh.instanceMatrix.needsUpdate = true;
    }
  }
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
// MAIN THREE.JS 4K PBR DOWNHILL ENGINE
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

  private playerRig: ProDownhillBikeRig;
  private opponentRig: ProDownhillBikeRig;
  private particles: TrailParticleSystem;
  private speedLinesGroup: THREE.Group;
  private speedLineMats: THREE.MeshBasicMaterial[] = [];
  private startLightMats: THREE.MeshStandardMaterial[] = [];

  private controls: DownhillControlsInput = {
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    nitro: false,
  };

  // Player state (exact original physics preserved!)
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
  private pPedalBlend = 0;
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

  // Visual suspension spring-damper state (does not alter gameplay physics)
  private pFrontSusp = 0.02;
  private pFrontSuspVel = 0;
  private pRearSusp = 0.02;
  private pRearSuspVel = 0;
  private pRoughPhase = 0;
  private camRoll = 0;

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
    this.renderer.toneMappingExposure = 1.06;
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
    this.scene.background = new THREE.Color(0x5fa4e8);
    // Subtle alpine aerial perspective without washing out track clarity
    this.scene.fog = new THREE.FogExp2(0xa4cdf2, 0.00068);

    this.camera = new THREE.PerspectiveCamera(61, width / height, 0.22, 3000);
    this.scene.add(this.camera);

    // Procedural HDR Alpine Environment Reflections for Gold Metals, Mirrored Visor & Carbon Clearcoat
    const hdrEnv = createAlpineHdrEnvironment(this.renderer);
    this.pmremGenerator = hdrEnv.pmremGenerator;
    this.envRenderTarget = hdrEnv.envRenderTarget;
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.96;

    // 3-Point Alpine Daylight Lighting Rig
    const hemi = new THREE.HemisphereLight(0x95d4ff, 0x4b5e36, 0.72);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff4dd, 2.35);
    this.sunLight.position.set(70, 240, -80);
    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.camera.near = 8;
      this.sunLight.shadow.camera.far = 260;
      const d = 44;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0004;
      this.sunLight.shadow.normalBias = 0.024;
      this.sunLight.shadow.radius = 3;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool alpine sky rim light for crisp dark-carbon frame silhouette readability
    const rimLight = new THREE.DirectionalLight(0xb6dcff, 0.45);
    rimLight.position.set(-90, 85, 110);
    this.scene.add(rimLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.buildAlpineWorld(maxAniso);

    // Build Dual-Layer Tire Dust & Gravel Particle System
    const dustTex = createDustPuffTexture();
    this.particles = new TrailParticleSystem(this.scene, dustTex);

    // Build Camera-Attached Subtle High-Speed Peripheral Wind Streaks
    this.speedLinesGroup = this.buildSpeedWindStreaks();
    this.camera.add(this.speedLinesGroup);

    // Build Ultra-Detailed 3D Pro Downhill Bikes + Articulated Riders
    const shadowTex = createContactShadowTexture();
    this.playerRig = createProDownhillBikeRig(
      {
        accentHex: 0xeab308,
        accentCss: '#eab308',
        helmetPrimaryHex: 0x15171c,
        jerseyPrimaryCss: '#14161b',
        riderNumber: this.playerSlot === 1 ? '01' : '02',
        goldStanchions: true,
      },
      shadowTex,
      maxAniso,
      !this.isSoftwareGl
    );
    this.opponentRig = createProDownhillBikeRig(
      {
        accentHex: this.playerSlot === 1 ? 0x38bdf8 : 0xef4444,
        accentCss: this.playerSlot === 1 ? '#38bdf8' : '#ef4444',
        helmetPrimaryHex: 0x1e2430,
        jerseyPrimaryCss: this.playerSlot === 1 ? '#0f2744' : '#3a1114',
        riderNumber: this.playerSlot === 1 ? '02' : '01',
        goldStanchions: true,
      },
      shadowTex,
      maxAniso,
      !this.isSoftwareGl
    );
    this.scene.add(this.playerRig.root, this.opponentRig.root);

    this.resetStartPositions();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  private buildSpeedWindStreaks(): THREE.Group {
    const group = new THREE.Group();
    const streakGeo = new THREE.BoxGeometry(0.012, 0.012, 1.35);
    const count = 24;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.speedLineMats.push(mat);
      const mesh = new THREE.Mesh(streakGeo, mat);
      const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.17;
      const radius = 1.65 + (i % 4) * 0.38;
      mesh.position.set(
        Math.cos(angle) * radius * 1.35,
        Math.sin(angle) * radius * 0.85,
        -2.2 - (i % 6) * 0.9
      );
      group.add(mesh);
    }
    return group;
  }

  private buildAlpineWorld(maxAniso: number) {
    const samples = this.trail.samples;
    const enableShadows = !this.isSoftwareGl;

    // 1. Crystal-Clear Sunny Alpine Sky Dome (radius 2400 inside camera.far = 3000)
    const skyTex = createSunnyAlpineSkyTexture();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(2400, 32, 20),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false })
    );
    sky.position.set(0, 80, -650);
    this.scene.add(sky);

    // 2. High-Resolution PBR Dirt Downhill Trail Ribbon (albedo + bump + roughness)
    const dirtPbr = createDirtTrailPbrTextures(maxAniso);
    const dirtMesh = new THREE.Mesh(
      buildDownhillRibbon(samples, -TRAIL_HALF_WIDTH, TRAIL_HALF_WIDTH, 0.08, 0.08, 105),
      new THREE.MeshStandardMaterial({
        map: dirtPbr.map,
        bumpMap: dirtPbr.bumpMap,
        bumpScale: 0.14,
        roughnessMap: dirtPbr.roughnessMap,
        roughness: 0.96,
        metalness: 0.02,
      })
    );
    dirtMesh.receiveShadow = enableShadows;
    this.scene.add(dirtMesh);

    // 3. Banked Mountain Slopes Flanking Both Sides of the Trail
    const slopePbr = createMountainSlopePbrTextures(maxAniso);
    const slopeMat = new THREE.MeshStandardMaterial({
      map: slopePbr.map,
      bumpMap: slopePbr.bumpMap,
      bumpScale: 0.18,
      roughness: 0.95,
      metalness: 0.0,
    });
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
    leftBankInner.receiveShadow = enableShadows;
    rightBankInner.receiveShadow = enableShadows;
    this.scene.add(leftBankInner, rightBankInner, leftBankOuter, rightBankOuter);

    // Valley meadow floor extending cleanly to the horizon
    const valleyFloor = new THREE.Mesh(new THREE.PlaneGeometry(4400, 4400), slopeMat);
    valleyFloor.rotation.x = -Math.PI / 2;
    valleyFloor.position.set(0, -18, -700);
    this.scene.add(valleyFloor);

    // 4. Weathered Wooden Jump Ramps with Timber Trestle Bracing & Gold Hazard Rails
    const woodPbr = createWeatheredWoodPbrTextures(maxAniso);
    const barkPbr = createBarkPbrTextures(maxAniso);
    const rampDeckMat = new THREE.MeshStandardMaterial({
      map: woodPbr.map,
      bumpMap: woodPbr.bumpMap,
      bumpScale: 0.09,
      roughnessMap: woodPbr.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
    });
    const timberMat = new THREE.MeshStandardMaterial({
      map: barkPbr.map,
      bumpMap: barkPbr.bumpMap,
      bumpScale: 0.08,
      color: 0x6f4b2c,
      roughness: 0.92,
    });
    const railGoldMat = new THREE.MeshStandardMaterial({
      color: 0xd99b18,
      metalness: 0.78,
      roughness: 0.3,
    });

    for (const rt of RAMP_T_POSITIONS) {
      const idx = Math.floor(rt * (samples.length - 1));
      const s = samples[idx];
      const rampGroup = new THREE.Group();
      rampGroup.position.set(s.x, s.y + 0.06, s.z);
      rampGroup.rotation.y = Math.atan2(s.tx, s.tz);

      // Sloped weathered wooden plank deck
      const deck = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.24, 7.8), rampDeckMat);
      deck.position.set(0, 0.8, 0);
      deck.rotation.x = -0.22;
      deck.receiveShadow = enableShadows;
      deck.castShadow = enableShadows;
      rampGroup.add(deck);

      // Heavy timber vertical trestle legs & diagonal cross-braces
      for (const side of [-3.15, -1.1, 1.1, 3.15]) {
        const postFront = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.65, 0.26), timberMat);
        postFront.position.set(side, 0.82, 3.25);
        postFront.castShadow = enableShadows;
        rampGroup.add(postFront);

        const postMid = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.05, 0.24), timberMat);
        postMid.position.set(side, 0.5, 0.8);
        rampGroup.add(postMid);
      }

      // Cross-beam under takeoff lip
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.28, 0.3), timberMat);
      crossBeam.position.set(0, 1.45, 3.25);
      rampGroup.add(crossBeam);

      // Side wooden guide kerbs with metallic gold lip caps
      for (const side of [-3.48, 3.48]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 7.8), timberMat);
        rail.position.set(side, 0.96, 0);
        rail.rotation.x = -0.22;
        rail.castShadow = enableShadows;
        rampGroup.add(rail);

        const goldCap = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.14, 0.72), railGoldMat);
        goldCap.position.set(side, 1.78, 3.45);
        goldCap.rotation.x = -0.22;
        rampGroup.add(goldCap);
      }

      this.scene.add(rampGroup);
    }

    // 5. Pro Matte-Black & Gold Start Gate (Summit) & Finish Arch (Valley)
    const buildArch = (sample: DownhillSample, title: string, withLights: boolean) => {
      const arch = new THREE.Group();
      arch.position.set(sample.x, sample.y, sample.z);
      arch.rotation.y = Math.atan2(sample.tx, sample.tz);

      const trussMat = new THREE.MeshStandardMaterial({
        color: 0x17191f,
        metalness: 0.78,
        roughness: 0.28,
      });
      const span = TRAIL_HALF_WIDTH + 1.6;
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.75, 8.0, 0.85), trussMat);
      pL.position.set(-span, 4.0, 0);
      pL.castShadow = enableShadows;
      const pR = pL.clone();
      pR.position.x = span;
      arch.add(pL, pR);

      // Gold accent collars on truss towers
      for (const side of [-span, span]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.35, 0.92), railGoldMat);
        band.position.set(side, 5.5, 0);
        arch.add(band);
      }

      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(span * 2 + 1.1, 2.0, 0.88),
        new THREE.MeshStandardMaterial({
          map: createCheckeredBannerTexture(maxAniso, title),
          roughness: 0.38,
          metalness: 0.25,
        })
      );
      banner.position.set(0, 7.3, 0);
      banner.castShadow = enableShadows;
      arch.add(banner);

      if (withLights) {
        this.startLightMats = [];
        const bulbGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 14);
        bulbGeo.rotateX(Math.PI / 2);
        for (let i = 0; i < 5; i++) {
          const mat = new THREE.MeshStandardMaterial({
            color: 0x334155,
            emissive: 0x111827,
            emissiveIntensity: 0.2,
          });
          this.startLightMats.push(mat);
          const bulb = new THREE.Mesh(bulbGeo, mat);
          bulb.position.set((i - 2) * 1.6, 5.85, -0.46);
          arch.add(bulb);
        }
      }
      this.scene.add(arch);
    };

    buildArch(samples[6], 'DOWNHILL 3D START', true);
    buildArch(samples[samples.length - 8], 'CHEGADA DOWNHILL 3D', false);

    // 6. Exposed Gnarled Tree Roots Bordering Trail Banks & Shoulders (InstancedMesh)
    const rootCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.7, -0.05, 0.2),
      new THREE.Vector3(-0.6, 0.11, -0.15),
      new THREE.Vector3(0.5, 0.08, 0.18),
      new THREE.Vector3(1.6, -0.06, -0.1),
    ]);
    const rootGeo = new THREE.TubeGeometry(rootCurve, 12, 0.11, 6, false);
    const rootMat = new THREE.MeshStandardMaterial({
      map: barkPbr.map,
      bumpMap: barkPbr.bumpMap,
      bumpScale: 0.12,
      roughness: 0.94,
    });
    const rootCount = 96;
    const rootsMesh = new THREE.InstancedMesh(rootGeo, rootMat, rootCount);
    rootsMesh.receiveShadow = enableShadows;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < rootCount; i++) {
      const s = samples[Math.min(samples.length - 1, Math.floor(((i + 0.5) / rootCount) * (samples.length - 12)) + 6)];
      const side = i % 2 === 0 ? -1 : 1;
      const dist = TRAIL_HALF_WIDTH - 0.5 + ((i * 19) % 10) * 0.28;
      dummy.position.set(
        s.x + s.nx * side * dist,
        s.y + 0.08 + Math.max(0, (dist - TRAIL_HALF_WIDTH) * 0.24),
        s.z + s.nz * side * dist
      );
      dummy.rotation.set(0, Math.atan2(s.tx, s.tz) + (i % 3 - 1) * 0.45, 0);
      const sc = 0.75 + ((i * 13) % 70) / 100;
      dummy.scale.set(sc, sc * 0.85, sc);
      dummy.updateMatrix();
      rootsMesh.setMatrixAt(i, dummy.matrix);
    }
    rootsMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(rootsMesh);

    // 7. Sculpted Granite Rocks & Trailside Boulders with PBR Granite Texture
    const rockPbr = createGraniteRockPbrTextures(maxAniso);
    const rockGeo = new THREE.DodecahedronGeometry(1.05, 1);
    // Slightly perturb rock vertices for craggy alpine granite silhouettes
    const rPos = rockGeo.attributes.position;
    for (let v = 0; v < rPos.count; v++) {
      const vx = rPos.getX(v);
      const vy = rPos.getY(v);
      const vz = rPos.getZ(v);
      const n = 1 + 0.16 * Math.sin(vx * 4.1 + vy * 3.3) * Math.cos(vz * 4.7);
      rPos.setXYZ(v, vx * n, vy * n * 0.82, vz * n);
    }
    rockGeo.computeVertexNormals();

    const rockMat = new THREE.MeshStandardMaterial({
      map: rockPbr.map,
      bumpMap: rockPbr.bumpMap,
      bumpScale: 0.14,
      roughness: 0.9,
      metalness: 0.06,
      flatShading: true,
    });
    const rockCount = 310;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = enableShadows;
    rocks.receiveShadow = enableShadows;
    for (let i = 0; i < rockCount; i++) {
      const s = samples[Math.min(samples.length - 1, Math.floor((i / rockCount) * samples.length))];
      const side = i % 2 === 0 ? -1 : 1;
      const dist = TRAIL_HALF_WIDTH + 1.25 + ((i * 29) % 100) / 12;
      const sc = 0.55 + ((i * 17) % 155) / 100;
      dummy.position.set(
        s.x + s.nx * side * dist,
        s.y + (dist - TRAIL_HALF_WIDTH) * 0.24 + sc * 0.3,
        s.z + s.nz * side * dist
      );
      dummy.rotation.set(i * 0.7, i * 1.3, i * 0.5);
      dummy.scale.set(sc * 1.22, sc * 0.82, sc);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.08, 0.08, 0.62 + ((i * 11) % 24) / 100);
      rocks.setColorAt(i, color);
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.scene.add(rocks);

    // 8. Dense Multi-Tier Alpine Pine Forest (Bark Trunk + 3 Layered Needle Boughs!)
    const treeCount = 340;
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.44, 4.4, 8);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: barkPbr.map,
      bumpMap: barkPbr.bumpMap,
      bumpScale: 0.1,
      roughness: 0.95,
    });
    const boughBottomGeo = new THREE.ConeGeometry(3.2, 5.2, 8);
    const boughMidGeo = new THREE.ConeGeometry(2.5, 4.8, 8);
    const boughTopGeo = new THREE.ConeGeometry(1.7, 4.2, 7);
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.02,
      flatShading: true,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const boughs1 = new THREE.InstancedMesh(boughBottomGeo, foliageMat, treeCount);
    const boughs2 = new THREE.InstancedMesh(boughMidGeo, foliageMat, treeCount);
    const boughs3 = new THREE.InstancedMesh(boughTopGeo, foliageMat, treeCount);
    trunks.castShadow = enableShadows;
    boughs1.castShadow = enableShadows;
    boughs2.castShadow = enableShadows;
    boughs1.receiveShadow = enableShadows;

    for (let i = 0; i < treeCount; i++) {
      const s = samples[Math.min(samples.length - 1, Math.floor((i / treeCount) * samples.length))];
      const side = i % 2 === 0 ? -1 : 1;
      const dist = TRAIL_HALF_WIDTH + 4.8 + ((i * 43) % 100) / 3.2;
      const sc = 0.8 + ((i * 23) % 68) / 100;
      const baseY = s.y + Math.max(0, (dist - TRAIL_HALF_WIDTH) * 0.28);
      const tiltX = (((i * 19) % 10) - 5) * 0.012;
      const tiltZ = (((i * 31) % 10) - 5) * 0.012;
      const tx = s.x + s.nx * side * dist;
      const tz = s.z + s.nz * side * dist;

      dummy.position.set(tx, baseY + 2.1 * sc, tz);
      dummy.rotation.set(tiltX, i * 0.9, tiltZ);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.y = baseY + 5.2 * sc;
      dummy.updateMatrix();
      boughs1.setMatrixAt(i, dummy.matrix);

      dummy.position.y = baseY + 7.9 * sc;
      dummy.rotation.y += 0.45;
      dummy.updateMatrix();
      boughs2.setMatrixAt(i, dummy.matrix);

      dummy.position.y = baseY + 10.3 * sc;
      dummy.rotation.y += 0.45;
      dummy.updateMatrix();
      boughs3.setMatrixAt(i, dummy.matrix);

      // Rich organic pine color variation
      const hue = 0.34 + (((i * 7) % 10) - 5) * 0.008;
      const sat = 0.44 + ((i * 5) % 14) / 100;
      const light = 0.21 + ((i * 13) % 12) / 100;
      color.setHSL(hue, sat, light);
      boughs1.setColorAt(i, color);
      color.setHSL(hue, sat, light + 0.03);
      boughs2.setColorAt(i, color);
      color.setHSL(hue, sat, light + 0.06);
      boughs3.setColorAt(i, color);
    }
    trunks.instanceMatrix.needsUpdate = true;
    boughs1.instanceMatrix.needsUpdate = true;
    boughs2.instanceMatrix.needsUpdate = true;
    boughs3.instanceMatrix.needsUpdate = true;
    if (boughs1.instanceColor) boughs1.instanceColor.needsUpdate = true;
    if (boughs2.instanceColor) boughs2.instanceColor.needsUpdate = true;
    if (boughs3.instanceColor) boughs3.instanceColor.needsUpdate = true;
    this.scene.add(trunks, boughs1, boughs2, boughs3);

    // 9. Dense Trailside Ferns & Alpine Shrubs (Boosts Close-Up Speed Parallax!)
    const bushGeo = new THREE.DodecahedronGeometry(0.72, 0);
    const bushMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      flatShading: true,
    });
    const bushCount = 420;
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    bushes.receiveShadow = enableShadows;
    for (let i = 0; i < bushCount; i++) {
      const s = samples[Math.min(samples.length - 1, Math.floor((i / bushCount) * samples.length))];
      const side = i % 2 === 0 ? -1 : 1;
      const dist = TRAIL_HALF_WIDTH + 0.85 + ((i * 37) % 100) / 11;
      const sc = 0.65 + ((i * 11) % 95) / 100;
      const baseY = s.y + Math.max(0, (dist - TRAIL_HALF_WIDTH) * 0.26);
      dummy.position.set(
        s.x + s.nx * side * dist,
        baseY + sc * 0.38,
        s.z + s.nz * side * dist
      );
      dummy.rotation.set(i * 0.3, i * 1.1, i * 0.2);
      dummy.scale.set(sc * 1.35, sc * 0.72, sc * 1.25);
      dummy.updateMatrix();
      bushes.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.28 + ((i * 7) % 10) * 0.01, 0.52, 0.22 + ((i * 13) % 16) / 100);
      bushes.setColorAt(i, color);
    }
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    this.scene.add(bushes);

    // 10. World Cup Downhill Course Marker Poles & Gold/Black Race Flags
    const poleCount = 68;
    const poleGeo = new THREE.CylinderGeometry(0.055, 0.055, 2.0, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.45, metalness: 0.55 });
    const flagGeo = new THREE.BoxGeometry(0.75, 0.36, 0.03);
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.42,
      metalness: 0.45,
    });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, poleCount);
    const flags = new THREE.InstancedMesh(flagGeo, flagMat, poleCount);
    for (let i = 0; i < poleCount; i++) {
      const idx = Math.min(samples.length - 10, Math.floor(((i + 1) / (poleCount + 1)) * (samples.length - 16)) + 8);
      const s = samples[idx];
      const side = i % 2 === 0 ? -1 : 1;
      const dist = TRAIL_HALF_WIDTH + 0.55;
      const px = s.x + s.nx * side * dist;
      const pz = s.z + s.nz * side * dist;
      const py = s.y + 0.1;

      dummy.position.set(px, py + 1.0, pz);
      dummy.rotation.set(0, Math.atan2(s.tx, s.tz), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px - s.nx * side * 0.36, py + 1.72, pz - s.nz * side * 0.36);
      dummy.rotation.set(0, Math.atan2(s.nx, s.nz), 0);
      dummy.updateMatrix();
      flags.setMatrixAt(i, dummy.matrix);
    }
    poles.instanceMatrix.needsUpdate = true;
    flags.instanceMatrix.needsUpdate = true;
    this.scene.add(poles, flags);

    // 11. Distant Snow-Capped Alpine Peaks Encircling the Valley
    const peakGeo = new THREE.ConeGeometry(148, 205, 7);
    const peakMat = new THREE.MeshStandardMaterial({
      color: 0x5d7188,
      roughness: 0.92,
      flatShading: true,
    });
    const snowCapGeo = new THREE.ConeGeometry(62, 84, 7);
    const snowCapMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.72,
      metalness: 0.05,
      flatShading: true,
    });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const group = new THREE.Group();
      const pk = new THREE.Mesh(peakGeo, peakMat);
      const cap = new THREE.Mesh(snowCapGeo, snowCapMat);
      cap.position.y = 63;
      group.add(pk, cap);
      group.position.set(Math.cos(a) * 740, 72, -660 + Math.sin(a) * 820);
      group.scale.set(1.2 + (i % 3) * 0.4, 0.95 + (i % 4) * 0.32, 1.15);
      this.scene.add(group);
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
    this.pFrontSusp = 0.02;
    this.pFrontSuspVel = 0;
    this.pRearSusp = 0.02;
    this.pRearSuspVel = 0;
    this.pPedalBlend = 0;
    this.camRoll = 0;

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

    updateProDownhillBikeRig(this.playerRig, {
      x: this.px,
      y: this.py,
      z: this.pz,
      heading: this.pHeading,
      lean: 0,
      pitch: 0,
      steerRad: 0,
      wheelSpin: 0,
      pedalPhase: 0,
      pedalingBlend: 0,
      frontComp: 0.02,
      rearComp: 0.02,
      braking: false,
      nitroActive: false,
      heightAboveGround: 0,
    });
    updateProDownhillBikeRig(this.opponentRig, {
      x: this.oppX,
      y: this.oppY,
      z: this.oppZ,
      heading: this.oppHeading,
      lean: 0,
      pitch: 0,
      steerRad: 0,
      wheelSpin: 0,
      pedalPhase: 0,
      pedalingBlend: 0,
      frontComp: 0.02,
      rearComp: 0.02,
      braking: false,
      nitroActive: false,
      heightAboveGround: 0,
    });

    const fx = Math.sin(this.pHeading);
    const fz = Math.cos(this.pHeading);
    this.camera.position.set(this.px - fx * 6.0, this.py + 2.95, this.pz - fz * 6.0);
    this._camCurrentLook.set(this.px + fx * 10, this.py + 0.95, this.pz + fz * 10);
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
      const idx = this.findNearestSample(
        packet.x,
        packet.z,
        Math.floor(packet.progress * (this.trail.samples.length - 1))
      );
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

    // Downhill gravity boost + pedaling + nitro sprint (EXACT original tuning preserved!)
    const maxForward = this.pNitroActive ? 38 : 29.5;
    this.pBraking = brakeIn > 0 && forwardSpeed > 1.2;

    if (canRide) {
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
      this.pFrontSuspVel += 1.4;
      this.pRearSuspVel += 1.2;
    }

    // Wooden Ramp Jump Trigger!
    const groundY = s.y + 0.08;
    for (let r = 0; r < RAMP_T_POSITIONS.length; r++) {
      const rt = RAMP_T_POSITIONS[r];
      if (
        Math.abs(s.t - rt) < 0.008 &&
        Math.abs(latOffset) < 3.6 &&
        this.lastRampTriggered !== r &&
        forwardSpeed > 12
      ) {
        this.lastRampTriggered = r;
        this.pVy = 7.4 + forwardSpeed * 0.14;
        this.pAirborne = true;
        this.pNitro = Math.min(100, this.pNitro + 18);
        // Pre-load suspension pop off the wooden ramp lip
        this.pFrontSuspVel = 1.6;
        this.pRearSuspVel = 1.9;
        this.particles.spawnBurst(this.px, groundY, this.pz, this.pHeading, 0.7);
      }
    }

    // Vertical gravity & landing suspension impact
    if (this.pAirborne || this.py > groundY + 0.05) {
      this.pVy -= 21 * dt;
      this.py += this.pVy * dt;
      if (this.py <= groundY) {
        const impactStrength = Math.min(1.5, Math.abs(this.pVy) / 10);
        this.py = groundY;
        this.pVy = 0;
        this.pAirborne = false;
        this.shakeIntensity = Math.min(0.32, Math.max(this.shakeIntensity, 0.14 + impactStrength * 0.14));
        // Heavy realistic front + rear suspension compression on touchdown!
        this.pFrontSuspVel += 2.6 + impactStrength * 2.1;
        this.pRearSuspVel += 2.8 + impactStrength * 2.4;
        this.particles.spawnBurst(this.px, groundY, this.pz, this.pHeading, 0.9 + impactStrength * 0.6);
      }
    } else {
      this.py = THREE.MathUtils.damp(this.py, groundY, 22, dt);
    }

    this.pSpeed = Math.hypot(this.pVx, this.pVz);
    this.pWheelSpin += (forwardSpeed / 0.44) * dt;
    const isActivelyPedaling = accelIn > 0 && !this.pAirborne;
    this.pPedalBlend = THREE.MathUtils.damp(this.pPedalBlend, isActivelyPedaling ? 1 : 0, 7, dt);
    if (isActivelyPedaling) {
      this.pPedalPhase += Math.max(4.5, forwardSpeed * 0.58) * dt;
    }

    // Visual Spring-Damper Suspension Simulation (front fork & rear coil shock)
    this.pRoughPhase += this.pSpeed * dt * 2.6;
    const trailChatter =
      !this.pAirborne && this.pSpeed > 3
        ? (Math.sin(this.pRoughPhase) * 0.018 + Math.sin(this.pRoughPhase * 2.37) * 0.012) *
          Math.min(1, this.pSpeed / 22)
        : 0;
    const targetFront = this.pAirborne
      ? -0.045
      : 0.03 + trailChatter + (this.pBraking ? 0.065 : 0) + (this.pNitroActive ? -0.015 : 0);
    const targetRear = this.pAirborne
      ? -0.045
      : 0.035 + trailChatter * 0.9 + (this.pBraking ? -0.015 : 0) + (this.pNitroActive ? 0.032 : 0);

    const kSpring = 115;
    const cDamp = 15;
    this.pFrontSuspVel += ((targetFront - this.pFrontSusp) * kSpring - this.pFrontSuspVel * cDamp) * dt;
    this.pFrontSusp = THREE.MathUtils.clamp(this.pFrontSusp + this.pFrontSuspVel * dt, -0.05, 0.21);

    this.pRearSuspVel += ((targetRear - this.pRearSusp) * kSpring - this.pRearSuspVel * cDamp) * dt;
    this.pRearSusp = THREE.MathUtils.clamp(this.pRearSusp + this.pRearSuspVel * dt, -0.05, 0.21);

    // Emit realistic dirt dust plumes & flying gravel chips behind knobby tires
    this.particles.emitWheelTrail(
      dt,
      this.px,
      groundY,
      this.pz,
      this.pHeading,
      this.pSpeed,
      this.pSteer,
      this.pAirborne,
      this.pBraking
    );

    const targetLean = -this.pSteer * Math.min(1, this.pSpeed / 20) * 0.44;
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

    updateProDownhillBikeRig(this.playerRig, {
      x: this.px,
      y: this.py,
      z: this.pz,
      heading: this.pHeading,
      lean: this.pLean,
      pitch: this.pPitch,
      steerRad: this.pSteer * 0.48,
      wheelSpin: this.pWheelSpin,
      pedalPhase: this.pPedalPhase,
      pedalingBlend: this.pPedalBlend,
      frontComp: this.pFrontSusp,
      rearComp: this.pRearSusp,
      braking: this.pBraking,
      nitroActive: this.pNitroActive,
      heightAboveGround: Math.max(0, this.py - groundY),
    });
  }

  private stepOpponent(dt: number) {
    if (this.soloAiOpponent) {
      if (this.raceStarted && this.oppAiT < 0.985) {
        this.oppSpeed = THREE.MathUtils.damp(this.oppSpeed, 26.8, 1.8, dt);
        this.oppAiT = Math.min(0.985, this.oppAiT + (this.oppSpeed * dt) / this.trail.totalLength);
        const idx = Math.min(
          this.trail.samples.length - 1,
          Math.floor(this.oppAiT * (this.trail.samples.length - 1))
        );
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

    this.oppWheelSpin += (this.oppSpeed / 0.44) * dt;
    const oppChatter = this.oppSpeed > 4 ? Math.sin(this.oppWheelSpin * 0.7) * 0.022 : 0;

    // Emit lighter dust behind opponent when close to player
    if (this.oppSpeed > 8 && Math.hypot(this.oppX - this.px, this.oppZ - this.pz) < 75) {
      this.particles.emitWheelTrail(
        dt * 0.5,
        this.oppX,
        this.oppY,
        this.oppZ,
        this.oppHeading,
        this.oppSpeed,
        this.oppSteer,
        false,
        this.oppBraking
      );
    }

    updateProDownhillBikeRig(this.opponentRig, {
      x: this.oppX,
      y: this.oppY,
      z: this.oppZ,
      heading: this.oppHeading,
      lean: -this.oppSteer * 0.34,
      pitch: 0.08,
      steerRad: this.oppSteer * 0.42,
      wheelSpin: this.oppWheelSpin,
      pedalPhase: this.oppWheelSpin * 0.42,
      pedalingBlend: this.oppSpeed > 4 ? 0.85 : 0,
      frontComp: 0.03 + oppChatter,
      rearComp: 0.035 + oppChatter,
      braking: this.oppBraking,
      nitroActive: this.oppNitro,
      heightAboveGround: 0,
    });
  }

  private updateCamera(dt: number) {
    const fx = Math.sin(this.pHeading);
    const fz = Math.cos(this.pHeading);
    const speedRatio = Math.min(1, this.pSpeed / 36);
    const dist = 5.75 + speedRatio * 1.35 + (this.pNitroActive ? 0.6 : 0);
    const height = 2.72 + speedRatio * 0.32;

    this._camDesired.set(this.px - fx * dist, this.py + height, this.pz - fz * dist);
    if (this.shakeIntensity > 0.004) {
      this._camDesired.x += (Math.random() - 0.5) * this.shakeIntensity;
      this._camDesired.y += (Math.random() - 0.5) * this.shakeIntensity * 0.55;
      this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 8, dt);
    }

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this._camDesired.x, 9.5, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this._camDesired.y, 9.5, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this._camDesired.z, 9.5, dt);

    // Dynamic cinematic FOV widening for dramatic downhill speed sensation
    const targetFov = this.pNitroActive ? 81 : 60 + speedRatio * 14;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6.5, dt);
      this.camera.updateProjectionMatrix();
    }

    this._camLookTarget.set(this.px + fx * 11, this.py + 0.95, this.pz + fz * 11);
    this._camCurrentLook.x = THREE.MathUtils.damp(this._camCurrentLook.x, this._camLookTarget.x, 12, dt);
    this._camCurrentLook.y = THREE.MathUtils.damp(this._camCurrentLook.y, this._camLookTarget.y, 12, dt);
    this._camCurrentLook.z = THREE.MathUtils.damp(this._camCurrentLook.z, this._camLookTarget.z, 12, dt);
    this.camera.lookAt(this._camCurrentLook);

    // Subtle dynamic camera banking roll into high-speed downhill corners
    const targetRoll = -this.pSteer * speedRatio * 0.055;
    this.camRoll = THREE.MathUtils.damp(this.camRoll, targetRoll, 7, dt);
    this.camera.rotateZ(this.camRoll);

    // Update subtle high-speed peripheral wind streaks (> 62 km/h or Nitro)
    const windStrength = this.pNitroActive
      ? 1.0
      : Math.max(0, Math.min(1, (this.pSpeed - 17) / 14));
    const streaks = this.speedLinesGroup.children;
    for (let i = 0; i < streaks.length; i++) {
      const m = streaks[i];
      const mat = this.speedLineMats[i];
      if (windStrength <= 0.02) {
        mat.opacity = 0;
        continue;
      }
      m.position.z += (14 + this.pSpeed * 0.85) * dt;
      if (m.position.z > -0.5) {
        m.position.z = -6.5 - Math.random() * 2.5;
      }
      mat.opacity = windStrength * (this.pNitroActive ? 0.24 : 0.14);
      mat.color.setHex(this.pNitroActive ? 0xfef08a : 0xffffff);
    }

    // Track crisp directional shadow frustum tightly around player bike
    if (!this.isSoftwareGl) {
      this.sunLight.position.set(this.px + 42, this.py + 76, this.pz + 36);
      this.sunLight.target.position.set(this.px, this.py, this.pz);
      this.sunLight.target.updateMatrixWorld();
    }
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync =
        typeof gl.fenceSync === 'function' ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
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
    this.particles.update(dt);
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
      const gear =
        speedKmh < 20 ? 1 : speedKmh < 40 ? 2 : speedKmh < 60 ? 3 : speedKmh < 82 ? 4 : speedKmh < 105 ? 5 : 6;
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

    const disposedTextures = new Set<THREE.Texture>();
    const disposeTex = (t?: THREE.Texture | null) => {
      if (t && !disposedTextures.has(t)) {
        disposedTextures.add(t);
        t.dispose();
      }
    };

    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh || (obj as THREE.Sprite).isSprite) {
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!m) continue;
          const std = m as THREE.MeshStandardMaterial;
          disposeTex(std.map);
          disposeTex(std.bumpMap);
          disposeTex(std.roughnessMap);
          disposeTex(std.normalMap);
          disposeTex(std.alphaMap);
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
