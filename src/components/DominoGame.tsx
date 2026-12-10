import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Dices,
  Flag,
  Layers,
  Send,
  ShieldAlert,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  playDominoClackSound,
  playDominoDrawSound,
  playGoalSound,
  playWhistleSound,
} from '../lib/audio';
import { useCurrency } from '../lib/currency';
import { entrarNaPartida } from '../lib/matchEntry';
import {
  type DominoBoardTile,
  type DominoBubbleMessage,
  type DominoEnd,
  type DominoMode,
  type DominoPublicState,
  type DominoSeatPublic,
  type DominoServerInternalState,
  type DominoSlot,
  type DominoTile,
  applyDominoDraw,
  applyDominoMove,
  createInitialDominoState,
  getDominoMaxPlayers,
  getSlotTeam,
  getTilePlayableEnds,
  hasAnyPlayableTile,
  pickDominoAiMove,
  sumHandPoints,
} from '../lib/dominoEngine';
import { LANGUAGE_OPTIONS, useI18n } from '../lib/i18n';
import type { GameRoomState, RoomSummary, User, UserBanInfo } from '../types';
import { PlayerAvatar, PlayerBadge } from './PlayerBadge';
import { StakeSelector } from './StakeSelector';

interface DominoGameProps {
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

const QUICK_EMOJIS = ['😂', '🔥', '👏', '😱', '😎', '😤'] as const;
const QUICK_PHRASES = [
  'Bateu!',
  'Passa a vez!',
  'Boa jogada!',
  'Trancou!',
  'Segura essa!',
] as const;

const BOT_PROFILES: Array<{
  name: string;
  flag: string;
  countryCode: string;
  badge: 'ouro' | 'prata' | 'bronze';
}> = [
  { name: 'Mateo Silva', flag: '🇪🇸', countryCode: 'ES', badge: 'prata' },
  { name: 'Lucas Costa', flag: '🇧🇷', countryCode: 'BR', badge: 'ouro' },
  { name: 'Chloe Martin', flag: '🇫🇷', countryCode: 'FR', badge: 'bronze' },
];

const PIP_COORDS: Record<number, Array<[number, number]>> = {
  0: [],
  1: [[50, 50]],
  2: [
    [26, 26],
    [74, 74],
  ],
  3: [
    [26, 26],
    [50, 50],
    [74, 74],
  ],
  4: [
    [26, 26],
    [74, 26],
    [26, 74],
    [74, 74],
  ],
  5: [
    [26, 26],
    [74, 26],
    [50, 50],
    [26, 74],
    [74, 74],
  ],
  6: [
    [26, 22],
    [74, 22],
    [26, 50],
    [74, 50],
    [26, 78],
    [74, 78],
  ],
};

function PipHalf({ value, compact }: { value: number; compact?: boolean }) {
  const coords = PIP_COORDS[value] || [];
  const r = compact ? 10.5 : 10;
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full select-none" aria-hidden="true">
      {coords.map(([cx, cy], idx) => (
        <g key={idx}>
          <circle cx={cx} cy={cy + 2} r={r} fill="rgba(255,255,255,0.65)" />
          <circle cx={cx} cy={cy} r={r} fill="#141418" />
        </g>
      ))}
    </svg>
  );
}

interface DominoPieceProps {
  a: number;
  b: number;
  orientation?: 'vertical' | 'horizontal';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  highlighted?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  openingBadge?: boolean;
  onClick?: () => void;
}

