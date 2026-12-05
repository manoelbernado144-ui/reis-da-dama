import React from 'react';
import { ChevronLeft, ChevronRight, Flame, Gauge, Octagon } from 'lucide-react';

export interface MobileRaceControlState {
  accelerate: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  nitro: boolean;
}

interface MobileRaceControlsBarProps {
  speedKmh: number;
  gear: number;
  nitro: number;
  nitroActive: boolean;
  controlState: MobileRaceControlState;
  onControlChange: (key: keyof MobileRaceControlState, active: boolean) => void;
  accelerateLabel?: string;
  layoutVariant?: 'default' | 'corrida';
  onFirstTouch?: () => void;
}

export const MobileRaceControlsBar: React.FC<MobileRaceControlsBarProps> = ({
  nitro,
  nitroActive,
  controlState,
  onControlChange,
  accelerateLabel = 'ACELERAR',
  layoutVariant = 'default',
  onFirstTouch,
}) => {
  const bindHold = (key: keyof MobileRaceControlState) => ({
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onTouchStart: (e: React.TouchEvent) => {
      e.preventDefault();
      onFirstTouch?.();
      onControlChange(key, true);
    },
    onTouchEnd: (e: React.TouchEvent) => {
      e.preventDefault();
      onControlChange(key, false);
    },
    onTouchCancel: (e: React.TouchEvent) => {
      e.preventDefault();
      onControlChange(key, false);
    },
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') {
        e.preventDefault();
        onFirstTouch?.();
        onControlChange(key, true);
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') {
        onControlChange(key, false);
      }
    },
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') {
        onControlChange(key, false);
      }
    },
    onPointerCancel: (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') {
        onControlChange(key, false);
      }
    },
  });

  const isCorrida = layoutVariant === 'corrida';
  const nitroPct = Math.min(100, Math.max(0, Math.round(nitro)));
  const nitroReady = nitroPct >= 15;

  const brakeButton = (
    <button
      type="button"
      {...bindHold('brake')}
      aria-label="Frear"
      className={`relative flex h-[60px] w-[56px] shrink-0 touch-none flex-col items-center justify-center rounded-2xl border font-black shadow-[0_8px_22px_rgba(0,0,0,0.45)] backdrop-blur-md transition-all duration-75 select-none sm:h-[68px] sm:w-[68px] ${
        controlState.brake
          ? 'scale-95 border-rose-200 bg-rose-500 text-white shadow-[0_0_24px_rgba(244,63,94,0.65)]'
          : 'border-rose-400/50 bg-[#17090d]/85 text-rose-200 hover:bg-rose-950/90'
      }`}
    >
      <Octagon className="h-5 w-5 sm:h-5 sm:w-5" />
      <span className="mt-1 text-[9px] leading-none tracking-[0.12em] uppercase sm:text-[10px]">
        FREAR
      </span>
    </button>
  );

  const nitroButton = (
    <button
      type="button"
      {...bindHold('nitro')}
      aria-label="Ativar Nitro"
      className={`relative flex h-[60px] w-[60px] shrink-0 touch-none flex-col items-center justify-center overflow-hidden rounded-2xl border font-black shadow-[0_8px_22px_rgba(0,0,0,0.45)] backdrop-blur-md transition-all duration-75 select-none sm:h-[68px] sm:w-[72px] ${
        controlState.nitro || nitroActive
          ? 'scale-95 border-cyan-100 bg-gradient-to-b from-cyan-300 via-sky-400 to-amber-300 text-slate-950 shadow-[0_0_26px_rgba(56,189,248,0.75)]'
          : nitroReady
            ? 'border-cyan-400/60 bg-[#071524]/86 text-cyan-200 hover:bg-sky-950/90'
            : 'border-white/15 bg-slate-950/75 text-slate-500'
      }`}
    >
      {/* Live Nitro Charge Fill Layer */}
      {!(controlState.nitro || nitroActive) && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-sky-500/35 to-cyan-400/15 transition-all duration-100"
          style={{ height: `${nitroPct}%` }}
        />
      )}
      <Flame
        className={`relative z-10 h-5 w-5 sm:h-6 sm:w-6 ${
          controlState.nitro || nitroActive
            ? 'text-slate-950'
            : nitroReady
              ? 'text-cyan-300'
              : 'text-slate-500'
        }`}
      />
      <span className="relative z-10 mt-0.5 text-[9px] leading-none tracking-[0.12em] uppercase sm:text-[10px]">
        NITRO
      </span>
      <span
        className={`relative z-10 mt-0.5 font-mono text-[9px] leading-none font-bold tabular-nums ${
          controlState.nitro || nitroActive ? 'text-slate-900' : 'text-cyan-300/90'
        }`}
      >
        {nitroPct}%
      </span>
    </button>
  );

  const accelerateButton = (
    <button
      type="button"
      {...bindHold('accelerate')}
      aria-label="Acelerar"
      className={`relative flex h-[74px] w-[74px] shrink-0 touch-none flex-col items-center justify-center rounded-2xl border-2 font-black shadow-[0_10px_28px_rgba(0,0,0,0.5)] backdrop-blur-md transition-all duration-75 select-none sm:h-[84px] sm:w-[88px] ${
        controlState.accelerate
          ? 'scale-95 border-emerald-100 bg-emerald-400 text-slate-950 shadow-[0_0_28px_rgba(52,211,153,0.75)]'
          : 'border-emerald-400/75 bg-gradient-to-b from-emerald-500/90 to-emerald-700/92 text-white hover:from-emerald-400 hover:to-emerald-600'
      }`}
    >
      <Gauge className="h-6 w-6 sm:h-7 sm:w-7" />
      <span className="mt-1 text-[9px] leading-none tracking-[0.1em] uppercase sm:text-[10px]">
        {accelerateLabel}
      </span>
    </button>
  );

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 box-border flex w-full max-w-full flex-col items-center gap-2 overflow-hidden px-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-5">
      {/* Bottom Ergonomic Thumb-Zone Controls Row */}
      <div className="mx-auto flex w-full max-w-6xl items-end justify-between gap-2">
        {/* Bottom-Left Thumb Cluster: ESQ & DIR Steering Pads */}
        <div className="pointer-events-auto flex shrink-0 items-end gap-2 sm:gap-2.5">
          <button
            type="button"
            {...bindHold('left')}
            aria-label="Virar à esquerda"
            className={`flex h-[64px] w-[62px] shrink-0 touch-none flex-col items-center justify-center rounded-2xl border font-black shadow-[0_8px_24px_rgba(0,0,0,0.48)] backdrop-blur-md transition-all duration-75 select-none sm:h-[74px] sm:w-[76px] ${
              controlState.left
                ? 'scale-95 border-amber-200 bg-amber-400 text-slate-950 shadow-[0_0_24px_rgba(251,191,36,0.65)]'
                : 'border-white/20 bg-[#0b0f19]/82 text-white hover:bg-slate-800/90'
            }`}
          >
            <ChevronLeft className="h-7 w-7 sm:h-8 sm:w-8" />
            <span className="text-[9px] leading-none tracking-[0.14em] uppercase sm:text-[10px]">
              ESQ
            </span>
          </button>

          <button
            type="button"
            {...bindHold('right')}
            aria-label="Virar à direita"
            className={`flex h-[64px] w-[62px] shrink-0 touch-none flex-col items-center justify-center rounded-2xl border font-black shadow-[0_8px_24px_rgba(0,0,0,0.48)] backdrop-blur-md transition-all duration-75 select-none sm:h-[74px] sm:w-[76px] ${
              controlState.right
                ? 'scale-95 border-amber-200 bg-amber-400 text-slate-950 shadow-[0_0_24px_rgba(251,191,36,0.65)]'
                : 'border-white/20 bg-[#0b0f19]/82 text-white hover:bg-slate-800/90'
            }`}
          >
            <ChevronRight className="h-7 w-7 sm:h-8 sm:w-8" />
            <span className="text-[9px] leading-none tracking-[0.14em] uppercase sm:text-[10px]">
              DIR
            </span>
          </button>
        </div>

        {/* Subtle Desktop Keyboard Hint (center-bottom on large screens only) */}
        <div className="hidden items-center gap-2 rounded-lg border border-white/10 bg-[#090B12]/72 px-3 py-1.5 text-[11px] font-semibold text-slate-300 backdrop-blur-sm lg:flex">
          <span className="font-mono text-[10px] text-slate-200">WASD / Setas</span>
          <span className="text-white/20">·</span>
          <span className="font-mono text-[10px] text-cyan-300">Espaço = Nitro</span>
        </div>

        {/* Bottom-Right Thumb Cluster: Pedals + Nitro */}
        <div className="pointer-events-auto flex shrink-0 items-end gap-1.5 sm:gap-2.5">
          {isCorrida ? (
            <>
              {brakeButton}
              {nitroButton}
              {accelerateButton}
            </>
          ) : (
            <>
              {brakeButton}
              {nitroButton}
              {accelerateButton}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
