import React from 'react';
import { Check, Coins, Globe, Languages, X } from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { LANGUAGE_OPTIONS, useI18n } from '../lib/i18n';
import { saveUserLocalePreferencesToSupabase } from '../lib/supabase';
import type { CurrencyCode } from '../types';

interface LanguageSettingsModalProps {
  open: boolean;
  token: string | null;
  onClose: () => void;
}

const CURRENCY_OPTIONS: Array<{
  code: CurrencyCode;
  symbol: string;
  label: string;
}> = [
  { code: 'BRL', symbol: 'R$', label: 'Brazilian Real (BRL)' },
  { code: 'USD', symbol: 'US$', label: 'US Dollar (USD)' },
  { code: 'EUR', symbol: '€', label: 'Euro (EUR)' },
  { code: 'GBP', symbol: '£', label: 'British Pound (GBP)' },
];

export const LanguageSettingsModal: React.FC<LanguageSettingsModalProps> = ({
  open,
  token,
  onClose,
}) => {
  const { lang, countryCode, setLanguage, autoTranslate, setAutoTranslate, t } = useI18n();
  const { currency, exchangeRate, setCurrencyPreference, setLocaleCurrency } = useCurrency();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t('settings.title')}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#FACC15]/40 bg-[#0D0D0F] p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FACC15]/15 text-[#FACC15]">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-extrabold tracking-wide text-white uppercase">
                {t('settings.title')}
              </h2>
              <p className="text-xs text-zinc-400">{t('settings.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('settings.close')}
            className="rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-zinc-400 transition-colors hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Display Currency Switcher (BRL / USD / EUR / GBP) */}
        <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Coins className="h-4 w-4 text-[#FACC15]" />
              <span>{t('settings.currencySection')}</span>
            </div>
            <span className="font-mono text-xs text-zinc-400 tabular-nums">
              1 USD ≈ R$ {exchangeRate.toFixed(2)}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-zinc-400">{t('settings.currencyHint')}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {CURRENCY_OPTIONS.map((opt) => {
              const active = currency === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => {
                    setCurrencyPreference(opt.code);
                    void saveUserLocalePreferencesToSupabase({
                      lang,
                      countryCode,
                      currency: opt.code,
                    });
                  }}
                  className={`flex min-h-[46px] items-center justify-between rounded-xl border px-3.5 py-2 text-left transition-colors ${
                    active
                      ? 'border-[#FACC15] bg-[#FACC15] text-black'
                      : 'border-zinc-800 bg-[#0D0D0F] text-zinc-100 hover:border-[#FACC15]/50 hover:bg-zinc-900'
                  }`}
                >
                  <span className="truncate text-xs font-bold sm:text-sm">
                    {opt.symbol} · {opt.label}
                  </span>
                  {active && <Check className="ml-2 h-4 w-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Auto-translate Toggle */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FACC15]/30 bg-zinc-950 p-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <Languages className="mt-0.5 h-5 w-5 shrink-0 text-[#FACC15]" />
            <div>
              <div className="text-sm font-bold text-white">{t('settings.autoTranslateTitle')}</div>
              <p className="mt-0.5 text-xs text-zinc-400">{t('settings.autoTranslateDesc')}</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoTranslate}
            onClick={() => setAutoTranslate(!autoTranslate)}
            className={`inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-lg border px-3.5 text-xs font-extrabold uppercase transition-colors ${
              autoTranslate
                ? 'border-[#FACC15] bg-[#FACC15] text-black'
                : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500'
            }`}
          >
            <span>{autoTranslate ? t('settings.on') : t('settings.off')}</span>
          </button>
        </div>

        {/* All 16 Countries / Languages Grid */}
        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = lang === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => {
                  setLocaleCurrency(opt.countryCode, opt.defaultCurrency);
                  void setLanguage(opt.code, token);
                }}
                className={`flex min-h-[48px] items-center justify-between rounded-xl border px-3.5 py-2 text-left transition-colors ${
                  active
                    ? 'border-[#FACC15] bg-[#FACC15] text-black'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-100 hover:border-[#FACC15]/50 hover:bg-zinc-900'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="text-lg leading-none">{opt.flag}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-bold sm:text-sm">
                      {opt.countryName}
                    </span>
                    <span
                      className={`block truncate text-[10px] ${
                        active ? 'text-black/75' : 'text-zinc-400'
                      }`}
                    >
                      {opt.label}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${
                      active ? 'bg-black/15 text-black' : 'bg-zinc-800 text-zinc-300'
                    }`}
                  >
                    {opt.defaultCurrency === 'BRL' ? 'R$' : 'US$'}
                  </span>
                  {active && <Check className="h-4 w-4" />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-5 flex justify-end border-t border-zinc-800 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-lg bg-[#FACC15] px-5 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
          >
            {t('settings.close')}
          </button>
        </div>
      </div>
    </div>
  );
};
