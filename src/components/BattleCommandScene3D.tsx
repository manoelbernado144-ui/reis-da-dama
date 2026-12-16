import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BC_COLS,
  BC_HQ_MAX_HP,
  BC_ROWS,
  type BattleCommandState,
  type BattleSide,
  type BattleUnit,
  type UnitType,
  getTileTerrain,
} from '../lib/battleCommandEngine';

export interface TileHighlight {
  col: number;
  row: number;
  kind: 'deploy' | 'move' | 'attack' | 'buff' | 'strike' | 'selected';
}

interface FloatingTextItem {
  id: string;
  col: number;
  row: number;
  text: string;
  tone: 'damage' | 'kill' | 'buff' | 'hq';
  createdAt: number;
}

interface ProjectedUnitBadge {
  id: string;
  side: BattleSide;
  hp: number;
  maxHp: number;
  armor: number;
  canAct: boolean;
  x: number;
  y: number;
  visible: boolean;
}

interface ProjectedFloatingText {
  id: string;
  text: string;
  tone: 'damage' | 'kill' | 'buff' | 'hq';
  x: number;
  y: number;
  progress: number;
}

interface BattleCommandScene3DProps {
  state: BattleCommandState;
  playerSide: BattleSide;
  highlights: TileHighlight[];
  selectedUnitId: string | null;
  airstrikePreviewActive: boolean;
  onTileClick: (col: number, row: number) => void;
  onDropCardOnTile?: (col: number, row: number) => void;
}

const TILE_SIZE = 1.18;
const TILE_GAP = 0.04;
const BOARD_W = BC_COLS * TILE_SIZE;
const BOARD_H = BC_ROWS * TILE_SIZE;

function gridToWorld(col: number, row: number): { x: number; z: number } {
  const x = (col - (BC_COLS - 1) / 2) * TILE_SIZE;
  const z = (row - (BC_ROWS - 1) / 2) * TILE_SIZE;
  return { x, z };
}

function getTileSurfaceY(col: number, row: number): number {
  const t = getTileTerrain(col, row);
  if (t === 'river') return -0.16;
  if (t === 'ford') return -0.04;
  if (t === 'bridge') return 0.1;
  if (t === 'trench') return 0.02;
  return 0.02;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl =
      probeCanvas.getContext('webgl2') ||
      probeCanvas.getContext('webgl') ||
      probeCanvas.getContext('experimental-webgl');
    if (!gl) return true;
    const debugExt = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugExt
      ? String((gl as WebGLRenderingContext).getParameter(debugExt.UNMASKED_RENDERER_WEBGL) || '')
      : String((gl as WebGLRenderingContext).getParameter((gl as WebGLRenderingContext).RENDERER) || '');
    const loseExt = (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context');
    if (loseExt) loseExt.loseContext();
    return /swiftshader|llvmpipe|softpipe|mesa\s*offscreen|software/i.test(rendererStr);
  } catch {
    return false;
  }
}

function createProceduralTexture(
  kind: 'grass' | 'road' | 'water' | 'bridge' | 'sandbag' | 'table',
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  if (kind === 'grass') {
    ctx.fillStyle = '#2d3724';
    ctx.fillRect(0, 0, size, size);
    // Mud & scorched patches
    for (let i = 0; i < 420; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 2 + Math.random() * 11;
      ctx.fillStyle =
        i % 5 === 0
          ? 'rgba(56, 44, 30, 0.35)'
          : i % 3 === 0
            ? 'rgba(66, 82, 46, 0.32)'
            : 'rgba(26, 33, 21, 0.42)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Fine grass blades / grit
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(92,108,64,0.28)' : 'rgba(22,25,18,0.35)';
      ctx.fillRect(Math.random() * size, Math.random() * size, 2, 4);
    }
  } else if (kind === 'road') {
    ctx.fillStyle = '#4f4030';
    ctx.fillRect(0, 0, size, size);
    // Tank tread ruts
    ctx.fillStyle = 'rgba(34, 26, 18, 0.48)';
    ctx.fillRect(size * 0.18, 0, size * 0.16, size);
    ctx.fillRect(size * 0.66, 0, size * 0.16, size);
    // Gravel & mud variation
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(116,96,72,0.28)' : 'rgba(38,30,22,0.32)';
      ctx.fillRect(Math.random() * size, Math.random() * size, 3, 3);
    }
    // Horizontal tread marks
    ctx.fillStyle = 'rgba(22, 16, 11, 0.35)';
    for (let y = 0; y < size; y += 14) {
      ctx.fillRect(size * 0.18, y, size * 0.16, 4);
      ctx.fillRect(size * 0.66, y, size * 0.16, 4);
    }
  } else if (kind === 'water') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#0f293c');
    grad.addColorStop(0.5, '#153b52');
    grad.addColorStop(1, '#0c2233');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 90; i++) {
      const y = (i / 90) * size;
      ctx.strokeStyle = i % 4 === 0 ? 'rgba(130, 198, 232, 0.22)' : 'rgba(18, 52, 74, 0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(size * 0.33, y + 6, size * 0.66, y - 6, size, y);
      ctx.stroke();
    }
  } else if (kind === 'bridge') {
    ctx.fillStyle = '#484c52';
    ctx.fillRect(0, 0, size, size);
    // Deck planks / armored plates
    ctx.strokeStyle = 'rgba(20, 23, 28, 0.65)';
    ctx.lineWidth = 3;
    for (let y = 0; y < size; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    // Rivets & metallic wear
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(145,152,162,0.18)' : 'rgba(24,26,30,0.28)';
      ctx.fillRect(Math.random() * size, Math.random() * size, 3, 3);
    }
    // Yellow-black military edge strips
    ctx.fillStyle = '#c89b2b';
    ctx.fillRect(6, 0, 8, size);
    ctx.fillRect(size - 14, 0, 8, size);
    ctx.fillStyle = '#1b1d22';
    for (let y = 0; y < size; y += 28) {
      ctx.fillRect(6, y, 8, 12);
      ctx.fillRect(size - 14, y, 8, 12);
    }
  } else if (kind === 'sandbag') {
    ctx.fillStyle = '#9c8662';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(54, 44, 28, 0.32)';
    ctx.lineWidth = 1;
    for (let i = 0; i < size; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  } else {
    // Dark brushed military command table
    ctx.fillStyle = '#14171d';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.18)';
      ctx.fillRect(0, Math.random() * size, size, 1.5);
    }
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(8, 8, size - 16, size - 16);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function buildHeadquartersMesh(
  side: BattleSide,
  sandbagMat: THREE.MeshStandardMaterial,
): { group: THREE.Group; radar: THREE.Object3D; beaconMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const isBlue = side === 'blue';
  const factionHex = isBlue ? 0x2563eb : 0xdc2626;
  const glowHex = isBlue ? 0x60a5fa : 0xf87171;

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x3b4048,
    roughness: 0.82,
    metalness: 0.15,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x20252d,
    roughness: 0.45,
    metalness: 0.72,
  });
  const factionMat = new THREE.MeshStandardMaterial({
    color: factionHex,
    roughness: 0.35,
    metalness: 0.55,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: glowHex,
    emissive: glowHex,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });

  // Heavy foundation plinth spanning 2 tiles wide
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.16, 0.98), darkSteelMat);
  base.position.y = 0.08;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Main armored bunker block
  const bunker = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 0.72), concreteMat);
  bunker.position.y = 0.4;
  bunker.castShadow = true;
  bunker.receiveShadow = true;
  group.add(bunker);

  // Sloped blast roof slab
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.1, 0.78), darkSteelMat);
  roof.position.y = 0.67;
  roof.castShadow = true;
  group.add(roof);

  // Faction armored command stripe & illuminated visor slit
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.09, 0.75), factionMat);
  stripe.position.y = 0.56;
  group.add(stripe);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.76), beaconMat);
  visor.position.y = 0.41;
  group.add(visor);

  // Left armored turret cupola
  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.18, 12), darkSteelMat);
  cupola.position.set(-0.48, 0.81, 0);
  cupola.castShadow = true;
  group.add(cupola);

  // Rotating radar tower on right roof
  const radarPivot = new THREE.Group();
  radarPivot.position.set(0.46, 0.72, 0);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.28, 8), darkSteelMat);
  mast.position.y = 0.14;
  radarPivot.add(mast);

  const dish = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.06, 0.08, 12, 1, false),
    factionMat,
  );
  dish.position.set(0, 0.3, 0.05);
  dish.rotation.x = Math.PI * 0.38;
  radarPivot.add(dish);

  const beaconOrb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), beaconMat);
  beaconOrb.position.set(0, 0.44, 0);
  radarPivot.add(beaconOrb);
  group.add(radarPivot);

  // Sandbag perimeter corners
  const bagGeo = new THREE.CapsuleGeometry(0.075, 0.22, 4, 8);
  const bagOffsets = [
    [-0.86, 0.2, 0.3],
    [0.86, 0.2, 0.3],
    [-0.86, 0.2, -0.3],
    [0.86, 0.2, -0.3],
  ];
  for (const [bx, by, bz] of bagOffsets) {
    const bag = new THREE.Mesh(bagGeo, sandbagMat);
    bag.rotation.z = Math.PI / 2;
    bag.position.set(bx, by, bz);
    bag.castShadow = true;
    group.add(bag);
  }

  return { group, radar: radarPivot, beaconMat };
}

