import * as THREE from 'three';

export interface WW2MaterialPack {
  terrain: THREE.MeshStandardMaterial;
  cobble: THREE.MeshStandardMaterial;
  stoneWall: THREE.MeshStandardMaterial;
  ruinedPlaster: THREE.MeshStandardMaterial;
  sandbag: THREE.MeshStandardMaterial;
  trenchWood: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  walnutStock: THREE.MeshStandardMaterial;
  gunMetal: THREE.MeshStandardMaterial;
  gunBolt: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  tankArmor: THREE.MeshStandardMaterial;
  rustedMetal: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  pineFoliage: THREE.MeshStandardMaterial;
  alliedUniform: THREE.MeshStandardMaterial;
  alliedHelmet: THREE.MeshStandardMaterial;
  axisUniform: THREE.MeshStandardMaterial;
  axisHelmet: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  bulletHoleStone: THREE.MeshBasicMaterial;
  bulletHoleDirt: THREE.MeshBasicMaterial;
  smokeSprite: THREE.CanvasTexture;
  darkSmokeSprite: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
  godRayTexture: THREE.CanvasTexture;
  skyTexture: THREE.CanvasTexture;
  dispose: () => void;
}

function seededNoise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function createTerrainTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [bc, bctx] = makeCanvas(size);
  const rand = seededNoise(19440606);

  ctx.fillStyle = '#473e30';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Earthy olive-moss and mud patches
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 10 + rand() * 44;
    const isMoss = rand() > 0.48;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    if (isMoss) {
      grad.addColorStop(0, 'rgba(62, 68, 43, 0.34)');
      grad.addColorStop(1, 'rgba(62, 68, 43, 0)');
    } else {
      grad.addColorStop(0, 'rgba(42, 33, 24, 0.42)');
      grad.addColorStop(1, 'rgba(42, 33, 24, 0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const bShade = isMoss ? 155 : 95;
    bctx.fillStyle = `rgba(${bShade},${bShade},${bShade},0.22)`;
    bctx.beginPath();
    bctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
    bctx.fill();
  }

  // Fine gravel, roots & soil grit
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1 + rand() * 2.5;
    const v = Math.floor(38 + rand() * 58);
    ctx.fillStyle = `rgba(${v + 12},${v + 5},${v - 6},0.48)`;
    ctx.fillRect(x, y, s, s);

    const bv = Math.floor(70 + rand() * 140);
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.4)`;
    bctx.fillRect(x, y, s, s);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(22, 22);
  map.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(22, 22);
  bump.anisotropy = maxAniso;

  return { map, bump };
}

function createStoneTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [bc, bctx] = makeCanvas(size);
  const rand = seededNoise(194401);

  // Dark mortar bed
  ctx.fillStyle = '#2d2a26';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#262626';
  bctx.fillRect(0, 0, size, size);

  const rows = 10;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4 + (r % 2);
    const offset = (r % 2) * (size / cols) * 0.5;
    const colW = size / cols;
    for (let col = -1; col <= cols; col++) {
      const bx = col * colW + offset + 3;
      const by = r * rowH + 3;
      const bw = colW - 6;
      const bh = rowH - 6;

      const base = 92 + Math.floor(rand() * 44);
      const warm = Math.floor(rand() * 14);
      ctx.fillStyle = `rgb(${base + warm},${base + Math.floor(warm * 0.6)},${base - 4})`;
      ctx.fillRect(bx, by, bw, bh);

      // Subtle weathering & soot
      ctx.fillStyle = `rgba(30,26,22,${0.08 + rand() * 0.22})`;
      ctx.fillRect(bx, by + bh * 0.65, bw, bh * 0.35);

      const bv = 165 + Math.floor(rand() * 65);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
    }
  }

  // Pitting & artillery soot speckles
  for (let i = 0; i < 5500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1 + rand() * 2.2;
    const dark = rand() > 0.5 ? 25 : 175;
    ctx.fillStyle = `rgba(${dark},${dark - 4},${dark - 8},0.22)`;
    ctx.fillRect(x, y, s, s);
    bctx.fillStyle = `rgba(${dark},${dark},${dark},0.28)`;
    bctx.fillRect(x, y, s, s);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(2, 2);
  bump.anisotropy = maxAniso;

  return { map, bump };
}

function createCobbleTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [bc, bctx] = makeCanvas(size);
  const rand = seededNoise(194499);

  ctx.fillStyle = '#2c2823';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#303030';
  bctx.fillRect(0, 0, size, size);

  const rows = 14;
  const cols = 10;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + off + 2.5;
      const y = r * rh + 2.5;
      const w = cw - 5;
      const h = rh - 5;
      const shade = 74 + Math.floor(rand() * 38);
      ctx.fillStyle = `rgb(${shade + 6},${shade + 2},${shade - 4})`;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 4);
      ctx.fill();

      const bv = 160 + Math.floor(rand() * 65);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.beginPath();
      bctx.roundRect(x + 1, y + 1, w - 2, h - 2, 4);
      bctx.fill();
    }
  }

  // Mud smeared over cobbles
  for (let i = 0; i < 60; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 18 + rand() * 36;
    const g = ctx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, 'rgba(56, 44, 31, 0.45)');
    g.addColorStop(1, 'rgba(56, 44, 31, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 18);
  map.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 18);
  bump.anisotropy = maxAniso;
  return { map, bump };
}

function createBurlapTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const [bc, bctx] = makeCanvas(size);
  const rand = seededNoise(194422);

  ctx.fillStyle = '#8b7b5c';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Woven burlap cross-hatch
  for (let i = 0; i < size; i += 4) {
    const alpha = 0.12 + rand() * 0.14;
    ctx.fillStyle = `rgba(60,48,30,${alpha})`;
    ctx.fillRect(i, 0, 2, size);
    ctx.fillRect(0, i, size, 2);

    bctx.fillStyle = 'rgba(210,210,210,0.35)';
    bctx.fillRect(i, 0, 2, size);
    bctx.fillStyle = 'rgba(50,50,50,0.35)';
    bctx.fillRect(0, i, size, 2);
  }

  // Mud stains on sandbags
  for (let i = 0; i < 45; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 24;
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, 'rgba(54,44,30,0.38)');
    g.addColorStop(1, 'rgba(54,44,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = maxAniso;
  return { map, bump };
}

function createWoodTextures(
  baseHex: string,
  grainHex: string,
  maxAniso: number,
  seed: number,
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const [bc, bctx] = makeCanvas(size);
  const rand = seededNoise(seed);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin(y * 0.09) * 3;
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.14 + rand() * 0.24;
    ctx.lineWidth = 1 + rand() * 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + wave, size * 0.66, y - wave, size, y);
    ctx.stroke();

    const bv = Math.floor(90 + rand() * 110);
    bctx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    bctx.lineWidth = 1.4;
    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(size, y);
    bctx.stroke();
  }
  ctx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = maxAniso;
  return { map, bump };
}

function createGunMetalTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const rand = seededNoise(88123);

  ctx.fillStyle = '#2d3136';
  ctx.fillRect(0, 0, size, size);

  // Fine brushed steel streaks + edge wear
  for (let y = 0; y < size; y++) {
    const v = 38 + Math.floor(rand() * 24);
    ctx.fillStyle = `rgba(${v},${v + 3},${v + 7},0.45)`;
    ctx.fillRect(0, y, size, 1);
  }
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 4 + rand() * 18;
    ctx.fillStyle = 'rgba(130,138,148,0.12)';
    ctx.fillRect(x, y, w, 1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rand = seededNoise(194406);

  // Dramatic Normandy stormy overcast-amber war sky with glowing sun breaks
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#131920');
  grad.addColorStop(0.24, '#242e38');
  grad.addColorStop(0.44, '#4b4c4a');
  grad.addColorStop(0.54, '#a68256');
  grad.addColorStop(0.61, '#584b3d');
  grad.addColorStop(1.0, '#231e19');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Sun break & golden crepuscular shafts piercing heavy storm clouds
  const sunX = w * 0.28;
  const sunY = h * 0.42;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 240);
  sunGrad.addColorStop(0, 'rgba(255, 244, 212, 0.98)');
  sunGrad.addColorStop(0.18, 'rgba(255, 206, 138, 0.62)');
  sunGrad.addColorStop(0.52, 'rgba(196, 142, 88, 0.22)');
  sunGrad.addColorStop(1, 'rgba(180, 120, 70, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, w, h);

  // Diagonal crepuscular rays fanning across the sky dome
  ctx.save();
  ctx.translate(sunX, sunY);
  for (let i = 0; i < 9; i++) {
    const angle = -0.35 + i * 0.14;
    ctx.save();
    ctx.rotate(angle);
    const rayGrad = ctx.createLinearGradient(0, 0, 0, 260);
    rayGrad.addColorStop(0, 'rgba(255, 228, 174, 0.24)');
    rayGrad.addColorStop(0.6, 'rgba(225, 186, 132, 0.08)');
    rayGrad.addColorStop(1, 'rgba(225, 186, 132, 0)');
    ctx.fillStyle = rayGrad;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(10, 0);
    ctx.lineTo(48, 260);
    ctx.lineTo(-48, 260);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // Layered heavy war storm clouds & horizon smoke bank
  for (let i = 0; i < 145; i++) {
    const cx = rand() * w;
    const cy = h * (0.06 + rand() * 0.48);
    const rx = 50 + rand() * 160;
    const ry = 14 + rand() * 38;
    const isDark = rand() > 0.28;
    const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    if (isDark) {
      cg.addColorStop(0, 'rgba(24, 26, 29, 0.48)');
      cg.addColorStop(1, 'rgba(24, 26, 29, 0)');
    } else {
      cg.addColorStop(0, 'rgba(232, 198, 152, 0.25)');
      cg.addColorStop(1, 'rgba(232, 198, 152, 0)');
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

function createGodRayTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const horiz = ctx.createLinearGradient(0, 0, 128, 0);
  horiz.addColorStop(0, 'rgba(255, 224, 168, 0)');
  horiz.addColorStop(0.32, 'rgba(255, 224, 168, 0.14)');
  horiz.addColorStop(0.5, 'rgba(255, 236, 196, 0.26)');
  horiz.addColorStop(0.68, 'rgba(255, 224, 168, 0.14)');
  horiz.addColorStop(1, 'rgba(255, 224, 168, 0)');
  ctx.fillStyle = horiz;
  ctx.fillRect(0, 0, 128, 256);

  // Soft fade at top & ground bottom
  ctx.globalCompositeOperation = 'destination-in';
  const vert = ctx.createLinearGradient(0, 0, 0, 256);
  vert.addColorStop(0, 'rgba(255,255,255,0)');
  vert.addColorStop(0.22, 'rgba(255,255,255,0.9)');
  vert.addColorStop(0.75, 'rgba(255,255,255,0.65)');
  vert.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = vert;
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSoftParticleTexture(inner: string, outer: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBulletHoleTexture(ringColor: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64);
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 26);
  g.addColorStop(0, 'rgba(8,8,8,0.96)');
  g.addColorStop(0.35, 'rgba(18,16,14,0.85)');
  g.addColorStop(0.6, ringColor);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);

  // Tiny radial fracture lines
  ctx.strokeStyle = 'rgba(20,18,15,0.65)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    ctx.beginPath();
    ctx.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6);
    ctx.lineTo(32 + Math.cos(a) * 20, 32 + Math.sin(a) * 20);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWW2MaterialPack(renderer: THREE.WebGLRenderer): WW2MaterialPack {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const terrainTex = createTerrainTextures(maxAniso);
  trackTex(terrainTex.map);
  trackTex(terrainTex.bump);

  const stoneTex = createStoneTextures(maxAniso);
  trackTex(stoneTex.map);
  trackTex(stoneTex.bump);

  const cobbleTex = createCobbleTextures(maxAniso);
  trackTex(cobbleTex.map);
  trackTex(cobbleTex.bump);

  const burlapTex = createBurlapTextures(maxAniso);
  trackTex(burlapTex.map);
  trackTex(burlapTex.bump);

  const trenchWoodTex = createWoodTextures('#574430', '#2b1e12', maxAniso, 301);
  trackTex(trenchWoodTex.map);
  trackTex(trenchWoodTex.bump);

  const walnutTex = createWoodTextures('#5c331c', '#241007', maxAniso, 777);
  trackTex(walnutTex.map);
  trackTex(walnutTex.bump);

  const gunMetalTex = trackTex(createGunMetalTexture(maxAniso));
  const skyTexture = trackTex(createSkyTexture());
  const godRayTexture = trackTex(createGodRayTexture());
  const smokeSprite = trackTex(
    createSoftParticleTexture('rgba(185,176,164,0.72)', 'rgba(98,90,82,0.32)'),
  );
  const darkSmokeSprite = trackTex(
    createSoftParticleTexture('rgba(28,25,23,0.92)', 'rgba(48,43,39,0.52)'),
  );
  const sparkSprite = trackTex(
    createSoftParticleTexture('rgba(255,248,200,1)', 'rgba(255,148,38,0.68)'),
  );
  const holeStoneTex = trackTex(createBulletHoleTexture('rgba(88,82,74,0.45)'));
  const holeDirtTex = trackTex(createBulletHoleTexture('rgba(52,40,28,0.45)'));

  const terrain = trackMat(
    new THREE.MeshStandardMaterial({
      map: terrainTex.map,
      bumpMap: terrainTex.bump,
      bumpScale: 0.45,
      roughness: 0.94,
      metalness: 0.02,
    }),
  );

  const cobble = trackMat(
    new THREE.MeshStandardMaterial({
      map: cobbleTex.map,
      bumpMap: cobbleTex.bump,
      bumpScale: 0.25,
      roughness: 0.82,
      metalness: 0.08,
    }),
  );

  const stoneWall = trackMat(
    new THREE.MeshStandardMaterial({
      map: stoneTex.map,
      bumpMap: stoneTex.bump,
      bumpScale: 0.34,
      roughness: 0.88,
      metalness: 0.05,
    }),
  );

  const ruinedPlaster = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa2937e,
      map: stoneTex.map,
      bumpMap: stoneTex.bump,
      bumpScale: 0.22,
      roughness: 0.9,
      metalness: 0.03,
    }),
  );

  const sandbag = trackMat(
    new THREE.MeshStandardMaterial({
      map: burlapTex.map,
      bumpMap: burlapTex.bump,
      bumpScale: 0.28,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );

  const trenchWood = trackMat(
    new THREE.MeshStandardMaterial({
      map: trenchWoodTex.map,
      bumpMap: trenchWoodTex.bump,
      bumpScale: 0.22,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );

  const darkWood = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b2a1c,
      map: trenchWoodTex.map,
      bumpMap: trenchWoodTex.bump,
      bumpScale: 0.18,
      roughness: 0.78,
      metalness: 0.04,
    }),
  );

  const walnutStock = trackMat(
    new THREE.MeshStandardMaterial({
      map: walnutTex.map,
      bumpMap: walnutTex.bump,
      bumpScale: 0.08,
      roughness: 0.46,
      metalness: 0.06,
    }),
  );

  const gunMetal = trackMat(
    new THREE.MeshStandardMaterial({
      map: gunMetalTex,
      color: 0x4b5159,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );

  const gunBolt = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb9c0c8,
      roughness: 0.22,
      metalness: 0.94,
    }),
  );

  const brass = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      roughness: 0.24,
      metalness: 0.92,
    }),
  );

  const tankArmor = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x474c41,
      map: gunMetalTex,
      roughness: 0.62,
      metalness: 0.56,
    }),
  );

  const rustedMetal = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x563929,
      map: gunMetalTex,
      roughness: 0.76,
      metalness: 0.45,
    }),
  );

  const bark = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3d2e20,
      map: trenchWoodTex.map,
      bumpMap: trenchWoodTex.bump,
      bumpScale: 0.35,
      roughness: 0.95,
      metalness: 0.0,
    }),
  );

  const pineFoliage = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4d33,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );

  const alliedUniform = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c5c42,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );

  const alliedHelmet = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x454d38,
      roughness: 0.52,
      metalness: 0.38,
    }),
  );

  const axisUniform = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x484f4c,
      roughness: 0.88,
      metalness: 0.05,
    }),
  );

  const axisHelmet = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x303638,
      roughness: 0.42,
      metalness: 0.52,
    }),
  );

  const skin = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2997c,
      roughness: 0.72,
      metalness: 0.02,
    }),
  );

  const leather = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2b1d14,
      roughness: 0.56,
      metalness: 0.14,
    }),
  );

  const bulletHoleStone = trackMat(
    new THREE.MeshBasicMaterial({
      map: holeStoneTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  const bulletHoleDirt = trackMat(
    new THREE.MeshBasicMaterial({
      map: holeDirtTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  return {
    terrain,
    cobble,
    stoneWall,
    ruinedPlaster,
    sandbag,
    trenchWood,
    darkWood,
    walnutStock,
    gunMetal,
    gunBolt,
    brass,
    tankArmor,
    rustedMetal,
    bark,
    pineFoliage,
    alliedUniform,
    alliedHelmet,
    axisUniform,
    axisHelmet,
    skin,
    leather,
    bulletHoleStone,
    bulletHoleDirt,
    smokeSprite,
    darkSmokeSprite,
    sparkSprite,
    godRayTexture,
    skyTexture,
    dispose: () => {
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
