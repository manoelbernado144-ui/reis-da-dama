import React, { useEffect, useRef, useState } from 'react';
import { ludoAudio } from '../lib/ludoAudio';
import type { LudoSide } from '../lib/ludoEngine';

const PIP_COORDS: Record<number, Array<[number, number]>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 23],
    [72, 23],
    [28, 50],
    [72, 50],
    [28, 77],
    [72, 77],
  ],
};

// Exact 3D cube face transforms (half-size = 28px for a 56px die)
const FACE_TRANSFORMS: Record<number, string> = {
  1: 'rotateY(0deg) translateZ(28px)',
  2: 'rotateX(-90deg) translateZ(28px)',
  3: 'rotateY(-90deg) translateZ(28px)',
  4: 'rotateY(90deg) translateZ(28px)',
  5: 'rotateX(90deg) translateZ(28px)',
  6: 'rotateY(180deg) translateZ(28px)',
};

// Resting cube rotation so the landed face points toward the viewer with a subtle physical tilt
const VALUE_REST_ROTATION: Record<number, string> = {
  1: 'translateZ(-28px) rotateX(-8deg) rotateY(10deg)',
  2: 'translateZ(-28px) rotateX(82deg) rotateY(8deg)',
  3: 'translateZ(-28px) rotateX(-8deg) rotateY(98deg)',
  4: 'translateZ(-28px) rotateX(-8deg) rotateY(-82deg)',
  5: 'translateZ(-28px) rotateX(-98deg) rotateY(8deg)',
  6: 'translateZ(-28px) rotateX(-8deg) rotateY(188deg)',
};

interface LudoDice3DProps {
  value: number | null;
  rolling: boolean;
  accent: LudoSide;
  canRoll?: boolean;
  onRollClick?: () => void;
  ariaLabel?: string;
}

export const LudoDice3D: React.FC<LudoDice3DProps> = ({
  value,
  rolling,
  accent,
  canRoll = false,
  onRollClick,
  ariaLabel = 'Roll 3D die',
}) => {
  const [impactBurstId, setImpactBurstId] = useState(0);
  const wasRollingRef = useRef(false);

  useEffect(() => {
    if (wasRollingRef.current && !rolling) {
      setImpactBurstId((id) => id + 1);
      ludoAudio.playDiceImpact();
    }
    wasRollingRef.current = rolling;
  }, [rolling]);

  const faceValue = value && value >= 1 && value <= 6 ? value : 6;
  const isGold = accent === 'gold';

  const cubeBody = (
    <div className="relative flex h-[78px] w-[78px] shrink-0 items-center justify-center rounded-2xl border border-[#6E5636]/75 bg-[#0D0B09] shadow-[inset_0_4px_14px_rgba(0,0,0,0.9),0_2px_0_rgba(255,232,170,0.12)]">
      {/* Recessed leather/felt dice tray lining */}
      <div
        className="pointer-events-none absolute inset-[5px] rounded-xl border border-white/5"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(45,39,30,0.85) 0%, rgba(16,14,11,0.95) 100%)',
        }}
      />

      {/* Landing impact shockwave ring & spark glow */}
      {impactBurstId > 0 && !rolling && (
        <span
          key={`impact-${impactBurstId}`}
          className={`animate-ludo-die-impact pointer-events-none absolute h-14 w-14 rounded-full border-2 ${
            isGold ? 'border-[#FACC15]/85' : 'border-red-400/85'
          }`}
        />
      )}

      {/* Ground shadow beneath the 3D die */}
      <span
        className={`pointer-events-none absolute bottom-[9px] h-3.5 w-12 rounded-full bg-black/80 blur-[3px] transition-transform duration-200 ${
          rolling ? 'scale-75 opacity-45' : 'scale-100 opacity-85'
        }`}
      />

      {/* 3D Perspective Cube Stage */}
      <div
        key={`settle-${impactBurstId}`}
        className={`ludo-dice-scene relative h-[56px] w-[56px] ${
          impactBurstId > 0 && !rolling ? 'animate-ludo-die-settle' : ''
        }`}
      >
        <div
          className={`ludo-dice-cube ${rolling ? 'ludo-dice-cube-rolling' : ''}`}
          style={{
            transform: rolling ? undefined : VALUE_REST_ROTATION[faceValue],
          }}
        >
          {([1, 2, 3, 4, 5, 6] as const).map((faceNum) => {
            const pips = PIP_COORDS[faceNum];
            return (
              <div
                key={faceNum}
                className="ludo-dice-face flex items-center justify-center border"
                style={{
                  transform: FACE_TRANSFORMS[faceNum],
                  borderColor: isGold ? '#D6A63E' : '#C24646',
                  background: isGold
                    ? 'linear-gradient(145deg, #2D2516 0%, #17130C 62%, #0E0B07 100%)'
                    : 'linear-gradient(145deg, #32161A 0%, #1B0C0E 62%, #0F0708 100%)',
                  boxShadow:
                    'inset 0 2px 4px rgba(255,248,220,0.18), inset 0 -3px 6px rgba(0,0,0,0.75)',
                }}
              >
                <svg viewBox="0 0 100 100" className="h-full w-full p-1">
                  {/* Subtle chamfered inner bevel frame on every die face */}
                  <rect
                    x="7"
                    y="7"
                    width="86"
                    height="86"
                    rx="14"
                    fill="none"
                    stroke={isGold ? '#F5D376' : '#FCA5A5'}
                    strokeOpacity="0.22"
                    strokeWidth="2.5"
                  />
                  {pips.map(([cx, cy], idx) => (
                    <g key={idx}>
                      {/* Recessed dimple rim */}
                      <circle cx={cx} cy={cy + 1.5} r={10.2} fill="#000000" fillOpacity="0.65" />
                      {/* Sculpted metallic pip */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={value ? 9.2 : 7.8}
                        fill={
                          faceNum === 6
                            ? isGold
                              ? '#FEF08A'
                              : '#FCA5A5'
                            : isGold
                              ? '#FACC15'
                              : '#F87171'
                        }
                        opacity={value ? 1 : 0.4}
                      />
                      {/* Specular micro-dot */}
                      <circle
                        cx={cx - 2.6}
                        cy={cy - 2.6}
                        r={2.1}
                        fill="#FFFFFF"
                        fillOpacity={value ? 0.55 : 0.2}
                      />
                    </g>
                  ))}
                </svg>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  if (canRoll && onRollClick) {
    return (
      <button
        type="button"
        disabled={rolling}
        onClick={onRollClick}
        aria-label={ariaLabel}
        className="group relative rounded-2xl transition-transform duration-150 hover:scale-[1.04] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] disabled:cursor-not-allowed"
      >
        {cubeBody}
      </button>
    );
  }

  return cubeBody;
};
