import type { CurrencyCode, LangCode } from '../types';
import { getCurrencyForCountryCode, isSupportedCurrencyCode } from './format';
import { saveUserLocalePreferencesToSupabase, supabase } from './supabase';
import { getLangForCurrency, getLangFromCountryCode, getLangMeta, isValidLangCode } from './translator';

export const LANG_STORAGE_KEY = 'reis_da_dama_lang';
export const COUNTRY_STORAGE_KEY = 'reis_da_dama_country';
export const CURRENCY_STORAGE_KEY = 'reis_da_dama_currency';
export const LOCALE_SOURCE_STORAGE_KEY = 'reis_da_dama_locale_source';
export const LOCALE_AUTO_EVENT = 'reis_da_dama_locale_auto_resolved';

export type LocaleSource = 'manual' | 'ip_auto' | 'supabase';

export interface ResolvedLocale {
  lang: LangCode;
  countryCode: string;
  currency: CurrencyCode;
  source: LocaleSource;
  detectedCountryCode?: string | null;
}

const IPWHO_URL = 'https://ipwho.is/';
const IPAPI_FALLBACK_URL = 'https://ipapi.co/json/';
const TOTAL_IP_TIMEOUT_MS = 3000;
const PRIMARY_IP_TIMEOUT_MS = 1800;

let inFlightResolution: Promise<ResolvedLocale | null> | null = null;

function readStorage(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage restrictions
  }
}

export function getSavedLocalLang(): LangCode | null {
  const saved = readStorage(LANG_STORAGE_KEY);
  return isValidLangCode(saved) ? saved : null;
}

export function getSavedLocalCurrency(): CurrencyCode | null {
  const saved = readStorage(CURRENCY_STORAGE_KEY);
  return isSupportedCurrencyCode(saved) ? saved : null;
}

export function getSavedLocalCountry(): string | null {
  const saved = readStorage(COUNTRY_STORAGE_KEY);
  if (saved && saved.trim().length >= 2) {
    return saved.trim().toUpperCase();
  }
  return null;
}

/**
 * Returns true if any language, currency, or country preference is already stored in localStorage.
 */
export function hasSavedLocalLocalePreference(): boolean {
  return Boolean(getSavedLocalLang() || getSavedLocalCurrency() || getSavedLocalCountry());
}

/**
 * Returns the origin of the current localStorage preference.
 * Any legacy saved localStorage preference without an explicit source tag is treated as 'manual'
 * so existing users' selections are never overwritten.
 */
export function getLocaleSource(): LocaleSource | null {
  const raw = readStorage(LOCALE_SOURCE_STORAGE_KEY);
  if (raw === 'manual' || raw === 'ip_auto' || raw === 'supabase') {
    return raw;
  }
  if (hasSavedLocalLocalePreference()) {
    return 'manual';
  }
  return null;
}

export function isManualLocalePreference(): boolean {
  return getLocaleSource() === 'manual';
}

export function persistLocaleToLocalStorage(params: {
  lang?: LangCode;
  countryCode?: string;
  currency?: CurrencyCode;
  source?: LocaleSource;
}): void {
  if (params.lang && isValidLangCode(params.lang)) {
    writeStorage(LANG_STORAGE_KEY, params.lang);
  }
  if (params.countryCode && params.countryCode.trim().length >= 2) {
    writeStorage(COUNTRY_STORAGE_KEY, params.countryCode.trim().toUpperCase());
  }
  if (params.currency && isSupportedCurrencyCode(params.currency)) {
    writeStorage(CURRENCY_STORAGE_KEY, params.currency);
  }
  if (params.source) {
    writeStorage(LOCALE_SOURCE_STORAGE_KEY, params.source);
  }
}

export function markManualLocalePreference(): void {
  writeStorage(LOCALE_SOURCE_STORAGE_KEY, 'manual');
}

