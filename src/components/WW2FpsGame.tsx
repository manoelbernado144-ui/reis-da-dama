import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Columns2,
  Crosshair,
  FlipVertical2,
  Gamepad2,
  Play,
  RefreshCw,
  RotateCcw,
  Rows2,
  Shield,
  Smartphone,
  Swords,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { calculateMatchEntryFee, entrarNaPartida } from '../lib/matchEntry';
import type { WW2WeaponId } from '../lib/ww2FpsAudio';
import {
  WW2FpsEngine,
  type PlayerHudState,
  type SplitOrientation,
  type WW2GameMode,
  type WW2HudSnapshot,
} from '../lib/ww2FpsEngine';
import { WEAPON_ORDER, WW2_WEAPONS } from '../lib/ww2FpsWeapons';
import type { User } from '../types';

const COVER_IMG = '/src/assets/images/ww2_fps_battlefield_cover_1796702735121.jpg';

interface WW2FpsGameProps {
  user?: User | null;
  token?: string | null;
  onBack: () => void;
  onRequireLogin?: () => void;
  onOpenWallet?: () => void;
  onBalanceChanged?: (newBalanceCents: number) => void;
  onRefreshUser?: () => void;
  onArenaActiveChange?: (active: boolean) => void;
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints ?? 0) > 0 ||
    'ontouchstart' in window
  );
}

interface PlayerTouchPadProps {
  playerId: 1 | 2;
  player: PlayerHudState;
  compact: boolean;
  rotated180?: boolean;
  engineRef: React.MutableRefObject<WW2FpsEngine | null>;
}

/**
 * Independent multi-touch controller per player (tracks distinct pointerIds so P1 & P2
 * can move, aim, shoot, ADS, reload, crouch, and switch weapons simultaneously on one screen).
 */
