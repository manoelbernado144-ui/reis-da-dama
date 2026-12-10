import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_BRL_PER_USD,
  DEFAULT_USD_RATES,
  brlCentsToCurrencyCents,
  currencyCentsToBrlCents,
  formatConvertedMoney,
  formatNativeCurrency,
  getBrlPerCurrencyRate,
  getCurrencyFlag,
  getCurrencyForCountryCode,
  getCurrencyLabel,
  getCurrencyShortName,
  getCurrencySymbol,
  isSupportedCurrencyCode,
  usdCentsToCurrencyCents,
} from './format';
import { supabase } from './supabase';
import type { CurrencyCode, User } from '../types';

const CURRENCY_STORAGE_KEY = 'reis_da_dama_currency';
const COUNTRY_STORAGE_KEY = 'reis_da_dama_country';
const USD_RATES_CACHE_KEY = 'reis_da_dama_usd_rates_v1';
const USD_RATES_CACHE_TTL_MS = 15 * 60 * 1000;
const EXCHANGERATE_API_USD_URL = 'https://api.exchangerate-api.com/v4/latest/USD';

function getSavedCurrency(): CurrencyCode | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
    if (isSupportedCurrencyCode(saved)) return saved;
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

function readCachedUsdRates(): Record<CurrencyCode, number> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(USD_RATES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; rates?: Record<string, number> };
    if (
      !parsed ||
      typeof parsed.ts !== 'number' ||
      Date.now() - parsed.ts > USD_RATES_CACHE_TTL_MS ||
      !parsed.rates
    ) {
      return null;
    }
    const merged: Record<CurrencyCode, number> = { ...DEFAULT_USD_RATES };
    for (const code of Object.keys(DEFAULT_USD_RATES) as CurrencyCode[]) {
      const val = Number(parsed.rates[code]);
      if (Number.isFinite(val) && val > 0) {
        merged[code] = val;
      }
    }
    return merged;
  } catch {
    return null;
  }
}

function writeCachedUsdRates(rates: Record<CurrencyCode, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      USD_RATES_CACHE_KEY,
      JSON.stringify({ ts: Date.now(), rates }),
    );
  } catch {
    // ignore storage restriction
  }
}

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'america/sao_paulo': 'BR',
  'america/fortaleza': 'BR',
  'america/recife': 'BR',
  'america/belem': 'BR',
  'america/manaus': 'BR',
  'america/bahia': 'BR',
  'america/cuiaba': 'BR',
  'america/porto_velho': 'BR',
  'america/boa_vista': 'BR',
  'america/rio_branco': 'BR',
  'america/maceio': 'BR',
  'america/noronha': 'BR',
  'america/araguaina': 'BR',
  'america/campo_grande': 'BR',
  'america/santarem': 'BR',
  'america/eirunepe': 'BR',
  'america/argentina/buenos_aires': 'AR',
  'america/buenos_aires': 'AR',
  'america/mexico_city': 'MX',
  'america/cancun': 'MX',
  'america/monterrey': 'MX',
  'america/tijuana': 'MX',
  'america/santiago': 'CL',
  'america/bogota': 'CO',
  'america/lima': 'PE',
  'america/toronto': 'CA',
  'america/vancouver': 'CA',
  'america/montreal': 'CA',
  'europe/london': 'GB',
  'europe/lisbon': 'PT',
  'europe/madrid': 'ES',
  'europe/paris': 'FR',
  'europe/berlin': 'DE',
  'europe/rome': 'IT',
  'europe/amsterdam': 'NL',
  'europe/brussels': 'BE',
  'europe/vienna': 'AT',
  'europe/dublin': 'IE',
  'europe/zurich': 'CH',
  'asia/tokyo': 'JP',
  'australia/sydney': 'AU',
  'australia/melbourne': 'AU',
};

function extractRegionFromLocaleTag(localeTag: string): string | null {
  const clean = localeTag.trim().replace(/_/g, '-');
  if (!clean) return null;
  const parts = clean.split('-');
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (/^[A-Za-z]{2}$/.test(part)) {
      return part.toUpperCase();
    }
  }
  return null;
}

/**
 * Automatic browser country/currency detection using `Intl.NumberFormat().resolvedOptions()`,
 * combined with timezone and navigator language hints.
 */
