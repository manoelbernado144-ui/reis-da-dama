import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Check,
  Copy,
  Flag,
  Play,
  RotateCcw,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { useI18n } from '../lib/i18n';
import {
  RacingEngine,
  TOTAL_LAPS,
  getCircuitMinimapData,
  type RaceControlsInput,
  type RaceGameMode,
  type RaceHudSnapshot,
} from '../lib/racingEngine';
import { supabase } from '../lib/supabase';
import type {
  CorridaTelemetryPacket,
  GameRoomState,
  RoomSummary,
  User,
  UserBanInfo,
} from '../types';
import { RaceTopHud } from './RaceTopHud';
import { StakeSelector } from './StakeSelector';
import { UndergroundDriftControls } from './UndergroundDriftControls';

interface CorridaGameProps {
  /** Locked standalone game mode: 'drift' (Underground Drift) or 'f1' (Formula 1 Grand Prix) */
  mode?: RaceGameMode;
  /** Launch straight into the 3D race immediately (used for standalone F1 Grand Prix) */
  autoStartSolo?: boolean;
  /** Notifies AppShell when 3D fullscreen race is active so bottom nav can be hidden */
  onArenaActiveChange?: (active: boolean) => void;
  token: string | null;
  user: User | null;
  autoJoinCode?: string | null;
  autoCreateStakeCents?: number | null;
  onAutoActionConsumed?: () => void;
  onBack: () => void;
  onRequireLogin: () => void;
  onRequireRules?: () => void;
  onBanned?: (message: string, ban?: UserBanInfo | null) => void;
  onOpenWallet: () => void;
  onBalanceChanged: (balanceCents: number) => void;
  onRefreshUser: () => void;
}

const INITIAL_HUD: RaceHudSnapshot = {
  speedKmh: 0,
  gear: 1,
  nitro: 100,
  nitroActive: false,
  lap: 1,
  totalLaps: TOTAL_LAPS,
  totalProgress: 0,
  opponentProgress: 0,
  position: 1,
  playerX: 0,
  playerZ: 0,
  opponentX: 0,
  opponentZ: 0,
  wrongWay: false,
  drifting: false,
  inShortcut: false,
  shortcutLabel: null,
  airborne: false,
  distanceMeters: 0,
  totalDistanceMeters: 3000,
  elapsedMs: 0,
  steerAngle: 0,
  driftAngleDeg: 0,
  driftScore: 0,
  motionBlur: 0,
  rpmRatio: 0.25,
  currentLapMs: 0,
  bestLapMs: null,
  penaltyMs: 0,
  inDrsZone: false,
  drsOpen: false,
  inPitLane: false,
  trackLimitsCount: 0,
  jumpStartPenalty: false,
  stewardAlert: null,
  f1LightsLit: 0,
};

function formatRaceTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export const CorridaGame: React.FC<CorridaGameProps> = ({
  mode = 'drift',
  autoStartSolo = false,
  onArenaActiveChange,
  token,
  user,
  autoJoinCode,
  autoCreateStakeCents,
  onAutoActionConsumed,
  onBack,
  onRequireLogin,
  onRequireRules,
  onBanned,
  onOpenWallet,
  onBalanceChanged,
  onRefreshUser,
}) => {
  const { formatMoney } = useCurrency();
  const { t } = useI18n();
  const minimap = useMemo(() => getCircuitMinimapData(), []);
  const gameMode: RaceGameMode = mode;

  const [wsConnected, setWsConnected] = useState(false);
  const [openRooms, setOpenRooms] = useState<RoomSummary[]>([]);
  const [room, setRoom] = useState<GameRoomState | null>(null);
  const [mySlot, setMySlot] = useState<1 | 2>(1);
  const [stakeCents, setStakeCents] = useState<number>(autoCreateStakeCents || 500);
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Solo 3D race mode (starts immediately when autoStartSolo is true)
  const [soloActive, setSoloActive] = useState<boolean>(() => Boolean(autoStartSolo));
  const [soloFinishMs, setSoloFinishMs] = useState<number | null>(null);
  const [soloRunId, setSoloRunId] = useState(0);

  // Race HUD & UI controls
  const [hud, setHud] = useState<RaceHudSnapshot>(INITIAL_HUD);
  const [f1StartLights, setF1StartLights] = useState<number>(0);
  const [f1LightsOverlay, setF1LightsOverlay] = useState<'hidden' | 'red' | 'go'>('hidden');
  const [driftCountdown, setDriftCountdown] = useState<'hidden' | '3' | '2' | '1' | 'go'>('hidden');
  const [customModelUrl, setCustomModelUrl] = useState<string>('');
  const [muted, setMuted] = useState(false);
  const [touchState, setTouchState] = useState<RaceControlsInput>({
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    nitro: false,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const rtChannelRef = useRef<RealtimeChannel | null>(null);
  const rtSubscribedRef = useRef(false);
  const clockOffsetMsRef = useRef(0);
  const lastOppTsRef = useRef(0);
  const roomRef = useRef<GameRoomState | null>(null);
  roomRef.current = room;
  const mySlotRef = useRef<1 | 2>(1);
  mySlotRef.current = mySlot;

  const pendingAutoJoinRef = useRef<string | null>(autoJoinCode ?? null);
  pendingAutoJoinRef.current = autoJoinCode ?? null;
  const pendingAutoCreateRef = useRef<number | null>(autoCreateStakeCents ?? null);
  pendingAutoCreateRef.current = autoCreateStakeCents ?? null;

  // WebSocket Room Lifecycle Connection
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      ws.send(JSON.stringify({ type: 'room:list' }));
      if (pendingAutoJoinRef.current && token) {
        ws.send(
          JSON.stringify({
            type: 'room:join',
            gameType: 'corrida',
            code: pendingAutoJoinRef.current,
            token,
          })
        );
        onAutoActionConsumed?.();
      } else if (pendingAutoCreateRef.current && token) {
        ws.send(
          JSON.stringify({
            type: 'room:create',
            gameType: 'corrida',
            mode: 'online',
            stakeCents: pendingAutoCreateRef.current,
            token,
          })
        );
        onAutoActionConsumed?.();
      }
    };
    ws.onclose = () => setWsConnected(false);

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as {
          type?: string;
          rooms?: RoomSummary[];
          room?: GameRoomState;
          slot?: 1 | 2;
          serverNow?: number;
          error?: string;
          code?: string;
          ban?: UserBanInfo | null;
          userBalanceCents?: number | null;
          balanceCents?: number | null;
          packet?: CorridaTelemetryPacket;
        };

        if (typeof msg.serverNow === 'number') {
          clockOffsetMsRef.current = msg.serverNow - Date.now();
        }

        if (msg.type === 'auth:banned') {
          setRoom(null);
          onBanned?.(msg.error || 'Conta suspensa por violação das regras', msg.ban ?? null);
          return;
        }

        if (msg.type === 'room:list' && msg.rooms) {
          setOpenRooms(msg.rooms.filter((r) => r.gameType === 'corrida'));
        } else if (msg.type === 'room:error' && msg.error) {
          setError(msg.error);
          setErrorCode(msg.code || null);
          if (msg.code === 'RULES_REQUIRED') {
            onRequireRules?.();
          }
        } else if (msg.type === 'room:joined' && msg.room && msg.room.gameType === 'corrida') {
          setError(null);
          setErrorCode(null);
          setSoloActive(false);
          setSoloFinishMs(null);
          lastOppTsRef.current = 0;
          setRoom(msg.room);
          if (msg.slot) setMySlot(msg.slot);
          if (typeof msg.userBalanceCents === 'number') {
            onBalanceChanged(msg.userBalanceCents);
          }
        } else if (msg.type === 'match:started' && msg.room && msg.room.gameType === 'corrida') {
          setRoom(msg.room);
        } else if (msg.type === 'match:ended' && msg.room && msg.room.gameType === 'corrida') {
          setRoom(msg.room);
          engineRef.current?.stopRace();
          onRefreshUser();
        } else if (msg.type === 'wallet:credited' && typeof msg.balanceCents === 'number') {
          onBalanceChanged(msg.balanceCents);
        } else if (msg.type === 'corrida:telemetry' && msg.packet) {
          if (msg.packet.slot !== mySlotRef.current && msg.packet.ts >= lastOppTsRef.current) {
            lastOppTsRef.current = msg.packet.ts;
            engineRef.current?.setOpponentTelemetry(msg.packet);
          }
        }
      } catch {
        // ignore malformed packets
      }
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'room:leave' }));
      }
      ws.close();
    };
  }, [token]);

  // Supabase Realtime Broadcast Channel for ultra-low-latency car telemetry sync
  const activeRoomCode = room?.code || null;
  useEffect(() => {
    if (!activeRoomCode || !supabase) {
      rtChannelRef.current = null;
      rtSubscribedRef.current = false;
      return;
    }

    const channel = supabase.channel(`corrida-room-${activeRoomCode}`, {
      config: { broadcast: { self: false, ack: false } },
    });

    channel
      .on('broadcast', { event: 'telemetry' }, ({ payload }) => {
        const packet = payload as CorridaTelemetryPacket | undefined;
        if (packet && packet.slot !== mySlotRef.current && packet.ts >= lastOppTsRef.current) {
          lastOppTsRef.current = packet.ts;
          engineRef.current?.setOpponentTelemetry(packet);
        }
      })
      .subscribe((status) => {
        rtSubscribedRef.current = status === 'SUBSCRIBED';
      });

    rtChannelRef.current = channel;

    return () => {
      rtSubscribedRef.current = false;
      rtChannelRef.current = null;
      supabase?.removeChannel(channel);
    };
  }, [activeRoomCode]);

  const inArena = Boolean(room || soloActive);
  const activeCustomModelUrl = customModelUrl.trim() || null;
  const arenaSessionKey = room
    ? `pvp-${room.code}-${mySlot}-${gameMode}`
    : soloActive
      ? `solo-${gameMode}-${soloRunId}`
      : '';

  // Notify parent layout to hide fixed bottom bar whenever active 3D race is running
  useEffect(() => {
    onArenaActiveChange?.(inArena);
    return () => {
      onArenaActiveChange?.(false);
    };
  }, [inArena, onArenaActiveChange]);

  // Mount Three.js RacingEngine whenever entering the 3D arena
  useEffect(() => {
    if (!inArena || !canvasMountRef.current) return;

    const mountEl = canvasMountRef.current;
    setHud(INITIAL_HUD);

    const engine = new RacingEngine({
      container: mountEl,
      playerSlot: room ? mySlot : 1,
      totalLaps: room?.corrida?.totalLaps ?? TOTAL_LAPS,
      soloAiOpponent: !room && soloActive,
      gameMode,
      customModelUrl: activeCustomModelUrl,
      callbacks: {
        onHudUpdate: (snapshot) => {
          setHud(snapshot);
        },
        onTelemetrySend: (packet) => {
          const active = roomRef.current;
          if (!active || active.status !== 'playing') return;

          // 1. Primary: Supabase Realtime Broadcast (low-latency edge fanout)
          if (rtChannelRef.current && rtSubscribedRef.current) {
            void rtChannelRef.current.send({
              type: 'broadcast',
              event: 'telemetry',
              payload: packet,
            });
          }

          // 2. Fallback / server sync: WebSocket relay
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'corrida:telemetry',
                code: active.code,
                packet,
              })
            );
          }
        },
        onFinish: (finishTimeMs) => {
          const active = roomRef.current;
          if (active && active.status === 'playing') {
            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
              wsRef.current.send(
                JSON.stringify({
                  type: 'corrida:finish',
                  code: active.code,
                  finishTimeMs,
                })
              );
            }
          } else {
            setSoloFinishMs(finishTimeMs);
          }
        },
      },
    });

    engine.setMuted(muted);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [arenaSessionKey]);

  // Keep mute state synced with engine
  useEffect(() => {
    engineRef.current?.setMuted(muted);
  }, [muted]);

  // Mobile browser requirement: automatically unlock Web Audio on the player's very first touch/tap/key
  useEffect(() => {
    if (!inArena) return;
    const handleFirstGesture = () => {
      engineRef.current?.unlockAudio();
    };
    window.addEventListener('touchstart', handleFirstGesture, { passive: true });
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture);
    return () => {
      window.removeEventListener('touchstart', handleFirstGesture);
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [inArena]);

  // Mode-exclusive Start Procedure:
  // - Mode 1 (Underground Drift): Referee 3, 2, 1, JÁ! street start
  // - Mode 2 (Formula 1 Grand Prix): Official 5-Red-Lights gantry (1/sec -> random hold -> ALL LIGHTS OUT!)
  const pvpRaceStartAt = room?.status === 'playing' ? room.corrida?.raceStartAt ?? null : null;
  useEffect(() => {
    if (!inArena) {
      setF1LightsOverlay('hidden');
      setF1StartLights(0);
      setDriftCountdown('hidden');
      return;
    }

    // Waiting for opponent in PvP room
    if (room && room.status === 'waiting') {
      setF1LightsOverlay('hidden');
      setF1StartLights(0);
      setDriftCountdown('hidden');
      engineRef.current?.setF1LightsSequence(0, false);
      return;
    }

    // Match already finished
    if (room && room.status === 'finished') {
      setF1LightsOverlay('hidden');
      setDriftCountdown('hidden');
      engineRef.current?.stopRace();
      return;
    }

    if (gameMode === 'drift') {
      // MODO 1: UNDERGROUND DRIFT — Animated Referee 3, 2, 1, JÁ!
      setF1LightsOverlay('hidden');
      setF1StartLights(0);
      const targetStartMs =
        pvpRaceStartAt !== null ? pvpRaceStartAt - clockOffsetMsRef.current : Date.now() + 3200;

      let lastStage: 'waiting' | '3' | '2' | '1' | 'go' = 'waiting';
      let launched = false;
      let goHideTimer: number | null = null;

      const tickDriftStart = () => {
        const remaining = targetStartMs - Date.now();
        if (remaining <= 0) {
          if (!launched) {
            launched = true;
            setDriftCountdown('go');
            engineRef.current?.setCountdownStage('go');
            engineRef.current?.startRace();
            goHideTimer = window.setTimeout(() => {
              setDriftCountdown('hidden');
            }, 900);
          }
          return;
        }
        const stage: '3' | '2' | '1' = remaining > 2000 ? '3' : remaining > 1000 ? '2' : '1';
        if (stage !== lastStage) {
          lastStage = stage;
          setDriftCountdown(stage);
          engineRef.current?.setCountdownStage(stage);
        }
      };

      tickDriftStart();
      const intervalId = window.setInterval(tickDriftStart, 50);
      return () => {
        window.clearInterval(intervalId);
        if (goHideTimer !== null) window.clearTimeout(goHideTimer);
      };
    }

    // MODO 2: FÓRMULA 1 GRAND PRIX — Official 5-Red-Lights Gantry Sequence
    setDriftCountdown('hidden');
    const randomHoldMs = 500 + Math.floor(Math.random() * 1150);
    const soloTotalMs = 5000 + randomHoldMs;
    const targetStartMs =
      pvpRaceStartAt !== null
        ? pvpRaceStartAt - clockOffsetMsRef.current
        : Date.now() + soloTotalMs;
    const seqStartMs = pvpRaceStartAt !== null ? targetStartMs - 5500 : Date.now();

    let lastLit = -1;
    let launched = false;
    let goHideTimer: number | null = null;

    const tickLights = () => {
      const now = Date.now();
      const remaining = targetStartMs - now;

      if (remaining <= 0) {
        if (!launched) {
          launched = true;
          setF1StartLights(0);
          setF1LightsOverlay('go');
          engineRef.current?.setF1LightsSequence(0, true);
          engineRef.current?.startRace();
          goHideTimer = window.setTimeout(() => {
            setF1LightsOverlay('hidden');
          }, 950);
        }
        return;
      }

      const elapsedSinceSeq = Math.max(0, now - seqStartMs);
      const litCount = Math.min(5, Math.max(1, Math.floor(elapsedSinceSeq / 1000) + 1));
      if (litCount !== lastLit) {
        lastLit = litCount;
        setF1StartLights(litCount);
        setF1LightsOverlay('red');
        engineRef.current?.setF1LightsSequence(litCount, false);
      }
    };

    tickLights();
    const intervalId = window.setInterval(tickLights, 50);

    return () => {
      window.clearInterval(intervalId);
      if (goHideTimer !== null) window.clearTimeout(goHideTimer);
    };
  }, [inArena, gameMode, room?.status, pvpRaceStartAt, soloRunId]);

  // Keyboard Controls (PC: W, A, S, D / Arrow Keys + Space/Shift for Nitro)
  useEffect(() => {
    if (!inArena) return;

    const applyKey = (code: string, pressed: boolean, e: KeyboardEvent) => {
      if (code === 'KeyW' || code === 'ArrowUp') {
        e.preventDefault();
        engineRef.current?.setControls({ accelerate: pressed });
        setTouchState((prev) => (prev.accelerate === pressed ? prev : { ...prev, accelerate: pressed }));
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        e.preventDefault();
        engineRef.current?.setControls({ brake: pressed });
        setTouchState((prev) => (prev.brake === pressed ? prev : { ...prev, brake: pressed }));
      } else if (code === 'KeyA' || code === 'ArrowLeft') {
        e.preventDefault();
        engineRef.current?.setControls({ left: pressed });
        setTouchState((prev) => (prev.left === pressed ? prev : { ...prev, left: pressed }));
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        e.preventDefault();
        engineRef.current?.setControls({ right: pressed });
        setTouchState((prev) => (prev.right === pressed ? prev : { ...prev, right: pressed }));
      } else if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
        e.preventDefault();
        engineRef.current?.setControls({ nitro: pressed });
        setTouchState((prev) => (prev.nitro === pressed ? prev : { ...prev, nitro: pressed }));
      }
    };

    const onKeyDown = (e: KeyboardEvent) => applyKey(e.code, true, e);
    const onKeyUp = (e: KeyboardEvent) => applyKey(e.code, false, e);
    const onBlur = () => {
      const cleared: RaceControlsInput = {
        accelerate: false,
        brake: false,
        left: false,
        right: false,
        nitro: false,
      };
      engineRef.current?.setControls(cleared);
      setTouchState(cleared);
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp, { passive: false });
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [inArena]);

  const setTouchControl = useCallback((key: keyof RaceControlsInput, active: boolean) => {
    engineRef.current?.setControls({ [key]: active });
    setTouchState((prev) => (prev[key] === active ? prev : { ...prev, [key]: active }));
  }, []);

  const setAnalogSteer = useCallback((value: number | null) => {
    engineRef.current?.setControls({ steerAnalog: value });
  }, []);

  // Room Actions
  function handleCreateRoom() {
    if (!token || !user) {
      onRequireLogin();
      return;
    }
    if (!user.rulesAcceptedAt) {
      onRequireRules?.();
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Conectando ao servidor de corridas...');
      return;
    }
    setError(null);
    setErrorCode(null);
    wsRef.current.send(
      JSON.stringify({
        type: 'room:create',
        gameType: 'corrida',
        mode: 'online',
        stakeCents,
        token,
      })
    );
  }

  function handleJoinRoom(codeToJoin: string) {
    if (!token || !user) {
      onRequireLogin();
      return;
    }
    if (!user.rulesAcceptedAt) {
      onRequireRules?.();
      return;
    }
    const clean = codeToJoin.trim().toUpperCase();
    if (clean.length < 4) {
      setError('Informe o código de 4 dígitos da sala.');
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Conectando ao servidor de corridas...');
      return;
    }
    setError(null);
    setErrorCode(null);
    wsRef.current.send(
      JSON.stringify({
        type: 'room:join',
        gameType: 'corrida',
        code: clean,
        token,
      })
    );
  }

  function handleLeaveArena() {
    if (room) {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        if (room.status === 'playing') {
          wsRef.current.send(JSON.stringify({ type: 'room:resign' }));
        } else {
          wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
        }
      }
      setRoom(null);
      onRefreshUser();
      setSoloActive(false);
      setSoloFinishMs(null);
      return;
    }
    setSoloActive(false);
    setSoloFinishMs(null);
    if (autoStartSolo) {
      onBack();
    }
  }

  function handleStartSolo() {
    setError(null);
    setErrorCode(null);
    setSoloFinishMs(null);
    setSoloActive(true);
    setSoloRunId((id) => id + 1);
  }

  function handleCopyCode() {
    if (!room?.code) return;
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2000);
  }

  // ============================================================================
  // ACTIVE 3D RACING ARENA VIEW
  // ============================================================================
  if (inArena) {
    const pMinimap = minimap.project(hud.playerX, hud.playerZ);
    const oMinimap = minimap.project(hud.opponentX, hud.opponentZ);
    const totalLaps = room?.corrida?.totalLaps ?? TOTAL_LAPS;
    const myPct = Math.min(100, Math.max(0, (hud.totalProgress / totalLaps) * 100));
    const oppPct = Math.min(100, Math.max(0, (hud.opponentProgress / totalLaps) * 100));

    const myName =
      room
        ? mySlot === 1
          ? room.p1Name || 'Você'
          : room.p2Name || 'Você'
        : user?.name || 'Piloto 1';
    const oppName =
      room
        ? mySlot === 1
          ? room.p2Name || 'Aguardando...'
          : room.p1Name || 'Adversário'
        : 'Rival IA (Treino)';

    const isFinished = Boolean(room?.status === 'finished' || soloFinishMs !== null);
    const iWon = room ? room.winnerSlot === mySlot : soloFinishMs !== null;
    const winnerName = room
      ? room.winnerSlot === 1
        ? room.p1Name || 'Piloto 1'
        : room.p2Name || 'Piloto 2'
      : myName;
    const roomCommissionCents = room ? Math.max(0, room.stakeCents * 2 - room.payoutCents) : 0;
    const roomWinReason = room?.corrida?.winReason || null;

    const soloMultiplier = Number(
      Math.min(
        2.5,
        1 +
          (hud.speedKmh / 320) * 0.75 +
          (hud.nitroActive ? 0.35 : 0) +
          (hud.drifting || hud.inShortcut || hud.airborne ? 0.25 : 0) +
          (hud.position === 1 && hud.elapsedMs > 0 ? 0.15 : 0)
      ).toFixed(2)
    );
    const pvpMultiplier =
      room && room.stakeCents > 0 ? Number((room.payoutCents / room.stakeCents).toFixed(1)) : 1.8;
    const multiplierDisplay = room
      ? `${pvpMultiplier.toFixed(1)}x`
      : `${soloMultiplier.toFixed(1)}x`;
    const prizeDisplay = room
      ? formatMoney(room.payoutCents)
      : formatMoney(Math.round(stakeCents * soloMultiplier));

    const minimapNode = (
      <>
        <svg viewBox="0 0 100 100" className="h-full w-full">
          <path
            d={minimap.svgPath}
            fill="none"
            stroke="#334155"
            strokeWidth="6.5"
            strokeLinejoin="round"
          />
          <path
            d={minimap.svgPath}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {minimap.shortcutPaths.map((sp, idx) => (
            <path
              key={idx}
              d={sp}
              fill="none"
              stroke={idx === 0 ? '#06b6d4' : '#f59e0b'}
              strokeWidth="2.4"
              strokeDasharray="3.5 2.5"
              strokeLinecap="round"
            />
          ))}
          <rect
            x={minimap.startPoint.x - 2.6}
            y={minimap.startPoint.y - 2.6}
            width="5.2"
            height="5.2"
            fill="#f8fafc"
            stroke="#0f172a"
            strokeWidth="1"
          />
          <circle
            cx={oMinimap.x}
            cy={oMinimap.y}
            r="4.2"
            fill="#ef4444"
            stroke="#ffffff"
            strokeWidth="1.2"
          />
          <circle
            cx={pMinimap.x}
            cy={pMinimap.y}
            r="4.8"
            fill="#ff4f17"
            stroke="#f8fafc"
            strokeWidth="1.6"
          />
        </svg>
        <span className="absolute bottom-0.5 left-1 text-[8px] font-bold tracking-wider text-slate-400 uppercase">
          MAPA
        </span>
      </>
    );

    return (
      <div
        onTouchStart={() => engineRef.current?.unlockAudio()}
        onPointerDown={() => engineRef.current?.unlockAudio()}
        className="fixed inset-0 z-[55] overflow-hidden bg-slate-950 select-none"
      >
        {/* Isolated WebGL Canvas Mount */}
        <div ref={canvasMountRef} className="absolute inset-0" />

        {/* RADIAL NOS MOTION-BLUR / SPEED TUNNEL OVERLAY (complements GPU ShaderPass & software WebGL fallback) */}
        {(hud.motionBlur > 0.04 || hud.nitroActive) && !isFinished && (
          <div
            className="pointer-events-none absolute inset-0 z-[5] transition-opacity duration-100"
            style={{
              opacity: Math.min(0.85, Math.max(hud.nitroActive ? 0.52 : 0, hud.motionBlur * 0.92)),
              background:
                'radial-gradient(ellipse 68% 60% at 50% 48%, rgba(2,6,23,0) 48%, rgba(14,165,233,0.18) 82%, rgba(56,189,248,0.42) 100%)',
            }}
          />
        )}

        {/* PROFESSIONAL TOP TELEMETRY HUD (MODE-EXCLUSIVE: DRIFT STREET vs F1 BROADCAST) */}
        <RaceTopHud
          speedKmh={hud.speedKmh}
          maxSpeedKmh={gameMode === 'f1' ? 380 : 340}
          gear={hud.gear}
          nitroActive={hud.nitroActive}
          distanceMeters={hud.distanceMeters}
          totalDistanceMeters={hud.totalDistanceMeters}
          elapsedMs={soloFinishMs ?? hud.elapsedMs}
          position={hud.position}
          stageLabel={`Volta ${hud.lap}/${totalLaps}`}
          prizeDisplay={prizeDisplay}
          multiplierDisplay={multiplierDisplay}
          isRealMatch={Boolean(room)}
          myName={myName}
          oppName={oppName}
          myPct={myPct}
          oppPct={oppPct}
          exitLabel={room?.status === 'playing' ? 'Abandonar' : 'Menu Principal'}
          onExit={handleLeaveArena}
          muted={muted}
          onToggleMute={() => {
            engineRef.current?.unlockAudio();
            setMuted((m) => !m);
          }}
          minimapNode={minimapNode}
          f1Mode={gameMode === 'f1'}
          currentLapMs={hud.currentLapMs}
          bestLapMs={hud.bestLapMs}
          ersPct={hud.nitro}
          inDrsZone={hud.inDrsZone}
          drsOpen={hud.drsOpen}
          inPitLane={hud.inPitLane}
          penaltyMs={hud.penaltyMs}
          trackLimitsCount={hud.trackLimitsCount}
        />

        {/* FIA RACE STEWARDS ALERTS (F1 MODE ONLY: JUMP START +5s / TRACK LIMITS) */}
        {gameMode === 'f1' && hud.stewardAlert && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-20 flex justify-center md:top-32">
            <div className="rounded-lg border-2 border-red-500 bg-red-950/95 px-5 py-2 font-mono text-xs font-black tracking-widest text-white uppercase shadow-[0_0_24px_rgba(239,68,68,0.65)] sm:text-sm">
              FIA STEWARDS · {hud.stewardAlert}
            </div>
          </div>
        )}

        {/* DRIFT SCORE LIVE BADGE (UNDERGROUND DRIFT MODE) */}
        {gameMode === 'drift' && hud.driftScore > 0 && !isFinished && (
          <div className="pointer-events-none absolute top-20 right-4 z-10 hidden sm:block">
            <div className="rounded-lg border border-cyan-500/50 bg-[#050914]/90 px-3 py-1.5 text-right font-mono shadow-[0_0_18px_rgba(34,211,238,0.2)]">
              <div className="text-[9px] font-bold tracking-[0.18em] text-cyan-300 uppercase">
                PONTUAÇÃO DRIFT
              </div>
              <div className="text-base font-black text-amber-300 tabular-nums">
                {hud.driftScore.toLocaleString('pt-BR')} PTS
              </div>
            </div>
          </div>
        )}

        {/* WRONG WAY / DRIFT / DRS / PIT STATUS ALERTS */}
        {hud.wrongWay && !(gameMode === 'f1' && hud.stewardAlert) && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-10 flex justify-center md:top-32">
            <div className="rounded-lg border-2 border-red-500 bg-red-950/95 px-5 py-2 text-sm font-black tracking-widest text-red-100 uppercase">
              SENTIDO CONTRÁRIO! VIRE O CARRO
            </div>
          </div>
        )}

        {gameMode === 'f1' && hud.inPitLane && !hud.stewardAlert && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-10 flex justify-center md:top-32">
            <div className="rounded-md border border-amber-400 bg-slate-950/92 px-3.5 py-1 font-mono text-xs font-black tracking-widest text-amber-300 uppercase">
              PIT LANE · LIMITADOR 80 KM/H ATIVO
            </div>
          </div>
        )}

        {hud.airborne && !(gameMode === 'f1' && hud.stewardAlert) && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-10 flex justify-center md:top-32">
            <div className="rounded-md border border-amber-400 bg-slate-950/92 px-3.5 py-1 text-xs font-black tracking-widest text-amber-300 uppercase">
              {gameMode === 'f1' ? 'SALTO RAMPA! +20% ERS' : 'SALTO RAMPA! +20% NOS'}
            </div>
          </div>
        )}

        {hud.inShortcut && !hud.airborne && !(gameMode === 'f1' && hud.stewardAlert) && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-10 flex justify-center md:top-32">
            <div className="rounded-md border border-cyan-400/80 bg-slate-950/92 px-3.5 py-1 text-xs font-black tracking-widest text-cyan-300 uppercase">
              {hud.shortcutLabel || 'BECO ATALHO ATIVO'}
            </div>
          </div>
        )}

        {hud.drifting && !hud.inShortcut && !(gameMode === 'f1' && hud.inPitLane) && !hud.airborne && !(gameMode === 'f1' && hud.stewardAlert) && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-10 flex justify-center md:top-32">
            <div className="flex items-center gap-2 rounded-md border border-cyan-400/80 bg-[#050811]/92 px-3.5 py-1 text-xs font-black tracking-widest text-cyan-200 uppercase shadow-[0_0_18px_rgba(34,211,238,0.35)]">
              <span>{gameMode === 'f1' ? `F1 DRIFT ${hud.driftAngleDeg}°` : `DRIFT ${hud.driftAngleDeg}°`}</span>
              <span className="text-amber-300 tabular-nums">+{hud.driftScore.toLocaleString('pt-BR')} PTS</span>
            </div>
          </div>
        )}

        {hud.nitroActive && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-48 z-10 flex justify-center md:top-40">
            <div className="rounded-md border border-sky-300/90 bg-sky-950/92 px-3 py-0.5 font-mono text-[11px] font-black tracking-[0.22em] text-sky-200 uppercase shadow-[0_0_20px_rgba(56,189,248,0.6)]">
              {gameMode === 'f1' ? 'TURBO / ERS ULTRAPASSAGEM ATIVO' : 'TURBO NOS ATIVO'}
            </div>
          </div>
        )}

        {/* WAITING FOR OPPONENT OVERLAY (PVP) */}
        {room && room.status === 'waiting' && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/75 p-4">
            <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-slate-950 p-6 text-center shadow-2xl">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                <Users className="h-6 w-6" />
              </div>
              <h2 className="mt-3 text-xl font-black text-white">Aguardando Adversário</h2>
              <p className="mt-1 text-xs text-slate-400">
                Compartilhe o código da sala para iniciar a largada sincronizada (3, 2, 1, JÁ!).
              </p>

              <div className="mt-4 flex items-center justify-center gap-2">
                <span className="rounded-xl border border-slate-700 bg-slate-900 px-5 py-2.5 font-mono text-2xl font-black tracking-[0.25em] text-amber-400">
                  {room.code}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex h-12 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 text-xs font-bold text-white hover:bg-slate-700"
                >
                  {copiedCode ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedCode ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-xs">
                <div>
                  <span className="block text-slate-400">Aposta</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {formatMoney(room.stakeCents)}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-400">Prêmio Vencedor</span>
                  <span className="font-mono font-bold text-emerald-400 tabular-nums">
                    {formatMoney(room.payoutCents)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLeaveArena}
                className="mt-5 w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
              >
                Cancelar Sala
              </button>
            </div>
          </div>
        )}

        {/* MODO 1: UNDERGROUND DRIFT REFEREE 3-2-1-JÁ! START OVERLAY */}
        {gameMode === 'drift' && driftCountdown !== 'hidden' && !isFinished && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div className="rounded-2xl border-2 border-cyan-400/70 bg-[#050814]/92 px-8 py-5 text-center shadow-[0_18px_50px_rgba(0,0,0,0.85)]">
              <div className="font-mono text-[11px] font-black tracking-[0.26em] text-cyan-300 uppercase">
                UNDERGROUND DRIFT · LARGADA DE RUA
              </div>
              <div
                className={`mt-1 font-mono text-6xl font-black tracking-tight sm:text-7xl ${
                  driftCountdown === 'go'
                    ? 'text-emerald-400 drop-shadow-[0_0_24px_rgba(52,211,153,0.8)]'
                    : 'text-amber-400 drop-shadow-[0_0_24px_rgba(251,191,36,0.75)]'
                }`}
              >
                {driftCountdown === 'go' ? 'JÁ!' : driftCountdown}
              </div>
            </div>
          </div>
        )}

        {/* MODO 2: OFFICIAL FORMULA 1 5-RED-LIGHTS START GANTRY OVERLAY */}
        {gameMode === 'f1' && f1LightsOverlay !== 'hidden' && !isFinished && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div className="rounded-2xl border-2 border-slate-700 bg-[#070910]/95 px-6 py-4 text-center shadow-[0_18px_50px_rgba(0,0,0,0.85)]">
              <div className="flex items-center justify-center gap-3 sm:gap-4">
                {[1, 2, 3, 4, 5].map((pod) => {
                  const lit = f1LightsOverlay === 'red' && pod <= f1StartLights;
                  return (
                    <div
                      key={pod}
                      className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2"
                    >
                      <span
                        className={`h-6 w-6 rounded-full sm:h-8 sm:w-8 ${
                          lit
                            ? 'bg-red-500 shadow-[0_0_22px_rgba(239,68,68,1)]'
                            : 'bg-slate-800/80'
                        }`}
                      />
                      <span
                        className={`h-6 w-6 rounded-full sm:h-8 sm:w-8 ${
                          lit
                            ? 'bg-red-500 shadow-[0_0_22px_rgba(239,68,68,1)]'
                            : 'bg-slate-800/80'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <div
                className={`mt-3 font-mono text-xs font-black tracking-[0.22em] uppercase sm:text-sm ${
                  f1LightsOverlay === 'go' ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {f1LightsOverlay === 'go'
                  ? 'LUZES APAGADAS! LARGADA LIBERADA!'
                  : 'AGUARDE AS 5 LUZES APAGAREM (NÃO QUEIME A LARGADA!)'}
              </div>
            </div>
          </div>
        )}

        {/* RACE FINISHED OVERLAY */}
        {isFinished && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/85 p-4">
            <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-slate-950 p-6 text-center shadow-2xl">
              <div
                className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
                  iWon ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                }`}
              >
                <Trophy className="h-8 w-8" />
              </div>

              <h2 className="mt-3 text-2xl font-black text-white">
                {room
                  ? iWon
                    ? 'VITÓRIA NA CORRIDA 3D!'
                    : 'CORRIDA FINALIZADA'
                  : 'TREINO CONCLUÍDO!'}
              </h2>
              <p className="mt-1 text-sm font-semibold text-slate-300">
                {room
                  ? `Vencedor: ${winnerName}`
                  : `Tempo nas ${TOTAL_LAPS} voltas: ${formatRaceTime(soloFinishMs || 0)}`}
              </p>

              {room && (
                <div className="mt-4 space-y-2 rounded-xl border border-slate-800 bg-slate-900 p-4 text-left text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Prêmio creditado ao vencedor:</span>
                    <span className="font-mono text-sm font-black text-emerald-400 tabular-nums">
                      {formatMoney(room.payoutCents)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Taxa ADM (10% → Carteira ADM):</span>
                    <span className="font-mono font-bold text-amber-400 tabular-nums">
                      {formatMoney(roomCommissionCents)}
                    </span>
                  </div>
                  {roomWinReason && (
                    <p className="border-t border-slate-800 pt-2 text-[11px] text-slate-400">
                      {roomWinReason}
                    </p>
                  )}
                </div>
              )}

              <div className="mt-5 flex gap-2.5">
                {!room && (
                  <button
                    type="button"
                    onClick={handleStartSolo}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-400 py-3 text-sm font-black text-slate-950 hover:bg-amber-300"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Correr Novamente
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleLeaveArena}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 py-3 text-sm font-bold text-white hover:bg-slate-700"
                >
                  Menu Principal
                </button>
              </div>
            </div>
          </div>
        )}

        {/* BOTTOM HUD: MODE-EXCLUSIVE STEERING WHEEL (LEFT) + TURBO & METALLIC PEDALS (RIGHT) */}
        <UndergroundDriftControls
          mode={gameMode}
          steerAngle={hud.steerAngle}
          speedKmh={hud.speedKmh}
          gear={hud.gear}
          rpmRatio={hud.rpmRatio}
          nitro={hud.nitro}
          nitroActive={hud.nitroActive}
          inDrsZone={hud.inDrsZone}
          controlState={touchState}
          onControlChange={setTouchControl}
          onSteerAnalogChange={setAnalogSteer}
          onFirstTouch={() => engineRef.current?.unlockAudio()}
        />
      </div>
    );
  }

  // ============================================================================
  // LOBBY VIEW (CREATE / JOIN PVP RACE ROOM OR TEST DRIVE SOLO)
  // ============================================================================
  const prizePreviewCents = Math.round(stakeCents * 2 * 0.9);
  const feePreviewCents = Math.round(stakeCents * 2 * 0.1);

  return (
    <section className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 hover:bg-zinc-900"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{t('common.back')}</span>
          </button>
          <div>
            {gameMode === 'drift' ? (
              <>
                <h1 className="font-display text-2xl font-black tracking-wide text-white uppercase sm:text-3xl">
                  UNDERGROUND <span className="text-cyan-400">DRIFT</span>
                </h1>
                <p className="text-xs text-zinc-400">
                  Corrida de Rua Noturna • Carro JDM PBR • Becos Atalhos • Árbitro na Largada &amp; TURBO NOS
                </p>
              </>
            ) : (
              <>
                <h1 className="font-display text-2xl font-black tracking-wide text-white uppercase sm:text-3xl">
                  FÓRMULA 1 <span className="text-red-500">GRAND PRIX</span>
                </h1>
                <p className="text-xs text-zinc-400">
                  Ferrari F1 PBR • Circuito Urbano Noturno • 5 Luzes FIA • DRS, ERS, Pit Lane &amp; Track Limits
                </p>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleStartSolo}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-black uppercase transition-colors ${
              gameMode === 'drift'
                ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                : 'border-red-500/50 bg-red-600/20 text-red-200 hover:bg-red-600/30'
            }`}
          >
            <Play className="h-4 w-4" />
            <span>{gameMode === 'drift' ? 'Correr Agora (Underground Drift)' : 'Correr Agora (Fórmula 1 GP)'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-200">
          <span>{error}</span>
          {errorCode === 'INSUFFICIENT_BALANCE' && (
            <button
              type="button"
              onClick={onOpenWallet}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-black text-black hover:bg-yellow-300"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>Depositar na Carteira</span>
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Create Room Card */}
        <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-black text-white uppercase">Criar Sala de Corrida 3D</h2>
            <span className="text-xs font-semibold text-zinc-400">
              {wsConnected ? 'Online' : 'Conectando...'}
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Escolha o valor da aposta. Assim que o 2º piloto entrar, inicia a contagem sincronizada (3, 2, 1, JÁ!).
          </p>

          <div className="mt-4">
            <StakeSelector
              user={user}
              selectedStakeCents={stakeCents}
              onSelectStake={setStakeCents}
              onRequireLogin={onRequireLogin}
              onOpenWallet={onOpenWallet}
            />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-xs">
            <div>
              <span className="block text-zinc-400">Prêmio do Vencedor (90%)</span>
              <span className="mt-0.5 block font-mono text-lg font-black text-emerald-400 tabular-nums">
                {formatMoney(prizePreviewCents)}
              </span>
            </div>
            <div>
              <span className="block text-zinc-400">Taxa ADM (10% → Carteira ADM)</span>
              <span className="mt-0.5 block font-mono text-lg font-black text-amber-400 tabular-nums">
                {formatMoney(feePreviewCents)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCreateRoom}
            className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-5 py-3 text-sm font-black text-black transition-colors hover:bg-yellow-300"
          >
            <Flag className="h-4 w-4" />
            <span>Criar Sala Corrida 3D ({formatMoney(stakeCents)})</span>
          </button>

          <div className="mt-4 space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3 text-[11px] text-zinc-400">
            <div>
              <strong className="text-zinc-200">
                {gameMode === 'drift' ? 'Controles Underground Drift:' : 'Controles Fórmula 1:'}
              </strong>{' '}
              {gameMode === 'drift'
                ? 'Volante esportivo interativo à esquerda (arraste ou A/D), Pedais metálicos Freio/Acelerador (S/W) e Botão TURBO NOS acima dos pedais (Espaço/Shift).'
                : 'Volante F1 interativo com LEDs RPM (arraste ou A/D), Pedais metálicos Freio/Acelerador (S/W) e Botão TURBO/ERS acima dos pedais (Espaço/Shift).'}
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold tracking-wider text-zinc-300 uppercase">
                {gameMode === 'drift'
                  ? 'URL opcional Carro Drift (.glb Supabase)'
                  : 'URL opcional Ferrari F1 (.glb Supabase)'}
              </label>
              <input
                type="url"
                value={customModelUrl}
                onChange={(e) => setCustomModelUrl(e.target.value)}
                placeholder={
                  gameMode === 'drift'
                    ? 'https://...supabase.co/.../drift_car.glb'
                    : 'https://...supabase.co/.../ferrari_f1.glb'
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Join By Code + Open Rooms List */}
        <div className="space-y-5 lg:col-span-5">
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <h2 className="text-sm font-black text-white uppercase">Entrar por Código</h2>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Ex: 4821"
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm font-bold tracking-widest text-white uppercase placeholder:text-zinc-600 focus:border-[#FACC15] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleJoinRoom(joinCode)}
                className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400"
              >
                Entrar
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-white uppercase">
                Salas Abertas ({openRooms.length})
              </h2>
              <Users className="h-4 w-4 text-[#FACC15]" />
            </div>

            {openRooms.length === 0 ? (
              <p className="mt-4 rounded-xl border border-zinc-800/80 bg-zinc-950 p-4 text-center text-xs text-zinc-400">
                Nenhuma sala de Corrida 3D aguardando no momento. Crie uma sala ou teste a pista no modo Solo!
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {openRooms.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">{r.hostName}</p>
                      <p className="text-xs text-zinc-400">
                        Aposta:{' '}
                        <span className="font-mono font-bold text-[#FACC15] tabular-nums">
                          {formatMoney(r.stakeCents)}
                        </span>{' '}
                        • Código <span className="font-mono text-zinc-300">{r.code}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleJoinRoom(r.code)}
                      disabled={Boolean(user && r.hostUserId === user.id)}
                      className="shrink-0 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                    >
                      {user && r.hostUserId === user.id ? 'Sua Sala' : 'Correr'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
