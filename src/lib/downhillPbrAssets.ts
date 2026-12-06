import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
}

// Deterministic pseudo-random for crisp repeatable procedural detail
function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeat: boolean,
  maxAniso: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = Math.min(16, Math.max(1, maxAniso));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural HDR Alpine Daylight PMREM Environment.
 * Gives metallic gold, mirrored visor, carbon clearcoat, and steel brake rotors
 * realistic sky zenith, midday sun specular glints, and warm alpine ground bounce.
 */
export function createAlpineHdrEnvironment(renderer: THREE.WebGLRenderer): {
  pmremGenerator: THREE.PMREMGenerator;
  envRenderTarget: THREE.WebGLRenderTarget;
} {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  // Sky dome inside envScene with rich HDR-like bright sun & crisp alpine sky bands
  const domeCanvas = document.createElement('canvas');
  domeCanvas.width = 512;
  domeCanvas.height = 256;
  const ctx = domeCanvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#1f64c8');
  grad.addColorStop(0.32, '#5ca8f5');
  grad.addColorStop(0.49, '#dceeff');
  grad.addColorStop(0.52, '#a79579');
  grad.addColorStop(0.68, '#3f5d32');
  grad.addColorStop(1.0, '#1e2c1b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Soft bright alpine clouds for glossy reflections on helmet visor & frame
  ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
  for (let i = 0; i < 16; i++) {
    const cx = (i * 47 + 20) % 512;
    const cy = 62 + ((i * 19) % 42);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 34 + (i % 3) * 14, 7 + (i % 2) * 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const domeTex = new THREE.CanvasTexture(domeCanvas);
  domeTex.colorSpace = THREE.SRGBColorSpace;

  const envDome = new THREE.Mesh(
    new THREE.SphereGeometry(50, 24, 16),
    new THREE.MeshBasicMaterial({ map: domeTex, side: THREE.BackSide })
  );
  envScene.add(envDome);

  // Super-bright HDR sun emitter sphere + warm golden rim panels for sharp metallic speculars
  const sunOrb = new THREE.Mesh(
    new THREE.SphereGeometry(4.5, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(7.5, 6.8, 5.4) })
  );
  sunOrb.position.set(18, 28, 16);
  envScene.add(sunOrb);

  const skyBouncePanel = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.5, 3.0), side: THREE.DoubleSide })
  );
  skyBouncePanel.position.set(-20, 18, -14);
  skyBouncePanel.lookAt(0, 0, 0);
  envScene.add(skyBouncePanel);

  const warmHorizonStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(42, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 1.25), side: THREE.DoubleSide })
  );
  warmHorizonStrip.position.set(0, 2, -28);
  warmHorizonStrip.lookAt(0, 0, 0);
  envScene.add(warmHorizonStrip);

  const envRenderTarget = pmremGenerator.fromScene(envScene, 0.02);

  // Clean up temporary environment scene resources
  domeTex.dispose();
  envScene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  });

  return { pmremGenerator, envRenderTarget };
}

/**
 * 2x2 Twill Matte Carbon-Fiber PBR Texture Set (Albedo + Bump + Roughness)
 */
