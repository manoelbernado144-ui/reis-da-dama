import React, { useState } from 'react';
import { Ban, CheckCircle2, Lock, LogIn, UserPlus, X } from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { useI18n } from '../lib/i18n';
import {
  fetchOrSyncSupabaseUserProfile,
  formatSupabaseAuthError,
  getSupabaseConfigError,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';
import type { SupabaseAuthSession, User, UserBanInfo } from '../types';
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
  const { isBrazil, formatMoney, currencyLabel } = useCurrency();
  const { t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
      setInfoMessage(null);
    }
  }, [open, initialMode]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (!isSupabaseConfigured) {
      setError(
        getSupabaseConfigError() ||
          'Variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY não configuradas.',
      );
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const countryCode = isBrazil ? 'BR' : 'INTL';

    setLoading(true);
    try {
      if (mode === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (error) {
          setError(formatSupabaseAuthError(error));
          return;
        }

        if (!data.session?.access_token || !data.user) {
          setError('Sessão não retornada pelo Supabase Auth. Tente novamente.');
          return;
        }

        const mappedUser = await fetchOrSyncSupabaseUserProfile(data.user, {
          isRegister: false,
          fallbackCountryCode: countryCode,
        });

        onSuccess(data.session.access_token, mappedUser, {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_at: data.session.expires_at,
        });
        onClose();
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: {
            nome: cleanName,
            name: cleanName,
            country_code: countryCode,
            ...(inviteCode ? { invite_code: inviteCode } : {}),
          },
        },
      });

      if (error) {
        setError(formatSupabaseAuthError(error));
        return;
      }

      if (!data.user) {
        setError('Usuário não retornado pelo Supabase Auth.');
        return;
      }

      if (!data.session?.access_token) {
        setInfoMessage(
          'Conta criada! Verifique seu e-mail para confirmar o cadastro e depois faça login.',
        );
        setMode('login');
        return;
      }

      const mappedUser = await fetchOrSyncSupabaseUserProfile(data.user, {
        isRegister: true,
        fallbackName: cleanName,
        fallbackCountryCode: countryCode,
      });

      onSuccess(data.session.access_token, mappedUser, {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at,
      });
      onClose();
    } catch (err) {
      setError(formatSupabaseAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword() {
    setError(null);
    setInfoMessage(null);
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Digite seu e-mail acima para receber o link de redefinição de senha.');
      return;
    }
    setLoading(true);
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      });
      if (resetErr) {
        setError(formatSupabaseAuthError(resetErr));
        return;
      }
      setInfoMessage(
        'Se este e-mail estiver cadastrado, enviamos um link de redefinição de senha. Verifique sua caixa de entrada e spam.',
      );
    } catch (err) {
      setError(formatSupabaseAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  const cardContent = (
    <div className="w-full max-w-md rounded-2xl border border-zinc-800/90 bg-[#0D0D0F] p-6 shadow-2xl sm:p-7">
      <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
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
              {mode === 'login'
                ? `Acesso restrito a jogadores autenticados (${currencyLabel})`
                : `Crie sua conta para jogar · Apostas a partir de ${formatMoney(200)}`}
            </p>
          </div>
        </div>
        {!fullScreen && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {banNotice && (
        <div className="mt-4 flex items-start justify-between gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
          <div className="flex items-start gap-2">
            <Ban className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <div className="font-bold text-red-300">{banNotice.message}</div>
              {banNotice.ban?.reason && (
                <div className="mt-0.5 text-[11px] text-red-200/80">
                  Motivo: {banNotice.ban.reason}
                </div>
              )}
            </div>
          </div>
          {onDismissBanNotice && (
            <button
              type="button"
              onClick={onDismissBanNotice}
              aria-label="Fechar aviso"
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
          {t('auth.tabLogin')}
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
          {t('auth.tabRegister')}
        </button>
      </div>

      {mode === 'register' && inviteCode && (
        <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-200">
          {t('auth.inviteActive', { code: inviteCode })}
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
              placeholder="Ex: Gabriel Camisa 10"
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
            placeholder="seu@email.com"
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
                Esqueci minha senha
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
            placeholder="••••••"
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
              ? 'Validando...'
              : mode === 'login'
                ? t('auth.submitLogin')
                : t('auth.submitRegister')}
          </span>
        </button>
      </form>

      {fullScreen && (
        <div className="mt-5 flex items-center justify-between border-t border-zinc-800/80 pt-4 text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-[#FACC15]/80" />
            <span>Sessão protegida</span>
          </span>
          <a
            href={WHATSAPP_SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-semibold text-emerald-400 hover:text-emerald-300"
          >
            <WhatsAppIcon className="h-3.5 w-3.5" />
            <span>Suporte</span>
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


