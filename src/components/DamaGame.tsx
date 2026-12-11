import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Crown, Users } from 'lucide-react';
import { playGoalSound, playKickSound, playWhistleSound } from '../lib/audio';
import { useCurrency } from '../lib/currency';
import { notifyRegisteredPlayersRoomCreated } from '../lib/inviteEmail';
import { entrarNaPartida } from '../lib/matchEntry';
import { useI18n } from '../lib/i18n';
import {
  computeHouseCommissionBrl,
  ensureSupabaseClient,
  extractRpcPayloadError,
  parseRpcBalanceCents,
  registrarComissaoAdm,
} from '../lib/supabase';
import type { GameRoomState, RoomChatMessage, RoomSummary, User, UserBanInfo } from '../types';
import { MatchChatBox } from './MatchChatBox';
import { MatchPlayerHud } from './MatchPlayerHud';
import { StakeSelector } from './StakeSelector';

interface DamaGameProps {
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

interface ClientMove {
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  isCapture: boolean;
}

function isPieceOfSlot(piece: number, slot: 1 | 2): boolean {
  return slot === 1 ? piece === 1 || piece === 2 : piece === 3 || piece === 4;
}

function isKing(piece: number): boolean {
  return piece === 2 || piece === 4;
}

function getCapturesFromSquare(board: number[][], r: number, c: number, slot: 1 | 2): ClientMove[] {
  const piece = board[r][c];
  if (!isPieceOfSlot(piece, slot)) return [];
  const dirs = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  const moves: ClientMove[] = [];
  for (const [dr, dc] of dirs) {
    const mr = r + dr;
    const mc = c + dc;
    const lr = r + dr * 2;
    const lc = c + dc * 2;
    if (lr < 0 || lr >= 8 || lc < 0 || lc >= 8) continue;
    const mid = board[mr][mc];
    if (mid !== 0 && !isPieceOfSlot(mid, slot) && board[lr][lc] === 0) {
      moves.push({ fromR: r, fromC: c, toR: lr, toC: lc, isCapture: true });
    }
  }
  return moves;
}

function getSimpleMovesFromSquare(board: number[][], r: number, c: number, slot: 1 | 2): ClientMove[] {
  const piece = board[r][c];
  if (!isPieceOfSlot(piece, slot)) return [];
  const king = isKing(piece);
  const dirs = king
    ? [
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, 1],
      ]
    : slot === 1
      ? [
          [-1, -1],
          [-1, 1],
        ]
      : [
          [1, -1],
          [1, 1],
        ];
  const moves: ClientMove[] = [];
  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr][nc] === 0) {
      moves.push({ fromR: r, fromC: c, toR: nr, toC: nc, isCapture: false });
    }
  }
  return moves;
}

function getLegalMoves(
  board: number[][],
  slot: 1 | 2,
  mustContinueFrom: { r: number; c: number } | null,
): ClientMove[] {
  if (mustContinueFrom) {
    return getCapturesFromSquare(board, mustContinueFrom.r, mustContinueFrom.c, slot);
  }
  const caps: ClientMove[] = [];
  const simples: ClientMove[] = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (isPieceOfSlot(board[r][c], slot)) {
        caps.push(...getCapturesFromSquare(board, r, c, slot));
        simples.push(...getSimpleMovesFromSquare(board, r, c, slot));
      }
    }
  }
  return caps.length > 0 ? caps : simples;
}

