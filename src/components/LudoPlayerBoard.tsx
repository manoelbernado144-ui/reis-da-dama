import React from 'react';
import { Clock, Crown, ShieldAlert } from 'lucide-react';
import {
  LUDO_MAX_TIMEOUTS_WO,
  LUDO_TURN_DURATION_SEC,
  type LudoSide,
} from '../lib/ludoEngine';

export interface LudoPlayerMatProps {
  side: LudoSide;
  name: string;
  flag: string;
  avatarUrl?: string | null;
  isCurrentTurn: boolean;
  isWinner: boolean;
  turnLabel: string;
  turnSecondsLeft: number;
  timeLeftLabel: string;
  pawnsProgress: readonly [number, number, number, number];
  finishedCount: number;
  finishedCountLabel: string;
  timeoutCount: number;
  balanceLabel?: string;
  balanceValue?: string;
  stakeLabel?: string;
  stakeValue?: string;
  children?: React.ReactNode;
}

function getPawnStatusText(progress: number): string {
  if (progress < 0) return 'Base';
  if (progress >= 56) return '♛';
  return `${Math.round((progress / 56) * 100)}%`;
}

/**
 * Desktop Eurogame Individual Player Board (inspired by physical player mats flanking the main map)
 */
export const LudoPlayerSideMat: React.FC<LudoPlayerMatProps> = ({
  side,
  name,
  flag,
  avatarUrl,
  isCurrentTurn,
  isWinner,
  turnLabel,
  turnSecondsLeft,
  timeLeftLabel,
  pawnsProgress,
  finishedCount,
  finishedCountLabel,
  timeoutCount,
  balanceLabel,
  balanceValue,
  stakeLabel,
  stakeValue,
  children,
}) => {
  const isGold = side === 'gold';
  const accentBorder = isCurrentTurn
    ? isGold
      ? 'border-[#FACC15]'
      : 'border-red-400'
    : isGold
      ? 'border-[#735A2A]/70'
      : 'border-[#6E2D31]/70';

  const clockPct = Math.max(0, Math.min(100, (turnSecondsLeft / LUDO_TURN_DURATION_SEC) * 100));

  return (
    <aside
      className={`ludo-player-mat relative overflow-hidden rounded-2xl border-2 p-4 transition-colors duration-200 ${accentBorder}`}
    >
      {/* Top ornamental metallic bar */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-1 ${
          isGold
            ? 'bg-gradient-to-r from-[#855A10] via-[#FACC15] to-[#855A10]'
            : 'bg-gradient-to-r from-[#6B151B] via-[#EF4444] to-[#6B151B]'
        }`}
      />

      {/* Header: Avatar + Name + Flag + Active Turn Label */}
      <div className="flex items-center gap-3">
        <div
          className={`relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 shadow-inner ${
            isGold
              ? 'border-[#D4A73D] bg-[#241B0B] text-[#FACC15]'
              : 'border-[#C9484B] bg-[#240D10] text-red-300'
          }`}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={name}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="text-xl leading-none">{flag}</span>
          )}
          {avatarUrl && (
            <span className="absolute right-0.5 bottom-0.5 text-xs leading-none drop-shadow">
              {flag}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Crown
              className={`h-3.5 w-3.5 shrink-0 ${
                isGold ? 'text-[#FACC15]' : 'text-red-400'
              }`}
            />
            <span className="truncate text-sm font-extrabold tracking-wide text-white">
              {name}
            </span>
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
            {isWinner ? (
              <span className="font-extrabold text-[#FACC15]">♛</span>
            ) : isCurrentTurn ? (
              <span
                className={`font-extrabold ${
                  isGold ? 'text-[#FACC15]' : 'text-red-300'
                }`}
              >
                {turnLabel}
              </span>
            ) : (
              <span className="text-zinc-400">{finishedCountLabel}</span>
            )}
          </div>
        </div>
      </div>

      {/* Turn Clock Gauge (Active when it's this player's turn) */}
      <div className="mt-3.5 rounded-xl border border-white/8 bg-[#0E0D0B]/90 px-3 py-2">
        <div className="flex items-center justify-between text-xs tabular-nums">
          <span className="flex items-center gap-1.5 font-semibold text-zinc-400">
            <Clock className={`h-3.5 w-3.5 ${isCurrentTurn && turnSecondsLeft <= 5 ? 'text-red-400' : 'text-[#D4AF37]'}`} />
            <span>{isCurrentTurn ? timeLeftLabel : `${LUDO_TURN_DURATION_SEC}s`}</span>
          </span>
          <span className="font-mono-num flex items-center gap-1 text-[11px] text-zinc-400">
            <ShieldAlert className="h-3 w-3 text-zinc-500" />
            <span>
              W.O. {timeoutCount}/{LUDO_MAX_TIMEOUTS_WO}
            </span>
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className={`h-full transition-[width] duration-300 ease-linear ${
              !isCurrentTurn
                ? 'bg-zinc-700/50'
                : turnSecondsLeft <= 5
                  ? 'bg-red-500'
                  : isGold
                    ? 'bg-[#FACC15]'
                    : 'bg-red-400'
            }`}
            style={{ width: isCurrentTurn ? `${clockPct}%` : '0%' }}
          />
        </div>
      </div>

      {/* Financial Plaque: Balance / Stake */}
      {(balanceValue || stakeValue) && (
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/8 pt-3 text-xs">
          {balanceValue && (
            <div className="min-w-0">
              <div className="truncate text-[11px] text-zinc-400">{balanceLabel}</div>
              <div className="font-mono-num mt-0.5 truncate font-extrabold text-[#FACC15]">
                {balanceValue}
              </div>
            </div>
          )}
          {stakeValue && (
            <div className="min-w-0">
              <div className="truncate text-[11px] text-zinc-400">{stakeLabel}</div>
              <div className="font-mono-num mt-0.5 truncate font-extrabold text-white">
                {stakeValue}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4 Recessed Eurogame Piece Track Bays */}
      <div className="mt-3.5 border-t border-white/8 pt-3">
        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span>{finishedCountLabel}</span>
          <span className="font-mono-num font-bold text-zinc-300">{finishedCount}/4</span>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {pawnsProgress.map((prog, idx) => {
            const finished = prog >= 56;
            const onTrack = prog >= 0 && prog < 56;
            return (
              <div
                key={idx}
                className={`flex flex-col items-center justify-center rounded-lg border px-1 py-1.5 text-center ${
                  finished
                    ? isGold
                      ? 'border-[#FACC15]/80 bg-[#FACC15]/18 text-[#FEF08A]'
                      : 'border-red-400/80 bg-red-500/20 text-red-200'
                    : onTrack
                      ? 'border-white/12 bg-[#0F0E0C] text-zinc-200'
                      : 'border-white/6 bg-[#0B0A09]/70 text-zinc-500'
                }`}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-black ${
                    isGold
                      ? 'border-[#FEF08A]/70 bg-gradient-to-br from-[#FDE047] to-[#9A6313] text-black'
                      : 'border-red-200/70 bg-gradient-to-br from-[#F87171] to-[#851F24] text-white'
                  } ${prog < 0 ? 'opacity-55' : 'opacity-100'}`}
                >
                  {idx + 1}
                </span>
                <span className="font-mono-num mt-1 text-[10px] font-bold">
                  {getPawnStatusText(prog)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Optional Embedded Controls (e.g. 3D Dice Tray or Match Ledger) */}
      {children && <div className="mt-4 border-t border-white/10 pt-3.5">{children}</div>}
    </aside>
  );
};

