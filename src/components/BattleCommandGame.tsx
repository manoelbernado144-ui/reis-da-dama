import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  Copy,
  Crosshair,
  Crown,
  Flag,
  Globe,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Swords,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { battleCommandAudio } from '../lib/battleCommandAudio';
import {
  BC_CARD_CATALOG,
  BC_HQ_MAX_HP,
  BC_KILLS_TO_WIN,
  BC_MAX_CP,
  BC_TURN_DURATION_SEC,
  type BattleCommandState,
  type BattleSide,
  type CardId,
  attackTargetAction,
  computeTacticalOpponentStep,
  createInitialBattleState,
  endTurnAction,
  getUnitAt,
  getValidAttackTargets,
  getValidCardTargets,
  getValidMoveTiles,
  moveUnitAction,
  oppositeSide,
  playCardAction,
} from '../lib/battleCommandEngine';
import {
  type BattleCommandMatchRow,
  type BattleCommandRealtimeHandle,
  cancelWaitingBattleCommandMatch,
  commitBattleCommandMatchState,
  createBattleCommandMatch,
  fetchBattleCommandMatchByIdOrCode,
  fetchOpenBattleCommandMatches,
  finishBattleCommandMatchStatus,
  joinBattleCommandMatch,
  payoutBattleCommandMatchWinner,
  refundBattleCommandStakeRpc,
  subscribeToBattleCommandMatch,
  subscribeToOpenBattleCommandMatches,
} from '../lib/battleCommandSupabase';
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
import { entrarNaPartida } from '../lib/matchEntry';
import { countryCodeToFlag } from '../lib/turkishDraughtsI18n';
import type { User } from '../types';
import { BattleCommandCard } from './BattleCommandCard';
import { BattleCommandScene3D, type TileHighlight } from './BattleCommandScene3D';

