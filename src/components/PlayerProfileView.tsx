import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Camera,
  Check,
  Coins,
  Copy,
  Globe,
  History,
  Lock,
  LogOut,
  RefreshCw,
  Trophy,
  User as UserIcon,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { SUPPORTED_CURRENCIES, formatBrl } from '../lib/format';
import { getDateLocaleForLang, useI18n } from '../lib/i18n';
import { supabase } from '../lib/supabase';
import { getCountryForCurrency, getLangForCurrency } from '../lib/translator';
import type { CurrencyCode, MatchHistoryRecord, User } from '../types';
import { BADGE_META, PlayerAvatar, PlayerBadge, normalizeBadgeTier } from './PlayerBadge';

interface PlayerProfileViewProps {
  token: string | null;
  user: User | null;
  onUserUpdated: (updated: User) => void;
  onRequireLogin: () => void;
  onOpenWallet: (initial: 'deposit' | 'withdraw') => void;
  onRefreshUser: () => Promise<void>;
  onLogout?: () => void;
  onOpenLanguageSettings?: () => void;
}

interface HistoryResponse {
  wins: number;
  losses: number;
  draws: number;
  winRatePct: number;
  items: MatchHistoryRecord[];
  supabaseHistoryConnected?: boolean;
}

function formatDateTimeLocale(iso: string | null | undefined, dateLocale: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(dateLocale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Arquivo de imagem inválido.'));
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(rawDataUrl);
      img.onload = () => {
        try {
          const maxSide = 512;
          const side = Math.min(img.width, img.height);
          const sx = Math.max(0, Math.floor((img.width - side) / 2));
          const sy = Math.max(0, Math.floor((img.height - side) / 2));
          const targetSize = Math.min(maxSide, side);
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);
          resolve(canvas.toDataURL('image/jpeg', 0.88));
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const PlayerProfileView: React.FC<PlayerProfileViewProps> = ({
  token,
  user,
  onUserUpdated,
  onRequireLogin,
  onOpenWallet,
  onRefreshUser,
  onLogout,
  onOpenLanguageSettings,
}) => {
  const { currency, setLocaleCurrency, formatMoney } = useCurrency();
  const { lang, currentOption, setLanguage, t } = useI18n();
  const dateLocale = getDateLocaleForLang(lang);
  const [subTab, setSubTab] = useState<'perfil' | 'historico'>('perfil');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const [historyData, setHistoryData] = useState<HistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadHistory = useCallback(async () => {
    if (!token) return;
    setHistoryLoading(true);
    try {
      const res = await fetch('/api/profile/history', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as HistoryResponse;
        setHistoryData(data);
      }
    } catch {
      // ignore transient network error
    } finally {
      setHistoryLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token && user?.id) {
      void loadHistory();
    }
  }, [token, user?.id, loadHistory]);

  // Pull fresh Saldo em R$ directly from Supabase `profiles` (same column edited by ADM)
  // on open, on window focus, every 4s while viewing Perfil, and via Supabase Realtime if available
  useEffect(() => {
    if (!token || !user?.id) return;

    void onRefreshUser();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void onRefreshUser();
      }
    }, 4000);

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void onRefreshUser();
      }
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (supabase) {
      try {
        channel = supabase
          .channel(`profile-balance-${user.id}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'profiles',
              filter: `id=eq.${user.id}`,
            },
            () => {
              void onRefreshUser();
            },
          )
          .subscribe();
      } catch {
        // fallback polling + WebSocket continue working automatically
      }
    }

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      if (channel && supabase) {
        void supabase.removeChannel(channel);
      }
    };
  }, [token, user?.id, onRefreshUser]);

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !token) return;

    setPhotoError(null);
    setPhotoFeedback(null);

    if (!file.type.startsWith('image/')) {
      setPhotoError(t('profile.photoTypeError'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setPhotoError(t('profile.photoSizeError'));
      return;
    }

    setUploadingPhoto(true);
    try {
      const imageDataUrl = await compressImageFileToDataUrl(file);
      const res = await fetch('/api/profile/avatar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ imageDataUrl }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        avatarUrl?: string;
        user?: User;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setPhotoError(data.error || 'Error saving photo.');
        return;
      }
      onUserUpdated(data.user);
      setPhotoFeedback(t('profile.photoUpdated'));
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Error uploading photo.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  function handleCopyId() {
    if (!user?.id) return;
    try {
      void navigator.clipboard.writeText(user.id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  if (!user || !token) {
    return (
      <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#FACC15]/30 bg-[#FACC15]/10 text-[#FACC15]">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="font-display mt-4 text-3xl font-extrabold text-white uppercase">
            {t('profile.title')}
          </h1>
          <p className="mt-2 text-sm text-zinc-400">{t('profile.loginPrompt')}</p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="mt-6 min-h-[46px] rounded-lg bg-[#FACC15] px-6 text-sm font-extrabold text-black uppercase hover:bg-[#EAB308]"
          >
            {t('profile.loginBtn')}
          </button>
        </div>
      </section>
    );
  }

  const badgeTier = normalizeBadgeTier(user.badge);
  const badgeMeta = BADGE_META[badgeTier];
  const unifiedBalanceCents = Math.max(0, user.balanceCents || 0);

  const totalWins = historyData ? historyData.wins : user.wins || 0;
  const totalLosses = historyData ? historyData.losses : user.losses || 0;
  const decidedMatches = totalWins + totalLosses;
  const winRatePct = historyData
    ? historyData.winRatePct
    : decidedMatches > 0
      ? Math.round((totalWins / decidedMatches) * 100)
      : 0;
  const historyItems = historyData?.items ?? [];

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-5">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-wide text-white uppercase sm:text-4xl">
            {t('profile.title')}
          </h1>
          <p className="mt-1 text-sm text-zinc-400">{t('profile.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('perfil')}
            className={`flex min-h-[42px] items-center gap-2 rounded-lg px-4 text-xs font-extrabold uppercase transition-colors ${
              subTab === 'perfil'
                ? 'bg-[#FACC15] text-black'
                : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
            }`}
          >
            <UserIcon className="h-4 w-4" />
            <span>{t('profile.tabProfile')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('historico');
              void loadHistory();
            }}
            className={`flex min-h-[42px] items-center gap-2 rounded-lg px-4 text-xs font-extrabold uppercase transition-colors ${
              subTab === 'historico'
                ? 'bg-[#FACC15] text-black'
                : 'border border-zinc-800 bg-[#0D0D0F] text-zinc-300 hover:text-white'
            }`}
          >
            <History className="h-4 w-4" />
            <span>{t('profile.tabHistory', { count: historyItems.length })}</span>
          </button>
          {onOpenLanguageSettings && (
            <button
              type="button"
              onClick={onOpenLanguageSettings}
              className="flex min-h-[42px] items-center gap-2 rounded-lg border border-zinc-800 bg-[#0D0D0F] px-3.5 text-xs font-bold text-zinc-200 transition-colors hover:border-[#FACC15] hover:text-[#FACC15]"
            >
              <Globe className="h-4 w-4 text-[#FACC15]" />
              <span className="whitespace-nowrap">
                {currentOption.shortLabel} · {currency}
              </span>
            </button>
          )}
        </div>
      </div>

      {photoError && (
        <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300">
          {photoError}
        </div>
      )}
      {photoFeedback && (
        <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
          {photoFeedback}
        </div>
      )}

      {subTab === 'perfil' && (
        <div className="mt-6 space-y-6">
          {/* Player Identity Card */}
          <div className="rounded-2xl border border-zinc-800 bg-[#0D0D0F] p-6">
            <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
              {/* Photo + Upload from Gallery */}
              <div className="flex flex-col items-center gap-3">
                <div className="relative">
                  <PlayerAvatar
                    name={user.name}
                    avatarUrl={user.avatarUrl}
                    badge={badgeTier}
                    size="xl"
                    seed={user.id}
                  />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    title="Trocar foto da galeria"
                    className="absolute right-0 bottom-0 flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#0D0D0F] bg-[#FACC15] text-black shadow-lg transition-colors hover:bg-[#EAB308] disabled:opacity-50"
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileSelected}
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#FACC15]/50 bg-[#FACC15]/10 px-3.5 text-xs font-extrabold text-[#FACC15] uppercase transition-colors hover:bg-[#FACC15] hover:text-black disabled:opacity-50"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>
                    {uploadingPhoto ? t('profile.uploadingPhoto') : t('profile.changePhoto')}
                  </span>
                </button>
              </div>

              {/* Player Info */}
              <div className="flex-1 text-center sm:text-left">
                <div className="flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
                  <h2 className="font-display text-3xl font-extrabold text-white uppercase">
                    {user.name}
                  </h2>
                  <PlayerBadge tier={badgeTier} size="md" showFullLabel />
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-400 sm:justify-start">
                  <span>ID:</span>
                  <code className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-200">
                    {user.id}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyId}
                    className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] font-semibold text-zinc-300 hover:border-[#FACC15] hover:text-[#FACC15]"
                  >
                    {copiedId ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedId ? t('profile.copiedId') : t('profile.copyId')}</span>
                  </button>
                </div>

                <div className="mt-3 rounded-xl border border-zinc-800/90 bg-zinc-950 px-4 py-3 text-xs text-zinc-300">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-white">
                      {badgeMeta.label}
                      {user.rankPosition
                        ? ` ${t('profile.rankPosition', { pos: user.rankPosition })}`
                        : ''}
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      {t('profile.badgeGuideShort')}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Stats & Balance Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold tracking-wider text-[#FACC15] uppercase">
                  {t('profile.balanceCardTitle', { currency })}
                </span>
                <Wallet className="h-4 w-4 text-[#FACC15]" />
              </div>
              <div className="font-mono-num mt-2 text-2xl font-extrabold text-white">
                {formatMoney(unifiedBalanceCents)}
              </div>
              {currency !== 'BRL' && (
                <div className="mt-0.5 font-mono text-[11px] text-zinc-400 tabular-nums">
                  Supabase: {formatBrl(unifiedBalanceCents)}
                </div>
              )}
              <div className="mt-2.5 flex items-center gap-1.5">
                <Coins className="h-3.5 w-3.5 shrink-0 text-[#FACC15]" />
                <select
                  aria-label={t('settings.currencySection')}
                  value={currency}
                  onChange={(e) => {
                    const nextCurr = e.target.value as CurrencyCode;
                    const nextLang = getLangForCurrency(nextCurr, lang);
                    const nextCountry = getCountryForCurrency(nextCurr);
                    setLocaleCurrency(nextCountry, nextCurr);
                    void setLanguage(nextLang, token, nextCurr, nextCountry);
                  }}
                  className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] font-bold text-zinc-100 focus:border-[#FACC15] focus:outline-none"
                >
                  {SUPPORTED_CURRENCIES.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.flag} {opt.code} · {opt.symbol}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => onOpenWallet('deposit')}
                className="mt-2.5 text-[11px] font-bold text-[#FACC15] hover:underline"
              >
                {t('profile.walletLink')}
              </button>
            </div>

            <div className="rounded-xl border border-amber-500/40 bg-[#0D0D0F] p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wider text-amber-300 uppercase">
                  {t('profile.pointsCardTitle')}
                </span>
                <Award className="h-4 w-4 text-amber-400" />
              </div>
              <div className="font-mono-num mt-2 text-3xl font-extrabold text-[#FACC15]">
                {typeof user.points === 'number' ? user.points : totalWins * 3} pts
              </div>
              <div className="mt-1 text-[11px] text-zinc-400">
                {t('profile.pointsCardDesc')}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-[#0D0D0F] p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wider text-zinc-400 uppercase">
                  {t('profile.totalWins')}
                </span>
                <Trophy className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="font-mono-num mt-2 text-3xl font-extrabold text-emerald-400">
                {totalWins}
              </div>
            </div>

            <div className="rounded-xl border border-red-500/30 bg-[#0D0D0F] p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wider text-zinc-400 uppercase">
                  {t('profile.totalLosses')}
                </span>
                <XCircle className="h-4 w-4 text-red-400" />
              </div>
              <div className="font-mono-num mt-2 text-3xl font-extrabold text-red-400">
                {totalLosses}
              </div>
            </div>
          </div>

          {/* Automatic Badges Guide */}
          <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <div className="flex items-center gap-2 text-sm font-extrabold text-white uppercase">
              <Award className="h-4 w-4 text-[#FACC15]" />
              <span>{t('profile.badgesTitle')}</span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-[#FACC15]/40 bg-zinc-950 p-3.5">
                <PlayerBadge tier="ouro" size="sm" showFullLabel />
                <p className="mt-2 text-xs text-zinc-400">{t('profile.goldDesc')}</p>
              </div>
              <div className="rounded-lg border border-slate-400/35 bg-zinc-950 p-3.5">
                <PlayerBadge tier="prata" size="sm" showFullLabel />
                <p className="mt-2 text-xs text-zinc-400">{t('profile.silverDesc')}</p>
              </div>
              <div className="rounded-lg border border-amber-700/45 bg-zinc-950 p-3.5">
                <PlayerBadge tier="bronze" size="sm" showFullLabel />
                <p className="mt-2 text-xs text-zinc-400">{t('profile.bronzeDesc')}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'historico' && (
        <div className="mt-6 space-y-5">
          {/* Top Summary */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#FACC15]/35 bg-[#0D0D0F] px-5 py-4">
            <div className="flex flex-wrap items-center gap-3 text-sm font-extrabold sm:gap-5 sm:text-base">
              <span className="text-emerald-400">
                {t('profile.summaryWins')} <span className="font-mono-num">{totalWins}</span>
              </span>
              <span className="text-zinc-700">|</span>
              <span className="text-red-400">
                {t('profile.summaryLosses')} <span className="font-mono-num">{totalLosses}</span>
              </span>
              <span className="text-zinc-700">|</span>
              <span className="text-[#FACC15]">
                {t('profile.summaryWinRate')} <span className="font-mono-num">{winRatePct}%</span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                void onRefreshUser();
                void loadHistory();
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-900"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#FACC15] ${historyLoading ? 'animate-spin' : ''}`}
              />
              <span>{t('profile.refresh')}</span>
            </button>
          </div>

          {/* Match History Table */}
          <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-[#0D0D0F]">
            <table className="w-full min-w-[540px] border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-zinc-800 bg-zinc-950 text-xs font-bold tracking-wider text-zinc-400 uppercase">
                  <th className="px-4 py-3.5">{t('profile.colDate')}</th>
                  <th className="px-4 py-3.5">{t('profile.colOpponent')}</th>
                  <th className="px-4 py-3.5 text-center">{t('profile.colResult')}</th>
                  <th className="px-4 py-3.5 text-right">{t('profile.colPrize')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {historyLoading && !historyData ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-zinc-400">
                      {t('profile.loadingHistory')}
                    </td>
                  </tr>
                ) : historyItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-zinc-400">
                      {t('profile.emptyHistory')}
                    </td>
                  </tr>
                ) : (
                  historyItems.map((item) => (
                    <tr key={item.id} className="transition-colors hover:bg-zinc-900/50">
                      <td className="font-mono-num px-4 py-3.5 whitespace-nowrap text-zinc-300">
                        {formatDateTimeLocale(item.data, dateLocale)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-white">{item.adversario}</div>
                        {item.gameName && (
                          <div className="text-[11px] text-zinc-500">{item.gameName}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        {item.resultado === 'vitoria' ? (
                          <span className="inline-flex items-center rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-400 uppercase">
                            {t('profile.resultWin')}
                          </span>
                        ) : item.resultado === 'derrota' ? (
                          <span className="inline-flex items-center rounded border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-red-400 uppercase">
                            {t('profile.resultLoss')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded border border-zinc-600 bg-zinc-800/60 px-2.5 py-0.5 text-[11px] font-extrabold text-zinc-300 uppercase">
                            {t('profile.resultDraw')}
                          </span>
                        )}
                      </td>
                      <td className="font-mono-num px-4 py-3.5 text-right font-bold whitespace-nowrap">
                        {item.premioCents > 0 ? (
                          <span className="text-emerald-400">+{formatMoney(item.premioCents)}</span>
                        ) : (
                          <span className="text-zinc-500">{formatMoney(0)}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {onLogout && (
        <div className="mt-8 border-t border-zinc-800 pt-6">
          <button
            type="button"
            onClick={onLogout}
            className="flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-xl bg-red-600 px-6 py-3.5 text-sm font-extrabold tracking-wide text-white uppercase shadow-lg transition-colors hover:bg-red-700 active:bg-red-800"
          >
            <LogOut className="h-5 w-5 shrink-0" />
            <span>{t('profile.logoutBtn')}</span>
          </button>
        </div>
      )}
    </section>
  );
};