function buildUnitMiniature(
  type: UnitType,
  side: BattleSide,
  sandbagMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const root = new THREE.Group();
  const isBlue = side === 'blue';
  const primaryHex = isBlue ? 0x2563eb : 0xc8232c;
  const accentHex = isBlue ? 0x60a5fa : 0xf87171;
  const uniformHex = isBlue ? 0x29486b : 0x612a29;
  const armorHex = isBlue ? 0x334c66 : 0x5d3531;

  const baseMetalMat = new THREE.MeshStandardMaterial({
    color: 0x242830,
    metalness: 0.82,
    roughness: 0.32,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: primaryHex,
    emissiveIntensity: 0.75,
    metalness: 0.55,
    roughness: 0.28,
  });
  const uniformMat = new THREE.MeshStandardMaterial({
    color: uniformHex,
    roughness: 0.78,
    metalness: 0.12,
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: armorHex,
    roughness: 0.42,
    metalness: 0.58,
  });
  const gunMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e23,
    roughness: 0.35,
    metalness: 0.84,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: isBlue ? 0x1e3a5f : 0x5c1f1f,
    roughness: 0.5,
    metalness: 0.38,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xd9b392,
    roughness: 0.72,
    metalness: 0.04,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    metalness: 0.85,
    roughness: 0.25,
  });

  // Circular brushed-metal miniature plinth grounded at y = 0
  const baseRadius = type === 'tank' ? 0.47 : 0.41;
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(baseRadius * 0.94, baseRadius, 0.085, 24),
    baseMetalMat,
  );
  plinth.position.y = 0.0425;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  // Illuminated faction base ring
  const teamRing = new THREE.Mesh(
    new THREE.TorusGeometry(baseRadius * 0.92, 0.022, 8, 28),
    ringMat,
  );
  teamRing.rotation.x = Math.PI / 2;
  teamRing.position.y = 0.075;
  root.add(teamRing);

  // Optional armor shield halo (toggled visible when unit.armor > 0)
  const shieldRing = new THREE.Mesh(
    new THREE.TorusGeometry(baseRadius * 1.05, 0.024, 8, 24),
    new THREE.MeshStandardMaterial({
      color: 0x84cc16,
      emissive: 0x65a30d,
      emissiveIntensity: 1.1,
      roughness: 0.25,
    }),
  );
  shieldRing.rotation.x = Math.PI / 2;
  shieldRing.position.y = 0.13;
  shieldRing.visible = false;
  root.add(shieldRing);
  root.userData.shieldRing = shieldRing;

  const modelPivot = new THREE.Group();
  modelPivot.position.y = 0.085;
  root.add(modelPivot);
  root.userData.modelPivot = modelPivot;

  if (type === 'infantry') {
    // 3-soldier tactical rifle squad in wedge formation
    const positions = [
      [0, 0.13],
      [-0.17, -0.11],
      [0.17, -0.11],
    ];
    for (const [sx, sz] of positions) {
      const soldier = new THREE.Group();
      soldier.position.set(sx, 0, sz);

      const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.18, 8), gunMetalMat);
      legs.position.y = 0.09;
      legs.castShadow = true;
      soldier.add(legs);

      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.18, 0.09), uniformMat);
      torso.position.y = 0.26;
      torso.castShadow = true;
      soldier.add(torso);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), skinMat);
      head.position.y = 0.39;
      soldier.add(head);

      const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.062, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
        helmetMat,
      );
      helmet.position.y = 0.4;
      helmet.castShadow = true;
      soldier.add(helmet);

      const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.032, 0.26), gunMetalMat);
      rifle.position.set(0.075, 0.27, 0.1);
      rifle.castShadow = true;
      soldier.add(rifle);

      modelPivot.add(soldier);
    }
  } else if (type === 'sniper') {
    // Sandbag nest + crouched camouflaged marksman with long scoped rifle
    const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.24, 4, 8), sandbagMat);
    bag.rotation.z = Math.PI / 2;
    bag.position.set(0, 0.065, 0.16);
    bag.castShadow = true;
    modelPivot.add(bag);

    const cloakMat = new THREE.MeshStandardMaterial({
      color: isBlue ? 0x264b42 : 0x52312a,
      roughness: 0.9,
      metalness: 0.05,
    });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.22), cloakMat);
    body.position.set(0, 0.12, -0.06);
    body.castShadow = true;
    modelPivot.add(body);

    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.18, 8), cloakMat);
    hood.position.set(0, 0.28, -0.04);
    hood.castShadow = true;
    modelPivot.add(hood);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.58, 8), gunMetalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0.04, 0.2, 0.18);
    barrel.castShadow = true;
    modelPivot.add(barrel);

    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 8), goldMat);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0.04, 0.245, 0.12);
    modelPivot.add(scope);

    // Subtle optic glint
    const glint = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 8, 8),
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x10b981,
        emissiveIntensity: 1.8,
      }),
    );
    glint.position.set(0.04, 0.245, 0.21);
    modelPivot.add(glint);
  } else if (type === 'tank') {
    // Tracked Armored Heavy Tank with independently rotating turret
    const trackGeo = new THREE.BoxGeometry(0.14, 0.16, 0.68);
    const leftTrack = new THREE.Mesh(trackGeo, gunMetalMat);
    leftTrack.position.set(-0.24, 0.09, 0);
    leftTrack.castShadow = true;
    modelPivot.add(leftTrack);

    const rightTrack = new THREE.Mesh(trackGeo, gunMetalMat);
    rightTrack.position.set(0.24, 0.09, 0);
    rightTrack.castShadow = true;
    modelPivot.add(rightTrack);

    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.17, 0.62), armorMat);
    hull.position.set(0, 0.15, 0);
    hull.castShadow = true;
    hull.receiveShadow = true;
    modelPivot.add(hull);

    // Sloped front glacis armor
    const glacis = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.18), armorMat);
    glacis.position.set(0, 0.13, 0.31);
    glacis.rotation.x = Math.PI * 0.18;
    modelPivot.add(glacis);

    // Rotating Turret Group
    const turret = new THREE.Group();
    turret.position.set(0, 0.24, -0.02);

    const turretBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.36), armorMat);
    turretBody.position.y = 0.08;
    turretBody.castShadow = true;
    turret.add(turretBody);

    const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.06, 10), gunMetalMat);
    cupola.position.set(-0.06, 0.18, -0.04);
    turret.add(cupola);

    const factionStrip = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.035, 0.14), ringMat);
    factionStrip.position.set(0, 0.12, -0.1);
    turret.add(factionStrip);

    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.038, 0.56, 10), gunMetalMat);
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(0, 0.09, 0.38);
    cannon.castShadow = true;
    turret.add(cannon);

    const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.07, 0.09), goldMat);
    muzzleBrake.position.set(0, 0.09, 0.65);
    turret.add(muzzleBrake);

    modelPivot.add(turret);
    root.userData.turret = turret;
  } else {
    // Field Artillery Cannon (wheeled carriage, split trails, gun shield, elevating barrel, ammo crate)
    const wheelGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.06, 14);
    wheelGeo.rotateZ(Math.PI / 2);

    const leftWheel = new THREE.Mesh(wheelGeo, gunMetalMat);
    leftWheel.position.set(-0.22, 0.14, 0.04);
    leftWheel.castShadow = true;
    modelPivot.add(leftWheel);

    const rightWheel = new THREE.Mesh(wheelGeo, gunMetalMat);
    rightWheel.position.set(0.22, 0.14, 0.04);
    rightWheel.castShadow = true;
    modelPivot.add(rightWheel);

    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.46, 8), gunMetalMat);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 0.14, 0.04);
    modelPivot.add(axle);

    // Split stabilizer trail legs
    for (const dir of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.36), armorMat);
      leg.position.set(dir * 0.12, 0.07, -0.14);
      leg.rotation.y = dir * 0.28;
      leg.rotation.x = 0.22;
      leg.castShadow = true;
      modelPivot.add(leg);
    }

    // Armored gun shield
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.04), armorMat);
    shield.position.set(0, 0.24, 0.12);
    shield.rotation.x = -0.22;
    shield.castShadow = true;
    modelPivot.add(shield);

    // Elevating breech & long artillery barrel
    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.22, 0.05);
    const breech = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.22), gunMetalMat);
    barrelGroup.add(breech);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.044, 0.56, 10), gunMetalMat);
    barrel.rotation.x = Math.PI / 2 - 0.36;
    barrel.position.set(0, 0.11, 0.26);
    barrel.castShadow = true;
    barrelGroup.add(barrel);

    modelPivot.add(barrelGroup);
    root.userData.turret = barrelGroup;

    // Olive ammunition crate
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.1), sandbagMat);
    crate.position.set(-0.22, 0.05, -0.2);
    crate.castShadow = true;
    modelPivot.add(crate);
  }

  return root;
}

