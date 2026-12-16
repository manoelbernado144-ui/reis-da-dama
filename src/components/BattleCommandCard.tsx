import React from 'react';
import {
  BC_CARD_CATALOG,
  type CardId,
  type HandCard,
} from '../lib/battleCommandEngine';

interface BattleCommandCardProps {
  card: HandCard;
  playable: boolean;
  selected: boolean;
  compact?: boolean;
  label: string;
  subtitle: string;
  onSelect: () => void;
  onDragStartCard: () => void;
  onDragEndCard: () => void;
}

function CardArtwork({ cardId, accent }: { cardId: CardId; accent: string }) {
  switch (cardId) {
    case 'infantry':
      return (
        <svg viewBox="0 0 64 46" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="bcInfBg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1e3a5f" />
              <stop offset="100%" stopColor="#0c1522" />
            </linearGradient>
          </defs>
          <rect width="64" height="46" rx="4" fill="url(#bcInfBg)" />
          <path d="M0 36 L64 36 L64 46 L0 46 Z" fill="#1b2419" />
          {/* 3 Tactical Infantry Silhouettes */}
          <g fill="#cbd5e1" stroke="#0f172a" strokeWidth="0.9">
            <circle cx="17" cy="18" r="3.6" />
            <path d="M12 36 L14 23 L20 23 L22 36 Z" />
            <rect x="19" y="24" width="11" height="2" rx="1" fill={accent} />
            <circle cx="47" cy="18" r="3.6" />
            <path d="M42 36 L44 23 L50 23 L52 36 Z" />
            <rect x="49" y="24" width="10" height="2" rx="1" fill={accent} />
            <circle cx="32" cy="14" r="4.4" fill="#f8fafc" />
            <path d="M26 37 L28 20 L36 20 L38 37 Z" fill="#e2e8f0" />
            <rect x="34" y="22" width="15" height="2.4" rx="1" fill={accent} />
          </g>
        </svg>
      );
    case 'sniper':
      return (
        <svg viewBox="0 0 64 46" className="w-full h-full" aria-hidden="true">
          <rect width="64" height="46" rx="4" fill="#0d221c" />
          <circle cx="32" cy="23" r="15" fill="none" stroke={accent} strokeWidth="1.5" strokeDasharray="4 2" />
          <circle cx="32" cy="23" r="7" fill="none" stroke={accent} strokeWidth="1.2" />
          <line x1="12" y1="23" x2="52" y2="23" stroke={accent} strokeWidth="1" />
          <line x1="32" y1="4" x2="32" y2="42" stroke={accent} strokeWidth="1" />
          <circle cx="32" cy="23" r="2.2" fill="#ef4444" />
        </svg>
      );
    case 'artillery':
      return (
        <svg viewBox="0 0 64 46" className="w-full h-full" aria-hidden="true">
          <rect width="64" height="46" rx="4" fill="#27150b" />
          <path d="M0 37 L64 37 L64 46 L0 46 Z" fill="#1c1410" />
          {/* Howitzer cannon silhouette */}
          <path d="M12 37 L28 28 L34 31 L18 37 Z" fill="#64748b" />
          <rect x="27" y="19" width="26" height="5" rx="1.5" transform="rotate(-24 27 19)" fill="#cbd5e1" />
          <circle cx="29" cy="32" r="7.5" fill="#1e293b" stroke="#94a3b8" strokeWidth="2" />
          <circle cx="29" cy="32" r="2.2" fill={accent} />
          <circle cx="54" cy="11" r="4" fill={accent} opacity="0.85" />
        </svg>
      );
    case 'tank':
      return (
        <svg viewBox="0 0 64 46" className="w-full h-full" aria-hidden="true">
          <rect width="64" height="46" rx="4" fill="#211b0d" />
          <path d="M0 37 L64 37 L64 46 L0 46 Z" fill="#181612" />
          {/* Heavy armored tank profile */}
          <rect x="11" y="29" width="38" height="9" rx="4.5" fill="#1e293b" stroke="#94a3b8" strokeWidth="1.4" />
          <circle cx="17" cy="33.5" r="2.2" fill="#94a3b8" />
          <circle cx="25" cy="33.5" r="2.2" fill="#94a3b8" />
          <circle cx="33" cy="33.5" r="2.2" fill="#94a3b8" />
          <circle cx="41" cy="33.5" r="2.2" fill="#94a3b8" />
          <path d="M14 29 L19 22 L43 22 L47 29 Z" fill="#64748b" />
          <path d="M21 22 L24 14 L38 14 L41 22 Z" fill={accent} />
          <rect x="38" y="16" width="21" height="3.2" rx="1" fill="#e2e8f0" />
        </svg>
      );
    case 'airstrike':
      return (
        <svg viewBox="0 0 64 46" className="w-full h-full" aria-hidden="true">
          <rect width="64" height="46" rx="4" fill="#2c0b0e" />
          {/* Strike jet + explosion */}
          <path d="M10 10 L36 16 L54 11 L38 22 L42 32 L30 22 L14 26 L22 18 Z" fill="#e2e8f0" />
          <circle cx="46" cy="35" r="8" fill={accent} opacity="0.85" />
          <circle cx="46" cy="35" r="4" fill="#fef08a" />
          <line x1="24" y1="24" x2="43" y2="33" stroke="#fbbf24" strokeWidth="1.5" strokeDasharray="3 2" />
        </svg>
      );
    case 'rapid_advance':
      return (
        <svg viewBox="0 0 64 46" className="w-full h-full" aria-hidden="true">
          <rect width="64" height="46" rx="4" fill="#0b1f2e" />
          <path d="M13 33 L25 23 L13 13" fill="none" stroke={accent} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M27 33 L39 23 L27 13" fill="none" stroke={accent} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M41 33 L53 23 L41 13" fill="none" stroke="#e0f2fe" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'trench_cover':
    default:
      return (
        <svg viewBox="0 0 64 46" className="w-full h-full" aria-hidden="true">
          <rect width="64" height="46" rx="4" fill="#132211" />
          <path
            d="M32 7 L49 13 V24 C49 33 41 39 32 42 C23 39 15 33 15 24 V13 Z"
            fill="#1e3a1e"
            stroke={accent}
            strokeWidth="2.2"
          />
          <path d="M32 14 V34 M22 24 H42" stroke="#ecfccb" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );
  }
}

export const BattleCommandCard: React.FC<BattleCommandCardProps> = ({
  card,
  playable,
  selected,
  compact = false,
  label,
  subtitle,
  onSelect,
  onDragStartCard,
  onDragEndCard,
}) => {
  const def = BC_CARD_CATALOG[card.cardId];
  const isUnit = def.kind === 'unit';

  return (
    <button
      type="button"
      draggable={playable}
      onClick={onSelect}
      onDragStart={(e) => {
        if (!playable) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.setData('text/plain', card.uid);
        onDragStartCard();
      }}
      onDragEnd={onDragEndCard}
      className={`group relative flex flex-col text-left rounded-xl border-2 transition-all duration-150 select-none shrink-0 ${
        compact ? 'w-[96px] sm:w-[114px] p-1.5' : 'w-[112px] sm:w-[128px] p-2'
      } ${
        selected
          ? 'bg-[#1c1a13] border-[#F3D06B] -translate-y-3 shadow-[0_10px_28px_rgba(212,175,55,0.45)] z-20'
          : playable
            ? 'bg-[#13171f] border-[#786538] hover:border-[#D4AF37] hover:-translate-y-1.5 shadow-lg cursor-pointer'
            : 'bg-[#0e1117] border-[#262b36] opacity-55 cursor-not-allowed'
      }`}
    >
      {/* Command Point Cost Crystal Badge */}
      <div
        className={`absolute -top-2 -left-2 w-6 h-6 sm:w-7 sm:h-7 rounded-lg border-2 flex items-center justify-center font-black text-xs tabular-nums shadow-md ${
          playable
            ? 'bg-gradient-to-br from-[#F3D06B] to-[#9E781F] border-[#FFF3C4] text-[#111]'
            : 'bg-[#1e232d] border-[#3d4554] text-zinc-400'
        }`}
      >
        {def.cost}
      </div>

      {/* Card Type Tag */}
      <div className="flex justify-end mb-1">
        <span
          className={`text-[8px] font-black uppercase tracking-wider px-1.5 py-[1px] rounded ${
            isUnit
              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
          }`}
        >
          {isUnit ? 'TROPA' : 'ORDEM'}
        </span>
      </div>

      {/* Illustrated Military Frame */}
      <div className="w-full aspect-[16/11] rounded-md overflow-hidden border border-white/15 bg-black/60 mb-1.5">
        <CardArtwork cardId={card.cardId} accent={def.accentHex} />
      </div>

      {/* Title */}
      <div className="text-[10px] sm:text-[11px] font-black text-[#F5E6B8] leading-tight truncate">
        {label}
      </div>
      <div className="text-[8px] sm:text-[9px] text-zinc-400 leading-tight truncate mb-1.5">
        {subtitle}
      </div>

      {/* Combat Stats Footer */}
      {isUnit ? (
        <div className="mt-auto grid grid-cols-3 gap-1 pt-1 border-t border-white/10 text-center">
          <div className="rounded bg-red-950/70 border border-red-500/30 py-0.5">
            <div className="text-[7px] font-bold text-red-300 leading-none">ATQ</div>
            <div className="text-[10px] font-black text-white leading-tight tabular-nums">
              {def.attack}
            </div>
          </div>
          <div className="rounded bg-emerald-950/70 border border-emerald-500/30 py-0.5">
            <div className="text-[7px] font-bold text-emerald-300 leading-none">VIDA</div>
            <div className="text-[10px] font-black text-white leading-tight tabular-nums">
              {def.hp}
            </div>
          </div>
          <div className="rounded bg-sky-950/70 border border-sky-500/30 py-0.5">
            <div className="text-[7px] font-bold text-sky-300 leading-none">ALC</div>
            <div className="text-[10px] font-black text-white leading-tight tabular-nums">
              {def.range}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-auto pt-1 border-t border-white/10 text-center">
          <span className="inline-block w-full py-0.5 rounded bg-amber-950/70 border border-amber-500/35 text-[9px] font-black text-amber-200 tracking-wide">
            {card.cardId === 'airstrike'
              ? '3 DANO ÁREA'
              : card.cardId === 'rapid_advance'
                ? '2x MOVIMENTO'
                : '+2 BLINDAGEM'}
          </span>
        </div>
      )}
    </button>
  );
};
