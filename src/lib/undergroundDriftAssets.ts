import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ============================================================================
// RADIAL SPEED MOTION BLUR SHADER (GPU POST-PROCESSING FOR TURBO / HIGH SPEED)
// ============================================================================

export const RadialMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0.0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.46) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform vec2 uCenter;
    varying vec2 vUv;

    void main() {
      if (uStrength <= 0.001) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      vec2 dir = vUv - uCenter;
      float dist = length(dir);
      // Keep center crisp while streaking the outer peripheral vision
      float radialWeight = smoothstep(0.14, 0.78, dist) * uStrength;
      vec2 stepVec = dir * radialWeight * 0.038;

      vec4 acc = vec4(0.0);
      acc += texture2D(tDiffuse, vUv) * 0.24;
      acc += texture2D(tDiffuse, vUv - stepVec * 0.5) * 0.20;
      acc += texture2D(tDiffuse, vUv - stepVec * 1.0) * 0.16;
      acc += texture2D(tDiffuse, vUv - stepVec * 1.6) * 0.13;
      acc += texture2D(tDiffuse, vUv - stepVec * 2.3) * 0.11;
      acc += texture2D(tDiffuse, vUv - stepVec * 3.1) * 0.09;
      acc += texture2D(tDiffuse, vUv - stepVec * 4.0) * 0.07;

      // Subtle electric blue/cyan chromatic edge shift during NOS warp
      float chroma = radialWeight * 0.009;
      float rCh = texture2D(tDiffuse, vUv + dir * chroma).r;
      float bCh = texture2D(tDiffuse, vUv - dir * chroma * 1.4).b;
      acc.r = mix(acc.r, rCh, 0.35 * min(1.0, uStrength * 1.4));
      acc.b = mix(acc.b, bCh, 0.45 * min(1.0, uStrength * 1.4));

      gl_FragColor = acc;
    }
  `,
};

// ============================================================================
// PROCEDURAL PBR NIGHT TEXTURES (WET ASPHALT, SKYSCRAPERS, NEON, SMOKE)
// ============================================================================

export interface WetAsphaltTextures {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export function createWetAsphaltTextures(maxAniso: number): WetAsphaltTextures {
  const size = 512;

  // 1) Albedo map: deep rain-soaked urban asphalt + tire wear grooves + drift marks + lane paint
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#12151d';
  ctx.fillRect(0, 0, size, size);

  // Dark wet rain puddle patches
  for (let i = 0; i < 18; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rx = 28 + Math.random() * 68;
    const ry = 42 + Math.random() * 110;
    const grad = ctx.createRadialGradient(px, py, 4, px, py, Math.max(rx, ry));
    grad.addColorStop(0, 'rgba(6, 9, 16, 0.72)');
    grad.addColorStop(0.65, 'rgba(10, 14, 24, 0.38)');
    grad.addColorStop(1, 'rgba(14, 18, 28, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dark rubber tire-wear grooves & baked street-drift skid arcs
  const drawGroove = (x0: number, x1: number) => {
    const g = ctx.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, 'rgba(4,5,9,0)');
    g.addColorStop(0.5, 'rgba(3,4,8,0.62)');
    g.addColorStop(1, 'rgba(4,5,9,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, x1 - x0, size);
  };
  drawGroove(86, 206);
  drawGroove(306, 426);

  // Subtle baked curved drift rubber streaks
  ctx.strokeStyle = 'rgba(5, 6, 9, 0.52)';
  ctx.lineWidth = 7;
  for (let i = 0; i < 6; i++) {
    const bx = 90 + (i % 3) * 145 + (Math.random() - 0.5) * 24;
    ctx.beginPath();
    ctx.moveTo(bx, 0);
    ctx.bezierCurveTo(bx + 26, size * 0.33, bx - 22, size * 0.66, bx + 6, size);
    ctx.stroke();
  }

  // Fine asphalt mineral aggregate sparkle under streetlights
  for (let i = 0; i < 8800; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const shade = 14 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgba(${shade},${shade + 3},${shade + 8},0.45)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp outer white street borders (reflective paint)
  ctx.fillStyle = 'rgba(226, 232, 240, 0.86)';
  ctx.fillRect(14, 0, 8, size);
  ctx.fillRect(size - 22, 0, 8, size);

  // Underground double-amber center lines
  ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
  for (let y = 10; y < size; y += 64) {
    ctx.fillRect(247, y, 6, 36);
    ctx.fillRect(259, y, 6, 36);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  // 2) Roughness map (linear): dark = mirror-like wet puddle (0.06), brighter = damp textured tarmac (0.58)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  rctx.fillStyle = 'rgb(142, 142, 142)'; // ~0.55 base damp tarmac
  rctx.fillRect(0, 0, size, size);

  // Glossy rain puddles (very low roughness -> crisp neon/headlight/city reflections!)
  for (let i = 0; i < 24; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rx = 24 + Math.random() * 75;
    const ry = 46 + Math.random() * 120;
    const grad = rctx.createRadialGradient(px, py, 6, px, py, Math.max(rx, ry));
    grad.addColorStop(0, 'rgb(14, 14, 14)'); // mirror-wet 0.055
    grad.addColorStop(0.55, 'rgb(34, 34, 34)'); // wet sheen 0.13
    grad.addColorStop(1, 'rgba(142, 142, 142, 0)');
    rctx.fillStyle = grad;
    rctx.beginPath();
    rctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    rctx.fill();
  }

  // Glossy damp tire channels reflect streetlights brightly
  rctx.fillStyle = 'rgba(42, 42, 42, 0.55)';
  rctx.fillRect(118, 0, 56, size);
  rctx.fillRect(338, 0, 56, size);

  // Micro-grain variation
  for (let i = 0; i < 5000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 90 + Math.floor(Math.random() * 90);
    rctx.fillStyle = `rgba(${v},${v},${v},0.25)`;
    rctx.fillRect(x, y, 2, 2);
  }

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;

  // 3) Subtle bump map for asphalt aggregate grain (smooth over puddles)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = 'rgb(128,128,128)';
  bctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const v = 96 + Math.floor(Math.random() * 64);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAniso;

  return { map, roughnessMap, bumpMap };
}

export interface NightBuildingTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export function createNightBuildingTextures(
  variant: 'glass' | 'steel' | 'concrete',
  maxAniso: number
): NightBuildingTextures {
  const wTotal = 256;
  const hTotal = 512;

  const albedo = document.createElement('canvas');
  albedo.width = wTotal;
  albedo.height = hTotal;
  const ctx = albedo.getContext('2d')!;

  const emissive = document.createElement('canvas');
  emissive.width = wTotal;
  emissive.height = hTotal;
  const ectx = emissive.getContext('2d')!;

  // Dark nocturnal skyscraper facade base
  ctx.fillStyle =
    variant === 'glass' ? '#09111f' : variant === 'steel' ? '#0f141e' : '#151822';
  ctx.fillRect(0, 0, wTotal, hTotal);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, wTotal, hTotal);

  const cols = variant === 'glass' ? 8 : 6;
  const rows = 18;
  const padX = 6;
  const padY = 6;
  const winW = (wTotal - padX * (cols + 1)) / cols;
  const winH = (hTotal - padY * (rows + 1)) / rows;

  const warmColors = ['#fde68a', '#fbbf24', '#fed7aa', '#fef3c7'];
  const coolColors = ['#7dd3fc', '#bae6fd', '#c7d2fe', '#e0f2fe'];
  const neonColors = ['#22d3ee', '#f472b6', '#a855f7'];

  for (let r = 0; r < rows; r++) {
    // Architectural floor slab divider
    ctx.fillStyle = '#050811';
    ctx.fillRect(0, r * (winH + padY), wTotal, 4);

    // Some floors are full office strips lit together
    const floorBias = Math.random() > 0.68 ? 0.32 : 0;

    for (let c = 0; c < cols; c++) {
      const x = padX + c * (winW + padX);
      const y = padY + r * (winH + padY);
      const roll = Math.random() + floorBias;

      if (roll > 0.62) {
        let winColor: string;
        if (r === rows - 1 && Math.random() > 0.45) {
          // Ground-floor urban neon shopfront glow
          winColor = neonColors[Math.floor(Math.random() * neonColors.length)];
        } else if (Math.random() > 0.42) {
          winColor = warmColors[Math.floor(Math.random() * warmColors.length)];
        } else {
          winColor = coolColors[Math.floor(Math.random() * coolColors.length)];
        }
        ctx.fillStyle = winColor;
        ctx.fillRect(x, y, winW, winH);

        // Emissive window light with realistic interior blinds/shading gradient
        const grad = ectx.createLinearGradient(x, y, x, y + winH);
        grad.addColorStop(0, winColor);
        grad.addColorStop(0.65, winColor);
        grad.addColorStop(1, 'rgba(0,0,0,0.45)');
        ectx.fillStyle = grad;
        ectx.fillRect(x, y, winW, winH);
      } else {
        // Dark reflective unlit glass
        ctx.fillStyle = variant === 'glass' ? '#0f1c33' : '#111827';
        ctx.fillRect(x, y, winW, winH);
      }
    }
  }

  // Rooftop horizontal neon architectural crown accent
  const crownHex = variant === 'glass' ? '#06b6d4' : variant === 'steel' ? '#f43f5e' : '#f59e0b';
  ctx.fillStyle = crownHex;
  ctx.fillRect(0, 2, wTotal, 6);
  ectx.fillStyle = crownHex;
  ectx.fillRect(0, 2, wTotal, 6);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const emissiveMap = new THREE.CanvasTexture(emissive);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = maxAniso;

  return { map, emissiveMap };
}

export function createNightSkyDomeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Midnight Underground city sky with urban neon light-pollution horizon
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#02040c');
  grad.addColorStop(0.28, '#050a1c');
  grad.addColorStop(0.45, '#0d1430');
  grad.addColorStop(0.54, '#1b1636'); // subtle purple/magenta urban smog glow
  grad.addColorStop(0.61, '#0c1f38'); // cyan metropolitan horizon glow
  grad.addColorStop(0.72, '#060a14');
  grad.addColorStop(1.0, '#03050a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle stars in upper night sky
  for (let i = 0; i < 240; i++) {
    const sx = Math.random() * 1024;
    const sy = Math.random() * 210;
    const r = Math.random() > 0.85 ? 1.5 : 0.9;
    const a = 0.25 + Math.random() * 0.65;
    ctx.fillStyle = `rgba(220, 236, 255, ${a})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft cool full-moon glow behind nocturnal mist
  const moonGrad = ctx.createRadialGradient(740, 118, 6, 740, 118, 125);
  moonGrad.addColorStop(0, 'rgba(235, 246, 255, 0.96)');
  moonGrad.addColorStop(0.14, 'rgba(186, 218, 255, 0.55)');
  moonGrad.addColorStop(0.45, 'rgba(72, 118, 198, 0.16)');
  moonGrad.addColorStop(1, 'rgba(14, 24, 52, 0)');
  ctx.fillStyle = moonGrad;
  ctx.fillRect(600, 0, 280, 250);

  // Volumetric nocturnal cloud bands catching city neon glow underneath
  for (let i = 0; i < 42; i++) {
    const cx = Math.random() * 1024;
    const cy = 115 + Math.random() * 140;
    const rx = 40 + Math.random() * 75;
    const ry = 8 + Math.random() * 14;
    ctx.fillStyle =
      i % 2 === 0
        ? `rgba(30, 48, 86, ${0.14 + Math.random() * 0.14})`
        : `rgba(56, 32, 78, ${0.12 + Math.random() * 0.12})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createNightGroundTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0e131d';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(30, 41, 59, 0.45)';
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

  for (let i = 0; i < 5000; i++) {
    const s = 14 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgba(${s},${s + 4},${s + 10},0.35)`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(44, 44);
  tex.anisotropy = maxAniso;
  return tex;
}

