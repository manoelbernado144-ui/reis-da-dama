import React, { useEffect, useRef, useState } from 'react';
import { Clock, Crown, Sparkles, Trophy } from 'lucide-react';
import {
  playTickTockSound,
  playVictoryFanfareSound,
  triggerTurnVibration,
} from '../lib/audio';
import { useCurrency } from '../lib/currency';
import { useI18n } from '../lib/i18n';
import type { GameRoomState, RoomChatMessage } from '../types';
import { ConfettiBurst } from './ConfettiBurst';
import { PlayerBadge } from './PlayerBadge';

interface MatchPlayerHudProps {
  room: GameRoomState;
  mySlot: 1 | 2;
  activeTurnSlot: 1 | 2;
  p1PieceLabel: string;
  p2PieceLabel: string;
  p1PieceVisual: React.ReactNode;
  p2PieceVisual: React.ReactNode;
  chessClockP1Seconds?: number;
  chessClockP2Seconds?: number;
  roomChat: RoomChatMessage[];
  children: React.ReactNode;
  endReason: string | null;
  onLeaveRoom: () => void;
}

function formatChessClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const MatchPlayerHud: React.FC<MatchPlayerHudProps> = ({
  room,
  mySlot,
  activeTurnSlot,
  p1PieceLabel,
  p2PieceLabel,
  p1PieceVisual,
  p2PieceVisual,
  chessClockP1Seconds,
  chessClockP2Seconds,
  roomChat,
  children,
  endReason,
  onLeaveRoom,
}) => {
  const { formatMoney } = useCurrency();
  const { t } = useI18n();

  const secondsLeft = Math.max(0, Math.min(15, room.decisionSecondsLeft ?? 15));
  const isPlaying = room.status === 'playing';
  const isMyTurn = isPlaying && activeTurnSlot === mySlot;
  const isUrgent = isPlaying && secondsLeft <= 5 && secondsLeft > 0;
  const didIWin = room.status === 'finished' && room.winnerSlot === mySlot;
  const isDraw = room.status === 'finished' && room.winnerSlot === 0;
  const didILose = room.status === 'finished' && room.winnerSlot !== mySlot && room.winnerSlot !== 0;

  const [opponentBubble, setOpponentBubble] = useState<RoomChatMessage | null>(null);
  const [goodMoveBanner, setGoodMoveBanner] = useState<string | null>(null);
  const [confettiKey, setConfettiKey] = useState(0);

  const prevTurnRef = useRef<boolean>(false);
  const prevTickKeyRef = useRef<string>('');
  const lastSeenChatIdRef = useRef<string | null>(null);
  const lastGoodSeqRef = useRef<number>(0);
  const victorySoundPlayedRef = useRef<boolean>(false);

  // Vibrate gently whenever turn switches to the current player
  useEffect(() => {
    if (isMyTurn && !prevTurnRef.current) {
      triggerTurnVibration();
    }
    prevTurnRef.current = isMyTurn;
  }, [isMyTurn]);

  // Play tic-tac sound in the last 5 seconds of the active turn
  useEffect(() => {
    if (!isPlaying || secondsLeft > 5 || secondsLeft <= 0) return;
    const key = `${activeTurnSlot}-${secondsLeft}`;
    if (prevTickKeyRef.current !== key) {
      prevTickKeyRef.current = key;
      playTickTockSound(secondsLeft % 2 === 0);
    }
  }, [isPlaying, secondsLeft, activeTurnSlot]);

  // WhatsApp-style speech bubble above opponent avatar when opponent sends message
  useEffect(() => {
    if (roomChat.length === 0) return;
    const latest = roomChat[roomChat.length - 1];
    if (latest.id === lastSeenChatIdRef.current) return;
    lastSeenChatIdRef.current = latest.id;
    if (latest.senderSlot !== mySlot) {
      setOpponentBubble(latest);
      const timer = window.setTimeout(() => setOpponentBubble(null), 4200);
      return () => window.clearTimeout(timer);
    }
  }, [roomChat, mySlot]);

  // "Jogada top!" + confetti on good moves
  useEffect(() => {
    const evt = room.goodMoveEvent;
    if (!evt || evt.seq <= lastGoodSeqRef.current) return;
    lastGoodSeqRef.current = evt.seq;
    if (evt.slot === mySlot) {
      setGoodMoveBanner(evt.label || 'Jogada top!');
      setConfettiKey((k) => k + 1);
      const timer = window.setTimeout(() => setGoodMoveBanner(null), 2600);
      return () => window.clearTimeout(timer);
    }
  }, [room.goodMoveEvent, mySlot]);

  // Victory fanfare + confetti on win
  useEffect(() => {
    if (didIWin && !victorySoundPlayedRef.current) {
      victorySoundPlayedRef.current = true;
      setConfettiKey((k) => k + 1);
      playVictoryFanfareSound();
    } else if (room.status !== 'finished') {
      victorySoundPlayedRef.current = false;
    }
  }, [didIWin, room.status]);

  const renderPlayerCard = (slot: 1 | 2) => {
    const isMe = slot === mySlot;
    const isActive = isPlaying && activeTurnSlot === slot;
    const name = slot === 1 ? room.p1Name : room.p2Name || 'Aguardando...';
    const hasPlayer = slot === 1 || Boolean(room.p2Name);
    const avatarUrl = slot === 1 ? room.p1AvatarUrl : room.p2AvatarUrl;
    const badgeTier = slot === 1 ? room.p1Badge : room.p2Badge;
    const timeouts = slot === 1 ? room.timeoutsP1 ?? 0 : room.timeoutsP2 ?? 0;
    const pieceVisual = slot === 1 ? p1PieceVisual : p2PieceVisual;
    const pieceLabel = slot === 1 ? p1PieceLabel : p2PieceLabel;
    const chessSec = slot === 1 ? chessClockP1Seconds : chessClockP2Seconds;
    const showBubble = !isMe && opponentBubble !== null;

    const progressPct = isActive ? Math.round((secondsLeft / 15) * 100) : 0;
    const urgentHere = isActive && isUrgent;
    const radius = 22;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - progressPct / 100);

    return (
      <div
        className={`relative flex flex-1 items-center gap-3 rounded-xl border p-3 transition-colors ${
          isActive
            ? urgentHere
              ? 'animate-pulse border-red-500 bg-red-500/15'
              : 'border-[#FACC15] bg-[#FACC15]/10'
            : 'border-zinc-800 bg-zinc-950'
        }`}
      >
        {/* WhatsApp-style floating speech bubble over opponent photo/avatar */}
        {showBubble && opponentBubble && (
          <div className="animate-bounce pointer-events-none absolute -top-14 left-2 z-30 max-w-[230px] rounded-2xl rounded-bl-sm border border-emerald-400/60 bg-[#075E54] px-3 py-2 text-xs text-white shadow-2xl">
            <div className="text-[10px] font-bold text-emerald-200">
              {opponentBubble.senderName}
            </div>
            <div className="font-semibold break-words">{opponentBubble.text}</div>
          </div>
        )}

        {/* Avatar + Piece + Circular 15s Decision Timer right on top of the player piece */}
        <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
          {isActive && (
            <svg
              className="pointer-events-none absolute inset-0 h-14 w-14 -rotate-90"
              viewBox="0 0 56 56"
              aria-hidden="true"
            >
              <circle
                cx="28"
                cy="28"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="4"
              />
              <circle
                cx="28"
                cy="28"
                r={radius}
                fill="none"
                stroke={urgentHere ? '#EF4444' : '#FACC15'}
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 0.35s linear' }}
              />
            </svg>
          )}
          <div className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-zinc-700 bg-zinc-900">
            {avatarUrl ? (
              <img src={avatarUrl} alt={name} className="h-full w-full object-cover" />
            ) : (
              pieceVisual
            )}
          </div>
          {isActive && (
            <span
              className={`font-mono-num absolute -top-2 -right-2 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold shadow ${
                urgentHere
                  ? 'animate-pulse bg-red-600 text-white'
                  : 'bg-[#FACC15] text-black'
              }`}
            >
              {secondsLeft}s
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-xs font-extrabold text-white sm:text-sm">
                {name} {isMe ? '(Você)' : ''}
              </span>
              {hasPlayer && <PlayerBadge tier={badgeTier} size="xs" />}
            </div>
            {typeof chessSec === 'number' && (
              <span
                className={`font-mono-num flex items-center gap-1 rounded px-2 py-0.5 text-xs font-extrabold ${
                  chessSec <= 60 ? 'bg-red-500/20 text-red-400' : 'bg-zinc-900 text-[#FACC15]'
                }`}
              >
                <Clock className="h-3 w-3" />
                {formatChessClock(chessSec)}
              </span>
            )}
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
            <span>{pieceLabel}</span>
            <span>·</span>
            <span className={timeouts > 0 ? 'font-bold text-red-400' : ''}>
              Avisos: {timeouts}/2
            </span>
          </div>

          {/* 15-second bar directly under the player's name/piece */}
          {isActive && (
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className={`h-full transition-all duration-300 ${
                  urgentHere ? 'bg-red-500' : 'bg-[#FACC15]'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="relative">
      <ConfettiBurst triggerKey={confettiKey} />

      {/* Big "Jogada top!" toast with confetti */}
      {goodMoveBanner && (
        <div className="pointer-events-none fixed top-20 left-1/2 z-50 -translate-x-1/2 animate-bounce rounded-2xl border-2 border-[#FACC15] bg-black/95 px-6 py-3 text-center shadow-2xl">
          <div className="flex items-center gap-2 text-lg font-extrabold tracking-wide text-[#FACC15] uppercase sm:text-2xl">
            <Sparkles className="h-6 w-6" />
            <span>{goodMoveBanner}</span>
          </div>
        </div>
      )}

      {/* Big Prominent Turn Banner: "Sua vez! 15s" + "É a sua vez, joga logo!" */}
      {isPlaying && (
        <div
          className={`mt-3 rounded-xl border-2 px-4 py-3 text-center transition-colors ${
            isMyTurn
              ? isUrgent
                ? 'animate-pulse border-red-500 bg-red-500/20 text-red-300'
                : 'border-[#FACC15] bg-[#FACC15]/15 text-[#FACC15]'
              : 'border-zinc-800 bg-zinc-950 text-zinc-300'
          }`}
        >
          {isMyTurn ? (
            <>
              <div className="font-display font-mono-num text-3xl font-extrabold tracking-wider uppercase sm:text-4xl">
                Sua vez! {secondsLeft}s
              </div>
              <div className="mt-0.5 text-xs font-bold tracking-wide text-white uppercase sm:text-sm">
                É a sua vez, joga logo!
              </div>
            </>
          ) : (
            <div className="font-display font-mono-num text-lg font-bold tracking-wide uppercase">
              Aguardando adversário... {secondsLeft}s
            </div>
          )}
        </div>
      )}

      {room.timeoutNotice && isPlaying && (
        <div className="mt-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-center text-xs font-bold text-amber-300">
          {room.timeoutNotice.reason}
        </div>
      )}

      {/* Two Player Cards with Avatar/Piece + Circular/Bar 15s Decision Timer + Speech Bubble */}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {renderPlayerCard(1)}
        {renderPlayerCard(2)}
      </div>

      {/* Main Board Area + End Match Overlay */}
      <div className="relative mt-4">
        {children}

        {room.status === 'finished' && (
          <div className="absolute inset-0 z-30 flex items-center justify-center rounded-xl bg-black/85 p-4">
            <div
              className={`w-full max-w-sm rounded-2xl border-2 bg-[#0D0D0F] p-6 text-center shadow-2xl ${
                didIWin
                  ? 'animate-bounce border-[#FACC15]'
                  : isDraw
                    ? 'border-zinc-600'
                    : 'border-red-500/50'
              }`}
            >
              <div
                className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
                  didIWin
                    ? 'bg-[#FACC15]/20 text-[#FACC15]'
                    : isDraw
                      ? 'bg-zinc-800 text-zinc-200'
                      : 'bg-red-500/15 text-red-400'
                }`}
              >
                {didIWin ? <Trophy className="h-7 w-7" /> : <Crown className="h-7 w-7" />}
              </div>

              <h3
                className={`font-display mt-3 text-3xl font-extrabold uppercase ${
                  didIWin
                    ? 'text-[#FACC15]'
                    : isDraw
                      ? 'text-white'
                      : 'text-red-300'
                }`}
              >
                {didIWin
                  ? 'VOCÊ VENCEU! 🎉'
                  : isDraw
                    ? 'Empate!'
                    : 'Foi por pouco, tenta de novo!'}
              </h3>

              <p className="mt-2 text-sm text-zinc-200">
                {endReason || 'Partida encerrada'}
              </p>

              <p className="mt-2 text-xs text-zinc-400">
                {didIWin
                  ? `Prêmio creditado: ${formatMoney(room.payoutCents)}`
                  : isDraw
                    ? `Aposta devolvida: ${formatMoney(room.stakeCents)}`
                    : didILose
                      ? `Aposta perdida: ${formatMoney(room.stakeCents)}`
                      : ''}
              </p>

              <button
                type="button"
                onClick={onLeaveRoom}
                className="mt-5 min-h-[44px] w-full rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-extrabold text-black uppercase hover:bg-[#EAB308]"
              >
                {t('game.backLobby')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
