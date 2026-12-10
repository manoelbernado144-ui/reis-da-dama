import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Circle, Copy, Flag, Users, X as XIcon } from 'lucide-react';
import { playGoalSound, playKickSound, playWhistleSound } from '../lib/audio';
import { useCurrency } from '../lib/currency';
import { notifyRegisteredPlayersRoomCreated } from '../lib/inviteEmail';
import { entrarNaPartida } from '../lib/matchEntry';
import { useI18n } from '../lib/i18n';
import type { GameRoomState, RoomChatMessage, RoomSummary, User, UserBanInfo } from '../types';
import { MatchChatBox } from './MatchChatBox';
import { MatchPlayerHud } from './MatchPlayerHud';
import { StakeSelector } from './StakeSelector';

interface VelhaGameProps {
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

export const VelhaGame: React.FC<VelhaGameProps> = ({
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
            gameType: 'velha',
            code: pendingAutoJoinRef.current,
            token,
          }),
        );
        onAutoActionConsumed?.();
      } else if (pendingAutoCreateRef.current && token) {
        ws.send(
          JSON.stringify({
            type: 'room:create',
            gameType: 'velha',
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
          onBanned?.(msg.error || 'Conta suspensa por violação das regras', msg.ban ?? null);
          return;
        }

        if (msg.type === 'room:list' && msg.rooms) {
          setOpenRooms(msg.rooms.filter((r) => r.gameType === 'velha'));
        } else if (msg.type === 'room:error' && msg.error) {
          setError(msg.error);
          if (msg.code === 'RULES_REQUIRED') {
            onRequireRules?.();
          } else if (msg.code === 'INSUFFICIENT_BALANCE') {
            onOpenWallet();
          }
        } else if (msg.type === 'room:chat_blocked' && msg.error) {
          setChatBlockedNotice(msg.error);
        } else if (msg.type === 'room:joined' && msg.room && msg.room.gameType === 'velha') {
          setError(null);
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
              gameType: 'velha',
              gameName: 'Jogo da Velha',
              roomCode: msg.room.code,
              stakeBrlCents: msg.room.stakeCents,
            });
          }
        } else if (msg.type === 'match:started' && msg.room && msg.room.gameType === 'velha') {
          setRoom(msg.room);
          playWhistleSound();
        } else if (msg.type === 'match:state' && msg.room && msg.room.gameType === 'velha') {
          setRoom(msg.room);
          playKickSound(0.65);
        } else if (msg.type === 'match:timer' && msg.room && msg.room.gameType === 'velha') {
          setRoom(msg.room);
        } else if (msg.type === 'match:ended' && msg.room && msg.room.gameType === 'velha') {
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
          gameType: 'velha',
          code: autoJoinCode,
          token,
        }),
      );
      onAutoActionConsumed?.();
    } else if (autoCreateStakeCents) {
      wsRef.current.send(
        JSON.stringify({
          type: 'room:create',
          gameType: 'velha',
          mode: 'online',
          stakeCents: autoCreateStakeCents,
          stakeCurrency: currency === 'BRL' ? 'BRL' : 'USD',
          token,
        }),
      );
      onAutoActionConsumed?.();
    }
  }, [autoJoinCode, autoCreateStakeCents, token, onAutoActionConsumed]);

  const velha = room?.velha;

  async function handleCreateRoom() {
    const entry = await entrarNaPartida({
      gameId: 'velha',
      gameLabel: 'Jogo da Velha',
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
        gameType: 'velha',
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
      gameId: 'velha',
      gameLabel: 'Jogo da Velha',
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
        gameType: 'velha',
        code: cleanCode,
        token,
      }),
    );
  }

  function handleLeaveRoom() {
    wsRef.current?.send(JSON.stringify({ type: 'room:leave' }));
    setRoom(null);
    setRoomChat([]);
    setChatBlockedNotice(null);
    onRefreshUser();
  }

  function handleResign() {
    if (!room || room.status !== 'playing') return;
    setError(null);
    wsRef.current?.send(JSON.stringify({ type: 'room:resign' }));
  }

  function handleCellClick(cellIndex: number) {
    if (!velha || room?.status !== 'playing' || velha.turn !== mySlot) return;
    if (velha.board[cellIndex] !== 0) return;
    setError(null);
    wsRef.current?.send(JSON.stringify({ type: 'velha:move', cellIndex }));
  }

  function copyRoomCode() {
    if (!room) return;
    navigator.clipboard.writeText(room.code).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  }

  if (!room || !velha) {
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
                {t('games.velha.title').replace(/^\d+\.\s*/, '')} (3×3)
              </h1>
              <p className="text-xs text-zinc-400">{t('games.velha.desc')}</p>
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
              {t('game.createTableTitle', { game: t('games.velha.short') })}
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              {t('games.velha.desc')} ({formatMoney(stakeCents)})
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

  const isMyTurn = room.status === 'playing' && velha.turn === mySlot;
  const opponentName = mySlot === 1 ? room.p2Name : room.p1Name;

  return (
    <section className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-6">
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
              Jogo da Velha · Mesa {room.code}
            </div>
            <div className="font-mono-num text-[11px] font-bold text-emerald-400">
              {t('game.prize', { amount: formatMoney(room.payoutCents) })}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-zinc-400">
            15s por jogada (perde por tempo) · Quem começa alterna · Empate devolve aposta
          </span>
          {room.status === 'playing' && (
            <button
              type="button"
              onClick={handleResign}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 text-xs font-bold text-red-300 transition-colors hover:bg-red-500/25"
            >
              <Flag className="h-3.5 w-3.5" />
              <span>Desistir</span>
            </button>
          )}
        </div>
      </div>

      {/* Match Scoreboard */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#0D0D0F] px-4 py-2.5">
        <div className="text-xs font-semibold text-zinc-400">
          Partida{' '}
          <span className="font-mono-num font-bold text-white">#{velha.matchNumber ?? 1}</span>
          <span className="mx-2 text-zinc-600">·</span>
          Começa:{' '}
          <span className="font-bold text-[#FACC15]">
            {(velha.startingSlot ?? 1) === 1
              ? `X (${room.p1Name})`
              : `O (${room.p2Name || 'Jogador 2'})`}
          </span>
        </div>
        <div className="font-mono-num flex items-center gap-3 text-xs font-extrabold">
          <span className="text-[#FACC15]">
            X: {velha.scoreP1 ?? 0}
          </span>
          <span className="text-zinc-500">Empates: {velha.draws ?? 0}</span>
          <span className="text-emerald-400">
            O: {velha.scoreP2 ?? 0}
          </span>
        </div>
      </div>

      {room.status === 'waiting' && (
        <div className="mt-4 rounded-xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5 text-center">
          <p className="font-display text-2xl font-bold text-white uppercase">
            Aguardando Jogador 2 entrar na mesa de Jogo da Velha...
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
            activeTurnSlot={velha.turn}
            p1PieceLabel="Peça X"
            p2PieceLabel="Peça O"
            p1PieceVisual={<XIcon className="h-5 w-5 stroke-[3] text-[#FACC15]" />}
            p2PieceVisual={<Circle className="h-5 w-5 stroke-[3] text-emerald-400" />}
            roomChat={roomChat}
            endReason={velha.winReason}
            onLeaveRoom={handleLeaveRoom}
          >
            <div className="flex justify-center">
              <div className="grid w-full max-w-[380px] grid-cols-3 gap-3 rounded-2xl border-2 border-zinc-800 bg-[#0B0B0E] p-4 shadow-2xl">
                {velha.board.map((cell, idx) => {
                  const isWinCell = velha.winLine?.includes(idx) ?? false;
                  const canPlay = isMyTurn && cell === 0;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={!canPlay && cell === 0}
                      onClick={() => handleCellClick(idx)}
                      aria-label={`Casa ${idx + 1}`}
                      className={`flex aspect-square items-center justify-center rounded-xl border-2 transition-all ${
                        isWinCell
                          ? 'border-[#FACC15] bg-[#FACC15]/20 shadow-[0_0_20px_rgba(250,204,21,0.35)]'
                          : canPlay
                            ? 'border-zinc-700 bg-zinc-950 hover:border-[#FACC15] hover:bg-zinc-900'
                            : 'border-zinc-800 bg-zinc-950'
                      }`}
                    >
                      {cell === 1 && (
                        <XIcon className="h-14 w-14 stroke-[3] text-[#FACC15] sm:h-16 sm:w-16" />
                      )}
                      {cell === 2 && (
                        <Circle className="h-12 w-12 stroke-[3] text-emerald-400 sm:h-14 sm:w-14" />
                      )}
                      {cell === 0 && canPlay && (
                        <span className="text-lg font-extrabold text-zinc-700 opacity-0 transition-opacity hover:opacity-100">
                          {mySlot === 1 ? 'X' : 'O'}
                        </span>
                      )}
                    </button>
                  );
                })}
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
