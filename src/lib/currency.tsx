import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_BRL_PER_USD,
  brlCentsToCurrencyCents,
  currencyCentsToBrlCents,
  formatConvertedMoney,
  formatNativeCurrency,
  getBrlPerCurrencyRate,
  getCurrencyLabel,
  getCurrencySymbol,
} from './format';
import { supabase } from './supabase';
import type { CurrencyCode, User } from '../types';

const CURRENCY_STORAGE_KEY = 'reis_da_dama_currency';
const COUNTRY_STORAGE_KEY = 'reis_da_dama_country';

function isValidCurrency(v: string | null | undefined): v is CurrencyCode {
  return v === 'BRL' || v === 'USD' || v === 'EUR' || v === 'GBP';
}

function getSavedCurrency(): CurrencyCode | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
    if (isValidCurrency(saved)) return saved;
  } catch {
    // ignore storage restriction
  }
  return null;
}

function getSavedCountry(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(COUNTRY_STORAGE_KEY);
    if (saved && saved.trim().length >= 2) return saved.trim().toUpperCase();
  } catch {
    // ignore storage restriction
  }
  return null;
}

function saveCurrencyPreference(currency: CurrencyCode, countryCode?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CURRENCY_STORAGE_KEY, currency);
    if (countryCode) {
      window.localStorage.setItem(COUNTRY_STORAGE_KEY, countryCode.toUpperCase());
    }
  } catch {
    // ignore storage restriction
  }
}

interface CurrencyContextValue {
  countryCode: string;
  currency: CurrencyCode;
  exchangeRate: number; // BRL per USD
  currencyRate: number; // BRL per selected display currency
  isBrazil: boolean;
  currencySymbol: string;
  currencyLabel: string;
  formatMoney: (brlCents: number) => string;
  formatNative: (nativeCents: number) => string;
  toDisplayCents: (brlCents: number) => number;
  toBrlCents: (displayCents: number) => number;
  syncFromUser: (user: User | null) => void;
  setCurrencyPreference: (nextCurrency: CurrencyCode) => void;
  setLocaleCurrency: (nextCountryCode: string, nextCurrency: CurrencyCode) => void;
  setRegionPreference: (countryCode: 'BR' | 'INTL', token?: string | null) => Promise<User | null>;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

function detectBrowserHints(): { tz: string; lang: string; isBrGuess: boolean } {
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    tz = '';
  }
  const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  const tzLower = tz.toLowerCase();
  const langLower = lang.toLowerCase();
  const brTzs = [
    'america/sao_paulo',
    'america/fortaleza',
    'america/recife',
    'america/belem',
    'america/manaus',
    'america/bahia',
    'america/cuiaba',
    'america/porto_velho',
    'america/boa_vista',
    'america/rio_branco',
    'america/maceio',
    'america/noronha',
    'america/araguaina',
    'america/campo_grande',
    'america/santarem',
    'america/eirunepe',
  ];
  const isBrGuess =
    brTzs.includes(tzLower) || tzLower.startsWith('brazil/') || langLower === 'pt-br';
  return { tz, lang, isBrGuess };
}