export function createUndergroundGantryTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#050812';
  ctx.fillRect(0, 0, 1024, 160);

  // Checkered racing flags on both ends
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#090d16';
      ctx.fillRect(c * 32, r * 32, 32, 32);
      ctx.fillRect(1024 - (c + 1) * 32, r * 32, 32, 32);
    }
  }

  // Dual electric cyan & racing magenta neon border strips
  ctx.fillStyle = '#06b6d4';
  ctx.fillRect(128, 0, 768, 10);
  ctx.fillStyle = '#ec4899';
  ctx.fillRect(128, 150, 768, 10);

  ctx.shadowColor = '#06b6d4';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 50px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('UNDERGROUND DRIFT · NIGHT GP', 512, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createNeonBillboardTexture(
  title: string,
  subtitle: string,
  primaryHex: string,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#070a14';
  ctx.fillRect(0, 0, 512, 192);

  ctx.strokeStyle = primaryHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 176);

  ctx.shadowColor = primaryHex;
  ctx.shadowBlur = 22;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 58px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 78);

  ctx.fillStyle = primaryHex;
  ctx.font = '800 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, 256, 140);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createSmokePuffTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  // Multi-lobe billowing tire smoke cloud puff
  ctx.clearRect(0, 0, 128, 128);
  const lobes = [
    { x: 64, y: 64, r: 52, a: 0.45 },
    { x: 48, y: 58, r: 38, a: 0.35 },
    { x: 80, y: 60, r: 36, a: 0.35 },
    { x: 62, y: 78, r: 36, a: 0.32 },
  ];
  for (const l of lobes) {
    const g = ctx.createRadialGradient(l.x, l.y, 4, l.x, l.y, l.r);
    g.addColorStop(0, `rgba(232, 238, 248, ${l.a})`);
    g.addColorStop(0.55, `rgba(195, 206, 224, ${l.a * 0.52})`);
    g.addColorStop(1, 'rgba(160, 174, 196, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCameraFlashTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.18, 'rgba(220, 240, 255, 0.92)');
  g.addColorStop(0.45, 'rgba(120, 195, 255, 0.34)');
  g.addColorStop(1, 'rgba(80, 140, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle horizontal + vertical camera lens flash cross-flare
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fillRect(10, 62, 108, 4);
  ctx.fillRect(62, 14, 4, 100);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// COMPOSITE JDM TUNED DRIFT SPORTS CAR BUILDER (24+ ARTICULATED PARTS)
// ============================================================================

export interface JdmCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontWheelPivots: THREE.Group[];
  wheelMeshes: THREE.Group[];
  brakeLightMat: THREE.MeshStandardMaterial;
  nitroFlames: THREE.Group;
  nitroOuterMeshes: THREE.Mesh[];
  nitroInnerMeshes: THREE.Mesh[];
  nitroLight: THREE.PointLight | null;
  backfireFlames: THREE.Group;
  backfireMeshes: THREE.Mesh[];
  underglowMat: THREE.MeshBasicMaterial;
  drsFlap?: THREE.Mesh;
  rainLightMat?: THREE.MeshStandardMaterial;
  proceduralBodyHolder?: THREE.Group;
  externalModelHolder?: THREE.Group;
}

export function createJdmDriftCarRig(
  primaryColor: number,
  accentColor: number,
  underglowColor: number,
  shadowTex: THREE.Texture,
  enableShadows: boolean,
  isPlayer: boolean
): JdmCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const externalModelHolder = new THREE.Group();
  externalModelHolder.visible = false;
  root.add(externalModelHolder);

  // Grounded contact shadow plane right beneath the car
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 6.2),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.085;
  root.add(contactShadow);

  // Subtle JDM Street-Tuner Neon Underglow reflection pool on wet asphalt
  const underglowMat = new THREE.MeshBasicMaterial({
    color: underglowColor,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const underglowPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 5.1), underglowMat);
  underglowPlane.rotation.x = -Math.PI / 2;
  underglowPlane.position.y = 0.092;
  root.add(underglowPlane);

  // Metallic reflective clearcoat JDM body paint (PBR MeshPhysicalMaterial)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    metalness: 0.82,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.55,
  });

  // Racing JDM livery / caliper / endplate accent
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    metalness: 0.48,
    roughness: 0.22,
    clearcoat: 0.95,
    clearcoatRoughness: 0.06,
  });

  // Exposed weave matte carbon fiber (hood, splitter, skirts, diffuser, GT aerofoil)
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x10141c,
    metalness: 0.38,
    roughness: 0.44,
  });

  // Deep tinted reflective cabin glass
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x050912,
    metalness: 0.96,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.8,
  });

  // Brushed aluminum / titanium (front-mount intercooler, exhaust cannons, wing mounts)
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xdbe5f2,
    metalness: 0.96,
    roughness: 0.14,
  });

  // Burnt-blue titanium exhaust tips
  const burntTipMat = new THREE.MeshStandardMaterial({
    color: 0x60a5fa,
    metalness: 0.95,
    roughness: 0.16,
  });

  const exhaustInnerMat = new THREE.MeshStandardMaterial({
    color: 0x06080e,
    roughness: 0.9,
    metalness: 0.2,
  });

  // Intense white-cyan JDM projector LED headlights
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdcf4ff,
    emissiveIntensity: 5.5,
    roughness: 0.08,
  });

  // Iconic JDM Quad-Ring Afterburner LED Tail Lights (blazes crimson when braking)
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff1728,
    emissiveIntensity: 1.5,
    roughness: 0.14,
  });

  // JDM Bronze/Gold TE37 forged 6-spoke wheel finish
  const bronzeRimMat = new THREE.MeshStandardMaterial({
    color: 0xc29248,
    metalness: 0.88,
    roughness: 0.22,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x101218,
    roughness: 0.88,
    metalness: 0.05,
  });

  const setShadow = (m: THREE.Object3D) => {
    m.castShadow = enableShadows;
    m.receiveShadow = enableShadows;
  };

  // 1. Widebody JDM Coupe Main Lower Chassis (Nose points +Z)
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.48, 4.56), paintMat);
  chassis.position.set(0, 0.54, 0.02);
  setShadow(chassis);
  bodyGroup.add(chassis);

  // 2. Carbon Fiber Vented Hood & Aggressive JDM Front Fascia
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.24, 1.56), carbonMat);
  hood.position.set(0, 0.72, 1.44);
  hood.rotation.x = 0.09;
  setShadow(hood);
  bodyGroup.add(hood);

  // Sculpted hood power-bulge & turbo heat-extractor vents
  const hoodScoop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.07, 0.58), paintMat);
  hoodScoop.position.set(0, 0.85, 1.38);
  hoodScoop.rotation.x = 0.09;
  bodyGroup.add(hoodScoop);

  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.34, 0.56), paintMat);
  frontBumper.position.set(0, 0.44, 2.16);
  setShadow(frontBumper);
  bodyGroup.add(frontBumper);

  // Deep front mesh grille + visible metallic Front-Mount Intercooler (FMIC)
  const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.24, 0.14), exhaustInnerMat);
  frontGrille.position.set(0, 0.38, 2.41);
  bodyGroup.add(frontGrille);

  const intercooler = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.2, 0.12), titaniumMat);
  intercooler.position.set(0, 0.37, 2.43);
  bodyGroup.add(intercooler);

  // 3. Carbon Front Splitter, Side Dive Canards & Extended Side Skirts
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.07, 0.68), carbonMat);
  splitter.position.set(0, 0.22, 2.26);
  setShadow(splitter);
  bodyGroup.add(splitter);

  for (const side of [-1, 1]) {
    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.34), carbonMat);
    canard.position.set(side * 1.12, 0.34, 2.14);
    canard.rotation.z = side * 0.28;
    bodyGroup.add(canard);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 2.74), carbonMat);
    skirt.position.set(side * 1.09, 0.25, -0.02);
    bodyGroup.add(skirt);

    // Widebody riveted JDM fender flares front & rear
    const fFlare = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 1.36), paintMat);
    fFlare.position.set(side * 0.92, 0.68, 1.4);
    setShadow(fFlare);
    bodyGroup.add(fFlare);

    const rFlare = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.44, 1.88), paintMat);
    rFlare.position.set(side * 0.94, 0.72, -1.16);
    setShadow(rFlare);
    bodyGroup.add(rFlare);

    // Subtle metallic side drift stripe decal
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, 2.45), accentMat);
    stripe.position.set(side * 1.06, 0.52, -0.02);
    bodyGroup.add(stripe);

    // Aerodynamic JDM bullet side mirrors
    const mStalk = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.08), carbonMat);
    mStalk.position.set(side * 1.06, 0.94, 0.48);
    bodyGroup.add(mStalk);
    const mCap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.18), paintMat);
    mCap.position.set(side * 1.17, 0.99, 0.44);
    bodyGroup.add(mCap);
  }

  // 4. Sculpted JDM Coupe Fastback Cabin & Smoked Glass
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.46, 1.98), glassMat);
  cabin.position.set(0, 1.02, -0.18);
  setShadow(cabin);
  bodyGroup.add(cabin);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 0.78), glassMat);
  windshield.position.set(0, 0.94, 0.74);
  windshield.rotation.x = 0.54;
  bodyGroup.add(windshield);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 0.84), glassMat);
  rearGlass.position.set(0, 0.95, -1.24);
  rearGlass.rotation.x = -0.44;
  bodyGroup.add(rearGlass);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.1, 1.36), paintMat);
  roof.position.set(0, 1.26, -0.22);
  setShadow(roof);
  bodyGroup.add(roof);

  // Rear trunk decklid
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.22, 0.94), paintMat);
  trunk.position.set(0, 0.78, -1.84);
  setShadow(trunk);
  bodyGroup.add(trunk);

  // 5. Tall Dual-Plane JDM Carbon GT Aerofoil (Wing) with Swan-Neck Mounts
  const strutGeo = new THREE.BoxGeometry(0.07, 0.62, 0.28);
  for (const sx of [-0.58, 0.58]) {
    const strut = new THREE.Mesh(strutGeo, titaniumMat);
    strut.position.set(sx, 1.18, -2.06);
    strut.rotation.x = -0.14;
    bodyGroup.add(strut);
  }

  const mainWing = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.07, 0.42), carbonMat);
  mainWing.position.set(0, 1.48, -2.14);
  mainWing.rotation.x = 0.14;
  setShadow(mainWing);
  bodyGroup.add(mainWing);

  const gurneyFlap = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.05, 0.1), accentMat);
  gurneyFlap.position.set(0, 1.54, -2.32);
  bodyGroup.add(gurneyFlap);

  const endplateGeo = new THREE.BoxGeometry(0.06, 0.34, 0.56);
  for (const ex of [-1.16, 1.16]) {
    const plate = new THREE.Mesh(endplateGeo, accentMat);
    plate.position.set(ex, 1.46, -2.14);
    bodyGroup.add(plate);
  }

  // 6. Aggressive Rear Diffuser + Twin Oversized Burnt-Titanium JDM Cannon Exhausts
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.28, 0.36), carbonMat);
  diffuser.position.set(0, 0.32, -2.28);
  bodyGroup.add(diffuser);

  const finGeo = new THREE.BoxGeometry(0.04, 0.24, 0.4);
  for (const fx of [-0.74, -0.22, 0.22, 0.74]) {
    const fin = new THREE.Mesh(finGeo, carbonMat);
    fin.position.set(fx, 0.28, -2.3);
    bodyGroup.add(fin);
  }

  const exhaustX = [-0.62, -0.34, 0.34, 0.62];
  const pipeGeo = new THREE.CylinderGeometry(0.088, 0.096, 0.38, 14);
  pipeGeo.rotateX(Math.PI / 2);
  const tipGeo = new THREE.CylinderGeometry(0.092, 0.092, 0.09, 14);
  tipGeo.rotateX(Math.PI / 2);
  const boreGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.08, 12);
  boreGeo.rotateX(Math.PI / 2);

  for (const ex of exhaustX) {
    const pipe = new THREE.Mesh(pipeGeo, titaniumMat);
    pipe.position.set(ex, 0.38, -2.38);
    bodyGroup.add(pipe);

    const tip = new THREE.Mesh(tipGeo, burntTipMat);
    tip.position.set(ex, 0.38, -2.53);
    bodyGroup.add(tip);

    const bore = new THREE.Mesh(boreGeo, exhaustInnerMat);
    bore.position.set(ex, 0.38, -2.55);
    bodyGroup.add(bore);
  }

  // 7. Sharp JDM Projector LED Headlights + Volumetric Road Light Beams
  const headHousingGeo = new THREE.BoxGeometry(0.56, 0.14, 0.18);
  const beamConeGeo = new THREE.ConeGeometry(2.6, 17, 16, 1, true);
  beamConeGeo.rotateX(-Math.PI / 2);
  beamConeGeo.translate(0, 0, 8.5);
  const beamConeMat = new THREE.MeshBasicMaterial({
    color: 0xcbeeff,
    transparent: true,
    opacity: 0.11,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(headHousingGeo, headlightMat);
    head.position.set(side * 0.72, 0.64, 2.26);
    head.rotation.y = -side * 0.18;
    bodyGroup.add(head);

    // Volumetric glowing headlight cone slicing through night fog
    const beam = new THREE.Mesh(beamConeGeo, beamConeMat);
    beam.position.set(side * 0.7, 0.62, 2.35);
    beam.rotation.x = 0.06;
    beam.rotation.y = -side * 0.04;
    bodyGroup.add(beam);
  }

  // Active real-time SpotLight headlights on the player's car illuminating wet asphalt ahead
  if (isPlayer) {
    const spot = new THREE.SpotLight(0xdff5ff, 34, 78, Math.PI / 4.2, 0.55, 1.45);
    spot.position.set(0, 0.95, 2.25);
    spot.target.position.set(0, 0.1, 24);
    bodyGroup.add(spot);
    bodyGroup.add(spot.target);
  }

  // 8. Signature JDM Quad-Ring Afterburner LED Tail Lights + Center Light Strip
  const ringGeo = new THREE.TorusGeometry(0.125, 0.032, 8, 18);
  for (const tx of [-0.74, -0.44, 0.44, 0.74]) {
    const ring = new THREE.Mesh(ringGeo, brakeLightMat);
    ring.position.set(tx, 0.72, -2.31);
    bodyGroup.add(ring);
  }
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.05, 0.06), brakeLightMat);
  tailBar.position.set(0, 0.72, -2.31);
  bodyGroup.add(tailBar);

  // 9. Blazing Blue NOS Exhaust Plasma Cones + Dynamic Blue Rear PointLight
  const nitroFlames = new THREE.Group();
  nitroFlames.visible = false;
  bodyGroup.add(nitroFlames);

  const outerFlameMat = new THREE.MeshBasicMaterial({
    color: 0x0284c7,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const midFlameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const innerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xf0f9ff,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const outerGeo = new THREE.ConeGeometry(0.18, 2.35, 10);
  outerGeo.rotateX(-Math.PI / 2);
  outerGeo.translate(0, 0, -1.16);

  const innerGeo = new THREE.ConeGeometry(0.09, 1.35, 8);
  innerGeo.rotateX(-Math.PI / 2);
  innerGeo.translate(0, 0, -0.68);

  const nitroOuterMeshes: THREE.Mesh[] = [];
  const nitroInnerMeshes: THREE.Mesh[] = [];

  for (const xPos of exhaustX) {
    const outer = new THREE.Mesh(outerGeo, outerFlameMat);
    outer.position.set(xPos, 0.38, -2.54);
    nitroFlames.add(outer);
    nitroOuterMeshes.push(outer);

    const mid = new THREE.Mesh(innerGeo, midFlameMat);
    mid.position.set(xPos, 0.38, -2.54);
    mid.scale.set(1.3, 1.3, 1.2);
    nitroFlames.add(mid);
    nitroOuterMeshes.push(mid);

    const inner = new THREE.Mesh(innerGeo, innerFlameMat);
    inner.position.set(xPos, 0.38, -2.54);
    nitroFlames.add(inner);
    nitroInnerMeshes.push(inner);
  }

  let nitroLight: THREE.PointLight | null = null;
  if (isPlayer) {
    nitroLight = new THREE.PointLight(0x38bdf8, 0, 18, 1.7);
    nitroLight.position.set(0, 0.55, -3.1);
    bodyGroup.add(nitroLight);
  }

  // 10. Exhaust Backfire Pop Flashes (fiery orange bursts on gear shifts / throttle lift)
  const backfireFlames = new THREE.Group();
  backfireFlames.visible = false;
  bodyGroup.add(backfireFlames);

  const bfMat = new THREE.MeshBasicMaterial({
    color: 0xff6b00,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const bfCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const bfOuterGeo = new THREE.ConeGeometry(0.15, 0.95, 8);
  bfOuterGeo.rotateX(-Math.PI / 2);
  bfOuterGeo.translate(0, 0, -0.46);
  const bfCoreGeo = new THREE.ConeGeometry(0.08, 0.52, 8);
  bfCoreGeo.rotateX(-Math.PI / 2);
  bfCoreGeo.translate(0, 0, -0.25);

  const backfireMeshes: THREE.Mesh[] = [];
  for (const xPos of exhaustX) {
    const o = new THREE.Mesh(bfOuterGeo, bfMat);
    o.position.set(xPos, 0.38, -2.54);
    backfireFlames.add(o);
    backfireMeshes.push(o);

    const c = new THREE.Mesh(bfCoreGeo, bfCoreMat);
    c.position.set(xPos, 0.38, -2.54);
    backfireFlames.add(c);
    backfireMeshes.push(c);
  }

  // 11. 4 Articulated Deep-Dish 6-Spoke TE37 Bronze JDM Wheels + Red Brake Calipers
  const wheelPositions: Array<{ x: number; z: number; isFront: boolean; side: number }> = [
    { x: 1.09, z: 1.42, isFront: true, side: 1 },
    { x: -1.09, z: 1.42, isFront: true, side: -1 },
    { x: 1.11, z: -1.36, isFront: false, side: 1 },
    { x: -1.11, z: -1.36, isFront: false, side: -1 },
  ];

  const frontWheelPivots: THREE.Group[] = [];
  const wheelMeshes: THREE.Group[] = [];

  const tireGeo = new THREE.CylinderGeometry(0.41, 0.41, 0.37, 22);
  tireGeo.rotateZ(Math.PI / 2);
  const rimBarrelGeo = new THREE.CylinderGeometry(0.285, 0.285, 0.39, 18);
  rimBarrelGeo.rotateZ(Math.PI / 2);
  const lipGeo = new THREE.TorusGeometry(0.295, 0.02, 8, 24);
  lipGeo.rotateY(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.38, 0.54, 0.068);
  const hubGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.42, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.12, 0.22, 0.14);
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    metalness: 0.45,
    roughness: 0.3,
  });

  for (const wp of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, 0.41, wp.z);
    root.add(pivot);

    // Non-spinning red brake caliper tucked behind rim
    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(-wp.side * 0.04, 0.06, -0.15);
    pivot.add(caliper);

    const spinGroup = new THREE.Group();
    pivot.add(spinGroup);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    setShadow(tire);
    spinGroup.add(tire);

    const barrel = new THREE.Mesh(rimBarrelGeo, bronzeRimMat);
    spinGroup.add(barrel);

    const lip = new THREE.Mesh(lipGeo, titaniumMat);
    lip.position.x = wp.side * 0.185;
    spinGroup.add(lip);

    // 6-spoke TE37 JDM wheel star
    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(spokeGeo, bronzeRimMat);
      spoke.rotation.x = (s / 3) * Math.PI;
      spinGroup.add(spoke);
    }

    const hub = new THREE.Mesh(hubGeo, carbonMat);
    spinGroup.add(hub);

    wheelMeshes.push(spinGroup);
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
    nitroLight,
    backfireFlames,
    backfireMeshes,
    underglowMat,
    proceduralBodyHolder: bodyGroup,
    externalModelHolder,
  };
}