function detectBrowserHints(): {
  tz: string;
  lang: string;
  countryCode: string;
  currency: CurrencyCode;
  isBrGuess: boolean;
} {
  let intlLocale = '';
  let intlCurrency: CurrencyCode | null = null;
  try {
    const numOpts = Intl.NumberFormat().resolvedOptions();
    intlLocale = numOpts.locale || '';
    if (isSupportedCurrencyCode(numOpts.currency)) {
      intlCurrency = numOpts.currency;
    }
  } catch {
    intlLocale = '';
  }

  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    tz = '';
  }

  const navLang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  const lang = intlLocale || navLang;
  const tzLower = tz.toLowerCase();

  let detectedCountry: string | null = null;
  if (tzLower.startsWith('brazil/')) {
    detectedCountry = 'BR';
  } else if (tzLower.startsWith('america/argentina/')) {
    detectedCountry = 'AR';
  } else if (TIMEZONE_TO_COUNTRY[tzLower]) {
    detectedCountry = TIMEZONE_TO_COUNTRY[tzLower];
  }

  if (!detectedCountry) {
    detectedCountry =
      extractRegionFromLocaleTag(intlLocale) || extractRegionFromLocaleTag(navLang);
  }

  const countryCode = detectedCountry || (lang.toLowerCase().startsWith('pt') ? 'BR' : 'US');
  const currency: CurrencyCode =
    intlCurrency ?? getCurrencyForCountryCode(countryCode);
  const isBrGuess = countryCode === 'BR' || currency === 'BRL';

  return { tz, lang, countryCode, currency, isBrGuess };
}

interface CurrencyContextValue {
  countryCode: string;
  currency: CurrencyCode;
  exchangeRate: number; // BRL per USD
  currencyRate: number; // BRL per selected display currency
  usdRates: Record<CurrencyCode, number>; // units of each currency per 1 USD (from exchangerate-api)
  ratesLive: boolean;
  isBrazil: boolean;
  currencyFlag: string;
  currencySymbol: string;
  currencyLabel: string;
  currencyShortName: string;
  formatMoney: (brlCents: number) => string;
  formatNative: (nativeCents: number) => string;
  toDisplayCents: (brlCents: number) => number;
  toBrlCents: (displayCents: number) => number;
  convertUsdCentsToDisplayCents: (usdCents: number) => number;
  syncFromUser: (user: User | null) => void;
  setCurrencyPreference: (nextCurrency: CurrencyCode) => void;
  setLocaleCurrency: (nextCountryCode: string, nextCurrency: CurrencyCode) => void;
  setRegionPreference: (countryCode: 'BR' | 'INTL', token?: string | null) => Promise<User | null>;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export const CurrencyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialSaved = useMemo(() => getSavedCurrency(), []);
  const initialSavedCountry = useMemo(() => getSavedCountry(), []);
  const initialHints = useMemo(() => detectBrowserHints(), []);
  const initialCachedRates = useMemo(() => readCachedUsdRates(), []);

  const [countryCode, setCountryCode] = useState<string>(
    initialSavedCountry ??
      (initialSaved ? (initialSaved === 'BRL' ? 'BR' : initialHints.countryCode) : initialHints.countryCode),
  );
  const [currency, setCurrency] = useState<CurrencyCode>(
    initialSaved ?? initialHints.currency,
  );
  const [usdRates, setUsdRates] = useState<Record<CurrencyCode, number>>(
    initialCachedRates ?? DEFAULT_USD_RATES,
  );
  const [ratesLive, setRatesLive] = useState<boolean>(Boolean(initialCachedRates));
  const [exchangeRate, setExchangeRate] = useState<number>(
    initialCachedRates?.BRL && initialCachedRates.BRL >= 1 && initialCachedRates.BRL <= 50
      ? Math.round(initialCachedRates.BRL * 10000) / 10000
      : DEFAULT_BRL_PER_USD,
  );
  const [supabaseRateLocked, setSupabaseRateLocked] = useState(false);
  const [manualOverride, setManualOverride] = useState<boolean>(() =>
    Boolean(initialSaved || initialSavedCountry),
  );

