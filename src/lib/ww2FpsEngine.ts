import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WW2FpsAudio, type WW2WeaponId } from './ww2FpsAudio';
import { createWW2MaterialPack, type WW2MaterialPack } from './ww2FpsTextures';
import {
  WEAPON_ORDER,
  WW2_WEAPONS,
  createSoldierModel,
  createWeaponViewmodel,
  type SoldierModelRig,
  type WeaponViewmodelRig,
} from './ww2FpsWeapons';
import {
  PLAYABLE_HALF_EXTENT,
  buildWW2BattlefieldWorld,
  type CoverNode,
  type SurfaceKind,
  type WW2BattlefieldWorld,
} from './ww2FpsWorld';

export type WW2GameMode = 'campaign' | 'duel_p2' | 'coop_p2';
export type SplitOrientation = 'horizontal' | 'vertical';

export interface PlayerTouchInput {
  moveX: number; // -1..1 strafe right
  moveY: number; // -1..1 forward
  fire: boolean;
  ads: boolean;
  sprint: boolean;
}

export interface PlayerHudState {
  id: 1 | 2;
  health: number;
  maxHealth: number;
  alive: boolean;
  respawnTimer: number;
  weaponId: WW2WeaponId;
  weaponName: string;
  ammoInMag: number;
  magSize: number;
  ammoReserve: number;
  reloading: boolean;
  reloadProgress: number;
  isAds: boolean;
  crouching: boolean;
  spreadPx: number;
  damageFlash: number; // 0..1 red vignette burst
  hitmarkerTimer: number; // >0 shows crisp crosshair hitmarker
  hitmarkerHeadshot: boolean;
  kills: number;
  deaths: number;
}

export interface WW2HudSnapshot {
  mode: WW2GameMode;
  splitOrientation: SplitOrientation;
  wave: number;
  maxWaves: number;
  enemiesRemaining: number;
  duelTargetKills: number;
  pointerLocked: boolean;
  gamepadConnected: boolean;
  gamepadName: string;
  p1: PlayerHudState;
  p2: PlayerHudState | null;
  killFeed: string | null;
  matchStatus: 'playing' | 'victory' | 'defeat' | 'p1_wins' | 'p2_wins';
}

export interface WW2FpsEngineOptions {
  container: HTMLElement;
  mode: WW2GameMode;
  splitOrientation: SplitOrientation;
  initialWeapon?: WW2WeaponId;
  onHudUpdate: (snapshot: WW2HudSnapshot) => void;
  onPointerLockChange?: (locked: boolean) => void;
}

interface PlayerActor {
  id: 1 | 2;
  entityId: string;
  camera: THREE.PerspectiveCamera;
  viewmodel: WeaponViewmodelRig;
  bodyModel: SoldierModelRig;
  pos: THREE.Vector3;
  velY: number;
  yaw: number;
  pitch: number;
  health: number;
  maxHealth: number;
  alive: boolean;
  respawnTimer: number;
  timeSinceDamaged: number;
  damageFlash: number;
  hitmarkerTimer: number;
  hitmarkerHeadshot: boolean;
  weaponId: WW2WeaponId;
  ammoByWeapon: Record<WW2WeaponId, { mag: number; reserve: number }>;
  fireCooldown: number;
  reloading: boolean;
  reloadTimer: number;
  triggerHeldLast: boolean;
  adsAlpha: number;
  crouchAlpha: number;
  crouching: boolean;
  recoilZ: number;
  recoilPitch: number;
  boltKick: number;
  muzzleFlashTimer: number;
  walkPhase: number;
  stepTimer: number;
  swayX: number;
  swayY: number;
  kills: number;
  deaths: number;
  prevGamepadSwitch: boolean;
  prevGamepadCrouch: boolean;
}

interface EnemySoldier {
  id: string;
  model: SoldierModelRig;
  pos: THREE.Vector3;
  yaw: number;
  health: number;
  alive: boolean;
  deathTimer: number;
  state: 'advance' | 'cover' | 'peek' | 'flank';
  stateTimer: number;
  coverNode: CoverNode | null;
  crouchAlpha: number;
  fireCooldown: number;
  burstLeft: number;
  muzzleFlashTimer: number;
  walkPhase: number;
  flankDir: number;
  accuracy: number;
}

interface ShellCasing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
}

interface Particle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  gravity: number;
  grow: number;
  life: number;
  maxLife: number;
  baseOpacity: number;
}

interface TracerLine {
  line: THREE.Line;
  life: number;
  maxLife: number;
}

interface BulletDecal {
  mesh: THREE.Mesh;
  age: number;
}

const _v3a = new THREE.Vector3();
const _v3b = new THREE.Vector3();
const _v3c = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _lookTarget = new THREE.Vector3();

const PLAYER_EYE_STAND = 1.66;
const PLAYER_EYE_CROUCH = 1.08;
const PLAYER_RADIUS = 0.46;
const DUEL_TARGET_KILLS = 7;
const CAMPAIGN_MAX_WAVES = 3;

const P1_SPAWNS: Array<[number, number, number]> = [
  [-6, 30, 0],
  [8, 31, 0.15],
  [-15, 27, -0.2],
  [14, 24, 0.3],
];

const P2_SPAWNS: Array<[number, number, number]> = [
  [6, -30, Math.PI],
  [-9, -31, Math.PI - 0.15],
  [15, -27, Math.PI + 0.2],
  [-15, -24, Math.PI - 0.3],
];

