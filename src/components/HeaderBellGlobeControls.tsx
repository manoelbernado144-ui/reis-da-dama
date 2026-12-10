import React, { useEffect, useRef, useState } from 'react';
import { Bell, Check, Coins, Globe, X } from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { SUPPORTED_CURRENCIES, getCurrencyFlag } from '../lib/format';
import { LANGUAGE_OPTIONS, useI18n } from '../lib/i18n';
import { saveUserLocalePreferencesToSupabase } from '../lib/supabase';
import type { CurrencyCode, LangCode } from '../types';

export interface HeaderAlertItem {
  id: string;
  title: string;
  subtitle?: string;
  timeLabel?: string;
  unread?: boolean;
  tone?: 'gold' | 'emerald' | 'red' | 'neutral';
  onClick?: () => void;
}

interface HeaderBellGlobeControlsProps {
  alertCount: number;
  alerts: HeaderAlertItem[];
  alertsTitle?: string;
  emptyAlertsText?: string;
  onMarkAllRead?: () => void;
  footerActionLabel?: string;
  onFooterAction?: () => void;
  token?: string | null;
}

function currencySymbolForLang(code: LangCode): 'R$' | 'US$' {
  return code === 'pt' ? 'R$' : 'US$';
}

export const HeaderBellGlobeControls: React.FC<HeaderBellGlobeControlsProps> = ({
  alertCount,
  alerts,
  alertsTitle,
  emptyAlertsText,
  onMarkAllRead,
  footerActionLabel,
  onFooterAction,
  token = null,
}) => {
  const { lang, currentOption, setLanguage, t } = useI18n();
  const {
    countryCode,
    currency,
    currencyFlag,
    currencySymbol,
    setCurrencyPreference,
    setLocaleCurrency,
  } = useCurrency();
  const [openMenu, setOpenMenu] = useState<'none' | 'bell' | 'globe'>('none');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const resolvedAlertsTitle = alertsTitle || t('notif.title');
  const resolvedEmptyAlertsText = emptyAlertsText || t('notif.empty');

  useEffect(() => {
    if (openMenu === 'none') return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpenMenu('none');
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu('none');
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const badgeText = alertCount > 99 ? '99+' : String(Math.max(0, alertCount));

  function handleSelectLanguage(code: LangCode) {
    const opt = LANGUAGE_OPTIONS.find((item) => item.code === code) || LANGUAGE_OPTIONS[0];
    setLocaleCurrency(opt.countryCode, opt.defaultCurrency);
    void setLanguage(opt.code, token);
    setOpenMenu('none');
  }

  function handleSelectCurrency(nextCurr: CurrencyCode) {
    setCurrencyPreference(nextCurr);
    void saveUserLocalePreferencesToSupabase({
      lang,
      countryCode,
      currency: nextCurr,
    });
    setOpenMenu('none');
  }

  return (
    <div ref={containerRef} className="relative flex shrink-0 items-center gap-1.5">
      {/* 1. Notification Bell Button with live counter */}
      <button
        type="button"
        onClick={() => setOpenMenu((prev) => (prev === 'bell' ? 'none' : 'bell'))}
        aria-label={`${resolvedAlertsTitle}${alertCount > 0 ? ` (${alertCount})` : ''}`}
        aria-expanded={openMenu === 'bell'}
        aria-haspopup="dialog"
        title={resolvedAlertsTitle}
        className={`relative flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg border transition-colors sm:h-[40px] sm:w-[40px] ${
          openMenu === 'bell'
            ? 'border-[#FACC15] bg-[#FACC15]/15 text-[#FACC15]'
            : 'border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-[#FACC15]/60 hover:text-white'
        }`}
      >
        <Bell className="h-4 w-4" />
        {alertCount > 0 && (
          <span className="font-mono-num absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border border-[#050505] bg-red-600 px-1 text-[10px] leading-none font-extrabold text-white tabular-nums">
            {badgeText}
          </span>
        )}
      </button>

      {/* 2. Country / Language & Active Currency Globe Button right next to the Bell */}
      <button
        type="button"
        onClick={() => setOpenMenu((prev) => (prev === 'globe' ? 'none' : 'globe'))}
        aria-label={`${t('notif.selectCountryLang')}: ${currentOption.label} · ${currency} (${currencySymbol})`}
        aria-expanded={openMenu === 'globe'}
        aria-haspopup="listbox"
        title={`${currencyFlag} ${currency} (${currencySymbol}) · ${currentOption.label}`}
        className={`flex h-[38px] shrink-0 items-center gap-1.5 rounded-lg border px-2 text-xs font-bold transition-colors sm:h-[40px] sm:px-2.5 ${
          openMenu === 'globe'
            ? 'border-[#FACC15] bg-[#FACC15]/15 text-[#FACC15]'
            : 'border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-[#FACC15]/60 hover:text-white'
        }`}
      >
        <Globe className="h-4 w-4 shrink-0 text-[#FACC15]" />
        <span className="text-sm leading-none" aria-hidden="true">
          {currencyFlag}
        </span>
        <span className="hidden font-mono text-[11px] font-extrabold text-zinc-200 sm:inline">
          {currencySymbol}
        </span>
      </button>

      {/* Notifications Dropdown Popover */}
      {openMenu === 'bell' && (
        <div
          role="dialog"
          aria-label={resolvedAlertsTitle}
          className="fixed top-[60px] right-3 z-50 w-[min(340px,calc(100vw-24px))] overflow-hidden rounded-xl border border-zinc-800 bg-[#0D0D0F] shadow-2xl sm:absolute sm:top-full sm:right-0 sm:mt-2 sm:w-80"
        >
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#FACC15]" />
              <span className="text-xs font-extrabold tracking-wide text-white uppercase">
                {resolvedAlertsTitle}
              </span>
              {alertCount > 0 && (
                <span className="font-mono-num rounded bg-red-600/20 px-1.5 py-0.5 text-[10px] font-extrabold text-red-300 tabular-nums">
                  {badgeText}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {onMarkAllRead && alertCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onMarkAllRead();
                  }}
                  className="text-[11px] font-bold text-[#FACC15] hover:underline"
                >
                  {t('notif.markAllRead')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpenMenu('none')}
                aria-label={t('settings.close')}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-900 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-zinc-800/70">
            {alerts.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-zinc-400">
                {resolvedEmptyAlertsText}
              </div>
            ) : (
              alerts.map((item) => {
                const accentCls =
                  item.tone === 'emerald'
                    ? 'border-l-emerald-400'
                    : item.tone === 'red'
                      ? 'border-l-red-400'
                      : item.tone === 'gold'
                        ? 'border-l-[#FACC15]'
                        : 'border-l-zinc-700';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      item.onClick?.();
                      setOpenMenu('none');
                    }}
                    className={`flex w-full flex-col gap-0.5 border-l-2 px-3.5 py-2.5 text-left transition-colors hover:bg-zinc-900/70 ${accentCls} ${
                      item.unread ? 'bg-zinc-900/40' : 'bg-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-zinc-100">{item.title}</span>
                      {item.timeLabel && (
                        <span className="shrink-0 font-mono text-[10px] text-zinc-500 tabular-nums">
                          {item.timeLabel}
                        </span>
                      )}
                    </div>
                    {item.subtitle && (
                      <span className="line-clamp-2 text-[11px] text-zinc-400">
                        {item.subtitle}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {footerActionLabel && onFooterAction && (
            <div className="border-t border-zinc-800 bg-zinc-950/90 p-2">
              <button
                type="button"
                onClick={() => {
                  onFooterAction();
                  setOpenMenu('none');
                }}
                className="w-full rounded-lg border border-zinc-800 bg-[#0D0D0F] py-2 text-center text-xs font-bold text-[#FACC15] transition-colors hover:border-[#FACC15]"
              >
                {footerActionLabel}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Country / Language Globe Dropdown Menu */}
      {openMenu === 'globe' && (
        <div
          role="listbox"
          aria-label={t('settings.title')}
          className="fixed top-[60px] right-3 z-50 w-[min(300px,calc(100vw-24px))] overflow-hidden rounded-xl border border-zinc-800 bg-[#0D0D0F] shadow-2xl sm:absolute sm:top-full sm:right-0 sm:mt-2 sm:w-76"
        >
          <div className="border-b border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-[#FACC15]" />
                <span className="text-xs font-extrabold tracking-wide text-white uppercase">
                  {t('settings.title')} · {currencySymbol}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOpenMenu('none')}
                aria-label={t('settings.close')}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-900 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1 text-[10px] text-zinc-400">{t('notif.countrySyncHint')}</div>
          </div>

          <div className="border-b border-zinc-800/80 bg-zinc-950/60 px-2.5 py-2">
            <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
              <Coins className="h-3 w-3 text-[#FACC15]" />
              <span>{t('settings.currencySection')}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {SUPPORTED_CURRENCIES.map((opt) => {
                const isCurrActive = currency === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => handleSelectCurrency(opt.code)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold transition-colors ${
                      isCurrActive
                        ? 'border-[#FACC15] bg-[#FACC15] text-black'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-zinc-700 hover:text-white'
                    }`}
                  >
                    <span className="leading-none" aria-hidden="true">
                      {getCurrencyFlag(opt.code)}
                    </span>
                    <span className="font-mono">{opt.code}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-h-[260px] overflow-y-auto p-1.5">
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = lang === opt.code;
              const sym = currencySymbolForLang(opt.code);
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => handleSelectLanguage(opt.code)}
                  className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    active
                      ? 'bg-[#FACC15] text-black'
                      : 'text-zinc-100 hover:bg-zinc-900'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="shrink-0 text-base leading-none">{opt.flag}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold">{opt.countryName}</span>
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
                        active
                          ? 'bg-black/15 text-black'
                          : 'bg-zinc-900 text-zinc-400'
                      }`}
                    >
                      {sym}
                    </span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
