import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Gift,
  Instagram,
  LogIn,
  Mail,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Swords,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { formatGameNameByLang, useI18n } from '../lib/i18n';
import {
  type InviteGameKey,
  type RegisteredInviteCandidate,
  buildDirectRoomLink,
  fetchRegisteredPlayersForInvite,
  sendInviteEmailViaEdgeFunction,
} from '../lib/inviteEmail';
import { getInviteRemainingSeconds, isInviteExpired } from '../lib/roomInvitesSupabase';
import { useSocial } from '../lib/socialContext';
import type { OnlineGameType, ReferralOverview, RoomInviteItem, User } from '../types';
import { buildInviteUrl, trackInviteShare } from './InviteModal';
import { WhatsAppIcon } from './WhatsAppSupport';

interface MyInvitesViewProps {
  token: string | null;
  user: User | null;
  onRequireLogin: () => void;
  onOpenInviteModal: () => void;
}

const GAME_CHOICES: OnlineGameType[] = ['battle_command', 'sinuca', 'ludo', 'dama', 'xadrez', 'velha', 'corrida', 'downhill', 'domino', 'truco'];
const DIRECT_EMAIL_GAMES: InviteGameKey[] = ['battle_command', 'sinuca', 'ludo', 'dama', 'damas_turcas', 'velha', 'xadrez', 'f1', 'corrida', 'domino', 'truco'];
const ONLINE_GAME_SET = new Set<string>(GAME_CHOICES);

