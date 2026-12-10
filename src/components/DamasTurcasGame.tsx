import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Clock,
  Crown,
  Flag,
  Globe,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { useI18n } from '../lib/i18n';
import type { User } from '../types';
import {
  type BoardPos,
  type TurkishGameState,
  type TurkishPiece,
  type TurkishSide,
  applyTurkishStep,
  chooseTurkishAiNextStep,
  countPieces,
  createInitialGameState,
  formatSquareCoord,
  getImmediateStepsForSquare,
  getLegalMoveSequences,
  getMovablePieceKeys,
  opponentOf,
} from '../lib/turkishDraughtsEngine';
import { turkishDraughtsAudio } from '../lib/turkishDraughtsAudio';
import {
  TURKISH_COPY,
  TURKISH_LOCALE_CONFIGS,
  type TurkishCurrency,
  type TurkishLocale,
  countryCodeToFlag,
  formatTurkishMoney,
} from '../lib/turkishDraughtsI18n';
import {
  TURKISH_MIN_STAKE,
  type TurkishMatchRow,
  cancelWaitingTurkishMatch,
  commitTurkishMatchMove,
  convertTurkishAmount,
  createTurkishMatch,
  debitTurkishStakeRpc,
  fetchOpenTurkishMatches,
  finishTurkishMatchStatus,
  joinTurkishMatch,
  payoutTurkishMatchWinner,
  refundTurkishStakeRpc,
  round2,
  sanitizeRateBrlPerUsd,
  subscribeToOpenTurkishMatches,
  subscribeToTurkishMatch,
  validateTurkishStake,
} from '../lib/turkishDraughtsSupabase';
import { notifyRegisteredPlayersRoomCreated } from '../lib/inviteEmail';
import { entrarNaPartida } from '../lib/matchEntry';

interface DamasTurcasGameProps {
  user: User | null;
  token?: string | null;
  onBack: () => void;
  onRequireLogin: () => void;
  onOpenWallet: () => void;
  onBalanceChanged: (newBalanceCents: number) => void;
  onRefreshUser: () => void;
}

const TURN_DURATION_SEC = 45;
const FILES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

type GamePhase = 'lobby' | 'waiting' | 'playing';

