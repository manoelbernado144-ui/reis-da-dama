import React, { useState } from 'react';
import { Check, Copy, Gift, Instagram, LogIn, Share2, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import type { User } from '../types';
import { WhatsAppIcon } from './WhatsAppSupport';

interface InviteModalProps {
  open: boolean;
  token: string | null;
  user: User | null;
  onClose: () => void;
  onRequireLogin: () => void;
  onInviteShared?: () => void;
}

export function buildInviteUrl(referralCode: string): string {
  if (typeof window === 'undefined') {
    return `https://reisdadama.com/jogar?convite=${encodeURIComponent(referralCode)}`;
  }
  return `${window.location.origin}/jogar?convite=${encodeURIComponent(referralCode)}`;
}

export async function trackInviteShare(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await fetch('/api/referrals/share', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // ignore transient network errors
  }
}

export const InviteModal: React.FC<InviteModalProps> = ({
  open,
  token,
  user,
  onClose,
  onRequireLogin,
  onInviteShared,
}) => {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [instaNotice, setInstaNotice] = useState(false);

  if (!open) return null;

  const inviteCode = user?.referralCode || '';
  const inviteUrl = inviteCode ? buildInviteUrl(inviteCode) : '';
  const shareText = `Vem jogar comigo no REIS DA DAMA! Salas online entre jogadores reais: ${inviteUrl}`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  async function handleCopyLink() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      // ignore clipboard restrictions
    }
    setCopied(true);
    setInstaNotice(false);
    setTimeout(() => setCopied(false), 2500);
    await trackInviteShare(token);
    onInviteShared?.();
  }

  async function handleWhatsAppClick() {
    await trackInviteShare(token);
    onInviteShared?.();
  }

  async function handleInstagramClick() {
    if (inviteUrl) {
      try {
        await navigator.clipboard.writeText(shareText);
      } catch {
        // ignore clipboard restrictions
      }
    }
    setInstaNotice(true);
    await trackInviteShare(token);
    onInviteShared?.();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#FACC15]/40 bg-[#0D0D0F] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FACC15]/15 text-[#FACC15]">
              <Gift className="h-6 w-6" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-extrabold tracking-wide text-white uppercase">
                {t('invite.title')}
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t('invite.freeSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!user || !token ? (
          <div className="mt-6 rounded-xl border border-zinc-800 bg-zinc-950 p-5 text-center">
            <Share2 className="mx-auto h-9 w-9 text-[#FACC15]" />
            <p className="mt-3 text-sm font-semibold text-white">{t('invite.loginPrompt')}</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequireLogin();
              }}
              className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#FACC15] px-6 py-2.5 text-sm font-extrabold text-black uppercase hover:bg-[#EAB308]"
            >
              <LogIn className="h-4 w-4" />
              <span>{t('invite.loginCta')}</span>
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-zinc-400">{t('invite.yourLink')}</span>
                <span className="font-mono-num rounded bg-[#FACC15]/15 px-2 py-0.5 font-bold text-[#FACC15]">
                  {inviteCode}
                </span>
              </div>
              <div className="font-mono-num mt-2 truncate rounded-lg border border-zinc-800 bg-black px-3 py-2.5 text-xs text-white">
                {inviteUrl}
              </div>
              <div className="mt-2 text-[11px] text-zinc-500">
                reisdadama.com/jogar?convite={inviteCode}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3">
              {/* 1. Copiar Link de Convite */}
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#FACC15] px-4 py-3 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#EAB308]"
              >
                {copied ? <Check className="h-5 w-5" /> : <Copy className="h-5 w-5" />}
                <span>{copied ? t('invite.linkCopied') : t('invite.copyLink')}</span>
              </button>

              {/* 2. Enviar pelo WhatsApp */}
              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleWhatsAppClick}
                className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#25D366] px-4 py-3 text-sm font-extrabold text-black uppercase transition-colors hover:bg-[#2be070]"
              >
                <WhatsAppIcon className="h-5 w-5" />
                <span>{t('invite.sendWhatsApp')}</span>
              </a>

              {/* 3. Enviar pelo Instagram */}
              <a
                href="https://www.instagram.com/direct/inbox/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleInstagramClick}
                className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-pink-500/40 bg-gradient-to-r from-pink-600/90 via-fuchsia-600/90 to-amber-500/90 px-4 py-3 text-sm font-extrabold text-white uppercase transition-opacity hover:opacity-95"
              >
                <Instagram className="h-5 w-5" />
                <span>{t('invite.sendInstagram')}</span>
              </a>
            </div>

            {instaNotice && (
              <div className="rounded-lg border border-pink-500/30 bg-pink-500/10 px-3.5 py-2.5 text-xs text-pink-200">
                {t('invite.instaNotice')}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
