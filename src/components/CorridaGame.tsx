import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Car,
  Check,
  Copy,
  Flag,
  Gauge,
  Loader2,
  Lock,
  RotateCcw,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import {
  debitF1EntryStakeRpc,
  payoutF1WinnerRpc,
  refundF1EntryStakeRpc,
} from '../lib/f1Betting';
import { entrarNaPartida } from '../lib/matchEntry';
import {
  computeGlobalPayoutBreakdownCents,
  validateGlobalCreateStakeBrlCents,
} from '../lib/globalBetting';
import { useI18n } from '../lib/i18n';
import {
  RacingEngine,
  TOTAL_LAPS,
  getCircuitMinimapData,
  type RaceControlsInput,
  type RaceGameMode,
  type RaceHudSnapshot,
} from '../lib/racingEngine';
import { ensureSupabaseClient, supabase } from '../lib/supabase';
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

const LOBBY_CHANNEL_NAME = 'corrida-3d-lobby-v1';
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return out;
}

interface RealtimeLobbyPresencePayload {
  openRoom?: RoomSummary & { gameMode?: RaceGameMode };
}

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
  const { currency, exchangeRate, usdRates, formatMoney } = useCurrency();
  const { t } = useI18n();
  const minimap = useMemo(() => getCircuitMinimapData(), []);
  const gameMode: RaceGameMode = mode;

  const [serverReady, setServerReady] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [openRooms, setOpenRooms] = useState<RoomSummary[]>([]);
  const [room, setRoom] = useState<GameRoomState | null>(null);
  const [mySlot, setMySlot] = useState<1 | 2>(1);
  const [stakeCents, setStakeCents] = useState<number>(autoCreateStakeCents || 200);
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Free Practice Mode ("Treino Livre": Pista Livre solo or Duelo de Treino vs Piloto Teste)
  const [lobbyTab, setLobbyTab] = useState<'valendo' | 'treino'>('valendo');
  const [practiceType, setPracticeType] = useState<'free' | 'duel'>('duel');
  const [soloActive, setSoloActive] = useState<boolean>(() => Boolean(autoStartSolo));
  const [soloFinishMs, setSoloFinishMs] = useState<number | null>(null);
  const [soloFinishPosition, setSoloFinishPosition] = useState<number>(1);
  const [soloRunId, setSoloRunId] = useState(0);

  // Race HUD & UI controls
  const [hud, setHud] = useState<RaceHudSnapshot>(INITIAL_HUD);
  const [f1StartLights, setF1StartLights] = useState<number>(0);
  const [f1LightsOverlay, setF1LightsOverlay] = useState<'hidden' | 'red' | 'go'>('hidden');
  const [driftCountdown, setDriftCountdown] = useState<'hidden' | '3' | '2' | '1' | 'go'>('hidden');
  const [muted, setMuted] = useState(false);
  const [touchState, setTouchState] = useState<RaceControlsInput>({
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    nitro: false,
  });

  const presenceKeyRef = useRef<string>(
    `corrida-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`
  );
  const sbClientRef = useRef<SupabaseClient | null>(supabase);
  const lobbyChannelRef = useRef<RealtimeChannel | null>(null);
  const lobbySubscribedRef = useRef(false);
  const rtChannelRef = useRef<RealtimeChannel | null>(null);
  const rtSubscribedRef = useRef(false);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const clockOffsetMsRef = useRef(0);
  const lastOppTsRef = useRef(0);
  const roomRef = useRef<GameRoomState | null>(null);
  roomRef.current = room;
  const mySlotRef = useRef<1 | 2>(1);
  mySlotRef.current = mySlot;
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const exchangeRateRef = useRef<number>(exchangeRate);
  exchangeRateRef.current = exchangeRate;

  // Accounting refs for idempotent real-money debits, refunds, and payouts in Supabase
  const debitedBrlByRoomRef = useRef<Map<string, number>>(new Map());
  const paidRoomsRef = useRef<Set<string>>(new Set());

  const pendingAutoJoinRef = useRef<string | null>(autoJoinCode ?? null);
  pendingAutoJoinRef.current = autoJoinCode ?? null;

  // Idempotent winner payout via Supabase RPC (`premiar_vencedor` + internal 10% platform fee ledger)
  const settleWinnerPayout = useCallback(
    async (finishedRoom: GameRoomState, winnerSlot: 1 | 2) => {
      const currentUser = userRef.current;
      if (!currentUser || winnerSlot !== mySlotRef.current) return;
      if (paidRoomsRef.current.has(finishedRoom.id)) return;
      paidRoomsRef.current.add(finishedRoom.id);

      const payoutRes = await payoutF1WinnerRpc({
        roomId: finishedRoom.id,
        winnerEmail: currentUser.email,
        betAmount: finishedRoom.stakeCents / 100,
        roomCurrency: 'BRL',
        playerCount: 2,
        exchangeRate: exchangeRateRef.current,
      });

      if (payoutRes.ok) {
        if (typeof payoutRes.newBalanceCents === 'number') {
          onBalanceChanged(payoutRes.newBalanceCents);
        }
        onRefreshUser();
      } else {
        // Allow retry if network failed
        paidRoomsRef.current.delete(finishedRoom.id);
      }
    },
    [onBalanceChanged, onRefreshUser]
  );

  // ============================================================================
  // SUPABASE REALTIME LOBBY (PRESENCE + BROADCAST) WITH 3s AUTOMATIC FALLBACK
  // ============================================================================
  useEffect(() => {
    let disposed = false;
    let activeLobbyChannel: RealtimeChannel | null = null;
    let activeClient: SupabaseClient | null = null;

    // Automatic 3-second fallback so the screen never stays stuck on "Conectando..."
    const fallbackTimer = window.setTimeout(() => {
      if (!disposed) {
        setServerReady(true);
      }
    }, 3000);

    const syncRoomsFromPresence = (ch: RealtimeChannel) => {
      const state = ch.presenceState<RealtimeLobbyPresencePayload>();
      const collected: RoomSummary[] = [];
      const seenCodes = new Set<string>();
      for (const entries of Object.values(state)) {
        for (const entry of entries) {
          const open = entry?.openRoom;
          if (!open || !open.code || seenCodes.has(open.code)) continue;
          seenCodes.add(open.code);
          collected.push({
            id: open.id,
            code: open.code,
            gameType: 'corrida',
            hostUserId: open.hostUserId,
            hostName: open.hostName,
            hostAvatarUrl: open.hostAvatarUrl ?? null,
            hostBadge: open.hostBadge,
            stakeCents: open.stakeCents,
            createdAt: open.createdAt,
          });
        }
      }
      collected.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      setOpenRooms(collected);
    };

    const connectLobby = async () => {
      try {
        const client = supabase ?? (await ensureSupabaseClient());
        if (disposed) return;
        activeClient = client;
        sbClientRef.current = client;

        const key = userRef.current?.id
          ? `u-${userRef.current.id}-${presenceKeyRef.current}`
          : presenceKeyRef.current;

        const channel = client.channel(LOBBY_CHANNEL_NAME, {
          config: {
            presence: { key },
            broadcast: { self: false, ack: false },
          },
        });
        activeLobbyChannel = channel;
        lobbyChannelRef.current = channel;

        channel
          .on('presence', { event: 'sync' }, () => {
            if (!disposed) syncRoomsFromPresence(channel);
          })
          .on('presence', { event: 'join' }, () => {
            if (!disposed) syncRoomsFromPresence(channel);
          })
          .on('presence', { event: 'leave' }, () => {
            if (!disposed) syncRoomsFromPresence(channel);
          })
          .subscribe((status) => {
            if (disposed) return;
            const subscribed = status === 'SUBSCRIBED';
            lobbySubscribedRef.current = subscribed;
            if (subscribed) {
              setServerReady(true);
              syncRoomsFromPresence(channel);
              const cur = roomRef.current;
              const u = userRef.current;
              if (cur && cur.status === 'waiting' && mySlotRef.current === 1 && u) {
                void channel.track({
                  openRoom: {
                    id: cur.id,
                    code: cur.code,
                    gameType: 'corrida',
                    hostUserId: u.id,
                    hostName: u.name,
                    hostAvatarUrl: u.avatarUrl ?? null,
                    hostBadge: u.badge,
                    stakeCents: cur.stakeCents,
                    gameMode,
                    createdAt: new Date().toISOString(),
                  },
                });
              }
            }
          });
      } catch {
        // Fallback timer guarantees status becomes ready within 3s
      }
    };

    void connectLobby();

    return () => {
      disposed = true;
      window.clearTimeout(fallbackTimer);
      lobbySubscribedRef.current = false;
      if (activeLobbyChannel) {
        void activeLobbyChannel.untrack();
        activeClient?.removeChannel(activeLobbyChannel);
      }
      lobbyChannelRef.current = null;
    };
  }, [gameMode]);

  // Keep open waiting room advertised via Supabase Realtime Presence while waiting for P2
  useEffect(() => {
    const ch = lobbyChannelRef.current;
    if (!ch || !lobbySubscribedRef.current) return;

    if (room && room.status === 'waiting' && mySlot === 1 && user) {
      void ch.track({
        openRoom: {
          id: room.id,
          code: room.code,
          gameType: 'corrida',
          hostUserId: user.id,
          hostName: user.name,
          hostAvatarUrl: user.avatarUrl ?? null,
          hostBadge: user.badge,
          stakeCents: room.stakeCents,
          gameMode,
          createdAt: new Date().toISOString(),
        },
      });
    } else {
      void ch.untrack();
    }
  }, [room?.id, room?.code, room?.status, room?.stakeCents, mySlot, user?.id, user?.name, gameMode]);

  // ============================================================================
  // SUPABASE REALTIME ACTIVE ROOM CHANNEL (PRESENCE + BROADCAST)
  // Handles P2 join handshake, synchronized raceStartAt, live telemetry, finish & resign
  // ============================================================================
  const activeRoomCode = room?.code || null;
  useEffect(() => {
    if (!activeRoomCode) {
      rtChannelRef.current = null;
      rtSubscribedRef.current = false;
      return;
    }

    let disposed = false;
    let activeChannel: RealtimeChannel | null = null;
    let activeClient: SupabaseClient | null = null;
    let joinPingTimer1: number | null = null;
    let joinPingTimer2: number | null = null;

    const connectRoomChannel = async () => {
      try {
        const client = sbClientRef.current ?? supabase ?? (await ensureSupabaseClient());
        if (disposed) return;
        activeClient = client;
        sbClientRef.current = client;

        const key = userRef.current?.id
          ? `p${mySlotRef.current}-${userRef.current.id}`
          : `p${mySlotRef.current}-${presenceKeyRef.current}`;

        const channel = client.channel(`corrida-room-${activeRoomCode}`, {
          config: {
            presence: { key },
            broadcast: { self: false, ack: false },
          },
        });
        activeChannel = channel;
        rtChannelRef.current = channel;

        const sendJoinHandshake = () => {
          const cur = roomRef.current;
          const u = userRef.current;
          if (!cur || cur.status !== 'waiting' || mySlotRef.current !== 2 || !u) return;
          void channel.send({
            type: 'broadcast',
            event: 'room_join',
            payload: {
              code: cur.code,
              userId: u.id,
              name: u.name,
              avatarUrl: u.avatarUrl ?? null,
              badge: u.badge,
            },
          });
        };

        channel
          .on('broadcast', { event: 'room_join' }, ({ payload }) => {
            if (disposed) return;
            const cur = roomRef.current;
            if (!cur || cur.status !== 'waiting' || mySlotRef.current !== 1) return;
            const joiner = payload as {
              code?: string;
              userId?: string;
              name?: string;
              avatarUrl?: string | null;
            };
            if (!joiner?.name) return;

            const countdownDelayMs = gameMode === 'f1' ? 5800 : 3400;
            const now = Date.now();
            const startedRoom: GameRoomState = {
              ...cur,
              status: 'playing',
              p2Name: joiner.name,
              p2AvatarUrl: joiner.avatarUrl ?? null,
              corrida: {
                totalLaps: cur.corrida?.totalLaps ?? TOTAL_LAPS,
                countdownStartAt: now,
                raceStartAt: now + countdownDelayMs,
                p1Lap: 1,
                p2Lap: 1,
                p1Progress: 0,
                p2Progress: 0,
                p1FinishMs: null,
                p2FinishMs: null,
                winnerSlot: null,
                winReason: null,
              },
            };

            setRoom(startedRoom);
            void lobbyChannelRef.current?.untrack();
            void channel.send({
              type: 'broadcast',
              event: 'match_start',
              payload: { room: startedRoom },
            });
          })
          .on('broadcast', { event: 'match_start' }, ({ payload }) => {
            if (disposed) return;
            const data = payload as { room?: GameRoomState } | undefined;
            if (!data?.room || data.room.code !== activeRoomCode) return;
            setRoom(data.room);
          })
          .on('broadcast', { event: 'telemetry' }, ({ payload }) => {
            const packet = payload as CorridaTelemetryPacket | undefined;
            if (packet && packet.slot !== mySlotRef.current && packet.ts >= lastOppTsRef.current) {
              lastOppTsRef.current = packet.ts;
              engineRef.current?.setOpponentTelemetry(packet);
            }
          })
          .on('broadcast', { event: 'race_finish' }, ({ payload }) => {
            if (disposed) return;
            const cur = roomRef.current;
            if (!cur || cur.status === 'finished') return;
            const data = payload as { winnerSlot?: 1 | 2; finishTimeMs?: number } | undefined;
            if (data?.winnerSlot !== 1 && data?.winnerSlot !== 2) return;

            const finishedRoom: GameRoomState = {
              ...cur,
              status: 'finished',
              winnerSlot: data.winnerSlot,
              corrida: {
                ...(cur.corrida ?? {
                  totalLaps: TOTAL_LAPS,
                  countdownStartAt: null,
                  raceStartAt: null,
                  p1Lap: 1,
                  p2Lap: 1,
                  p1Progress: 0,
                  p2Progress: 0,
                  p1FinishMs: null,
                  p2FinishMs: null,
                  winnerSlot: null,
                  winReason: null,
                }),
                winnerSlot: data.winnerSlot,
                winReason: `Corrida finalizada em ${formatRaceTime(data.finishTimeMs || 0)}`,
              },
            };
            setRoom(finishedRoom);
            engineRef.current?.stopRace();
            void settleWinnerPayout(finishedRoom, data.winnerSlot);
          })
          .on('broadcast', { event: 'room_resign' }, ({ payload }) => {
            if (disposed) return;
            const cur = roomRef.current;
            if (!cur || cur.status !== 'playing') return;
            const data = payload as { slot?: 1 | 2 } | undefined;
            if (!data?.slot || data.slot === mySlotRef.current) return;

            const winnerSlot: 1 | 2 = mySlotRef.current;
            const finishedRoom: GameRoomState = {
              ...cur,
              status: 'finished',
              winnerSlot,
              corrida: {
                ...(cur.corrida ?? {
                  totalLaps: TOTAL_LAPS,
                  countdownStartAt: null,
                  raceStartAt: null,
                  p1Lap: 1,
                  p2Lap: 1,
                  p1Progress: 0,
                  p2Progress: 0,
                  p1FinishMs: null,
                  p2FinishMs: null,
                  winnerSlot: null,
                  winReason: null,
                }),
                winnerSlot,
                winReason: 'Adversário abandonou a corrida.',
              },
            };
            setRoom(finishedRoom);
            engineRef.current?.stopRace();
            void settleWinnerPayout(finishedRoom, winnerSlot);
          })
          .subscribe((status) => {
            if (disposed) return;
            const subscribed = status === 'SUBSCRIBED';
            rtSubscribedRef.current = subscribed;
            if (subscribed) {
              void channel.track({
                slot: mySlotRef.current,
                userId: userRef.current?.id || null,
                name: userRef.current?.name || 'Piloto',
                joinedAt: Date.now(),
              });
              if (mySlotRef.current === 2) {
                sendJoinHandshake();
                joinPingTimer1 = window.setTimeout(sendJoinHandshake, 700);
                joinPingTimer2 = window.setTimeout(sendJoinHandshake, 1800);
              }
            }
          });
      } catch {
        // Channel failed to initialize; error handled via UI
      }
    };

    void connectRoomChannel();

    return () => {
      disposed = true;
      if (joinPingTimer1 !== null) window.clearTimeout(joinPingTimer1);
      if (joinPingTimer2 !== null) window.clearTimeout(joinPingTimer2);
      rtSubscribedRef.current = false;
      if (activeChannel) {
        void activeChannel.untrack();
        activeClient?.removeChannel(activeChannel);
      }
      rtChannelRef.current = null;
    };
  }, [activeRoomCode, gameMode, settleWinnerPayout]);

  const inArena = Boolean(room || soloActive);
  const isPractice = !room && soloActive;
  const isFreeRoamPractice = isPractice && practiceType === 'free';
  const arenaSessionKey = room
    ? `pvp-${room.code}-${mySlot}-${gameMode}`
    : soloActive
      ? `solo-${gameMode}-${practiceType}-${soloRunId}`
      : '';

  // Notify parent layout to hide fixed bottom bar whenever active 3D race is running
  useEffect(() => {
    onArenaActiveChange?.(inArena);
    return () => {
      onArenaActiveChange?.(false);
    };
  }, [inArena, onArenaActiveChange]);

  const latestHudPosRef = useRef(1);
  latestHudPosRef.current = hud.position;

  // Mount Three.js RacingEngine whenever entering the 3D arena
  useEffect(() => {
    if (!inArena || !canvasMountRef.current) return;

    const mountEl = canvasMountRef.current;
    setHud(INITIAL_HUD);

    const engine = new RacingEngine({
      container: mountEl,
      playerSlot: room ? mySlot : 1,
      totalLaps: room?.corrida?.totalLaps ?? TOTAL_LAPS,
      soloAiOpponent: !room && soloActive && practiceType === 'duel',
      freeRoam: !room && soloActive && practiceType === 'free',
      gameMode,
      callbacks: {
        onHudUpdate: (snapshot) => {
          setHud(snapshot);
        },
        onTelemetrySend: (packet) => {
          const active = roomRef.current;
          if (!active || active.status !== 'playing') return;

          // Primary: Supabase Realtime Broadcast (low-latency edge fanout)
          if (rtChannelRef.current && rtSubscribedRef.current) {
            void rtChannelRef.current.send({
              type: 'broadcast',
              event: 'telemetry',
              payload: packet,
            });
          }
        },
        onFinish: (finishTimeMs) => {
          const active = roomRef.current;
          if (active && active.status === 'playing') {
            const winnerSlot: 1 | 2 = mySlotRef.current;
            const finishedRoom: GameRoomState = {
              ...active,
              status: 'finished',
              winnerSlot,
              corrida: {
                ...(active.corrida ?? {
                  totalLaps: TOTAL_LAPS,
                  countdownStartAt: null,
                  raceStartAt: null,
                  p1Lap: TOTAL_LAPS,
                  p2Lap: 1,
                  p1Progress: TOTAL_LAPS,
                  p2Progress: 0,
                  p1FinishMs: null,
                  p2FinishMs: null,
                  winnerSlot: null,
                  winReason: null,
                }),
                winnerSlot,
                p1FinishMs: winnerSlot === 1 ? finishTimeMs : active.corrida?.p1FinishMs ?? null,
                p2FinishMs: winnerSlot === 2 ? finishTimeMs : active.corrida?.p2FinishMs ?? null,
                winReason: `Corrida finalizada em ${formatRaceTime(finishTimeMs)}`,
              },
            };
            setRoom(finishedRoom);
            engineRef.current?.stopRace();

            if (rtChannelRef.current && rtSubscribedRef.current) {
              void rtChannelRef.current.send({
                type: 'broadcast',
                event: 'race_finish',
                payload: {
                  winnerSlot,
                  finishTimeMs,
                },
              });
            }

            // Credit real 90% winner payout directly in Supabase
            void settleWinnerPayout(finishedRoom, winnerSlot);
          } else {
            setSoloFinishPosition(latestHudPosRef.current);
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
  }, [arenaSessionKey, settleWinnerPayout]);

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

  // ============================================================================
  // REAL-MONEY ROOM ACTIONS (VALIDATED & DEBITED VIA CENTRALIZED entrarNaPartida)
  // ============================================================================
  async function handleCreateRoom() {
    if (user?.ban?.active) {
      onBanned?.(user.ban.reason || 'Conta suspensa por violação das regras', user.ban);
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    setErrorCode(null);

    try {
      const code = generateRoomCode();
      const entry = await entrarNaPartida({
        gameId: 'corrida',
        gameLabel: 'Corrida 3D',
        action: 'create',
        user,
        token,
        currency,
        exchangeRate,
        usdRates,
        stakeBrlCents: stakeCents,
        debitViaSupabase: true,
        requireRules: true,
        roomCode: code,
        onRequireLogin,
        onRequireRules,
        onOpenWallet,
        onBalanceChanged,
        onRefreshUser,
      });

      if (!entry.ok) {
        if (entry.error) setError(entry.error);
        setErrorCode(entry.insufficient ? 'INSUFFICIENT_BALANCE' : 'DEBIT_ERROR');
        return;
      }

      const roomId = `corrida-${code}-${Date.now().toString(36)}`;
      const breakdown = computeGlobalPayoutBreakdownCents(entry.chargedBrlCents, 2);
      debitedBrlByRoomRef.current.set(roomId, entry.chargedBrlAmount);

      const newRoom: GameRoomState = {
        id: roomId,
        code,
        gameType: 'corrida',
        mode: 'online',
        stakeCents: entry.chargedBrlCents,
        payoutCents: breakdown.winnerPayoutCents,
        status: 'waiting',
        p1Name: user!.name,
        p2Name: null,
        p1AvatarUrl: user!.avatarUrl ?? null,
        p1Badge: user!.badge,
        winnerSlot: null,
        corrida: {
          totalLaps: TOTAL_LAPS,
          countdownStartAt: null,
          raceStartAt: null,
          p1Lap: 1,
          p2Lap: 1,
          p1Progress: 0,
          p2Progress: 0,
          p1FinishMs: null,
          p2FinishMs: null,
          winnerSlot: null,
          winReason: null,
        },
      };

      lastOppTsRef.current = 0;
      setSoloActive(false);
      setSoloFinishMs(null);
      setMySlot(1);
      setRoom(newRoom);
    } finally {
      setIsSubmitting(false);
    }
  }

  const handleJoinRoom = useCallback(
    async (codeToJoin: string, knownRoom?: RoomSummary) => {
      const currentUser = userRef.current;
      if (currentUser?.ban?.active) {
        onBanned?.(
          currentUser.ban.reason || 'Conta suspensa por violação das regras',
          currentUser.ban
        );
        return;
      }

      const clean = codeToJoin.trim().toUpperCase();
      if (clean.length < 4) {
        setError('Informe o código de 4 dígitos da sala.');
        setErrorCode(null);
        return;
      }

      const targetSummary = knownRoom ?? openRooms.find((r) => r.code.toUpperCase() === clean);
      if (currentUser && targetSummary && targetSummary.hostUserId === currentUser.id) {
        setError('Você já é o criador desta sala.');
        setErrorCode(null);
        return;
      }

      const entryStakeCents = targetSummary?.stakeCents ?? stakeCents;

      if (isSubmitting) return;
      setIsSubmitting(true);
      setError(null);
      setErrorCode(null);

      try {
        const entry = await entrarNaPartida({
          gameId: 'corrida',
          gameLabel: 'Corrida 3D',
          action: 'join',
          user: currentUser,
          token,
          currency,
          exchangeRate,
          usdRates,
          stakeBrlCents: entryStakeCents,
          debitViaSupabase: true,
          requireRules: true,
          roomCode: clean,
          onRequireLogin,
          onRequireRules,
          onOpenWallet,
          onBalanceChanged,
          onRefreshUser,
        });

        if (!entry.ok) {
          if (entry.error) setError(entry.error);
          setErrorCode(entry.insufficient ? 'INSUFFICIENT_BALANCE' : 'DEBIT_ERROR');
          return;
        }

        const roomId = targetSummary?.id || `corrida-${clean}-${Date.now().toString(36)}`;
        const breakdown = computeGlobalPayoutBreakdownCents(entry.chargedBrlCents, 2);
        debitedBrlByRoomRef.current.set(roomId, entry.chargedBrlAmount);

        const joinedRoom: GameRoomState = {
          id: roomId,
          code: clean,
          gameType: 'corrida',
          mode: 'online',
          stakeCents: entry.chargedBrlCents,
          payoutCents: breakdown.winnerPayoutCents,
          status: 'waiting',
          p1Name: targetSummary?.hostName || 'Piloto 1',
          p2Name: currentUser!.name,
          p1AvatarUrl: targetSummary?.hostAvatarUrl ?? null,
          p2AvatarUrl: currentUser!.avatarUrl ?? null,
          p1Badge: targetSummary?.hostBadge,
          p2Badge: currentUser!.badge,
          winnerSlot: null,
          corrida: {
            totalLaps: TOTAL_LAPS,
            countdownStartAt: null,
            raceStartAt: null,
            p1Lap: 1,
            p2Lap: 1,
            p1Progress: 0,
            p2Progress: 0,
            p1FinishMs: null,
            p2FinishMs: null,
            winnerSlot: null,
            winReason: null,
          },
        };

        lastOppTsRef.current = 0;
        setSoloActive(false);
        setSoloFinishMs(null);
        setMySlot(2);
        setRoom(joinedRoom);
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      currency,
      exchangeRate,
      isSubmitting,
      onBalanceChanged,
      onBanned,
      onOpenWallet,
      onRefreshUser,
      onRequireLogin,
      onRequireRules,
      openRooms,
      stakeCents,
      token,
      usdRates,
    ]
  );

  // Consume deep-link autoJoinCode once Realtime lobby is ready
  useEffect(() => {
    if (!serverReady || !user || !pendingAutoJoinRef.current) return;
    const code = pendingAutoJoinRef.current;
    pendingAutoJoinRef.current = null;
    onAutoActionConsumed?.();
    void handleJoinRoom(code);
  }, [serverReady, user, handleJoinRoom, onAutoActionConsumed]);

  async function handleLeaveArena() {
    if (room) {
      const currentRoom = room;
      const currentUser = userRef.current;

      if (currentRoom.status === 'playing') {
        if (rtChannelRef.current && rtSubscribedRef.current) {
          void rtChannelRef.current.send({
            type: 'broadcast',
            event: 'room_resign',
            payload: { slot: mySlotRef.current },
          });
        }
      } else if (currentRoom.status === 'waiting' && currentUser) {
        // Refund real entry stake when cancelling before opponent joins
        const debitedBrl = debitedBrlByRoomRef.current.get(currentRoom.id) ?? 0;
        if (debitedBrl > 0) {
          debitedBrlByRoomRef.current.delete(currentRoom.id);
          const refundRes = await refundF1EntryStakeRpc({
            email: currentUser.email,
            amountBrl: debitedBrl,
          });
          if (refundRes.ok && typeof refundRes.newBalanceCents === 'number') {
            onBalanceChanged(refundRes.newBalanceCents);
          }
        }
      }

      void lobbyChannelRef.current?.untrack();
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

  function handleStartPractice(modeType: 'free' | 'duel') {
    setError(null);
    setErrorCode(null);
    setPracticeType(modeType);
    setSoloFinishMs(null);
    setSoloFinishPosition(1);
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
        : user?.name || 'Você';
    const oppName =
      room
        ? mySlot === 1
          ? room.p2Name || 'Aguardando...'
          : room.p1Name || 'Adversário'
        : 'Oponente';

    const isFinished = Boolean(room?.status === 'finished' || soloFinishMs !== null);
    const iWon = room
      ? room.winnerSlot === mySlot
      : soloFinishMs !== null && (isFreeRoamPractice || soloFinishPosition === 1);
    const winnerName = room
      ? room.winnerSlot === 1
        ? room.p1Name || 'Piloto 1'
        : room.p2Name || 'Piloto 2'
      : iWon
        ? myName
        : 'Oponente';
    // Winner prize is already computed server-side with internal platform fee applied
    const roomWinReason = room?.corrida?.winReason || null;

    const pvpMultiplier =
      room && room.stakeCents > 0 ? Number((room.payoutCents / room.stakeCents).toFixed(1)) : 1.8;
    const multiplierDisplay = room ? `${pvpMultiplier.toFixed(1)}x` : 'LIVRE';
    const prizeDisplay = room ? formatMoney(room.payoutCents) : 'Gratuito';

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
          {!isFreeRoamPractice && (
            <circle
              cx={oMinimap.x}
              cy={oMinimap.y}
              r="4.2"
              fill="#ef4444"
              stroke="#ffffff"
              strokeWidth="1.2"
            />
          )}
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
        className="fixed inset-0 z-[55] overflow-hidden bg-sky-500 select-none"
      >
        {/* Isolated WebGL Canvas Mount */}
        <div ref={canvasMountRef} className="absolute inset-0" />

        {/* PROFESSIONAL TOP TELEMETRY HUD */}
        <RaceTopHud
          speedKmh={hud.speedKmh}
          maxSpeedKmh={gameMode === 'f1' ? 380 : 340}
          gear={hud.gear}
          nitroActive={hud.nitroActive}
          distanceMeters={hud.distanceMeters}
          totalDistanceMeters={hud.totalDistanceMeters}
          elapsedMs={soloFinishMs ?? hud.elapsedMs}
          position={isFreeRoamPractice ? 1 : hud.position}
          totalRacers={isFreeRoamPractice ? 1 : 2}
          stageLabel={isFreeRoamPractice ? `Volta ${hud.lap}` : `Volta ${hud.lap}/${totalLaps}`}
          prizeDisplay={prizeDisplay}
          multiplierDisplay={multiplierDisplay}
          isRealMatch={Boolean(room)}
          practiceTag={isPractice ? 'MODO TREINO' : null}
          practiceSubLabel={isFreeRoamPractice ? 'Pista Livre' : 'Duelo de Treino'}
          hideOpponentProgress={isFreeRoamPractice}
          myName={myName}
          oppName={oppName}
          myPct={myPct}
          oppPct={oppPct}
          exitLabel={
            isPractice
              ? 'Sair do Treino'
              : room?.status === 'playing'
                ? 'Abandonar'
                : 'Menu Principal'
          }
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
                  : iWon
                    ? 'TREINO CONCLUÍDO!'
                    : 'DUELO DE TREINO FINALIZADO'}
              </h2>
              <p className="mt-1 text-sm font-semibold text-slate-300">
                {room
                  ? `Vencedor: ${winnerName}`
                  : `Vencedor: ${winnerName} · Tempo nas ${TOTAL_LAPS} voltas: ${formatRaceTime(soloFinishMs || 0)}`}
              </p>

              {room && (
                <div className="mt-4 space-y-2 rounded-xl border border-slate-800 bg-slate-900 p-4 text-left text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">{t('stake.winnerPrize')}</span>
                    <span className="font-mono text-sm font-black text-emerald-400 tabular-nums">
                      {formatMoney(room.payoutCents)}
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
                    onClick={() => handleStartPractice(practiceType)}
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
                  {isPractice ? 'Sair do Treino' : 'Menu Principal'}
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
  // LOBBY VIEW (CREATE / JOIN REAL-BALANCE PVP RACE ROOM)
  // ============================================================================
  const prizePreviewCents = Math.round(stakeCents * 2 * 0.9);
  const hasSufficientBalance = Boolean(user && user.balanceCents >= stakeCents);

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
                  UNDERGROUND <span className="text-[#FACC15]">DRIFT</span>
                </h1>
                <p className="text-xs text-zinc-400">
                  Circuito Urbano 3D · Atalhos &amp; Rampa · Turbo NOS · Largada 3-2-1
                </p>
              </>
            ) : (
              <>
                <h1 className="font-display text-2xl font-black tracking-wide text-white uppercase sm:text-3xl">
                  FÓRMULA 1 <span className="text-red-500">GRAND PRIX</span>
                </h1>
                <p className="text-xs text-zinc-400">
                  Ferrari F1 PBR · Circuito Urbano · 5 Luzes FIA · DRS, ERS, Pit Lane &amp; Track Limits
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      {/* CLEAR TWO-MODE MENU: JOGAR VALENDO (REAL WALLET) vs TREINO LIVRE (100% GRATUITO) */}
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setLobbyTab('valendo')}
          className={`flex items-center justify-between gap-3 rounded-2xl border px-5 py-4 text-left transition-all ${
            lobbyTab === 'valendo'
              ? 'border-[#FACC15] bg-[#FACC15]/10 shadow-[0_0_24px_rgba(250,204,21,0.12)]'
              : 'border-zinc-800 bg-[#0D0D0F] hover:border-zinc-700'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                lobbyTab === 'valendo' ? 'bg-[#FACC15] text-black' : 'bg-zinc-900 text-[#FACC15]'
              }`}
            >
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-black tracking-wide text-white uppercase">
                Jogar Valendo
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Salas reais usando o saldo da carteira · Prêmio para o vencedor
              </p>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setLobbyTab('treino')}
          className={`flex items-center justify-between gap-3 rounded-2xl border px-5 py-4 text-left transition-all ${
            lobbyTab === 'treino'
              ? 'border-[#FACC15] bg-[#FACC15]/10 shadow-[0_0_24px_rgba(250,204,21,0.12)]'
              : 'border-zinc-800 bg-[#0D0D0F] hover:border-zinc-700'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                lobbyTab === 'treino' ? 'bg-[#FACC15] text-black' : 'bg-zinc-900 text-amber-300'
              }`}
            >
              <Gauge className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-black tracking-wide text-white uppercase">
                Treino Livre
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                100% gratuito · Sem desconto na carteira e sem exigir saldo mínimo
              </p>
            </div>
          </div>
        </button>
      </div>

      {error && lobbyTab === 'valendo' && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-200">
          <span>{error}</span>
          {errorCode === 'INSUFFICIENT_BALANCE' && (
            <button
              type="button"
              onClick={onOpenWallet}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-black text-black hover:bg-yellow-300"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>{t('wallet.rechargeNow')}</span>
            </button>
          )}
        </div>
      )}

      {lobbyTab === 'treino' ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Option A: Pista Livre (Solo Free Roam) */}
          <div className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-6">
            <div>
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-900 text-[#FACC15]">
                  <Car className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-white uppercase">Pista Livre</h2>
                  <p className="text-xs text-zinc-400">Treino solo · Voltas contínuas</p>
                </div>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-zinc-300">
                Corra e treine drift sozinho pelo circuito urbano 3D para testar o volante, pedais de freio, acelerador, velocidade e o turbo nitro sem pressão.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleStartPractice('free')}
              className="mt-6 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-5 py-3 text-sm font-black text-black transition-colors hover:bg-yellow-300"
            >
              <Flag className="h-4 w-4" />
              <span>Entrar na Pista Livre</span>
            </button>
          </div>

          {/* Option B: Duelo de Treino (Vs Oponente) */}
          <div className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-6">
            <div>
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-900 text-[#FACC15]">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-white uppercase">Duelo de Treino</h2>
                  <p className="text-xs text-zinc-400">3 voltas · Contra Oponente</p>
                </div>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-zinc-300">
                Dispute uma corrida completa contra um <strong className="text-white">Oponente</strong> na pista para aquecer antes de jogar valendo saldo.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleStartPractice('duel')}
              className="mt-6 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#FACC15]/50 bg-[#FACC15]/15 px-5 py-3 text-sm font-black text-[#FACC15] transition-colors hover:bg-[#FACC15] hover:text-black"
            >
              <Flag className="h-4 w-4" />
              <span>Iniciar Duelo de Treino</span>
            </button>
          </div>
        </div>
      ) : (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Create Room Card */}
        <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-black text-white uppercase">
              {t('game.createRoomTitle', { game: t('games.corrida.short') })}
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                serverReady ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  serverReady ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'
                }`}
              />
              <span>
                {serverReady ? t('game.serverOnlineReady') : t('game.connectingRaceServer')}
              </span>
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-400">{t('games.corrida.desc')}</p>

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
              <span className="block text-zinc-400">
                {t('stake.potBreakdown', { entry: formatMoney(stakeCents) })}
              </span>
              <span className="mt-0.5 block font-mono text-lg font-black text-white tabular-nums">
                {formatMoney(stakeCents)}
              </span>
            </div>
            <div>
              <span className="block text-zinc-400">{t('stake.winnerPrize')}</span>
              <span className="mt-0.5 block font-mono text-lg font-black text-emerald-400 tabular-nums">
                {formatMoney(prizePreviewCents)}
              </span>
            </div>
          </div>

          {!user ? (
            <button
              type="button"
              onClick={onRequireLogin}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-5 py-3 text-sm font-black text-black transition-colors hover:bg-yellow-300"
            >
              <Lock className="h-4 w-4" />
              <span>{t('stake.loginToBet')}</span>
            </button>
          ) : !hasSufficientBalance ? (
            <button
              type="button"
              onClick={onOpenWallet}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-black text-black transition-colors hover:bg-emerald-400"
            >
              <Wallet className="h-4 w-4" />
              <span>{t('stake.insufficientRecharge')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleCreateRoom()}
              disabled={!serverReady || isSubmitting}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-5 py-3 text-sm font-black text-black transition-colors hover:bg-yellow-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{t('game.enteringRace')}</span>
                </>
              ) : (
                <>
                  <Flag className="h-4 w-4" />
                  <span>{t('game.enterRace', { stake: formatMoney(stakeCents) })}</span>
                </>
              )}
            </button>
          )}

          <div className="mt-4 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3 text-[11px] text-zinc-400">
            <strong className="text-zinc-200">
              {gameMode === 'drift' ? 'Underground Drift:' : 'Formula 1:'}
            </strong>{' '}
            A/D · W/S · Space/Shift (TURBO / ERS)
          </div>
        </div>

        {/* Join By Code + Open Rooms List */}
        <div className="space-y-5 lg:col-span-5">
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <h2 className="text-sm font-black text-white uppercase">{t('game.joinWithCode')}</h2>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder={t('game.enterCodePlaceholder')}
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm font-bold tracking-widest text-white uppercase placeholder:text-zinc-600 focus:border-[#FACC15] focus:outline-none"
              />
              <button
                type="button"
                disabled={!serverReady || isSubmitting}
                onClick={() => void handleJoinRoom(joinCode)}
                className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {t('rooms.enter')}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-white uppercase">
                {t('rooms.waitingTables', { count: openRooms.length })}
              </h2>
              <Users className="h-4 w-4 text-[#FACC15]" />
            </div>

            {openRooms.length === 0 ? (
              <p className="mt-4 rounded-xl border border-zinc-800/80 bg-zinc-950 p-4 text-center text-xs text-zinc-400">
                Nenhuma sala de Corrida 3D aguardando no momento. Crie uma sala ao lado para iniciar uma disputa real.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {openRooms.map((r) => {
                  const isOwnRoom = Boolean(user && r.hostUserId === user.id);
                  const canAffordRoom = Boolean(user && user.balanceCents >= r.stakeCents);
                  return (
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
                        onClick={() => {
                          if (!user) {
                            onRequireLogin();
                          } else if (!canAffordRoom) {
                            onOpenWallet();
                          } else {
                            void handleJoinRoom(r.code, r);
                          }
                        }}
                        disabled={isOwnRoom || isSubmitting}
                        className="shrink-0 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                      >
                        {isOwnRoom
                          ? 'Sua Sala'
                          : user && !canAffordRoom
                            ? 'Recarregar'
                            : 'Correr'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
      )}
    </section>
  );
};