export const DamaGame: React.FC<DamaGameProps> = ({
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
  const [wsConnected, setWsConnected] = useState(false);
  const [openRooms, setOpenRooms] = useState<RoomSummary[]>([]);
  const [room, setRoom] = useState<GameRoomState | null>(null);
  const [mySlot, setMySlot] = useState<1 | 2>(1);
  const [stakeCents, setStakeCents] = useState<number>(autoCreateStakeCents || 200);
  const [joinCode, setJoinCode] = useState('');
  const [selectedSq, setSelectedSq] = useState<{ r: number; c: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [roomChat, setRoomChat] = useState<RoomChatMessage[]>([]);
  const [chatBlockedNotice, setChatBlockedNotice] = useState<string | null>(null);
  const [betLoading, setBetLoading] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const openRoomsRef = useRef<RoomSummary[]>([]);
  openRoomsRef.current = openRooms;
  const mySlotRef = useRef<1 | 2>(1);
  mySlotRef.current = mySlot;
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  const onBalanceChangedRef = useRef(onBalanceChanged);
  onBalanceChangedRef.current = onBalanceChanged;
  const onRefreshUserRef = useRef(onRefreshUser);
  onRefreshUserRef.current = onRefreshUser;
  const betPendingRef = useRef(false);
  const rewardedMatchIdsRef = useRef<Set<string>>(new Set());
  const commissionedMatchIdsRef = useRef<Set<string>>(new Set());

  const pendingAutoJoinRef = useRef<string | null>(autoJoinCode ?? null);
  pendingAutoJoinRef.current = autoJoinCode ?? null;
  const pendingAutoCreateRef = useRef<number | null>(autoCreateStakeCents ?? null);
  pendingAutoCreateRef.current = autoCreateStakeCents ?? null;

  async function chargeStakeViaRpc(
    targetStakeCents: number,
  ): Promise<{ ok: boolean; newBalanceCents: number | null; error?: string }> {
    if (targetStakeCents <= 0) {
      return { ok: true, newBalanceCents: userRef.current?.balanceCents ?? null };
    }
    const currentUser = userRef.current;
    if (!currentUser?.email) {
      return { ok: false, newBalanceCents: null, error: 'Faça login para apostar na partida de Dama.' };
    }
    const supabase = await ensureSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        newBalanceCents: null,
        error: 'Conexão com o Supabase indisponível para validar a aposta. Tente novamente.',
      };
    }

    const valorAposta = Number((targetStakeCents / 100).toFixed(2));
    const { data, error: rpcError } = await supabase.rpc('apostar_partida', {
      p_email: currentUser.email,
      p_valor: valorAposta,
    });

    if (rpcError) {
      const msg = (rpcError.message || '').trim();
      const isInsufficient = /saldo\s*insuficiente|insufficient/i.test(msg);
      return {
        ok: false,
        newBalanceCents: null,
        error: isInsufficient
          ? `Saldo insuficiente para apostar ${formatMoney(targetStakeCents)}. Recarregue sua carteira para iniciar a partida.`
          : msg || 'Erro ao registrar aposta no Supabase.',
      };
    }

    const payloadErr = extractRpcPayloadError(data);
    if (payloadErr) {
      const isInsufficient = /saldo\s*insuficiente|insufficient/i.test(payloadErr);
      return {
        ok: false,
        newBalanceCents: null,
        error: isInsufficient
          ? `Saldo insuficiente para apostar ${formatMoney(targetStakeCents)}. Recarregue sua carteira para iniciar a partida.`
          : payloadErr,
      };
    }

    const nextBalanceCents = parseRpcBalanceCents(data);
    if (nextBalanceCents !== null) {
      onBalanceChangedRef.current(nextBalanceCents);
    }
    return { ok: true, newBalanceCents: nextBalanceCents };
  }

  async function rewardWinnerViaRpcOnce(endedRoom: GameRoomState): Promise<void> {
    const winnerSlot = endedRoom.winnerSlot ?? endedRoom.dama?.winnerSlot ?? null;
    const iWon = winnerSlot !== null && winnerSlot !== 0 && winnerSlot === mySlotRef.current;
    if (!iWon) {
      onRefreshUserRef.current();
      return;
    }

    const payoutCents = Number(endedRoom.payoutCents || 0);
    if (payoutCents <= 0 || rewardedMatchIdsRef.current.has(endedRoom.id)) {
      onRefreshUserRef.current();
      return;
    }

    rewardedMatchIdsRef.current.add(endedRoom.id);

    const currentUser = userRef.current;
    if (!currentUser?.email) {
      onRefreshUserRef.current();
      return;
    }

    try {
      const supabase = await ensureSupabaseClient();
      if (!supabase) {
        onRefreshUserRef.current();
        return;
      }

      const valorPremio = Number((payoutCents / 100).toFixed(2));
      const { data, error: rpcError } = await supabase.rpc('premiar_vencedor', {
        p_email: currentUser.email,
        p_premio: valorPremio,
      });

      if (rpcError) {
        console.error('[Dama] Erro ao chamar premiar_vencedor:', rpcError);
        setError(`Erro ao creditar prêmio: ${rpcError.message}`);
      } else {
        const payloadErr = extractRpcPayloadError(data);
        if (payloadErr) {
          console.error('[Dama] Resposta de erro em premiar_vencedor:', payloadErr);
          setError(`Erro ao creditar prêmio: ${payloadErr}`);
        } else {
          const nextBalanceCents = parseRpcBalanceCents(data);
          if (nextBalanceCents !== null) {
            onBalanceChangedRef.current(nextBalanceCents);
          }
        }
      }
    } catch (err) {
      console.error('[Dama] Exceção ao chamar premiar_vencedor:', err);
    } finally {
      onRefreshUserRef.current();
    }
  }

  async function registerDamaCommissionOnce(endedRoom: GameRoomState): Promise<void> {
    const stake = Number(endedRoom.stakeCents || 0);
    if (stake <= 0 || commissionedMatchIdsRef.current.has(endedRoom.id)) {
      return;
    }

    const winnerSlot = endedRoom.winnerSlot ?? endedRoom.dama?.winnerSlot ?? null;
    const isDrawRefund = (winnerSlot === 0 || winnerSlot === null) && Number(endedRoom.payoutCents || 0) <= 0;
    if (isDrawRefund) {
      return;
    }

    const shouldRegister =
      (winnerSlot !== null && winnerSlot !== 0 && winnerSlot === mySlotRef.current) ||
      (winnerSlot === null && Number(endedRoom.payoutCents || 0) > 0 && mySlotRef.current === 1);

    if (!shouldRegister) {
      return;
    }

    const taxa = computeHouseCommissionBrl(stake);
    if (taxa <= 0) return;

    commissionedMatchIdsRef.current.add(endedRoom.id);
    await registrarComissaoAdm(taxa);
  }

  async function createDamaRoomWithRpc(targetStakeCents: number) {
    const currentToken = tokenRef.current;
    const currentUser = userRef.current;
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Conectando ao servidor...');
      return;
    }
    if (betPendingRef.current) return;

    const stakeCurrency = currency === 'BRL' ? 'BRL' : 'USD';

    betPendingRef.current = true;
    setBetLoading(true);
    setError(null);
    try {
      const entry = await entrarNaPartida({
        gameId: 'dama',
        gameLabel: 'Dama',
        action: 'create',
        user: currentUser,
        // Omit token so server.ts logs the Dama rpcStakePaid transaction once without duplication
        token: null,
        currency,
        exchangeRate,
        usdRates,
        stakeBrlCents: targetStakeCents,
        debitViaSupabase: true,
        requireRules: true,
        onRequireLogin,
        onRequireRules,
        onOpenWallet,
        onBalanceChanged: (nextCents) => onBalanceChangedRef.current(nextCents),
        onRefreshUser: () => onRefreshUserRef.current(),
      });
      if (!entry.ok) {
        if (entry.error) setError(entry.error);
        return;
      }

      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setError('Conexão perdida ao criar a sala. Tente novamente.');
        return;
      }

      wsRef.current.send(
        JSON.stringify({
          type: 'room:create',
          gameType: 'dama',
          mode: 'online',
          stakeCents: entry.chargedBrlCents,
          stakeCurrency,
          token: currentToken,
          rpcStakePaid: entry.chargedBrlCents > 0,
          rpcNewBalanceCents: entry.newBalanceCents,
        }),
      );
    } finally {
      betPendingRef.current = false;
      setBetLoading(false);
    }
  }

  async function joinDamaRoomWithRpc(codeOrId: string, requiredStake?: number) {
    const currentToken = tokenRef.current;
    const currentUser = userRef.current;
    if (!currentToken || !currentUser) {
      setError('Faça login para desafiar.');
      onRequireLogin();
      return;
    }
    if (!currentUser.rulesAcceptedAt) {
      onRequireRules?.();
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Conectando ao servidor...');
      return;
    }
    const trimmed = codeOrId.trim();
    if (!trimmed) {
      setError('Informe o código da sala.');
      return;
    }
    if (betPendingRef.current) return;

    betPendingRef.current = true;
    setBetLoading(true);
    setError(null);
    try {
      let targetRoom = openRoomsRef.current.find(
        (r) => r.code === trimmed || r.id === trimmed,
      );

      if (!targetRoom) {
        try {
          const res = await fetch('/api/rooms/open', { cache: 'no-store' });
          if (res.ok) {
            const payload = (await res.json()) as { rooms?: RoomSummary[] };
            const found = (payload.rooms || []).find(
              (r) => r.gameType === 'dama' && (r.code === trimmed || r.id === trimmed),
            );
            if (found) targetRoom = found;
          }
        } catch {
          // ignore transient lookup failure
        }
      }

      const isInvitedRoomCode = /^INV-[A-Z0-9]{6,16}$/i.test(trimmed);
      if (!targetRoom && typeof requiredStake !== 'number' && !isInvitedRoomCode) {
        setError('Sala não encontrada ou já iniciada.');
        return;
      }

      const targetStakeCents =
        typeof requiredStake === 'number' && requiredStake > 0
          ? requiredStake
          : Number(targetRoom?.stakeCents || (isInvitedRoomCode ? Math.max(200, stakeCents || 200) : 0));

      if (targetStakeCents > 0) {
        const entry = await entrarNaPartida({
          gameId: 'dama',
          gameLabel: 'Dama',
          action: 'join',
          user: currentUser,
          token: null,
          currency,
          exchangeRate,
          usdRates,
          stakeBrlCents: targetStakeCents,
          debitViaSupabase: true,
          requireRules: true,
          roomCode: trimmed,
          onRequireLogin,
          onRequireRules,
          onOpenWallet,
          onBalanceChanged: (nextCents) => onBalanceChangedRef.current(nextCents),
          onRefreshUser: () => onRefreshUserRef.current(),
        });
        if (!entry.ok) {
          if (entry.error) setError(entry.error);
          return;
        }

        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          setError('Conexão perdida ao entrar na sala. Tente novamente.');
          return;
        }

        wsRef.current.send(
          JSON.stringify({
            type: 'room:join',
            gameType: 'dama',
            code: trimmed,
            token: currentToken,
            rpcStakePaid: true,
            rpcStakeCents: entry.chargedBrlCents,
            rpcNewBalanceCents: entry.newBalanceCents,
          }),
        );
      } else {
        wsRef.current.send(
          JSON.stringify({
            type: 'room:join',
            gameType: 'dama',
            code: trimmed,
            token: currentToken,
          }),
        );
      }
    } finally {
      betPendingRef.current = false;
      setBetLoading(false);
    }
  }

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      ws.send(JSON.stringify({ type: 'room:list' }));
      if (pendingAutoJoinRef.current && tokenRef.current) {
        const codeToJoin = pendingAutoJoinRef.current;
        onAutoActionConsumed?.();
        void joinDamaRoomWithRpc(codeToJoin);
      } else if (pendingAutoCreateRef.current && tokenRef.current) {
        const stakeToCreate = pendingAutoCreateRef.current;
        onAutoActionConsumed?.();
        void createDamaRoomWithRpc(stakeToCreate);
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
          error?: string;
          code?: string;
          ban?: UserBanInfo | null;
          userBalanceCents?: number | null;
          message?: RoomChatMessage;
        };

        if (msg.type === 'auth:banned') {
          setRoom(null);
          onBanned?.(msg.error || 'Conta suspensa por violação das regras', msg.ban ?? null);
          return;
        }

        if (msg.type === 'room:list' && msg.rooms) {
          setOpenRooms(msg.rooms.filter((r) => r.gameType === 'dama'));
        } else if (msg.type === 'room:error' && msg.error) {
          setError(msg.error);
          if (msg.code === 'RULES_REQUIRED') {
            onRequireRules?.();
          }
        } else if (msg.type === 'room:chat_blocked' && msg.error) {
          setChatBlockedNotice(msg.error);
        } else if (msg.type === 'room:joined' && msg.room && msg.room.gameType === 'dama') {
          setError(null);
          setSelectedSq(null);
          setChatBlockedNotice(null);
          setRoomChat([]);
          setRoom(msg.room);
          if (msg.slot) {
            mySlotRef.current = msg.slot;
            setMySlot(msg.slot);
          }
          if (typeof msg.userBalanceCents === 'number') {
            onBalanceChangedRef.current(msg.userBalanceCents);
          }
          if (msg.room.status === 'playing') playWhistleSound();
          if (msg.slot === 1 && msg.room.status === 'waiting' && userRef.current) {
            void notifyRegisteredPlayersRoomCreated({
              senderUserId: userRef.current.id,
              senderName: userRef.current.name || 'Jogador',
              gameType: 'dama',
              gameName: 'Dama',
              roomCode: msg.room.code,
              stakeBrlCents: msg.room.stakeCents,
            });
          }
        } else if (msg.type === 'match:started' && msg.room && msg.room.gameType === 'dama') {
          setSelectedSq(null);
          setRoom(msg.room);
          playWhistleSound();
        } else if (msg.type === 'match:state' && msg.room && msg.room.gameType === 'dama') {
          setSelectedSq(msg.room.dama?.mustContinueFrom ?? null);
          setRoom(msg.room);
          playKickSound(0.7);
        } else if (msg.type === 'match:timer' && msg.room && msg.room.gameType === 'dama') {
          setRoom(msg.room);
        } else if (msg.type === 'match:ended' && msg.room && msg.room.gameType === 'dama') {
          setSelectedSq(null);
          setRoom(msg.room);
          playGoalSound();
          void rewardWinnerViaRpcOnce(msg.room);
          void registerDamaCommissionOnce(msg.room);
        } else if (msg.type === 'room:chat' && msg.message) {
          const chatMsg = msg.message;
          setRoomChat((prev) => [...prev.slice(-39), chatMsg]);
        }
      } catch {
        // ignore invalid json
      }
    };

    return () => {
      ws.close();
    };
  }, []);

  useEffect(() => {
    if (!token || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    if (autoJoinCode) {
      onAutoActionConsumed?.();
      void joinDamaRoomWithRpc(autoJoinCode);
    } else if (autoCreateStakeCents) {
      onAutoActionConsumed?.();
      void createDamaRoomWithRpc(autoCreateStakeCents);
    }
  }, [autoJoinCode, autoCreateStakeCents, token, onAutoActionConsumed]);

  const dama = room?.dama;

  const legalMoves = useMemo(() => {
    if (!dama || room?.status !== 'playing' || dama.turn !== mySlot) return [];
    return getLegalMoves(dama.board, mySlot, dama.mustContinueFrom);
  }, [dama, room?.status, mySlot]);

  const activeTargets = useMemo(() => {
    if (!selectedSq) return [];
    return legalMoves.filter((m) => m.fromR === selectedSq.r && m.fromC === selectedSq.c);
  }, [legalMoves, selectedSq]);

  function handleCreateRoom() {
    void createDamaRoomWithRpc(stakeCents);
  }

  function handleJoinRoom(codeOrId: string, requiredStake?: number) {
    void joinDamaRoomWithRpc(codeOrId, requiredStake);
  }

  function handleLeaveRoom() {
    wsRef.current?.send(JSON.stringify({ type: 'room:leave' }));
    setRoom(null);
    setSelectedSq(null);
    setRoomChat([]);
    setChatBlockedNotice(null);
    onRefreshUser();
  }

  function handleSquareClick(r: number, c: number) {
    if (!dama || room?.status !== 'playing' || dama.turn !== mySlot) return;

    // 1. Check if clicking a valid destination for the selected piece
    if (selectedSq) {
      const targetMove = activeTargets.find((m) => m.toR === r && m.toC === c);
      if (targetMove) {
        setError(null);
        wsRef.current?.send(
          JSON.stringify({
            type: 'dama:move',
            fromR: targetMove.fromR,
            fromC: targetMove.fromC,
            toR: targetMove.toR,
            toC: targetMove.toC,
          }),
        );
        return;
      }
    }

    // 2. Otherwise select own piece if it has legal moves
    const piece = dama.board[r][c];
    if (isPieceOfSlot(piece, mySlot)) {
      const pieceHasMove = legalMoves.some((m) => m.fromR === r && m.fromC === c);
      if (pieceHasMove) {
        setError(null);
        setSelectedSq({ r, c });
      } else {
        setError(
          dama.mustContinueFrom
            ? 'Continue a captura múltipla com a mesma peça!'
            : legalMoves.some((m) => m.isCapture)
              ? 'Captura obrigatória! Selecione uma peça que pode comer o adversário.'
              : 'Esta peça não tem movimentos diagonais livres.',
        );
      }
    }
  }

  function copyRoomCode() {
    if (!room) return;
    navigator.clipboard.writeText(room.code).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  }

  if (!room || !dama) {
    return (
      <section className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900 hover:text-white"
              aria-label={t('game.back')}
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h1 className="font-display text-3xl font-extrabold tracking-wide text-white uppercase">
                {t('games.dama.title').replace(/^\d+\.\s*/, '')} (8×8)
              </h1>
              <p className="text-xs text-zinc-400">{t('games.dama.desc')}</p>
            </div>
          </div>
          <span className="text-xs text-zinc-400">
            {wsConnected ? t('game.serverOnline') : t('game.connecting')}
          </span>
        </div>

        <div className="mt-5">
          <StakeSelector
            user={user}
            selectedStakeCents={stakeCents}
            onSelectStake={setStakeCents}
            onRequireLogin={onRequireLogin}
            onOpenWallet={onOpenWallet}
          />
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-6">
            <h2 className="font-display text-2xl font-bold tracking-wide text-[#FACC15] uppercase">
              {t('game.createTableTitle', { game: t('games.dama.short') })}
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              {t('games.dama.desc')} ({formatMoney(stakeCents)})
            </p>
            <div className="mt-5">
              <button
                type="button"
                disabled={betLoading}
                onClick={handleCreateRoom}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-bold text-black hover:bg-[#EAB308] disabled:opacity-60"
              >
                <Users className="h-4 w-4" />
                <span>
                  {betLoading
                    ? t('game.creatingRoom')
                    : t('game.createOnlineRoom', { stake: formatMoney(stakeCents) })}
                </span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-6">
            <h2 className="font-display text-2xl font-bold tracking-wide text-white uppercase">
              {t('game.joinWithCode')}
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              {t('rooms.createDesc')}
            </p>
            <div className="mt-4 flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder={t('game.enterCodePlaceholder')}
                className="font-mono-num min-h-[44px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
              />
              <button
                type="button"
                disabled={betLoading}
                onClick={() => handleJoinRoom(joinCode)}
                className="min-h-[44px] rounded-lg bg-[#FACC15] px-5 text-sm font-bold text-black hover:bg-[#EAB308] disabled:opacity-60"
              >
                {betLoading ? '...' : t('rooms.enter')}
              </button>
            </div>

            <div className="mt-5">
              <div className="text-xs font-semibold text-zinc-400">
                {t('rooms.waitingTables', { count: openRooms.length })}
              </div>
              {openRooms.length === 0 ? (
                <p className="mt-2 text-xs text-zinc-400">
                  {t('rooms.emptyTitle')}
                </p>
              ) : (
                <div className="mt-2 space-y-2">
                  {openRooms.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5"
                    >
                      <div className="text-xs">
                        <span className="font-semibold text-white">{r.hostName}</span>
                        <span className="mx-2 text-zinc-600">·</span>
                        <span className="font-mono-num text-[#FACC15]">#{r.code}</span>
                        <span className="font-mono-num ml-2 font-bold text-emerald-400">
                          {formatMoney(r.stakeCents)}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={betLoading}
                        onClick={() => handleJoinRoom(r.code, r.stakeCents)}
                        className="min-h-[36px] rounded-md bg-[#FACC15] px-3 text-xs font-bold text-black hover:bg-[#EAB308] disabled:opacity-60"
                      >
                        {betLoading ? '...' : t('rooms.enter')}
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
  }

  // Flip board visually for Player 2 so own pieces are always at bottom
  const rowIndices = mySlot === 2 ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const colIndices = mySlot === 2 ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const isMyTurn = room.status === 'playing' && dama.turn === mySlot;
  const opponentName = mySlot === 1 ? room.p2Name : room.p1Name;

  return (
    <section className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#0D0D0F] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleLeaveRoom}
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900 hover:text-white"
            aria-label="Sair da mesa"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="font-mono-num text-xs text-zinc-400">Dama 8×8 · Mesa {room.code}</div>
            <div className="font-mono-num text-[11px] font-bold text-emerald-400">
              {t('game.prize', { amount: formatMoney(room.payoutCents) })}
            </div>
          </div>
        </div>
        <span className="text-[11px] font-semibold text-zinc-400">
          Captura obrigatória · 15s por jogada
        </span>
      </div>

      {room.status === 'waiting' && (
        <div className="mt-4 rounded-xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5 text-center">
          <p className="font-display text-2xl font-bold text-white uppercase">
            Aguardando Jogador 2 entrar na mesa de Dama...
          </p>
          <div className="mt-3 inline-flex items-center gap-3 rounded-xl border border-zinc-700 bg-black px-5 py-2.5">
            <span className="font-mono-num text-2xl font-extrabold tracking-widest text-[#FACC15]">
              {room.code}
            </span>
            <button
              type="button"
              onClick={copyRoomCode}
              className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              {copiedCode ? <Check className="h-4 w-4 text-[#FACC15]" /> : <Copy className="h-4 w-4" />}
              <span>{copiedCode ? 'Copiado' : 'Copiar'}</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="mt-3 grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <MatchPlayerHud
            room={room}
            mySlot={mySlot}
            activeTurnSlot={dama.turn}
            p1PieceLabel={`Vermelhas (${dama.redCount})`}
            p2PieceLabel={`Pretas (${dama.blackCount})`}
            p1PieceVisual={
              <span className="h-5 w-5 rounded-full border-2 border-red-300 bg-red-600 shadow" />
            }
            p2PieceVisual={
              <span className="h-5 w-5 rounded-full border-2 border-zinc-400 bg-zinc-900 shadow" />
            }
            roomChat={roomChat}
            endReason={dama.winReason}
            onLeaveRoom={handleLeaveRoom}
          >
            {/* 8x8 Board */}
            <div className="flex justify-center">
              <div className="grid w-full max-w-[520px] grid-cols-8 overflow-hidden rounded-xl border-4 border-zinc-800 bg-zinc-950 shadow-2xl">
                {rowIndices.map((r) =>
                  colIndices.map((c) => {
                    const isDark = (r + c) % 2 === 1;
                    const piece = dama.board[r][c];
                    const isSelected = selectedSq?.r === r && selectedSq?.c === c;
                    const isTarget = activeTargets.some((m) => m.toR === r && m.toC === c);
                    const canMoveThis =
                      isMyTurn && legalMoves.some((m) => m.fromR === r && m.fromC === c);

                    return (
                      <button
                        key={`${r}-${c}`}
                        type="button"
                        onClick={() => handleSquareClick(r, c)}
                        className={`relative aspect-square w-full transition-colors ${
                          isDark ? 'bg-[#1F242D]' : 'bg-[#D6D3CD]'
                        } ${isSelected ? 'ring-3 ring-[#FACC15] ring-inset' : ''} ${
                          isTarget ? 'bg-[#3B4A26]' : ''
                        }`}
                        aria-label={`Casa ${r + 1},${c + 1}`}
                      >
                        {isTarget && (
                          <span className="absolute inset-0 m-auto h-4 w-4 rounded-full bg-[#FACC15] opacity-90" />
                        )}

                        {piece !== 0 && (
                          <span
                            className={`absolute inset-1.5 flex items-center justify-center rounded-full border-2 shadow-md transition-transform ${
                              piece === 1 || piece === 2
                                ? 'border-red-300 bg-gradient-to-b from-red-500 to-red-700'
                                : 'border-zinc-500 bg-gradient-to-b from-zinc-700 to-zinc-950'
                            } ${canMoveThis ? 'ring-2 ring-[#FACC15]/70' : ''}`}
                          >
                            {isKing(piece) && <Crown className="h-4 w-4 text-[#FACC15]" />}
                          </span>
                        )}
                      </button>
                    );
                  }),
                )}
              </div>
            </div>
          </MatchPlayerHud>
        </div>

        <div className="lg:col-span-5">
          <MatchChatBox
            messages={roomChat}
            mySlot={mySlot}
            opponentName={opponentName}
            blockedNotice={chatBlockedNotice}
            onClearBlockedNotice={() => setChatBlockedNotice(null)}
            onSendMessage={(text) => {
              wsRef.current?.send(JSON.stringify({ type: 'room:chat', text }));
            }}
          />
        </div>
      </div>
    </section>
  );
};
