import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Flag, Handshake, Users } from 'lucide-react';
import { playGoalSound, playKickSound, playWhistleSound } from '../lib/audio';
import {
  type ChessPiece,
  type ChessPromotionPiece,
  getLegalChessMoves,
  isChessPieceOfSlot,
} from '../lib/chessEngine';
import { useCurrency } from '../lib/currency';
import { notifyRegisteredPlayersRoomCreated } from '../lib/inviteEmail';
import { entrarNaPartida } from '../lib/matchEntry';
import { useI18n } from '../lib/i18n';
import type { GameRoomState, RoomChatMessage, RoomSummary, User, UserBanInfo } from '../types';
import { MatchChatBox } from './MatchChatBox';
import { MatchPlayerHud } from './MatchPlayerHud';
import { StakeSelector } from './StakeSelector';

interface XadrezGameProps {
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

const PIECE_GLYPHS: Record<ChessPiece, string> = {
  wK: '♔',
  wQ: '♕',
  wR: '♖',
  wB: '♗',
  wN: '♘',
  wP: '♙',
  bK: '♚',
  bQ: '♛',
  bR: '♜',
  bB: '♝',
  bN: '♞',
  bP: '♟',
};

const PROMOTION_OPTIONS: Array<{ piece: ChessPromotionPiece; label: string }> = [
  { piece: 'Q', label: 'Rainha' },
  { piece: 'R', label: 'Torre' },
  { piece: 'B', label: 'Bispo' },
  { piece: 'N', label: 'Cavalo' },
];

export const XadrezGame: React.FC<XadrezGameProps> = ({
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
  const [pendingPromotion, setPendingPromotion] = useState<{
    fromR: number;
    fromC: number;
    toR: number;
    toC: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [roomChat, setRoomChat] = useState<RoomChatMessage[]>([]);
  const [chatBlockedNotice, setChatBlockedNotice] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const pendingAutoJoinRef = useRef<string | null>(autoJoinCode ?? null);
  pendingAutoJoinRef.current = autoJoinCode ?? null;
  const pendingAutoCreateRef = useRef<number | null>(autoCreateStakeCents ?? null);
  pendingAutoCreateRef.current = autoCreateStakeCents ?? null;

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
            gameType: 'xadrez',
            code: pendingAutoJoinRef.current,
            token,
          }),
        );
        onAutoActionConsumed?.();
      } else if (pendingAutoCreateRef.current && token) {
        ws.send(
          JSON.stringify({
            type: 'room:create',
            gameType: 'xadrez',
            mode: 'online',
            stakeCents: pendingAutoCreateRef.current,
            stakeCurrency: currency === 'BRL' ? 'BRL' : 'USD',
            token,
          }),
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
          error?: string;
          code?: string;
          ban?: UserBanInfo | null;
          userBalanceCents?: number | null;
          message?: RoomChatMessage;
        };

        if (msg.type === 'auth:banned') {
          setRoom(null);
          setPendingPromotion(null);
          onBanned?.(msg.error || 'Conta suspensa por violação das regras', msg.ban ?? null);
          return;
        }

        if (msg.type === 'room:list' && msg.rooms) {
          setOpenRooms(msg.rooms.filter((r) => r.gameType === 'xadrez'));
        } else if (msg.type === 'room:error' && msg.error) {
          setError(msg.error);
          if (msg.code === 'RULES_REQUIRED') {
            onRequireRules?.();
          } else if (msg.code === 'INSUFFICIENT_BALANCE') {
            onOpenWallet();
          }
        } else if (msg.type === 'room:chat_blocked' && msg.error) {
          setChatBlockedNotice(msg.error);
        } else if (msg.type === 'room:joined' && msg.room && msg.room.gameType === 'xadrez') {
          setError(null);
          setSelectedSq(null);
          setPendingPromotion(null);
          setChatBlockedNotice(null);
          setRoomChat([]);
          setRoom(msg.room);
          if (msg.slot) setMySlot(msg.slot);
          if (typeof msg.userBalanceCents === 'number') onBalanceChanged(msg.userBalanceCents);
          if (msg.room.status === 'playing') playWhistleSound();
          if (msg.slot === 1 && msg.room.status === 'waiting' && userRef.current) {
            void notifyRegisteredPlayersRoomCreated({
              senderUserId: userRef.current.id,
              senderName: userRef.current.name || 'Jogador',
              gameType: 'xadrez',
              gameName: 'Xadrez',
              roomCode: msg.room.code,
              stakeBrlCents: msg.room.stakeCents,
            });
          }
        } else if (msg.type === 'match:started' && msg.room && msg.room.gameType === 'xadrez') {
          setSelectedSq(null);
          setPendingPromotion(null);
          setRoom(msg.room);
          playWhistleSound();
        } else if (msg.type === 'match:state' && msg.room && msg.room.gameType === 'xadrez') {
          setSelectedSq(null);
          setPendingPromotion(null);
          setRoom(msg.room);
          playKickSound(0.7);
        } else if (msg.type === 'match:timer' && msg.room && msg.room.gameType === 'xadrez') {
          setRoom(msg.room);
        } else if (msg.type === 'match:ended' && msg.room && msg.room.gameType === 'xadrez') {
          setSelectedSq(null);
          setPendingPromotion(null);
          setRoom(msg.room);
          playGoalSound();
          onRefreshUser();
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
      wsRef.current.send(
        JSON.stringify({
          type: 'room:join',
          gameType: 'xadrez',
          code: autoJoinCode,
          token,
        }),
      );
      onAutoActionConsumed?.();
    } else if (autoCreateStakeCents) {
      wsRef.current.send(
        JSON.stringify({
          type: 'room:create',
          gameType: 'xadrez',
          mode: 'online',
          stakeCents: autoCreateStakeCents,
          stakeCurrency: currency === 'BRL' ? 'BRL' : 'USD',
          token,
        }),
      );
      onAutoActionConsumed?.();
    }
  }, [autoJoinCode, autoCreateStakeCents, token, onAutoActionConsumed]);

  const xadrez = room?.xadrez;

  const legalMoves = useMemo(() => {
    if (!xadrez || room?.status !== 'playing' || xadrez.turn !== mySlot) return [];
    return getLegalChessMoves(xadrez, mySlot);
  }, [xadrez, room?.status, mySlot]);

  const activeTargets = useMemo(() => {
    if (!selectedSq) return [];
    return legalMoves.filter((m) => m.fromR === selectedSq.r && m.fromC === selectedSq.c);
  }, [legalMoves, selectedSq]);

  async function handleCreateRoom() {
    const entry = await entrarNaPartida({
      gameId: 'xadrez',
      gameLabel: 'Xadrez',
      action: 'create',
      user,
      token,
      currency,
      exchangeRate,
      usdRates,
      stakeBrlCents: stakeCents,
      debitViaSupabase: false,
      requireRules: true,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
    });
    if (!entry.ok) {
      if (entry.error) setError(entry.error);
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Conectando ao servidor...');
      return;
    }
    setError(null);
    wsRef.current.send(
      JSON.stringify({
        type: 'room:create',
        gameType: 'xadrez',
        mode: 'online',
        stakeCents: entry.chargedBrlCents,
        stakeCurrency: currency === 'BRL' ? 'BRL' : 'USD',
        token,
      }),
    );
  }

  async function handleJoinRoom(codeOrId: string, requiredStake?: number) {
    const cleanCode = codeOrId.trim();
    if (!cleanCode) {
      setError('Informe o código da sala.');
      return;
    }
    const matchedRoom = openRooms.find((r) => r.code === cleanCode || r.id === cleanCode);
    const targetStake = requiredStake ?? matchedRoom?.stakeCents;
    const entry = await entrarNaPartida({
      gameId: 'xadrez',
      gameLabel: 'Xadrez',
      action: 'join',
      user,
      token,
      currency,
      exchangeRate,
      usdRates,
      stakeBrlCents: targetStake,
      debitViaSupabase: false,
      requireRules: true,
      roomCode: cleanCode,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
    });
    if (!entry.ok) {
      if (entry.error) setError(entry.error);
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Conectando ao servidor...');
      return;
    }
    setError(null);
    wsRef.current.send(
      JSON.stringify({
        type: 'room:join',
        gameType: 'xadrez',
        code: cleanCode,
        token,
      }),
    );
  }

  function handleLeaveRoom() {
    wsRef.current?.send(JSON.stringify({ type: 'room:leave' }));
    setRoom(null);
    setSelectedSq(null);
    setPendingPromotion(null);
    setRoomChat([]);
    setChatBlockedNotice(null);
    onRefreshUser();
  }

  function handleResign() {
    if (!room || room.status !== 'playing') return;
    setError(null);
    setPendingPromotion(null);
    wsRef.current?.send(JSON.stringify({ type: 'room:resign' }));
  }

  function handleOfferDraw() {
    if (!room || room.status !== 'playing') return;
    setError(null);
    wsRef.current?.send(JSON.stringify({ type: 'room:draw_offer' }));
  }

  function handleRespondDraw(accept: boolean) {
    if (!room || room.status !== 'playing') return;
    setError(null);
    wsRef.current?.send(JSON.stringify({ type: 'room:draw_response', accept }));
  }

  function sendChessMove(
    fromR: number,
    fromC: number,
    toR: number,
    toC: number,
    promotion?: ChessPromotionPiece,
  ) {
    setError(null);
    setPendingPromotion(null);
    wsRef.current?.send(
      JSON.stringify({
        type: 'xadrez:move',
        fromR,
        fromC,
        toR,
        toC,
        promotion,
      }),
    );
  }

  function handleSquareClick(r: number, c: number) {
    if (!xadrez || room?.status !== 'playing' || xadrez.turn !== mySlot) return;

    if (selectedSq) {
      const targetMove = activeTargets.find((m) => m.toR === r && m.toC === c);
      if (targetMove) {
        const movingPiece = xadrez.board[targetMove.fromR][targetMove.fromC];
        const isPromotion =
          (movingPiece === 'wP' && targetMove.toR === 0) ||
          (movingPiece === 'bP' && targetMove.toR === 7);
        if (isPromotion) {
          setPendingPromotion({
            fromR: targetMove.fromR,
            fromC: targetMove.fromC,
            toR: targetMove.toR,
            toC: targetMove.toC,
          });
          return;
        }
        sendChessMove(targetMove.fromR, targetMove.fromC, targetMove.toR, targetMove.toC);
        return;
      }
    }

    const piece = xadrez.board[r][c];
    if (isChessPieceOfSlot(piece, mySlot)) {
      const hasMove = legalMoves.some((m) => m.fromR === r && m.fromC === c);
      if (hasMove) {
        setError(null);
        setSelectedSq({ r, c });
      } else {
        setError(
          xadrez.inCheckSlot === mySlot
            ? 'Seu Rei está em Xeque! Defenda o Rei com outra peça.'
            : 'Esta peça não possui lances legais agora.',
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

  if (!room || !xadrez) {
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
                {t('games.xadrez.title').replace(/^\d+\.\s*/, '')} (8×8)
              </h1>
              <p className="text-xs text-zinc-400">{t('games.xadrez.desc')}</p>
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
              {t('game.createTableTitle', { game: t('games.xadrez.short') })}
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              {t('games.xadrez.desc')} ({formatMoney(stakeCents)})
            </p>
            <div className="mt-5">
              <button
                type="button"
                onClick={handleCreateRoom}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-bold text-black hover:bg-[#EAB308]"
              >
                <Users className="h-4 w-4" />
                <span>{t('game.createOnlineRoom', { stake: formatMoney(stakeCents) })}</span>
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
                onClick={() => handleJoinRoom(joinCode)}
                className="min-h-[44px] rounded-lg bg-[#FACC15] px-5 text-sm font-bold text-black hover:bg-[#EAB308]"
              >
                {t('rooms.enter')}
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
                        onClick={() => handleJoinRoom(r.code, r.stakeCents)}
                        className="min-h-[36px] rounded-md bg-[#FACC15] px-3 text-xs font-bold text-black hover:bg-[#EAB308]"
                      >
                        {t('rooms.enter')}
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

  const rowIndices = mySlot === 2 ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const colIndices = mySlot === 2 ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const isMyTurn = room.status === 'playing' && xadrez.turn === mySlot;
  const opponentName = mySlot === 1 ? room.p2Name : room.p1Name;
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  return (
    <section className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6">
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
            <div className="font-mono-num text-xs text-zinc-400">
              Xadrez · Mesa {room.code}
            </div>
            <div className="font-mono-num text-[11px] font-bold text-emerald-400">
              {t('game.prize', { amount: formatMoney(room.payoutCents) })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
          <span>Relógio 10:00 · Roque · En Passant · Promoção</span>
          {xadrez.inCheckSlot && room.status === 'playing' && (
            <span className="animate-pulse rounded bg-red-600 px-2.5 py-0.5 font-extrabold text-white uppercase">
              XEQUE!
            </span>
          )}
          {room.status === 'playing' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={room.drawOfferFromSlot === mySlot}
                onClick={handleOfferDraw}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-bold text-zinc-200 transition-colors hover:border-[#FACC15] hover:text-[#FACC15] disabled:opacity-50"
              >
                <Handshake className="h-3.5 w-3.5" />
                <span>
                  {room.drawOfferFromSlot === mySlot ? 'Empate pedido...' : 'Pedir empate'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleResign}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 text-xs font-bold text-red-300 transition-colors hover:bg-red-500/25"
              >
                <Flag className="h-3.5 w-3.5" />
                <span>Desistir</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {room.status === 'playing' &&
        room.drawOfferFromSlot &&
        room.drawOfferFromSlot !== mySlot && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FACC15]/50 bg-[#FACC15]/10 px-4 py-3">
            <div className="text-xs font-semibold text-white">
              <span className="font-extrabold text-[#FACC15]">{opponentName}</span> pediu empate.
              Se aceitar, a aposta dos dois é devolvida.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleRespondDraw(true)}
                className="min-h-[36px] rounded-lg bg-[#FACC15] px-3.5 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
              >
                Aceitar Empate
              </button>
              <button
                type="button"
                onClick={() => handleRespondDraw(false)}
                className="min-h-[36px] rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
              >
                Recusar
              </button>
            </div>
          </div>
        )}

      {room.status === 'waiting' && (
        <div className="mt-4 rounded-xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5 text-center">
          <p className="font-display text-2xl font-bold text-white uppercase">
            Aguardando Jogador 2 entrar na mesa de Xadrez...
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
            activeTurnSlot={xadrez.turn}
            p1PieceLabel="Brancas (♔)"
            p2PieceLabel="Pretas (♚)"
            p1PieceVisual={
              <span className="text-xl leading-none text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                ♔
              </span>
            }
            p2PieceVisual={
              <span className="text-xl leading-none text-[#FACC15]">♚</span>
            }
            chessClockP1Seconds={xadrez.clockP1Seconds}
            chessClockP2Seconds={xadrez.clockP2Seconds}
            roomChat={roomChat}
            endReason={xadrez.winReason}
            onLeaveRoom={handleLeaveRoom}
          >
            {/* Captured pieces strip (opponent's captures at top) */}
            <div className="mx-auto mb-1.5 flex min-h-[24px] max-w-[520px] flex-wrap items-center justify-between gap-2 px-1 text-base">
              <div className="flex flex-wrap items-center gap-0.5 text-zinc-300">
                <span className="mr-1 text-[10px] font-bold text-zinc-500 uppercase">Capturadas:</span>
                {(mySlot === 1 ? xadrez.capturedBy2 : xadrez.capturedBy1).map((p, i) => (
                  <span key={`${p}-${i}`} className="leading-none">
                    {PIECE_GLYPHS[p]}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-0.5 text-[#FACC15]">
                {(mySlot === 1 ? xadrez.capturedBy1 : xadrez.capturedBy2).map((p, i) => (
                  <span key={`${p}-${i}`} className="leading-none">
                    {PIECE_GLYPHS[p]}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex justify-center">
              <div className="grid w-full max-w-[520px] grid-cols-8 overflow-hidden rounded-xl border-4 border-zinc-800 bg-zinc-950 shadow-2xl">
                {rowIndices.map((r) =>
                  colIndices.map((c) => {
                    const isLight = (r + c) % 2 === 0;
                    const piece = xadrez.board[r][c];
                    const isSelected = selectedSq?.r === r && selectedSq?.c === c;
                    const targetMove = activeTargets.find((m) => m.toR === r && m.toC === c);
                    const isLastMove =
                      xadrez.lastMove &&
                      ((xadrez.lastMove.fromR === r && xadrez.lastMove.fromC === c) ||
                        (xadrez.lastMove.toR === r && xadrez.lastMove.toC === c));
                    const isCheckedKing =
                      (xadrez.inCheckSlot === 1 && piece === 'wK') ||
                      (xadrez.inCheckSlot === 2 && piece === 'bK');
                    const canMoveThis =
                      isMyTurn && legalMoves.some((m) => m.fromR === r && m.fromC === c);
                    const isWhitePiece = piece?.startsWith('w') ?? false;

                    return (
                      <button
                        key={`${r}-${c}`}
                        type="button"
                        onClick={() => handleSquareClick(r, c)}
                        aria-label={`Casa ${files[c]}${8 - r}`}
                        className={`relative flex aspect-square w-full items-center justify-center transition-colors ${
                          isCheckedKing
                            ? 'bg-red-600/80'
                            : isSelected
                              ? 'bg-[#FACC15]/55'
                              : isLastMove
                                ? isLight
                                  ? 'bg-[#EAE09E]'
                                  : 'bg-[#6A7B40]'
                                : isLight
                                  ? 'bg-[#E7DEC8]'
                                  : 'bg-[#3C4B38]'
                        } ${canMoveThis ? 'hover:ring-2 hover:ring-[#FACC15] hover:ring-inset' : ''}`}
                      >
                        {/* Algebraic coordinates along edges */}
                        {c === (mySlot === 2 ? 7 : 0) && (
                          <span
                            className={`pointer-events-none absolute top-0.5 left-1 text-[9px] font-bold ${
                              isLight ? 'text-[#3C4B38]/80' : 'text-[#E7DEC8]/75'
                            }`}
                          >
                            {8 - r}
                          </span>
                        )}
                        {r === (mySlot === 2 ? 0 : 7) && (
                          <span
                            className={`pointer-events-none absolute right-1 bottom-0.5 text-[9px] font-bold ${
                              isLight ? 'text-[#3C4B38]/80' : 'text-[#E7DEC8]/75'
                            }`}
                          >
                            {files[c]}
                          </span>
                        )}

                        {targetMove && !piece && (
                          <span className="h-3.5 w-3.5 rounded-full bg-black/40 ring-2 ring-[#FACC15]" />
                        )}
                        {targetMove && piece && (
                          <span className="pointer-events-none absolute inset-1 rounded-full border-4 border-[#FACC15]" />
                        )}

                        {piece && (
                          <span
                            className={`select-none text-3xl leading-none sm:text-4xl ${
                              isWhitePiece
                                ? 'text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]'
                                : 'text-[#111216] drop-shadow-[0_1px_1px_rgba(255,255,255,0.45)]'
                            }`}
                          >
                            {PIECE_GLYPHS[piece]}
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
      {pendingPromotion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[#FACC15]/50 bg-[#0D0D0F] p-5 text-center shadow-2xl">
            <h3 className="font-display text-xl font-extrabold text-[#FACC15] uppercase">
              Promoção do Peão
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              Escolha a peça para promover seu peão:
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {PROMOTION_OPTIONS.map((opt) => {
                const glyphKey = `${mySlot === 1 ? 'w' : 'b'}${opt.piece}` as ChessPiece;
                return (
                  <button
                    key={opt.piece}
                    type="button"
                    onClick={() =>
                      sendChessMove(
                        pendingPromotion.fromR,
                        pendingPromotion.fromC,
                        pendingPromotion.toR,
                        pendingPromotion.toC,
                        opt.piece,
                      )
                    }
                    className="flex flex-col items-center justify-center gap-1 rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-white transition-colors hover:border-[#FACC15] hover:bg-zinc-900"
                  >
                    <span className="text-4xl leading-none">{PIECE_GLYPHS[glyphKey]}</span>
                    <span className="text-xs font-bold text-[#FACC15] uppercase">{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setPendingPromotion(null)}
              className="mt-4 min-h-[38px] w-full rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-400 hover:text-white"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
