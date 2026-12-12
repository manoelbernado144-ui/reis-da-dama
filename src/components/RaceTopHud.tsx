import React from 'react';
import { ArrowLeft, Clock, Gauge, Route, Trophy, Volume2, VolumeX } from 'lucide-react';

export interface RaceTopHudProps {
  /** Speed in km/h */
  speedKmh: number;
  /** Max reference speed for the sleek RPM/speed accent bar */
  maxSpeedKmh?: number;
  /** Current transmission gear */
  gear: number;
  /** Active nitro boost state */
  nitroActive: boolean;
  /** Live distance covered in meters */
  distanceMeters: number;
  /** Total track/race distance in meters */
  totalDistanceMeters: number;
  /** Elapsed race time in milliseconds */
  elapsedMs: number;
  /** Current race position (1..8) */
  position: number;
  /** Total racers in the grid (default 2, up to 8 in F1 multiplayer) */
  totalRacers?: number;
  /** Short secondary status label (e.g. "Volta 2/3" or "Alt. 94m") */
  stageLabel: string;
  /** Formatted prize value (e.g. "R$ 18,00") or mode label ("Treino") */
  prizeDisplay: string;
  /** Live multiplier string (e.g. "1.8x") */
  multiplierDisplay: string;
  /** Whether this is a live cash PvP match vs Solo training */
  isRealMatch: boolean;
  /** Discreet top-bar tag during free practice (e.g. "MODO TREINO") */
  practiceTag?: string | null;
  /** Sub-label for practice mode (e.g. "Pista Livre" or "Duelo de Treino") */
  practiceSubLabel?: string;
  /** Hide opponent progress bar in solo free-roam practice */
  hideOpponentProgress?: boolean;
  /** Player & rival progress strip */
  myName: string;
  oppName: string;
  myPct: number;
  oppPct: number;
  /** Exit button */
  exitLabel: string;
  onExit: () => void;
  /** Audio toggle */
  muted: boolean;
  onToggleMute: () => void;
  /** Optional SVG minimap element rendered cleanly in top-right corner */
  minimapNode?: React.ReactNode;
  /** Optional Formula 1 Broadcast telemetry fields */
  f1Mode?: boolean;
  currentLapMs?: number;
  bestLapMs?: number | null;
  ersPct?: number;
  inDrsZone?: boolean;
  drsOpen?: boolean;
  inPitLane?: boolean;
  penaltyMs?: number;
  trackLimitsCount?: number;
}

function formatHudTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function formatDistance(meters: number): { value: string; unit: string } {
  const safe = Math.max(0, Math.round(meters));
  if (safe >= 1000) {
    return { value: (safe / 1000).toFixed(2), unit: 'km' };
  }
  return { value: String(safe), unit: 'm' };
}

