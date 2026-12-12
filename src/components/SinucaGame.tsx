import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Clock,
  Copy,
  Crosshair,
  Flag,
  Hand,
  HelpCircle,
  Loader2,
  RefreshCw,
  RotateCw,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import type { CurrencyCode, User } from '../types';
import {
  formatDualGlobalCents,
  getGlobalMinStakeCents,
  getGlobalStakePresets,
  sanitizeGlobalRate,
} from '../lib/globalBetting';
import { useI18n } from '../lib/i18n';
import { notifyRegisteredPlayersRoomCreated } from '../lib/inviteEmail';
import { entrarNaPartida } from '../lib/matchEntry';
import { sinucaAudio } from '../lib/sinucaAudio';
import {
  BALL_COLORS,
  BALL_R,
  HEAD_STRING_X,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  PHYSICS_DT,
  SINUCA_MAX_TIMEOUTS,
  SINUCA_TURN_SECONDS,
  TABLE_H,
  TABLE_POCKETS,
  TABLE_W,
  type AimGuideResult,
  type PhysicsStepAudioEvent,
  type PoolBall,
  type SinucaGameState,
  type SinucaGroup,
  type SinucaShotInput,
  type SinucaSide,
  type StepTracker,
  applySinucaTurnTimeout,
  cloneBalls,
  computeAiPoolShot,
  computeAimGuide,
  createInitialSinucaState,
  getOppositeSide,
  getRemainingBallsForSide,
  isPlayerOnEightBall,
  isStripeBall,
  isValidCuePlacement,
  launchCueBall,
  simulateFullSinucaShot,
  stepPoolPhysics,
} from '../lib/sinucaEngine';
import {
  SINUCA_HOUSE_FEE_RATE,
  type SinucaAimBroadcastPayload,
  type SinucaMatchRow,
  type SinucaRealtimeHandle,
  type SinucaShotBroadcastPayload,
  cancelWaitingSinucaMatch,
  commitSinucaMatchState,
  createSinucaMatch,
  fetchOpenSinucaMatches,
  fetchSinucaMatchByIdOrCode,
  finishSinucaMatchStatus,
  joinSinucaMatch,
  payoutSinucaMatchWinner,
  refundSinucaStakeRpc,
  subscribeToOpenSinucaMatches,
  subscribeToSinucaMatch,
} from '../lib/sinucaSupabase';

export interface SinucaGameProps {
  user: User | null;
  token: string | null;
  currency: CurrencyCode;
  exchangeRate: number;
  usdRates?: Partial<Record<CurrencyCode, number>> | null;
  onBack: () => void;
  onRequireLogin: () => void;
  onRequireRules: () => void;
  onOpenWallet: () => void;
  onBalanceChanged: (newBalanceCents: number) => void;
  onRefreshUser: () => void;
  onRecordMatchHistory?: (record: {
    adversario: string;
    resultado: 'vitoria' | 'derrota' | 'empate';
    premioCents: number;
    gameName: string;
  }) => void;
  autoJoinCode?: string | null;
  autoCreateStakeCents?: number | null;
  onConsumedRoomAction?: () => void;
}

const RAIL = 38;
const CANVAS_W_LANDSCAPE = TABLE_W + RAIL * 2;
const CANVAS_H_LANDSCAPE = TABLE_H + RAIL * 2;
const CANVAS_W_PORTRAIT = TABLE_H + RAIL * 2;
const CANVAS_H_PORTRAIT = TABLE_W + RAIL * 2;

const COUNTRY_FLAG_MAP: Record<string, string> = {
  BR: '🇧🇷',
  US: '🇺🇸',
  PT: '🇵🇹',
  ES: '🇪🇸',
  FR: '🇫🇷',
  DE: '🇩🇪',
  IT: '🇮🇹',
  GB: '🇬🇧',
  MX: '🇲🇽',
  AR: '🇦🇷',
  CO: '🇨🇴',
  CL: '🇨🇱',
  PE: '🇵🇪',
  CA: '🇨🇦',
  AU: '🇦🇺',
  JP: '🇯🇵',
  TR: '🇹🇷',
};

function flagForCountry(code?: string | null): string {
  const clean = (code || '').trim().toUpperCase();
  return COUNTRY_FLAG_MAP[clean] || '🌍';
}

function tableToCanvas(
  tx: number,
  ty: number,
  portrait: boolean,
): { x: number; y: number } {
  if (!portrait) {
    return { x: RAIL + tx, y: RAIL + ty };
  }
  // 90° counter-clockwise so head string (cue ball) is at bottom and triangle rack is at top
  return { x: RAIL + ty, y: RAIL + (TABLE_W - tx) };
}

function canvasToTable(
  cx: number,
  cy: number,
  portrait: boolean,
): { x: number; y: number } {
  if (!portrait) {
    return { x: cx - RAIL, y: cy - RAIL };
  }
  return { x: TABLE_W - (cy - RAIL), y: cx - RAIL };
}

/** Miniature realistic pool ball badge for top HUD and pocketed ball tray */
const MiniPoolBall: React.FC<{ id: number; dim?: boolean; size?: 'sm' | 'md' }> = ({
  id,
  dim = false,
  size = 'sm',
}) => {
  const color = BALL_COLORS[id] || '#FACC15';
  const stripe = isStripeBall(id);
  const dimClass = dim ? 'opacity-25 grayscale' : 'opacity-100';
  const pxClass = size === 'md' ? 'h-6 w-6 text-[10px]' : 'h-4.5 w-4.5 sm:h-5 sm:w-5 text-[9px]';

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-black/50 font-black shadow-sm transition-opacity ${pxClass} ${dimClass}`}
      style={{
        background: stripe
          ? `linear-gradient(180deg, #F8FAFC 0%, #F8FAFC 22%, ${color} 22%, ${color} 78%, #F8FAFC 78%, #F8FAFC 100%)`
          : `radial-gradient(circle at 32% 28%, #ffffff55 0%, ${color} 45%, #00000099 115%)`,
      }}
    >
      <span className="flex h-[58%] w-[58%] items-center justify-center rounded-full bg-white/95 leading-none text-zinc-950 shadow-inner">
        {id}
      </span>
    </span>
  );
};

interface ActiveShotAnim {
  shotId: string;
  balls: PoolBall[];
  tracker: StepTracker;
  finalState: SinucaGameState;
  finalMatch?: SinucaMatchRow | null;
  startedAt: number;
  strikeProgress: number; // 0..1 brief cue strike animation before balls launch
  angle: number;
  power: number;
  launched: boolean;
  accumulator: number;
  lastFrameAt: number;
}