/**
 * Compact Mobile Portrait Player Plaque docked neatly above or below the Eurogame map
 */
export const LudoMobilePlayerStrip: React.FC<{
  side: LudoSide;
  name: string;
  flag: string;
  avatarUrl?: string | null;
  isCurrentTurn: boolean;
  turnLabel: string;
  turnSecondsLeft: number;
  finishedCount: number;
  finishedCountLabel: string;
  timeoutCount: number;
}> = ({
  side,
  name,
  flag,
  avatarUrl,
  isCurrentTurn,
  turnLabel,
  turnSecondsLeft,
  finishedCount,
  finishedCountLabel,
  timeoutCount,
}) => {
  const isGold = side === 'gold';
  return (
    <div
      className={`ludo-player-mat flex w-full max-w-[min(94vw,600px)] items-center justify-between gap-2.5 rounded-xl border px-3 py-2 transition-colors ${
        isCurrentTurn
          ? isGold
            ? 'border-[#FACC15]'
            : 'border-red-400'
          : 'border-[#6E5636]/55'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border text-sm font-extrabold ${
            isGold
              ? 'border-[#D4A73D] bg-[#241B0B] text-[#FACC15]'
              : 'border-[#C9484B] bg-[#240D10] text-red-300'
          }`}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={name}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <span>{flag}</span>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-extrabold text-white">{name}</span>
            {isCurrentTurn && (
              <span
                className={`shrink-0 text-[11px] font-extrabold ${
                  isGold ? 'text-[#FACC15]' : 'text-red-300'
                }`}
              >
                · {turnLabel}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-zinc-400 tabular-nums">
            <span>{finishedCountLabel}</span>
            <span aria-hidden="true">·</span>
            <span>
              W.O. {timeoutCount}/{LUDO_MAX_TIMEOUTS_WO}
            </span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        {isCurrentTurn && (
          <span
            className={`font-mono-num flex items-center gap-1 text-xs font-extrabold tabular-nums ${
              turnSecondsLeft <= 5 ? 'text-red-400' : 'text-[#FACC15]'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>{turnSecondsLeft}s</span>
          </span>
        )}
        <div className="flex items-center gap-1">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={`h-2.5 w-2.5 rounded-full border ${
                i < finishedCount
                  ? isGold
                    ? 'border-[#FEF08A] bg-[#FACC15]'
                    : 'border-red-300 bg-red-500'
                  : 'border-zinc-700 bg-zinc-900'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
