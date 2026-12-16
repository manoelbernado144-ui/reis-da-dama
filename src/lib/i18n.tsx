import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { CurrencyCode, LangCode, OnlineGameType, PlayMode, User } from '../types';
import { isSupportedCurrencyCode } from './format';
import {
  LOCALE_AUTO_EVENT,
  getSavedLocalCountry,
  getSavedLocalCurrency,
  getSavedLocalLang,
  hasSavedLocalLocalePreference,
  isManualLocalePreference,
  persistLocaleToLocalStorage,
  resolveInitialAutoLocaleOnce,
  type ResolvedLocale,
} from './ipGeoLocale';
import { saveUserLocalePreferencesToSupabase } from './supabase';
import { TRANSLATIONS } from './translations';
import {
  SUPPORTED_LANGUAGES,
  getLangForCurrency,
  getLangFromCountryCode,
  getLangMeta,
  isValidLangCode,
  type SupportedLanguageMeta,
} from './translator';

export type LanguageOption = SupportedLanguageMeta;
export const LANGUAGE_OPTIONS: LanguageOption[] = SUPPORTED_LANGUAGES;

const AUTO_TRANSLATE_STORAGE_KEY = 'reis_da_dama_auto_translate';

function getSavedLang(): LangCode {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = getSavedLocalLang();
    if (saved) return saved;
    const savedCountry = getSavedLocalCountry();
    const byCountry = getLangFromCountryCode(savedCountry);
    if (byCountry) return byCountry;
    const savedCurrency = getSavedLocalCurrency();
    if (savedCurrency && isSupportedCurrencyCode(savedCurrency)) {
      return getLangForCurrency(savedCurrency);
    }
    // Provisional first-paint guess while non-blocking IP detection resolves:
    // only start in 'pt' if browser explicitly indicates pt-BR, otherwise default safely to 'en'
    if (typeof navigator !== 'undefined') {
      const rawBrowser =
        (Array.isArray(navigator.languages) && navigator.languages.find((l) => typeof l === 'string' && l.trim())) ||
        navigator.language ||
        '';
      if (rawBrowser.trim().toLowerCase().startsWith('pt-br')) {
        return 'pt';
      }
    }
  } catch {
    // ignore storage restriction
  }
  return 'en';
}