export const SinucaGame: React.FC<SinucaGameProps> = ({
  user,
  token,
  currency,
  exchangeRate,
  usdRates,
  onBack,
  onRequireLogin,
  onRequireRules,
  onOpenWallet,
  onBalanceChanged,
  onRefreshUser,
  onRecordMatchHistory,
  autoJoinCode,
  autoCreateStakeCents,
  onConsumedRoomAction,
}) => {
  const { t } = useI18n();
  const safeRate = sanitizeGlobalRate(exchangeRate);

  // Stake selection (R$ 2,00 BRL or US$ 5.00 converted)
  const stakePresets = useMemo(
    () => getGlobalStakePresets(currency, safeRate, usdRates),
    [currency, safeRate, usdRates],
  );
  const minStakeInfo = useMemo(
    () => getGlobalMinStakeCents(currency, safeRate, usdRates),
    [currency, safeRate, usdRates],
  );
  const [selectedStakeBrlCents, setSelectedStakeBrlCents] = useState<number>(
    () => stakePresets[0]?.canonicalBrlCents ?? minStakeInfo.canonicalBrlMinCents,
  );

  useEffect(() => {
    setSelectedStakeBrlCents((prev) => {
      const stillValid = stakePresets.some((p) => p.canonicalBrlCents === prev);
      return stillValid ? prev : (stakePresets[0]?.canonicalBrlCents ?? minStakeInfo.canonicalBrlMinCents);
    });
  }, [stakePresets, minStakeInfo.canonicalBrlMinCents]);

  // Lobby & active match state
  const [openMatches, setOpenMatches] = useState<SinucaMatchRow[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [muted, setMuted] = useState(false);

  // Responsive table orientation: vertical on mobile (<840px), horizontal on desktop
  const [isPortrait, setIsPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 840 : false,
  );
  const userToggledOrientationRef = useRef(false);

  useEffect(() => {
    const onResize = () => {
      if (!userToggledOrientationRef.current) {
        setIsPortrait(window.innerWidth < 840);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Online match vs Practice Bot
  const [activeMatch, setActiveMatch] = useState<SinucaMatchRow | null>(null);
  const [aiState, setAiState] = useState<SinucaGameState | null>(null);
  const [aiTurnStartedAt, setAiTurnStartedAt] = useState<number>(Date.now());
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(SINUCA_TURN_SECONDS);
  const [payoutBanner, setPayoutBanner] = useState<string | null>(null);
  const [isAnimatingShot, setIsAnimatingShot] = useState(false);

  // Aiming, cue power bar, and Ball-in-Hand interaction state
  const [aimAngle, setAimAngle] = useState<number>(0);
  const [powerRatio, setPowerRatio] = useState<number>(0);
  const [isChargingPower, setIsChargingPower] = useState(false);
  const [placingCueMode, setPlacingCueMode] = useState(false);

  // Refs for 60fps Canvas loop & realtime synchronization
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const powerTrackRef = useRef<HTMLDivElement | null>(null);
  const powerStartYRef = useRef<number>(0);
  const aimAngleRef = useRef<number>(0);
  const powerRatioRef = useRef<number>(0);
  const isChargingRef = useRef<boolean>(false);
  const isDraggingAimRef = useRef<boolean>(false);
  const isDraggingCueBallRef = useRef<boolean>(false);
  const lastAimDragPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastAimBroadcastAtRef = useRef<number>(0);
  const remoteAimRef = useRef<SinucaAimBroadcastPayload | null>(null);
  const activeShotAnimRef = useRef<ActiveShotAnim | null>(null);
  const processedShotIdsRef = useRef<Set<string>>(new Set());
  const realtimeRef = useRef<SinucaRealtimeHandle | null>(null);
  const settledMatchIdsRef = useRef<Set<string>>(new Set());
  const lastEventSeqRef = useRef<number>(0);
  const lastTimeoutKeyRef = useRef<string>('');
  const pendingConsumedRef = useRef<string>('');

  const isAiMatch = aiState !== null && !activeMatch;
  const gameState: SinucaGameState | null = isAiMatch
    ? aiState
    : activeMatch?.board_state.state ?? null;

  const gameStateRef = useRef<SinucaGameState | null>(null);
  gameStateRef.current = gameState;

  const activeMatchRef = useRef<SinucaMatchRow | null>(null);
  activeMatchRef.current = activeMatch;

  const mySide: SinucaSide = useMemo(() => {
    if (isAiMatch) return 'p1';
    if (!activeMatch || !user) return 'p1';
    return activeMatch.player2_id === user.id ? 'p2' : 'p1';
  }, [activeMatch, isAiMatch, user]);

  const mySideRef = useRef<SinucaSide>('p1');
  mySideRef.current = mySide;

  const isMatchPlaying = isAiMatch
    ? !aiState?.winner
    : activeMatch?.status === 'playing' && !gameState?.winner;

  const isMyTurn = Boolean(isMatchPlaying && gameState && gameState.currentTurn === mySide);
  const isMyTurnRef = useRef<boolean>(false);
  isMyTurnRef.current = isMyTurn;

  const canInteract = isMyTurn && !isAnimatingShot;
  const canInteractRef = useRef<boolean>(false);
  canInteractRef.current = canInteract;

  // Keep refs synced with state
  aimAngleRef.current = aimAngle;
  powerRatioRef.current = powerRatio;
  isChargingRef.current = isChargingPower;

  // Sync mute
  useEffect(() => {
    sinucaAudio.setMuted(muted);
  }, [muted]);

  // Auto-enable Ball-in-Hand placement helper when it becomes my turn with ballInHand
  useEffect(() => {
    if (isMyTurn && gameState?.ballInHand && !isAnimatingShot) {
      setPlacingCueMode(true);
    } else if (!gameState?.ballInHand || !isMyTurn) {
      setPlacingCueMode(false);
    }
  }, [isMyTurn, gameState?.ballInHand, isAnimatingShot]);

  // Smart default aim angle toward closest legal ball whenever a new turn starts
  useEffect(() => {
    if (!isMyTurn || !gameState || isAnimatingShot) return;
    const cue = gameState.balls.find((b) => b.id === 0 && !b.pocketed);
    if (!cue) return;
    if (gameState.isBreakShot) {
      setAimAngle(0);
      return;
    }
    const remainingIds = getRemainingBallsForSide(gameState, mySide);
    const targetPool =
      remainingIds.length > 0
        ? gameState.balls.filter((b) => !b.pocketed && remainingIds.includes(b.id))
        : isPlayerOnEightBall(gameState, mySide)
          ? gameState.balls.filter((b) => !b.pocketed && b.id === 8)
          : gameState.balls.filter((b) => !b.pocketed && b.id !== 0 && b.id !== 8);

    if (targetPool.length > 0) {
      let closest = targetPool[0];
      let minDist = Infinity;
      for (const b of targetPool) {
        const d = Math.hypot(b.x - cue.x, b.y - cue.y);
        if (d < minDist) {
          minDist = d;
          closest = b;
        }
      }
      setAimAngle(Math.atan2(closest.y - cue.y, closest.x - cue.x));
    }
  }, [isMyTurn, gameState?.shotCount, gameState?.currentTurn, isAnimatingShot, mySide]);

  // Load & subscribe to open Sinuca rooms when in lobby
  const refreshOpenMatches = useCallback(async () => {
    setLoadingRooms(true);
    const { matches } = await fetchOpenSinucaMatches();
    setOpenMatches(matches);
    setLoadingRooms(false);
  }, []);

  useEffect(() => {
    if (activeMatch || isAiMatch) return;
    void refreshOpenMatches();
    const unsub = subscribeToOpenSinucaMatches(() => {
      void refreshOpenMatches();
    });
    const poll = window.setInterval(() => {
      void refreshOpenMatches();
    }, 10000);
    return () => {
      unsub();
      window.clearInterval(poll);
    };
  }, [activeMatch, isAiMatch, refreshOpenMatches]);

  // Launch synchronized shot animation (local or remote broadcast)
  const startShotAnimation = useCallback(
    (params: {
      shotId: string;
      startBalls: PoolBall[];
      angle: number;
      power: number;
      cueX?: number;
      cueY?: number;
      finalState: SinucaGameState;
      finalMatch?: SinucaMatchRow | null;
    }) => {
      if (processedShotIdsRef.current.has(params.shotId)) return;
      processedShotIdsRef.current.add(params.shotId);

      const preparedBalls = cloneBalls(params.startBalls);
      const cue = preparedBalls.find((b) => b.id === 0);
      if (cue && typeof params.cueX === 'number' && typeof params.cueY === 'number') {
        cue.x = params.cueX;
        cue.y = params.cueY;
        cue.pocketed = false;
      }

      remoteAimRef.current = null;
      setIsAnimatingShot(true);
      setPowerRatio(0);
      setIsChargingPower(false);

      activeShotAnimRef.current = {
        shotId: params.shotId,
        balls: preparedBalls,
        tracker: { firstHitBallId: null, pocketedThisShot: [] },
        finalState: params.finalState,
        finalMatch: params.finalMatch ?? null,
        startedAt: performance.now(),
        strikeProgress: 0,
        angle: params.angle,
        power: params.power,
        launched: false,
        accumulator: 0,
        lastFrameAt: performance.now(),
      };
    },
    [],
  );

  // Subscribe to active online match via Supabase Realtime (postgres_changes + broadcast)
  useEffect(() => {
    if (!activeMatch?.id) return;
    const matchId = activeMatch.id;

    const handle = subscribeToSinucaMatch(matchId, {
      onMatchUpdate: (incoming) => {
        setActiveMatch((prev) => {
          if (!prev) return incoming;
          // If we're mid-animation for the exact same shotCount, hold the state update until animation lands
          if (
            activeShotAnimRef.current &&
            incoming.board_state.state.shotCount <= activeShotAnimRef.current.finalState.shotCount &&
            incoming.status !== 'cancelled'
          ) {
            activeShotAnimRef.current.finalMatch = incoming;
            return prev;
          }
          if (
            incoming.status === prev.status &&
            incoming.board_state.state.shotCount < prev.board_state.state.shotCount
          ) {
            return prev;
          }
          return incoming;
        });
      },
      onShotBroadcast: (payload: SinucaShotBroadcastPayload) => {
        if (payload.shooterSide === mySideRef.current) return;
        startShotAnimation({
          shotId: payload.shotId,
          startBalls: payload.startBalls,
          angle: payload.angle,
          power: payload.power,
          cueX: payload.cueX,
          cueY: payload.cueY,
          finalState: payload.finalMatch.board_state.state,
          finalMatch: payload.finalMatch,
        });
      },
      onAimBroadcast: (payload: SinucaAimBroadcastPayload) => {
        if (payload.side === mySideRef.current) return;
        remoteAimRef.current = payload;
        // If opponent is positioning cue ball during Ball in Hand, reflect it live
        if (
          typeof payload.cueX === 'number' &&
          typeof payload.cueY === 'number' &&
          !activeShotAnimRef.current
        ) {
          setActiveMatch((prev) => {
            if (!prev || !prev.board_state.state.ballInHand) return prev;
            const nextBalls = cloneBalls(prev.board_state.state.balls);
            const cue = nextBalls.find((b) => b.id === 0);
            if (!cue) return prev;
            cue.x = payload.cueX!;
            cue.y = payload.cueY!;
            return {
              ...prev,
              board_state: {
                ...prev.board_state,
                state: { ...prev.board_state.state, balls: nextBalls },
              },
            };
          });
        }
      },
    });

    realtimeRef.current = handle;

    // Periodic reconciliation while waiting for Player 2
    const syncInterval = window.setInterval(async () => {
      if (activeMatchRef.current?.status !== 'waiting') return;
      const latest = await fetchSinucaMatchByIdOrCode(matchId);
      if (latest && latest.status !== 'waiting') {
        setActiveMatch(latest);
      }
    }, 4000);

    return () => {
      handle.unsubscribe();
      realtimeRef.current = null;
      window.clearInterval(syncInterval);
    };
  }, [activeMatch?.id, startShotAnimation]);

  // Event feedback banners & foul/win audio
  useEffect(() => {
    const ev = gameState?.lastEvent;
    if (!ev || ev.seq === lastEventSeqRef.current) return;
    lastEventSeqRef.current = ev.seq;

    if (ev.type === 'win') {
      sinucaAudio.playVictory();
      return;
    }
    if (ev.type === 'foul_scratch') {
      sinucaAudio.playFoul();
      setStatusBanner(t('sinuca.eventFoulScratch'));
    } else if (ev.type === 'foul_wrong_ball') {
      sinucaAudio.playFoul();
      setStatusBanner(t('sinuca.eventFoulWrongBall'));
    } else if (ev.type === 'foul_no_hit') {
      sinucaAudio.playFoul();
      setStatusBanner(t('sinuca.eventFoulNoHit'));
    } else if (ev.type === 'assigned' && ev.assignedGroup) {
      const groupName =
        ev.assignedGroup === 'solids' ? t('sinuca.solids') : t('sinuca.stripes');
      setStatusBanner(t('sinuca.eventGroupAssigned', { group: groupName }));
    } else if (ev.type === 'pocketed') {
      setStatusBanner(t('sinuca.eventKeepTurn'));
    } else if (ev.type === 'break') {
      setStatusBanner(
        ev.pocketedIds && ev.pocketedIds.length > 0
          ? t('sinuca.eventBreakPocketed')
          : t('sinuca.eventBreakClean'),
      );
    } else if (ev.type === 'timeout') {
      sinucaAudio.playFoul();
      setStatusBanner(t('sinuca.eventTimeout'));
    } else {
      setStatusBanner(null);
    }
  }, [gameState?.lastEvent, t]);

  // Automatic Supabase prize payout (90% net, 10% platform commission) when online match finishes
  useEffect(() => {
    if (!activeMatch || !user || !gameState?.winner) return;
    if (settledMatchIdsRef.current.has(activeMatch.id)) return;

    const winnerSide = gameState.winner;
    const winnerUserId = winnerSide === 'p1' ? activeMatch.player1_id : activeMatch.player2_id;
    const didIWin = winnerUserId === user.id;
    const stakeBrlCents = activeMatch.board_state.meta.stakeBrlCents;
    const netPrizeCents = Math.round(stakeBrlCents * 2 * (1 - SINUCA_HOUSE_FEE_RATE));

    settledMatchIdsRef.current.add(activeMatch.id);

    const opponentName =
      mySide === 'p1'
        ? activeMatch.board_state.meta.player2Name || t('sinuca.opponent')
        : activeMatch.board_state.meta.player1Name || t('sinuca.opponent');

    onRecordMatchHistory?.({
      adversario: opponentName,
      resultado: didIWin ? 'vitoria' : 'derrota',
      premioCents: didIWin ? netPrizeCents : 0,
      gameName: t('games.sinuca.short'),
    });

    if (!didIWin || !user.email) return;

    void (async () => {
      if (activeMatch.status === 'playing' && winnerUserId) {
        await finishSinucaMatchStatus({
          matchId: activeMatch.id,
          winnerId: winnerUserId,
          nextState: gameState,
          meta: activeMatch.board_state.meta,
        });
      }

      const payout = await payoutSinucaMatchWinner({
        matchId: activeMatch.id,
        winnerEmail: user.email,
        stakeBrlCents,
      });

      if (payout.ok) {
        if (payout.newBalanceCents !== null) {
          onBalanceChanged(payout.newBalanceCents);
        }
        onRefreshUser();
        const dual = formatDualGlobalCents(
          payout.winnerPayoutBrlCents,
          currency,
          safeRate,
          usdRates,
        );
        setPayoutBanner(t('sinuca.payoutCredited', { amount: dual.primary }));
      }
    })();
  }, [
    activeMatch,
    gameState,
    user,
    mySide,
    currency,
    safeRate,
    usdRates,
    onBalanceChanged,
    onRefreshUser,
    onRecordMatchHistory,
    t,
  ]);

  // Execute a shot (local human or Practice AI)
  const executeShot = useCallback(
    async (shot: SinucaShotInput, actorSide: SinucaSide) => {
      const currentState = gameStateRef.current;
      if (!currentState || currentState.winner || activeShotAnimRef.current) return;
      if (currentState.currentTurn !== actorSide) return;

      const cue = currentState.balls.find((b) => b.id === 0);
      const cueX = typeof shot.cueX === 'number' ? shot.cueX : (cue?.x ?? HEAD_STRING_X);
      const cueY = typeof shot.cueY === 'number' ? shot.cueY : (cue?.y ?? FOOT_SPOT_Y);
      const startBalls = cloneBalls(currentState.balls);
      const startCue = startBalls.find((b) => b.id === 0);
      if (startCue) {
        startCue.x = cueX;
        startCue.y = cueY;
        startCue.pocketed = false;
      }

      const nextState = simulateFullSinucaShot(currentState, {
        angle: shot.angle,
        power: shot.power,
        cueX,
        cueY,
      });

      const shotId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      if (isAiMatch) {
        startShotAnimation({
          shotId,
          startBalls,
          angle: shot.angle,
          power: shot.power,
          cueX,
          cueY,
          finalState: nextState,
        });
        return;
      }

      const match = activeMatchRef.current;
      if (!match) return;

      const winnerId =
        nextState.winner === 'p1'
          ? match.player1_id
          : nextState.winner === 'p2'
            ? match.player2_id
            : null;

      const optimisticMatch: SinucaMatchRow = {
        ...match,
        status: nextState.winner ? 'finished' : 'playing',
        winner_id: winnerId,
        current_turn: nextState.currentTurn === 'p1' ? 'white' : 'black',
        board_state: {
          state: nextState,
          meta: {
            ...match.board_state.meta,
            turnStartedAt: Date.now(),
          },
        },
      };

      // Broadcast angle, power, startBalls, and exact finalMatch immediately via Supabase Realtime
      realtimeRef.current?.broadcastShot({
        shotId,
        shooterSide: actorSide,
        angle: shot.angle,
        power: shot.power,
        cueX,
        cueY,
        startBalls,
        finalMatch: optimisticMatch,
      });

      // Play smooth local Canvas physics animation right away
      startShotAnimation({
        shotId,
        startBalls,
        angle: shot.angle,
        power: shot.power,
        cueX,
        cueY,
        finalState: nextState,
        finalMatch: optimisticMatch,
      });

      // Persist authoritative state in Supabase DB
      const res = await commitSinucaMatchState({
        matchId: match.id,
        expectedTurn: actorSide,
        nextState,
        meta: match.board_state.meta,
        winnerId,
      });

      if (res.ok && res.match) {
        const runningAnim = activeShotAnimRef.current as ActiveShotAnim | null;
        if (runningAnim && runningAnim.shotId === shotId) {
          runningAnim.finalMatch = res.match;
        } else {
          setActiveMatch(res.match);
        }
      }
    },
    [isAiMatch, startShotAnimation],
  );

  // Practice AI automatic turn
  useEffect(() => {
    if (!isAiMatch || !aiState || aiState.winner || isAnimatingShot) return;
    if (aiState.currentTurn !== 'p2') return;

    const timer = window.setTimeout(() => {
      const shot = computeAiPoolShot(aiState, 'p2');
      setAimAngle(shot.angle);
      void executeShot(shot, 'p2');
    }, 950);

    return () => window.clearTimeout(timer);
  }, [isAiMatch, aiState, isAnimatingShot, executeShot]);

  // 25-second Turn Clock & 3-Timeout W.O. enforcement
  useEffect(() => {
    if (!isMatchPlaying || !gameState || isAnimatingShot) {
      setTurnSecondsLeft(SINUCA_TURN_SECONDS);
      return;
    }

    const turnStart = isAiMatch
      ? aiTurnStartedAt
      : activeMatch?.board_state.meta.turnStartedAt || Date.now();

    const tick = () => {
      const elapsedSec = Math.floor((Date.now() - turnStart) / 1000);
      const remaining = Math.max(0, SINUCA_TURN_SECONDS - elapsedSec);
      setTurnSecondsLeft(remaining);

      if (remaining > 0 && remaining <= 5 && gameState.currentTurn === mySide) {
        sinucaAudio.playTick();
      }

      if (remaining <= 0) {
        const timeoutKey = `${activeMatch?.id || 'ai'}-${gameState.shotCount}-${gameState.currentTurn}-${turnStart}`;
        if (lastTimeoutKeyRef.current === timeoutKey) return;
        lastTimeoutKeyRef.current = timeoutKey;

        const nextState = applySinucaTurnTimeout(gameState);

        if (isAiMatch) {
          setAiState(nextState);
          setAiTurnStartedAt(Date.now());
          return;
        }

        // Only the active player or host (after +2s grace) commits timeout to prevent races
        const isHost = activeMatch && user && activeMatch.player1_id === user.id;
        const canCommitTimeout =
          gameState.currentTurn === mySide || (isHost && elapsedSec >= SINUCA_TURN_SECONDS + 2);

        if (activeMatch && canCommitTimeout) {
          const winnerId =
            nextState.winner === 'p1'
              ? activeMatch.player1_id
              : nextState.winner === 'p2'
                ? activeMatch.player2_id
                : null;

          void commitSinucaMatchState({
            matchId: activeMatch.id,
            expectedTurn: gameState.currentTurn,
            nextState,
            meta: activeMatch.board_state.meta,
            winnerId,
          }).then((res) => {
            if (res.ok && res.match) {
              setActiveMatch(res.match);
              realtimeRef.current?.broadcastState(res.match);
            }
          });
        }
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [isMatchPlaying, gameState, isAnimatingShot, isAiMatch, aiTurnStartedAt, activeMatch, mySide, user]);

  // Keyboard shortcuts on desktop (ArrowLeft / ArrowRight for micro-aim)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!canInteractRef.current) return;
      const step = e.shiftKey ? 0.004 : 0.022;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setAimAngle((prev) => prev - step);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setAimAngle((prev) => prev + step);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Broadcast throttled aim updates so opponent sees live cue alignment
  const broadcastAimThrottled = useCallback(
    (angle: number, power: number, cueX?: number, cueY?: number) => {
      if (isAiMatch || !realtimeRef.current) return;
      const now = performance.now();
      if (now - lastAimBroadcastAtRef.current < 90) return;
      lastAimBroadcastAtRef.current = now;
      realtimeRef.current.broadcastAim({
        side: mySideRef.current,
        angle,
        power,
        cueX,
        cueY,
      });
    },
    [isAiMatch],
  );

  // =========================================================================
  // HIGH-DPI 60FPS HTML5 CANVAS RENDERER + DETERMINISTIC PHYSICS LOOP
  // =========================================================================
  useEffect(() => {
    if (!gameState) return;
    let rafId = 0;

    const renderFrame = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      const logicalW = isPortrait ? CANVAS_W_PORTRAIT : CANVAS_W_LANDSCAPE;
      const logicalH = isPortrait ? CANVAS_H_PORTRAIT : CANVAS_H_LANDSCAPE;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== Math.round(logicalW * dpr) || canvas.height !== Math.round(logicalH * dpr)) {
        canvas.width = Math.round(logicalW * dpr);
        canvas.height = Math.round(logicalH * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Step active shot animation if one is running
      let ballsToDraw: PoolBall[] = gameStateRef.current?.balls ?? [];
      let cueAnimAngle: number | null = null;
      let cueAnimPull = 0;

      const anim = activeShotAnimRef.current;
      if (anim) {
        const dtSec = Math.min(0.05, Math.max(0.001, (now - anim.lastFrameAt) / 1000));
        anim.lastFrameAt = now;

        if (!anim.launched) {
          // Brief crisp cue stick forward strike (110ms)
          anim.strikeProgress = Math.min(1, anim.strikeProgress + dtSec / 0.11);
          cueAnimAngle = anim.angle;
          cueAnimPull = (1 - anim.strikeProgress) * anim.power;
          if (anim.strikeProgress >= 1) {
            anim.launched = true;
            anim.balls = launchCueBall(anim.balls, {
              angle: anim.angle,
              power: anim.power,
            });
            sinucaAudio.playCueStrike(anim.power);
          }
          ballsToDraw = anim.balls;
        } else {
          anim.accumulator += dtSec;
          const audioEvents: PhysicsStepAudioEvent[] = [];
          let moving = true;
          let stepsRun = 0;

          while (anim.accumulator >= PHYSICS_DT && stepsRun < 8) {
            moving = stepPoolPhysics(anim.balls, anim.tracker, audioEvents);
            anim.accumulator -= PHYSICS_DT;
            stepsRun++;
            if (!moving) break;
          }

          // Play realistic velocity-scaled audio events
          for (const ev of audioEvents) {
            if (ev.kind === 'ball') sinucaAudio.playBallClack(ev.intensity);
            else if (ev.kind === 'cushion') sinucaAudio.playCushionThud(ev.intensity);
            else if (ev.kind === 'pocket') sinucaAudio.playPocketDrop();
          }

          ballsToDraw = anim.balls;

          // Safety max 12s cap or settled cleanly
          if (!moving || now - anim.startedAt > 12500) {
            const finishedFinalState = anim.finalState;
            const finishedFinalMatch = anim.finalMatch;
            activeShotAnimRef.current = null;
            setIsAnimatingShot(false);

            if (isAiMatch) {
              setAiState(finishedFinalState);
              setAiTurnStartedAt(Date.now());
            } else if (finishedFinalMatch) {
              setActiveMatch(finishedFinalMatch);
            }
          }
        }
      }

      // 1) Outer obsidian lacquer frame & luxury 24k gold bevel
      ctx.clearRect(0, 0, logicalW, logicalH);

      const frameGrad = ctx.createLinearGradient(0, 0, logicalW, logicalH);
      frameGrad.addColorStop(0, '#1B1917');
      frameGrad.addColorStop(0.45, '#0F0F12');
      frameGrad.addColorStop(1, '#1C1915');
      ctx.fillStyle = frameGrad;
      ctx.beginPath();
      ctx.roundRect(0, 0, logicalW, logicalH, 24);
      ctx.fill();

      // Gold outer hairline accent
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(1.5, 1.5, logicalW - 3, logicalH - 3, 23);
      ctx.stroke();

      // Inner mahogany-obsidian rail trim
      const railTrimGrad = ctx.createLinearGradient(0, 0, 0, logicalH);
      railTrimGrad.addColorStop(0, '#2B1B17');
      railTrimGrad.addColorStop(0.5, '#191315');
      railTrimGrad.addColorStop(1, '#2B1B17');
      ctx.fillStyle = railTrimGrad;
      ctx.beginPath();
      ctx.roundRect(8, 8, logicalW - 16, logicalH - 16, 18);
      ctx.fill();

      // Cushion lip bevel around cloth
      const clothX = RAIL;
      const clothY = RAIL;
      const clothW = isPortrait ? TABLE_H : TABLE_W;
      const clothH = isPortrait ? TABLE_W : TABLE_H;

      ctx.fillStyle = '#062022';
      ctx.beginPath();
      ctx.roundRect(clothX - 7, clothY - 7, clothW + 14, clothH + 14, 10);
      ctx.fill();

      // 2) Tournament midnight-emerald cloth with overhead studio lighting
      const feltGrad = ctx.createRadialGradient(
        logicalW / 2,
        logicalH / 2,
        Math.min(clothW, clothH) * 0.08,
        logicalW / 2,
        logicalH / 2,
        Math.max(clothW, clothH) * 0.72,
      );
      feltGrad.addColorStop(0, '#12595C');
      feltGrad.addColorStop(0.55, '#0B3F42');
      feltGrad.addColorStop(1, '#062629');
      ctx.fillStyle = feltGrad;
      ctx.fillRect(clothX, clothY, clothW, clothH);

      // Subtle inner rail cast shadow on the felt
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 8;
      ctx.strokeRect(clothX + 2, clothY + 2, clothW - 4, clothH - 4);
      ctx.restore();

      // 3) Cloth markings (head string line + foot spot brass ring)
      const headA = tableToCanvas(HEAD_STRING_X, 0, isPortrait);
      const headB = tableToCanvas(HEAD_STRING_X, TABLE_H, isPortrait);
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(headA.x, headA.y);
      ctx.lineTo(headB.x, headB.y);
      ctx.stroke();

      const footSpot = tableToCanvas(FOOT_SPOT_X, FOOT_SPOT_Y, isPortrait);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.32)';
      ctx.beginPath();
      ctx.arc(footSpot.x, footSpot.y, 4, 0, Math.PI * 2);
      ctx.fill();

      const headSpot = tableToCanvas(HEAD_STRING_X, FOOT_SPOT_Y, isPortrait);
      ctx.beginPath();
      ctx.arc(headSpot.x, headSpot.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 4) Brass diamond rail sights along all 4 rails
      const drawDiamond = (cx: number, cy: number) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#EAB308';
        ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
        ctx.restore();
      };
      [125, 250, 375, 625, 750, 875].forEach((tx) => {
        const topPos = tableToCanvas(tx, -RAIL * 0.52, isPortrait);
        const botPos = tableToCanvas(tx, TABLE_H + RAIL * 0.52, isPortrait);
        drawDiamond(topPos.x, topPos.y);
        drawDiamond(botPos.x, botPos.y);
      });
      [125, 250, 375].forEach((ty) => {
        const leftPos = tableToCanvas(-RAIL * 0.52, ty, isPortrait);
        const rightPos = tableToCanvas(TABLE_W + RAIL * 0.52, ty, isPortrait);
        drawDiamond(leftPos.x, leftPos.y);
        drawDiamond(rightPos.x, rightPos.y);
      });

      // 5) 6 Recessed Pockets with 24k gold metallic trim collars
      for (const pocket of TABLE_POCKETS) {
        const pos = tableToCanvas(pocket.x, pocket.y, isPortrait);
        const outerR = pocket.isCorner ? pocket.radius + 7 : pocket.radius + 5;

        // Gold pocket collar
        const collarGrad = ctx.createRadialGradient(
          pos.x - 4,
          pos.y - 4,
          pocket.radius * 0.4,
          pos.x,
          pos.y,
          outerR,
        );
        collarGrad.addColorStop(0, '#FDE047');
        collarGrad.addColorStop(0.7, '#B45309');
        collarGrad.addColorStop(1, '#451A03');
        ctx.fillStyle = collarGrad;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, outerR, 0, Math.PI * 2);
        ctx.fill();

        // Deep dark pocket hole
        const holeGrad = ctx.createRadialGradient(
          pos.x,
          pos.y,
          2,
          pos.x,
          pos.y,
          pocket.radius,
        );
        holeGrad.addColorStop(0, '#020203');
        holeGrad.addColorStop(0.78, '#09090B');
        holeGrad.addColorStop(1, '#18181B');
        ctx.fillStyle = holeGrad;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, pocket.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6) Aiming Guide (dotted line, ghost ball, object deflection, cue tangent)
      const currentSt = gameStateRef.current;
      const showMyAim = canInteractRef.current && currentSt && !currentSt.winner;
      const showRemoteAim =
        !anim && !isMyTurnRef.current && remoteAimRef.current && currentSt && !currentSt.winner;

      const activeGuideAngle = showMyAim
        ? aimAngleRef.current
        : showRemoteAim
          ? remoteAimRef.current!.angle
          : null;

      let guide: AimGuideResult | null = null;
      if (activeGuideAngle !== null && currentSt) {
        guide = computeAimGuide(currentSt, activeGuideAngle, currentSt.currentTurn);
      }

      if (guide) {
        const pCue = tableToCanvas(guide.cueX, guide.cueY, isPortrait);
        const pGhost = tableToCanvas(guide.ghostX, guide.ghostY, isPortrait);

        // Dotted line from cue ball to ghost impact
        ctx.save();
        ctx.strokeStyle = guide.hitBallIsLegal
          ? 'rgba(255, 255, 255, 0.88)'
          : 'rgba(248, 113, 113, 0.85)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(pCue.x, pCue.y);
        ctx.lineTo(pGhost.x, pGhost.y);
        ctx.stroke();

        // Ghost impact circle
        ctx.setLineDash([]);
        ctx.strokeStyle = guide.hitBallIsLegal
          ? 'rgba(250, 204, 21, 0.92)'
          : 'rgba(239, 68, 68, 0.95)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pGhost.x, pGhost.y, BALL_R, 0, Math.PI * 2);
        ctx.stroke();

        if (guide.hitBallId !== null && guide.objectEndX !== null && guide.objectEndY !== null) {
          const hitBall = ballsToDraw.find((b) => b.id === guide!.hitBallId);
          if (hitBall) {
            const pTarget = tableToCanvas(hitBall.x, hitBall.y, isPortrait);
            const pObjEnd = tableToCanvas(guide.objectEndX, guide.objectEndY, isPortrait);

            if (guide.hitBallIsLegal) {
              // Target ball deflection trajectory
              ctx.strokeStyle = '#FACC15';
              ctx.lineWidth = 2.8;
              ctx.beginPath();
              ctx.moveTo(pTarget.x, pTarget.y);
              ctx.lineTo(pObjEnd.x, pObjEnd.y);
              ctx.stroke();

              // Crisp arrowhead / dot at end of target line
              ctx.fillStyle = '#FACC15';
              ctx.beginPath();
              ctx.arc(pObjEnd.x, pObjEnd.y, 3.5, 0, Math.PI * 2);
              ctx.fill();
            } else {
              // Illegal target warning X inside ghost circle
              ctx.strokeStyle = '#EF4444';
              ctx.lineWidth = 2.4;
              ctx.beginPath();
              ctx.moveTo(pGhost.x - 5, pGhost.y - 5);
              ctx.lineTo(pGhost.x + 5, pGhost.y + 5);
              ctx.moveTo(pGhost.x + 5, pGhost.y - 5);
              ctx.lineTo(pGhost.x - 5, pGhost.y + 5);
              ctx.stroke();
            }

            // Cue ball tangent deflection line
            if (guide.cueDeflectX !== null && guide.cueDeflectY !== null) {
              const pDeflect = tableToCanvas(guide.cueDeflectX, guide.cueDeflectY, isPortrait);
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
              ctx.lineWidth = 1.6;
              ctx.setLineDash([4, 4]);
              ctx.beginPath();
              ctx.moveTo(pGhost.x, pGhost.y);
              ctx.lineTo(pDeflect.x, pDeflect.y);
              ctx.stroke();
            }
          }
        } else if (guide.railBounceX !== null && guide.railBounceY !== null) {
          const pBounce = tableToCanvas(guide.railBounceX, guide.railBounceY, isPortrait);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 5]);
          ctx.beginPath();
          ctx.moveTo(pGhost.x, pGhost.y);
          ctx.lineTo(pBounce.x, pBounce.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7) Render all 16 Realistic 3D-Shaded Pool Balls
      for (const b of ballsToDraw) {
        if (b.pocketed) continue;
        const pos = tableToCanvas(b.x, b.y, isPortrait);

        // Soft directional shadow on felt
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.beginPath();
        ctx.arc(pos.x + 3.2, pos.y + 4.2, BALL_R * 0.98, 0, Math.PI * 2);
        ctx.fill();

        // Clip to ball sphere
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, BALL_R, 0, Math.PI * 2);
        ctx.clip();

        const baseColor = BALL_COLORS[b.id] || '#FACC15';

        if (b.id === 0) {
          // Cue ball: creamy ivory white with subtle red training dot
          const cueGrad = ctx.createRadialGradient(
            pos.x - BALL_R * 0.35,
            pos.y - BALL_R * 0.35,
            2,
            pos.x,
            pos.y,
            BALL_R * 1.15,
          );
          cueGrad.addColorStop(0, '#FFFFFF');
          cueGrad.addColorStop(0.75, '#E2E8F0');
          cueGrad.addColorStop(1, '#94A3B8');
          ctx.fillStyle = cueGrad;
          ctx.fillRect(pos.x - BALL_R, pos.y - BALL_R, BALL_R * 2, BALL_R * 2);

          // Authentic pro-cup red dot on cue ball
          ctx.fillStyle = '#DC2626';
          ctx.beginPath();
          ctx.arc(pos.x + 3.5, pos.y - 3, 2.2, 0, Math.PI * 2);
          ctx.fill();
        } else if (isStripeBall(b.id)) {
          // Striped ball: ivory sphere + bold central color band
          ctx.fillStyle = '#F8FAFC';
          ctx.fillRect(pos.x - BALL_R, pos.y - BALL_R, BALL_R * 2, BALL_R * 2);

          ctx.fillStyle = baseColor;
          ctx.fillRect(pos.x - BALL_R, pos.y - BALL_R * 0.56, BALL_R * 2, BALL_R * 1.12);

          // 3D sphere shading overlay
          const shade = ctx.createRadialGradient(
            pos.x - BALL_R * 0.35,
            pos.y - BALL_R * 0.35,
            BALL_R * 0.1,
            pos.x,
            pos.y,
            BALL_R * 1.12,
          );
          shade.addColorStop(0, 'rgba(255,255,255,0.34)');
          shade.addColorStop(0.55, 'rgba(0,0,0,0)');
          shade.addColorStop(1, 'rgba(0,0,0,0.48)');
          ctx.fillStyle = shade;
          ctx.fillRect(pos.x - BALL_R, pos.y - BALL_R, BALL_R * 2, BALL_R * 2);
        } else {
          // Solid ball (1–8)
          const solidGrad = ctx.createRadialGradient(
            pos.x - BALL_R * 0.35,
            pos.y - BALL_R * 0.35,
            BALL_R * 0.12,
            pos.x,
            pos.y,
            BALL_R * 1.12,
          );
          solidGrad.addColorStop(0, b.id === 8 ? '#3F3F46' : '#FFFFFF');
          solidGrad.addColorStop(0.24, baseColor);
          solidGrad.addColorStop(1, '#09090B');
          ctx.fillStyle = solidGrad;
          ctx.fillRect(pos.x - BALL_R, pos.y - BALL_R, BALL_R * 2, BALL_R * 2);
        }

        // Centered white number medallion for object balls (1–15)
        if (b.id > 0) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, BALL_R * 0.48, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#09090B';
          ctx.font = '800 10px system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(b.id), pos.x, pos.y + 0.6);
        }

        // Crisp glossy specular highlight
        ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.beginPath();
        ctx.ellipse(
          pos.x - BALL_R * 0.34,
          pos.y - BALL_R * 0.36,
          BALL_R * 0.28,
          BALL_R * 0.16,
          -Math.PI / 4,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.restore();

        // Subtle rim definition
        ctx.strokeStyle = 'rgba(0,0,0,0.32)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, BALL_R, 0, Math.PI * 2);
        ctx.stroke();

        // Pulsing golden halo around cue ball when Ball in Hand is active
        if (b.id === 0 && currentSt?.ballInHand && canInteractRef.current) {
          const pulse = 0.5 + 0.5 * Math.sin(now / 180);
          ctx.save();
          ctx.strokeStyle = `rgba(250, 204, 21, ${0.45 + pulse * 0.5})`;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, BALL_R + 5 + pulse * 3, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 8) Render Ebony & 24k Gold Pool Cue Stick
      const drawCueAngle =
        cueAnimAngle !== null
          ? cueAnimAngle
          : showMyAim
            ? aimAngleRef.current
            : showRemoteAim
              ? remoteAimRef.current!.angle
              : null;

      const drawCuePull =
        cueAnimAngle !== null
          ? cueAnimPull
          : showMyAim
            ? powerRatioRef.current
            : showRemoteAim
              ? remoteAimRef.current!.power
              : 0;

      const cueBall = ballsToDraw.find((b) => b.id === 0 && !b.pocketed);
      if (drawCueAngle !== null && cueBall && !isDraggingCueBallRef.current) {
        const cuePos = tableToCanvas(cueBall.x, cueBall.y, isPortrait);
        // Convert canonical angle to canvas angle
        const dirTableX = Math.cos(drawCueAngle);
        const dirTableY = Math.sin(drawCueAngle);
        const pAhead = tableToCanvas(
          cueBall.x + dirTableX * 40,
          cueBall.y + dirTableY * 40,
          isPortrait,
        );
        const canvasAngle = Math.atan2(pAhead.y - cuePos.y, pAhead.x - cuePos.x);

        const pullbackOffset = BALL_R + 9 + drawCuePull * 92;
        const cueLength = 290;

        ctx.save();
        ctx.translate(cuePos.x, cuePos.y);
        // Cue stick sits BEHIND the cue ball along opposite direction
        ctx.rotate(canvasAngle + Math.PI);

        // Cue shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
        ctx.beginPath();
        ctx.roundRect(pullbackOffset + 3, -3.5 + 6, cueLength, 7, 3);
        ctx.fill();

        // Blue chalk leather tip
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(pullbackOffset, -2.5, 5, 5);

        // Ivory ferrule
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(pullbackOffset + 5, -2.7, 9, 5.4);

        // Maple shaft tapering up
        const shaftGrad = ctx.createLinearGradient(pullbackOffset + 14, -4, pullbackOffset + 14, 4);
        shaftGrad.addColorStop(0, '#FDE68A');
        shaftGrad.addColorStop(0.5, '#FEF3C7');
        shaftGrad.addColorStop(1, '#B45309');
        ctx.fillStyle = shaftGrad;
        ctx.beginPath();
        ctx.moveTo(pullbackOffset + 14, -2.7);
        ctx.lineTo(pullbackOffset + 150, -4.1);
        ctx.lineTo(pullbackOffset + 150, 4.1);
        ctx.lineTo(pullbackOffset + 14, 2.7);
        ctx.closePath();
        ctx.fill();

        // 24k Gold collar inlay ring
        ctx.fillStyle = '#FACC15';
        ctx.fillRect(pullbackOffset + 148, -4.4, 7, 8.8);

        // Obsidian luxury butt with gold accent band
        const buttGrad = ctx.createLinearGradient(0, -5, 0, 5);
        buttGrad.addColorStop(0, '#3F3F46');
        buttGrad.addColorStop(0.4, '#18181B');
        buttGrad.addColorStop(1, '#09090B');
        ctx.fillStyle = buttGrad;
        ctx.beginPath();
        ctx.moveTo(pullbackOffset + 155, -4.2);
        ctx.lineTo(pullbackOffset + cueLength, -5.6);
        ctx.lineTo(pullbackOffset + cueLength, 5.6);
        ctx.lineTo(pullbackOffset + 155, 4.2);
        ctx.closePath();
        ctx.fill();

        // Gold grip rings
        ctx.fillStyle = '#EAB308';
        ctx.fillRect(pullbackOffset + 252, -5.3, 4, 10.6);
        ctx.fillRect(pullbackOffset + cueLength - 8, -5.6, 5, 11.2);

        ctx.restore();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [gameState !== null, isPortrait, isAiMatch]);

  // =========================================================================
  // CANVAS POINTER HANDLERS (AIMING + BALL IN HAND)
  // =========================================================================
  const getTableCoordsFromPointer = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const logicalW = isPortrait ? CANVAS_W_PORTRAIT : CANVAS_W_LANDSCAPE;
      const logicalH = isPortrait ? CANVAS_H_PORTRAIT : CANVAS_H_LANDSCAPE;
      const cx = ((e.clientX - rect.left) / rect.width) * logicalW;
      const cy = ((e.clientY - rect.top) / rect.height) * logicalH;
      return canvasToTable(cx, cy, isPortrait);
    },
    [isPortrait],
  );

  const moveCueBallTo = useCallback(
    (tx: number, ty: number) => {
      const st = gameStateRef.current;
      if (!st || !st.ballInHand) return;
      const clampedX = Math.max(BALL_R + 5, Math.min(TABLE_W - BALL_R - 5, tx));
      const clampedY = Math.max(BALL_R + 5, Math.min(TABLE_H - BALL_R - 5, ty));
      if (!isValidCuePlacement(st.balls, clampedX, clampedY, st.breakOnlyKitchen)) return;

      const updatedBalls = cloneBalls(st.balls);
      const cue = updatedBalls.find((b) => b.id === 0);
      if (!cue) return;
      cue.x = Math.round(clampedX * 100) / 100;
      cue.y = Math.round(clampedY * 100) / 100;

      if (isAiMatch) {
        setAiState((prev) => (prev ? { ...prev, balls: updatedBalls } : prev));
      } else {
        setActiveMatch((prev) =>
          prev
            ? {
                ...prev,
                board_state: {
                  ...prev.board_state,
                  state: { ...prev.board_state.state, balls: updatedBalls },
                },
              }
            : prev,
        );
      }
      broadcastAimThrottled(aimAngleRef.current, powerRatioRef.current, cue.x, cue.y);
    },
    [isAiMatch, broadcastAimThrottled],
  );

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canInteract || !gameState) return;
    const pt = getTableCoordsFromPointer(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    const cue = gameState.balls.find((b) => b.id === 0 && !b.pocketed);
    if (!cue) return;

    const distToCue = Math.hypot(pt.x - cue.x, pt.y - cue.y);
    if (gameState.ballInHand && (placingCueMode || distToCue <= BALL_R * 2.6)) {
      isDraggingCueBallRef.current = true;
      moveCueBallTo(pt.x, pt.y);
      return;
    }

    // Aim toward touched point immediately, then track smooth rotation
    isDraggingAimRef.current = true;
    lastAimDragPosRef.current = pt;
    const nextAngle = Math.atan2(pt.y - cue.y, pt.x - cue.x);
    setAimAngle(nextAngle);
    broadcastAimThrottled(nextAngle, powerRatioRef.current);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canInteract || !gameState) return;
    const pt = getTableCoordsFromPointer(e);
    if (!pt) return;

    if (isDraggingCueBallRef.current) {
      moveCueBallTo(pt.x, pt.y);
      return;
    }

    if (!isDraggingAimRef.current) return;
    const cue = gameState.balls.find((b) => b.id === 0 && !b.pocketed);
    if (!cue) return;

    const prevPt = lastAimDragPosRef.current;
    lastAimDragPosRef.current = pt;

    if (prevPt) {
      // Smooth angular delta relative to cue ball so touch aiming feels silky & controllable
      const a1 = Math.atan2(prevPt.y - cue.y, prevPt.x - cue.x);
      const a2 = Math.atan2(pt.y - cue.y, pt.x - cue.x);
      let delta = a2 - a1;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      const nextAngle = aimAngleRef.current + delta;
      setAimAngle(nextAngle);
      broadcastAimThrottled(nextAngle, powerRatioRef.current);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (isDraggingCueBallRef.current) {
      isDraggingCueBallRef.current = false;
      setPlacingCueMode(false);
    }
    isDraggingAimRef.current = false;
    lastAimDragPosRef.current = null;
  };

  // =========================================================================
  // VERTICAL CUE POWER BAR HANDLERS (PULL DOWN TO CHARGE, RELEASE TO SHOOT)
  // =========================================================================
  const handlePowerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canInteract) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setPlacingCueMode(false);
    setIsChargingPower(true);
    powerStartYRef.current = e.clientY;
    setPowerRatio(0.08);
    broadcastAimThrottled(aimAngleRef.current, 0.08);
  };

  const handlePowerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isChargingRef.current || !canInteract) return;
    const trackH = powerTrackRef.current?.getBoundingClientRect().height || 200;
    const pullPx = Math.max(0, e.clientY - powerStartYRef.current);
    const ratio = Math.max(0, Math.min(1, pullPx / Math.max(120, trackH * 0.78)));
    setPowerRatio(ratio);
    broadcastAimThrottled(aimAngleRef.current, ratio);
  };

  const handlePowerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!isChargingRef.current) return;
    const firedPower = powerRatioRef.current;
    setIsChargingPower(false);
    setPowerRatio(0);

    // Drag back near top (< 6%) cancels shot cleanly
    if (firedPower < 0.06 || !canInteract || !gameState) {
      broadcastAimThrottled(aimAngleRef.current, 0);
      return;
    }

    const cue = gameState.balls.find((b) => b.id === 0);
    void executeShot(
      {
        angle: aimAngleRef.current,
        power: firedPower,
        cueX: cue?.x,
        cueY: cue?.y,
      },
      mySide,
    );
  };

  // =========================================================================
  // LOBBY ACTIONS: CREATE, JOIN, CANCEL+REFUND, RESIGN, PRACTICE AI
  // =========================================================================
  const handleCreateRoom = useCallback(
    async (overrideStakeCents?: number) => {
      if (busyAction) return;
      setErrorMsg(null);
      setPayoutBanner(null);

      const targetStake = overrideStakeCents ?? selectedStakeBrlCents;
      setBusyAction('create');

      const entry = await entrarNaPartida({
        gameId: 'sinuca',
        gameLabel: t('games.sinuca.short'),
        action: 'create',
        user,
        token,
        currency,
        exchangeRate: safeRate,
        usdRates,
        stakeBrlCents: targetStake,
        debitViaSupabase: true,
        requireRules: true,
        onRequireLogin,
        onRequireRules,
        onOpenWallet,
        onBalanceChanged,
        onRefreshUser,
      });

      if (!entry.ok || !user) {
        setBusyAction(null);
        if (entry.error) setErrorMsg(entry.error);
        return;
      }

      const { match, error: createErr } = await createSinucaMatch({
        userId: user.id,
        username: user.name,
        countryCode: user.countryCode || 'BR',
        avatarUrl: user.avatarUrl || null,
        stakeBrlCents: entry.chargedBrlCents,
        displayCurrency: currency,
        exchangeRate: safeRate,
      });

      if (!match) {
        const refund = await refundSinucaStakeRpc({
          email: user.email,
          amountBrl: entry.chargedBrlAmount,
        });
        if (refund.newBalanceCents !== null) onBalanceChanged(refund.newBalanceCents);
        onRefreshUser();
        setBusyAction(null);
        setErrorMsg(createErr || t('sinuca.createRoomError'));
        return;
      }

      void notifyRegisteredPlayersRoomCreated({
        senderUserId: user.id,
        senderName: user.name || 'Player',
        gameType: 'sinuca',
        gameName: t('games.sinuca.short'),
        roomCode: match.board_state.meta.roomCode,
        stakeBrlCents: entry.chargedBrlCents,
      });

      setAiState(null);
      setActiveMatch(match);
      setBusyAction(null);
    },
    [
      busyAction,
      selectedStakeBrlCents,
      t,
      user,
      token,
      currency,
      safeRate,
      usdRates,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
      onBalanceChanged,
      onRefreshUser,
    ],
  );

  const handleJoinMatch = useCallback(
    async (matchToJoin: SinucaMatchRow) => {
      if (busyAction) return;
      setErrorMsg(null);
      setPayoutBanner(null);

      if (user && matchToJoin.player1_id === user.id) {
        setAiState(null);
        setActiveMatch(matchToJoin);
        return;
      }

      setBusyAction(`join-${matchToJoin.id}`);
      const roomStakeBrlCents = matchToJoin.board_state.meta.stakeBrlCents;

      const entry = await entrarNaPartida({
        gameId: 'sinuca',
        gameLabel: t('games.sinuca.short'),
        action: 'join',
        user,
        token,
        currency,
        exchangeRate: safeRate,
        usdRates,
        stakeBrlCents: roomStakeBrlCents,
        debitViaSupabase: true,
        requireRules: true,
        roomCode: matchToJoin.board_state.meta.roomCode,
        onRequireLogin,
        onRequireRules,
        onOpenWallet,
        onBalanceChanged,
        onRefreshUser,
      });

      if (!entry.ok || !user) {
        setBusyAction(null);
        if (entry.error) setErrorMsg(entry.error);
        return;
      }

      const { match: joined, error: joinErr } = await joinSinucaMatch({
        match: matchToJoin,
        userId: user.id,
        username: user.name,
        countryCode: user.countryCode || 'BR',
        avatarUrl: user.avatarUrl || null,
      });

      if (!joined) {
        const refund = await refundSinucaStakeRpc({
          email: user.email,
          amountBrl: entry.chargedBrlAmount,
        });
        if (refund.newBalanceCents !== null) onBalanceChanged(refund.newBalanceCents);
        onRefreshUser();
        setBusyAction(null);
        setErrorMsg(joinErr || t('sinuca.joinRoomError'));
        void refreshOpenMatches();
        return;
      }

      setAiState(null);
      setActiveMatch(joined);
      setBusyAction(null);
      window.setTimeout(() => {
        realtimeRef.current?.broadcastState(joined);
      }, 280);
    },
    [
      busyAction,
      user,
      token,
      currency,
      safeRate,
      usdRates,
      t,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
      onBalanceChanged,
      onRefreshUser,
      refreshOpenMatches,
    ],
  );

  const handleJoinByCode = useCallback(
    async (rawCode?: string) => {
      const code = (rawCode ?? roomCodeInput).trim();
      if (!code || busyAction) return;
      setErrorMsg(null);
      setBusyAction('code');
      const found = await fetchSinucaMatchByIdOrCode(code);
      setBusyAction(null);
      if (!found) {
        setErrorMsg(t('sinuca.roomNotFound'));
        return;
      }
      if (
        found.status === 'playing' &&
        user &&
        (found.player1_id === user.id || found.player2_id === user.id)
      ) {
        setAiState(null);
        setActiveMatch(found);
        return;
      }
      if (found.status !== 'waiting') {
        setErrorMsg(t('sinuca.roomNotFound'));
        return;
      }
      await handleJoinMatch(found);
    },
    [roomCodeInput, busyAction, user, t, handleJoinMatch],
  );

  // Auto-join or auto-create triggered from OpenRoomsHub / Invites
  useEffect(() => {
    const actionKey = `${autoJoinCode || ''}|${autoCreateStakeCents || ''}`;
    if (!actionKey || actionKey === '|' || pendingConsumedRef.current === actionKey) return;
    if (activeMatch || isAiMatch) return;

    pendingConsumedRef.current = actionKey;
    onConsumedRoomAction?.();

    if (autoJoinCode) {
      void handleJoinByCode(autoJoinCode);
    } else if (autoCreateStakeCents && autoCreateStakeCents >= 200) {
      setSelectedStakeBrlCents(autoCreateStakeCents);
      void handleCreateRoom(autoCreateStakeCents);
    }
  }, [
    autoJoinCode,
    autoCreateStakeCents,
    activeMatch,
    isAiMatch,
    onConsumedRoomAction,
    handleJoinByCode,
    handleCreateRoom,
  ]);

  const handleCancelWaitingRoom = async () => {
    if (!activeMatch || !user || busyAction) return;
    setBusyAction('cancel');
    const cancelled = await cancelWaitingSinucaMatch(activeMatch.id, user.id);
    if (cancelled && user.email) {
      const refund = await refundSinucaStakeRpc({
        email: user.email,
        amountBrl: activeMatch.board_state.meta.stakeBrlCents / 100,
      });
      if (refund.newBalanceCents !== null) onBalanceChanged(refund.newBalanceCents);
      onRefreshUser();
    }
    setBusyAction(null);
    setActiveMatch(null);
    void refreshOpenMatches();
  };

  const handleResign = async () => {
    if (!gameState || gameState.winner) return;
    const opponent = getOppositeSide(mySide);
    const nextState: SinucaGameState = {
      ...gameState,
      winner: opponent,
      winReason: 'resign',
      lastEvent: {
        type: 'resign',
        actor: mySide,
        winReason: 'resign',
        seq: (gameState.lastEvent?.seq ?? 0) + 1,
      },
    };

    if (isAiMatch) {
      setAiState(nextState);
      return;
    }
    if (!activeMatch) return;
    const winnerId = opponent === 'p1' ? activeMatch.player1_id : activeMatch.player2_id;
    if (!winnerId) return;

    await finishSinucaMatchStatus({
      matchId: activeMatch.id,
      winnerId,
      nextState,
      meta: activeMatch.board_state.meta,
    });
    const updated: SinucaMatchRow = {
      ...activeMatch,
      status: 'finished',
      winner_id: winnerId,
      board_state: { state: nextState, meta: activeMatch.board_state.meta },
    };
    setActiveMatch(updated);
    realtimeRef.current?.broadcastState(updated);
  };

  const handleStartPracticeAi = () => {
    setErrorMsg(null);
    setPayoutBanner(null);
    setStatusBanner(null);
    setActiveMatch(null);
    activeShotAnimRef.current = null;
    setIsAnimatingShot(false);
    setAiState(createInitialSinucaState('p1'));
    setAiTurnStartedAt(Date.now());
  };

  const handleLeaveFinished = () => {
    activeShotAnimRef.current = null;
    setIsAnimatingShot(false);
    setActiveMatch(null);
    setAiState(null);
    setPayoutBanner(null);
    setStatusBanner(null);
    setErrorMsg(null);
    void refreshOpenMatches();
  };

  const handleCopyCode = () => {
    const code = activeMatch?.board_state.meta.roomCode;
    if (!code) return;
    void navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  // Player display info
  const p1Name = isAiMatch
    ? user?.name || t('sinuca.you')
    : activeMatch?.board_state.meta.player1Name || 'Player 1';
  const p1Flag = flagForCountry(
    isAiMatch ? user?.countryCode : activeMatch?.board_state.meta.player1Country,
  );
  const p2Name = isAiMatch
    ? t('sinuca.aiOpponent')
    : activeMatch?.board_state.meta.player2Name || t('sinuca.waitingOpponentShort');
  const p2Flag = isAiMatch
    ? '🤖'
    : flagForCountry(activeMatch?.board_state.meta.player2Country);

  const activeStakeBrlCents = activeMatch?.board_state.meta.stakeBrlCents ?? selectedStakeBrlCents;
  const activePrizeBrlCents = Math.round(activeStakeBrlCents * 2 * (1 - SINUCA_HOUSE_FEE_RATE));
  const activeStakeDual = formatDualGlobalCents(
    activeStakeBrlCents,
    currency,
    safeRate,
    usdRates,
  );
  const activePrizeDual = formatDualGlobalCents(
    activePrizeBrlCents,
    currency,
    safeRate,
    usdRates,
  );

  const renderGroupLabel = (group: SinucaGroup | null, onEight: boolean) => {
    if (onEight) return t('sinuca.targetEight');
    if (group === 'solids') return t('sinuca.solids');
    if (group === 'stripes') return t('sinuca.stripes');
    return t('sinuca.openTable');
  };

  const renderRemainingBallSlots = (side: SinucaSide) => {
    if (!gameState) return null;
    const group = gameState.groups[side];
    const onEight = isPlayerOnEightBall(gameState, side);

    if (onEight) {
      return (
        <div className="flex items-center gap-1">
          <MiniPoolBall id={8} />
          <span className="text-[10px] font-black text-[#FACC15] uppercase tracking-wide">
            {t('sinuca.ball8Badge')}
          </span>
        </div>
      );
    }

    if (!group) {
      return (
        <div className="flex items-center gap-1">
          {Array.from({ length: 7 }).map((_, i) => (
            <span
              key={i}
              className="h-4 w-4 rounded-full border border-zinc-700/80 bg-zinc-900/90"
            />
          ))}
        </div>
      );
    }

    const ids = group === 'solids' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
    const remaining = new Set(getRemainingBallsForSide(gameState, side));
    return (
      <div className="flex items-center gap-0.5 sm:gap-1">
        {ids.map((id) => (
          <MiniPoolBall key={id} id={id} dim={!remaining.has(id)} />
        ))}
      </div>
    );
  };

  // =========================================================================
  // RENDER
  // =========================================================================
  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 pb-10">
      {/* Compact Top Arena Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-yellow-500/20 bg-[#0D0D0F] px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (activeMatch && activeMatch.status === 'waiting') {
                void handleCancelWaitingRoom();
              } else if (activeMatch || isAiMatch) {
                handleLeaveFinished();
              } else {
                onBack();
              }
            }}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-200 transition hover:border-yellow-500/50 hover:text-[#FACC15]"
            title={t('common.back')}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="font-display text-base font-black tracking-wide text-white uppercase sm:text-lg">
              {t('games.sinuca.short')} <span className="text-[#FACC15]">8-Ball</span>
            </h1>
            <p className="text-[11px] text-zinc-400">{t('sinuca.subtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {gameState && (
            <button
              type="button"
              onClick={() => {
                userToggledOrientationRef.current = true;
                setIsPortrait((v) => !v);
              }}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-bold text-zinc-300 transition hover:border-yellow-500/40 hover:text-[#FACC15]"
              title={t('sinuca.rotateTable')}
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('sinuca.rotateTable')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-300 transition hover:border-yellow-500/40 hover:text-[#FACC15]"
            title={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setShowRulesModal(true)}
            className="flex h-9 items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-bold text-zinc-300 transition hover:border-yellow-500/40 hover:text-[#FACC15]"
          >
            <HelpCircle className="h-4 w-4" />
            <span className="hidden sm:inline">{t('nav.rules')}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-2.5 text-xs font-semibold text-red-200">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 1: LOBBY (CREATE ROOM + OPEN ROOMS + JOIN BY CODE + BOT)     */}
      {/* ================================================================= */}
      {!activeMatch && !isAiMatch && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Create Room Panel */}
          <div className="space-y-4 rounded-2xl border border-yellow-500/25 bg-[#0D0D0F] p-5 lg:col-span-5">
            <div>
              <h2 className="text-base font-black text-white uppercase">
                {t('game.createRoomTitle', { game: t('games.sinuca.short') })}
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                {t('sinuca.lobbyCreateDesc', { min: minStakeInfo.displayLabel })}
              </p>
            </div>

            <div>
              <label className="mb-2 block text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                {t('game.selectStake')}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {stakePresets.map((preset) => {
                  const selected = preset.canonicalBrlCents === selectedStakeBrlCents;
                  return (
                    <button
                      key={preset.canonicalBrlCents}
                      type="button"
                      onClick={() => setSelectedStakeBrlCents(preset.canonicalBrlCents)}
                      className={`rounded-xl border px-2.5 py-2.5 text-center transition ${
                        selected
                          ? 'border-[#FACC15] bg-[#FACC15]/15 text-[#FACC15]'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="text-xs font-black tabular-nums">{preset.primaryLabel}</div>
                      {preset.secondaryLabel && (
                        <div className="mt-0.5 text-[10px] text-zinc-400 tabular-nums">
                          {preset.secondaryLabel}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-3.5 text-xs">
              <div className="flex items-center justify-between text-zinc-400">
                <span>{t('game.entryFee')}</span>
                <span className="font-bold text-white tabular-nums">{activeStakeDual.primary}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-zinc-400">
                <span>{t('game.winnerPrize')} (90%)</span>
                <span className="font-black text-[#FACC15] tabular-nums">
                  {activePrizeDual.primary}
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleCreateRoom()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FACC15] to-[#EAB308] px-4 py-3 text-sm font-black text-black uppercase shadow-lg shadow-yellow-500/20 transition hover:brightness-110 disabled:opacity-50"
              >
                {busyAction === 'create' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trophy className="h-4 w-4" />
                )}
                <span>
                  {t('game.createRoomBtn')} · {activeStakeDual.primary}
                </span>
              </button>

              <button
                type="button"
                onClick={handleStartPracticeAi}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-bold text-zinc-200 transition hover:border-yellow-500/40 hover:text-[#FACC15]"
              >
                <Bot className="h-4 w-4 text-[#FACC15]" />
                <span>{t('sinuca.practiceAiBtn')}</span>
              </button>
            </div>

            {/* Join by Code */}
            <div className="border-t border-zinc-800/80 pt-4">
              <label className="mb-1.5 block text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                {t('hub.joinByCodeLabel')}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={roomCodeInput}
                  onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                  placeholder="SN4K9X"
                  maxLength={12}
                  className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-bold tracking-wider text-white uppercase outline-none focus:border-[#FACC15]"
                />
                <button
                  type="button"
                  disabled={!roomCodeInput.trim() || busyAction !== null}
                  onClick={() => void handleJoinByCode()}
                  className="rounded-xl border border-yellow-500/40 bg-yellow-500/10 px-4 py-2 text-xs font-black text-[#FACC15] uppercase transition hover:bg-yellow-500/20 disabled:opacity-40"
                >
                  {t('hub.joinBtn')}
                </button>
              </div>
            </div>
          </div>

          {/* Open 8-Ball Pool Rooms */}
          <div className="space-y-3 rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#FACC15]" />
                <h2 className="text-base font-black text-white uppercase">
                  {t('hub.openRoomsTitle')} · {t('games.sinuca.short')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void refreshOpenMatches()}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-bold text-zinc-300 hover:border-yellow-500/40 hover:text-[#FACC15]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                <span>{t('common.refresh')}</span>
              </button>
            </div>

            {openMatches.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 px-6 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-yellow-500/30 bg-zinc-900 text-lg font-black text-white shadow-inner">
                  8
                </div>
                <p className="mt-3 text-sm font-bold text-zinc-200">{t('hub.noOpenRooms')}</p>
                <p className="mt-1 max-w-xs text-xs text-zinc-500">{t('sinuca.noRoomsHint')}</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {openMatches.map((m) => {
                  const dualStake = formatDualGlobalCents(
                    m.board_state.meta.stakeBrlCents,
                    currency,
                    safeRate,
                    usdRates,
                  );
                  const dualPrize = formatDualGlobalCents(
                    Math.round(m.board_state.meta.stakeBrlCents * 2 * (1 - SINUCA_HOUSE_FEE_RATE)),
                    currency,
                    safeRate,
                    usdRates,
                  );
                  const isMine = user?.id === m.player1_id;
                  return (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-3.5 transition hover:border-yellow-500/40"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-base">
                            {flagForCountry(m.board_state.meta.player1Country)}
                          </span>
                          <span className="truncate text-sm font-bold text-white">
                            {m.board_state.meta.player1Name}
                          </span>
                          <span className="text-xs text-zinc-500">·</span>
                          <span className="font-mono text-xs font-bold text-[#FACC15]">
                            {m.board_state.meta.roomCode}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                          <span>
                            {t('game.entryFee')}:{' '}
                            <strong className="text-zinc-200 tabular-nums">
                              {dualStake.primary}
                            </strong>
                          </span>
                          <span>·</span>
                          <span>
                            {t('game.winnerPrize')}:{' '}
                            <strong className="text-[#FACC15] tabular-nums">
                              {dualPrize.primary}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleJoinMatch(m)}
                        className="rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-black text-black uppercase transition hover:brightness-110 disabled:opacity-50"
                      >
                        {busyAction === `join-${m.id}` ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : isMine ? (
                          t('hub.returnRoomBtn')
                        ) : (
                          `${t('hub.joinBtn')} · ${dualStake.primary}`
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 2: WAITING ROOM                                              */}
      {/* ================================================================= */}
      {activeMatch && activeMatch.status === 'waiting' && (
        <div className="mx-auto max-w-lg rounded-2xl border border-yellow-500/30 bg-[#0D0D0F] p-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-yellow-500/40 bg-yellow-500/10">
            <Loader2 className="h-7 w-7 animate-spin text-[#FACC15]" />
          </div>
          <h2 className="mt-4 text-lg font-black text-white uppercase">
            {t('sinuca.waitingTitle')}
          </h2>
          <p className="mt-1 text-xs text-zinc-400">{t('sinuca.waitingDesc')}</p>

          <div className="mt-5 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
            <div className="text-[11px] font-bold text-zinc-400 uppercase">
              {t('sinuca.roomCodeLabel')}
            </div>
            <div className="mt-1 flex items-center justify-center gap-3">
              <span className="font-mono text-2xl font-black tracking-widest text-[#FACC15]">
                {activeMatch.board_state.meta.roomCode}
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-bold text-zinc-200 hover:border-[#FACC15] hover:text-[#FACC15]"
              >
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedCode ? t('common.copied') : t('common.copy')}</span>
              </button>
            </div>
            <div className="mt-3 flex items-center justify-center gap-3 text-xs text-zinc-400">
              <span>
                {t('game.entryFee')}:{' '}
                <strong className="text-white tabular-nums">{activeStakeDual.primary}</strong>
              </span>
              <span>·</span>
              <span>
                {t('game.winnerPrize')}:{' '}
                <strong className="text-[#FACC15] tabular-nums">{activePrizeDual.primary}</strong>
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleCancelWaitingRoom()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs font-bold text-red-200 transition hover:bg-red-900/50 disabled:opacity-50"
          >
            {busyAction === 'cancel' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <X className="h-4 w-4" />
            )}
            <span>{t('sinuca.cancelRefundBtn')}</span>
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 3: LIVE 8-BALL POOL TABLE (MOBILE VERTICAL / DESKTOP HORIZ.) */}
      {/* ================================================================= */}
      {gameState && (isAiMatch || activeMatch?.status !== 'waiting') && (
        <div className="space-y-3">
          {/* Top 2-Player HUD Bar (8 Ball Pool style in Obsidian & Gold) */}
          <div className="grid grid-cols-1 gap-2 rounded-2xl border border-yellow-500/20 bg-[#0D0D0F] p-2.5 sm:grid-cols-12 sm:items-center sm:p-3">
            {/* Player 1 (Gold) */}
            <div
              className={`rounded-xl border px-3 py-2 transition sm:col-span-5 ${
                gameState.currentTurn === 'p1' && !gameState.winner
                  ? 'border-[#FACC15]/70 bg-yellow-500/10'
                  : 'border-zinc-800/80 bg-zinc-950/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-yellow-500/40 bg-yellow-500/15 text-sm">
                    {p1Flag}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-black text-white">
                      {p1Name}
                      {mySide === 'p1' && (
                        <span className="ml-1 text-[10px] font-bold text-[#FACC15]">
                          ({t('sinuca.you')})
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-semibold text-zinc-400">
                      {renderGroupLabel(
                        gameState.groups.p1,
                        isPlayerOnEightBall(gameState, 'p1'),
                      )}
                      {gameState.timeouts.p1 > 0 && (
                        <span className="ml-1.5 text-amber-400">
                          · W.O. {gameState.timeouts.p1}/{SINUCA_MAX_TIMEOUTS}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {gameState.currentTurn === 'p1' && !gameState.winner && (
                  <span className="shrink-0 text-[10px] font-black text-[#FACC15] uppercase">
                    {mySide === 'p1' ? t('sinuca.yourTurn') : t('sinuca.playingNow')}
                  </span>
                )}
              </div>
              <div className="mt-1.5">{renderRemainingBallSlots('p1')}</div>
            </div>

            {/* Center Pot & 25s Turn Clock */}
            <div className="flex flex-row items-center justify-between gap-2 rounded-xl border border-zinc-800/90 bg-zinc-950 px-3 py-2 sm:col-span-2 sm:flex-col sm:justify-center sm:text-center">
              <div>
                <div className="text-[10px] font-bold text-zinc-500 uppercase">
                  {isAiMatch ? t('sinuca.practiceModeLabel') : t('game.winnerPrize')}
                </div>
                <div className="text-sm font-black text-[#FACC15] tabular-nums">
                  {isAiMatch ? '8-BALL' : activePrizeDual.primary}
                </div>
              </div>
              <div className="flex flex-col items-end sm:w-full sm:items-center">
                <div
                  className={`flex items-center gap-1 text-xs font-black tabular-nums ${
                    turnSecondsLeft <= 6 ? 'text-red-400' : 'text-zinc-200'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>{turnSecondsLeft}s</span>
                </div>
                <div className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800 sm:w-full">
                  <div
                    className={`h-full transition-all duration-300 ${
                      turnSecondsLeft <= 6 ? 'bg-red-500' : 'bg-[#FACC15]'
                    }`}
                    style={{
                      width: `${Math.max(0, Math.min(100, (turnSecondsLeft / SINUCA_TURN_SECONDS) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Player 2 (Crimson) */}
            <div
              className={`rounded-xl border px-3 py-2 transition sm:col-span-5 ${
                gameState.currentTurn === 'p2' && !gameState.winner
                  ? 'border-red-400/70 bg-red-500/10'
                  : 'border-zinc-800/80 bg-zinc-950/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-red-500/40 bg-red-500/15 text-sm">
                    {p2Flag}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-black text-white">
                      {p2Name}
                      {mySide === 'p2' && (
                        <span className="ml-1 text-[10px] font-bold text-[#FACC15]">
                          ({t('sinuca.you')})
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-semibold text-zinc-400">
                      {renderGroupLabel(
                        gameState.groups.p2,
                        isPlayerOnEightBall(gameState, 'p2'),
                      )}
                      {gameState.timeouts.p2 > 0 && (
                        <span className="ml-1.5 text-amber-400">
                          · W.O. {gameState.timeouts.p2}/{SINUCA_MAX_TIMEOUTS}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {gameState.currentTurn === 'p2' && !gameState.winner && (
                  <span className="shrink-0 text-[10px] font-black text-red-400 uppercase">
                    {mySide === 'p2' ? t('sinuca.yourTurn') : t('sinuca.playingNow')}
                  </span>
                )}
              </div>
              <div className="mt-1.5">{renderRemainingBallSlots('p2')}</div>
            </div>
          </div>

          {/* Live Status / Ball-in-Hand / Event Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/90 bg-[#0D0D0F] px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 font-bold">
              {gameState.ballInHand && isMyTurn && !isAnimatingShot ? (
                <span className="flex items-center gap-1.5 text-[#FACC15]">
                  <Hand className="h-4 w-4" />
                  <span>{t('sinuca.ballInHandActive')}</span>
                </span>
              ) : isAnimatingShot ? (
                <span className="text-zinc-300">{t('sinuca.shotInProgress')}</span>
              ) : isMyTurn ? (
                <span className="flex items-center gap-1.5 text-[#FACC15]">
                  <Crosshair className="h-4 w-4" />
                  <span>
                    {gameState.isBreakShot
                      ? t('sinuca.breakTurnHint')
                      : t('sinuca.aimAndPullHint')}
                  </span>
                </span>
              ) : (
                <span className="text-zinc-400">{t('sinuca.opponentTurn')}</span>
              )}

              {statusBanner && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-200">{statusBanner}</span>
                </>
              )}
            </div>

            {/* Ball-in-Hand Mode Toggle & Fine Aim Controls */}
            <div className="flex items-center gap-1.5">
              {gameState.ballInHand && canInteract && (
                <button
                  type="button"
                  onClick={() => setPlacingCueMode((v) => !v)}
                  className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-black uppercase transition ${
                    placingCueMode
                      ? 'border-[#FACC15] bg-[#FACC15] text-black'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-yellow-500/40'
                  }`}
                >
                  {placingCueMode ? (
                    <>
                      <Crosshair className="h-3.5 w-3.5" />
                      <span>{t('sinuca.switchToAim')}</span>
                    </>
                  ) : (
                    <>
                      <Hand className="h-3.5 w-3.5" />
                      <span>{t('sinuca.moveCueBall')}</span>
                    </>
                  )}
                </button>
              )}

              {canInteract && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const next = aimAngleRef.current - 0.012;
                      setAimAngle(next);
                      broadcastAimThrottled(next, powerRatioRef.current);
                    }}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] font-black text-zinc-300 hover:border-yellow-500/40 hover:text-[#FACC15]"
                    title="-0.7°"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = aimAngleRef.current + 0.012;
                      setAimAngle(next);
                      broadcastAimThrottled(next, powerRatioRef.current);
                    }}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] font-black text-zinc-300 hover:border-yellow-500/40 hover:text-[#FACC15]"
                    title="+0.7°"
                  >
                    +
                  </button>
                </div>
              )}

              {!gameState.winner && (
                <button
                  type="button"
                  onClick={() => void handleResign()}
                  className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] font-bold text-zinc-400 hover:border-red-500/40 hover:text-red-300"
                  title={t('game.resign')}
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('game.resign')}</span>
                </button>
              )}
            </div>
          </div>

          {/* =============================================================== */}
          {/* MAIN TABLE + SIDE VERTICAL CUE POWER BAR + POCKETED BALLS TRAY  */}
          {/* =============================================================== */}
          <div className="relative flex items-stretch justify-center gap-2 sm:gap-3">
            {/* LEFT (Mobile Portrait) / RIGHT (Desktop): Pull-and-Release Cue Power Bar */}
            <div
              className={`flex shrink-0 flex-col items-center justify-center rounded-2xl border border-yellow-500/25 bg-[#0D0D0F] p-2 select-none ${
                isPortrait ? 'order-1 w-14 sm:w-16' : 'order-2 w-16 sm:w-20'
              }`}
            >
              <div className="mb-1.5 text-center text-[10px] font-black tracking-wide text-[#FACC15] uppercase">
                {t('sinuca.powerLabel')}
              </div>

              {/* Interactive Pull-to-Shoot Track */}
              <div
                ref={powerTrackRef}
                onPointerDown={handlePowerPointerDown}
                onPointerMove={handlePowerPointerMove}
                onPointerUp={handlePowerPointerUp}
                onPointerCancel={handlePowerPointerUp}
                style={{ touchAction: 'none' }}
                className={`relative flex w-10 flex-1 min-h-[210px] max-h-[360px] flex-col items-center overflow-hidden rounded-xl border-2 transition ${
                  canInteract
                    ? isChargingPower
                      ? 'cursor-grabbing border-[#FACC15] bg-zinc-950 shadow-lg shadow-yellow-500/20'
                      : 'cursor-grab border-yellow-500/45 bg-zinc-950 hover:border-[#FACC15]'
                    : 'cursor-not-allowed border-zinc-800 bg-zinc-950/60 opacity-45'
                }`}
              >
                {/* Power Fill Meter */}
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 transition-none"
                  style={{
                    height: `${Math.round(powerRatio * 100)}%`,
                    background:
                      'linear-gradient(180deg, rgba(250,204,21,0.35) 0%, rgba(245,158,11,0.65) 55%, rgba(220,38,38,0.88) 100%)',
                  }}
                />

                {/* Tick Marks */}
                {[25, 50, 75].map((pct) => (
                  <div
                    key={pct}
                    className="pointer-events-none absolute inset-x-1.5 border-t border-white/15"
                    style={{ top: `${pct}%` }}
                  />
                ))}

                {/* Mini Cue Stick Handle that slides down as you pull */}
                <div
                  className="pointer-events-none absolute flex flex-col items-center"
                  style={{
                    top: `${Math.min(72, Math.round(powerRatio * 72))}%`,
                    transform: 'translateY(6px)',
                  }}
                >
                  <div className="h-2.5 w-2.5 rounded-t-sm bg-sky-400" />
                  <div className="h-2 w-2.5 bg-white" />
                  <div className="h-16 w-2.5 bg-gradient-to-b from-amber-200 to-amber-600" />
                  <div className="h-1.5 w-3 bg-[#FACC15]" />
                  <div className="h-20 w-3 rounded-b-sm bg-gradient-to-b from-zinc-800 to-black border-x border-yellow-500/30" />
                </div>
              </div>

              <div className="mt-1.5 text-center font-mono text-[11px] font-black text-white tabular-nums">
                {Math.round(powerRatio * 100)}%
              </div>
              <div className="text-center text-[9px] font-semibold text-zinc-500 leading-tight">
                {t('sinuca.pullHint')}
              </div>
            </div>

            {/* CENTER: High-DPI Responsive 2D Pool Table Canvas */}
            <div
              className={`relative flex flex-1 items-center justify-center rounded-2xl border border-yellow-500/20 bg-[#08080A] p-1.5 sm:p-2.5 ${
                isPortrait ? 'order-2 max-w-[440px]' : 'order-1'
              }`}
            >
              <canvas
                ref={canvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                style={{ touchAction: 'none' }}
                className={`block select-none rounded-xl shadow-2xl ${
                  canInteract
                    ? placingCueMode
                      ? 'cursor-move'
                      : 'cursor-crosshair'
                    : 'cursor-default'
                } ${
                  isPortrait
                    ? 'max-h-[72vh] w-auto max-w-full aspect-[576/1076]'
                    : 'w-full max-w-[880px] aspect-[1076/576]'
                }`}
              />

              {/* Victory / Defeat Overlay */}
              {gameState.winner && (
                <div className="absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-black/82 p-4 backdrop-blur-sm">
                  <div className="w-full max-w-sm rounded-2xl border border-yellow-500/50 bg-[#0D0D0F] p-6 text-center shadow-2xl">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-yellow-500/40 bg-yellow-500/15">
                      <Trophy className="h-7 w-7 text-[#FACC15]" />
                    </div>
                    <h3 className="mt-3 text-xl font-black text-white uppercase">
                      {gameState.winner === mySide ? t('sinuca.youWon') : t('sinuca.youLost')}
                    </h3>
                    <p className="mt-1 text-xs font-semibold text-zinc-400">
                      {gameState.winReason === 'eight_ball_win'
                        ? t('sinuca.winReasonEightBall')
                        : gameState.winReason === 'early_eight'
                          ? t('sinuca.winReasonEarlyEight')
                          : gameState.winReason === 'scratch_on_eight'
                            ? t('sinuca.winReasonScratchEight')
                            : gameState.winReason === 'foul_on_eight'
                              ? t('sinuca.winReasonFoulEight')
                              : gameState.winReason === 'wo'
                                ? t('sinuca.winReasonWo')
                                : t('sinuca.winReasonResign')}
                    </p>

                    {payoutBanner && (
                      <div className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3 py-2 text-xs font-black text-emerald-300">
                        <Sparkles className="h-4 w-4 shrink-0" />
                        <span>{payoutBanner}</span>
                      </div>
                    )}

                    <div className="mt-5 flex flex-col gap-2">
                      {isAiMatch ? (
                        <button
                          type="button"
                          onClick={handleStartPracticeAi}
                          className="w-full rounded-xl bg-[#FACC15] px-4 py-2.5 text-xs font-black text-black uppercase transition hover:brightness-110"
                        >
                          {t('game.playAgain')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleLeaveFinished}
                          className="w-full rounded-xl bg-[#FACC15] px-4 py-2.5 text-xs font-black text-black uppercase transition hover:brightness-110"
                        >
                          {t('sinuca.backToLobby')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onBack}
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2 text-xs font-bold text-zinc-300 hover:border-zinc-700"
                      >
                        {t('common.back')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT SIDE TRAY: Pocketed Balls Rail (visible on sm+ or beside portrait table) */}
            <div className="order-3 hidden w-11 shrink-0 flex-col items-center gap-1.5 rounded-2xl border border-zinc-800 bg-[#0D0D0F] py-2.5 sm:flex">
              <div className="text-[9px] font-bold tracking-wider text-zinc-500 uppercase">
                {gameState.pocketedOrder.length}/15
              </div>
              <div className="flex flex-1 flex-col items-center gap-1 overflow-y-auto px-1">
                {gameState.pocketedOrder.length === 0 ? (
                  <div className="my-auto text-[10px] font-bold text-zinc-700">—</div>
                ) : (
                  gameState.pocketedOrder.map((id) => <MiniPoolBall key={id} id={id} size="md" />)
                )}
              </div>
            </div>
          </div>

          {/* Bottom Match Metadata Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-[#0D0D0F] px-3.5 py-2 text-[11px] text-zinc-400">
            <div className="flex items-center gap-2">
              <Wallet className="h-3.5 w-3.5 text-[#FACC15]" />
              <span>
                {isAiMatch ? t('sinuca.practiceModeLabel') : t('sinuca.realMatchLabel')}
              </span>
              {!isAiMatch && activeMatch && (
                <>
                  <span>·</span>
                  <span className="font-mono font-bold text-zinc-300">
                    {activeMatch.board_state.meta.roomCode}
                  </span>
                </>
              )}
            </div>
            <div>{t('sinuca.antiStallNote')}</div>
          </div>
        </div>
      )}

      {/* Official 8-Ball Pool Rules Modal */}
      {showRulesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-yellow-500/35 bg-[#0D0D0F] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-base font-black text-[#FACC15] uppercase">
                {t('sinuca.rulesTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setShowRulesModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-900 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="mt-4 space-y-2.5 text-xs leading-relaxed text-zinc-300">
              <li>• {t('sinuca.rule1')}</li>
              <li>• {t('sinuca.rule2')}</li>
              <li>• {t('sinuca.rule3')}</li>
              <li>• {t('sinuca.rule4')}</li>
              <li>• {t('sinuca.rule5')}</li>
            </ul>
            <button
              type="button"
              onClick={() => setShowRulesModal(false)}
              className="mt-5 w-full rounded-xl bg-[#FACC15] py-2.5 text-xs font-black text-black uppercase hover:brightness-110"
            >
              {t('common.close')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