// ============================================================================
// ANIMATED START-LINE REFEREE (COMPOSITE ARTICULATED HUMANOID WITH FLAGS)
// ============================================================================

export interface StarterRefereeRig {
  root: THREE.Group;
  torso: THREE.Group;
  leftShoulder: THREE.Group;
  rightShoulder: THREE.Group;
  leftFlag: THREE.Mesh;
  rightFlag: THREE.Mesh;
  baseX: number;
  baseZ: number;
  retreatOffset: number;
}

export function createStarterRefereeRig(
  x: number,
  z: number,
  facingYaw: number,
  checkTex: THREE.Texture
): StarterRefereeRig {
  const root = new THREE.Group();
  root.position.set(x, 0.08, z);
  root.rotation.y = facingYaw;

  const darkPantsMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
  const vestMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.65,
    metalness: 0.15,
  });
  const neonStripeMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xeab308,
    emissiveIntensity: 1.4,
    roughness: 0.3,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd6a17c, roughness: 0.65 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.25 });
  const flagMat = new THREE.MeshStandardMaterial({
    map: checkTex,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.25,
    side: THREE.DoubleSide,
    roughness: 0.45,
  });

  // Legs (grounded at y = 0)
  const legGeo = new THREE.CylinderGeometry(0.1, 0.085, 0.88, 10);
  const legL = new THREE.Mesh(legGeo, darkPantsMat);
  legL.position.set(-0.15, 0.44, 0);
  root.add(legL);
  const legR = legL.clone();
  legR.position.x = 0.15;
  root.add(legR);

  // Upper body pivot for dramatic countdown lean & launch motion
  const torso = new THREE.Group();
  torso.position.set(0, 0.88, 0);
  root.add(torso);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.26), vestMat);
  chest.position.set(0, 0.31, 0);
  torso.add(chest);

  // High-visibility race marshal reflective bands
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.28), neonStripeMat);
  band.position.set(0, 0.26, 0);
  torso.add(band);

  // Head + Racing Cap
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 12), skinMat);
  head.position.set(0, 0.78, 0);
  torso.add(head);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.17, 0.1, 12), capMat);
  cap.position.set(0, 0.88, 0);
  torso.add(cap);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.16), capMat);
  visor.position.set(0, 0.85, 0.14);
  torso.add(visor);

  // Articulated Left & Right Arms holding checkered racing starter flags
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.31, 0.56, 0);
    torso.add(shoulder);

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.058, 0.62, 8), vestMat);
    arm.position.set(0, -0.28, 0);
    shoulder.add(arm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), skinMat);
    hand.position.set(0, -0.6, 0);
    shoulder.add(hand);

    // Flag stick extending from hand
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 6), poleMat);
    stick.position.set(0, -0.95, 0.18);
    stick.rotation.x = 0.42;
    shoulder.add(stick);

    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.44), flagMat);
    flag.position.set(side * 0.28, -1.16, 0.36);
    flag.rotation.y = side * 0.2;
    shoulder.add(flag);

    return { shoulder, flag };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  return {
    root,
    torso,
    leftShoulder: leftArm.shoulder,
    rightShoulder: rightArm.shoulder,
    leftFlag: leftArm.flag,
    rightFlag: rightArm.flag,
    baseX: x,
    baseZ: z,
    retreatOffset: 0,
  };
}

