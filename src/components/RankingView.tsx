import React, { useEffect, useState } from 'react';
import { BellRing, RefreshCw, Trophy } from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { useI18n } from '../lib/i18n';
import type { BadgeTier, User } from '../types';
import { PlayerAvatar, PlayerBadge } from './PlayerBadge';

interface RankingViewProps {
  currentUserId?: string;
  canCallPlayers?: boolean;
  onCallPlayer?: (playerId: string) => void;
}

export const RankingView: React.FC<RankingViewProps> = ({
  currentUserId,
  canCallPlayers = false,
  onCallPlayer,
}) => {
  const { formatMoney, currencySymbol, currencyLabel } = useCurrency();
  const { t } = useI18n();
  const [players, setPlayers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  async function loadRanking() {
    setLoading(true);
    try {
      const res = await fetch('/api/ranking');
      const data = (await res.json()) as { ranking?: User[] };
      setPlayers(data.ranking ?? []);
    } catch {
      setPlayers([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadRanking();
  }, []);

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-5">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-wide text-white uppercase sm:text-4xl">
            {t('ranking.title')}
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            {t('ranking.subtitle', { currency: currencyLabel })}
          </p>
        </div>
        <button
          type="button"
          onClick={loadRanking}
          className="flex min-h-[42px] items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-zinc-700 hover:bg-zinc-900"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#FACC15] ${loading ? 'animate-spin' : ''}`} />
          <span>{t('ranking.refresh')}</span>
        </button>
      </div>

      {loading ? (
        <div className="mt-6 space-y-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-zinc-900/80" />
          ))}
        </div>
      ) : players.length === 0 ? (
        <div className="mt-8 rounded-xl border border-zinc-800 bg-[#0D0D0F] p-8 text-center">
          <Trophy className="mx-auto h-8 w-8 text-[#FACC15]" />
          <p className="mt-3 text-sm font-semibold text-white">{t('ranking.emptyTitle')}</p>
          <p className="mt-1 text-xs text-zinc-400">{t('ranking.emptyDesc')}</p>
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-xl border border-zinc-800 bg-[#0D0D0F]">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-xs font-semibold text-zinc-400">
                <th className="px-4 py-3.5">#</th>
                <th className="px-4 py-3.5">{t('ranking.colPlayer')}</th>
                <th className="px-4 py-3.5">{t('ranking.colBadge')}</th>
                <th className="px-4 py-3.5 text-right">{t('ranking.colWins')}</th>
                <th className="px-4 py-3.5 text-right">{t('ranking.colRecord')}</th>
                <th className="px-4 py-3.5 text-right">{t('ranking.colMatches')}</th>
                <th className="px-4 py-3.5 text-right">({currencySymbol})</th>
                {canCallPlayers && <th className="px-4 py-3.5 text-right" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {players.map((p, idx) => {
                const totalMatches = p.matchesPlayed ?? p.wins + p.draws + p.losses;
                const isMe = p.id === currentUserId;
                const tier: BadgeTier = p.badge ?? (idx === 0 ? 'ouro' : idx === 1 ? 'prata' : 'bronze');
                return (
                  <tr
                    key={p.id}
                    className={`transition-colors ${
                      isMe ? 'bg-[#FACC15]/10' : 'hover:bg-zinc-900/60'
                    }`}
                  >
                    <td className="font-mono-num px-4 py-3.5 font-bold">
                      <span className={idx < 2 ? 'text-[#FACC15]' : 'text-zinc-400'}>
                        #{idx + 1}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <PlayerAvatar
                          name={p.name}
                          avatarUrl={p.avatarUrl}
                          badge={tier}
                          size="sm"
                          seed={p.id}
                        />
                        <div className="font-semibold text-white">
                          {p.name}
                          {isMe && (
                            <span className="ml-2 text-xs text-[#FACC15]">
                              {t('ranking.youTag')}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <PlayerBadge tier={tier} size="sm" />
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-right font-bold text-emerald-400">
                      {p.wins}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-right text-zinc-300">
                      {p.wins} / {p.draws} / {p.losses}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-right text-zinc-300">
                      {totalMatches}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-right font-bold text-[#FACC15]">
                      {formatMoney(p.balanceCents)}
                    </td>
                    {canCallPlayers && (
                      <td className="px-4 py-3.5 text-right">
                        {!isMe && onCallPlayer && (
                          <button
                            type="button"
                            onClick={() => onCallPlayer(p.id)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
                          >
                            <BellRing className="h-3.5 w-3.5" />
                            <span>{t('ranking.callToPlay')}</span>
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
