import React, { useMemo } from 'react';
import {
  LUDO_BASE_SLOTS,
  LUDO_HOME_STRETCH,
  LUDO_MAIN_TRACK,
  LUDO_STAR_TRACK_INDICES,
  type LudoCoord,
  type LudoSide,
} from '../lib/ludoEngine';

export interface RenderedEuroPawn {
  side: LudoSide;
  pawnIndex: number;
  progress: number;
  xPct: number;
  yPct: number;
  movable: boolean;
  scale: number;
  hopTick: number;
}

interface LudoEuroBoardProps {
  topPlayerSide: LudoSide;
  bottomPlayerSide: LudoSide;
  currentTurn: LudoSide;
  isBoardFlipped: boolean;
  renderedPawns: RenderedEuroPawn[];
  previewTargetView: LudoCoord | null;
  hoveredPawnIndex: number | null;
  onHoverPawn: (idx: number | null) => void;
  onSelectPawn: (idx: number) => void;
  overlay?: React.ReactNode;
}

// 300x300 logical map canvas inside a 324x324 cardboard frame (12px thick rim on every side)
const RIM = 12;
const MAP_SIZE = 300;
const CELL = 20; // 15 cells * 20 = 300

function toMapXY(coord: LudoCoord): { x: number; y: number } {
  return {
    x: RIM + coord.col * CELL + CELL / 2,
    y: RIM + coord.row * CELL + CELL / 2,
  };
}

/**
 * Generates an 8-tooth metallic Eurogame cogwheel path centered at (cx, cy)
 */
function buildCogPath(cx: number, cy: number, outerR: number, innerR: number, teeth = 8): string {
  const pts: string[] = [];
  const step = (Math.PI * 2) / (teeth * 2);
  for (let i = 0; i < teeth * 2; i++) {
    const a0 = i * step - step * 0.25;
    const a1 = i * step + step * 0.25;
    const r = i % 2 === 0 ? outerR : innerR;
    const x0 = cx + Math.cos(a0) * r;
    const y0 = cy + Math.sin(a0) * r;
    const x1 = cx + Math.cos(a1) * r;
    const y1 = cy + Math.sin(a1) * r;
    pts.push(`${i === 0 ? 'M' : 'L'}${x0.toFixed(2)},${y0.toFixed(2)}`);
    pts.push(`L${x1.toFixed(2)},${y1.toFixed(2)}`);
  }
  pts.push('Z');
  return pts.join(' ');
}

/**
 * Renders decorative architectural city buildings inside one of the 4 corner 120x120 districts
 */