interface ActiveVfx {
  mesh: THREE.Object3D;
  age: number;
  maxAge: number;
  update: (dt: number, t: number) => void;
  dispose: () => void;
}

export const BattleCommandScene3D: React.FC<BattleCommandScene3DProps> = ({
  state,
  playerSide,
  highlights,
  selectedUnitId,
  airstrikePreviewActive,
  onTileClick,
  onDropCardOnTile,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef(state);
  const playerSideRef = useRef(playerSide);
  const highlightsRef = useRef(highlights);
  const selectedUnitIdRef = useRef(selectedUnitId);
  const airstrikePreviewRef = useRef(airstrikePreviewActive);
  const onTileClickRef = useRef(onTileClick);
  const onDropCardRef = useRef(onDropCardOnTile);

  const [unitBadges, setUnitBadges] = useState<ProjectedUnitBadge[]>([]);
  const [hqPositions, setHqPositions] = useState<{
    blue: { x: number; y: number };
    red: { x: number; y: number };
  }>({ blue: { x: -999, y: -999 }, red: { x: -999, y: -999 } });
  const [floatingTexts, setFloatingTexts] = useState<ProjectedFloatingText[]>([]);
  const [webglLost, setWebglLost] = useState(false);

  const floatingQueueRef = useRef<FloatingTextItem[]>([]);
  const lastProcessedSeqRef = useRef<number>(state.seq);

  stateRef.current = state;
  playerSideRef.current = playerSide;
  highlightsRef.current = highlights;
  selectedUnitIdRef.current = selectedUnitId;
  airstrikePreviewRef.current = airstrikePreviewActive;
  onTileClickRef.current = onTileClick;
  onDropCardRef.current = onDropCardOnTile;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(320, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0d12);
    scene.fog = new THREE.FogExp2(0x0a0d12, 0.026);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.5, 90);
    const updateCameraPlacement = () => {
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(320, container.clientHeight);
      const aspect = w / h;
      const isPortrait = aspect < 0.92;
      const dirSign = playerSideRef.current === 'red' ? -1 : 1;
      const distZ = isPortrait ? 13.8 : 11.4;
      const heightY = isPortrait ? 13.6 : 11.1;
      camera.position.set(0, heightY, dirSign * distZ);
      camera.lookAt(0, -0.15, dirSign * 0.35);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    };
    updateCameraPlacement();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Mandatory IBL environment for brushed steel, tank armor, and metallic unit rings
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const grassTex = createProceduralTexture('grass', maxAniso);
    const roadTex = createProceduralTexture('road', maxAniso);
    const waterTex = createProceduralTexture('water', maxAniso);
    const bridgeTex = createProceduralTexture('bridge', maxAniso);
    const sandbagTex = createProceduralTexture('sandbag', maxAniso);
    const tableTex = createProceduralTexture('table', maxAniso);

    // Dramatic military command-room lighting
    const hemiLight = new THREE.HemisphereLight(0x88b0dc, 0x221b14, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe1b8, 2.25);
    keyLight.position.set(6.5, 14, 5.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 32;
    keyLight.shadow.camera.left = -8;
    keyLight.shadow.camera.right = 8;
    keyLight.shadow.camera.top = 9;
    keyLight.shadow.camera.bottom = -9;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x4b74a8, 0.95);
    rimLight.position.set(-7, 7, -6);
    scene.add(rimLight);

    const blueHqLight = new THREE.PointLight(0x3b82f6, 1.8, 6.5, 2);
    blueHqLight.position.set(0, 1.5, gridToWorld(2.5, 7).z);
    scene.add(blueHqLight);

    const redHqLight = new THREE.PointLight(0xef4444, 1.8, 6.5, 2);
    redHqLight.position.set(0, 1.5, gridToWorld(2.5, 0).z);
    scene.add(redHqLight);

    const battleFireLight = new THREE.PointLight(0xff7d30, 1.2, 9, 2);
    battleFireLight.position.set(-2.6, 1.8, 0.2);
    scene.add(battleFireLight);

    // Dark tactical Command Table underneath the 6x8 battlefield
    const tableGroup = new THREE.Group();
    const tableMat = new THREE.MeshStandardMaterial({
      map: tableTex,
      roughness: 0.62,
      metalness: 0.42,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc59d38,
      roughness: 0.34,
      metalness: 0.85,
    });
    const darkFrameMat = new THREE.MeshStandardMaterial({
      color: 0x171a20,
      roughness: 0.5,
      metalness: 0.68,
    });

    const tableSurface = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD_W + 4.4, 0.5, BOARD_H + 3.6),
      tableMat,
    );
    tableSurface.position.y = -0.52;
    tableSurface.receiveShadow = true;
    tableGroup.add(tableSurface);

    // Raised metallic tactical map frame around board perimeter
    const rimThickness = 0.24;
    const northRim = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD_W + rimThickness * 2, 0.26, rimThickness),
      darkFrameMat,
    );
    northRim.position.set(0, -0.07, -(BOARD_H / 2 + rimThickness / 2));
    tableGroup.add(northRim);

    const southRim = northRim.clone();
    southRim.position.z = BOARD_H / 2 + rimThickness / 2;
    tableGroup.add(southRim);

    const westRim = new THREE.Mesh(
      new THREE.BoxGeometry(rimThickness, 0.26, BOARD_H),
      darkFrameMat,
    );
    westRim.position.set(-(BOARD_W / 2 + rimThickness / 2), -0.07, 0);
    tableGroup.add(westRim);

    const eastRim = westRim.clone();
    eastRim.position.x = BOARD_W / 2 + rimThickness / 2;
    tableGroup.add(eastRim);

    // Brass corner plates on command table frame
    const cornerGeo = new THREE.BoxGeometry(0.42, 0.3, 0.42);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const corner = new THREE.Mesh(cornerGeo, brassMat);
        corner.position.set(
          sx * (BOARD_W / 2 + rimThickness * 0.55),
          -0.06,
          sz * (BOARD_H / 2 + rimThickness * 0.55),
        );
        tableGroup.add(corner);
      }
    }
    scene.add(tableGroup);

    // Shared Terrain Materials
    const grassMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.92,
      metalness: 0.04,
    });
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.88,
      metalness: 0.06,
    });
    const waterMat = new THREE.MeshStandardMaterial({
      map: waterTex,
      roughness: 0.22,
      metalness: 0.32,
      color: 0x2c6e8f,
    });
    const bridgeMat = new THREE.MeshStandardMaterial({
      map: bridgeTex,
      roughness: 0.62,
      metalness: 0.36,
    });
    const fordMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      color: 0x73634e,
      roughness: 0.85,
      metalness: 0.08,
    });
    const sandbagMat = new THREE.MeshStandardMaterial({
      map: sandbagTex,
      roughness: 0.94,
      metalness: 0.02,
    });
    const hqPadBlueMat = new THREE.MeshStandardMaterial({
      color: 0x1a2a3f,
      roughness: 0.65,
      metalness: 0.45,
    });
    const hqPadRedMat = new THREE.MeshStandardMaterial({
      color: 0x3b1b1d,
      roughness: 0.65,
      metalness: 0.45,
    });

    // Build 6x8 Sculpted Battlefield Grid + Raycast Proxies + Tactical Highlight Frames
    const tileProxies: THREE.Mesh[] = [];
    const highlightOverlays = new Map<string, THREE.Mesh>();
    const hoverMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(TILE_SIZE - 0.08, TILE_SIZE - 0.08),
      new THREE.MeshBasicMaterial({
        color: 0xfde68a,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      }),
    );
    hoverMesh.rotation.x = -Math.PI / 2;
    hoverMesh.visible = false;
    scene.add(hoverMesh);

    const tileGeoStandard = new THREE.BoxGeometry(TILE_SIZE - TILE_GAP, 0.26, TILE_SIZE - TILE_GAP);
    const tileGeoBridge = new THREE.BoxGeometry(TILE_SIZE - 0.01, 0.16, TILE_SIZE - 0.01);
    const tileGeoWater = new THREE.BoxGeometry(TILE_SIZE, 0.12, TILE_SIZE);
    const proxyGeo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    const hlGeo = new THREE.PlaneGeometry(TILE_SIZE - 0.1, TILE_SIZE - 0.1);
    const bagGeo = new THREE.CapsuleGeometry(0.065, 0.22, 4, 8);
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x343a44,
      metalness: 0.78,
      roughness: 0.36,
    });

    for (let r = 0; r < BC_ROWS; r++) {
      for (let c = 0; c < BC_COLS; c++) {
        const terrain = getTileTerrain(c, r);
        const { x, z } = gridToWorld(c, r);
        const surfaceY = getTileSurfaceY(c, r);

        if (terrain === 'river') {
          const water = new THREE.Mesh(tileGeoWater, waterMat);
          water.position.set(x, -0.22, z);
          water.receiveShadow = true;
          scene.add(water);
        } else if (terrain === 'bridge') {
          // Underlying water beneath bridge
          const water = new THREE.Mesh(tileGeoWater, waterMat);
          water.position.set(x, -0.22, z);
          scene.add(water);

          const deck = new THREE.Mesh(tileGeoBridge, bridgeMat);
          deck.position.set(x, 0.02, z);
          deck.castShadow = true;
          deck.receiveShadow = true;
          scene.add(deck);

          // Steel side guardrails on outer bridge edges (col 2 left, col 3 right)
          if (c === 2 || c === 3) {
            const sideOffset = c === 2 ? -(TILE_SIZE / 2 - 0.04) : TILE_SIZE / 2 - 0.04;
            const girder = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, TILE_SIZE), railMat);
            girder.position.set(x + sideOffset, 0.17, z);
            girder.castShadow = true;
            scene.add(girder);
          }
        } else if (terrain === 'ford') {
          const water = new THREE.Mesh(tileGeoWater, waterMat);
          water.position.set(x, -0.22, z);
          scene.add(water);

          const fordSlab = new THREE.Mesh(
            new THREE.BoxGeometry(TILE_SIZE - 0.06, 0.14, TILE_SIZE - 0.06),
            fordMat,
          );
          fordSlab.position.set(x, -0.11, z);
          fordSlab.receiveShadow = true;
          scene.add(fordSlab);

          // Wooden crossing beams on shallow ford
          for (const offsetZ of [-0.3, 0, 0.3]) {
            const plank = new THREE.Mesh(
              new THREE.BoxGeometry(TILE_SIZE - 0.24, 0.04, 0.12),
              roadMat,
            );
            plank.position.set(x, -0.03, z + offsetZ);
            scene.add(plank);
          }
        } else {
          const mat =
            terrain === 'road'
              ? roadMat
              : terrain === 'hq_blue'
                ? hqPadBlueMat
                : terrain === 'hq_red'
                  ? hqPadRedMat
                  : grassMat;
          const tileMesh = new THREE.Mesh(tileGeoStandard, mat);
          tileMesh.position.set(x, -0.11, z);
          tileMesh.receiveShadow = true;
          scene.add(tileMesh);

          // Sandbag fortification details on Trench tiles
          if (terrain === 'trench') {
            const frontDir = r < 4 ? 1 : -1;
            for (const bx of [-0.26, 0, 0.26]) {
              const bag = new THREE.Mesh(bagGeo, sandbagMat);
              bag.rotation.z = Math.PI / 2;
              bag.position.set(x + bx, 0.075, z + frontDir * 0.36);
              bag.castShadow = true;
              scene.add(bag);
            }
            const topBag = new THREE.Mesh(bagGeo, sandbagMat);
            topBag.rotation.z = Math.PI / 2;
            topBag.position.set(x, 0.145, z + frontDir * 0.36);
            topBag.castShadow = true;
            scene.add(topBag);
          }
        }

        // Invisible clickable tile proxy
        const proxy = new THREE.Mesh(proxyGeo, proxyMat);
        proxy.rotation.x = -Math.PI / 2;
        proxy.position.set(x, Math.max(0.05, surfaceY + 0.04), z);
        proxy.userData = { col: c, row: r };
        scene.add(proxy);
        tileProxies.push(proxy);

        // Tactical Highlight Plane (updated per state)
        const hlMat = new THREE.MeshBasicMaterial({
          color: 0x22c55e,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        });
        const hlMesh = new THREE.Mesh(hlGeo, hlMat);
        hlMesh.rotation.x = -Math.PI / 2;
        hlMesh.position.set(x, Math.max(0.04, surfaceY + 0.03), z);
        hlMesh.visible = false;
        scene.add(hlMesh);
        highlightOverlays.set(`${c},${r}`, hlMesh);
      }
    }

    // Build Blue & Red Headquarters Fortresses
    const blueHq = buildHeadquartersMesh('blue', sandbagMat);
    const blueHqPos = gridToWorld(2.5, 7);
    blueHq.group.position.set(blueHqPos.x, 0.02, blueHqPos.z);
    scene.add(blueHq.group);

    const redHq = buildHeadquartersMesh('red', sandbagMat);
    const redHqPos = gridToWorld(2.5, 0);
    redHq.group.position.set(redHqPos.x, 0.02, redHqPos.z);
    redHq.group.rotation.y = Math.PI;
    scene.add(redHq.group);

    // Subtle rising battlefield smoke & glowing embers
    const sparkCount = isSoftwareGl ? 36 : 90;
    const sparkPositions = new Float32Array(sparkCount * 3);
    const sparkSpeeds = new Float32Array(sparkCount);
    for (let i = 0; i < sparkCount; i++) {
      sparkPositions[i * 3] = (Math.random() - 0.5) * (BOARD_W + 2.2);
      sparkPositions[i * 3 + 1] = Math.random() * 4.2;
      sparkPositions[i * 3 + 2] = (Math.random() - 0.5) * (BOARD_H + 1.8);
      sparkSpeeds[i] = 0.25 + Math.random() * 0.55;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xffa43b,
      size: 0.09,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparks = new THREE.Points(sparkGeo, sparkMat);
    scene.add(sparks);

    // Subtle smoke clouds drifting over river/battlefield
    const smokeMeshes: Array<{ mesh: THREE.Mesh; speed: number; baseX: number; baseZ: number }> = [];
    const smokeGeo = new THREE.SphereGeometry(0.48, 8, 8);
    for (let i = 0; i < (isSoftwareGl ? 5 : 10); i++) {
      const sMat = new THREE.MeshBasicMaterial({
        color: 0x3b424d,
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
      });
      const sm = new THREE.Mesh(smokeGeo, sMat);
      const bx = (Math.random() - 0.5) * (BOARD_W + 1);
      const bz = (Math.random() - 0.5) * (BOARD_H - 1);
      sm.position.set(bx, 0.5 + Math.random() * 1.4, bz);
      sm.scale.set(1.3, 0.55, 1.3);
      scene.add(sm);
      smokeMeshes.push({ mesh: sm, speed: 0.12 + Math.random() * 0.14, baseX: bx, baseZ: bz });
    }

    // Dynamic Unit Meshes & Active Combat VFX Registry
    interface TrackedUnitMesh {
      group: THREE.Group;
      unit: BattleUnit;
      targetPos: THREE.Vector3;
      targetFacing: number;
    }
    const unitMeshes = new Map<string, TrackedUnitMesh>();
    const activeVfx: ActiveVfx[] = [];

    const spawnExplosion = (col: number, row: number, scale = 1.0) => {
      const { x, z } = gridToWorld(col, row);
      const y = getTileSurfaceY(col, row) + 0.35;

      const expGroup = new THREE.Group();
      expGroup.position.set(x, y, z);

      const coreGeo = new THREE.SphereGeometry(0.28 * scale, 12, 12);
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xff8c24,
        transparent: true,
        opacity: 0.95,
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      expGroup.add(core);

      const ringGeo = new THREE.RingGeometry(0.18 * scale, 0.34 * scale, 20);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.2;
      expGroup.add(ring);

      scene.add(expGroup);
      activeVfx.push({
        mesh: expGroup,
        age: 0,
        maxAge: 0.58,
        update: (_dt, t) => {
          const s = 1 + t * 2.2;
          core.scale.setScalar(s);
          coreMat.opacity = Math.max(0, 1 - t * 1.25);
          ring.scale.setScalar(1 + t * 3.4);
          ringMat.opacity = Math.max(0, 0.9 - t);
        },
        dispose: () => {
          scene.remove(expGroup);
          coreGeo.dispose();
          coreMat.dispose();
          ringGeo.dispose();
          ringMat.dispose();
        },
      });
    };

    const spawnTracer = (
      fromCol: number,
      fromRow: number,
      toCol: number,
      toRow: number,
      colorHex: number,
      arcHeight = 0.2,
    ) => {
      const p1 = gridToWorld(fromCol, fromRow);
      const p2 = gridToWorld(toCol, toRow);
      const start = new THREE.Vector3(p1.x, getTileSurfaceY(fromCol, fromRow) + 0.42, p1.z);
      const end = new THREE.Vector3(p2.x, getTileSurfaceY(toCol, toRow) + 0.35, p2.z);

      const boltGeo = new THREE.SphereGeometry(0.085, 8, 8);
      const boltMat = new THREE.MeshBasicMaterial({ color: colorHex });
      const bolt = new THREE.Mesh(boltGeo, boltMat);
      bolt.position.copy(start);
      scene.add(bolt);

      // Luminous tracer line
      const lineGeo = new THREE.BufferGeometry().setFromPoints([start, end]);
      const lineMat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.88,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      scene.add(line);

      activeVfx.push({
        mesh: bolt,
        age: 0,
        maxAge: 0.34,
        update: (_dt, t) => {
          bolt.position.lerpVectors(start, end, Math.min(1, t * 1.35));
          bolt.position.y += Math.sin(Math.min(1, t * 1.35) * Math.PI) * arcHeight;
          lineMat.opacity = Math.max(0, 0.88 * (1 - t));
        },
        dispose: () => {
          scene.remove(bolt);
          scene.remove(line);
          boltGeo.dispose();
          boltMat.dispose();
          lineGeo.dispose();
          lineMat.dispose();
        },
      });
    };

    const spawnAirstrikeFlyby = (toCol: number, toRow: number) => {
      const target = gridToWorld(toCol, toRow);
      const jetGroup = new THREE.Group();
      const jetMat = new THREE.MeshStandardMaterial({
        color: 0x262b34,
        metalness: 0.7,
        roughness: 0.35,
      });
      const fuselage = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.05, 6), jetMat);
      fuselage.rotation.x = Math.PI / 2;
      jetGroup.add(fuselage);
      const wings = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.04, 0.34), jetMat);
      wings.position.z = -0.05;
      jetGroup.add(wings);

      const startPos = new THREE.Vector3(target.x - 5.5, 4.2, target.z - 4.5);
      const endPos = new THREE.Vector3(target.x + 5.5, 3.6, target.z + 4.5);
      jetGroup.position.copy(startPos);
      jetGroup.lookAt(endPos);
      scene.add(jetGroup);

      let detonated = false;
      activeVfx.push({
        mesh: jetGroup,
        age: 0,
        maxAge: 0.72,
        update: (_dt, t) => {
          jetGroup.position.lerpVectors(startPos, endPos, t);
          if (!detonated && t >= 0.42) {
            detonated = true;
            spawnExplosion(toCol, toRow, 1.65);
            if (toCol + 1 < BC_COLS) spawnExplosion(toCol + 1, toRow, 0.95);
            if (toCol - 1 >= 0) spawnExplosion(toCol - 1, toRow, 0.95);
            if (toRow + 1 < BC_ROWS) spawnExplosion(toCol, toRow + 1, 0.95);
            if (toRow - 1 >= 0) spawnExplosion(toCol, toRow - 1, 0.95);
          }
        },
        dispose: () => {
          scene.remove(jetGroup);
          fuselage.geometry.dispose();
          wings.geometry.dispose();
          jetMat.dispose();
        },
      });
    };

    const spawnBuffPulse = (col: number, row: number, colorHex: number) => {
      const { x, z } = gridToWorld(col, row);
      const y = getTileSurfaceY(col, row) + 0.12;
      const ringGeo = new THREE.TorusGeometry(0.48, 0.035, 8, 24);
      const ringMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.95,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, y, z);
      scene.add(ring);

      activeVfx.push({
        mesh: ring,
        age: 0,
        maxAge: 0.65,
        update: (_dt, t) => {
          ring.position.y = y + t * 0.95;
          ring.scale.setScalar(1 + t * 0.45);
          ringMat.opacity = Math.max(0, 1 - t);
        },
        dispose: () => {
          scene.remove(ring);
          ringGeo.dispose();
          ringMat.dispose();
        },
      });
    };

    // Sync React battle state -> 3D miniatures + trigger action VFX
    const syncSceneEntities = () => {
      const curState = stateRef.current;
      const aliveIds = new Set<string>();

      for (const u of curState.units) {
        aliveIds.add(u.id);
        const { x, z } = gridToWorld(u.col, u.row);
        const y = getTileSurfaceY(u.col, u.row);

        let entry = unitMeshes.get(u.id);
        if (!entry) {
          const group = buildUnitMiniature(u.type, u.side, sandbagMat);
          group.position.set(x, y + 0.35, z); // subtle drop-in on spawn
          group.rotation.y = u.facing;
          scene.add(group);
          entry = {
            group,
            unit: u,
            targetPos: new THREE.Vector3(x, y, z),
            targetFacing: u.facing,
          };
          unitMeshes.set(u.id, entry);
        } else {
          entry.unit = u;
          entry.targetPos.set(x, y, z);
          entry.targetFacing = u.facing;
        }

        const shieldRing = entry.group.userData.shieldRing as THREE.Object3D | undefined;
        if (shieldRing) {
          shieldRing.visible = u.armor > 0;
        }
      }

      // Remove eliminated units cleanly
      for (const [id, entry] of unitMeshes.entries()) {
        if (!aliveIds.has(id)) {
          scene.remove(entry.group);
          entry.group.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const m = obj as THREE.Mesh;
              m.geometry.dispose();
              if (Array.isArray(m.material)) {
                m.material.forEach((mat) => {
                  if (mat !== sandbagMat) mat.dispose();
                });
              } else if (m.material && m.material !== sandbagMat) {
                m.material.dispose();
              }
            }
          });
          unitMeshes.delete(id);
        }
      }

      // Process new action VFX once per seq
      if (curState.lastAction && curState.lastAction.seq > lastProcessedSeqRef.current) {
        lastProcessedSeqRef.current = curState.lastAction.seq;
        const act = curState.lastAction;

        if (
          act.type === 'attack' &&
          act.fromCol !== undefined &&
          act.fromRow !== undefined &&
          act.toCol !== undefined &&
          act.toRow !== undefined
        ) {
          const tracerColor =
            act.unitType === 'tank'
              ? 0xffb020
              : act.unitType === 'artillery'
                ? 0xff6b2c
                : act.unitType === 'sniper'
                  ? 0x34d399
                  : 0xfef08a;
          const arc = act.unitType === 'artillery' ? 1.55 : act.unitType === 'tank' ? 0.35 : 0.12;
          spawnTracer(act.fromCol, act.fromRow, act.toCol, act.toRow, tracerColor, arc);
          spawnExplosion(
            act.toCol,
            act.toRow,
            act.unitType === 'tank' || act.unitType === 'artillery' ? 1.25 : 0.72,
          );
        } else if (
          act.type === 'airstrike' &&
          act.toCol !== undefined &&
          act.toRow !== undefined
        ) {
          spawnAirstrikeFlyby(act.toCol, act.toRow);
        } else if (
          act.type === 'rapid_advance' &&
          act.toCol !== undefined &&
          act.toRow !== undefined
        ) {
          spawnBuffPulse(act.toCol, act.toRow, 0x38bdf8);
        } else if (
          act.type === 'trench_cover' &&
          act.toCol !== undefined &&
          act.toRow !== undefined
        ) {
          spawnBuffPulse(act.toCol, act.toRow, 0x84cc16);
        }

        const nowMs = performance.now();
        for (const dmg of act.damages) {
          floatingQueueRef.current.push({
            id: `${act.seq}_${dmg.col}_${dmg.row}_${Math.random().toString(36).slice(2, 6)}`,
            col: dmg.col,
            row: dmg.row,
            text:
              dmg.targetType === 'buff'
                ? dmg.label || '+BUFF'
                : dmg.destroyed
                  ? `-${dmg.amount} KO!`
                  : `-${dmg.amount}`,
            tone:
              dmg.targetType === 'buff'
                ? 'buff'
                : dmg.targetType === 'hq'
                  ? 'hq'
                  : dmg.destroyed
                    ? 'kill'
                    : 'damage',
            createdAt: nowMs,
          });
        }
      }
    };

    // Raycasting & Pointer/Touch Interaction
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hoveredTile: { col: number; row: number } | null = null;

    const pickTileFromClient = (
      clientX: number,
      clientY: number,
    ): { col: number; row: number } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(tileProxies, false);
      if (hits.length === 0) return null;
      const ud = hits[0].object.userData as { col: number; row: number };
      return { col: ud.col, row: ud.row };
    };

    const handlePointerMove = (e: PointerEvent) => {
      hoveredTile = pickTileFromClient(e.clientX, e.clientY);
      if (hoveredTile) {
        const { x, z } = gridToWorld(hoveredTile.col, hoveredTile.row);
        hoverMesh.position.set(x, Math.max(0.06, getTileSurfaceY(hoveredTile.col, hoveredTile.row) + 0.05), z);
        hoverMesh.visible = true;
        renderer.domElement.style.cursor = 'pointer';
      } else {
        hoverMesh.visible = false;
        renderer.domElement.style.cursor = 'default';
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const picked = pickTileFromClient(e.clientX, e.clientY);
      if (picked) {
        onTileClickRef.current(picked.col, picked.row);
      }
    };

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
      hoveredTile = pickTileFromClient(e.clientX, e.clientY);
      if (hoveredTile) {
        const { x, z } = gridToWorld(hoveredTile.col, hoveredTile.row);
        hoverMesh.position.set(x, Math.max(0.06, getTileSurfaceY(hoveredTile.col, hoveredTile.row) + 0.05), z);
        hoverMesh.visible = true;
      }
    };

    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      const picked = pickTileFromClient(e.clientX, e.clientY);
      if (picked && onDropCardRef.current) {
        onDropCardRef.current(picked.col, picked.row);
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('dragover', handleDragOver);
    renderer.domElement.addEventListener('drop', handleDrop);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(320, container.clientHeight);
      renderer.setSize(w, h);
      updateCameraPlacement();
    });
    resizeObserver.observe(container);

    // Pre-allocated vectors for zero-GC render loop & 2D screen projections
    const projVec = new THREE.Vector3();
    let prevTime = performance.now();
    let lastOverlaySync = 0;
    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let lastPlayerSide = playerSideRef.current;

    const scheduleNextFrame = (fn: () => void) => {
      if (disposed) return;
      if (!isSoftwareGl) {
        rafId = requestAnimationFrame(fn);
        return;
      }
      const gl = renderer.getContext();
      if (gl instanceof WebGL2RenderingContext) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          if (!sync || gl.clientWaitSync(sync, 0, 0) !== gl.TIMEOUT_EXPIRED) {
            if (sync) gl.deleteSync(sync);
            timerId = window.setTimeout(fn, 80);
          } else {
            timerId = window.setTimeout(poll, 16);
          }
        };
        timerId = window.setTimeout(poll, 16);
      } else {
        timerId = window.setTimeout(fn, 80);
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const elapsed = now * 0.001;

      if (lastPlayerSide !== playerSideRef.current) {
        lastPlayerSide = playerSideRef.current;
        updateCameraPlacement();
      }

      syncSceneEntities();

      // Animate flowing river water UVs
      waterTex.offset.x = (elapsed * 0.09) % 1;
      waterTex.offset.y = Math.sin(elapsed * 0.4) * 0.04;

      // Rotate HQ radar dishes & flicker distant battle fire glow
      blueHq.radar.rotation.y += dt * 0.9;
      redHq.radar.rotation.y -= dt * 0.9;
      battleFireLight.intensity = 1.0 + Math.sin(elapsed * 5.2) * 0.25 + Math.cos(elapsed * 8.4) * 0.14;

      // Update rising sparks
      const posAttr = sparkGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < sparkCount; i++) {
        let py = posAttr.getY(i) + sparkSpeeds[i] * dt;
        const px = posAttr.getX(i) + Math.sin(elapsed + i) * 0.004;
        if (py > 4.4) py = 0.05;
        posAttr.setXYZ(i, px, py, posAttr.getZ(i));
      }
      posAttr.needsUpdate = true;

      // Drift ambient smoke gently
      for (let i = 0; i < smokeMeshes.length; i++) {
        const s = smokeMeshes[i];
        s.mesh.position.y += s.speed * dt;
        s.mesh.position.x = s.baseX + Math.sin(elapsed * 0.45 + i) * 0.35;
        if (s.mesh.position.y > 2.8) s.mesh.position.y = 0.28;
      }

      // Smoothly interpolate unit positions, rotation & selected hover bob
      for (const [id, entry] of unitMeshes.entries()) {
        entry.group.position.lerp(entry.targetPos, Math.min(1, dt * 8.5));
        const distMoving = entry.group.position.distanceTo(entry.targetPos);
        if (distMoving > 0.04) {
          entry.group.position.y += Math.abs(Math.sin(elapsed * 16)) * 0.06;
        }
        // Shortest-angle yaw lerp
        let diff = entry.targetFacing - entry.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        entry.group.rotation.y += diff * Math.min(1, dt * 10);

        // Subtle selection elevation
        const isSel = id === selectedUnitIdRef.current;
        const pivot = entry.group.userData.modelPivot as THREE.Object3D | undefined;
        if (pivot) {
          pivot.position.y = isSel ? 0.14 + Math.sin(elapsed * 5) * 0.025 : 0.085;
        }
      }

      // Update Tactical Tile Highlights
      const hlMap = new Map<string, TileHighlight['kind']>();
      for (const h of highlightsRef.current) {
        hlMap.set(`${h.col},${h.row}`, h.kind);
      }
      // Show cross AoE preview when hovering with Airstrike selected
      const strikeBlastSet = new Set<string>();
      if (airstrikePreviewRef.current && hoveredTile) {
        strikeBlastSet.add(`${hoveredTile.col},${hoveredTile.row}`);
        strikeBlastSet.add(`${hoveredTile.col + 1},${hoveredTile.row}`);
        strikeBlastSet.add(`${hoveredTile.col - 1},${hoveredTile.row}`);
        strikeBlastSet.add(`${hoveredTile.col},${hoveredTile.row + 1}`);
        strikeBlastSet.add(`${hoveredTile.col},${hoveredTile.row - 1}`);
      }

      for (const [key, mesh] of highlightOverlays.entries()) {
        const mat = mesh.material as THREE.MeshBasicMaterial;
        if (strikeBlastSet.has(key)) {
          mesh.visible = true;
          mat.color.setHex(0xf97316);
          mat.opacity = 0.5 + Math.sin(elapsed * 7) * 0.14;
          continue;
        }
        const kind = hlMap.get(key);
        if (!kind) {
          mesh.visible = false;
          continue;
        }
        mesh.visible = true;
        if (kind === 'deploy' || kind === 'move') {
          mat.color.setHex(0x22c55e);
          mat.opacity = 0.34 + Math.sin(elapsed * 4.5) * 0.08;
        } else if (kind === 'attack') {
          mat.color.setHex(0xef4444);
          mat.opacity = 0.44 + Math.sin(elapsed * 6) * 0.12;
        } else if (kind === 'buff') {
          mat.color.setHex(0x38bdf8);
          mat.opacity = 0.42 + Math.sin(elapsed * 5) * 0.1;
        } else if (kind === 'strike') {
          mat.color.setHex(0xf59e0b);
          mat.opacity = 0.18;
        } else {
          mat.color.setHex(0xd4af37);
          mat.opacity = 0.48;
        }
      }

      // Advance combat VFX
      for (let i = activeVfx.length - 1; i >= 0; i--) {
        const vfx = activeVfx[i];
        vfx.age += dt;
        const norm = Math.min(1, vfx.age / vfx.maxAge);
        vfx.update(dt, norm);
        if (vfx.age >= vfx.maxAge) {
          vfx.dispose();
          activeVfx.splice(i, 1);
        }
      }

      renderer.render(scene, camera);

      // Sync projected 2D HUD badges & floating damage popups (~20Hz for smooth lightweight React updates)
      if (now - lastOverlaySync > 48) {
        lastOverlaySync = now;
        const cw = container.clientWidth;
        const ch = container.clientHeight;

        const nextBadges: ProjectedUnitBadge[] = [];
        for (const [id, entry] of unitMeshes.entries()) {
          projVec.set(
            entry.group.position.x,
            entry.group.position.y + (entry.unit.type === 'tank' ? 0.85 : 0.72),
            entry.group.position.z,
          );
          projVec.project(camera);
          const visible = projVec.z < 1;
          nextBadges.push({
            id,
            side: entry.unit.side,
            hp: entry.unit.hp,
            maxHp: entry.unit.maxHp,
            armor: entry.unit.armor,
            canAct:
              entry.unit.side === stateRef.current.currentTurn &&
              (entry.unit.movesLeft > 0 || !entry.unit.hasAttacked),
            x: ((projVec.x + 1) / 2) * cw,
            y: (-(projVec.y - 1) / 2) * ch,
            visible,
          });
        }
        setUnitBadges(nextBadges);

        // Project Blue & Red HQ HP badges
        projVec.set(blueHqPos.x, 1.32, blueHqPos.z);
        projVec.project(camera);
        const bx = ((projVec.x + 1) / 2) * cw;
        const by = (-(projVec.y - 1) / 2) * ch;

        projVec.set(redHqPos.x, 1.32, redHqPos.z);
        projVec.project(camera);
        const rx = ((projVec.x + 1) / 2) * cw;
        const ry = (-(projVec.y - 1) / 2) * ch;
        setHqPositions({ blue: { x: bx, y: by }, red: { x: rx, y: ry } });

        // Project active floating damage numbers
        const activePopups: ProjectedFloatingText[] = [];
        const remainingQueue: FloatingTextItem[] = [];
        for (const item of floatingQueueRef.current) {
          const ageMs = now - item.createdAt;
          if (ageMs < 1150) {
            remainingQueue.push(item);
            const p = gridToWorld(item.col, item.row);
            const progress = ageMs / 1150;
            projVec.set(p.x, getTileSurfaceY(item.col, item.row) + 0.85 + progress * 1.1, p.z);
            projVec.project(camera);
            activePopups.push({
              id: item.id,
              text: item.text,
              tone: item.tone,
              x: ((projVec.x + 1) / 2) * cw,
              y: (-(projVec.y - 1) / 2) * ch,
              progress,
            });
          }
        }
        floatingQueueRef.current = remainingQueue;
        setFloatingTexts(activePopups);
      }

      scheduleNextFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('dragover', handleDragOver);
      renderer.domElement.removeEventListener('drop', handleDrop);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      for (const vfx of activeVfx) vfx.dispose();
      envTarget.dispose();
      grassTex.dispose();
      roadTex.dispose();
      waterTex.dispose();
      bridgeTex.dispose();
      sandbagTex.dispose();
      tableTex.dispose();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden select-none bg-[#0a0d12]">
      <div ref={mountRef} className="w-full h-full touch-none" />

      {webglLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0a0d12]/90 text-[#D4AF37] text-sm font-bold">
          Restaurando renderização 3D...
        </div>
      )}

      {/* Projected 3D Headquarters HP Badges (no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {(['blue', 'red'] as BattleSide[]).map((side) => {
          const pos = hqPositions[side];
          const hp = state.hqHp[side];
          const pct = Math.max(0, Math.min(100, (hp / BC_HQ_MAX_HP) * 100));
          const isBlue = side === 'blue';
          return (
            <div
              key={side}
              style={{ transform: `translate3d(${pos.x}px, ${pos.y}px, 0) translate(-50%, -100%)` }}
              className={`absolute top-0 left-0 px-2 py-0.5 rounded border text-[10px] font-black tracking-wider shadow-lg ${
                isBlue
                  ? 'bg-[#0b1628]/92 border-blue-400/70 text-blue-200'
                  : 'bg-[#2a0c0e]/92 border-red-400/70 text-red-200'
              }`}
            >
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span>{isBlue ? 'QG AZUL' : 'QG VERMELHO'}</span>
                <span className="text-white tabular-nums">
                  {hp}/{BC_HQ_MAX_HP}
                </span>
              </div>
              <div className="mt-0.5 h-1 w-20 rounded-full bg-black/70 overflow-hidden">
                <div
                  className={isBlue ? 'h-full bg-blue-400' : 'h-full bg-red-500'}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}

        {/* Projected Unit Miniature Health & Armor Micro-bars */}
        {unitBadges.map((b) => {
          if (!b.visible) return null;
          const hpPct = Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100));
          return (
            <div
              key={b.id}
              style={{ transform: `translate3d(${b.x}px, ${b.y}px, 0) translate(-50%, -100%)` }}
              className="absolute top-0 left-0 flex flex-col items-center"
            >
              <div className="flex items-center gap-1 px-1.5 py-[1px] rounded bg-[#0c0e13]/92 border border-white/15 shadow">
                <div className="w-8 h-1.5 rounded-sm bg-black/80 overflow-hidden">
                  <div
                    className={b.side === 'blue' ? 'h-full bg-sky-400' : 'h-full bg-rose-500'}
                    style={{ width: `${hpPct}%` }}
                  />
                </div>
                <span className="text-[9px] font-black text-white tabular-nums leading-none">
                  {b.hp}
                </span>
                {b.armor > 0 && (
                  <span className="text-[9px] font-black text-lime-400 tabular-nums leading-none">
                    +{b.armor}
                  </span>
                )}
                {b.canAct && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
                )}
              </div>
            </div>
          );
        })}

        {/* Floating Combat Damage & Tactical Buff Popups */}
        {floatingTexts.map((ft) => {
          const opacity = ft.progress < 0.7 ? 1 : Math.max(0, 1 - (ft.progress - 0.7) / 0.3);
          const colorClass =
            ft.tone === 'buff'
              ? 'text-lime-300 border-lime-400/70 bg-[#10240f]/95'
              : ft.tone === 'hq'
                ? 'text-amber-300 border-amber-400/80 bg-[#2b1708]/95'
                : ft.tone === 'kill'
                  ? 'text-yellow-200 border-red-400 bg-[#3a090c]/95'
                  : 'text-red-300 border-red-500/70 bg-[#280a0c]/95';
          return (
            <div
              key={ft.id}
              style={{
                transform: `translate3d(${ft.x}px, ${ft.y}px, 0) translate(-50%, -50%) scale(${1 + (1 - ft.progress) * 0.15})`,
                opacity,
              }}
              className={`absolute top-0 left-0 px-2 py-0.5 rounded border text-xs font-black tracking-wide shadow-xl ${colorClass}`}
            >
              {ft.text}
            </div>
          );
        })}
      </div>
    </div>
  );
};
