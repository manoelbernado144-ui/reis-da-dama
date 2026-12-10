import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  EyeOff,
  Flame,
  Send,
  ShieldAlert,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  playCardDealSound,
  playCardHiddenSound,
  playCardShuffleSound,
  playCardSlapSound,
  playGoalSound,
  playTrucoCallSound,
  playWhistleSound,
} from '../lib/audio';
import { useCurrency } from '../lib/currency';
import { entrarNaPartida } from '../lib/matchEntry';
import { LANGUAGE_OPTIONS, useI18n } from '../lib/i18n';
import {
  type TrucoBubbleMessage,
  type TrucoCard,
  type TrucoMode,
  type TrucoPlayedCard,
  type TrucoPublicState,
  type TrucoSeatPublic,
  type TrucoServerInternalState,
  type TrucoSlot,
  type TrucoSuit,
  applyTrucoCallRaise,
  applyTrucoMaoDe10Decision,
  applyTrucoPlayCard,
  applyTrucoRespondRaise,
  buildTrucoPublicStateForSlot,
  canSlotCallTruco,
  createInitialTrucoState,
  getMineiroManilhaLabel,
  getNextRaiseValue,
  getRaiseLabel,
  getTrucoMaxPlayers,
  getTrucoSlotTeam,
  pickTrucoAiAction,
} from '../lib/trucoEngine';
import type { GameRoomState, RoomSummary, User, UserBanInfo } from '../types';
import { PlayerAvatar, PlayerBadge } from './PlayerBadge';
import { StakeSelector } from './StakeSelector';

