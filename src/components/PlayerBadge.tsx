import React from 'react';
import { Award, Crown, Medal } from 'lucide-react';
import type { BadgeTier } from '../types';

export const BADGE_META: Record<
  BadgeTier,
  {
    label: string;
    shortLabel: string;
    rankHint: string;
    containerCls: string;
    iconCls: string;
    ringCls: string;
  }
> = {
  ouro: {
    label: 'Emblema OURO',
    shortLabel: 'OURO',
    rankHint: '1º Lugar no Ranking',
    containerCls:
      'border-[#FACC15]/70 bg-gradient-to-r from-[#FACC15]/25 via-amber-500/20 to-yellow-600/25 text-[#FACC15] shadow-sm shadow-[#FACC15]/15',
    iconCls: 'text-[#FACC15]',
    ringCls: 'ring-[#FACC15]',
  },
  prata: {
    label: 'Emblema PRATA',
    shortLabel: 'PRATA',
    rankHint: '2º Lugar no Ranking',
    containerCls:
      'border-slate-300/60 bg-gradient-to-r from-slate-200/20 via-zinc-300/15 to-slate-400/20 text-slate-100',
    iconCls: 'text-slate-200',
    ringCls: 'ring-slate-300',
  },
  bronze: {
    label: 'Emblema BRONZE',
    shortLabel: 'BRONZE',
    rankHint: 'Competidor da Arena',
    containerCls:
      'border-amber-700/70 bg-gradient-to-r from-amber-800/30 via-orange-900/25 to-amber-900/30 text-amber-300',
    iconCls: 'text-amber-400',
    ringCls: 'ring-amber-700',
  },
};

export function normalizeBadgeTier(raw?: string | null): BadgeTier {
  if (raw === 'ouro' || raw === 'prata' || raw === 'bronze') return raw;
  return 'bronze';
}

interface PlayerBadgeProps {
  tier?: BadgeTier | null;
  size?: 'xs' | 'sm' | 'md';
  showFullLabel?: boolean;
}

export const PlayerBadge: React.FC<PlayerBadgeProps> = ({
  tier,
  size = 'sm',
  showFullLabel = false,
}) => {
  const safeTier = normalizeBadgeTier(tier);
  const meta = BADGE_META[safeTier];
  const Icon = safeTier === 'ouro' ? Crown : safeTier === 'prata' ? Medal : Award;

  if (size === 'xs') {
    return (
      <span
        title={`${meta.label} (${meta.rankHint})`}
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide uppercase ${meta.containerCls}`}
      >
        <Icon className={`h-2.5 w-2.5 shrink-0 ${meta.iconCls}`} />
        <span>{showFullLabel ? meta.label : meta.shortLabel}</span>
      </span>
    );
  }

  if (size === 'md') {
    return (
      <span
        title={`${meta.label} (${meta.rankHint})`}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-extrabold tracking-wider uppercase ${meta.containerCls}`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${meta.iconCls}`} />
        <span>{showFullLabel ? meta.label : meta.shortLabel}</span>
      </span>
    );
  }

  return (
    <span
      title={`${meta.label} (${meta.rankHint})`}
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-extrabold tracking-wider uppercase ${meta.containerCls}`}
    >
      <Icon className={`h-3 w-3 shrink-0 ${meta.iconCls}`} />
      <span>{showFullLabel ? meta.label : meta.shortLabel}</span>
    </span>
  );
};

const AVATAR_GRADIENTS = [
  'from-amber-500 to-yellow-700',
  'from-emerald-500 to-teal-700',
  'from-sky-500 to-blue-700',
  'from-rose-500 to-red-700',
  'from-violet-500 to-purple-700',
  'from-orange-500 to-amber-700',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'JG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

interface PlayerAvatarProps {
  name: string;
  avatarUrl?: string | null;
  badge?: BadgeTier | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  seed?: string;
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  name,
  avatarUrl,
  badge,
  size = 'md',
  seed,
}) => {
  const safeTier = normalizeBadgeTier(badge);
  const ringCls = BADGE_META[safeTier].ringCls;
  const sizeCls =
    size === 'sm'
      ? 'h-8 w-8 text-[11px]'
      : size === 'lg'
        ? 'h-14 w-14 text-base'
        : size === 'xl'
          ? 'h-24 w-24 text-2xl'
          : 'h-11 w-11 text-xs';

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`${sizeCls} shrink-0 rounded-full object-cover ring-2 ${ringCls}`}
      />
    );
  }

  return (
    <div
      className={`flex ${sizeCls} shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${getGradient(seed || name)} font-extrabold text-white ring-2 ${ringCls}`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );
};
