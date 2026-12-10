import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Coins,
  Crown,
  Flag,
  Globe,
  Lock,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { useI18n } from '../lib/i18n';
import { notifyRegisteredPlayersRoomCreated } from '../lib/inviteEmail';
import { entrarNaPartida } from '../lib/matchEntry';
import {
  F1_DEFAULT_BRL_PER_USD,
  F1_MIN_BET_BRL,
  F1_MIN_BET_USD,
  F1_QUICK_BETS_BRL,
  F1_QUICK_BETS_USD,
  computeF1PrizeBreakdown,
  convertF1Amount,
  debitF1EntryStakeRpc,
  formatF1Brl,
  formatF1Currency,
  formatF1DualCurrency,
  formatF1Usd,
  getF1MinBet,
  payoutF1WinnerRpc,
  refundF1EntryStakeRpc,
  sanitizeF1Rate,
  validateF1BetAmount,
  type F1BetCurrency,
  type F1PrizeBreakdown,
} from '../lib/f1Betting';
import {
  createF1Room,
  fetchF1RoomDetails,
  finishF1RoomWithWinner,
  joinF1Room,
  leaveF1Room,
  listOpenF1Rooms,
  normalizeF1Room,
  transitionF1RoomToRacing,
  updateF1PlayerColor,
  updateF1PlayerReady,
  type F1Room,
  type F1RoomPlayer,
} from '../lib/f1Multiplayer';
import {
  F1_CAR_COUNT_OPTIONS,
  F1_MAX_PLAYERS,
  clampF1CarCount,
  getActiveF1Teams,
  getF1TeamById,
} from '../lib/f1Teams';
import { parseMoneyInputToCents } from '../lib/format';
import {
  RacingEngine,
  TOTAL_LAPS,
  getCircuitMinimapData,
  type F1CarMovePacket,
  type F1GridCarConfig,
  type RaceCameraMode,
  type RaceControlsInput,
  type RaceHudSnapshot,
  type RaceRacerSnapshot,
} from '../lib/racingEngine';
import { supabase } from '../lib/supabase';
import type { User } from '../types';
import { RaceTopHud } from './RaceTopHud';
import { UndergroundDriftControls } from './UndergroundDriftControls';

interface F1MultiplayerGameProps {
  user: User | null;
  token?: string | null;
  onBack: () => void;
  onRequireLogin: () => void;
  onOpenWallet: () => void;
  onBalanceChanged: (balanceCents: number) => void;
  onRefreshUser: () => void;
  onArenaActiveChange?: (active: boolean) => void;
}