export function updateStarterReferee(
  rig: StarterRefereeRig,
  stage: 'waiting' | '3' | '2' | '1' | 'go',
  elapsed: number,
  dt: number
) {
  let targetLeftZ = 0.25;
  let targetRightZ = -0.25;
  let targetArmX = -0.2;
  let targetTorsoX = 0;
  let targetRetreat = 0;

  if (stage === 'waiting') {
    // Idle hype wave at the starting line
    targetLeftZ = 0.32 + Math.sin(elapsed * 3.2) * 0.14;
    targetRightZ = -2.45 + Math.sin(elapsed * 5.2) * 0.26;
    targetArmX = -0.25;
  } else if (stage === '3') {
    // Raises right flag high
    targetLeftZ = 1.65;
    targetRightZ = -2.75;
    targetArmX = -0.35;
    targetTorsoX = 0.06;
  } else if (stage === '2') {
    // Raises BOTH flags high overhead
    targetLeftZ = 2.78;
    targetRightZ = -2.78;
    targetArmX = -0.45;
    targetTorsoX = 0.1;
  } else if (stage === '1') {
    // Maximum tension overhead, ready to drop!
    targetLeftZ = 2.98 + Math.sin(elapsed * 18) * 0.06;
    targetRightZ = -2.98 - Math.sin(elapsed * 18) * 0.06;
    targetArmX = -0.58;
    targetTorsoX = 0.18;
  } else {
    // GO! Whips both flags sharply downward and steps aside safely
    targetLeftZ = 0.45;
    targetRightZ = -0.45;
    targetArmX = 0.92;
    targetTorsoX = 0.26;
    targetRetreat = 2.6;
  }

  const speed = stage === 'go' ? 18 : 9;
  rig.leftShoulder.rotation.z = THREE.MathUtils.damp(rig.leftShoulder.rotation.z, targetLeftZ, speed, dt);
  rig.rightShoulder.rotation.z = THREE.MathUtils.damp(rig.rightShoulder.rotation.z, targetRightZ, speed, dt);
  rig.leftShoulder.rotation.x = THREE.MathUtils.damp(rig.leftShoulder.rotation.x, targetArmX, speed, dt);
  rig.rightShoulder.rotation.x = THREE.MathUtils.damp(rig.rightShoulder.rotation.x, targetArmX, speed, dt);
  rig.torso.rotation.x = THREE.MathUtils.damp(rig.torso.rotation.x, targetTorsoX, 8, dt);

  // Subtle flag fabric flutter in the night breeze
  const flutter = Math.sin(elapsed * 13) * 0.22;
  rig.leftFlag.rotation.y = -0.2 + flutter;
  rig.rightFlag.rotation.y = 0.2 - flutter;

  // Smooth step back toward the sidewalk barrier once race starts
  rig.retreatOffset = THREE.MathUtils.damp(rig.retreatOffset, targetRetreat, 3.2, dt);
  rig.root.position.x = rig.baseX + rig.retreatOffset;
}