export function createCarbonFiberPbrTextures(maxAniso: number): PbrTextureSet {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  cCtx.fillStyle = '#14161a';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#606060';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#7c7c7c';
  rCtx.fillRect(0, 0, size, size);

  const cell = 16;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const ix = x / cell;
      const iy = y / cell;
      const phase = (ix + iy) % 4;
      const isWarp = phase < 2;

      if (isWarp) {
        const g = cCtx.createLinearGradient(x, y, x + cell, y);
        g.addColorStop(0, '#121417');
        g.addColorStop(0.5, '#2b3038');
        g.addColorStop(1, '#121417');
        cCtx.fillStyle = g;
        cCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);

        const bg = bCtx.createLinearGradient(x, y, x + cell, y);
        bg.addColorStop(0, '#444444');
        bg.addColorStop(0.5, '#d8d8d8');
        bg.addColorStop(1, '#444444');
        bCtx.fillStyle = bg;
        bCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);

        rCtx.fillStyle = '#646464';
        rCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      } else {
        const g = cCtx.createLinearGradient(x, y, x, y + cell);
        g.addColorStop(0, '#0e1013');
        g.addColorStop(0.5, '#21252c');
        g.addColorStop(1, '#0e1013');
        cCtx.fillStyle = g;
        cCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);

        const bg = bCtx.createLinearGradient(x, y, x, y + cell);
        bg.addColorStop(0, '#3a3a3a');
        bg.addColorStop(0.5, '#bcbcbc');
        bg.addColorStop(1, '#3a3a3a');
        bCtx.fillStyle = bg;
        bCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);

        rCtx.fillStyle = '#8e8e8e';
        rCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      }
    }
  }

  const map = finalizeTexture(colorCanvas, true, true, maxAniso);
  const bumpMap = finalizeTexture(bumpCanvas, false, true, maxAniso);
  const roughnessMap = finalizeTexture(roughCanvas, false, true, maxAniso);
  map.repeat.set(4, 4);
  bumpMap.repeat.set(4, 4);
  roughnessMap.repeat.set(4, 4);

  return { map, bumpMap, roughnessMap };
}

/**
 * Sunny Alpine Sky Dome with realistic atmospheric gradient, warm solar corona,
 * and crisp high-altitude mountain cumulus clouds.
 */