interface BattleCommandGameProps {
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

type ScreenPhase = 'lobby' | 'waiting' | 'playing';

export const BattleCommandGame: React.FC<BattleCommandGameProps> = ({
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
  const { t, lang } = useI18n();
  const { currency, countryCode, exchangeRate, usdRates, formatMoney } = useCurrency();
  const safeRate = sanitizeGlobalRate(exchangeRate);

  const [phase, setPhase] = useState<ScreenPhase>('lobby');
  const [isTraining, setIsTraining] = useState(false);

  // Lobby & Matchmaking state
  const stakePresets = useMemo(
    () => getGlobalStakePresets(currency, safeRate, usdRates),
    [currency, safeRate, usdRates],
  );
  const minStakeInfo = useMemo(
    () => getGlobalMinStakeCents(currency, safeRate, usdRates),
    [currency, safeRate, usdRates],
  );
  const [selectedStakeBrlCents, setSelectedStakeBrlCents] = useState<number>(
    minStakeInfo.canonicalBrlMinCents,
  );
  const [openRooms, setOpenRooms] = useState<BattleCommandMatchRow[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Active Match state
  const [activeMatch, setActiveMatch] = useState<BattleCommandMatchRow | null>(null);
  const [battleState, setBattleState] = useState<BattleCommandState>(() =>
    createInitialBattleState(),
  );
  const [selectedCardUid, setSelectedCardUid] = useState<string | null>(null);
  const [draggingCardUid, setDraggingCardUid] = useState<string | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(BC_TURN_DURATION_SEC);
  const [muted, setMuted] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [payoutNotice, setPayoutNotice] = useState<string | null>(null);

  const realtimeRef = useRef<BattleCommandRealtimeHandle | null>(null);
  const payoutTriggeredForRef = useRef<string | null>(null);
  const lastSoundSeqRef = useRef<number>(1);
  const turnStartedAtRef = useRef<number>(Date.now());
  const autoConsumedRef = useRef<string | null>(null);

  // Ensure selected stake respects active currency minimum
  useEffect(() => {
    if (selectedStakeBrlCents < minStakeInfo.canonicalBrlMinCents) {
      setSelectedStakeBrlCents(minStakeInfo.canonicalBrlMinCents);
    }
  }, [minStakeInfo.canonicalBrlMinCents, selectedStakeBrlCents]);

  const playerSide: BattleSide = useMemo(() => {
    if (isTraining) return 'blue';
    if (!activeMatch || !user) return 'blue';
    return activeMatch.player2_id === user.id ? 'red' : 'blue';
  }, [isTraining, activeMatch, user]);

  const isMyTurn = !battleState.winner && battleState.currentTurn === playerSide;

  const getCardCopy = useCallback(
    (cardId: CardId): { label: string; subtitle: string } => {
      switch (cardId) {
        case 'infantry':
          return {
            label: t('bc.card.infantry'),
            subtitle: t('bc.card.infantryDesc'),
          };
        case 'sniper':
          return {
            label: t('bc.card.sniper'),
            subtitle: t('bc.card.sniperDesc'),
          };
        case 'artillery':
          return {
            label: t('bc.card.artillery'),
            subtitle: t('bc.card.artilleryDesc'),
          };
        case 'tank':
          return {
            label: t('bc.card.tank'),
            subtitle: t('bc.card.tankDesc'),
          };
        case 'airstrike':
          return {
            label: t('bc.card.airstrike'),
            subtitle: t('bc.card.airstrikeDesc'),
          };
        case 'rapid_advance':
          return {
            label: t('bc.card.rapidAdvance'),
            subtitle: t('bc.card.rapidAdvanceDesc'),
          };
        case 'trench_cover':
        default:
          return {
            label: t('bc.card.trenchCover'),
            subtitle: t('bc.card.trenchCoverDesc'),
          };
      }
    },
    [t],
  );

  // Play tactical SFX whenever a new combat action arrives
  useEffect(() => {
    const act = battleState.lastAction;
    if (!act || act.seq <= lastSoundSeqRef.current) return;
    lastSoundSeqRef.current = act.seq;

    if (act.type === 'deploy') {
      battleCommandAudio.playDeployThud();
    } else if (act.type === 'move') {
      if (act.unitType === 'tank' || act.unitType === 'artillery') {
        battleCommandAudio.playTankMove();
      } else {
        battleCommandAudio.playMarchSteps();
      }
    } else if (act.type === 'attack') {
      if (act.unitType === 'tank' || act.unitType === 'artillery') {
        battleCommandAudio.playCannonExplosion();
      } else if (act.unitType === 'sniper') {
        battleCommandAudio.playSniperShot();
      } else {
        battleCommandAudio.playRifleBurst();
      }
    } else if (act.type === 'airstrike') {
      battleCommandAudio.playAirstrike();
    } else if (act.type === 'rapid_advance' || act.type === 'trench_cover') {
      battleCommandAudio.playBuffEquip();
    } else if (act.type === 'end_turn') {
      battleCommandAudio.playTurnHorn();
    }
  }, [battleState.lastAction]);

  // Victory fanfare + online prize settlement (90% to winner, 10% platform commission)
  useEffect(() => {
    if (phase !== 'playing' || !battleState.winner) return;
    const iWon = battleState.winner === playerSide;
    battleCommandAudio.playVictoryFanfare(iWon);

    if (isTraining || !activeMatch || !user?.email) return;
    if (!iWon) return;
    if (payoutTriggeredForRef.current === activeMatch.id) return;
    payoutTriggeredForRef.current = activeMatch.id;

    void (async () => {
      const res = await payoutBattleCommandMatchWinner({
        matchId: activeMatch.id,
        winnerEmail: user.email,
        stakeBrlCents: activeMatch.board_state.meta.stakeBrlCents,
      });
      if (res.ok) {
        if (typeof res.newBalanceCents === 'number') {
          onBalanceChanged(res.newBalanceCents);
        }
        onRefreshUser();
        setPayoutNotice(
          `${t('bc.prizeCredited')} ${formatMoney(res.winnerPayoutBrlCents)}`,
        );
      }
    })();
  }, [
    phase,
    battleState.winner,
    playerSide,
    isTraining,
    activeMatch,
    user,
    onBalanceChanged,
    onRefreshUser,
    formatMoney,
    t,
  ]);

  const loadOpenRooms = useCallback(async () => {
    setLoadingRooms(true);
    const { matches } = await fetchOpenBattleCommandMatches(false);
    setOpenRooms(matches);
    setLoadingRooms(false);
  }, []);

  useEffect(() => {
    if (phase !== 'lobby') return;
    void loadOpenRooms();
    const unsub = subscribeToOpenBattleCommandMatches(() => {
      void loadOpenRooms();
    });
    return unsub;
  }, [phase, loadOpenRooms]);

  // Subscribe to active Supabase Realtime match updates
  useEffect(() => {
    if (isTraining || !activeMatch?.id) return;
    realtimeRef.current?.unsubscribe();
    const handle = subscribeToBattleCommandMatch(activeMatch.id, (updated) => {
      setActiveMatch(updated);
      setBattleState((prev) =>
        updated.board_state.state.seq >= prev.seq ? updated.board_state.state : prev,
      );
      turnStartedAtRef.current = updated.board_state.meta.turnStartedAt || Date.now();
      if (updated.status === 'playing' && phase === 'waiting') {
        setPhase('playing');
        battleCommandAudio.playTurnHorn();
      } else if (updated.status === 'cancelled' && phase === 'waiting') {
        setPhase('lobby');
        setActiveMatch(null);
      }
    });
    realtimeRef.current = handle;

    // Periodic fallback poll while waiting for opponent to join
    const pollId =
      phase === 'waiting'
        ? window.setInterval(async () => {
            const latest = await fetchBattleCommandMatchByIdOrCode(activeMatch.id);
            if (latest && latest.status === 'playing') {
              setActiveMatch(latest);
              setBattleState(latest.board_state.state);
              turnStartedAtRef.current = latest.board_state.meta.turnStartedAt || Date.now();
              setPhase('playing');
              battleCommandAudio.playTurnHorn();
            }
          }, 3000)
        : 0;

    return () => {
      if (pollId) clearInterval(pollId);
      handle.unsubscribe();
      realtimeRef.current = null;
    };
  }, [isTraining, activeMatch?.id, phase]);

  // Commit state change locally & push via Supabase Realtime when online
  const applyAndSyncState = useCallback(
    async (nextState: BattleCommandState, resetClock = false) => {
      const prevTurn = battleState.currentTurn;
      setBattleState(nextState);
      setSelectedCardUid(null);
      setDraggingCardUid(null);

      if (resetClock || nextState.currentTurn !== prevTurn) {
        turnStartedAtRef.current = Date.now();
        setTurnSecondsLeft(BC_TURN_DURATION_SEC);
      }

      if (isTraining || !activeMatch) return;

      const winnerId = nextState.winner
        ? nextState.winner === 'blue'
          ? activeMatch.player1_id
          : activeMatch.player2_id
        : null;

      const optimisticMatch: BattleCommandMatchRow = {
        ...activeMatch,
        status: nextState.winner ? 'finished' : 'playing',
        winner_id: winnerId,
        current_turn: nextState.currentTurn === 'blue' ? 'white' : 'black',
        board_state: {
          state: nextState,
          meta: {
            ...activeMatch.board_state.meta,
            turnStartedAt: turnStartedAtRef.current,
          },
        },
      };

      // Instant low-latency broadcast to opponent
      realtimeRef.current?.broadcastState(optimisticMatch);

      const res = await commitBattleCommandMatchState({
        matchId: activeMatch.id,
        expectedTurn: prevTurn,
        nextState,
        meta: activeMatch.board_state.meta,
        winnerId,
        resetTurnClock: resetClock,
      });

      if (res.ok && res.match) {
        setActiveMatch(res.match);
      }
    },
    [battleState.currentTurn, isTraining, activeMatch],
  );

  const handleEndTurn = useCallback(() => {
    if (!isMyTurn || battleState.winner) return;
    const next = endTurnAction(battleState, playerSide);
    if (next) {
      setSelectedUnitId(null);
      void applyAndSyncState(next, true);
    }
  }, [isMyTurn, battleState, playerSide, applyAndSyncState]);

  // 30-second turn timer countdown
  useEffect(() => {
    if (phase !== 'playing' || battleState.winner) return;
    const id = window.setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - turnStartedAtRef.current) / 1000);
      const remaining = Math.max(0, BC_TURN_DURATION_SEC - elapsedSec);
      setTurnSecondsLeft(remaining);
      if (remaining === 0 && battleState.currentTurn === playerSide) {
        handleEndTurn();
      }
    }, 500);
    return () => clearInterval(id);
  }, [phase, battleState.winner, battleState.currentTurn, playerSide, handleEndTurn]);

  // Automated Tactical Opponent step loop in Free Training Mode
  useEffect(() => {
    if (!isTraining || phase !== 'playing' || battleState.winner) return;
    if (battleState.currentTurn !== 'red') return;

    const timer = window.setTimeout(() => {
      const next = computeTacticalOpponentStep(battleState, 'red');
      setBattleState(next);
      if (next.currentTurn === 'blue') {
        turnStartedAtRef.current = Date.now();
        setTurnSecondsLeft(BC_TURN_DURATION_SEC);
      }
    }, 780);

    return () => clearTimeout(timer);
  }, [isTraining, phase, battleState]);

  // Create Public or Private Online Room
  const handleCreateRoom = useCallback(
    async (isPrivate: boolean, customStakeCents?: number) => {
      if (busyAction) return;
      setStatusError(null);
      setBusyAction(true);

      const stakeCents = Math.max(
        minStakeInfo.canonicalBrlMinCents,
        customStakeCents ?? selectedStakeBrlCents,
      );

      const entry = await entrarNaPartida({
        gameId: 'battle_command',
        gameLabel: 'Battle Command: War Cards',
        action: 'create',
        user,
        token,
        currency,
        exchangeRate: safeRate,
        usdRates,
        stakeBrlCents: stakeCents,
        debitViaSupabase: true,
        requireRules: true,
        onRequireLogin,
        onRequireRules,
        onOpenWallet,
        onBalanceChanged,
        onRefreshUser,
      });

      if (!entry.ok || !user) {
        setStatusError(entry.error || null);
        setBusyAction(false);
        return;
      }

      const created = await createBattleCommandMatch({
        userId: user.id,
        username: user.name || user.email.split('@')[0],
        countryCode: countryCode || 'BR',
        avatarUrl: user.avatarUrl || null,
        stakeBrlCents: entry.chargedBrlCents,
        displayCurrency: currency,
        exchangeRate: safeRate,
        isPrivate,
      });

      if (!created.match) {
        // Refund debited stake immediately if room creation fails
        const refund = await refundBattleCommandStakeRpc({
          email: user.email,
          amountBrl: entry.chargedBrlAmount,
        });
        if (typeof refund.newBalanceCents === 'number') {
          onBalanceChanged(refund.newBalanceCents);
        }
        onRefreshUser();
        setStatusError(created.error || 'Erro ao criar sala.');
        setBusyAction(false);
        return;
      }

      if (!isPrivate) {
        void notifyRegisteredPlayersRoomCreated({
          senderUserId: user.id,
          senderName: user.name || user.email.split('@')[0],
          gameType: 'battle_command',
          roomCode: created.match.board_state.meta.roomCode,
          stakeBrlCents: entry.chargedBrlCents,
        });
      }

      payoutTriggeredForRef.current = null;
      setPayoutNotice(null);
      setIsTraining(false);
      setActiveMatch(created.match);
      setBattleState(created.match.board_state.state);
      lastSoundSeqRef.current = created.match.board_state.state.seq;
      turnStartedAtRef.current = Date.now();
      setPhase('waiting');
      setBusyAction(false);
    },
    [
      busyAction,
      minStakeInfo.canonicalBrlMinCents,
      selectedStakeBrlCents,
      user,
      token,
      currency,
      safeRate,
      usdRates,
      countryCode,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
      onBalanceChanged,
      onRefreshUser,
    ],
  );

  // Join an existing room
  const handleJoinRoom = useCallback(
    async (room: BattleCommandMatchRow) => {
      if (busyAction) return;
      setStatusError(null);

      // Re-enter own waiting room without re-debiting
      if (user && room.player1_id === user.id) {
        setIsTraining(false);
        setActiveMatch(room);
        setBattleState(room.board_state.state);
        setPhase(room.status === 'playing' ? 'playing' : 'waiting');
        return;
      }

      setBusyAction(true);
      const entry = await entrarNaPartida({
        gameId: 'battle_command',
        gameLabel: 'Battle Command: War Cards',
        action: 'join',
        user,
        token,
        currency,
        exchangeRate: safeRate,
        usdRates,
        stakeBrlCents: room.board_state.meta.stakeBrlCents,
        debitViaSupabase: true,
        requireRules: true,
        roomCode: room.board_state.meta.roomCode,
        onRequireLogin,
        onRequireRules,
        onOpenWallet,
        onBalanceChanged,
        onRefreshUser,
      });

      if (!entry.ok || !user) {
        setStatusError(entry.error || null);
        setBusyAction(false);
        return;
      }

      const joined = await joinBattleCommandMatch({
        match: room,
        userId: user.id,
        username: user.name || user.email.split('@')[0],
        countryCode: countryCode || 'US',
        avatarUrl: user.avatarUrl || null,
      });

      if (!joined.match) {
        const refund = await refundBattleCommandStakeRpc({
          email: user.email,
          amountBrl: entry.chargedBrlAmount,
        });
        if (typeof refund.newBalanceCents === 'number') {
          onBalanceChanged(refund.newBalanceCents);
        }
        onRefreshUser();
        setStatusError(joined.error || 'Sala indisponível.');
        setBusyAction(false);
        void loadOpenRooms();
        return;
      }

      payoutTriggeredForRef.current = null;
      setPayoutNotice(null);
      setIsTraining(false);
      setActiveMatch(joined.match);
      setBattleState(joined.match.board_state.state);
      lastSoundSeqRef.current = joined.match.board_state.state.seq;
      turnStartedAtRef.current = Date.now();
      setTurnSecondsLeft(BC_TURN_DURATION_SEC);
      setPhase('playing');
      setBusyAction(false);
      battleCommandAudio.playTurnHorn();
    },
    [
      busyAction,
      user,
      token,
      currency,
      safeRate,
      usdRates,
      countryCode,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
      onBalanceChanged,
      onRefreshUser,
      loadOpenRooms,
    ],
  );

  const handleJoinByCode = useCallback(async () => {
    const clean = joinCodeInput.trim();
    if (!clean || busyAction) return;
    setStatusError(null);
    setBusyAction(true);
    const found = await fetchBattleCommandMatchByIdOrCode(clean);
    setBusyAction(false);
    if (!found) {
      setStatusError(t('bc.roomNotFound'));
      return;
    }
    await handleJoinRoom(found);
  }, [joinCodeInput, busyAction, handleJoinRoom, t]);

  // Handle deep-link auto-join or auto-create from OpenRoomsHub / Invites
  useEffect(() => {
    const key = autoJoinCode || (autoCreateStakeCents ? `create:${autoCreateStakeCents}` : null);
    if (!key || autoConsumedRef.current === key) return;
    autoConsumedRef.current = key;
    onAutoActionConsumed?.();

    if (autoJoinCode) {
      void (async () => {
        const found = await fetchBattleCommandMatchByIdOrCode(autoJoinCode);
        if (found) {
          await handleJoinRoom(found);
        } else {
          setStatusError(t('bc.roomNotFound'));
        }
      })();
    } else if (autoCreateStakeCents) {
      void handleCreateRoom(false, autoCreateStakeCents);
    }
  }, [autoJoinCode, autoCreateStakeCents, onAutoActionConsumed, handleJoinRoom, handleCreateRoom, t]);

  // Start Free Tactical Training Mode (Zero Wallet Cost, Zero "IA"/"AI" text)
  const handleStartTraining = useCallback(() => {
    setStatusError(null);
    setPayoutNotice(null);
    setIsTraining(true);
    setActiveMatch(null);
    const fresh = createInitialBattleState();
    setBattleState(fresh);
    lastSoundSeqRef.current = fresh.seq;
    setSelectedCardUid(null);
    setSelectedUnitId(null);
    turnStartedAtRef.current = Date.now();
    setTurnSecondsLeft(BC_TURN_DURATION_SEC);
    setPhase('playing');
    battleCommandAudio.playTurnHorn();
  }, []);

  // Cancel Waiting Room & Refund Stake
  const handleCancelWaitingRoom = useCallback(async () => {
    if (!activeMatch || !user) {
      setPhase('lobby');
      setActiveMatch(null);
      return;
    }
    setBusyAction(true);
    const cancelled = await cancelWaitingBattleCommandMatch(activeMatch.id, user.id);
    if (cancelled && user.email) {
      const refund = await refundBattleCommandStakeRpc({
        email: user.email,
        amountBrl: activeMatch.board_state.meta.stakeBrlCents / 100,
      });
      if (typeof refund.newBalanceCents === 'number') {
        onBalanceChanged(refund.newBalanceCents);
      }
      onRefreshUser();
    }
    setBusyAction(false);
    setActiveMatch(null);
    setPhase('lobby');
  }, [activeMatch, user, onBalanceChanged, onRefreshUser]);

  // Surrender / Forfeit active match
  const handleForfeitMatch = useCallback(async () => {
    if (isTraining || !activeMatch) {
      setPhase('lobby');
      setActiveMatch(null);
      setIsTraining(false);
      return;
    }
    const oppSide = oppositeSide(playerSide);
    const oppId = oppSide === 'blue' ? activeMatch.player1_id : activeMatch.player2_id;
    const forfeitedState: BattleCommandState = {
      ...battleState,
      winner: oppSide,
      winReason: 'forfeit',
      seq: battleState.seq + 1,
    };
    setBattleState(forfeitedState);
    if (oppId) {
      realtimeRef.current?.broadcastState({
        ...activeMatch,
        status: 'finished',
        winner_id: oppId,
        board_state: { state: forfeitedState, meta: activeMatch.board_state.meta },
      });
      await finishBattleCommandMatchStatus({
        matchId: activeMatch.id,
        winnerId: oppId,
        nextState: forfeitedState,
        meta: activeMatch.board_state.meta,
      });
    }
  }, [isTraining, activeMatch, playerSide, battleState]);

  // Compute current active card (selected or dragged)
  const activeCardUid = draggingCardUid || selectedCardUid;
  const activeHandCard = useMemo(
    () => battleState.hands[playerSide].find((c) => c.uid === activeCardUid) || null,
    [battleState.hands, playerSide, activeCardUid],
  );

  // Compute 3D Tactical Tile Highlights
  const highlights = useMemo<TileHighlight[]>(() => {
    if (!isMyTurn || battleState.winner) return [];

    if (activeHandCard) {
      const targets = getValidCardTargets(battleState, playerSide, activeHandCard.cardId);
      return targets.map((t) => ({ col: t.col, row: t.row, kind: t.kind }));
    }

    if (selectedUnitId) {
      const unit = battleState.units.find((u) => u.id === selectedUnitId && u.side === playerSide);
      if (!unit) return [];
      const list: TileHighlight[] = [{ col: unit.col, row: unit.row, kind: 'selected' }];
      for (const m of getValidMoveTiles(battleState, unit)) {
        list.push({ col: m.col, row: m.row, kind: 'move' });
      }
      for (const atk of getValidAttackTargets(battleState, unit)) {
        list.push({ col: atk.col, row: atk.row, kind: 'attack' });
      }
      return list;
    }

    return [];
  }, [isMyTurn, battleState, playerSide, activeHandCard, selectedUnitId]);

  // Handle Tap/Click on 3D Battlefield Tile
  const handleTileClick = useCallback(
    (col: number, row: number) => {
      if (!isMyTurn || battleState.winner) return;

      // 1) If a card is selected, attempt to play it on clicked tile
      if (selectedCardUid) {
        const next = playCardAction(battleState, playerSide, selectedCardUid, col, row);
        if (next) {
          setSelectedUnitId(null);
          void applyAndSyncState(next);
          return;
        }
        // Clicked outside valid card targets -> deselect card and fall through to unit selection
        setSelectedCardUid(null);
      }

      // 2) If a friendly unit is already selected, try attacking or moving
      if (selectedUnitId) {
        const afterAttack = attackTargetAction(battleState, playerSide, selectedUnitId, col, row);
        if (afterAttack) {
          setSelectedUnitId(null);
          void applyAndSyncState(afterAttack);
          return;
        }
        const afterMove = moveUnitAction(battleState, playerSide, selectedUnitId, col, row);
        if (afterMove) {
          // Keep unit selected if it can still attack after moving
          const movedUnit = afterMove.units.find((u) => u.id === selectedUnitId);
          setSelectedUnitId(
            movedUnit && (movedUnit.movesLeft > 0 || !movedUnit.hasAttacked)
              ? selectedUnitId
              : null,
          );
          void applyAndSyncState(afterMove);
          return;
        }
      }

      // 3) Otherwise select a friendly unit on that tile
      const clickedUnit = getUnitAt(battleState, col, row);
      if (clickedUnit && clickedUnit.side === playerSide) {
        battleCommandAudio.playCardSlide();
        setSelectedUnitId((prev) => (prev === clickedUnit.id ? null : clickedUnit.id));
      } else {
        setSelectedUnitId(null);
      }
    },
    [isMyTurn, battleState, playerSide, selectedCardUid, selectedUnitId, applyAndSyncState],
  );

  // Desktop drag-and-drop card directly onto a 3D tile
  const handleDropCardOnTile = useCallback(
    (col: number, row: number) => {
      const uid = draggingCardUid || selectedCardUid;
      if (!uid || !isMyTurn || battleState.winner) return;
      const next = playCardAction(battleState, playerSide, uid, col, row);
      if (next) {
        setSelectedUnitId(null);
        void applyAndSyncState(next);
      }
      setDraggingCardUid(null);
    },
    [draggingCardUid, selectedCardUid, isMyTurn, battleState, playerSide, applyAndSyncState],
  );

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    battleCommandAudio.setMuted(next);
  };

  const stakeBreakdown = useMemo(
    () => computeGlobalPayoutBreakdownCents(selectedStakeBrlCents),
    [selectedStakeBrlCents],
  );

  const opponentLabel = useMemo(() => {
    if (isTraining) return t('bc.trainingOpponent');
    if (!activeMatch) return t('bc.waitingOpponent');
    return playerSide === 'blue'
      ? activeMatch.board_state.meta.player2Name || t('bc.waitingOpponent')
      : activeMatch.board_state.meta.player1Name;
  }, [isTraining, activeMatch, playerSide, t]);

  const myName = user?.name || (lang === 'en' ? 'Commander' : 'Comandante');

  const tacticalPrompt = useMemo(() => {
    if (battleState.winner) return '';
    if (!isMyTurn) return `${t('bc.opponentTurnBanner')} (${opponentLabel})`;
    if (activeHandCard) {
      const def = BC_CARD_CATALOG[activeHandCard.cardId];
      if (def.kind === 'unit') return t('bc.hintDeploy');
      if (activeHandCard.cardId === 'airstrike') return t('bc.hintAirstrike');
      return t('bc.hintBuff');
    }
    if (selectedUnitId) return t('bc.hintUnitOrder');
    return t('bc.hintIdle');
  }, [battleState.winner, isMyTurn, opponentLabel, activeHandCard, selectedUnitId, t]);

  // ==========================================
  // LOBBY SCREEN
  // ==========================================
  if (phase === 'lobby') {
    return (
      <div className="min-h-screen bg-[#090B10] text-zinc-100 pb-24">
        <div className="max-w-5xl mx-auto px-4 pt-5 space-y-6">
          {/* Top Navigation Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#131722] border border-white/10 hover:border-[#D4AF37]/50 text-xs font-bold text-zinc-200 transition"
            >
              <ArrowLeft className="w-4 h-4 text-[#D4AF37]" />
              {t('common.back')}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRulesModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#131722] border border-white/10 hover:border-[#D4AF37]/50 text-xs font-bold text-zinc-200"
              >
                <BookOpen className="w-4 h-4 text-[#D4AF37]" />
                {t('bc.rulesBtn')}
              </button>
              <button
                type="button"
                onClick={toggleMute}
                className="p-2 rounded-xl bg-[#131722] border border-white/10 hover:border-[#D4AF37]/50 text-zinc-200"
                aria-label="Audio"
              >
                {muted ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4 text-[#D4AF37]" />}
              </button>
              <button
                type="button"
                onClick={onOpenWallet}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#1A160B] border border-[#D4AF37]/40 text-xs font-black text-[#F3D06B]"
              >
                <Wallet className="w-4 h-4" />
                {formatMoney(user?.balanceCents ?? 0)}
              </button>
            </div>
          </div>

          {/* Hero Tactical Banner */}
          <div className="relative overflow-hidden rounded-2xl border border-[#D4AF37]/35 bg-gradient-to-br from-[#141820] via-[#10131a] to-[#1a1408] p-5 sm:p-7 shadow-2xl">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="space-y-2 max-w-2xl">
                <div className="inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
                  <Crosshair className="w-4 h-4" />
                  3D ISOMETRIC TACTICAL WARFARE • 1V1
                </div>
                <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-white">
                  BATTLE COMMAND: <span className="text-[#D4AF37]">WAR CARDS</span>
                </h1>
                <p className="text-sm text-zinc-300 leading-relaxed">
                  {t('bc.lobbySubtitle')}
                </p>
              </div>

              <div className="flex flex-col gap-2.5 min-w-[230px]">
                <button
                  type="button"
                  onClick={handleStartTraining}
                  className="w-full py-3 px-4 rounded-xl bg-[#192334] hover:bg-[#203049] border border-sky-400/45 text-sky-200 font-black text-sm flex items-center justify-center gap-2 transition shadow-lg"
                >
                  <Swords className="w-4 h-4 text-sky-300" />
                  {t('bc.trainingBtn')}
                </button>
                <div className="text-[11px] text-center text-zinc-400 font-medium">
                  {t('bc.trainingDesc')}
                </div>
              </div>
            </div>
          </div>

          {statusError && (
            <div className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-xs font-bold text-red-200 flex items-center justify-between gap-3">
              <span>{statusError}</span>
              <button type="button" onClick={() => setStatusError(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Create Online 1v1 Room Card */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 rounded-2xl border border-[#D4AF37]/30 bg-[#11141c] p-5 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-black text-white flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-[#D4AF37]" />
                    {t('bc.createOnlineTitle')}
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {t('bc.minEntryInfo')} ({minStakeInfo.displayLabel})
                  </p>
                </div>
                <span className="text-[11px] font-bold text-[#D4AF37] bg-[#D4AF37]/10 border border-[#D4AF37]/30 px-2.5 py-1 rounded-lg">
                  90% PRÊMIO
                </span>
              </div>

              {/* Multi-currency Stake Selector */}
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {stakePresets.map((preset) => {
                  const active = selectedStakeBrlCents === preset.canonicalBrlCents;
                  return (
                    <button
                      key={preset.canonicalBrlCents}
                      type="button"
                      onClick={() => setSelectedStakeBrlCents(preset.canonicalBrlCents)}
                      className={`py-2.5 px-2 rounded-xl border text-center transition ${
                        active
                          ? 'bg-[#D4AF37] border-[#F8E08E] text-black font-black shadow-[0_0_18px_rgba(212,175,55,0.35)]'
                          : 'bg-[#171b26] border-white/10 text-zinc-200 hover:border-[#D4AF37]/50 font-bold'
                      }`}
                    >
                      <div className="text-xs sm:text-sm tabular-nums">{preset.primaryLabel}</div>
                    </button>
                  );
                })}
              </div>

              {/* Payout Breakdown */}
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#0c0e14] border border-white/10 p-3 text-center">
                <div>
                  <div className="text-[10px] text-zinc-400 uppercase font-bold">{t('bc.entryFee')}</div>
                  <div className="text-xs sm:text-sm font-black text-white tabular-nums mt-0.5">
                    {formatMoney(selectedStakeBrlCents)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-zinc-400 uppercase font-bold">{t('bc.platformFee')}</div>
                  <div className="text-xs sm:text-sm font-black text-zinc-300 tabular-nums mt-0.5">
                    10%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#D4AF37] uppercase font-bold">{t('bc.winnerPrize')}</div>
                  <div className="text-xs sm:text-sm font-black text-emerald-400 tabular-nums mt-0.5">
                    {formatMoney(stakeBreakdown.winnerPayoutCents)}
                  </div>
                </div>
              </div>

              {/* Create Public or Private Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleCreateRoom(false)}
                  className="py-3 px-4 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B68D24] hover:brightness-110 disabled:opacity-50 text-black font-black text-sm flex items-center justify-center gap-2 transition shadow-lg"
                >
                  <Plus className="w-4 h-4" />
                  {t('bc.createPublicRoom')}
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleCreateRoom(true)}
                  className="py-3 px-4 rounded-xl bg-[#1a1f2d] hover:bg-[#232a3d] disabled:opacity-50 border border-[#D4AF37]/40 text-[#F3D06B] font-black text-sm flex items-center justify-center gap-2 transition"
                >
                  <Lock className="w-4 h-4" />
                  {t('bc.createPrivateRoom')}
                </button>
              </div>

              {/* Join by Friend Room Code */}
              <div className="pt-3 border-t border-white/10">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                  {t('bc.joinByCodeLabel')}
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      placeholder="BC7X9K"
                      maxLength={12}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#0b0d13] border border-white/15 focus:border-[#D4AF37] outline-none text-sm font-mono font-bold text-white uppercase tracking-widest"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busyAction || !joinCodeInput.trim()}
                    onClick={() => void handleJoinByCode()}
                    className="px-4 py-2.5 rounded-xl bg-[#D4AF37]/20 hover:bg-[#D4AF37]/30 disabled:opacity-40 border border-[#D4AF37]/50 text-[#F3D06B] text-xs font-black uppercase tracking-wider"
                  >
                    {t('bc.enterCodeBtn')}
                  </button>
                </div>
              </div>
            </div>

            {/* Live Open Public Rooms */}
            <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#11141c] p-5 flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-black text-white flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#D4AF37]" />
                  {t('bc.openRoomsTitle')}
                </h2>
                <button
                  type="button"
                  onClick={() => void loadOpenRooms()}
                  className="p-1.5 rounded-lg bg-[#1a1f2c] hover:bg-[#23293a] text-zinc-300"
                  aria-label="Refresh"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingRooms ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {openRooms.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4 rounded-xl bg-[#0c0e14] border border-dashed border-white/10">
                  <Users className="w-8 h-8 text-zinc-600 mb-2" />
                  <p className="text-xs font-bold text-zinc-400">{t('bc.noOpenRooms')}</p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                  {openRooms.map((room) => {
                    const dual = formatDualGlobalCents(
                      room.board_state.meta.stakeBrlCents,
                      currency,
                      safeRate,
                      usdRates,
                    );
                    const isMine = user?.id === room.player1_id;
                    return (
                      <div
                        key={room.id}
                        className="rounded-xl bg-[#0c0e14] border border-white/10 hover:border-[#D4AF37]/40 p-3 flex items-center justify-between gap-3 transition"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-sm font-black text-white truncate">
                            <span>{countryCodeToFlag(room.board_state.meta.player1Country)}</span>
                            <span className="truncate">{room.board_state.meta.player1Name}</span>
                          </div>
                          <div className="text-[11px] font-bold text-[#D4AF37] mt-0.5 tabular-nums">
                            {dual.primary} ·{' '}
                            <span className="text-zinc-400">{dual.secondary}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleJoinRoom(room)}
                          className="px-3.5 py-2 rounded-lg bg-[#D4AF37] hover:brightness-110 text-black text-xs font-black uppercase tracking-wide shrink-0"
                        >
                          {isMine ? t('bc.reenterBtn') : t('bc.joinBtn')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Rules Modal */}
        {showRulesModal && <BattleRulesModal onClose={() => setShowRulesModal(false)} t={t} />}
      </div>
    );
  }

  // ==========================================
  // WAITING ROOM SCREEN
  // ==========================================
  if (phase === 'waiting' && activeMatch) {
    const code = activeMatch.board_state.meta.roomCode;
    const payout = computeGlobalPayoutBreakdownCents(activeMatch.board_state.meta.stakeBrlCents);
    return (
      <div className="min-h-screen bg-[#090B10] text-zinc-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-[#D4AF37]/40 bg-[#11151f] p-6 space-y-5 shadow-2xl text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/35 text-[#F3D06B] text-xs font-black uppercase tracking-wider">
            {activeMatch.board_state.meta.isPrivate ? (
              <>
                <Lock className="w-3.5 h-3.5" /> {t('bc.privateRoomBadge')}
              </>
            ) : (
              <>
                <Globe className="w-3.5 h-3.5" /> {t('bc.publicRoomBadge')}
              </>
            )}
          </div>

          <h2 className="text-xl font-black text-white">{t('bc.waitingTitle')}</h2>
          <p className="text-xs text-zinc-400">{t('bc.waitingSubtitle')}</p>

          <div className="rounded-xl bg-[#0a0c12] border border-white/10 p-4 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
              {t('bc.roomCodeLabel')}
            </div>
            <div className="flex items-center justify-center gap-3">
              <span className="text-2xl font-mono font-black tracking-[0.2em] text-[#F3D06B]">
                {code}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(code);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 1800);
                }}
                className="p-2 rounded-lg bg-[#1a1f2c] hover:bg-[#262e42] text-[#D4AF37]"
              >
                {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-[#0a0c12] border border-white/10 p-3">
              <div className="text-zinc-400 font-bold">{t('bc.entryFee')}</div>
              <div className="text-white font-black mt-0.5 tabular-nums">
                {formatMoney(activeMatch.board_state.meta.stakeBrlCents)}
              </div>
            </div>
            <div className="rounded-xl bg-[#0a0c12] border border-white/10 p-3">
              <div className="text-[#D4AF37] font-bold">{t('bc.winnerPrize')}</div>
              <div className="text-emerald-400 font-black mt-0.5 tabular-nums">
                {formatMoney(payout.winnerPayoutCents)}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleCancelWaitingRoom()}
            className="w-full py-3 rounded-xl bg-red-950/60 hover:bg-red-900/70 border border-red-500/40 text-red-200 font-black text-xs uppercase tracking-wider"
          >
            {t('bc.cancelAndRefund')}
          </button>
        </div>
      </div>
    );
  }

  // ==========================================
  // PLAYING SCREEN (FULL 3D ISOMETRIC BATTLEFIELD)
  // ==========================================
  const myHand = battleState.hands[playerSide];
  const myCp = battleState.cp[playerSide];
  const myMaxCp = Math.max(1, battleState.maxCp[playerSide]);
  const iWon = battleState.winner === playerSide;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#080a0f] text-white overflow-hidden">
      {/* Compact Solid Top Tactical HUD (Zero backdrop-blur over WebGL) */}
      <header className="shrink-0 z-20 bg-[#0b0e15] border-b border-[#D4AF37]/30 px-2.5 sm:px-4 py-2">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          {/* Blue HQ vs Red HQ Status */}
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#10203a] border border-blue-400/45">
              <Shield className="w-3.5 h-3.5 text-blue-300 shrink-0" />
              <div className="leading-tight">
                <div className="text-[10px] font-black text-blue-200 truncate max-w-[78px] sm:max-w-[120px]">
                  {playerSide === 'blue' ? myName : opponentLabel}
                </div>
                <div className="text-[10px] font-bold text-white tabular-nums">
                  QG {battleState.hqHp.blue}/{BC_HQ_MAX_HP} · {battleState.kills.blue}/{BC_KILLS_TO_WIN} KO
                </div>
              </div>
            </div>

            <div className="hidden sm:flex items-center text-xs font-black text-[#D4AF37]">VS</div>

            <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#311114] border border-red-400/45">
              <Shield className="w-3.5 h-3.5 text-red-300 shrink-0" />
              <div className="leading-tight">
                <div className="text-[10px] font-black text-red-200 truncate max-w-[78px] sm:max-w-[120px]">
                  {playerSide === 'red' ? myName : opponentLabel}
                </div>
                <div className="text-[10px] font-bold text-white tabular-nums">
                  QG {battleState.hqHp.red}/{BC_HQ_MAX_HP} · {battleState.kills.red}/{BC_KILLS_TO_WIN} KO
                </div>
              </div>
            </div>
          </div>

          {/* Center Turn Banner + 30s Timer */}
          <div className="flex items-center gap-2">
            <div
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-black uppercase tracking-wider ${
                isMyTurn
                  ? 'bg-[#2a2109] border-[#D4AF37] text-[#F8DF8A]'
                  : 'bg-[#1a1d26] border-white/15 text-zinc-300'
              }`}
            >
              {isMyTurn ? t('bc.yourTurn') : t('bc.enemyTurn')}
            </div>

            <div
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-black tabular-nums ${
                turnSecondsLeft <= 8
                  ? 'bg-red-950 border-red-500 text-red-200'
                  : 'bg-[#131720] border-white/15 text-[#D4AF37]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {turnSecondsLeft}s
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-1.5">
            {isTraining && (
              <span className="hidden md:inline-block px-2 py-1 rounded bg-sky-950 border border-sky-400/40 text-[10px] font-black uppercase text-sky-300">
                {t('bc.trainingTag')}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              className="p-1.5 rounded-lg bg-[#151924] border border-white/10 hover:border-[#D4AF37]/50 text-zinc-200"
              aria-label="Rules"
            >
              <BookOpen className="w-4 h-4 text-[#D4AF37]" />
            </button>
            <button
              type="button"
              onClick={toggleMute}
              className="p-1.5 rounded-lg bg-[#151924] border border-white/10 hover:border-[#D4AF37]/50 text-zinc-200"
              aria-label="Audio"
            >
              {muted ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4 text-[#D4AF37]" />}
            </button>
            <button
              type="button"
              onClick={() => void handleForfeitMatch()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-950/80 hover:bg-red-900 border border-red-500/40 text-[11px] font-black text-red-200"
            >
              <Flag className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isTraining ? t('common.exit') : t('bc.surrenderBtn')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main 3D Isometric Battlefield Viewport */}
      <main className="relative flex-1 min-h-0">
        <BattleCommandScene3D
          state={battleState}
          playerSide={playerSide}
          highlights={highlights}
          selectedUnitId={selectedUnitId}
          airstrikePreviewActive={activeHandCard?.cardId === 'airstrike'}
          onTileClick={handleTileClick}
          onDropCardOnTile={handleDropCardOnTile}
        />

        {/* Compact Contextual Order Hint Bar (solid dark pill-free strip) */}
        {tacticalPrompt && (
          <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-10 px-3 py-1 rounded-md bg-[#0b0e15]/92 border border-[#D4AF37]/40 text-[11px] font-bold text-[#F5E6B8] shadow-lg whitespace-nowrap max-w-[92vw] truncate">
            {tacticalPrompt}
          </div>
        )}
      </main>

      {/* Bottom Interactive Tactical Card Fan & Command Points Dock */}
      <footer className="shrink-0 z-20 bg-[#0b0e15] border-t border-[#D4AF37]/35 px-2.5 sm:px-4 pt-2 pb-2.5">
        <div className="max-w-5xl mx-auto flex flex-col gap-2">
          {/* Command Points Bar + End Turn Button */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-[#D4AF37]">
                {t('bc.cpLabel')}:
              </span>
              <div className="flex items-center gap-1">
                {Array.from({ length: BC_MAX_CP }).map((_, idx) => {
                  const filled = idx < myCp;
                  const unlocked = idx < myMaxCp;
                  return (
                    <div
                      key={idx}
                      className={`w-4 h-3 sm:w-5 sm:h-3.5 rounded-sm border transition ${
                        filled
                          ? 'bg-[#D4AF37] border-[#FFF3C4] shadow-[0_0_8px_rgba(212,175,55,0.65)]'
                          : unlocked
                            ? 'bg-[#1c1a13] border-[#6b5828]'
                            : 'bg-[#10131a] border-white/10 opacity-40'
                      }`}
                    />
                  );
                })}
              </div>
              <span className="text-xs font-black text-white tabular-nums">
                {myCp}/{myMaxCp}
              </span>
            </div>

            <button
              type="button"
              disabled={!isMyTurn}
              onClick={handleEndTurn}
              className="px-4 py-1.5 rounded-lg bg-gradient-to-r from-[#D4AF37] to-[#AD8420] hover:brightness-110 disabled:opacity-40 text-black font-black text-xs uppercase tracking-wider shadow"
            >
              {t('bc.endTurnBtn')}
            </button>
          </div>

          {/* Interactive Hand of Military War Cards */}
          <div className="flex items-end justify-start sm:justify-center gap-2 overflow-x-auto pt-3 pb-1 px-1">
            {myHand.map((card) => {
              const def = BC_CARD_CATALOG[card.cardId];
              const playable = isMyTurn && myCp >= def.cost;
              const copy = getCardCopy(card.cardId);
              return (
                <BattleCommandCard
                  key={card.uid}
                  card={card}
                  playable={playable}
                  selected={selectedCardUid === card.uid}
                  compact
                  label={copy.label}
                  subtitle={copy.subtitle}
                  onSelect={() => {
                    if (!playable) return;
                    battleCommandAudio.playCardSlide();
                    setSelectedUnitId(null);
                    setSelectedCardUid((prev) => (prev === card.uid ? null : card.uid));
                  }}
                  onDragStartCard={() => {
                    battleCommandAudio.playCardSlide();
                    setSelectedUnitId(null);
                    setDraggingCardUid(card.uid);
                    setSelectedCardUid(card.uid);
                  }}
                  onDragEndCard={() => setDraggingCardUid(null)}
                />
              );
            })}
          </div>
        </div>
      </footer>

      {/* Victory / Defeat Overlay Modal */}
      {battleState.winner && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border-2 border-[#D4AF37]/60 bg-[#11151f] p-6 text-center space-y-4 shadow-2xl">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/45 flex items-center justify-center">
              {iWon ? (
                <Crown className="w-8 h-8 text-[#F3D06B]" />
              ) : (
                <ShieldCheck className="w-8 h-8 text-red-400" />
              )}
            </div>

            <h2 className={`text-2xl font-black ${iWon ? 'text-[#F3D06B]' : 'text-red-400'}`}>
              {iWon ? t('bc.victoryTitle') : t('bc.defeatTitle')}
            </h2>

            <p className="text-sm text-zinc-300">
              {battleState.winReason === 'hq_destroyed'
                ? t('bc.reasonHq')
                : battleState.winReason === 'kills_reached'
                  ? t('bc.reasonKills')
                  : t('bc.reasonForfeit')}
            </p>

            {payoutNotice && (
              <div className="rounded-xl bg-emerald-950/80 border border-emerald-400/45 px-4 py-2.5 text-xs font-black text-emerald-300">
                {payoutNotice}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-2">
              {isTraining ? (
                <button
                  type="button"
                  onClick={handleStartTraining}
                  className="py-3 rounded-xl bg-[#D4AF37] text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" />
                  {t('bc.playAgain')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setPhase('lobby');
                    setActiveMatch(null);
                  }}
                  className="py-3 rounded-xl bg-[#D4AF37] text-black font-black text-xs uppercase tracking-wider"
                >
                  {t('bc.newMatch')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setPhase('lobby');
                  setActiveMatch(null);
                  setIsTraining(false);
                }}
                className="py-3 rounded-xl bg-[#1b202e] border border-white/15 text-zinc-200 font-black text-xs uppercase tracking-wider"
              >
                {t('bc.backLobby')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rules Guide Modal */}
      {showRulesModal && <BattleRulesModal onClose={() => setShowRulesModal(false)} t={t} />}
    </div>
  );
};

function BattleRulesModal({
  onClose,
  t,
}: {
  onClose: () => void;
  t: (key: string) => string;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[#D4AF37]/45 bg-[#11151f] p-5 space-y-4 text-left shadow-2xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h3 className="text-base font-black text-[#F3D06B] flex items-center gap-2">
            <BookOpen className="w-4 h-4" />
            {t('bc.rulesModalTitle')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ul className="space-y-2.5 text-xs text-zinc-300 leading-relaxed">
          <li>• <strong className="text-white">{t('bc.rule1Title')}:</strong> {t('bc.rule1Body')}</li>
          <li>• <strong className="text-white">{t('bc.rule2Title')}:</strong> {t('bc.rule2Body')}</li>
          <li>• <strong className="text-white">{t('bc.rule3Title')}:</strong> {t('bc.rule3Body')}</li>
          <li>• <strong className="text-white">{t('bc.rule4Title')}:</strong> {t('bc.rule4Body')}</li>
          <li>• <strong className="text-white">{t('bc.rule5Title')}:</strong> {t('bc.rule5Body')}</li>
        </ul>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-[#D4AF37] text-black font-black text-xs uppercase tracking-wider"
        >
          {t('bc.understoodBtn')}
        </button>
      </div>
    </div>
  );
}