// ============================================================================
// CROWD SPECTATORS BEHIND BARRIERS + CAMERA FLASHES SYSTEM
// ============================================================================

interface SpectatorSpot {
  x: number;
  z: number;
  yaw: number;
  phase: number;
  heightScale: number;
}

interface FlashSlot {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
}

export interface CrowdFlashSystem {
  torsoInst: THREE.InstancedMesh;
  headInst: THREE.InstancedMesh;
  spots: SpectatorSpot[];
  flashes: FlashSlot[];
  flashLightA: THREE.PointLight;
  flashLightB: THREE.PointLight;
  nextFlashTimer: number;
  dummy: THREE.Object3D;
}

export function createCrowdAndFlashes(
  scene: THREE.Scene,
  samples: Array<{ x: number; z: number; tx: number; tz: number; nx: number; nz: number }>,
  railOffset: number,
  isSoftwareGl: boolean
): CrowdFlashSystem {
  const spots: SpectatorSpot[] = [];

  // Place cheering street-race spectators along Start/Finish straight + dramatic drift corners
  const crowdZones: Array<[number, number, number]> = [
    [samples.length - 18, samples.length - 1, 1], // Start grid approach
    [0, 26, 1], // Main start/finish grandstand
    [52, 82, 2], // Turn 1 drift apex
    [176, 204, 2], // S-Chicane crowd
    [292, 322, 2], // Hairpin spectators
  ];

  for (const [startIdx, endIdx, step] of crowdZones) {
    for (let i = startIdx; i <= endIdx; i += step) {
      const s = samples[i % samples.length];
      const yaw = Math.atan2(s.tx, s.tz);
      for (const side of [-1, 1]) {
        // Two staggered rows of spectators behind the protective barrier on the sidewalk
        for (let row = 0; row < 2; row++) {
          const lateral = railOffset + 1.55 + row * 1.15 + (Math.random() - 0.5) * 0.35;
          const along = (Math.random() - 0.5) * 1.8;
          spots.push({
            x: s.x + s.nx * lateral * side + s.tx * along,
            z: s.z + s.nz * lateral * side + s.tz * along,
            yaw: yaw + (side === -1 ? Math.PI / 2 : -Math.PI / 2),
            phase: Math.random() * Math.PI * 2,
            heightScale: 0.88 + Math.random() * 0.24,
          });
        }
      }
    }
  }

  const torsoGeo = new THREE.CapsuleGeometry(0.24, 0.68, 4, 8);
  const headGeo = new THREE.SphereGeometry(0.16, 8, 8);

  const torsoMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.08 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xd8a888, roughness: 0.68 });

  const torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, spots.length);
  const headInst = new THREE.InstancedMesh(headGeo, headMat, spots.length);
  torsoInst.frustumCulled = false;
  headInst.frustumCulled = false;

  const jacketPalette = [
    0x1e293b, 0x334155, 0x991b1b, 0x0f766e, 0x1d4ed8, 0x7e22ce, 0xb45309, 0x3f3f46, 0xbe185d,
  ];
  const color = new THREE.Color();
  const dummy = new THREE.Object3D();

  spots.forEach((sp, idx) => {
    color.setHex(jacketPalette[idx % jacketPalette.length]);
    torsoInst.setColorAt(idx, color);

    dummy.position.set(sp.x, 0.72 * sp.heightScale, sp.z);
    dummy.rotation.set(0, sp.yaw, 0);
    dummy.scale.set(1, sp.heightScale, 1);
    dummy.updateMatrix();
    torsoInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(sp.x, 1.44 * sp.heightScale, sp.z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    headInst.setMatrixAt(idx, dummy.matrix);
  });
  torsoInst.instanceMatrix.needsUpdate = true;
  if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;
  headInst.instanceMatrix.needsUpdate = true;
  scene.add(torsoInst, headInst);

  // Camera Flash Sprite Pool + Dynamic Flash PointLights
  const flashTex = createCameraFlashTexture();
  const flashes: FlashSlot[] = [];
  for (let i = 0; i < 16; i++) {
    const mat = new THREE.SpriteMaterial({
      map: flashTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    scene.add(sprite);
    flashes.push({ sprite, life: 0, maxLife: 0.14 });
  }

  const flashLightA = new THREE.PointLight(0xe0f2fe, 0, isSoftwareGl ? 1 : 28, 1.8);
  const flashLightB = new THREE.PointLight(0xffffff, 0, isSoftwareGl ? 1 : 28, 1.8);
  if (!isSoftwareGl) {
    scene.add(flashLightA, flashLightB);
  }

  return {
    torsoInst,
    headInst,
    spots,
    flashes,
    flashLightA,
    flashLightB,
    nextFlashTimer: 0.12,
    dummy,
  };
}

export function updateCrowdAndFlashes(
  sys: CrowdFlashSystem,
  elapsed: number,
  dt: number,
  playerX: number,
  playerZ: number,
  excitedBoost: boolean
) {
  // Animate cheering crowd bounce (fast batch transform update)
  const dummy = sys.dummy;
  for (let i = 0; i < sys.spots.length; i++) {
    const sp = sys.spots[i];
    const bounce = Math.abs(Math.sin(elapsed * 5.2 + sp.phase)) * (excitedBoost ? 0.18 : 0.1);
    dummy.position.set(sp.x, 0.72 * sp.heightScale + bounce, sp.z);
    dummy.rotation.set(0, sp.yaw, 0);
    dummy.scale.set(1, sp.heightScale, 1);
    dummy.updateMatrix();
    sys.torsoInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(sp.x, 1.44 * sp.heightScale + bounce, sp.z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    sys.headInst.setMatrixAt(i, dummy.matrix);
  }
  sys.torsoInst.instanceMatrix.needsUpdate = true;
  sys.headInst.instanceMatrix.needsUpdate = true;

  // Decay active camera flashes
  let activeLightA = 0;
  let activeLightB = 0;
  for (let i = 0; i < sys.flashes.length; i++) {
    const f = sys.flashes[i];
    if (f.life > 0) {
      f.life = Math.max(0, f.life - dt);
      const frac = f.life / f.maxLife;
      const mat = f.sprite.material as THREE.SpriteMaterial;
      mat.opacity = Math.pow(frac, 0.65);
      const sc = 1.6 + (1 - frac) * 2.2;
      f.sprite.scale.set(sc, sc, 1);
      if (f.life <= 0) {
        f.sprite.visible = false;
      } else if (i % 2 === 0 && frac > activeLightA) {
        activeLightA = frac;
        sys.flashLightA.position.copy(f.sprite.position);
      } else if (i % 2 === 1 && frac > activeLightB) {
        activeLightB = frac;
        sys.flashLightB.position.copy(f.sprite.position);
      }
    }
  }
  sys.flashLightA.intensity = activeLightA * 18;
  sys.flashLightB.intensity = activeLightB * 18;

  // Spawn staccato camera flashes near the player car (or at the start line during countdown)
  sys.nextFlashTimer -= dt;
  if (sys.nextFlashTimer <= 0 && sys.spots.length > 0) {
    sys.nextFlashTimer = excitedBoost
      ? 0.05 + Math.random() * 0.11
      : 0.11 + Math.random() * 0.24;

    const freeSlot = sys.flashes.find((f) => f.life <= 0);
    if (freeSlot) {
      // Pick a spectator within ~75m of the car for visible camera flashes
      let chosen: SpectatorSpot | null = null;
      for (let attempt = 0; attempt < 10; attempt++) {
        const cand = sys.spots[Math.floor(Math.random() * sys.spots.length)];
        const d2 = (cand.x - playerX) ** 2 + (cand.z - playerZ) ** 2;
        if (d2 < 78 * 78) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) {
        chosen = sys.spots[Math.floor(Math.random() * Math.min(70, sys.spots.length))];
      }
      freeSlot.maxLife = 0.09 + Math.random() * 0.09;
      freeSlot.life = freeSlot.maxLife;
      freeSlot.sprite.position.set(chosen.x, 1.55 * chosen.heightScale, chosen.z);
      freeSlot.sprite.visible = true;
      (freeSlot.sprite.material as THREE.SpriteMaterial).opacity = 1;
      freeSlot.sprite.scale.set(1.8, 1.8, 1);
    }
  }
}

// ============================================================================
// REALISTIC TIRE SMOKE PARTICLE POOL & LIVE DRIFT SKID MARKS
// ============================================================================

interface SmokeParticle {
  sprite: THREE.Sprite;
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
  growRate: number;
}

export class TireSmokeSystem {
  private particles: SmokeParticle[] = [];
  private cursor = 0;
  private emitAccum = 0;
  private texture: THREE.CanvasTexture;

  constructor(scene: THREE.Scene, maxParticles = 140) {
    this.texture = createSmokePuffTexture();
    for (let i = 0; i < maxParticles; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.texture,
        color: 0xdbe4f0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      scene.add(sprite);
      this.particles.push({
        sprite,
        active: false,
        life: 0,
        maxLife: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        baseScale: 0.8,
        growRate: 2.2,
      });
    }
  }

  public emitFromRearTires(
    carX: number,
    carY: number,
    carZ: number,
    heading: number,
    carVx: number,
    carVz: number,
    intensity: number,
    dt: number,
    tintHex = 0xdbe4f0
  ) {
    if (intensity <= 0.05) return;
    this.emitAccum += dt * (24 + intensity * 48);
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);

    while (this.emitAccum >= 1) {
      this.emitAccum -= 1;
      for (const side of [-1, 1]) {
        const p = this.particles[this.cursor];
        this.cursor = (this.cursor + 1) % this.particles.length;

        const wx = carX - fx * 1.4 + rx * side * 1.05 + (Math.random() - 0.5) * 0.28;
        const wz = carZ - fz * 1.4 + rz * side * 1.05 + (Math.random() - 0.5) * 0.28;
        p.active = true;
        p.maxLife = 0.65 + Math.random() * 0.55;
        p.life = p.maxLife;
        p.vx = carVx * 0.14 + (Math.random() - 0.5) * 1.8;
        p.vy = 0.75 + Math.random() * 1.15;
        p.vz = carVz * 0.14 + (Math.random() - 0.5) * 1.8;
        p.baseScale = 0.65 + intensity * 0.65;
        p.growRate = 2.4 + intensity * 2.2;

        p.sprite.position.set(wx, Math.max(0.24, carY + 0.18), wz);
        p.sprite.scale.set(p.baseScale, p.baseScale, 1);
        const mat = p.sprite.material as THREE.SpriteMaterial;
        mat.color.setHex(tintHex);
        mat.opacity = 0.45 * intensity;
        p.sprite.visible = true;
      }
    }
  }

  public update(dt: number) {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const age = 1 - p.life / p.maxLife;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      p.vx *= Math.exp(-2.2 * dt);
      p.vz *= Math.exp(-2.2 * dt);
      p.vy *= Math.exp(-1.1 * dt);

      const scale = p.baseScale + age * p.growRate;
      p.sprite.scale.set(scale, scale, 1);
      const mat = p.sprite.material as THREE.SpriteMaterial;
      mat.opacity = Math.sin((1 - age) * Math.PI * 0.5) * 0.48;
    }
  }

  public dispose() {
    this.texture.dispose();
  }
}

export class TireSkidMarksSystem {
  private mesh: THREE.InstancedMesh;
  private cursor = 0;
  private maxMarks: number;
  private dummy = new THREE.Object3D();
  private lastX = 0;
  private lastZ = 0;
  private hasLast = false;

  constructor(scene: THREE.Scene, maxMarks = 240) {
    this.maxMarks = maxMarks;
    const geo = new THREE.PlaneGeometry(0.42, 1.55);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x05060a,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxMarks);
    this.mesh.frustumCulled = false;
    // Hide all instances initially below ground
    this.dummy.position.set(0, -100, 0);
    this.dummy.scale.set(0.001, 0.001, 0.001);
    this.dummy.updateMatrix();
    for (let i = 0; i < maxMarks; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }

  public layDriftMarks(
    carX: number,
    carY: number,
    carZ: number,
    heading: number,
    active: boolean
  ) {
    if (!active) {
      this.hasLast = false;
      return;
    }
    if (this.hasLast && Math.hypot(carX - this.lastX, carZ - this.lastZ) < 1.15) {
      return;
    }
    this.lastX = carX;
    this.lastZ = carZ;
    this.hasLast = true;

    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);

    for (const side of [-1, 1]) {
      const wx = carX - fx * 1.38 + rx * side * 1.07;
      const wz = carZ - fz * 1.38 + rz * side * 1.07;
      this.dummy.position.set(wx, Math.max(0.088, carY + 0.025), wz);
      this.dummy.rotation.set(0, heading, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(this.cursor, this.dummy.matrix);
      this.cursor = (this.cursor + 1) % this.maxMarks;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ============================================================================
// PROCEDURAL NOCTURNAL CITY HDRI ENVIRONMENT MAP (GTA 6 / MONACO NIGHT REFLECTIONS)
// ============================================================================

export function createNightCityHdriEnvironment(
  renderer: THREE.WebGLRenderer
): { envRT: THREE.WebGLRenderTarget; pmrem: THREE.PMREMGenerator } {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x040712);

  // Overhead cool night sky & horizon rim strips for crisp reflections across Ferrari clearcoat & helmet visor
  const overheadStripGeo = new THREE.PlaneGeometry(36, 3.2);
  const lightColors = [0xffffff, 0xffe4b5, 0x38bdf8, 0xf43f5e, 0xfacc15, 0xa855f7];

  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    const dist = 24;
    const col = lightColors[i % lightColors.length];
    const stripMat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
    });
    const strip = new THREE.Mesh(overheadStripGeo, stripMat);
    strip.position.set(Math.cos(angle) * dist, 11 + (i % 3) * 3, Math.sin(angle) * dist);
    strip.lookAt(0, 2, 0);
    envScene.add(strip);
  }

  // Bright overhead stadium/street floodlights right above the car for glossy clearcoat streaks
  const topLightGeo = new THREE.PlaneGeometry(42, 4.5);
  const topLightMat = new THREE.MeshBasicMaterial({ color: 0xeef6ff, side: THREE.DoubleSide });
  for (let z = -18; z <= 18; z += 12) {
    const bar = new THREE.Mesh(topLightGeo, topLightMat);
    bar.position.set(0, 22, z);
    bar.rotation.x = Math.PI / 2;
    envScene.add(bar);
  }

  // Neon horizon reflection ring (Las Vegas / Monaco skyline)
  const neonGeo = new THREE.BoxGeometry(10, 5.5, 0.5);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = 30;
    const mat = new THREE.MeshBasicMaterial({
      color: i % 3 === 0 ? 0xff1e2d : i % 3 === 1 ? 0x06b6d4 : 0xf59e0b,
    });
    const panel = new THREE.Mesh(neonGeo, mat);
    panel.position.set(Math.cos(a) * r, 3.8 + (i % 2) * 2.4, Math.sin(a) * r);
    panel.lookAt(0, 3.8, 0);
    envScene.add(panel);
  }

  const envRT = pmrem.fromScene(envScene, 0.03);
  envScene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  });
  return { envRT, pmrem };
}