interface PodiumEntry {
  userId: string;
  username: string;
  colorId: string;
  hexColor: string;
  teamName: string;
  progress: number;
  finishTimeMs?: number | null;
  isWinner: boolean;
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
  totalRacers: 1,
  racers: [],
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

export const F1MultiplayerGame: React.FC<F1MultiplayerGameProps> = ({
  user,
  token = null,
  onBack,
  onRequireLogin,
  onOpenWallet,
  onBalanceChanged,
  onRefreshUser,
  onArenaActiveChange,
}) => {
  const { currency: systemCurrency, exchangeRate: systemExchangeRate, usdRates } = useCurrency();
  const { t } = useI18n();
  const liveBrlPerUsd = useMemo(
    () => sanitizeF1Rate(systemExchangeRate || F1_DEFAULT_BRL_PER_USD),
    [systemExchangeRate],
  );
  const accountCurrency: F1BetCurrency =
    (user?.currency || systemCurrency) === 'BRL' ? 'BRL' : 'USD';

  const minimap = useMemo(() => getCircuitMinimapData(), []);

  // Lobby & global betting creation state
  const [openRooms, setOpenRooms] = useState<F1Room[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [newRoomName, setNewRoomName] = useState('');
  const [selectedCarCount, setSelectedCarCount] = useState<number>(8);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('red');
  const [createCurrency, setCreateCurrency] = useState<F1BetCurrency>(accountCurrency);
  const [createBetInput, setCreateBetInput] = useState<string>(
    accountCurrency === 'USD' ? '5.00' : '2,00',
  );
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showWalletCta, setShowWalletCta] = useState(false);

  // Active room & players state
  const [activeRoom, setActiveRoom] = useState<F1Room | null>(null);
  const [roomPlayers, setRoomPlayers] = useState<F1RoomPlayer[]>([]);
  const [raceGridPlayers, setRaceGridPlayers] = useState<F1RoomPlayer[] | null>(null);
  const [raceStartAtMs, setRaceStartAtMs] = useState<number | null>(null);
  const [podiumStandings, setPodiumStandings] = useState<PodiumEntry[] | null>(null);
  const [podiumPrize, setPodiumPrize] = useState<F1PrizeBreakdown | null>(null);
  const [winnerFinishMs, setWinnerFinishMs] = useState<number | null>(null);
  const [payoutCreditedMsg, setPayoutCreditedMsg] = useState<string | null>(null);

  // Solo AI training state (1 player + N-1 AI cars)
  const [soloActive, setSoloActive] = useState(false);
  const [soloFinishMs, setSoloFinishMs] = useState<number | null>(null);
  const [soloRunId, setSoloRunId] = useState(0);
  const [soloGridConfig, setSoloGridConfig] = useState<F1GridCarConfig[] | null>(null);
  const [soloPodiumStandings, setSoloPodiumStandings] = useState<PodiumEntry[] | null>(null);

  // 3D race HUD & controls state
  const [hud, setHud] = useState<RaceHudSnapshot>(INITIAL_HUD);
  const [f1StartLights, setF1StartLights] = useState(0);
  const [f1LightsOverlay, setF1LightsOverlay] = useState<'hidden' | 'red' | 'go'>('hidden');
  const [muted, setMuted] = useState(false);
  const [cameraMode, setCameraMode] = useState<RaceCameraMode>('chase');
  const cameraModeRef = useRef<RaceCameraMode>('chase');
  cameraModeRef.current = cameraMode;
  const [touchState, setTouchState] = useState<RaceControlsInput>({
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    nitro: false,
  });

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const roomChannelRef = useRef<RealtimeChannel | null>(null);
  const roomChannelReadyRef = useRef(false);
  const autoStartTriggeredRef = useRef<string | null>(null);
  const finishClaimedRef = useRef(false);
  const rewardedRoomIdsRef = useRef<Set<string>>(new Set());
  const paidStakeByRoomRef = useRef<Map<string, number>>(new Map());
  const activeRoomRef = useRef<F1Room | null>(null);
  activeRoomRef.current = activeRoom;
  const roomPlayersRef = useRef<F1RoomPlayer[]>([]);
  roomPlayersRef.current = roomPlayers;
  const raceGridPlayersRef = useRef<F1RoomPlayer[] | null>(null);
  raceGridPlayersRef.current = raceGridPlayers;
  const soloGridConfigRef = useRef<F1GridCarConfig[] | null>(null);
  soloGridConfigRef.current = soloGridConfig;
  const latestRacersRef = useRef<RaceRacerSnapshot[]>([]);
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const onBalanceChangedRef = useRef(onBalanceChanged);
  onBalanceChangedRef.current = onBalanceChanged;
  const onRefreshUserRef = useRef(onRefreshUser);
  onRefreshUserRef.current = onRefreshUser;

  const activeLobbyTeams = useMemo(
    () => getActiveF1Teams(selectedCarCount),
    [selectedCarCount],
  );

  const handleSelectCarCount = useCallback((nextCount: number) => {
    const clamped = clampF1CarCount(nextCount);
    setSelectedCarCount(clamped);
    const nextTeams = getActiveF1Teams(clamped);
    setSelectedTeamId((prev) =>
      nextTeams.some((team) => team.id === prev) ? prev : nextTeams[0].id,
    );
  }, []);

  const isRacingView = Boolean(
    soloActive || (activeRoom && (activeRoom.status === 'racing' || activeRoom.status === 'finished')),
  );

  useEffect(() => {
    onArenaActiveChange?.(isRacingView);
    return () => {
      onArenaActiveChange?.(false);
    };
  }, [isRacingView, onArenaActiveChange]);

  // Parsed room creation amount & dual preview
  const parsedCreateAmount = useMemo(() => {
    const cents = parseMoneyInputToCents(createBetInput);
    return Number((cents / 100).toFixed(2));
  }, [createBetInput]);

  const createValidation = useMemo(
    () => validateF1BetAmount(parsedCreateAmount, createCurrency),
    [parsedCreateAmount, createCurrency],
  );

  const createDualPreview = useMemo(
    () => formatF1DualCurrency(parsedCreateAmount, createCurrency, liveBrlPerUsd),
    [parsedCreateAmount, createCurrency, liveBrlPerUsd],
  );

  const createAccountDebitPreview = useMemo(
    () => convertF1Amount(parsedCreateAmount, createCurrency, accountCurrency, liveBrlPerUsd),
    [parsedCreateAmount, createCurrency, accountCurrency, liveBrlPerUsd],
  );

  const createFullGridPrizePreview = useMemo(
    () =>
      computeF1PrizeBreakdown(
        parsedCreateAmount,
        createCurrency,
        selectedCarCount,
        liveBrlPerUsd,
      ),
    [parsedCreateAmount, createCurrency, selectedCarCount, liveBrlPerUsd],
  );

  const myBalanceBrl = useMemo(
    () => Number((Math.max(0, user?.balanceCents || 0) / 100).toFixed(2)),
    [user?.balanceCents],
  );

  const myBalanceInAccountCurrency = useMemo(
    () => convertF1Amount(myBalanceBrl, 'BRL', accountCurrency, liveBrlPerUsd),
    [myBalanceBrl, accountCurrency, liveBrlPerUsd],
  );

  // ============================================================================
  // 1. LOBBY: LOAD OPEN ROOMS & SUBSCRIBE TO REALTIME postgres_changes
  // ============================================================================
  const refreshOpenRooms = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingRooms(true);
      const { rooms, error: listErr } = await listOpenF1Rooms(liveBrlPerUsd);
      if (listErr) {
        setError(listErr);
      } else {
        setOpenRooms(rooms);
      }
      if (!silent) setLoadingRooms(false);
    },
    [liveBrlPerUsd],
  );

  useEffect(() => {
    if (activeRoom || soloActive) return;

    void refreshOpenRooms(false);

    const lobbyChannel = supabase
      .channel('f1-lobby-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'f1_rooms' }, () => {
        void refreshOpenRooms(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'f1_room_players' }, () => {
        void refreshOpenRooms(true);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(lobbyChannel);
    };
  }, [activeRoom, soloActive, refreshOpenRooms]);

  // Build final podium standings from latest live telemetry + winner_id
  const buildStandingsFromLatest = useCallback(
    (winnerId: string | null, winMs?: number | null): PodiumEntry[] => {
      const grid = raceGridPlayersRef.current || roomPlayersRef.current;
      const latestMap = new Map<string, RaceRacerSnapshot>();
      for (const r of latestRacersRef.current) {
        latestMap.set(r.userId, r);
      }

      const entries: PodiumEntry[] = grid.map((p) => {
        const team = getF1TeamById(p.color);
        const snap = latestMap.get(p.user_id);
        const isWinner = Boolean(winnerId && p.user_id === winnerId);
        return {
          userId: p.user_id,
          username: p.username,
          colorId: team.id,
          hexColor: team.hex,
          teamName: team.name,
          progress: isWinner ? TOTAL_LAPS : snap?.progress ?? 0,
          finishTimeMs: isWinner ? winMs ?? null : null,
          isWinner,
        };
      });

      entries.sort((a, b) => {
        if (a.isWinner && !b.isWinner) return -1;
        if (!a.isWinner && b.isWinner) return 1;
        return b.progress - a.progress;
      });

      return entries;
    },
    [],
  );

  // ============================================================================
  // 2. ACTIVE ROOM: REALTIME postgres_changes (LOBBY) + BROADCAST (car_move)
  // ============================================================================
  const activeRoomId = activeRoom?.id || null;

  const syncActiveRoomState = useCallback(
    async (roomId: string) => {
      const { room: latestRoom, players: latestPlayers } = await fetchF1RoomDetails(
        roomId,
        liveBrlPerUsd,
      );
      if (!latestRoom) return;
      setRoomPlayers(latestPlayers);
      setActiveRoom(latestRoom);

      if (latestRoom.status === 'racing') {
        setRaceGridPlayers((prev) => (prev && prev.length > 0 ? prev : latestPlayers));
        setRaceStartAtMs((prev) => prev ?? Date.now() + 5600);
      } else if (latestRoom.status === 'finished') {
        engineRef.current?.stopRace();
        const gridPlayers = raceGridPlayersRef.current || latestPlayers;
        const gridCount = Math.max(1, gridPlayers.length);
        setPodiumPrize((prev) =>
          prev ??
          computeF1PrizeBreakdown(
            latestRoom.bet_amount,
            latestRoom.bet_currency,
            gridCount,
            latestRoom.exchange_rate,
            gridPlayers,
          ),
        );
        setPodiumStandings((prev) =>
          prev && prev.length > 0
            ? prev
            : buildStandingsFromLatest(latestRoom.winner_id, winnerFinishMs),
        );
      }
    },
    [liveBrlPerUsd, buildStandingsFromLatest, winnerFinishMs],
  );

  useEffect(() => {
    if (!activeRoomId) {
      roomChannelRef.current = null;
      roomChannelReadyRef.current = false;
      return;
    }

    const channel = supabase.channel(`f1-room-${activeRoomId}`, {
      config: { broadcast: { self: false, ack: false } },
    });

    channel
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'f1_room_players',
          filter: `room_id=eq.${activeRoomId}`,
        },
        () => {
          void syncActiveRoomState(activeRoomId);
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'f1_rooms',
          filter: `id=eq.${activeRoomId}`,
        },
        (payload) => {
          const updatedRow = payload.new as Record<string, unknown> | undefined;
          if (!updatedRow) return;
          const updated = normalizeF1Room(
            updatedRow,
            roomPlayersRef.current.length,
            activeRoomRef.current?.exchange_rate ?? liveBrlPerUsd,
          );
          setActiveRoom(updated);
          if (updated.status === 'racing') {
            setRaceGridPlayers((prev) =>
              prev && prev.length > 0 ? prev : roomPlayersRef.current,
            );
            setRaceStartAtMs((prev) => prev ?? Date.now() + 5600);
          } else if (updated.status === 'finished') {
            engineRef.current?.stopRace();
            const gridPlayers = raceGridPlayersRef.current || roomPlayersRef.current;
            const gridCount = Math.max(1, gridPlayers.length);
            setPodiumPrize((prev) =>
              prev ??
              computeF1PrizeBreakdown(
                updated.bet_amount,
                updated.bet_currency,
                gridCount,
                updated.exchange_rate,
                gridPlayers,
              ),
            );
            setPodiumStandings((prev) =>
              prev && prev.length > 0
                ? prev
                : buildStandingsFromLatest(updated.winner_id, null),
            );
            onRefreshUserRef.current();
          }
        },
      )
      .on('broadcast', { event: 'race_start' }, ({ payload }) => {
        const data = payload as { startAt?: number; players?: F1RoomPlayer[] } | undefined;
        if (data?.players && data.players.length > 0) {
          setRaceGridPlayers(data.players);
        } else {
          setRaceGridPlayers((prev) =>
            prev && prev.length > 0 ? prev : roomPlayersRef.current,
          );
        }
        if (typeof data?.startAt === 'number' && Number.isFinite(data.startAt)) {
          setRaceStartAtMs(data.startAt);
        } else {
          setRaceStartAtMs((prev) => prev ?? Date.now() + 5600);
        }
        setActiveRoom((prev) => (prev ? { ...prev, status: 'racing' } : prev));
      })
      .on('broadcast', { event: 'car_move' }, ({ payload }) => {
        const packet = payload as F1CarMovePacket | undefined;
        if (!packet || !packet.user_id) return;
        if (userRef.current && packet.user_id === userRef.current.id) return;
        engineRef.current?.setRemoteCarMove(packet);
      })
      .on('broadcast', { event: 'race_finished' }, ({ payload }) => {
        const data = payload as
          | {
              winner_id?: string;
              finish_time_ms?: number;
              standings?: PodiumEntry[];
              prize?: F1PrizeBreakdown;
            }
          | undefined;
        engineRef.current?.stopRace();
        if (typeof data?.finish_time_ms === 'number') {
          setWinnerFinishMs(data.finish_time_ms);
        }
        if (data?.prize) {
          setPodiumPrize(data.prize);
        }
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                status: 'finished',
                winner_id: data?.winner_id || prev.winner_id,
              }
            : prev,
        );
        if (Array.isArray(data?.standings) && data.standings.length > 0) {
          setPodiumStandings(data.standings);
        } else {
          setPodiumStandings(
            buildStandingsFromLatest(data?.winner_id || null, data?.finish_time_ms ?? null),
          );
        }
        onRefreshUserRef.current();
      })
      .subscribe((status) => {
        roomChannelReadyRef.current = status === 'SUBSCRIBED';
      });

    roomChannelRef.current = channel;

    return () => {
      roomChannelReadyRef.current = false;
      roomChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [activeRoomId, liveBrlPerUsd, syncActiveRoomState, buildStandingsFromLatest]);

  // ============================================================================
  // 3. AUTO-START WHEN ALL READY (MIN 2) OR ROOM REACHES 8 PLAYERS
  // ============================================================================
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'waiting' || !user) return;
    const count = roomPlayers.length;
    if (count === 0) return;

    const maxPlayers = activeRoom.max_players || F1_MAX_PLAYERS;
    const reachedMax = count >= maxPlayers;
    const allReady = count >= 2 && roomPlayers.every((p) => p.is_ready);

    if (!reachedMax && !allReady) return;
    if (autoStartTriggeredRef.current === activeRoom.id) return;
    autoStartTriggeredRef.current = activeRoom.id;

    void (async () => {
      const { transitioned } = await transitionF1RoomToRacing(activeRoom.id);
      if (transitioned) {
        const startAt = Date.now() + 5600;
        const snapshotPlayers = [...roomPlayers];
        setRaceGridPlayers(snapshotPlayers);
        setRaceStartAtMs(startAt);
        setActiveRoom((prev) => (prev ? { ...prev, status: 'racing' } : prev));
        if (roomChannelRef.current && roomChannelReadyRef.current) {
          void roomChannelRef.current.send({
            type: 'broadcast',
            event: 'race_start',
            payload: { startAt, players: snapshotPlayers },
          });
        }
      }
    })();
  }, [activeRoom, roomPlayers, user]);

  // ============================================================================
  // 4. MOUNT 3D RACING ENGINE (UP TO 8 F1 CARS WITH TEAM LIVERIES)
  // ============================================================================
  const engineSessionKey = useMemo(() => {
    if (soloActive) return `f1-solo-${soloRunId}`;
    if (activeRoom && (activeRoom.status === 'racing' || activeRoom.status === 'finished')) {
      return `f1-multi-${activeRoom.id}`;
    }
    return '';
  }, [soloActive, soloRunId, activeRoom?.id, activeRoom?.status]);

  useEffect(() => {
    if (!engineSessionKey || !canvasMountRef.current) return;

    const mountEl = canvasMountRef.current;
    setHud(INITIAL_HUD);
    finishClaimedRef.current = false;

    const playersForGrid = !soloActive
      ? raceGridPlayersRef.current || roomPlayersRef.current
      : null;

    const maxRoomSlots = clampF1CarCount(activeRoomRef.current?.max_players || F1_MAX_PLAYERS);

    const multiplayerGrid: F1GridCarConfig[] | null = soloActive
      ? soloGridConfigRef.current
      : playersForGrid && playersForGrid.length > 0 && userRef.current
        ? playersForGrid.slice(0, maxRoomSlots).map((p, idx) => {
            const team = getF1TeamById(p.color);
            return {
              userId: p.user_id,
              username: p.username,
              gridIndex: idx,
              primaryColor: team.primaryColor,
              accentColor: team.accentColor,
              underglowColor: team.underglowColor,
              hexColor: team.hex,
              isLocal: p.user_id === userRef.current?.id,
            };
          })
        : null;

    const engine = new RacingEngine({
      container: mountEl,
      playerSlot: 1,
      totalLaps: TOTAL_LAPS,
      soloAiOpponent: soloActive,
      gameMode: 'f1',
      multiplayerGrid,
      callbacks: {
        onHudUpdate: (snapshot) => {
          if (snapshot.racers) {
            latestRacersRef.current = snapshot.racers;
          }
          setHud(snapshot);
        },
        onCarMoveSend: (packet) => {
          const currRoom = activeRoomRef.current;
          if (!currRoom || currRoom.status !== 'racing') return;
          if (roomChannelRef.current && roomChannelReadyRef.current) {
            void roomChannelRef.current.send({
              type: 'broadcast',
              event: 'car_move',
              payload: packet,
            });
          }
        },
        onFinish: (finishTimeMs) => {
          const currRoom = activeRoomRef.current;
          const currUser = userRef.current;
          if (soloActive || !currRoom || !currUser) {
            const soloGrid = soloGridConfigRef.current || [];
            const latestMap = new Map<string, RaceRacerSnapshot>();
            for (const r of latestRacersRef.current) {
              latestMap.set(r.userId, r);
            }
            const soloEntries: PodiumEntry[] = soloGrid.map((cfg) => {
              const snap = latestMap.get(cfg.userId);
              const team = getF1TeamById(cfg.hexColor);
              return {
                userId: cfg.userId,
                username: cfg.username,
                colorId: team.id,
                hexColor: cfg.hexColor,
                teamName: team.name,
                progress: cfg.isLocal ? TOTAL_LAPS : snap?.progress ?? 0,
                finishTimeMs: cfg.isLocal ? finishTimeMs : null,
                isWinner: false,
              };
            });
            soloEntries.sort((a, b) => {
              if (Math.abs(b.progress - a.progress) > 0.001) return b.progress - a.progress;
              return a.userId === 'solo-local' ? -1 : 1;
            });
            if (soloEntries.length > 0) {
              soloEntries[0].isWinner = true;
            }
            setSoloPodiumStandings(soloEntries);
            setSoloFinishMs(finishTimeMs);
            engineRef.current?.stopRace();
            return;
          }
          if (currRoom.status !== 'racing' || finishClaimedRef.current) return;
          finishClaimedRef.current = true;

          void (async () => {
            const { claimedWin } = await finishF1RoomWithWinner({
              roomId: currRoom.id,
              winnerId: currUser.id,
            });

            if (claimedWin) {
              const gridPlayers = raceGridPlayersRef.current || roomPlayersRef.current;
              const gridCount = Math.max(1, gridPlayers.length);
              const breakdown = computeF1PrizeBreakdown(
                currRoom.bet_amount,
                currRoom.bet_currency,
                gridCount,
                currRoom.exchange_rate,
                gridPlayers,
              );
              const finalStandings = buildStandingsFromLatest(currUser.id, finishTimeMs);

              setWinnerFinishMs(finishTimeMs);
              setPodiumPrize(breakdown);
              setPodiumStandings(finalStandings);
              setActiveRoom((prev) =>
                prev ? { ...prev, status: 'finished', winner_id: currUser.id } : prev,
              );
              engineRef.current?.stopRace();

              if (roomChannelRef.current && roomChannelReadyRef.current) {
                void roomChannelRef.current.send({
                  type: 'broadcast',
                  event: 'race_finished',
                  payload: {
                    winner_id: currUser.id,
                    winner_name: currUser.name,
                    finish_time_ms: finishTimeMs,
                    standings: finalStandings,
                    prize: breakdown,
                  },
                });
              }

              // Credit 90% global accumulated prize converted to winner's account currency
              // and record 10% platform fee in Supabase `admin_earnings` (idempotent per room)
              if (currUser.email && !rewardedRoomIdsRef.current.has(currRoom.id)) {
                rewardedRoomIdsRef.current.add(currRoom.id);
                const payout = await payoutF1WinnerRpc({
                  roomId: currRoom.id,
                  winnerEmail: currUser.email,
                  betAmount: currRoom.bet_amount,
                  roomCurrency: currRoom.bet_currency,
                  playerCount: gridCount,
                  exchangeRate: currRoom.exchange_rate,
                  players: gridPlayers,
                });

                if (payout.ok) {
                  if (payout.newBalanceCents !== null) {
                    onBalanceChangedRef.current(payout.newBalanceCents);
                  }
                  const winnerAcctCurr: F1BetCurrency =
                    currUser.currency === 'BRL' ? 'BRL' : 'USD';
                  const creditedDisplay =
                    winnerAcctCurr === 'USD'
                      ? formatF1Usd(payout.breakdown.winnerPrizeUsd)
                      : formatF1Brl(payout.breakdown.winnerPrizeBrl);
                  setPayoutCreditedMsg(
                    `Prêmio de ${creditedDisplay} creditado na sua conta!`,
                  );
                } else if (payout.error) {
                  setError(`Erro ao creditar prêmio: ${payout.error}`);
                }
                onRefreshUserRef.current();
              }
            }
          })();
        },
      },
    });

    engine.setMuted(muted);
    engine.setCameraMode(cameraModeRef.current);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [engineSessionKey, soloActive, buildStandingsFromLatest]);

  useEffect(() => {
    engineRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    engineRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  const cycleCameraMode = useCallback(() => {
    setCameraMode((prev) =>
      prev === 'chase' ? 'topdown' : prev === 'topdown' ? 'tvpod' : 'chase',
    );
  }, []);

  useEffect(() => {
    if (!isRacingView) return;
    const unlock = () => engineRef.current?.unlockAudio();
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [isRacingView]);

  // ============================================================================
  // 5. SYNCHRONIZED OFFICIAL 5-RED-LIGHTS FIA COUNTDOWN
  // ============================================================================
  useEffect(() => {
    if (!isRacingView) {
      setF1LightsOverlay('hidden');
      setF1StartLights(0);
      return;
    }

    if (activeRoom?.status === 'finished') {
      setF1LightsOverlay('hidden');
      setF1StartLights(0);
      engineRef.current?.stopRace();
      return;
    }

    const targetStartMs =
      !soloActive && raceStartAtMs !== null ? raceStartAtMs : Date.now() + 5500;
    const seqStartMs = targetStartMs - 5500;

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

      const elapsed = Math.max(0, now - seqStartMs);
      const litCount = Math.min(5, Math.max(1, Math.floor(elapsed / 1000) + 1));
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
  }, [isRacingView, soloActive, activeRoom?.status, raceStartAtMs, soloRunId]);

  // Keyboard Controls
  useEffect(() => {
    if (!isRacingView) return;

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
      } else if (code === 'KeyC' && pressed && !e.repeat) {
        e.preventDefault();
        cycleCameraMode();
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
  }, [isRacingView, cycleCameraMode]);

  const setTouchControl = useCallback((key: keyof RaceControlsInput, active: boolean) => {
    engineRef.current?.setControls({ [key]: active });
    setTouchState((prev) => (prev[key] === active ? prev : { ...prev, [key]: active }));
  }, []);

  const setAnalogSteer = useCallback((value: number | null) => {
    engineRef.current?.setControls({ steerAnalog: value });
  }, []);

  // ============================================================================
  // GLOBAL CROSS-CURRENCY ROOM ACTIONS (CREATE, JOIN, REFUND ON LEAVE)
  // ============================================================================
  function handleSwitchCreateCurrency(nextCurr: F1BetCurrency) {
    setCreateCurrency(nextCurr);
    setCreateBetInput(nextCurr === 'USD' ? '5.00' : '2,00');
    setError(null);
    setShowWalletCta(false);
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (busyAction) return;

    const check = validateF1BetAmount(parsedCreateAmount, createCurrency);
    if (!check.valid) {
      setError(check.error || 'Valor de aposta inválido.');
      setShowWalletCta(false);
      return;
    }

    const requiredBrl = convertF1Amount(parsedCreateAmount, createCurrency, 'BRL', liveBrlPerUsd);
    const requiredBrlCents = Math.max(200, Math.round(requiredBrl * 100));

    setBusyAction(true);
    setError(null);
    setShowWalletCta(false);
    setPayoutCreditedMsg(null);
    autoStartTriggeredRef.current = null;
    setPodiumStandings(null);
    setPodiumPrize(null);
    setWinnerFinishMs(null);
    setRaceGridPlayers(null);
    setRaceStartAtMs(null);

    // 1. Centralized match entry check + atomic debit via Supabase RPC + wallet history log
    const entry = await entrarNaPartida({
      gameId: 'f1',
      gameLabel: 'Fórmula 1 GP',
      action: 'create',
      user,
      token,
      currency: systemCurrency,
      exchangeRate: liveBrlPerUsd,
      usdRates,
      stakeBrlCents: requiredBrlCents,
      debitViaSupabase: true,
      onRequireLogin,
      onOpenWallet,
      onBalanceChanged,
      onRefreshUser,
    });

    if (!entry.ok) {
      setBusyAction(false);
      setError(entry.error || 'Não foi possível debitar a entrada da sala.');
      setShowWalletCta(Boolean(entry.insufficient));
      return;
    }

    const chargedAccountAmount = convertF1Amount(
      parsedCreateAmount,
      createCurrency,
      accountCurrency,
      liveBrlPerUsd,
    );

    // 2. Create room in Supabase f1_rooms + insert creator in f1_room_players
    const { room, players, error: createErr } = await createF1Room({
      roomName: newRoomName,
      userId: user!.id,
      username: user!.name || 'Piloto F1',
      maxPlayers: selectedCarCount,
      preferredColor: selectedTeamId,
      betAmount: parsedCreateAmount,
      betCurrency: createCurrency,
      exchangeRate: liveBrlPerUsd,
      paidCurrency: accountCurrency,
      paidAmount: chargedAccountAmount,
      paidBrl: entry.chargedBrlAmount,
    });

    if (createErr || !room) {
      // Rollback debit automatically if room creation failed
      const refund = await refundF1EntryStakeRpc({
        email: user!.email,
        amountBrl: entry.chargedBrlAmount,
      });
      if (refund.newBalanceCents !== null) {
        onBalanceChanged(refund.newBalanceCents);
      } else {
        onRefreshUser();
      }
      setBusyAction(false);
      setError(createErr || 'Não foi possível criar a sala de Fórmula 1.');
      return;
    }

    paidStakeByRoomRef.current.set(room.id, entry.chargedBrlAmount);
    void notifyRegisteredPlayersRoomCreated({
      senderUserId: user!.id,
      senderName: user!.name || 'Piloto F1',
      gameType: 'f1',
      gameName: 'Fórmula 1',
      roomCode: room.id,
      stakeBrlCents: Math.round(entry.chargedBrlAmount * 100),
    });
    setBusyAction(false);
    setNewRoomName('');
    setRoomPlayers(players);
    setActiveRoom(room);
  }

  async function handleJoinRoom(targetRoom: F1Room) {
    if (!user || !user.email) {
      onRequireLogin();
      return;
    }
    if (busyAction) return;

    const roomRate = sanitizeF1Rate(targetRoom.exchange_rate || liveBrlPerUsd);
    const requiredBrl = convertF1Amount(
      targetRoom.bet_amount,
      targetRoom.bet_currency,
      'BRL',
      roomRate,
    );

    // Check if player is already inside this room (no double charge!)
    const preCheck = await fetchF1RoomDetails(targetRoom.id, roomRate);
    const alreadyInside = preCheck.players.some((p) => p.user_id === user.id);

    if (!alreadyInside) {
      if (preCheck.room && preCheck.room.status !== 'waiting') {
        setError('Esta corrida já iniciou ou foi finalizada.');
        void refreshOpenRooms(true);
        return;
      }
      const roomMaxPlayers = clampF1CarCount(targetRoom.max_players || F1_MAX_PLAYERS);
      if (preCheck.players.length >= roomMaxPlayers) {
        setError(`Sala lotada (${roomMaxPlayers}/${roomMaxPlayers} pilotos).`);
        void refreshOpenRooms(true);
        return;
      }
    }

    setBusyAction(true);
    setError(null);
    setShowWalletCta(false);
    setPayoutCreditedMsg(null);
    autoStartTriggeredRef.current = null;
    setPodiumStandings(null);
    setPodiumPrize(null);
    setWinnerFinishMs(null);
    setRaceGridPlayers(null);
    setRaceStartAtMs(null);

    let chargedBrl = 0;
    let chargedAcct = 0;

    if (!alreadyInside && requiredBrl > 0) {
      const requiredBrlCents = Math.max(200, Math.round(requiredBrl * 100));
      const entry = await entrarNaPartida({
        gameId: 'f1',
        gameLabel: 'Fórmula 1 GP',
        action: 'join',
        user,
        token,
        currency: systemCurrency,
        exchangeRate: roomRate,
        usdRates,
        stakeBrlCents: requiredBrlCents,
        debitViaSupabase: true,
        roomCode: targetRoom.name || targetRoom.id.slice(0, 6),
        onRequireLogin,
        onOpenWallet,
        onBalanceChanged,
        onRefreshUser,
      });

      if (!entry.ok) {
        setBusyAction(false);
        setError(entry.error || 'Saldo insuficiente para entrar nesta sala.');
        setShowWalletCta(Boolean(entry.insufficient));
        return;
      }

      chargedBrl = entry.chargedBrlAmount;
      chargedAcct = convertF1Amount(
        targetRoom.bet_amount,
        targetRoom.bet_currency,
        accountCurrency,
        roomRate,
      );
    }

    const { room, players, alreadyJoined, error: joinErr } = await joinF1Room({
      roomId: targetRoom.id,
      userId: user.id,
      username: user.name || 'Piloto F1',
      paidCurrency: accountCurrency,
      paidAmount: chargedAcct,
      paidBrl: chargedBrl,
      fallbackRate: roomRate,
    });

    if (joinErr || !room) {
      // Auto-refund if joining failed after debiting
      if (chargedBrl > 0) {
        const refund = await refundF1EntryStakeRpc({
          email: user.email,
          amountBrl: chargedBrl,
        });
        if (refund.newBalanceCents !== null) {
          onBalanceChanged(refund.newBalanceCents);
        } else {
          onRefreshUser();
        }
      }
      setBusyAction(false);
      setError(joinErr || 'Não foi possível entrar na sala.');
      void refreshOpenRooms(true);
      return;
    }

    if (chargedBrl > 0 && alreadyJoined) {
      // Safety rollback if a concurrent request already registered this player
      const refund = await refundF1EntryStakeRpc({
        email: user.email,
        amountBrl: chargedBrl,
      });
      if (refund.newBalanceCents !== null) {
        onBalanceChanged(refund.newBalanceCents);
      } else {
        onRefreshUser();
      }
    } else if (chargedBrl > 0 && !alreadyJoined) {
      paidStakeByRoomRef.current.set(room.id, chargedBrl);
    }

    setBusyAction(false);
    setRoomPlayers(players);
    setActiveRoom(room);
  }

  async function handleSelectColor(colorId: string) {
    if (!activeRoom || !user || busyAction) return;
    const takenByOther = roomPlayers.some(
      (p) => p.user_id !== user.id && getF1TeamById(p.color).id === colorId,
    );
    if (takenByOther) return;

    setRoomPlayers((prev) =>
      prev.map((p) => (p.user_id === user.id ? { ...p, color: colorId } : p)),
    );
    setError(null);

    const { ok, error: updateErr } = await updateF1PlayerColor({
      roomId: activeRoom.id,
      userId: user.id,
      colorId,
    });
    if (!ok) {
      setError(updateErr || 'Cor já escolhida por outro piloto.');
      void syncActiveRoomState(activeRoom.id);
    }
  }

  async function handleToggleReady() {
    if (!activeRoom || !user || busyAction) return;
    const me = roomPlayers.find((p) => p.user_id === user.id);
    if (!me) return;
    const nextReady = !me.is_ready;

    setRoomPlayers((prev) =>
      prev.map((p) => (p.user_id === user.id ? { ...p, is_ready: nextReady } : p)),
    );
    setError(null);

    const { ok, error: readyErr } = await updateF1PlayerReady({
      roomId: activeRoom.id,
      userId: user.id,
      isReady: nextReady,
    });
    if (!ok) {
      setError(readyErr || 'Erro ao confirmar status Pronto.');
      void syncActiveRoomState(activeRoom.id);
    }
  }

  async function handleLeaveRoom() {
    const leavingRoom = activeRoom;
    const currUser = user;
    const myPlayerRow = currUser
      ? roomPlayersRef.current.find((p) => p.user_id === currUser.id)
      : undefined;
    setActiveRoom(null);
    setRoomPlayers([]);
    setRaceGridPlayers(null);
    setRaceStartAtMs(null);
    setPodiumStandings(null);
    setPodiumPrize(null);
    setWinnerFinishMs(null);
    setPayoutCreditedMsg(null);
    setSoloActive(false);
    setSoloFinishMs(null);
    setSoloGridConfig(null);
    setSoloPodiumStandings(null);
    autoStartTriggeredRef.current = null;
    finishClaimedRef.current = false;

    if (leavingRoom && currUser && leavingRoom.status === 'waiting') {
      const removed = await leaveF1Room({ roomId: leavingRoom.id, userId: currUser.id });
      const fallbackPaidBrl =
        typeof myPlayerRow?.paid_brl === 'number' && myPlayerRow.paid_brl > 0
          ? myPlayerRow.paid_brl
          : 0;
      const paidBrl = paidStakeByRoomRef.current.get(leavingRoom.id) ?? fallbackPaidBrl;
      paidStakeByRoomRef.current.delete(leavingRoom.id);

      if (removed && paidBrl > 0 && currUser.email) {
        const refund = await refundF1EntryStakeRpc({
          email: currUser.email,
          amountBrl: paidBrl,
        });
        if (refund.newBalanceCents !== null) {
          onBalanceChanged(refund.newBalanceCents);
        } else {
          onRefreshUser();
        }
      }
    }
    void refreshOpenRooms(false);
  }

  function handleStartSolo() {
    const activeTeams = getActiveF1Teams(selectedCarCount);
    const chosenTeam =
      activeTeams.find((team) => team.id === selectedTeamId) || activeTeams[0];
    const aiTeams = activeTeams.filter((team) => team.id !== chosenTeam.id);

    const grid: F1GridCarConfig[] = [
      {
        userId: 'solo-local',
        username: user?.name || 'Você',
        gridIndex: 0,
        primaryColor: chosenTeam.primaryColor,
        accentColor: chosenTeam.accentColor,
        underglowColor: chosenTeam.underglowColor,
        hexColor: chosenTeam.hex,
        isLocal: true,
        isAi: false,
      },
      ...aiTeams.map((team, idx) => ({
        userId: `solo-ai-${team.id}-${idx + 1}`,
        username: `IA · ${team.shortCode}`,
        gridIndex: idx + 1,
        primaryColor: team.primaryColor,
        accentColor: team.accentColor,
        underglowColor: team.underglowColor,
        hexColor: team.hex,
        isLocal: false,
        isAi: true,
      })),
    ];

    setError(null);
    setShowWalletCta(false);
    setActiveRoom(null);
    setRoomPlayers([]);
    setRaceGridPlayers(null);
    setPodiumStandings(null);
    setPodiumPrize(null);
    setPayoutCreditedMsg(null);
    setSoloFinishMs(null);
    setSoloPodiumStandings(null);
    soloGridConfigRef.current = grid;
    setSoloGridConfig(grid);
    setSoloActive(true);
    setSoloRunId((id) => id + 1);
  }

  // ============================================================================
  // VIEW A: ACTIVE 3D RACE + LIVE 8-CAR TELEMETRY + SHARED GLOBAL PODIUM
  // ============================================================================
  if (isRacingView) {
    const isFinished = Boolean(activeRoom?.status === 'finished' || soloFinishMs !== null);
    const totalRacers = Math.max(
      1,
      hud.totalRacers ||
        (soloActive
          ? soloGridConfig?.length || selectedCarCount
          : raceGridPlayers?.length || roomPlayers.length || 1),
    );
    const myPct = Math.min(100, Math.max(0, (hud.totalProgress / TOTAL_LAPS) * 100));
    const oppPct = Math.min(100, Math.max(0, (hud.opponentProgress / TOTAL_LAPS) * 100));
    const racers = hud.racers || [];
    const leaderName =
      racers.length > 0
        ? racers[0].username
        : soloActive
          ? 'Rival IA (Treino)'
          : 'Líder';

    const liveRacePrize =
      !soloActive && activeRoom
        ? computeF1PrizeBreakdown(
            activeRoom.bet_amount,
            activeRoom.bet_currency,
            totalRacers,
            activeRoom.exchange_rate,
          )
        : null;

    const raceHudPrizeDisplay = liveRacePrize
      ? accountCurrency === 'USD'
        ? formatF1Usd(liveRacePrize.winnerPrizeUsd)
        : formatF1Brl(liveRacePrize.winnerPrizeBrl)
      : 'Treino Livre';

    const pMinimap = minimap.project(hud.playerX, hud.playerZ);
    const oMinimap = minimap.project(hud.opponentX, hud.opponentZ);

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
          <rect
            x={minimap.startPoint.x - 2.6}
            y={minimap.startPoint.y - 2.6}
            width="5.2"
            height="5.2"
            fill="#f8fafc"
            stroke="#0f172a"
            strokeWidth="1"
          />
          {racers.length > 0 ? (
            [...racers]
              .sort((a, b) => Number(a.isLocal) - Number(b.isLocal))
              .map((r) => {
                const pt = minimap.project(r.x, r.z);
                const rotDeg = -((r.heading || 0) * 180) / Math.PI;
                const scale = r.isLocal ? 1.15 : 0.92;
                return (
                  <g
                    key={r.userId}
                    transform={`translate(${pt.x}, ${pt.y}) rotate(${rotDeg.toFixed(1)}) scale(${scale})`}
                  >
                    <polygon
                      points="0,5.2 -3.3,-3.8 0,-1.8 3.3,-3.8"
                      fill={r.hexColor}
                      stroke={r.isLocal ? '#FACC15' : '#ffffff'}
                      strokeWidth={r.isLocal ? '1.35' : '0.95'}
                      strokeLinejoin="round"
                    />
                  </g>
                );
              })
          ) : (
            <>
              <circle
                cx={oMinimap.x}
                cy={oMinimap.y}
                r="4.2"
                fill="#3b82f6"
                stroke="#ffffff"
                strokeWidth="1.2"
              />
              <circle
                cx={pMinimap.x}
                cy={pMinimap.y}
                r="4.8"
                fill="#dc0000"
                stroke="#facc15"
                strokeWidth="1.6"
              />
            </>
          )}
        </svg>
        <span className="absolute bottom-0.5 left-1 text-[8px] font-bold tracking-wider text-slate-400 uppercase">
          MAPA
        </span>
      </>
    );

    const resolvedStandings = soloActive
      ? soloPodiumStandings || []
      : podiumStandings ||
        (activeRoom?.status === 'finished'
          ? buildStandingsFromLatest(activeRoom.winner_id, winnerFinishMs)
          : []);
    const resolvedPrize = podiumPrize || liveRacePrize;
    const firstPlace = resolvedStandings[0] || null;
    const secondPlace = resolvedStandings[1] || null;
    const thirdPlace = resolvedStandings[2] || null;
    const iWon = soloActive
      ? Boolean(firstPlace && firstPlace.userId === 'solo-local')
      : Boolean(activeRoom?.winner_id && user?.id && activeRoom.winner_id === user.id);

    return (
      <div
        onTouchStart={() => engineRef.current?.unlockAudio()}
        onPointerDown={() => engineRef.current?.unlockAudio()}
        className="fixed inset-0 z-[55] overflow-hidden bg-sky-500 select-none"
      >
        <div ref={canvasMountRef} className="absolute inset-0" />

        <RaceTopHud
          speedKmh={hud.speedKmh}
          maxSpeedKmh={380}
          gear={hud.gear}
          nitroActive={hud.nitroActive}
          distanceMeters={hud.distanceMeters}
          totalDistanceMeters={hud.totalDistanceMeters}
          elapsedMs={soloFinishMs ?? hud.elapsedMs}
          position={hud.position}
          totalRacers={totalRacers}
          stageLabel={`Volta ${hud.lap}/${TOTAL_LAPS}`}
          prizeDisplay={raceHudPrizeDisplay}
          multiplierDisplay={soloActive ? `${totalRacers}P IA` : `${totalRacers}x · ${totalRacers}P`}
          isRealMatch={!soloActive}
          myName={user?.name || 'Você'}
          oppName={leaderName}
          myPct={myPct}
          oppPct={oppPct}
          exitLabel={isFinished ? t('game.backToLobby') : t('game.leaveRace')}
          onExit={() => void handleLeaveRoom()}
          muted={muted}
          onToggleMute={() => {
            engineRef.current?.unlockAudio();
            setMuted((m) => !m);
          }}
          minimapNode={minimapNode}
          f1Mode
          currentLapMs={hud.currentLapMs}
          bestLapMs={hud.bestLapMs}
          ersPct={hud.nitro}
          inDrsZone={hud.inDrsZone}
          drsOpen={hud.drsOpen}
          inPitLane={hud.inPitLane}
          penaltyMs={hud.penaltyMs}
          trackLimitsCount={hud.trackLimitsCount}
        />

        {/* LIVE DYNAMIC F1 BROADCAST TIMING TOWER (2..8 CARS, BETTING & SOLO AI) */}
        {racers.length > 0 && !isFinished && (
          <div className="pointer-events-none absolute top-32 left-2.5 z-10 hidden w-48 rounded-xl border border-white/15 bg-[#090B12]/90 p-2 shadow-xl md:block">
            <div className="mb-1.5 flex items-center justify-between border-b border-white/10 pb-1">
              <span className="font-mono text-[10px] font-black tracking-widest text-red-400 uppercase">
                F1 LIVE · {racers.length}/{totalRacers}
              </span>
              <span className="font-mono text-[9px] font-bold text-slate-400">
                V {hud.lap}/{TOTAL_LAPS}
              </span>
            </div>
            <div className="space-y-1">
              {racers.map((r, idx) => (
                <div
                  key={r.userId}
                  className={`flex items-center justify-between gap-1.5 rounded px-1.5 py-0.5 text-[11px] ${
                    r.isLocal ? 'bg-[#FACC15]/20 font-black text-white' : 'text-slate-200'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="w-4 font-mono text-[10px] font-black text-slate-400">
                      P{idx + 1}
                    </span>
                    <span
                      className="h-3 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: r.hexColor }}
                    />
                    <span className="truncate font-semibold">{r.username}</span>
                  </div>
                  <span className="font-mono text-[9px] text-slate-400 tabular-nums">
                    {Math.min(100, Math.round((r.progress / TOTAL_LAPS) * 100))}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CAMERA VIEW SWITCHER (CHASE / TOP-DOWN / TV POD) — SOLID SURFACE OVER WEBGL */}
        {!isFinished && (
          <button
            type="button"
            onClick={cycleCameraMode}
            title="Alternar Câmera (Tecla C)"
            className="absolute top-32 right-2.5 z-20 inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#090B12]/95 px-2.5 py-1.5 font-mono text-[10px] font-black tracking-wider text-white uppercase shadow-lg transition hover:border-[#FACC15]/70 hover:text-[#FACC15] active:scale-95"
          >
            <Camera className="h-3.5 w-3.5 text-[#FACC15]" />
            <span>
              {cameraMode === 'chase'
                ? 'CÂM: CHASE'
                : cameraMode === 'topdown'
                  ? 'CÂM: TOP-DOWN'
                  : 'CÂM: TV POD'}
            </span>
            <span className="hidden rounded bg-white/10 px-1 py-0.5 text-[9px] text-slate-300 sm:inline">
              C
            </span>
          </button>
        )}

        {/* FIA RACE STEWARDS ALERTS */}
        {hud.stewardAlert && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-20 flex justify-center md:top-32">
            <div className="rounded-lg border-2 border-red-500 bg-red-950/95 px-5 py-2 font-mono text-xs font-black tracking-widest text-white uppercase shadow-[0_0_24px_rgba(239,68,68,0.65)] sm:text-sm">
              FIA STEWARDS · {hud.stewardAlert}
            </div>
          </div>
        )}

        {hud.wrongWay && !hud.stewardAlert && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-10 flex justify-center md:top-32">
            <div className="rounded-lg border-2 border-red-500 bg-red-950/95 px-5 py-2 text-sm font-black tracking-widest text-red-100 uppercase">
              SENTIDO CONTRÁRIO! VIRE O CARRO
            </div>
          </div>
        )}

        {hud.inPitLane && !hud.stewardAlert && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-40 z-10 flex justify-center md:top-32">
            <div className="rounded-md border border-amber-400 bg-slate-950/92 px-3.5 py-1 font-mono text-xs font-black tracking-widest text-amber-300 uppercase">
              PIT LANE · LIMITADOR 80 KM/H ATIVO
            </div>
          </div>
        )}

        {hud.nitroActive && !hud.wrongWay && !isFinished && (
          <div className="pointer-events-none absolute inset-x-0 top-48 z-10 flex justify-center md:top-40">
            <div className="rounded-md border border-sky-300/90 bg-sky-950/92 px-3 py-0.5 font-mono text-[11px] font-black tracking-[0.22em] text-sky-200 uppercase shadow-[0_0_20px_rgba(56,189,248,0.6)]">
              TURBO / ERS ULTRAPASSAGEM ATIVO
            </div>
          </div>
        )}

        {/* OFFICIAL FORMULA 1 5-RED-LIGHTS START GANTRY OVERLAY */}
        {f1LightsOverlay !== 'hidden' && !isFinished && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div className="rounded-2xl border-2 border-slate-700 bg-[#070910]/95 px-6 py-4 text-center shadow-[0_18px_50px_rgba(0,0,0,0.85)]">
              <div className="mb-2 font-mono text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase">
                LARGADA SINCRONIZADA · {totalRacers} PILOTOS NO GRID
              </div>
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

        {/* SHARED F1 GRAND PRIX GLOBAL PODIUM OVERLAY */}
        {isFinished && (
          <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-sm">
            <div className="w-full max-w-2xl rounded-2xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5 text-center shadow-2xl sm:p-7">
              <div
                className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
                  iWon ? 'bg-[#FACC15]/20 text-[#FACC15]' : 'bg-red-500/20 text-red-400'
                }`}
              >
                <Trophy className="h-8 w-8" />
              </div>

              <div className="mt-2 font-mono text-[11px] font-bold tracking-[0.22em] text-[#FACC15] uppercase">
                BANDEIRA QUADRICULADA · PÓDIO GLOBAL F1
              </div>
              <h2 className="mt-1 font-display text-2xl font-black text-white uppercase sm:text-3xl">
                {soloActive
                  ? iWon
                    ? `VITÓRIA NO TREINO IA (${totalRacers} CARROS)!`
                    : `${firstPlace?.username || 'IA'} VENCEU O TREINO IA!`
                  : iWon
                    ? 'VOCÊ VENCEU O GRANDE PRÊMIO!'
                    : `${firstPlace?.username || 'Piloto'} VENCEU A CORRIDA!`}
              </h2>
              {soloActive && soloFinishMs !== null && (
                <p className="mt-1 font-mono text-sm text-zinc-300">
                  Tempo total ({TOTAL_LAPS} voltas · {totalRacers} carros):{' '}
                  {formatRaceTime(soloFinishMs)}
                </p>
              )}

              {/* Global Prize Breakdown Card */}
              {!soloActive && resolvedPrize && (
                <div className="mt-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3">
                  <div className="text-[10px] font-black tracking-wider text-emerald-300 uppercase">
                    PRÊMIO TOTAL DO CAMPEÃO (1º LUGAR · {resolvedPrize.playerCount} PILOTOS ·{' '}
                    {resolvedPrize.playerCount}x)
                  </div>
                  <div className="mt-1 font-mono text-lg font-black text-white sm:text-xl">
                    {formatF1Brl(resolvedPrize.winnerPrizeBrl)}{' '}
                    <span className="text-zinc-500">/</span>{' '}
                    <span className="text-emerald-300">
                      {formatF1Usd(resolvedPrize.winnerPrizeUsd)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    1 USD = R$ {resolvedPrize.exchangeRate.toFixed(2).replace('.', ',')}
                  </div>
                  {iWon && payoutCreditedMsg && (
                    <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-200">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{payoutCreditedMsg}</span>
                    </div>
                  )}
                </div>
              )}

              {/* 3-Step Visual Podium (Multiplayer & Solo AI 2..8 cars) */}
              {resolvedStandings.length > 0 && (
                <>
                  <div className="mt-6 grid grid-cols-3 items-end gap-2 sm:gap-4">
                    {/* 2nd Place */}
                    <div className="flex flex-col items-center">
                      {secondPlace ? (
                        <>
                          <span
                            className="mb-1 h-2.5 w-10 rounded-full"
                            style={{ backgroundColor: secondPlace.hexColor }}
                          />
                          <div className="max-w-full truncate text-xs font-bold text-white sm:text-sm">
                            {secondPlace.username}
                          </div>
                          <div className="text-[10px] text-zinc-400">{secondPlace.teamName}</div>
                        </>
                      ) : (
                        <div className="text-xs text-zinc-600">—</div>
                      )}
                      <div className="mt-2 flex h-20 w-full flex-col items-center justify-center rounded-t-xl border border-zinc-700 bg-zinc-900">
                        <span className="font-mono text-xl font-black text-zinc-300">2º</span>
                        {secondPlace && (
                          <span className="font-mono text-[10px] text-zinc-400">
                            {Math.min(100, Math.round((secondPlace.progress / TOTAL_LAPS) * 100))}%
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 1st Place */}
                    <div className="flex flex-col items-center">
                      {firstPlace && (
                        <>
                          <Crown className="mb-1 h-5 w-5 text-[#FACC15]" />
                          <span
                            className="mb-1 h-2.5 w-12 rounded-full"
                            style={{ backgroundColor: firstPlace.hexColor }}
                          />
                          <div className="max-w-full truncate text-sm font-black text-[#FACC15] sm:text-base">
                            {firstPlace.username}
                          </div>
                          <div className="text-[10px] text-zinc-300">{firstPlace.teamName}</div>
                        </>
                      )}
                      <div className="mt-2 flex h-28 w-full flex-col items-center justify-center rounded-t-xl border-2 border-[#FACC15]/70 bg-gradient-to-b from-[#FACC15]/25 to-zinc-900">
                        <span className="font-mono text-2xl font-black text-[#FACC15]">1º</span>
                        {firstPlace?.finishTimeMs ? (
                          <span className="font-mono text-[11px] font-bold text-white">
                            {formatRaceTime(firstPlace.finishTimeMs)}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] font-bold text-[#FACC15]">
                            CAMPEÃO
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 3rd Place */}
                    <div className="flex flex-col items-center">
                      {thirdPlace ? (
                        <>
                          <span
                            className="mb-1 h-2.5 w-10 rounded-full"
                            style={{ backgroundColor: thirdPlace.hexColor }}
                          />
                          <div className="max-w-full truncate text-xs font-bold text-white sm:text-sm">
                            {thirdPlace.username}
                          </div>
                          <div className="text-[10px] text-zinc-400">{thirdPlace.teamName}</div>
                        </>
                      ) : (
                        <div className="text-xs text-zinc-600">—</div>
                      )}
                      <div className="mt-2 flex h-16 w-full flex-col items-center justify-center rounded-t-xl border border-amber-700/50 bg-zinc-900/90">
                        <span className="font-mono text-lg font-black text-amber-500">3º</span>
                        {thirdPlace && (
                          <span className="font-mono text-[10px] text-zinc-400">
                            {Math.min(100, Math.round((thirdPlace.progress / TOTAL_LAPS) * 100))}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Remaining Drivers P4..P8 */}
                  {resolvedStandings.length > 3 && (
                    <div className="mt-4 divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-950 text-left">
                      {resolvedStandings.slice(3).map((entry, i) => (
                        <div
                          key={entry.userId}
                          className="flex items-center justify-between px-3.5 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="w-6 font-mono font-black text-zinc-400">
                              {i + 4}º
                            </span>
                            <span
                              className="h-3 w-3 rounded-full"
                              style={{ backgroundColor: entry.hexColor }}
                            />
                            <span className="font-bold text-white">{entry.username}</span>
                            <span className="hidden text-[11px] text-zinc-500 sm:inline">
                              · {entry.teamName}
                            </span>
                          </div>
                          <span className="font-mono text-zinc-400">
                            {Math.min(100, Math.round((entry.progress / TOTAL_LAPS) * 100))}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              <div className="mt-6 flex flex-wrap gap-2.5">
                {soloActive && (
                  <button
                    type="button"
                    onClick={handleStartSolo}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] py-3 text-sm font-black text-black hover:bg-[#EAB308]"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Correr Novamente
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleLeaveRoom()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] py-3 text-sm font-black text-black hover:bg-[#EAB308]"
                >
                  <Flag className="h-4 w-4" />
                  Voltar ao Lobby F1
                </button>
              </div>
            </div>
          </div>
        )}

        <UndergroundDriftControls
          mode="f1"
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
  // VIEW B: ACTIVE WAITING ROOM (8-COLOR TEAM PICKER + GLOBAL PRIZE + READY)
  // ============================================================================
  if (activeRoom && activeRoom.status === 'waiting') {
    const me = roomPlayers.find((p) => p.user_id === user?.id) || null;
    const myColorId = me ? getF1TeamById(me.color).id : null;
    const readyCount = roomPlayers.filter((p) => p.is_ready).length;
    const maxPlayers = clampF1CarCount(activeRoom.max_players || F1_MAX_PLAYERS);
    const roomActiveTeams = getActiveF1Teams(maxPlayers);
    const roomDualEntry = formatF1DualCurrency(
      activeRoom.bet_amount,
      activeRoom.bet_currency,
      activeRoom.exchange_rate,
    );
    const fullGridPot = computeF1PrizeBreakdown(
      activeRoom.bet_amount,
      activeRoom.bet_currency,
      maxPlayers,
      activeRoom.exchange_rate,
    );

    return (
      <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void handleLeaveRoom()}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 hover:bg-zinc-900"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Sair &amp; Estornar</span>
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl font-black tracking-wide text-white uppercase sm:text-2xl">
                  {activeRoom.name}
                </h1>
                <span className="rounded-md border border-[#FACC15]/40 bg-[#FACC15]/15 px-2 py-0.5 font-mono text-xs font-black text-[#FACC15]">
                  {roomPlayers.length}/{maxPlayers} CARROS · {maxPlayers}x
                </span>
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Entrada Global:{' '}
                <strong className="font-mono text-white">{roomDualEntry.combined}</strong> · Prêmio
                1º Lugar ({maxPlayers}P · {maxPlayers}x):{' '}
                <strong className="font-mono text-emerald-400">
                  {formatF1Brl(fullGridPot.winnerPrizeBrl)} /{' '}
                  {formatF1Usd(fullGridPot.winnerPrizeUsd)}
                </strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleToggleReady()}
            disabled={!me}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-black uppercase transition-all ${
              me?.is_ready
                ? 'border border-emerald-400/60 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                : 'bg-[#FACC15] text-black shadow-[0_0_24px_rgba(250,204,21,0.3)] hover:bg-[#EAB308]'
            }`}
          >
            <CheckCircle2 className="h-5 w-5" />
            <span>{me?.is_ready ? 'Pronto! (Cancelar)' : 'Estou Pronto'}</span>
          </button>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Active Cars / Team Picker (exact maxPlayers cars) */}
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-black tracking-wider text-white uppercase">
                1. Escolha seu Carro / Equipe ({maxPlayers} Carros Ativos)
              </h2>
              <span className="text-xs text-zinc-400">Cores exclusivas por sala</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {roomActiveTeams.map((team) => {
                const owner = roomPlayers.find((p) => getF1TeamById(p.color).id === team.id);
                const isMine = myColorId === team.id;
                const isTakenByOther = Boolean(owner && owner.user_id !== user?.id);

                return (
                  <button
                    key={team.id}
                    type="button"
                    disabled={isTakenByOther}
                    onClick={() => void handleSelectColor(team.id)}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-all ${
                      isMine
                        ? 'border-[#FACC15] bg-[#FACC15]/10 shadow-[0_0_20px_rgba(250,204,21,0.18)]'
                        : isTakenByOther
                          ? 'cursor-not-allowed border-zinc-800/80 bg-zinc-950/60 opacity-55'
                          : 'border-zinc-800 bg-zinc-950 hover:border-zinc-600'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/15 font-mono text-xs font-black text-white shadow-inner"
                        style={{
                          background: `linear-gradient(135deg, ${team.hex} 0%, ${team.hex}cc 65%, ${team.accentHex} 100%)`,
                        }}
                      >
                        {team.shortCode}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-black text-white">{team.name}</div>
                        <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                          {isMine
                            ? 'Sua equipe selecionada'
                            : isTakenByOther
                              ? `Ocupada por ${owner?.username}`
                              : 'Disponível'}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isMine ? (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FACC15] text-black">
                          <Check className="h-4 w-4" />
                        </span>
                      ) : isTakenByOther ? (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-800 text-zinc-400">
                          <Lock className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <span
                          className="block h-4 w-4 rounded-full border border-white/25"
                          style={{ backgroundColor: team.hex }}
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Live Grid of Players (1..8) */}
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-black tracking-wider text-white uppercase">
                2. Grid de Largada ({roomPlayers.length}/{maxPlayers})
              </h2>
              <span className="font-mono text-xs font-bold text-emerald-400">
                {readyCount}/{roomPlayers.length} Prontos
              </span>
            </div>

            <div className="space-y-2">
              {Array.from({ length: maxPlayers }).map((_, slotIdx) => {
                const player = roomPlayers[slotIdx];
                if (!player) {
                  return (
                    <div
                      key={`empty-${slotIdx}`}
                      className="flex items-center justify-between rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-3.5 py-2.5 text-xs text-zinc-500"
                    >
                      <span className="font-mono font-bold text-zinc-600">P{slotIdx + 1}</span>
                      <span>Vaga aberta no grid...</span>
                    </div>
                  );
                }

                const team = getF1TeamById(player.color);
                const isMe = player.user_id === user?.id;

                return (
                  <div
                    key={player.user_id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
                      isMe
                        ? 'border-[#FACC15]/50 bg-[#FACC15]/10'
                        : 'border-zinc-800 bg-zinc-950'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="w-6 font-mono text-xs font-black text-zinc-400">
                        P{slotIdx + 1}
                      </span>
                      <span
                        className="h-4 w-4 shrink-0 rounded-full border border-white/25"
                        style={{ backgroundColor: team.hex }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-white">
                          {player.username}{' '}
                          {isMe && <span className="text-[#FACC15]">(Você)</span>}
                        </div>
                        <div className="truncate text-[10px] text-zinc-400">{team.name}</div>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-md px-2 py-1 font-mono text-[10px] font-black uppercase ${
                        player.is_ready
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {player.is_ready ? 'PRONTO' : 'AGUARDANDO'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-[11px] leading-relaxed text-zinc-400">
              Prêmio acumulado convertido automaticamente para a moeda da conta do vencedor (1º lugar). Sair antes da largada estorna sua entrada automaticamente.
            </div>
          </div>
        </div>
      </section>
    );
  }

  // ============================================================================
  // VIEW C: F1 GLOBAL MULTIPLAYER LOBBY (OPEN ROOMS + DUAL-CURRENCY CREATION)
  // ============================================================================
  const quickBets = createCurrency === 'USD' ? F1_QUICK_BETS_USD : F1_QUICK_BETS_BRL;

  return (
    <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 hover:bg-zinc-900"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{t('game.back')}</span>
          </button>
          <div>
            <h1 className="font-display text-2xl font-black tracking-wide text-white uppercase sm:text-3xl">
              {t('games.f1.title').replace(/^\d+\.\s*/, '')}{' '}
              <span className="text-[#FACC15]">{selectedCarCount}P</span>
            </h1>
            <p className="text-xs text-zinc-400">{t('games.f1.desc')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-[11px] font-semibold text-zinc-300">
            <Globe className="h-3.5 w-3.5 text-[#FACC15]" />
            <span>
              1 USD ={' '}
              <strong className="font-mono text-white">
                R$ {liveBrlPerUsd.toFixed(2).replace('.', ',')}
              </strong>
            </span>
          </div>

          <button
            type="button"
            onClick={handleStartSolo}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-red-500/50 bg-red-600/20 px-4 py-2 text-xs font-black text-red-200 uppercase transition-colors hover:bg-red-600/30"
          >
            <Play className="h-4 w-4" />
            <span>Treino IA ({selectedCarCount} Carros)</span>
          </button>
        </div>
      </div>

      {/* Dynamic Car Count Selector (2..8 cars) — applies to BOTH Betting Mode and Solo AI Training */}
      <div className="mb-6 rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black tracking-wider text-white uppercase">
              Quantidade de Carros no Grid (Modo Aposta &amp; Treino IA)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Escolha entre 2 e 8 carros. A pista ajusta o grid automaticamente, o multiplicador acompanha o número de carros ({selectedCarCount}x) e no treino você corre contra {selectedCarCount - 1} {selectedCarCount - 1 === 1 ? 'IA' : 'IAs'}.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg border border-[#FACC15]/40 bg-[#FACC15]/15 px-3 py-1 font-mono text-xs font-black text-[#FACC15]">
              {selectedCarCount} CARROS · {selectedCarCount}x
            </span>
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-7 gap-2">
          {F1_CAR_COUNT_OPTIONS.map((count) => {
            const active = selectedCarCount === count;
            return (
              <button
                key={count}
                type="button"
                onClick={() => handleSelectCarCount(count)}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 font-mono transition-all ${
                  active
                    ? 'border-[#FACC15] bg-[#FACC15] text-black shadow-[0_0_20px_rgba(250,204,21,0.28)]'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-zinc-600 hover:text-white'
                }`}
              >
                <span className="text-base font-black leading-none">{count}</span>
                <span
                  className={`mt-1 text-[10px] font-black leading-none ${
                    active ? 'text-black/80' : 'text-[#FACC15]'
                  }`}
                >
                  {count}x
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Cars Selector (displays ONLY the active cars for the selected grid size) */}
        <div className="mt-4 border-t border-zinc-800/80 pt-3.5">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-zinc-300 uppercase">
              Carros Ativos nesta Corrida ({activeLobbyTeams.length} de {selectedCarCount}) — Clique para escolher seu carro
            </span>
            <span className="font-mono text-[11px] text-zinc-400">
              Treino IA: 1 Jogador + {selectedCarCount - 1} IA
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {activeLobbyTeams.map((team, idx) => {
              const isSelected = selectedTeamId === team.id;
              return (
                <button
                  key={team.id}
                  type="button"
                  onClick={() => setSelectedTeamId(team.id)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all ${
                    isSelected
                      ? 'border-[#FACC15] bg-[#FACC15]/12 shadow-[0_0_16px_rgba(250,204,21,0.18)]'
                      : 'border-zinc-800 bg-zinc-950 hover:border-zinc-600'
                  }`}
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 font-mono text-[10px] font-black text-white"
                    style={{
                      background: `linear-gradient(135deg, ${team.hex} 0%, ${team.hex}cc 65%, ${team.accentHex} 100%)`,
                    }}
                  >
                    {team.shortCode}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-black text-white">{team.name}</div>
                    <div className="font-mono text-[10px] text-zinc-400">
                      {isSelected ? 'Seu carro (P1)' : `Grid P${idx + 1}`}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-xs font-semibold text-red-200">
          <span>{error}</span>
          {showWalletCta && (
            <button
              type="button"
              onClick={onOpenWallet}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-black text-black hover:bg-[#EAB308]"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>{t('wallet.rechargeNow')}</span>
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Create New Dynamic 2..8-Car Global Betting Room */}
        <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-black text-white uppercase">
              {t('game.createRoomTitle', { game: t('games.f1.short') })}
            </h2>
            <span className="rounded-md bg-[#FACC15]/15 px-2 py-0.5 font-mono text-[11px] font-black text-[#FACC15]">
              {selectedCarCount}P · {selectedCarCount}x
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Configure em Real (mín. {formatF1Brl(F1_MIN_BET_BRL)}) ou Dólar (mín.{' '}
            {formatF1Usd(F1_MIN_BET_USD)}). Pilotos de qualquer país entram com conversão automática.
          </p>

          <form onSubmit={(e) => void handleCreateRoom(e)} className="mt-4 space-y-4">
            {/* Base Currency Selector */}
            <div>
              <span className="block text-xs font-semibold text-zinc-300">
                Moeda Base da Sala
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleSwitchCreateCurrency('BRL')}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-xs font-black transition-colors ${
                    createCurrency === 'BRL'
                      ? 'border-[#FACC15] bg-[#FACC15] text-black'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <span>Real (R$) · Mín. R$ 2</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchCreateCurrency('USD')}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-xs font-black transition-colors ${
                    createCurrency === 'USD'
                      ? 'border-[#FACC15] bg-[#FACC15] text-black'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <span>Dólar ($) · Mín. $ 5</span>
                </button>
              </div>
            </div>

            {/* Quick Stake Buttons + Custom Input */}
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="f1-bet-amount" className="text-xs font-semibold text-zinc-300">
                  Valor de Entrada ({createCurrency === 'USD' ? 'Mín. $ 5.00' : 'Mín. R$ 2,00'})
                </label>
                <span className="font-mono text-[11px] font-bold text-[#FACC15]">
                  {createDualPreview.combined}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                {quickBets.map((val) => {
                  const selected = Math.abs(parsedCreateAmount - val) < 0.005;
                  return (
                    <button
                      key={`${createCurrency}-${val}`}
                      type="button"
                      onClick={() => {
                        setCreateBetInput(
                          createCurrency === 'USD'
                            ? val.toFixed(2)
                            : val.toFixed(2).replace('.', ','),
                        );
                        setError(null);
                        setShowWalletCta(false);
                      }}
                      className={`font-mono min-h-[34px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                        selected
                          ? 'border-[#FACC15] bg-[#FACC15]/20 text-[#FACC15]'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-zinc-600'
                      }`}
                    >
                      {createCurrency === 'USD' ? `$ ${val}` : `R$ ${val}`}
                    </button>
                  );
                })}
              </div>

              <div className="relative mt-2">
                <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-mono text-sm font-black text-[#FACC15]">
                  {createCurrency === 'USD' ? '$' : 'R$'}
                </span>
                <input
                  id="f1-bet-amount"
                  type="text"
                  inputMode="decimal"
                  value={createBetInput}
                  onChange={(e) => {
                    setCreateBetInput(e.target.value);
                    setError(null);
                    setShowWalletCta(false);
                  }}
                  placeholder={createCurrency === 'USD' ? '5.00' : '2,00'}
                  className={`font-mono w-full rounded-xl border bg-zinc-950 py-2.5 pr-4 pl-11 text-base font-black text-white focus:outline-none ${
                    !createValidation.valid
                      ? 'border-red-500/70 focus:border-red-400'
                      : 'border-zinc-800 focus:border-[#FACC15]'
                  }`}
                />
              </div>
              {!createValidation.valid && (
                <p className="mt-1 text-[11px] font-medium text-red-400">
                  {createValidation.error}
                </p>
              )}
            </div>

            {/* Dual-Currency Conversion & Prize Summary */}
            <div className="space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Entrada (duas moedas):</span>
                <span className="font-mono font-black text-white">
                  {createDualPreview.combined}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Desconto na sua conta ({accountCurrency}):</span>
                <span className="font-mono font-bold text-[#FACC15]">
                  {formatF1Currency(createAccountDebitPreview, accountCurrency)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Multiplicador do grid ({selectedCarCount} carros):</span>
                <span className="font-mono font-black text-[#FACC15]">{selectedCarCount}x</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-1.5">
                <span className="text-zinc-400">
                  Prêmio 1º lugar (grid {selectedCarCount}/{selectedCarCount}):
                </span>
                <span className="font-mono font-black text-emerald-400">
                  {formatF1Brl(createFullGridPrizePreview.winnerPrizeBrl)} /{' '}
                  {formatF1Usd(createFullGridPrizePreview.winnerPrizeUsd)}
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="f1-room-name" className="block text-xs font-semibold text-zinc-300">
                Nome do Grande Prêmio (opcional)
              </label>
              <input
                id="f1-room-name"
                type="text"
                maxLength={40}
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="Ex: GP Global Interlagos"
                className="mt-1.5 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm font-semibold text-white placeholder:text-zinc-600 focus:border-[#FACC15] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busyAction || !createValidation.valid}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-4 py-3 text-sm font-black text-black uppercase transition-colors hover:bg-[#EAB308] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              <span>
                {busyAction
                  ? t('game.creatingRoom')
                  : t('game.createOnlineRoom', { stake: createDualPreview.primary })}
              </span>
            </button>
          </form>
        </div>

        {/* Open Rooms List (Realtime + Dual Currency Display) */}
        <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#FACC15]" />
              <h2 className="text-base font-black text-white uppercase">
                {t('rooms.waitingTables', { count: openRooms.length })}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {user && (
                <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] font-bold text-zinc-300">
                  {t('wallet.balanceShort')}:{' '}
                  <strong className="text-[#FACC15]">
                    {formatF1Currency(myBalanceInAccountCurrency, accountCurrency)}
                  </strong>
                </span>
              )}
              <button
                type="button"
                onClick={() => void refreshOpenRooms(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-bold text-zinc-300 hover:border-zinc-700 hover:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                <span>{t('rooms.refresh')}</span>
              </button>
            </div>
          </div>

          {loadingRooms ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 py-10 text-center text-xs text-zinc-400">
              {t('game.connecting')}
            </div>
          ) : openRooms.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 px-4 py-10 text-center">
              <Flag className="mx-auto h-8 w-8 text-zinc-600" />
              <p className="mt-2 text-sm font-bold text-zinc-300">
                {t('rooms.emptyTitle')}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                {t('rooms.emptyDesc')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {openRooms.map((r) => {
                const count = r.player_count ?? 0;
                const max = r.max_players || F1_MAX_PLAYERS;
                const isFull = count >= max;
                const pct = Math.min(100, Math.round((count / max) * 100));
                const roomRate = sanitizeF1Rate(r.exchange_rate || liveBrlPerUsd);
                const dualEntry = formatF1DualCurrency(r.bet_amount, r.bet_currency, roomRate);
                const myDebit = convertF1Amount(
                  r.bet_amount,
                  r.bet_currency,
                  accountCurrency,
                  roomRate,
                );
                const fullPrize = computeF1PrizeBreakdown(
                  r.bet_amount,
                  r.bet_currency,
                  max,
                  roomRate,
                );
                const isCrossCurrency = r.bet_currency !== accountCurrency;

                return (
                  <div
                    key={r.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-black text-white">{r.name}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-black ${
                            isFull
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {count}/{max} carros · {max}x
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-[#FACC15]">
                          <Coins className="h-3.5 w-3.5" />
                          Entrada: {dualEntry.combined}
                        </span>
                        <span className="font-mono text-[11px] text-emerald-400">
                          Prêmio {max}P ({max}x): {formatF1Brl(fullPrize.winnerPrizeBrl)} /{' '}
                          {formatF1Usd(fullPrize.winnerPrizeUsd)}
                        </span>
                      </div>

                      {isCrossCurrency && (
                        <div className="text-[11px] text-sky-300">
                          Pagamento cruzado automático: desconta{' '}
                          <strong className="font-mono">
                            {formatF1Currency(myDebit, accountCurrency)}
                          </strong>{' '}
                          do seu saldo em {accountCurrency}.
                        </div>
                      )}

                      <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#FACC15] to-red-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyAction || isFull}
                      onClick={() => void handleJoinRoom(r)}
                      className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] px-5 py-2 text-xs font-black text-black uppercase transition-colors hover:bg-[#EAB308] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>
                        {isFull
                          ? 'Lotada'
                          : `Entrar (${formatF1Currency(myDebit, accountCurrency)})`}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