  // Fetch real-time global FX rates from https://api.exchangerate-api.com/v4/latest/USD
  useEffect(() => {
    let active = true;
    const cached = readCachedUsdRates();
    if (cached) {
      setUsdRates(cached);
      setRatesLive(true);
      return;
    }

    fetch(EXCHANGERATE_API_USD_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { rates?: Record<string, number> } | null) => {
        if (!active || !data?.rates) return;
        const merged: Record<CurrencyCode, number> = { ...DEFAULT_USD_RATES };
        for (const code of Object.keys(DEFAULT_USD_RATES) as CurrencyCode[]) {
          const val = Number(data.rates[code]);
          if (Number.isFinite(val) && val > 0) {
            merged[code] = val;
          }
        }
        setUsdRates(merged);
        setRatesLive(true);
        writeCachedUsdRates(merged);
        if (!supabaseRateLocked && merged.BRL >= 1 && merged.BRL <= 50) {
          setExchangeRate(Math.round(merged.BRL * 10000) / 10000);
        }
      })
      .catch(() => {
        // Keep safe default rates
      });

    return () => {
      active = false;
    };
  }, [supabaseRateLocked]);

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
          if (
            typeof data.exchangeRateBrlPerUsd === 'number' &&
            data.exchangeRateBrlPerUsd >= 1 &&
            data.exchangeRateBrlPerUsd <= 50
          ) {
            setExchangeRate(data.exchangeRateBrlPerUsd);
          }
          if (!manualOverride && !getSavedCurrency()) {
            if (data.countryCode) {
              setCountryCode(data.countryCode);
              // Map IP country to its native global currency (e.g. AR -> ARS, MX -> MXN, DE -> EUR, GB -> GBP, BR -> BRL)
              const inferredCurr = getCurrencyForCountryCode(data.countryCode);
              if (inferredCurr !== 'USD' || data.countryCode === 'US' || data.countryCode === 'BR') {
                setCurrency(inferredCurr);
              } else if (isSupportedCurrencyCode(data.currency)) {
                setCurrency(data.currency);
              }
            } else if (isSupportedCurrencyCode(data.currency)) {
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
          setSupabaseRateLocked(true);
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
            setSupabaseRateLocked(true);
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
    const nextCurrency: CurrencyCode = isSupportedCurrencyCode(user.currency)
      ? user.currency
      : getCurrencyForCountryCode(nextCountry);
    setCountryCode(nextCountry);
    setCurrency(nextCurrency);
    saveCurrencyPreference(nextCurrency, nextCountry);
  }, []);

  const setCurrencyPreference = useCallback(
    (nextCurrency: CurrencyCode) => {
      setManualOverride(true);
      setCurrency(nextCurrency);
      const nextCountry =
        nextCurrency === 'BRL'
          ? 'BR'
          : countryCode === 'BR'
            ? nextCurrency === 'EUR'
              ? 'EU'
              : nextCurrency === 'GBP'
                ? 'GB'
                : nextCurrency === 'ARS'
                  ? 'AR'
                  : nextCurrency === 'MXN'
                    ? 'MX'
                    : 'US'
            : countryCode;
      setCountryCode(nextCountry);
      saveCurrencyPreference(nextCurrency, nextCountry);
    },
    [countryCode],
  );

  const setLocaleCurrency = useCallback((nextCountryCode: string, nextCurrency: CurrencyCode) => {
    const normalizedCountry =
      nextCountryCode.trim().toUpperCase() || (nextCurrency === 'BRL' ? 'BR' : 'US');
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
    const currencyRate = getBrlPerCurrencyRate(currency, exchangeRate, usdRates);
    return {
      countryCode,
      currency,
      exchangeRate,
      currencyRate,
      usdRates,
      ratesLive,
      isBrazil,
      currencyFlag: getCurrencyFlag(currency),
      currencySymbol: getCurrencySymbol(currency),
      currencyLabel: getCurrencyLabel(currency),
      currencyShortName: getCurrencyShortName(currency),
      formatMoney: (brlCents: number) =>
        formatConvertedMoney(brlCents, currency, exchangeRate, usdRates),
      formatNative: (nativeCents: number) => formatNativeCurrency(nativeCents, currency),
      toDisplayCents: (brlCents: number) =>
        isBrazil ? brlCents : brlCentsToCurrencyCents(brlCents, currency, exchangeRate, usdRates),
      toBrlCents: (displayCents: number) =>
        isBrazil
          ? displayCents
          : currencyCentsToBrlCents(displayCents, currency, exchangeRate, usdRates),
      convertUsdCentsToDisplayCents: (usdCents: number) =>
        usdCentsToCurrencyCents(usdCents, currency, usdRates),
      syncFromUser,
      setCurrencyPreference,
      setLocaleCurrency,
      setRegionPreference,
    };
  }, [
    countryCode,
    currency,
    exchangeRate,
    usdRates,
    ratesLive,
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
