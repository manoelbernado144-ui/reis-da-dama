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
import { MobileRaceControlsBar } from './MobileRaceControlsBar';
import { RaceTopHud } from './RaceTopHud';
import { StakeSelector } from './StakeSelector';

interface CorridaGameProps {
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
};

function formatRaceTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export const CorridaGame: React.FC<CorridaGameProps> = ({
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

  const [wsConnected, setWsConnected] = useState(false);
  const [openRooms, setOpenRooms] = useState<RoomSummary[]>([]);
  const [room, setRoom] = useState<GameRoomState | null>(null);
  const [mySlot, setMySlot] = useState<1 | 2>(1);
  const [stakeCents, setStakeCents] = useState<number>(autoCreateStakeCents || 500);
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Solo 3D test-drive mode
  const [soloActive, setSoloActive] = useState(false);
  const [soloFinishMs, setSoloFinishMs] = useState<number | null>(null);
  const [soloRunId, setSoloRunId] = useState(0);

  // Race HUD & UI controls
  const [hud, setHud] = useState<RaceHudSnapshot>(INITIAL_HUD);
  const [countdownLabel, setCountdownLabel] = useState<string | null>(null);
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
  const arenaSessionKey = room ? `pvp-${room.code}-${mySlot}` : soloActive ? `solo-${soloRunId}` : '';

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

  // Synchronized 3, 2, 1, JÁ! Countdown (both PvP server-synced and Solo)
  const pvpRaceStartAt = room?.status === 'playing' ? room.corrida?.raceStartAt ?? null : null;
  useEffect(() => {
    if (!inArena) {
      setCountdownLabel(null);
      return;
    }

    // Waiting for opponent in PvP room
    if (room && room.status === 'waiting') {
      setCountdownLabel(null);
      engineRef.current?.setCountdownStage('waiting');
      return;
    }

    // Match already finished
    if (room && room.status === 'finished') {
      setCountdownLabel(null);
      engineRef.current?.stopRace();
      return;
    }

    const targetStartMs =
      pvpRaceStartAt !== null
        ? pvpRaceStartAt - clockOffsetMsRef.current
        : Date.now() + 3300;

    let lastStage: 'waiting' | '3' | '2' | '1' | 'go' | null = null;
    let goHideTimer: number | null = null;

    const tickCountdown = () => {
      const remaining = targetStartMs - Date.now();
      if (remaining > 2200) {
        if (lastStage !== '3') {
          lastStage = '3';
          setCountdownLabel('3');
          engineRef.current?.setCountdownStage('3');
        }
      } else if (remaining > 1200) {
        if (lastStage !== '2') {
          lastStage = '2';
          setCountdownLabel('2');
          engineRef.current?.setCountdownStage('2');
        }
      } else if (remaining > 150) {
        if (lastStage !== '1') {
          lastStage = '1';
          setCountdownLabel('1');
          engineRef.current?.setCountdownStage('1');
        }
      } else {
        if (lastStage !== 'go') {
          lastStage = 'go';
          setCountdownLabel('JÁ!');
          engineRef.current?.setCountdownStage('go');
          engineRef.current?.startRace();
          goHideTimer = window.setTimeout(() => {
            setCountdownLabel(null);
          }, 900);
        }
      }
    };

    tickCountdown();
    const intervalId = window.setInterval(tickCountdown, 60);

    return () => {
      window.clearInterval(intervalId);
      if (goHideTimer !== null) window.clearTimeout(goHideTimer);
    };
  }, [inArena, room?.status, pvpRaceStartAt, soloRunId]);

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
    }
    setSoloActive(false);
    setSoloFinishMs(null);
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
        className="fixed inset-x-0 top-14 bottom-0 z-[45] overflow-hidden bg-slate-950 select-none"
      >
        {/* Isolated WebGL Canvas Mount */}
        <div ref={canvasMountRef} className="absolute inset-0" />

        {/* PROFESSIONAL TOP TELEMETRY HUD */}
        <RaceTopHud
          speedKmh={hud.speedKmh}
          maxSpeedKmh={330}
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
          exitLabel={room?.status === 'playing' ? 'Abandonar' : 'Sair'}
          onExit={handleLeaveArena}
          muted={muted}
          onToggleMute={() => {
            engineRef.current?.unlockAudio();
            setMuted((m) => !m);
          }}
          minimapNode={minimapNode}
        />

        {/* WRONG WAY / DRIFT STATUS ALERTS */}
        {hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-36 z-10 flex justify-center md:top-28">
            <div className="rounded-lg border-2 border-red-500 bg-red-950/95 px-5 py-2 text-sm font-black tracking-widest text-red-100 uppercase">
              SENTIDO CONTRÁRIO! VIRE O CARRO
            </div>
          </div>
        )}

        {hud.airborne && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-36 z-10 flex justify-center md:top-28">
            <div className="rounded-md border border-amber-400 bg-slate-950/92 px-3.5 py-1 text-xs font-black tracking-widest text-amber-300 uppercase">
              SALTO RAMPA! +20% NITRO
            </div>
          </div>
        )}

        {hud.inShortcut && !hud.airborne && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-36 z-10 flex justify-center md:top-28">
            <div className="rounded-md border border-cyan-400/80 bg-slate-950/92 px-3.5 py-1 text-xs font-black tracking-widest text-cyan-300 uppercase">
              {hud.shortcutLabel || 'ATALHO ATIVO'}
            </div>
          </div>
        )}

        {hud.drifting && !hud.inShortcut && !hud.airborne && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-36 z-10 flex justify-center md:top-28">
            <div className="rounded-md border border-amber-400/70 bg-slate-950/90 px-3 py-1 text-xs font-black tracking-widest text-amber-300 uppercase">
              DRIFT!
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

        {/* SYNCHRONIZED 3, 2, 1, JÁ! COUNTDOWN OVERLAY */}
        {countdownLabel && !isFinished && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div
              className={`rounded-3xl border-2 px-10 py-5 text-center shadow-2xl ${
                countdownLabel === 'JÁ!'
                  ? 'border-emerald-400 bg-emerald-950/95 text-emerald-300'
                  : 'border-amber-400 bg-slate-950/95 text-amber-400'
              }`}
            >
              <div className="font-mono text-7xl font-black tracking-tight sm:text-8xl">
                {countdownLabel}
              </div>
              <div className="mt-1 text-xs font-bold tracking-[0.2em] text-white uppercase">
                {countdownLabel === 'JÁ!' ? 'ACELERE FUNDO!' : 'PREPARE OS MOTORES'}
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
                  Voltar ao Lobby
                </button>
              </div>
            </div>
          </div>
        )}

        {/* BOTTOM HUD: RESPONSIVE ZERO-CLIPPING MOBILE CONTROLS (FREAR RED, BIG GREEN ACELERAR, BLUE/GOLD NITRO) */}
        <MobileRaceControlsBar
          speedKmh={hud.speedKmh}
          gear={hud.gear}
          nitro={hud.nitro}
          nitroActive={hud.nitroActive}
          controlState={touchState}
          onControlChange={setTouchControl}
          accelerateLabel="ACELERAR"
          layoutVariant="corrida"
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
            <h1 className="font-display text-2xl font-black tracking-wide text-white uppercase sm:text-3xl">
              CORRIDA 3D <span className="text-[#FACC15]">MULTIPLAYER PVP</span>
            </h1>
            <p className="text-xs text-zinc-400">
              Circuito 3D WebGL • 3 Voltas • Nitro • Premiação automática para o vencedor
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleStartSolo}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-black text-sky-300 transition-colors hover:bg-sky-500/25"
        >
          <Play className="h-4 w-4" />
          <span>Testar Pista 3D (Treino Solo)</span>
        </button>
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

          <div className="mt-4 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3 text-[11px] text-zinc-400">
            <strong className="text-zinc-200">Controles:</strong> PC: W, A, S, D ou Setas + Espaço (Nitro) • Celular: botões touch na tela (Esquerda/Direita + Acelerar/Frear/Nitro).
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