const PlayerTouchPad: React.FC<PlayerTouchPadProps> = ({
  playerId,
  player,
  compact,
  rotated180 = false,
  engineRef,
}) => {
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerIdRef = useRef<number | null>(null);
  const lookPointerIdRef = useRef<number | null>(null);
  const lookLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const firePointerIdRef = useRef<number | null>(null);
  const fireLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [knob, setKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [firing, setFiring] = useState(false);

  const maxRadius = compact ? 30 : 38;
  const sign = rotated180 ? -1 : 1;

  const updateJoystick = useCallback(
    (clientX: number, clientY: number) => {
      const base = joyBaseRef.current;
      if (!base) return;
      const rect = base.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      // Convert screen delta into rotated local joystick space
      let dx = (clientX - cx) * sign;
      let dy = (clientY - cy) * sign;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      setKnob({ x: dx, y: dy });
      const nx = dx / maxRadius;
      const ny = -dy / maxRadius; // Up on stick = forward (+1)
      engineRef.current?.setPlayerTouchInput(playerId, {
        moveX: nx,
        moveY: ny,
        sprint: ny > 0.82 && Math.abs(nx) < 0.45,
      });
    },
    [engineRef, maxRadius, playerId, sign],
  );

  const releaseJoystick = useCallback(() => {
    joyPointerIdRef.current = null;
    setKnob({ x: 0, y: 0 });
    engineRef.current?.setPlayerTouchInput(playerId, {
      moveX: 0,
      moveY: 0,
      sprint: false,
    });
  }, [engineRef, playerId]);

  // Clean up active touch inputs on unmount
  useEffect(() => {
    return () => {
      engineRef.current?.setPlayerTouchInput(playerId, {
        moveX: 0,
        moveY: 0,
        fire: false,
        ads: false,
        sprint: false,
      });
    };
  }, [engineRef, playerId]);

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyPointerIdRef.current !== null) return;
    joyPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateJoystick(e.clientX, e.clientY);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateJoystick(e.clientX, e.clientY);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    releaseJoystick();
  };

  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerIdRef.current !== null) return;
    lookPointerIdRef.current = e.pointerId;
    lookLastRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerIdRef.current !== e.pointerId) return;
    const dx = (e.clientX - lookLastRef.current.x) * sign;
    const dy = (e.clientY - lookLastRef.current.y) * sign;
    lookLastRef.current = { x: e.clientX, y: e.clientY };
    engineRef.current?.addPlayerLookDelta(playerId, dx * 0.0052, dy * 0.0042);
  };

  const handleLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerIdRef.current !== e.pointerId) return;
    lookPointerIdRef.current = null;
  };

  // Fire button supports simultaneous hold-to-fire + drag-to-aim!
  const handleFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (firePointerIdRef.current !== null) return;
    firePointerIdRef.current = e.pointerId;
    fireLastRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
    setFiring(true);
    engineRef.current?.setPlayerTouchInput(playerId, { fire: true });
  };

  const handleFireMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (firePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    const dx = (e.clientX - fireLastRef.current.x) * sign;
    const dy = (e.clientY - fireLastRef.current.y) * sign;
    fireLastRef.current = { x: e.clientX, y: e.clientY };
    engineRef.current?.addPlayerLookDelta(playerId, dx * 0.0045, dy * 0.0038);
  };

  const handleFireUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (firePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    firePointerIdRef.current = null;
    setFiring(false);
    engineRef.current?.setPlayerTouchInput(playerId, { fire: false });
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-10 touch-none select-none">
      {/* Right-Half Invisible Touch-Drag Aim Surface */}
      <div
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookUp}
        onPointerCancel={handleLookUp}
        className="pointer-events-auto absolute top-0 right-0 bottom-0 left-[42%] touch-none"
      />

      {/* Left Thumb Virtual Analog Joystick */}
      <div
        ref={joyBaseRef}
        onPointerDown={handleJoyDown}
        onPointerMove={handleJoyMove}
        onPointerUp={handleJoyUp}
        onPointerCancel={handleJoyUp}
        className={`pointer-events-auto absolute ${
          compact ? 'bottom-11 left-3 h-[84px] w-[84px]' : 'bottom-14 left-5 h-[104px] w-[104px]'
        } flex touch-none items-center justify-center rounded-full border border-stone-400/40 bg-stone-950/60`}
      >
        <div
          className={`${
            compact ? 'h-9 w-9' : 'h-11 w-11'
          } rounded-full border border-amber-400/70 bg-stone-800/90 shadow-md`}
          style={{
            transform: `translate(${knob.x}px, ${knob.y}px)`,
          }}
        />
      </div>

      {/* Right Thumb Ergonomic Action Cluster (>= 44x44px hitboxes, zero backdrop-blur) */}
      <div
        className={`pointer-events-auto absolute ${
          compact ? 'right-3 bottom-11' : 'right-5 bottom-14'
        } flex flex-col items-end gap-2 touch-none`}
      >
        {/* Secondary tactical row: Weapon, Reload, Crouch */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              engineRef.current?.triggerPlayerAction(playerId, 'switchWeapon');
            }}
            className="flex h-11 min-w-[44px] items-center justify-center rounded-full border border-stone-500/50 bg-stone-950/80 px-2 font-mono text-[10px] font-bold text-stone-200 active:scale-95 active:border-amber-400"
          >
            ARMA
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              engineRef.current?.triggerPlayerAction(playerId, 'toggleCrouch');
            }}
            className={`flex h-11 min-w-[44px] items-center justify-center rounded-full border px-2 font-mono text-[10px] font-bold active:scale-95 ${
              player.crouching
                ? 'border-amber-400 bg-amber-500/30 text-amber-200'
                : 'border-stone-500/50 bg-stone-950/80 text-stone-200'
            }`}
          >
            AGACH
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              engineRef.current?.triggerPlayerAction(playerId, 'reload');
            }}
            aria-label="Recarregar"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-stone-500/50 bg-stone-950/80 text-stone-200 active:scale-95 active:border-amber-400"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        {/* Primary combat row: ADS Iron Sights + Big Fire/Drag Trigger */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              engineRef.current?.triggerPlayerAction(playerId, 'toggleAds');
            }}
            aria-label="Mira de Ferro"
            className={`flex h-12 w-12 items-center justify-center rounded-full border active:scale-95 ${
              player.isAds
                ? 'border-amber-400 bg-amber-500/35 text-amber-200'
                : 'border-stone-500/60 bg-stone-950/80 text-stone-200'
            }`}
          >
            <Crosshair className="h-5 w-5" />
          </button>
          <button
            type="button"
            onPointerDown={handleFireDown}
            onPointerMove={handleFireMove}
            onPointerUp={handleFireUp}
            onPointerCancel={handleFireUp}
            className={`flex ${
              compact ? 'h-14 w-14' : 'h-16 w-16'
            } touch-none items-center justify-center rounded-full border-2 font-mono text-[11px] font-extrabold tracking-wide uppercase transition-transform ${
              firing
                ? 'scale-95 border-amber-300 bg-red-600/90 text-white'
                : 'border-amber-400/80 bg-red-800/80 text-amber-100'
            }`}
          >
            ATIRAR
          </button>
        </div>
      </div>
    </div>
  );
};

interface ViewportHudProps {
  player: PlayerHudState;
  label: string;
  compact: boolean;
  isDuel: boolean;
  duelTarget: number;
  opponentKills?: number;
  touchEnabled: boolean;
  rotated180?: boolean;
  engineRef: React.MutableRefObject<WW2FpsEngine | null>;
}