const DominoPiece: React.FC<DominoPieceProps> = ({
  a,
  b,
  orientation = 'vertical',
  size = 'md',
  highlighted = false,
  selected = false,
  dimmed = false,
  openingBadge = false,
  onClick,
}) => {
  const isHoriz = orientation === 'horizontal';
  const dimCls =
    size === 'xs'
      ? isHoriz
        ? 'h-6 w-11'
        : 'h-11 w-6'
      : size === 'sm'
        ? isHoriz
          ? 'h-8 w-16'
          : 'h-16 w-8'
        : size === 'lg'
          ? isHoriz
            ? 'h-12 w-24'
            : 'h-[78px] w-[42px] sm:h-[88px] sm:w-[46px]'
          : isHoriz
            ? 'h-10 w-[76px]'
            : 'h-[72px] w-10';

  const baseCls = [
    'relative shrink-0 rounded-lg border bg-gradient-to-b from-[#FFFDF8] via-[#FAF3E4] to-[#EDE1C8] shadow-[0_4px_10px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.9)] transition-all duration-150',
    dimCls,
    isHoriz ? 'flex flex-row items-center' : 'flex flex-col items-center',
    selected
      ? 'border-[#FACC15] ring-2 ring-[#FACC15] -translate-y-2.5 shadow-[0_10px_22px_rgba(250,204,21,0.45)]'
      : highlighted
        ? 'border-[#FACC15]/85 hover:-translate-y-1.5 hover:border-[#FACC15] cursor-pointer shadow-[0_6px_14px_rgba(250,204,21,0.28)]'
        : 'border-[#C8B899]',
    dimmed ? 'opacity-45 grayscale-[30%]' : '',
  ].join(' ');

  const content = (
    <>
      <div className={isHoriz ? 'h-full w-1/2 p-0.5' : 'h-1/2 w-full p-0.5'}>
        <PipHalf value={a} compact={size === 'xs' || size === 'sm'} />
      </div>
      <div
        className={
          isHoriz
            ? 'h-[76%] w-[1.5px] shrink-0 bg-gradient-to-b from-transparent via-[#7A6343] to-transparent'
            : 'h-[1.5px] w-[76%] shrink-0 bg-gradient-to-r from-transparent via-[#7A6343] to-transparent'
        }
      />
      <div className={isHoriz ? 'h-full w-1/2 p-0.5' : 'h-1/2 w-full p-0.5'}>
        <PipHalf value={b} compact={size === 'xs' || size === 'sm'} />
      </div>
      {/* Brass center spinner pin */}
      <span
        className="pointer-events-none absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-br from-amber-300 to-amber-700 shadow-sm"
        aria-hidden="true"
      />
      {openingBadge && (
        <span className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-[#FACC15] px-1 py-0.5 text-[8px] font-black tracking-wide text-black uppercase shadow">
          Saída
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={baseCls}
        aria-label={`Pedra ${a} e ${b}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={baseCls} aria-label={`Pedra ${a} e ${b}`}>
      {content}
    </div>
  );
};

interface PlayerSeatCardProps {
  seat: DominoSeatPublic;
  isMe: boolean;
  isActiveTurn: boolean;
  isWinner: boolean;
  turnSeconds?: number;
  bubble?: DominoBubbleMessage | null;
  compact?: boolean;
  liveMyFlag?: string;
}

const PlayerSeatCard: React.FC<PlayerSeatCardProps> = ({
  seat,
  isMe,
  isActiveTurn,
  isWinner,
  turnSeconds,
  bubble,
  compact = false,
  liveMyFlag,
}) => {
  const occupied = Boolean(seat.userId && seat.name);
  const displayFlag = isMe && liveMyFlag ? liveMyFlag : seat.countryFlag || '🇧🇷';
  const teamLabel = seat.team === 1 ? 'Dupla A' : seat.team === 2 ? 'Dupla B' : null;

  return (
    <div className="relative flex flex-col items-center">
      {/* Floating Speech / Reaction Bubble DIRECTLY ABOVE PLAYER'S HEAD */}
      {bubble && (
        <div
          key={bubble.id}
          className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 animate-[dominoBubblePop_220ms_ease-out]"
        >
          <div
            className={`relative rounded-2xl border px-3 py-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.55)] ${
              bubble.kind === 'emoji'
                ? 'border-[#FACC15] bg-zinc-950/95 text-center'
                : 'max-w-[185px] border-[#FACC15]/80 bg-white text-zinc-950 sm:max-w-[220px]'
            }`}
          >
            {bubble.kind === 'emoji' ? (
              <span className="inline-block animate-bounce text-3xl leading-none">
                {bubble.text}
              </span>
            ) : (
              <p className="break-words text-center text-xs leading-snug font-extrabold text-zinc-950">
                {bubble.text}
              </p>
            )}
            {/* Speech bubble downward tail */}
            <span
              className={`absolute top-full left-1/2 -mt-[5px] h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-r border-b ${
                bubble.kind === 'emoji'
                  ? 'border-[#FACC15] bg-zinc-950'
                  : 'border-[#FACC15]/80 bg-white'
              }`}
              aria-hidden="true"
            />
          </div>
        </div>
      )}

      {/* Player Avatar + Country Flag + Info Card */}
      <div
        className={`relative flex items-center gap-2 rounded-xl border px-2.5 py-1.5 backdrop-blur-md transition-all ${
          compact ? 'max-w-[148px] sm:max-w-[175px]' : 'max-w-[230px]'
        } ${
          isWinner
            ? 'border-[#FACC15] bg-[#FACC15]/20 shadow-[0_0_24px_rgba(250,204,21,0.45)]'
            : isActiveTurn
              ? 'border-[#FACC15] bg-black/75 shadow-[0_0_20px_rgba(250,204,21,0.35)]'
              : 'border-white/15 bg-black/55'
        }`}
      >
        {occupied ? (
          <>
            <div className="relative shrink-0">
              <PlayerAvatar
                name={seat.name || 'Jogador'}
                avatarUrl={seat.avatarUrl}
                badge={seat.badge}
                size={compact ? 'sm' : 'md'}
                seed={seat.userId || seat.name || String(seat.slot)}
              />
              {/* Country Flag Badge pinned to avatar corner (synced with top globe) */}
              <span
                title={`País / Idioma: ${seat.countryCode || 'BR'}`}
                className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full border border-zinc-900 bg-zinc-950 text-[12px] leading-none shadow"
              >
                {displayFlag}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="truncate text-xs font-extrabold text-white">
                  {seat.name}
                  {isMe ? ' (Você)' : ''}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                <PlayerBadge tier={seat.badge} size="xs" />
                {teamLabel && (
                  <span
                    className={`rounded px-1 py-0.5 text-[9px] font-black uppercase ${
                      seat.team === 1
                        ? 'bg-[#FACC15]/20 text-[#FACC15]'
                        : 'bg-sky-400/20 text-sky-300'
                    }`}
                  >
                    {teamLabel}
                  </span>
                )}
                <span className="font-mono-num inline-flex items-center gap-0.5 rounded bg-emerald-950/90 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 border border-emerald-500/30">
                  <Layers className="h-2.5 w-2.5" />
                  {seat.tileCount}
                </span>
              </div>
              {seat.passedLastTurn && !isActiveTurn && (
                <div className="mt-0.5 text-[9px] font-bold text-amber-300">Passou a vez</div>
              )}
            </div>
            {isActiveTurn && typeof turnSeconds === 'number' && (
              <div
                className={`font-mono-num flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${
                  turnSeconds <= 6
                    ? 'animate-pulse bg-red-600 text-white'
                    : 'bg-[#FACC15] text-black'
                }`}
              >
                {turnSeconds}s
              </div>
            )}
          </>
        ) : (
          <div className="flex items-center gap-2 px-1 py-0.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full border border-dashed border-white/25 bg-white/5 text-white/40">
              <Users className="h-3.5 w-3.5" />
            </div>
            <div className="text-[11px] font-semibold text-white/55">
              Aguardando...
              {teamLabel && <div className="text-[9px] text-white/40">{teamLabel}</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const DominoGame: React.FC<DominoGameProps> = ({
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
  const { lang, currentOption, t } = useI18n();

  const [selectedMode, setSelectedMode] = useState<DominoMode>('1v1');
  const [selectedStakeCents, setSelectedStakeCents] = useState<number>(200);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [openRooms, setOpenRooms] = useState<RoomSummary[]>([]);
  const [room, setRoom] = useState<GameRoomState | null>(null);
  const [mySlot, setMySlot] = useState<DominoSlot | null>(null);
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [bubblesBySlot, setBubblesBySlot] = useState<Partial<Record<DominoSlot, DominoBubbleMessage>>>({});
  const [bubbleInput, setBubbleInput] = useState('');

  // Solo practice mode state (offline vs AI bots so users can test 1v1 / 4P / 2x2 immediately)
  const [soloActive, setSoloActive] = useState(false);
  const [soloState, setSoloState] = useState<DominoServerInternalState | null>(null);
  const [soloSeats, setSoloSeats] = useState<DominoSeatPublic[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const bubbleTimersRef = useRef<Partial<Record<DominoSlot, number>>>({});
  const autoActionHandledRef = useRef<string | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const langRef = useRef(lang);
  langRef.current = lang;

  const myLiveFlag = useMemo(() => {
    const opt = LANGUAGE_OPTIONS.find((o) => o.code === lang) || currentOption;
    return opt?.flag || '🇧🇷';
  }, [lang, currentOption]);

  const showBubbleForSlot = useCallback((bubble: DominoBubbleMessage) => {
    setBubblesBySlot((prev) => ({ ...prev, [bubble.slot]: bubble }));
    const existing = bubbleTimersRef.current[bubble.slot];
    if (existing) window.clearTimeout(existing);
    bubbleTimersRef.current[bubble.slot] = window.setTimeout(() => {
      setBubblesBySlot((prev) => {
        if (prev[bubble.slot]?.id !== bubble.id) return prev;
        const next = { ...prev };
        delete next[bubble.slot];
        return next;
      });
    }, 4200);
  }, []);

  // Connect WebSocket for live Dominó rooms & open room listing
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      if (token) {
        ws.send(JSON.stringify({ type: 'auth:identify', token }));
      }
      ws.send(JSON.stringify({ type: 'room:list' }));
    };

    ws.onmessage = (event) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(event.data as string) as Record<string, unknown>;
      } catch {
        return;
      }

      if (data.type === 'room:list' && Array.isArray(data.rooms)) {
        const list = (data.rooms as RoomSummary[]).filter((r) => r.gameType === 'domino');
        setOpenRooms(list);
      } else if (data.type === 'room:joined') {
        const nextRoom = data.room as GameRoomState;
        const slot = Number(data.slot) as DominoSlot;
        setSoloActive(false);
        setRoom(nextRoom);
        setMySlot(slot);
        setSelectedTileId(null);
        setStatusError(null);
        if (typeof data.userBalanceCents === 'number') {
          onBalanceChanged(data.userBalanceCents);
        }
        // Immediately sync globe language flag to server
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'domino:lang', lang: langRef.current }));
        }
      } else if (data.type === 'match:started') {
        setRoom(data.room as GameRoomState);
        setSelectedTileId(null);
        setStatusError(null);
        if (soundEnabledRef.current) playWhistleSound();
        onRefreshUser();
      } else if (data.type === 'match:state') {
        const nextRoom = data.room as GameRoomState;
        setRoom((prev) => {
          if (
            soundEnabledRef.current &&
            prev?.domino &&
            nextRoom.domino &&
            nextRoom.domino.board.length > prev.domino.board.length
          ) {
            playDominoClackSound();
          } else if (
            soundEnabledRef.current &&
            prev?.domino &&
            nextRoom.domino &&
            nextRoom.domino.boneyardCount < prev.domino.boneyardCount
          ) {
            playDominoDrawSound();
          }
          return nextRoom;
        });
        setSelectedTileId(null);
      } else if (data.type === 'match:timer') {
        setRoom(data.room as GameRoomState);
      } else if (data.type === 'match:ended') {
        setRoom(data.room as GameRoomState);
        setSelectedTileId(null);
        if (soundEnabledRef.current) playGoalSound();
        onRefreshUser();
      } else if (data.type === 'domino:bubble' && data.bubble) {
        showBubbleForSlot(data.bubble as DominoBubbleMessage);
      } else if (data.type === 'wallet:credited' && typeof data.balanceCents === 'number') {
        onBalanceChanged(data.balanceCents);
      } else if (data.type === 'room:error' || data.type === 'room:chat_blocked') {
        const errText = typeof data.error === 'string' ? data.error : 'Erro na sala de Dominó.';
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
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'room:leave' }));
      }
      ws.close();
      wsRef.current = null;
    };
  }, [token, onBalanceChanged, onRefreshUser, onRequireRules, onBanned, showBubbleForSlot]);

  // Whenever the user changes language in the top globe while in a Domino room, update live!
  useEffect(() => {
    if (room && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'domino:lang', lang }));
    }
    if (soloActive) {
      setSoloSeats((prev) =>
        prev.map((s) => (s.slot === 1 ? { ...s, countryFlag: myLiveFlag, lang } : s)),
      );
    }
  }, [lang, myLiveFlag, room?.id, soloActive]);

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
            gameType: 'domino',
            lang: langRef.current,
          }),
        );
      } else if (autoCreateStakeCents) {
        setSelectedStakeCents(autoCreateStakeCents);
        wsRef.current.send(
          JSON.stringify({
            type: 'room:create',
            token,
            gameType: 'domino',
            dominoMode: selectedMode,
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

  // Solo Practice AI Loop
  useEffect(() => {
    if (!soloActive || !soloState || soloState.winType !== null) return;
    if (soloState.turn === 1) return;

    const currentTurn = soloState.turn;
    const timer = window.setTimeout(() => {
      setSoloState((prev) => {
        if (!prev || prev.winType !== null || prev.turn !== currentTurn) return prev;
        const copy: DominoServerInternalState = {
          ...prev,
          hands: {
            1: [...prev.hands[1]],
            2: [...prev.hands[2]],
            3: [...prev.hands[3]],
            4: [...prev.hands[4]],
          },
          boneyard: [...prev.boneyard],
          board: [...prev.board],
          passedSlots: { ...prev.passedSlots },
          winnerSlots: [...prev.winnerSlots],
        };
        const seatNames: Partial<Record<DominoSlot, string>> = {};
        soloSeats.forEach((s) => {
          if (s.name) seatNames[s.slot] = s.name;
        });

        const choice = pickDominoAiMove(copy, currentTurn);
        if (choice?.action === 'play') {
          const res = applyDominoMove(copy, currentTurn, choice.tileId, choice.end, seatNames);
          if (res.ok) {
            if (soundEnabledRef.current) {
              if (res.finished) playGoalSound();
              else playDominoClackSound();
            }
            // Occasional lively AI reaction bubble
            if (res.finished) {
              showBubbleForSlot({
                id: `bot_bub_${Date.now()}`,
                slot: currentTurn,
                senderName: seatNames[currentTurn] || `Bot ${currentTurn}`,
                kind: 'phrase',
                text: copy.winType === 'bateu' ? 'Bateu! 🔥' : 'Trancou!',
                ts: Date.now(),
              });
            } else if (Math.random() < 0.28) {
              const botReactions: Array<{ kind: 'emoji' | 'phrase'; text: string }> = [
                { kind: 'emoji', text: '😎' },
                { kind: 'emoji', text: '🔥' },
                { kind: 'phrase', text: 'Segura essa!' },
                { kind: 'phrase', text: 'Boa jogada!' },
              ];
              const pick = botReactions[Math.floor(Math.random() * botReactions.length)];
              showBubbleForSlot({
                id: `bot_bub_${Date.now()}`,
                slot: currentTurn,
                senderName: seatNames[currentTurn] || `Bot ${currentTurn}`,
                kind: pick.kind,
                text: pick.text,
                ts: Date.now(),
              });
            }
          }
        } else {
          const res = applyDominoDraw(copy, currentTurn, seatNames);
          if (res.ok && soundEnabledRef.current) {
            if (res.finished) playGoalSound();
            else playDominoDrawSound();
          }
        }
        return copy;
      });
    }, 950);

    return () => window.clearTimeout(timer);
  }, [soloActive, soloState, soloSeats, showBubbleForSlot]);

  const handleCreateRoom = async () => {
    setStatusError(null);
    const entry = await entrarNaPartida({
      gameId: 'domino',
      gameLabel: 'Dominó Online',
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
      setStatusError('Conexão em tempo real reconectando... tente novamente.');
      return;
    }
    wsRef.current.send(
      JSON.stringify({
        type: 'room:create',
        token,
        gameType: 'domino',
        dominoMode: selectedMode,
        stakeCents: entry.chargedBrlCents,
        stakeCurrency: currency === 'BRL' ? 'BRL' : 'USD',
        mode: 'online',
        lang,
      }),
    );
  };

  const handleJoinRoom = async (code: string) => {
    setStatusError(null);
    const clean = code.trim();
    if (!clean) {
      setStatusError('Digite o código de 4 dígitos da mesa.');
      return;
    }
    const matchedRoom = openRooms.find((r) => r.code === clean || r.id === clean);
    const entry = await entrarNaPartida({
      gameId: 'domino',
      gameLabel: 'Dominó Online',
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
      setStatusError('Conexão em tempo real reconectando... tente novamente.');
      return;
    }
    wsRef.current.send(
      JSON.stringify({
        type: 'room:join',
        token,
        code: clean,
        gameType: 'domino',
        lang,
      }),
    );
  };

  const startSoloPractice = (mode: DominoMode) => {
    setStatusError(null);
    const maxPlayers = getDominoMaxPlayers(mode);
    const playerName = user?.name || 'Você';
    const seatNames: Partial<Record<DominoSlot, string>> = { 1: playerName };
    const seats: DominoSeatPublic[] = [
      {
        slot: 1,
        userId: user?.id || 'local_player',
        name: playerName,
        avatarUrl: user?.avatarUrl || null,
        badge: user?.badge || 'bronze',
        countryCode: user?.countryCode || 'BR',
        countryFlag: myLiveFlag,
        lang,
        team: getSlotTeam(mode, 1),
        tileCount: 7,
      },
    ];
    for (let s = 2; s <= maxPlayers; s++) {
      const slot = s as DominoSlot;
      const bot = BOT_PROFILES[(s - 2) % BOT_PROFILES.length];
      seatNames[slot] = bot.name;
      seats.push({
        slot,
        userId: `bot_${slot}`,
        name: bot.name,
        avatarUrl: null,
        badge: bot.badge,
        countryCode: bot.countryCode,
        countryFlag: bot.flag,
        lang: bot.countryCode.toLowerCase(),
        team: getSlotTeam(mode, slot),
        tileCount: 7,
      });
    }
    const init = createInitialDominoState(mode, seatNames);
    setSoloSeats(seats);
    setSoloState(init);
    setSoloActive(true);
    setRoom(null);
    setMySlot(1);
    setSelectedTileId(null);
    setBubblesBySlot({});
    if (soundEnabled) playWhistleSound();
  };

  const handleLeaveArena = () => {
    if (soloActive) {
      setSoloActive(false);
      setSoloState(null);
      setMySlot(null);
      setSelectedTileId(null);
      setBubblesBySlot({});
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
    }
    setRoom(null);
    setMySlot(null);
    setSelectedTileId(null);
    setBubblesBySlot({});
  };

  const handleResign = () => {
    if (soloActive) {
      handleLeaveArena();
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'room:resign' }));
    }
  };

  // Build unified active DominoPublicState whether Online or Solo Practice
  const activeDomino: DominoPublicState | null = useMemo(() => {
    if (room?.domino) return room.domino;
    if (soloActive && soloState) {
      const finished = soloState.winType !== null;
      return {
        dominoMode: soloState.dominoMode,
        maxPlayers: soloState.maxPlayers,
        seats: soloSeats.map((s) => {
          const hand = soloState.hands[s.slot] || [];
          return {
            ...s,
            tileCount: hand.length,
            passedLastTurn: Boolean(soloState.passedSlots[s.slot]),
            ...(finished ? { revealedHand: hand, handPoints: sumHandPoints(hand) } : {}),
          };
        }),
        board: soloState.board,
        leftEnd: soloState.leftEnd,
        rightEnd: soloState.rightEnd,
        boneyardCount: soloState.boneyard.length,
        turn: soloState.turn,
        openingTileId: soloState.openingTileId,
        myHand: soloState.hands[1] || [],
        lastAction: soloState.lastAction,
        consecutivePasses: soloState.consecutivePasses,
        winnerSlots: soloState.winnerSlots,
        winnerTeam: soloState.winnerTeam,
        winType: soloState.winType,
        winReason: soloState.winReason,
      };
    }
    return null;
  }, [room, soloActive, soloState, soloSeats]);

  const activeStatus: 'waiting' | 'playing' | 'finished' = soloActive
    ? soloState?.winType
      ? 'finished'
      : 'playing'
    : room?.status || 'waiting';

  const isMyTurn = Boolean(
    activeDomino && activeStatus === 'playing' && mySlot && activeDomino.turn === mySlot,
  );

  const selectedTileObj = useMemo(() => {
    if (!activeDomino || !selectedTileId) return null;
    return activeDomino.myHand.find((t) => t.id === selectedTileId) || null;
  }, [activeDomino, selectedTileId]);

  const selectedTileEnds: DominoEnd[] = useMemo(() => {
    if (!activeDomino || !selectedTileObj || !isMyTurn) return [];
    return getTilePlayableEnds(
      selectedTileObj,
      activeDomino.leftEnd,
      activeDomino.rightEnd,
      activeDomino.openingTileId,
      activeDomino.board.length === 0,
    );
  }, [activeDomino, selectedTileObj, isMyTurn]);

  const canPlayAnyInHand = useMemo(() => {
    if (!activeDomino || !isMyTurn) return false;
    return hasAnyPlayableTile(
      activeDomino.myHand,
      activeDomino.leftEnd,
      activeDomino.rightEnd,
      activeDomino.openingTileId,
      activeDomino.board.length === 0,
    );
  }, [activeDomino, isMyTurn]);

  const playTile = useCallback(
    (tileId: string, end: DominoEnd) => {
      if (!isMyTurn) return;
      setStatusError(null);
      if (soloActive && soloState) {
        const copy: DominoServerInternalState = {
          ...soloState,
          hands: {
            1: [...soloState.hands[1]],
            2: [...soloState.hands[2]],
            3: [...soloState.hands[3]],
            4: [...soloState.hands[4]],
          },
          boneyard: [...soloState.boneyard],
          board: [...soloState.board],
          passedSlots: { ...soloState.passedSlots },
          winnerSlots: [...soloState.winnerSlots],
        };
        const seatNames: Partial<Record<DominoSlot, string>> = {};
        soloSeats.forEach((s) => {
          if (s.name) seatNames[s.slot] = s.name;
        });
        const res = applyDominoMove(copy, 1, tileId, end, seatNames);
        if (!res.ok) {
          setStatusError(res.error || 'Jogada inválida.');
          return;
        }
        if (soundEnabled) {
          if (res.finished) playGoalSound();
          else playDominoClackSound();
        }
        setSoloState(copy);
        setSelectedTileId(null);
        return;
      }

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'domino:play', tileId, end }));
        setSelectedTileId(null);
      }
    },
    [isMyTurn, soloActive, soloState, soloSeats, soundEnabled],
  );

  const handleTileTap = (tile: DominoTile) => {
    if (!isMyTurn || !activeDomino) return;
    const ends = getTilePlayableEnds(
      tile,
      activeDomino.leftEnd,
      activeDomino.rightEnd,
      activeDomino.openingTileId,
      activeDomino.board.length === 0,
    );
    if (ends.length === 0) return;
    if (ends.length === 1 || activeDomino.board.length === 0) {
      playTile(tile.id, ends[0]);
      return;
    }
    // Fits BOTH left & right ends: toggle selection so player chooses Left or Right
    setSelectedTileId((prev) => (prev === tile.id ? null : tile.id));
  };

  const handleDrawFromBoneyard = () => {
    if (!isMyTurn || canPlayAnyInHand) return;
    setStatusError(null);
    if (soloActive && soloState) {
      const copy: DominoServerInternalState = {
        ...soloState,
        hands: {
          1: [...soloState.hands[1]],
          2: [...soloState.hands[2]],
          3: [...soloState.hands[3]],
          4: [...soloState.hands[4]],
        },
        boneyard: [...soloState.boneyard],
        board: [...soloState.board],
        passedSlots: { ...soloState.passedSlots },
        winnerSlots: [...soloState.winnerSlots],
      };
      const seatNames: Partial<Record<DominoSlot, string>> = {};
      soloSeats.forEach((s) => {
        if (s.name) seatNames[s.slot] = s.name;
      });
      const res = applyDominoDraw(copy, 1, seatNames);
      if (!res.ok) {
        setStatusError(res.error || 'Não foi possível comprar.');
        return;
      }
      if (soundEnabled) {
        if (res.finished) playGoalSound();
        else playDominoDrawSound();
      }
      setSoloState(copy);
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'domino:draw' }));
    }
  };

  const sendHeadBubble = (kind: 'emoji' | 'phrase' | 'text', text: string) => {
    const clean = text.trim().slice(0, 64);
    if (!clean || !mySlot) return;
    setStatusError(null);
    if (soloActive) {
      showBubbleForSlot({
        id: `local_bub_${Date.now()}`,
        slot: mySlot,
        senderName: user?.name || 'Você',
        kind,
        text: clean,
        ts: Date.now(),
      });
      if (kind === 'text') setBubbleInput('');
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'domino:bubble', kind, text: clean }));
      if (kind === 'text') setBubbleInput('');
    }
  };

  const copyRoomCode = () => {
    if (!room?.code) return;
    void navigator.clipboard?.writeText(room.code);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  // Rotate table seats around `mySlot` so YOU are always at Bottom
  const positionedSeats = useMemo(() => {
    if (!activeDomino || !mySlot) {
      return { bottom: null, top: null, left: null, right: null };
    }
    const maxP = activeDomino.maxPlayers;
    const findSeat = (slot: DominoSlot) =>
      activeDomino.seats.find((s) => s.slot === slot) || null;

    if (maxP === 2) {
      const oppSlot: DominoSlot = mySlot === 1 ? 2 : 1;
      return {
        bottom: findSeat(mySlot),
        top: findSeat(oppSlot),
        left: null,
        right: null,
      };
    }
    const rightSlot = (((mySlot % 4) + 1) as DominoSlot);
    const topSlot = ((((mySlot + 1) % 4) + 1) as DominoSlot);
    const leftSlot = ((((mySlot + 2) % 4) + 1) as DominoSlot);
    return {
      bottom: findSeat(mySlot),
      right: findSeat(rightSlot),
      top: findSeat(topSlot),
      left: findSeat(leftSlot),
    };
  }, [activeDomino, mySlot]);

  // ---------------------------------------------------------------------------
  // VIEW 1: ACTIVE TABLETOP ARENA (WAITING / PLAYING / FINISHED)
  // ---------------------------------------------------------------------------
  if (activeDomino && mySlot) {
    const modeLabel =
      activeDomino.dominoMode === '2v2'
        ? 'Duplas 2x2'
        : activeDomino.dominoMode === '4p_free'
          ? '4 Jogadores'
          : '1x1 Clássico';
    const stakeCents = soloActive ? 0 : room?.stakeCents || 0;
    const totalPotCents = stakeCents * activeDomino.maxPlayers;
    const admFeeCents = Math.round(totalPotCents * 0.1);
    const netPrizeCents = Math.max(0, totalPotCents - admFeeCents);
    const seatedCount = activeDomino.seats.filter((s) => Boolean(s.userId)).length;
    const isMyWin = activeDomino.winnerSlots.includes(mySlot);

    return (
      <section className="mx-auto w-full max-w-6xl px-2 py-3 sm:px-4 sm:py-5">
        <style>{`
          @keyframes dominoBubblePop {
            0% { opacity: 0; transform: translate(-50%, 8px) scale(0.84); }
            100% { opacity: 1; transform: translate(-50%, 0) scale(1); }
          }
        `}</style>

        {/* Compact Top Bar */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-[#0D0D10] px-3 py-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLeaveArena}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-bold text-zinc-200 hover:border-zinc-500 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Sair</span>
            </button>
            <div className="flex items-center gap-1.5">
              <span className="font-display text-sm font-black tracking-wide text-[#FACC15] uppercase sm:text-base">
                Dominó
              </span>
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300 border border-emerald-500/30">
                {modeLabel}
              </span>
              {soloActive && (
                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-extrabold text-amber-300">
                  Treino IA
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!soloActive && room && (
              <>
                <button
                  type="button"
                  onClick={copyRoomCode}
                  className="font-mono-num inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs font-bold text-white hover:border-[#FACC15]"
                >
                  <span>Sala #{room.code}</span>
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-zinc-400" />
                  )}
                </button>
                <div className="font-mono-num rounded-lg border border-[#FACC15]/30 bg-[#FACC15]/10 px-2.5 py-1 text-xs font-extrabold text-[#FACC15]">
                  Prêmio: {formatMoney(netPrizeCents)}
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-[#FACC15] hover:text-[#FACC15]"
              aria-label={soundEnabled ? 'Silenciar som' : 'Ativar som'}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            {activeStatus === 'playing' && !soloActive && (
              <button
                type="button"
                onClick={handleResign}
                className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs font-bold text-red-300 hover:bg-red-500/20"
              >
                <Flag className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Desistir</span>
              </button>
            )}
          </div>
        </div>

        {statusError && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-950/60 px-3 py-2 text-xs font-semibold text-red-200">
            <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
            <span>{statusError}</span>
          </div>
        )}

        {/* MAHOGANY & EMERALD FELT DOMINO TABLETOP */}
        <div className="relative overflow-visible rounded-2xl border-[6px] border-[#422316] bg-[radial-gradient(ellipse_at_center,_#166341_0%,_#0d422a_60%,_#08291a_100%)] p-3 shadow-[0_24px_60px_rgba(0,0,0,0.65),inset_0_0_45px_rgba(0,0,0,0.45)] sm:p-5">
          {/* Subtle Brass Rail Accent Line */}
          <div
            className="pointer-events-none absolute inset-1.5 rounded-xl border border-[#D4AF37]/25"
            aria-hidden="true"
          />

          {/* TOP PLAYER SEAT (Opponent in 1v1, Teammate/Across in 4P) */}
          <div className="relative z-20 flex justify-center pt-6 pb-2">
            {positionedSeats.top && (
              <PlayerSeatCard
                seat={positionedSeats.top}
                isMe={false}
                isActiveTurn={
                  activeStatus === 'playing' && activeDomino.turn === positionedSeats.top.slot
                }
                isWinner={activeDomino.winnerSlots.includes(positionedSeats.top.slot)}
                turnSeconds={!soloActive ? room?.decisionSecondsLeft : undefined}
                bubble={bubblesBySlot[positionedSeats.top.slot]}
              />
            )}
          </div>

          {/* MIDDLE ROW: LEFT SEAT + FELT DOMINO CHAIN BOARD + RIGHT SEAT */}
          <div className="relative z-10 my-2 flex flex-col items-center gap-3 md:flex-row md:items-center md:justify-between">
            {/* Left Seat (4P only) */}
            {positionedSeats.left && (
              <div className="flex justify-center pt-5 md:w-[170px] md:shrink-0 md:pt-8">
                <PlayerSeatCard
                  seat={positionedSeats.left}
                  isMe={false}
                  isActiveTurn={
                    activeStatus === 'playing' && activeDomino.turn === positionedSeats.left.slot
                  }
                  isWinner={activeDomino.winnerSlots.includes(positionedSeats.left.slot)}
                  turnSeconds={!soloActive ? room?.decisionSecondsLeft : undefined}
                  bubble={bubblesBySlot[positionedSeats.left.slot]}
                  compact
                />
              </div>
            )}

            {/* CENTER FELT PLAY AREA */}
            <div className="relative flex min-h-[210px] w-full flex-1 flex-col items-center justify-center rounded-xl border border-emerald-400/15 bg-black/15 px-3 py-4 sm:min-h-[250px] sm:px-5">
              {/* Open Ends HUD + Last Action Ticker */}
              <div className="mb-3 flex w-full flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  {activeDomino.leftEnd !== null && activeDomino.rightEnd !== null ? (
                    <>
                      <span className="font-mono-num rounded-md border border-emerald-300/30 bg-black/45 px-2 py-0.5 font-extrabold text-emerald-100">
                        Esq: <span className="text-[#FACC15]">{activeDomino.leftEnd}</span>
                      </span>
                      <span className="font-mono-num rounded-md border border-emerald-300/30 bg-black/45 px-2 py-0.5 font-extrabold text-emerald-100">
                        Dir: <span className="text-[#FACC15]">{activeDomino.rightEnd}</span>
                      </span>
                    </>
                  ) : (
                    <span className="rounded-md bg-black/40 px-2 py-0.5 font-bold text-emerald-200/80">
                      Saída pela maior bucha
                    </span>
                  )}
                </div>

                {/* Boneyard (Monte) Widget — active in 1v1 mode */}
                {activeDomino.dominoMode === '1v1' && activeStatus === 'playing' && (
                  <button
                    type="button"
                    disabled={!isMyTurn || canPlayAnyInHand || activeDomino.boneyardCount === 0}
                    onClick={handleDrawFromBoneyard}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-extrabold transition-all ${
                      isMyTurn && !canPlayAnyInHand && activeDomino.boneyardCount > 0
                        ? 'animate-pulse border-[#FACC15] bg-[#FACC15] text-black shadow-[0_0_20px_rgba(250,204,21,0.55)] cursor-pointer'
                        : 'border-white/15 bg-black/45 text-emerald-100/80 cursor-default'
                    }`}
                  >
                    <Dices className="h-3.5 w-3.5" />
                    <span>
                      {isMyTurn && !canPlayAnyInHand && activeDomino.boneyardCount > 0
                        ? `Comprar do Monte (${activeDomino.boneyardCount})`
                        : `Monte: ${activeDomino.boneyardCount}`}
                    </span>
                  </button>
                )}
              </div>

              {/* WAITING FOR PLAYERS STATE */}
              {activeStatus === 'waiting' && (
                <div className="my-4 flex flex-col items-center text-center">
                  <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-[#FACC15]/40 bg-[#FACC15]/15 px-3.5 py-1 text-xs font-extrabold text-[#FACC15]">
                    <Users className="h-3.5 w-3.5" />
                    <span>
                      Mesa Aberta: {seatedCount}/{activeDomino.maxPlayers} jogadores
                    </span>
                  </div>
                  <p className="text-sm font-bold text-white">
                    Aguardando os demais jogadores sentarem na mesa...
                  </p>
                  {room?.code && (
                    <p className="mt-1 text-xs text-emerald-100/75">
                      Compartilhe o código{' '}
                      <span className="font-mono-num font-black text-[#FACC15]">#{room.code}</span>{' '}
                      para iniciar automaticamente.
                    </p>
                  )}
                </div>
              )}

              {/* DOMINO CHAIN BOARD */}
              {activeStatus !== 'waiting' && (
                <div className="flex w-full items-center justify-center gap-2 overflow-x-auto py-3">
                  {/* Left Drop Indicator when selected tile fits Left */}
                  {selectedTileObj && selectedTileEnds.includes('left') && (
                    <button
                      type="button"
                      onClick={() => playTile(selectedTileObj.id, 'left')}
                      className="flex h-12 shrink-0 items-center justify-center rounded-lg border-2 border-dashed border-[#FACC15] bg-[#FACC15]/20 px-2.5 text-[11px] font-black text-[#FACC15] shadow-[0_0_18px_rgba(250,204,21,0.45)] hover:bg-[#FACC15]/35"
                    >
                      + Esq ({activeDomino.leftEnd})
                    </button>
                  )}

                  {activeDomino.board.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-emerald-200/25 bg-black/20 px-5 py-4 text-center">
                      <p className="text-xs font-bold text-emerald-100">
                        {isMyTurn
                          ? 'Sua saída! Toque na maior bucha destacada na sua mão.'
                          : 'Aguardando o jogador com a maior bucha abrir a mesa...'}
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-center gap-1.5 px-1">
                      {activeDomino.board.map((bt: DominoBoardTile, idx: number) => (
                        <DominoPiece
                          key={`${bt.id}_${idx}`}
                          a={bt.left}
                          b={bt.right}
                          orientation={bt.isDouble ? 'vertical' : 'horizontal'}
                          size={activeDomino.board.length > 14 ? 'sm' : 'md'}
                        />
                      ))}
                    </div>
                  )}

                  {/* Right Drop Indicator when selected tile fits Right */}
                  {selectedTileObj && selectedTileEnds.includes('right') && (
                    <button
                      type="button"
                      onClick={() => playTile(selectedTileObj.id, 'right')}
                      className="flex h-12 shrink-0 items-center justify-center rounded-lg border-2 border-dashed border-[#FACC15] bg-[#FACC15]/20 px-2.5 text-[11px] font-black text-[#FACC15] shadow-[0_0_18px_rgba(250,204,21,0.45)] hover:bg-[#FACC15]/35"
                    >
                      + Dir ({activeDomino.rightEnd})
                    </button>
                  )}
                </div>
              )}

              {/* Live Table Action Status Line */}
              {activeDomino.lastAction && (
                <div className="mt-2 rounded-lg bg-black/40 px-3 py-1 text-center text-[11px] font-semibold text-emerald-100/90">
                  {activeDomino.lastAction}
                </div>
              )}
            </div>

            {/* Right Seat (4P only) */}
            {positionedSeats.right && (
              <div className="flex justify-center pt-5 md:w-[170px] md:shrink-0 md:pt-8">
                <PlayerSeatCard
                  seat={positionedSeats.right}
                  isMe={false}
                  isActiveTurn={
                    activeStatus === 'playing' && activeDomino.turn === positionedSeats.right.slot
                  }
                  isWinner={activeDomino.winnerSlots.includes(positionedSeats.right.slot)}
                  turnSeconds={!soloActive ? room?.decisionSecondsLeft : undefined}
                  bubble={bubblesBySlot[positionedSeats.right.slot]}
                  compact
                />
              </div>
            )}
          </div>

          {/* BOTTOM PLAYER SEAT (YOU) + HEAD BUBBLE ABOVE YOUR AVATAR */}
          <div className="relative z-20 flex justify-center pt-7 pb-2">
            {positionedSeats.bottom && (
              <PlayerSeatCard
                seat={positionedSeats.bottom}
                isMe
                liveMyFlag={myLiveFlag}
                isActiveTurn={isMyTurn}
                isWinner={activeDomino.winnerSlots.includes(mySlot)}
                turnSeconds={!soloActive ? room?.decisionSecondsLeft : undefined}
                bubble={bubblesBySlot[mySlot]}
              />
            )}
          </div>

          {/* MATCH FINISHED OVERLAY (Reveals all hands, pip counts & payout breakdown) */}
          {activeStatus === 'finished' && (
            <div className="mt-3 rounded-2xl border-2 border-[#FACC15] bg-zinc-950/95 p-4 text-center shadow-2xl sm:p-5">
              <div className="mx-auto mb-2 inline-flex items-center gap-2 rounded-full bg-[#FACC15]/20 px-4 py-1 text-xs font-black tracking-wider text-[#FACC15] uppercase">
                <Trophy className="h-4 w-4" />
                <span>
                  {activeDomino.winType === 'bateu'
                    ? 'Bateu!'
                    : activeDomino.winType === 'trancado'
                      ? 'Jogo Trancado!'
                      : activeDomino.winType === 'draw'
                        ? 'Empate!'
                        : 'Partida Encerrada'}
                </span>
              </div>

              <h3 className="font-display text-xl font-black text-white sm:text-2xl">
                {activeDomino.winType === 'draw'
                  ? 'Empate — Apostas Devolvidas'
                  : isMyWin
                    ? 'Você Venceu a Mesa!'
                    : 'Fim de Partida'}
              </h3>
              {activeDomino.winReason && (
                <p className="mt-1 text-xs font-semibold text-zinc-300 sm:text-sm">
                  {activeDomino.winReason}
                </p>
              )}

              {/* Match Payout Summary (Online matches) */}
              {!soloActive && totalPotCents > 0 && (
                <div className="mx-auto mt-3 grid max-w-md grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-zinc-900/90 p-3 text-xs">
                  <div>
                    <div className="text-[10px] font-bold text-zinc-400 uppercase">
                      {t('stake.potBreakdown', { entry: formatMoney(stakeCents) })}
                    </div>
                    <div className="font-mono-num mt-0.5 font-black text-white">
                      {formatMoney(stakeCents)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-zinc-400 uppercase">
                      {t('stake.winnerPrize')}
                    </div>
                    <div className="font-mono-num mt-0.5 font-black text-emerald-400">
                      {activeDomino.winType === 'draw'
                        ? formatMoney(stakeCents)
                        : formatMoney(netPrizeCents)}
                    </div>
                  </div>
                </div>
              )}

              {/* Revealed Hands & Pip Totals for Transparency */}
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {activeDomino.seats.map((s) => {
                  const won = activeDomino.winnerSlots.includes(s.slot);
                  return (
                    <div
                      key={s.slot}
                      className={`flex flex-col gap-1.5 rounded-xl border p-2.5 text-left ${
                        won
                          ? 'border-[#FACC15]/70 bg-[#FACC15]/10'
                          : 'border-zinc-800 bg-zinc-900/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 font-extrabold text-white">
                          <span>{s.slot === mySlot ? myLiveFlag : s.countryFlag || '🇧🇷'}</span>
                          <span>{s.name || `Jogador ${s.slot}`}</span>
                          {won && <Crown className="h-3.5 w-3.5 text-[#FACC15]" />}
                        </span>
                        <span className="font-mono-num font-black text-[#FACC15]">
                          {s.handPoints ?? 0} pts
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {s.revealedHand && s.revealedHand.length > 0 ? (
                          s.revealedHand.map((t) => (
                            <DominoPiece
                              key={t.id}
                              a={t.a}
                              b={t.b}
                              orientation="horizontal"
                              size="xs"
                            />
                          ))
                        ) : (
                          <span className="text-[11px] font-bold text-emerald-400">
                            0 pedras (Bateu!)
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {soloActive && (
                  <button
                    type="button"
                    onClick={() => startSoloPractice(activeDomino.dominoMode)}
                    className="rounded-lg bg-[#FACC15] px-4 py-2 text-xs font-black text-black hover:bg-[#EAB308]"
                  >
                    Jogar Novamente (IA)
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleLeaveArena}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-bold text-white hover:border-[#FACC15]"
                >
                  Voltar ao Lobby de Dominó
                </button>
              </div>
            </div>
          )}
        </div>

        {/* BOTTOM PLAYER DOCK: YOUR HAND + QUICK HEAD-BUBBLE REACTIONS & MINI-CHAT */}
        <div className="mt-3 space-y-3 rounded-2xl border border-zinc-800 bg-[#0D0D10] p-3 sm:p-4">
          {/* Choice buttons when selected tile fits BOTH left & right ends */}
          {selectedTileObj && selectedTileEnds.length === 2 && (
            <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[#FACC15]/50 bg-[#FACC15]/10 px-3 py-2">
              <span className="text-xs font-bold text-[#FACC15]">
                Escolha a ponta para [{selectedTileObj.a}|{selectedTileObj.b}]:
              </span>
              <button
                type="button"
                onClick={() => playTile(selectedTileObj.id, 'left')}
                className="rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-black text-black hover:bg-[#EAB308]"
              >
                Jogar na Esquerda ({activeDomino.leftEnd})
              </button>
              <button
                type="button"
                onClick={() => playTile(selectedTileObj.id, 'right')}
                className="rounded-lg bg-emerald-400 px-3 py-1.5 text-xs font-black text-black hover:bg-emerald-300"
              >
                Jogar na Direita ({activeDomino.rightEnd})
              </button>
            </div>
          )}

          {/* Player Hand Header + Turn Guidance */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <span className="text-white">Suas Pedras ({activeDomino.myHand.length})</span>
              {activeStatus === 'playing' && (
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-black ${
                    isMyTurn
                      ? 'bg-[#FACC15] text-black'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {isMyTurn
                    ? canPlayAnyInHand
                      ? 'Sua vez — toque em uma pedra destacada'
                      : activeDomino.boneyardCount > 0
                        ? 'Sem pedra compatível — compre do Monte'
                        : 'Passando a vez...'
                    : 'Aguardando jogada...'}
                </span>
              )}
            </div>
            <div className="font-mono-num text-[11px] font-bold text-zinc-400">
              Pontos na mão: <span className="text-white">{sumHandPoints(activeDomino.myHand)}</span>
            </div>
          </div>

          {/* Hand Tiles Row */}
          <div className="flex items-end justify-start gap-2 overflow-x-auto pt-3 pb-1 sm:justify-center">
            {activeDomino.myHand.map((tile) => {
              const ends = isMyTurn
                ? getTilePlayableEnds(
                    tile,
                    activeDomino.leftEnd,
                    activeDomino.rightEnd,
                    activeDomino.openingTileId,
                    activeDomino.board.length === 0,
                  )
                : [];
              const playable = ends.length > 0;
              const isOpening =
                activeDomino.board.length === 0 && activeDomino.openingTileId === tile.id;
              return (
                <DominoPiece
                  key={tile.id}
                  a={tile.a}
                  b={tile.b}
                  orientation="vertical"
                  size="lg"
                  highlighted={playable}
                  selected={selectedTileId === tile.id}
                  dimmed={isMyTurn && !playable}
                  openingBadge={isOpening}
                  onClick={playable ? () => handleTileTap(tile) : undefined}
                />
              );
            })}
            {activeDomino.myHand.length === 0 && activeStatus === 'playing' && (
              <div className="py-3 text-xs text-zinc-500">Nenhuma pedra na mão.</div>
            )}
          </div>

          {/* REAL-TIME HEAD BUBBLE CONTROLS: ANIMATED EMOJIS + QUICK PHRASES + MINI-CHAT */}
          <div className="border-t border-zinc-800/90 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[10px] font-extrabold tracking-wider text-zinc-400 uppercase">
                Balão na cabeça:
              </span>
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => sendHeadBubble('emoji', emoji)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-lg transition-transform hover:scale-110 hover:border-[#FACC15]"
                  aria-label={`Enviar reação ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
              <div className="hidden h-5 w-px bg-zinc-800 sm:block" />
              {QUICK_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => sendHeadBubble('phrase', phrase)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-bold text-zinc-200 transition-colors hover:border-[#FACC15] hover:text-[#FACC15]"
                >
                  {phrase}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendHeadBubble('text', bubbleInput);
              }}
              className="mt-2.5 flex items-center gap-2"
            >
              <input
                type="text"
                value={bubbleInput}
                onChange={(e) => setBubbleInput(e.target.value)}
                maxLength={60}
                placeholder="Digite uma mensagem curta para aparecer no balão acima da sua cabeça..."
                className="min-h-[38px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs text-white placeholder-zinc-500 focus:border-[#FACC15] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!bubbleInput.trim()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#FACC15] px-3.5 text-xs font-black text-black hover:bg-[#EAB308] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Enviar</span>
              </button>
            </form>
          </div>
        </div>
      </section>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW 2: DOMINO LOBBY (SELECT 2P / 4P / 2v2, STAKE, OPEN TABLES, SOLO IA)
  // ---------------------------------------------------------------------------
  const maxPlayersPreview = getDominoMaxPlayers(selectedMode);
  const potPreview = selectedStakeCents * maxPlayersPreview;
  const admFeePreview = Math.round(potPreview * 0.1);
  const netPrizePreview = Math.max(0, potPreview - admFeePreview);

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#0D0D10] px-3 py-2 text-xs font-bold text-zinc-200 hover:border-[#FACC15] hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{t('game.back')}</span>
          </button>
          <div>
            <h1 className="font-display text-2xl font-black tracking-wide text-white uppercase sm:text-3xl">
              {t('games.domino.title').replace(/^\d+\.\s*/, '')}
            </h1>
            <p className="text-xs text-zinc-400">{t('games.domino.desc')}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => startSoloPractice(selectedMode)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-extrabold text-emerald-300 hover:bg-emerald-500/25"
        >
          <Sparkles className="h-4 w-4" />
          <span>Treino Solo vs IA ({selectedMode === '1v1' ? '1x1' : selectedMode === '2v2' ? 'Duplas 2x2' : '4 Jogadores'})</span>
        </button>
      </div>

      {statusError && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-950/60 px-4 py-3 text-xs font-semibold text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
          <span>{statusError}</span>
        </div>
      )}

      {/* MODE SELECTOR: 1v1 | 4P Individual | 2v2 Duplas */}
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {[
          {
            id: '1v1' as DominoMode,
            title: '1x1 Clássico',
            subtitle: '2 Jogadores · 7 pedras + Monte',
            detail: 'Compre do monte quando não tiver pedra compatível.',
          },
          {
            id: '4p_free' as DominoMode,
            title: '4 Jogadores (Individual)',
            subtitle: '4 Jogadores · 7 pedras cada',
            detail: 'Todos contra todos! Vencedor leva 90% do pote 4x.',
          },
          {
            id: '2v2' as DominoMode,
            title: 'Duplas 2x2',
            subtitle: '4 Jogadores · Dupla A vs Dupla B',
            detail: 'Prêmio líquido (90%) dividido 50/50 entre a dupla vencedora.',
          },
        ].map((item) => {
          const active = selectedMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedMode(item.id)}
              className={`flex flex-col rounded-xl border p-4 text-left transition-all ${
                active
                  ? 'border-[#FACC15] bg-[#FACC15]/12 shadow-[0_0_24px_rgba(250,204,21,0.18)]'
                  : 'border-zinc-800 bg-[#0D0D10] hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-display text-base font-black uppercase ${
                    active ? 'text-[#FACC15]' : 'text-white'
                  }`}
                >
                  {item.title}
                </span>
                <Users className={`h-4 w-4 ${active ? 'text-[#FACC15]' : 'text-zinc-500'}`} />
              </div>
              <span className="mt-1 text-[11px] font-bold text-emerald-400">{item.subtitle}</span>
              <span className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{item.detail}</span>
            </button>
          );
        })}
      </div>

      {/* STAKE SELECTOR */}
      <StakeSelector
        user={user}
        selectedStakeCents={selectedStakeCents}
        onSelectStake={setSelectedStakeCents}
        onRequireLogin={onRequireLogin}
        onOpenWallet={onOpenWallet}
      />

      {/* DOMINO ENTRY & FINAL WINNER PAYOUT SUMMARY + CREATE/JOIN ACTIONS */}
      <div className="mt-4 rounded-xl border border-emerald-500/30 bg-[#0D0D10] p-4 sm:p-5">
        <div className="grid gap-3 text-xs sm:grid-cols-2">
          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <div className="text-[10px] font-bold text-zinc-400 uppercase">
              {t('stake.potBreakdown', { entry: `${maxPlayersPreview}×` })}
            </div>
            <div className="font-mono-num mt-1 text-lg font-black text-white">
              {formatMoney(selectedStakeCents)}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3">
            <div className="text-[10px] font-bold text-emerald-300 uppercase">
              {t('stake.winnerPrize')}
            </div>
            <div className="font-mono-num mt-1 text-lg font-black text-emerald-400">
              {formatMoney(netPrizePreview)}
              {selectedMode === '2v2' && (
                <span className="ml-1.5 text-[11px] font-bold text-emerald-200">
                  ({formatMoney(Math.floor(netPrizePreview / 2))})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={handleCreateRoom}
            className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#FACC15] px-5 text-sm font-black text-black transition-colors hover:bg-[#EAB308]"
          >
            <Crown className="h-4 w-4" />
            <span>
              {t('game.createTableTitle', { game: t('games.domino.short') })} ({selectedMode === '1v1' ? '1x1' : selectedMode === '2v2' ? '2x2' : '4P'} · {formatMoney(selectedStakeCents)})
            </span>
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleJoinRoom(joinCodeInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value)}
              placeholder={t('game.enterCodePlaceholder')}
              className="font-mono-num min-h-[46px] w-36 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-center text-sm font-bold text-white placeholder-zinc-500 focus:border-[#FACC15] focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[46px] rounded-xl border border-[#FACC15]/60 bg-[#FACC15]/15 px-4 text-xs font-black text-[#FACC15] hover:bg-[#FACC15]/25"
            >
              {t('rooms.enter')}
            </button>
          </form>
        </div>
      </div>

      {/* OPEN DOMINO TABLES */}
      <div className="mt-6 rounded-xl border border-zinc-800 bg-[#0D0D10] p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold tracking-wide text-white uppercase">
            {t('rooms.waitingTables', { count: openRooms.length })}
          </h2>
          <span className="text-[11px] font-semibold text-zinc-400">
            {t('rooms.live')}
          </span>
        </div>

        {openRooms.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-800 py-6 text-center text-xs text-zinc-500">
            {t('rooms.emptyTitle')}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {openRooms.map((r) => {
              const modeTag =
                r.dominoMode === '2v2'
                  ? 'Duplas 2x2'
                  : r.dominoMode === '4p_free'
                    ? '4 Jogadores'
                    : '1x1';
              const maxP = r.maxPlayers || 2;
              const curP = r.currentPlayers || 1;
              return (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <PlayerAvatar
                      name={r.hostName}
                      avatarUrl={r.hostAvatarUrl}
                      badge={r.hostBadge}
                      size="sm"
                      seed={r.hostUserId}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-extrabold text-white">
                          {r.hostName}
                        </span>
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          {modeTag}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                        <span className="font-mono-num font-bold text-[#FACC15]">
                          {formatMoney(r.stakeCents)}
                        </span>
                        <span>·</span>
                        <span>
                          Assentos: <strong className="text-white">{curP}/{maxP}</strong>
                        </span>
                        <span>·</span>
                        <span className="font-mono-num">#{r.code}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleJoinRoom(r.code)}
                    className="shrink-0 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-black text-black hover:bg-emerald-400"
                  >
                    Sentar
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