function getSavedAutoTranslate(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUTO_TRANSLATE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function formatGameNameByLang(
  gameType: OnlineGameType | Exclude<PlayMode, 'hub'>,
  lang: LangCode,
): string {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
  if (gameType === 'dama') return dict['games.dama.short'] || TRANSLATIONS.en['games.dama.short'];
  if (gameType === 'velha') return dict['games.velha.short'] || TRANSLATIONS.en['games.velha.short'];
  if (gameType === 'xadrez') return dict['games.xadrez.short'] || TRANSLATIONS.en['games.xadrez.short'];
  if (gameType === 'corrida') return dict['games.corrida.short'] || TRANSLATIONS.en['games.corrida.short'];
  if (gameType === 'downhill') return dict['games.downhill.short'] || TRANSLATIONS.en['games.downhill.short'];
  if (gameType === 'domino') return dict['games.domino.short'] || TRANSLATIONS.en['games.domino.short'];
  if (gameType === 'truco') return dict['games.truco.short'] || TRANSLATIONS.en['games.truco.short'];
  if (gameType === 'f1') return dict['games.f1.short'] || TRANSLATIONS.en['games.f1.short'];
  if (gameType === 'ww2_fps') return dict['games.ww2_fps.short'] || TRANSLATIONS.en['games.ww2_fps.short'];
  if (gameType === 'ludo') return dict['games.ludo.short'] || TRANSLATIONS.en['games.ludo.short'];
  if (gameType === 'sinuca') return dict['games.sinuca.short'] || TRANSLATIONS.en['games.sinuca.short'];
  if (gameType === 'battle_command') {
    return dict['games.battle_command.short'] || TRANSLATIONS.en['games.battle_command.short'];
  }
  if (gameType === 'damas_turcas') {
    return dict['games.damas_turcas.short'] || TRANSLATIONS.en['games.damas_turcas.short'];
  }
  return dict['games.dama.short'] || 'Checkers';
}

export function getDateLocaleForLang(lang: LangCode): string {
  const map: Record<LangCode, string> = {
    pt: 'pt-BR',
    en: 'en-US',
    es: 'es-ES',
    fr: 'fr-FR',
    de: 'de-DE',
    it: 'it-IT',
    ru: 'ru-RU',
    zh: 'zh-CN',
    ja: 'ja-JP',
    ko: 'ko-KR',
    ar: 'ar-SA',
    hi: 'hi-IN',
    tr: 'tr-TR',
    nl: 'nl-NL',
    pl: 'pl-PL',
    uk: 'uk-UA',
  };
  return map[lang] || 'en-US';
}

interface I18nContextValue {
  lang: LangCode;
  countryCode: string;
  currentOption: LanguageOption;
  autoTranslate: boolean;
  setAutoTranslate: (enabled: boolean) => void;
  setLanguage: (
    nextLang: LangCode,
    token?: string | null,
    overrideCurrency?: CurrencyCode,
    overrideCountryCode?: string,
  ) => Promise<void>;
  syncLanguageFromUser: (user: User | null) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLang] = useState<LangCode>(getSavedLang);
  const [autoTranslate, setAutoTranslateState] = useState<boolean>(getSavedAutoTranslate);

  const currentOption = useMemo(() => getLangMeta(lang), [lang]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang === 'pt' ? 'pt-BR' : lang;
      document.documentElement.dir = currentOption.dir;
    }
  }, [lang, currentOption.dir]);

  // Non-blocking first-visit IP geolocation (shared with CurrencyProvider)
  useEffect(() => {
    let active = true;

    const applyResolvedLocale = (resolved: ResolvedLocale | null) => {
      if (!active || !resolved || isManualLocalePreference()) return;
      if (isValidLangCode(resolved.lang)) {
        setLang(resolved.lang);
      }
    };

    const handleLocaleAutoEvent = (event: Event) => {
      const detail = (event as CustomEvent<ResolvedLocale>).detail;
      applyResolvedLocale(detail ?? null);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(LOCALE_AUTO_EVENT, handleLocaleAutoEvent);
    }

    if (!hasSavedLocalLocalePreference()) {
      void resolveInitialAutoLocaleOnce().then((resolved) => {
        applyResolvedLocale(resolved);
      });
    }

    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener(LOCALE_AUTO_EVENT, handleLocaleAutoEvent);
      }
    };
  }, []);

  const setAutoTranslate = useCallback((enabled: boolean) => {
    setAutoTranslateState(enabled);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(AUTO_TRANSLATE_STORAGE_KEY, String(enabled));
      }
    } catch {
      // ignore
    }
  }, []);

  const setLanguage = useCallback(
    async (
      nextLang: LangCode,
      _token?: string | null,
      overrideCurrency?: CurrencyCode,
      overrideCountryCode?: string,
    ) => {
      if (!isValidLangCode(nextLang)) return;
      const meta = getLangMeta(nextLang);
      const resolvedCountry = (overrideCountryCode || meta.countryCode).toUpperCase();
      const resolvedCurrency = overrideCurrency || meta.defaultCurrency;
      setLang(nextLang);
      persistLocaleToLocalStorage({
        lang: nextLang,
        countryCode: resolvedCountry,
        currency: resolvedCurrency,
        source: 'manual',
      });
      // Persist language + country + active currency to Supabase Auth & profiles if logged in
      void saveUserLocalePreferencesToSupabase({
        lang: nextLang,
        countryCode: resolvedCountry,
        currency: resolvedCurrency,
      });
    },
    [],
  );

  const syncLanguageFromUser = useCallback((user: User | null) => {
    if (!user) return;
    // Always respect an existing manual localStorage selection
    if (isManualLocalePreference()) return;
    // If localStorage already holds an IP auto-detected preference and the Supabase profile
    // does not have a saved preference yet, preserve the IP auto-detected language.
    if (!user.hasSavedProfileLocale && hasSavedLocalLocalePreference()) return;

    const resolvedLang = isValidLangCode(user.preferredLanguage)
      ? user.preferredLanguage
      : getLangFromCountryCode(user.countryCode);
    if (resolvedLang && isValidLangCode(resolvedLang)) {
      const meta = getLangMeta(resolvedLang);
      setLang(resolvedLang);
      persistLocaleToLocalStorage({
        lang: resolvedLang,
        countryCode: user.countryCode || meta.countryCode,
        source: 'supabase',
      });
    }
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
      let str =
        dict[key] ??
        (lang === 'pt' ? TRANSLATIONS.pt[key] : TRANSLATIONS.en[key]) ??
        TRANSLATIONS.en[key] ??
        TRANSLATIONS.pt[key] ??
        key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
        }
      }
      return str;
    },
    [lang],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      countryCode: currentOption.countryCode,
      currentOption,
      autoTranslate,
      setAutoTranslate,
      setLanguage,
      syncLanguageFromUser,
      t,
    }),
    [lang, currentOption, autoTranslate, setAutoTranslate, setLanguage, syncLanguageFromUser, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