const TacticalViewportHud: React.FC<ViewportHudProps> = ({
  player,
  label,
  compact,
  isDuel,
  duelTarget,
  opponentKills,
  touchEnabled,
  rotated180 = false,
  engineRef,
}) => {
  const lowHealthIntensity =
    player.health < 55 ? Math.min(0.88, ((55 - player.health) / 55) * 0.85) : 0;
  const bloodOpacity = Math.min(0.95, Math.max(lowHealthIntensity, player.damageFlash * 0.85));
  const reticleSize = Math.max(32, Math.min(72, 34 + player.spreadPx * 1.4));

  return (
    <div
      className="relative h-full w-full overflow-hidden select-none"
      style={rotated180 ? { transform: 'rotate(180deg)' } : undefined}
    >
      {/* Cinematic Blood Vignette on Damage & Low Health */}
      {bloodOpacity > 0.01 && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-75"
          style={{
            opacity: bloodOpacity,
            background:
              'radial-gradient(circle at center, rgba(120,0,0,0) 46%, rgba(135,10,10,0.48) 78%, rgba(92,4,4,0.88) 100%)',
          }}
        />
      )}

      {/* Subtle Corner Player Tag in Split-Screen */}
      {compact && (
        <div className="pointer-events-none absolute top-2.5 left-3 font-mono text-[11px] font-bold tracking-wider text-stone-200/85 tabular-nums">
          <span>{label}</span>
          {isDuel && typeof opponentKills === 'number' && (
            <span className="ml-2 text-amber-300/90">
              {player.kills}/{duelTarget}
            </span>
          )}
        </div>
      )}

      {/* Classic Medal of Honor Curved Bracket Reticle (Fades smoothly into 3D Iron Sights on ADS) */}
      {player.alive && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <svg
            width={reticleSize}
            height={reticleSize}
            viewBox="0 0 64 64"
            className="transition-opacity duration-100"
            style={{ opacity: player.isAds ? 0.12 : 0.8 }}
          >
            {/* Top, Right, Bottom, Left curved brackets */}
            <path
              d="M23 9 A24 24 0 0 1 41 9"
              fill="none"
              stroke="#f5f5f4"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <path
              d="M55 23 A24 24 0 0 1 55 41"
              fill="none"
              stroke="#f5f5f4"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <path
              d="M41 55 A24 24 0 0 1 23 55"
              fill="none"
              stroke="#f5f5f4"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <path
              d="M9 41 A24 24 0 0 1 9 23"
              fill="none"
              stroke="#f5f5f4"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <circle cx="32" cy="32" r="1.4" fill="#fafaf9" />
          </svg>

          {/* Crisp Hitmarker X on Target Hit */}
          {player.hitmarkerTimer > 0 && (
            <div className="absolute flex items-center justify-center">
              <div
                className={`h-4 w-[2px] rotate-45 ${
                  player.hitmarkerHeadshot ? 'bg-red-500' : 'bg-amber-200'
                }`}
              />
              <div
                className={`absolute h-4 w-[2px] -rotate-45 ${
                  player.hitmarkerHeadshot ? 'bg-red-500' : 'bg-amber-200'
                }`}
              />
            </div>
          )}
        </div>
      )}

      {/* Respawn Overlay when downed in Split-Screen / Co-op */}
      {!player.alive && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/55">
          <div className="font-mono text-xs font-semibold tracking-widest text-red-400 uppercase">
            Abatido em combate
          </div>
          {player.respawnTimer > 0 && (
            <div className="mt-1 font-mono text-lg font-bold text-stone-100 tabular-nums">
              Retornando em {player.respawnTimer.toFixed(1)}s
            </div>
          )}
        </div>
      )}

      {/* Independent Multi-Touch Controls Layer for Mobile/Web Touch */}
      {touchEnabled && player.alive && (
        <PlayerTouchPad
          playerId={player.id}
          player={player}
          compact={compact}
          rotated180={rotated180}
          engineRef={engineRef}
        />
      )}

      {/* Subtle Bottom-Left Soldier Stance Silhouette + Health Bar */}
      <div className="pointer-events-none absolute bottom-2.5 left-3.5 flex items-end gap-2">
        <svg
          width="18"
          height="26"
          viewBox="0 0 24 34"
          className={player.health <= 30 ? 'text-red-400/90' : 'text-stone-200/80'}
          aria-hidden="true"
        >
          {player.crouching ? (
            <path
              fill="currentColor"
              d="M12 7a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm-5 9 4-2h4l3 3-2 2-2-1-1 5 4 3-1 3-6-3-3 3-2-2 3-5-1-6Z"
            />
          ) : (
            <path
              fill="currentColor"
              d="M12 2a3.2 3.2 0 1 1 0 6.4A3.2 3.2 0 0 1 12 2Zm-4 8h8l2 7-2 1-1-4v7l2 10h-3l-2-8-2 8H7l2-10v-7l-1 4-2-1 2-7Z"
            />
          )}
        </svg>
        <div className="flex flex-col">
          <div className="flex items-baseline gap-1.5 font-mono text-[11px] text-stone-300/90 tabular-nums">
            <span className="text-stone-400">HP</span>
            <span
              className={`font-bold ${
                player.health <= 30 ? 'text-red-400' : 'text-stone-100'
              }`}
            >
              {player.health}
            </span>
          </div>
          <div className="mt-0.5 h-1 w-20 overflow-hidden bg-stone-900/85">
            <div
              className={`h-full transition-all duration-100 ${
                player.health <= 30 ? 'bg-red-500' : 'bg-stone-200/85'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, player.health))}%` }}
            />
          </div>
        </div>
      </div>

      {/* Subtle Bottom-Right Weapon & Ammo Readout */}
      <div className="pointer-events-none absolute right-3.5 bottom-2.5 text-right">
        <div className="font-mono text-[10px] tracking-wider text-stone-300/85">
          {player.weaponName}
        </div>
        <div className="flex items-baseline justify-end gap-1.5 font-mono tabular-nums">
          <span
            className={`${compact ? 'text-lg' : 'text-2xl'} font-bold ${
              player.ammoInMag === 0 ? 'text-red-400' : 'text-stone-100'
            }`}
          >
            {player.ammoInMag}
          </span>
          <span className="text-xs text-stone-400">/ {player.ammoReserve}</span>
        </div>
        {player.reloading && (
          <div className="mt-0.5 ml-auto h-1 w-20 overflow-hidden bg-stone-900/85">
            <div
              className="h-full bg-amber-400"
              style={{ width: `${Math.round(player.reloadProgress * 100)}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export const WW2FpsGame: React.FC<WW2FpsGameProps> = ({
  user = null,
  token = null,
  onBack,
  onRequireLogin,
  onOpenWallet,
  onBalanceChanged,
  onRefreshUser,
  onArenaActiveChange,
}) => {
  const { currency, exchangeRate, usdRates } = useCurrency();
  const [inMatch, setInMatch] = useState(false);
  const [selectedMode, setSelectedMode] = useState<WW2GameMode>('campaign');
  const [splitOrientation, setSplitOrientation] = useState<SplitOrientation>('horizontal');
  const [selectedWeapon, setSelectedWeapon] = useState<WW2WeaponId>('garand');
  const [touchControls, setTouchControls] = useState<boolean>(() => detectTouchDevice());
  const [tabletopFlipP1, setTabletopFlipP1] = useState<boolean>(false);
  const [muted, setMuted] = useState(false);
  const [hud, setHud] = useState<WW2HudSnapshot | null>(null);
  const [menuGamepad, setMenuGamepad] = useState<string | null>(null);
  const [coverError, setCoverError] = useState(false);
  const [entryError, setEntryError] = useState<string | null>(null);
  const [startingEntry, setStartingEntry] = useState(false);

  const entryFee = calculateMatchEntryFee({
    currency,
    exchangeRate,
    usdRates,
    action: 'start',
  });

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WW2FpsEngine | null>(null);

  // Notify platform shell to hide top/bottom chrome while in fullscreen 3D battle
  useEffect(() => {
    onArenaActiveChange?.(inMatch);
    return () => onArenaActiveChange?.(false);
  }, [inMatch, onArenaActiveChange]);

  // Live Gamepad detection on menu screen so P2 sees USB/Console controller immediately
  useEffect(() => {
    if (inMatch) return;
    const scan = () => {
      const pads = navigator.getGamepads?.() || [];
      let found: string | null = null;
      for (let i = 0; i < pads.length; i++) {
        if (pads[i]?.connected) {
          found = pads[i]!.id.slice(0, 34);
          break;
        }
      }
      setMenuGamepad(found);
    };
    scan();
    const id = window.setInterval(scan, 800);
    window.addEventListener('gamepadconnected', scan);
    window.addEventListener('gamepaddisconnected', scan);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('gamepadconnected', scan);
      window.removeEventListener('gamepaddisconnected', scan);
    };
  }, [inMatch]);

  // Mount Three.js FPS Engine cleanly in isolated ref container
  useEffect(() => {
    if (!inMatch || !canvasMountRef.current) return;
    const engine = new WW2FpsEngine({
      container: canvasMountRef.current,
      mode: selectedMode,
      splitOrientation,
      initialWeapon: selectedWeapon,
      onHudUpdate: (snapshot) => setHud(snapshot),
    });
    engine.setMuted(muted);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [inMatch, selectedMode, selectedWeapon]);

  // Sync mute & live split-screen orientation without recreating WebGL context
  useEffect(() => {
    engineRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    engineRef.current?.setSplitOrientation(splitOrientation);
  }, [splitOrientation]);

  const handleStartBattle = useCallback(async () => {
    if (startingEntry) return;
    setEntryError(null);
    setStartingEntry(true);
    try {
      const entry = await entrarNaPartida({
        gameId: 'ww2_fps',
        gameLabel: 'Frontline 1944 FPS',
        action: 'start',
        user,
        token,
        currency,
        exchangeRate,
        usdRates,
        stakeBrlCents: entryFee.canonicalBrlCents,
        debitViaSupabase: true,
        onRequireLogin: () => onRequireLogin?.(),
        onOpenWallet: () => onOpenWallet?.(),
        onBalanceChanged,
        onRefreshUser,
      });
      if (!entry.ok) {
        if (entry.error) setEntryError(entry.error);
        return;
      }
      setHud(null);
      setInMatch(true);
    } finally {
      setStartingEntry(false);
    }
  }, [
    currency,
    entryFee.canonicalBrlCents,
    exchangeRate,
    onBalanceChanged,
    onOpenWallet,
    onRefreshUser,
    onRequireLogin,
    startingEntry,
    token,
    usdRates,
    user,
  ]);

  const handleExitBattle = useCallback(() => {
    setInMatch(false);
    setHud(null);
  }, []);

  const toggleSplit = useCallback(() => {
    setSplitOrientation((prev) => (prev === 'horizontal' ? 'vertical' : 'horizontal'));
  }, []);

  // =========================================================================
  // ACTIVE FULLSCREEN 3D BATTLEFIELD VIEW
  // =========================================================================
  if (inMatch) {
    const isSplit = selectedMode === 'duel_p2' || selectedMode === 'coop_p2';
    const isFinished = Boolean(hud && hud.matchStatus !== 'playing');
    const flipP1 = isSplit && splitOrientation === 'horizontal' && touchControls && tabletopFlipP1;

    return (
      <div className="fixed inset-0 z-[55] touch-none overflow-hidden bg-[#1a1612] select-none">
        {/* Isolated WebGL Canvas Mount */}
        <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

        {/* Per-Viewport Minimalist Medal-of-Honor Tactical HUD + Independent Multi-Touch */}
        {hud && (
          <div
            className={`pointer-events-none absolute inset-0 z-10 grid ${
              isSplit
                ? splitOrientation === 'horizontal'
                  ? 'grid-rows-2'
                  : 'grid-cols-2'
                : 'grid-cols-1'
            }`}
          >
            <div
              className={
                isSplit
                  ? splitOrientation === 'horizontal'
                    ? 'border-b border-stone-950/90'
                    : 'border-r border-stone-950/90'
                  : ''
              }
            >
              <TacticalViewportHud
                player={hud.p1}
                label={touchControls ? 'P1 · Touch' : 'P1 · Aliado'}
                compact={isSplit}
                isDuel={hud.mode === 'duel_p2'}
                duelTarget={hud.duelTargetKills}
                opponentKills={hud.p2?.kills}
                touchEnabled={touchControls && !isFinished}
                rotated180={flipP1}
                engineRef={engineRef}
              />
            </div>

            {isSplit && hud.p2 && (
              <div>
                <TacticalViewportHud
                  player={hud.p2}
                  label={
                    touchControls
                      ? 'P2 · Touch'
                      : hud.gamepadConnected
                        ? 'P2 · Controle'
                        : 'P2 · Teclado'
                  }
                  compact
                  isDuel={hud.mode === 'duel_p2'}
                  duelTarget={hud.duelTargetKills}
                  opponentKills={hud.p1.kills}
                  touchEnabled={touchControls && !isFinished}
                  engineRef={engineRef}
                />
              </div>
            )}
          </div>
        )}

        {/* Top-Center Ultra-Minimal Objective & Kill Feed Strip */}
        {hud && (
          <div className="pointer-events-none absolute top-2.5 left-1/2 z-20 -translate-x-1/2 text-center">
            <div className="inline-flex items-center gap-2.5 rounded bg-stone-950/85 px-3 py-1 font-mono text-[11px] text-stone-200 tabular-nums">
              {hud.mode === 'duel_p2' ? (
                <>
                  <span className="font-bold text-amber-300">P1 {hud.p1.kills}</span>
                  <span className="text-stone-500">×</span>
                  <span className="font-bold text-stone-100">{hud.p2?.kills ?? 0} P2</span>
                  <span className="text-stone-500">·</span>
                  <span className="text-stone-400">Meta {hud.duelTargetKills}</span>
                </>
              ) : (
                <>
                  <span className="font-semibold text-amber-300">
                    Onda {hud.wave}/{hud.maxWaves}
                  </span>
                  <span className="text-stone-500">·</span>
                  <span>{hud.enemiesRemaining} inimigos</span>
                  <span className="text-stone-500">·</span>
                  <span className="text-stone-300">
                    Abates {hud.p1.kills + (hud.p2?.kills ?? 0)}
                  </span>
                </>
              )}
            </div>
            {hud.killFeed && (
              <div className="mt-1 font-mono text-[11px] font-semibold text-amber-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                {hud.killFeed}
              </div>
            )}
          </div>
        )}

        {/* Top-Right Compact Utility Controls (Touch Toggle, Tabletop Flip, Split, Audio, Menu) */}
        <div className="absolute top-2 right-2.5 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTouchControls((v) => !v)}
            title="Ativar / Ocultar Controles Touch na Tela"
            className={`inline-flex min-h-[36px] items-center gap-1 rounded border px-2 py-1 font-mono text-[10px] font-semibold transition-colors ${
              touchControls
                ? 'border-amber-400/80 bg-amber-500/25 text-amber-200'
                : 'border-stone-700/80 bg-stone-950/90 text-stone-300 hover:border-amber-400/60'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Touch</span>
          </button>

          {isSplit && splitOrientation === 'horizontal' && touchControls && (
            <button
              type="button"
              onClick={() => setTabletopFlipP1((f) => !f)}
              title="Espelhar P1 (180°) para jogar Frente a Frente no celular"
              className={`inline-flex min-h-[36px] items-center gap-1 rounded border px-2 py-1 font-mono text-[10px] font-semibold transition-colors ${
                tabletopFlipP1
                  ? 'border-amber-400/80 bg-amber-500/25 text-amber-200'
                  : 'border-stone-700/80 bg-stone-950/90 text-stone-300 hover:border-amber-400/60'
              }`}
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">180°</span>
            </button>
          )}

          {isSplit && (
            <button
              type="button"
              onClick={toggleSplit}
              title="Alternar Divisão Horizontal / Vertical"
              className="inline-flex min-h-[36px] items-center gap-1 rounded border border-stone-700/80 bg-stone-950/90 px-2 py-1 font-mono text-[10px] font-semibold text-stone-200 transition-colors hover:border-amber-400/70 hover:text-amber-300"
            >
              {splitOrientation === 'horizontal' ? (
                <Rows2 className="h-3.5 w-3.5" />
              ) : (
                <Columns2 className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {splitOrientation === 'horizontal' ? 'Horiz.' : 'Vert.'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            title={muted ? 'Ativar Áudio' : 'Silenciar Áudio'}
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-stone-700/80 bg-stone-950/90 text-stone-200 transition-colors hover:border-amber-400/70 hover:text-amber-300"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={handleExitBattle}
            className="inline-flex min-h-[36px] items-center gap-1 rounded border border-stone-700/80 bg-stone-950/90 px-2.5 py-1 text-xs font-semibold text-stone-200 transition-colors hover:border-red-400/70 hover:text-red-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Menu</span>
          </button>
        </div>

        {/* Unobtrusive Pointer-Lock Prompt (only on desktop when Touch Controls are OFF) */}
        {hud && !touchControls && !hud.pointerLocked && !isFinished && (
          <div className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
            <button
              type="button"
              onClick={() => engineRef.current?.requestPointerLock()}
              className="inline-flex items-center gap-2 rounded border border-amber-500/50 bg-stone-950/92 px-3.5 py-1.5 font-mono text-[11px] font-medium text-amber-200 transition-colors hover:bg-stone-900"
            >
              <Crosshair className="h-3.5 w-3.5 text-amber-400" />
              <span>Clique para travar mira do Mouse (P1) · ESC solta</span>
            </button>
          </div>
        )}

        {/* Match End Overlay (Victory / Defeat / P1 or P2 Duel Winner) */}
        {hud && isFinished && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-4">
            <div className="w-full max-w-md rounded-lg border border-stone-700 bg-[#141210] p-6 text-center shadow-2xl">
              <div className="font-mono text-xs tracking-widest text-amber-400 uppercase">
                Operação Normandia 1944
              </div>
              <h2 className="mt-2 text-2xl font-bold text-stone-100">
                {hud.matchStatus === 'victory'
                  ? 'Vitória Aliada'
                  : hud.matchStatus === 'defeat'
                    ? 'Esquadrão Abatido'
                    : hud.matchStatus === 'p1_wins'
                      ? 'Jogador 1 Venceu o Duelo'
                      : 'Jogador 2 Venceu o Duelo'}
              </h2>
              <p className="mt-2 text-sm text-stone-400">
                {hud.mode === 'duel_p2'
                  ? `Placar final: P1 ${hud.p1.kills} × ${hud.p2?.kills ?? 0} P2`
                  : `Abates confirmados: ${hud.p1.kills + (hud.p2?.kills ?? 0)} · Onda ${hud.wave}/${hud.maxWaves}`}
              </p>

              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => engineRef.current?.restartMatch()}
                  className="inline-flex items-center gap-2 rounded bg-amber-500 px-5 py-2.5 text-sm font-bold text-stone-950 transition-colors hover:bg-amber-400"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Jogar Novamente</span>
                </button>
                <button
                  type="button"
                  onClick={handleExitBattle}
                  className="inline-flex items-center gap-2 rounded border border-stone-700 bg-stone-900 px-4 py-2.5 text-sm font-semibold text-stone-200 transition-colors hover:bg-stone-800"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Menu Inicial</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // MEDAL OF HONOR STYLE CINEMATIC BRIEFING MENU
  // =========================================================================
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-5 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-stone-300 transition-colors hover:text-amber-300"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Voltar aos Jogos</span>
        </button>
        <div className="flex items-center gap-2 text-xs text-stone-400">
          <span>Normandia 1944</span>
          <span aria-hidden="true">·</span>
          <span>FPS 3D WebGL</span>
          <span aria-hidden="true">·</span>
          <span>PC, Gamepad e Celular Touch</span>
        </div>
      </div>

      {/* Hero Cover Banner with Measured Scrim */}
      <div className="relative overflow-hidden rounded-xl border border-stone-800 bg-[#12100e]">
        <div className="relative h-64 w-full sm:h-80">
          {!coverError ? (
            <img
              src={COVER_IMG}
              alt="Campo de batalha em vila europeia em ruínas na Normandia 1944"
              referrerPolicy="no-referrer"
              onError={() => setCoverError(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-stone-900 via-amber-950/50 to-stone-950" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#12100e] via-[#12100e]/55 to-black/25" />

          <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
            <div className="text-xs font-medium tracking-widest text-amber-400/90 uppercase">
              Frente Ocidental · Operação Overlord
            </div>
            <h1 className="mt-1.5 max-w-2xl text-3xl font-extrabold tracking-tight text-stone-100 sm:text-4xl">
              Frontline 1944: Vila em Ruínas
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-300">
              Combate tático em primeira pessoa com mãos detalhadas segurando o fuzil, recarga e
              caminhada fluidas, raios de sol sobre nuvens de guerra, fumaça densa dos destroços e
              tela dividida para 2 jogadores no PC, Gamepad ou direto no Touch do celular.
            </p>
          </div>
        </div>

        {/* Mode Selection & Loadout Controls */}
        <div className="grid gap-8 border-t border-stone-800/90 p-6 sm:p-8 lg:grid-cols-12">
          {/* Left 7 Columns: Mode, Split-Screen & Touch Configuration */}
          <div className="space-y-6 lg:col-span-7">
            <div>
              <h2 className="text-sm font-semibold text-stone-200">Modo de Operação</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setSelectedMode('campaign')}
                  className={`flex flex-col items-start rounded-lg border p-4 text-left transition-colors ${
                    selectedMode === 'campaign'
                      ? 'border-amber-500/80 bg-amber-500/10 text-stone-100'
                      : 'border-stone-800 bg-stone-900/50 text-stone-300 hover:border-stone-700'
                  }`}
                >
                  <Shield className="h-5 w-5 text-amber-400" />
                  <span className="mt-3 text-sm font-bold">1 Jogador · Campanha</span>
                  <span className="mt-1 text-xs leading-relaxed text-stone-400">
                    3 ondas contra esquadrões inimigos animados que buscam cobertura e atiram de
                    volta.
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedMode('duel_p2')}
                  className={`flex flex-col items-start rounded-lg border p-4 text-left transition-colors ${
                    selectedMode === 'duel_p2'
                      ? 'border-amber-500/80 bg-amber-500/10 text-stone-100'
                      : 'border-stone-800 bg-stone-900/50 text-stone-300 hover:border-stone-700'
                  }`}
                >
                  <Swords className="h-5 w-5 text-amber-400" />
                  <span className="mt-3 text-sm font-bold">2 Jogadores · Duelo P2</span>
                  <span className="mt-1 text-xs leading-relaxed text-stone-400">
                    Duelo local 1v1 em tela dividida no PC ou no celular (multi-touch independente).
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedMode('coop_p2')}
                  className={`flex flex-col items-start rounded-lg border p-4 text-left transition-colors ${
                    selectedMode === 'coop_p2'
                      ? 'border-amber-500/80 bg-amber-500/10 text-stone-100'
                      : 'border-stone-800 bg-stone-900/50 text-stone-300 hover:border-stone-700'
                  }`}
                >
                  <Users className="h-5 w-5 text-amber-400" />
                  <span className="mt-3 text-sm font-bold">2 Jogadores · Co-op P2</span>
                  <span className="mt-1 text-xs leading-relaxed text-stone-400">
                    P1 e P2 lutam juntos em tela dividida no teclado, controle ou touch do celular.
                  </span>
                </button>
              </div>
            </div>

            {/* Split-Screen & Mobile Touch Controls Settings */}
            <div className="space-y-4 border-t border-stone-800/80 pt-5">
              {(selectedMode === 'duel_p2' || selectedMode === 'coop_p2') && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-stone-200">
                      Divisão da Tela (P1 / P2)
                    </div>
                    <div className="mt-0.5 text-xs text-stone-400">
                      Horizontal é ideal para celular; vertical ótimo em telas largas.
                    </div>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-stone-900 p-1">
                    <button
                      type="button"
                      onClick={() => setSplitOrientation('horizontal')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        splitOrientation === 'horizontal'
                          ? 'bg-amber-500 text-stone-950'
                          : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      <Rows2 className="h-3.5 w-3.5" />
                      <span>Horizontal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitOrientation('vertical')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        splitOrientation === 'vertical'
                          ? 'bg-amber-500 text-stone-950'
                          : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      <Columns2 className="h-3.5 w-3.5" />
                      <span>Vertical</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-stone-200">
                    Controles Touch na Tela (Celular / Tablet)
                  </div>
                  <div className="mt-0.5 text-xs text-stone-400">
                    Joysticks virtuais, mira por toque e botões independentes para P1 e P2 sem
                    teclado/mouse.
                  </div>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-stone-900 p-1">
                  <button
                    type="button"
                    onClick={() => setTouchControls(true)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      touchControls
                        ? 'bg-amber-500 text-stone-950'
                        : 'text-stone-300 hover:text-white'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    <span>Ativado</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTouchControls(false)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      !touchControls
                        ? 'bg-amber-500 text-stone-950'
                        : 'text-stone-300 hover:text-white'
                    }`}
                  >
                    <span>PC (Mouse/Teclado)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Primary Weapon Selection */}
            <div className="border-t border-stone-800/80 pt-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-stone-200">Armamento Inicial</h2>
                <span className="text-xs text-stone-400">Troque em combate (1-3 / Q / ARMA)</span>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {WEAPON_ORDER.map((id) => {
                  const w = WW2_WEAPONS[id];
                  const active = selectedWeapon === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelectedWeapon(id)}
                      className={`rounded-lg border px-3.5 py-3 text-left transition-colors ${
                        active
                          ? 'border-amber-500/80 bg-amber-500/10 text-stone-100'
                          : 'border-stone-800 bg-stone-900/50 text-stone-300 hover:border-stone-700'
                      }`}
                    >
                      <div className="text-sm font-bold">{w.name}</div>
                      <div className="mt-0.5 text-xs text-stone-400">{w.subtitle}</div>
                      <div className="mt-2 font-mono text-[11px] text-amber-300/90 tabular-nums">
                        Dano {w.damage} · Carregador {w.magSize}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right 5 Columns: Controls Reference & Primary Launch CTA */}
          <div className="flex flex-col justify-between gap-6 border-t border-stone-800/80 pt-6 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-stone-200">Controles Táticos</h2>

              <div className="space-y-1.5 text-xs text-stone-300">
                <div className="font-semibold text-amber-300">
                  Celular / Touch (1P e 2P Simultâneo)
                </div>
                <div className="grid grid-cols-2 gap-y-1 text-stone-400">
                  <span>Mover / Correr</span>
                  <span className="font-mono text-stone-200">Analógico Esquerdo</span>
                  <span>Mirar / Atirar</span>
                  <span className="font-mono text-stone-200">Arrastar Tela · ATIRAR</span>
                  <span>Mira / Recarga / Arma</span>
                  <span className="font-mono text-stone-200">Botões Direitos · 180°</span>
                </div>
              </div>

              <div className="space-y-1.5 border-t border-stone-800/80 pt-3.5 text-xs text-stone-300">
                <div className="font-semibold text-amber-300">PC · Jogador 1 (Teclado + Mouse)</div>
                <div className="grid grid-cols-2 gap-y-1 text-stone-400">
                  <span>Mover / Correr</span>
                  <span className="font-mono text-stone-200">WASD · Shift</span>
                  <span>Mirar / Atirar / ADS</span>
                  <span className="font-mono text-stone-200">Mouse · Espaço · Dir./V</span>
                  <span>Recarregar / Arma / Agachar</span>
                  <span className="font-mono text-stone-200">R · 1-3 / Q · C</span>
                </div>
              </div>

              <div className="space-y-1.5 border-t border-stone-800/80 pt-3.5 text-xs text-stone-300">
                <div className="font-semibold text-amber-300">
                  PC · Jogador 2 (Teclado ou Gamepad USB)
                </div>
                <div className="grid grid-cols-2 gap-y-1 text-stone-400">
                  <span>Mover / Mirar</span>
                  <span className="font-mono text-stone-200">Setas · I J K L</span>
                  <span>Atirar / Mira / Recarga</span>
                  <span className="font-mono text-stone-200">Enter · RShift/U · O/P/M</span>
                  <span>Controle USB / Console</span>
                  <span className="font-mono text-stone-200">Analógicos · RT / LT / X / Y</span>
                </div>
                <div className="flex items-center gap-2 pt-1 text-xs text-stone-400">
                  <Gamepad2 className="h-4 w-4 text-amber-400" />
                  <span>
                    {menuGamepad
                      ? `Controle detectado para P2: ${menuGamepad}`
                      : 'Suporte automático a Gamepad USB/Bluetooth para P2'}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              {entryError && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-200">
                  {entryError}
                </div>
              )}
              <div className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900/70 px-3.5 py-2 text-xs">
                <span className="text-stone-400">Taxa de Entrada Competitiva</span>
                <span className="font-mono font-bold text-amber-400">{entryFee.displayLabel}</span>
              </div>
              <button
                type="button"
                disabled={startingEntry}
                onClick={() => void handleStartBattle()}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-lg bg-amber-500 px-6 py-3.5 text-sm font-bold text-stone-950 transition-colors hover:bg-amber-400 active:scale-[0.99] disabled:opacity-60"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>
                  {startingEntry
                    ? 'Validando entrada...'
                    : selectedMode === 'campaign'
                      ? `Iniciar Campanha · ${entryFee.displayLabel}`
                      : selectedMode === 'duel_p2'
                        ? `Iniciar Duelo P2 · ${entryFee.displayLabel}`
                        : `Iniciar Co-op P2 · ${entryFee.displayLabel}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
