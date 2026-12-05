import React, { useCallback, useRef, useState } from 'react';
import { Flame, Zap } from 'lucide-react';
import type { RaceControlsInput, RaceGameMode } from '../lib/racingEngine';

interface UndergroundDriftControlsProps {
  /** Active independent game mode: 'drift' (Round JDM Sports Wheel + NOS) or 'f1' (Carbon F1 Wheel + ERS) */
  mode?: RaceGameMode;
  /** Engine normalized steering angle: +1 = full left, -1 = full right */
  steerAngle: number;
  /** Live speed in km/h displayed on F1 wheel central digital OLED */
  speedKmh?: number;
  /** Current automatic gear (1..6 in Drift, 1..8 in F1) */
  gear?: number;
  /** Live RPM ratio [0..1] driving the 15-LED F1 shift bar */
  rpmRatio?: number;
  /** NOS / ERS battery charge 0..100 */
  nitro: number;
  /** Whether NOS / ERS turbo overtake is currently firing */
  nitroActive: boolean;
  /** Whether car is inside a DRS zone (F1 mode) */
  inDrsZone?: boolean;
  /** Active digital controls state (keyboard + touch) */
  controlState: RaceControlsInput;
  /** Toggle accelerate / brake / nitro */
  onControlChange: (key: keyof RaceControlsInput, active: boolean) => void;
  /** Continuous analog steering from steering wheel drag (-1 right .. +1 left, null when released) */
  onSteerAnalogChange: (value: number | null) => void;
  /** Unlock WebAudio on first gesture */
  onFirstTouch?: () => void;
}