// ============================================================================
// FORMULA 1 FERRARI SF-24 3D CAR RIG + SUPABASE GLTFLOADER (BOX3 NORMALIZED)
// ============================================================================

export interface F1CarRig extends JdmCarRig {
  drsFlap: THREE.Mesh;
  rainLightMat: THREE.MeshStandardMaterial;
  proceduralBodyHolder: THREE.Group;
  externalModelHolder: THREE.Group;
  helmetMat: THREE.MeshPhysicalMaterial;
}

export function createFerrariF1CarRig(
  primaryColor: number,
  accentColor: number,
  underglowColor: number,
  shadowTex: THREE.Texture,
  enableShadows: boolean,
  isPlayer: boolean
): F1CarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const proceduralBodyHolder = new THREE.Group();
  bodyGroup.add(proceduralBodyHolder);

  const externalModelHolder = new THREE.Group();
  externalModelHolder.visible = false;
  bodyGroup.add(externalModelHolder);

  // Grounded contact shadow beneath the 5m F1 chassis
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 5.8),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.88,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.075;
  root.add(contactShadow);

  // Subtle floor ground-effect neon bounce (kept realistic for F1)
  const underglowMat = new THREE.MeshBasicMaterial({
    color: underglowColor,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const underglowPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.15, 4.9), underglowMat);
  underglowPlane.rotation.x = -Math.PI / 2;
  underglowPlane.position.y = 0.082;
  root.add(underglowPlane);

  // GTA 6 / Ferrari F1 PBR Clearcoat Metallic Livery Material (exact spec: clearcoat 1.0, clearcoatRoughness 0.05, metalness 0.75)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    metalness: 0.75,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.85,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    metalness: 0.55,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.5,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x11151d,
    metalness: 0.42,
    roughness: 0.36,
  });

  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xdbe5f2,
    metalness: 0.94,
    roughness: 0.16,
  });

  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: isPlayer ? 0xfacc15 : 0xe2e8f0,
    metalness: 0.72,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 2.0,
  });

  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x050914,
    metalness: 0.98,
    roughness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 2.2,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x0e1015,
    roughness: 0.85,
    metalness: 0.06,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    metalness: 0.82,
    roughness: 0.24,
  });

  const pirelliStripeMat = new THREE.MeshBasicMaterial({
    color: isPlayer ? 0xef4444 : 0xfacc15, // Pirelli P-Zero Red Soft (Player) vs Yellow Medium (Rival)
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff1122,
    emissiveIntensity: 1.8,
    roughness: 0.14,
  });

  // Blinking FIA Rear Rain / ERS Harvest Light
  const rainLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xff0022,
    emissiveIntensity: 3.5,
    roughness: 0.1,
  });

  const setShadow = (m: THREE.Object3D) => {
    m.castShadow = enableShadows;
    m.receiveShadow = enableShadows;
  };

  // 1. Carbon Ground-Effect Venturi Floor (~4.6m long, 1.75m wide, hugging the wet asphalt)
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.07, 4.15), carbonMat);
  floor.position.set(0, 0.17, -0.05);
  setShadow(floor);
  proceduralBodyHolder.add(floor);

  // Floor edge aero fences
  for (const side of [-1, 1]) {
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 2.6), accentMat);
    edge.position.set(side * 0.88, 0.22, -0.1);
    proceduralBodyHolder.add(edge);
  }

  // 2. Central Monocoque Chassis & Sculpted Tapered F1 Nose Cone (Nose points +Z, Total length ~5.05m)
  const monocoque = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.44, 2.45), paintMat);
  monocoque.position.set(0, 0.46, 0.28);
  setShadow(monocoque);
  proceduralBodyHolder.add(monocoque);

  const noseMid = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.28, 1.35), paintMat);
  noseMid.position.set(0, 0.39, 1.68);
  noseMid.rotation.x = 0.09;
  setShadow(noseMid);
  proceduralBodyHolder.add(noseMid);

  const noseTip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.72), paintMat);
  noseTip.position.set(0, 0.29, 2.38);
  noseTip.rotation.x = 0.12;
  setShadow(noseTip);
  proceduralBodyHolder.add(noseTip);

  // Ferrari Yellow/White Nose Stripe Accent
  const noseStripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 1.55), accentMat);
  noseStripe.position.set(0, 0.56, 1.48);
  noseStripe.rotation.x = 0.09;
  proceduralBodyHolder.add(noseStripe);

  // 3. Multi-Element F1 Carbon Front Wing + Vertical Endplates
  const frontWingMain = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.06, 0.46), carbonMat);
  frontWingMain.position.set(0, 0.18, 2.48);
  setShadow(frontWingMain);
  proceduralBodyHolder.add(frontWingMain);

  const frontWingFlap = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.05, 0.28), paintMat);
  frontWingFlap.position.set(0, 0.24, 2.32);
  frontWingFlap.rotation.x = 0.26;
  proceduralBodyHolder.add(frontWingFlap);

  for (const side of [-1, 1]) {
    const fwEndplate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.58), paintMat);
    fwEndplate.position.set(side * 1.02, 0.29, 2.42);
    proceduralBodyHolder.add(fwEndplate);

    const fwPylon = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.24), carbonMat);
    fwPylon.position.set(side * 0.15, 0.24, 2.35);
    proceduralBodyHolder.add(fwPylon);
  }

  // 4. Sculpted Aerodynamic Sidepods with Undercut Radiator Intakes
  for (const side of [-1, 1]) {
    const sidepod = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 1.98), paintMat);
    sidepod.position.set(side * 0.62, 0.47, -0.22);
    setShadow(sidepod);
    proceduralBodyHolder.add(sidepod);

    const intakeDark = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.16), carbonMat);
    intakeDark.position.set(side * 0.62, 0.52, 0.74);
    proceduralBodyHolder.add(intakeDark);

    const podStripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.09, 1.86), accentMat);
    podStripe.position.set(side * 0.91, 0.53, -0.22);
    proceduralBodyHolder.add(podStripe);

    // Tapered rear engine coke-bottle bodywork
    const cokeBottle = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 1.15), paintMat);
    cokeBottle.position.set(side * 0.42, 0.45, -1.48);
    cokeBottle.rotation.y = side * -0.18;
    proceduralBodyHolder.add(cokeBottle);

    // Aerodynamic F1 side mirrors
    const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.06), carbonMat);
    mirrorArm.position.set(side * 0.52, 0.74, 0.55);
    proceduralBodyHolder.add(mirrorArm);
    const mirrorPod = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.12), paintMat);
    mirrorPod.position.set(side * 0.66, 0.76, 0.53);
    proceduralBodyHolder.add(mirrorPod);
  }

  // 5. Overhead Engine Cover, Roll-Hoop Airbox Intake & Dorsal Shark Fin
  const engineCover = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.42, 1.75), paintMat);
  engineCover.position.set(0, 0.74, -0.96);
  engineCover.rotation.x = -0.1;
  setShadow(engineCover);
  proceduralBodyHolder.add(engineCover);

  const airbox = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.46), paintMat);
  airbox.position.set(0, 1.0, -0.26);
  proceduralBodyHolder.add(airbox);

  const airboxHole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.12), carbonMat);
  airboxHole.position.set(0, 1.0, -0.04);
  proceduralBodyHolder.add(airboxHole);

  // T-Cam broadcast camera pod on top of airbox
  const tCamStalk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.08), carbonMat);
  tCamStalk.position.set(0, 1.16, -0.22);
  proceduralBodyHolder.add(tCamStalk);
  const tCamBar = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.09), accentMat);
  tCamBar.position.set(0, 1.24, -0.22);
  proceduralBodyHolder.add(tCamBar);

  // Dorsal Shark Fin
  const sharkFin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 1.32), paintMat);
  sharkFin.position.set(0, 0.94, -1.22);
  proceduralBodyHolder.add(sharkFin);

  // 6. Open Cockpit, Driver Helmet (Reflective Visor) & Titanium Halo Protection
  const cockpitRecess = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.85), carbonMat);
  cockpitRecess.position.set(0, 0.66, 0.25);
  proceduralBodyHolder.add(cockpitRecess);

  const driverHelmet = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 16), helmetMat);
  driverHelmet.position.set(0, 0.85, 0.14);
  setShadow(driverHelmet);
  proceduralBodyHolder.add(driverHelmet);

  const helmetVisor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.11, 0.16), visorMat);
  helmetVisor.position.set(0, 0.86, 0.26);
  proceduralBodyHolder.add(helmetVisor);

  // Halo curved protection loop + central titanium pillar
  const haloPillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.26, 0.1), carbonMat);
  haloPillar.position.set(0, 0.82, 0.68);
  haloPillar.rotation.x = -0.35;
  proceduralBodyHolder.add(haloPillar);

  const haloLoop = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.042, 10, 22, Math.PI * 1.22),
    carbonMat
  );
  haloLoop.rotation.x = Math.PI / 2 - 0.12;
  haloLoop.rotation.z = -Math.PI * 0.11;
  haloLoop.position.set(0, 0.91, 0.28);
  proceduralBodyHolder.add(haloLoop);

  // 7. Tall F1 Rear Wing + Articulated DRS Flap + Rear Wing Endplates
  const wingPylon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.66, 0.24), carbonMat);
  wingPylon.position.set(0, 0.72, -2.06);
  proceduralBodyHolder.add(wingPylon);

  const rwMain = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.07, 0.34), carbonMat);
  rwMain.position.set(0, 0.98, -2.14);
  rwMain.rotation.x = 0.18;
  setShadow(rwMain);
  proceduralBodyHolder.add(rwMain);

  // Articulated DRS Flap (opens flat when DRS/ERS active!)
  const drsFlap = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.06, 0.24), paintMat);
  drsFlap.position.set(0, 1.12, -2.24);
  drsFlap.rotation.x = 0.48;
  setShadow(drsFlap);
  proceduralBodyHolder.add(drsFlap);

  for (const side of [-1, 1]) {
    const rwPlate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.56, 0.58), paintMat);
    rwPlate.position.set(side * 0.61, 0.94, -2.16);
    setShadow(rwPlate);
    proceduralBodyHolder.add(rwPlate);

    // Vertical FIA Endplate LED Tail Strip
    const endplateLed = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.36, 0.04), brakeLightMat);
    endplateLed.position.set(side * 0.61, 0.92, -2.45);
    proceduralBodyHolder.add(endplateLed);
  }

  // 8. Rear Diffuser + Central F1 Exhaust Pipe + Blinking FIA Red Rain/ERS Light
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.26, 0.42), carbonMat);
  diffuser.position.set(0, 0.28, -2.16);
  proceduralBodyHolder.add(diffuser);

  const exhaustPipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.095, 0.38, 14).rotateX(Math.PI / 2),
    titaniumMat
  );
  exhaustPipe.position.set(0, 0.49, -2.26);
  proceduralBodyHolder.add(exhaustPipe);

  // Central FIA Rear Rain / Battery Harvest Blinking LED Box
  const rainLightBox = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.19, 0.08), rainLightMat);
  rainLightBox.position.set(0, 0.34, -2.38);
  bodyGroup.add(rainLightBox);

  // Subtle front LED night-race beam (mounted on nose tip for nocturnal street visibility)
  if (isPlayer) {
    const spot = new THREE.SpotLight(0xeef8ff, 38, 86, Math.PI / 4.0, 0.55, 1.4);
    spot.position.set(0, 0.85, 2.3);
    spot.target.position.set(0, 0.1, 26);
    bodyGroup.add(spot);
    bodyGroup.add(spot.target);
  }

  // 9. Blue & Orange Exhaust Flames (ERS/Turbo Boost + Shift Backfire)
  const nitroFlames = new THREE.Group();
  nitroFlames.visible = false;
  bodyGroup.add(nitroFlames);

  const outerFlameMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const innerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const outerGeo = new THREE.ConeGeometry(0.16, 2.1, 10);
  outerGeo.rotateX(-Math.PI / 2);
  outerGeo.translate(0, 0, -1.05);

  const innerGeo = new THREE.ConeGeometry(0.085, 1.25, 8);
  innerGeo.rotateX(-Math.PI / 2);
  innerGeo.translate(0, 0, -0.62);

  const nitroOuterMeshes: THREE.Mesh[] = [];
  const nitroInnerMeshes: THREE.Mesh[] = [];

  for (const fxOff of [-0.07, 0.07]) {
    const o = new THREE.Mesh(outerGeo, outerFlameMat);
    o.position.set(fxOff, 0.49, -2.42);
    nitroFlames.add(o);
    nitroOuterMeshes.push(o);

    const inn = new THREE.Mesh(innerGeo, innerFlameMat);
    inn.position.set(fxOff, 0.49, -2.42);
    nitroFlames.add(inn);
    nitroInnerMeshes.push(inn);
  }

  let nitroLight: THREE.PointLight | null = null;
  if (isPlayer) {
    nitroLight = new THREE.PointLight(0x38bdf8, 0, 20, 1.5);
    nitroLight.position.set(0, 0.6, -3.1);
    bodyGroup.add(nitroLight);
  }

  const backfireFlames = new THREE.Group();
  backfireFlames.visible = false;
  bodyGroup.add(backfireFlames);

  const bfMat = new THREE.MeshBasicMaterial({
    color: 0xff6a00,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const bfGeo = new THREE.ConeGeometry(0.15, 1.05, 8);
  bfGeo.rotateX(-Math.PI / 2);
  bfGeo.translate(0, 0, -0.52);

  const backfireMeshes: THREE.Mesh[] = [];
  const bfMain = new THREE.Mesh(bfGeo, bfMat);
  bfMain.position.set(0, 0.49, -2.42);
  backfireFlames.add(bfMain);
  backfireMeshes.push(bfMain);

  // 10. Carbon Double-Wishbone Suspension Arms + 4 Exposed Open-Wheel Pirelli P-Zero Slicks
  const armGeo = new THREE.BoxGeometry(0.76, 0.045, 0.09);
  for (const [ax, az] of [
    [-0.58, 1.56],
    [0.58, 1.56],
    [-0.58, -1.56],
    [0.58, -1.56],
  ]) {
    const upperArm = new THREE.Mesh(armGeo, carbonMat);
    upperArm.position.set(ax, 0.46, az);
    proceduralBodyHolder.add(upperArm);
    const lowerArm = new THREE.Mesh(armGeo, carbonMat);
    lowerArm.position.set(ax, 0.28, az);
    proceduralBodyHolder.add(lowerArm);
  }

  const wheelPositions: Array<{ x: number; z: number; isFront: boolean; side: number; width: number }> = [
    { x: 0.96, z: 1.56, isFront: true, side: 1, width: 0.36 },
    { x: -0.96, z: 1.56, isFront: true, side: -1, width: 0.36 },
    { x: 0.98, z: -1.56, isFront: false, side: 1, width: 0.46 },
    { x: -0.98, z: -1.56, isFront: false, side: -1, width: 0.46 },
  ];

  const frontWheelPivots: THREE.Group[] = [];
  const wheelMeshes: THREE.Group[] = [];

  const pirelliRingGeo = new THREE.TorusGeometry(0.285, 0.017, 8, 28);
  pirelliRingGeo.rotateY(Math.PI / 2);

  for (const wp of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, 0.37, wp.z);
    proceduralBodyHolder.add(pivot);

    const spinGroup = new THREE.Group();
    pivot.add(spinGroup);

    const tGeo = new THREE.CylinderGeometry(0.37, 0.37, wp.width, 22);
    tGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tGeo, tireMat);
    setShadow(tire);
    spinGroup.add(tire);

    const rGeo = new THREE.CylinderGeometry(0.24, 0.24, wp.width + 0.015, 16);
    rGeo.rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(rGeo, rimMat);
    spinGroup.add(rim);

    // Signature Pirelli P-Zero Colored Sidewall Ring
    const ring = new THREE.Mesh(pirelliRingGeo, pirelliStripeMat);
    ring.position.x = wp.side * (wp.width * 0.5 + 0.005);
    spinGroup.add(ring);

    const nutGeo = new THREE.CylinderGeometry(0.055, 0.055, wp.width + 0.04, 10);
    nutGeo.rotateZ(Math.PI / 2);
    const nut = new THREE.Mesh(nutGeo, accentMat);
    spinGroup.add(nut);

    wheelMeshes.push(spinGroup);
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
    nitroLight,
    backfireFlames,
    backfireMeshes,
    underglowMat,
    drsFlap,
    rainLightMat,
    proceduralBodyHolder,
    externalModelHolder,
    helmetMat,
  };
}