function readFirstStr(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function normalizeIsoCountry(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cleaned) ? cleaned : null;
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
): Promise<Record<string, unknown> | null> {
  if (timeoutMs <= 0 || typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (!data || typeof data !== 'object') return null;
    return data as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches visitor's country code from https://ipwho.is with a fallback to https://ipapi.co/json/.
 * Enforces a strict total timeout budget (default 3 seconds).
 */
export async function fetchCountryCodeFromIp(
  totalTimeoutMs: number = TOTAL_IP_TIMEOUT_MS,
): Promise<string | null> {
  const deadline = Date.now() + totalTimeoutMs;

  // 1. Primary provider: https://ipwho.is
  const primaryBudget = Math.min(PRIMARY_IP_TIMEOUT_MS, Math.max(0, deadline - Date.now()));
  const primaryData = await fetchJsonWithTimeout(IPWHO_URL, primaryBudget);
  if (primaryData && primaryData.success !== false) {
    const cc = normalizeIsoCountry(primaryData.country_code);
    if (cc) return cc;
  }

  // 2. Fallback provider: https://ipapi.co/json/
  const fallbackBudget = deadline - Date.now();
  if (fallbackBudget > 150) {
    const fallbackData = await fetchJsonWithTimeout(IPAPI_FALLBACK_URL, fallbackBudget);
    if (fallbackData && !fallbackData.error) {
      const cc = normalizeIsoCountry(fallbackData.country_code);
      if (cc) return cc;
    }
  }

  return null;
}

/**
 * Country rule:
 * - country_code === 'BR' -> Portuguese (pt) + BRL (R$) + BR
 * - Any other country or API failure/timeout -> English (en) + USD ($) + US (US/Global flag)
 */
export function mapIpCountryToLocale(countryCode: string | null): Omit<ResolvedLocale, 'source'> {
  if (countryCode === 'BR') {
    return {
      lang: 'pt',
      countryCode: 'BR',
      currency: 'BRL',
      detectedCountryCode: 'BR',
    };
  }
  return {
    lang: 'en',
    countryCode: 'US',
    currency: 'USD',
    detectedCountryCode: countryCode,
  };
}

/**
 * Checks whether a currently logged-in Supabase user already has a saved language/currency
 * preference in their `profiles` table (or auth user_metadata).
 */
async function fetchSavedSupabaseProfileLocale(): Promise<{
  hasSession: boolean;
  locale: ResolvedLocale | null;
}> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.user?.id) {
      return { hasSession: false, locale: null };
    }

    const meta = (session.user.user_metadata || {}) as Record<string, unknown>;
    let row: Record<string, unknown> = {};

    try {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .maybeSingle();
      if (data && typeof data === 'object') {
        row = data as Record<string, unknown>;
      }
    } catch {
      // Ignore transient query errors; fall back to user_metadata if present
    }

    const rawLang =
      readFirstStr(row, ['language', 'preferred_language', 'idioma', 'lang']) ||
      readFirstStr(meta, ['language', 'preferred_language', 'lang']);
    const rawCurrency =
      readFirstStr(row, ['currency', 'moeda']) || readFirstStr(meta, ['currency']);
    const rawCountry =
      readFirstStr(row, ['country_code', 'pais']) || readFirstStr(meta, ['country_code']);

    const parsedLang = rawLang ? rawLang.toLowerCase().split(/[-_]/)[0] : null;
    const validLang = isValidLangCode(parsedLang) ? parsedLang : null;
    const validCurrency = isSupportedCurrencyCode(rawCurrency)
      ? (rawCurrency.trim().toUpperCase() as CurrencyCode)
      : null;
    const validCountry = normalizeIsoCountry(rawCountry);

    if (!validLang && !validCurrency && !validCountry) {
      return { hasSession: true, locale: null };
    }

    const resolvedLang: LangCode =
      validLang ||
      getLangFromCountryCode(validCountry) ||
      (validCurrency ? getLangForCurrency(validCurrency) : 'en');
    const langMeta = getLangMeta(resolvedLang);
    const resolvedCountry = validCountry || langMeta.countryCode;
    const resolvedCurrency: CurrencyCode =
      validCurrency ||
      (resolvedCountry === 'BR' ? 'BRL' : getCurrencyForCountryCode(resolvedCountry));

    return {
      hasSession: true,
      locale: {
        lang: resolvedLang,
        countryCode: resolvedCountry,
        currency: resolvedCurrency,
        source: 'supabase',
      },
    };
  } catch {
    return { hasSession: false, locale: null };
  }
}

function broadcastResolvedLocale(resolved: ResolvedLocale): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<ResolvedLocale>(LOCALE_AUTO_EVENT, { detail: resolved }));
  } catch {
    // Ignore CustomEvent restriction
  }
}

/**
 * Runs automatic initial locale resolution at most once per page load (non-blocking):
 * 1. If localStorage already has a saved preference -> skip immediately (no IP fetch).
 * 2. If a logged-in Supabase user already has a saved preference in `profiles` -> respect it (no IP fetch).
 * 3. Otherwise detect country via https://ipwho.is (fallback https://ipapi.co/json/, 3s timeout):
 *    - BR -> pt / BRL / BR
 *    - Any other country or timeout/error -> en / USD / US
 *    - Persist immediately to localStorage (so IP API is not called on future reloads)
 *    - If a Supabase user is logged in without a saved profile preference, sync to `profiles`.
 */
export function resolveInitialAutoLocaleOnce(): Promise<ResolvedLocale | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (hasSavedLocalLocalePreference()) {
    return Promise.resolve(null);
  }
  if (inFlightResolution) {
    return inFlightResolution;
  }

  inFlightResolution = (async (): Promise<ResolvedLocale | null> => {
    try {
      // Priority 1: Logged-in Supabase profile preference
      const sbCheck = await fetchSavedSupabaseProfileLocale();
      if (isManualLocalePreference()) {
        return null;
      }

      if (sbCheck.locale) {
        persistLocaleToLocalStorage({
          lang: sbCheck.locale.lang,
          countryCode: sbCheck.locale.countryCode,
          currency: sbCheck.locale.currency,
          source: 'supabase',
        });
        broadcastResolvedLocale(sbCheck.locale);
        return sbCheck.locale;
      }

      // Priority 2: First-time visitor IP geolocation (max 3s)
      const ipCountry = await fetchCountryCodeFromIp(TOTAL_IP_TIMEOUT_MS);

      // Re-check in case user manually picked a country/language while fetch was in flight
      if (isManualLocalePreference()) {
        return null;
      }

      const mapped = mapIpCountryToLocale(ipCountry);
      const resolved: ResolvedLocale = {
        ...mapped,
        source: 'ip_auto',
      };

      persistLocaleToLocalStorage({
        lang: resolved.lang,
        countryCode: resolved.countryCode,
        currency: resolved.currency,
        source: 'ip_auto',
      });

      if (sbCheck.hasSession) {
        void saveUserLocalePreferencesToSupabase({
          lang: resolved.lang,
          countryCode: resolved.countryCode,
          currency: resolved.currency,
        });
      }

      broadcastResolvedLocale(resolved);
      return resolved;
    } catch {
      if (isManualLocalePreference()) {
        return null;
      }
      const fallback: ResolvedLocale = {
        lang: 'en',
        countryCode: 'US',
        currency: 'USD',
        source: 'ip_auto',
        detectedCountryCode: null,
      };
      persistLocaleToLocalStorage({
        lang: fallback.lang,
        countryCode: fallback.countryCode,
        currency: fallback.currency,
        source: 'ip_auto',
      });
      broadcastResolvedLocale(fallback);
      return fallback;
    }
  })();

  return inFlightResolution;
}