interface TrucoGameProps {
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

const QUICK_EMOJIS = ['😂', '🔥', '👏', '😱', '😎', '🃏'] as const;
const QUICK_PHRASES = [
  'TRUCOOO! 🗣️🔥',
  'SEIS! 💥',
  'CORRE! 😂',
  'ZAP NA MÃO! 😎',
  'CARTA COBERTA 🤫',
] as const;

const BOT_PROFILES: Array<{
  name: string;
  flag: string;
  countryCode: string;
  badge: 'ouro' | 'prata' | 'bronze';
}> = [
  { name: 'Tião Mineiro', flag: '🇧🇷', countryCode: 'BR', badge: 'ouro' },
  { name: 'Camila Rocha', flag: '🇵🇹', countryCode: 'PT', badge: 'prata' },
  { name: 'Diego Morales', flag: '🇦🇷', countryCode: 'AR', badge: 'ouro' },
  { name: 'Sofia Alves', flag: '🇧🇷', countryCode: 'BR', badge: 'prata' },
  { name: 'Mateo Cruz', flag: '🇪🇸', countryCode: 'ES', badge: 'bronze' },
];

const SUIT_SYMBOL: Record<TrucoSuit, string> = {
  clubs: '♣',
  hearts: '♥',
  spades: '♠',
  diamonds: '♦',
};

function isRedSuit(suit: TrucoSuit): boolean {
  return suit === 'hearts' || suit === 'diamonds';
}

function getTrucoModeLabel(mode?: TrucoMode): string {
  if (mode === '3v3') return 'Trios 3x3';
  if (mode === '2v2') return 'Duplas 2x2';
  return '1x1';
}

/**
 * Classic wooden tentos (feijões / palitos) visual score marker grouped in 4s up to 12.
 */
const TentosBeans: React.FC<{ count: number; accent: 'gold' | 'sky' }> = ({ count, accent }) => {
  const clamped = Math.max(0, Math.min(12, count));
  const groups = [0, 1, 2]; // 3 groups of 4 = 12 tentos
  const beanFilled =
    accent === 'gold'
      ? 'bg-gradient-to-br from-[#FDE68A] via-[#D97706] to-[#78350F] border-[#FEF3C7]/70 shadow-[0_1px_4px_rgba(245,158,11,0.55)]'
      : 'bg-gradient-to-br from-[#BAE6FD] via-[#0284C7] to-[#0C4A6E] border-[#E0F2FE]/70 shadow-[0_1px_4px_rgba(56,189,248,0.55)]';
  const beanEmpty = 'bg-black/40 border-white/10';

  return (
    <div className="flex items-center gap-1.5" aria-label={`${clamped} tentos de 12`}>
      {groups.map((g) => (
        <div
          key={g}
          className="grid grid-cols-2 gap-[3px] rounded-md border border-white/10 bg-black/35 p-1"
        >
          {[0, 1, 2, 3].map((idx) => {
            const tentoIndex = g * 4 + idx;
            const filled = tentoIndex < clamped;
            return (
              <span
                key={idx}
                className={`h-2 w-2.5 rounded-full border transition-all duration-300 ${
                  filled ? `${beanFilled} scale-100` : `${beanEmpty} scale-90 opacity-50`
                }`}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
};

interface PlayingCardProps {
  card: TrucoCard | null;
  faceDown?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
  stealthMode?: boolean;
  selected?: boolean;
  animateClass?: string;
  onClick?: () => void;
}

const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  faceDown = false,
  size = 'md',
  interactive = false,
  stealthMode = false,
  selected = false,
  animateClass = '',
  onClick,
}) => {
  const showBack = faceDown || !card;
  const sizeCls =
    size === 'xs'
      ? 'h-12 w-8 rounded-md text-[10px]'
      : size === 'sm'
        ? 'h-[76px] w-[54px] rounded-lg text-xs'
        : size === 'lg'
          ? 'h-[126px] w-[88px] sm:h-[144px] sm:w-[100px] rounded-xl text-base'
          : 'h-[98px] w-[70px] sm:h-[112px] sm:w-[80px] rounded-xl text-sm';

  if (showBack) {
    return (
      <button
        type="button"
        disabled={!interactive}
        onClick={interactive ? onClick : undefined}
        className={`relative shrink-0 select-none overflow-hidden border-2 bg-[#7F1D1D] shadow-[0_8px_18px_rgba(0,0,0,0.55)] transition-all duration-200 ${sizeCls} ${animateClass} ${
          interactive
            ? 'cursor-pointer border-amber-300/80 hover:-translate-y-2.5 hover:shadow-[0_14px_24px_rgba(245,158,11,0.35)] active:scale-95'
            : 'cursor-default border-[#F5E7C6]/80'
        }`}
        aria-label="Carta virada para baixo"
      >
        {/* Classic Copag-style ornate lattice back */}
        <div className="absolute inset-[3px] rounded-[7px] border border-[#FCD34D]/65 bg-[radial-gradient(circle_at_center,#991B1B_0%,#5B1010_75%,#3B0A0A_100%)]" />
        <div className="truco-card-back-lattice absolute inset-[6px] rounded-[5px] border border-[#FDE68A]/35 opacity-80" />
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center">
          <div className="flex h-7 w-7 items-center justify-center rounded-full border border-[#FDE68A]/70 bg-[#450A0A]/90 shadow-inner">
            <span className="font-display text-xs font-black tracking-wider text-[#FDE68A]">TM</span>
          </div>
          {faceDown && size !== 'xs' && (
            <span className="mt-1 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-200">
              Coberta
            </span>
          )}
        </div>
      </button>
    );
  }

  const red = isRedSuit(card.suit);
  const symbol = SUIT_SYMBOL[card.suit];
  const manilha = getMineiroManilhaLabel(card);
  const inkCls = red ? 'text-[#C81E1E]' : 'text-[#111318]';

  return (
    <button
      type="button"
      disabled={!interactive}
      onClick={interactive ? onClick : undefined}
      className={`group relative shrink-0 select-none overflow-hidden border bg-gradient-to-b from-[#FFFDF9] via-[#FBF7EE] to-[#EFE5D1] shadow-[0_8px_20px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.95)] transition-all duration-200 ${sizeCls} ${animateClass} ${
        manilha
          ? 'border-[#F59E0B] ring-1 ring-[#FDE68A]/70'
          : 'border-[#D6C8A8]'
      } ${
        interactive
          ? stealthMode
            ? 'cursor-pointer ring-2 ring-amber-400/80 hover:-translate-y-3 hover:ring-amber-300 active:scale-95'
            : 'cursor-pointer hover:-translate-y-3 hover:shadow-[0_16px_28px_rgba(0,0,0,0.6)] active:scale-95'
          : 'cursor-default'
      } ${selected ? '-translate-y-3 ring-2 ring-emerald-400' : ''}`}
      aria-label={`${card.rank} de ${card.suit}${manilha ? ` (${manilha})` : ''}`}
    >
      {/* Top-left rank & suit */}
      <div className={`absolute left-1.5 top-1 flex flex-col items-center leading-none ${inkCls}`}>
        <span className={`font-black tracking-tight ${size === 'lg' ? 'text-lg sm:text-xl' : size === 'sm' ? 'text-xs' : 'text-sm'}`}>
          {card.rank}
        </span>
        <span className={size === 'lg' ? 'text-sm sm:text-base -mt-0.5' : 'text-xs -mt-0.5'}>
          {symbol}
        </span>
      </div>

      {/* Bottom-right mirrored rank & suit */}
      {size !== 'xs' && (
        <div
          className={`absolute bottom-1 right-1.5 flex rotate-180 flex-col items-center leading-none ${inkCls}`}
        >
          <span className={`font-black tracking-tight ${size === 'lg' ? 'text-lg sm:text-xl' : size === 'sm' ? 'text-xs' : 'text-sm'}`}>
            {card.rank}
          </span>
          <span className={size === 'lg' ? 'text-sm sm:text-base -mt-0.5' : 'text-xs -mt-0.5'}>
            {symbol}
          </span>
        </div>
      )}

      {/* Center classic pip */}
      <div className="flex h-full w-full flex-col items-center justify-center">
        <span
          className={`${inkCls} leading-none drop-shadow-[0_1px_1px_rgba(0,0,0,0.12)] ${
            size === 'lg'
              ? 'text-4xl sm:text-5xl'
              : size === 'sm'
                ? 'text-2xl'
                : size === 'xs'
                  ? 'text-lg'
                  : 'text-3xl sm:text-4xl'
          }`}
        >
          {symbol}
        </span>
      </div>

      {/* Mineiro Fixed Manilha ribbon */}
      {manilha && size !== 'xs' && (
        <div className="absolute inset-x-1 bottom-1.5 z-10 flex justify-center">
          <span className="rounded bg-gradient-to-r from-[#B45309] via-[#F59E0B] to-[#B45309] px-1.5 py-[1px] text-[8px] font-black uppercase tracking-wider text-black shadow">
            {manilha}
          </span>
        </div>
      )}

      {/* Stealth (Carta Coberta) hover overlay */}
      {interactive && stealthMode && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/35 opacity-0 transition-opacity group-hover:opacity-100">
          <span className="flex items-center gap-1 rounded-md bg-black/85 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
            <EyeOff className="h-3 w-3" /> Cobrir
          </span>
        </div>
      )}
    </button>
  );
};

interface SeatPlateProps {
  seat: TrucoSeatPublic;
  isMe: boolean;
  isActiveTurn: boolean;
  isDealer: boolean;
  secondsLeft?: number;
  bubble?: TrucoBubbleMessage | null;
  compact?: boolean;
}

const SeatPlate: React.FC<SeatPlateProps> = ({
  seat,
  isMe,
  isActiveTurn,
  isDealer,
  secondsLeft,
  bubble,
  compact = false,
}) => {
  const isTeam1 = seat.team === 1;
  const teamBorder = isActiveTurn
    ? 'border-[#F59E0B] ring-2 ring-[#F59E0B]/50 shadow-[0_0_24px_rgba(245,158,11,0.38)]'
    : isTeam1
      ? 'border-amber-400/35'
      : 'border-sky-400/35';

  return (
    <div className="relative flex flex-col items-center">
      {/* Real-time animated speech / reaction bubble DIRECTLY ABOVE HEAD */}
      {bubble && (
        <div
          key={bubble.id}
          className="animate-truco-bubble pointer-events-none absolute bottom-[calc(100%+8px)] left-1/2 z-40 max-w-[190px] whitespace-nowrap"
        >
          <div
            className={`relative rounded-xl border px-2.5 py-1.5 text-center shadow-[0_10px_24px_rgba(0,0,0,0.65)] ${
              bubble.kind === 'emoji'
                ? 'border-amber-300/60 bg-[#131922]/95 text-2xl leading-none'
                : 'border-amber-300/75 bg-gradient-to-b from-[#FFFDF5] to-[#FEF3C7] text-xs font-extrabold text-[#111318]'
            }`}
          >
            <span className={bubble.kind === 'emoji' ? 'inline-block animate-bounce' : 'block truncate'}>
              {bubble.text}
            </span>
            <span
              className={`absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-b border-r ${
                bubble.kind === 'emoji'
                  ? 'border-amber-300/60 bg-[#131922]'
                  : 'border-amber-300/75 bg-[#FEF3C7]'
              }`}
            />
          </div>
        </div>
      )}

      <div
        className={`relative flex items-center gap-2 rounded-xl border bg-[#0A1410]/90 px-2.5 py-1.5 backdrop-blur-md transition-all ${teamBorder} ${
          compact ? 'max-w-[155px] sm:max-w-[175px]' : 'max-w-[235px]'
        }`}
      >
        <div className="relative shrink-0">
          <PlayerAvatar
            name={seat.name || `Assento ${seat.slot}`}
            avatarUrl={seat.avatarUrl}
            size={compact ? 'sm' : 'md'}
          />
          {seat.countryFlag && (
            <span
              className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-white/25 bg-[#090D0B] text-[10px] leading-none shadow"
              title={seat.countryCode || 'País'}
            >
              {seat.countryFlag}
            </span>
          )}
          {isDealer && (
            <span
              className="absolute -left-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[9px] font-black text-black shadow"
              title="Carteador (Mão)"
            >
              M
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="truncate text-xs font-bold text-white">
              {isMe ? `${seat.name || 'Você'} (Você)` : seat.name || 'Aguardando...'}
            </span>
            {seat.badge && <PlayerBadge tier={seat.badge} size="xs" />}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span
              className={`rounded px-1.5 py-[1px] text-[9px] font-extrabold uppercase tracking-wider ${
                isTeam1
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-400/35'
                  : 'bg-sky-500/20 text-sky-300 border border-sky-400/35'
              }`}
            >
              Eq. {isTeam1 ? 'A' : 'B'}
            </span>
            {!isMe && (
              <div className="flex items-center gap-0.5" title={`${seat.cardCount} cartas na mão`}>
                {Array.from({ length: Math.max(0, Math.min(3, seat.cardCount)) }).map((_, i) => (
                  <span
                    key={i}
                    className="inline-block h-3 w-2 rounded-[2px] border border-amber-200/70 bg-[#8B1D1D]"
                  />
                ))}
              </div>
            )}
            {isActiveTurn && typeof secondsLeft === 'number' && (
              <span className="font-mono-num ml-auto rounded bg-amber-400/20 px-1 text-[10px] font-bold text-amber-300">
                {secondsLeft}s
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const TrucoGame: React.FC<TrucoGameProps> = ({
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
  const { lang, t } = useI18n();

  const myLiveFlag = useMemo(() => {
    const found = LANGUAGE_OPTIONS.find((opt) => opt.code === lang);
    return found?.flag || '🇧🇷';
  }, [lang]);

  const myLiveCountryCode = useMemo(() => {
    const map: Record<string, string> = { pt: 'BR', en: 'US', es: 'ES', fr: 'FR', de: 'DE', it: 'IT' };
    return map[lang] || lang.toUpperCase();
  }, [lang]);

  const wsRef = useRef<WebSocket | null>(null);
  const soundEnabledRef = useRef(true);
  const langRef = useRef(lang);
  langRef.current = lang;
  const autoActionHandledRef = useRef<string | null>(null);
  const bubbleTimersRef = useRef<Partial<Record<TrucoSlot, number>>>({});
  const lastDealSeqRef = useRef<number>(0);
  const trickFlashTimerRef = useRef<number | null>(null);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [selectedMode, setSelectedMode] = useState<TrucoMode>('1v1');
  const [selectedStakeCents, setSelectedStakeCents] = useState<number>(1000);
  const [joinCode, setJoinCode] = useState('');
  const [openRooms, setOpenRooms] = useState<RoomSummary[]>([]);
  const [room, setRoom] = useState<GameRoomState | null>(null);
  const [mySlot, setMySlot] = useState<TrucoSlot>(1);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Solo Practice vs AI state
  const [soloActive, setSoloActive] = useState(false);
  const [soloMode, setSoloMode] = useState<TrucoMode>('1v1');
  const [soloState, setSoloState] = useState<TrucoServerInternalState | null>(null);
  const [soloSeats, setSoloSeats] = useState<TrucoSeatPublic[]>([]);

  // Card bluff (Carta Coberta) toggle & mini-chat bubbles
  const [coverCardMode, setCoverCardMode] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [bubblesBySlot, setBubblesBySlot] = useState<Partial<Record<TrucoSlot, TrucoBubbleMessage>>>({});
  const [flashTrickCards, setFlashTrickCards] = useState<TrucoPlayedCard[] | null>(null);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEnabledRef.current = next;
      return next;
    });
  };

  const showBubbleForSlot = useCallback((bubble: TrucoBubbleMessage) => {
    setBubblesBySlot((prev) => ({ ...prev, [bubble.slot]: bubble }));
    const existing = bubbleTimersRef.current[bubble.slot];
    if (existing) window.clearTimeout(existing);
    bubbleTimersRef.current[bubble.slot] = window.setTimeout(() => {
      setBubblesBySlot((prev) => {
        const next = { ...prev };
        if (next[bubble.slot]?.id === bubble.id) {
          delete next[bubble.slot];
        }
        return next;
      });
    }, 4200);
  }, []);

  const triggerTrickFlash = useCallback((cards: TrucoPlayedCard[]) => {
    if (!cards.length) return;
    setFlashTrickCards(cards);
    if (trickFlashTimerRef.current) window.clearTimeout(trickFlashTimerRef.current);
    trickFlashTimerRef.current = window.setTimeout(() => {
      setFlashTrickCards(null);
    }, 1250);
  }, []);

  // WebSocket Connection
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'rooms:list', gameType: 'truco' }));
    };

    ws.onmessage = (event) => {
      let data: any;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }

      if (data.type === 'rooms:list' && Array.isArray(data.rooms)) {
        setOpenRooms((data.rooms as RoomSummary[]).filter((r) => r.gameType === 'truco'));
      } else if (data.type === 'room:created' && data.room) {
        setStatusError(null);
        setSoloActive(false);
        setMySlot((data.slot as TrucoSlot) || 1);
        setRoom(data.room as GameRoomState);
        if (typeof data.userBalanceCents === 'number') {
          onBalanceChanged(data.userBalanceCents);
        }
      } else if (data.type === 'room:joined' && data.room) {
        setStatusError(null);
        setSoloActive(false);
        setMySlot((data.slot as TrucoSlot) || 1);
        setRoom(data.room as GameRoomState);
        if (typeof data.userBalanceCents === 'number') {
          onBalanceChanged(data.userBalanceCents);
        }
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'truco:lang', lang: langRef.current }));
        }
      } else if (data.type === 'match:started' && data.room) {
        const nextRoom = data.room as GameRoomState;
        setStatusError(null);
        setCoverCardMode(false);
        setRoom(nextRoom);
        if (nextRoom.truco) {
          lastDealSeqRef.current = nextRoom.truco.dealSeq;
        }
        if (soundEnabledRef.current) {
          playCardShuffleSound();
          window.setTimeout(() => playCardDealSound(), 280);
        }
        onRefreshUser();
      } else if (data.type === 'match:state' && data.room) {
        const nextRoom = data.room as GameRoomState;
        setRoom((prev) => {
          const prevT = prev?.truco;
          const nextT = nextRoom.truco;
          if (prevT && nextT) {
            if (nextT.dealSeq > prevT.dealSeq) {
              if (nextT.lastCompletedTrick.length > 0 && prevT.tableCards.length > 0) {
                triggerTrickFlash(nextT.lastCompletedTrick);
              }
              if (soundEnabledRef.current) {
                playCardShuffleSound();
                window.setTimeout(() => playCardDealSound(), 260);
              }
            } else if (nextT.phase === 'truco_response' && prevT.phase !== 'truco_response') {
              if (soundEnabledRef.current) playTrucoCallSound();
            } else if (
              nextT.phase === 'truco_response' &&
              prevT.pendingRaise &&
              nextT.pendingRaise &&
              nextT.pendingRaise.toValue > prevT.pendingRaise.toValue
            ) {
              if (soundEnabledRef.current) playTrucoCallSound();
            } else if (nextT.tableCards.length > prevT.tableCards.length) {
              const latest = nextT.tableCards[nextT.tableCards.length - 1];
              if (soundEnabledRef.current) {
                if (latest?.faceDown) playCardHiddenSound();
                else playCardSlapSound();
              }
            } else if (nextT.tableCards.length === 0 && prevT.tableCards.length > 0) {
              if (nextT.lastCompletedTrick.length > 0) {
                triggerTrickFlash(nextT.lastCompletedTrick);
              }
              if (soundEnabledRef.current) {
                playCardSlapSound();
              }
            }
          }
          return nextRoom;
        });
        setCoverCardMode(false);
      } else if (data.type === 'match:timer' && data.room) {
        setRoom(data.room as GameRoomState);
      } else if (data.type === 'match:ended' && data.room) {
        setRoom(data.room as GameRoomState);
        setCoverCardMode(false);
        if (soundEnabledRef.current) playGoalSound();
        onRefreshUser();
      } else if (data.type === 'truco:bubble' && data.bubble) {
        showBubbleForSlot(data.bubble as TrucoBubbleMessage);
      } else if (data.type === 'wallet:credited' && typeof data.balanceCents === 'number') {
        onBalanceChanged(data.balanceCents);
      } else if (data.type === 'room:error' || data.type === 'room:chat_blocked') {
        const errText = typeof data.error === 'string' ? data.error : 'Erro na mesa de Truco.';
        setStatusError(errText);
        if (data.code === 'RULES_REQUIRED' && onRequireRules) {
          onRequireRules();
        } else if (data.code === 'INSUFFICIENT_BALANCE') {
          onOpenWallet();
        }
      } else if (data.type === 'auth:banned') {
        const errText = typeof data.error === 'string' ? data.error : 'Conta suspensa.';
        if (onBanned) onBanned(errText, (data.ban as UserBanInfo | null) || null);
      }
    };

    return () => {
      Object.values(bubbleTimersRef.current).forEach((id) => {
        if (id) window.clearTimeout(id);
      });
      if (trickFlashTimerRef.current) window.clearTimeout(trickFlashTimerRef.current);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'room:leave' }));
      }
      ws.close();
      wsRef.current = null;
    };
  }, [token, onBalanceChanged, onRefreshUser, onRequireRules, onBanned, showBubbleForSlot, triggerTrickFlash]);

  // Live sync country flag with top globe
  useEffect(() => {
    if (room && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'truco:lang', lang }));
    }
    if (soloActive) {
      setSoloSeats((prev) =>
        prev.map((s) =>
          s.slot === 1
            ? { ...s, countryFlag: myLiveFlag, countryCode: myLiveCountryCode, lang }
            : s,
        ),
      );
    }
  }, [lang, myLiveFlag, myLiveCountryCode, room?.id, soloActive]);

  // Handle autoJoinCode or autoCreateStakeCents from OpenRoomsHub / Invites
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || !token || (!autoJoinCode && !autoCreateStakeCents)) return;
    const actionKey = `${autoJoinCode || ''}_${autoCreateStakeCents || ''}`;
    if (autoActionHandledRef.current === actionKey) return;

    const runAction = () => {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
      autoActionHandledRef.current = actionKey;
      if (autoJoinCode) {
        wsRef.current.send(
          JSON.stringify({
            type: 'room:join',
            token,
            code: autoJoinCode,
            gameType: 'truco',
            lang: langRef.current,
          }),
        );
      } else if (autoCreateStakeCents) {
        setSelectedStakeCents(autoCreateStakeCents);
        wsRef.current.send(
          JSON.stringify({
            type: 'room:create',
            token,
            gameType: 'truco',
            trucoMode: selectedMode,
            stakeCents: autoCreateStakeCents,
            stakeCurrency: currency === 'BRL' ? 'BRL' : 'USD',
            mode: 'online',
            lang: langRef.current,
          }),
        );
      }
      onAutoActionConsumed?.();
    };

    if (ws.readyState === WebSocket.OPEN) {
      runAction();
    } else {
      const timer = window.setTimeout(runAction, 450);
      return () => window.clearTimeout(timer);
    }
  }, [autoJoinCode, autoCreateStakeCents, token, selectedMode, onAutoActionConsumed]);

  // Helper to clone solo internal state safely
  const cloneSoloState = (prev: TrucoServerInternalState): TrucoServerInternalState => ({
    ...prev,
    hands: {
      1: [...prev.hands[1]],
      2: [...prev.hands[2]],
      3: [...prev.hands[3]],
      4: [...prev.hands[4]],
      5: [...prev.hands[5]],
      6: [...prev.hands[6]],
    },
    trickWinners: [...prev.trickWinners],
    tableCards: [...prev.tableCards],
    lastCompletedTrick: [...prev.lastCompletedTrick],
    winnerSlots: [...prev.winnerSlots],
    pendingRaise: prev.pendingRaise ? { ...prev.pendingRaise } : null,
  });

  // Solo AI Decision Loop
  useEffect(() => {
    if (!soloActive || !soloState || soloState.phase === 'finished') return;

    const myTeam = getTrucoSlotTeam(1);
    let aiActorSlot: TrucoSlot | null = null;

    if (soloState.phase === 'mao_de_10_decision') {
      if (soloState.maoDe10Team && soloState.maoDe10Team !== myTeam) {
        aiActorSlot = soloState.maoDe10Team === 2 ? 2 : 1;
      }
    } else if (soloState.phase === 'truco_response' && soloState.pendingRaise) {
      if (soloState.pendingRaise.requestedByTeam === myTeam) {
        // Opponent team (Team 2) responds
        aiActorSlot = 2;
      }
    } else if (soloState.phase === 'playing' && soloState.turn !== 1) {
      aiActorSlot = soloState.turn;
    }

    if (!aiActorSlot) return;

    const actor = aiActorSlot;
    const timer = window.setTimeout(() => {
      setSoloState((prev) => {
        if (!prev || prev.phase === 'finished') return prev;
        const copy = cloneSoloState(prev);
        const seatNames: Partial<Record<TrucoSlot, string>> = {};
        soloSeats.forEach((s) => {
          if (s.name) seatNames[s.slot] = s.name;
        });

        const decision = pickTrucoAiAction(copy, actor, true);
        if (!decision) return prev;

        if (decision.type === 'mao10') {
          const res = applyTrucoMaoDe10Decision(copy, actor, decision.action, seatNames);
          if (res.ok) {
            showBubbleForSlot({
              id: `ai_b_${Date.now()}`,
              slot: actor,
              senderName: seatNames[actor] || `Bot ${actor}`,
              kind: 'phrase',
              text: decision.action === 'play' ? 'VAMOS JOGAR! (4 pts) 🔥' : 'CORREMOS! 😅',
              ts: Date.now(),
            });
            if (soundEnabledRef.current) {
              if (res.matchFinished) playGoalSound();
              else if (decision.action === 'play') playTrucoCallSound();
              else playCardShuffleSound();
            }
            return copy;
          }
          return prev;
        }

        if (decision.type === 'respond_raise') {
          const res = applyTrucoRespondRaise(copy, actor, decision.action, seatNames);
          if (res.ok) {
            if (res.shoutText) {
              showBubbleForSlot({
                id: `ai_b_${Date.now()}`,
                slot: actor,
                senderName: seatNames[actor] || `Bot ${actor}`,
                kind: 'phrase',
                text: res.shoutText,
                ts: Date.now(),
              });
            }
            if (soundEnabledRef.current) {
              if (res.matchFinished) playGoalSound();
              else if (decision.action === 'raise' || decision.action === 'accept') playTrucoCallSound();
              else playCardShuffleSound();
            }
            return copy;
          }
          return prev;
        }

        if (decision.type === 'call_raise') {
          const res = applyTrucoCallRaise(copy, actor, seatNames);
          if (res.ok) {
            showBubbleForSlot({
              id: `ai_b_${Date.now()}`,
              slot: actor,
              senderName: seatNames[actor] || `Bot ${actor}`,
              kind: 'phrase',
              text: res.toValue === 4 ? 'TRUCOOO! 🗣️🔥' : `${res.raiseLabel || 'SEIS!'} 💥`,
              ts: Date.now(),
            });
            if (soundEnabledRef.current) playTrucoCallSound();
            return copy;
          }
          return prev;
        }

        if (decision.type === 'play_card') {
          const prevDealSeq = copy.dealSeq;
          const res = applyTrucoPlayCard(copy, actor, decision.cardId, decision.faceDown, seatNames);
          if (res.ok) {
            if (res.trickCompleted && copy.lastCompletedTrick.length > 0) {
              triggerTrickFlash(copy.lastCompletedTrick);
            }
            if (soundEnabledRef.current) {
              if (res.matchFinished) {
                playGoalSound();
              } else if (copy.dealSeq > prevDealSeq) {
                playCardSlapSound();
                window.setTimeout(() => playCardShuffleSound(), 550);
              } else if (decision.faceDown) {
                playCardHiddenSound();
              } else {
                playCardSlapSound();
              }
            }
            if (decision.faceDown && Math.random() < 0.7) {
              showBubbleForSlot({
                id: `ai_b_${Date.now()}`,
                slot: actor,
                senderName: seatNames[actor] || `Bot ${actor}`,
                kind: 'phrase',
                text: 'CARTA COBERTA 🤫',
                ts: Date.now(),
              });
            } else if (res.handCompleted && !res.matchFinished && Math.random() < 0.45) {
              showBubbleForSlot({
                id: `ai_b_${Date.now()}`,
                slot: actor,
                senderName: seatNames[actor] || `Bot ${actor}`,
                kind: 'emoji',
                text: Math.random() < 0.5 ? '🔥' : '😎',
                ts: Date.now(),
              });
            }
            return copy;
          }
        }
        return prev;
      });
    }, 850);

    return () => window.clearTimeout(timer);
  }, [soloActive, soloState, soloSeats, showBubbleForSlot, triggerTrickFlash]);

  const startSoloPractice = (mode: TrucoMode) => {
    const maxP = getTrucoMaxPlayers(mode);
    const myName = user?.name || 'Você';
    const seats: TrucoSeatPublic[] = [
      {
        slot: 1,
        userId: user?.id || 'local_me',
        name: myName,
        avatarUrl: user?.avatarUrl || null,
        badge: user?.badge || 'ouro',
        countryCode: myLiveCountryCode,
        countryFlag: myLiveFlag,
        lang,
        team: 1,
        cardCount: 3,
      },
    ];
    const seatNames: Partial<Record<TrucoSlot, string>> = { 1: myName };
    for (let s = 2; s <= maxP; s++) {
      const slot = s as TrucoSlot;
      const bot = BOT_PROFILES[(s - 2) % BOT_PROFILES.length];
      seats.push({
        slot,
        userId: `bot_${slot}`,
        name: bot.name,
        avatarUrl: null,
        badge: bot.badge,
        countryCode: bot.countryCode,
        countryFlag: bot.flag,
        lang: 'pt',
        team: getTrucoSlotTeam(slot),
        cardCount: 3,
      });
      seatNames[slot] = bot.name;
    }

    const initial = createInitialTrucoState(mode, seatNames);
    setRoom(null);
    setStatusError(null);
    setCoverCardMode(false);
    setMySlot(1);
    setSoloMode(mode);
    setSoloSeats(seats);
    setSoloState(initial);
    setSoloActive(true);
    setBubblesBySlot({});
    if (soundEnabledRef.current) {
      playCardShuffleSound();
      window.setTimeout(() => playCardDealSound(), 280);
    }
  };

  const handleCreateRoom = async () => {
    const entry = await entrarNaPartida({
      gameId: 'truco',
      gameLabel: 'Truco Mineiro',
      action: 'create',
      user,
      token,
      currency,
      exchangeRate,
      usdRates,
      stakeBrlCents: selectedStakeCents,
      debitViaSupabase: false,
      requireRules: true,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
    });
    if (!entry.ok) {
      if (entry.error) setStatusError(entry.error);
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setStatusError('Reconectando ao servidor de Truco...');
      return;
    }
    setStatusError(null);
    wsRef.current.send(
      JSON.stringify({
        type: 'room:create',
        token,
        gameType: 'truco',
        trucoMode: selectedMode,
        stakeCents: entry.chargedBrlCents,
        stakeCurrency: currency === 'BRL' ? 'BRL' : 'USD',
        mode: 'online',
        lang,
      }),
    );
  };

  const handleJoinRoom = async (codeToJoin: string) => {
    const clean = codeToJoin.trim().toUpperCase();
    if (!clean) {
      setStatusError('Informe o código da mesa de Truco.');
      return;
    }
    const matchedRoom = openRooms.find((r) => r.code.toUpperCase() === clean || r.id === clean);
    const entry = await entrarNaPartida({
      gameId: 'truco',
      gameLabel: 'Truco Mineiro',
      action: 'join',
      user,
      token,
      currency,
      exchangeRate,
      usdRates,
      stakeBrlCents: matchedRoom?.stakeCents,
      debitViaSupabase: false,
      requireRules: true,
      roomCode: clean,
      onRequireLogin,
      onRequireRules,
      onOpenWallet,
    });
    if (!entry.ok) {
      if (entry.error) setStatusError(entry.error);
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setStatusError('Reconectando ao servidor de Truco...');
      return;
    }
    setStatusError(null);
    wsRef.current.send(
      JSON.stringify({
        type: 'room:join',
        token,
        code: clean,
        gameType: 'truco',
        lang,
      }),
    );
  };

  const handleLeaveOrResign = () => {
    if (soloActive) {
      setSoloActive(false);
      setSoloState(null);
      setBubblesBySlot({});
      setCoverCardMode(false);
      return;
    }
    if (room && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      if (room.status === 'playing') {
        wsRef.current.send(JSON.stringify({ type: 'room:resign' }));
      } else {
        wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
        setRoom(null);
      }
    } else {
      setRoom(null);
    }
  };

  // Active Truco public state (either Online or Solo)
  const activeTruco: TrucoPublicState | null = useMemo(() => {
    if (soloActive && soloState) {
      const seatNames: Partial<Record<TrucoSlot, string>> = {};
      soloSeats.forEach((s) => {
        if (s.name) seatNames[s.slot] = s.name;
      });
      return buildTrucoPublicStateForSlot(soloState, soloSeats, 1, seatNames);
    }
    return room?.truco || null;
  }, [soloActive, soloState, soloSeats, room]);

  const effectiveSlot: TrucoSlot = soloActive ? 1 : mySlot;
  const myTeam = getTrucoSlotTeam(effectiveSlot);

  // Actions: Play Card, Call Raise, Respond Raise, Mão de 10 Decision, Send Bubble
  const handlePlayCard = (card: TrucoCard | null, cardIndex: number) => {
    if (!activeTruco || activeTruco.phase !== 'playing' || activeTruco.turn !== effectiveSlot) return;
    const useFaceDown = Boolean(coverCardMode && activeTruco.trickIndex >= 1 && !activeTruco.isMaoDeFerro);

    if (soloActive && soloState) {
      const copy = cloneSoloState(soloState);
      const seatNames: Partial<Record<TrucoSlot, string>> = {};
      soloSeats.forEach((s) => {
        if (s.name) seatNames[s.slot] = s.name;
      });
      const realCardId = card ? card.id : copy.hands[1][cardIndex]?.id || '';
      const prevDealSeq = copy.dealSeq;
      const res = applyTrucoPlayCard(copy, 1, realCardId, useFaceDown, seatNames);
      if (!res.ok) {
        setStatusError(res.error || 'Jogada inválida.');
        return;
      }
      setStatusError(null);
      setCoverCardMode(false);
      if (res.trickCompleted && copy.lastCompletedTrick.length > 0) {
        triggerTrickFlash(copy.lastCompletedTrick);
      }
      if (soundEnabledRef.current) {
        if (res.matchFinished) playGoalSound();
        else if (copy.dealSeq > prevDealSeq) {
          playCardSlapSound();
          window.setTimeout(() => playCardShuffleSound(), 500);
        } else if (useFaceDown) playCardHiddenSound();
        else playCardSlapSound();
      }
      if (useFaceDown) {
        showBubbleForSlot({
          id: `me_cov_${Date.now()}`,
          slot: 1,
          senderName: seatNames[1] || 'Você',
          kind: 'phrase',
          text: 'CARTA COBERTA 🤫',
          ts: Date.now(),
        });
      }
      setSoloState(copy);
      return;
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'truco:play_card',
          cardId: card ? card.id : '__blind__',
          cardIndex,
          faceDown: useFaceDown,
        }),
      );
      setCoverCardMode(false);
    }
  };

  const handleCallTruco = () => {
    if (!activeTruco) return;
    if (soloActive && soloState) {
      const copy = cloneSoloState(soloState);
      const seatNames: Partial<Record<TrucoSlot, string>> = {};
      soloSeats.forEach((s) => {
        if (s.name) seatNames[s.slot] = s.name;
      });
      const res = applyTrucoCallRaise(copy, 1, seatNames);
      if (!res.ok) {
        setStatusError(res.error || 'Não é possível pedir Truco agora.');
        return;
      }
      setStatusError(null);
      if (soundEnabledRef.current) playTrucoCallSound();
      showBubbleForSlot({
        id: `me_truco_${Date.now()}`,
        slot: 1,
        senderName: seatNames[1] || 'Você',
        kind: 'phrase',
        text: res.toValue === 4 ? 'TRUCOOO! 🗣️🔥' : `${res.raiseLabel || 'SEIS!'} 💥`,
        ts: Date.now(),
      });
      setSoloState(copy);
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'truco:call_raise' }));
    }
  };

  const handleRespondRaise = (action: 'accept' | 'run' | 'raise') => {
    if (!activeTruco) return;
    if (soloActive && soloState) {
      const copy = cloneSoloState(soloState);
      const seatNames: Partial<Record<TrucoSlot, string>> = {};
      soloSeats.forEach((s) => {
        if (s.name) seatNames[s.slot] = s.name;
      });
      const res = applyTrucoRespondRaise(copy, 1, action, seatNames);
      if (!res.ok) {
        setStatusError(res.error || 'Erro ao responder.');
        return;
      }
      setStatusError(null);
      if (res.shoutText) {
        showBubbleForSlot({
          id: `me_resp_${Date.now()}`,
          slot: 1,
          senderName: seatNames[1] || 'Você',
          kind: 'phrase',
          text: res.shoutText,
          ts: Date.now(),
        });
      }
      if (soundEnabledRef.current) {
        if (res.matchFinished) playGoalSound();
        else if (action === 'run') playCardShuffleSound();
        else playTrucoCallSound();
      }
      setSoloState(copy);
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'truco:respond_raise', action }));
    }
  };

  const handleMao10Decision = (action: 'play' | 'run') => {
    if (!activeTruco) return;
    if (soloActive && soloState) {
      const copy = cloneSoloState(soloState);
      const seatNames: Partial<Record<TrucoSlot, string>> = {};
      soloSeats.forEach((s) => {
        if (s.name) seatNames[s.slot] = s.name;
      });
      const res = applyTrucoMaoDe10Decision(copy, 1, action, seatNames);
      if (!res.ok) {
        setStatusError(res.error || 'Erro na Mão de 10.');
        return;
      }
      setStatusError(null);
      showBubbleForSlot({
        id: `me_m10_${Date.now()}`,
        slot: 1,
        senderName: seatNames[1] || 'Você',
        kind: 'phrase',
        text: action === 'play' ? 'VAMOS JOGAR! (4 pts) 🔥' : 'CORREMOS! (+2 pts)',
        ts: Date.now(),
      });
      if (soundEnabledRef.current) {
        if (res.matchFinished) playGoalSound();
        else if (action === 'play') playTrucoCallSound();
        else playCardShuffleSound();
      }
      setSoloState(copy);
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'truco:mao10_decision', action }));
    }
  };

  const sendBubble = (kind: 'emoji' | 'phrase' | 'text', rawText: string) => {
    const clean = rawText.trim().slice(0, 64);
    if (!clean) return;
    if (soloActive) {
      showBubbleForSlot({
        id: `solo_me_${Date.now()}`,
        slot: 1,
        senderName: user?.name || 'Você',
        kind,
        text: clean,
        ts: Date.now(),
      });
      if (kind === 'phrase' && clean.includes('TRUCO') && soundEnabledRef.current) {
        playWhistleSound();
      }
      if (kind === 'text') setChatDraft('');
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'truco:bubble', kind, text: clean }));
      if (kind === 'text') setChatDraft('');
    }
  };

  const copyRoomCode = () => {
    if (!room?.code) return;
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  // Compute rotated seats around the table so YOU are always at index 0 (Bottom)
  const rotatedSeats = useMemo(() => {
    if (!activeTruco) return [] as TrucoSeatPublic[];
    const maxP = activeTruco.maxPlayers;
    const mapBySlot = new Map<TrucoSlot, TrucoSeatPublic>();
    activeTruco.seats.forEach((s) => mapBySlot.set(s.slot, s));
    const ordered: TrucoSeatPublic[] = [];
    for (let offset = 0; offset < maxP; offset++) {
      const slot = ((((effectiveSlot - 1 + offset) % maxP) + 1) as TrucoSlot);
      ordered.push(
        mapBySlot.get(slot) || {
          slot,
          userId: null,
          name: `Assento ${slot}`,
          team: getTrucoSlotTeam(slot),
          cardCount: 0,
        },
      );
    }
    return ordered;
  }, [activeTruco, effectiveSlot]);

  // Derived eligibility flags
  const canCallRaiseNow = useMemo(() => {
    if (!activeTruco) return false;
    if (activeTruco.phase !== 'playing') return false;
    if (activeTruco.isMaoDe10 || activeTruco.isMaoDeFerro) return false;
    if (activeTruco.turn !== effectiveSlot) return false;
    if (activeTruco.lastRaiseTeam === myTeam) return false;
    return Boolean(getNextRaiseValue(activeTruco.stakeValue));
  }, [activeTruco, effectiveSlot, myTeam]);

  const nextRaiseValue = activeTruco ? getNextRaiseValue(activeTruco.stakeValue) : null;
  const nextRaiseLabel = nextRaiseValue ? getRaiseLabel(nextRaiseValue) : null;

  const canUseCartaCoberta = Boolean(
    activeTruco &&
      activeTruco.phase === 'playing' &&
      activeTruco.turn === effectiveSlot &&
      activeTruco.trickIndex >= 1 &&
      !activeTruco.isMaoDeFerro,
  );

  // Payout preview math for Lobby
  const lobbyMaxPlayers = getTrucoMaxPlayers(selectedMode);
  const lobbyPotCents = selectedStakeCents * lobbyMaxPlayers;
  const lobbyAdmFeeCents = Math.round(lobbyPotCents * 0.1);
  const lobbyNetPrizeCents = lobbyPotCents - lobbyAdmFeeCents;
  const lobbyWinnersCount = lobbyMaxPlayers / 2;
  const lobbyPerWinnerCents = Math.floor(lobbyNetPrizeCents / lobbyWinnersCount);

  // =========================================================================
  // VIEW 1: WAITING ROOM (Online table open, waiting for other seats to join)
  // =========================================================================
  if (room && room.status === 'waiting' && !soloActive) {
    const seats = room.truco?.seats || [];
    const maxP = room.maxPlayers || 2;
    const filledCount = seats.filter((s) => Boolean(s.userId)).length;
    const potCents = room.stakeCents * maxP;
    const netPrizeCents = potCents - Math.round(potCents * 0.1);

    return (
      <div className="mx-auto max-w-4xl px-4 py-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleLeaveOrResign}
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/10"
          >
            <ArrowLeft className="h-4 w-4" /> Sair da Mesa
          </button>
          <span className="rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
            Truco Mineiro • {getTrucoModeLabel(room.trucoMode)}
          </span>
        </div>

        <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-b from-[#0E1E16] to-[#08100C] p-6 shadow-2xl">
          <div className="flex flex-col items-center text-center">
            <span className="text-xs font-bold uppercase tracking-widest text-amber-300">
              Aguardando Jogadores ({filledCount}/{maxP})
            </span>
            <h2 className="font-display mt-1 text-3xl font-black uppercase tracking-wide text-white">
              Mesa #{room.code}
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              Compartilhe o código com amigos ou aguarde outros jogadores entrarem pelo lobby. A aposta só é debitada quando a mesa completar.
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <div className="flex items-center gap-2 rounded-xl border border-amber-400/40 bg-black/50 px-4 py-2">
                <span className="font-mono-num text-xl font-black tracking-[0.25em] text-amber-300">
                  {room.code}
                </span>
                <button
                  type="button"
                  onClick={copyRoomCode}
                  className="rounded-lg bg-amber-400/20 p-1.5 text-amber-200 hover:bg-amber-400/30"
                  title="Copiar código"
                >
                  {copiedCode ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-950/50 px-4 py-2 text-xs">
                <span className="text-slate-300">Aposta: </span>
                <strong className="font-mono-num text-white">{formatMoney(room.stakeCents)}</strong>
                <span className="mx-2 text-white/25">•</span>
                <span className="text-slate-300">Prêmio Líquido: </span>
                <strong className="font-mono-num text-emerald-300">{formatMoney(netPrizeCents)}</strong>
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: maxP }).map((_, idx) => {
              const slotNum = (idx + 1) as TrucoSlot;
              const seat = seats.find((s) => s.slot === slotNum);
              const isTeamA = getTrucoSlotTeam(slotNum) === 1;
              return (
                <div
                  key={slotNum}
                  className={`flex items-center gap-3 rounded-xl border p-3.5 ${
                    seat?.userId
                      ? isTeamA
                        ? 'border-amber-400/45 bg-amber-500/10'
                        : 'border-sky-400/45 bg-sky-500/10'
                      : 'border-dashed border-white/15 bg-black/30'
                  }`}
                >
                  {seat?.userId ? (
                    <>
                      <div className="relative">
                        <PlayerAvatar name={seat.name || `Jogador ${slotNum}`} avatarUrl={seat.avatarUrl} size="md" />
                        {seat.countryFlag && (
                          <span className="absolute -bottom-1 -right-1 text-xs">{seat.countryFlag}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-white">{seat.name}</span>
                          {seat.badge && <PlayerBadge tier={seat.badge} size="xs" />}
                        </div>
                        <span
                          className={`text-[11px] font-bold ${
                            isTeamA ? 'text-amber-300' : 'text-sky-300'
                          }`}
                        >
                          Equipe {isTeamA ? 'A' : 'B'} • Assento {slotNum}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex w-full items-center justify-between text-xs text-slate-400">
                      <span>Assento {slotNum} • Equipe {isTeamA ? 'A' : 'B'}</span>
                      <span className="animate-pulse font-semibold text-emerald-300">Livre...</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: ACTIVE TRUCO MINEIRO TABLETOP (Online or Solo vs IA)
  // =========================================================================
  if (activeTruco && (soloActive || (room && (room.status === 'playing' || room.status === 'finished')))) {
    const isFinished = activeTruco.phase === 'finished' || room?.status === 'finished';
    const displayedCenterCards =
      activeTruco.tableCards.length > 0
        ? activeTruco.tableCards
        : flashTrickCards && flashTrickCards.length > 0
          ? flashTrickCards
          : [];

    const seatBySlotMap = new Map<TrucoSlot, TrucoSeatPublic>();
    activeTruco.seats.forEach((s) => seatBySlotMap.set(s.slot, s));

    // Layout buckets around the mahogany felt table
    const mySeat = rotatedSeats[0];
    let topSeats: TrucoSeatPublic[] = [];
    let leftSeats: TrucoSeatPublic[] = [];
    let rightSeats: TrucoSeatPublic[] = [];

    if (activeTruco.maxPlayers === 2) {
      topSeats = rotatedSeats[1] ? [rotatedSeats[1]] : [];
    } else if (activeTruco.maxPlayers === 4) {
      rightSeats = rotatedSeats[1] ? [rotatedSeats[1]] : [];
      topSeats = rotatedSeats[2] ? [rotatedSeats[2]] : [];
      leftSeats = rotatedSeats[3] ? [rotatedSeats[3]] : [];
    } else if (activeTruco.maxPlayers === 6) {
      // Clockwise: 0 Bottom (me), 1 Right, 2 Top-Right, 3 Top-Center, 4 Top-Left, 5 Left
      rightSeats = rotatedSeats[1] ? [rotatedSeats[1]] : [];
      topSeats = [rotatedSeats[4], rotatedSeats[3], rotatedSeats[2]].filter(Boolean);
      leftSeats = rotatedSeats[5] ? [rotatedSeats[5]] : [];
    }

    const isMyTurnToPlay = activeTruco.phase === 'playing' && activeTruco.turn === effectiveSlot;
    const isMyTeamMao10 =
      activeTruco.phase === 'mao_de_10_decision' && activeTruco.maoDe10Team === myTeam;
    const isMyTeamRespondingRaise =
      activeTruco.phase === 'truco_response' &&
      activeTruco.pendingRaise !== null &&
      activeTruco.pendingRaise.requestedByTeam !== myTeam;
    const retrucoNextVal = activeTruco.pendingRaise
      ? getNextRaiseValue(activeTruco.pendingRaise.toValue)
      : null;

    const matchPotCents = room ? room.stakeCents * activeTruco.maxPlayers : 0;
    const matchAdmCents = Math.round(matchPotCents * 0.1);
    const matchNetCents = matchPotCents - matchAdmCents;
    const matchWinnersCount = activeTruco.maxPlayers / 2;
    const matchPerWinnerCents = Math.floor(matchNetCents / matchWinnersCount);
    const iWon = activeTruco.winnerTeam === myTeam;

    return (
      <div className="mx-auto max-w-6xl px-2 py-3 sm:px-4 sm:py-5">
        {/* Top Controls + Classic Tentos Scoreboard */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#7C4A22]/70 bg-gradient-to-r from-[#1A0F08] via-[#26160C] to-[#1A0F08] px-3 py-2.5 shadow-xl">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLeaveOrResign}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{soloActive ? 'Sair Treino' : isFinished ? 'Voltar' : 'Abandonar'}</span>
            </button>
            <button
              type="button"
              onClick={toggleSound}
              className="rounded-lg border border-white/15 bg-black/40 p-1.5 text-amber-200 hover:bg-white/10"
              title={soundEnabled ? 'Silenciar cartas' : 'Ativar som'}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-slate-500" />}
            </button>
            <span className="hidden rounded-md border border-emerald-400/30 bg-emerald-500/15 px-2 py-1 text-[11px] font-bold text-emerald-300 md:inline-block">
              {soloActive
                ? `Treino IA • ${getTrucoModeLabel(soloMode)}`
                : `Sala #${room?.code} • ${getTrucoModeLabel(activeTruco.trucoMode)}`}
            </span>
          </div>

          {/* Classic Tentos Scoreboard (Feijões / Palitos up to 12) */}
          <div className="flex flex-1 flex-wrap items-center justify-center gap-3 sm:gap-5">
            {/* Team A */}
            <div className="flex items-center gap-2.5">
              <div className="text-right">
                <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                  Equipe A {myTeam === 1 ? '(Você)' : ''}
                </div>
                <TentosBeans count={activeTruco.scoreTeam1} accent="gold" />
              </div>
              <span className="font-mono-num flex h-10 w-10 items-center justify-center rounded-xl border border-amber-400/50 bg-amber-500/20 text-2xl font-black text-amber-200 shadow-inner">
                {activeTruco.scoreTeam1}
              </span>
            </div>

            {/* Center Hand Value & 3 Tricks Pips */}
            <div className="flex flex-col items-center">
              <div
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider shadow ${
                  activeTruco.isMaoDeFerro
                    ? 'animate-pulse border-red-400 bg-red-600/30 text-red-200'
                    : activeTruco.isMaoDe10
                      ? 'border-amber-300 bg-amber-500/30 text-amber-100'
                      : activeTruco.stakeValue >= 6
                        ? 'border-orange-400 bg-orange-500/25 text-orange-200'
                        : 'border-emerald-400/40 bg-emerald-950/70 text-emerald-200'
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                {activeTruco.isMaoDeFerro
                  ? 'MÃO DE FERRO • 10×10'
                  : activeTruco.isMaoDe10
                    ? `MÃO DE 10 • VALE ${activeTruco.stakeValue}`
                    : `MÃO #${activeTruco.handNumber} • VALE ${activeTruco.stakeValue}`}
              </div>

              {/* 3 Tricks (Vazas) Pips */}
              <div className="mt-1 flex items-center gap-1.5">
                {[0, 1, 2].map((idx) => {
                  const res = activeTruco.trickWinners[idx];
                  const cls =
                    res === 1
                      ? 'border-amber-300 bg-amber-400 text-black'
                      : res === 2
                        ? 'border-sky-300 bg-sky-400 text-black'
                        : res === 'tie'
                          ? 'border-slate-300 bg-slate-300 text-black'
                          : idx === activeTruco.trickIndex
                            ? 'border-emerald-300 bg-emerald-500/25 text-emerald-200'
                            : 'border-white/15 bg-black/40 text-slate-500';
                  return (
                    <span
                      key={idx}
                      className={`flex h-5 w-7 items-center justify-center rounded text-[10px] font-black border ${cls}`}
                      title={`Vaza ${idx + 1}`}
                    >
                      {res === 1 ? 'A' : res === 2 ? 'B' : res === 'tie' ? '=' : `${idx + 1}ª`}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Team B */}
            <div className="flex items-center gap-2.5">
              <span className="font-mono-num flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/50 bg-sky-500/20 text-2xl font-black text-sky-200 shadow-inner">
                {activeTruco.scoreTeam2}
              </span>
              <div className="text-left">
                <div className="text-[10px] font-black uppercase tracking-wider text-sky-300">
                  Equipe B {myTeam === 2 ? '(Você)' : ''}
                </div>
                <TentosBeans count={activeTruco.scoreTeam2} accent="sky" />
              </div>
            </div>
          </div>

          {!soloActive && room && (
            <div className="hidden items-center gap-2 rounded-lg border border-amber-400/25 bg-black/40 px-2.5 py-1 text-xs sm:flex">
              <Trophy className="h-3.5 w-3.5 text-amber-300" />
              <span className="font-mono-num font-bold text-emerald-300">
                {formatMoney(matchNetCents)}
              </span>
            </div>
          )}
        </div>

        {statusError && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-950/70 px-3.5 py-2 text-xs font-semibold text-red-200">
            <span className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
              {statusError}
            </span>
            <button
              type="button"
              onClick={() => setStatusError(null)}
              className="text-red-300 hover:text-white"
            >
              ✕
            </button>
          </div>
        )}

        {/* REALISTIC WOOD-BORDERED EMERALD FELT CARD TABLE */}
        <div className="relative overflow-visible rounded-[28px] border-[8px] border-[#5D3316] bg-gradient-to-b from-[#0E5634] via-[#0B4328] to-[#072E1B] p-3 shadow-[0_24px_60px_rgba(0,0,0,0.8),inset_0_0_50px_rgba(0,0,0,0.55)] ring-1 ring-[#A86B3B]/60 sm:p-5">
          {/* Inner brass table inlay border */}
          <div className="pointer-events-none absolute inset-2 rounded-[18px] border border-[#F5D08A]/20" />

          {/* Subtle felt watermark */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.06] select-none">
            <div className="text-center">
              <div className="font-display text-5xl font-black uppercase tracking-[0.22em] text-amber-100 sm:text-7xl">
                TRUCO MINEIRO
              </div>
              <div className="mt-1 text-sm font-bold tracking-[0.35em] text-amber-100">
                4♣ ZAP • 7♥ COPAS • A♠ ESPADILHA • 7♦ OUROS
              </div>
            </div>
          </div>

          {/* TOP OPPONENTS / PARTNERS ROW */}
          <div className="relative z-20 flex flex-wrap items-center justify-center gap-3 pt-5 sm:gap-6">
            {topSeats.map((seat) => (
              <SeatPlate
                key={seat.slot}
                seat={seat}
                isMe={false}
                isActiveTurn={activeTruco.phase === 'playing' && activeTruco.turn === seat.slot}
                isDealer={activeTruco.dealerSlot === seat.slot}
                secondsLeft={!soloActive ? room?.decisionSecondsLeft : undefined}
                bubble={bubblesBySlot[seat.slot]}
                compact={activeTruco.maxPlayers === 6}
              />
            ))}
          </div>

          {/* MIDDLE ROW: LEFT SEAT + CENTER FELT TRICK ZONE + RIGHT SEAT */}
          <div className="relative z-10 my-4 grid grid-cols-1 items-center gap-3 sm:my-6 md:grid-cols-[180px_1fr_180px]">
            {/* Left Seat */}
            <div className="flex justify-center md:justify-start">
              {leftSeats.map((seat) => (
                <SeatPlate
                  key={seat.slot}
                  seat={seat}
                  isMe={false}
                  isActiveTurn={activeTruco.phase === 'playing' && activeTruco.turn === seat.slot}
                  isDealer={activeTruco.dealerSlot === seat.slot}
                  secondsLeft={!soloActive ? room?.decisionSecondsLeft : undefined}
                  bubble={bubblesBySlot[seat.slot]}
                  compact
                />
              ))}
            </div>

            {/* CENTER TRICK CARDS PLAYED ON THE FELT */}
            <div className="flex min-h-[168px] flex-col items-center justify-center rounded-2xl border border-emerald-300/15 bg-black/15 px-3 py-4 backdrop-blur-[1px]">
              {displayedCenterCards.length === 0 ? (
                <div className="text-center">
                  <div className="mx-auto mb-1.5 flex items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-widest text-emerald-200/75">
                    <span>4♣ Zap</span>
                    <span>•</span>
                    <span>7♥ Copas</span>
                    <span>•</span>
                    <span>A♠ Espadilha</span>
                    <span>•</span>
                    <span>7♦ Ouros</span>
                  </div>
                  <p className="text-xs font-medium text-emerald-100/70">
                    {isMyTurnToPlay
                      ? 'Sua vez! Escolha uma carta abaixo para bater na mesa.'
                      : 'Aguardando carta na mesa...'}
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-4">
                  {displayedCenterCards.map((pc, idx) => {
                    const seatInfo = seatBySlotMap.get(pc.slot);
                    return (
                      <div
                        key={`${pc.slot}_${pc.card?.id || 'down'}_${idx}`}
                        className="flex flex-col items-center gap-1"
                      >
                        <PlayingCard
                          card={pc.card}
                          faceDown={pc.faceDown}
                          size="md"
                          animateClass="animate-truco-slap"
                        />
                        <span
                          className={`max-w-[84px] truncate rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            pc.team === 1
                              ? 'bg-amber-500/25 text-amber-200'
                              : 'bg-sky-500/25 text-sky-200'
                          }`}
                        >
                          {pc.slot === effectiveSlot ? 'Você' : seatInfo?.name || `J${pc.slot}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Live Action Ticker */}
              {activeTruco.lastAction && (
                <div className="mt-3 max-w-lg rounded-lg border border-white/10 bg-black/45 px-3 py-1 text-center text-xs font-semibold text-amber-100">
                  {activeTruco.lastAction}
                </div>
              )}
            </div>

            {/* Right Seat */}
            <div className="flex justify-center md:justify-end">
              {rightSeats.map((seat) => (
                <SeatPlate
                  key={seat.slot}
                  seat={seat}
                  isMe={false}
                  isActiveTurn={activeTruco.phase === 'playing' && activeTruco.turn === seat.slot}
                  isDealer={activeTruco.dealerSlot === seat.slot}
                  secondsLeft={!soloActive ? room?.decisionSecondsLeft : undefined}
                  bubble={bubblesBySlot[seat.slot]}
                  compact
                />
              ))}
            </div>
          </div>

          {/* CONTEXTUAL DECISION BANNERS (Mão de 10 / Truco Response / Mão de Ferro) */}
          {activeTruco.phase === 'mao_de_10_decision' && (
            <div className="relative z-20 mx-auto mb-4 max-w-2xl rounded-2xl border-2 border-amber-400/80 bg-[#1B1307]/95 p-4 text-center shadow-2xl">
              <div className="text-xs font-black uppercase tracking-widest text-amber-300">
                ⚡ Mão de 10 Oficial (Truco Mineiro)
              </div>
              {isMyTeamMao10 ? (
                <>
                  <p className="mt-1 text-sm font-bold text-white">
                    Sua equipe chegou a 10 pontos! Deseja jogar valendo 4 pontos ou correr (dando 2 pts ao adversário)?
                  </p>
                  {activeTruco.partnerHands && activeTruco.partnerHands.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-4 rounded-xl border border-amber-400/25 bg-black/40 p-2.5">
                      {activeTruco.partnerHands.map((ph) => (
                        <div key={ph.slot} className="flex flex-col items-center gap-1.5">
                          <span className="text-[11px] font-bold text-amber-200">
                            Cartas de {ph.name}:
                          </span>
                          <div className="flex items-center gap-1.5">
                            {ph.cards.map((c) => (
                              <PlayingCard key={c.id} card={c} size="sm" />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-3.5 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleMao10Decision('play')}
                      className="rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 px-5 py-2.5 text-sm font-black uppercase tracking-wide text-black shadow-lg hover:brightness-110"
                    >
                      Jogar (Vale 4 Pontos)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMao10Decision('run')}
                      className="rounded-xl border border-red-400/60 bg-red-600/25 px-5 py-2.5 text-sm font-black uppercase tracking-wide text-red-200 hover:bg-red-600/40"
                    >
                      Correr (Dar 2 Pontos)
                    </button>
                  </div>
                </>
              ) : (
                <p className="mt-1 text-sm text-amber-100/90">
                  A equipe adversária está com 10 pontos e decidindo se joga valendo 4 ou corre...
                </p>
              )}
            </div>
          )}

          {activeTruco.phase === 'truco_response' && activeTruco.pendingRaise && (
            <div className="relative z-20 mx-auto mb-4 max-w-2xl rounded-2xl border-2 border-orange-400 bg-gradient-to-b from-[#2B1206]/95 to-[#180804]/95 p-4 text-center shadow-[0_0_32px_rgba(249,115,22,0.45)]">
              <div className="flex items-center justify-center gap-2 text-lg font-black uppercase tracking-wide text-orange-300">
                <Flame className="h-5 w-5 animate-bounce text-orange-400" />
                {activeTruco.pendingRaise.requestedByName} gritou {activeTruco.pendingRaise.label}
              </div>
              <p className="mt-0.5 text-xs font-semibold text-orange-100/85">
                Aposta sobe de {activeTruco.pendingRaise.fromValue} para{' '}
                <strong className="text-amber-300">{activeTruco.pendingRaise.toValue} pontos</strong>!
              </p>

              {isMyTeamRespondingRaise ? (
                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleRespondRaise('accept')}
                    className="rounded-xl bg-gradient-to-r from-emerald-400 to-emerald-500 px-5 py-2.5 text-sm font-black uppercase text-black shadow-lg hover:brightness-110"
                  >
                    Aceitar ({activeTruco.pendingRaise.toValue} pts)
                  </button>
                  {retrucoNextVal && (
                    <button
                      type="button"
                      onClick={() => handleRespondRaise('raise')}
                      className="rounded-xl bg-gradient-to-r from-amber-400 via-orange-500 to-red-500 px-5 py-2.5 text-sm font-black uppercase text-white shadow-lg hover:brightness-110"
                    >
                      Retrucar: {getRaiseLabel(retrucoNextVal)} ({retrucoNextVal})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRespondRaise('run')}
                    className="rounded-xl border border-red-400/60 bg-red-600/25 px-5 py-2.5 text-sm font-black uppercase text-red-200 hover:bg-red-600/40"
                  >
                    Correr (-{activeTruco.pendingRaise.fromValue} pts)
                  </button>
                </div>
              ) : (
                <p className="mt-2 animate-pulse text-xs font-bold text-amber-200">
                  Aguardando resposta da equipe adversária...
                </p>
              )}
            </div>
          )}

          {activeTruco.isMaoDeFerro && activeTruco.phase === 'playing' && (
            <div className="relative z-20 mx-auto mb-3 max-w-xl rounded-xl border border-red-400/60 bg-red-950/80 px-3.5 py-2 text-center text-xs font-bold text-red-100">
              🔥 MÃO DE FERRO (10 × 10)! Suas cartas ficam no escuro até serem batidas na mesa!
            </div>
          )}

          {/* BOTTOM PLAYER AREA (YOU: Seat Plate + Cards + TRUCO & CARTA COBERTA buttons) */}
          <div className="relative z-20 flex flex-col items-center gap-3 pt-2">
            {/* Your Hand of 3 Cards */}
            <div
              key={`hand_deal_${activeTruco.dealSeq}`}
              className="flex items-end justify-center gap-2.5 sm:gap-4"
            >
              {activeTruco.myHand.map((card, idx) => (
                <PlayingCard
                  key={card ? card.id : `blind_${idx}_${activeTruco.dealSeq}`}
                  card={card}
                  faceDown={!card}
                  size="lg"
                  interactive={isMyTurnToPlay && !isFinished}
                  stealthMode={coverCardMode && canUseCartaCoberta}
                  animateClass="animate-truco-deal"
                  onClick={() => handlePlayCard(card, idx)}
                />
              ))}
            </div>

            {/* Action Buttons Row + Your Seat Plate */}
            <div className="flex w-full flex-wrap items-center justify-center gap-3 pt-1 sm:justify-between">
              {mySeat && (
                <SeatPlate
                  seat={mySeat}
                  isMe
                  isActiveTurn={isMyTurnToPlay}
                  isDealer={activeTruco.dealerSlot === mySeat.slot}
                  secondsLeft={!soloActive ? room?.decisionSecondsLeft : undefined}
                  bubble={bubblesBySlot[mySeat.slot]}
                />
              )}

              <div className="flex flex-wrap items-center justify-center gap-2">
                {/* Pedir TRUCO / SEIS / NOVE / DOZE */}
                <button
                  type="button"
                  disabled={!canCallRaiseNow}
                  onClick={handleCallTruco}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-black uppercase tracking-wide shadow-lg transition-all ${
                    canCallRaiseNow
                      ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-red-600 text-white hover:scale-[1.03] hover:brightness-110 active:scale-95'
                      : 'cursor-not-allowed border border-white/10 bg-black/35 text-slate-500'
                  }`}
                >
                  <Flame className="h-4 w-4" />
                  {nextRaiseLabel && nextRaiseValue
                    ? `Pedir ${nextRaiseLabel.replace('!', '')} (${nextRaiseValue})`
                    : 'Máximo (12)'}
                </button>

                {/* Carta Coberta (Hidden Card Bluff on 2nd or 3rd trick) */}
                <button
                  type="button"
                  disabled={!canUseCartaCoberta}
                  onClick={() => setCoverCardMode((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-extrabold uppercase tracking-wide transition-all ${
                    !canUseCartaCoberta
                      ? 'cursor-not-allowed border-white/10 bg-black/30 text-slate-500'
                      : coverCardMode
                        ? 'border-amber-300 bg-amber-400 text-black shadow-[0_0_18px_rgba(251,191,36,0.45)]'
                        : 'border-amber-400/45 bg-black/50 text-amber-200 hover:bg-amber-500/20'
                  }`}
                  title="Disponível na 2ª ou 3ª vaza para blefar jogando a carta virada para baixo"
                >
                  <EyeOff className="h-4 w-4" />
                  {coverCardMode ? 'Carta Coberta ATIVA 🤫' : 'Carta Coberta 🤫'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* REAL-TIME HEAD BUBBLE QUICK REACTIONS & MINI-CHAT BAR */}
        <div className="mt-3 rounded-2xl border border-white/10 bg-[#0B120F]/95 p-3 shadow-xl">
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_PHRASES.map((phrase) => (
              <button
                key={phrase}
                type="button"
                onClick={() => sendBubble('phrase', phrase)}
                className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25 active:scale-95"
              >
                {phrase}
              </button>
            ))}
            <div className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
            <div className="flex items-center gap-1">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => sendBubble('emoji', emoji)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-base transition hover:scale-110 hover:bg-white/15 active:scale-95"
                  title={`Reagir ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          <form
            className="mt-2.5 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              sendBubble('text', chatDraft);
            }}
          >
            <input
              type="text"
              maxLength={64}
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              placeholder="Digite uma mensagem curta para aparecer no balão em cima da sua cabeça..."
              className="flex-1 rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white placeholder-slate-400 outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-black text-black hover:bg-emerald-400"
            >
              <Send className="h-3.5 w-3.5" /> Enviar
            </button>
          </form>
        </div>

        {/* MATCH-END CELEBRATION MODAL (12 TENTOS) */}
        {isFinished && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border border-amber-400/50 bg-gradient-to-b from-[#132219] to-[#09100C] p-6 text-center shadow-2xl">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/60 bg-amber-400/20 text-amber-300">
                {iWon ? <Crown className="h-8 w-8" /> : <Trophy className="h-8 w-8 text-slate-300" />}
              </div>
              <h3 className="font-display mt-3 text-3xl font-black uppercase text-white">
                {iWon ? 'Vitória no Truco!' : 'Fim de Partida'}
              </h3>
              <p className="mt-1 text-xs font-medium text-slate-300">
                {activeTruco.winReason || room?.winReason || 'Partida finalizada em 12 tentos.'}
              </p>

              <div className="mt-4 flex items-center justify-center gap-6 rounded-xl border border-white/10 bg-black/45 py-3">
                <div>
                  <div className="text-[10px] font-bold uppercase text-amber-300">Equipe A</div>
                  <div className="font-mono-num text-3xl font-black text-white">
                    {activeTruco.scoreTeam1}
                  </div>
                </div>
                <span className="text-lg font-black text-slate-500">×</span>
                <div>
                  <div className="text-[10px] font-bold uppercase text-sky-300">Equipe B</div>
                  <div className="font-mono-num text-3xl font-black text-white">
                    {activeTruco.scoreTeam2}
                  </div>
                </div>
              </div>

              {!soloActive && room && (
                <div className="mt-4 space-y-1.5 rounded-xl border border-emerald-400/25 bg-emerald-950/30 p-3 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>{t('stake.potBreakdown', { entry: formatMoney(room.stakeCents) })}</span>
                    <strong className="font-mono-num text-white">{formatMoney(room.stakeCents)}</strong>
                  </div>
                  <div className="flex justify-between border-t border-white/10 pt-1.5 text-emerald-300">
                    <span>{t('stake.winnerPrize')}</span>
                    <strong className="font-mono-num">{formatMoney(matchNetCents)}</strong>
                  </div>
                  {matchWinnersCount > 1 && (
                    <div className="flex justify-between text-[11px] text-emerald-200/90">
                      <span>×{matchWinnersCount}</span>
                      <strong className="font-mono-num">{formatMoney(matchPerWinnerCents)}</strong>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {soloActive && (
                  <button
                    type="button"
                    onClick={() => startSoloPractice(soloMode)}
                    className="rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-black uppercase text-black hover:bg-emerald-400"
                  >
                    {t('game.playAgain')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSoloActive(false);
                    setSoloState(null);
                    setRoom(null);
                    setBubblesBySlot({});
                  }}
                  className="rounded-xl border border-white/20 bg-white/10 px-5 py-2.5 text-xs font-bold uppercase text-white hover:bg-white/20"
                >
                  {t('game.backToLobby')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: TRUCO MINEIRO LOBBY (Create Table, Join by Code, Open Tables, Solo IA)
  // =========================================================================
  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/10"
        >
          <ArrowLeft className="h-4 w-4" /> {t('game.backToGames')}
        </button>

        <div className="flex items-center gap-2">
          <span className="rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200">
            Manilhas Fixas: 4♣ Zap &gt; 7♥ Copas &gt; A♠ Espadilha &gt; 7♦ Ouros
          </span>
          <button
            type="button"
            onClick={toggleSound}
            className="rounded-xl border border-white/15 bg-white/5 p-2 text-amber-200 hover:bg-white/10"
            title={soundEnabled ? 'Som ativado' : 'Som silenciado'}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-slate-500" />}
          </button>
        </div>
      </div>

      {statusError && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-950/70 px-4 py-2.5 text-xs font-semibold text-red-200">
          <span className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-red-400" />
            {statusError}
          </span>
          <div className="flex items-center gap-2">
            {statusError.toLowerCase().includes('saldo') && (
              <button
                type="button"
                onClick={onOpenWallet}
                className="rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-black text-black hover:bg-emerald-400"
              >
                Recarregar Carteira
              </button>
            )}
            <button type="button" onClick={() => setStatusError(null)} className="text-red-300 hover:text-white">
              ✕
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_0.95fr]">
        {/* LEFT COLUMN: CREATE TABLE + STAKE + FORMAT */}
        <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-b from-[#0C1D14] to-[#08100C] p-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-400">
                Truco Mineiro Oficial • 12 Tentos
              </span>
              <h1 className="font-display mt-0.5 text-3xl font-black uppercase tracking-wide text-white">
                {t('games.truco.title').replace(/^\d+\.\s*/, '')}
              </h1>
            </div>
            <div className="flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-1.5 text-xs font-bold text-amber-200">
              <span>{myLiveFlag}</span>
              <span>Mão de 10 &amp; Ferro</span>
            </div>
          </div>

          {/* Format Selector: 1x1, 2x2, 3x3 */}
          <div className="mt-5">
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-300">
              Formato da Mesa
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: '1v1', title: '1x1', sub: '2 Jogadores', desc: 'Prêmio 100% seu' },
                  { id: '2v2', title: 'Duplas 2x2', sub: '4 Jogadores', desc: 'Divide 50/50' },
                  { id: '3v3', title: 'Trios 3x3', sub: '6 Jogadores', desc: 'Divide em 3' },
                ] as Array<{ id: TrucoMode; title: string; sub: string; desc: string }>
              ).map((item) => {
                const active = selectedMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedMode(item.id)}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      active
                        ? 'border-emerald-400 bg-emerald-500/20 shadow-[0_0_20px_rgba(16,185,129,0.22)]'
                        : 'border-white/10 bg-black/35 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-lg font-black uppercase text-white">
                        {item.title}
                      </span>
                      <Users className={`h-4 w-4 ${active ? 'text-emerald-300' : 'text-slate-500'}`} />
                    </div>
                    <div className="text-[11px] font-bold text-emerald-300">{item.sub}</div>
                    <div className="mt-0.5 text-[10px] text-slate-400">{item.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stake Selector */}
          <div className="mt-5">
            <StakeSelector
              user={user}
              selectedStakeCents={selectedStakeCents}
              onSelectStake={setSelectedStakeCents}
              onRequireLogin={onRequireLogin}
              onOpenWallet={onOpenWallet}
            />
          </div>

          {/* Entry & Final Winner Prize Preview */}
          <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-black/45 p-3 text-center">
            <div>
              <div className="text-[10px] font-semibold uppercase text-slate-400">
                {t('stake.potBreakdown', { entry: `${lobbyMaxPlayers}×` })}
              </div>
              <div className="font-mono-num mt-0.5 text-sm font-black text-white">
                {formatMoney(selectedStakeCents)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase text-emerald-300">
                {t('stake.winnerPrize')}
              </div>
              <div className="font-mono-num mt-0.5 text-sm font-black text-emerald-300">
                {formatMoney(lobbyNetPrizeCents)}
              </div>
              {lobbyWinnersCount > 1 && (
                <div className="font-mono-num text-[10px] text-emerald-200/80">
                  {formatMoney(lobbyPerWinnerCents)} ×{lobbyWinnersCount}
                </div>
              )}
            </div>
          </div>

          {/* Primary Actions */}
          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={handleCreateRoom}
              className="flex-1 rounded-xl bg-gradient-to-r from-emerald-400 to-emerald-600 px-5 py-3 text-sm font-black uppercase tracking-wide text-black shadow-lg transition hover:brightness-110 active:scale-[0.99]"
            >
              {t('game.createTableTitle', { game: t('games.truco.short') })} ({getTrucoModeLabel(selectedMode)})
            </button>
            <button
              type="button"
              onClick={() => startSoloPractice(selectedMode)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-amber-400/45 bg-amber-500/15 px-5 py-3 text-sm font-black uppercase tracking-wide text-amber-200 transition hover:bg-amber-500/25"
            >
              <Sparkles className="h-4 w-4" /> AI ({getTrucoModeLabel(selectedMode)})
            </button>
          </div>
        </div>

        {/* RIGHT COLUMN: JOIN BY CODE + OPEN TRUCO TABLES + RULES SUMMARY */}
        <div className="flex flex-col gap-4">
          {/* Join by Code */}
          <div className="rounded-2xl border border-white/10 bg-[#0B120F] p-5">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-300">
              {t('game.joinWithCode')}
            </h2>
            <div className="mt-2.5 flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder={t('game.enterCodePlaceholder')}
                className="font-mono-num flex-1 rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-sm font-bold uppercase tracking-widest text-white placeholder-slate-500 outline-none focus:border-emerald-400"
              />
              <button
                type="button"
                onClick={() => handleJoinRoom(joinCode)}
                className="rounded-xl bg-white px-5 py-2.5 text-xs font-black uppercase text-black hover:bg-emerald-300"
              >
                {t('rooms.enter')}
              </button>
            </div>
          </div>

          {/* Open Truco Rooms */}
          <div className="flex-1 rounded-2xl border border-white/10 bg-[#0B120F] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-300">
                {t('rooms.waitingTables', { count: openRooms.length })}
              </h2>
              <span className="text-[11px] font-semibold text-emerald-400">{t('rooms.live')}</span>
            </div>

            {openRooms.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-white/10 bg-black/30 p-5 text-center text-xs text-slate-400">
                {t('rooms.emptyTitle')}
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                {openRooms.map((r) => {
                  const maxP = r.maxPlayers || 2;
                  const curP = r.currentPlayers || 1;
                  const netP = r.stakeCents * maxP - Math.round(r.stakeCents * maxP * 0.1);
                  return (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/45 p-3 hover:border-emerald-400/40"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num rounded bg-amber-500/20 px-1.5 py-0.5 text-xs font-black text-amber-300">
                            #{r.code}
                          </span>
                          <span className="truncate text-xs font-bold text-white">{r.hostName}</span>
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-300">
                            {getTrucoModeLabel(r.trucoMode)} • {curP}/{maxP}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          Aposta: <strong className="font-mono-num text-white">{formatMoney(r.stakeCents)}</strong> • Prêmio:{' '}
                          <strong className="font-mono-num text-emerald-300">{formatMoney(netP)}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleJoinRoom(r.code)}
                        className="shrink-0 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-black uppercase text-black hover:bg-emerald-400"
                      >
                        Sentar
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick Mineiro Rules Box */}
            <div className="mt-4 rounded-xl border border-amber-400/20 bg-amber-500/5 p-3 text-[11px] leading-relaxed text-slate-300">
              <strong className="text-amber-300">Regras Oficiais (Truco Mineiro):</strong> Mão vale{' '}
              <strong>2 pts</strong> e sobe para <strong>TRUCO (4) → SEIS (6) → NOVE (9) → DOZE (12)</strong>. Na{' '}
              <strong>Mão de 10</strong>, a equipe vê as cartas da parceria e decide jogar (4 pts) ou correr (+2 pts adversário). Em{' '}
              <strong>10×10 (Mão de Ferro)</strong>, todos jogam no escuro. <strong>Carta Coberta</strong> liberada na 2ª e 3ª vaza!
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