const ENEMY_SPAWNS: Array<[number, number]> = [
  [-18, -32],
  [-4, -36],
  [12, -33],
  [25, -22],
  [-26, -18],
  [28, 4],
  [-29, 6],
  [16, -24],
  [-14, -22],
  [4, -29],
];

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class WW2FpsEngine {
  private container: HTMLElement;
  private mode: WW2GameMode;
  private splitOrientation: SplitOrientation;
  private onHudUpdate: (snapshot: WW2HudSnapshot) => void;
  private onPointerLockChange?: (locked: boolean) => void;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private mats: WW2MaterialPack;
  private world: WW2BattlefieldWorld;
  private audio: WW2FpsAudio;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  private players: PlayerActor[] = [];
  private enemies: EnemySoldier[] = [];
  private raycaster = new THREE.Raycaster();

  // Pooled / capped VFX arrays
  private shells: ShellCasing[] = [];
  private particles: Particle[] = [];
  private tracers: TracerLine[] = [];
  private decals: BulletDecal[] = [];
  private dustPoints: THREE.Points;
  private dustGeo: THREE.BufferGeometry;
  private dustMat: THREE.PointsMaterial;
  private shellGeo: THREE.CylinderGeometry;
  private decalGeo: THREE.PlaneGeometry;
  private skyMesh: THREE.Mesh;

  // Input state
  private keys = new Set<string>();
  private mouseButtons = { left: false, right: false };
  private touchInputs: Record<1 | 2, PlayerTouchInput> = {
    1: { moveX: 0, moveY: 0, fire: false, ads: false, sprint: false },
    2: { moveX: 0, moveY: 0, fire: false, ads: false, sprint: false },
  };
  private pointerLocked = false;
  private draggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private gamepadConnected = false;
  private gamepadName = '';

  // Match progression
  private wave = 1;
  private matchStatus: WW2HudSnapshot['matchStatus'] = 'playing';
  private killFeed: string | null = null;
  private killFeedTimer = 0;
  private smokeEmitTimer = 0;
  private hudEmitTimer = 0;
  private elapsedTime = 0;
  private disposed = false;
  private frameId = 0;
  private lastTimeMs = 0;

  // Bound event listeners
  private onResizeBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onMouseDownBound: (e: MouseEvent) => void;
  private onMouseUpBound: (e: MouseEvent) => void;
  private onMouseMoveBound: (e: MouseEvent) => void;
  private onContextMenuBound: (e: MouseEvent) => void;
  private onPointerLockBound: () => void;
  private onBlurBound: () => void;
  private onContextLostBound: (e: Event) => void;

  constructor(opts: WW2FpsEngineOptions) {
    this.container = opts.container;
    this.mode = opts.mode;
    this.splitOrientation = opts.splitOrientation;
    this.onHudUpdate = opts.onHudUpdate;
    this.onPointerLockChange = opts.onPointerLockChange;

    this.isSoftwareGl = detectSoftwareGl();

    // 1. WebGL Renderer (ACESFilmic + SRGB + PCFSoftShadowMap + Software GL Guard)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = false;

    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    // 2. Scene, Sky Dome, Studio IBL & Volumetric-Feel FogExp2
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x4c4036);
    this.scene.fog = new THREE.FogExp2(0x4f4338, 0.0135);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    pmrem.dispose();

    this.mats = createWW2MaterialPack(this.renderer);
    this.audio = new WW2FpsAudio();

    const skyGeo = new THREE.SphereGeometry(185, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.mats.skyTexture,
      side: THREE.BackSide,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);

    // 3. Three-Point Atmospheric WWII Battlefield Lighting
    const hemiLight = new THREE.HemisphereLight(0x9fb5c9, 0x3f3122, 0.95);
    hemiLight.position.set(0, 60, 0);
    this.scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffcf8b, 2.35);
    sunLight.position.set(-48, 52, -32);
    sunLight.castShadow = !this.isSoftwareGl;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 6;
    sunLight.shadow.camera.far = 165;
    const d = 58;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.035;
    sunLight.shadow.radius = 2.6;
    this.scene.add(sunLight);

    // Cool subtle rim backlight separating stone silhouettes and weapon bevels
    const rimLight = new THREE.DirectionalLight(0x6d849e, 0.52);
    rimLight.position.set(42, 24, 48);
    this.scene.add(rimLight);

    // 4. Build Normandy Ruined Village Battlefield
    this.world = buildWW2BattlefieldWorld(this.mats, this.isSoftwareGl);
    this.scene.add(this.world.group);

    // Shared small reusable geometries for shells & decals
    this.shellGeo = new THREE.CylinderGeometry(0.007, 0.008, 0.042, 6);
    this.decalGeo = new THREE.PlaneGeometry(0.18, 0.18);

    // Floating atmospheric battlefield dust motes & ash
    const dustCount = 320;
    const dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 96;
      dustPositions[i * 3 + 1] = 0.5 + Math.random() * 14;
      dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 96;
    }
    this.dustGeo = new THREE.BufferGeometry();
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    this.dustMat = new THREE.PointsMaterial({
      color: 0xd8c6aa,
      size: 0.14,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(this.dustGeo, this.dustMat);
    this.scene.add(this.dustPoints);

    // 5. Spawn Players (P1 always, P2 in Duel or Co-op Split-Screen)
    const startWeapon: WW2WeaponId = opts.initialWeapon || 'garand';
    const p1 = this.createPlayer(1, startWeapon, P1_SPAWNS[0]);
    this.players.push(p1);

    if (this.mode === 'duel_p2' || this.mode === 'coop_p2') {
      const p2Spawn: [number, number, number] =
        this.mode === 'coop_p2' ? [3.5, 29, 0] : P2_SPAWNS[0];
      const p2 = this.createPlayer(2, startWeapon, p2Spawn);
      this.players.push(p2);
    }

    // 6. Spawn Tactical Enemy Wave (Campaign & 2P Co-op)
    if (this.mode === 'campaign' || this.mode === 'coop_p2') {
      this.spawnEnemyWave(1);
    }

    // Pre-warm shaders on GPU
    if (!this.isSoftwareGl && this.players[0]) {
      this.renderer.compile(this.scene, this.players[0].camera);
    }

    // Bind input & resize events
    this.onResizeBound = () => this.handleResize();
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onMouseDownBound = (e) => this.handleMouseDown(e);
    this.onMouseUpBound = (e) => this.handleMouseUp(e);
    this.onMouseMoveBound = (e) => this.handleMouseMove(e);
    this.onContextMenuBound = (e) => e.preventDefault();
    this.onPointerLockBound = () => {
      this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
      this.onPointerLockChange?.(this.pointerLocked);
      this.emitHud();
    };
    this.onBlurBound = () => {
      this.keys.clear();
      this.mouseButtons.left = false;
      this.mouseButtons.right = false;
      this.draggingLook = false;
    };
    this.onContextLostBound = (e) => {
      e.preventDefault();
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('pointerlockchange', this.onPointerLockBound);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDownBound);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenuBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);

    this.handleResize();
    this.emitHud();

    this.lastTimeMs = performance.now();
    this.scheduleNextFrame();
  }

  private createPlayer(
    id: 1 | 2,
    weaponId: WW2WeaponId,
    spawn: [number, number, number],
  ): PlayerActor {
    const camera = new THREE.PerspectiveCamera(74, 16 / 9, 0.08, 220);
    camera.rotation.order = 'YXZ';
    this.scene.add(camera);

    const viewmodel = createWeaponViewmodel(this.mats);
    viewmodel.setWeaponVisual(weaponId);
    camera.add(viewmodel.root);

    const entityId = `player_${id}`;
    const bodyModel = createSoldierModel('allied', entityId, this.mats, this.isSoftwareGl);
    this.scene.add(bodyModel.root);

    const [sx, sz, syaw] = spawn;
    const sy = this.world.groundHeightAt(sx, sz);

    const ammoByWeapon: Record<WW2WeaponId, { mag: number; reserve: number }> = {
      garand: { mag: WW2_WEAPONS.garand.magSize, reserve: WW2_WEAPONS.garand.reserveMax },
      thompson: { mag: WW2_WEAPONS.thompson.magSize, reserve: WW2_WEAPONS.thompson.reserveMax },
      kar98k: { mag: WW2_WEAPONS.kar98k.magSize, reserve: WW2_WEAPONS.kar98k.reserveMax },
    };

    const player: PlayerActor = {
      id,
      entityId,
      camera,
      viewmodel,
      bodyModel,
      pos: new THREE.Vector3(sx, sy, sz),
      velY: 0,
      yaw: syaw,
      pitch: 0,
      health: 100,
      maxHealth: 100,
      alive: true,
      respawnTimer: 0,
      timeSinceDamaged: 10,
      damageFlash: 0,
      hitmarkerTimer: 0,
      hitmarkerHeadshot: false,
      weaponId,
      ammoByWeapon,
      fireCooldown: 0,
      reloading: false,
      reloadTimer: 0,
      triggerHeldLast: false,
      adsAlpha: 0,
      crouchAlpha: 0,
      crouching: false,
      recoilZ: 0,
      recoilPitch: 0,
      boltKick: 0,
      muzzleFlashTimer: 0,
      walkPhase: 0,
      stepTimer: 0,
      swayX: 0,
      swayY: 0,
      kills: 0,
      deaths: 0,
      prevGamepadSwitch: false,
      prevGamepadCrouch: false,
    };

    this.syncPlayerTransforms(player);
    return player;
  }

  public requestPointerLock(): void {
    this.audio.unlock();
    try {
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // Fallback click-drag look remains active
    }
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public setSplitOrientation(orientation: SplitOrientation): void {
    this.splitOrientation = orientation;
    this.handleResize();
    this.emitHud();
  }

  public setPlayerTouchInput(playerId: 1 | 2, patch: Partial<PlayerTouchInput>): void {
    this.audio.unlock();
    const cur = this.touchInputs[playerId];
    if (patch.moveX !== undefined) cur.moveX = THREE.MathUtils.clamp(patch.moveX, -1, 1);
    if (patch.moveY !== undefined) cur.moveY = THREE.MathUtils.clamp(patch.moveY, -1, 1);
    if (patch.fire !== undefined) cur.fire = patch.fire;
    if (patch.ads !== undefined) cur.ads = patch.ads;
    if (patch.sprint !== undefined) cur.sprint = patch.sprint;
  }

  public addPlayerLookDelta(playerId: 1 | 2, deltaYaw: number, deltaPitch: number): void {
    const p = this.players.find((pl) => pl.id === playerId);
    if (!p || !p.alive || this.matchStatus !== 'playing') return;
    const adsScale = p.adsAlpha > 0.5 ? 0.55 : 1.0;
    const dy = THREE.MathUtils.clamp(deltaYaw * adsScale, -0.35, 0.35);
    const dp = THREE.MathUtils.clamp(deltaPitch * adsScale, -0.28, 0.28);
    p.yaw -= dy;
    p.pitch = THREE.MathUtils.clamp(p.pitch - dp, -1.25, 1.25);
    p.swayX = THREE.MathUtils.clamp(p.swayX - dy * 0.24, -0.032, 0.032);
    p.swayY = THREE.MathUtils.clamp(p.swayY + dp * 0.2, -0.025, 0.025);
  }

  public triggerPlayerAction(
    playerId: 1 | 2,
    action: 'reload' | 'switchWeapon' | 'toggleCrouch' | 'toggleAds',
  ): void {
    this.audio.unlock();
    const p = this.players.find((pl) => pl.id === playerId);
    if (!p || !p.alive || this.matchStatus !== 'playing') return;
    if (action === 'reload') {
      this.startReload(p);
    } else if (action === 'switchWeapon') {
      this.cycleWeapon(p);
    } else if (action === 'toggleCrouch') {
      p.crouching = !p.crouching;
    } else if (action === 'toggleAds') {
      this.touchInputs[playerId].ads = !this.touchInputs[playerId].ads;
    }
  }

  public restartMatch(): void {
    this.audio.unlock();
    this.matchStatus = 'playing';
    this.wave = 1;
    this.killFeed = null;
    this.killFeedTimer = 0;

    // Clear existing enemies & cover occupancy
    for (const e of this.enemies) {
      this.scene.remove(e.model.root);
      e.model.dispose();
    }
    this.enemies = [];
    for (const node of this.world.coverNodes) {
      node.occupiedBy = null;
    }

    // Reset players
    for (const p of this.players) {
      const spawn: [number, number, number] =
        p.id === 1
          ? P1_SPAWNS[0]
          : this.mode === 'coop_p2'
            ? [3.5, 29, 0]
            : P2_SPAWNS[0];
      p.pos.set(spawn[0], this.world.groundHeightAt(spawn[0], spawn[1]), spawn[1]);
      p.yaw = spawn[2];
      p.pitch = 0;
      p.health = p.maxHealth;
      p.alive = true;
      p.respawnTimer = 0;
      p.damageFlash = 0;
      p.kills = 0;
      p.deaths = 0;
      p.reloading = false;
      p.reloadTimer = 0;
      p.ammoByWeapon = {
        garand: { mag: WW2_WEAPONS.garand.magSize, reserve: WW2_WEAPONS.garand.reserveMax },
        thompson: { mag: WW2_WEAPONS.thompson.magSize, reserve: WW2_WEAPONS.thompson.reserveMax },
        kar98k: { mag: WW2_WEAPONS.kar98k.magSize, reserve: WW2_WEAPONS.kar98k.reserveMax },
      };
      this.syncPlayerTransforms(p);
    }

    if (this.mode === 'campaign' || this.mode === 'coop_p2') {
      this.spawnEnemyWave(1);
    }
    this.emitHud();
  }

  private spawnEnemyWave(waveNum: number): void {
    this.wave = waveNum;
    const count = this.mode === 'coop_p2' ? 6 + waveNum * 2 : 5 + waveNum * 2;
    for (let i = 0; i < count; i++) {
      const sp = ENEMY_SPAWNS[i % ENEMY_SPAWNS.length];
      const jitterX = (Math.random() - 0.5) * 4.5;
      const jitterZ = (Math.random() - 0.5) * 4.5;
      const ex = THREE.MathUtils.clamp(sp[0] + jitterX, -42, 42);
      const ez = THREE.MathUtils.clamp(sp[1] + jitterZ, -42, 42);
      const id = `enemy_w${waveNum}_${i}`;
      const model = createSoldierModel('axis', id, this.mats, this.isSoftwareGl);
      const ey = this.world.groundHeightAt(ex, ez);
      model.root.position.set(ex, ey, ez);
      this.scene.add(model.root);

      this.enemies.push({
        id,
        model,
        pos: new THREE.Vector3(ex, ey, ez),
        yaw: 0,
        health: 75 + waveNum * 12,
        alive: true,
        deathTimer: 0,
        state: 'advance',
        stateTimer: 1.0 + Math.random() * 2.0,
        coverNode: null,
        crouchAlpha: 0,
        fireCooldown: 1.2 + Math.random() * 1.4,
        burstLeft: 0,
        muzzleFlashTimer: 0,
        walkPhase: Math.random() * Math.PI * 2,
        flankDir: Math.random() > 0.5 ? 1 : -1,
        accuracy: Math.min(0.68, 0.34 + waveNum * 0.08),
      });
    }
  }

  private handleResize(): void {
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);

    const isSplit = this.players.length > 1;
    let aspect = w / h;
    if (isSplit) {
      aspect =
        this.splitOrientation === 'horizontal' ? w / (h * 0.5) : (w * 0.5) / h;
    }
    for (const p of this.players) {
      p.camera.aspect = aspect;
      p.camera.updateProjectionMatrix();
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const prevent = [
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Space',
    ];
    if (prevent.includes(e.code)) {
      e.preventDefault();
    }
    this.audio.unlock();
    this.keys.add(e.code);

    const p1 = this.players[0];
    if (p1 && p1.alive && this.matchStatus === 'playing') {
      if (e.code === 'KeyR') this.startReload(p1);
      if (e.code === 'Digit1') this.switchWeapon(p1, 'garand');
      if (e.code === 'Digit2') this.switchWeapon(p1, 'thompson');
      if (e.code === 'Digit3') this.switchWeapon(p1, 'kar98k');
      if (e.code === 'KeyQ' || e.code === 'KeyE') this.cycleWeapon(p1);
      if (e.code === 'KeyC' && !e.repeat) p1.crouching = !p1.crouching;
    }

    const p2 = this.players[1];
    if (p2 && p2.alive && this.matchStatus === 'playing') {
      if (e.code === 'KeyO' || e.code === 'Numpad1') this.startReload(p2);
      if (e.code === 'KeyP' || e.code === 'Numpad2') this.cycleWeapon(p2);
      if (e.code === 'KeyM' && !e.repeat) p2.crouching = !p2.crouching;
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleMouseDown(e: MouseEvent): void {
    this.audio.unlock();
    if (e.button === 0) {
      this.mouseButtons.left = true;
      if (!this.pointerLocked && this.matchStatus === 'playing') {
        this.requestPointerLock();
        this.draggingLook = true;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      }
    } else if (e.button === 2) {
      this.mouseButtons.right = true;
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    if (e.button === 0) {
      this.mouseButtons.left = false;
      this.draggingLook = false;
    } else if (e.button === 2) {
      this.mouseButtons.right = false;
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    const p1 = this.players[0];
    if (!p1 || !p1.alive || this.matchStatus !== 'playing') return;

    const sens = p1.adsAlpha > 0.5 ? 0.00145 : 0.00235;
    if (this.pointerLocked) {
      const dx = THREE.MathUtils.clamp(e.movementX, -110, 110);
      const dy = THREE.MathUtils.clamp(e.movementY, -110, 110);
      p1.yaw -= dx * sens;
      p1.pitch = THREE.MathUtils.clamp(p1.pitch - dy * sens, -1.25, 1.25);
      p1.swayX = THREE.MathUtils.clamp(p1.swayX - dx * 0.00055, -0.032, 0.032);
      p1.swayY = THREE.MathUtils.clamp(p1.swayY + dy * 0.00045, -0.025, 0.025);
    } else if (this.draggingLook) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      p1.yaw -= dx * sens * 1.4;
      p1.pitch = THREE.MathUtils.clamp(p1.pitch - dy * sens * 1.4, -1.25, 1.25);
    }
  }

  private switchWeapon(p: PlayerActor, weaponId: WW2WeaponId): void {
    if (p.weaponId === weaponId) return;
    p.weaponId = weaponId;
    p.reloading = false;
    p.reloadTimer = 0;
    p.fireCooldown = 0.25;
    p.viewmodel.setWeaponVisual(weaponId);
  }

  private cycleWeapon(p: PlayerActor): void {
    const idx = WEAPON_ORDER.indexOf(p.weaponId);
    const next = WEAPON_ORDER[(idx + 1) % WEAPON_ORDER.length];
    this.switchWeapon(p, next);
  }

  private startReload(p: PlayerActor): void {
    if (p.reloading) return;
    const spec = WW2_WEAPONS[p.weaponId];
    const pool = p.ammoByWeapon[p.weaponId];
    if (pool.mag >= spec.magSize || pool.reserve <= 0) return;
    p.reloading = true;
    p.reloadTimer = spec.reloadDuration;
    this.audio.playReload(p.weaponId);
  }

  // =========================================================================
  // CORE GAME LOOP (SOFTWARE-WEBGL PACED VIA afterDraw)
  // =========================================================================
  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;
    this.elapsedTime += dt;

    if (this.matchStatus === 'playing') {
      this.updatePlayers(dt);
      if (this.mode === 'campaign' || this.mode === 'coop_p2') {
        this.updateEnemies(dt);
      }
    }

    this.updateAtmosphereAndVfx(dt);
    this.renderFrame();

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.05) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  }

  private readGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (gp && gp.connected) {
        this.gamepadConnected = true;
        this.gamepadName = gp.id.slice(0, 28);
        return gp;
      }
    }
    this.gamepadConnected = false;
    this.gamepadName = '';
    return null;
  }

  private updatePlayers(dt: number): void {
    const gp = this.readGamepad();

    for (const p of this.players) {
      p.damageFlash = Math.max(0, p.damageFlash - dt * 1.45);
      p.hitmarkerTimer = Math.max(0, p.hitmarkerTimer - dt);
      p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      p.timeSinceDamaged += dt;

      if (!p.alive) {
        p.respawnTimer -= dt;
        p.bodyModel.bodyPivot.rotation.x = THREE.MathUtils.damp(
          p.bodyModel.bodyPivot.rotation.x,
          -Math.PI / 2,
          7,
          dt,
        );
        if (p.respawnTimer <= 0 && this.mode === 'duel_p2') {
          this.respawnPlayer(p);
        } else if (p.respawnTimer <= 0 && this.mode === 'coop_p2') {
          // In Co-op, respawn fallen ally after 6s if partner is still standing
          const allyAlive = this.players.some((other) => other.id !== p.id && other.alive);
          if (allyAlive) this.respawnPlayer(p);
        }
        continue;
      }

      // Passive Medal-of-Honor tactical health recovery after 5.5s safe
      if (p.health < p.maxHealth && p.timeSinceDamaged > 5.5) {
        p.health = Math.min(p.maxHealth, p.health + dt * 11);
      }

      // Collect player-specific movement, aim, shoot & ADS inputs
      let moveForward = 0;
      let moveRight = 0;
      let wantSprint = false;
      let wantAds = false;
      let wantFire = false;

      if (p.id === 1) {
        if (this.keys.has('KeyW')) moveForward += 1;
        if (this.keys.has('KeyS')) moveForward -= 1;
        if (this.keys.has('KeyD')) moveRight += 1;
        if (this.keys.has('KeyA')) moveRight -= 1;
        wantSprint = this.keys.has('ShiftLeft') && moveForward > 0 && !p.crouching;
        wantAds = this.mouseButtons.right || this.keys.has('KeyV');
        wantFire = this.mouseButtons.left || this.keys.has('Space');
      } else {
        // P2 Keyboard Controls (Arrows move, IJKL look, Enter/Numpad0/RCtrl shoot, RShift/U ADS)
        if (this.keys.has('ArrowUp')) moveForward += 1;
        if (this.keys.has('ArrowDown')) moveForward -= 1;
        if (this.keys.has('ArrowRight')) moveRight += 1;
        if (this.keys.has('ArrowLeft')) moveRight -= 1;

        const keyLookSpeed = p.adsAlpha > 0.5 ? 1.35 : 2.25;
        if (this.keys.has('KeyJ')) p.yaw += keyLookSpeed * dt;
        if (this.keys.has('KeyL')) p.yaw -= keyLookSpeed * dt;
        if (this.keys.has('KeyI')) p.pitch = THREE.MathUtils.clamp(p.pitch + keyLookSpeed * 0.72 * dt, -1.2, 1.2);
        if (this.keys.has('KeyK')) p.pitch = THREE.MathUtils.clamp(p.pitch - keyLookSpeed * 0.72 * dt, -1.2, 1.2);

        wantSprint = this.keys.has('Slash') && moveForward > 0 && !p.crouching;
        wantAds = this.keys.has('ShiftRight') || this.keys.has('KeyU');
        wantFire =
          this.keys.has('Enter') ||
          this.keys.has('Numpad0') ||
          this.keys.has('ControlRight');

        // P2 USB / Console Gamepad API support!
        if (gp) {
          const lx = Math.abs(gp.axes[0] || 0) > 0.16 ? gp.axes[0] : 0;
          const ly = Math.abs(gp.axes[1] || 0) > 0.16 ? gp.axes[1] : 0;
          const rx = Math.abs(gp.axes[2] || 0) > 0.14 ? gp.axes[2] : 0;
          const ry = Math.abs(gp.axes[3] || 0) > 0.14 ? gp.axes[3] : 0;

          moveRight += lx;
          moveForward -= ly;

          const stickSens = p.adsAlpha > 0.5 ? 1.75 : 2.95;
          const yawDelta = Math.sign(rx) * rx * rx * stickSens * dt;
          const pitchDelta = Math.sign(ry) * ry * ry * stickSens * 0.78 * dt;
          p.yaw -= yawDelta;
          p.pitch = THREE.MathUtils.clamp(p.pitch - pitchDelta, -1.22, 1.22);

          if ((gp.buttons[7]?.value ?? 0) > 0.25 || gp.buttons[7]?.pressed) wantFire = true;
          if ((gp.buttons[6]?.value ?? 0) > 0.25 || gp.buttons[6]?.pressed) wantAds = true;
          if (gp.buttons[10]?.pressed || gp.buttons[4]?.pressed) wantSprint = true;
          if (gp.buttons[2]?.pressed) this.startReload(p);

          const switchPressed = Boolean(gp.buttons[3]?.pressed);
          if (switchPressed && !p.prevGamepadSwitch) this.cycleWeapon(p);
          p.prevGamepadSwitch = switchPressed;

          const crouchPressed = Boolean(gp.buttons[1]?.pressed);
          if (crouchPressed && !p.prevGamepadCrouch) p.crouching = !p.crouching;
          p.prevGamepadCrouch = crouchPressed;
        }
      }

      // Merge independent per-player multi-touch controls (Mobile & Web Touch)
      const touch = this.touchInputs[p.id];
      if (Math.abs(touch.moveY) > 0.06) moveForward += touch.moveY;
      if (Math.abs(touch.moveX) > 0.06) moveRight += touch.moveX;
      if (touch.sprint && touch.moveY > 0.72 && !p.crouching) wantSprint = true;
      if (touch.ads) wantAds = true;
      if (touch.fire) wantFire = true;

      // Normalize movement vector
      const mag = Math.hypot(moveForward, moveRight);
      if (mag > 1) {
        moveForward /= mag;
        moveRight /= mag;
      }

      // ADS & Crouch smooth damping
      const targetAds = wantAds && !p.reloading ? 1 : 0;
      p.adsAlpha = THREE.MathUtils.damp(p.adsAlpha, targetAds, 14, dt);
      p.crouchAlpha = THREE.MathUtils.damp(p.crouchAlpha, p.crouching ? 1 : 0, 12, dt);

      const spec = WW2_WEAPONS[p.weaponId];
      const baseSpeed = p.crouching
        ? 3.1
        : p.adsAlpha > 0.4
          ? 3.7
          : wantSprint
            ? 7.8
            : 5.5;

      const sinY = Math.sin(p.yaw);
      const cosY = Math.cos(p.yaw);
      // Forward vector in Three.js camera space is (-sin(yaw), 0, -cos(yaw))
      const moveX = (-sinY * moveForward + cosY * moveRight) * baseSpeed * dt;
      const moveZ = (-cosY * moveForward - sinY * moveRight) * baseSpeed * dt;

      this.moveWithCollision(p.pos, moveX, moveZ, PLAYER_RADIUS);
      p.pos.y = this.world.groundHeightAt(p.pos.x, p.pos.z);

      // Footsteps & weapon bob
      const horizSpeed = Math.hypot(moveX, moveZ) / dt;
      if (horizSpeed > 0.5) {
        p.walkPhase += dt * (wantSprint ? 12.5 : p.crouching ? 6.5 : 9.2);
        p.stepTimer -= dt * (wantSprint ? 1.45 : 1.0);
        if (p.stepTimer <= 0) {
          p.stepTimer = p.crouching ? 0.58 : 0.42;
          if (p.id === 1 || this.players.length > 1) {
            this.audio.playFootstep(this.world.isOnCobbleRoad(p.pos.x, p.pos.z));
          }
        }
      } else {
        p.walkPhase += dt * 1.4;
      }

      // Reload progression
      if (p.reloading) {
        p.reloadTimer -= dt;
        if (p.reloadTimer <= 0) {
          p.reloading = false;
          const pool = p.ammoByWeapon[p.weaponId];
          const needed = spec.magSize - pool.mag;
          const taken = Math.min(needed, pool.reserve);
          pool.mag += taken;
          pool.reserve -= taken;
        }
      }

      // Firing logic (semi-auto vs full-auto)
      const canPull = spec.autoFire ? wantFire : wantFire && !p.triggerHeldLast;
      p.triggerHeldLast = wantFire;
      if (canPull && !p.reloading && p.fireCooldown <= 0) {
        const pool = p.ammoByWeapon[p.weaponId];
        if (pool.mag > 0) {
          this.firePlayerWeapon(p);
        } else if (pool.reserve > 0) {
          this.startReload(p);
        }
      }

      // Smooth recoil recovery & weapon sway damping
      p.recoilZ = THREE.MathUtils.damp(p.recoilZ, 0, 15, dt);
      p.recoilPitch = THREE.MathUtils.damp(p.recoilPitch, 0, 13, dt);
      p.boltKick = THREE.MathUtils.damp(p.boltKick, 0, 18, dt);
      p.swayX = THREE.MathUtils.damp(p.swayX, 0, 10, dt);
      p.swayY = THREE.MathUtils.damp(p.swayY, 0, 10, dt);

      if (p.muzzleFlashTimer > 0) {
        p.muzzleFlashTimer -= dt;
        if (p.muzzleFlashTimer <= 0) {
          p.viewmodel.muzzleFlash.visible = false;
          p.viewmodel.muzzleLight.intensity = 0;
        }
      }

      // Smooth camera FOV zoom on Iron-Sight ADS
      const targetFov = THREE.MathUtils.lerp(74, spec.adsFov, p.adsAlpha);
      if (Math.abs(p.camera.fov - targetFov) > 0.05) {
        p.camera.fov = THREE.MathUtils.damp(p.camera.fov, targetFov, 14, dt);
        p.camera.updateProjectionMatrix();
      }

      this.syncPlayerTransforms(p, horizSpeed);
    }

    // Check Campaign / Co-op defeat condition
    if (
      (this.mode === 'campaign' || this.mode === 'coop_p2') &&
      this.players.every((pl) => !pl.alive)
    ) {
      this.matchStatus = 'defeat';
      this.emitHud();
    }
  }

  private syncPlayerTransforms(p: PlayerActor, horizSpeed = 0): void {
    const spec = WW2_WEAPONS[p.weaponId];
    const eyeHeight = THREE.MathUtils.lerp(PLAYER_EYE_STAND, PLAYER_EYE_CROUCH, p.crouchAlpha);

    p.camera.position.set(p.pos.x, p.pos.y + eyeHeight, p.pos.z);
    p.camera.rotation.set(
      THREE.MathUtils.clamp(p.pitch + p.recoilPitch, -1.32, 1.32),
      p.yaw,
      0,
      'YXZ',
    );

    // Weapon Viewmodel placement (Hip -> Iron-Sight ADS + organic walk + 3-stage reload choreography)
    const isMoving = horizSpeed > 0.5;
    const isSprinting = horizSpeed > 6.4 && p.adsAlpha < 0.25 && !p.reloading;
    const bobAmp = isMoving ? THREE.MathUtils.lerp(0.014, 0.0024, p.adsAlpha) : 0.0028;
    const bobX = Math.cos(p.walkPhase) * bobAmp;
    const bobY = Math.abs(Math.sin(p.walkPhase)) * bobAmp * 1.25;
    const walkRoll = isMoving ? Math.sin(p.walkPhase) * (1 - p.adsAlpha) * 0.035 : 0;

    // 3-Stage Reload Progress (0 -> 1): tilt rifle, drop left hand + mag, slam fresh mag, rack bolt
    const reloadP = p.reloading
      ? THREE.MathUtils.clamp(1 - p.reloadTimer / spec.reloadDuration, 0, 1)
      : 0;
    const reloadTilt = p.reloading ? Math.sin(reloadP * Math.PI) : 0;

    let handOffX = 0;
    let handOffY = 0;
    let handOffZ = 0;
    let magDropY = 0;
    let reloadBolt = 0;

    if (p.reloading) {
      if (reloadP < 0.36) {
        // Stage 1: Left hand reaches down & removes empty magazine/clip
        const u = reloadP / 0.36;
        handOffX = u * 0.03;
        handOffY = -u * 0.14;
        handOffZ = u * 0.09;
        magDropY = -u * 0.17;
      } else if (reloadP < 0.74) {
        // Stage 2: Left hand inserts fresh magazine/clip firmly upward
        const u = (reloadP - 0.36) / 0.38;
        handOffX = (1 - u) * 0.03;
        handOffY = -(1 - u) * 0.14;
        handOffZ = (1 - u) * 0.09;
        magDropY = -(1 - u) * 0.17;
      } else {
        // Stage 3: Left hand racks charging bolt back & returns smoothly to wooden forend
        const u = (reloadP - 0.74) / 0.26;
        const pulse = Math.sin(u * Math.PI);
        handOffX = pulse * 0.06;
        handOffY = pulse * 0.055;
        handOffZ = pulse * 0.17;
        reloadBolt = pulse;
      }
    }

    const sprintCantX = isSprinting ? -0.045 : 0;
    const sprintCantY = isSprinting ? -0.045 : 0;
    const sprintRotY = isSprinting ? 0.24 : 0;

    const wx =
      THREE.MathUtils.lerp(spec.hipPos[0], spec.adsPos[0], p.adsAlpha) +
      bobX +
      sprintCantX +
      p.swayX * (1 - p.adsAlpha * 0.75);
    const wy =
      THREE.MathUtils.lerp(spec.hipPos[1], spec.adsPos[1], p.adsAlpha) -
      bobY +
      sprintCantY +
      p.swayY * (1 - p.adsAlpha * 0.75) -
      reloadTilt * 0.085;
    const wz =
      THREE.MathUtils.lerp(spec.hipPos[2], spec.adsPos[2], p.adsAlpha) + p.recoilZ;

    p.viewmodel.weaponPivot.position.set(wx, wy, wz);
    p.viewmodel.weaponPivot.rotation.set(
      p.recoilPitch * 2.1 - reloadTilt * 0.26,
      p.swayX * 1.8 + sprintRotY - reloadTilt * 0.18,
      walkRoll + reloadTilt * 0.56,
    );
    p.viewmodel.leftHandGroup.position.set(handOffX, handOffY, handOffZ);
    p.viewmodel.magazineMesh.position.y = -0.13 + magDropY;
    p.viewmodel.boltMesh.position.z = 0.01 + Math.max(p.boltKick, reloadBolt) * 0.085;

    // Sync 3rd-person Allied soldier body (visible to the other player in P2 split-screen!)
    p.bodyModel.root.position.set(p.pos.x, p.pos.y, p.pos.z);
    p.bodyModel.root.rotation.y = p.yaw + Math.PI;
    p.bodyModel.bodyPivot.position.y = -p.crouchAlpha * 0.42;
    if (p.alive) {
      p.bodyModel.bodyPivot.rotation.x = 0;
      const stride = horizSpeed > 0.5 ? Math.sin(p.walkPhase) * 0.52 : 0;
      p.bodyModel.leftLeg.rotation.x = stride;
      p.bodyModel.rightLeg.rotation.x = -stride;
      p.bodyModel.rightArm.rotation.x = -p.pitch * 0.65;
    }
  }

  private firePlayerWeapon(p: PlayerActor): void {
    const spec = WW2_WEAPONS[p.weaponId];
    const pool = p.ammoByWeapon[p.weaponId];
    pool.mag -= 1;
    p.fireCooldown = 1 / spec.fireRate;

    const lastGarandPing = p.weaponId === 'garand' && pool.mag === 0;
    this.audio.playGunshot(p.weaponId, 1, lastGarandPing);

    // Recoil kick + muzzle flash + dynamic light + bolt cycle
    p.recoilZ = Math.min(0.16, p.recoilZ + spec.recoilKickZ);
    p.recoilPitch = Math.min(0.14, p.recoilPitch + spec.recoilPitch);
    p.pitch = THREE.MathUtils.clamp(p.pitch + spec.recoilPitch * 0.34, -1.25, 1.25);
    p.boltKick = 1;
    p.muzzleFlashTimer = 0.048;
    p.viewmodel.muzzleFlash.visible = true;
    p.viewmodel.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    p.viewmodel.muzzleLight.intensity = 4.6;

    // Eject spinning 3D brass shell casing + gunsmoke puff
    p.camera.updateMatrixWorld(true);
    p.viewmodel.ejectionPoint.getWorldPosition(_v3a);
    this.spawnShellCasing(_v3a, p.camera);
    p.viewmodel.muzzlePoint.getWorldPosition(_v3b);
    this.spawnGunsmoke(_v3b);

    // Ballistic Raycast with spread
    const spread = THREE.MathUtils.lerp(spec.hipSpread, spec.adsSpread, p.adsAlpha) * (p.crouching ? 0.72 : 1);
    p.camera.getWorldDirection(_rayDir);
    _rayDir.x += (Math.random() - 0.5) * spread * 2;
    _rayDir.y += (Math.random() - 0.5) * spread * 2;
    _rayDir.z += (Math.random() - 0.5) * spread * 2;
    _rayDir.normalize();

    this.raycaster.set(p.camera.position, _rayDir);
    this.raycaster.near = 0.15;
    this.raycaster.far = 140;

    // Gather shootable targets: world + enemies + rival player (in Duel P2)
    const targets: THREE.Object3D[] = [...this.world.shootableMeshes];
    for (const enemy of this.enemies) {
      if (enemy.alive) {
        targets.push(enemy.model.headHitbox, enemy.model.bodyHitbox);
      }
    }
    if (this.mode === 'duel_p2') {
      for (const other of this.players) {
        if (other.id !== p.id && other.alive) {
          targets.push(other.bodyModel.headHitbox, other.bodyModel.bodyHitbox);
        }
      }
    }

    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length > 0) {
      const hit = hits[0];
      this.spawnTracer(_v3b, hit.point, 0xffe29a);

      const entityId = hit.object.userData?.entityId as string | undefined;
      const hitZone = hit.object.userData?.hitZone as 'head' | 'body' | undefined;
      const surface = (hit.object.userData?.surface as SurfaceKind | 'flesh') || 'stone';

      if (entityId && entityId.startsWith('enemy_')) {
        const enemy = this.enemies.find((e) => e.id === entityId && e.alive);
        if (enemy) {
          const isHead = hitZone === 'head';
          const dmg = spec.damage * (isHead ? spec.headshotMult : 1);
          this.damageEnemy(enemy, dmg, p, isHead, hit.point);
        }
      } else if (entityId && entityId.startsWith('player_') && this.mode === 'duel_p2') {
        const targetPlayer = this.players.find((pl) => pl.entityId === entityId && pl.alive);
        if (targetPlayer) {
          const isHead = hitZone === 'head';
          const dmg = spec.damage * (isHead ? spec.headshotMult : 1);
          this.damagePlayer(targetPlayer, dmg, p, isHead, hit.point);
        }
      } else {
        // World environment hit: sparks for stone/metal, dust for dirt/wood, plus bullet hole decal
        const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize() : _up.clone();
        this.spawnSurfaceImpact(hit.point, normal, surface === 'flesh' ? 'dirt' : surface);
        this.audio.playImpact(surface === 'wood' ? 'dirt' : surface);
      }
    } else {
      _v3c.copy(p.camera.position).addScaledVector(_rayDir, 85);
      this.spawnTracer(_v3b, _v3c, 0xffe29a);
    }

    // Auto-reload when magazine runs completely empty
    if (pool.mag === 0 && pool.reserve > 0) {
      this.startReload(p);
    }
  }

  private damageEnemy(
    enemy: EnemySoldier,
    dmg: number,
    attacker: PlayerActor,
    isHeadshot: boolean,
    hitPoint: THREE.Vector3,
  ): void {
    enemy.health -= dmg;
    attacker.hitmarkerTimer = 0.22;
    attacker.hitmarkerHeadshot = isHeadshot;
    this.audio.playImpact('flesh', isHeadshot);
    this.spawnBloodMist(hitPoint);

    // Enemy immediately seeks cover if wounded
    if (enemy.health > 0 && enemy.state === 'advance') {
      enemy.state = 'cover';
      enemy.stateTimer = 1.6;
    }

    if (enemy.health <= 0 && enemy.alive) {
      enemy.alive = false;
      enemy.deathTimer = 7.0;
      if (enemy.coverNode) {
        enemy.coverNode.occupiedBy = null;
        enemy.coverNode = null;
      }
      attacker.kills += 1;
      this.setKillFeed(
        `P${attacker.id} eliminou soldado inimigo${isHeadshot ? ' (HEADSHOT)' : ''}`,
      );

      // Check if wave cleared!
      const remaining = this.enemies.filter((e) => e.alive).length;
      if (remaining === 0) {
        if (this.wave < CAMPAIGN_MAX_WAVES) {
          this.setKillFeed(`ONDA ${this.wave} CONCLUÍDA! REFORÇOS INIMIGOS A CAMINHO...`);
          // Resupply ammo + heal slightly between waves
          for (const pl of this.players) {
            if (!pl.alive && this.mode === 'coop_p2') {
              this.respawnPlayer(pl);
            }
            pl.health = Math.min(pl.maxHealth, pl.health + 35);
            for (const w of WEAPON_ORDER) {
              pl.ammoByWeapon[w].reserve = WW2_WEAPONS[w].reserveMax;
            }
          }
          window.setTimeout(() => {
            if (!this.disposed && this.matchStatus === 'playing') {
              this.spawnEnemyWave(this.wave + 1);
              this.emitHud();
            }
          }, 2600);
        } else {
          this.matchStatus = 'victory';
          this.setKillFeed('VILA DE NORMANDIA LIBERTADA — MISSÃO CUMPRIDA!');
          this.emitHud();
        }
      }
    }
  }

  private damagePlayer(
    victim: PlayerActor,
    dmg: number,
    attacker: PlayerActor | null,
    isHeadshot: boolean,
    hitPoint?: THREE.Vector3,
  ): void {
    if (!victim.alive) return;
    victim.health = Math.max(0, victim.health - dmg);
    victim.timeSinceDamaged = 0;
    victim.damageFlash = Math.min(1, victim.damageFlash + 0.65);
    this.audio.playDamageHit();

    if (hitPoint) this.spawnBloodMist(hitPoint);
    if (attacker) {
      attacker.hitmarkerTimer = 0.24;
      attacker.hitmarkerHeadshot = isHeadshot;
      this.audio.playImpact('flesh', isHeadshot);
    }

    if (victim.health <= 0) {
      victim.alive = false;
      victim.deaths += 1;
      victim.respawnTimer = this.mode === 'duel_p2' ? 2.4 : 6.0;
      if (attacker) {
        attacker.kills += 1;
        this.setKillFeed(
          `P${attacker.id} eliminou P${victim.id}${isHeadshot ? ' (HEADSHOT)' : ''}`,
        );
        if (this.mode === 'duel_p2' && attacker.kills >= DUEL_TARGET_KILLS) {
          this.matchStatus = attacker.id === 1 ? 'p1_wins' : 'p2_wins';
          this.emitHud();
        }
      } else {
        this.setKillFeed(`P${victim.id} foi abatido em combate!`);
      }
    }
  }

  private respawnPlayer(p: PlayerActor): void {
    const pool = p.id === 1 ? P1_SPAWNS : P2_SPAWNS;
    const other = this.players.find((pl) => pl.id !== p.id);
    let bestSpawn = pool[0];
    let bestDist = -1;
    for (const sp of pool) {
      const d = other ? Math.hypot(sp[0] - other.pos.x, sp[1] - other.pos.z) : 50;
      if (d > bestDist) {
        bestDist = d;
        bestSpawn = sp;
      }
    }
    p.pos.set(bestSpawn[0], this.world.groundHeightAt(bestSpawn[0], bestSpawn[1]), bestSpawn[1]);
    p.yaw = bestSpawn[2];
    p.pitch = 0;
    p.health = p.maxHealth;
    p.alive = true;
    p.damageFlash = 0;
    p.reloading = false;
    p.reloadTimer = 0;
    for (const w of WEAPON_ORDER) {
      p.ammoByWeapon[w].mag = WW2_WEAPONS[w].magSize;
      p.ammoByWeapon[w].reserve = WW2_WEAPONS[w].reserveMax;
    }
    this.syncPlayerTransforms(p);
  }

  // =========================================================================
  // TACTICAL COVER-SEEKING WWII ENEMY AI
  // =========================================================================
  private updateEnemies(dt: number): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.alive) {
        e.deathTimer -= dt;
        e.model.bodyPivot.rotation.x = THREE.MathUtils.damp(
          e.model.bodyPivot.rotation.x,
          -Math.PI / 2,
          8,
          dt,
        );
        e.model.bodyPivot.position.y = THREE.MathUtils.damp(
          e.model.bodyPivot.position.y,
          0.14,
          8,
          dt,
        );
        e.model.muzzleFlash.visible = false;
        if (e.deathTimer <= 0) {
          this.scene.remove(e.model.root);
          e.model.dispose();
          this.enemies.splice(i, 1);
        }
        continue;
      }

      if (e.muzzleFlashTimer > 0) {
        e.muzzleFlashTimer -= dt;
        if (e.muzzleFlashTimer <= 0) e.model.muzzleFlash.visible = false;
      }

      // Find nearest alive player
      let target: PlayerActor | null = null;
      let targetDist = Infinity;
      for (const pl of this.players) {
        if (!pl.alive) continue;
        const d = e.pos.distanceTo(pl.pos);
        if (d < targetDist) {
          targetDist = d;
          target = pl;
        }
      }
      if (!target) continue;

      const dx = target.pos.x - e.pos.x;
      const dz = target.pos.z - e.pos.z;
      const desiredYaw = Math.atan2(dx, dz);

      e.stateTimer -= dt;
      e.fireCooldown -= dt;

      let moveX = 0;
      let moveZ = 0;
      let wantCrouch = false;

      if (e.state === 'advance') {
        // Assign an available tactical cover node between enemy and player
        if (!e.coverNode) {
          e.coverNode = this.pickTacticalCoverNode(e, target);
        }

        if (e.coverNode) {
          const cdx = e.coverNode.x - e.pos.x;
          const cdz = e.coverNode.z - e.pos.z;
          const cdist = Math.hypot(cdx, cdz);
          if (cdist > 1.0) {
            const spd = 4.05 * dt;
            moveX = (cdx / cdist) * spd;
            moveZ = (cdz / cdist) * spd;
            e.yaw = this.dampAngle(e.yaw, Math.atan2(cdx, cdz), 7, dt);
          } else {
            e.state = 'cover';
            e.stateTimer = 1.2 + Math.random() * 1.4;
          }
        } else if (targetDist > 16) {
          const spd = 3.5 * dt;
          moveX = (dx / targetDist) * spd;
          moveZ = (dz / targetDist) * spd;
          e.yaw = this.dampAngle(e.yaw, desiredYaw, 6, dt);
        } else {
          e.state = 'peek';
          e.stateTimer = 1.8;
        }
      } else if (e.state === 'cover') {
        wantCrouch = true;
        e.yaw = this.dampAngle(e.yaw, desiredYaw, 8, dt);
        if (e.stateTimer <= 0) {
          e.state = targetDist < 9 ? 'flank' : 'peek';
          e.stateTimer = 1.7 + Math.random() * 1.3;
          e.burstLeft = 2 + Math.floor(Math.random() * 2);
        }
      } else if (e.state === 'peek') {
        wantCrouch = false;
        e.yaw = this.dampAngle(e.yaw, desiredYaw, 9, dt);
        if (e.fireCooldown <= 0 && e.burstLeft > 0 && targetDist < 54) {
          if (this.hasLineOfSight(e.pos, target.pos)) {
            this.fireEnemyShot(e, target);
            e.burstLeft -= 1;
            e.fireCooldown = 0.34 + Math.random() * 0.25;
          } else {
            // Reposition to flank if cover blocks sightline
            e.state = 'flank';
            e.stateTimer = 2.0;
          }
        }
        if (e.stateTimer <= 0 || e.burstLeft <= 0) {
          e.state = e.coverNode ? 'cover' : 'flank';
          e.stateTimer = 1.4 + Math.random() * 1.5;
        }
      } else {
        // Flank laterally while engaging
        const perpX = (-dz / Math.max(1, targetDist)) * e.flankDir;
        const perpZ = (dx / Math.max(1, targetDist)) * e.flankDir;
        const spd = 3.2 * dt;
        moveX = (perpX * 0.8 + (dx / Math.max(1, targetDist)) * 0.2) * spd;
        moveZ = (perpZ * 0.8 + (dz / Math.max(1, targetDist)) * 0.2) * spd;
        e.yaw = this.dampAngle(e.yaw, desiredYaw, 8, dt);
        if (e.fireCooldown <= 0 && targetDist < 42 && this.hasLineOfSight(e.pos, target.pos)) {
          this.fireEnemyShot(e, target);
          e.fireCooldown = 0.72 + Math.random() * 0.45;
        }
        if (e.stateTimer <= 0) {
          if (e.coverNode) {
            e.coverNode.occupiedBy = null;
            e.coverNode = null;
          }
          e.state = 'advance';
          e.stateTimer = 2.5;
        }
      }

      const moved = this.moveWithCollision(e.pos, moveX, moveZ, 0.45);
      e.pos.y = this.world.groundHeightAt(e.pos.x, e.pos.z);
      e.crouchAlpha = THREE.MathUtils.damp(e.crouchAlpha, wantCrouch ? 1 : 0, 10, dt);

      e.model.root.position.copy(e.pos);
      e.model.root.rotation.y = e.yaw;
      e.model.bodyPivot.position.y = -e.crouchAlpha * 0.44;
      if (moved > 0.005) {
        e.walkPhase += dt * 8.5;
        const swing = Math.sin(e.walkPhase) * 0.52;
        e.model.leftLeg.rotation.x = swing;
        e.model.rightLeg.rotation.x = -swing;
      } else {
        e.model.leftLeg.rotation.x = THREE.MathUtils.damp(e.model.leftLeg.rotation.x, 0, 10, dt);
        e.model.rightLeg.rotation.x = THREE.MathUtils.damp(e.model.rightLeg.rotation.x, 0, 10, dt);
      }
    }
  }

  private pickTacticalCoverNode(enemy: EnemySoldier, target: PlayerActor): CoverNode | null {
    let best: CoverNode | null = null;
    let bestScore = Infinity;
    for (const node of this.world.coverNodes) {
      if (node.occupiedBy && node.occupiedBy !== enemy.id) continue;
      const distToEnemy = Math.hypot(node.x - enemy.pos.x, node.z - enemy.pos.z);
      const distToTarget = Math.hypot(node.x - target.pos.x, node.z - target.pos.z);
      if (distToTarget < 8 || distToTarget > 34) continue;
      // Prefer cover positioned opposite the player relative to coverNormal
      const toPlayerX = (target.pos.x - node.x) / Math.max(1, distToTarget);
      const toPlayerZ = (target.pos.z - node.z) / Math.max(1, distToTarget);
      const coverDot = node.coverNormalX * toPlayerX + node.coverNormalZ * toPlayerZ;
      const score = distToEnemy + Math.abs(distToTarget - 18) * 0.7 + coverDot * 8;
      if (score < bestScore) {
        bestScore = score;
        best = node;
      }
    }
    if (best) best.occupiedBy = enemy.id;
    return best;
  }

  private hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    _v3a.set(from.x, from.y + 1.45, from.z);
    _v3b.set(to.x, to.y + 1.35, to.z);
    _rayDir.subVectors(_v3b, _v3a);
    const dist = _rayDir.length();
    if (dist < 0.5) return true;
    _rayDir.divideScalar(dist);
    this.raycaster.set(_v3a, _rayDir);
    this.raycaster.near = 0.3;
    this.raycaster.far = dist - 0.5;
    const hits = this.raycaster.intersectObjects(this.world.shootableMeshes, false);
    return hits.length === 0;
  }

  private fireEnemyShot(enemy: EnemySoldier, target: PlayerActor): void {
    enemy.model.muzzleFlash.visible = true;
    enemy.muzzleFlashTimer = 0.065;
    enemy.model.root.updateMatrixWorld(true);
    enemy.model.muzzlePoint.getWorldPosition(_v3a);

    const dist = enemy.pos.distanceTo(target.pos);
    const vol = THREE.MathUtils.clamp(1 - dist / 65, 0.14, 0.65);
    this.audio.playGunshot('kar98k', vol, false);

    // Slight realistic inaccuracy so player can dodge and use cover
    const hitChance = enemy.accuracy * THREE.MathUtils.clamp(1.15 - dist / 55, 0.2, 0.95) * (target.crouching ? 0.72 : 1);
    const willHit = Math.random() < hitChance;

    _v3b.set(
      target.pos.x + (willHit ? 0 : (Math.random() - 0.5) * 2.6),
      target.pos.y + (target.crouching ? 0.95 : 1.35) + (willHit ? 0 : (Math.random() - 0.5) * 1.2),
      target.pos.z + (willHit ? 0 : (Math.random() - 0.5) * 2.6),
    );
    this.spawnTracer(_v3a, _v3b, 0xff9a52);

    if (willHit) {
      this.damagePlayer(target, 9 + this.wave * 2, null, false);
    }
  }

  // =========================================================================
  // COLLISION & BALLISTIC VFX (SHELLS, SPARKS, SMOKE, TRACERS, DECALS)
  // =========================================================================
  private moveWithCollision(pos: THREE.Vector3, dx: number, dz: number, radius: number): number {
    const startX = pos.x;
    const startZ = pos.z;

    pos.x = THREE.MathUtils.clamp(pos.x + dx, -PLAYABLE_HALF_EXTENT, PLAYABLE_HALF_EXTENT);
    for (let i = 0; i < this.world.colliders.length; i++) {
      const c = this.world.colliders[i];
      if (
        pos.x + radius > c.minX &&
        pos.x - radius < c.maxX &&
        pos.z + radius > c.minZ &&
        pos.z - radius < c.maxZ
      ) {
        if (dx > 0) pos.x = c.minX - radius;
        else if (dx < 0) pos.x = c.maxX + radius;
      }
    }

    pos.z = THREE.MathUtils.clamp(pos.z + dz, -PLAYABLE_HALF_EXTENT, PLAYABLE_HALF_EXTENT);
    for (let i = 0; i < this.world.colliders.length; i++) {
      const c = this.world.colliders[i];
      if (
        pos.x + radius > c.minX &&
        pos.x - radius < c.maxX &&
        pos.z + radius > c.minZ &&
        pos.z - radius < c.maxZ
      ) {
        if (dz > 0) pos.z = c.minZ - radius;
        else if (dz < 0) pos.z = c.maxZ + radius;
      }
    }

    return Math.hypot(pos.x - startX, pos.z - startZ);
  }

  private spawnShellCasing(origin: THREE.Vector3, camera: THREE.PerspectiveCamera): void {
    if (this.shells.length >= 24) {
      const old = this.shells.shift()!;
      this.scene.remove(old.mesh);
    }
    const mesh = new THREE.Mesh(this.shellGeo, this.mats.brass);
    mesh.position.copy(origin);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this.scene.add(mesh);

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const vel = right
      .multiplyScalar(1.9 + Math.random() * 0.9)
      .addScaledVector(up, 1.4 + Math.random() * 0.6);

    this.shells.push({
      mesh,
      vel,
      rotVel: new THREE.Vector3(12 + Math.random() * 14, 9 + Math.random() * 10, 14),
      life: 1.8,
    });
  }

  private spawnGunsmoke(origin: THREE.Vector3): void {
    this.spawnParticle(
      origin,
      new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.8 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4),
      this.mats.smokeSprite,
      0xded6ca,
      0.16,
      0.7,
      0.55,
      -0.2,
      0.34,
    );
  }

  private spawnSurfaceImpact(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    surface: SurfaceKind,
  ): void {
    // Bullet hole decal on stone/metal/wood/dirt
    if (this.decals.length >= 42) {
      const oldest = this.decals.shift()!;
      this.scene.remove(oldest.mesh);
    }
    const decalMat =
      surface === 'stone' || surface === 'metal'
        ? this.mats.bulletHoleStone
        : this.mats.bulletHoleDirt;
    const decal = new THREE.Mesh(this.decalGeo, decalMat);
    decal.position.copy(point).addScaledVector(normal, 0.015);
    _lookTarget.copy(decal.position).add(normal);
    decal.lookAt(_lookTarget);
    decal.rotation.z = Math.random() * Math.PI * 2;
    this.scene.add(decal);
    this.decals.push({ mesh: decal, age: 0 });

    if (surface === 'metal' || surface === 'stone') {
      // Bright metallic/stone sparks shower
      const count = surface === 'metal' ? 11 : 7;
      for (let i = 0; i < count; i++) {
        const vel = new THREE.Vector3(
          normal.x * (2.6 + Math.random() * 2.8) + (Math.random() - 0.5) * 4.4,
          normal.y * (2.0 + Math.random() * 2.6) + 1.4 + Math.random() * 2.2,
          normal.z * (2.6 + Math.random() * 2.8) + (Math.random() - 0.5) * 4.4,
        );
        this.spawnParticle(
          point,
          vel,
          this.mats.sparkSprite,
          surface === 'metal' ? 0xfff0a3 : 0xffc46b,
          0.17,
          -0.22,
          0.36 + Math.random() * 0.25,
          11.2,
          0.98,
        );
      }
      // Stone/concrete impact dust cloud
      this.spawnParticle(
        point,
        normal.clone().multiplyScalar(1.0).add(new THREE.Vector3(0, 0.85, 0)),
        this.mats.smokeSprite,
        0xb3a89a,
        0.42,
        1.25,
        0.85,
        -0.35,
        0.54,
      );
    } else {
      // Earthy dirt/wood dust cloud + bright impact sparks on crates/debris
      for (let i = 0; i < 4; i++) {
        const vel = new THREE.Vector3(
          normal.x * 1.3 + (Math.random() - 0.5) * 2.2,
          1.5 + Math.random() * 2.0,
          normal.z * 1.3 + (Math.random() - 0.5) * 2.2,
        );
        this.spawnParticle(
          point,
          vel,
          this.mats.smokeSprite,
          surface === 'wood' ? 0x8f7456 : 0x6e5a44,
          0.36,
          1.5,
          0.9,
          1.5,
          0.65,
        );
      }
      for (let i = 0; i < 3; i++) {
        this.spawnParticle(
          point,
          new THREE.Vector3(
            normal.x * 2.2 + (Math.random() - 0.5) * 3.2,
            1.4 + Math.random() * 1.8,
            normal.z * 2.2 + (Math.random() - 0.5) * 3.2,
          ),
          this.mats.sparkSprite,
          0xffd384,
          0.12,
          -0.18,
          0.26,
          10.5,
          0.85,
        );
      }
    }
  }

  private spawnBloodMist(point: THREE.Vector3): void {
    for (let i = 0; i < 4; i++) {
      this.spawnParticle(
        point,
        new THREE.Vector3((Math.random() - 0.5) * 1.8, 0.6 + Math.random() * 1.1, (Math.random() - 0.5) * 1.8),
        this.mats.smokeSprite,
        0x8a1616,
        0.26,
        0.8,
        0.45,
        2.5,
        0.72,
      );
    }
  }

  private spawnParticle(
    origin: THREE.Vector3,
    vel: THREE.Vector3,
    texture: THREE.CanvasTexture,
    colorHex: number,
    scale: number,
    grow: number,
    maxLife: number,
    gravity: number,
    opacity: number,
  ): void {
    if (this.particles.length >= 110) {
      const old = this.particles.shift()!;
      this.scene.remove(old.sprite);
      (old.sprite.material as THREE.SpriteMaterial).dispose();
    }
    const mat = new THREE.SpriteMaterial({
      map: texture,
      color: colorHex,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(origin);
    sprite.scale.set(scale, scale, 1);
    this.scene.add(sprite);
    this.particles.push({
      sprite,
      vel,
      gravity,
      grow,
      life: maxLife,
      maxLife,
      baseOpacity: opacity,
    });
  }

  private spawnTracer(start: THREE.Vector3, end: THREE.Vector3, colorHex: number): void {
    if (this.tracers.length >= 16) {
      const old = this.tracers.shift()!;
      this.scene.remove(old.line);
      old.line.geometry.dispose();
      (old.line.material as THREE.Material).dispose();
    }
    const geo = new THREE.BufferGeometry().setFromPoints([start.clone(), end.clone()]);
    const mat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.78,
    });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.085, maxLife: 0.085 });
  }

  private updateAtmosphereAndVfx(dt: number): void {
    // Flickering burning tank ember light
    this.world.wreckLight.intensity =
      2.7 + Math.sin(this.elapsedTime * 11) * 0.65 + Math.cos(this.elapsedTime * 19) * 0.4;

    // Gentle floating battlefield dust drift
    this.dustPoints.rotation.y += dt * 0.012;

    // Dense billowing dark smoke plumes + glowing embers rising from burning tank, truck & ruins
    this.smokeEmitTimer -= dt;
    if (this.smokeEmitTimer <= 0) {
      this.smokeEmitTimer = 0.26;
      for (const em of this.world.smokeEmitters) {
        _v3a.set(
          em.x + (Math.random() - 0.5) * em.radius,
          em.y,
          em.z + (Math.random() - 0.5) * em.radius,
        );
        this.spawnParticle(
          _v3a,
          new THREE.Vector3(0.85 + Math.random() * 0.55, 2.5 + Math.random() * 1.1, 0.42),
          this.mats.darkSmokeSprite,
          0x24201d,
          2.6,
          1.65,
          4.8,
          -0.14,
          0.56,
        );
        if (Math.random() < 0.65) {
          this.spawnParticle(
            _v3a,
            new THREE.Vector3((Math.random() - 0.5) * 1.1, 2.9 + Math.random() * 1.8, (Math.random() - 0.5) * 1.1),
            this.mats.sparkSprite,
            0xff8c2b,
            0.22,
            -0.06,
            1.6,
            -0.25,
            0.88,
          );
        }
      }
    }

    // Update spinning brass shell casings
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.life -= dt;
      s.vel.y -= 9.8 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      s.mesh.rotation.z += s.rotVel.z * dt;
      const gy = this.world.groundHeightAt(s.mesh.position.x, s.mesh.position.z) + 0.02;
      if (s.mesh.position.y < gy) {
        s.mesh.position.y = gy;
        s.vel.y = Math.abs(s.vel.y) * 0.35;
        s.vel.x *= 0.65;
        s.vel.z *= 0.65;
      }
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.shells.splice(i, 1);
      }
    }

    // Update particles (sparks, dust, smoke)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.vel.y -= pt.gravity * dt;
      pt.sprite.position.addScaledVector(pt.vel, dt);
      const nextScale = Math.max(0.02, pt.sprite.scale.x + pt.grow * dt);
      pt.sprite.scale.set(nextScale, nextScale, 1);
      const ratio = Math.max(0, pt.life / pt.maxLife);
      (pt.sprite.material as THREE.SpriteMaterial).opacity = pt.baseOpacity * ratio;
      if (pt.life <= 0) {
        this.scene.remove(pt.sprite);
        (pt.sprite.material as THREE.SpriteMaterial).dispose();
        this.particles.splice(i, 1);
      }
    }

    // Update tracer streaks
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      (tr.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, (tr.life / tr.maxLife) * 0.85);
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        (tr.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }

    // Kill feed timer
    if (this.killFeedTimer > 0) {
      this.killFeedTimer -= dt;
      if (this.killFeedTimer <= 0) this.killFeed = null;
    }
  }

  private setKillFeed(msg: string): void {
    this.killFeed = msg;
    this.killFeedTimer = 3.4;
  }

  private dampAngle(current: number, target: number, lambda: number, dt: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  // =========================================================================
  // RENDERING (SINGLE VIEWPORT 1P OR TRUE DUAL-CAMERA SPLIT-SCREEN 2P)
  // =========================================================================
  private renderFrame(): void {
    const size = this.renderer.getSize(_v3a as unknown as THREE.Vector2);
    const w = size.x;
    const h = size.y;

    this.renderer.setScissorTest(false);
    this.renderer.clear();

    if (this.players.length === 1) {
      const p1 = this.players[0];
      p1.bodyModel.root.visible = false;
      p1.viewmodel.root.visible = p1.alive;
      this.skyMesh.position.copy(p1.camera.position);
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.render(this.scene, p1.camera);
      return;
    }

    // True 2-Player Split-Screen via Scissor & Dual Viewports
    const p1 = this.players[0];
    const p2 = this.players[1];
    this.renderer.setScissorTest(true);

    // Viewport 1 (P1: Top in Horizontal Split, Left in Vertical Split)
    const v1x = 0;
    const v1y = this.splitOrientation === 'horizontal' ? Math.floor(h * 0.5) : 0;
    const v1w = this.splitOrientation === 'horizontal' ? w : Math.floor(w * 0.5);
    const v1h = this.splitOrientation === 'horizontal' ? Math.ceil(h * 0.5) : h;

    p1.bodyModel.root.visible = false;
    p1.viewmodel.root.visible = p1.alive;
    p2.bodyModel.root.visible = true;
    p2.viewmodel.root.visible = false;
    this.skyMesh.position.copy(p1.camera.position);

    this.renderer.setViewport(v1x, v1y, v1w, v1h);
    this.renderer.setScissor(v1x, v1y, v1w, v1h);
    this.renderer.render(this.scene, p1.camera);

    // Viewport 2 (P2: Bottom in Horizontal Split, Right in Vertical Split)
    const v2x = this.splitOrientation === 'horizontal' ? 0 : Math.floor(w * 0.5);
    const v2y = 0;
    const v2w = this.splitOrientation === 'horizontal' ? w : Math.ceil(w * 0.5);
    const v2h = this.splitOrientation === 'horizontal' ? Math.floor(h * 0.5) : h;

    p1.bodyModel.root.visible = true;
    p1.viewmodel.root.visible = false;
    p2.bodyModel.root.visible = false;
    p2.viewmodel.root.visible = p2.alive;
    this.skyMesh.position.copy(p2.camera.position);

    this.renderer.setViewport(v2x, v2y, v2w, v2h);
    this.renderer.setScissor(v2x, v2y, v2w, v2h);
    this.renderer.render(this.scene, p2.camera);

    this.renderer.setScissorTest(false);
  }

  private buildPlayerHud(p: PlayerActor): PlayerHudState {
    const spec = WW2_WEAPONS[p.weaponId];
    const pool = p.ammoByWeapon[p.weaponId];
    const spreadPx = Math.round(
      THREE.MathUtils.lerp(spec.hipSpread * 520, spec.adsSpread * 420, p.adsAlpha) +
        p.recoilZ * 110,
    );
    return {
      id: p.id,
      health: Math.ceil(p.health),
      maxHealth: p.maxHealth,
      alive: p.alive,
      respawnTimer: Math.max(0, Number(p.respawnTimer.toFixed(1))),
      weaponId: p.weaponId,
      weaponName: spec.name,
      ammoInMag: pool.mag,
      magSize: spec.magSize,
      ammoReserve: pool.reserve,
      reloading: p.reloading,
      reloadProgress: p.reloading
        ? Math.min(1, Math.max(0, 1 - p.reloadTimer / spec.reloadDuration))
        : 0,
      isAds: p.adsAlpha > 0.55,
      crouching: p.crouching,
      spreadPx,
      damageFlash: p.damageFlash,
      hitmarkerTimer: p.hitmarkerTimer,
      hitmarkerHeadshot: p.hitmarkerHeadshot,
      kills: p.kills,
      deaths: p.deaths,
    };
  }

  private emitHud(): void {
    const p1 = this.players[0];
    const p2 = this.players[1] || null;
    this.onHudUpdate({
      mode: this.mode,
      splitOrientation: this.splitOrientation,
      wave: this.wave,
      maxWaves: CAMPAIGN_MAX_WAVES,
      enemiesRemaining: this.enemies.filter((e) => e.alive).length,
      duelTargetKills: DUEL_TARGET_KILLS,
      pointerLocked: this.pointerLocked,
      gamepadConnected: this.gamepadConnected,
      gamepadName: this.gamepadName,
      p1: this.buildPlayerHud(p1),
      p2: p2 ? this.buildPlayerHud(p2) : null,
      killFeed: this.killFeed,
      matchStatus: this.matchStatus,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    if (document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // ignore
      }
    }

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockBound);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenuBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);

    for (const p of this.players) {
      p.viewmodel.dispose();
      p.bodyModel.dispose();
    }
    for (const e of this.enemies) {
      e.model.dispose();
    }
    for (const pt of this.particles) {
      (pt.sprite.material as THREE.SpriteMaterial).dispose();
    }
    for (const tr of this.tracers) {
      tr.line.geometry.dispose();
      (tr.line.material as THREE.Material).dispose();
    }

    this.shellGeo.dispose();
    this.decalGeo.dispose();
    this.dustGeo.dispose();
    this.dustMat.dispose();
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();

    this.world.dispose();
    this.mats.dispose();
    this.audio.dispose();
    this.envRenderTarget?.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
