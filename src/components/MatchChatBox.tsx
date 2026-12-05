import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { containsProfanity } from '../lib/profanity';
import type { RoomChatMessage } from '../types';

export const MATCH_QUICK_CHAT_OPTIONS = [
  'Boa jogada! 👏',
  'Sua vez 😅',
  'Vamos lá!',
  'Boa sorte!',
  'Quase te peguei!',
  'GG!',
] as const;

interface MatchChatBoxProps {
  messages: RoomChatMessage[];
  mySlot: 1 | 2;
  opponentName: string | null;
  blockedNotice: string | null;
  onClearBlockedNotice: () => void;
  onSendMessage: (text: string) => void;
}

export const MatchChatBox: React.FC<MatchChatBoxProps> = ({
  messages,
  mySlot,
  opponentName,
  blockedNotice,
  onClearBlockedNotice,
  onSendMessage,
}) => {
  const [draft, setDraft] = useState('');
  const [localBlocked, setLocalBlocked] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  const activeBlockWarning = localBlocked || blockedNotice;

  function submitText(raw: string) {
    const cleaned = raw.trim();
    if (!cleaned) return;
    if (containsProfanity(cleaned)) {
      setLocalBlocked('Mensagem bloqueada por violar as regras');
      return;
    }
    setLocalBlocked(null);
    onClearBlockedNotice();
    onSendMessage(cleaned);
    setDraft('');
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    submitText(draft);
  }

  return (
    <div className="flex flex-col rounded-xl border border-zinc-800 bg-[#0D0D0F] p-4">
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#FACC15]" />
          <span className="text-xs font-extrabold tracking-wide text-white uppercase">
            Chat da Partida
          </span>
        </div>
        <span className="text-[11px] text-zinc-400">
          Só você e {opponentName || 'Adversário'}
        </span>
      </div>

      {/* Quick preset buttons */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {MATCH_QUICK_CHAT_OPTIONS.map((phrase) => (
          <button
            key={phrase}
            type="button"
            onClick={() => submitText(phrase)}
            className="min-h-[32px] rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[11px] font-bold text-zinc-200 transition-colors hover:border-[#FACC15] hover:bg-[#FACC15]/15 hover:text-[#FACC15]"
          >
            {phrase}
          </button>
        ))}
      </div>

      {/* Messages history */}
      <div
        ref={listRef}
        className="mt-3 h-40 space-y-2 overflow-y-auto rounded-lg border border-zinc-800/80 bg-zinc-950 p-2.5 text-xs"
      >
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-[11px] text-zinc-500">
            Envie uma mensagem rápida ou escreva para o adversário.
          </div>
        ) : (
          messages.map((m) => {
            const isMine = m.senderSlot === mySlot;
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3 py-1.5 ${
                    isMine
                      ? 'bg-[#FACC15] font-semibold text-black'
                      : 'border border-zinc-700 bg-zinc-900 text-white'
                  }`}
                >
                  <span
                    className={`block text-[10px] font-bold ${
                      isMine ? 'text-black/70' : 'text-[#FACC15]'
                    }`}
                  >
                    {m.senderName}
                  </span>
                  <span className="break-words">{m.text}</span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {activeBlockWarning && (
        <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-300">
          <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
          <span>{activeBlockWarning}</span>
        </div>
      )}

      <form onSubmit={handleFormSubmit} className="mt-3 flex gap-2">
        <input
          type="text"
          maxLength={140}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (localBlocked) setLocalBlocked(null);
            if (blockedNotice) onClearBlockedNotice();
          }}
          placeholder="Escreva uma mensagem..."
          className="min-h-[40px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs text-white placeholder-zinc-500 focus:border-[#FACC15] focus:outline-none"
        />
        <button
          type="submit"
          aria-label="Enviar mensagem"
          className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#FACC15] px-3.5 text-xs font-extrabold text-black transition-colors hover:bg-[#EAB308]"
        >
          <Send className="h-3.5 w-3.5" />
          <span>Enviar</span>
        </button>
      </form>
    </div>
  );
};
