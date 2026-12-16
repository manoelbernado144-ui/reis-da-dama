import React, { useState } from 'react';
import { Check, Swords, Users } from 'lucide-react';
import { formatGameNameByLang, useI18n } from '../lib/i18n';
import { useSocial } from '../lib/socialContext';
import type { OnlineGameType, OnlinePlayer } from '../types';
import { PlayerBadge } from './PlayerBadge';

interface OnlinePlayersBarProps {
  compact?: boolean;
}

const GAME_CHOICES: OnlineGameType[] = ['battle_command', 'sinuca', 'ludo', 'dama', 'xadrez', 'velha', 'corrida', 'downhill', 'domino', 'truco'];

export const OnlinePlayersBar: React.FC<OnlinePlayersBarProps> = ({ compact = false }) => {
  const { lang, t } = useI18n();
  const { currentUserId, onlinePlayers, onlineCount, sendRoomInvite } = useSocial();
  const [openPickerId, setOpenPickerId] = useState<string | null>(null);
  const [recentlyInvited, setRecentlyInvited] = useState<Record<string, boolean>>({});

  function handleInvite(player: OnlinePlayer, gameType: OnlineGameType) {
    sendRoomInvite(
      {
        id: player.id,
        name: player.name,
        countryFlag: player.countryFlag,
        lang: player.lang,
        avatarUrl: player.avatarUrl,
      },
      gameType,
    );
    setOpenPickerId(null);
    setRecentlyInvited((prev) => ({ ...prev, [player.id]: true }));
    window.setTimeout(() => {
      setRecentlyInvited((prev) => ({ ...prev, [player.id]: false }));
    }, 3500);
  }

  return (
    <section className={compact ? 'mb-6' : 'mx-auto max-w-7xl px-4 pt-8 sm:px-6'}>
      <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            {onlineCount === 0 ? (
              <span className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-extrabold text-zinc-200">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-500" />
                <span>{t('online.zeroState')}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-lg border border-[#22c55e]/40 bg-[#22c55e]/10 px-3 py-1.5 text-xs font-extrabold text-[#22c55e]">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#22c55e]" />
                <span>{onlineCount} online</span>
              </span>
            )}
            <span className="hidden text-xs text-zinc-400 sm:inline">{t('online.subtitle')}</span>
          </div>
          <div
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
              onlineCount > 0
                ? 'border-[#22c55e]/40 bg-[#22c55e]/10 text-[#22c55e]'
                : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'
            }`}
            title={`${onlineCount} online`}
          >
            <Users className={`h-3.5 w-3.5 ${onlineCount > 0 ? 'text-[#22c55e]' : 'text-[#FACC15]'}`} />
            <span className="font-mono-num">{onlineCount}</span>
          </div>
        </div>

        {onlinePlayers.length === 0 ? (
          <div className="mt-3.5 rounded-lg border border-zinc-800/80 bg-zinc-950 px-4 py-5 text-center">
            <p className="text-sm font-bold text-white">{t('online.zeroState')}</p>
            <p className="mt-1 text-xs text-zinc-400">{t('online.zeroHint')}</p>
          </div>
        ) : (
          <div className="mt-3.5 flex gap-3 overflow-x-auto pb-2">
            {onlinePlayers.map((player) => {
              const isMe = Boolean(currentUserId && player.id === currentUserId);
              const pickerOpen = openPickerId === player.id;
              const invited = Boolean(recentlyInvited[player.id]);
              return (
                <div
                  key={player.id}
                  className="flex w-52 shrink-0 flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-950 p-3 transition-colors hover:border-[#22c55e]/50"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="relative shrink-0">
                      <img
                        src={player.avatarUrl}
                        alt={player.name}
                        className="h-11 w-11 rounded-full object-cover ring-2 ring-zinc-800"
                      />
                      <span
                        className="absolute right-0 bottom-0 h-3 w-3 rounded-full bg-[#22c55e] ring-2 ring-zinc-950"
                        title="Online"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-white">{player.name}</span>
                        <span className="shrink-0 text-sm leading-none">{player.countryFlag}</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#22c55e]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
                        <span>Online</span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                        <PlayerBadge tier={player.badge} size="xs" />
                        <span className="truncate">
                          {t('online.wins', { count: player.wins })}
                        </span>
                      </div>
                    </div>
                  </div>

                  {isMe ? (
                    <div className="mt-3 flex min-h-[34px] w-full items-center justify-center rounded-lg border border-[#FACC15]/30 bg-[#FACC15]/10 px-3 text-xs font-extrabold text-[#FACC15] uppercase">
                      {t('online.youBadge')}
                    </div>
                  ) : pickerOpen ? (
                    <div className="mt-3 space-y-1.5 rounded-lg border border-[#FACC15]/30 bg-black p-2">
                      <div className="text-[10px] font-bold text-zinc-400 uppercase">
                        {t('online.chooseGame')}
                      </div>
                      <div className="grid grid-cols-1 gap-1">
                        {GAME_CHOICES.map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => handleInvite(player, g)}
                            className="min-h-[30px] rounded bg-[#FACC15] px-2 text-[11px] font-extrabold text-black transition-colors hover:bg-[#EAB308]"
                          >
                            {formatGameNameByLang(g, lang)}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setOpenPickerId(player.id)}
                      className={`mt-3 flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-extrabold uppercase transition-colors ${
                        invited
                          ? 'border border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'bg-[#FACC15] text-black hover:bg-[#EAB308]'
                      }`}
                    >
                      {invited ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>{t('online.invitedBtn')}</span>
                        </>
                      ) : (
                        <>
                          <Swords className="h-3.5 w-3.5" />
                          <span>{t('online.inviteBtn')}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