export const CurrencyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialSaved = useMemo(() => getSavedCurrency(), []);
  const initialSavedCountry = useMemo(() => getSavedCountry(), []);
  const initialHints = useMemo(() => detectBrowserHints(), []);
  const [countryCode, setCountryCode] = useState<string>(
    initialSavedCountry ??
      (initialSaved ? (initialSaved === 'BRL' ? 'BR' : 'US') : initialHints.isBrGuess ? 'BR' : 'US'),
  );
  const [currency, setCurrency] = useState<CurrencyCode>(
    initialSaved ?? (initialHints.isBrGuess ? 'BRL' : 'USD'),
  );
  const [exchangeRate, setExchangeRate] = useState<number>(DEFAULT_BRL_PER_USD);
  const [manualOverride, setManualOverride] = useState<boolean>(() =>
    Boolean(initialSaved || initialSavedCountry),
  );

  useEffect(() => {
    let active = true;
    const { tz, lang } = detectBrowserHints();
    const qs = new URLSearchParams();
    if (tz) qs.set('tz', tz);
    if (lang) qs.set('lang', lang);

    // 1. Fetch server region + FX rate
    fetch(`/api/region?${qs.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            countryCode?: string;
            currency?: CurrencyCode;
            exchangeRateBrlPerUsd?: number;
          } | null,
        ) => {
          if (!active || !data) return;
          if (typeof data.exchangeRateBrlPerUsd === 'number' && data.exchangeRateBrlPerUsd >= 1 && data.exchangeRateBrlPerUsd <= 50) {
            setExchangeRate(data.exchangeRateBrlPerUsd);
          }
          if (!manualOverride && !getSavedCurrency()) {
            if (data.countryCode) setCountryCode(data.countryCode);
            if (isValidCurrency(data.currency)) {
              setCurrency(data.currency);
            }
          }
        },
      )
      .catch(() => {
        // Keep detected browser guess and fallback rate
      });

    // 2. Also read configurable base FX rate directly from Supabase `platform_settings` (id = 1)
    const loadPlatformFx = async () => {
      try {
        const { data } = await supabase
          .from('platform_settings')
          .select('*')
          .eq('id', 1)
          .maybeSingle();
        if (!active || !data) return;
        const rawRate = Number((data as Record<string, unknown>).usd_to_brl_rate);
        if (Number.isFinite(rawRate) && rawRate >= 1 && rawRate <= 50) {
          setExchangeRate(Math.round(rawRate * 10000) / 10000);
        }
      } catch {
        // ignore if table/column not migrated yet
      }
    };
    void loadPlatformFx();

    const channel = supabase
      .channel('platform-settings-fx-live')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'platform_settings' },
        (payload) => {
          if (!active) return;
          const rawRate = Number((payload.new as Record<string, unknown>)?.usd_to_brl_rate);
          if (Number.isFinite(rawRate) && rawRate >= 1 && rawRate <= 50) {
            setExchangeRate(Math.round(rawRate * 10000) / 10000);
          }
        },
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [manualOverride]);

  const syncFromUser = useCallback((user: User | null) => {
    if (!user) return;
    if (getSavedCurrency()) return;
    const nextCountry = user.countryCode || (user.currency === 'BRL' ? 'BR' : 'US');
    const nextCurrency: CurrencyCode = isValidCurrency(user.currency)
      ? user.currency
      : nextCountry === 'BR'
        ? 'BRL'
        : 'USD';
    setCountryCode(nextCountry);
    setCurrency(nextCurrency);
    saveCurrencyPreference(nextCurrency, nextCountry);
  }, []);

  const setCurrencyPreference = useCallback((nextCurrency: CurrencyCode) => {
    setManualOverride(true);
    setCurrency(nextCurrency);
    const nextCountry = nextCurrency === 'BRL' ? 'BR' : countryCode === 'BR' ? 'US' : countryCode;
    setCountryCode(nextCountry);
    saveCurrencyPreference(nextCurrency, nextCountry);
  }, [countryCode]);

  const setLocaleCurrency = useCallback((nextCountryCode: string, nextCurrency: CurrencyCode) => {
    const normalizedCountry = nextCountryCode.trim().toUpperCase() || (nextCurrency === 'BRL' ? 'BR' : 'US');
    setManualOverride(true);
    setCountryCode(normalizedCountry);
    setCurrency(nextCurrency);
    saveCurrencyPreference(nextCurrency, normalizedCountry);
  }, []);

  const setRegionPreference = useCallback(
    async (targetCountry: 'BR' | 'INTL', _token?: string | null): Promise<User | null> => {
      const nextCurrency: CurrencyCode = targetCountry === 'BR' ? 'BRL' : 'USD';
      setManualOverride(true);
      setCountryCode(targetCountry);
      setCurrency(nextCurrency);
      saveCurrencyPreference(nextCurrency, targetCountry);
      return null;
    },
    [],
  );

  const value = useMemo<CurrencyContextValue>(() => {
    const isBrazil = currency === 'BRL';
    const currencyRate = getBrlPerCurrencyRate(currency, exchangeRate);
    return {
      countryCode,
      currency,
      exchangeRate,
      currencyRate,
      isBrazil,
      currencySymbol: getCurrencySymbol(currency),
      currencyLabel: getCurrencyLabel(currency),
      formatMoney: (brlCents: number) => formatConvertedMoney(brlCents, currency, exchangeRate),
      formatNative: (nativeCents: number) => formatNativeCurrency(nativeCents, currency),
      toDisplayCents: (brlCents: number) =>
        isBrazil ? brlCents : brlCentsToCurrencyCents(brlCents, currency, exchangeRate),
      toBrlCents: (displayCents: number) =>
        isBrazil ? displayCents : currencyCentsToBrlCents(displayCents, currency, exchangeRate),
      syncFromUser,
      setCurrencyPreference,
      setLocaleCurrency,
      setRegionPreference,
    };
  }, [
    countryCode,
    currency,
    exchangeRate,
    syncFromUser,
    setCurrencyPreference,
    setLocaleCurrency,
    setRegionPreference,
  ]);

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
};

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return ctx;
}