export const MyInvitesView: React.FC<MyInvitesViewProps> = ({
  token,
  user,
  onRequireLogin,
  onOpenInviteModal,
}) => {
  const { lang, t } = useI18n();
  const {
    invites,
    onlinePlayers,
    sendRoomInvite,
    acceptRoomInvite,
    declineRoomInvite,
    inviteBack,
    enterInvitedRoomDirect,
  } = useSocial();

  const [inviteTab, setInviteTab] = useState<'incoming' | 'outgoing'>('incoming');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [inviteBackOpenId, setInviteBackOpenId] = useState<string | null>(null);
  const [registeredPlayers, setRegisteredPlayers] = useState<RegisteredInviteCandidate[]>([]);
  const [loadingRegistered, setLoadingRegistered] = useState(false);
  const [playerPickerId, setPlayerPickerId] = useState<string | null>(null);
  const [sendingEmailToId, setSendingEmailToId] = useState<string | null>(null);
  const [recentlyEmailed, setRecentlyEmailed] = useState<Record<string, boolean>>({});
  const [emailStatusNote, setEmailStatusNote] = useState<string | null>(null);
  const [data, setData] = useState<ReferralOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [instaCopied, setInstaCopied] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadRegisteredPlayers = useCallback(async () => {
    if (!user) return;
    setLoadingRegistered(true);
    try {
      const list = await fetchRegisteredPlayersForInvite(user.id, 15);
      setRegisteredPlayers(list);
    } finally {
      setLoadingRegistered(false);
    }
  }, [user]);

  const loadReferrals = useCallback(async () => {
    if (!token || !user || user.role === 'admin') return;
    setLoading(true);
    try {
      const res = await fetch('/api/referrals/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = (await res.json()) as ReferralOverview;
        setData(json);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [token, user]);

  useEffect(() => {
    void loadReferrals();
  }, [loadReferrals]);

  useEffect(() => {
    void loadRegisteredPlayers();
  }, [loadRegisteredPlayers]);

  const incomingInvites = invites.filter((i) => i.direction === 'incoming');
  const outgoingInvites = invites.filter((i) => i.direction === 'outgoing');
  const displayedInvites = inviteTab === 'incoming' ? incomingInvites : outgoingInvites;

  const code = data?.referralCode || user?.referralCode || '';
  const inviteUrl = code ? buildInviteUrl(code) : '';
  const shareText = t('invite.shareText', { url: inviteUrl });
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  async function handleCopy() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      // ignore
    }
    setCopied(true);
    setInstaCopied(false);
    setTimeout(() => setCopied(false), 2500);
    await trackInviteShare(token);
    void loadReferrals();
  }

  async function handleWhatsApp() {
    await trackInviteShare(token);
    void loadReferrals();
  }

  async function handleInstagram() {
    try {
      await navigator.clipboard.writeText(shareText);
    } catch {
      // ignore
    }
    setInstaCopied(true);
    await trackInviteShare(token);
    void loadReferrals();
  }

  function handleSendInviteBack(inv: RoomInviteItem, gameType: OnlineGameType) {
    inviteBack(inv, gameType);
    setInviteBackOpenId(null);
  }

  async function handleInvitePlayerByEmail(
    target: { id: string; name: string; language: string; avatarUrl?: string | null },
    gameType: InviteGameKey,
  ) {
    if (!user || !token) {
      onRequireLogin();
      return;
    }
    setSendingEmailToId(target.id);
    setEmailStatusNote(null);
    const gameLabel = formatGameNameByLang(gameType, lang);

    try {
      if (ONLINE_GAME_SET.has(gameType)) {
        // sendRoomInvite creates the active Supabase room (60s TTL), broadcasts via Realtime, and triggers send-invite-email
        await sendRoomInvite(
          {
            id: target.id,
            name: target.name,
            avatarUrl: target.avatarUrl || undefined,
          },
          gameType as OnlineGameType,
        );
      } else {
        await sendInviteEmailViaEdgeFunction({
          senderName: user.name || 'Jogador',
          recipientId: target.id,
          gameType,
          gameName: gameLabel,
          roomLink: buildDirectRoomLink(gameType),
        });
      }

      setPlayerPickerId(null);
      setRecentlyEmailed((prev) => ({ ...prev, [target.id]: true }));
      setEmailStatusNote(
        t('myInvites.emailSentNote', {
          game: gameLabel,
          name: target.name,
          lang: target.language.toUpperCase(),
        }),
      );
      window.setTimeout(() => {
        setRecentlyEmailed((prev) => ({ ...prev, [target.id]: false }));
      }, 4000);
    } finally {
      setSendingEmailToId(null);
    }
  }

  const onlineIdsSet = new Set(onlinePlayers.map((p) => p.id));
  const combinedDirectory: Array<{
    id: string;
    name: string;
    language: string;
    avatarUrl: string | null;
    isOnline: boolean;
  }> = [
    ...onlinePlayers
      .filter((p) => !user || p.id !== user.id)
      .map((p) => ({
        id: p.id,
        name: p.name,
        language: p.lang || 'pt',
        avatarUrl: p.avatarUrl || null,
        isOnline: true,
      })),
    ...registeredPlayers
      .filter((p) => !onlineIdsSet.has(p.id) && (!user || p.id !== user.id))
      .map((p) => ({
        id: p.id,
        name: p.name,
        language: p.language || 'pt',
        avatarUrl: p.avatarUrl,
        isOnline: false,
      })),
  ];

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-5">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-wide text-white uppercase sm:text-4xl">
            {t('myInvites.titleLead')}{' '}
            <span className="text-[#FACC15]">{t('myInvites.titleHighlight')}</span>
          </h1>
          <p className="mt-1 text-sm text-zinc-300">{t('myInvites.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          {user && (
            <button
              type="button"
              onClick={() => void loadReferrals()}
              className="flex min-h-[42px] items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 text-xs font-semibold text-white hover:bg-zinc-900"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#FACC15] ${loading ? 'animate-spin' : ''}`} />
              <span>{t('myInvites.refresh')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenInviteModal}
            className="flex min-h-[42px] items-center gap-2 rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
          >
            <Gift className="h-4 w-4" />
            <span>{t('myInvites.cta')}</span>
          </button>
        </div>
      </div>

      {/* Room Invites Section (Accept -> Enter Room directly, Decline, Invite Back) */}
      <div className="mt-6 rounded-xl border border-[#FACC15]/30 bg-[#0D0D0F] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-2">
            <Swords className="h-5 w-5 text-[#FACC15]" />
            <h2 className="font-display text-2xl font-extrabold tracking-wide text-white uppercase">
              {t('myInvites.roomInvitesTitle', { count: invites.length })}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setInviteTab('incoming')}
              className={`min-h-[36px] rounded-lg px-3.5 text-xs font-extrabold uppercase transition-colors ${
                inviteTab === 'incoming'
                  ? 'bg-[#FACC15] text-black'
                  : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
              }`}
            >
              {t('myInvites.receivedTab')} ({incomingInvites.length})
            </button>
            <button
              type="button"
              onClick={() => setInviteTab('outgoing')}
              className={`min-h-[36px] rounded-lg px-3.5 text-xs font-extrabold uppercase transition-colors ${
                inviteTab === 'outgoing'
                  ? 'bg-[#FACC15] text-black'
                  : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
              }`}
            >
              {t('myInvites.sentTab')} ({outgoingInvites.length})
            </button>
          </div>
        </div>

        {displayedInvites.length === 0 ? (
          <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950 p-6 text-center text-sm text-zinc-400">
            {t('myInvites.noRoomInvites')}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {displayedInvites.map((inv) => {
              const isIncoming = inv.direction === 'incoming';
              const peerName = isIncoming ? inv.fromUserName : inv.toUserName;
              const peerFlag = isIncoming ? inv.fromCountryFlag : inv.toCountryFlag;
              const peerLang = isIncoming ? inv.fromLang : inv.toLang;
              const peerAvatar = isIncoming ? inv.fromAvatarUrl : inv.toAvatarUrl;
              const gameName = formatGameNameByLang(inv.gameType, lang);
              const pickerOpen = inviteBackOpenId === inv.id;
              const remainingSeconds = getInviteRemainingSeconds(inv.expiresAt, nowMs);
              const isExpired =
                inv.status === 'expired' ||
                (inv.status === 'pending' && Boolean(inv.expiresAt) && isInviteExpired(inv.expiresAt, nowMs));
              const effectiveStatus = isExpired ? 'expired' : inv.status;

              const statusColor =
                effectiveStatus === 'accepted'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : effectiveStatus === 'declined'
                    ? 'border-red-500/40 bg-red-500/15 text-red-300'
                    : effectiveStatus === 'expired'
                      ? 'border-zinc-700 bg-zinc-900 text-zinc-400'
                      : 'border-[#FACC15]/40 bg-[#FACC15]/10 text-[#FACC15]';

              const statusLabel =
                effectiveStatus === 'accepted'
                  ? t('myInvites.statusAccepted')
                  : effectiveStatus === 'declined'
                    ? t('myInvites.statusDeclined')
                    : effectiveStatus === 'expired'
                      ? t('myInvites.statusExpired')
                      : t('myInvites.statusPending');

              return (
                <div
                  key={inv.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 transition-colors hover:border-[#FACC15]/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="relative h-12 w-12 shrink-0">
                        {peerAvatar ? (
                          <img
                            src={peerAvatar}
                            alt={peerName}
                            className="h-12 w-12 rounded-full object-cover ring-2 ring-zinc-800"
                          />
                        ) : (
                          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-sm font-extrabold text-[#FACC15]">
                            {peerName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <span className="absolute right-0 bottom-0 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-zinc-950" />
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">{peerName}</span>
                          <span className="text-base leading-none">{peerFlag}</span>
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                            {peerLang.toUpperCase()}
                          </span>
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-extrabold uppercase ${statusColor}`}
                          >
                            {statusLabel}
                          </span>
                          {effectiveStatus === 'pending' && remainingSeconds > 0 && (
                            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-extrabold text-emerald-300">
                              <Clock className="h-3 w-3" />
                              {remainingSeconds}s
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-zinc-300">
                          {isIncoming
                            ? t('myInvites.invitedYouFor', { game: gameName })
                            : t('myInvites.youInvitedFor', { game: gameName })}
                          {inv.roomCode ? (
                            <span className="ml-2 font-mono text-[11px] font-bold text-[#FACC15]">
                              {t('myInvites.roomPrefix', { code: inv.roomCode })}
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>

                    {/* Action Buttons: Accept, Decline, Enter Active Room, Invite Back */}
                    <div className="flex flex-wrap items-center gap-2">
                      {isIncoming && effectiveStatus === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void acceptRoomInvite(inv.id)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-500 px-4 text-xs font-extrabold text-black uppercase transition-colors hover:bg-emerald-400"
                          >
                            <Play className="h-3.5 w-3.5 fill-black" />
                            <span>{t('myInvites.acceptEnter')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => declineRoomInvite(inv.id)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 text-xs font-bold text-red-200 uppercase transition-colors hover:bg-red-500/25"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>{t('myInvites.decline')}</span>
                          </button>
                        </>
                      )}

                      {effectiveStatus === 'accepted' && inv.roomCode && (
                        <button
                          type="button"
                          onClick={() => enterInvitedRoomDirect(inv)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-500 px-4 text-xs font-extrabold text-black uppercase transition-colors hover:bg-emerald-400"
                        >
                          <Play className="h-3.5 w-3.5 fill-black" />
                          <span>{t('myInvites.enterRoomBtn', { code: inv.roomCode })}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setInviteBackOpenId((prev) => (prev === inv.id ? null : inv.id))
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#FACC15]/50 bg-[#FACC15]/10 px-3.5 text-xs font-extrabold text-[#FACC15] uppercase transition-colors hover:bg-[#FACC15] hover:text-black"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{t('myInvites.inviteBack')}</span>
                      </button>
                    </div>
                  </div>

                  {pickerOpen && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-3">
                      <span className="text-[11px] font-bold text-zinc-400 uppercase">
                        {t('online.chooseGame')}
                      </span>
                      {GAME_CHOICES.map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => handleSendInviteBack(inv, g)}
                          className="min-h-[34px] rounded-md bg-[#FACC15] px-3 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
                        >
                          {formatGameNameByLang(g, lang)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Invite Online & Registered Players by Multilingual Email */}
      {user && token && (
        <div className="mt-6 rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
            <div className="flex items-center gap-2.5">
              <Mail className="h-5 w-5 text-[#FACC15]" />
              <div>
                <h2 className="font-display text-xl font-extrabold tracking-wide text-white uppercase sm:text-2xl">
                  {t('myInvites.directoryTitle')}
                </h2>
                <p className="text-xs text-zinc-400">
                  {t('myInvites.directorySubtitle')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadRegisteredPlayers()}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-bold text-zinc-200 hover:bg-zinc-900"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#FACC15] ${loadingRegistered ? 'animate-spin' : ''}`} />
              <span>{t('myInvites.refresh')}</span>
            </button>
          </div>

          {emailStatusNote && (
            <div className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-300">
              {emailStatusNote}
            </div>
          )}

          {combinedDirectory.length === 0 ? (
            <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950 p-5 text-center text-xs text-zinc-400">
              {loadingRegistered
                ? t('myInvites.directoryLoading')
                : t('myInvites.directoryEmpty')}
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {combinedDirectory.slice(0, 12).map((player) => {
                const pickerOpen = playerPickerId === player.id;
                const sentNow = Boolean(recentlyEmailed[player.id]);
                const isSending = sendingEmailToId === player.id;
                return (
                  <div
                    key={player.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 transition-colors hover:border-[#FACC15]/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="relative h-10 w-10 shrink-0">
                          {player.avatarUrl ? (
                            <img
                              src={player.avatarUrl}
                              alt={player.name}
                              className="h-10 w-10 rounded-full object-cover ring-2 ring-zinc-800"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-800 text-xs font-extrabold text-[#FACC15]">
                              {player.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <span
                            className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-zinc-950 ${
                              player.isOnline ? 'bg-emerald-400' : 'bg-zinc-500'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-white">{player.name}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                            <span className={player.isOnline ? 'font-bold text-emerald-400' : 'text-zinc-400'}>
                              {player.isOnline ? t('myInvites.statusOnline') : t('myInvites.statusRegistered')}
                            </span>
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono font-bold text-[#FACC15]">
                              {player.language.toUpperCase()}
                            </span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => setPlayerPickerId((prev) => (prev === player.id ? null : player.id))}
                        className={`shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-extrabold uppercase transition-colors ${
                          sentNow
                            ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            : 'bg-[#FACC15] text-black hover:bg-[#EAB308]'
                        }`}
                      >
                        {sentNow ? t('myInvites.sentBtn') : isSending ? '...' : t('myInvites.inviteBtn')}
                      </button>
                    </div>

                    {pickerOpen && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-zinc-800 pt-2.5">
                        {DIRECT_EMAIL_GAMES.map((g) => (
                          <button
                            key={g}
                            type="button"
                            disabled={isSending}
                            onClick={() => void handleInvitePlayerByEmail(player, g)}
                            className="rounded-md border border-[#FACC15]/40 bg-[#FACC15]/10 px-2 py-1 text-[10px] font-extrabold text-[#FACC15] uppercase transition-colors hover:bg-[#FACC15] hover:text-black"
                          >
                            {formatGameNameByLang(g, lang)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Referral Link & Friends Section */}
      {!user || !token ? (
        <div className="mt-6 rounded-xl border border-zinc-800 bg-[#0D0D0F] p-6 text-center">
          <Gift className="mx-auto h-10 w-10 text-[#FACC15]" />
          <p className="mx-auto mt-2 max-w-md text-sm text-zinc-300">{t('invite.loginPrompt')}</p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#FACC15] px-6 py-2.5 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
          >
            <LogIn className="h-4 w-4" />
            <span>{t('invite.loginCta')}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Users className="h-4 w-4 text-[#FACC15]" />
                <span>{t('myInvites.invitedCount')}</span>
              </div>
              <div className="font-mono-num mt-2 text-3xl font-extrabold text-white">
                {data?.invitedCount ?? 0}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Trophy className="h-4 w-4 text-emerald-400" />
                <span>{t('myInvites.playedCount')}</span>
              </div>
              <div className="font-mono-num mt-2 text-3xl font-extrabold text-emerald-400">
                {data?.playedCount ?? 0}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Send className="h-4 w-4 text-zinc-300" />
                <span>{t('myInvites.sentCount')}</span>
              </div>
              <div className="font-mono-num mt-2 text-3xl font-extrabold text-white">
                {data?.invitesSentCount ?? 0}
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold tracking-wider text-zinc-300 uppercase">
                {t('invite.yourLink')}
              </span>
              <span className="font-mono-num rounded bg-[#FACC15]/15 px-2.5 py-0.5 text-xs font-bold text-[#FACC15]">
                {code}
              </span>
            </div>

            <div className="font-mono-num mt-3 truncate rounded-lg border border-zinc-800 bg-black px-3.5 py-2.5 text-xs text-white sm:text-sm">
              {inviteUrl}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={handleCopy}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? t('invite.linkCopied') : t('invite.copyLink')}</span>
              </button>

              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleWhatsApp}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#25D366] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#2be070]"
              >
                <WhatsAppIcon className="h-4 w-4" />
                <span>{t('invite.sendWhatsApp')}</span>
              </a>

              <a
                href="https://www.instagram.com/direct/inbox/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleInstagram}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-pink-600 via-fuchsia-600 to-amber-500 px-4 text-xs font-extrabold text-white uppercase hover:opacity-95"
              >
                <Instagram className="h-4 w-4" />
                <span>{t('invite.sendInstagram')}</span>
              </a>
            </div>

            {instaCopied && (
              <div className="mt-3 rounded-lg border border-pink-500/30 bg-pink-500/10 px-3.5 py-2 text-xs text-pink-200">
                {t('invite.instaNotice')}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
};