/**
 * Loads an external Ferrari F1 .glb/.gltf model from Supabase Storage using GLTFLoader,
 * automatically computes its Box3 to scale it to ~5.0m length, centers X/Z, places tires
 * strictly on y = 0, and upgrades car paint to GTA 6 PBR MeshPhysicalMaterial clearcoat.
 * Safely keeps the procedural Ferrari F1 model active if the URL is a placeholder or non-GLB.
 */
export function attachSupabaseF1GltfModel(
  rig: JdmCarRig,
  modelUrl: string | null | undefined,
  enableShadows: boolean,
  targetLength = 5.0,
  onStatus?: (status: 'loaded' | 'fallback', message: string) => void
): void {
  const cleanUrl = (modelUrl || '').trim();
  if (
    !cleanUrl ||
    cleanUrl.includes('COLE_SEU_LINK') ||
    !/\.(glb|gltf)(\?.*)?$/i.test(cleanUrl)
  ) {
    onStatus?.('fallback', 'Usando modelo 3D PBR integrado');
    return;
  }

  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');

  loader.load(
    cleanUrl,
    (gltf) => {
      const model = gltf.scene;
      // 1. Measure bounding box (Box3)
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxHorizontal = Math.max(size.x, size.z, 0.001);
      // Orient longest axis along +Z if model was exported along X
      if (size.x > size.z * 1.15) {
        model.rotation.y = Math.PI / 2;
      }

      // 2. Scale proportionally to ~4.6-5.0 meters length
      const scale = targetLength / maxHorizontal;
      model.scale.setScalar(scale);

      // Recompute Box3 after rotation & scaling so bottom tires sit strictly at y = 0
      model.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(model);
      const scaledCenter = new THREE.Vector3();
      scaledBox.getCenter(scaledCenter);

      model.position.x -= scaledCenter.x;
      model.position.z -= scaledCenter.z;
      model.position.y -= scaledBox.min.y;

      // 3. Upgrade PBR materials (GTA 6 clearcoat 1.0, clearcoatRoughness 0.05, metalness 0.8)
      model.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.castShadow = enableShadows;
          mesh.receiveShadow = enableShadows;

          const upgradeMat = (mat: THREE.Material): THREE.Material => {
            const std = mat as THREE.MeshStandardMaterial;
            if (!std || !std.color) return mat;
            const name = (mat.name || mesh.name || '').toLowerCase();
            const isRubberOrCarbon =
              name.includes('tire') ||
              name.includes('tyre') ||
              name.includes('rubber') ||
              name.includes('carbon') ||
              name.includes('wheel');
            if (isRubberOrCarbon) return mat;

            return new THREE.MeshPhysicalMaterial({
              color: std.color.clone(),
              map: std.map ?? null,
              normalMap: std.normalMap ?? null,
              roughnessMap: std.roughnessMap ?? null,
              metalness: 0.8,
              roughness: 0.14,
              clearcoat: 1.0,
              clearcoatRoughness: 0.05,
              envMapIntensity: 1.9,
            });
          };

          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map(upgradeMat);
          } else if (mesh.material) {
            mesh.material = upgradeMat(mesh.material);
          }
        }
      });

      if (rig.externalModelHolder) {
        rig.externalModelHolder.clear();
        rig.externalModelHolder.add(model);
        rig.externalModelHolder.visible = true;
      }
      if (rig.proceduralBodyHolder) {
        rig.proceduralBodyHolder.visible = false;
      }
      onStatus?.('loaded', 'Modelo 3D (.glb) carregado via Supabase!');
    },
    undefined,
    () => {
      onStatus?.('fallback', 'Fallback ativo: modelo 3D PBR de alta precisão');
    }
  );
}

