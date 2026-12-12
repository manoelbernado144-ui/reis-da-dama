import React, { useEffect, useState } from 'react';
import { Clock, Play, Swords, X } from 'lucide-react';
import { formatGameNameByLang, useI18n } from '../lib/i18n';
import { getInviteRemainingSeconds } from '../lib/roomInvitesSupabase';
import { useSocial } from '../lib/socialContext';

export const IncomingInviteAlert: React.FC = () => {
  const { lang, t } = useI18n();
  const {
    activeIncomingInviteAlert,
    acceptRoomInvite,
    declineRoomInvite,
    dismissIncomingInviteAlert,
  } = useSocial();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    if (!activeIncomingInviteAlert) {
      setAccepting(false);
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, [activeIncomingInviteAlert]);

  if (!activeIncomingInviteAlert) return null;

  const remainingSeconds = getInviteRemainingSeconds(activeIncomingInviteAlert.expiresAt, nowMs);
  if (remainingSeconds <= 0) return null;

  const progressPct = Math.max(0, Math.min(100, (remainingSeconds / 60) * 100));
  const gameName = formatGameNameByLang(activeIncomingInviteAlert.gameType, lang);
  const roomCode = activeIncomingInviteAlert.roomCode || activeIncomingInviteAlert.roomId || '';

  async function handleAccept() {
    if (!activeIncomingInviteAlert || accepting) return;
    setAccepting(true);
    try {
      await acceptRoomInvite(activeIncomingInviteAlert.id);
    } finally {
      setAccepting(false);
    }
  }

  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      className="fixed top-16 left-1/2 z-[60] w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 overflow-hidden rounded-2xl border-2 border-[#FACC15] bg-[#0B0B0E]/98 shadow-[0_20px_60px_rgba(0,0,0,0.85)] backdrop-blur-md"
    >
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#FACC15]/50 bg-[#FACC15]/15 text-[#FACC15]">
              <Swords className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-extrabold tracking-wider text-[#FACC15] uppercase">
                  {t('inviteAlert.title')}
                </span>
                <span className="inline-flex items-center gap-1 rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-emerald-300 ring-1 ring-emerald-500/40">
                  <Clock className="h-3 w-3" />
                  {remainingSeconds}s
                </span>
              </div>
              <p className="mt-0.5 truncate text-sm font-extrabold text-white">
                {activeIncomingInviteAlert.fromCountryFlag} {activeIncomingInviteAlert.fromUserName}{' '}
                <span className="font-normal text-zinc-300">{t('inviteAlert.invitedYouTo')}</span>{' '}
                <span className="text-[#FACC15]">{gameName}</span>
              </p>
              {roomCode && (
                <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
                  {t('inviteAlert.activeRoomMeta', { code: roomCode, seconds: remainingSeconds })}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={dismissIncomingInviteAlert}
            aria-label={t('inviteAlert.minimize')}
            className="rounded-lg p-1 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 flex items-center gap-2">
          <button
            type="button"
            disabled={accepting}
            onClick={() => void handleAccept()}
            className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-extrabold text-black uppercase transition-colors hover:bg-emerald-400 disabled:opacity-60"
          >
            <Play className="h-4 w-4 fill-black" />
            <span>{accepting ? t('inviteAlert.entering') : t('inviteAlert.acceptEnter')}</span>
          </button>
          <button
            type="button"
            disabled={accepting}
            onClick={() => declineRoomInvite(activeIncomingInviteAlert.id)}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-red-500/50 bg-red-500/15 px-4 text-xs font-extrabold text-red-200 uppercase transition-colors hover:bg-red-500/25 disabled:opacity-60"
          >
            <X className="h-4 w-4" />
            <span>{t('inviteAlert.decline')}</span>
          </button>
        </div>
      </div>

      {/* Live 60-second countdown progress bar */}
      <div className="h-1 w-full bg-zinc-900">
        <div
          className="h-full bg-[#FACC15] transition-[width] duration-500 ease-linear"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
};
