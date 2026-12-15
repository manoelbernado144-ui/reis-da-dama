import React, { useState } from 'react';
import { Ban, Check, CheckCircle2, Globe, Lock, LogIn, UserPlus, X } from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { LANGUAGE_OPTIONS, useI18n } from '../lib/i18n';
import {
  detectBrowserLanguageCode,
  fetchOrSyncSupabaseUserProfile,
  formatSupabaseAuthError,
  getSupabaseConfigError,
  isSupabaseConfigured,
  saveUserLocalePreferencesToSupabase,
  supabase,
} from '../lib/supabase';
import type { LangCode, SupabaseAuthSession, User, UserBanInfo } from '../types';
import { WHATSAPP_SUPPORT_URL, WhatsAppIcon } from './WhatsAppSupport';

const CREST_IMG = '/src/assets/images/crest_reis_dama_1795994181132.jpg';

interface AuthModalProps {
  open: boolean;
  fullScreen?: boolean;
  initialMode?: 'login' | 'register';
  inviteCode?: string | null;
  banNotice?: { message: string; ban?: UserBanInfo | null } | null;
  onDismissBanNotice?: () => void;
  onClose: () => void;
  onSuccess: (token: string, user: User, session?: SupabaseAuthSession) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  fullScreen = false,
  initialMode = 'login',
  inviteCode = null,
  banNotice = null,
  onDismissBanNotice,
  onClose,
  onSuccess,
}) => {
  const {
    currency,
    countryCode: activeCurrencyCountry,
    currencySymbol,
    setLocaleCurrency,
  } = useCurrency();
  const { lang, countryCode, currentOption, setLanguage, t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [globeOpen, setGlobeOpen] = useState(false);

  React.useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
      setInfoMessage(null);
    }
  }, [open, initialMode]);

  if (!open) return null;

  function handleSelectCountry(code: LangCode) {
    const opt = LANGUAGE_OPTIONS.find((item) => item.code === code) || LANGUAGE_OPTIONS[0];
    setLocaleCurrency(opt.countryCode, opt.defaultCurrency);
    void setLanguage(opt.code, null);
    setGlobeOpen(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (!isSupabaseConfigured) {
      setError(
        getSupabaseConfigError() ||
          'Supabase configuration variables are missing.',
      );
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const activeCountry = (
      activeCurrencyCountry ||
      countryCode ||
      currentOption.countryCode ||
      'US'
    ).toUpperCase();
    const activeCurrency = currency || currentOption.defaultCurrency;

    setLoading(true);
    try {
      if (mode === 'login') {
        const { data, error: signInErr } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (signInErr) {
          setError(formatSupabaseAuthError(signInErr, lang));
          return;
        }

        if (!data.session?.access_token || !data.user) {
          setError(formatSupabaseAuthError(null, lang));
          return;
        }

        const mappedUser = await fetchOrSyncSupabaseUserProfile(data.user, {
          isRegister: false,
          fallbackCountryCode: activeCountry,
          fallbackLanguage: lang,
          fallbackCurrency: activeCurrency,
        });

        // If this account had no saved locale in Supabase profiles yet, sync the active
        // (auto-detected or selected) language, country, and currency to Supabase now.
        if (!mappedUser.hasSavedProfileLocale) {
          void saveUserLocalePreferencesToSupabase({
            lang,
            countryCode: activeCountry,
            currency: activeCurrency,
          });
        }

        onSuccess(data.session.access_token, mappedUser, {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_at: data.session.expires_at,
        });
        onClose();
        return;
      }

      const browserLang = detectBrowserLanguageCode(lang);
      const signupLang = lang || browserLang;

      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: {
            nome: cleanName,
            name: cleanName,
            country_code: activeCountry,
            language: signupLang,
            preferred_language: signupLang,
            currency: activeCurrency,
            ...(inviteCode ? { invite_code: inviteCode } : {}),
          },
        },
      });

      if (signUpErr) {
        setError(formatSupabaseAuthError(signUpErr, lang));
        return;
      }

      if (!data.user) {
        setError(formatSupabaseAuthError(null, lang));
        return;
      }

      if (!data.session?.access_token) {
        setInfoMessage(t('auth.confirmEmailNotice'));
        setMode('login');
        return;
      }

      const mappedUser = await fetchOrSyncSupabaseUserProfile(data.user, {
        isRegister: true,
        fallbackName: cleanName,
        fallbackCountryCode: activeCountry,
        fallbackLanguage: signupLang,
        fallbackCurrency: activeCurrency,
      });

      // Guarantee profiles.language, country_code, and currency are saved on Supabase
      void saveUserLocalePreferencesToSupabase({
        lang: signupLang,
        countryCode: activeCountry,
        currency: activeCurrency,
      });

      onSuccess(data.session.access_token, mappedUser, {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at,
      });
      onClose();
    } catch (err) {
      setError(formatSupabaseAuthError(err, lang));
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword() {
    setError(null);
    setInfoMessage(null);
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError(t('auth.resetEnterEmail'));
      return;
    }
    setLoading(true);
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      });
      if (resetErr) {
        setError(formatSupabaseAuthError(resetErr, lang));
        return;
      }
      setInfoMessage(t('auth.resetSent', { email: normalizedEmail }));
    } catch (err) {
      setError(formatSupabaseAuthError(err, lang));
    } finally {
      setLoading(false);
    }
  }

  const cardContent = (
    <div className="relative w-full max-w-md rounded-2xl border border-zinc-800/90 bg-[#0D0D0F] p-6 shadow-2xl sm:p-7">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-4">
        <div className="flex items-center gap-3">
          {fullScreen && (
            <img
              src={CREST_IMG}
              alt="REIS DA DAMA"
              className="h-11 w-11 shrink-0 rounded-xl border border-[#FACC15]/40 object-cover shadow"
            />
          )}
          <div>
            {fullScreen && (
              <div className="text-[10px] font-extrabold tracking-[0.22em] text-[#FACC15] uppercase">
                REIS DA DAMA
              </div>
            )}
            <h2 className="font-display text-2xl font-bold tracking-wide text-white uppercase">
              {mode === 'login' ? t('auth.loginTitle') : t('auth.registerTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              {mode === 'login' ? t('auth.loginSubtitle') : t('auth.registerSubtitle')}
            </p>
          </div>
        </div>

        <div className="relative flex shrink-0 items-center gap-1.5">
          {fullScreen && (
            <button
              type="button"
              onClick={() => setGlobeOpen((v) => !v)}
              aria-label={t('notif.selectCountryLang')}
              title={`${currentOption.countryName} · ${currentOption.label} (${currencySymbol})`}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-bold text-zinc-200 transition-colors hover:border-[#FACC15] hover:text-white"
            >
              <Globe className="h-3.5 w-3.5 text-[#FACC15]" />
              <span>{currentOption.flag}</span>
              <span className="font-mono text-[10px]">{currencySymbol}</span>
            </button>
          )}
          {!fullScreen && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('auth.close')}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          )}

          {fullScreen && globeOpen && (
            <div className="absolute top-full right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-zinc-800 bg-[#0D0D0F] shadow-2xl">
              <div className="border-b border-zinc-800 bg-zinc-950 px-3 py-2 text-[11px] font-bold text-zinc-300">
                {t('settings.title')}
              </div>
              <div className="max-h-64 overflow-y-auto p-1">
                {LANGUAGE_OPTIONS.map((opt) => {
                  const active = opt.code === lang;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => handleSelectCountry(opt.code)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold ${
                        active ? 'bg-[#FACC15] text-black' : 'text-zinc-200 hover:bg-zinc-900'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span>{opt.flag}</span>
                        <span className="truncate">{opt.countryName}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 font-mono text-[10px]">
                        <span>{opt.defaultCurrency === 'BRL' ? 'R$' : 'US$'}</span>
                        {active && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {banNotice && (
        <div className="mt-4 flex items-start justify-between gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
          <div className="flex items-start gap-2">
            <Ban className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <div className="font-bold text-red-300">{banNotice.message}</div>
              {banNotice.ban?.reason && (
                <div className="mt-0.5 text-[11px] text-red-200/80">
                  {t('header.banReason')} {banNotice.ban.reason}
                </div>
              )}
            </div>
          </div>
          {onDismissBanNotice && (
            <button
              type="button"
              onClick={onDismissBanNotice}
              aria-label={t('header.closeNotice')}
              className="rounded p-0.5 text-red-300/80 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-zinc-900 p-1">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError(null);
          }}
          className={`min-h-[40px] rounded-md px-3 text-xs font-semibold transition-colors ${
            mode === 'login' ? 'bg-[#FACC15] text-black' : 'text-zinc-400 hover:text-white'
          }`}
        >
          {t('auth.loginTab')}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError(null);
          }}
          className={`min-h-[40px] rounded-md px-3 text-xs font-semibold transition-colors ${
            mode === 'register' ? 'bg-[#FACC15] text-black' : 'text-zinc-400 hover:text-white'
          }`}
        >
          {t('auth.registerTab')}
        </button>
      </div>

      {mode === 'register' && inviteCode && (
        <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-200">
          {t('auth.inviteBanner', { code: inviteCode })}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        {mode === 'register' && (
          <div>
            <label className="block text-xs font-medium text-zinc-300" htmlFor="auth-name">
              {t('auth.nameLabel')}
            </label>
            <input
              id="auth-name"
              type="text"
              required
              minLength={2}
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('auth.namePlaceholder')}
              className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-zinc-300" htmlFor="auth-email">
            {t('auth.emailLabel')}
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('auth.emailPlaceholder')}
            className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label className="block text-xs font-medium text-zinc-300" htmlFor="auth-password">
              {t('auth.passwordLabel')}
            </label>
            {mode === 'login' && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleResetPassword()}
                className="text-[11px] font-semibold text-[#FACC15] hover:underline disabled:opacity-50"
              >
                {t('auth.forgotPassword')}
              </button>
            )}
          </div>
          <input
            id="auth-password"
            type="password"
            required
            minLength={6}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t('auth.passwordPlaceholder')}
            className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
          />
        </div>

        {infoMessage && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>{infoMessage}</span>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs break-words text-red-300">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 py-2.5 text-sm font-bold text-black transition-colors hover:bg-[#EAB308] disabled:opacity-60"
        >
          {mode === 'login' ? <LogIn className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
          <span>
            {loading
              ? t('auth.validating')
              : mode === 'login'
                ? t('auth.loginBtn')
                : t('auth.registerBtn')}
          </span>
        </button>
      </form>

      {fullScreen && (
        <div className="mt-5 flex items-center justify-between border-t border-zinc-800/80 pt-4 text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-[#FACC15]/80" />
            <span>{t('auth.protectedSession')}</span>
          </span>
          <a
            href={WHATSAPP_SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-semibold text-emerald-400 hover:text-emerald-300"
          >
            <WhatsAppIcon className="h-3.5 w-3.5" />
            <span>{t('auth.supportLabel')}</span>
          </a>
        </div>
      )}
    </div>
  );

  if (fullScreen) {
    return (
      <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-[#050507] px-4 py-8 text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(250,204,21,0.12),transparent_52%)]"
        />
        <div className="relative z-10 flex w-full max-w-md flex-col items-center">
          {cardContent}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      {cardContent}
    </div>
  );
};