export const DamasTurcasGame: React.FC<DamasTurcasGameProps> = ({
  user,
  token = null,
  onBack,
  onRequireLogin,
  onOpenWallet,
  onBalanceChanged,
  onRefreshUser,
}) => {
  const { currency, exchangeRate, usdRates, isBrazil } = useCurrency();
  const { lang } = useI18n();
  const liveBrlPerUsd = sanitizeRateBrlPerUsd(exchangeRate);

  const mapGlobalLangToTurkishLocale = (code: string): TurkishLocale => {
    if (code === 'pt') return 'pt';
    if (code === 'es') return 'es';
    if (code === 'tr') return 'tr';
    return 'en';
  };

  const [locale, setLocale] = useState<TurkishLocale>(() =>
    mapGlobalLangToTurkishLocale(lang || (isBrazil ? 'pt' : 'en')),
  );
  const localeCfg = TURKISH_LOCALE_CONFIGS[locale];
  const copy = TURKISH_COPY[locale];

  const [stakeCurrency, setStakeCurrency] = useState<TurkishCurrency>(
    currency === 'BRL' ? 'BRL' : 'USD',
  );
  const [stakeInput, setStakeInput] = useState<string>(() => {
    const cur: TurkishCurrency = currency === 'BRL' ? 'BRL' : 'USD';
    const min = TURKISH_MIN_STAKE[cur];
    return cur === 'BRL' ? min.toFixed(2).replace('.', ',') : min.toFixed(2);
  });

  useEffect(() => {
    setLocale(mapGlobalLangToTurkishLocale(lang));
  }, [lang]);

  useEffect(() => {
    const nextCur: TurkishCurrency = currency === 'BRL' ? 'BRL' : 'USD';
    setStakeCurrency(nextCur);
    const min = TURKISH_MIN_STAKE[nextCur];
    setStakeInput(nextCur === 'BRL' ? min.toFixed(2).replace('.', ',') : min.toFixed(2));
  }, [currency]);

  // Simulated local wallet (BRL) used only when guest practices without an account
  const [simulatedBalanceBrl, setSimulatedBalanceBrl] = useState<number>(100.0);

  const [muted, setMuted] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  const [phase, setPhase] = useState<GamePhase>('lobby');
  const [isAiMatch, setIsAiMatch] = useState(false);
  const [openMatches, setOpenMatches] = useState<TurkishMatchRow[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showWalletCta, setShowWalletCta] = useState(false);

  const [activeMatch, setActiveMatch] = useState<TurkishMatchRow | null>(null);
  const [gameState, setGameState] = useState<TurkishGameState>(createInitialGameState);
  const [selectedPos, setSelectedPos] = useState<BoardPos | null>(null);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(TURN_DURATION_SEC);
  const [aiThinking, setAiThinking] = useState(false);
  const [payoutBanner, setPayoutBanner] = useState<string | null>(null);
  const [moveHistory, setMoveHistory] = useState<string[]>([]);

  const paidBrlByMatchRef = useRef<Map<string, number>>(new Map());
  const rewardedMatchIdsRef = useRef<Set<string>>(new Set());
  const prevMoveCountRef = useRef<number>(0);
  const lastTickSecRef = useRef<number>(TURN_DURATION_SEC);

  useEffect(() => {
    turkishDraughtsAudio.setMuted(muted);
  }, [muted]);

  const walletBalanceBrl = useMemo(() => {
    if (user) {
      return round2(Math.max(0, (user.balanceCents || 0) / 100));
    }
    return simulatedBalanceBrl;
  }, [user, simulatedBalanceBrl]);

  const walletBalanceInActiveCurrency = useMemo(
    () => convertTurkishAmount(walletBalanceBrl, 'BRL', stakeCurrency, liveBrlPerUsd),
    [walletBalanceBrl, stakeCurrency, liveBrlPerUsd],
  );

  const parsedStakeAmount = useMemo(() => {
    const clean = stakeInput.trim().replace(/\s/g, '').replace(',', '.');
    const n = Number(clean);
    return Number.isFinite(n) && n > 0 ? round2(n) : 0;
  }, [stakeInput]);

  const stakeValidation = useMemo(
    () => validateTurkishStake(parsedStakeAmount, stakeCurrency),
    [parsedStakeAmount, stakeCurrency],
  );

  const previewWinnerPayout = useMemo(() => {
    const pot = round2(parsedStakeAmount * 2);
    return round2(pot * 0.9);
  }, [parsedStakeAmount]);

  function handleSelectLocale(nextLocale: TurkishLocale) {
    setLocale(nextLocale);
    const nextCfg = TURKISH_LOCALE_CONFIGS[nextLocale];
    setStakeCurrency(nextCfg.currency);
    setStakeInput(
      nextCfg.currency === 'BRL'
        ? nextCfg.minStake.toFixed(2).replace('.', ',')
        : nextCfg.minStake.toFixed(2),
    );
    setErrorMsg(null);
    setShowWalletCta(false);
  }

  function handleSelectCurrency(nextCurr: TurkishCurrency) {
    setStakeCurrency(nextCurr);
    const min = TURKISH_MIN_STAKE[nextCurr];
    setStakeInput(nextCurr === 'BRL' ? min.toFixed(2).replace('.', ',') : min.toFixed(2));
    setErrorMsg(null);
    setShowWalletCta(false);
  }

  const loadLobbyMatches = useCallback(async (silent = false) => {
    if (!silent) setLoadingRooms(true);
    const { matches } = await fetchOpenTurkishMatches();
    setOpenMatches(matches);
    if (!silent) setLoadingRooms(false);
  }, []);

  useEffect(() => {
    if (phase !== 'lobby') return;
    void loadLobbyMatches(false);
    const unsubscribe = subscribeToOpenTurkishMatches(() => {
      void loadLobbyMatches(true);
    });
    const poll = window.setInterval(() => {
      void loadLobbyMatches(true);
    }, 10000);
    return () => {
      unsubscribe();
      window.clearInterval(poll);
    };
  }, [phase, loadLobbyMatches]);

  const activeMatchId = activeMatch?.id ?? null;

  useEffect(() => {
    if (!activeMatchId || isAiMatch) return;

    const unsubscribe = subscribeToTurkishMatch(activeMatchId, (updated) => {
      setActiveMatch(updated);
      const incomingState = updated.board_state.state;

      if (incomingState.moveCount > prevMoveCountRef.current) {
        prevMoveCountRef.current = incomingState.moveCount;
        if (incomingState.winner) {
          turkishDraughtsAudio.playVictory();
        } else if (incomingState.lastMove?.capturedPos) {
          turkishDraughtsAudio.playCapture();
        } else {
          turkishDraughtsAudio.playMove();
        }
        if (incomingState.lastMove) {
          const lm = incomingState.lastMove;
          setMoveHistory((prev) => [
            `${lm.side === 'white' ? '⚪' : '⚫'} ${formatSquareCoord(lm.from)}${lm.capturedPos ? '×' : '→'}${formatSquareCoord(lm.to)}`,
            ...prev.slice(0, 29),
          ]);
        }
      }

      setGameState(incomingState);
      setSelectedPos(incomingState.chainPos ? { ...incomingState.chainPos } : null);

      if (updated.status === 'playing' && phase === 'waiting') {
        setPhase('playing');
        setTurnSecondsLeft(TURN_DURATION_SEC);
      } else if (updated.status === 'finished') {
        setPhase('playing');
        onRefreshUser();
      } else if (updated.status === 'cancelled') {
        setActiveMatch(null);
        setPhase('lobby');
      }
    });

    return () => unsubscribe();
  }, [activeMatchId, isAiMatch, phase, onRefreshUser]);

  const mySide: TurkishSide = useMemo(() => {
    if (isAiMatch) return 'white';
    if (activeMatch && user && activeMatch.player2_id === user.id) return 'black';
    return 'white';
  }, [isAiMatch, activeMatch, user]);

  const isBoardFlipped = mySide === 'black';

  const isMyTurn = useMemo(() => {
    if (phase !== 'playing' || gameState.winner) return false;
    if (isAiMatch) return gameState.currentTurn === 'white';
    if (!activeMatch || activeMatch.status !== 'playing') return false;
    return gameState.currentTurn === mySide;
  }, [phase, gameState.winner, gameState.currentTurn, isAiMatch, activeMatch, mySide]);

  const legalInfo = useMemo(() => getLegalMoveSequences(gameState), [gameState]);
  const movableKeys = useMemo(() => getMovablePieceKeys(gameState), [gameState]);

  useEffect(() => {
    if (gameState.chainPos && isMyTurn) {
      setSelectedPos({ ...gameState.chainPos });
    }
  }, [gameState.chainPos, isMyTurn]);

  const activeTargets = useMemo(() => {
    if (!selectedPos || !isMyTurn) return [];
    return getImmediateStepsForSquare(gameState, selectedPos.row, selectedPos.col);
  }, [selectedPos, isMyTurn, gameState]);

  const targetByKey = useMemo(() => {
    const map = new Map<string, (typeof activeTargets)[number]>();
    for (const opt of activeTargets) {
      map.set(`${opt.to.row},${opt.to.col}`, opt);
    }
    return map;
  }, [activeTargets]);

  const counts = useMemo(() => countPieces(gameState.board), [gameState.board]);

  const flatPieces = useMemo(() => {
    const list: Array<{ piece: TurkishPiece; row: number; col: number }> = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = gameState.board[r][c];
        if (p) list.push({ piece: p, row: r, col: c });
      }
    }
    return list;
  }, [gameState.board]);

  const triggerWinnerPayoutIfMe = useCallback(
    async (match: TurkishMatchRow, winnerSide: TurkishSide) => {
      if (!user?.email) return;
      const winnerId = winnerSide === 'white' ? match.player1_id : match.player2_id;
      if (!winnerId || winnerId !== user.id) return;
      if (rewardedMatchIdsRef.current.has(match.id)) return;
      rewardedMatchIdsRef.current.add(match.id);

      const payout = await payoutTurkishMatchWinner({
        matchId: match.id,
        winnerEmail: user.email,
        betAmount: match.bet_amount,
        currency: match.currency,
        exchangeRate: match.board_state.meta.exchangeRate || liveBrlPerUsd,
      });

      if (payout.ok) {
        if (payout.newBalanceCents !== null) {
          onBalanceChanged(payout.newBalanceCents);
        }
        setPayoutBanner(
          `${copy.payoutCredited} +${formatTurkishMoney(payout.winnerPayout, match.currency)}`,
        );
        onRefreshUser();
      }
    },
    [user, liveBrlPerUsd, onBalanceChanged, onRefreshUser, copy.payoutCredited],
  );

  useEffect(() => {
    if (phase !== 'playing' || gameState.winner) return;
    setTurnSecondsLeft(TURN_DURATION_SEC);
    lastTickSecRef.current = TURN_DURATION_SEC;
  }, [phase, gameState.currentTurn, gameState.winner]);

  useEffect(() => {
    if (phase !== 'playing' || gameState.winner) return;
    if (!isAiMatch && activeMatch?.status !== 'playing') return;

    const timer = window.setInterval(() => {
      setTurnSecondsLeft((prev) => {
        const next = Math.max(0, prev - 1);
        if (next <= 10 && next > 0 && next !== lastTickSecRef.current) {
          lastTickSecRef.current = next;
          turkishDraughtsAudio.playTick();
        }
        if (next === 0) {
          const winnerSide = opponentOf(gameState.currentTurn);
          const timedOutState: TurkishGameState = {
            ...gameState,
            winner: winnerSide,
            winReason: 'timeout',
            chainPos: null,
            chainLastDir: null,
          };
          turkishDraughtsAudio.playVictory();
          setGameState(timedOutState);

          if (!isAiMatch && activeMatch) {
            const winnerId =
              winnerSide === 'white' ? activeMatch.player1_id : activeMatch.player2_id;
            if (winnerId) {
              void (async () => {
                const { claimed } = await finishTurkishMatchStatus({
                  matchId: activeMatch.id,
                  winnerId,
                  nextState: timedOutState,
                  meta: activeMatch.board_state.meta,
                });
                if (claimed) {
                  await triggerWinnerPayoutIfMe(activeMatch, winnerSide);
                }
              })();
            }
          }
        }
        return next;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [phase, gameState, isAiMatch, activeMatch, triggerWinnerPayoutIfMe]);

  useEffect(() => {
    if (!isAiMatch || phase !== 'playing' || gameState.winner) return;
    if (gameState.currentTurn !== 'black') return;

    setAiThinking(true);
    const delay = gameState.chainPos ? 420 : 620;
    const timeoutId = window.setTimeout(() => {
      const choice = chooseTurkishAiNextStep(gameState);
      if (!choice) {
        setAiThinking(false);
        return;
      }
      const res = applyTurkishStep(gameState, choice.from, choice.to);
      if (res.ok) {
        prevMoveCountRef.current = res.nextState.moveCount;
        if (res.nextState.winner) {
          turkishDraughtsAudio.playVictory();
        } else if (res.wasPromotion) {
          turkishDraughtsAudio.playPromotion();
        } else if (res.wasCapture) {
          turkishDraughtsAudio.playCapture();
        } else {
          turkishDraughtsAudio.playMove();
        }
        setGameState(res.nextState);
        setMoveHistory((prev) => [
          `⚫ ${formatSquareCoord(choice.from)}${res.wasCapture ? '×' : '→'}${formatSquareCoord(choice.to)}`,
          ...prev.slice(0, 29),
        ]);
      }
      setAiThinking(false);
    }, delay);

    return () => window.clearTimeout(timeoutId);
  }, [isAiMatch, phase, gameState]);

  async function handleSquareClick(row: number, col: number) {
    if (!isMyTurn || busyAction) return;

    const clickedKey = `${row},${col}`;
    const targetOpt = targetByKey.get(clickedKey);

    if (selectedPos && targetOpt) {
      const prevSnapshot = gameState;
      const res = applyTurkishStep(gameState, selectedPos, { row, col });
      if (!res.ok) return;

      if (res.nextState.winner) {
        turkishDraughtsAudio.playVictory();
      } else if (res.wasPromotion) {
        turkishDraughtsAudio.playPromotion();
      } else if (res.wasCapture) {
        turkishDraughtsAudio.playCapture();
      } else {
        turkishDraughtsAudio.playMove();
      }

      prevMoveCountRef.current = res.nextState.moveCount;
      setGameState(res.nextState);
      setSelectedPos(res.chainContinues ? { row, col } : null);
      setMoveHistory((prev) => [
        `${mySide === 'white' ? '⚪' : '⚫'} ${formatSquareCoord(selectedPos)}${res.wasCapture ? '×' : '→'}${formatSquareCoord({ row, col })}`,
        ...prev.slice(0, 29),
      ]);

      if (!isAiMatch && activeMatch) {
        const winnerId = res.nextState.winner
          ? res.nextState.winner === 'white'
            ? activeMatch.player1_id
            : activeMatch.player2_id
          : null;

        const syncRes = await commitTurkishMatchMove({
          matchId: activeMatch.id,
          expectedTurn: prevSnapshot.currentTurn,
          nextState: res.nextState,
          meta: activeMatch.board_state.meta,
          winnerId,
        });

        if (!syncRes.ok) {
          setGameState(prevSnapshot);
          setSelectedPos(prevSnapshot.chainPos);
          setErrorMsg(syncRes.error || 'Não foi possível sincronizar a jogada.');
          return;
        }

        if (syncRes.match) {
          setActiveMatch(syncRes.match);
          if (res.nextState.winner) {
            await triggerWinnerPayoutIfMe(syncRes.match, res.nextState.winner);
          }
        }
      }
      return;
    }

    if (gameState.chainPos) {
      setSelectedPos({ ...gameState.chainPos });
      return;
    }

    const clickedPiece = gameState.board[row][col];
    if (clickedPiece && clickedPiece.side === mySide && movableKeys.has(clickedKey)) {
      if (selectedPos && selectedPos.row === row && selectedPos.col === col) {
        setSelectedPos(null);
      } else {
        setSelectedPos({ row, col });
      }
    } else {
      setSelectedPos(null);
    }
  }

  async function handleCreateOnlineMatch(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setShowWalletCta(false);

    if (!stakeValidation.valid) {
      setErrorMsg(
        `${copy.minStakeError} (${formatTurkishMoney(stakeValidation.min, stakeCurrency)})`,
      );
      return;
    }

    const requiredBrl = convertTurkishAmount(
      parsedStakeAmount,
      stakeCurrency,
      'BRL',
      liveBrlPerUsd,
    );
    const requiredBrlCents = Math.max(200, Math.round(requiredBrl * 100));

    setBusyAction(true);
    setPayoutBanner(null);

    const entry = await entrarNaPartida({
      gameId: 'damas_turcas',
      gameLabel: 'Damas Turcas',
      action: 'create',
      user,
      token,
      currency,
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
      setErrorMsg(entry.error || copy.insufficientBalance);
      setShowWalletCta(Boolean(entry.insufficient));
      return;
    }

    const { match, error: createErr } = await createTurkishMatch({
      userId: user!.id,
      username: user!.name || 'Jogador',
      countryCode: localeCfg.countryCode,
      betAmount: parsedStakeAmount,
      currency: stakeCurrency,
      exchangeRate: liveBrlPerUsd,
    });

    if (createErr || !match) {
      const refund = await refundTurkishStakeRpc({
        email: user!.email,
        amountBrl: entry.chargedBrlAmount,
      });
      if (refund.newBalanceCents !== null) {
        onBalanceChanged(refund.newBalanceCents);
      } else {
        onRefreshUser();
      }
      setBusyAction(false);
      setErrorMsg(createErr || 'Não foi possível criar a mesa no Supabase.');
      return;
    }

    paidBrlByMatchRef.current.set(match.id, entry.chargedBrlAmount);
    void notifyRegisteredPlayersRoomCreated({
      senderUserId: user!.id,
      senderName: user!.name || 'Jogador',
      gameType: 'damas_turcas',
      gameName: 'Damas Turcas',
      roomCode: match.id,
      stakeBrlCents: Math.round(entry.chargedBrlAmount * 100),
    });
    prevMoveCountRef.current = 0;
    setIsAiMatch(false);
    setActiveMatch(match);
    setGameState(match.board_state.state);
    setMoveHistory([]);
    setSelectedPos(null);
    setPhase('waiting');
    setBusyAction(false);
  }

  async function handleJoinOnlineMatch(target: TurkishMatchRow) {
    setErrorMsg(null);
    setShowWalletCta(false);

    if (busyAction) return;

    if (user && target.player1_id === user.id) {
      setIsAiMatch(false);
      setActiveMatch(target);
      setGameState(target.board_state.state);
      setPhase(target.status === 'playing' ? 'playing' : 'waiting');
      return;
    }

    const roomRate = target.board_state.meta.exchangeRate || liveBrlPerUsd;
    const requiredBrl = convertTurkishAmount(target.bet_amount, target.currency, 'BRL', roomRate);
    const requiredBrlCents = Math.max(200, Math.round(requiredBrl * 100));

    setBusyAction(true);
    setPayoutBanner(null);

    const entry = await entrarNaPartida({
      gameId: 'damas_turcas',
      gameLabel: 'Damas Turcas',
      action: 'join',
      user,
      token,
      currency,
      exchangeRate: roomRate,
      usdRates,
      stakeBrlCents: requiredBrlCents,
      debitViaSupabase: true,
      roomCode: target.id.slice(0, 6),
      onRequireLogin,
      onOpenWallet,
      onBalanceChanged,
      onRefreshUser,
    });

    if (!entry.ok) {
      setBusyAction(false);
      setErrorMsg(entry.error || copy.insufficientBalance);
      setShowWalletCta(Boolean(entry.insufficient));
      return;
    }

    const { match, error: joinErr } = await joinTurkishMatch({
      match: target,
      userId: user!.id,
      username: user!.name || 'Jogador',
      countryCode: localeCfg.countryCode,
    });

    if (joinErr || !match) {
      const refund = await refundTurkishStakeRpc({
        email: user!.email,
        amountBrl: entry.chargedBrlAmount,
      });
      if (refund.newBalanceCents !== null) {
        onBalanceChanged(refund.newBalanceCents);
      } else {
        onRefreshUser();
      }
      setBusyAction(false);
      setErrorMsg(joinErr || 'Não foi possível entrar nesta mesa.');
      void loadLobbyMatches(true);
      return;
    }

    paidBrlByMatchRef.current.set(match.id, entry.chargedBrlAmount);
    prevMoveCountRef.current = match.board_state.state.moveCount;
    setIsAiMatch(false);
    setActiveMatch(match);
    setGameState(match.board_state.state);
    setMoveHistory([]);
    setSelectedPos(null);
    setTurnSecondsLeft(TURN_DURATION_SEC);
    setPhase('playing');
    setBusyAction(false);
  }

  async function handleCancelWaitingMatch() {
    if (!activeMatch || !user || busyAction) return;
    setBusyAction(true);
    const cancelled = await cancelWaitingTurkishMatch(activeMatch.id, user.id);
    const paidBrl =
      paidBrlByMatchRef.current.get(activeMatch.id) ??
      convertTurkishAmount(
        activeMatch.bet_amount,
        activeMatch.currency,
        'BRL',
        activeMatch.board_state.meta.exchangeRate || liveBrlPerUsd,
      );
    paidBrlByMatchRef.current.delete(activeMatch.id);

    if (cancelled && paidBrl > 0 && user.email) {
      const refund = await refundTurkishStakeRpc({ email: user.email, amountBrl: paidBrl });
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

  function handleStartPracticeAi() {
    setErrorMsg(null);
    setShowWalletCta(false);
    setPayoutBanner(null);
    setIsAiMatch(true);
    setActiveMatch(null);
    const fresh = createInitialGameState();
    prevMoveCountRef.current = 0;
    setGameState(fresh);
    setSelectedPos(null);
    setMoveHistory([]);
    setTurnSecondsLeft(TURN_DURATION_SEC);
    setPhase('playing');
    if (!user && simulatedBalanceBrl <= 0) setSimulatedBalanceBrl(100);
  }

  async function handleResign() {
    if (gameState.winner) return;
    const winnerSide = opponentOf(mySide);
    const resignedState: TurkishGameState = {
      ...gameState,
      winner: winnerSide,
      winReason: 'resign',
      chainPos: null,
      chainLastDir: null,
    };
    setGameState(resignedState);
    turkishDraughtsAudio.playMove();

    if (!isAiMatch && activeMatch) {
      const winnerId =
        winnerSide === 'white' ? activeMatch.player1_id : activeMatch.player2_id;
      if (winnerId) {
        await finishTurkishMatchStatus({
          matchId: activeMatch.id,
          winnerId,
          nextState: resignedState,
          meta: activeMatch.board_state.meta,
        });
      }
    }
  }

  function handleReturnToLobby() {
    setActiveMatch(null);
    setIsAiMatch(false);
    setSelectedPos(null);
    setPayoutBanner(null);
    setErrorMsg(null);
    setPhase('lobby');
  }

  function winReasonText(reason: TurkishGameState['winReason']): string {
    switch (reason) {
      case 'all_captured':
        return copy.reasonAllCaptured;
      case 'blocked':
        return copy.reasonBlocked;
      case 'king_vs_single_man':
        return copy.reasonKingVsMan;
      case 'timeout':
        return copy.reasonTimeout;
      case 'resign':
        return copy.reasonResign;
      default:
        return '';
    }
  }

  const bottomPlayer = useMemo(() => {
    if (isAiMatch) {
      return {
        name: user?.name || 'Você',
        flag: localeCfg.flag,
        side: 'white' as TurkishSide,
        pieces: counts.whiteMen + counts.whiteKings,
        kings: counts.whiteKings,
        captured: gameState.capturedByWhite,
      };
    }
    const meta = activeMatch?.board_state.meta;
    if (mySide === 'white') {
      return {
        name: meta?.player1Name || user?.name || 'Jogador 1',
        flag: countryCodeToFlag(meta?.player1Country || localeCfg.countryCode),
        side: 'white' as TurkishSide,
        pieces: counts.whiteMen + counts.whiteKings,
        kings: counts.whiteKings,
        captured: gameState.capturedByWhite,
      };
    }
    return {
      name: meta?.player2Name || user?.name || 'Jogador 2',
      flag: countryCodeToFlag(meta?.player2Country || localeCfg.countryCode),
      side: 'black' as TurkishSide,
      pieces: counts.blackMen + counts.blackKings,
      kings: counts.blackKings,
      captured: gameState.capturedByBlack,
    };
  }, [
    isAiMatch,
    activeMatch,
    mySide,
    user,
    localeCfg,
    counts,
    gameState.capturedByWhite,
    gameState.capturedByBlack,
  ]);

  const topPlayer = useMemo(() => {
    if (isAiMatch) {
      return {
        name: 'Usta AI · Istanbul',
        flag: '🇹🇷',
        side: 'black' as TurkishSide,
        pieces: counts.blackMen + counts.blackKings,
        kings: counts.blackKings,
        captured: gameState.capturedByBlack,
      };
    }
    const meta = activeMatch?.board_state.meta;
    if (mySide === 'white') {
      return {
        name: meta?.player2Name || 'Aguardando...',
        flag: countryCodeToFlag(meta?.player2Country || 'TR'),
        side: 'black' as TurkishSide,
        pieces: counts.blackMen + counts.blackKings,
        kings: counts.blackKings,
        captured: gameState.capturedByBlack,
      };
    }
    return {
      name: meta?.player1Name || 'Jogador 1',
      flag: countryCodeToFlag(meta?.player1Country || 'BR'),
      side: 'white' as TurkishSide,
      pieces: counts.whiteMen + counts.whiteKings,
      kings: counts.whiteKings,
      captured: gameState.capturedByWhite,
    };
  }, [
    isAiMatch,
    activeMatch,
    mySide,
    counts,
    gameState.capturedByWhite,
    gameState.capturedByBlack,
  ]);

  const iWon = gameState.winner === mySide;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      {/* TOP BAR: Back + Title + Language/Currency Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/90 pb-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={phase === 'lobby' ? onBack : handleReturnToLobby}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300 transition-colors hover:border-[#FACC15]/60 hover:text-white"
            aria-label={copy.backToHub}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-wide text-white sm:text-3xl">
              {copy.title}
            </h1>
            <p className="mt-0.5 text-xs text-zinc-400">{copy.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1"
            role="group"
            aria-label="Idioma e Moeda"
          >
            {(Object.keys(TURKISH_LOCALE_CONFIGS) as TurkishLocale[]).map((locKey) => {
              const cfg = TURKISH_LOCALE_CONFIGS[locKey];
              const active = locale === locKey;
              return (
                <button
                  key={locKey}
                  type="button"
                  onClick={() => handleSelectLocale(locKey)}
                  className={`min-h-[34px] whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#FACC15] text-black'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <span className="mr-1">{cfg.flag}</span>
                  <span>{cfg.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setRulesOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-semibold text-zinc-200 transition-colors hover:border-[#FACC15]/60 hover:text-white"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#FACC15]" />
            <span>{copy.rulesButton}</span>
          </button>

          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? copy.soundOff : copy.soundOn}
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300 transition-colors hover:border-[#FACC15]/60 hover:text-white"
          >
            {muted ? (
              <VolumeX className="h-4 w-4 text-zinc-500" />
            ) : (
              <Volume2 className="h-4 w-4 text-[#FACC15]" />
            )}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          <span>{errorMsg}</span>
          {showWalletCta && (
            <button
              type="button"
              onClick={onOpenWallet}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 text-xs font-bold text-black hover:bg-[#EAB308]"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>{copy.recharge}</span>
            </button>
          )}
        </div>
      )}

      {/* VIEW 1: BETTING LOBBY */}
      {phase === 'lobby' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 sm:p-6 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-extrabold text-white">
                {copy.createMatchTitle}
              </h2>
              <div className="text-right text-xs text-zinc-400">
                <span>{copy.walletBalance}: </span>
                <strong className="font-mono tabular-nums text-[#FACC15]">
                  {formatTurkishMoney(walletBalanceInActiveCurrency, stakeCurrency)}
                </strong>
              </div>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              {copy.createMatchDesc}
            </p>

            <div className="mt-5">
              <div className="text-xs font-semibold text-zinc-300">
                {copy.entryStakeLabel}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-lg bg-zinc-950 p-1">
                {(['BRL', 'USD', 'TRY'] as TurkishCurrency[]).map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => handleSelectCurrency(curr)}
                    className={`min-h-[36px] rounded-md text-xs font-bold transition-colors ${
                      stakeCurrency === curr
                        ? 'bg-[#FACC15] text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {curr === 'BRL' ? '🇧🇷 BRL (R$)' : curr === 'USD' ? '🇺🇸 USD ($)' : '🇹🇷 TRY (₺)'}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleCreateOnlineMatch} className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-2">
                {(stakeCurrency === 'BRL'
                  ? TURKISH_LOCALE_CONFIGS.pt.quickStakes
                  : stakeCurrency === 'TRY'
                    ? TURKISH_LOCALE_CONFIGS.tr.quickStakes
                    : TURKISH_LOCALE_CONFIGS.en.quickStakes
                ).map((preset) => {
                  const selected = Math.abs(parsedStakeAmount - preset) < 0.01;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setStakeInput(
                          stakeCurrency === 'BRL'
                            ? preset.toFixed(2).replace('.', ',')
                            : preset.toFixed(2),
                        );
                        setErrorMsg(null);
                      }}
                      className={`font-mono tabular-nums min-h-[36px] rounded-lg border px-3 text-xs font-bold transition-colors ${
                        selected
                          ? 'border-[#FACC15] bg-[#FACC15]/15 text-[#FACC15]'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-zinc-600'
                      }`}
                    >
                      {formatTurkishMoney(preset, stakeCurrency)}
                    </button>
                  );
                })}
              </div>

              <div>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-mono text-sm font-bold text-[#FACC15]">
                    {stakeCurrency === 'BRL' ? 'R$' : stakeCurrency === 'TRY' ? '₺' : '$'}
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={stakeInput}
                    onChange={(e) => {
                      setStakeInput(e.target.value);
                      setErrorMsg(null);
                    }}
                    className={`font-mono tabular-nums min-h-[44px] w-full rounded-xl border bg-zinc-950 pr-4 pl-11 text-base font-bold text-white focus:outline-none ${
                      stakeValidation.valid
                        ? 'border-zinc-800 focus:border-[#FACC15]'
                        : 'border-red-500/70 focus:border-red-400'
                    }`}
                  />
                </div>
                <div className="mt-1.5 text-[11px] text-zinc-500">{copy.minEntryNotice}</div>
              </div>

              <div className="space-y-1.5 border-t border-zinc-800/80 pt-3 text-xs">
                <div className="flex items-center justify-between text-zinc-400">
                  <span>{copy.winnerPrizeLabel}</span>
                  <strong className="font-mono tabular-nums text-emerald-400">
                    {formatTurkishMoney(previewWinnerPayout, stakeCurrency)}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-zinc-500">
                  <span>Equivalente ({stakeCurrency === 'BRL' ? 'USD' : 'BRL'})</span>
                  <span className="font-mono tabular-nums text-zinc-300">
                    {stakeCurrency === 'BRL'
                      ? formatTurkishMoney(
                          convertTurkishAmount(parsedStakeAmount, 'BRL', 'USD', liveBrlPerUsd),
                          'USD',
                        )
                      : formatTurkishMoney(
                          convertTurkishAmount(parsedStakeAmount, stakeCurrency, 'BRL', liveBrlPerUsd),
                          'BRL',
                        )}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="submit"
                  disabled={busyAction || !stakeValidation.valid}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-4 text-sm font-extrabold text-black transition-colors hover:bg-[#EAB308] disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  <span>{busyAction ? copy.creatingRoom : copy.createRoomCta}</span>
                </button>

                <button
                  type="button"
                  onClick={handleStartPracticeAi}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-xs font-bold text-zinc-100 transition-colors hover:border-[#FACC15]/70 hover:text-[#FACC15]"
                >
                  <Bot className="h-4 w-4 text-[#FACC15]" />
                  <span>{copy.practiceAiCta}</span>
                </button>
              </div>
            </form>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5 sm:p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-4">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#FACC15]" />
                <h2 className="font-display text-xl font-extrabold text-white">
                  {copy.openRoomsTitle}
                </h2>
                <span className="font-mono tabular-nums text-xs text-zinc-400">
                  ({openMatches.length})
                </span>
              </div>

              <button
                type="button"
                onClick={() => void loadLobbyMatches(false)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300 hover:border-zinc-700 hover:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                <span>{copy.refresh}</span>
              </button>
            </div>

            {loadingRooms ? (
              <div className="py-12 text-center text-xs text-zinc-400">
                Carregando mesas ao vivo...
              </div>
            ) : openMatches.length === 0 ? (
              <div className="py-12 text-center">
                <Globe className="mx-auto h-9 w-9 text-zinc-600" />
                <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-zinc-400">
                  {copy.noOpenRooms}
                </p>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-zinc-800/80">
                {openMatches.map((m) => {
                  const prize = round2(m.bet_amount * 2 * 0.9);
                  const isMine = Boolean(user && m.player1_id === user.id);
                  return (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-1"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-bold text-white">
                          <span className="text-base">
                            {countryCodeToFlag(m.board_state.meta.player1Country)}
                          </span>
                          <span className="truncate">{m.board_state.meta.player1Name}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                          <span className="font-mono tabular-nums font-bold text-[#FACC15]">
                            {formatTurkishMoney(m.bet_amount, m.currency)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {copy.winnerPrizeLabel}:{' '}
                            <strong className="font-mono tabular-nums text-emerald-400">
                              {formatTurkishMoney(prize, m.currency)}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleJoinOnlineMatch(m)}
                        className="min-h-[40px] shrink-0 rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black transition-colors hover:bg-[#EAB308] disabled:opacity-50"
                      >
                        {isMine ? copy.waitingOpponent.slice(0, 16) : copy.joinMatchCta}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-6 border-t border-zinc-800/80 pt-4 text-xs leading-relaxed text-zinc-400">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>Türk Daması 100% Oficial</span>
              </div>
              <p className="mt-1">
                Tabuleiro monocromático 8×8 · 16 peças nas fileiras 2 e 3 · Captura ortogonal
                com remoção imediata · Lei da Maioria obrigatória · Dama Torre sem retorno 180°.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: WAITING FOR OPPONENT */}
      {phase === 'waiting' && activeMatch && (
        <div className="mx-auto mt-8 max-w-lg rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FACC15]/15 text-[#FACC15]">
            <Users className="h-7 w-7" />
          </div>
          <h2 className="font-display mt-4 text-2xl font-extrabold text-white">
            {copy.waitingOpponent}
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            {copy.waitingOpponentDesc}
          </p>

          <div className="mt-5 flex items-center justify-center gap-4 text-xs text-zinc-300">
            <span>
              {copy.entryStakeLabel}:{' '}
              <strong className="font-mono tabular-nums text-[#FACC15]">
                {formatTurkishMoney(activeMatch.bet_amount, activeMatch.currency)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {copy.winnerPrizeLabel}:{' '}
              <strong className="font-mono tabular-nums text-emerald-400">
                {formatTurkishMoney(round2(activeMatch.bet_amount * 2 * 0.9), activeMatch.currency)}
              </strong>
            </span>
          </div>

          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleCancelWaitingMatch()}
            className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-5 text-xs font-bold text-red-200 hover:bg-red-500/20 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
            <span>{copy.cancelAndRefund}</span>
          </button>
        </div>
      )}

      {/* VIEW 3: ACTIVE REALISTIC 3D MONOCHROME TURKISH DRAUGHTS BOARD */}
      {phase === 'playing' && (
        <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="flex flex-col items-center lg:col-span-8">
            {/* Opponent Bar */}
            <div className="mb-3 flex w-full max-w-[600px] items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#0D0D0F] px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="text-xl" aria-hidden="true">
                  {topPlayer.flag}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-white">{topPlayer.name}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                    <span>{topPlayer.side === 'white' ? copy.whiteSide : copy.blackSide}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {topPlayer.pieces} {copy.piecesLeft}
                    </span>
                    {topPlayer.kings > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[#FACC15]">
                          {topPlayer.kings} {copy.kingsCount}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div
                className={`flex items-center gap-1.5 font-mono tabular-nums text-sm font-bold ${
                  !gameState.winner && gameState.currentTurn === topPlayer.side
                    ? turnSecondsLeft <= 10
                      ? 'text-red-400'
                      : 'text-[#FACC15]'
                    : 'text-zinc-500'
                }`}
              >
                <Clock className="h-4 w-4" />
                <span>
                  {!gameState.winner && gameState.currentTurn === topPlayer.side
                    ? `00:${String(turnSecondsLeft).padStart(2, '0')}`
                    : '00:45'}
                </span>
              </div>
            </div>

            {/* Turn & Mandatory Capture Status */}
            <div className="mb-3 flex w-full max-w-[600px] flex-wrap items-center justify-between gap-2 px-1 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                {gameState.winner ? (
                  <span className="text-[#FACC15]">
                    {iWon ? copy.victoryTitle : copy.defeatTitle}
                  </span>
                ) : aiThinking ? (
                  <span className="text-zinc-300">{copy.aiThinking}</span>
                ) : isMyTurn ? (
                  <span className="text-emerald-400">{copy.yourTurn}</span>
                ) : (
                  <span className="text-zinc-400">{copy.opponentTurn}</span>
                )}
              </div>

              {!gameState.winner && isMyTurn && legalInfo.mustCapture && (
                <div className="font-semibold text-[#FACC15]">
                  {gameState.chainPos ? copy.chainContinue : copy.mandatoryCapture} ·{' '}
                  <span className="font-mono tabular-nums">{legalInfo.maxCaptureCount}×</span>
                </div>
              )}
            </div>

            {/* REALISTIC 3D CARVED WOOD & BEIGE TRAVERTINE MONOCHROME BOARD */}
            <div
              className="relative w-full max-w-[600px] select-none rounded-2xl p-3 sm:p-5"
              style={{
                background:
                  'linear-gradient(145deg, #543722 0%, #3a2415 48%, #28170d 100%)',
                boxShadow:
                  '0 28px 60px -12px rgba(0,0,0,0.85), inset 0 2px 1px rgba(255,226,184,0.22), inset 0 -4px 10px rgba(0,0,0,0.65)',
              }}
            >
              <div
                className="relative rounded-xl p-1.5 sm:p-2"
                style={{
                  border: '1px solid rgba(217, 179, 108, 0.38)',
                  background:
                    'linear-gradient(180deg, rgba(22,12,6,0.65) 0%, rgba(44,27,15,0.4) 100%)',
                  boxShadow: 'inset 0 3px 10px rgba(0,0,0,0.65)',
                }}
              >
                <div className="mb-1 grid grid-cols-8 px-1 text-center font-mono text-[10px] font-bold tracking-wider text-amber-200/65">
                  {(isBoardFlipped ? [...FILES].reverse() : FILES).map((f) => (
                    <span key={f}>{f}</span>
                  ))}
                </div>

                <div
                  className="relative aspect-square w-full overflow-hidden rounded-md"
                  style={{
                    background:
                      'linear-gradient(135deg, #e7d5b5 0%, #dcc59e 45%, #cfb489 100%)',
                    boxShadow:
                      'inset 0 0 0 1px rgba(90,58,28,0.55), 0 6px 18px rgba(0,0,0,0.45)',
                  }}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 opacity-25"
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(25deg, rgba(120,82,40,0.12) 0px, rgba(120,82,40,0.12) 2px, transparent 2px, transparent 11px), radial-gradient(circle at 22% 18%, rgba(255,250,235,0.65), transparent 55%)',
                    }}
                  />

                  <div className="relative z-10 grid h-full w-full grid-cols-8 grid-rows-8">
                    {Array.from({ length: 64 }).map((_, idx) => {
                      const displayRow = Math.floor(idx / 8);
                      const displayCol = idx % 8;
                      const boardRow = isBoardFlipped ? 7 - displayRow : displayRow;
                      const boardCol = isBoardFlipped ? 7 - displayCol : displayCol;
                      const sqKey = `${boardRow},${boardCol}`;

                      const isSelected =
                        selectedPos?.row === boardRow && selectedPos?.col === boardCol;
                      const targetOpt = targetByKey.get(sqKey);
                      const isMovableForced =
                        isMyTurn && legalInfo.mustCapture && movableKeys.has(sqKey);
                      const isLastMoveSq =
                        (gameState.lastMove?.from.row === boardRow &&
                          gameState.lastMove?.from.col === boardCol) ||
                        (gameState.lastMove?.to.row === boardRow &&
                          gameState.lastMove?.to.col === boardCol);

                      return (
                        <button
                          key={sqKey}
                          type="button"
                          onClick={() => void handleSquareClick(boardRow, boardCol)}
                          aria-label={`Casa ${formatSquareCoord({ row: boardRow, col: boardCol })}`}
                          className="relative flex h-full w-full items-center justify-center focus-visible:z-30 focus-visible:outline-2 focus-visible:outline-[#FACC15]"
                          style={{
                            boxShadow:
                              'inset 1px 1px 0 rgba(255,248,232,0.58), inset -1px -1px 0 rgba(102,68,32,0.34)',
                            backgroundColor: isSelected
                              ? 'rgba(245, 180, 20, 0.28)'
                              : isLastMoveSq
                                ? 'rgba(180, 130, 55, 0.22)'
                                : isMovableForced
                                  ? 'rgba(245, 158, 11, 0.14)'
                                  : 'transparent',
                          }}
                        >
                          {displayCol === 0 && (
                            <span className="pointer-events-none absolute top-0.5 left-1 font-mono text-[9px] font-bold text-[#6e4c2a]/65">
                              {8 - boardRow}
                            </span>
                          )}

                          {targetOpt && (
                            <span
                              className={`pointer-events-none flex items-center justify-center rounded-full transition-transform duration-150 ${
                                targetOpt.isCapture
                                  ? 'h-[62%] w-[62%] border-2 border-emerald-700 bg-emerald-500/25 shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                                  : 'h-[34%] w-[34%] bg-emerald-700/65 shadow-[0_2px_6px_rgba(0,0,0,0.28)]'
                              }`}
                            >
                              {targetOpt.isCapture && (
                                <span className="h-2.5 w-2.5 rounded-full bg-emerald-700" />
                              )}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Animated 3D Resin/Wood Pieces Layer */}
                  <div className="pointer-events-none absolute inset-0 z-20">
                    {flatPieces.map(({ piece, row, col }) => {
                      const displayRow = isBoardFlipped ? 7 - row : row;
                      const displayCol = isBoardFlipped ? 7 - col : col;
                      const sqKey = `${row},${col}`;
                      const isSelected = selectedPos?.row === row && selectedPos?.col === col;
                      const isForced =
                        isMyTurn && legalInfo.mustCapture && movableKeys.has(sqKey);
                      const isWhite = piece.side === 'white';

                      return (
                        <div
                          key={piece.id}
                          className="absolute top-0 left-0 flex h-[12.5%] w-[12.5%] items-center justify-center p-[10%]"
                          style={{
                            transform: `translate3d(${displayCol * 100}%, ${displayRow * 100}%, 0)`,
                            transition: 'transform 190ms cubic-bezier(0.16, 1, 0.3, 1)',
                            willChange: 'transform',
                          }}
                        >
                          <div
                            className="relative flex h-full w-full items-center justify-center rounded-full"
                            style={{
                              transform: isSelected
                                ? 'translateY(-3px) scale(1.06)'
                                : 'translateY(0) scale(1)',
                              transition: 'transform 150ms cubic-bezier(0.16, 1, 0.3, 1)',
                              background: isWhite
                                ? 'radial-gradient(circle at 32% 28%, #fffdf8 0%, #f4e6cc 48%, #d2b68b 84%, #a8875a 100%)'
                                : 'radial-gradient(circle at 32% 26%, #4b4744 0%, #24211f 45%, #11100f 85%, #060606 100%)',
                              boxShadow: isSelected
                                ? '0 10px 18px rgba(0,0,0,0.52), 0 0 0 2.5px #FACC15, inset 0 2px 3px rgba(255,255,255,0.55)'
                                : isForced
                                  ? '0 6px 12px rgba(0,0,0,0.45), 0 0 0 2px rgba(245,158,11,0.9), inset 0 2px 3px rgba(255,255,255,0.4)'
                                  : piece.king
                                    ? '0 7px 14px rgba(0,0,0,0.55), 0 0 0 2.5px #eab308, inset 0 2px 3px rgba(255,255,255,0.45)'
                                    : isWhite
                                      ? '0 5px 10px rgba(45,25,8,0.48), 0 2px 0 #9b7a4f, inset 0 2px 2px rgba(255,255,255,0.85)'
                                      : '0 6px 12px rgba(0,0,0,0.62), 0 2px 0 #090909, inset 0 2px 2px rgba(255,255,255,0.22)',
                            }}
                          >
                            <div
                              className="flex h-[74%] w-[74%] items-center justify-center rounded-full"
                              style={{
                                border: piece.king
                                  ? '1.5px solid rgba(250, 204, 21, 0.85)'
                                  : isWhite
                                    ? '1px solid rgba(154, 118, 72, 0.45)'
                                    : '1px solid rgba(255, 255, 255, 0.14)',
                                boxShadow: isWhite
                                  ? 'inset 0 2px 4px rgba(120,86,44,0.22)'
                                  : 'inset 0 2px 5px rgba(0,0,0,0.75)',
                              }}
                            >
                              {!piece.king && (
                                <span
                                  aria-hidden="true"
                                  className="h-[46%] w-[46%] rounded-full"
                                  style={{
                                    background: isWhite
                                      ? 'radial-gradient(circle at 30% 30%, rgba(255,255,255,0.95), rgba(210,178,132,0.18))'
                                      : 'radial-gradient(circle at 30% 30%, rgba(255,255,255,0.22), transparent 70%)',
                                  }}
                                />
                              )}

                              {piece.king && (
                                <Crown
                                  className="h-[62%] w-[62%] drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]"
                                  style={{ color: isWhite ? '#b45309' : '#facc15' }}
                                  strokeWidth={2.4}
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Player Bar */}
            <div className="mt-3 flex w-full max-w-[600px] items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#0D0D0F] px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="text-xl" aria-hidden="true">
                  {bottomPlayer.flag}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-white">{bottomPlayer.name}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                    <span>{bottomPlayer.side === 'white' ? copy.whiteSide : copy.blackSide}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {bottomPlayer.pieces} {copy.piecesLeft}
                    </span>
                    {bottomPlayer.kings > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[#FACC15]">
                          {bottomPlayer.kings} {copy.kingsCount}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div
                className={`flex items-center gap-1.5 font-mono tabular-nums text-sm font-bold ${
                  !gameState.winner && gameState.currentTurn === bottomPlayer.side
                    ? turnSecondsLeft <= 10
                      ? 'text-red-400'
                      : 'text-emerald-400'
                    : 'text-zinc-500'
                }`}
              >
                <Clock className="h-4 w-4" />
                <span>
                  {!gameState.winner && gameState.currentTurn === bottomPlayer.side
                    ? `00:${String(turnSecondsLeft).padStart(2, '0')}`
                    : '00:45'}
                </span>
              </div>
            </div>
          </div>

          {/* Right Panel: Match Info & Move Log */}
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
              <div className="text-xs font-semibold text-zinc-400">
                {isAiMatch ? 'Modo Treino · Türk Daması AI' : 'Mesa Oficial Online · Supabase'}
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-xs text-zinc-400">{copy.winnerPrizeLabel}</span>
                <span className="font-mono tabular-nums text-xl font-black text-emerald-400">
                  {isAiMatch
                    ? 'Treino Livre'
                    : activeMatch
                      ? formatTurkishMoney(
                          round2(activeMatch.bet_amount * 2 * 0.9),
                          activeMatch.currency,
                        )
                      : '—'}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-800 pt-4 text-xs">
                <div>
                  <div className="text-zinc-400">{copy.whiteSide}</div>
                  <div className="font-mono tabular-nums mt-0.5 text-sm font-bold text-white">
                    {copy.capturedLabel}: {gameState.capturedByWhite}
                  </div>
                </div>
                <div>
                  <div className="text-zinc-400">{copy.blackSide}</div>
                  <div className="font-mono tabular-nums mt-0.5 text-sm font-bold text-white">
                    {copy.capturedLabel}: {gameState.capturedByBlack}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex gap-2 border-t border-zinc-800 pt-4">
                {!gameState.winner ? (
                  <button
                    type="button"
                    onClick={() => void handleResign()}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-red-500/35 bg-red-500/10 px-3 text-xs font-bold text-red-200 hover:bg-red-500/20"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span>{copy.resign}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={isAiMatch ? handleStartPracticeAi : handleReturnToLobby}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#FACC15] px-3 text-xs font-extrabold text-black hover:bg-[#EAB308]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{isAiMatch ? copy.playAgain : copy.backToLobby}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-5">
              <div className="text-xs font-bold text-zinc-300">
                Histórico de Jogadas ({gameState.moveCount})
              </div>
              {moveHistory.length === 0 ? (
                <p className="mt-3 text-xs text-zinc-500">
                  Selecione uma peça marfim (fileiras 2 ou 3) para iniciar a partida.
                </p>
              ) : (
                <div className="mt-3 grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto font-mono tabular-nums text-xs text-zinc-300">
                  {moveHistory.map((entry, idx) => (
                    <div
                      key={`${idx}-${entry}`}
                      className="rounded-md bg-zinc-950 px-2.5 py-1.5"
                    >
                      {entry}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VICTORY / GAME OVER MODAL */}
      {phase === 'playing' && gameState.winner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[#FACC15]/45 bg-[#0D0D0F] p-6 text-center shadow-2xl">
            <div
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
                iWon ? 'bg-[#FACC15]/15 text-[#FACC15]' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              <Trophy className="h-7 w-7" />
            </div>

            <h2 className="font-display mt-4 text-2xl font-extrabold text-white">
              {iWon ? copy.victoryTitle : copy.defeatTitle}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-zinc-300">
              {winReasonText(gameState.winReason)}
            </p>

            {payoutBanner && (
              <div className="mt-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 font-mono text-xs font-bold text-emerald-300">
                {payoutBanner}
              </div>
            )}

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              {isAiMatch && (
                <button
                  type="button"
                  onClick={handleStartPracticeAi}
                  className="min-h-[44px] flex-1 rounded-xl bg-[#FACC15] px-4 text-xs font-extrabold text-black hover:bg-[#EAB308]"
                >
                  {copy.playAgain}
                </button>
              )}
              <button
                type="button"
                onClick={handleReturnToLobby}
                className={`min-h-[44px] flex-1 rounded-xl px-4 text-xs font-extrabold ${
                  isAiMatch
                    ? 'border border-zinc-700 bg-zinc-950 text-white hover:border-zinc-500'
                    : 'bg-[#FACC15] text-black hover:bg-[#EAB308]'
                }`}
              >
                {copy.backToLobby}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OFFICIAL RULES MODAL */}
      {rulesOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="font-display text-xl font-extrabold text-white">
                {copy.rulesModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setRulesOpen(false)}
                aria-label={copy.close}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-4 space-y-2.5 text-xs leading-relaxed text-zinc-300">
              {copy.rulesList.map((rule, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="font-mono font-bold text-[#FACC15]">0{i + 1}.</span>
                  <span>{rule}</span>
                </li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => setRulesOpen(false)}
              className="mt-6 min-h-[42px] w-full rounded-xl bg-[#FACC15] text-xs font-extrabold text-black hover:bg-[#EAB308]"
            >
              {copy.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
