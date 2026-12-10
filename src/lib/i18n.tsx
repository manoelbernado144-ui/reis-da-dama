import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { LangCode, OnlineGameType, PlayMode, User } from '../types';
import { saveUserLocalePreferencesToSupabase } from './supabase';
import { TRANSLATIONS } from './translations';
import {
  SUPPORTED_LANGUAGES,
  getLangFromCountryCode,
  getLangMeta,
  isValidLangCode,
  type SupportedLanguageMeta,
} from './translator';

export type LanguageOption = SupportedLanguageMeta;
export const LANGUAGE_OPTIONS: LanguageOption[] = SUPPORTED_LANGUAGES;

const LANG_STORAGE_KEY = 'reis_da_dama_lang';
const COUNTRY_STORAGE_KEY = 'reis_da_dama_country';
const AUTO_TRANSLATE_STORAGE_KEY = 'reis_da_dama_auto_translate';

function getSavedLang(): LangCode {
  if (typeof window === 'undefined') return 'pt';
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (isValidLangCode(saved)) return saved;
    const savedCountry = window.localStorage.getItem(COUNTRY_STORAGE_KEY);
    const byCountry = getLangFromCountryCode(savedCountry);
    if (byCountry) return byCountry;
    if (typeof navigator !== 'undefined') {
      const rawBrowser =
        (Array.isArray(navigator.languages) && navigator.languages.find((l) => typeof l === 'string' && l.trim())) ||
        navigator.language ||
        '';
      const browserBase = rawBrowser.trim().toLowerCase().split(/[-_]/)[0];
      if (isValidLangCode(browserBase)) return browserBase;
    }
  } catch {
    // ignore storage restriction
  }
  return 'pt';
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
  setLanguage: (nextLang: LangCode, token?: string | null) => Promise<void>;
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

  const setLanguage = useCallback(async (nextLang: LangCode, _token?: string | null) => {
    if (!isValidLangCode(nextLang)) return;
    const meta = getLangMeta(nextLang);
    setLang(nextLang);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LANG_STORAGE_KEY, nextLang);
        window.localStorage.setItem(COUNTRY_STORAGE_KEY, meta.countryCode);
      }
    } catch {
      // ignore
    }
    // Persist language + country + default currency to Supabase Auth & profiles if logged in
    void saveUserLocalePreferencesToSupabase({
      lang: nextLang,
      countryCode: meta.countryCode,
      currency: meta.defaultCurrency,
    });
  }, []);

  const syncLanguageFromUser = useCallback((user: User | null) => {
    if (!user) return;
    try {
      if (
        typeof window !== 'undefined' &&
        isValidLangCode(window.localStorage.getItem(LANG_STORAGE_KEY))
      ) {
        return;
      }
    } catch {
      // ignore
    }
    const resolvedLang = isValidLangCode(user.preferredLanguage)
      ? user.preferredLanguage
      : getLangFromCountryCode(user.countryCode);
    if (resolvedLang && isValidLangCode(resolvedLang)) {
      const meta = getLangMeta(resolvedLang);
      setLang(resolvedLang);
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(LANG_STORAGE_KEY, resolvedLang);
          window.localStorage.setItem(COUNTRY_STORAGE_KEY, user.countryCode || meta.countryCode);
        }
      } catch {
        // ignore
      }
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