export function createSunnyAlpineSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRandom(42);

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#1354b8');
  grad.addColorStop(0.24, '#2d7fe3');
  grad.addColorStop(0.44, '#6cb9f7');
  grad.addColorStop(0.54, '#bce2fd');
  grad.addColorStop(0.61, '#e6f4ff');
  grad.addColorStop(0.68, '#c5d6cc');
  grad.addColorStop(1.0, '#3e5e36');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Soft sunlit cirrus & cumulus clouds near alpine horizon
  for (let i = 0; i < 42; i++) {
    const cx = rand() * 1024;
    const cy = 110 + rand() * 150;
    const rx = 38 + rand() * 88;
    const ry = 8 + rand() * 20;
    const cloudGrad = ctx.createRadialGradient(cx, cy - ry * 0.25, 2, cx, cy, rx);
    cloudGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    cloudGrad.addColorStop(0.55, 'rgba(241, 248, 255, 0.35)');
    cloudGrad.addColorStop(1, 'rgba(241, 248, 255, 0)');
    ctx.fillStyle = cloudGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp midday alpine sun disc & warm bloom
  const sunX = 330;
  const sunY = 128;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 5, sunX, sunY, 130);
  sunGrad.addColorStop(0, 'rgba(255, 255, 248, 1)');
  sunGrad.addColorStop(0.14, 'rgba(255, 248, 218, 0.85)');
  sunGrad.addColorStop(0.4, 'rgba(255, 236, 185, 0.28)');
  sunGrad.addColorStop(1, 'rgba(255, 236, 185, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(sunX - 140, sunY - 140, 280, 280);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-Resolution Downhill Dirt Trail PBR Set (1024x1024 Albedo + Bump + Roughness)
 * Features carved tire ruts, packed loamy soil, scattered pebbles, pine needles, and trail edge markers.
 */
export function createDirtTrailPbrTextures(maxAniso: number): PbrTextureSet {
  const size = 1024;
  const rand = seededRandom(1337);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Base earth cross-section: grassy/loamy shoulders transitioning to rich carved reddish-brown dirt
  const bg = cCtx.createLinearGradient(0, 0, size, 0);
  bg.addColorStop(0.0, '#49472c');
  bg.addColorStop(0.08, '#6a5034');
  bg.addColorStop(0.22, '#8b633c');
  bg.addColorStop(0.5, '#7a5432');
  bg.addColorStop(0.78, '#8b633c');
  bg.addColorStop(0.92, '#6a5034');
  bg.addColorStop(1.0, '#49472c');
  cCtx.fillStyle = bg;
  cCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#848484';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, size, size);

  // Carved darker packed tire ruts with slightly smoother clay sheen
  const rutCenters = [280, 345, 675, 740];
  for (const rx of rutCenters) {
    const cg = cCtx.createLinearGradient(rx - 44, 0, rx + 44, 0);
    cg.addColorStop(0, 'rgba(54, 34, 18, 0)');
    cg.addColorStop(0.5, 'rgba(46, 28, 14, 0.42)');
    cg.addColorStop(1, 'rgba(54, 34, 18, 0)');
    cCtx.fillStyle = cg;
    cCtx.fillRect(rx - 44, 0, 88, size);

    const bgRut = bCtx.createLinearGradient(rx - 40, 0, rx + 40, 0);
    bgRut.addColorStop(0, 'rgba(130, 130, 130, 0)');
    bgRut.addColorStop(0.5, 'rgba(52, 52, 52, 0.72)');
    bgRut.addColorStop(1, 'rgba(130, 130, 130, 0)');
    bCtx.fillStyle = bgRut;
    bCtx.fillRect(rx - 40, 0, 80, size);

    // Compacted tire rut is slightly less rough (captures subtle sun sheen)
    const rg = rCtx.createLinearGradient(rx - 36, 0, rx + 36, 0);
    rg.addColorStop(0, 'rgba(180, 180, 180, 0)');
    rg.addColorStop(0.5, 'rgba(155, 155, 155, 0.55)');
    rg.addColorStop(1, 'rgba(180, 180, 180, 0)');
    rCtx.fillStyle = rg;
    rCtx.fillRect(rx - 36, 0, 72, size);
  }

  // Knobby tire imprint chevrons inside ruts
  bCtx.fillStyle = 'rgba(35, 35, 35, 0.35)';
  cCtx.fillStyle = 'rgba(38, 22, 10, 0.2)';
  for (let y = 0; y < size; y += 18) {
    for (const rx of [295, 705]) {
      cCtx.fillRect(rx - 14, y, 10, 6);
      cCtx.fillRect(rx + 4, y + 8, 10, 6);
      bCtx.fillRect(rx - 14, y, 10, 6);
      bCtx.fillRect(rx + 4, y + 8, 10, 6);
    }
  }

  // Natural soil mottling & damp earth patches
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 18 + rand() * 54;
    const dark = rand() > 0.45;
    cCtx.fillStyle = dark ? 'rgba(58, 38, 20, 0.16)' : 'rgba(166, 126, 84, 0.15)';
    cCtx.beginPath();
    cCtx.ellipse(x, y, r, r * (0.4 + rand() * 0.9), rand() * Math.PI, 0, Math.PI * 2);
    cCtx.fill();

    bCtx.fillStyle = dark ? 'rgba(95, 95, 95, 0.22)' : 'rgba(165, 165, 165, 0.22)';
    bCtx.beginPath();
    bCtx.arc(x, y, r * 0.7, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Fine grit, stones, pebbles, and pine needles on edges
  for (let i = 0; i < 18000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const t = rand();
    if (t < 0.44) {
      cCtx.fillStyle = 'rgba(48, 31, 17, 0.48)';
      const w = 2 + rand() * 3.5;
      cCtx.fillRect(x, y, w, w);
      bCtx.fillStyle = 'rgba(72, 72, 72, 0.5)';
      bCtx.fillRect(x, y, w, w);
    } else if (t < 0.8) {
      cCtx.fillStyle = 'rgba(176, 138, 96, 0.36)';
      const w = 2 + rand() * 2.5;
      cCtx.fillRect(x, y, w, w);
      bCtx.fillStyle = 'rgba(178, 178, 178, 0.42)';
      bCtx.fillRect(x, y, w, w);
    } else if (t < 0.94) {
      // Exposed gravel pebbles
      const rad = 1.6 + rand() * 3.4;
      const shade = 128 + Math.floor(rand() * 55);
      cCtx.fillStyle = `rgba(${shade}, ${shade - 6}, ${shade - 14}, 0.78)`;
      cCtx.beginPath();
      cCtx.arc(x, y, rad, 0, Math.PI * 2);
      cCtx.fill();

      bCtx.fillStyle = 'rgba(235, 235, 235, 0.8)';
      bCtx.beginPath();
      bCtx.arc(x, y, rad, 0, Math.PI * 2);
      bCtx.fill();

      rCtx.fillStyle = 'rgba(160, 160, 160, 0.6)';
      rCtx.beginPath();
      rCtx.arc(x, y, rad, 0, Math.PI * 2);
      rCtx.fill();
    } else {
      // Trailside fallen pine needles & twigs near shoulders
      if (x < 170 || x > size - 170) {
        cCtx.strokeStyle = rand() > 0.4 ? 'rgba(92, 62, 30, 0.68)' : 'rgba(68, 92, 38, 0.65)';
        cCtx.lineWidth = 1.5;
        cCtx.beginPath();
        cCtx.moveTo(x, y);
        const ang = rand() * Math.PI * 2;
        cCtx.lineTo(x + Math.cos(ang) * 10, y + Math.sin(ang) * 10);
        cCtx.stroke();
      }
    }
  }

  // Crisp downhill race boundary lime/chalk stripes
  cCtx.fillStyle = 'rgba(250, 204, 21, 0.56)';
  cCtx.fillRect(16, 0, 8, size);
  cCtx.fillRect(size - 24, 0, 8, size);

  return {
    map: finalizeTexture(colorCanvas, true, true, maxAniso),
    bumpMap: finalizeTexture(bumpCanvas, false, true, maxAniso),
    roughnessMap: finalizeTexture(roughCanvas, false, true, maxAniso),
  };
}

/**
 * Alpine Mountain Slope PBR Set (Forest moss, lush grass, rocky shale patches)
 */
export function createMountainSlopePbrTextures(maxAniso: number): PbrTextureSet {
  const size = 512;
  const rand = seededRandom(2025);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  cCtx.fillStyle = '#365f2e';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Large mossy & rocky shale patches
  for (let i = 0; i < 140; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 14 + rand() * 44;
    const p = rand();
    if (p < 0.45) {
      cCtx.fillStyle = 'rgba(72, 118, 48, 0.36)';
    } else if (p < 0.78) {
      cCtx.fillStyle = 'rgba(30, 56, 26, 0.38)';
    } else {
      cCtx.fillStyle = 'rgba(104, 92, 74, 0.42)';
    }
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();
  }

  for (let i = 0; i < 9500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rnd = rand();
    if (rnd < 0.48) {
      cCtx.fillStyle = 'rgba(84, 134, 54, 0.46)';
      bCtx.fillStyle = 'rgba(175, 175, 175, 0.5)';
    } else if (rnd < 0.8) {
      cCtx.fillStyle = 'rgba(28, 58, 24, 0.5)';
      bCtx.fillStyle = 'rgba(65, 65, 65, 0.5)';
    } else {
      cCtx.fillStyle = 'rgba(124, 112, 92, 0.5)';
      bCtx.fillStyle = 'rgba(215, 215, 215, 0.55)';
    }
    cCtx.fillRect(x, y, 3, 3);
    bCtx.fillRect(x, y, 3, 3);
  }

  return {
    map: finalizeTexture(colorCanvas, true, true, maxAniso),
    bumpMap: finalizeTexture(bumpCanvas, false, true, maxAniso),
  };
}

/**
 * Weathered Timber Plank PBR Set for Downhill Jump Ramps
 * Includes wood grain fibers, plank seams, bolts/nails, tire skid wear, and gold/black takeoff chevrons.
 */
export function createWeatheredWoodPbrTextures(maxAniso: number): PbrTextureSet {
  const size = 512;
  const rand = seededRandom(777);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  cCtx.fillStyle = '#7e5534';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  const plankH = 32;
  for (let y = 0; y < size; y += plankH) {
    const shade = (rand() - 0.5) * 24;
    const r = Math.min(255, Math.max(0, 128 + shade));
    const g = Math.min(255, Math.max(0, 86 + shade * 0.7));
    const b = Math.min(255, Math.max(0, 52 + shade * 0.5));
    cCtx.fillStyle = `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
    cCtx.fillRect(0, y, size, plankH - 3);

    // Deep dark gap between planks
    cCtx.fillStyle = '#2c180a';
    cCtx.fillRect(0, y + plankH - 3, size, 3);
    bCtx.fillStyle = '#181818';
    bCtx.fillRect(0, y + plankH - 3, size, 3);

    // Wood grain streaks
    for (let s = 0; s < 22; s++) {
      const gy = y + 2 + rand() * (plankH - 7);
      cCtx.fillStyle = rand() > 0.5 ? 'rgba(48, 28, 12, 0.24)' : 'rgba(182, 140, 96, 0.2)';
      cCtx.fillRect(0, gy, size, 1 + rand() * 1.5);
      bCtx.fillStyle = rand() > 0.5 ? 'rgba(65, 65, 65, 0.4)' : 'rgba(170, 170, 170, 0.35)';
      bCtx.fillRect(0, gy, size, 1.5);
    }

    // Steel nail/bolt heads near edges of planks
    for (const bx of [24, 52, size - 52, size - 24]) {
      cCtx.fillStyle = '#374151';
      cCtx.beginPath();
      cCtx.arc(bx, y + plankH * 0.45, 3, 0, Math.PI * 2);
      cCtx.fill();
      bCtx.fillStyle = '#eaeaea';
      bCtx.beginPath();
      bCtx.arc(bx, y + plankH * 0.45, 3, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  // Mud & knobby tire wear tracks down center of jump ramp
  for (const tx of [185, 325]) {
    const tg = cCtx.createLinearGradient(tx - 48, 0, tx + 48, 0);
    tg.addColorStop(0, 'rgba(34, 24, 16, 0)');
    tg.addColorStop(0.5, 'rgba(34, 24, 16, 0.42)');
    tg.addColorStop(1, 'rgba(34, 24, 16, 0)');
    cCtx.fillStyle = tg;
    cCtx.fillRect(tx - 48, 0, 96, size);
  }

  // Metallic gold & matte black hazard takeoff lip chevrons at top edge
  for (let x = 0; x < size; x += 48) {
    cCtx.fillStyle = (x / 48) % 2 === 0 ? '#eab308' : '#111827';
    cCtx.fillRect(x, 0, 48, 36);
    rCtx.fillStyle = '#828282';
    rCtx.fillRect(x, 0, 48, 36);
  }

  return {
    map: finalizeTexture(colorCanvas, true, false, maxAniso),
    bumpMap: finalizeTexture(bumpCanvas, false, false, maxAniso),
    roughnessMap: finalizeTexture(roughCanvas, false, false, maxAniso),
  };
}

/**
 * Alpine Granite & Mossy Rock PBR Set
 */
export function createGraniteRockPbrTextures(maxAniso: number): PbrTextureSet {
  const size = 256;
  const rand = seededRandom(909);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  cCtx.fillStyle = '#6f7376';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 4;
    const p = rand();
    if (p < 0.45) {
      cCtx.fillStyle = 'rgba(56, 60, 64, 0.55)';
      bCtx.fillStyle = 'rgba(42, 42, 42, 0.55)';
    } else if (p < 0.88) {
      cCtx.fillStyle = 'rgba(154, 152, 146, 0.48)';
      bCtx.fillStyle = 'rgba(208, 208, 208, 0.5)';
    } else {
      // Subtle alpine lichen/moss speckles
      cCtx.fillStyle = 'rgba(84, 108, 56, 0.42)';
      bCtx.fillStyle = 'rgba(148, 148, 148, 0.45)';
    }
    cCtx.fillRect(x, y, r, r);
    bCtx.fillRect(x, y, r, r);
  }

  // Sharp mineral fracture veins
  cCtx.strokeStyle = 'rgba(32, 34, 38, 0.5)';
  bCtx.strokeStyle = 'rgba(20, 20, 20, 0.7)';
  for (let i = 0; i < 16; i++) {
    cCtx.lineWidth = 1 + rand() * 1.6;
    bCtx.lineWidth = cCtx.lineWidth;
    let x = rand() * size;
    let y = rand() * size;
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(x, y);
    bCtx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rand() - 0.5) * 60;
      y += (rand() - 0.5) * 60;
      cCtx.lineTo(x, y);
      bCtx.lineTo(x, y);
    }
    cCtx.stroke();
    bCtx.stroke();
  }

  return {
    map: finalizeTexture(colorCanvas, true, true, maxAniso),
    bumpMap: finalizeTexture(bumpCanvas, false, true, maxAniso),
  };
}

/**
 * Rough Bark / Exposed Root PBR Texture Set
 */
export function createBarkPbrTextures(maxAniso: number): PbrTextureSet {
  const size = 256;
  const rand = seededRandom(555);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  cCtx.fillStyle = '#4e3522';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#7c7c7c';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 320; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 2 + rand() * 5;
    const h = 22 + rand() * 75;
    const dark = rand() > 0.45;
    cCtx.fillStyle = dark ? 'rgba(34, 21, 12, 0.55)' : 'rgba(108, 78, 50, 0.42)';
    cCtx.fillRect(x, y, w, h);
    bCtx.fillStyle = dark ? 'rgba(35, 35, 35, 0.65)' : 'rgba(200, 200, 200, 0.55)';
    bCtx.fillRect(x, y, w, h);
  }

  return {
    map: finalizeTexture(colorCanvas, true, true, maxAniso),
    bumpMap: finalizeTexture(bumpCanvas, false, true, maxAniso),
  };
}

/**
 * Pro MTB Knobby Tire Tread Bump + Sidewall Texture
 */
export function createTireTreadTextures(maxAniso: number): PbrTextureSet {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  cCtx.fillStyle = '#14161a';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(0, 0, size, size);

  // Subtle dusty brown-grey rubber sheen in tread grooves
  cCtx.fillStyle = '#25211d';
  for (let y = 0; y < size; y += 16) {
    cCtx.fillRect(0, y + 10, size, 5);
  }

  // Aggressive knobby center & side blocks
  for (let y = 0; y < size; y += 16) {
    cCtx.fillStyle = '#101215';
    bCtx.fillStyle = '#f0f0f0';
    // Center paddle blocks
    cCtx.fillRect(102, y + 2, 52, 9);
    bCtx.fillRect(102, y + 2, 52, 9);
    // Offset transition knobs
    cCtx.fillRect(62, y + 6, 26, 8);
    cCtx.fillRect(168, y + 6, 26, 8);
    bCtx.fillRect(62, y + 6, 26, 8);
    bCtx.fillRect(168, y + 6, 26, 8);
    // Shoulder cornering lugs
    cCtx.fillRect(22, y + 1, 28, 11);
    cCtx.fillRect(206, y + 1, 28, 11);
    bCtx.fillRect(22, y + 1, 28, 11);
    bCtx.fillRect(206, y + 1, 28, 11);
  }

  const map = finalizeTexture(colorCanvas, true, true, maxAniso);
  const bumpMap = finalizeTexture(bumpCanvas, false, true, maxAniso);
  map.repeat.set(1, 10);
  bumpMap.repeat.set(1, 10);
  return { map, bumpMap };
}

/**
 * Vented Stainless-Steel Disc Brake Rotor Texture (alpha cutout + radial brushed grain)
 */
export function createBrakeRotorTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Outer brushed steel braking track
  ctx.fillStyle = '#d1d5db';
  ctx.beginPath();
  ctx.arc(cx, cy, 122, 0, Math.PI * 2);
  ctx.fill();

  // Concentric wear rings
  ctx.strokeStyle = 'rgba(100, 110, 125, 0.45)';
  ctx.lineWidth = 2;
  for (let r = 82; r <= 118; r += 6) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Cut out center spider window & cooling vents
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const vx = cx + Math.cos(a) * 98;
    const vy = cy + Math.sin(a) * 98;
    ctx.beginPath();
    ctx.ellipse(vx, vy, 8, 3.2, a + 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Add inner metallic gold floating carrier arms back in
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = '#d4a11e';
  ctx.lineWidth = 10;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26);
    ctx.lineTo(cx + Math.cos(a + 0.22) * 80, cy + Math.sin(a + 0.22) * 80);
    ctx.stroke();
  }

  // Center lock hub ring
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.arc(cx, cy, 30, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas, true, false, maxAniso);
}

/**
 * Pro Downhill Cycling Jersey Texture (Carbon black / metallic gold or team accent with racing number)
 */
export function createRiderJerseyTexture(
  primaryHex: string,
  accentHex: string,
  riderNumber: string,
  maxAniso: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, size, size);

  // Breathable mesh fabric micro-pattern
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  for (let y = 0; y < size; y += 6) {
    for (let x = 0; x < size; x += 6) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Dynamic diagonal pro racing stripes
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.moveTo(0, 34);
  ctx.lineTo(size, 72);
  ctx.lineTo(size, 96);
  ctx.lineTo(0, 58);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.beginPath();
  ctx.moveTo(0, 62);
  ctx.lineTo(size, 100);
  ctx.lineTo(size, 108);
  ctx.lineTo(0, 70);
  ctx.closePath();
  ctx.fill();

  // Back number plate patch
  ctx.fillStyle = 'rgba(10, 12, 16, 0.82)';
  ctx.fillRect(68, 120, 120, 92);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(68, 120, 120, 92);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 58px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(riderNumber, 128, 168);

  return finalizeTexture(canvas, true, false, maxAniso);
}

/**
 * Start / Finish Arch Banner Texture (Matte Black & Metallic Gold Pro Arena style)
 */
export function createCheckeredBannerTexture(maxAniso: number, title: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 160);
  bg.addColorStop(0, '#0a0a0c');
  bg.addColorStop(0.5, '#18181b');
  bg.addColorStop(1, '#0a0a0c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 160);

  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#111827';
      ctx.fillRect(c * 32, r * 32, 32, 32);
      ctx.fillRect(1024 - (c + 1) * 32, r * 32, 32, 32);
    }
  }

  const goldGrad = ctx.createLinearGradient(128, 0, 896, 0);
  goldGrad.addColorStop(0, '#b45309');
  goldGrad.addColorStop(0.3, '#facc15');
  goldGrad.addColorStop(0.5, '#fef08a');
  goldGrad.addColorStop(0.7, '#eab308');
  goldGrad.addColorStop(1, '#b45309');
  ctx.fillStyle = goldGrad;
  ctx.fillRect(128, 0, 768, 14);
  ctx.fillRect(128, 146, 768, 14);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 54px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 512, 82);

  return finalizeTexture(canvas, true, false, maxAniso);
}

/**
 * Grounded Soft Contact Shadow Texture
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 14, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.32)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft Billowing Dust Cloud Sprite Texture for Tire Dust Trails
 */
export function createDustPuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRandom(88);

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(210, 178, 138, 0.85)');
  grad.addColorStop(0.45, 'rgba(182, 146, 106, 0.48)');
  grad.addColorStop(0.8, 'rgba(154, 122, 86, 0.14)');
  grad.addColorStop(1, 'rgba(154, 122, 86, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic cloud puffs
  for (let i = 0; i < 10; i++) {
    const px = 42 + rand() * 44;
    const py = 42 + rand() * 44;
    const pr = 12 + rand() * 18;
    const g2 = ctx.createRadialGradient(px, py, 2, px, py, pr);
    g2.addColorStop(0, 'rgba(225, 198, 160, 0.35)');
    g2.addColorStop(1, 'rgba(225, 198, 160, 0)');
    ctx.fillStyle = g2;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
