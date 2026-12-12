import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  Clock,
  Copy,
  Crown,
  Dices,
  Flag,
  Globe,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import {
  computeGlobalPayoutBreakdownCents,
  formatDualGlobalCents,
  getGlobalMinStakeCents,
  getGlobalStakePresets,
  sanitizeGlobalRate,
} from '../lib/globalBetting';
import { useI18n } from '../lib/i18n';
import { notifyRegisteredPlayersRoomCreated } from '../lib/inviteEmail';
import { ludoAudio } from '../lib/ludoAudio';
import {
  LUDO_BASE_SLOTS,
  LUDO_HOME_STRETCH,
  LUDO_MAIN_TRACK,
  LUDO_MAX_TIMEOUTS_WO,
  LUDO_STAR_TRACK_INDICES,
  LUDO_TURN_DURATION_SEC,
  type LudoCoord,
  type LudoGameState,
  type LudoLegalMove,
  type LudoSide,
  applyLudoDiceRoll,
  applyLudoPawnMove,
  applyLudoTurnTimeout,
  chooseSmartLudoMove,
  countFinishedPawns,
  createInitialLudoState,
  getLegalLudoMoves,
  getPawnBoardCoord,
  opponentSideOf,
  rollCryptographicDie,
} from '../lib/ludoEngine';
import {
  type LudoMatchRow,
  type LudoRealtimeHandle,
  cancelWaitingLudoMatch,
  commitLudoMatchState,
  createLudoMatch,
  fetchLudoMatchByIdOrCode,
  fetchOpenLudoMatches,
  finishLudoMatchStatus,
  joinLudoMatch,
  payoutLudoMatchWinner,
  refundLudoStakeRpc,
  subscribeToLudoMatch,
  subscribeToOpenLudoMatches,
} from '../lib/ludoSupabase';
import { entrarNaPartida } from '../lib/matchEntry';
import { countryCodeToFlag } from '../lib/turkishDraughtsI18n';
import type { User } from '../types';

interface LudoGameProps {
  user: User | null;
  token?: string | null;
  autoJoinCode?: string | null;
  autoCreateStakeCents?: number | null;
  onAutoActionConsumed?: () => void;
  onBack: () => void;
  onRequireLogin: () => void;
  onRequireRules?: () => void;
  onOpenWallet: () => void;
  onBalanceChanged: (newBalanceCents: number) => void;
  onRefreshUser: () => void;
}

type LudoScreenPhase = 'lobby' | 'waiting' | 'playing';

const PIP_LAYOUTS: Record<number, Array<[number, number]>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

const LudoDieFace: React.FC<{
  value: number | null;
  rolling: boolean;
  accent: LudoSide;
}> = ({ value, rolling, accent }) => {
  const face = value && value >= 1 && value <= 6 ? value : 6;
  const pips = PIP_LAYOUTS[face] || PIP_LAYOUTS[6];
  const isGold = accent === 'gold';

  return (
    <div
      className={`relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 shadow-xl transition-transform duration-200 ${
        rolling ? 'animate-spin scale-110' : 'scale-100'
      } ${
        isGold
          ? 'border-[#FACC15] bg-gradient-to-br from-[#1D1A10] to-[#0A0A0D] shadow-[0_0_24px_rgba(250,204,21,0.28)]'
          : 'border-red-500/80 bg-gradient-to-br from-[#231013] to-[#0A0A0D] shadow-[0_0_24px_rgba(239,68,68,0.28)]'
      }`}
    >
      <svg viewBox="0 0 100 100" className="h-14 w-14">
        {pips.map(([cx, cy], idx) => (
          <circle
            key={idx}
            cx={cx}
            cy={cy}
            r={value ? 9.5 : 8}
            fill={isGold ? '#FACC15' : '#F87171'}
            opacity={value ? 1 : 0.35}
          />
        ))}
      </svg>
    </div>
  );
};