export const UndergroundDriftControls: React.FC<UndergroundDriftControlsProps> = ({
  mode = 'f1',
  steerAngle,
  speedKmh = 0,
  gear = 1,
  rpmRatio = 0.25,
  nitro,
  nitroActive,
  inDrsZone = false,
  controlState,
  onControlChange,
  onSteerAnalogChange,
  onFirstTouch,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const wheelPointerIdRef = useRef<number | null>(null);
  const [draggingSteer, setDraggingSteer] = useState<number | null>(null);

  const isDrift = mode === 'drift';
  const boostPct = Math.round(Math.max(0, Math.min(100, nitro)));
  const boostReady = boostPct > 6;
  const boostEngaged = nitroActive || (controlState.nitro && boostReady);

  // Compute analog steer in [-1, 1] (+1 = left, -1 = right) from pointer position relative to wheel center
  const updateWheelFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = wheelRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const radius = Math.max(46, rect.width * 0.44);

      const horizSteer = -dx / radius;
      const dist = Math.hypot(dx, dy);
      let combined = horizSteer;
      if (dist > radius * 0.22 && dy < radius * 0.4) {
        const angleFromTop = Math.atan2(dx, -dy);
        const angularSteer = -angleFromTop / (Math.PI * 0.58);
        combined = horizSteer * 0.68 + angularSteer * 0.32;
      }

      const clamped = Math.max(-1, Math.min(1, combined));
      const clean = Math.abs(clamped) < 0.05 ? 0 : clamped;
      setDraggingSteer(clean);
      onSteerAnalogChange(clean);
    },
    [onSteerAnalogChange]
  );

  const handleWheelPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      onFirstTouch?.();
      wheelPointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore unsupported pointer capture
      }
      updateWheelFromPointer(e.clientX, e.clientY);
    },
    [onFirstTouch, updateWheelFromPointer]
  );

  const handleWheelPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (wheelPointerIdRef.current !== e.pointerId) return;
      e.preventDefault();
      updateWheelFromPointer(e.clientX, e.clientY);
    },
    [updateWheelFromPointer]
  );

  const releaseWheel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (wheelPointerIdRef.current !== e.pointerId) return;
      wheelPointerIdRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      setDraggingSteer(null);
      onSteerAnalogChange(null);
    },
    [onSteerAnalogChange]
  );

  const bindPedal = (key: 'accelerate' | 'brake' | 'nitro') => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onFirstTouch?.();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      onControlChange(key, true);
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      onControlChange(key, false);
    },
    onPointerCancel: () => onControlChange(key, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  // Positive steerAngle = left turn = counter-clockwise (-deg)
  const effectiveSteer = draggingSteer !== null ? draggingSteer : steerAngle;
  const wheelDeg = isDrift
    ? Math.max(-165, Math.min(165, -effectiveSteer * 150))
    : Math.max(-130, Math.min(130, -effectiveSteer * 115));
  const wheelActive = draggingSteer !== null || controlState.left || controlState.right;

  // 15 F1 RPM Shift LEDs (5 green, 5 red, 5 cyan)
  const litLeds = Math.round(Math.max(0, Math.min(15, rpmRatio * 15)));

  // Circular gauge ring math for NOS / ERS
  const ringRadius = 31;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - boostPct / 100);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-3 sm:px-5"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      {/* ===================================================================== */}
      {/* BOTTOM-LEFT: MODE-EXCLUSIVE INTERACTIVE STEERING WHEEL                */}
      {/* ===================================================================== */}
      {isDrift ? (
        /* MODO 1: ROUND 3-SPOKE JDM SPORTS STEERING WHEEL */
        <div className="pointer-events-auto flex flex-col items-center select-none">
          <div
            ref={wheelRef}
            role="slider"
            aria-label="Volante Esportivo Interativo"
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-valuenow={Math.round(-effectiveSteer * 100)}
            onPointerDown={handleWheelPointerDown}
            onPointerMove={handleWheelPointerMove}
            onPointerUp={releaseWheel}
            onPointerCancel={releaseWheel}
            onContextMenu={(e) => e.preventDefault()}
            className={`relative flex h-[144px] w-[144px] cursor-grab items-center justify-center rounded-full border-2 touch-none transition-colors active:cursor-grabbing sm:h-[164px] sm:w-[164px] ${
              wheelActive
                ? 'border-cyan-400/90 bg-[#060912]/90 shadow-[0_0_28px_rgba(34,211,238,0.34)]'
                : 'border-slate-700/80 bg-[#060912]/80 shadow-[0_12px_30px_rgba(0,0,0,0.82)]'
            }`}
          >
            <div
              className="pointer-events-none h-[132px] w-[132px] will-change-transform sm:h-[150px] sm:w-[150px]"
              style={{
                transform: `rotate(${wheelDeg.toFixed(1)}deg)`,
                transition: draggingSteer !== null ? 'none' : 'transform 60ms linear',
              }}
            >
              <svg viewBox="0 0 200 200" className="h-full w-full drop-shadow-[0_6px_14px_rgba(0,0,0,0.92)]">
                <defs>
                  <linearGradient id="jdmRimGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#334155" />
                    <stop offset="45%" stopColor="#111827" />
                    <stop offset="100%" stopColor="#05070d" />
                  </linearGradient>
                  <linearGradient id="jdmSpokeMetal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#cbd5e1" />
                    <stop offset="50%" stopColor="#64748b" />
                    <stop offset="100%" stopColor="#1e293b" />
                  </linearGradient>
                  <radialGradient id="jdmBossHub" cx="50%" cy="40%" r="60%">
                    <stop offset="0%" stopColor="#1e293b" />
                    <stop offset="70%" stopColor="#090d16" />
                    <stop offset="100%" stopColor="#02040a" />
                  </radialGradient>
                </defs>

                {/* Outer Perforated Alcantara / Carbon Rim */}
                <circle cx="100" cy="100" r="84" fill="none" stroke="url(#jdmRimGrad)" strokeWidth="22" />
                <circle cx="100" cy="100" r="94" fill="none" stroke="#475569" strokeWidth="1.8" />
                <circle cx="100" cy="100" r="73" fill="none" stroke="#1e293b" strokeWidth="1.8" />

                {/* Sport Cyan 12-o'clock Top Alignment Stripe */}
                <path d="M 92 10 L 108 10 L 106 27 L 94 27 Z" fill="#22d3ee" stroke="#ecfeff" strokeWidth="1" />

                {/* Sculpted Thumb Bolsters at 9 & 3 o'clock */}
                <path
                  d="M 20 82 Q 28 100 20 118"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  opacity="0.7"
                />
                <path
                  d="M 180 82 Q 172 100 180 118"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  opacity="0.7"
                />

                {/* 3 Slotted Brushed-Aluminum Racing Spokes */}
                <path
                  d="M 24 91 L 78 93 L 78 109 L 24 113 Z"
                  fill="url(#jdmSpokeMetal)"
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
                <rect x="38" y="98" width="20" height="6" rx="3" fill="#060912" />

                <path
                  d="M 176 91 L 122 93 L 122 109 L 176 113 Z"
                  fill="url(#jdmSpokeMetal)"
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
                <rect x="142" y="98" width="20" height="6" rx="3" fill="#060912" />

                <path
                  d="M 88 122 L 112 122 L 110 178 L 90 178 Z"
                  fill="url(#jdmSpokeMetal)"
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
                <rect x="97" y="138" width="6" height="24" rx="3" fill="#060912" />

                {/* Central JDM Boss Hub & 6 Allen Bolts */}
                <circle cx="100" cy="100" r="29" fill="url(#jdmBossHub)" stroke="#38bdf8" strokeWidth="2.2" />
                <circle cx="100" cy="100" r="21" fill="#050811" stroke="#334155" strokeWidth="1.2" />
                {[0, 60, 120, 180, 240, 300].map((deg) => {
                  const rad = (deg * Math.PI) / 180;
                  return (
                    <circle
                      key={deg}
                      cx={100 + Math.cos(rad) * 24.5}
                      cy={100 + Math.sin(rad) * 24.5}
                      r="1.9"
                      fill="#94a3b8"
                    />
                  );
                })}
                <text
                  x="100"
                  y="98"
                  textAnchor="middle"
                  fill="#38bdf8"
                  fontSize="9.5"
                  fontWeight="900"
                  fontFamily="monospace"
                  letterSpacing="1"
                >
                  DRIFT
                </text>
                <text
                  x="100"
                  y="110"
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize="7.5"
                  fontWeight="800"
                  fontFamily="monospace"
                >
                  JDM·GT
                </text>
              </svg>
            </div>
          </div>
          <span className="mt-1 rounded bg-[#050811]/92 px-2 py-0.5 font-mono text-[9px] font-bold tracking-[0.16em] text-cyan-200 uppercase">
            VOLANTE ESPORTIVO • A / D
          </span>
        </div>
      ) : (
        /* MODO 2: REALISTIC FORMULA 1 CARBON BUTTERFLY STEERING WHEEL (OLED + 15 LED) */
        <div className="pointer-events-auto flex flex-col items-center select-none">
          <div
            ref={wheelRef}
            role="slider"
            aria-label="Volante Fórmula 1 Interativo"
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-valuenow={Math.round(-effectiveSteer * 100)}
            onPointerDown={handleWheelPointerDown}
            onPointerMove={handleWheelPointerMove}
            onPointerUp={releaseWheel}
            onPointerCancel={releaseWheel}
            onContextMenu={(e) => e.preventDefault()}
            className={`relative flex h-[138px] w-[166px] cursor-grab items-center justify-center rounded-2xl border touch-none transition-colors active:cursor-grabbing sm:h-[154px] sm:w-[190px] ${
              wheelActive
                ? 'border-red-500/80 bg-[#070910]/90 shadow-[0_0_26px_rgba(239,68,68,0.28)]'
                : 'border-slate-700/80 bg-[#070910]/82 shadow-[0_12px_30px_rgba(0,0,0,0.8)]'
            }`}
          >
            <div
              className="pointer-events-none h-[126px] w-[156px] will-change-transform sm:h-[142px] sm:w-[178px]"
              style={{
                transform: `rotate(${wheelDeg.toFixed(1)}deg)`,
                transition: draggingSteer !== null ? 'none' : 'transform 60ms linear',
              }}
            >
              <svg viewBox="0 0 220 156" className="h-full w-full drop-shadow-[0_6px_14px_rgba(0,0,0,0.9)]">
                <defs>
                  <linearGradient id="f1CarbonGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#262c38" />
                    <stop offset="50%" stopColor="#12161f" />
                    <stop offset="100%" stopColor="#090c12" />
                  </linearGradient>
                  <linearGradient id="f1GripGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#334155" />
                    <stop offset="50%" stopColor="#0f172a" />
                    <stop offset="100%" stopColor="#1e293b" />
                  </linearGradient>
                </defs>

                {/* F1 Butterfly Carbon Chassis Silhouette */}
                <path
                  d="M 42 18 L 178 18 Q 204 18 208 46 L 210 106 Q 208 136 184 140 L 154 140 Q 142 140 136 126 L 84 126 Q 78 140 66 140 L 36 140 Q 12 136 10 106 L 12 46 Q 16 18 42 18 Z"
                  fill="url(#f1CarbonGrad)"
                  stroke="#475569"
                  strokeWidth="2.2"
                />

                {/* Sculpted Alcantara Side Grips with Ferrari Red Accent Stitching */}
                <rect x="8" y="34" width="24" height="86" rx="11" fill="url(#f1GripGrad)" stroke="#dc2626" strokeWidth="1.6" />
                <rect x="188" y="34" width="24" height="86" rx="11" fill="url(#f1GripGrad)" stroke="#dc2626" strokeWidth="1.6" />

                {/* Left & Right Grip Cutouts */}
                <rect x="36" y="48" width="16" height="44" rx="7" fill="#04060b" stroke="#334155" strokeWidth="1.2" />
                <rect x="168" y="48" width="16" height="44" rx="7" fill="#04060b" stroke="#334155" strokeWidth="1.2" />

                {/* Top 15-LED F1 Shift Light Bar (5 Green, 5 Red, 5 Cyan) */}
                <rect x="52" y="23" width="116" height="12" rx="4" fill="#04070e" stroke="#334155" strokeWidth="1" />
                {Array.from({ length: 15 }).map((_, i) => {
                  const isLit = i < litLeds;
                  const activeCol = i < 5 ? '#22c55e' : i < 10 ? '#ef4444' : '#38bdf8';
                  return (
                    <circle
                      key={i}
                      cx={59 + i * 7.3}
                      cy={29}
                      r="2.4"
                      fill={isLit ? activeCol : '#1e293b'}
                    />
                  );
                })}

                {/* Central Digital OLED Telemetry Screen */}
                <rect
                  x="62"
                  y="40"
                  width="96"
                  height="50"
                  rx="6"
                  fill="#02050b"
                  stroke={boostEngaged ? '#38bdf8' : inDrsZone ? '#10b981' : '#ef4444'}
                  strokeWidth="1.8"
                />

                <text
                  x="110"
                  y="67"
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="26"
                  fontWeight="900"
                  fontFamily="monospace"
                >
                  {gear}
                </text>
                <text
                  x="78"
                  y="84"
                  textAnchor="middle"
                  fill="#facc15"
                  fontSize="10"
                  fontWeight="800"
                  fontFamily="monospace"
                >
                  {speedKmh}
                </text>
                <text
                  x="141"
                  y="84"
                  textAnchor="middle"
                  fill={boostEngaged ? '#38bdf8' : '#34d399'}
                  fontSize="9.5"
                  fontWeight="800"
                  fontFamily="monospace"
                >
                  {boostPct}%
                </text>
                <text
                  x="110"
                  y="49"
                  textAnchor="middle"
                  fill={inDrsZone ? '#34d399' : '#94a3b8'}
                  fontSize="6.5"
                  fontWeight="900"
                  fontFamily="monospace"
                  letterSpacing="1"
                >
                  {boostEngaged ? 'OVERTAKE' : inDrsZone ? 'DRS OPEN' : 'SCUDERIA F1'}
                </text>

                {/* Colorful F1 Cockpit Push Buttons & 3 Rotary Telemetry Dials */}
                <circle cx="54" cy="106" r="5" fill="#eab308" stroke="#0f172a" strokeWidth="1.2" />
                <circle cx="166" cy="106" r="5" fill="#ef4444" stroke="#0f172a" strokeWidth="1.2" />
                <circle cx="82" cy="108" r="7.5" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.4" />
                <circle cx="110" cy="108" r="8" fill="#dc2626" stroke="#facc15" strokeWidth="1.5" />
                <circle cx="138" cy="108" r="7.5" fill="#1e293b" stroke="#22c55e" strokeWidth="1.4" />
                <text x="110" y="110.5" textAnchor="middle" fill="#fef08a" fontSize="6" fontWeight="900" fontFamily="monospace">
                  SF
                </text>
              </svg>
            </div>
          </div>
          <span className="mt-1 rounded bg-[#050811]/92 px-2 py-0.5 font-mono text-[9px] font-bold tracking-[0.16em] text-slate-300 uppercase">
            VOLANTE F1 • A / D
          </span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* BOTTOM-RIGHT: HIGHLIGHTED TURBO (NOS / ERS) ABOVE BRAKE & GAS PEDALS  */}
      {/* ===================================================================== */}
      <div className="pointer-events-auto flex flex-col items-end gap-2.5 select-none">
        {/* 1. HIGHLIGHTED TURBO BUTTON ABOVE PEDALS */}
        <div className="flex w-full justify-center pr-1">
          <button
            type="button"
            aria-label={isDrift ? 'Ativar Turbo NOS' : 'Ativar Turbo ERS Ultrapassagem'}
            {...bindPedal('nitro')}
            className={`group relative flex h-[76px] w-[76px] flex-col items-center justify-center rounded-full border-2 touch-none transition-transform duration-75 sm:h-[84px] sm:w-[84px] ${
              boostEngaged
                ? 'translate-y-1 scale-[0.93] border-cyan-200 bg-gradient-to-b from-cyan-400 via-sky-500 to-blue-700 text-white shadow-[0_0_32px_rgba(56,189,248,0.95)]'
                : boostReady
                  ? isDrift
                    ? 'border-cyan-400/90 bg-gradient-to-b from-[#071c2b] via-[#071122] to-[#040710] text-cyan-200 shadow-[0_0_24px_rgba(34,211,238,0.42)] hover:border-cyan-300'
                    : 'border-amber-400/90 bg-gradient-to-b from-[#1a1506] via-[#120f1c] to-[#050812] text-amber-200 shadow-[0_0_22px_rgba(250,204,21,0.4)] hover:border-cyan-300'
                  : 'border-slate-700 bg-[#070b14] text-slate-500 opacity-70'
            }`}
          >
            {/* Circular SVG Charge Ring */}
            <svg
              viewBox="0 0 76 76"
              className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
              aria-hidden="true"
            >
              <circle
                cx="38"
                cy="38"
                r={ringRadius}
                fill="none"
                stroke="rgba(15,23,42,0.88)"
                strokeWidth="4.5"
              />
              <circle
                cx="38"
                cy="38"
                r={ringRadius}
                fill="none"
                stroke={
                  boostEngaged
                    ? '#e0f2fe'
                    : isDrift
                      ? boostReady
                        ? '#22d3ee'
                        : '#475569'
                      : inDrsZone
                        ? '#10b981'
                        : boostReady
                          ? '#facc15'
                          : '#475569'
                }
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashOffset}
              />
            </svg>

            {isDrift ? (
              <Flame
                className={`h-4 w-4 ${
                  boostEngaged ? 'text-white' : boostReady ? 'text-cyan-300' : 'text-slate-600'
                }`}
              />
            ) : (
              <Zap
                className={`h-4 w-4 ${
                  boostEngaged
                    ? 'text-white'
                    : inDrsZone
                      ? 'text-emerald-300'
                      : boostReady
                        ? 'text-amber-300'
                        : 'text-slate-600'
                }`}
              />
            )}
            <span className="font-mono text-[9px] leading-none font-black tracking-[0.12em] uppercase">
              TURBO
            </span>
            <span className="font-mono text-[8px] leading-none font-black tracking-wider text-cyan-300 uppercase">
              {isDrift ? `NOS ${boostPct}%` : `ERS ${boostPct}%`}
            </span>
          </button>
        </div>

        {/* 2. REALISTIC METALLIC BRAKE & ACCELERATOR PEDALS */}
        <div className="flex items-end gap-3">
          {/* BRAKE PEDAL (Red Anodized Metallic, anti-slip grip ribs, sinks when pressed) */}
          <div className="flex flex-col items-center">
            <button
              type="button"
              aria-label="Pedal de Freio"
              {...bindPedal('brake')}
              className={`relative flex h-[86px] w-[72px] flex-col items-center justify-between overflow-hidden rounded-xl border-2 px-2 py-2 touch-none transition-all duration-75 sm:h-[94px] sm:w-[78px] ${
                controlState.brake
                  ? 'translate-y-2 scale-[0.93] border-rose-300 bg-gradient-to-b from-red-600 via-red-700 to-rose-950 shadow-[0_0_24px_rgba(244,63,94,0.85),inset_0_4px_12px_rgba(0,0,0,0.65)]'
                  : 'border-red-500/80 bg-gradient-to-b from-[#3b0d15] via-[#26090e] to-[#130508] shadow-[0_8px_0_#090d16,0_12px_20px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,150,150,0.35)]'
              }`}
            >
              <div className="flex w-full justify-between">
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300/80 shadow-inner" />
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300/80 shadow-inner" />
              </div>

              <div className="flex w-full flex-col gap-1.5 px-0.5">
                <div className="h-1.5 w-full rounded-full bg-gradient-to-r from-red-400/70 via-rose-200/80 to-red-400/70" />
                <div className="h-1.5 w-full rounded-full bg-gradient-to-r from-red-400/70 via-rose-200/80 to-red-400/70" />
                <div className="h-1.5 w-full rounded-full bg-gradient-to-r from-red-400/70 via-rose-200/80 to-red-400/70" />
              </div>

              <span className="font-mono text-[10px] font-black tracking-[0.14em] text-rose-100 uppercase">
                FREIO
              </span>

              <div className="flex w-full justify-between">
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300/80 shadow-inner" />
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300/80 shadow-inner" />
              </div>
            </button>
            <span className="mt-1 rounded bg-[#050811]/90 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider text-rose-300 uppercase">
              S / FREIO
            </span>
          </div>

          {/* ACCELERATOR PEDAL (Long drilled brushed-aluminum racing throttle pedal, sinks deeply) */}
          <div className="flex flex-col items-center">
            <button
              type="button"
              aria-label="Pedal do Acelerador"
              {...bindPedal('accelerate')}
              className={`relative flex h-[126px] w-[62px] flex-col items-center justify-between overflow-hidden rounded-xl border-2 px-2 py-2.5 touch-none transition-all duration-75 sm:h-[138px] sm:w-[68px] ${
                controlState.accelerate
                  ? 'translate-y-2.5 scale-[0.94] border-cyan-200 bg-gradient-to-b from-slate-200 via-slate-400 to-slate-600 shadow-[0_0_24px_rgba(34,211,238,0.75),inset_0_5px_14px_rgba(0,0,0,0.55)]'
                  : 'border-slate-400/85 bg-gradient-to-b from-slate-300/95 via-slate-500/95 to-slate-800 shadow-[0_9px_0_#090d16,0_14px_22px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.65)]'
              }`}
            >
              <div className="flex w-full justify-between">
                <span className="h-1.5 w-1.5 rounded-full bg-slate-900/75" />
                <span className="h-1.5 w-1.5 rounded-full bg-slate-900/75" />
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`h-2.5 w-2.5 rounded-full border ${
                      controlState.accelerate
                        ? 'border-cyan-200/70 bg-slate-950 shadow-[0_0_6px_rgba(34,211,238,0.7)]'
                        : 'border-slate-200/45 bg-slate-950/90 shadow-inner'
                    }`}
                  />
                ))}
              </div>

              <span
                className={`font-mono text-[9px] font-black tracking-[0.12em] uppercase ${
                  controlState.accelerate ? 'text-slate-950' : 'text-slate-100'
                }`}
              >
                GÁS
              </span>
            </button>
            <span className="mt-1 rounded bg-[#050811]/90 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider text-cyan-300 uppercase">
              W / GÁS
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