const CityArchitectureArt: React.FC<{
  originX: number;
  originY: number;
  palette: 'gold' | 'crimson' | 'amethyst' | 'emerald';
  active?: boolean;
  isTurn?: boolean;
  slots?: Array<{ cx: number; cy: number; numeral: string }>;
}> = ({ originX, originY, palette, active = false, isTurn = false, slots = [] }) => {
  const colors = {
    gold: {
      frameOuter: '#C6922B',
      frameInner: '#F5D376',
      groundA: '#543C18',
      groundB: '#2D200D',
      roofA: '#D99B26',
      roofB: '#9A6313',
      wall: '#3E2B14',
      plaza: '#382914',
      rimGlow: '#FACC15',
      slotFill: '#1B140A',
      slotStroke: '#FACC15',
    },
    crimson: {
      frameOuter: '#A83232',
      frameInner: '#F38B7E',
      groundA: '#4C1B1E',
      groundB: '#260E10',
      roofA: '#C73A3A',
      roofB: '#851F24',
      wall: '#3A171A',
      plaza: '#311316',
      rimGlow: '#F87171',
      slotFill: '#1A0B0D',
      slotStroke: '#F87171',
    },
    amethyst: {
      frameOuter: '#6D528C',
      frameInner: '#B79FD1',
      groundA: '#352A44',
      groundB: '#1E1729',
      roofA: '#7A5EA0',
      roofB: '#4E396B',
      wall: '#2A2136',
      plaza: '#241C30',
      rimGlow: '#A78BFA',
      slotFill: '#171220',
      slotStroke: '#9E83C4',
    },
    emerald: {
      frameOuter: '#357862',
      frameInner: '#82C9AE',
      groundA: '#1E3D33',
      groundB: '#122620',
      roofA: '#3F8C73',
      roofB: '#245848',
      wall: '#18322A',
      plaza: '#152A23',
      rimGlow: '#34D399',
      slotFill: '#0F1F1A',
      slotStroke: '#6BB89C',
    },
  }[palette];

  return (
    <g>
      {/* Outer beveled city walls / district foundation */}
      <rect
        x={originX + 2}
        y={originY + 2}
        width={116}
        height={116}
        rx={6}
        fill={colors.groundB}
        stroke={colors.frameOuter}
        strokeWidth={active ? 2.4 : 1.5}
      />

      {/* Inner textured stone district courtyard */}
      <rect
        x={originX + 6}
        y={originY + 6}
        width={108}
        height={108}
        rx={4}
        fill={colors.groundA}
        stroke={colors.frameInner}
        strokeWidth={0.7}
        strokeOpacity={active ? 0.7 : 0.38}
      />

      {/* Subtle architectural cobblestone grid inside city walls */}
      <path
        d={`M${originX + 6},${originY + 60} H${originX + 114} M${originX + 60},${originY + 6} V${originY + 114}`}
        stroke="#000000"
        strokeOpacity="0.28"
        strokeWidth="3"
      />
      <path
        d={`M${originX + 6},${originY + 60} H${originX + 114} M${originX + 60},${originY + 6} V${originY + 114}`}
        stroke={colors.frameInner}
        strokeOpacity="0.18"
        strokeWidth="0.7"
        strokeDasharray="2.5 2.5"
      />

      {/* Corner architectural rooftops, industrial towers, cathedral spires & factory chimneys */}
      {/* Top-Left building cluster */}
      <g opacity={active ? 0.92 : 0.78}>
        <rect x={originX + 9} y={originY + 9} width={16} height={10} rx={1.2} fill={colors.wall} stroke="#140D08" strokeWidth={0.6} />
        <polygon points={`${originX + 9},${originY + 14} ${originX + 17},${originY + 9} ${originX + 25},${originY + 14}`} fill={colors.roofA} />
        <rect x={originX + 11} y={originY + 15} width={4} height={3} fill="#FFE9A8" fillOpacity="0.45" />
        <rect x={originX + 19} y={originY + 15} width={4} height={3} fill="#FFE9A8" fillOpacity="0.35" />

        {/* Top-Right miniature tower / dome */}
        <rect x={originX + 95} y={originY + 9} width={15} height={11} rx={1.2} fill={colors.wall} stroke="#140D08" strokeWidth={0.6} />
        <circle cx={originX + 102.5} cy={originY + 14.5} r={4.2} fill={colors.roofA} stroke={colors.frameInner} strokeWidth={0.5} />
        <circle cx={originX + 102.5} cy={originY + 14.5} r={1.6} fill={colors.frameInner} />

        {/* Bottom-Left foundry / guildhall */}
        <rect x={originX + 9} y={originY + 99} width={17} height={11} rx={1.2} fill={colors.wall} stroke="#140D08" strokeWidth={0.6} />
        <rect x={originX + 10.5} y={originY + 100.5} width={14} height={4} fill={colors.roofB} />
        <circle cx={originX + 13} cy={originY + 107} r={1.5} fill="#0F0B08" stroke={colors.frameInner} strokeWidth={0.4} />
        <circle cx={originX + 21} cy={originY + 107} r={1.5} fill="#0F0B08" stroke={colors.frameInner} strokeWidth={0.4} />

        {/* Bottom-Right arched viaduct / hall */}
        <rect x={originX + 94} y={originY + 99} width={17} height={11} rx={1.2} fill={colors.wall} stroke="#140D08" strokeWidth={0.6} />
        <polygon points={`${originX + 94},${originY + 104} ${originX + 102.5},${originY + 99} ${originX + 111},${originY + 104}`} fill={colors.roofA} />
        <rect x={originX + 97} y={originY + 105.5} width={11} height={3} rx={0.6} fill={colors.roofB} />

        {/* Mid-edge bastion details */}
        <rect x={originX + 51} y={originY + 8} width={18} height={6} rx={1.2} fill={colors.roofB} stroke={colors.frameInner} strokeWidth={0.45} />
        <rect x={originX + 51} y={originY + 106} width={18} height={6} rx={1.2} fill={colors.roofB} stroke={colors.frameInner} strokeWidth={0.45} />
        <rect x={originX + 8} y={originY + 51} width={6} height={18} rx={1.2} fill={colors.roofB} stroke={colors.frameInner} strokeWidth={0.45} />
        <rect x={originX + 106} y={originY + 51} width={6} height={18} rx={1.2} fill={colors.roofB} stroke={colors.frameInner} strokeWidth={0.45} />
      </g>

      {/* Central octagonal city courtyard */}
      <polygon
        points={`
          ${originX + 26},${originY + 18}
          ${originX + 94},${originY + 18}
          ${originX + 102},${originY + 26}
          ${originX + 102},${originY + 94}
          ${originX + 94},${originY + 102}
          ${originX + 26},${originY + 102}
          ${originX + 18},${originY + 94}
          ${originX + 18},${originY + 26}
        `}
        fill={colors.plaza}
        stroke={colors.frameOuter}
        strokeWidth={active ? 1.4 : 0.9}
      />

      {/* Decorative central emblem for inactive neutral cities (Amethyst & Emerald districts) */}
      {!active && (
        <g opacity="0.82">
          <circle
            cx={originX + 60}
            cy={originY + 60}
            r={24}
            fill={colors.groundB}
            stroke={colors.frameOuter}
            strokeWidth={1.2}
          />
          <path
            d={buildCogPath(originX + 60, originY + 60, 17, 13.5, 10)}
            fill={colors.roofB}
            stroke={colors.frameInner}
            strokeWidth={0.6}
          />
          <circle cx={originX + 60} cy={originY + 60} r={8.5} fill={colors.groundB} stroke={colors.frameInner} strokeWidth={0.7} />
          {/* Mini architectural cathedral/harbor silhouette */}
          {palette === 'amethyst' ? (
            <path
              d={`M${originX + 55},${originY + 64} V${originY + 58} L${originX + 57.5},${originY + 54} L${originX + 60},${originY + 58} L${originX + 60},${originY + 52} L${originX + 62.5},${originY + 58} L${originX + 65},${originY + 58} V${originY + 64} Z`}
              fill={colors.frameInner}
            />
          ) : (
            <path
              d={`M${originX + 54},${originY + 63} H${originX + 66} M${originX + 56},${originY + 63} V${originY + 56} L${originX + 60},${originY + 53} L${originX + 64},${originY + 56} V${originY + 63} Z`}
              fill={colors.frameInner}
            />
          )}
        </g>
      )}

      {/* Metallic corner bolts */}
      {[
        [originX + 5.5, originY + 5.5],
        [originX + 114.5, originY + 5.5],
        [originX + 5.5, originY + 114.5],
        [originX + 114.5, originY + 114.5],
      ].map(([bx, by], idx) => (
        <circle
          key={idx}
          cx={bx}
          cy={by}
          r={1.7}
          fill={colors.frameInner}
          stroke="#1A120B"
          strokeWidth={0.5}
        />
      ))}

      {/* Active turn subtle luminous bevel */}
      {active && isTurn && (
        <rect
          x={originX + 2}
          y={originY + 2}
          width={116}
          height={116}
          rx={6}
          fill="none"
          stroke={colors.rimGlow}
          strokeWidth={2.2}
          strokeOpacity={0.9}
        />
      )}

      {/* 4 Recessed Pawn Docking Pads */}
      {slots.map((slot, idx) => (
        <g key={idx}>
          <circle
            cx={slot.cx}
            cy={slot.cy}
            r={12.4}
            fill={colors.groundB}
            stroke={colors.frameOuter}
            strokeWidth={1.1}
          />
          <circle
            cx={slot.cx}
            cy={slot.cy}
            r={9.8}
            fill={colors.slotFill}
            stroke={colors.slotStroke}
            strokeWidth={0.9}
            strokeOpacity={0.85}
          />
          <circle
            cx={slot.cx}
            cy={slot.cy}
            r={7.2}
            fill="none"
            stroke={colors.frameInner}
            strokeWidth={0.45}
            strokeDasharray="1.8 1.8"
            strokeOpacity={0.45}
          />
          <text
            x={slot.cx}
            y={slot.cy + 2.2}
            textAnchor="middle"
            fontSize="6.2"
            fontWeight="700"
            fill={colors.frameInner}
            fillOpacity="0.38"
          >
            {slot.numeral}
          </text>
        </g>
      ))}
    </g>
  );
};