export const LudoGame: React.FC<LudoGameProps> = ({
  user,
  token = null,
  autoJoinCode = null,
  autoCreateStakeCents = null,
  onAutoActionConsumed,
  onBack,
  onRequireLogin,
  onRequireRules,
  onOpenWallet,
  onBalanceChanged,
  onRefreshUser,
}) => {
  const { currency, exchangeRate, usdRates, formatMoney } = useCurrency();
  const { countryCode, t } = useI18n();
  const liveRate = sanitizeGlobalRate(exchangeRate);

  const stakePresets = useMemo(
    () => getGlobalStakePresets(currency, liveRate, usdRates),
    [currency, liveRate, usdRates],
  );
  const minStakeInfo = useMemo(
    () => getGlobalMinStakeCents(currency, liveRate, usdRates),
    [currency, liveRate, usdRates],
  );

  const [selectedStakeCents, setSelectedStakeCents] = useState<number>(
    minStakeInfo.canonicalBrlMinCents,
  );
  const [phase, setPhase] = useState<LudoScreenPhase>('lobby');
  const [isAiMatch, setIsAiMatch] = useState(false);
  const [openMatches, setOpenMatches] = useState<LudoMatchRow[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showWalletCta, setShowWalletCta] = useState(false);

  const [activeMatch, setActiveMatch] = useState<LudoMatchRow | null>(null);
  const [gameState, setGameState] = useState<LudoGameState>(createInitialLudoState);
  const [diceRolling, setDiceRolling] = useState(false);
  const [hoveredPawnIndex, setHoveredPawnIndex] = useState<number | null>(null);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(LUDO_TURN_DURATION_SEC);
  const [muted, setMuted] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [payoutBanner, setPayoutBanner] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const realtimeHandleRef = useRef<LudoRealtimeHandle | null>(null);
  const paidBrlByMatchRef = useRef<Map<string, number>>(new Map());
  const rewardedMatchIdsRef = useRef<Set<string>>(new Set());
  const prevMoveCountRef = useRef<number>(0);
  const lastTickSecRef = useRef<number>(LUDO_TURN_DURATION_SEC);
  const timeoutLockRef = useRef<boolean>(false);
  const autoConsumedRef = useRef<boolean>(false);
  const turnDeadlineRef = useRef<number>(Date.now() + LUDO_TURN_DURATION_SEC * 1000);

  useEffect(() => {
    ludoAudio.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    const matchesPreset = stakePresets.some(
      (p) => Math.abs(p.canonicalBrlCents - selectedStakeCents) <= 2,
    );
    if (selectedStakeCents < minStakeInfo.canonicalBrlMinCents - 2 || !matchesPreset) {
      setSelectedStakeCents(minStakeInfo.canonicalBrlMinCents);
    }
  }, [currency, liveRate, minStakeInfo.canonicalBrlMinCents, selectedStakeCents, stakePresets]);

  const loadLobbyMatches = useCallback(async (silent = false) => {
    if (!silent) setLoadingRooms(true);
    const { matches } = await fetchOpenLudoMatches();
    setOpenMatches(matches);
    if (!silent) setLoadingRooms(false);
  }, []);

  useEffect(() => {
    if (phase !== 'lobby') return;
    void loadLobbyMatches(false);
    const unsub = subscribeToOpenLudoMatches(() => {
      void loadLobbyMatches(true);
    });
    const poll = window.setInterval(() => {
      void loadLobbyMatches(true);
    }, 9000);
    return () => {
      unsub();
      window.clearInterval(poll);
    };
  }, [phase, loadLobbyMatches]);

  const mySide: LudoSide = useMemo(() => {
    if (isAiMatch) return 'gold';
    if (activeMatch && user && activeMatch.player2_id === user.id) return 'crimson';
    return 'gold';
  }, [isAiMatch, activeMatch, user]);

  const isBoardFlipped = mySide === 'crimson';

  const isMyTurn = useMemo(() => {
    if (phase !== 'playing' || gameState.winner) return false;
    if (isAiMatch) return gameState.currentTurn === 'gold';
    if (!activeMatch || activeMatch.status !== 'playing') return false;
    return gameState.currentTurn === mySide;
  }, [phase, gameState.winner, gameState.currentTurn, isAiMatch, activeMatch, mySide]);

  const legalMoves: LudoLegalMove[] = useMemo(() => {
    if (!isMyTurn || gameState.turnPhase !== 'move') return [];
    return getLegalLudoMoves(gameState, mySide, gameState.diceValue);
  }, [isMyTurn, gameState, mySide]);

  const movablePawnSet = useMemo(() => {
    const set = new Set<number>();
    for (const m of legalMoves) set.add(m.pawnIndex);
    return set;
  }, [legalMoves]);

  const hoveredMove = useMemo(() => {
    if (hoveredPawnIndex === null) return null;
    return legalMoves.find((m) => m.pawnIndex === hoveredPawnIndex) || null;
  }, [hoveredPawnIndex, legalMoves]);

  const finishedCounts = useMemo(() => countFinishedPawns(gameState), [gameState]);

  const resetLocalTurnClock = useCallback(() => {
    turnDeadlineRef.current = Date.now() + LUDO_TURN_DURATION_SEC * 1000;
    lastTickSecRef.current = LUDO_TURN_DURATION_SEC;
    timeoutLockRef.current = false;
    setTurnSecondsLeft(LUDO_TURN_DURATION_SEC);
  }, []);

  const announceEvent = useCallback(
    (incoming: LudoGameState) => {
      const ev = incoming.lastEvent;
      if (!ev) return;
      if (ev.kind === 'win') {
        ludoAudio.playVictory();
        setStatusBanner(null);
      } else if (ev.kind === 'finish') {
        ludoAudio.playFinishPawn();
        setStatusBanner(t('ludo.eventFinishedPawn'));
      } else if (ev.kind === 'capture') {
        ludoAudio.playCapture();
        setStatusBanner(t('ludo.eventCaptured'));
      } else if (ev.kind === 'no_moves') {
        setStatusBanner(t('ludo.eventNoMoves', { dice: ev.dice ?? '-' }));
      } else if (ev.kind === 'auto_timeout') {
        ludoAudio.playMove();
        setStatusBanner(t('ludo.eventAutoMove'));
      } else if (ev.kind === 'roll') {
        ludoAudio.playDiceRoll();
        if (ev.dice === 6) {
          setStatusBanner(t('ludo.eventRolledSix'));
        } else {
          setStatusBanner(null);
        }
      } else if (ev.kind === 'move') {
        ludoAudio.playMove();
        if (ev.bonusRoll) {
          setStatusBanner(t('ludo.eventExtraRoll'));
        } else {
          setStatusBanner(null);
        }
      }
    },
    [t],
  );

  // Realtime sync for active online Ludo match
  const activeMatchId = activeMatch?.id ?? null;

  useEffect(() => {
    if (!activeMatchId || isAiMatch) return;

    const handle = subscribeToLudoMatch(activeMatchId, (updated) => {
      const incoming = updated.board_state.state;
      // Ignore stale broadcasts with older moveCount
      if (incoming.moveCount < prevMoveCountRef.current && updated.status === 'playing') {
        return;
      }

      setActiveMatch(updated);
      if (incoming.moveCount > prevMoveCountRef.current) {
        prevMoveCountRef.current = incoming.moveCount;
        announceEvent(incoming);
        resetLocalTurnClock();
      }
      setGameState(incoming);
      setHoveredPawnIndex(null);

      if (updated.status === 'playing' && phase === 'waiting') {
        setPhase('playing');
        resetLocalTurnClock();
      } else if (updated.status === 'finished') {
        setPhase('playing');
        onRefreshUser();
      } else if (updated.status === 'cancelled') {
        setActiveMatch(null);
        setPhase('lobby');
      }
    });

    realtimeHandleRef.current = handle;
    return () => {
      handle.unsubscribe();
      realtimeHandleRef.current = null;
    };
  }, [activeMatchId, isAiMatch, phase, announceEvent, resetLocalTurnClock, onRefreshUser]);

  // Automatic winner payout in Supabase when online match finishes
  useEffect(() => {
    if (isAiMatch || !activeMatch || !user || !gameState.winner) return;
    const winnerId =
      gameState.winner === 'gold' ? activeMatch.player1_id : activeMatch.player2_id;
    if (!winnerId || winnerId !== user.id) return;
    if (rewardedMatchIdsRef.current.has(activeMatch.id)) return;
    rewardedMatchIdsRef.current.add(activeMatch.id);

    const stakeBrlCents = activeMatch.board_state.meta.stakeBrlCents || 200;
    void (async () => {
      const res = await payoutLudoMatchWinner({
        matchId: activeMatch.id,
        winnerEmail: user.email,
        stakeBrlCents,
      });
      if (res.ok) {
        if (res.newBalanceCents !== null) {
          onBalanceChanged(res.newBalanceCents);
        }
        onRefreshUser();
        const dual = formatDualGlobalCents(
          res.winnerPayoutBrlCents,
          currency,
          liveRate,
          usdRates,
        );
        setPayoutBanner(t('ludo.payoutCredited', { amount: dual.primary }));
      }
    })();
  }, [
    isAiMatch,
    activeMatch,
    user,
    gameState.winner,
    currency,
    liveRate,
    usdRates,
    onBalanceChanged,
    onRefreshUser,
    t,
  ]);

  const commitStateChange = useCallback(
    async (nextState: LudoGameState, expectedTurn: LudoSide, resetClock = true) => {
      prevMoveCountRef.current = nextState.moveCount;
      setGameState(nextState);
      announceEvent(nextState);
      if (resetClock) {
        resetLocalTurnClock();
      }

      if (isAiMatch || !activeMatch) return;

      const winnerId =
        nextState.winner === 'gold'
          ? activeMatch.player1_id
          : nextState.winner === 'crimson'
            ? activeMatch.player2_id
            : null;

      const res = await commitLudoMatchState({
        matchId: activeMatch.id,
        expectedTurn,
        nextState,
        meta: activeMatch.board_state.meta,
        winnerId,
        resetTurnClock: resetClock,
      });

      if (res.ok && res.match) {
        setActiveMatch(res.match);
        realtimeHandleRef.current?.broadcastState(res.match);
      }
    },
    [isAiMatch, activeMatch, announceEvent, resetLocalTurnClock],
  );

  // Manual Roll Dice
  const handleRollDice = useCallback(async () => {
    if (!isMyTurn || gameState.turnPhase !== 'roll' || diceRolling || gameState.winner) return;

    setDiceRolling(true);
    ludoAudio.playDiceRoll();
    const rolled = rollCryptographicDie();
    const expectedTurn = gameState.currentTurn;

    window.setTimeout(() => {
      setDiceRolling(false);
      const { nextState } = applyLudoDiceRoll(gameState, rolled, { wasAuto: false });
      void commitStateChange(nextState, expectedTurn, true);
    }, 340);
  }, [isMyTurn, gameState, diceRolling, commitStateChange]);

  // Manual Pawn Move
  const handleMovePawn = useCallback(
    async (pawnIndex: number) => {
      if (!isMyTurn || gameState.turnPhase !== 'move' || diceRolling || gameState.winner) return;
      if (!movablePawnSet.has(pawnIndex)) return;

      const expectedTurn = gameState.currentTurn;
      const { nextState, move } = applyLudoPawnMove(gameState, pawnIndex, { wasAuto: false });
      if (!move) return;
      setHoveredPawnIndex(null);
      await commitStateChange(nextState, expectedTurn, true);
    },
    [isMyTurn, gameState, diceRolling, movablePawnSet, commitStateChange],
  );

  // 15-Second Turn Timer with Anti-Stall Auto-Roll & Auto-Move (3 consecutive timeouts = W.O.)
  useEffect(() => {
    if (phase !== 'playing' || gameState.winner) return;

    const interval = window.setInterval(() => {
      const remainingMs = Math.max(0, turnDeadlineRef.current - Date.now());
      const sec = Math.ceil(remainingMs / 1000);
      setTurnSecondsLeft(sec);

      if (sec <= 5 && sec > 0 && sec !== lastTickSecRef.current) {
        lastTickSecRef.current = sec;
        ludoAudio.playTick();
      }

      if (remainingMs <= 0 && !timeoutLockRef.current) {
        // Trigger auto-timeout if it's our turn (or host fallback 2s later in case opponent disconnected)
        const shouldActNow = isMyTurn || isAiMatch;
        if (!shouldActNow) return;

        timeoutLockRef.current = true;
        const expectedTurn = gameState.currentTurn;
        const { nextState } = applyLudoTurnTimeout(gameState);
        void commitStateChange(nextState, expectedTurn, true);
      }
    }, 250);

    return () => window.clearInterval(interval);
  }, [phase, gameState, isMyTurn, isAiMatch, commitStateChange]);

  // Opponent disconnect safety guard: if opponent's clock is > 3s past zero in online mode, execute auto-timeout for them
  useEffect(() => {
    if (phase !== 'playing' || isAiMatch || !activeMatch || gameState.winner || isMyTurn) return;
    const guard = window.setInterval(() => {
      const overdueMs = Date.now() - turnDeadlineRef.current;
      if (overdueMs >= 2500 && !timeoutLockRef.current) {
        timeoutLockRef.current = true;
        const expectedTurn = gameState.currentTurn;
        const { nextState } = applyLudoTurnTimeout(gameState);
        void commitStateChange(nextState, expectedTurn, true);
      }
    }, 800);
    return () => window.clearInterval(guard);
  }, [phase, isAiMatch, activeMatch, gameState, isMyTurn, commitStateChange]);

  // AI Bot turn loop for solo practice mode
  useEffect(() => {
    if (!isAiMatch || phase !== 'playing' || gameState.winner || gameState.currentTurn !== 'crimson') {
      return;
    }

    if (gameState.turnPhase === 'roll') {
      const timer = window.setTimeout(() => {
        setDiceRolling(true);
        ludoAudio.playDiceRoll();
        const rolled = rollCryptographicDie();
        window.setTimeout(() => {
          setDiceRolling(false);
          const { nextState } = applyLudoDiceRoll(gameState, rolled, { wasAuto: false });
          prevMoveCountRef.current = nextState.moveCount;
          setGameState(nextState);
          announceEvent(nextState);
          resetLocalTurnClock();
        }, 360);
      }, 650);
      return () => window.clearTimeout(timer);
    }

    if (gameState.turnPhase === 'move') {
      const timer = window.setTimeout(() => {
        const smart = chooseSmartLudoMove(gameState);
        if (!smart) return;
        const { nextState } = applyLudoPawnMove(gameState, smart.pawnIndex, { wasAuto: false });
        prevMoveCountRef.current = nextState.moveCount;
        setGameState(nextState);
        announceEvent(nextState);
        resetLocalTurnClock();
      }, 650);
      return () => window.clearTimeout(timer);
    }
  }, [isAiMatch, phase, gameState, announceEvent, resetLocalTurnClock]);

  // Create Online Ludo Room (multi-currency real balance via entrarNaPartida)
  const handleCreateOnlineMatch = useCallback(
    async (overrideStakeCents?: number) => {
      setErrorMsg(null);
      setShowWalletCta(false);
      if (busyAction) return;

      const desiredStake = overrideStakeCents ?? selectedStakeCents;
      setBusyAction(true);
      setPayoutBanner(null);

      const entry = await entrarNaPartida({
        gameId: 'ludo',
        gameLabel: t('games.ludo.short'),
        action: 'create',
        user,
        token,
        currency,
        exchangeRate: liveRate,
        usdRates,
        stakeBrlCents: desiredStake,
        debitViaSupabase: true,
        requireRules: true,
        onRequireLogin,
        onRequireRules,
        onOpenWallet,
        onBalanceChanged,
        onRefreshUser,
      });

      if (!entry.ok) {
        setBusyAction(false);
        setErrorMsg(entry.error || t('game.insufficientBalance', { amount: entry.displayLabel }));
        setShowWalletCta(Boolean(entry.insufficient));
        return;
      }

      const { match, error: createErr } = await createLudoMatch({
        userId: user!.id,
        username: user!.name || 'Player',
        countryCode: countryCode || user!.countryCode || 'BR',
        avatarUrl: user!.avatarUrl,
        stakeBrlCents: entry.chargedBrlCents,
        displayCurrency: currency,
        exchangeRate: liveRate,
      });

      if (createErr || !match) {
        const refund = await refundLudoStakeRpc({
          email: user!.email,
          amountBrl: entry.chargedBrlAmount,
        });
        if (refund.newBalanceCents !== null) {
          onBalanceChanged(refund.newBalanceCents);
        } else {
          onRefreshUser();
        }
        setBusyAction(false);
        setErrorMsg(createErr || t('ludo.createRoomError'));
        return;
      }

      paidBrlByMatchRef.current.set(match.id, entry.chargedBrlAmount);
      void notifyRegisteredPlayersRoomCreated({
        senderUserId: user!.id,
        senderName: user!.name || 'Player',
        gameType: 'ludo',
        gameName: t('games.ludo.short'),
        roomCode: match.board_state.meta.roomCode,
        stakeBrlCents: entry.chargedBrlCents,
      });

      prevMoveCountRef.current = 0;
      setIsAiMatch(false);
      setActiveMatch(match);
      setGameState(match.board_state.state);
      setStatusBanner(null);
      setPhase('waiting');
      setBusyAction(false);
    },
    [
      busyAction,
      selectedStakeCents,
      user,
      token,
      currency,
      liveRate,
      usdRates,
      countryCode,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
      onBalanceChanged,
      onRefreshUser,
      t,
    ],
  );

  // Join Online Ludo Match
  const handleJoinOnlineMatch = useCallback(
    async (target: LudoMatchRow) => {
      setErrorMsg(null);
      setShowWalletCta(false);
      if (busyAction) return;

      if (user && target.player1_id === user.id) {
        setIsAiMatch(false);
        setActiveMatch(target);
        setGameState(target.board_state.state);
        prevMoveCountRef.current = target.board_state.state.moveCount;
        resetLocalTurnClock();
        setPhase(target.status === 'playing' ? 'playing' : 'waiting');
        return;
      }

      const roomStakeBrlCents = target.board_state.meta.stakeBrlCents || 200;
      const roomRate = target.board_state.meta.exchangeRate || liveRate;

      setBusyAction(true);
      setPayoutBanner(null);

      const entry = await entrarNaPartida({
        gameId: 'ludo',
        gameLabel: t('games.ludo.short'),
        action: 'join',
        user,
        token,
        currency,
        exchangeRate: roomRate,
        usdRates,
        stakeBrlCents: roomStakeBrlCents,
        debitViaSupabase: true,
        requireRules: true,
        roomCode: target.board_state.meta.roomCode,
        onRequireLogin,
        onRequireRules,
        onOpenWallet,
        onBalanceChanged,
        onRefreshUser,
      });

      if (!entry.ok) {
        setBusyAction(false);
        setErrorMsg(entry.error || t('game.insufficientJoin'));
        setShowWalletCta(Boolean(entry.insufficient));
        return;
      }

      const { match, error: joinErr } = await joinLudoMatch({
        match: target,
        userId: user!.id,
        username: user!.name || 'Player 2',
        countryCode: countryCode || user!.countryCode || 'US',
        avatarUrl: user!.avatarUrl,
      });

      if (joinErr || !match) {
        const refund = await refundLudoStakeRpc({
          email: user!.email,
          amountBrl: entry.chargedBrlAmount,
        });
        if (refund.newBalanceCents !== null) {
          onBalanceChanged(refund.newBalanceCents);
        } else {
          onRefreshUser();
        }
        setBusyAction(false);
        setErrorMsg(joinErr || t('ludo.joinRoomError'));
        void loadLobbyMatches(true);
        return;
      }

      paidBrlByMatchRef.current.set(match.id, entry.chargedBrlAmount);
      prevMoveCountRef.current = match.board_state.state.moveCount;
      setIsAiMatch(false);
      setActiveMatch(match);
      setGameState(match.board_state.state);
      setStatusBanner(null);
      resetLocalTurnClock();
      setPhase('playing');
      setBusyAction(false);
    },
    [
      busyAction,
      user,
      token,
      currency,
      liveRate,
      usdRates,
      countryCode,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
      onBalanceChanged,
      onRefreshUser,
      resetLocalTurnClock,
      loadLobbyMatches,
      t,
    ],
  );

  // Handle deep-link / OpenRoomsHub auto-create or auto-join
  useEffect(() => {
    if (autoConsumedRef.current) return;
    if (autoCreateStakeCents && autoCreateStakeCents >= 200) {
      autoConsumedRef.current = true;
      setSelectedStakeCents(autoCreateStakeCents);
      onAutoActionConsumed?.();
      void handleCreateOnlineMatch(autoCreateStakeCents);
      return;
    }
    if (autoJoinCode && autoJoinCode.trim()) {
      autoConsumedRef.current = true;
      onAutoActionConsumed?.();
      void (async () => {
        const found = await fetchLudoMatchByIdOrCode(autoJoinCode);
        if (found) {
          await handleJoinOnlineMatch(found);
        } else {
          setErrorMsg(t('ludo.roomNotFound'));
        }
      })();
    }
  }, [
    autoCreateStakeCents,
    autoJoinCode,
    onAutoActionConsumed,
    handleCreateOnlineMatch,
    handleJoinOnlineMatch,
    t,
  ]);

  async function handleJoinByCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCodeInput.trim();
    if (!code) return;
    setErrorMsg(null);
    const found = await fetchLudoMatchByIdOrCode(code);
    if (!found) {
      setErrorMsg(t('ludo.roomNotFound'));
      return;
    }
    await handleJoinOnlineMatch(found);
  }

  async function handleCancelWaitingRoom() {
    if (!activeMatch || !user || busyAction) return;
    setBusyAction(true);
    const cancelled = await cancelWaitingLudoMatch(activeMatch.id, user.id);
    const paidBrl =
      paidBrlByMatchRef.current.get(activeMatch.id) ??
      Number(((activeMatch.board_state.meta.stakeBrlCents || 200) / 100).toFixed(2));
    paidBrlByMatchRef.current.delete(activeMatch.id);

    if (cancelled && paidBrl > 0 && user.email) {
      const refund = await refundLudoStakeRpc({ email: user.email, amountBrl: paidBrl });
      if (refund.newBalanceCents !== null) {
        onBalanceChanged(refund.newBalanceCents);
      } else {
        onRefreshUser();
      }
    }

    setActiveMatch(null);
    setPhase('lobby');
    setBusyAction(false);
    void loadLobbyMatches(true);
  }

  async function handleResign() {
    if (gameState.winner) return;
    const winnerSide = opponentSideOf(mySide);
    const resignedState: LudoGameState = {
      ...gameState,
      winner: winnerSide,
      winReason: 'resign',
      moveCount: gameState.moveCount + 1,
      lastEvent: {
        seq: gameState.moveCount + 1,
        side: winnerSide,
        kind: 'win',
      },
    };
    prevMoveCountRef.current = resignedState.moveCount;
    setGameState(resignedState);

    if (!isAiMatch && activeMatch) {
      const winnerId =
        winnerSide === 'gold' ? activeMatch.player1_id : activeMatch.player2_id;
      if (winnerId) {
        await finishLudoMatchStatus({
          matchId: activeMatch.id,
          winnerId,
          nextState: resignedState,
          meta: activeMatch.board_state.meta,
        });
        realtimeHandleRef.current?.broadcastState({
          ...activeMatch,
          status: 'finished',
          winner_id: winnerId,
          board_state: { state: resignedState, meta: activeMatch.board_state.meta },
        });
      }
    }
  }

  function handleStartPracticeAi() {
    setErrorMsg(null);
    setShowWalletCta(false);
    setPayoutBanner(null);
    setStatusBanner(null);
    setIsAiMatch(true);
    setActiveMatch(null);
    const fresh = createInitialLudoState();
    prevMoveCountRef.current = 0;
    setGameState(fresh);
    resetLocalTurnClock();
    setPhase('playing');
  }

  function mapCoordForView(coord: LudoCoord): LudoCoord {
    if (!isBoardFlipped) return coord;
    return { row: 14 - coord.row, col: 14 - coord.col };
  }

  // Group all 8 pawns by visual coordinate so overlapping pawns receive clean micro-offsets
  const renderedPawns = useMemo(() => {
    const items: Array<{
      side: LudoSide;
      pawnIndex: number;
      progress: number;
      viewCoord: LudoCoord;
      cellKey: string;
      movable: boolean;
    }> = [];

    (['gold', 'crimson'] as const).forEach((side) => {
      gameState.pawns[side].forEach((progress, pawnIndex) => {
        const rawCoord = getPawnBoardCoord(side, pawnIndex, progress);
        const viewCoord = mapCoordForView(rawCoord);
        const cellKey = `${viewCoord.row.toFixed(2)},${viewCoord.col.toFixed(2)}`;
        const movable =
          side === mySide && isMyTurn && gameState.turnPhase === 'move' && movablePawnSet.has(pawnIndex);
        items.push({ side, pawnIndex, progress, viewCoord, cellKey, movable });
      });
    });

    const buckets = new Map<string, typeof items>();
    for (const item of items) {
      const arr = buckets.get(item.cellKey) || [];
      arr.push(item);
      buckets.set(item.cellKey, arr);
    }

    const offsetsByCount: Record<number, Array<[number, number]>> = {
      1: [[0, 0]],
      2: [
        [-1.9, -1.2],
        [1.9, 1.2],
      ],
      3: [
        [-2.0, 1.4],
        [2.0, 1.4],
        [0, -2.0],
      ],
      4: [
        [-1.9, -1.9],
        [1.9, -1.9],
        [-1.9, 1.9],
        [1.9, 1.9],
      ],
    };

    const output: Array<{
      side: LudoSide;
      pawnIndex: number;
      progress: number;
      xPct: number;
      yPct: number;
      movable: boolean;
      scale: number;
    }> = [];

    for (const group of buckets.values()) {
      const count = group.length;
      const pattern = offsetsByCount[Math.min(4, count)] || offsetsByCount[4];
      group.forEach((item, idx) => {
        const [ox, oy] = pattern[idx % pattern.length];
        const cx = item.viewCoord.col * 10 + 5 + ox;
        const cy = item.viewCoord.row * 10 + 5 + oy;
        output.push({
          side: item.side,
          pawnIndex: item.pawnIndex,
          progress: item.progress,
          xPct: (cx / 150) * 100,
          yPct: (cy / 150) * 100,
          movable: item.movable,
          scale: count > 1 ? 0.82 : 1,
        });
      });
    }

    // Render movable pawns on top so they are always easiest to tap
    output.sort((a, b) => Number(a.movable) - Number(b.movable));
    return output;
  }, [gameState.pawns, gameState.turnPhase, isBoardFlipped, mySide, isMyTurn, movablePawnSet]);

  const previewTargetView = useMemo(() => {
    if (!hoveredMove) return null;
    return mapCoordForView(hoveredMove.targetCoord);
  }, [hoveredMove, isBoardFlipped]);

  const activeStakeBrlCents = activeMatch?.board_state.meta.stakeBrlCents ?? selectedStakeCents;
  const activePayoutBreakdown = computeGlobalPayoutBreakdownCents(activeStakeBrlCents, 2);
  const activeStakeDual = formatDualGlobalCents(activeStakeBrlCents, currency, liveRate, usdRates);
  const activePrizeDual = formatDualGlobalCents(
    activePayoutBreakdown.winnerPayoutCents,
    currency,
    liveRate,
    usdRates,
  );

  const player1Label = isAiMatch
    ? user?.name || t('ludo.you')
    : activeMatch?.board_state.meta.player1Name || 'Player 1';
  const player1Flag = isAiMatch
    ? countryCodeToFlag(countryCode || 'BR')
    : countryCodeToFlag(activeMatch?.board_state.meta.player1Country || 'BR');

  const player2Label = isAiMatch
    ? t('ludo.aiOpponent')
    : activeMatch?.board_state.meta.player2Name || t('ludo.waitingOpponentShort');
  const player2Flag = isAiMatch
    ? '🤖'
    : countryCodeToFlag(activeMatch?.board_state.meta.player2Country || 'US');

  const topPlayerSide: LudoSide = isBoardFlipped ? 'gold' : 'crimson';
  const bottomPlayerSide: LudoSide = isBoardFlipped ? 'crimson' : 'gold';
  const topPlayerName = topPlayerSide === 'gold' ? player1Label : player2Label;
  const topPlayerFlag = topPlayerSide === 'gold' ? player1Flag : player2Flag;
  const bottomPlayerName = bottomPlayerSide === 'gold' ? player1Label : player2Label;
  const bottomPlayerFlag = bottomPlayerSide === 'gold' ? player1Flag : player2Flag;

  const didIWin = Boolean(gameState.winner && gameState.winner === mySide);

  return (
    <section className="mx-auto max-w-6xl px-4 pt-6 pb-28 sm:px-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (phase === 'waiting') {
                void handleCancelWaitingRoom();
              } else if (phase === 'playing' && !gameState.winner && isAiMatch) {
                setPhase('lobby');
              } else {
                onBack();
              }
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 transition-colors hover:border-[#FACC15]/60 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4 text-[#FACC15]" />
            <span>{t('game.back')}</span>
          </button>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-wide text-white uppercase sm:text-3xl">
              {t('games.ludo.short')} <span className="text-[#FACC15]">1x1</span>
            </h1>
            <p className="text-xs text-zinc-400">{t('ludo.subtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRulesOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 transition-colors hover:border-[#FACC15]/60 hover:text-[#FACC15]"
          >
            <BookOpen className="h-4 w-4 text-[#FACC15]" />
            <span className="hidden sm:inline">{t('nav.rules')}</span>
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-200 transition-colors hover:border-[#FACC15]/60 hover:text-[#FACC15]"
          >
            {muted ? <VolumeX className="h-4 w-4 text-zinc-500" /> : <Volume2 className="h-4 w-4 text-[#FACC15]" />}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/50 bg-red-950/50 px-4 py-3 text-xs font-semibold text-red-200">
          <span>{errorMsg}</span>
          {showWalletCta && (
            <button
              type="button"
              onClick={onOpenWallet}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>{t('wallet.rechargeNow')}</span>
            </button>
          )}
        </div>
      )}

      {/* ==================== PHASE 1: LOBBY ==================== */}
      {phase === 'lobby' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Create Online Room with Multi-Currency Stake */}
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-4">
              <div>
                <h2 className="font-display text-2xl font-extrabold text-[#FACC15] uppercase">
                  {t('game.createRoomTitle', { game: t('games.ludo.short') })}
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t('ludo.lobbyCreateDesc', { min: minStakeInfo.displayLabel })}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                <Globe className="h-3.5 w-3.5" />
                <span>{t('rooms.globalBadge')}</span>
              </span>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between text-xs font-bold text-zinc-300">
                <span>{t('stake.title')}</span>
                {user && (
                  <span className="font-mono-num text-zinc-400">
                    {t('stake.yourBalance')}{' '}
                    <strong className="text-[#FACC15]">{formatMoney(user.balanceCents)}</strong>
                  </span>
                )}
              </div>

              <div
                className={`mt-2.5 grid grid-cols-3 gap-2 ${
                  stakePresets.length === 5 ? 'sm:grid-cols-5' : 'sm:grid-cols-6'
                }`}
              >
                {stakePresets.map((opt) => {
                  const active = Math.abs(selectedStakeCents - opt.canonicalBrlCents) <= 2;
                  return (
                    <button
                      key={`${opt.currency}-${opt.nativeCents}`}
                      type="button"
                      onClick={() => setSelectedStakeCents(opt.canonicalBrlCents)}
                      className={`font-mono-num flex min-h-[54px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-xs font-extrabold transition-colors ${
                        active
                          ? 'border-[#FACC15] bg-[#FACC15] text-black'
                          : 'border-zinc-800 bg-zinc-950 text-white hover:border-zinc-700'
                      }`}
                    >
                      <span>{opt.primaryLabel}</span>
                      <span
                        className={`text-[10px] font-semibold ${
                          active ? 'text-black/75' : 'text-zinc-500'
                        }`}
                      >
                        {opt.secondaryLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs text-zinc-300">
                <span>{t('stake.potBreakdown', { entry: activeStakeDual.combined })}</span>
                <span>
                  {t('stake.winnerPrize')}{' '}
                  <strong className="font-mono-num text-[#FACC15]">{activePrizeDual.primary}</strong>{' '}
                  <span className="text-zinc-500">({activePrizeDual.secondary})</span>
                </span>
              </div>

              <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleCreateOnlineMatch()}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-5 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308] disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  <span>
                    {busyAction
                      ? t('game.creatingRoom')
                      : t('game.createOnlineRoom', { stake: activeStakeDual.primary })}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleStartPracticeAi}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-xs font-extrabold text-zinc-200 uppercase transition-colors hover:border-[#FACC15]/60 hover:text-[#FACC15]"
                >
                  <Bot className="h-4 w-4 text-[#FACC15]" />
                  <span>{t('ludo.practiceAiBtn')}</span>
                </button>
              </div>
            </div>

            {/* Join by Room Code */}
            <form onSubmit={handleJoinByCodeSubmit} className="mt-5 border-t border-zinc-800 pt-4">
              <label className="text-xs font-bold text-zinc-400">{t('game.joinWithCode')}</label>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="LD4X9A"
                  className="min-h-[42px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 font-mono text-sm font-bold text-white uppercase placeholder:text-zinc-600 focus:border-[#FACC15] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busyAction || !joinCodeInput.trim()}
                  className="min-h-[42px] rounded-lg border border-[#FACC15]/50 bg-[#FACC15]/10 px-4 text-xs font-extrabold text-[#FACC15] uppercase hover:bg-[#FACC15] hover:text-black disabled:opacity-40"
                >
                  {t('game.joinBtn')}
                </button>
              </div>
            </form>
          </div>

          {/* Right: Open Supabase Ludo Rooms */}
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-3.5">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#FACC15]" />
                <h2 className="text-sm font-extrabold text-white uppercase">
                  {t('rooms.waitingTables', { count: openMatches.length })}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void loadLobbyMatches(false)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-semibold text-zinc-300 hover:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#FACC15] ${loadingRooms ? 'animate-spin' : ''}`} />
                <span>{t('rooms.refresh')}</span>
              </button>
            </div>

            {loadingRooms ? (
              <div className="mt-4 space-y-2.5">
                {[1, 2].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-xl bg-zinc-900/70" />
                ))}
              </div>
            ) : openMatches.length === 0 ? (
              <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-6 text-center">
                <Dices className="mx-auto h-8 w-8 text-[#FACC15]/70" />
                <p className="mt-2.5 text-sm font-bold text-white">{t('rooms.emptyTitle')}</p>
                <p className="mt-1 text-xs text-zinc-400">{t('rooms.emptyDesc')}</p>
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {openMatches.map((m) => {
                  const isOwn = Boolean(user && m.player1_id === user.id);
                  const dual = formatDualGlobalCents(
                    m.board_state.meta.stakeBrlCents,
                    currency,
                    m.board_state.meta.exchangeRate || liveRate,
                    usdRates,
                  );
                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 transition-colors hover:border-[#FACC15]/50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-base leading-none">
                            {countryCodeToFlag(m.board_state.meta.player1Country)}
                          </span>
                          <span className="truncate text-sm font-bold text-white">
                            {m.board_state.meta.player1Name}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                          <strong className="font-mono-num text-emerald-400">{dual.primary}</strong>
                          <span className="font-mono-num text-[11px] text-zinc-500">
                            ({dual.secondary})
                          </span>
                          <span className="text-zinc-700">·</span>
                          <span className="font-mono text-[11px] text-zinc-500">
                            #{m.board_state.meta.roomCode}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleJoinOnlineMatch(m)}
                        className="min-h-[40px] shrink-0 rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308] disabled:opacity-45"
                      >
                        {isOwn ? t('rooms.yourRoom') : t('rooms.enter')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== PHASE 2: WAITING ROOM ==================== */}
      {phase === 'waiting' && activeMatch && (
        <div className="mx-auto mt-8 max-w-lg rounded-2xl border border-[#FACC15]/40 bg-[#0D0D0F] p-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#FACC15]/40 bg-[#FACC15]/15 text-[#FACC15]">
            <Dices className="h-7 w-7" />
          </div>
          <h2 className="font-display mt-4 text-2xl font-extrabold text-white uppercase">
            {t('ludo.waitingTitle')}
          </h2>
          <p className="mt-1 text-xs text-zinc-400">{t('ludo.waitingDesc')}</p>

          <div className="mt-5 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
            <div className="text-[11px] font-bold text-zinc-400 uppercase">{t('ludo.roomCodeLabel')}</div>
            <div className="mt-1 flex items-center justify-center gap-2">
              <span className="font-mono text-2xl font-extrabold tracking-widest text-[#FACC15]">
                {activeMatch.board_state.meta.roomCode}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(activeMatch.board_state.meta.roomCode);
                  setCopiedCode(true);
                  window.setTimeout(() => setCopiedCode(false), 1800);
                }}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-xs font-bold text-zinc-200 hover:border-[#FACC15]"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedCode ? t('wallet.copiedBtn') : t('profile.copyId')}</span>
              </button>
            </div>
            <div className="mt-3 flex items-center justify-center gap-4 text-xs text-zinc-300">
              <span>
                {t('stake.potBreakdown', { entry: activeStakeDual.primary })}
              </span>
              <span className="text-zinc-600">·</span>
              <span>
                {t('stake.winnerPrize')}{' '}
                <strong className="font-mono-num text-[#FACC15]">{activePrizeDual.primary}</strong>
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleCancelWaitingRoom()}
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-4 text-xs font-extrabold text-red-200 uppercase hover:bg-red-500/25 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
            <span>{t('ludo.cancelRefundBtn')}</span>
          </button>
        </div>
      )}

      {/* ==================== PHASE 3: LIVE 1v1 LUDO MATCH ==================== */}
      {phase === 'playing' && (
        <div className="mt-5 grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Left / Center: Responsive 15x15 Black & Gold Ludo Board */}
          <div className="flex flex-col items-center lg:col-span-7">
            {/* Top Opponent Strip */}
            <div className="mb-2.5 flex w-full max-w-[540px] items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-[#0D0D0F] px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-sm font-extrabold ${
                    topPlayerSide === 'gold'
                      ? 'border-[#FACC15]/50 bg-[#FACC15]/15 text-[#FACC15]'
                      : 'border-red-500/50 bg-red-500/15 text-red-300'
                  }`}
                >
                  {topPlayerFlag}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-extrabold text-white">{topPlayerName}</span>
                    {gameState.currentTurn === topPlayerSide && !gameState.winner && (
                      <span className="text-[11px] font-extrabold text-[#FACC15]">
                        · {t('ludo.playingNow')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-zinc-400 tabular-nums">
                    <span>
                      {t('ludo.finishedCount', { count: finishedCounts[topPlayerSide] })}
                    </span>
                    <span className="text-zinc-600">·</span>
                    <span>
                      W.O. {gameState.consecutiveTimeouts[topPlayerSide]}/{LUDO_MAX_TIMEOUTS_WO}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`h-3 w-3 rounded-full border ${
                      i < finishedCounts[topPlayerSide]
                        ? topPlayerSide === 'gold'
                          ? 'border-[#FACC15] bg-[#FACC15]'
                          : 'border-red-400 bg-red-500'
                        : 'border-zinc-700 bg-zinc-900'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* 15x15 Responsive Board Container */}
            <div className="relative aspect-square w-full max-w-[540px] select-none overflow-hidden rounded-2xl border-2 border-[#FACC15]/45 bg-[#08080B] shadow-[0_20px_60px_rgba(0,0,0,0.85)]">
              <svg
                viewBox="0 0 150 150"
                className="h-full w-full"
                aria-label="Ludo 1x1 Board"
              >
                <defs>
                  <linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#FEF08A" />
                    <stop offset="55%" stopColor="#FACC15" />
                    <stop offset="100%" stopColor="#CA8A04" />
                  </linearGradient>
                  <linearGradient id="crimsonGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#FCA5A5" />
                    <stop offset="50%" stopColor="#EF4444" />
                    <stop offset="100%" stopColor="#991B1B" />
                  </linearGradient>
                </defs>

                {/* Board base background */}
                <rect x="0" y="0" width="150" height="150" fill="#0B0B0F" />

                {/* Inactive Top-Left & Bottom-Right Yards */}
                <rect x="0" y="0" width="60" height="60" fill="#0C0C10" stroke="#22222B" strokeWidth="0.6" />
                <rect x="6" y="6" width="48" height="48" rx="4" fill="#101016" stroke="#1E1E27" strokeWidth="0.5" />
                <line x1="14" y1="14" x2="46" y2="46" stroke="#1B1B24" strokeWidth="0.5" />
                <line x1="46" y1="14" x2="14" y2="46" stroke="#1B1B24" strokeWidth="0.5" />

                <rect x="90" y="90" width="60" height="60" fill="#0C0C10" stroke="#22222B" strokeWidth="0.6" />
                <rect x="96" y="96" width="48" height="48" rx="4" fill="#101016" stroke="#1E1E27" strokeWidth="0.5" />
                <line x1="104" y1="104" x2="136" y2="136" stroke="#1B1B24" strokeWidth="0.5" />
                <line x1="136" y1="104" x2="104" y2="136" stroke="#1B1B24" strokeWidth="0.5" />

                {/* Bottom-Left Active Yard (Always YOUR side!) */}
                <rect
                  x="0"
                  y="90"
                  width="60"
                  height="60"
                  fill={bottomPlayerSide === 'gold' ? '#1B1609' : '#210C10'}
                  stroke={bottomPlayerSide === 'gold' ? '#FACC15' : '#EF4444'}
                  strokeWidth="1.2"
                />
                <rect
                  x="6"
                  y="96"
                  width="48"
                  height="48"
                  rx="5"
                  fill="#0B0B0E"
                  stroke={bottomPlayerSide === 'gold' ? '#FACC15' : '#EF4444'}
                  strokeWidth="0.6"
                  strokeOpacity="0.65"
                />
                {LUDO_BASE_SLOTS[bottomPlayerSide].map((rawSlot, idx) => {
                  const s = mapCoordForView(rawSlot);
                  return (
                    <circle
                      key={`bl-${idx}`}
                      cx={s.col * 10 + 5}
                      cy={s.row * 10 + 5}
                      r="5.5"
                      fill={bottomPlayerSide === 'gold' ? '#1A160B' : '#1E0D11'}
                      stroke={bottomPlayerSide === 'gold' ? '#FACC15' : '#EF4444'}
                      strokeWidth="0.7"
                      strokeOpacity="0.7"
                    />
                  );
                })}

                {/* Top-Right Active Yard (Always OPPONENT side!) */}
                <rect
                  x="90"
                  y="0"
                  width="60"
                  height="60"
                  fill={topPlayerSide === 'gold' ? '#1B1609' : '#210C10'}
                  stroke={topPlayerSide === 'gold' ? '#FACC15' : '#EF4444'}
                  strokeWidth="1.2"
                />
                <rect
                  x="96"
                  y="6"
                  width="48"
                  height="48"
                  rx="5"
                  fill="#0B0B0E"
                  stroke={topPlayerSide === 'gold' ? '#FACC15' : '#EF4444'}
                  strokeWidth="0.6"
                  strokeOpacity="0.65"
                />
                {LUDO_BASE_SLOTS[topPlayerSide].map((rawSlot, idx) => {
                  const s = mapCoordForView(rawSlot);
                  return (
                    <circle
                      key={`tr-${idx}`}
                      cx={s.col * 10 + 5}
                      cy={s.row * 10 + 5}
                      r="5.5"
                      fill={topPlayerSide === 'gold' ? '#1A160B' : '#1E0D11'}
                      stroke={topPlayerSide === 'gold' ? '#FACC15' : '#EF4444'}
                      strokeWidth="0.7"
                      strokeOpacity="0.7"
                    />
                  );
                })}

                {/* 52 Perimeter Track Squares */}
                {LUDO_MAIN_TRACK.map((rawCoord, trackIdx) => {
                  const c = mapCoordForView(rawCoord);
                  const isGoldStart = trackIdx === 0;
                  const isCrimsonStart = trackIdx === 26;
                  const isStar = LUDO_STAR_TRACK_INDICES.has(trackIdx);

                  let fill = '#15151C';
                  let stroke = '#2A2A35';
                  if (isGoldStart) {
                    fill = '#423309';
                    stroke = '#FACC15';
                  } else if (isCrimsonStart) {
                    fill = '#451218';
                    stroke = '#EF4444';
                  } else if (isStar) {
                    fill = '#1D1B14';
                    stroke = '#715E24';
                  }

                  return (
                    <g key={`track-${trackIdx}`}>
                      <rect
                        x={c.col * 10}
                        y={c.row * 10}
                        width="10"
                        height="10"
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isGoldStart || isCrimsonStart ? '0.85' : '0.45'}
                      />
                      {(isStar || isGoldStart || isCrimsonStart) && (
                        <text
                          x={c.col * 10 + 5}
                          y={c.row * 10 + 6.6}
                          textAnchor="middle"
                          fontSize="5.2"
                          fill={
                            isGoldStart
                              ? '#FACC15'
                              : isCrimsonStart
                                ? '#F87171'
                                : '#D4AF37'
                          }
                          opacity="0.9"
                        >
                          ★
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Gold Home Stretch (5 squares) */}
                {LUDO_HOME_STRETCH.gold.map((rawCoord, idx) => {
                  const c = mapCoordForView(rawCoord);
                  return (
                    <rect
                      key={`hg-${idx}`}
                      x={c.col * 10}
                      y={c.row * 10}
                      width="10"
                      height="10"
                      fill="#3B2F0A"
                      stroke="#FACC15"
                      strokeWidth="0.55"
                      strokeOpacity="0.85"
                    />
                  );
                })}

                {/* Crimson Home Stretch (5 squares) */}
                {LUDO_HOME_STRETCH.crimson.map((rawCoord, idx) => {
                  const c = mapCoordForView(rawCoord);
                  return (
                    <rect
                      key={`hc-${idx}`}
                      x={c.col * 10}
                      y={c.row * 10}
                      width="10"
                      height="10"
                      fill="#3F1218"
                      stroke="#EF4444"
                      strokeWidth="0.55"
                      strokeOpacity="0.85"
                    />
                  );
                })}

                {/* Center Finish Sanctuary (3x3 triangles) */}
                <g>
                  {/* Top triangle */}
                  <polygon
                    points="60,60 90,60 75,75"
                    fill={topPlayerSide === 'crimson' ? '#7F1D1D' : '#713F12'}
                    stroke="#FACC15"
                    strokeWidth="0.5"
                  />
                  {/* Bottom triangle */}
                  <polygon
                    points="60,90 90,90 75,75"
                    fill={bottomPlayerSide === 'gold' ? '#854D0E' : '#7F1D1D'}
                    stroke="#FACC15"
                    strokeWidth="0.5"
                  />
                  {/* Left inactive triangle */}
                  <polygon
                    points="60,60 60,90 75,75"
                    fill="#14141B"
                    stroke="#2E2E3A"
                    strokeWidth="0.5"
                  />
                  {/* Right inactive triangle */}
                  <polygon
                    points="90,60 90,90 75,75"
                    fill="#14141B"
                    stroke="#2E2E3A"
                    strokeWidth="0.5"
                  />
                  <circle cx="75" cy="75" r="7" fill="#0B0B0E" stroke="#FACC15" strokeWidth="1" />
                  <text
                    x="75"
                    y="77.2"
                    textAnchor="middle"
                    fontSize="7"
                    fill="#FACC15"
                    fontWeight="bold"
                  >
                    ♛
                  </text>
                </g>

                {/* Destination Target Preview Ring */}
                {previewTargetView && (
                  <rect
                    x={previewTargetView.col * 10 + 0.6}
                    y={previewTargetView.row * 10 + 0.6}
                    width="8.8"
                    height="8.8"
                    rx="1.8"
                    fill="rgba(250,204,21,0.22)"
                    stroke="#FACC15"
                    strokeWidth="1.1"
                  />
                )}
              </svg>

              {/* Interactive Pawn Overlay Buttons (crisp touch targets + smooth transform transitions) */}
              <div className="pointer-events-none absolute inset-0">
                {renderedPawns.map((p) => {
                  const isGold = p.side === 'gold';
                  return (
                    <button
                      key={`${p.side}-${p.pawnIndex}`}
                      type="button"
                      disabled={!p.movable}
                      onMouseEnter={() => p.movable && setHoveredPawnIndex(p.pawnIndex)}
                      onMouseLeave={() => setHoveredPawnIndex(null)}
                      onClick={() => void handleMovePawn(p.pawnIndex)}
                      aria-label={`${p.side} pawn ${p.pawnIndex + 1}`}
                      style={{
                        left: `${p.xPct}%`,
                        top: `${p.yPct}%`,
                        transform: `translate(-50%, -50%) scale(${p.movable ? p.scale * 1.12 : p.scale})`,
                      }}
                      className={`absolute flex h-[6.8%] w-[6.8%] min-h-[24px] min-w-[24px] items-center justify-center rounded-full transition-all duration-200 ${
                        p.movable
                          ? 'pointer-events-auto z-20 cursor-pointer ring-3 ring-white shadow-[0_0_18px_rgba(250,204,21,0.95)] hover:scale-125'
                          : 'pointer-events-none z-10'
                      }`}
                    >
                      {p.movable && (
                        <span className="absolute -inset-1.5 animate-ping rounded-full bg-[#FACC15]/45" />
                      )}
                      <span
                        className={`relative flex h-full w-full items-center justify-center rounded-full border-2 text-[10px] font-black shadow-md ${
                          isGold
                            ? 'border-[#FEF08A] bg-gradient-to-br from-[#FDE047] via-[#EAB308] to-[#854D0E] text-black'
                            : 'border-red-200 bg-gradient-to-br from-[#F87171] via-[#DC2626] to-[#7F1D1D] text-white'
                        }`}
                      >
                        {p.pawnIndex + 1}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Victory Overlay */}
              {gameState.winner && (
                <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/82 p-4 backdrop-blur-sm">
                  <div className="w-full max-w-sm rounded-2xl border-2 border-[#FACC15] bg-[#0D0D0F] p-6 text-center shadow-2xl">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FACC15]/15 text-[#FACC15]">
                      <Trophy className="h-8 w-8" />
                    </div>
                    <h2 className="font-display mt-3 text-3xl font-extrabold text-white uppercase">
                      {didIWin ? t('ludo.youWon') : t('ludo.youLost')}
                    </h2>
                    <p className="mt-1 text-xs text-zinc-300">
                      {gameState.winReason === 'timeout_wo'
                        ? t('ludo.winReasonWo')
                        : gameState.winReason === 'resign'
                          ? t('ludo.winReasonResign')
                          : t('ludo.winReasonAllHome')}
                    </p>

                    {payoutBanner && (
                      <div className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300">
                        {payoutBanner}
                      </div>
                    )}

                    <div className="mt-5 flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveMatch(null);
                          setIsAiMatch(false);
                          setPayoutBanner(null);
                          setPhase('lobby');
                        }}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
                      >
                        <RotateCcw className="h-4 w-4" />
                        <span>{t('game.playAgain')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onBack}
                        className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-xs font-bold text-zinc-300 hover:text-white"
                      >
                        {t('game.backToGames')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Self Strip */}
            <div className="mt-2.5 flex w-full max-w-[540px] items-center justify-between gap-2 rounded-xl border border-[#FACC15]/35 bg-[#0D0D0F] px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-sm font-extrabold ${
                    bottomPlayerSide === 'gold'
                      ? 'border-[#FACC15]/60 bg-[#FACC15]/20 text-[#FACC15]'
                      : 'border-red-500/60 bg-red-500/20 text-red-300'
                  }`}
                >
                  {bottomPlayerFlag}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-extrabold text-white">{bottomPlayerName}</span>
                    {isMyTurn && (
                      <span className="text-[11px] font-extrabold text-[#FACC15]">
                        · {t('ludo.yourTurn')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-zinc-400 tabular-nums">
                    <span>
                      {t('ludo.finishedCount', { count: finishedCounts[bottomPlayerSide] })}
                    </span>
                    <span className="text-zinc-600">·</span>
                    <span>
                      W.O. {gameState.consecutiveTimeouts[bottomPlayerSide]}/{LUDO_MAX_TIMEOUTS_WO}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`h-3 w-3 rounded-full border ${
                      i < finishedCounts[bottomPlayerSide]
                        ? bottomPlayerSide === 'gold'
                          ? 'border-[#FACC15] bg-[#FACC15]'
                          : 'border-red-400 bg-red-500'
                        : 'border-zinc-700 bg-zinc-900'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Right Side Panel: Animated Dice, 15s Countdown, Quick Pawn Actions, Match Info */}
          <div className="space-y-4 lg:col-span-5">
            {/* Turn & Dice Control Card */}
            <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
              {/* Turn Header & 15s Timer */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Crown
                    className={`h-4 w-4 ${
                      gameState.currentTurn === 'gold' ? 'text-[#FACC15]' : 'text-red-400'
                    }`}
                  />
                  <span className="text-sm font-extrabold text-white uppercase">
                    {isMyTurn ? t('ludo.yourTurn') : t('ludo.opponentTurn')}
                  </span>
                </div>

                <div
                  className={`font-mono-num inline-flex items-center gap-1.5 text-sm font-extrabold tabular-nums ${
                    turnSecondsLeft <= 5 ? 'text-red-400' : 'text-[#FACC15]'
                  }`}
                >
                  <Clock className="h-4 w-4" />
                  <span>
                    {t('ludo.timeLeft', { seconds: turnSecondsLeft })}
                  </span>
                </div>
              </div>

              {/* Smooth Countdown Bar */}
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                <div
                  className={`h-full transition-[width] duration-300 ease-linear ${
                    turnSecondsLeft <= 5 ? 'bg-red-500' : 'bg-[#FACC15]'
                  }`}
                  style={{
                    width: `${Math.max(0, Math.min(100, (turnSecondsLeft / LUDO_TURN_DURATION_SEC) * 100))}%`,
                  }}
                />
              </div>

              {/* Die + Roll Button */}
              <div className="mt-5 flex items-center gap-4">
                <LudoDieFace
                  value={gameState.diceValue}
                  rolling={diceRolling}
                  accent={gameState.currentTurn}
                />

                <div className="min-w-0 flex-1">
                  {isMyTurn && gameState.turnPhase === 'roll' ? (
                    <button
                      type="button"
                      disabled={diceRolling}
                      onClick={() => void handleRollDice()}
                      className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-4 text-sm font-extrabold text-black uppercase shadow-[0_0_24px_rgba(250,204,21,0.28)] transition-colors hover:bg-[#EAB308] disabled:opacity-60"
                    >
                      <Dices className="h-5 w-5" />
                      <span>{diceRolling ? t('ludo.rolling') : t('ludo.rollDice')}</span>
                    </button>
                  ) : isMyTurn && gameState.turnPhase === 'move' ? (
                    <div className="rounded-xl border border-[#FACC15]/45 bg-[#FACC15]/10 px-3.5 py-3">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#FACC15] uppercase">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{t('ludo.choosePawn', { dice: gameState.diceValue ?? '-' })}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {legalMoves.map((m) => (
                          <button
                            key={m.pawnIndex}
                            type="button"
                            onMouseEnter={() => setHoveredPawnIndex(m.pawnIndex)}
                            onMouseLeave={() => setHoveredPawnIndex(null)}
                            onClick={() => void handleMovePawn(m.pawnIndex)}
                            className="min-h-[36px] rounded-lg bg-[#FACC15] px-3 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
                          >
                            #{m.pawnIndex + 1}
                            {m.willCapture
                              ? ' ★'
                              : m.willFinish
                                ? ' ♛'
                                : m.willReleaseFromBase
                                  ? ' ↑'
                                  : ''}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-3 text-xs text-zinc-400">
                      {t('ludo.waitingTurnHint')}
                    </div>
                  )}
                </div>
              </div>

              {statusBanner && (
                <div className="mt-3.5 rounded-lg border border-[#FACC15]/35 bg-[#FACC15]/10 px-3 py-2 text-xs font-bold text-[#FACC15]">
                  {statusBanner}
                </div>
              )}
            </div>

            {/* Room Pot & Anti-Stall Info Card */}
            <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>{isAiMatch ? t('ludo.practiceModeLabel') : t('ludo.realMatchLabel')}</span>
                {activeMatch && (
                  <span className="font-mono text-zinc-500">
                    #{activeMatch.board_state.meta.roomCode}
                  </span>
                )}
              </div>

              {!isAiMatch && (
                <div className="mt-3 grid grid-cols-2 gap-3 border-t border-zinc-800 pt-3">
                  <div>
                    <div className="text-[11px] text-zinc-500">{t('rooms.stepStake')}</div>
                    <div className="font-mono-num mt-0.5 text-base font-extrabold text-white">
                      {activeStakeDual.primary}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-zinc-500">{t('stake.winnerPrize')}</div>
                    <div className="font-mono-num mt-0.5 text-base font-extrabold text-[#FACC15]">
                      {activePrizeDual.primary}
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-3 flex items-start gap-2 border-t border-zinc-800 pt-3 text-[11px] leading-relaxed text-zinc-400">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{t('ludo.antiStallNote')}</span>
              </div>

              {!gameState.winner && (
                <button
                  type="button"
                  onClick={() => void handleResign()}
                  className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/10 px-4 text-xs font-bold text-red-300 uppercase transition-colors hover:bg-red-500/20"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>{t('game.abandon')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rules Modal */}
      {rulesOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[#FACC15]/50 bg-[#0D0D0F] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="font-display text-xl font-extrabold text-[#FACC15] uppercase">
                {t('ludo.rulesTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setRulesOpen(false)}
                aria-label={t('rules.close')}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-900 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-zinc-300">
              <li>• {t('ludo.rule1')}</li>
              <li>• {t('ludo.rule2')}</li>
              <li>• {t('ludo.rule3')}</li>
              <li>• {t('ludo.rule4')}</li>
              <li>• {t('ludo.rule5')}</li>
            </ul>
            <button
              type="button"
              onClick={() => setRulesOpen(false)}
              className="mt-5 min-h-[42px] w-full rounded-xl bg-[#FACC15] text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
            >
              {t('rules.close')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
