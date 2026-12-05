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
import type { CurrencyCode, User } from '../types';

const CURRENCY_STORAGE_KEY = 'reis_da_dama_currency';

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

function saveCurrencyPreference(currency: CurrencyCode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CURRENCY_STORAGE_KEY, currency);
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
  const initialHints = useMemo(() => detectBrowserHints(), []);
  const [countryCode, setCountryCode] = useState<string>(
    initialSaved ? (initialSaved === 'BRL' ? 'BR' : 'INTL') : initialHints.isBrGuess ? 'BR' : 'INTL',
  );
  const [currency, setCurrency] = useState<CurrencyCode>(
    initialSaved ?? (initialHints.isBrGuess ? 'BRL' : 'USD'),
  );
  const [exchangeRate, setExchangeRate] = useState<number>(DEFAULT_BRL_PER_USD);
  const [manualOverride, setManualOverride] = useState<boolean>(() => Boolean(initialSaved));

  useEffect(() => {
    let active = true;
    const { tz, lang } = detectBrowserHints();
    const qs = new URLSearchParams();
    if (tz) qs.set('tz', tz);
    if (lang) qs.set('lang', lang);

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
          if (typeof data.exchangeRateBrlPerUsd === 'number' && data.exchangeRateBrlPerUsd > 0) {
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

    return () => {
      active = false;
    };
  }, [manualOverride]);

  const syncFromUser = useCallback((user: User | null) => {
    if (!user) return;
    if (getSavedCurrency()) return;
    setCountryCode(user.countryCode || (user.currency === 'BRL' ? 'BR' : 'INTL'));
    setCurrency(isValidCurrency(user.currency) ? user.currency : 'BRL');
  }, []);

  const setCurrencyPreference = useCallback((nextCurrency: CurrencyCode) => {
    setManualOverride(true);
    setCurrency(nextCurrency);
    setCountryCode(nextCurrency === 'BRL' ? 'BR' : 'INTL');
    saveCurrencyPreference(nextCurrency);
  }, []);

  const setRegionPreference = useCallback(
    async (targetCountry: 'BR' | 'INTL', _token?: string | null): Promise<User | null> => {
      const nextCurrency: CurrencyCode = targetCountry === 'BR' ? 'BRL' : 'USD';
      setManualOverride(true);
      setCountryCode(targetCountry);
      setCurrency(nextCurrency);
      saveCurrencyPreference(nextCurrency);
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
      setRegionPreference,
    };
  }, [countryCode, currency, exchangeRate, syncFromUser, setCurrencyPreference, setRegionPreference]);

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
};

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return ctx;
}
