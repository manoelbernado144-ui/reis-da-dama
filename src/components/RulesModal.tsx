import React, { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  MessageSquareOff,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import { getDateLocaleForLang, useI18n } from '../lib/i18n';
import { formatSupabaseAuthError, supabase } from '../lib/supabase';
import type { User } from '../types';

interface RulesModalProps {
  open: boolean;
  user: User | null;
  token: string | null;
  mustAccept?: boolean;
  onAccepted: (updatedUser: User) => void;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({
  open,
  user,
  token,
  mustAccept = false,
  onAccepted,
  onClose,
}) => {
  const { lang, t } = useI18n();
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const alreadyAccepted = Boolean(user?.rulesAcceptedAt);

  const handleAccept = async () => {
    if (!token || !user) {
      setError(t('rules.loginRequired'));
      return;
    }
    if (!checked) {
      setError(t('rules.checkboxRequired'));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const acceptedAt = new Date().toISOString();
      const { error: updateErr } = await supabase.auth.updateUser({
        data: { rules_accepted_at: acceptedAt },
      });
      if (updateErr) {
        setError(formatSupabaseAuthError(updateErr, lang));
        return;
      }
      onAccepted({ ...user, rulesAcceptedAt: acceptedAt });
    } catch (err) {
      setError(formatSupabaseAuthError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-zinc-950 border border-amber-500/40 rounded-lg shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-zinc-950/95 border-b border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center">
              <Scale className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h2 className="font-display text-2xl text-white tracking-wide">
                {t('rules.title')}
              </h2>
              <p className="text-xs text-zinc-400">
                {mustAccept && !alreadyAccepted
                  ? t('rules.mustAcceptSubtitle')
                  : t('rules.defaultSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-white rounded-md hover:bg-zinc-900 transition-colors"
            aria-label={t('rules.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-sm text-zinc-300">
          {mustAccept && !alreadyAccepted && (
            <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-200 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs leading-relaxed">{t('rules.mustAcceptBanner')}</p>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-lg bg-zinc-900/90 border border-zinc-800 space-y-1.5">
              <div className="flex items-center gap-2 text-amber-400 font-semibold text-xs uppercase tracking-wider">
                <Clock className="w-4 h-4" />
                {t('rules.section1Title')}
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">{t('rules.section1Body')}</p>
            </div>

            <div className="p-4 rounded-lg bg-zinc-900/90 border border-zinc-800 space-y-1.5">
              <div className="flex items-center gap-2 text-emerald-400 font-semibold text-xs uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4" />
                {t('rules.section2Title')}
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">{t('rules.section2Body')}</p>
            </div>

            <div className="p-4 rounded-lg bg-zinc-900/90 border border-zinc-800 space-y-1.5">
              <div className="flex items-center gap-2 text-rose-400 font-semibold text-xs uppercase tracking-wider">
                <Ban className="w-4 h-4" />
                {t('rules.section3Title')}
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">{t('rules.section3Body')}</p>
            </div>

            <div className="p-4 rounded-lg bg-zinc-900/90 border border-zinc-800 space-y-1.5">
              <div className="flex items-center gap-2 text-sky-400 font-semibold text-xs uppercase tracking-wider">
                <MessageSquareOff className="w-4 h-4" />
                {t('rules.section4Title')}
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">{t('rules.section4Body')}</p>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-rose-950/35 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
            {t('rules.penaltyBanner')}
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
              {error}
            </div>
          )}

          {alreadyAccepted ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800">
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                {t('rules.alreadyAccepted', {
                  date: user?.rulesAcceptedAt
                    ? new Date(user.rulesAcceptedAt).toLocaleString(getDateLocaleForLang(lang))
                    : '',
                })}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold uppercase tracking-wider"
              >
                {t('rules.close')}
              </button>
            </div>
          ) : (
            <div className="space-y-4 pt-2 border-t border-zinc-800">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    setChecked(e.target.checked);
                    setError(null);
                  }}
                  className="mt-0.5 w-4 h-4 accent-amber-500 rounded cursor-pointer"
                />
                <span className="text-xs text-zinc-200 leading-relaxed">
                  {t('rules.checkboxLabel')}
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white text-xs font-semibold"
                >
                  {t('rules.cancel')}
                </button>
                <button
                  type="button"
                  disabled={loading || !checked || !token}
                  onClick={handleAccept}
                  className="px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-bold text-xs uppercase tracking-wider transition-colors"
                >
                  {loading ? t('rules.saving') : t('rules.acceptBtn')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