/**
 * Physical 3D-sculpted tabletop board game token with bevelled metallic rim and ground shadow
 */
const PhysicalPawnPiece: React.FC<{
  side: LudoSide;
  pawnIndex: number;
  movable: boolean;
  hopTick: number;
}> = ({ side, pawnIndex, movable, hopTick }) => {
  const isGold = side === 'gold';

  return (
    <div className="relative flex h-full w-full items-center justify-center">
      {/* Ground drop shadow projected onto the illustrated map */}
      <span
        key={`sh-${hopTick}`}
        className={`pointer-events-none absolute -bottom-[14%] left-[8%] h-[42%] w-[88%] rounded-full bg-black/75 blur-[2px] ${
          hopTick > 0 ? 'animate-ludo-shadow-hop' : ''
        }`}
      />

      {/* Movable target halo ring */}
      {movable && (
        <span
          className={`pointer-events-none absolute -inset-[22%] animate-ping rounded-full ${
            isGold ? 'bg-[#FACC15]/45' : 'bg-red-400/45'
          }`}
        />
      )}

      {/* Sculpted physical piece body (hops on hopTick change) */}
      <div
        key={`hop-${hopTick}`}
        className={`relative flex h-full w-full items-center justify-center ${
          hopTick > 0 ? 'animate-ludo-hop' : ''
        }`}
      >
        <svg viewBox="0 0 40 40" className="h-full w-full overflow-visible drop-shadow-[0_3px_4px_rgba(0,0,0,0.85)]">
          <defs>
            <radialGradient id={`pawnBase-${side}-${pawnIndex}`} cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor={isGold ? '#FFF7C2' : '#FECACA'} />
              <stop offset="38%" stopColor={isGold ? '#FACC15' : '#EF4444'} />
              <stop offset="78%" stopColor={isGold ? '#B45309' : '#991B1B'} />
              <stop offset="100%" stopColor={isGold ? '#5C2D05' : '#450A0A'} />
            </radialGradient>
            <linearGradient id={`pawnRim-${side}-${pawnIndex}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isGold ? '#FEF08A' : '#FCA5A5'} />
              <stop offset="100%" stopColor={isGold ? '#713F12' : '#450A0A'} />
            </linearGradient>
          </defs>

          {/* Lower chamfered base thickness */}
          <ellipse
            cx="20"
            cy="23.2"
            rx="16.4"
            ry="14.5"
            fill={isGold ? '#5C3508' : '#4A0C0E'}
          />

          {/* Main beveled token body */}
          <circle
            cx="20"
            cy="19.2"
            r="16.2"
            fill={`url(#pawnBase-${side}-${pawnIndex})`}
            stroke={`url(#pawnRim-${side}-${pawnIndex})`}
            strokeWidth="2.2"
          />

          {/* Recessed inner milled brass/iron ring */}
          <circle
            cx="20"
            cy="19.2"
            r="11.6"
            fill={isGold ? '#2D1D06' : '#2C090C'}
            fillOpacity="0.34"
            stroke={isGold ? '#FEF9C3' : '#FEE2E2'}
            strokeWidth="1.1"
            strokeOpacity="0.72"
          />

          {/* Top-left glossy specular arc */}
          <path
            d="M11 13.5 A11 11 0 0 1 25 10.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeOpacity="0.62"
          />

          {/* Crisp embossed numeral */}
          <text
            x="20"
            y="23.4"
            textAnchor="middle"
            fontSize="13.5"
            fontWeight="900"
            fill={isGold ? '#1A1103' : '#FFFFFF'}
            style={{
              textShadow: isGold ? '0 1px 0 rgba(255,250,210,0.65)' : '0 1px 2px rgba(0,0,0,0.8)',
            }}
          >
            {pawnIndex + 1}
          </text>
        </svg>
      </div>
    </div>
  );
};

export const LudoEuroBoard: React.FC<LudoEuroBoardProps> = ({
  topPlayerSide,
  bottomPlayerSide,
  currentTurn,
  isBoardFlipped,
  renderedPawns,
  previewTargetView,
  hoveredPawnIndex,
  onHoverPawn,
  onSelectPawn,
  overlay,
}) => {
  const mapCoordForView = (coord: LudoCoord): LudoCoord => {
    if (!isBoardFlipped) return coord;
    return { row: 14 - coord.row, col: 14 - coord.col };
  };

  // Precompute track segment lines + railway sleepers connecting every adjacent square
  const trackConnectors = useMemo(() => {
    const segments: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (let i = 0; i < LUDO_MAIN_TRACK.length; i++) {
      const a = toMapXY(mapCoordForView(LUDO_MAIN_TRACK[i]));
      const b = toMapXY(mapCoordForView(LUDO_MAIN_TRACK[(i + 1) % LUDO_MAIN_TRACK.length]));
      segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
    return segments;
  }, [isBoardFlipped]);

  // Decorative border track notches (Eurogame brass scoring/cog rim like Nucleum)
  const rimNotches = useMemo(() => {
    const items: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 24; i++) {
      const offset = 16 + i * 12.6;
      items.push({ x: offset, y: 6 }); // top
      items.push({ x: offset, y: 318 }); // bottom
      items.push({ x: 6, y: offset }); // left
      items.push({ x: 318, y: offset }); // right
    }
    return items;
  }, []);

  const numerals = ['I', 'II', 'III', 'IV'];

  const bottomLeftSlots = LUDO_BASE_SLOTS[bottomPlayerSide].map((raw, idx) => {
    const p = toMapXY(mapCoordForView(raw));
    return { cx: p.x, cy: p.y, numeral: numerals[idx] };
  });

  const topRightSlots = LUDO_BASE_SLOTS[topPlayerSide].map((raw, idx) => {
    const p = toMapXY(mapCoordForView(raw));
    return { cx: p.x, cy: p.y, numeral: numerals[idx] };
  });

  // Convert 150-unit pawn percentages cleanly into the 324-unit outer board coordinate space
  const rimPct = (RIM / (MAP_SIZE + RIM * 2)) * 100;
  const mapPctSpan = (MAP_SIZE / (MAP_SIZE + RIM * 2)) * 100;

  return (
    <div className="ludo-cardboard-slab relative aspect-square w-full max-w-[min(94vw,600px)] select-none overflow-hidden rounded-[18px] border-2 border-[#7C6342] bg-[#2D2218]">
      <svg
        viewBox="0 0 324 324"
        className="h-full w-full"
        aria-label="Ludo 1x1 Eurogame Map Board"
      >
        <defs>
          {/* Cardboard brass/parchment rim gradient */}
          <linearGradient id="euroRimGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#65513A" />
            <stop offset="48%" stopColor="#463727" />
            <stop offset="100%" stopColor="#2B2117" />
          </linearGradient>

          {/* Rich topographic forest/meadow terrain gradient */}
          <radialGradient id="topoTerrainGrad" cx="48%" cy="44%" r="68%">
            <stop offset="0%" stopColor="#5C7C46" />
            <stop offset="42%" stopColor="#446338" />
            <stop offset="78%" stopColor="#314B2B" />
            <stop offset="100%" stopColor="#233720" />
          </radialGradient>

          {/* Stone junction tile bevel */}
          <linearGradient id="stoneTileGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#EFE4CA" />
            <stop offset="60%" stopColor="#D7C7A5" />
            <stop offset="100%" stopColor="#B8A37E" />
          </linearGradient>

          {/* Safe gear station brass tile */}
          <linearGradient id="safeGearTileGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#534022" />
            <stop offset="50%" stopColor="#382A16" />
            <stop offset="100%" stopColor="#241B0E" />
          </linearGradient>

          {/* Gold home stretch gradient */}
          <linearGradient id="goldStretchGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#EAB308" />
            <stop offset="50%" stopColor="#B47B12" />
            <stop offset="100%" stopColor="#7C4E09" />
          </linearGradient>

          {/* Crimson home stretch gradient */}
          <linearGradient id="crimsonStretchGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#DC2626" />
            <stop offset="50%" stopColor="#991B1B" />
            <stop offset="100%" stopColor="#641216" />
          </linearGradient>

          {/* Subtle organic paper grain filter */}
          <filter id="softBoardShadow" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="1.4" stdDeviation="1.2" floodColor="#000000" floodOpacity="0.55" />
          </filter>
        </defs>

        {/* 1. THICK CARDBOARD PERIMETER FRAME */}
        <rect x="0" y="0" width="324" height="324" fill="url(#euroRimGrad)" />
        <rect x="2" y="2" width="320" height="320" rx="6" fill="none" stroke="#9B7F56" strokeWidth="0.9" strokeOpacity="0.55" />
        <rect x="10.5" y="10.5" width="303" height="303" rx="2" fill="#18130D" stroke="#A68859" strokeWidth="1.2" />

        {/* Engraved Eurogame Rim Notches & Brass Rivets */}
        {rimNotches.map((n, idx) => (
          <circle
            key={idx}
            cx={n.x}
            cy={n.y}
            r={idx % 4 === 0 ? 2.1 : 1.3}
            fill={idx % 4 === 0 ? '#D8B36A' : '#7D6647'}
            stroke="#1C140C"
            strokeWidth="0.45"
          />
        ))}
        {/* 4 Heavy Corner Brass Plates */}
        {[
          [6, 6],
          [318, 6],
          [6, 318],
          [318, 318],
        ].map(([cx, cy], idx) => (
          <g key={`corner-${idx}`}>
            <circle cx={cx} cy={cy} r={4.2} fill="#B88E44" stroke="#24190E" strokeWidth="0.8" />
            <circle cx={cx} cy={cy} r={1.6} fill="#F5DC9A" />
          </g>
        ))}

        {/* 2. ILLUSTRATED TOPOGRAPHIC LANDSCAPE BASE (300x300 inside RIM) */}
        <g>
          <rect x={RIM} y={RIM} width={MAP_SIZE} height={MAP_SIZE} fill="url(#topoTerrainGrad)" />

          {/* Rolling Green Highlands, Valleys & Elevation Contours */}
          <path
            d="M12,135 Q55,115 102,148 T195,140 T312,158 V205 Q250,192 185,212 T72,194 T12,188 Z"
            fill="#567841"
            fillOpacity="0.45"
          />
          <path
            d="M122,12 Q145,58 132,115 T168,210 T140,312 H198 Q186,255 205,190 T182,82 T196,12 Z"
            fill="#65884C"
            fillOpacity="0.34"
          />

          {/* Topographic Elevation Contour Lines */}
          <g fill="none" stroke="#9DC07A" strokeOpacity="0.24" strokeWidth="0.75">
            <path d="M12,145 Q62,130 112,152 T218,146 T312,162" />
            <path d="M12,175 Q74,162 128,180 T242,172 T312,186" />
            <path d="M135,12 Q154,68 142,132 T162,248 T148,312" />
            <path d="M178,12 Q164,74 180,140 T166,254 T182,312" />
          </g>

          {/* Winding River Cutting Under the Railway Arms */}
          <path
            d="M12,162 C64,148 92,178 136,162 C172,149 208,176 254,158 C278,148 296,154 312,166"
            fill="none"
            stroke="#B6A378"
            strokeWidth="10.5"
            strokeOpacity="0.38"
            strokeLinecap="round"
          />
          <path
            d="M12,162 C64,148 92,178 136,162 C172,149 208,176 254,158 C278,148 296,154 312,166"
            fill="none"
            stroke="#2B6070"
            strokeWidth="7"
            strokeOpacity="0.72"
            strokeLinecap="round"
          />
          <path
            d="M12,162 C64,148 92,178 136,162 C172,149 208,176 254,158 C278,148 296,154 312,166"
            fill="none"
            stroke="#6BB0C2"
            strokeWidth="1.6"
            strokeOpacity="0.5"
            strokeDasharray="6 6"
          />

          {/* Subtle Stylized Pine/Oak Tree Clusters along the Green Arms */}
          {[
            [134, 134],
            [190, 134],
            [134, 190],
            [190, 190],
            [38, 152],
            [92, 174],
            [230, 150],
            [284, 174],
            [152, 42],
            [174, 96],
            [150, 228],
            [174, 282],
          ].map(([tx, ty], i) => (
            <g key={`tree-${i}`} opacity="0.55">
              <circle cx={tx + 1} cy={ty + 1.4} r="3.4" fill="#142313" />
              <circle cx={tx} cy={ty} r="3.1" fill="#2A4D28" />
              <circle cx={tx - 0.8} cy={ty - 0.8} r="1.4" fill="#5A8749" />
            </g>
          ))}
        </g>

        {/* 3. RAILWAY BED & WOODEN TIES CONNECTING EVERY PATH TILE */}
        <g>
          {/* Ballast gravel bed */}
          {trackConnectors.map((seg, i) => (
            <line
              key={`bed-${i}`}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="#4B3E2E"
              strokeWidth="9"
              strokeLinecap="round"
              strokeOpacity="0.82"
            />
          ))}
          {/* Wooden sleepers / ties */}
          {trackConnectors.map((seg, i) => (
            <line
              key={`tie-${i}`}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="#241910"
              strokeWidth="6.2"
              strokeDasharray="1.8 2.8"
            />
          ))}
          {/* Twin steel rails */}
          {trackConnectors.map((seg, i) => (
            <line
              key={`rail-${i}`}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="#B5AA92"
              strokeWidth="2.8"
              strokeOpacity="0.72"
            />
          ))}
          {trackConnectors.map((seg, i) => (
            <line
              key={`rail-in-${i}`}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="#3A3126"
              strokeWidth="1.2"
            />
          ))}
        </g>

        {/* 4. FOUR THEMATIC ILLUSTRATED ARCHITECTURAL CITIES (CORNER 6x6 QUADRANTS) */}
        {/* Top-Left Neutral Imperial Quarter (Amethyst) */}
        <CityArchitectureArt originX={RIM} originY={RIM} palette="amethyst" />

        {/* Bottom-Right Neutral Harbor Quarter (Emerald) */}
        <CityArchitectureArt originX={RIM + 180} originY={RIM + 180} palette="emerald" />

        {/* Bottom-Left Active Player City (Always YOUR side) */}
        <CityArchitectureArt
          originX={RIM}
          originY={RIM + 180}
          palette={bottomPlayerSide === 'gold' ? 'gold' : 'crimson'}
          active
          isTurn={currentTurn === bottomPlayerSide}
          slots={bottomLeftSlots}
        />

        {/* Top-Right Active Opponent City (Always OPPONENT side) */}
        <CityArchitectureArt
          originX={RIM + 180}
          originY={RIM}
          palette={topPlayerSide === 'gold' ? 'gold' : 'crimson'}
          active
          isTurn={currentTurn === topPlayerSide}
          slots={topRightSlots}
        />

        {/* 5. 52 PERIMETER TRACK STATIONS & JUNCTION TILES */}
        {LUDO_MAIN_TRACK.map((rawCoord, trackIdx) => {
          const viewC = mapCoordForView(rawCoord);
          const x = RIM + viewC.col * CELL;
          const y = RIM + viewC.row * CELL;
          const cx = x + CELL / 2;
          const cy = y + CELL / 2;

          const isGoldStart = trackIdx === 0;
          const isCrimsonStart = trackIdx === 26;
          const isStar = LUDO_STAR_TRACK_INDICES.has(trackIdx);

          const tileFill = isGoldStart
            ? 'url(#goldStretchGrad)'
            : isCrimsonStart
              ? 'url(#crimsonStretchGrad)'
              : isStar
                ? 'url(#safeGearTileGrad)'
                : 'url(#stoneTileGrad)';

          const tileStroke = isGoldStart
            ? '#FEF08A'
            : isCrimsonStart
              ? '#FCA5A5'
              : isStar
                ? '#D4AF37'
                : '#685942';

          return (
            <g key={`track-${trackIdx}`}>
              {/* Drop shadow of tile plate */}
              <rect
                x={x + 1.6}
                y={y + 2.1}
                width={CELL - 3.2}
                height={CELL - 3.2}
                rx={3.2}
                fill="#0C0A08"
                fillOpacity="0.45"
              />
              {/* Main embossed station/path tile */}
              <rect
                x={x + 1.5}
                y={y + 1.5}
                width={CELL - 3}
                height={CELL - 3}
                rx={3}
                fill={tileFill}
                stroke={tileStroke}
                strokeWidth={isGoldStart || isCrimsonStart || isStar ? 1.2 : 0.8}
              />
              {/* Inner highlight hairline */}
              <rect
                x={x + 2.7}
                y={y + 2.7}
                width={CELL - 5.4}
                height={CELL - 5.4}
                rx={1.8}
                fill="none"
                stroke="#FFFFFF"
                strokeOpacity={isGoldStart || isCrimsonStart || isStar ? 0.25 : 0.45}
                strokeWidth="0.45"
              />

              {/* Safe Station Embossed Brass Cogwheel / Departure Emblem */}
              {(isStar || isGoldStart || isCrimsonStart) && (
                <g>
                  <path
                    d={buildCogPath(cx, cy, 6.2, 4.6, 8)}
                    fill={
                      isGoldStart
                        ? '#FEF08A'
                        : isCrimsonStart
                          ? '#FECACA'
                          : '#D9AE4E'
                    }
                    stroke="#1D1409"
                    strokeWidth="0.55"
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={2.5}
                    fill={isGoldStart ? '#713F12' : isCrimsonStart ? '#7F1D1D' : '#241B0E'}
                    stroke="#FFF2C2"
                    strokeWidth="0.45"
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={1.0}
                    fill={isGoldStart ? '#FACC15' : isCrimsonStart ? '#F87171' : '#FDE047'}
                  />
                </g>
              )}

              {/* Subtle stone waypoint rivet on regular tiles */}
              {!isStar && !isGoldStart && !isCrimsonStart && (
                <circle cx={cx} cy={cy} r={1.8} fill="#7B6A50" fillOpacity="0.42" />
              )}
            </g>
          );
        })}

        {/* 6. GOLD & CRIMSON ELEVATED HOME STRETCH RAILWAYS (5 squares each) */}
        {LUDO_HOME_STRETCH.gold.map((rawCoord, idx) => {
          const c = mapCoordForView(rawCoord);
          const x = RIM + c.col * CELL;
          const y = RIM + c.row * CELL;
          return (
            <g key={`hg-${idx}`}>
              <rect x={x + 1.5} y={y + 2} width={CELL - 3} height={CELL - 3} rx={3} fill="#0F0B05" fillOpacity="0.5" />
              <rect
                x={x + 1.5}
                y={y + 1.5}
                width={CELL - 3}
                height={CELL - 3}
                rx={3}
                fill="url(#goldStretchGrad)"
                stroke="#FEF08A"
                strokeWidth="1.05"
              />
              {/* Recessed golden rail diamond */}
              <polygon
                points={`${x + 10},${y + 5.5} ${x + 14.5},${y + 10} ${x + 10},${y + 14.5} ${x + 5.5},${y + 10}`}
                fill="#3E2504"
                fillOpacity="0.42"
                stroke="#FEF9C3"
                strokeWidth="0.55"
              />
            </g>
          );
        })}

        {LUDO_HOME_STRETCH.crimson.map((rawCoord, idx) => {
          const c = mapCoordForView(rawCoord);
          const x = RIM + c.col * CELL;
          const y = RIM + c.row * CELL;
          return (
            <g key={`hc-${idx}`}>
              <rect x={x + 1.5} y={y + 2} width={CELL - 3} height={CELL - 3} rx={3} fill="#140608" fillOpacity="0.5" />
              <rect
                x={x + 1.5}
                y={y + 1.5}
                width={CELL - 3}
                height={CELL - 3}
                rx={3}
                fill="url(#crimsonStretchGrad)"
                stroke="#FCA5A5"
                strokeWidth="1.05"
              />
              {/* Recessed ruby rail diamond */}
              <polygon
                points={`${x + 10},${y + 5.5} ${x + 14.5},${y + 10} ${x + 10},${y + 14.5} ${x + 5.5},${y + 10}`}
                fill="#2C0609"
                fillOpacity="0.48"
                stroke="#FEE2E2"
                strokeWidth="0.55"
              />
            </g>
          );
        })}

        {/* 7. CENTRAL GRAND CITADEL / FINISH SANCTUARY (3x3 center: 132..192) */}
        <g filter="url(#softBoardShadow)">
          {/* Outer brass foundation */}
          <rect
            x={RIM + 120}
            y={RIM + 120}
            width={60}
            height={60}
            rx={4}
            fill="#1A1510"
            stroke="#D4AF37"
            strokeWidth="1.6"
          />

          {/* Top approach triangle (Opponent side) */}
          <polygon
            points={`${RIM + 122},${RIM + 122} ${RIM + 178},${RIM + 122} ${RIM + 150},${RIM + 150}`}
            fill={topPlayerSide === 'crimson' ? '#8C1D24' : '#9A6712'}
            stroke="#E5C169"
            strokeWidth="0.7"
          />
          {/* Bottom approach triangle (Your side) */}
          <polygon
            points={`${RIM + 122},${RIM + 178} ${RIM + 178},${RIM + 178} ${RIM + 150},${RIM + 150}`}
            fill={bottomPlayerSide === 'gold' ? '#B87E14' : '#8C1D24'}
            stroke="#E5C169"
            strokeWidth="0.7"
          />
          {/* Left neutral triangle (Amethyst) */}
          <polygon
            points={`${RIM + 122},${RIM + 122} ${RIM + 122},${RIM + 178} ${RIM + 150},${RIM + 150}`}
            fill="#3B2D4E"
            stroke="#8E76AD"
            strokeWidth="0.6"
          />
          {/* Right neutral triangle (Emerald) */}
          <polygon
            points={`${RIM + 178},${RIM + 122} ${RIM + 178},${RIM + 178} ${RIM + 150},${RIM + 150}`}
            fill="#234A3D"
            stroke="#6BB297"
            strokeWidth="0.6"
          />

          {/* Grand Central Brass Medallion & Sovereign Crown */}
          <path
            d={buildCogPath(RIM + 150, RIM + 150, 18, 14.5, 12)}
            fill="#B8892D"
            stroke="#24170A"
            strokeWidth="0.9"
          />
          <circle
            cx={RIM + 150}
            cy={RIM + 150}
            r={12.5}
            fill="#1B150E"
            stroke="#FDE047"
            strokeWidth="1.3"
          />
          <text
            x={RIM + 150}
            y={RIM + 154.6}
            textAnchor="middle"
            fontSize="13.5"
            fill="#FACC15"
            fontWeight="bold"
          >
            ♛
          </text>
        </g>

        {/* 8. DESTINATION TARGET BEACON (when hovering/focusing a movable pawn) */}
        {previewTargetView && (
          <g>
            <rect
              x={RIM + previewTargetView.col * CELL + 1.2}
              y={RIM + previewTargetView.row * CELL + 1.2}
              width={CELL - 2.4}
              height={CELL - 2.4}
              rx={3.5}
              fill="rgba(250,204,21,0.34)"
              stroke="#FEF08A"
              strokeWidth="2.1"
            />
            <circle
              cx={RIM + previewTargetView.col * CELL + CELL / 2}
              cy={RIM + previewTargetView.row * CELL + CELL / 2}
              r={4.2}
              fill="#FEF08A"
              fillOpacity="0.9"
            />
          </g>
        )}
      </svg>

      {/* 9. INTERACTIVE 3D PHYSICAL PAWN OVERLAY */}
      <div className="pointer-events-none absolute inset-0">
        {renderedPawns.map((p) => {
          const leftPct = rimPct + (p.xPct / 100) * mapPctSpan;
          const topPct = rimPct + (p.yPct / 100) * mapPctSpan;
          const isHovered = p.movable && hoveredPawnIndex === p.pawnIndex;

          return (
            <button
              key={`${p.side}-${p.pawnIndex}`}
              type="button"
              disabled={!p.movable}
              onMouseEnter={() => p.movable && onHoverPawn(p.pawnIndex)}
              onMouseLeave={() => onHoverPawn(null)}
              onFocus={() => p.movable && onHoverPawn(p.pawnIndex)}
              onBlur={() => onHoverPawn(null)}
              onClick={() => onSelectPawn(p.pawnIndex)}
              aria-label={`${p.side} pawn ${p.pawnIndex + 1}`}
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                transform: `translate(-50%, -50%) scale(${
                  isHovered ? p.scale * 1.24 : p.movable ? p.scale * 1.12 : p.scale
                })`,
              }}
              className={`absolute flex h-[6.7%] w-[6.7%] min-h-[26px] min-w-[26px] items-center justify-center rounded-full transition-[left,top,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FEF08A] ${
                p.movable
                  ? 'pointer-events-auto z-20 cursor-pointer'
                  : 'pointer-events-none z-10'
              }`}
            >
              <PhysicalPawnPiece
                side={p.side}
                pawnIndex={p.pawnIndex}
                movable={p.movable}
                hopTick={p.hopTick}
              />
            </button>
          );
        })}
      </div>

      {/* Victory or Match Overlay */}
      {overlay}
    </div>
  );
};