export const RaceTopHud: React.FC<RaceTopHudProps> = ({
  speedKmh,
  maxSpeedKmh = 320,
  gear,
  nitroActive,
  distanceMeters,
  totalDistanceMeters,
  elapsedMs,
  position,
  totalRacers = 2,
  stageLabel,
  prizeDisplay,
  multiplierDisplay,
  isRealMatch,
  practiceTag = null,
  practiceSubLabel = 'Treino Livre',
  hideOpponentProgress = false,
  myName,
  oppName,
  myPct,
  oppPct,
  exitLabel,
  onExit,
  muted,
  onToggleMute,
  minimapNode,
  f1Mode = false,
  currentLapMs = 0,
  bestLapMs = null,
  ersPct = 100,
  inDrsZone = false,
  drsOpen = false,
  inPitLane = false,
  penaltyMs = 0,
  trackLimitsCount = 0,
}) => {
  const speedRatio = Math.min(100, Math.max(0, (speedKmh / Math.max(1, maxSpeedKmh)) * 100));
  const dist = formatDistance(distanceMeters);
  const totalDist = formatDistance(totalDistanceMeters);
  const formattedTime = formatHudTime(elapsedMs);
  const clampedMyPct = Math.min(100, Math.max(0, myPct));
  const clampedOppPct = Math.min(100, Math.max(0, oppPct));

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 px-2 pt-2 sm:px-3.5 sm:pt-3">
      {/* Main Row: Exit (left) + Unified 4-Metric Telemetry Bar (center) + Sound (right) */}
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-1.5 md:flex-row md:items-start md:justify-between md:gap-3">
        {/* Mobile Utility Strip / Desktop Left Action */}
        <div className="flex items-center justify-between gap-2 md:w-auto md:shrink-0">
          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-[#090B12]/92 px-2.5 text-xs font-bold text-slate-100 shadow-md transition-colors hover:bg-slate-800 active:scale-95 sm:h-10 sm:px-3"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span className="whitespace-nowrap text-[11px] sm:text-xs">{exitLabel}</span>
            </button>

            {practiceTag && (
              <span className="inline-flex h-9 items-center rounded-lg border border-amber-400/35 bg-[#090B12]/88 px-2.5 text-[10px] font-black tracking-[0.14em] text-amber-300 uppercase whitespace-nowrap sm:h-10">
                {practiceTag}
              </span>
            )}

            <div className="flex h-9 items-center gap-2 rounded-lg border border-white/12 bg-[#090B12]/90 px-2.5 sm:h-10 md:hidden">
              <span className="font-mono text-xs font-black text-amber-400 tabular-nums">
                {hideOpponentProgress ? 'SOLO' : `${position}º/${totalRacers}`}
              </span>
              <span className="h-3.5 w-px bg-white/12" />
              <span className="font-mono text-[11px] font-bold text-slate-200 tabular-nums">
                {stageLabel}
              </span>
            </div>
          </div>

          {/* Mobile Audio Button (Desktop audio button sits on the right) */}
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
            className={`pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold shadow-md transition-colors active:scale-95 md:hidden ${
              muted
                ? 'border-rose-500/40 bg-[#090B12]/92 text-rose-300 hover:bg-slate-800'
                : 'border-emerald-500/40 bg-[#090B12]/92 text-emerald-300 hover:bg-slate-800'
            }`}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            <span>{muted ? 'Mudo' : 'Som'}</span>
          </button>
        </div>

        {/* CENTERPIECE: Professional 4-Column Telemetry Panel */}
        <div className="mx-auto w-full max-w-3xl flex-1">
          <div className="relative overflow-hidden rounded-xl border border-white/15 bg-[#090B12]/92 shadow-[0_10px_32px_rgba(0,0,0,0.65)]">
            <div className="grid grid-cols-4 divide-x divide-white/10">
              {/* 1. VELOCÍMETRO (KM/H) */}
              <div className="relative flex flex-col justify-between px-2 py-1.5 sm:px-3.5 sm:py-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1 text-[9px] font-bold tracking-[0.12em] text-slate-400 uppercase sm:text-[10px]">
                    <Gauge className="hidden h-3 w-3 text-cyan-400 sm:inline" />
                    VELOC.
                  </span>
                  <span className="font-mono text-[9px] font-black text-amber-300 tabular-nums sm:text-[10px]">
                    G{gear}
                  </span>
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span
                    className={`font-mono text-lg leading-none font-black tracking-tight tabular-nums sm:text-2xl ${
                      nitroActive ? 'text-cyan-300' : 'text-white'
                    }`}
                  >
                    {speedKmh}
                  </span>
                  <span className="text-[9px] font-bold text-slate-400 uppercase sm:text-[10px]">
                    km/h
                  </span>
                </div>
                {/* Crisp integrated RPM / Speed bar */}
                <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full transition-all duration-75 ${
                      nitroActive
                        ? 'bg-gradient-to-r from-cyan-400 to-amber-300'
                        : speedRatio > 80
                          ? 'bg-gradient-to-r from-emerald-400 to-amber-400'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${speedRatio}%` }}
                  />
                </div>
              </div>

              {/* 2. DISTÂNCIA PERCORRIDA */}
              <div className="flex flex-col justify-between px-2 py-1.5 sm:px-3.5 sm:py-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1 text-[9px] font-bold tracking-[0.12em] text-slate-400 uppercase sm:text-[10px]">
                    <Route className="hidden h-3 w-3 text-emerald-400 sm:inline" />
                    DISTÂNCIA
                  </span>
                  <span className="hidden font-mono text-[10px] font-semibold text-slate-400 tabular-nums sm:inline">
                    {Math.round(clampedMyPct)}%
                  </span>
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="font-mono text-lg leading-none font-black tracking-tight text-white tabular-nums sm:text-2xl">
                    {dist.value}
                  </span>
                  <span className="text-[9px] font-bold text-slate-400 sm:text-[10px]">
                    {dist.unit}
                  </span>
                </div>
                <div className="mt-1 truncate font-mono text-[9px] font-medium text-slate-400 tabular-nums sm:text-[10px]">
                  /{totalDist.value}
                  {totalDist.unit} · <span className="hidden md:inline">{stageLabel}</span>
                  <span className="md:hidden">{Math.round(clampedMyPct)}%</span>
                </div>
              </div>

              {/* 3. TEMPO DE CORRIDA */}
              <div className="flex flex-col justify-between px-2 py-1.5 sm:px-3.5 sm:py-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1 text-[9px] font-bold tracking-[0.12em] text-slate-400 uppercase sm:text-[10px]">
                    <Clock className="hidden h-3 w-3 text-amber-400 sm:inline" />
                    TEMPO
                  </span>
                  <span className="hidden font-mono text-[10px] font-black text-amber-400 tabular-nums md:inline">
                    {hideOpponentProgress ? 'SOLO' : `${position}º/${totalRacers}`}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[15px] leading-none font-black tracking-tight text-white tabular-nums sm:text-2xl">
                  {formattedTime}
                </div>
                <div className="mt-1 truncate text-[9px] font-semibold text-slate-400 sm:text-[10px]">
                  {hideOpponentProgress ? (
                    <span>Pista Livre</span>
                  ) : (
                    <>
                      Posição <span className="font-mono font-bold text-amber-300">{position}º</span> de {totalRacers}
                    </>
                  )}
                </div>
              </div>

              {/* 4. PRÊMIO (VALENDO) OU MODO TREINO */}
              <div className="flex flex-col justify-between bg-emerald-500/[0.06] px-2 py-1.5 sm:px-3.5 sm:py-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1 text-[9px] font-bold tracking-[0.12em] text-emerald-300/90 uppercase sm:text-[10px]">
                    <Trophy className="hidden h-3 w-3 text-amber-400 sm:inline" />
                    {isRealMatch ? 'PRÊMIO' : 'TREINO'}
                  </span>
                  <span className="font-mono text-[10px] font-black text-amber-300 tabular-nums sm:text-[11px]">
                    {multiplierDisplay}
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[15px] leading-none font-black tracking-tight text-emerald-400 tabular-nums sm:text-xl">
                  {prizeDisplay}
                </div>
                <div className="mt-1 truncate text-[9px] font-semibold text-slate-400 sm:text-[10px]">
                  {isRealMatch ? 'Prêmio PvP' : practiceSubLabel}
                </div>
              </div>
            </div>
          </div>

          {/* Official Formula 1 Broadcast Strip (Current Lap, Best Lap, ERS Battery, DRS, Track Limits & Penalty) */}
          {f1Mode && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-[#090B12]/92 px-2.5 py-1 text-[10px]">
              <div className="flex items-center gap-2.5 font-mono tabular-nums">
                <span className="font-black text-red-400 uppercase">{stageLabel}</span>
                <span className="text-slate-300">
                  ATUAL <strong className="text-white">{formatHudTime(currentLapMs)}</strong>
                </span>
                <span className="hidden text-slate-400 sm:inline">
                  MELHOR{' '}
                  <strong className="text-purple-300">
                    {bestLapMs !== null ? formatHudTime(bestLapMs) : '--:--.--'}
                  </strong>
                </span>
                {penaltyMs > 0 && (
                  <span className="rounded bg-red-600/90 px-1.5 py-0.5 font-black text-white">
                    +{(penaltyMs / 1000).toFixed(1)}s PEN
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 font-mono">
                {inPitLane && (
                  <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-black text-slate-950 uppercase">
                    PIT 80 KM/H
                  </span>
                )}
                {inDrsZone && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${
                      drsOpen ? 'bg-emerald-400 text-slate-950' : 'border border-emerald-400/70 text-emerald-300'
                    }`}
                  >
                    DRS {drsOpen ? 'ABERTO' : 'ZONA'}
                  </span>
                )}
                {trackLimitsCount > 0 && (
                  <span className="hidden text-[9px] font-bold text-amber-300 sm:inline">
                    TL {trackLimitsCount}
                  </span>
                )}
                {/* ERS Battery Bar */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[9px] font-black text-amber-300">ERS</span>
                  <div className="h-2 w-16 overflow-hidden rounded-sm bg-slate-800 sm:w-20">
                    <div
                      className={`h-full transition-all duration-75 ${
                        nitroActive ? 'bg-cyan-400' : inDrsZone ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                      style={{ width: `${Math.max(0, Math.min(100, ersPct))}%` }}
                    />
                  </div>
                  <span className="w-7 text-right text-[9px] font-bold text-slate-200 tabular-nums">
                    {Math.round(ersPct)}%
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Ultra-Slim Track Progress Bar */}
          {!hideOpponentProgress && (
            <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-white/10 bg-[#090B12]/88 px-2.5 py-1">
              <span className="max-w-[96px] truncate text-[10px] font-bold text-rose-300 sm:max-w-[140px]">
                {myName}
              </span>
              <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-sky-400/75 transition-all duration-100"
                  style={{ width: `${clampedOppPct}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-amber-400 to-rose-500 transition-all duration-100"
                  style={{ width: `${clampedMyPct}%` }}
                />
              </div>
              <span className="max-w-[96px] truncate text-right text-[10px] font-bold text-sky-300 sm:max-w-[140px]">
                {oppName}
              </span>
            </div>
          )}
        </div>

        {/* Desktop Right Cluster: Audio Toggle + Optional Minimap */}
        <div className="hidden shrink-0 items-start gap-2 md:flex">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
            className={`pointer-events-auto inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold shadow-md transition-colors active:scale-95 ${
              muted
                ? 'border-rose-500/40 bg-[#090B12]/92 text-rose-300 hover:bg-slate-800'
                : 'border-emerald-500/40 bg-[#090B12]/92 text-emerald-300 hover:bg-slate-800'
            }`}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            <span>{muted ? 'Mudo' : 'Som'}</span>
          </button>

          {minimapNode && (
            <div className="relative h-24 w-24 rounded-xl border border-white/15 bg-[#090B12]/92 p-1.5 shadow-lg">
              {minimapNode}
            </div>
          )}
        </div>
      </div>

      {/* Compact Mobile Minimap tucked safely below top bar on the right edge */}
      {minimapNode && (
        <div className="mt-1.5 flex justify-end md:hidden">
          <div className="relative h-16 w-16 rounded-xl border border-white/15 bg-[#090B12]/90 p-1 shadow-lg">
            {minimapNode}
          </div>
        </div>
      )}
    </div>
  );
};
