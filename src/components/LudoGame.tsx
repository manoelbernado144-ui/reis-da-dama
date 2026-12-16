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
  LUDO_MAX_TIMEOUTS_WO,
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
import { LudoDice3D } from './LudoDice3D';
import { LudoEuroBoard, type RenderedEuroPawn } from './LudoEuroBoard';
import { LudoMobilePlayerStrip, LudoPlayerSideMat } from './LudoPlayerBoard';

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
  const [displayPawns, setDisplayPawns] = useState<Record<LudoSide, [number, number, number, number]>>(
    () => ({
      gold: [-1, -1, -1, -1],
      crimson: [-1, -1, -1, -1],
    }),
  );
  const [hopTicks, setHopTicks] = useState<Record<LudoSide, [number, number, number, number]>>({
    gold: [0, 0, 0, 0],
    crimson: [0, 0, 0, 0],
  });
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
  const prevPawnsRef = useRef<Record<LudoSide, [number, number, number, number]>>({
    gold: [-1, -1, -1, -1],
    crimson: [-1, -1, -1, -1],
  });
  const hopTimersRef = useRef<number[]>([]);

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

  // Smooth step-by-step square hopping animation over authoritative gameState.pawns
  useEffect(() => {
    // Clear any leftover hop timers from a previous rapid move
    for (const tid of hopTimersRef.current) {
      window.clearTimeout(tid);
    }
    hopTimersRef.current = [];

    const prev = prevPawnsRef.current;
    const target = gameState.pawns;

    // Detect if this is a full board reset (new match or lobby reload)
    const allReset =
      target.gold.every((v) => v === -1) && target.crimson.every((v) => v === -1);
    if (allReset) {
      prevPawnsRef.current = {
        gold: [...target.gold],
        crimson: [...target.crimson],
      };
      setDisplayPawns({
        gold: [...target.gold],
        crimson: [...target.crimson],
      });
      return;
    }

    let maxHopDelayMs = 0;
    const immediateCaptures: Array<{ side: LudoSide; idx: number; val: number }> = [];

    (['gold', 'crimson'] as const).forEach((side) => {
      for (let idx = 0; idx < 4; idx++) {
        const from = prev[side][idx];
        const to = target[side][idx];
        if (from === to) continue;

        if (from >= 0 && to > from && to <= 56 && to - from <= 6) {
          // Sequential tile-by-tile arc hops
          const steps = to - from;
          for (let s = 1; s <= steps; s++) {
            const stepProgress = from + s;
            const delay = (s - 1) * 115;
            if (delay + 115 > maxHopDelayMs) maxHopDelayMs = delay + 115;
            const tid = window.setTimeout(() => {
              setDisplayPawns((curr) => {
                const nextSide: [number, number, number, number] = [...curr[side]];
                nextSide[idx] = stepProgress;
                return { ...curr, [side]: nextSide };
              });
              setHopTicks((curr) => {
                const nextTicks: [number, number, number, number] = [...curr[side]];
                nextTicks[idx] += 1;
                return { ...curr, [side]: nextTicks };
              });
              ludoAudio.playPawnHop(s - 1);
            }, delay);
            hopTimersRef.current.push(tid);
          }
        } else if (from === -1 && to === 0) {
          // Release arc from city base to start station
          const tid = window.setTimeout(() => {
            setDisplayPawns((curr) => {
              const nextSide: [number, number, number, number] = [...curr[side]];
              nextSide[idx] = 0;
              return { ...curr, [side]: nextSide };
            });
            setHopTicks((curr) => {
              const nextTicks: [number, number, number, number] = [...curr[side]];
              nextTicks[idx] += 1;
              return { ...curr, [side]: nextTicks };
            });
            ludoAudio.playPawnHop(2);
          }, 20);
          hopTimersRef.current.push(tid);
        } else if (from >= 0 && to === -1) {
          // Captured pawn retreats to base right as attacker lands
          immediateCaptures.push({ side, idx, val: -1 });
        } else {
          // Instant sync for remote state catch-up / reconnect
          setDisplayPawns((curr) => {
            const nextSide: [number, number, number, number] = [...curr[side]];
            nextSide[idx] = to;
            return { ...curr, [side]: nextSide };
          });
        }
      }
    });

    if (immediateCaptures.length > 0) {
      const capDelay = Math.max(40, maxHopDelayMs - 40);
      const tid = window.setTimeout(() => {
        setDisplayPawns((curr) => {
          const next = {
            gold: [...curr.gold] as [number, number, number, number],
            crimson: [...curr.crimson] as [number, number, number, number],
          };
          for (const cap of immediateCaptures) {
            next[cap.side][cap.idx] = cap.val;
          }
          return next;
        });
      }, capDelay);
      hopTimersRef.current.push(tid);
    }

    prevPawnsRef.current = {
      gold: [...target.gold],
      crimson: [...target.crimson],
    };

    return () => {
      for (const tid of hopTimersRef.current) {
        window.clearTimeout(tid);
      }
      hopTimersRef.current = [];
    };
  }, [gameState.pawns]);

  function mapCoordForView(coord: LudoCoord): LudoCoord {
    if (!isBoardFlipped) return coord;
    return { row: 14 - coord.row, col: 14 - coord.col };
  }

  // Group all 8 pawns by visual coordinate so overlapping pawns receive clean micro-offsets
  const renderedPawns = useMemo<RenderedEuroPawn[]>(() => {
    const items: Array<{
      side: LudoSide;
      pawnIndex: number;
      progress: number;
      viewCoord: LudoCoord;
      cellKey: string;
      movable: boolean;
      hopTick: number;
    }> = [];

    (['gold', 'crimson'] as const).forEach((side) => {
      displayPawns[side].forEach((progress, pawnIndex) => {
        const rawCoord = getPawnBoardCoord(side, pawnIndex, progress);
        const viewCoord = mapCoordForView(rawCoord);
        const cellKey = `${viewCoord.row.toFixed(2)},${viewCoord.col.toFixed(2)}`;
        const movable =
          side === mySide && isMyTurn && gameState.turnPhase === 'move' && movablePawnSet.has(pawnIndex);
        items.push({
          side,
          pawnIndex,
          progress,
          viewCoord,
          cellKey,
          movable,
          hopTick: hopTicks[side][pawnIndex],
        });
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

    const output: RenderedEuroPawn[] = [];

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
          hopTick: item.hopTick,
        });
      });
    }

    // Render movable pawns on top so they are always easiest to tap
    output.sort((a, b) => Number(a.movable) - Number(b.movable));
    return output;
  }, [displayPawns, hopTicks, gameState.turnPhase, isBoardFlipped, mySide, isMyTurn, movablePawnSet]);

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
  const player1Avatar = isAiMatch
    ? user?.avatarUrl ?? null
    : activeMatch?.board_state.meta.player1AvatarUrl ??
      (activeMatch?.player1_id === user?.id ? user?.avatarUrl ?? null : null);

  const player2Label = isAiMatch
    ? t('ludo.aiOpponent')
    : activeMatch?.board_state.meta.player2Name || t('ludo.waitingOpponentShort');
  const player2Flag = isAiMatch
    ? '🤖'
    : countryCodeToFlag(activeMatch?.board_state.meta.player2Country || 'US');
  const player2Avatar = isAiMatch
    ? null
    : activeMatch?.board_state.meta.player2AvatarUrl ??
      (activeMatch?.player2_id === user?.id ? user?.avatarUrl ?? null : null);

  const topPlayerSide: LudoSide = isBoardFlipped ? 'gold' : 'crimson';
  const bottomPlayerSide: LudoSide = isBoardFlipped ? 'crimson' : 'gold';
  const topPlayerName = topPlayerSide === 'gold' ? player1Label : player2Label;
  const topPlayerFlag = topPlayerSide === 'gold' ? player1Flag : player2Flag;
  const topPlayerAvatar = topPlayerSide === 'gold' ? player1Avatar : player2Avatar;
  const bottomPlayerName = bottomPlayerSide === 'gold' ? player1Label : player2Label;
  const bottomPlayerFlag = bottomPlayerSide === 'gold' ? player1Flag : player2Flag;
  const bottomPlayerAvatar = bottomPlayerSide === 'gold' ? player1Avatar : player2Avatar;

  const didIWin = Boolean(gameState.winner && gameState.winner === mySide);
  const canRollNow = isMyTurn && gameState.turnPhase === 'roll' && !diceRolling && !gameState.winner;

  const diceTrayControls = (
    <div className="space-y-3">
      <div className="flex items-center gap-3.5">
        <LudoDice3D
          value={gameState.diceValue}
          rolling={diceRolling}
          accent={gameState.currentTurn}
          canRoll={canRollNow}
          onRollClick={() => void handleRollDice()}
          ariaLabel={t('ludo.rollDice')}
        />

        <div className="min-w-0 flex-1">
          {isMyTurn && gameState.turnPhase === 'roll' ? (
            <button
              type="button"
              disabled={diceRolling}
              onClick={() => void handleRollDice()}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#FDE047] to-[#CA8A04] px-4 text-sm font-extrabold text-black uppercase shadow-[0_4px_0_#713F12,0_10px_22px_rgba(250,204,21,0.28)] transition-transform hover:brightness-105 active:translate-y-0.5 disabled:opacity-60"
            >
              <Dices className="h-5 w-5 shrink-0" />
              <span className="whitespace-nowrap">
                {diceRolling ? t('ludo.rolling') : t('ludo.rollDice')}
              </span>
            </button>
          ) : isMyTurn && gameState.turnPhase === 'move' ? (
            <div className="rounded-xl border border-[#FACC15]/50 bg-[#1B160A]/90 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#FACC15]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {t('ludo.choosePawn', { dice: gameState.diceValue ?? '-' })}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {legalMoves.map((m) => (
                  <button
                    key={m.pawnIndex}
                    type="button"
                    onMouseEnter={() => setHoveredPawnIndex(m.pawnIndex)}
                    onMouseLeave={() => setHoveredPawnIndex(null)}
                    onClick={() => void handleMovePawn(m.pawnIndex)}
                    className="min-h-[38px] rounded-lg bg-[#FACC15] px-3 text-xs font-extrabold text-black shadow-[0_2px_0_#854D0E] transition-colors hover:bg-[#FEF08A]"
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
            <div className="rounded-xl border border-white/10 bg-[#0D0C0A]/90 px-3.5 py-3 text-xs text-zinc-400">
              {t('ludo.waitingTurnHint')}
            </div>
          )}
        </div>
      </div>

      {statusBanner && (
        <div className="rounded-lg border border-[#D4AF37]/45 bg-[#241B0B]/85 px-3 py-2 text-xs font-bold text-[#FDE047]">
          {statusBanner}
        </div>
      )}
    </div>
  );

  const matchLedgerBlock = (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span>{isAiMatch ? t('ludo.practiceModeLabel') : t('ludo.realMatchLabel')}</span>
        {activeMatch && (
          <span className="font-mono text-zinc-400">#{activeMatch.board_state.meta.roomCode}</span>
        )}
      </div>

      {!isAiMatch && (
        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-white/8 bg-[#0E0D0B]/90 p-3">
          <div>
            <div className="text-[11px] text-zinc-400">{t('rooms.stepStake')}</div>
            <div className="font-mono-num mt-0.5 text-sm font-extrabold text-white">
              {activeStakeDual.primary}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-zinc-400">{t('stake.winnerPrize')}</div>
            <div className="font-mono-num mt-0.5 text-sm font-extrabold text-[#FACC15]">
              {activePrizeDual.primary}
            </div>
          </div>
        </div>
      )}

      <div className="flex items-start gap-2 text-[11px] leading-relaxed text-zinc-400">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
        <span>{t('ludo.antiStallNote')}</span>
      </div>

      {!gameState.winner && (
        <button
          type="button"
          onClick={() => void handleResign()}
          className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-950/40 px-4 text-xs font-bold text-red-200 uppercase transition-colors hover:bg-red-900/50"
        >
          <Flag className="h-3.5 w-3.5" />
          <span>{t('game.abandon')}</span>
        </button>
      )}
    </div>
  );

  const victoryOverlay = gameState.winner ? (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/82 p-4 backdrop-blur-sm">
      <div className="ludo-player-mat w-full max-w-sm rounded-2xl border-2 border-[#FACC15] p-6 text-center shadow-2xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#FACC15]/40 bg-[#FACC15]/15 text-[#FACC15]">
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
  ) : null;

  return (
    <section className="ludo-wood-table min-h-[calc(100vh-64px)] w-full px-2.5 pt-3 pb-28 sm:px-5 sm:pt-5 lg:px-7">
      <div className="ludo-playmat-surface mx-auto max-w-[1380px] rounded-[22px] border border-[#2D3139] p-3.5 sm:p-5 lg:p-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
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
          <div className="ludo-player-mat rounded-2xl border border-[#6E5636]/75 p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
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
          <div className="ludo-player-mat rounded-2xl border border-[#6E5636]/75 p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3.5">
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
        <div className="ludo-player-mat mx-auto mt-8 max-w-lg rounded-2xl border-2 border-[#D4AF37]/60 p-6 text-center">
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

      {/* ==================== PHASE 3: LIVE 1v1 LUDO EUROGAME TABLETOP ==================== */}
      {phase === 'playing' && (
        <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:mt-5 lg:grid-cols-[275px_minmax(0,1fr)_275px] lg:gap-5 xl:grid-cols-[305px_minmax(0,1fr)_305px]">
          {/* DESKTOP LEFT SIDE BOARD: YOUR INDIVIDUAL PLAYER MAT + 3D DICE TRAY */}
          <div className="hidden lg:block">
            <LudoPlayerSideMat
              side={bottomPlayerSide}
              name={bottomPlayerName}
              flag={bottomPlayerFlag}
              avatarUrl={bottomPlayerAvatar}
              isCurrentTurn={gameState.currentTurn === bottomPlayerSide && !gameState.winner}
              isWinner={gameState.winner === bottomPlayerSide}
              turnLabel={t('ludo.yourTurn')}
              turnSecondsLeft={turnSecondsLeft}
              timeLeftLabel={t('ludo.timeLeft', { seconds: turnSecondsLeft })}
              pawnsProgress={gameState.pawns[bottomPlayerSide]}
              finishedCount={finishedCounts[bottomPlayerSide]}
              finishedCountLabel={t('ludo.finishedCount', {
                count: finishedCounts[bottomPlayerSide],
              })}
              timeoutCount={gameState.consecutiveTimeouts[bottomPlayerSide]}
              balanceLabel={user ? t('stake.yourBalance') : undefined}
              balanceValue={user ? formatMoney(user.balanceCents) : undefined}
              stakeLabel={!isAiMatch ? t('rooms.stepStake') : undefined}
              stakeValue={!isAiMatch ? activeStakeDual.primary : undefined}
            >
              {diceTrayControls}
            </LudoPlayerSideMat>
          </div>

          {/* CENTER FOCAL ANCHOR: ILLUSTRATED TOPOGRAPHIC EUROGAME MAP BOARD */}
          <div className="flex flex-col items-center gap-2.5">
            {/* Mobile Portrait Top Opponent Plaque */}
            <div className="w-full flex justify-center lg:hidden">
              <LudoMobilePlayerStrip
                side={topPlayerSide}
                name={topPlayerName}
                flag={topPlayerFlag}
                avatarUrl={topPlayerAvatar}
                isCurrentTurn={gameState.currentTurn === topPlayerSide && !gameState.winner}
                turnLabel={t('ludo.playingNow')}
                turnSecondsLeft={turnSecondsLeft}
                finishedCount={finishedCounts[topPlayerSide]}
                finishedCountLabel={t('ludo.finishedCount', {
                  count: finishedCounts[topPlayerSide],
                })}
                timeoutCount={gameState.consecutiveTimeouts[topPlayerSide]}
              />
            </div>

            {/* Illustrated Physical Eurogame Board */}
            <LudoEuroBoard
              topPlayerSide={topPlayerSide}
              bottomPlayerSide={bottomPlayerSide}
              currentTurn={gameState.currentTurn}
              isBoardFlipped={isBoardFlipped}
              renderedPawns={renderedPawns}
              previewTargetView={previewTargetView}
              hoveredPawnIndex={hoveredPawnIndex}
              onHoverPawn={setHoveredPawnIndex}
              onSelectPawn={(idx) => void handleMovePawn(idx)}
              overlay={victoryOverlay}
            />

            {/* Mobile Portrait Bottom Self Plaque */}
            <div className="w-full flex justify-center lg:hidden">
              <LudoMobilePlayerStrip
                side={bottomPlayerSide}
                name={bottomPlayerName}
                flag={bottomPlayerFlag}
                avatarUrl={bottomPlayerAvatar}
                isCurrentTurn={gameState.currentTurn === bottomPlayerSide && !gameState.winner}
                turnLabel={t('ludo.yourTurn')}
                turnSecondsLeft={turnSecondsLeft}
                finishedCount={finishedCounts[bottomPlayerSide]}
                finishedCountLabel={t('ludo.finishedCount', {
                  count: finishedCounts[bottomPlayerSide],
                })}
                timeoutCount={gameState.consecutiveTimeouts[bottomPlayerSide]}
              />
            </div>

            {/* Mobile Portrait Tactile 3D Dice Tray & Match Ledger */}
            <div className="w-full max-w-[min(94vw,600px)] space-y-3 lg:hidden">
              <div className="ludo-player-mat rounded-2xl border border-[#6E5636]/75 p-4">
                <div className="mb-3 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 font-extrabold text-white">
                    <Crown
                      className={`h-4 w-4 ${
                        gameState.currentTurn === 'gold' ? 'text-[#FACC15]' : 'text-red-400'
                      }`}
                    />
                    <span>{isMyTurn ? t('ludo.yourTurn') : t('ludo.opponentTurn')}</span>
                  </div>
                  <div
                    className={`font-mono-num inline-flex items-center gap-1 font-extrabold tabular-nums ${
                      turnSecondsLeft <= 5 ? 'text-red-400' : 'text-[#FACC15]'
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>{t('ludo.timeLeft', { seconds: turnSecondsLeft })}</span>
                  </div>
                </div>
                <div className="mb-3.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className={`h-full transition-[width] duration-300 ease-linear ${
                      turnSecondsLeft <= 5 ? 'bg-red-500' : 'bg-[#FACC15]'
                    }`}
                    style={{
                      width: `${Math.max(0, Math.min(100, (turnSecondsLeft / LUDO_TURN_DURATION_SEC) * 100))}%`,
                    }}
                  />
                </div>
                {diceTrayControls}
              </div>

              <div className="ludo-player-mat rounded-2xl border border-white/10 p-4">
                {matchLedgerBlock}
              </div>
            </div>
          </div>

          {/* DESKTOP RIGHT SIDE BOARD: OPPONENT INDIVIDUAL PLAYER MAT + MATCH TREASURY */}
          <div className="hidden lg:block">
            <LudoPlayerSideMat
              side={topPlayerSide}
              name={topPlayerName}
              flag={topPlayerFlag}
              avatarUrl={topPlayerAvatar}
              isCurrentTurn={gameState.currentTurn === topPlayerSide && !gameState.winner}
              isWinner={gameState.winner === topPlayerSide}
              turnLabel={t('ludo.playingNow')}
              turnSecondsLeft={turnSecondsLeft}
              timeLeftLabel={t('ludo.timeLeft', { seconds: turnSecondsLeft })}
              pawnsProgress={gameState.pawns[topPlayerSide]}
              finishedCount={finishedCounts[topPlayerSide]}
              finishedCountLabel={t('ludo.finishedCount', {
                count: finishedCounts[topPlayerSide],
              })}
              timeoutCount={gameState.consecutiveTimeouts[topPlayerSide]}
              stakeLabel={!isAiMatch ? t('stake.winnerPrize') : undefined}
              stakeValue={!isAiMatch ? activePrizeDual.primary : undefined}
            >
              {matchLedgerBlock}
            </LudoPlayerSideMat>
          </div>
        </div>
      )}

      {/* Rules Modal */}
      {rulesOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="ludo-player-mat w-full max-w-md rounded-2xl border border-[#FACC15]/50 p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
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
      </div>
    </section>
  );
};