// ============================================================================
// GOLDEN TITANIUM UNDERBODY SPARKS SYSTEM (F1 SKID BLOCK AT HIGH SPEED)
// ============================================================================

interface SparkParticle {
  mesh: THREE.Mesh;
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
}

export class UnderbodySparksSystem {
  private sparks: SparkParticle[] = [];
  private cursor = 0;
  private emitAccum = 0;
  private geo: THREE.BoxGeometry;
  private mat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, maxSparks = 110) {
    this.geo = new THREE.BoxGeometry(0.032, 0.032, 0.42);
    this.mat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    for (let i = 0; i < maxSparks; i++) {
      const mesh = new THREE.Mesh(this.geo, this.mat);
      mesh.visible = false;
      scene.add(mesh);
      this.sparks.push({
        mesh,
        active: false,
        life: 0,
        maxLife: 0.35,
        vx: 0,
        vy: 0,
        vz: 0,
      });
    }
  }

  public emit(
    carX: number,
    carY: number,
    carZ: number,
    heading: number,
    speedMs: number,
    intensity: number,
    dt: number
  ) {
    if (intensity <= 0.05) return;
    this.emitAccum += dt * (45 + intensity * 120);
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);

    while (this.emitAccum >= 1) {
      this.emitAccum -= 1;
      const s = this.sparks[this.cursor];
      this.cursor = (this.cursor + 1) % this.sparks.length;

      const latJitter = (Math.random() - 0.5) * 0.72;
      const sx = carX - fx * 1.15 + rx * latJitter;
      const sz = carZ - fz * 1.15 + rz * latJitter;

      const ejectBack = Math.max(12, speedMs * 0.55) + Math.random() * 14;
      const spreadSide = (Math.random() - 0.5) * 4.8;

      s.active = true;
      s.maxLife = 0.16 + Math.random() * 0.24;
      s.life = s.maxLife;
      s.vx = -fx * ejectBack + rx * spreadSide;
      s.vy = 1.4 + Math.random() * 3.4;
      s.vz = -fz * ejectBack + rz * spreadSide;

      s.mesh.position.set(sx, Math.max(0.11, carY + 0.09), sz);
      s.mesh.rotation.set(0, heading + (Math.random() - 0.5) * 0.22, 0);
      s.mesh.scale.set(1, 1, 0.7 + Math.random() * 1.1);
      s.mesh.visible = true;
    }
  }

  public update(dt: number) {
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.vy -= 14.5 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      if (s.mesh.position.y < 0.09) {
        s.mesh.position.y = 0.09;
        s.vy = Math.abs(s.vy) * 0.42;
      }
      const frac = s.life / s.maxLife;
      s.mesh.scale.set(frac, frac, 0.5 + frac * 1.2);
    }
  }

  public dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}

