import React, { useEffect, useRef, useState } from 'react';
import { Check, Globe, Languages, Send, Swords } from 'lucide-react';
import { formatGameNameByLang, useI18n } from '../lib/i18n';
import { useSocial } from '../lib/socialContext';
import {
  detectMessageLanguage,
  getLangMeta,
  translateMessage,
} from '../lib/translator';
import type { ChatMessage, OnlineGameType, User, UserBanInfo } from '../types';

interface ChatViewProps {
  token: string | null;
  user: User | null;
  onRequireLogin: () => void;
  onBanned?: (message: string, ban?: UserBanInfo | null) => void;
  onOpenLanguageSettings: () => void;
}

const GAME_CHOICES: OnlineGameType[] = ['battle_command', 'sinuca', 'ludo', 'dama', 'xadrez', 'velha', 'corrida', 'downhill', 'domino', 'truco'];

export const ChatView: React.FC<ChatViewProps> = ({
  user,
  onOpenLanguageSettings,
}) => {
  const { lang, currentOption, autoTranslate, setAutoTranslate, t } = useI18n();
  const {
    messages,
    onlineCount,
    typingUsers,
    chatConnected,
    chatLoading,
    refreshChatMessages,
    sendChatMessage,
    sendTyping,
    sendRoomInvite,
  } = useSocial();

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualTranslated, setManualTranslated] = useState<Record<string, boolean>>({});
  const [invitePickerMsgId, setInvitePickerMsgId] = useState<string | null>(null);
  const [invitedMsgIds, setInvitedMsgIds] = useState<Record<string, boolean>>({});

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const typingStopTimerRef = useRef<number | null>(null);

  useEffect(() => {
    void refreshChatMessages();
  }, [refreshChatMessages]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, typingUsers.length]);

  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
      }
      sendTyping(false);
    };
  }, [sendTyping]);

  function handleInputChange(value: string) {
    setText(value);
    if (!user) return;
    sendTyping(value.trim().length > 0);
    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
    }
    typingStopTimerRef.current = window.setTimeout(() => {
      sendTyping(false);
    }, 2500);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    setSending(true);
    try {
      const result = await sendChatMessage(trimmed);
      if (!result.ok) {
        if (result.error) setError(result.error);
        return;
      }
      setText('');
    } finally {
      setSending(false);
    }
  }

  function toggleTranslate(msgId: string) {
    setManualTranslated((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  }

  async function handleInviteFromMessage(msg: ChatMessage, gameType: OnlineGameType) {
    const detected = msg.lang || detectMessageLanguage(msg.text);
    const meta = getLangMeta(detected);
    setInvitePickerMsgId(null);
    const created = await sendRoomInvite(
      {
        id: msg.userId,
        name: msg.userName,
        countryFlag: msg.countryFlag || meta.flag,
        lang: detected,
        avatarUrl: msg.avatarUrl,
      },
      gameType,
    );
    if (created) {
      setInvitedMsgIds((prev) => ({ ...prev, [msg.id]: true }));
      window.setTimeout(() => {
        setInvitedMsgIds((prev) => ({ ...prev, [msg.id]: false }));
      }, 6000);
    }
  }

  const typingBannerText =
    typingUsers.length === 1
      ? t('chat.typingSingle', { name: typingUsers[0].userName })
      : typingUsers.length > 1
        ? t('chat.typingMulti', {
            names: typingUsers
              .slice(0, 2)
              .map((u) => u.userName)
              .join(', '),
          })
        : null;

  return (
    <section className="mx-auto flex h-[calc(100vh-148px)] min-h-[500px] w-full max-w-5xl flex-col px-4 py-5 sm:px-6">
      {/* Header with Online Counter + Globe 🌐 Button + Auto-Translate Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-extrabold tracking-wide text-white uppercase sm:text-3xl">
              {t('chat.title')}
            </h1>
            {onlineCount === 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-extrabold text-zinc-200">
                <span className="h-2 w-2 rounded-full bg-zinc-500" />
                <span>{t('online.zeroState')}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-extrabold text-emerald-300">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                <span>🟢 {t('online.countLabel', { count: onlineCount })}</span>
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-zinc-400">{t('chat.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Auto-translate switch */}
          <button
            type="button"
            role="switch"
            aria-checked={autoTranslate}
            onClick={() => setAutoTranslate(!autoTranslate)}
            className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg border px-3 text-xs font-bold transition-colors ${
              autoTranslate
                ? 'border-[#FACC15] bg-[#FACC15]/15 text-[#FACC15]'
                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
            }`}
          >
            <Languages className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{t('chat.autoTranslate')}</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                autoTranslate ? 'bg-[#FACC15] text-black' : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {autoTranslate ? t('settings.on') : t('settings.off')}
            </span>
          </button>

          {/* 🌐 Language Selector Button at top of Chat */}
          <button
            type="button"
            onClick={onOpenLanguageSettings}
            aria-label={t('chat.languageBtn')}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#FACC15]/60 bg-[#FACC15] px-3 text-xs font-extrabold text-black transition-colors hover:bg-[#EAB308]"
          >
            <Globe className="h-4 w-4" />
            <span>{currentOption.flag}</span>
            <span>{currentOption.shortLabel}</span>
          </button>
        </div>
      </div>

      {/* Messages List */}
      <div className="mt-3 flex-1 space-y-3 overflow-y-auto rounded-xl border border-zinc-800 bg-[#0D0D0F] p-3.5 sm:p-4">
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-4 text-center">
            <p className="text-sm font-bold text-white">
              {chatLoading ? t('chat.loading') : t('chat.emptyTitle')}
            </p>
            {!chatLoading && (
              <p className="mt-1 max-w-md text-xs text-zinc-400">{t('chat.emptyDesc')}</p>
            )}
          </div>
        ) : (
          messages.map((m) => {
          const isMine = Boolean(user && m.userId === user.id);
          const detectedLang = m.lang || detectMessageLanguage(m.text);
          const srcMeta = getLangMeta(detectedLang);
          const isDifferentLang = detectedLang !== lang;
          const isManuallyOpen = Boolean(manualTranslated[m.id]);
          const showTranslation = isDifferentLang && (autoTranslate || isManuallyOpen);
          const translatedText = showTranslation
            ? translateMessage(m.text, detectedLang, lang)
            : null;
          const pickerOpen = invitePickerMsgId === m.id;
          const invitedNow = Boolean(invitedMsgIds[m.id]);

          return (
            <div
              key={m.id}
              className={`flex gap-2.5 ${isMine ? 'flex-row-reverse' : 'flex-row'}`}
            >
              {/* Avatar with green online dot */}
              <div className="relative mt-1 h-9 w-9 shrink-0">
                {m.avatarUrl ? (
                  <img
                    src={m.avatarUrl}
                    alt={m.userName}
                    className="h-9 w-9 rounded-full object-cover ring-1 ring-zinc-700"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-800 text-xs font-extrabold text-[#FACC15]">
                    {m.userName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                {m.isOnline !== false && (
                  <span
                    className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0D0D0F]"
                    title="Online"
                  />
                )}
              </div>

              {/* Message bubble + actions */}
              <div className={`flex max-w-[85%] flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className={isMine ? 'font-bold text-[#FACC15]' : 'font-bold text-zinc-200'}>
                    {m.userName}
                  </span>
                  <span className="text-sm leading-none">{m.countryFlag || srcMeta.flag}</span>
                  {/* Language Detection Badge */}
                  <span className="rounded border border-[#FACC15]/30 bg-[#FACC15]/10 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#FACC15]">
                    {srcMeta.shortLabel}
                  </span>
                  <span className="font-mono-num text-[11px] text-zinc-500">
                    {new Date(m.createdAt).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                <div
                  className={`rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    isMine
                      ? 'bg-[#FACC15] font-medium text-black'
                      : 'border border-zinc-800 bg-zinc-950 text-white'
                  }`}
                >
                  <p dir={srcMeta.dir}>{m.text}</p>

                  {translatedText && (
                    <div
                      dir={currentOption.dir}
                      className={`mt-2 border-t pt-2 text-xs ${
                        isMine
                          ? 'border-black/20 text-black/85'
                          : 'border-zinc-800 text-[#FACC15]'
                      }`}
                    >
                      <div className="mb-0.5 flex items-center gap-1 text-[10px] font-extrabold tracking-wide uppercase opacity-80">
                        <Languages className="h-3 w-3" />
                        <span>
                          {currentOption.flag}{' '}
                          {t('chat.translatedTo', { lang: currentOption.shortLabel })}
                        </span>
                      </div>
                      <p className="text-sm font-medium">{translatedText}</p>
                    </div>
                  )}
                </div>

                {/* Per-message action bar: Translate + Invite to room */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleTranslate(m.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 transition-colors hover:border-[#FACC15]/50 hover:text-[#FACC15]"
                  >
                    <Languages className="h-3 w-3 text-[#FACC15]" />
                    <span>
                      {showTranslation && !autoTranslate
                        ? t('chat.hideTranslation')
                        : t('chat.translateBtn')}
                    </span>
                  </button>

                  {!isMine && (
                    <button
                      type="button"
                      onClick={() =>
                        setInvitePickerMsgId((prev) => (prev === m.id ? null : m.id))
                      }
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                        invitedNow
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-[#FACC15]/40 bg-[#FACC15]/10 text-[#FACC15] hover:bg-[#FACC15] hover:text-black'
                      }`}
                    >
                      {invitedNow ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>{t('online.invitedBtn')}</span>
                        </>
                      ) : (
                        <>
                          <Swords className="h-3 w-3" />
                          <span>{t('chat.inviteToRoom')}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Quick 3-game invite chooser */}
                {pickerOpen && !isMine && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-[#FACC15]/40 bg-black p-2">
                    <span className="text-[10px] font-bold text-zinc-400 uppercase">
                      {t('online.chooseGame')}
                    </span>
                    {GAME_CHOICES.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => handleInviteFromMessage(m, g)}
                        className="rounded bg-[#FACC15] px-2.5 py-1 text-[11px] font-extrabold text-black transition-colors hover:bg-[#EAB308]"
                      >
                        {formatGameNameByLang(g, lang)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Live "digitando..." indicator */}
      <div className="mt-2 flex min-h-[22px] items-center justify-between px-1 text-xs">
        <div className="flex items-center gap-2 text-[#FACC15]">
          {typingBannerText && (
            <>
              <span className="inline-flex gap-0.5">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#FACC15]" />
                <span
                  className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#FACC15]"
                  style={{ animationDelay: '120ms' }}
                />
                <span
                  className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#FACC15]"
                  style={{ animationDelay: '240ms' }}
                />
              </span>
              <span className="font-semibold">{typingBannerText}</span>
            </>
          )}
        </div>
        <span className="text-[11px] text-zinc-500">
          {chatConnected ? t('chat.connected') : t('chat.reconnecting')}
        </span>
      </div>

      {error && (
        <div className="mt-1 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Message Input */}
      <form onSubmit={handleSend} className="mt-2 flex gap-2">
        <input
          type="text"
          maxLength={400}
          value={text}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder={user ? t('chat.placeholder') : t('chat.placeholderGuest')}
          className="min-h-[46px] flex-1 rounded-lg border border-zinc-800 bg-[#0D0D0F] px-4 text-sm text-white placeholder-zinc-500 focus:border-[#FACC15] focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending}
          className="flex min-h-[46px] shrink-0 items-center gap-2 rounded-lg bg-[#FACC15] px-5 text-sm font-bold text-black transition-colors hover:bg-[#EAB308] disabled:opacity-60"
        >
          <Send className="h-4 w-4" />
          <span>{t('chat.send')}</span>
        </button>
      </form>
    </section>
  );
};
